// POC: World Construction — the river valley Level in 3D greybox.
// GreyboxWorld draws terrain / solids / zones / river; this page adds instanced greybox trees & props for the decor,
// markers for spawns, patrols, checkpoints and forts, region labels, the validator report and a walk-mode toggle.
import * as THREE from 'three';
import { FlyCamera, ThirdPersonCamera } from '../../core/camera';
import { pocOverlay } from '../../core/canvas';
import type { Decor, Level, WorldRenderer } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GreyboxCharacters, GreyboxWorld } from '../../core/greybox';
import { Input } from '../../core/input';
import { dirFromYawPitch, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { createStage } from '../../core/three';
import { DemoPlayer } from '../../game/demoPlayer';
import { buildRiverValley, REGIONS, validateLevel } from '../../world';

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') ?? 1) || 1;
const stage = createStage();
const t0 = performance.now();
const level = buildRiverValley(seed);
const buildMs = performance.now() - t0;
const findings = validateLevel(level);
const sim = new Sim(level);

const world: WorldRenderer = new GreyboxWorld();
world.init(level, stage.scene, stage.renderer);
const baseFog = stage.scene.fog as THREE.FogExp2 | null;
const fogDensity = baseFog?.density ?? 0.002;
stage.scene.add(decorMeshes(level));
stage.scene.add(markers(level));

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
let walker: DemoPlayer | null = null;
const chars = new GreyboxCharacters();
chars.init(stage.scene);
let showLabels = true;
let showFindings = params.get('v') === '1';
let overview = false;

function ground(x: number, z: number): number {
  return sim.physics.groundHeight(x, z).y;
}
/** Highest terrain within `r` m of x/z. */
function terrainMax(x: number, z: number, r = 4): number {
  let h = -Infinity;
  for (let dx = -r; dx <= r; dx += r / 2) for (let dz = -r; dz <= r; dz += r / 2) h = Math.max(h, sim.physics.terrainHeight(x + dx, z + dz));
  return h;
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
function goRegion(i: number): void {
  const r = REGIONS[i];
  if (!r) return;
  overview = false;
  const gy = ground(r.focus.x, r.focus.z);
  const views: Record<number, [number, number, number]> = {
    1: [35, 38, -62],
    2: [-60, 45, -75],
    3: [70, 40, -55],
    4: [-75, 40, -30],
    5: [-60, 45, -75],
    6: [-25, 40, -70],
    7: [0, 60, -110],
    8: [-60, 50, -80],
  };
  const [ox, oy, oz] = views[r.id];
  lookAt({ x: r.focus.x + ox, y: gy + oy, z: r.focus.z + oz }, { x: r.focus.x, y: gy + 2, z: r.focus.z });
}
function goOverview(): void {
  overview = true;
  lookAt({ x: 0, y: 560, z: -560 }, { x: 0, y: 0, z: 40 });
}
function toggleWalk(): void {
  if (walker) {
    sim.actors = sim.actors.filter((a) => a !== walker);
    sim.player = null;
    walker = null;
    input.camera = flySource;
    chars.sync([]);
    return;
  }
  const spot = walkerSpot();
  walker = new DemoPlayer(spot.pos, spot.yaw);
  sim.add(walker);
  tpc.snap(walker.pos, spot.yaw);
  input.camera = tpc;
  overview = false;
}

/**
 * Where Tab drops the walker: the ground the fly camera looks at (or under it), searched outward for a spot inside the
 * bounds with slope ≤ 35°, a free body, no hazard / deep water, and a clear third-person camera line; else the level start.
 */
function walkerSpot(): { pos: Vec3; yaw: number } {
  const f = dirFromYawPitch(fly.yaw, fly.pitch);
  const far = { x: fly.position.x + f.x * 400, y: fly.position.y + f.y * 400, z: fly.position.z + f.z * 400 };
  const hit = sim.physics.raycast(fly.position, far);
  const c = hit ? hit.point : fly.position;
  const B = level.bounds;
  const hazards = level.zones.filter((zn) => zn.kind === 'deepWater' || zn.kind === 'killVolume');
  const cam = new ThirdPersonCamera();
  for (let ring = 0; ring <= 40; ring++) {
    const n = ring === 0 ? 1 : 8 + ring * 2;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const x = c.x + Math.cos(a) * ring * 1.5;
      const z = c.z + Math.sin(a) * ring * 1.5;
      if (x < B.min.x + 3 || x > B.max.x - 3 || z < B.min.z + 3 || z > B.max.z - 3) continue;
      const g = sim.physics.groundHeight(x, z, (hit ? hit.point.y : terrainMax(x, z, 0)) + 2);
      if (!g.solid && sim.physics.terrain.slopeDeg(x, z) > 35) continue;
      const pos = { x, y: g.y + 0.02, z };
      const r = 0.35 * 0.9;
      const foot = Math.max(...[[0, 0], [-r, -r], [r, -r], [-r, r], [r, r]].map(([dx, dz]) => sim.physics.groundHeight(x + dx, z + dz, g.y + 0.3).y));
      pos.y = foot + 0.02;
      const body = { min: { x: x - 0.35, y: pos.y, z: z - 0.35 }, max: { x: x + 0.35, y: pos.y + 1.9, z: z + 0.35 } };
      if (!sim.physics.isFree(body)) continue;
      if (hazards.some((zn) => zn.box.min.x < body.max.x && zn.box.max.x > body.min.x && zn.box.min.y < body.max.y && zn.box.max.y > body.min.y && zn.box.min.z < body.max.z && zn.box.max.z > body.min.z)) continue;
      const w = sim.physics.waterAt(x, z);
      if (w && w.surfaceY - pos.y > 0.8) continue;
      // a yaw whose chase camera is not blocked
      for (let yi = 0; yi < 8; yi++) {
        const yaw = fly.yaw + (yi % 2 ? -1 : 1) * Math.ceil(yi / 2) * (Math.PI / 4);
        cam.snap(pos, yaw);
        const t = { x, y: pos.y + 1.5, z };
        const ideal = cam.position;
        if (!sim.physics.raycast(t, { x: ideal.x + (ideal.x - t.x) * 0.15, y: ideal.y + (ideal.y - t.y) * 0.15, z: ideal.z + (ideal.z - t.z) * 0.15 })) return { pos, yaw };
      }
    }
  }
  return { pos: { ...level.spawns.player }, yaw: level.spawns.playerYaw };
}

const regionKeys: Record<string, number> = { Digit1: 1, Digit2: 2, Digit3: 3, Digit4: 4, Digit5: 5, Digit6: 6, Digit7: 7, Digit8: 8 };
window.addEventListener('keydown', (e) => {
  if (e.repeat) return; // discrete toggles only fire once per press
  if (regionKeys[e.code] && !walker) {
    // left hand: 1–5, Shift+1 / Shift+2 / Shift+3 = regions 6 / 7 / 8 (6–8 kept as aliases)
    const n = e.shiftKey && regionKeys[e.code] <= 3 ? regionKeys[e.code] + 5 : regionKeys[e.code];
    goRegion(n - 1);
  } else if ((e.code === 'KeyG' || e.code === 'KeyM') && !walker) goOverview();
  else if (e.code === 'KeyV') showFindings = !showFindings;
  else if (e.code === 'KeyT') showLabels = !showLabels;
  else if (e.code === 'Tab') {
    e.preventDefault();
    toggleWalk();
  }
});

const view = params.get('view');
if (view === 'M' || view === 'G') goOverview();
else if (view && Number(view) >= 1) goRegion(Number(view) - 1);
else {
  const p = level.spawns.player;
  lookAt({ x: p.x - 8, y: p.y + 10, z: p.z - 14 }, { x: p.x + 5, y: p.y + 4, z: p.z + 40 });
}
if (params.get('walk') === '1') toggleWalk();

const counts = (() => {
  const ninjas = level.spawns.enemies.filter((e) => e.kind === 'ninja');
  return `${level.solids.length} solids · ${level.zones.length} zones · ${level.decor.length} decor · ${ninjas.length} ninjas in ${new Set(ninjas.map((n) => n.groupId)).size} groups · ${level.forts.length} fort(s) · ${level.checkpoints.length} checkpoints`;
})();

const panel = pocOverlay('World Construction', [
  `<b>${level.name}</b> (seed ${seed}, built in ${buildMs.toFixed(0)} ms): ${counts}.`,
  `Validator: <b>${findings.length ? `${findings.length} finding(s) — V to list` : 'valid (0 findings)'}</b>`,
  'Fly: W A S D move · mouse look (click to capture, Esc releases) · Space up · C down · hold Shift fast',
  '1–5: jump to a region (1 village · 2 river · 3 pine terraces · 4 bamboo cliffs · 5 Heron Gate) · Shift+1 / Shift+2 / Shift+3: 6 gorge · 7 plateau · 8 keep site · G: whole-valley overview (M, 6–8 also work)',
  'Tab: walk where you look (greybox demo player on the nearest walkable spot, third-person camera, Shift / X sprint, Space jump) · Tab again: fly',
  'V: validator findings · T: labels',
  'Markers: black post = player start · blue post = checkpoint · red cone = ninja (line = patrol) · gold block = shogun · yellow box = fort · orange = courtyard · green = entrance. Blue edges = climbable.',
  'URL: ?view=1…8 or G, &v=1, &walk=1, &seed=N, &clean=1 (panel hidden)',
]);
if (params.get('clean') === '1') panel.classList.add('hidden');

// ------------------------------------------------------------------------------------------- loop
let last = performance.now();
let acc = 0;
const frame = (now: number) => {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const look = input.takeLook(dt);
  input.takeWheel();
  if (walker) {
    tpc.look(look.x, look.y);
    acc += dt;
    while (acc >= FIXED_DT) {
      sim.step(input.sample(FIXED_DT), FIXED_DT);
      acc -= FIXED_DT;
    }
    tpc.follow(walker.pos, dt, sim.physics);
    stage.applyCamera(tpc);
    chars.sync([walker.view()]);
  } else {
    const i = input.sample(dt);
    fly.look(look.x, look.y);
    const up = (i.down.jump ? 1 : 0) - (i.down.sneak ? 1 : 0);
    const fast = i.down.dodge || i.down.sprint;
    fly.fly(i.move, up, dt, fast);
    if (i.move.x || i.move.y || up) overview = false;
    stage.applyCamera(fly);
  }
  if (baseFog) baseFog.density = overview ? fogDensity * 0.15 : fogDensity;
  world.update(stage.camera, now / 1000, dt);
  stage.renderer.render(stage.scene, stage.camera);
  drawOverlay();
  requestAnimationFrame(frame);
};
requestAnimationFrame(frame);

// ------------------------------------------------------------------------------------------- overlay labels
function drawOverlay(): void {
  const ctx = stage.beginOverlay();
  ctx.font = '12px ui-monospace, monospace';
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
  if (showLabels) {
    const camP = stage.camera.position;
    for (const r of REGIONS.filter((rr) => overview || Math.hypot(rr.focus.x - camP.x, rr.focus.z - camP.z) < 220)) label({ x: r.focus.x, y: ground(r.focus.x, r.focus.z) + (overview ? 40 : 22), z: r.focus.z }, `${r.id} · ${r.name}`, '#151515', true);
    if (!overview) {
      const seen = new Set<number>();
      for (const e of level.spawns.enemies) {
        if (e.kind === 'shogun') label({ ...e.pos, y: e.pos.y + 4 }, `SHOGUN ${e.id} (fort ${e.fortId})`, '#8a6400');
        else if (!seen.has(e.groupId)) {
          seen.add(e.groupId);
          label({ ...e.pos, y: e.pos.y + 3 }, `group ${e.groupId}`, '#b01010');
        }
      }
      for (const c of level.checkpoints) label({ ...c.pos, y: c.pos.y + 4.6 }, `CP ${c.id}`, '#1d4f9a');
      label({ ...level.spawns.player, y: level.spawns.player.y + 4.6 }, 'START', '#151515');
    }
    for (const f of level.forts.filter((ff) => !REGIONS.some((r) => r.name === ff.name))) label({ x: (f.bounds.min.x + f.bounds.max.x) / 2, y: f.bounds.max.y + 4, z: (f.bounds.min.z + f.bounds.max.z) / 2 }, `⛩ ${f.name}`, '#7a3b00', true);
  }
  if (showFindings) {
    ctx.textAlign = 'left';
    ctx.font = '12px ui-monospace, monospace';
    const lines = findings.length ? [`${findings.length} validator finding(s):`, ...findings.slice(0, 40)] : ['validateLevel: 0 findings — the level is valid.'];
    const w = Math.min(stage.width - 24, 900);
    ctx.fillStyle = 'rgba(242,238,228,0.92)';
    ctx.fillRect(12, stage.height - 18 * lines.length - 20, w, 18 * lines.length + 8);
    ctx.fillStyle = findings.length ? '#a01010' : '#1d5a1d';
    lines.forEach((l, i) => ctx.fillText(l.slice(0, 130), 18, stage.height - 18 * lines.length - 4 + i * 18));
  }
}

// ------------------------------------------------------------------------------------------- greybox decor
function decorMeshes(lv: Level): THREE.Group {
  const g = new THREE.Group();
  const byKind = new Map<string, Decor[]>();
  for (const d of lv.decor) {
    const arr = byKind.get(d.kind) ?? [];
    arr.push(d);
    byKind.set(d.kind, arr);
  }
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  /** One instanced part: geometry centred at its local origin, placed at (dx, dy, dz) * scale from the decor base. */
  const part = (list: Decor[], geo: THREE.BufferGeometry, color: number, dy: number, sx = 1, sy = 1, sz = 1, dx = 0, dz = 0, opacity = 1) => {
    const mat = new THREE.MeshLambertMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 });
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((d, i) => {
      q.setFromAxisAngle(up, d.yaw);
      const s = d.scale;
      const off = new THREE.Vector3(dx * s, dy * s, dz * s).applyQuaternion(q);
      m4.compose(new THREE.Vector3(d.pos.x + off.x, d.pos.y + off.y, d.pos.z + off.z), q, new THREE.Vector3(sx * s, sy * s, sz * s));
      mesh.setMatrixAt(i, m4);
    });
    mesh.instanceMatrix.needsUpdate = true;
    g.add(mesh);
  };
  const cone = new THREE.ConeGeometry(1, 1, 7);
  const cyl = new THREE.CylinderGeometry(1, 1, 1, 6);
  const box = new THREE.BoxGeometry(1, 1, 1);
  const ball = new THREE.IcosahedronGeometry(1, 1);
  const rock = new THREE.DodecahedronGeometry(1, 0);
  const K = (k: string) => byKind.get(k) ?? [];
  // pine 8.6 m: trunk + two stacked cones
  part(K('pine'), cyl, 0x4a3a2a, 1.6, 0.22, 3.2, 0.22);
  part(K('pine'), cone, 0x2f4a3c, 4.4, 2.6, 4.2, 2.6);
  part(K('pine'), cone, 0x395a48, 6.9, 1.8, 3.4, 1.8);
  // bamboo 6.8 m: three poles + a leafy top
  for (const [dx, dz] of [
    [0, 0],
    [0.7, 0.3],
    [-0.4, 0.6],
  ])
    part(K('bamboo'), cyl, 0x6f8a4a, 3.4, 0.09, 6.8, 0.09, dx, dz);
  part(K('bamboo'), ball, 0x7f9f55, 6, 1.6, 1.4, 1.6, 0.1, 0.3);
  // blossom: trunk + pink crown
  part(K('blossom'), cyl, 0x4a3a2a, 2, 0.25, 4, 0.25);
  part(K('blossom'), ball, 0xe8a8b8, 5.6, 3.6, 2.6, 3.6);
  part(K('grass'), cone, 0x6d8f4e, 0.45, 0.5, 0.92, 0.5);
  part(K('reeds'), cyl, 0x8c9a60, 0.74, 0.12, 1.48, 0.12);
  part(K('rock'), rock, 0x7d838a, 0.4, 0.9, 0.6, 0.75);
  part(K('house'), box, 0xd8d2c4, 1.4, 7.4, 2.8, 6);
  part(K('house'), box, 0x3d3f46, 3.2, 9, 0.8, 7.6);
  part(K('pagoda'), box, 0xd8d2c4, 8, 6, 16, 6);
  part(K('pagoda'), box, 0x3d3f46, 16.5, 8, 1, 8);
  part(K('torii'), box, 0xa0402a, 2.4, 0.35, 4.8, 0.35, 2, 0);
  part(K('torii'), box, 0xa0402a, 2.4, 0.35, 4.8, 0.35, -2, 0);
  part(K('torii'), box, 0x151515, 5, 6, 0.3, 0.6);
  for (const k of ['lantern', 'stoneLantern']) {
    part(K(k), box, k === 'lantern' ? 0x151515 : 0x777e85, 0.8, 0.14, 1.6, 0.14);
    part(K(k), box, 0xffac52, 1.7, 0.45, 0.55, 0.45);
  }
  part(K('banner'), box, 0x151515, 1.9, 0.08, 3.8, 0.08);
  part(K('banner'), box, 0x7c4034, 2.3, 0.9, 2.8, 0.05, 0.5, 0);
  part(K('fence'), box, 0x846b53, 0.6, 4.3, 0.9, 0.12);
  part(K('boat'), box, 0x846b53, 0.25, 1.4, 0.5, 4.8);
  part(K('mist'), box, 0xffffff, 3, 36, 6, 10, 0, 0, 0.18);
  return g;
}

// ------------------------------------------------------------------------------------------- markers
function markers(lv: Level): THREE.Group {
  const g = new THREE.Group();
  const post = (p: Vec3, color: number, h = 4, r = 0.25) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 8), new THREE.MeshBasicMaterial({ color }));
    m.position.set(p.x, p.y + h / 2, p.z);
    g.add(m);
  };
  const wire = (b: { min: Vec3; max: Vec3 }, color: number) => {
    const bb = new THREE.Box3(new THREE.Vector3(b.min.x, b.min.y, b.min.z), new THREE.Vector3(b.max.x, b.max.y, b.max.z));
    g.add(new THREE.Box3Helper(bb, new THREE.Color(color)));
  };
  post(lv.spawns.player, 0x111111, 5, 0.35);
  for (const c of lv.checkpoints) post(c.pos, 0x2a62c9, 4.2, 0.3);
  const lineMat = new THREE.LineBasicMaterial({ color: 0xd01818 });
  for (const e of lv.spawns.enemies) {
    if (e.kind === 'shogun') {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1.7, 2.9, 1.7), new THREE.MeshLambertMaterial({ color: 0xd4a017 }));
      m.position.set(e.pos.x, e.pos.y + 1.45, e.pos.z);
      m.rotation.y = e.yaw;
      g.add(m);
      continue;
    }
    const m = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.7, 8), new THREE.MeshLambertMaterial({ color: 0xc21d1d }));
    m.position.set(e.pos.x, e.pos.y + 0.85, e.pos.z);
    g.add(m);
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.15, 1.2), new THREE.MeshBasicMaterial({ color: 0x151515 }));
    nose.position.set(e.pos.x + Math.sin(e.yaw) * 0.7, e.pos.y + 1.3, e.pos.z + Math.cos(e.yaw) * 0.7);
    nose.rotation.y = e.yaw;
    g.add(nose);
    if (e.patrol && e.patrol.length > 1) {
      const pts = [...e.patrol, ...(e.patrol.length > 2 ? [e.patrol[0]] : [])].map((p) => new THREE.Vector3(p.x, p.y + 0.25, p.z));
      g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lineMat));
    }
  }
  for (const f of lv.forts) {
    wire(f.bounds, 0xd4a017);
    wire(f.courtyard, 0xe07020);
    for (const e of f.entrances) wire(e, 0x20a040);
  }
  return g;
}
