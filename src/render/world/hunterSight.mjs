// From the repo root: node src/render/world/hunterSight.mjs
// Headless only. Measure the actual character ink, not an unobscured ray or a
// count of stems. The two render passes share a frozen pose, camera and depth
// convention. This does not measure contrast or whether the spawn was fair.
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { mkdir, writeFile } from 'node:fs/promises';

// A test-only Vite transform: borrow the game's camera, scarf, character and
// forest without adding test switches or a dependency to the shipped game.
function replay(src, id) {
  if (!id.endsWith('/src/game/main.ts')) return;
  function replace(anchor, value) {
    if (src.split(anchor).length !== 2) throw Error(`Hunter replay hook changed: ${anchor}`);
    src = src.replace(anchor, value);
  }
  replace('loop.start();', 'window.fixture = {stage, sim, world, THREE, loop, chars, cam};');
  replace(".then(() => playerSpawn('start'));", `.then(async () => {
    await Promise.all([worldReady, charsReady]); playerSpawn('start'); window.readyToProbe = true;
  });`);
  replace('if (pv && !runEnded) cam.follow', 'window.posePlayer?.(pv); if (pv && !runEnded) cam.follow');
  replace('chars.sync(views, dt, t);', 'window.poseHunter?.(pv, views); chars.sync(views, dt, t);');
  replace('const hv: HudView =', 'if (window.poseHunter) return; const hv: HudView =');
  return src;
}

function setUp() {
  const { stage, sim, world, THREE: T, loop, chars, cam } = window.fixture;
  const { renderer, camera, scene } = stage;
  for (let i = 0; i < 12; i++) {
    for (let j = 0; j < 5; j++) loop.hooks.step(1/60);
    loop.hooks.render(0, 5/60);
  }
  const canes = world.root.children.filter(o => o.name === 'Cane sprays' || o.name === 'Cane shafts');
  if (canes.length !== 2) throw Error('Expected both shaft and spray draws in the forest');
  const roots = canes[0].geometry.attributes.root;
  const terrain = (x, z) => sim.physics.terrainHeight(x, z);
  // Seed 1: the densest clear eight-metre circle in the original fixture.
  // Do not move the site to make a failing camera or planting pass.
  const origin = { x: 0, y: terrain(0,596), z: 596 };
  let nearby = 0;
  for (let i = 0; i < roots.count; i++) {
    if (Math.hypot(roots.getX(i), roots.getZ(i)-origin.z) <= 8) nearby++;
  }
  if (!nearby) throw Error('The hunter fixture is no longer in bamboo');
  let player, hunter, step, speed;
  window.posePlayer = pv => {
    pv.pos = {...player}; pv.yaw = cam.yaw;
    if (speed) {
      pv.vel = { x: Math.sin(cam.yaw)*speed, y: 0, z: Math.cos(cam.yaw)*speed };
      pv.anim = speed > 3 ? 'run' : 'walk'; pv.animTime = 1 + step/60;
    }
  };
  const id = 98765;
  window.poseHunter = (pv, views) => {
    if (!hunter) return;
    const leap = step === 30;
    views.push({ ...(views.find(v => v.snowAssassin) ?? pv), id, kind: 'ninja', ninjaClass: 'phantom',
      snowAssassin: true, shadow: false, summonedBy: undefined, untargetable: false,
      pos: hunter, yaw: Math.atan2(player.x-hunter.x, player.z-hunter.z), vel: {x:0,y:0,z:0},
      anim: leap ? 'leapStrike' : 'portal', presence: step/30, animTime: leap ? 0 : step/60,
      animProgress: leap ? 0 : step/30, telegraph: 'leap', hp: 3, maxHp: 3,
      strikeAim: {pos: pv.pos, yaw: 0} });
  };
  const target = new T.WebGLRenderTarget(1280,720);
  const pixels = new Uint8Array(1280*720*4);
  function draw() {
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, 1280, 720, pixels);
    renderer.setRenderTarget(null);
  }
  function count() {
    draw();
    let n = 0;
    for (let i=0; i<pixels.length; i+=4) {
      if (pixels[i]>248 && pixels[i+1]<6 && pixels[i+2]>248) n++;
    }
    return n;
  }
  // Keep skinning, portal discard and depth; replace only the surviving coat
  // fragments' colour. Restore all state before advancing the next frame.
  const masks = new Map();
  function pair() {
    const actor = chars.actors.get(id);
    const coat = actor.root.children.filter(o => actor.coats.includes(o.material));
    if (!coat.length) throw Error('No hunter coat meshes');
    const restore = [];
    for (const o of coat) {
      const base = o.material;
      if (!masks.has(base)) {
        const mask = base.clone(); mask.uniforms = base.uniforms;
        mask.fragmentShader = base.fragmentShader.replace('#include <fog_fragment>', 'gl_FragColor=vec4(1.,0.,1.,1.);');
        if (mask.fragmentShader === base.fragmentShader) throw Error('Coat shader changed');
        masks.set(base, mask);
      }
      restore.push(() => { o.material = base; }); o.material = masks.get(base);
    }
    const visible = count();
    for (const child of [...scene.children, ...actor.root.children]) {
      if (child === actor.root || coat.includes(child) || !child.visible) continue;
      child.visible = false; restore.push(() => { child.visible = true; });
    }
    const total = count();
    for (const fn of restore) fn();
    if (!total || visible > total) throw Error(`Invalid coat mask: ${visible}/${total}`);
    return { visible, total, fraction: visible/total };
  }
  // One independent control: remove the actors and foreground vegetation.
  // Compare world pixels (including the ground) with and without the hunter
  // view. Keep every root past the local 1.5 m disturbance behind his back.
  function control() {
    for (const o of scene.children) if (o !== world.root) o.visible = false;
    const eye = camera.position;
    const dx = hunter.x-eye.x, dz = hunter.z-eye.z, d = Math.hypot(dx,dz);
    const rear = roots.clone();
    let kept = 0;
    for (let i=0; i<roots.count; i++) {
      const depth = ((roots.getX(i)-hunter.x)*dx + (roots.getZ(i)-hunter.z)*dz)/d;
      if (depth > 1.5) kept++;
      else rear.setXYZ(i, 10000, -10000, 10000);
    }
    for (const mesh of canes) mesh.geometry.setAttribute('root', rear);
    const actors = [{kind:'player', pos:player, height:1.7, yaw:cam.yaw, vel:{x:0,y:0,z:0}}];
    window.poseHunter(actors[0], actors);
    world.update(camera, 1, 0, actors);
    if (!canes[0].material.uniforms.groveChest.value.w || actors.length!==2 || !kept) throw Error('Inactive control');
    draw(); const before = pixels.slice();
    world.update(camera, 1, 0, actors.slice(0,1)); draw();
    let changed = 0;
    for (let i=0; i<pixels.length; i++) if (pixels[i]!==before[i]) changed++;
    return { rearRoots:kept, changedChannels:changed };
  }
  renderer.shadowMap.autoUpdate = false;
  window.probe = ({distance, angle, velocity, last}) => {
    player = {...origin}; speed = velocity; hunter = null; step = 0;
    cam.snap(player,-Math.PI/2);
    for (let j=0; j<12; j++) loop.hooks.render(1,.1);
    const x = origin.x-distance*Math.cos(angle*Math.PI/180), z = origin.z-distance*Math.sin(angle*Math.PI/180);
    hunter = {x,y:terrain(x,z),z};
    const samples = [];
    for (step=1; step<=30; step++) {
      if (speed) {
        cam.yaw = -Math.PI/2-Math.sign(angle)*Math.min(Math.abs(angle),24*step/60)*Math.PI/180;
        player.x += Math.sin(cam.yaw)*speed/60; player.z += Math.cos(cam.yaw)*speed/60;
        player.y = terrain(player.x,player.z);
      }
      loop.hooks.render(1,1/60);
      if (step===15 || step===30) samples.push(pair());
    }
    step = 30;
    return { samples, control: last ? control() : undefined };
  };
  return { origin, nearby };
}

const server = await createServer({ server:{host:'127.0.0.1',port:5179,strictPort:true,hmr:false},
  plugins:[{name:'hunter-replay',enforce:'pre',transform:replay}] });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({headless:true, args:process.platform==='darwin' ? ['--use-angle=metal','--enable-gpu'] : []});
  const page = await browser.newPage({viewport:{width:1280,height:720}});
  const errors = [];
  page.on('pageerror', e => errors.push(e));
  page.on('console', m => { if (m.type()==='error') errors.push(Error(m.text())); });
  await page.addInitScript(() => {
    let seed=1; Math.random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
  });
  await page.goto('http://127.0.0.1:5179/game.html?at=62,639&yaw=-90&skip=3&kills=25&seed=1',{timeout:300000});
  await page.waitForFunction(() => window.readyToProbe, null, {timeout:300000});
  const site = await page.evaluate(setUp);
  console.log(site);
  const rows = [], failures = [];
  for (const [distance,velocity] of [[4.5,0],[6,0],[7.5,0],[6,2.6],[6,4.7]]) {
    let pass = 0;
    for (const angle of [-40,-31,-22,-13,-4,4,13,22,31,40]) {
      const last = velocity===4.7 && angle===40;
      const row = await page.evaluate(args => window.probe(args), {distance,velocity,angle,last});
      if (errors.length) throw errors[0];
      rows.push({distance,velocity,angle,...row});
      if (row.samples.every(s => s.fraction>=.5)) pass++;
      if (last) {
        console.log('Ground and rear control:',row.control);
        if (row.control.changedChannels) failures.push('ground or rear vegetation changed');
      }
    }
    const label = `${distance} m, ${velocity} m/s: ${pass}/10 at both .25 and .50 s`;
    console.log(label);
    // Visibility is diagnostic: the warning, not a second hole through
    // the forest, now signals a hunter behind a shaft. Keep the rear check.
  }
  await mkdir('shots',{recursive:true});
  await writeFile('shots/hunter-sight.json',JSON.stringify({site,rows},null,2)+'\n');
  if (failures.length) throw Error(failures.join('; '));
} finally {
  await browser?.close(); await server.close();
}
