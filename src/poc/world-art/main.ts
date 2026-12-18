import { Camera } from '../../core/camera';
import { createCanvas, pocOverlay, screenSpace } from '../../core/canvas';
import type { Decor } from '../../core/contract';
import { clamp } from '../../core/math';
import { makeTestLevel } from '../../core/testLevel';
import { InkWorldRenderer } from '../../render/world';

const canvas = createCanvas(), c = canvas.ctx, cam = new Camera();
const level = makeTestLevel();
function add(kind: Decor['kind'], x: number, y: number, scale = 1, depth = 0, flip = false) {
  const id = level.decor.length + 1;
  level.decor.push({ kind, pos: { x, y }, id, seed: 89 + id * 113, scale, depth, flip });
}
add('pine', -80, 1000, 1.6); add('lantern', 225, 1000); add('torii', 407, 1000, 1.6);
add('bamboo', 668, 1000, 1.3); add('house', 915, 1000, 1.8, 0.18); add('blossom', 1190, 1000, 1.2);
add('bamboo', 1444, 1000); add('pine', 1530, 1000, 1.5); add('rock', 1728, 940, 1.7);
add('pine', 1942, 882, 1.04); add('rock', 1980, 883, 0.89); add('lantern', 2160, 881, 1.07);
add('reeds', 2219, 1121, 1.35); add('reeds', 2439, 1118, 1.15);
add('grass', 2463, 1000, 1.05); add('rock', 2514, 1001, 0.66);
add('torii', 2750, 1000, 1.37, 0.33); add('bamboo', 2857, 1000, 1.25); add('bamboo', 2932, 1000, 1.02);
add('pine', 3200, 1000, 1.38, 0, true); add('pagoda', 3460, 481, 0.96);
add('pine', 3577, 481, 0.71); add('lantern', 3646, 1000); add('bamboo', 3781, 1000, 1.6);
add('rock', 4161, 1000, 1.3); add('pine', 4687, 1000, 1.3, 0, true);
add('house', 5019, 601, 1.58); add('pine', 4883, 601, 0.88, 0, true);
add('fort', 5700, 561, 1.44); add('banner', 5469, 999, 1.8); add('banner', 5940, 999, 1.8, 0, true);
add('lantern', 6050, 1000); add('reeds', 6192, 1000); add('boat', 6610, 1021, 1.59);
add('reeds', 7013, 1000, 1.55); add('pine', 7120, 1000, 1.68, 0, true); add('gate', 7530, 1000, 1.62);
for (const x of [70, 907, 1782, 2860, 4510, 6310, 7230]) {
  add('mist', x, 1144, 1.9, -0.08);
  add('rock', x + 30, 1206, 1.15, -0.16);
  add('reeds', x + 32, 1184, 1.76, -0.16);
}

const renderer = new InkWorldRenderer();
renderer.init(level);
const panel = pocOverlay('River Ninja · Ink valley', [
  'WASD / arrows · pan &nbsp; Wheel / + − · zoom',
  'T · collision lines &nbsp; P · postcard &nbsp; R · reset',
]);
const home = { x: 2320, y: 820 };
cam.pos = { ...home };
canvas.onResize((w, h) => cam.resize(w, h));
const keys = new Set<string>();
let postcard = false, debug = false, hidden = false;
function zoom(delta: number) {
  cam.zoomMul = clamp(cam.zoomMul * Math.exp(delta), 0.52, 2.3);
}
window.addEventListener('wheel', e => { if (!postcard) zoom(-e.deltaY * 0.001); });
window.addEventListener('blur', () => keys.clear());
window.addEventListener('keyup', e => keys.delete(e.code));
window.addEventListener('keydown', e => {
  keys.add(e.code);
  if (e.code === 'Equal' || e.code === 'NumpadAdd') zoom(0.1);
  if (e.code === 'Minus' || e.code === 'NumpadSubtract') zoom(-0.1);
  if (e.repeat) return;
  if (e.code === 'KeyP') {
    if (!postcard) hidden = panel.classList.contains('hidden');
    postcard = !postcard;
    panel.classList.toggle('hidden', postcard || hidden);
  }
  if (e.code === 'KeyT') debug = !debug;
  if (e.code === 'KeyR') { cam.pos = { ...home }; cam.zoomMul = 1; }
});
const down = (...codes: string[]) => Number(codes.some(code => keys.has(code)));
const vista = new Camera();
vista.pos = home;
let last = performance.now();
function draw(now: number) {
  const step = 720 * Math.min(0.05, (now - last) / 1000) / cam.zoomMul;
  last = now;
  if (!postcard) {
    cam.pos.x += step * (down('KeyD', 'ArrowRight') - down('KeyA', 'ArrowLeft'));
    cam.pos.y += step * (down('KeyS', 'ArrowDown') - down('KeyW', 'ArrowUp'));
    cam.bounds = level.bounds; cam.clampToBounds();
  }
  vista.resize(cam.width, cam.height);
  const t = now / 1000;
  screenSpace(c, canvas.dpr);
  renderer.drawBackground(c, postcard ? vista : cam, t);
  if (!postcard) {
    cam.apply(c, canvas.dpr);
    renderer.drawWorld(c, cam, t);
    renderer.drawForeground(c, cam, t);
    if (debug) {
      c.lineWidth = 1.6 / cam.zoom; c.strokeStyle = '#cf2216';
      for (const { rect: { x, y, w, h } } of level.solids) c.strokeRect(x, y, w, h);
    }
  }
  screenSpace(c, canvas.dpr);
  renderer.drawPost(c, cam, t);
  requestAnimationFrame(draw);
}
requestAnimationFrame(draw);
