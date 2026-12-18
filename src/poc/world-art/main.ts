import * as T from 'three';
import { FlyCamera, ThirdPersonCamera } from '../../core/camera';
import { pocOverlay } from '../../core/canvas';
import type { DecorKind } from '../../core/contract';
import { Rng, dirFromYawPitch } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { createStage } from '../../core/three';
import { InkPost } from '../../render/ink';
import { InkWorldRenderer } from '../../render/world';
import { swatch } from './swatch';

const controller = new AbortController(), { signal } = controller;
const stage = createStage(document.body, signal), level = makeTestLevel(), rng = new Rng(916), terrain = new Heightfield(level.terrain);
const world = new InkWorldRenderer(), post = new InkPost(), cam = new FlyCamera();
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
world.init(level, stage.scene, stage.renderer);
stage.onResize((w, h, dpr) => post.setSize(w, h, dpr));
const overlay = pocOverlay('River Ninja · Ink valley', [
  'WASD fly · mouse look · Shift fast · Space / C rise / fall',
  'Q vista · G / V walk grove from either end · R reset · F fort',
  'Z close-up · 1/2 chase in grove / on path · hold B to animate',
  'T collision boxes · E ink post · X hide guide',
], 'right', signal);
const edges = new T.Group(), unit = new T.BoxGeometry();
const cube = new T.EdgesGeometry(unit), lines = new T.LineBasicMaterial({ color: '#bc2d18', depthTest: false, transparent: true, opacity: .84 });
unit.dispose();
for (const { box: { min, max } } of level.solids) {
  const box = new T.LineSegments(cube, lines);
  box.position.addVectors(min, max).multiplyScalar(.5);
  box.scale.subVectors(max, min); box.renderOrder = 20; edges.add(box);
}
edges.visible = false; stage.scene.add(edges);
const keys = new Set<string>();
let ink = true, walking = false, preview = false;
let sample: Awaited<ReturnType<typeof swatch>> | undefined;
let loading = false;
const poses = [
  { x: -.8, y: .35, z: 48, yaw: -.68 },
  { x: -28, y: terrain.height(-28, 9), z: 9, yaw: .43 },
  { x: 0, y: terrain.height(0, 36.3), z: 36.3, yaw: .33 },
];
let pose = poses[0];
async function showSample(view: number) {
  pose = poses[view];
  if (view) {
    const chase = new ThirdPersonCamera();
    chase.yaw = view === 1 ? -.03 : -.19;
    chase.follow(pose, 0, null);
    const { x, y, z } = chase.position;
    frame(x, y, z, chase.yaw, chase.pitch, chase.fov);
  } else frame(-3.79, 1.56, 46.46, 1.075, -.084, 35);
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
function reset() { frame(-10.7, 3.32, 40.9, 1.012, .016, 61); overlay.classList.remove('hidden'); }
reset();
window.addEventListener('keydown', e => {
  keys.add(e.code);
  if (e.repeat) return;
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
let last = performance.now();
stage.renderer.setAnimationLoop(t => {
  const dt = Math.min(.08, (t - last) / 1000); last = t;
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
  world.update(stage.camera, t / 1000, dt);
  if (ink) post.render(stage.renderer, stage.scene, stage.camera, t / 1000);
  else stage.renderer.render(stage.scene, stage.camera);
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
