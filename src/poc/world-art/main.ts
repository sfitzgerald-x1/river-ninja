import * as T from 'three';
import { FlyCamera } from '../../core/camera';
import { pocOverlay } from '../../core/canvas';
import type { DecorKind } from '../../core/contract';
import { Rng, dirFromYawPitch } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { createStage } from '../../core/three';
import { InkPost } from '../../render/ink';
import { InkWorldRenderer } from '../../render/world';

const stage = createStage(), level = makeTestLevel(), rng = new Rng(916), terrain = new Heightfield(level.terrain);
const world = new InkWorldRenderer(), post = new InkPost(), cam = new FlyCamera();
level.backdrop.sunDir = dirFromYawPitch(1.24, .265);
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
    if (Math.abs(x) > 12) place(i % 5 ? 'pine' : 'bamboo', x, z, rng.range(.5, 1.85));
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
world.init(level, stage.scene, stage.renderer);
stage.onResize((w, h, dpr) => post.setSize(w, h, dpr));
const overlay = pocOverlay('River Ninja · Ink valley', [
  'WASD fly · mouse look · Shift fast · Space / C rise / fall',
  'Q / P postcard · R reset · F fort · T collision boxes',
  'E / O ink post · X hide guide',
]);
const edges = new T.Group();
const cube = new T.EdgesGeometry(new T.BoxGeometry()), lines = new T.LineBasicMaterial({ color: '#bc2d18', depthTest: false, transparent: true, opacity: .84 });
for (const { box: { min, max } } of level.solids) {
  const box = new T.LineSegments(cube, lines);
  box.position.addVectors(min, max).multiplyScalar(.5);
  box.scale.subVectors(max, min); box.renderOrder = 20; edges.add(box);
}
edges.visible = false; stage.scene.add(edges);
const keys = new Set<string>();
let ink = true;
function frame(x: number, y: number, z: number, yaw: number, pitch: number, fov: number) {
  cam.position = { x, y, z }; cam.yaw = yaw; cam.pitch = pitch; cam.fov = fov;
}
function reset() { frame(-12, 3.2, 40.2, .99, -.056, 60); overlay.classList.remove('hidden'); }
reset();
window.addEventListener('keydown', e => {
  keys.add(e.code);
  if (e.repeat) return;
  switch (e.code) {
    case 'KeyT': edges.visible = !edges.visible; break;
    case 'KeyE': case 'KeyO': ink = !ink; break;
    case 'KeyQ': case 'KeyP': frame(-17, 2.04, 47, 1.33, -.018, 53); overlay.classList.add('hidden'); break;
    case 'KeyR': reset(); break;
    case 'KeyX': overlay.classList.toggle('hidden'); break;
    case 'KeyF': frame(-5.1, 3.1, 119.5, .18, .06, 54); break;
  }
});
window.addEventListener('keyup', e => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());
stage.canvas.addEventListener('click', () => { void stage.canvas.requestPointerLock()?.catch(() => {}); });
window.addEventListener('mousemove', e => {
  if (document.pointerLockElement === stage.canvas || e.buttons === 1) cam.look(e.movementX, e.movementY);
});
const axis = (a: string, b: string) => Number(keys.has(a)) - Number(keys.has(b));
let last = performance.now();
stage.renderer.setAnimationLoop(t => {
  const dt = Math.min(.08, (t - last) / 1000); last = t;
  cam.fly({ x: axis('KeyD', 'KeyA'), y: axis('KeyW', 'KeyS') }, axis('Space', 'KeyC'), dt, keys.has('ShiftLeft'));
  stage.applyCamera(cam);
  world.update(stage.camera, t / 1000, dt);
  if (ink) post.render(stage.renderer, stage.scene, stage.camera, t / 1000);
  else stage.renderer.render(stage.scene, stage.camera);
});
