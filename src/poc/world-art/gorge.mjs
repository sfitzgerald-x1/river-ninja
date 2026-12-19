// Opt-in WebGL regression: node src/poc/world-art/gorge.mjs (port 5179).
// Compare the same frozen scene with both limits of the bank brush. No PNG
// goldens: a change to terrain ink, paper or lighting affects all three runs.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const server = await createServer({ server: { host: '127.0.0.1', port: 5179, strictPort: true, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, args: ['--enable-gpu', '--use-angle=metal'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const url = 'http://127.0.0.1:5179/probe.html';
  await page.route(url, route => route.fulfill({ contentType: 'text/html', body: '<body></body>' }));
  for (const seed of [1, 2]) {
    await page.goto(url);
    const rows = await page.evaluate(async seed => {
      const { createStage } = await import('/src/core/three.ts');
      const { buildAscent } = await import('/src/world/ascent/index.ts');
      const { InkWorldRenderer } = await import('/src/render/world/index.ts');
      const { InkPost } = await import('/src/render/ink/post.ts');
      const { gorgeBanks } = await import('/src/render/ink/nib.ts');
      const { renderer, scene, camera, width, height } = createStage();
      const world = new InkWorldRenderer(), post = new InkPost();
      world.init(buildAscent(seed), scene, renderer);
      await world.ready;
      post.setSize(width, height, 1);
      camera.position.set(-7, 13, -74);
      camera.lookAt(-20, 22, -52);
      camera.fov = 57;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      for (let k = 0; k < 30; k++) world.update(camera, 2, .016, []);
      const frame = () => {
        post.render(renderer, scene, camera, 2);
        const gl = renderer.getContext(), pixels = new Uint8Array(width * height * 4);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        return pixels;
      };
      frame();
      const actual = frame();
      gorgeBanks.delete(scene); // no skyline restoration
      const broken = frame();
      scene.traverse(o => { if (o.material?.defines?.GORGE) o.material.uniforms.gorge.value.z = -50; });
      const full = frame(); // no slope attenuation either
      const compare = (name, x0, y0, x1, y1, expected) => {
        let samples = 0, error = 0, contrast = 0;
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
          const i = 4 * ((height - 1 - y) * width + x);
          const delta = (a, b) => Math.abs(a[i] - b[i]) + Math.abs(a[i+1] - b[i+1]) + Math.abs(a[i+2] - b[i+2]);
          if (delta(full, broken) < 90) continue;
          samples++;
          error += delta(expected, actual);
          contrast += delta(full, broken);
        }
        return { seed, name, samples, agreement: 1 - error / contrast };
      };
      const rows = [compare('left skyline', 48, 213, 181, 330, full),
        compare('right skyline', 802, 0, 1000, 220, full),
        compare('interior folds', 700, 401, 863, 700, broken)];
      world.dispose(); post.dispose(); renderer.dispose();
      return rows;
    }, seed);
    console.table(rows);
    for (const row of rows) {
      assert.ok(row.samples > 250, `Missing ${row.name} in seed ${seed}`);
      assert.ok(row.agreement > .88, `Wrong stroke for ${row.name} in seed ${seed}`);
    }
  }
} finally {
  await browser?.close();
  await server.close();
}
