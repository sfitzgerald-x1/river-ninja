// POC: World Terrain — the river valley built with the landform hook (src/world/landforms.ts): strata terraces with rock
// faces, outcrops, gullies with fallen-log bridges, slot ravines, boulder fields, a rocky river with stepping stones.
// Fly mode: a free camera. Play mode (Tab / F): the real player motor on this level (no enemies: a terrain playground).
// L rebuilds the valley with the landforms off / on (same camera) · O draws the sites (keep-outs) and slope bands.
import * as THREE from 'three';
import { FlyCamera, ThirdPersonCamera } from '../../core/camera';
import { pocOverlay } from '../../core/canvas';
import type { CharacterView, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GreyboxCharacters, GreyboxWorld } from '../../core/greybox';
import { emptyInput, Input } from '../../core/input';
import { dirFromYawPitch, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { Heightfield } from '../../core/terrain';
import { createStage } from '../../core/three';
import { createPlayer, type Player } from '../../mechanics/player';
import { InkCharacterRenderer } from '../../render/characters';
import { InkPost } from '../../render/ink';
import { InkWorldRenderer } from '../../render/world';
import { buildRiverValley, validateLevel, valleySites } from '../../world';
import { LANDFORM_INFO, LANDFORM_TABLE, siteField, SLOPE_BANDS, terrainMetrics, valleyLandforms, type LandformFeature } from '../../world/landforms';
import { terrainMax as terrainMaxAt, walkerSpot } from '../world/placement';

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') ?? 1) || 1;
const stage = createStage();
const sites = valleySites();

// ------------------------------------------------------------------------------------------- the two valleys
interface World {
  on: boolean;
  level: Level;
  buildMs: number;
  findings: string[];
  sim: Sim;
  player: Player;
  ink: THREE.Scene;
  grey: THREE.Scene;
  inkChars: InkCharacterRenderer;
  greyChars: GreyboxCharacters;
  inkWorld: InkWorldRenderer;
  greyWorld: GreyboxWorld;
  overlays: THREE.Mesh[];
  metrics: ReturnType<typeof terrainMetrics>;
}
const worlds = new Map<boolean, World>();

/** Sites (grey) and slope bands (green ≤ 35°, yellow 35–50°, red > 50°) draped 0.25 m over the terrain. */
function slopeOverlay(level: Level): THREE.Mesh {
  const t = level.terrain;
  const hf = new Heightfield(t);
  const sd = siteField(t, sites);
  const pos = new Float32Array(t.cols * t.rows * 3);
  const col = new Float32Array(t.cols * t.rows * 3);
  for (let r = 0; r < t.rows; r++)
    for (let c = 0; c < t.cols; c++) {
      const i = r * t.cols + c;
      const x = t.originX + c * t.cellSize;
      const z = t.originZ + r * t.cellSize;
      pos.set([x, t.heights[i] + 0.25, z], i * 3);
      const s = hf.slopeDeg(x, z);
      const rgb = sd[i] <= 0 ? [0.32, 0.32, 0.36] : s <= 35 ? [0.25, 0.72, 0.3] : s <= 50 ? [0.95, 0.8, 0.15] : [0.85, 0.15, 0.12];
      col.set(rgb, i * 3);
    }
  const idx: number[] = [];
  for (let r = 0; r + 1 < t.rows; r++)
    for (let c = 0; c + 1 < t.cols; c++) {
      const i = r * t.cols + c;
      idx.push(i, i + t.cols, i + 1, i + 1, i + t.cols, i + t.cols + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide }));
  m.renderOrder = 5;
  return m;
}

function buildWorld(on: boolean): World {
  const t0 = performance.now();
  const level = buildRiverValley(seed, on ? { landforms: valleyLandforms } : {});
  const buildMs = performance.now() - t0;
  const findings = validateLevel(level);
  const sim = new Sim(level);
  const player = createPlayer({ spawn: level.spawns.player, yaw: level.spawns.playerYaw });
  const ink = worlds.size ? new THREE.Scene() : stage.scene;
  const grey = new THREE.Scene();
  const inkWorld = new InkWorldRenderer();
  inkWorld.init(level, ink, stage.renderer);
  const greyWorld = new GreyboxWorld();
  greyWorld.init(level, grey, stage.renderer);
  const inkChars = new InkCharacterRenderer();
  inkChars.init(ink);
  const greyChars = new GreyboxCharacters();
  greyChars.init(grey);
  const overlays = [slopeOverlay(level), slopeOverlay(level)];
  ink.add(overlays[0]);
  grey.add(overlays[1]);
  const w: World = { on, level, buildMs, findings, sim, player, ink, grey, inkChars, greyChars, inkWorld, greyWorld, overlays, metrics: terrainMetrics(level, sites) };
  worlds.set(on, w);
  return w;
}

let landforms = params.get('lf') !== '0';
let world = buildWorld(landforms);
let greybox = params.get('grey') === '1';
let showOverlay = params.get('ov') === '1';
let playing = false;
const post = new InkPost();
stage.onResize((w, h, dpr) => post.setSize(w, h, dpr));

// the showcase spots come from the landformed valley (built on demand when the page starts with landforms off)
const shown = (worlds.get(true) ?? null)?.level;
let showcase: (LandformFeature | null)[] = [];
function showcases(): void {
  const lv = worlds.get(true)?.level ?? shown ?? buildRiverValley(seed, { landforms: valleyLandforms });
  const info = LANDFORM_INFO.get(lv.terrain);
  const feats = info?.features ?? [];
  const first = (...kinds: LandformFeature['kind'][]) => kinds.map((k) => feats.find((f) => f.kind === k)).find(Boolean) ?? null;
  // 5: the biggest flat meadow of the plain valley (now broken up)
  const plain = worlds.get(false)?.level ?? buildRiverValley(seed);
  const flat = terrainMetrics(plain, sites).flat;
  const fy = new Heightfield(plain.terrain).height(flat.x, flat.z);
  showcase = [
    first('outcrop', 'boulder-field'),
    first('terrace'),
    first('log-bridge', 'gully'),
    first('rapids', 'stepping-stones'),
    { kind: 'flat-breaker', name: `the biggest former flat (${flat.size} × ${flat.size} m)`, x: flat.x - 26, z: flat.z - 26, y: fy, tx: flat.x, tz: flat.z, note: '' },
    first('slot-ravine'),
  ];
}
showcases();

// ------------------------------------------------------------------------------------------- cameras & input
const fly = new FlyCamera();
fly.speed = 22;
const tpc = new ThirdPersonCamera();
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
let overview = false;

const ground = (x: number, z: number) => world.sim.physics.groundHeight(x, z).y;
function lookAt(pos: Vec3, target: Vec3, clearance = 2): void {
  fly.position = { ...pos, y: Math.max(pos.y, terrainMaxAt(world.sim.physics, pos.x, pos.z) + clearance) };
  const dx = target.x - fly.position.x;
  const dy = target.y - fly.position.y;
  const dz = target.z - fly.position.z;
  fly.yaw = Math.atan2(dx, dz);
  fly.pitch = Math.atan2(dy, Math.hypot(dx, dz));
  fly.fly({ x: 0, y: 0 }, 0, 0);
}
const eye = Number(params.get('eye') ?? 7);
function goShowcase(k: number): void {
  const f = showcase[k];
  if (!f) return;
  overview = false;
  if (playing) {
    const y = ground(f.x, f.z) + 0.02;
    const yaw = Math.atan2(f.tx - f.x, f.tz - f.z);
    world.player.teleport({ x: f.x, y, z: f.z }, world.sim.context(emptyInput(), FIXED_DT), yaw);
    tpc.snap({ x: f.x, y, z: f.z }, yaw);
  } else lookAt({ x: f.x, y: ground(f.x, f.z) + eye, z: f.z }, { x: f.tx, y: ground(f.tx, f.tz) + 1, z: f.tz });
}
function goOverview(): void {
  if (playing) togglePlay();
  overview = true;
  lookAt({ x: 0, y: 430, z: -470 }, { x: 0, y: 0, z: 20 });
}
function setPlaying(on: boolean): void {
  playing = on;
  const s = world.sim;
  s.actors = s.actors.filter((a) => a !== world.player);
  if (on) s.actors.unshift(world.player);
  s.player = on ? world.player : null;
}
function togglePlay(): void {
  if (playing) {
    setPlaying(false);
    input.camera = flySource;
    lookAt({ ...tpc.position }, { ...tpc.target }, 0.5);
    return;
  }
  const spot = walkerSpot(world.level, world.sim.physics, fly);
  setPlaying(true);
  world.player.teleport(spot.pos, world.sim.context(emptyInput(), FIXED_DT), spot.yaw);
  tpc.snap(spot.pos, spot.yaw);
  input.camera = tpc;
  overview = false;
}
function toggleLandforms(): void {
  const wasPlaying = playing;
  const p = { ...world.player.motor.pos };
  if (playing) setPlaying(false);
  landforms = !landforms;
  world = worlds.get(landforms) ?? buildWorld(landforms);
  if (wasPlaying) {
    setPlaying(true);
    const at = { x: p.x, y: ground(p.x, p.z) + 0.02, z: p.z };
    world.player.teleport(at, world.sim.context(emptyInput(), FIXED_DT), world.player.motor.yaw);
    tpc.snap(at, world.player.motor.yaw);
  }
  updatePanel();
}

const keys: Record<string, number> = { Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3, Digit5: 4, Digit6: 5 };
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (keys[e.code] !== undefined) goShowcase(e.shiftKey && keys[e.code] === 0 ? 5 : keys[e.code]);
  else if (e.code === 'KeyG') goOverview();
  else if (e.code === 'KeyB') greybox = !greybox;
  else if (e.code === 'KeyO') showOverlay = !showOverlay;
  else if (e.code === 'KeyL') toggleLandforms();
  else if (e.code === 'Tab' || (e.code === 'KeyF' && !playing) || (e.code === 'KeyF' && playing)) {
    e.preventDefault();
    togglePlay();
  }
});

// ------------------------------------------------------------------------------------------- start view
const view = params.get('view');
const camParam = params.get('cam')?.split(',').map(Number);
if (camParam && camParam.length === 6 && camParam.every(Number.isFinite)) lookAt({ x: camParam[0], y: camParam[1], z: camParam[2] }, { x: camParam[3], y: camParam[4], z: camParam[5] }, 0.5);
else if (view === 'G') goOverview();
else if (view && Number(view) >= 1) goShowcase(Number(view) - 1);
else goShowcase(0);
if (params.get('play') === '1') {
  togglePlay();
  const at = params.get('at')?.split(',').map(Number);
  if (at && at.length >= 2 && at.every(Number.isFinite)) {
    const yaw = ((at[2] ?? 0) * Math.PI) / 180;
    const pos = { x: at[0], y: ground(at[0], at[1]) + 0.02, z: at[1] };
    world.player.teleport(pos, world.sim.context(emptyInput(), FIXED_DT), yaw);
    tpc.snap(pos, yaw);
  } else if (view && Number(view) >= 1) goShowcase(Number(view) - 1);
}

// ------------------------------------------------------------------------------------------- panel
let panel: HTMLElement | null = null;
const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
function updatePanel(): void {
  panel?.remove();
  const info = LANDFORM_INFO.get(world.level.terrain);
  const m = world.metrics;
  const counts = info ? Object.entries(info.counts).map(([k, v]) => `${v} ${k}`).join(', ') : 'none';
  panel = pocOverlay('World Terrain — landforms', [
    `<b>Landforms ${landforms ? 'ON' : 'OFF'}</b> (L to rebuild ${landforms ? 'without' : 'with'} them) · seed ${seed} · built in ${world.buildMs.toFixed(0)} ms${info ? ` (hook ${(info.ms.shape + info.ms.rocks).toFixed(0)} ms)` : ''} · validator: <b>${world.findings.length ? `${world.findings.length} finding(s)` : 'valid'}</b>`,
    `Hook solids: ${counts}. Largest flat empty meadow ${m.flat.size} m · 45–52° band ${pct(m.bands[3])} of the ground outside sites (${SLOPE_BANDS.map((b, i) => `${b.name} ${pct(m.bands[i])}`).join(' · ')})`,
    '<b>Tab</b> or <b>F</b>: fly ↔ play (the real player, starting where the camera looks)',
    'Play: W A S D move · mouse look (click to capture, Esc releases) · Space jump (jump onto walls / rocks to climb; double jump in the air) · Shift tap dodge roll, hold Shift or X sprint · Ctrl hold / C toggle sneak (slide when sprinting)',
    'Fly: W A S D move · mouse look · Space up · C down · hold Shift fast',
    `Showcases (1–5, Shift+1 = 6): 1 ${showcase[0]?.name ?? '—'} · 2 ${showcase[1]?.name ?? '—'} · 3 ${showcase[2]?.name ?? '—'} · 4 ${showcase[3]?.name ?? '—'} · 5 ${showcase[4]?.name ?? '—'} · 6 ${showcase[5]?.name ?? '—'} · G overview`,
    '<b>L</b> landforms on / off (same camera) · <b>O</b> overlay: grey = sites (keep-outs), green ≤ 35°, yellow 35–50°, red > 50° · <b>B</b> greybox view',
    `Kinds: ${LANDFORM_TABLE.map((r) => r.kind).join(' · ')}`,
    'URL: ?view=1…6 or G, &lf=0 (landforms off), &ov=1 (overlay), &grey=1, &play=1 (&at=x,z[,yawDeg]), &eye=h (showcase camera height), &cam=x,y,z,lookX,lookY,lookZ, &seed=N, &clean=1',
  ]);
  if (params.get('clean') === '1') panel.classList.add('hidden');
}
updatePanel();

// ------------------------------------------------------------------------------------------- loop
const prev = new Map<number, Vec3>();
let last = performance.now();
let acc = 0;
const frame = (now: number) => {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const look = input.takeLook(dt);
  tpc.zoom(input.takeWheel());
  acc += dt;
  let flyInput = null as ReturnType<Input['sample']> | null;
  const sim = world.sim;
  while (acc >= FIXED_DT) {
    const i = input.sample(FIXED_DT);
    if (!playing) flyInput = i;
    for (const a of sim.actors) prev.set(a.id, { ...a.pos });
    sim.step(playing ? i : emptyInput(), FIXED_DT);
    acc -= FIXED_DT;
  }
  const alpha = acc / FIXED_DT;
  const views: CharacterView[] = sim.actors.map((a) => {
    const v = a.view();
    const p = prev.get(a.id);
    if (p) v.pos = { x: p.x + (v.pos.x - p.x) * alpha, y: p.y + (v.pos.y - p.y) * alpha, z: p.z + (v.pos.z - p.z) * alpha };
    return v;
  });
  if (playing) {
    tpc.look(look.x, look.y);
    const pv = views.find((v) => v.id === world.player.id);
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
  for (const o of world.overlays) o.visible = showOverlay;
  const t = sim.time;
  if (greybox) {
    const fog = world.grey.fog as THREE.FogExp2 | null;
    if (fog) fog.density = overview ? 0.0003 : 0.002;
    world.greyChars.sync(views);
    world.greyWorld.update();
    stage.renderer.render(world.grey, stage.camera);
  } else {
    const fog = world.ink.fog as THREE.FogExp2 | null;
    if (fog) fog.density = overview ? 0.0005 : 0.004;
    world.inkChars.sync(views, dt, t);
    world.inkWorld.update(stage.camera, t, dt);
    post.render(stage.renderer, world.ink, stage.camera, t);
  }
  const ctx = stage.beginOverlay();
  if (showOverlay) drawLabels(ctx);
  requestAnimationFrame(frame);
};
requestAnimationFrame(frame);

function drawLabels(ctx: CanvasRenderingContext2D): void {
  ctx.textAlign = 'center';
  ctx.font = '11px ui-monospace, monospace';
  const info = LANDFORM_INFO.get((worlds.get(true) ?? world).level.terrain);
  for (const f of info?.features ?? []) {
    if (f.kind === 'flat-breaker') continue;
    const s = stage.project({ x: f.tx, y: ground(f.tx, f.tz) + 6, z: f.tz });
    if (!s.visible) continue;
    const text = f.name;
    const w = ctx.measureText(text).width + 8;
    ctx.fillStyle = 'rgba(242,238,228,0.8)';
    ctx.fillRect(s.x - w / 2, s.y - 13, w, 17);
    ctx.fillStyle = '#151515';
    ctx.fillText(text, s.x, s.y);
  }
}
