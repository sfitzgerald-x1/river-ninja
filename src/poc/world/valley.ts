// POC: World Construction — the river valley Level or THE ASCENT (?level=ascent), playable.
// Fly mode: a free camera over the valley. Play mode (Tab): the real game on this level — createPlayer + the combat kit,
// every ninja squad and both shoguns (spawnEnemies), the fort gate controller, drawn with the ink renderers + HUD + post.
// B switches to the greybox view (GreyboxWorld + instanced stand-ins + markers + labels + validator report).
import * as THREE from 'three';
import { FlyCamera, ThirdPersonCamera } from '../../core/camera';
import { pocOverlay } from '../../core/canvas';
import type { CharacterRenderer, CharacterView, GameEvents, WorldRenderer } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GateController } from '../../core/gates';
import { GreyboxCharacters, GreyboxWorld } from '../../core/greybox';
import { emptyInput, Input } from '../../core/input';
import { dirFromYawPitch, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { createStage } from '../../core/three';
import { createShogun, createShogunMaster } from '../../mechanics/boss';
import { createBanditKing } from '../../mechanics/bandit';
import { createHollowRonin } from '../../mechanics/ronin';
import { createDragonEmpress } from '../../mechanics/empress';
import { byBoss } from '../../game/registry';
import { createCombatKit } from '../../mechanics/combat';
import { createNinja } from '../../mechanics/enemies';
import { createPlayer } from '../../mechanics/player';
import { buildHudView, byClass, spawnEnemies } from '../../mechanics/shared/enemy';
import { createHeavy } from '../../mechanics/heavy';
import { createArcher } from '../../mechanics/archer';
import { createPhantom } from '../../mechanics/phantom';
import { createBandit } from '../../mechanics/bandit';
import { InkCharacterRenderer } from '../../render/characters';
import { InkPost } from '../../render/ink';
import { InkVfx } from '../../render/vfx';
import { InkWorldRenderer } from '../../render/world';
import { InkHud } from '../../ui';
import { buildRiverValley, REGIONS, RIVER_HAZARD, validateLevel } from '../../world';
import { ASCENT, bossOf, buildAscent, stop as ascentStop, validateAscent } from '../../world/ascent';
import { drawAscentMap } from './ascentMap';
import { drawOpeningMap } from './openingMap';
import { decorMeshes, markers } from './greyboxExtras';
import { terrainMax as terrainMaxAt, walkerSpot as placeWalker } from './placement';

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') ?? 1) || 1;
const stage = createStage();
const t0 = performance.now();
const isAscent = params.get('level') === 'ascent';
const level = isAscent ? buildAscent(seed) : buildRiverValley(seed);
const buildMs = performance.now() - t0;
// (the validator runs only when its findings are asked for — key V or ?v=1 — never on the page-load path)
let findingsCache: string[] | null = null;
let validateMs = 0;
const findingsOf = (): string[] => {
  if (!findingsCache) {
    const t1 = performance.now();
    findingsCache = isAscent ? validateAscent(level) : validateLevel(level, { fine: true, hazardStretch: RIVER_HAZARD });
    validateMs = performance.now() - t1;
  }
  return findingsCache;
};
/** The jump-to places (keys 1–5, Shift+1–3): the valley's regions, or the ascent's stops along the run. */
const ASCENT_REGIONS = (['spawn', 'A1', 'stairs', 'pond', 'A2', 'gates', 'A3', 'A4'] as const).map((id, i) => {
  const st = ascentStop(id);
  return { id: i + 1, name: st.name.replace(/^The /, ''), focus: { x: st.centre[0], z: st.centre[1] } };
});
const regions: { id: number; name: string; focus: { x: number; z: number } }[] = isAscent ? ASCENT_REGIONS : REGIONS;

// ------------------------------------------------------------------------------------------- simulation
const sim = new Sim(level);
const kit = createCombatKit();
const player = createPlayer({ spawn: level.spawns.player, yaw: level.spawns.playerYaw, combat: kit.combat });
// every boss by its own module, exactly as the game routes them (the Bandit King drawn as the King, not the Shogun)
const shogun = byBoss({ shogun: createShogunMaster, hollowRonin: createHollowRonin, banditKing: createBanditKing, dragonEmpress: createDragonEmpress }, createShogun);
// every class through its own module, exactly as the game routes them (src/game/registry: byClass)
const ninja = byClass({ blade: createNinja, archer: createArcher, heavy: createHeavy, phantom: createPhantom, bandit: createBandit });
spawnEnemies(level, { ninja, shogun }, { shuriken: kit.shuriken }, (a) => sim.add(a));
const gates = new GateController(sim);
let playing = false;
/** &ghost=1: in play mode nobody targets the player (frames with no fight in progress). */
const ghost = params.get('ghost') === '1';
/** Fly mode = ghost: the player is out of the sim, enemies keep patrolling. */
function setPlaying(on: boolean): void {
  playing = on;
  sim.actors = sim.actors.filter((a) => a !== player);
  if (on) sim.actors.unshift(player); // player first: enemies see this step's player state
  sim.player = on && !ghost ? player : null;
}

// ------------------------------------------------------------------------------------------- scenes: ink + greybox
const inkScene = stage.scene;
const greyScene = new THREE.Scene();
const inkWorld: WorldRenderer = new InkWorldRenderer();
inkWorld.init(level, inkScene, stage.renderer, sim.events);
const inkChars = new InkCharacterRenderer();
inkChars.init(inkScene);
const vfx = new InkVfx();
vfx.attach(sim.events);
vfx.init(inkScene, stage.camera);
vfx.setGroundSampler?.((x, z, nearY) => {
  const g = sim.physics.groundHeight(x, z, nearY + 0.5);
  return { y: g.y, normal: g.solid ? { x: 0, y: 1, z: 0 } : sim.physics.terrain.normal(x, z) };
});
const hud = new InkHud();
hud.attach(sim.events);
const inkFog = inkScene.fog as THREE.FogExp2 | null;
const inkFogDensity = inkFog?.density ?? 0.004;
const post = new InkPost();
stage.onResize((w, h, dpr) => post.setSize(w, h, dpr));

const greyWorld: WorldRenderer = new GreyboxWorld();
greyWorld.init(level, greyScene, stage.renderer);
greyScene.add(decorMeshes(level));
greyScene.add(markers(level));
// fort gates: the game's GateController closes Fort.gate while a shogun fights; the ink renderer animates its door and
// the greybox view shows a door box while it is closed
const greyDoors = new Map<number, THREE.Mesh>();
for (const f of level.forts) {
  if (!f.gate) continue;
  const g = f.gate;
  const door = new THREE.Mesh(new THREE.BoxGeometry(g.max.x - g.min.x, g.max.y - g.min.y, g.max.z - g.min.z), new THREE.MeshLambertMaterial({ color: '#6b4a2b' }));
  door.position.set((g.min.x + g.max.x) / 2, (g.min.y + g.max.y) / 2, (g.min.z + g.max.z) / 2);
  door.visible = false;
  greyScene.add(door);
  greyDoors.set(f.id, door);
}
sim.events.on('gate', ({ fortId, closed, seal }: GameEvents['gate']) => {
  if (seal && !closed) inkWorld.setSealOpen?.(fortId);
  else inkWorld.setGateClosed?.(fortId, closed);
  const door = greyDoors.get(fortId);
  if (door) door.visible = closed;
});
const greyChars: CharacterRenderer = new GreyboxCharacters();
greyChars.init(greyScene);
const greyFog = greyScene.fog as THREE.FogExp2 | null;
const greyFogDensity = greyFog?.density ?? 0.002;
let greybox = params.get('grey') === '1';

let slowT = 0;
let slowScale = 1;
sim.events.on('timeScale', (e: GameEvents['timeScale']) => {
  slowScale = e.scale;
  slowT = e.duration;
});

// ------------------------------------------------------------------------------------------- cameras & input
const fly = new FlyCamera();
fly.speed = 22;
const tpc = new ThirdPersonCamera();
// Pointer lock is refused in headless browsers: swallow that rejection instead of surfacing a page error.
const reqLock = stage.canvas.requestPointerLock.bind(stage.canvas);
stage.canvas.requestPointerLock = ((opts?: unknown) => {
  const p = (reqLock as (o?: unknown) => Promise<void> | undefined)(opts);
  p?.catch?.(() => {});
  return p;
}) as typeof stage.canvas.requestPointerLock;
const input = new Input(stage.canvas);
const flySource = {
  get yaw() {
    return fly.yaw;
  },
  get pitch() {
    return fly.pitch;
  },
  get position() {
    return fly.position;
  },
  forward: () => dirFromYawPitch(fly.yaw, fly.pitch),
};
input.camera = flySource;
let showLabels = true;
let showFindings = params.get('v') === '1';
let overview = false;

function ground(x: number, z: number): number {
  return sim.physics.groundHeight(x, z).y;
}
function terrainMax(x: number, z: number, r = 4): number {
  return terrainMaxAt(sim.physics, x, z, r);
}
function lookAt(pos: Vec3, target: Vec3): void {
  // never start a view inside the hillside
  fly.position = { ...pos, y: Math.max(pos.y, terrainMax(pos.x, pos.z) + 3) };
  const dx = target.x - fly.position.x;
  const dy = target.y - fly.position.y;
  const dz = target.z - fly.position.z;
  fly.yaw = Math.atan2(dx, dz);
  fly.pitch = Math.atan2(dy, Math.hypot(dx, dz));
  fly.fly({ x: 0, y: 0 }, 0, 0);
}
const VIEWS: Record<number, [number, number, number]> = {
  1: [35, 38, -62],
  2: [-60, 45, -75],
  3: [70, 40, -55],
  4: [-75, 40, -30],
  5: [-60, 45, -75],
  6: [-30, 35, -55],
  7: [40, 40, -70],
  8: [-70, 45, -60],
};
function regionView(i: number): void {
  const r = regions[i];
  if (!r) return;
  overview = false;
  const gy = ground(r.focus.x, r.focus.z);
  // the ascent's stops are looked at from down the run (south) and above
  const [ox, oy, oz] = isAscent ? [-14, 26, -38] : VIEWS[r.id];
  lookAt({ x: r.focus.x + ox, y: gy + oy, z: r.focus.z + oz }, { x: r.focus.x, y: gy + 2, z: r.focus.z });
}
function goRegion(i: number): void {
  regionView(i);
  if (playing) {
    // teleport the player onto walkable ground at the region (looked at from above)
    const r = regions[i];
    const spot = placeWalker(level, sim.physics, { position: { x: r.focus.x, y: ground(r.focus.x, r.focus.z) + 60, z: r.focus.z - 1 }, yaw: 0, pitch: -1.5 });
    player.teleport(spot.pos, sim.context(emptyInput(), FIXED_DT), spot.yaw);
    tpc.snap(spot.pos, spot.yaw);
  }
}
function goOverview(): void {
  if (playing) togglePlay();
  overview = true;
  if (isAscent) lookAt({ x: 0, y: 420, z: -520 }, { x: 0, y: 30, z: 0 });
  else lookAt({ x: 0, y: 560, z: -560 }, { x: 0, y: 0, z: 40 });
}
function togglePlay(): void {
  if (playing) {
    setPlaying(false);
    input.camera = flySource;
    // fly from just behind the player's camera
    lookAt({ ...tpc.position }, { ...tpc.target });
    return;
  }
  const spot = placeWalker(level, sim.physics, fly);
  setPlaying(true);
  player.teleport(spot.pos, sim.context(emptyInput(), FIXED_DT), spot.yaw);
  tpc.snap(spot.pos, spot.yaw);
  input.camera = tpc;
  overview = false;
}

const regionKeys: Record<string, number> = { Digit1: 1, Digit2: 2, Digit3: 3, Digit4: 4, Digit5: 5, Digit6: 6, Digit7: 7, Digit8: 8 };
window.addEventListener('keydown', (e) => {
  if (e.repeat) return; // discrete toggles only fire once per press
  if (regionKeys[e.code]) {
    // left hand: 1–5, Shift+1 / Shift+2 / Shift+3 = regions 6 / 7 / 8 (6–8 kept as aliases)
    const n = e.shiftKey && regionKeys[e.code] <= 3 ? regionKeys[e.code] + 5 : regionKeys[e.code];
    goRegion(n - 1);
  } else if (e.code === 'KeyM' && isAscent) toggleMap();
  else if (e.code === 'KeyG' || e.code === 'KeyM') goOverview();
  else if (e.code === 'KeyB') greybox = !greybox;
  else if (e.code === 'KeyV') showFindings = !showFindings;
  else if (e.code === 'KeyT') showLabels = !showLabels;
  else if (e.code === 'Tab') {
    e.preventDefault();
    togglePlay();
  }
});

// the ascent's route map (M; ?map=1 opens it), drawn from the layout table
const mapCanvas = document.createElement('canvas');
mapCanvas.style.cssText = 'position:fixed;inset:0;z-index:5;display:none';
document.body.appendChild(mapCanvas);
function toggleMap(on = mapCanvas.style.display === 'none'): void {
  mapCanvas.style.display = on ? 'block' : 'none';
  // ?map=open: the opening stretch (spawn → the first fort) drawn from the built level; otherwise the route map
  if (on && params.get('map') === 'open') drawOpeningMap(mapCanvas, window.innerWidth, window.innerHeight, level);
  else if (on) drawAscentMap(mapCanvas, window.innerWidth, window.innerHeight, ASCENT);
}
if (isAscent && (params.get('map') === '1' || params.get('map') === 'open')) toggleMap(true);

const view = params.get('view');
const camParam = params.get('cam')?.split(',').map(Number);
if (camParam && camParam.length === 6 && camParam.every(Number.isFinite)) lookAt({ x: camParam[0], y: camParam[1], z: camParam[2] }, { x: camParam[3], y: camParam[4], z: camParam[5] });
else if (view === 'M' || view === 'G') goOverview();
else if (view && Number(view) >= 1) regionView(Number(view) - 1);
else {
  const p = level.spawns.player;
  lookAt({ x: p.x - 8, y: p.y + 10, z: p.z - 14 }, { x: p.x + 5, y: p.y + 4, z: p.z + 40 });
}
if (params.get('play') === '1' || params.get('walk') === '1') {
  togglePlay();
  // &at=x,z[,yawDeg]: start the player there (on the highest standable surface)
  const at = params.get('at')?.split(',').map(Number);
  if (at && at.length >= 2 && at.every(Number.isFinite)) {
    const yaw = ((at[2] ?? 0) * Math.PI) / 180;
    const pos = { x: at[0], y: sim.physics.groundHeight(at[0], at[1]).y + 0.02, z: at[1] };
    player.teleport(pos, sim.context(emptyInput(), FIXED_DT), yaw);
    tpc.snap(pos, yaw);
  }
}

const counts = (() => {
  const ninjas = level.spawns.enemies.filter((e) => e.kind === 'ninja');
  return `${level.solids.length} solids · ${level.zones.length} zones · ${level.decor.length} decor · ${ninjas.length} ninjas in ${new Set(ninjas.map((n) => n.groupId)).size} groups · ${level.forts.length} forts · ${level.checkpoints.length} checkpoints`;
})();

const panel = pocOverlay(isAscent ? 'World Construction — the ascent' : 'World Construction — the river valley', [
  `<b>${level.name}</b> (seed ${seed}, built in ${buildMs.toFixed(0)} ms): ${counts}.`,
  'Validator: <b>V</b> runs it and lists its findings (not on the load path).',
  isAscent
    ? '<b>Tab</b>: play ↔ fly. Play = the real game on the ascent (ink renderers, HUD, every squad and the four bosses — each a shogun stand-in until its module lands, arena gates); you start where the camera looks.'
    : '<b>Tab</b>: play ↔ fly. Play = the real game here (ink renderers, HUD, ninja squads, both shoguns, fort gates); you start where the camera looks.',
  'Play: W A S D move · mouse look (click to capture, Esc releases) · Space jump (jump onto a wall or tree to climb it) · sword: left click (hold to charge) · dodge: Shift (hold: sprint) · sneak: C / Ctrl · shuriken: E · assassinate: left click when prompted · lock-on: Q · abilities when unlocked: X Berserk, R Fire, F Phase',
  'Fly: W A S D move · mouse look · Space up · C down · hold Shift fast',
  isAscent
    ? 'Stops: 1–5 (spawn grove · toll camp · shrine alley · mirror pond · lantern court) · Shift+1 / Shift+2 / Shift+3 = 6 thousand gates · 7 sunken shrine · 8 hilltop temple (in play mode these teleport the player) · G: overview · M: the route map'
    : 'Regions: 1–5 (village · river · pine terraces · bamboo cliffs · Heron Gate) · Shift+1 / Shift+2 / Shift+3 = 6 gorge · 7 plateau · 8 Kurokawa Keep (in play mode these teleport the player) · G: whole-valley overview',
  'B: greybox view with markers + labels (T toggles labels) · V: validator findings',
  'Greybox markers: black post = start · blue post = checkpoint · red cone = ninja (line = patrol) · gold block = shogun / boss · yellow box = fort / arena · orange = courtyard · green = entrance.',
  `URL: ${isAscent ? '?level=ascent (&map=1), ' : ''}?view=1…8 or G, &cam=x,y,z,lookX,lookY,lookZ, &play=1 (&at=x,z[,yawDeg], &ghost=1: nobody targets him), &grey=1, &v=1, &seed=N, &clean=1 (panel hidden)`,
]);
if (params.get('clean') === '1') panel.classList.add('hidden');

// ------------------------------------------------------------------------------------------- loop
const prevPos = new Map<number, Vec3>();
let last = performance.now();
let acc = 0;
const frame = (now: number) => {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const look = input.takeLook(dt);
  tpc.zoom(input.takeWheel());
  acc += dt;
  let flyInput = null as ReturnType<Input['sample']> | null;
  while (acc >= FIXED_DT) {
    const i = input.sample(FIXED_DT);
    if (!playing) flyInput = i;
    let scale = 1;
    if (slowT > 0) {
      slowT -= FIXED_DT;
      scale = slowScale;
    }
    for (const a of sim.actors) prevPos.set(a.id, { ...a.pos });
    sim.step(playing ? i : emptyInput(), FIXED_DT * scale);
    gates.step();
    acc -= FIXED_DT;
  }
  const alpha = acc / FIXED_DT;
  const views: CharacterView[] = sim.actors.map((a) => {
    const v = a.view();
    const p = prevPos.get(a.id);
    if (p) v.pos = { x: p.x + (v.pos.x - p.x) * alpha, y: p.y + (v.pos.y - p.y) * alpha, z: p.z + (v.pos.z - p.z) * alpha };
    return v;
  });
  if (playing) {
    tpc.look(look.x, look.y);
    const pv = views.find((v) => v.id === player.id);
    tpc.shake = greybox ? { x: 0, y: 0, z: 0 } : vfx.shakeOffset();
    if (pv) tpc.follow(pv.pos, dt, sim.physics);
    stage.applyCamera(tpc);
  } else {
    const i = flyInput ?? input.sample(0);
    fly.look(look.x, look.y);
    const up = (i.down.jump ? 1 : 0) - (i.down.sneak ? 1 : 0);
    fly.fly(i.move, up, dt, i.down.dodge || i.down.sprint);
    if (i.move.x || i.move.y || up) overview = false;
    stage.applyCamera(fly);
  }
  const t = sim.time;
  if (greybox) {
    if (greyFog) greyFog.density = overview ? greyFogDensity * 0.15 : greyFogDensity;
    greyChars.sync(views, dt, t);
    greyWorld.update(stage.camera, t, dt);
    stage.renderer.render(greyScene, stage.camera);
  } else {
    // the overview camera is ≈ 800 m out: thin the valley mist there so the whole map reads
    if (inkFog) inkFog.density = overview ? inkFogDensity * 0.12 : inkFogDensity;
    inkChars.sync(views, dt, t);
    inkChars.syncProjectiles(sim.projectiles.map((p) => p.view()), dt, t);
    vfx.update(dt, views, t);
    inkWorld.update(stage.camera, t, dt, views);
    post.render(stage.renderer, inkScene, stage.camera, t);
  }
  const ctx = stage.beginOverlay();
  if (!greybox) {
    vfx.drawScreen(ctx, stage.width, stage.height, t, stage.project);
    if (playing) {
      hud.update(dt, buildHudView(sim.actors, sim.player, false));
      hud.draw(ctx, stage.width, stage.height, t, stage.project);
    }
  }
  drawOverlay(ctx);
  requestAnimationFrame(frame);
};
requestAnimationFrame(frame);

// ------------------------------------------------------------------------------------------- overlay labels
function drawOverlay(ctx: CanvasRenderingContext2D): void {
  ctx.textAlign = 'center';
  const placed: { x: number; y: number; w: number }[] = [];
  const label = (p: Vec3, text: string, color = '#151515', bold = false) => {
    const s = stage.project(p);
    if (!s.visible) return;
    ctx.font = bold ? 'bold 14px Georgia, serif' : '11px ui-monospace, monospace';
    const w = ctx.measureText(text).width + 8;
    // declutter: nudge a label up until it clears the ones already drawn this frame
    let y = s.y;
    for (let tries = 0; tries < 6 && placed.some((r) => Math.abs(r.x - s.x) < (r.w + w) / 2 && Math.abs(r.y - y) < 18); tries++) y -= 19;
    placed.push({ x: s.x, y, w });
    ctx.fillStyle = 'rgba(242,238,228,0.8)';
    ctx.fillRect(s.x - w / 2, y - 13, w, 17);
    ctx.fillStyle = color;
    ctx.fillText(text, s.x, y);
  };
  // region names in the overview (both views); everything else only in the greybox view
  if (showLabels && (greybox || overview)) {
    const camP = stage.camera.position;
    for (const r of regions.filter((rr) => overview || Math.hypot(rr.focus.x - camP.x, rr.focus.z - camP.z) < 220)) label({ x: r.focus.x, y: ground(r.focus.x, r.focus.z) + (overview ? 40 : 22), z: r.focus.z }, `${r.id} · ${r.name}`, '#151515', true);
    if (greybox && !overview) {
      const seen = new Set<number>();
      for (const e of level.spawns.enemies) {
        if (e.kind === 'shogun') label({ ...e.pos, y: e.pos.y + 4 }, `${(bossOf(e) ?? 'shogun').toUpperCase()} ${e.id} (${isAscent ? 'arena' : 'fort'} ${e.fortId})`, '#8a6400');
        else if (!seen.has(e.groupId)) {
          seen.add(e.groupId);
          label({ ...e.pos, y: e.pos.y + 3 }, `group ${e.groupId}`, '#b01010');
        }
      }
      for (const c of level.checkpoints) label({ ...c.pos, y: c.pos.y + 4.6 }, `CP ${c.id}`, '#1d4f9a');
      label({ ...level.spawns.player, y: level.spawns.player.y + 4.6 }, 'START', '#151515');
    }
  }
  if (showFindings) {
    ctx.textAlign = 'left';
    ctx.font = '12px ui-monospace, monospace';
    const findings = findingsOf();
    const lines = findings.length ? [`${findings.length} validator finding(s) (validated in ${validateMs.toFixed(0)} ms):`, ...findings.slice(0, 40)] : [`the validator: 0 findings — the level is valid (validated in ${validateMs.toFixed(0)} ms).`];
    const w = Math.min(stage.width - 24, 900);
    ctx.fillStyle = 'rgba(242,238,228,0.92)';
    ctx.fillRect(12, stage.height - 18 * lines.length - 20, w, 18 * lines.length + 8);
    ctx.fillStyle = findings.length ? '#a01010' : '#1d5a1d';
    lines.forEach((l, i) => ctx.fillText(l.slice(0, 130), 18, stage.height - 18 * lines.length - 4 + i * 18));
  }
}
