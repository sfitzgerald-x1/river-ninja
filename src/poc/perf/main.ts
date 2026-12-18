// Perf POC: the REAL integrated game (src/game/main.ts), instrumented from outside, with a live frame-time / per-system
// budget overlay. `?run=1` drives a scripted camera run along the level's route (player on rails at running speed,
// camera follow + look-around) and publishes a report on `window.__perf` for src/perf/bench.mjs.
//   pages/perf.html                         play the valley with the overlay
//   pages/perf.html?level=ascent            the ascent (where the game build supports it)
//   pages/perf.html?run=1[&speed=9][&look=1] the scripted benchmark run
import { pocOverlay } from '../../core/canvas';
import type { RoutePoint } from '../../world';
import { MAIN_ROUTE } from '../../world';
import { instrument, type Driver } from '../../perf/instrument';
import { PerfOverlay } from '../../perf/overlay';
import { Probe } from '../../perf/probe';
import { buildReport, framesCsv, type PerfReport } from '../../perf/report';
import { EntryArrival, Rail, lookAround, railSections, resolveSection, sectionAt, stepAlong, type RailPoint } from '../../perf/route';
import { stressFoliage } from '../../perf/stress';
import { frames, warmUp, type WarmExtra, type WarmStats } from '../../perf/warmup';
import { describeError, guardRun, measureWindow } from '../../perf/window';
import { codeHeldAt, keyGroups, readRunParams, runDeadline } from '../../perf/params';
import { pickArenaBoss, StandPoint } from '../../perf/engage';
import type { Solid } from '../../core/contract';
import { InkCharacterRenderer } from '../../render/characters';

const q = new URLSearchParams(location.search);
const scripted = q.has('run');
// timing inputs, checked up front (a bad one fails the run before its window opens: src/perf/params.ts)
const { params: runParams, errors: paramErrors } = readRunParams(q);
const { speed, look, tail, hold, foliage, engage, keys } = runParams;
// route window: the run starts at the route point nearest the spawn (so ?at=<section> debug starts work), stops on
// entering a section whose name contains `until`, or — with `hold` seconds — stands at the spawn looking around (a
// boss arena: the fight comes to the player) instead of running
const until = q.get('until') ?? '';
const levelName = q.get('level') === 'ascent' ? 'ascent' : 'valley';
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
  level: {} as { routeNotes?: string[]; routeStart?: number; stress?: { added: number; byKind: Record<string, number> }; decor?: number; solids?: number; zones?: number; actors?: number; byKind?: Record<string, number> },
};
(window as unknown as { __perf: typeof perf }).__perf = perf;

const overlay = q.get('overlay') === '0' ? null : new PerfOverlay(probe);
let overlayFrame = 0;
const driver: Driver = {
  afterFrame() {
    // the scripted run redraws the overlay at 10 Hz so the probe measures the game, not the overlay
    if (overlay && (!scripted || overlayFrame++ % 6 === 0)) overlay.update();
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
  return MAIN_ROUTE.map((p) => ({ x: p.x, z: p.z, note: p.note }));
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
  const nav = performance.timeOrigin;
  void nav;
  const route = await routeFor(levelName);
  if (foliage > 0)
    cap.beforeWorldInit = (level) => {
      const t = performance.now();
      perf.level.stress = stressFoliage(level, cap.sim!.physics, route, { density: foliage });
      probe.note(`stress foliage +${perf.level.stress.added} decor in ${(performance.now() - t).toFixed(0)} ms`);
    };
  // time the level build on the real load path (the registry's buildLevel, called by the game entry)
  const { components } = await import('../../game/registry');
  const buildLevel = components.buildLevel;
  components.buildLevel = () => {
    const tb = performance.now();
    const level = buildLevel();
    perf.load.buildLevelMs = performance.now() - tb;
    probe.note(`buildLevel ${perf.load.buildLevelMs.toFixed(0)} ms`);
    return level;
  };
  const t0 = performance.now();
  await import('../../game/main');
  cap.bootedAt = performance.now();
  perf.load.moduleStartMs = t0;
  perf.load.bootedMs = cap.bootedAt;
  perf.gpu = gpuName();
  const sim = cap.sim;
  if (!sim) throw new Error('perf: the game never created a Sim');
  const byKind: Record<string, number> = {};
  const stress = perf.level.stress;
  for (const d of sim.level.decor) byKind[d.kind] = (byKind[d.kind] ?? 0) + 1;
  perf.level = { decor: sim.level.decor.length, solids: sim.level.solids.length, zones: sim.level.zones.length, actors: sim.actors.length, byKind, stress };
  await new Promise<void>((res) => sim.events.on('playerSpawn', (e) => e.reason === 'start' && res()));
  cap.spawnAt = performance.now();
  perf.load.firstFrameMs = cap.firstFrameAt;
  perf.load.interactiveMs = cap.spawnAt;
  probe.note('spawn (interactive)');
  if (!scripted) return;

  // --- setup (route scan, sections, allocations), done BEFORE the measured window: one frame passes between
  const rail = new Rail(route);
  const sections = railSections(rail);
  cap.invulnerable = true;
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
  probe.where = hold > 0 ? 'arena hold' : section.name;
  whereByFrame.push({ frame: startFrame, where: probe.where });
  const arrival = target ? new EntryArrival(rail.point(target.entryAt)) : null;
  // key presses: one state per code (same-code entries merge); their clock starts when gameplay accepts input
  const groups = keyGroups(keys);
  const keyDown = groups.map(() => false);
  let keyT0 = -1;
  // engage: the INTENDED arena boss (the boss actor nearest the arena start), and a hazard-safe stand point by him
  const arenaBoss = engage && hold > 0 ? pickArenaBoss(sim.actors, player) : null;
  if (engage && hold > 0 && !arenaBoss) throw new Error('perf: &engage=1 found no arena boss near the start');
  const stand = new StandPoint(sim.physics, sim.level);
  const groundOut: { y: number; solid: Solid | null } = { y: 0, solid: null }; // (reused: the driver allocates nothing per step)
  const fight = { presses: 0, hits: 0, telegraphs: 0, groundTells: 0, abilitiesUsed: 0, fireZones: 0, bossEngaged: 0, standFallbacks: 0 };
  sim.events.on('hit', () => run.active && fight.hits++);
  sim.events.on('enemyTelegraph', () => run.active && fight.telegraphs++);
  sim.events.on('groundTell', () => run.active && fight.groundTells++);
  sim.events.on('abilityUsed', () => run.active && fight.abilitiesUsed++);
  sim.events.on('fireZone', () => run.active && fight.fireZones++);
  sim.events.on('bossEngaged', () => run.active && fight.bossEngaged++);
  driver.beforeStep = (sm, dt) => {
    if (run.finished) return;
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
    // scripted key presses (abilities: X Berserk, R Fire, F Phase), as the keyboard would send them; their clock
    // starts on the first step the player is out of the spawn-in (the game ignores input before that)
    if (groups.length && keyT0 < 0 && !(player as { spawning?: boolean }).spawning) keyT0 = simT;
    if (keyT0 >= 0)
      for (let i = 0; i < groups.length; i++) {
        const down = codeHeldAt(groups[i], simT - keyT0);
        if (down !== keyDown[i]) {
          keyDown[i] = down;
          window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code: groups[i].code, bubbles: true }));
          if (down) fight.presses++;
        }
      }
    if (hold > 0) {
      // stand at the spawn (or, engaged, 6 m from the arena's boss, following it) and look around
      let px = startPos.x;
      let pz = startPos.z;
      let py = -Infinity;
      if (arenaBoss?.actor.alive()) {
        // 6 m in front of him (inside his sight cone; engaged, he turns to face the player, so this follows the fight
        // round), or the nearest hazard-safe point round him (no kill volume, deep water or solid; on his floor)
        const p = stand.near(arenaBoss.actor.pos, arenaBoss.actor.yaw);
        if (p) {
          px = p.x;
          pz = p.z;
          py = p.y;
        } else {
          // no safe point round him: the spawn, if IT is safe — else the workload fails (a hazard with no return pose
          // could kill the player outside any hit, and refill only helps the living)
          fight.standFallbacks++;
          if (!stand.safe(startPos.x, startPos.z, startPos.y)) throw new Error(`perf: engage: no safe stand point near ${arenaBoss.id} or at the spawn`);
        }
      }
      player.pos.x = px;
      player.pos.z = pz;
      player.pos.y = py > -Infinity ? py : sm.physics.groundHeight(px, pz, player.pos.y + 2.5, groundOut).y;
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
      cam.yaw = (player as { yaw: number }).yaw + simT * 0.6;
      cam.pitch = lookAround(simT, look).pitch;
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
    rekeys = await measureWindow(run, cap.countRekeys(), (cb) => requestAnimationFrame(cb), deadlineS * 1000);
  } catch (e) {
    // a driver hook threw (any value, `throw 0` included): the window is closed and the counter restored by now
    throw run.failedFlag ? new Error(perf.error || 'driver hook failed') : e;
  } finally {
    // release every scripted key still held (the window closed mid-press): nothing stays pressed after the run
    for (let i = 0; i < groups.length; i++)
      if (keyDown[i]) {
        keyDown[i] = false;
        window.dispatchEvent(new KeyboardEvent('keyup', { code: groups[i].code, bubbles: true }));
      }
  }
  const end = probe.frame;
  const where = (f: number) => {
    let w = 'start';
    for (const e of whereByFrame) if (e.frame <= f) w = e.where;
    return w;
  };
  const report = buildReport(probe, startFrame, end, `${levelName}${foliage ? ` +foliage×${foliage}` : ''} run @ ${speed} m/s, ${innerWidth}×${innerHeight}×${devicePixelRatio}`, where);
  report.heap.allocMBps = (probe.allocMB - allocStart) / Math.max(0.001, report.durationS);
  if (target) report.until = { ...target };
  if (arenaBoss || keys.length) {
    const eb = arenaBoss?.actor;
    report.fight = {
      workload: arenaBoss
        ? 'INVULNERABLE ATTACK WORKLOAD (not a representative fight): the arena boss attacks a player held at a hazard-safe point; hits land (hurt, knockback, the attacker sees them land) and HP refills every step'
        : 'scripted keys',
      ...fight,
      keyClockStart: keyT0,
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
  perf.csv = () => framesCsv(probe, startFrame, end);
  perf.done = true;
})().catch((e) => {
  perf.error = describeError(e);
  perf.done = true;
  console.error(e);
});
