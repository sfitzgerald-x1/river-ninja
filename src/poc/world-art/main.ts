import * as T from 'three';
import { FlyCamera, ThirdPersonCamera } from '../../core/camera';
import { pocOverlay } from '../../core/canvas';
import type { DecorKind } from '../../core/contract';
import { Rng, dirFromYawPitch } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import { PhysicsWorld } from '../../core/physics';
import { buildRiverValley } from '../../world';
import { makeTestLevel } from '../../core/testLevel';
import { createStage } from '../../core/three';
import { InkPost } from '../../render/ink';
import { InkWorldRenderer } from '../../render/world';
import { swatch } from './swatch';

const controller = new AbortController(), { signal } = controller;
const query = new URLSearchParams(location.search), valley = query.get('valley');
const stage = createStage(document.body, signal), level = valley ? buildRiverValley() : makeTestLevel();
const terrain = new Heightfield(level.terrain);
const world = new InkWorldRenderer(), post = new InkPost(), cam = new FlyCamera();
function dressStudy() {
  const rng = new Rng(916);
  level.backdrop.sunDir = dirFromYawPitch(1.37, .355);
  // Sculpt the margins of the range itself, not a camera-relative set. Leave the
  // traversal course and the crossing in the centre of the valley untouched.
  const data = level.terrain;
  data.paint = [];
  for (let i = 0; i < data.heights.length; i++) {
    const x = data.originX + i % data.cols * data.cellSize, z = data.originZ + Math.floor(i / data.cols) * data.cellSize;
    const edge = Math.abs(x), rim = T.MathUtils.smoothstep(edge, 35, 79);
    const path = Math.abs(x + 27 + Math.sin(z * .24) * 1.4) < 1.6 && z < 39;
    data.paint[i] = edge > 56 ? 2 : path || (edge < 2.4 && z > 29) || (Math.abs(z-50) < 6) ? 4 : 1;
    const saddle = T.MathUtils.smoothstep(Math.abs(z - 51), 4, 30);
    const ridge = 32 + 11 * Math.sin(z * .114 + .073 * x) + 5 * Math.cos(.28 * z - .18 * x) + 1.7 * Math.sin(x + z);
    if (edge > 35) data.heights[i] += rim * saddle * ridge - 2 * Math.max(0, edge - 60);
    if (x < -7 && z < 39) data.heights[i] += (1.35 + 1.2 * Math.sin(x * .24 + z * .18)) * T.MathUtils.smoothstep(-x, 7, 19) * (1 - T.MathUtils.smoothstep(z, 25, 39));
  }
  function place(kind: DecorKind, x: number, z: number, scale = 1, yaw = 0, y = terrain.height(x, z)) {
    level.decor.push({ id: 100 + level.decor.length, kind, pos: { x, y, z }, scale, yaw, seed: rng.int(1, 9999) });
  }
  for (const bank of [-1, 1]) {
    for (let i = 0; i < 160; i++) {
      const x = rng.range(-58, 58), z = 50 + bank * rng.range(5.5, 9);
      if (Math.abs(x + 1) < 2.5) continue;
      place(rng.pick(['grass', 'reeds', 'rock', 'grass']), x, z, rng.range(.31, 1.21));
    }
    for (let i = 0; i < 34; i++) {
      const x = rng.range(-53, 54), z = 50 + bank * rng.range(10, 24);
      if (Math.abs(x) > 12) {
        // Keep the crossing clear by moving trees away from the camera approach.
        const away = Math.hypot(x + 12, z - 40) < 8;
        place(i % 5 ? 'pine' : 'bamboo', away ? x - 19 : x, z, rng.range(.5, 1.85));
      }
    }
    for (let i = 0; i < 75; i++) {
      const x = bank * rng.range(43, 72), z = rng.range(-28, 230);
      place(i % 5 ? 'pine' : 'mist', x, z, rng.range(.65, 2.1));
    }
    for (let i = 0; i < 16; i++) place('bamboo', bank * rng.range(11, 26), rng.range(118, 150), rng.range(.7, 1.54));
    for (const z of [43, 57]) place('lantern', -1 + bank * 1.38, z, .89);
    for (const z of [148, 157, 182]) place('banner', bank * 6, z, 1.17);
    place('pagoda', bank * 29, 180, 1.31);
    place('stoneLantern', bank * 4, 148);
  }
  place('pagoda', 28, 70, 1.01);
  place('house', 19, 62, .88);
  place('torii', -1, 57, 1.19);
  place('pine', -9, 58, 1.21);
  place('pine', 5, 42, .95);
  place('pine', -23, 44.3, 1.03, 0);
  for (let i = 0; i < 22; i++) {
    place('grass', rng.range(-14, -6), rng.range(43, 44.8), rng.range(.5, 1.52));
    place('grass', rng.range(1, 12), rng.range(55, 57), rng.range(.5, 1.36));
  }
  for (const x of [-10, 10]) {
    place('pine', x, 137, 1.1);
    place('rock', x + 1.1, 136, 1.42);
    place('mist', x, 141, 1.24);
  }
  place('blossom', 11, 130, 1.18);
  for (let j = 0; j < 18; j++) place('pine', rng.range(-30, 30), rng.range(81, 84), rng.range(.46, 1.13), 0, 12);
  // A path through the western grove. The same trunks can be inspected from both sides.
  for (let i = 0; i < 470; i++) {
    const z = rng.range(-8, 37), x = rng.range(-43, -13);
    if (Math.abs(x + 27 + Math.sin(z * .24) * 1.4) < 2.6) continue;
    const kind = i % 9 === 0 ? 'pine' : i % 17 === 0 ? 'bamboo' : 'grass';
    place(kind, x, z, rng.range(.67, 1.42), rng.range(0, 6.28));
    if (kind === 'grass' && i % 6 === 0) level.decor.at(-1)!.tag = 'bush';
  }
  place('pine', -27, 20, 1.34, 1.05);
  for (let i = 0; i < 220; i++) {
    const x = rng.pick([-1, 1]) * rng.range(33, 61), z = rng.range(-24, 171);
    if (Math.abs(z - 50) > 6) place('pine', x, z, rng.range(.41, 1.19), rng.range(0, 6.28));
  }
  for (let i = 0; i < 900; i++) {
    const x = rng.range(-35, 41), z = rng.range(-8, 77);
    if (Math.abs(z - 50) < 7 || Math.abs(x + 27 + Math.sin(z * .24) * 1.4) < 2 || Math.abs(x) < 2.8) continue;
    place('grass', x, z, rng.range(.39, .95), rng.range(0, 6.28));
    if (i % 7 === 0) level.decor.at(-1)!.tag = 'bush';
  }
}

if (!valley) dressStudy();
// Preview isolated seasonal placements without changing the integrated level.
if (valley === 'autumn') {
  const trees = [[-49,-264,.84],[-60,-259,1.14],[-51,-254,.91],[-62,-264,.78],[-48,-261,1.22],[-59,-253,.94]];
  trees.forEach(([x,z,scale], i) => level.decor.push({
    id: 800000+i, kind: 'maple', scale, pos: { x,y:terrain.height(x,z),z }, yaw: i*1.7, seed: i === 5 ? 428 : 422+i,
  }));
}
if (valley === 'thicket') level.zones.push({ id: 800018, kind: 'thicket', box: {
  min: { x: 42, y: 0, z: -5 }, max: { x: 63, y: 12, z: 23 },
} });
// A thin solid plus the existing wider interaction zone should paint just
// one curtain. Inspect the crease and silhouette at climbing distance.
const ivyZone = level.zones.find(z => z.kind === 'climb' && z.tag === 'vine');
if (valley === 'ivy' && ivyZone) {
  const { min, max } = ivyZone.box;
  level.solids.push({ id: 800019, material: 'vine', climbable: true,
    box: { min: { ...min, x: max.x-.18 }, max: { ...max } } });
}
// Optional fixture for pre-gate valley revisions, where entrance 0 is the throat.
if (valley && query.has('door')) for (const fort of level.forts) fort.gate ??= fort.entrances[0];
world.init(level, stage.scene, stage.renderer);
stage.onResize((w, h, dpr) => post.setSize(w, h, dpr));
const overlay = pocOverlay('River Ninja · Ink valley', [
  'WASD fly · mouse look · Shift fast · Space / C rise / fall',
  ...(valley ? ['Q aerial · G/V previous/next region · F fort · R reset · hold B to animate · Tab doors'] : [
    'Q vista · G / V walk grove from either end · R reset · F fort',
    'Z close-up · 1/2 chase in grove / on path · hold B to animate',
    'Add ?valley=village for the 600 m valley tour',
  ]),
  'T collision boxes · E ink post · X hide guide',
], 'right', signal);
const edges = new T.Group(), unit = new T.BoxGeometry();
const cube = new T.EdgesGeometry(unit), lines = new T.LineBasicMaterial({ color: '#bc2d18', depthTest: false, transparent: true, opacity: .84 });
unit.dispose();
const boxes = level.solids.map(s => s.box);
for (const fort of level.forts) if (fort.gate) boxes.push(fort.gate);
for (const { min, max } of boxes) {
  const box = new T.LineSegments(cube, lines);
  box.position.addVectors(min, max).multiplyScalar(.5);
  box.scale.subVectors(max, min); box.renderOrder = 20; edges.add(box);
}
edges.visible = false; stage.scene.add(edges);
const keys = new Set<string>();
let closed = false;
let ink = true, walking = false, preview = false;
let sample: Awaited<ReturnType<typeof swatch>> | undefined;
let loading = false;
const poses = [
  { x: -.8, y: .35, z: 48, yaw: -.68 },
  { x: -28, y: terrain.height(-28, 9), z: 9, yaw: .43 },
  { x: 0, y: terrain.height(0, 36.3), z: 36.3, yaw: .33 },
];
let pose = poses[0];
function showSample(view: number) {
  pose = poses[view];
  if (view) {
    const chase = new ThirdPersonCamera();
    chase.yaw = view === 1 ? -.03 : -.19;
    chase.follow(pose, 0, null);
    const { x, y, z } = chase.position;
    frame(x, y, z, chase.yaw, chase.pitch, chase.fov);
  } else frame(-3.79, 1.56, 46.46, 1.075, -.084, 35);
  void loadRig();
}
async function loadRig() {
  preview = true; overlay.classList.add('hidden');
  if (sample || loading) return;
  loading = true;
  try {
    const result = await swatch();
    if (signal.aborted) { result.dispose(); return; }
    sample = result;
    stage.scene.add(result.rig);
  } finally { loading = false; }
}
function frame(x: number, y: number, z: number, yaw: number, pitch: number, fov: number) {
  walking = preview = false;
  cam.position = { x, y, z }; cam.yaw = yaw; cam.pitch = pitch; cam.fov = fov;
}
// Gameplay-scale route inspection: the real, unmodified Level and chase rig.
const stops: Record<string, [number, number, number, number]> = {
  spawn: [-55, -268, 0, -.25], cherry: [-53.63, -272.975, .7854, .064],
  village: [-59, -248, -.4, -.16],
  river: [32, -225, .58, -.21], bridge: [-12, -5, 1.32, -.2],
  terraces: [-78, -136, .14, -.14], trunks: [-90, -42, 0, .075],
  bamboo: [45, -5, 1.3, .015], canes: [52, 2, 0, .085],
  fort: [120, 72, .10, -.015], gate: [122, 85, 0, .02],
  gorge: [9, 175, -.32, .08], falls: [6.5, 195, -.25, .26], plateau: [8, 237, -2.85, -.15],
};
const physics = valley ? new PhysicsWorld(level) : null;
let stop = 0;
function visit(name: string) {
  overlay.classList.add('hidden');
  if (name === 'autumn') return frame(-54, terrain.height(-54,-272)+1.83, -272, .04, .214, 68);
  if (name === 'thicket') name = 'canes';
  if (name === 'ivy' && ivyZone) {
    const { min, max } = ivyZone.box;
    return frame(max.x-1.48, (min.y+max.y)*.5, min.z+1.1, 1.32, .21, 66);
  }
  if (name === 'vines') return frame(56.1, 7.23, 38, 1.36, .46, 66);
  if (name === 'clump') {
    const clump = level.solids.filter(s => s.tag === 'trunk' && s.material === 'bamboo')
      .sort((a,b) => (b.box.max.x-b.box.min.x) - (a.box.max.x-a.box.min.x))[0];
    if (clump) {
      const { min, max } = clump.box;
      return frame((min.x+max.x)/2-2.35, min.y+2.8, (min.z+max.z)/2-2.35, Math.PI/4, -.29, 63);
    }
  }
  if (name === 'boulders') return frame(-81.4, terrain.height(-81.4,-94)+2.8, -94, -.735, -.287, 58);
  if (name === 'stepping') return frame(-5.9, 2.93, -128.3, 1.16, -.215, 61);
  if (name === 'overview') return frame(0, 560, -560, 0, -.751, 50);
  if (name === 'vista') return frame(-47, 65, -53, .83, -.43, 65);
  stop = Math.max(0, Object.keys(stops).indexOf(name));
  const [x, z, yaw, pitch] = Object.values(stops)[stop];
  pose = { x, y: physics!.groundHeight(x, z).y, z, yaw };
  const chase = new ThirdPersonCamera();
  chase.yaw = yaw; chase.pitch = pitch; chase.follow(pose, 0, physics);
  const eye = chase.position;
  frame(eye.x, eye.y, eye.z, yaw, pitch, chase.fov);
  void loadRig();
}
function reset() {
  if (valley) return visit(valley);
  frame(-10.7, 3.32, 40.9, 1.012, .016, 61); overlay.classList.remove('hidden');
}
reset();
window.addEventListener('keydown', e => {
  keys.add(e.code);
  if (e.repeat) return;
  if (valley) {
    const names = Object.keys(stops);
    switch (e.code) {
      case 'Tab':
        e.preventDefault(); closed = !closed;
        for (const fort of level.forts) world.setGateClosed(fort.id, closed);
        return;
      case 'KeyQ': case 'KeyP': return visit('vista');
      case 'KeyF': return visit('fort');
      case 'KeyV': return visit(names[(stop + 1) % names.length]);
      case 'KeyG': return visit(names[(stop + names.length - 1) % names.length]);
      case 'KeyZ': case 'Digit1': case 'Digit2': return;
    }
  }
  switch (e.code) {
    case 'KeyZ': void showSample(0); break;
    case 'Digit1': void showSample(1); break;
    case 'Digit2': void showSample(2); break;
    case 'KeyT': edges.visible = !edges.visible; break;
    case 'KeyE': case 'KeyO': ink = !ink; break;
    case 'KeyQ': case 'KeyP': frame(-27, 14, 43, 1.395, -.098, 65); overlay.classList.add('hidden'); break;
    case 'KeyG': frame(-26, 2, 9, -.05, .18, 70); walking = true; break;
    case 'KeyV': frame(-24.6, 2, 24.8, 3.63, .23, 70); walking = true; break;
    case 'KeyR': reset(); break;
    case 'KeyX': overlay.classList.toggle('hidden'); break;
    case 'KeyF': frame(-5.1, 3.1, 119.5, .18, .06, 54); break;
  }
}, { signal });
window.addEventListener('keyup', e => keys.delete(e.code), { signal });
window.addEventListener('blur', () => keys.clear(), { signal });
stage.canvas.addEventListener('click', () => { void stage.canvas.requestPointerLock()?.catch(() => {}); }, { signal });
window.addEventListener('mousemove', e => {
  if (document.pointerLockElement === stage.canvas || e.buttons === 1) cam.look(e.movementX, e.movementY);
}, { signal });
const axis = (a: string, b: string) => Number(keys.has(a)) - Number(keys.has(b));
const stats = query.has('stats'), intervals: number[] = [];
if (stats) stage.renderer.info.autoReset = false;
let last = performance.now();
stage.renderer.setAnimationLoop(t => {
  const elapsed = t - last, dt = T.MathUtils.clamp(elapsed / 1000, 0, .08); last = t;
  if (stats) stage.renderer.info.reset();
  const vertical = axis('Space', 'KeyC');
  if (vertical) walking = false;
  cam.fly({ x: axis('KeyD', 'KeyA'), y: axis('KeyW', 'KeyS') }, vertical, walking ? dt * .36 : dt, keys.has('ShiftLeft'));
  if (walking) cam.position.y = terrain.height(cam.position.x, cam.position.z) + 1.62;
  if (sample) {
    sample.rig.visible = preview;
    if (preview) {
      sample.rig.position.copy(pose);
      sample.rig.rotation.y = pose.yaw;
      if (keys.has('KeyB')) sample.advance(dt * .5);
    }
  }
  stage.applyCamera(cam);
  // Suppress distant, through-mountain boxes in the much larger real valley.
  if (edges.visible) edges.children.forEach((box, i) => {
    if (i >= level.solids.length && !closed) { box.visible = false; return; }
    if (!valley) return;
    const { min, max } = boxes[i];
    const { x, y, z } = cam.position;
    box.visible = x >= min.x - 34 && x <= max.x + 34 && y >= min.y - 34 && y <= max.y + 34 && z >= min.z - 34 && z <= max.z + 34;
  });
  world.update(stage.camera, t / 1000, dt);
  if (ink) post.render(stage.renderer, stage.scene, stage.camera, t / 1000);
  else stage.renderer.render(stage.scene, stage.camera);
  if (stats) {
    if (elapsed > 0 && (!preview || sample)) intervals.push(elapsed);
    if (intervals.length > 12) intervals.shift();
    const { calls, triangles } = stage.renderer.info.render, ctx = stage.beginOverlay();
    const mean = intervals.reduce((sum, n) => sum + n, 0) / Math.max(1, intervals.length);
    ctx.fillStyle = '#18181b'; ctx.fillRect(12, 12, 510, 30);
    ctx.fillStyle = '#fff'; ctx.font = '15px monospace';
    ctx.fillText(`${calls} calls · ${triangles} tris · ${mean.toFixed(1)} ms (${intervals.length} frames)`, 20, 33);
  }
});

if (import.meta.hot) {
  import.meta.hot.accept();
  import.meta.hot.dispose(() => {
    stage.renderer.setAnimationLoop(null);
    if (document.pointerLockElement === stage.canvas) document.exitPointerLock();
    controller.abort();
    sample?.dispose();
    edges.removeFromParent(); cube.dispose(); lines.dispose();
    world.dispose(); post.dispose(); stage.renderer.dispose();
  });
}
