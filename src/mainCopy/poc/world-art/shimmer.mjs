// Usage: node src/poc/world-art/shimmer.mjs (port 5179 free). Compare only
// static receivers, not the water, moving rig, or wind-blown foliage.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import sharp from 'sharp';

const server = await createServer({ server: { host: '127.0.0.1', port: 5179, strictPort: true } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, args: ['--enable-gpu', '--use-angle=metal'] });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error));
  const url = 'http://127.0.0.1:5179/probe.html';
  await page.route(url, route => route.fulfill({ contentType: 'text/html', body: '<body style="margin:0"></body>' }));
  await page.goto(url);
  await page.evaluate(async () => {
    const { createStage } = await import('/src/core/three.ts');
    const { FlyCamera } = await import('/src/core/camera.ts');
    const { buildRiverValley } = await import('/src/world/riverValley.ts');
    const { InkWorldRenderer } = await import('/src/render/world/index.ts');
    const { InkPost } = await import('/src/render/ink/index.ts');
    const stage = createStage(document.body);
    const { renderer, scene, camera } = stage;
    const world = new InkWorldRenderer(), post = new InkPost();
    world.init(buildRiverValley(), scene, renderer);
    post.setSize(stage.width, stage.height, stage.dpr);
    window.render = ([x, y, z, yaw, pitch], time) => {
      const eye = new FlyCamera();
      Object.assign(eye, { position: { x, y, z }, yaw, pitch, fov: 58 });
      eye.fly({ x: 0, y: 0 }, 0, 0);
      stage.applyCamera(eye);
      world.update(camera, time, .016);
      post.render(renderer, scene, camera, time);
    };
  });
  for (const [name, camera, region] of [
    ['plateau', [65.1, 22.54, 61.57, 1.12, -.22], { left: 450, top: 450, width: 1010, height: 450 }],
    ['rail', [35, 3.37, -215.99, 1.33, -.32], { left: 470, top: 760, width: 70, height: 140 }],
  ]) {
    const draw = time => page.evaluate(([cam, t]) => window.render(cam, t), [camera, time]);
    await draw(0);
    await page.waitForTimeout(700);
    const sample = async time => {
      await draw(time);
      return sharp(await page.screenshot()).extract(region).removeAlpha().raw().toBuffer();
    };
    const start = await sample(1), next = await sample(1.1);
    camera[0] += .001;
    const moved = await sample(1.2);
    const changed = image => {
      let count = 0;
      for (let i = 0; i < image.length; i += 3) {
        for (let k = i; k < i+3; k++) if (Math.abs(image[k] - start[k]) > 20) { count++; break; }
      }
      return count / (region.width * region.height);
    };
    console.log(name, { staticFraction: changed(next), oneMillimetre: changed(moved) });
    assert.ok(start.some(x => x !== start[0]), `${name} did not render`);
    assert.ok(changed(next) < .001 && changed(moved) < .015, `${name} shimmer`);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server.close();
}
