// Integrated game entry. Owned by the captain; components are wired in here as they land.
// Until then it shows the greybox test level with a free camera (arrow keys / WASD).
import { Camera } from '../core/camera';
import { createCanvas, pocOverlay, screenSpace } from '../core/canvas';
import { drawGreyboxLevel } from '../core/debugDraw';
import { Input } from '../core/input';
import { Loop } from '../core/loop';
import { makeTestLevel } from '../core/testLevel';

const c = createCanvas();
const level = makeTestLevel();
const cam = new Camera();
cam.bounds = level.bounds;
c.onResize((w, h) => cam.resize(w, h));
cam.snapTo(level.spawns.player);
const input = new Input(window, c.canvas);
input.screenToWorld = (p) => cam.screenToWorld(p);
pocOverlay('River Ninja — integrated build', ['Scaffold only: free camera over the greybox test range.', 'Move camera: A/D/W/S or arrows.', 'Components appear here as they are integrated.']);

const loop = new Loop({
  step(dt) {
    const i = input.sample(dt);
    cam.pos.x += i.axis.x * 900 * dt;
    cam.pos.y += i.axis.y * 900 * dt;
    cam.clampToBounds();
  },
  render() {
    const { ctx, dpr } = c;
    screenSpace(ctx, dpr);
    ctx.fillStyle = level.backdrop.paper;
    ctx.fillRect(0, 0, c.width, c.height);
    cam.apply(ctx, dpr);
    drawGreyboxLevel(ctx, level, cam.view());
  },
});
loop.start();
