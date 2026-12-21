// Perf POC: the REAL integrated game (src/game/main.ts), instrumented from outside, with a live frame-time / per-system
// budget overlay. `?run=1` drives a scripted camera run along the level's route (player on rails at running speed,
// camera follow + look-around) and publishes a report on `window.__perf` for src/perf/bench.mjs.
//   pages/perf.html                         play the valley with the overlay
//   pages/perf.html?level=ascent            the ascent (where the game build supports it)
//   pages/perf.html?run=1[&speed=9][&look=1] the scripted benchmark run
import { pocOverlay } from '../../core/canvas';
import type { RoutePoint } from '../../world';
import { instrument, type Driver } from '../../perf/instrument';
import { PerfOverlay } from '../../perf/overlay';
import { Probe } from '../../perf/probe';
import { buildReport, framesCsv, type PerfReport } from '../../perf/report';
import { EntryArrival, Rail, lookAround, railSections, resolveSection, sectionAt, stepAlong, type RailPoint } from '../../perf/route';
import { stressFoliage } from '../../perf/stress';
import { frames, lastWarm, warmUp, type WarmExtra, type WarmStats } from '../../perf/warmup';
import { describeError, guardRun, invulnerableDuring, measureWindow } from '../../perf/window';
import { readRunParams, runDeadline } from '../../perf/params';
import { census, type Census } from '../../perf/census';
import { applyFarVariant, geometryBytes, standInBounds } from '../../perf/farField';
import type * as THREE from 'three';
import { BUILD_PROFILE } from '../../world/ascent/build';
import { pickArenaBoss, StandPoint } from '../../perf/engage';
import { KeyScript } from '../../perf/keyscript';
import type { Level, Solid } from '../../core/contract';
import { fortsSkipped, standPlan, standStartSearch } from '../../perf/standStart';
import { installMemoryStorage } from '../../perf/memoryStorage';
import { debugAllowed, gatedSearch } from '../../game/debugGate';
import { parsePrebuilt, prebuiltAssetFor } from '../../game/prebuiltLevel';

declare const __PREBUILT_LEVELS__: Record<string, string> | undefined;
import { InkCharacterRenderer } from '../../render/characters';

const q = new URLSearchParams(location.search);
const scripted = q.has('run');
// timing inputs, checked up front (a bad one fails the run before its window opens: src/perf/params.ts)
const { params: runParams, errors: paramErrors, warnings: paramWarnings } = readRunParams(q);
const { speed, look, tail, hold, foliage, engage, keys, lookYaw, far, stand: standAt } = runParams;
// route window: the run starts at the route point nearest the spawn (so ?at=<section> debug starts work), stops on
// entering a section whose name contains `until`, or — with `hold` seconds — stands at the spawn looking around (a
// boss arena: the fight comes to the player) instead of running
const until = q.get('until') ?? '';
// the game's own choice (src/game/runSave.ts levelOf): ?level=ascent the ascent, anything else the journey
const levelName = q.get('level') === 'ascent' ? 'ascent' : 'journey';
/** The shipped far-ground renderer's mesh name (src/render/world/ground.ts farGround). */
const FAR_MESH = 'Far ridge';
/** Shadow-casting meshes now in the scene, keyed by what decides their depth program (instanced / skinned /
 *  alpha-tested / double-sided) — to name a caster whose depth variant first compiles mid-run. */
function shadowCasters(): { id: string; name: string; parent: string; variant: string }[] {
  const out: { id: string; name: string; parent: string; variant: string }[] = [];
  cap.scene?.traverse((o) => {
    const m = o as THREE.Mesh & { isInstancedMesh?: boolean; isSkinnedMesh?: boolean; count?: number };
    if (!m.isMesh || !m.castShadow) return;
    const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.Material & { alphaTest?: number; map?: unknown };
    const v = [m.isInstancedMesh ? 'instanced' : '', m.isSkinnedMesh ? 'skinned' : '', mat?.alphaTest ? 'alphaTest' : '', mat?.side === 2 ? 'double' : '', (m as unknown as { customDepthMaterial?: unknown }).customDepthMaterial ? 'customDepth' : ''].filter(Boolean).join('+') || 'plain';
    out.push({ id: m.uuid + ':' + v, name: `${m.name || m.type}${m.isInstancedMesh ? `×${m.count}` : ''} [${mat?.type ?? ''}${mat?.name ? ':' + mat.name : ''}]`, parent: m.parent?.name || m.parent?.type || '', variant: v });
  });
  return out;
}
let castersAtSpawn: ReturnType<typeof shadowCasters> = [];
const warm = q.get('warm') === '1'; // the load-time GPU warm-up (src/perf/warmup.ts) before the player spawns

const probe = new Probe();
const cap = instrument(probe);
if (warm) {
  // what the game entry would do (diff proposed for src/game/main.ts): hold the spawn until the character models are
  // in, let one sync build the actors, then warm every program + pipeline with one full draw
  const init = InkCharacterRenderer.prototype.init;
  InkCharacterRenderer.prototype.init = function (this: InkCharacterRenderer, scene) {
    init.call(this, scene);
    const ready = (this as { ready?: Promise<void> }).ready ?? Promise.resolve();
    (this as { ready?: Promise<void> }).ready = ready.then(async () => {
      await frames(2);
      // the forest kit (CC0 tree models) streams in after the level: wait for it (≤ 4 s) so its programs warm too.
      // The game needs this as a world-renderer ready promise (proposed); here the private field is polled.
      const tw = performance.now();
      const hasTrees = () => {
        const w = cap.world as unknown as { forest?: unknown; grove?: { trees?: unknown[] } } | null;
        return !w || !!w.forest || !w.grove?.trees?.length;
      };
      while (!hasTrees() && performance.now() - tw < 4000) await frames(1);
      const w = cap.world as unknown as { forest?: unknown; grove?: { trees?: unknown[] } } | null;
      probe.note(`forest wait ${(performance.now() - tw).toFixed(0)} ms (forest ${w?.forest ? 'in' : 'missing'}, ${w?.grove?.trees?.length ?? 0} trees)`);
      const { renderer, scene: sc, three, post } = cap;
      if (!renderer || !sc || !three) return;
      // off-scene paths: each pond's mirror scene into its own target (the game needs InkWorldRenderer to expose these;
      // proposed as warmExtras(); the private fields are read here)
      const ponds = (cap.world as unknown as { ponds?: { scene: WarmExtra['scene']; target: WarmExtra['target'] }[] } | null)?.ponds ?? [];
      const extra: WarmExtra[] = ponds.map((p) => ({ scene: p.scene, target: p.target }));
      perf.warm = await warmUp(renderer, sc, three, () => (post ? post.render(renderer, sc, three, 0) : renderer.render(sc, three)), extra);
      await frames(3); // spawn after the GPU has drained the warm-up draw (everything unculled: ~40 ms of GPU work)
      probe.note(`warm-up ${perf.warm.ms.toFixed(0)} ms, +${perf.warm.programs} programs (${perf.warm.drawPrograms} in the draw passes, through ${post ? 'the post target' : 'the SCREEN'}), ${perf.warm.objects} objects, ${perf.warm.batches} empty batches filled, ${perf.warm.extras} pond mirrors, ${perf.warm.variants} variants`);
    });
  };
}
const perf = {
  probe,
  cap,
  done: false,
  error: '' as string,
  report: null as PerfReport | null,
  load: {} as Record<string, number>,
  csv: () => '',
  gpu: '',
  warm: null as null | WarmStats,
  rekeys: [] as { material: string; objects: string; perFrame: number }[],
  census: null as null | (Census & { calls: number; at: string; yaw: number }),
  warnings: [...paramWarnings] as string[],
  castersSinceSpawn: [] as ReturnType<typeof shadowCasters>,
  /** three's program cache keys at spawn (a mid-run program's variant is read against these) */
  keysAtSpawn: [] as string[],
  /** every program in three's cache now (type, name, cache key): to tell which variant a mid-run program was */
  programKeys: () => ((cap.renderer?.info.programs ?? []) as unknown as { type?: string; name?: string; cacheKey?: string }[]).map((p) => ({ type: p.type ?? '', name: p.name ?? '', key: p.cacheKey ?? '' })),
  level: {} as { far?: { variant: string; fields: number; verts: number; tris: number; bytes: number; buildMs: number; material: string }; routeNotes?: string[]; standStart?: { at: string; section: string; requested: number; applied?: number }; routeStart?: number; stress?: { added: number; byKind: Record<string, number> }; decor?: number; solids?: number; zones?: number; actors?: number; byKind?: Record<string, number> },
};
(window as unknown as { __perf: typeof perf }).__perf = perf;

const overlay = q.get('overlay') === '0' ? null : new PerfOverlay(probe);
let censusCalls = 0;
let overlayFrame = 0;
const driver: Driver = {
  afterFrame() {
    // the scripted run redraws the overlay at 10 Hz so the probe measures the game, not the overlay
    if (overlay && (!scripted || overlayFrame++ % 6 === 0)) overlay.update();
    // &census=1: the main pass by owner, at the frame with the most draw calls of the measured window
    if (runParams.census && run.active && cap.scene && cap.three) {
      const calls = probe.count ? probe.series('calls', probe.count - 1)[0] : 0; // (the frame just ended: every pass)
      if (calls > censusCalls) {
        censusCalls = calls;
        perf.census = { ...census(cap.scene, cap.three), calls, at: probe.where, yaw: cap.camera?.yaw ?? 0 };
      }
    }
  },
};
cap.driver = driver;
// A driver hook threw (instrument detaches the driver). Inside the scripted run the run's promise rejects on it, so its
// `finally` cleanup (restoring the re-key counter) runs before completion is published by the outer catch; outside a
// run there is nothing to clean up.
const run = guardRun(cap, (e, inRun) => {
  perf.error = `driver hook failed: ${describeError(e)}`;
  if (!inRun) perf.done = true;
});

pocOverlay('River Ninja — performance probe', [
  'The real game, instrumented: frame time + CPU per system (sim/player, AI, physics, characters, world, VFX, HUD, scene render, post) and GPU time per pass',
  'Graph (bottom left): stacked CPU bars per system, black line = frame time, guides at 16.7 / 33 / 50 ms, red ticks = hitches',
  'Play as normal: W A S D · Space · Shift · left click · E · Q — see the game\'s pause sheet (Tab)',
  '<b>&foliage=1</b> adds synthetic dense foliage along the route (density knob) · <b>?run=1</b> scripted run along the route (camera follow + look-around) · <b>&speed=</b>m/s · <b>&look=0</b> no look-around · <b>?level=ascent</b>',
  'Headless benchmark: <code>node src/perf/bench.mjs</code> (ANGLE Metal, 1920×1080)',
]);

async function routeFor(level: string): Promise<RailPoint[]> {
  if (level === 'ascent') {
    // the ascent lives on rn/world until it lands: resolve it at build time when present
    const mods = import.meta.glob('../../world/ascent/route.ts');
    const load = mods['../../world/ascent/route.ts'];
    if (load) return ((await load()) as { ASCENT_ROUTE: RoutePoint[] }).ASCENT_ROUTE.map((p) => ({ x: p.x, z: p.z, note: p.note }));
    throw new Error('no ascent route in this build');
  }
  // the journey: its layout's paths in their listed order (side paths that jump away are skipped), named by path id
  const { ascentJourneyDraft } = await import('../../world/relief.draft');
  const out: RailPoint[] = [];
  for (const p of ascentJourneyDraft().paths)
    for (const [x, , z] of p.points) {
      const last = out[out.length - 1];
      if (last && Math.hypot(last.x - x, last.z - z) > 60) continue;
      out.push({ x, z, note: last?.note === p.id ? undefined : p.id });
    }
  return out;
}

function gpuName(): string {
  const gl = cap.renderer?.getContext();
  if (!gl) return '';
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
}

void (async () => {
  // bad timing inputs fail the page before any game setup (no level build, no spawn)
  if (paramErrors.length) throw new Error(`perf: bad run inputs: ${paramErrors.join('; ')}`);
  // a perf run never writes (or resumes) the player's saved run: the game's localStorage is an in-memory one from here
  // (src/perf/memoryStorage.ts); a page where it cannot be swapped refuses to run
  if (!installMemoryStorage(window)) throw new Error("perf: could not replace localStorage — refusing to run (the game would write the player's run save)");
  // a &stand= run needs the game's debug start to beat the forts behind it: a stock build strips ?at / &skip, and the
  // run would measure every boss alive — refuse it instead of reporting a state it did not run (Sol, #458)
  if (standAt && hold > 0 && !q.has('at') && !debugAllowed())
    throw new Error('perf: &stand= needs debug starts (the dev server or a build with VITE_DEBUG=1): this build ignores ?at / &skip, so the forts behind the stand would not be beaten');
  const nav = performance.timeOrigin;
  void nav;
  // (the route only when a run or the stress needs it: never on the measured load path otherwise)
  let route: RailPoint[] = foliage > 0 ? await routeFor(levelName) : [];
  if (foliage > 0)
    cap.beforeWorldInit = (level) => {
      const t = performance.now();
      perf.level.stress = stressFoliage(level, cap.sim!.physics, route, { density: foliage });
      probe.note(`stress foliage +${perf.level.stress.added} decor in ${(performance.now() - t).toFixed(0)} ms`);
    };
  // &far=<variant>: the level's far fields REPLACED by the variant before the world renderer is built, so the shipped
  // far-ground renderer draws exactly that variant with its own material (no second layer); the drawn far meshes are
  // then counted. 'stock' (the default) leaves the level untouched.
  if (far !== 'stock') {
    const before = cap.beforeWorldInit;
    cap.beforeWorldInit = (level) => {
      if (!level.farTerrain?.length) perf.warnings.push(`&far=${far}: this level has no authored far fields — nothing to vary`);
      applyFarVariant(level, far);
      before?.(level);
    };
    cap.afterWorldInit = (level, scene) => {
      let fields = 0;
      let verts = 0;
      let tris = 0;
      let bytes = 0;
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || m.name !== FAR_MESH) return;
        fields++;
        verts += m.geometry.attributes.position.count;
        tris += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
        bytes += geometryBytes(m.geometry as never);
      });
      perf.level.far = { variant: far, fields, verts, tris, bytes, buildMs: cap.worldInitMs ?? 0, material: `the shipped far-ground renderer ("${FAR_MESH}")` };
      if ((level.farTerrain?.length ?? 0) !== fields)
        perf.warnings.push(`&far=${far}: ${level.farTerrain?.length ?? 0} far fields given, ${fields} "${FAR_MESH}" meshes drawn (no far-ground renderer in this build?)`);
      probe.note(`far ground ${far}: ${fields} fields drawn, ${tris} triangles, ${(bytes / 2 ** 20).toFixed(2)} MiB`);
    };
  }
  // &stand= (hold): start AT the stand with every fort the route has passed beaten, through the game's own debug start
  // (?at=…&skip=n, applied before the player and enemies exist), as real play reaches that point (src/perf/standStart.ts).
  // n needs the level: the level the game builds (the buildLevel hook below — today's case: the prebuilt asset's path is
  // relative to game.html, so this page always builds), or the prebuilt asset the game would load (fetched here too;
  // the game's own fetch is then a cache hit). Neither → the run is refused after boot. The count is the level's own:
  // the authored section the stand is at (standPlan); a stand at none is refused (thrown from here: the game's boot
  // fails before anything spawns).
  let standLevel: ((level: Level) => void) | null = null;
  if (standAt && hold > 0 && !q.has('at')) {
    standLevel = (level) => {
      standLevel = null;
      const plan = standPlan(level, standAt.x, standAt.z);
      if ('error' in plan) throw new Error(`perf: ${plan.error}`);
      const n = plan.skip;
      const search = standStartSearch(location.search, standAt, n);
      if (search === null) return;
      history.replaceState(null, '', `${location.pathname}?${search}${location.hash}`);
      perf.level.standStart = { at: new URLSearchParams(search).get('at')!, section: plan.section, requested: n };
      probe.note(`stand start: at ${standAt.x}, ${standAt.z} (section ${plan.section}), the first ${n} fort(s) to be beaten (the game's debug start)`);
    };
    const assets = typeof __PREBUILT_LEVELS__ === 'undefined' ? {} : __PREBUILT_LEVELS__;
    const url = prebuiltAssetFor(new URLSearchParams(gatedSearch()), assets);
    if (url) {
      try {
        const res = await fetch(url);
        if (res.ok) standLevel(parsePrebuilt(await res.text()));
      } catch {
        // (the buildLevel hook applies it if the game builds instead)
      }
    }
  }
  // time the level build on the real load path (the registry's buildLevel, called by the game entry)
  const { components } = await import('../../game/registry');
  const buildLevel = components.buildLevel;
  components.buildLevel = () => {
    const tb = performance.now();
    const level = buildLevel();
    perf.load.buildLevelMs = performance.now() - tb;
    standLevel?.(level);
    for (const [k, v] of Object.entries(BUILD_PROFILE)) perf.load[`build:${k}`] = v;
    probe.note(`buildLevel ${perf.load.buildLevelMs.toFixed(0)} ms`);
    return level;
  };
  const t0 = performance.now();
  await import('../../game/main');
  cap.bootedAt = performance.now();
  if (standLevel) throw new Error('perf: &stand: the level was neither prebuilt here nor built by the game — refusing to run with the forts behind the stand unbeaten');
  perf.load.moduleStartMs = t0;
  perf.load.bootedMs = cap.bootedAt;
  perf.gpu = gpuName();
  const sim = cap.sim;
  if (!sim) throw new Error('perf: the game never created a Sim');
  // the skip the GAME applied (read back from its level: leading forts whose boss was never spawned), not the request
  const ss = perf.level.standStart;
  if (ss) {
    ss.applied = fortsSkipped(sim.level);
    if (ss.applied !== ss.requested) throw new Error(`perf: &stand asked the game to beat ${ss.requested} fort(s) but it skipped ${ss.applied} — refusing to measure the wrong state`);
  }
  const byKind: Record<string, number> = {};
  const stress = perf.level.stress;
  for (const d of sim.level.decor) byKind[d.kind] = (byKind[d.kind] ?? 0) + 1;
  perf.level = { ...perf.level, decor: sim.level.decor.length, solids: sim.level.solids.length, zones: sim.level.zones.length, actors: sim.actors.length, byKind, stress };
  await new Promise<void>((res) => sim.events.on('playerSpawn', (e) => e.reason === 'start' && res()));
  cap.spawnAt = performance.now();
  perf.load.firstFrameMs = cap.firstFrameAt;
  perf.load.interactiveMs = cap.spawnAt;
  if (cap.worldInitMs !== undefined) perf.load.worldInitMs = cap.worldInitMs;
  perf.load.programs = (cap.renderer?.info.programs?.length ?? 0) as number;
  if (lastWarm) {
    perf.warm = lastWarm;
    perf.load.warmMs = lastWarm.ms;
  }
  probe.note('spawn (interactive)');
  castersAtSpawn = shadowCasters();
  perf.keysAtSpawn = perf.programKeys().map((p) => p.key);
  if (!scripted) return;
  if (!route.length) route = await routeFor(levelName);

  // --- setup (route scan, sections, allocations), done BEFORE the measured window: one frame passes between
  const rail = new Rail(route);
  const sections = railSections(rail);
  const player = cap.player!;
  // start at the route point nearest the spawn (a debug start puts the player mid-route)
  let s = 0;
  {
    let best = Infinity;
    for (let a = 0; a <= rail.length; a += 1) {
      const p = rail.point(a);
      const d = Math.hypot(p.x - player.pos.x, p.z - player.pos.z);
      if (d < best) {
        best = d;
        s = a;
      }
    }
  }
  const start = s;
  perf.level.routeNotes = sections.map((x) => `${x.name} @ ${x.from.toFixed(0)} m`);
  perf.level.routeStart = s;
  // &until=: stop on ENTERING the named section (its start), ahead of the run's start; an unknown or passed section is
  // an error up front, never a silent run to the route's tail
  let target: { query: string; section: string; entryAt: number; reached: boolean; frame: number } | null = null;
  if (until && hold <= 0) {
    const r = resolveSection(sections, until, start);
    if ('error' in r) throw new Error(`perf: &until= ${r.error}`);
    target = { query: until, section: r.section.name, entryAt: r.section.from, reached: false, frame: -1 };
  }
  // the page's own deadline (the CLI has a watchdog; the page alone must not stay pending, e.g. at speed 0)
  const deadlineS = runDeadline(runParams, (target ? target.entryAt : rail.length) - start);
  const startPos = { x: player.pos.x, y: player.pos.y, z: player.pos.z };
  const whereByFrame: { frame: number; where: string }[] = [];
  let rekeys = new Map<unknown, number>();
  let y = player.pos.y;
  let section = sectionAt(sections, s);
  let held = 0;
  let simT = 0;
  await frames(1); // the setup above lands in a frame before the measured window

  // --- the measured window
  const startFrame = probe.frame;
  const allocStart = probe.allocMB;
  // the program-cache baseline, taken NOW (the ring may wrap during a long window)
  const programsBefore = probe.lastProgramCount;
  probe.where = hold > 0 ? 'arena hold' : section.name;
  whereByFrame.push({ frame: startFrame, where: probe.where });
  const arrival = target ? new EntryArrival(rail.point(target.entryAt)) : null;
  // key presses: one state per game action (aliases merge); their clock starts when gameplay accepts input
  const script = new KeyScript(keys, (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true })));
  // set when the window closes (arrival, failure or deadline): the step driver does nothing more from then on
  let stopped = false;
  // engage: the INTENDED arena boss (the boss actor nearest the arena start), and a hazard-safe stand point by him
  const arenaBoss = engage && hold > 0 ? pickArenaBoss(sim.actors, player) : null;
  if (engage && hold > 0 && !arenaBoss) throw new Error('perf: &engage=1 found no arena boss near the start');
  const stand = new StandPoint(sim.physics, sim.level);
  // &stand=x,z (hold mode): a fixed viewpoint, validated (hazard-free, on a floor) on the floor nearest the start's height
  // (outside the level's playable bounds it never reaches physics; out of bounds or with no safe floor there it is
  // ignored with a warning and the run keeps the default pose)
  const standOk = !!standAt && hold > 0 && standInBounds(standAt, sim.level.bounds);
  if (standAt && hold > 0 && !standOk) perf.warnings.push(`&stand=${standAt.x},${standAt.z} ignored: outside the level's bounds — the default pose`);
  const standPose = standOk ? stand.at(standAt!.x, standAt!.z, standAt!.y ?? player.pos.y) : null;
  if (standOk && !standPose) perf.warnings.push(`&stand=${standAt!.x},${standAt!.z} ignored: no safe floor there — the default pose`);
  const groundOut: { y: number; solid: Solid | null } = { y: 0, solid: null }; // (reused: the driver allocates nothing per step)
  const fight = { hits: 0, telegraphs: 0, groundTells: 0, abilitiesUsed: 0, fireZones: 0, bossEngaged: 0, standFallbacks: 0 };
  sim.events.on('hit', () => run.active && fight.hits++);
  sim.events.on('enemyTelegraph', () => run.active && fight.telegraphs++);
  sim.events.on('groundTell', () => run.active && fight.groundTells++);
  sim.events.on('abilityUsed', () => run.active && fight.abilitiesUsed++);
  sim.events.on('fireZone', () => run.active && fight.fireZones++);
  sim.events.on('bossEngaged', () => run.active && fight.bossEngaged++);
  // scripted key presses (abilities: X Berserk, R Fire, F Phase), as the keyboard would send them, BEFORE the step's
  // input sample (so each is read by that same step, inside the window); their clock starts once the player has been
  // out of the spawn-in for a full step (the game ignores input before that). The clock is SIM time (sim.time, which
  // hit-stop and slow motion scale, as they scale the hold): a press scheduled at T is sent before the first step
  // that starts at T or later on that clock, never early on the loop's unscaled one.
  let readySteps = 0;
  driver.beforeInput = () => {
    if (stopped || run.finished) return;
    readySteps = (player as { spawning?: boolean }).spawning ? 0 : readySteps + 1;
    script.step(sim.time, readySteps >= 2);
  };
  driver.beforeStep = (sm, dt) => {
    if (stopped || run.finished) return;
    simT += dt;
    if (arrival?.pending) {
      // arrived: hold the player ON the entry, still, until a rendered frame shows it (beforeFollow below)
      const e = rail.sample(s);
      player.pos.x = e.x;
      player.pos.z = e.z;
      player.vel.x = player.vel.y = player.vel.z = 0;
      return;
    }
    // the attack workload: HP refilled every step (hits land and hazards bite, but the run never ends in a death)
    if (cap.invulnerable) cap.refill();
    if (hold > 0) {
      // stand at the spawn (or, engaged, 6 m from the arena's boss, following it) and look around
      if (arenaBoss) {
        // 6 m in front of him (inside his sight cone; engaged, he turns to face the player, so this follows the fight
        // round), or the nearest hazard-safe point round him; with none (or him dead), the spawn's own validated pose;
        // with none of those the workload FAILS before the player is moved. The exact validated pose (x, y, z) is placed
        // — no second ground query that could pick another floor.
        let pose = arenaBoss.actor.alive() ? stand.near(arenaBoss.actor.pos, arenaBoss.actor.yaw) : null;
        if (!pose) {
          fight.standFallbacks++;
          pose = stand.at(startPos.x, startPos.z, startPos.y);
        }
        if (!pose) throw new Error(`perf: engage: no safe stand point near ${arenaBoss.id} or at the spawn`);
        player.pos.x = pose.x;
        player.pos.y = pose.y;
        player.pos.z = pose.z;
      } else if (standPose) {
        player.pos.x = standPose.x;
        player.pos.y = standPose.y;
        player.pos.z = standPose.z;
      } else {
        player.pos.x = startPos.x;
        player.pos.z = startPos.z;
        player.pos.y = sm.physics.groundHeight(startPos.x, startPos.z, player.pos.y + 2.5, groundOut).y;
      }
      player.vel.x = player.vel.z = 0;
      if (simT >= hold) run.finished = true;
      return;
    }
    // a step that crosses the until-section's entry stops ON the entry: that pose is applied below, then the run ends
    const step = stepAlong(s, speed * dt, rail.length, target?.entryAt);
    s = step.s;
    const arriving = step.arriving;
    if (s >= rail.length) held += dt;
    const sec = sectionAt(sections, s);
    if (sec !== section) {
      section = sec;
      probe.where = sec.name;
      probe.note(`enter ${sec.name} (${sec.from.toFixed(0)} m)`);
      whereByFrame.push({ frame: probe.frame, where: sec.name });
    }
    const p = rail.sample(s);
    y = sm.physics.groundHeight(p.x, p.z, y + 2.5).y;
    const moving = s < rail.length && !arriving; // (arriving: stand still on the entry, no forward velocity)
    player.pos.x = p.x;
    player.pos.y = y;
    player.pos.z = p.z;
    player.vel.x = moving ? Math.sin(p.yaw) * speed : 0;
    player.vel.y = 0;
    player.vel.z = moving ? Math.cos(p.yaw) * speed : 0;
    // the real player exposes yaw as a getter over its motor body
    const body = (player as unknown as { body?: { yaw?: number } }).body;
    if (body && typeof body.yaw === 'number') body.yaw = p.yaw;
    if (arriving) {
      // the player stands on the section's entry with zero velocity (pose applied above); reached is decided on the
      // first RENDERED frame that draws the player there (the renderer interpolates from the pre-step position)
      arrival!.arrive();
      return;
    }
    if (s >= rail.length && held >= tail) run.finished = true; // tail=0: stop on arrival, not at the start
  };
  driver.beforeFollow = (cam, feet) => {
    if (arrival?.pending && !run.finished && arrival.observe(feet)) {
      target!.reached = true;
      target!.frame = probe.frame;
      probe.note(`reached the entry of ${target!.section} (${target!.entryAt.toFixed(0)} m): drawn there`);
      run.finished = true;
    }
    if (hold > 0) {
      // full turns round the spawn at the arena: every side of the fight comes into view
      cam.yaw = lookYaw ?? (player as { yaw: number }).yaw + simT * 0.6;
      cam.pitch = lookYaw === null ? lookAround(simT, look).pitch : 0.05;
      return { autoYaw: null };
    }
    const p = rail.sample(s);
    const l = lookAround(simT, look);
    cam.yaw = p.yaw + l.yaw;
    cam.pitch = l.pitch;
    return { autoYaw: null };
  };
  // program re-keys are counted only for the scripted run's window: installed here, removed in `finally` whether the
  // run arrives, a driver hook fails (which rejects the run; the outer catch then publishes the error) or the deadline
  // passes
  try {
    // invulnerable (the attack workload) only while the window is open: restored on every exit
    rekeys = await invulnerableDuring(cap, () => measureWindow(run, cap.countRekeys(), (cb) => requestAnimationFrame(cb), deadlineS * 1000));
  } catch (e) {
    // a driver hook threw (any value, `throw 0` included): the window is closed and the counter restored by now
    throw run.failedFlag ? new Error(perf.error || 'driver hook failed') : e;
  } finally {
    // stop the step driver FIRST (a deadline leaves run.finished false: without this the next step could press again),
    // then release every scripted key still held
    stopped = true;
    script.stop();
  }
  const end = probe.frame;
  const where = (f: number) => {
    let w = 'start';
    for (const e of whereByFrame) if (e.frame <= f) w = e.where;
    return w;
  };
  const report = buildReport(probe, startFrame, end, `${levelName}${foliage ? ` +foliage×${foliage}` : ''} run @ ${speed} m/s, ${innerWidth}×${innerHeight}×${devicePixelRatio}`, where, 2, programsBefore);
  report.heap.allocMBps = (probe.allocMB - allocStart) / Math.max(0.001, report.durationS);
  if (target) report.until = { ...target };
  if (arenaBoss || keys.length) {
    const eb = arenaBoss?.actor;
    report.fight = {
      workload: arenaBoss
        ? 'INVULNERABLE ATTACK WORKLOAD (not a representative fight): the arena boss attacks a player held at a hazard-safe point; hits land (hurt, knockback, the attacker sees them land) and HP refills every step'
        : 'scripted keys',
      ...fight,
      presses: script.presses,
      keyClockStart: script.clockStart,
      boss: eb ? `${arenaBoss!.id} (${eb.kind} #${eb.id}) hp ${eb.hp().toFixed(0)}/${eb.maxHp().toFixed(0)}` : null,
    };
  }
  // program re-keys during the run, per frame, named by the objects that use each material
  const users = new Map<unknown, string[]>();
  cap.scene?.traverse((o) => {
    const m = (o as { material?: unknown }).material;
    for (const mat of Array.isArray(m) ? m : m ? [m] : []) {
      const l = users.get(mat) ?? [];
      if (l.length < 3) l.push(o.name || o.type);
      users.set(mat, l);
    }
  });
  const frameCount = Math.max(1, end - startFrame);
  perf.rekeys = [...rekeys]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 15)
    .map(([m, n]) => {
      const mat = m as { type: string; name: string };
      return { material: `${mat.type}${mat.name ? ':' + mat.name : ''}`, objects: (users.get(m) ?? ['(not in scene)']).join(', '), perFrame: n / frameCount };
    });
  rekeys.clear(); // drop the material references
  perf.report = report;
  // shadow casters that appeared (or started casting) after the warm-up: their depth programs are compiled mid-run
  {
    const seen = new Set(castersAtSpawn.map((c) => c.id));
    perf.castersSinceSpawn = shadowCasters().filter((c) => !seen.has(c.id));
  }
  perf.csv = () => framesCsv(probe, startFrame, end);
  perf.done = true;
})().catch((e) => {
  perf.error = describeError(e);
  perf.done = true;
  console.error(e);
});
