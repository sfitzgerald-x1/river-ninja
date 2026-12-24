// node src/render/vfx/hiddenBlades.mjs — exercise the production depth shader, not CPU LOS.
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { mkdir } from 'node:fs/promises';

const server = await createServer({ server: { host: '127.0.0.1', port: 5181, strictPort: true } });
await server.listen();
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.route('**/probe', r => r.fulfill({ contentType: 'text/html', body: '<body style="margin:0">' }));
  await page.goto('http://127.0.0.1:5181/probe');
  await page.evaluate(async () => {
    const T = await import('/node_modules/three/build/three.module.js');
    const { HiddenBlades } = await import('/src/render/vfx/hiddenBlades.ts');
    const { OffscreenTells } = await import('/src/render/vfx/offscreen.ts');
    const { EventBus } = await import('/src/core/events.ts');
    const renderer = new T.WebGLRenderer({ preserveDrawingBuffer: true });
    renderer.setSize(640,360); document.body.appendChild(renderer.domElement);
    const scene = new T.Scene(), camera = new T.PerspectiveCamera(52,16/9,.1,100);
    camera.position.set(0,1,6); camera.updateMatrixWorld();
    const target = new T.WebGLRenderTarget(320,180,{ depthTexture: new T.DepthTexture(320,180) });
    function box(w,h,x,y,z,color) {
      const m = new T.Mesh(new T.BoxGeometry(w,h,.04),new T.MeshBasicMaterial({ color }));
      m.position.set(x,y,z); scene.add(m); return m;
    }
    box(.48,1.7,0,.85,0,0x8f1515); box(.86,.06,.66,1.5,0,0xdddddd);
    const screen = box(.9,1.35,0,1,.3,0x36632e), twig = box(.64,.14,.82,1.5,.3,0x36632e);
    const tips = new Map([[2,{ grip: new T.Vector3(.23,1.5,0), tip: new T.Vector3(1.09,1.5,0) }]]);
    const bus = new EventBus(), tells = new OffscreenTells(), marks = new HiddenBlades(); tells.attach(bus);
    const player = { id:1, kind:'player', hp:5 }, enemy = { id:2, kind:'ninja', pos:new T.Vector3(), height:1.75, hp:3, telegraph:'slash' };
    bus.emit('enemyTelegraph',{ enemyId:2, pos:enemy.pos, kind:'slash', duration:.9 });
    window.probe = mode => {
      screen.visible = mode === 'near' || mode === 'cancelled'; twig.visible = mode === 'weapon';
      if (mode === 'cancelled') enemy.telegraph = undefined;
      tells.update(.016,[player,enemy]); marks.prepare(tells,camera,player,[player,enemy],tips);
      renderer.setRenderTarget(target); renderer.render(scene,camera);
      renderer.setRenderTarget(null); renderer.render(scene,camera);
      marks.draw(renderer,target.depthTexture,camera);
      // Above the figure: only the chevron contains light pixels here.
      const gl = renderer.getContext(), pixels = new Uint8Array(80*64*4);
      gl.readPixels(280,222,80,64,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      let lit = 0;
      for (let i=0; i<pixels.length; i+=4) if (pixels[i]>200 && pixels[i+1]>180) lit++;
      return lit;
    };
  });
  await mkdir('shots', { recursive:true });
  for (const mode of ['clear','near','weapon','reveal','cancelled']) {
    const lit = await page.evaluate(m => window.probe(m), mode);
    console.log(mode, lit);
    await page.screenshot({ path: `shots/blade-${mode}.png` });
    if ((mode === 'near' || mode === 'weapon') ? lit < 8 : lit !== 0) errors.push(`${mode}: ${lit} chevron pixels`);
  }
  if (errors.length) throw Error(errors.join('\n'));
} finally { await browser.close(); await server.close(); }
