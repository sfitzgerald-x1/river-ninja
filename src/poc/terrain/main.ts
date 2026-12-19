// POC: World Terrain — the river valley built with the landform hook (src/world/landforms.ts): strata terraces with rock
// faces, outcrops, gullies with fallen-log bridges, slot ravines, boulder fields, a rocky river with stepping stones.
// Fly mode: a free camera. Play mode (Tab): the real player motor on this level (no enemies: a terrain playground).
// L rebuilds the valley with the landforms off / on (same camera) · O draws the sites (keep-outs) and slope bands.
// ?level=ascent: THE ASCENT's relief (src/world/relief.ts) built to the structures coder's layout table, with stop and
// path markers until the assembly exists; O cycles the overlays: slopes + keep-outs → biome → bypass floods.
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
import { ascent1ADraft, ascentJourneyDraft } from '../../world/relief.draft';
// DRAFT: the structures coder's cut-1A points until layout v0.7 lands (then back to `ASCENT`)
// (?level=journey: the journey's draft — leg 2's pilot, legs 3–4 moved north 216 m and up 6 m)
const ASCENT = new URLSearchParams(location.search).get('level') === 'journey' ? ascentJourneyDraft() : ascent1ADraft();
import { buildAscentPreview, bypassAnalysis, layoutSites, sealBoxes, type AscentPreview, type BiomeKind } from '../../world/relief';

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') ?? 1) || 1;
const stage = createStage();
const ascentMode = params.get('level') === 'ascent' || params.get('level') === 'journey';
const sites = ascentMode ? layoutSites(ASCENT) : valleySites();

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
  /** Per overlay mode (1 slopes + keep-outs, 2 biome, 3 bypass floods): its mesh in the ink and the greybox scene. */
  overlays: THREE.Mesh[][];
  metrics: ReturnType<typeof terrainMetrics>;
  preview: AscentPreview | null;
}
const worlds = new Map<boolean, World>();

/** The layout's paths (red lines 0.4 m over the ground) and its stops (poles 8 m tall) until the assembly draws them. */
function ascentMarkers(level: Level): THREE.Group {
  const hf = new Heightfield(level.terrain);
  const g = new THREE.Group();
  const mat = new THREE.LineBasicMaterial({ color: 0xb3261e });
  for (const p of ASCENT.paths) {
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k + 1 < p.points.length; k++) {
      const [ax, ay, az] = p.points[k];
      const [bx, by, bz] = p.points[k + 1];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)));
      for (let j = 0; j <= n; j++) {
        const x = ax + ((bx - ax) * j) / n;
        const z = az + ((bz - az) * j) / n;
        pts.push(new THREE.Vector3(x, Math.max(hf.height(x, z), ay + ((by - ay) * j) / n) + 0.4, z));
      }
    }
    g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat));
  }
  const pole = new THREE.CylinderGeometry(0.25, 0.25, 8, 6);
  for (const s of ASCENT.stops) {
    const m = new THREE.Mesh(pole, new THREE.MeshBasicMaterial({ color: s.boss ? 0xb3261e : 0x151515 }));
    m.position.set(s.centre[0], hf.height(s.centre[0], s.centre[1]) + 4, s.centre[1]);
    g.add(m);
  }
  return g;
}

type Rgb = [number, number, number];
const BIOME_RGB: Record<BiomeKind, Rgb> = { sakura: [0.98, 0.65, 0.78], summer: [0.2, 0.62, 0.25], bamboo: [0.55, 0.8, 0.3], cedar: [0.1, 0.38, 0.2], pine: [0.25, 0.5, 0.45], maple: [0.92, 0.42, 0.15], meadow: [0.85, 0.85, 0.5], rock: [0.45, 0.42, 0.4], none: [1, 1, 1] };
const FLOOD_RGB: Rgb[] = [[0.95, 0.55, 0.1], [0.2, 0.55, 0.95], [0.75, 0.25, 0.85]];
/** The overlay colour at vertex i / (x, z) for a mode, or null (not drawn). */
function overlayColour(mode: number, level: Level, preview: AscentPreview | null, hf: Heightfield, sd: Float32Array, floods: Uint8Array[]) {
  return (i: number, x: number, z: number): Rgb | null => {
    if (mode === 1) {
      if (preview && preview.info.pathD[i] < 0) return [0.15, 0.2, 0.75];
      const s = hf.slopeDeg(x, z);
      return sd[i] <= 0 ? [0.32, 0.32, 0.36] : s <= 35 ? [0.25, 0.72, 0.3] : s <= 50 ? [0.95, 0.8, 0.15] : [0.85, 0.15, 0.12];
    }
    if (mode === 2 && preview) {
      const b = preview.biome(x, z);
      if (b.kind === 'none') return null;
      const c = BIOME_RGB[b.kind];
      const k = 0.55 + 0.45 * b.density;
      return [c[0] * k, c[1] * k, c[2] * k];
    }
    if (mode === 3) {
      for (let k = floods.length - 1; k >= 0; k--) if (floods[k][i]) return FLOOD_RGB[k % FLOOD_RGB.length];
      return null;
    }
    void level;
    return null;
  };
}

/** One overlay mode draped 0.25 m over the terrain: 1 sites (grey) + paths (blue) + slope bands (green ≤ 35°, yellow
 *  35–50°, red > 50°), 2 the biome, 3 the bypass floods (one colour per arena: where a player gets without the path). */
function slopeOverlay(level: Level, mode = 1, preview: AscentPreview | null = null): THREE.Mesh {
  const t = level.terrain;
  const hf = new Heightfield(t);
  const sd = siteField(t, sites);
  const floods = mode === 3 && preview ? bypassAnalysis(level, ASCENT, preview.info).map((b) => b.mask) : [];
  const colour = overlayColour(mode, level, preview, hf, sd, floods);
  const pos = new Float32Array(t.cols * t.rows * 3);
  const col = new Float32Array(t.cols * t.rows * 3);
  const skip = new Uint8Array(t.cols * t.rows);
  for (let r = 0; r < t.rows; r++)
    for (let c = 0; c < t.cols; c++) {
      const i = r * t.cols + c;
      const x = t.originX + c * t.cellSize;
      const z = t.originZ + r * t.cellSize;
      pos.set([x, t.heights[i] + 0.25, z], i * 3);
      const rgb = colour(i, x, z);
      col.set(rgb ?? [1, 1, 1], i * 3);
      if (!rgb) skip[i] = 1;
    }
  const idx: number[] = [];
  for (let r = 0; r + 1 < t.rows; r++)
    for (let c = 0; c + 1 < t.cols; c++) {
      const i = r * t.cols + c;
      if (skip[i] && skip[i + 1] && skip[i + t.cols] && skip[i + t.cols + 1]) continue;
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
  const preview = ascentMode ? buildAscentPreview(ASCENT, seed, { landforms: on, unsplitRiver: params.get('water') === 'unsplit' }) : null;
  const level = preview?.level ?? buildRiverValley(seed, on ? { landforms: valleyLandforms } : {});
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
  const overlays: THREE.Mesh[][] = [];
  const modes = ascentMode ? [1, 2, 3] : [1];
  for (const m of modes) {
    const a = slopeOverlay(level, m, preview);
    const b = new THREE.Mesh(a.geometry, a.material);
    b.renderOrder = a.renderOrder;
    ink.add(a);
    grey.add(b);
    overlays.push([a, b]);
  }
  if (preview) for (const sc of [ink, grey]) sc.add(ascentMarkers(level));
  const w: World = { on, level, buildMs, findings, sim, player, ink, grey, inkChars, greyChars, inkWorld, greyWorld, overlays, metrics: terrainMetrics(level, sites), preview };
  worlds.set(on, w);
  return w;
}

let landforms = params.get('lf') !== '0';
let world = buildWorld(landforms);
let greybox = params.get('grey') === '1';
/** 0 off, then 1…n (O cycles). */
let overlayMode = Number(params.get('ov') ?? 0) || 0;
const OVERLAY_NAMES = ['off', 'slopes + keep-outs (grey) + paths (blue)', 'biome (bamboo, cedar, pine, maple, meadow, rock)', 'bypass floods: where a player gets from each arena without the path'];
let playing = false;
const post = new InkPost();
stage.onResize((w, h, dpr) => post.setSize(w, h, dpr));

// the showcase spots come from the landformed valley (built on demand when the page starts with landforms off)
const shown = (worlds.get(true) ?? null)?.level;
let showcase: (LandformFeature | null)[] = [];
function showcases(): void {
  if (ascentMode) {
    const st = (id: string) => ASCENT.stops.find((s) => s.id === id)!;
    const spot = (name: string, x: number, z: number, tx: number, tz: number): LandformFeature => ({ kind: 'outcrop', name, x, z, y: 0, tx, tz, note: '' });
    const pond = ASCENT.pond;
    const cq = ASCENT.closeQuarters.find((c) => c.name.includes('ravine'));
    const a3 = st('A3');
    showcase = [
      spot('the lower valley from the spawn grove', st('spawn').centre[0], st('spawn').centre[1] + 30, st('A1').centre[0], st('A1').centre[1]),
      spot('the pond shelf and its island', pond.centre[0] + pond.rx * 0.9, pond.centre[1] - pond.rz * 0.2, pond.island.centre[0], pond.island.centre[1]),
      spot('the slot ravine (the thousand gates)', cq ? (cq.lane.x0 + cq.lane.x1) / 2 : 41, cq ? cq.lane.z0 - 14 : 72, cq ? (cq.lane.x0 + cq.lane.x1) / 2 : 41, cq ? cq.lane.z1 : 100),
      spot('the cascade gorge past the sunken shrine', a3.centre[0] + 6, a3.centre[1] - 50, 84, 150),
      spot('the hilltop temple from the great stair', 40, 160, 0, 244),
      spot('the A1 → pond climb (bands)', -10, -120, -38, -70),
    ];
    const free = (worlds.get(true) ?? world)?.preview?.info.cuts.find((c) => c.name.includes('free'));
    if (free) {
      const L = free.lane;
      const mx = (L.x0 + L.x1) / 2;
      const mz = (L.z0 + L.z1) / 2;
      showcase.push(free.axis === 'z' ? spot('the free slot cut', mx + 9, L.z0 - 14, mx, mz) : spot('the free slot cut', L.x0 - 14, mz + 9, mx, mz));
    } else showcase.push(null);
    // v3: each seal line from inside its arena (8), a fall with its rock work (9), an opener line (0 / Shift+0)
    const pi = (worlds.get(true) ?? world)?.preview?.info;
    const seals = pi ? sealBoxes(ASCENT, pi) : [];
    const sealSpot = (id: string, name: string) => {
      const sb = seals.find((q) => q.arena === id);
      if (!sb) return null;
      const s = sb.at;
      return spot(name, s.x - s.dx * 22 + s.dz * 8, s.z - s.dz * 22 - s.dx * 8, s.x + s.dx * 6, s.z + s.dz * 6);
    };
    showcase.push(sealSpot('A1', "A1's seal line from inside the toll camp"), sealSpot('A2', "A2's seal line from the lantern court"), sealSpot('A3', "A3's seal line from the sunken shrine"));
    const fw = pi?.fallWork.find((f) => f.pieces > 2) ?? pi?.fallWork[0];
    showcase.push(fw ? spot(`the rock work at the ${fw.drop.toFixed(0)} m fall`, fw.x - 16, fw.z - 20, fw.x, fw.z - 3) : null);
    const op = pi?.openers[0];
    showcase.push(op ? spot(`the opener at ${op.name} (runnable face → grab ledge)`, (op.face.x0 + op.face.x1) / 2 - 10, (op.face.z0 + op.face.z1) / 2 - 12, op.ledge.x, op.ledge.z) : null);
    return;
  }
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
  if (ascentMode) lookAt({ x: 30, y: 150, z: -400 }, { x: 0, y: 40, z: 120 });
  else lookAt({ x: 0, y: 430, z: -470 }, { x: 0, y: 0, z: 20 });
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

const keys: Record<string, number> = { Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3, Digit5: 4, Digit6: 5, Digit7: 6, Digit8: 7, Digit9: 8, Digit0: 9 };
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (keys[e.code] !== undefined) goShowcase(ascentMode ? (e.shiftKey ? keys[e.code] + 10 : keys[e.code]) : e.shiftKey && keys[e.code] === 0 ? 5 : keys[e.code]);
  else if (e.code === 'KeyG') goOverview();
  else if (e.code === 'KeyB') greybox = !greybox;
  else if (e.code === 'KeyO') {
    overlayMode = (overlayMode + 1) % (world.overlays.length + 1);
    updatePanel();
  }
  else if (e.code === 'KeyL') toggleLandforms();
  else if (e.code === 'Tab') {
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
  if (ascentMode && world.preview) {
    const pv = world.preview;
    panel = pocOverlay('World Terrain — THE ASCENT relief', [
      `<b>Landforms ${landforms ? 'ON' : 'OFF'}</b> (L) · seed ${seed} · built in ${world.buildMs.toFixed(0)} ms (relief ${pv.ms.relief.toFixed(0)} · landforms ${pv.ms.landforms.toFixed(0)} · water ${pv.ms.water.toFixed(0)}) · validator: <b>${world.findings.length ? `${world.findings.length} finding(s)` : 'valid'}</b>`,
      `Shelves: ${pv.info.bands.map((b) => `${b.lo}→${b.hi}`).join(' · ')} m (sheer bands between them; only the paths climb) · markers: red line = the layout's paths, poles = stops`,
      `Overlay (<b>O</b> cycles): <b>${OVERLAY_NAMES[overlayMode]}</b>`,
      '<b>Tab</b>: fly ↔ play (the real player, starting where the camera looks)',
      'Play (terrain playground: no enemies, no combat here): W A S D move · mouse look (click to capture, Esc releases) · Space jump (jump onto walls / rocks to climb; double jump in the air; jump into a wall, Space again to wall-kick) · Shift tap dodge roll, hold Shift sprint · C or Ctrl sneak (slide when sprinting) · in the game also: left click sword · E shuriken · Q lock-on · X / R / F abilities',
      'Fly: W A S D move · mouse look · Space up · C down · hold Shift fast',
      `Showcases (1–9, 0, Shift+1 …): ${showcase.map((f, k) => `${k === 9 ? 0 : k > 9 ? `⇧${k - 9}` : k + 1} ${f?.name ?? '—'}`).join(' · ')} · G overview from the south`,
      'URL: ?level=ascent &view=1…7 or G, &lf=0, &ov=1…3, &grey=1, &play=1 (&at=x,z[,yawDeg]), &cam=x,y,z,lookX,lookY,lookZ, &clean=1, &water=unsplit (the river as ONE record, as cut 0: the BEFORE of the fold)',
    ]);
    if (params.get('clean') === '1') panel.classList.add('hidden');
    return;
  }
  panel = pocOverlay('World Terrain — landforms', [
    `<b>Landforms ${landforms ? 'ON' : 'OFF'}</b> (L to rebuild ${landforms ? 'without' : 'with'} them) · seed ${seed} · built in ${world.buildMs.toFixed(0)} ms${info ? ` (hook ${(info.ms.shape + info.ms.rocks).toFixed(0)} ms)` : ''} · validator: <b>${world.findings.length ? `${world.findings.length} finding(s)` : 'valid'}</b>`,
    `Hook solids: ${counts}. Largest flat empty meadow ${m.flat.size} m · 45–52° band ${pct(m.bands[3])} of the ground outside sites (${SLOPE_BANDS.map((b, i) => `${b.name} ${pct(m.bands[i])}`).join(' · ')})`,
    '<b>Tab</b>: fly ↔ play (the real player, starting where the camera looks)',
    'Play (terrain playground: no enemies, no combat here): W A S D move · mouse look (click to capture, Esc releases) · Space jump (jump onto walls / rocks to climb; double jump in the air; jump into a wall, Space again to wall-kick) · Shift tap dodge roll, hold Shift sprint · C or Ctrl sneak (slide when sprinting) · in the game also: left click sword · E shuriken · Q lock-on · X / R / F abilities',
    'Fly: W A S D move · mouse look · Space up · C down · hold Shift fast',
    `Showcases (1–5, Shift+1 = 6): 1 ${showcase[0]?.name ?? '—'} · 2 ${showcase[1]?.name ?? '—'} · 3 ${showcase[2]?.name ?? '—'} · 4 ${showcase[3]?.name ?? '—'} · 5 ${showcase[4]?.name ?? '—'} · 6 ${showcase[5]?.name ?? '—'} · G overview`,
    '<b>L</b> landforms on / off (same camera) · <b>O</b> overlay on / off: grey = sites (keep-outs), green ≤ 35°, yellow 35–50°, red > 50° · <b>B</b> greybox view',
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
  world.overlays.forEach((pair, k) => pair.forEach((o) => (o.visible = overlayMode === k + 1)));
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
  if (overlayMode || ascentMode) drawLabels(ctx);
  requestAnimationFrame(frame);
};
requestAnimationFrame(frame);

function drawLabels(ctx: CanvasRenderingContext2D): void {
  ctx.textAlign = 'center';
  ctx.font = '11px ui-monospace, monospace';
  if (ascentMode) {
    for (const s of ASCENT.stops) {
      const p = stage.project({ x: s.centre[0], y: s.y + 9, z: s.centre[1] });
      if (!p.visible) continue;
      const text = `${s.id}: ${s.name} (y ${s.y})`;
      const w = ctx.measureText(text).width + 8;
      ctx.fillStyle = 'rgba(242,238,228,0.85)';
      ctx.fillRect(p.x - w / 2, p.y - 13, w, 17);
      ctx.fillStyle = s.boss ? '#a3201a' : '#151515';
      ctx.fillText(text, p.x, p.y);
    }
    if (!overlayMode) return;
  }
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
