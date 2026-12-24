// FROM WHERE CAN THE WHITE BY THE HIDDEN SHURIKEN, OR THE BLADE, BE SEEN? This count decides, not the row in sakuraHidden.test.ts (the captain, 2026-12-23): the game's own camera on the maze's
// path, in the camp, along the inside of its fence and on the tower's roof, seven tilts over all it allows, seven directions, 6.5 and 12 m out; the pixels of him and of the blade are counted by drawing
// each picture with and without them (after World Art 2's check of his cherries' fade). "Clear" is more than 60 px of him or 20 of the blade in 960 x 540. The control, from the path's own end, must see both.
// DO NOT TRUST ITS ZERO ANY MORE (2026-12-24): since #847 a tree opens only after the player has been covered for 0.4 s, and this count holds each view for 0.05 s, so it sees every tree shut. Its own
// control has fallen from 563 px of the white to 53. It does not look from the run along the palisade (#741) either: from up there 19 of 12,495 views at 6.5 m are open, and the captain has accepted
// them. On the same day a count that held every view until the trees had settled found none of the 6,468 from path, camp, fence and roof open at 6.5 m.
//   node src/world/journey/sakuraHiddenSight.mjs <folder for the pictures> <port>     (from the root; it switches the maze on by itself; about five minutes, in a browser slot)
import { createServer } from 'vite'; import { chromium } from 'playwright'; import fs from 'node:fs';
const [out, port] = process.argv.slice(2);
const server = await createServer({ server: { host: '127.0.0.1', port: +port, strictPort: true, hmr: false }, logLevel: 'error', optimizeDeps: { entries: ['game.html'] }, plugins: [{ name: 'sight', enforce: 'pre', transform(src, id) {
  if (id.includes('/src/world/')) return src.replace(/(export const (?:SAKURA_MAZE_ON|SAKURA_STEPS_ON|SAKURA_HIDDEN_ON|SAKURA_GROUND_ON|SAKURA_BLEND_ON) = \{ on: )false/g, '$1true');
  if (!id.split('?')[0].endsWith('/src/game/main.ts')) return;
  const a = 'loop.start();', b = ".then(() => playerSpawn('start'))"; if (src.split(a).length !== 2 || src.split(b).length !== 2) throw Error('main.ts has changed');
  return src.replace(a, 'window.game={stage,sim,level,cam,world,loop,player,chars};').replace(b, ".then(async()=>{await Promise.all([worldReady,charsReady]);playerSpawn('start');for(let f=0;f<125;f++) sim.step(undefined,1/60); spawnT=0;awaitingStart=false;window.bootDone=true;})");
} }] });
await server.listen(); const browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
let bad = 0;
try {
  const p = await browser.newPage({ viewport: { width: 960, height: 540 } }); p.on('pageerror', (e) => { bad++; console.error('PAGE ERROR', String(e).slice(0, 300)); });
  await p.goto(`http://127.0.0.1:${port}/game.html?debug&at=52,-77&yaw=48`, { timeout: 270000, waitUntil: 'commit' }); await p.waitForFunction(() => window.bootDone, null, { timeout: 270000 });
  const res = await p.evaluate(() => {
    const { cam, loop, world, chars, level, sim, player, stage: { renderer: r, camera, scene } } = game, gl = r.getContext(), w = r.domElement.width, h = r.domElement.height, a = new Uint8Array(w * h * 4), b = new Uint8Array(w * h * 4);
    const ph = sim.actors.find((q) => Math.abs(q.pos.x - 35.5) < 0.1 && Math.abs(q.pos.z + 79.9) < 0.1); if (!ph) throw Error('the white is missing');
    Object.assign(player.pos, { x: 35.5, y: sim.physics.terrainHeight(35.5, -72.4), z: -72.4 }); cam.distance = 6.5; cam.pitch = -0.12; cam.snap(player.pos, Math.PI); for (let j = 0; j < 8; j++) loop.hooks.render(1, 1 / 60);
    if (!chars.actors.get(ph.id)) throw Error(`the white is not drawn: ${JSON.stringify([ph.id, [...chars.actors.keys()].slice(0, 40)])}`);
    const item = world.finds.live.get(701); if (!item) throw Error('the find is missing');
    const { index, start, count, glint } = item, saved = index.array.slice(start, start + count), root = chars.actors.get(ph.id).root, cx = 35.5, cz = -76.6, H = (x, z) => sim.physics.terrainHeight(x, z);
    const white = (on) => { root.visible = on; }, blade = (on) => { if (on) index.array.set(saved, start); else index.array.fill(0, start, start + count); index.needsUpdate = true; glint.visible = on; };
    const read = (to) => { r.render(scene, camera); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, to); }, diff = () => { let n = 0; for (let j = 0; j < a.length; j += 4) if (a[j] !== b[j] || a[j + 1] !== b[j + 1] || a[j + 2] !== b[j + 2]) n++; return n; };
    const places = [], put = (n, x, z, y = H(x, z)) => places.push([n, x, y, z]);
    const pts = level.paths.find((q) => q.id === 'sakura-maze').points;
    for (let i = 1; i < pts.length; i++) { const A = pts[i - 1], B = pts[i], l = Math.hypot(B.x - A.x, B.z - A.z), n = Math.max(1, Math.round(l / 2)); for (let k = 0; k < n; k++) { const x = A.x + ((B.x - A.x) * k) / n, z = A.z + ((B.z - A.z) * k) / n; if (z > -112 && Math.hypot(x - cx, z - cz) < 34) put('path', x, z); } }
    const inside = (x, z, m) => level.solids.some((s) => x > s.box.min.x - m && x < s.box.max.x + m && z > s.box.min.z - m && z < s.box.max.z + m && s.box.max.y > H(x, z) + 0.3 && s.box.min.y < H(x, z) + 1.7);
    for (let x = 48.5; x < 64; x += 2.5) for (let z = -76; z < -63; z += 2.5) if (H(x, z) < 9 && !inside(x, z, 0.3)) put('camp', x, z);
    for (const s of level.solids) { if (s.tag !== 'camp-watch-palisade') continue; const x = (s.box.min.x + s.box.max.x) / 2, z = (s.box.min.z + s.box.max.z) / 2; if (z > -77 || x > 53) continue; let m = Infinity, q; for (const o of pts) { const e = Math.hypot(o.x - x, o.z - z); if (e < m) (m = e), (q = o); } const px = x + ((x - q.x) / m) * 0.8, pz = z + ((z - q.z) / m) * 0.8; if (Math.hypot(px - cx, pz - cz) > 10) put('fence', px, pz); }
    const roof = level.solids.find((s) => s.tag === 'camp-watch-roof').box; for (const u of [0.15, 0.5, 0.85]) for (const v of [0.15, 0.5, 0.85]) put('roof', roof.min.x + (roof.max.x - roof.min.x) * u, roof.min.z + (roof.max.z - roof.min.z) * v, roof.max.y);
    const look = (x, y, z, yaw, pitch, d) => { Object.assign(player.pos, { x, y, z }); cam.distance = d; cam.pitch = pitch; cam.snap(player.pos, yaw); cam.pitch = pitch; for (let j = 0; j < 3; j++) loop.hooks.render(1, 1 / 60); };
    const rows = [], views = {}, v3 = root.position.clone(), auto = r.shadowMap.autoUpdate;
    const measure = () => { r.shadowMap.autoUpdate = false; read(a); white(false); blade(false); read(b); white(true); blade(true); let W = 0, B = 0; if (diff()) { white(false); read(b); W = diff(); white(true); blade(false); read(b); B = diff(); blade(true); } r.shadowMap.autoUpdate = auto; return [W, B]; };
    for (const [name, x, y, z] of places) for (const d of [6.5, 12]) for (const pitch of [0.7, 0.3, -0.1, -0.35, -0.6, -0.87, -1.15]) for (const off of [-45, -30, -15, 0, 15, 30, 45]) {
      const yaw = Math.atan2(35.5 - x, -79.9 - z) + (off * Math.PI) / 180; look(x, y, z, yaw, pitch, d);
      v3.set(35.5, root.position.y + 1, -79.9).project(camera); const on = Math.abs(v3.x) < 1.1 && Math.abs(v3.y) < 1.15 && v3.z < 1; views[name] ??= [0, 0]; views[name][0]++; if (!on) continue; views[name][1]++;
      const [W, B] = measure(); if (W || B) rows.push({ name, x: +x.toFixed(1), z: +z.toFixed(1), y, d, pitch, off, yaw, W, B, eye: camera.position.toArray().map((q) => +q.toFixed(1)) });
    }
    // the control: from the path's own end he must be seen
    look(35.5, H(35.5, -72.4), -72.4, Math.PI, -0.12, 6.5); const control = measure();
    rows.sort((q, s) => s.W + s.B - q.W - q.B); const pngs = {}, shoot = (n, q) => { look(q.x, q.y, q.z, q.yaw, q.pitch, q.d); r.render(scene, camera); pngs[n] = r.domElement.toDataURL().split(',')[1]; };
    ['path', 'camp', 'fence', 'roof'].forEach((n) => [6.5, 12].forEach((d) => { const q = rows.find((s) => s.name === n && s.d === d); if (q) shoot(`${n}-${d}`, q); }));
    // the two views of 23 December, always the same: from the path over the fence, and from the inside of the fence
    for (const [n, x, z, pitch, off] of [['same-path', 43.8, -86, -0.87, -45], ['same-fence', 45.2, -79.9, -0.35, 45]]) { const yaw = Math.atan2(35.5 - x, -79.9 - z) + (off * Math.PI) / 180, q = { x, y: H(x, z), z, yaw, pitch, d: 6.5 }; look(q.x, q.y, q.z, yaw, pitch, 6.5); views[n] = [measure().join('/'), 0]; shoot(n, q); }
    return { rows, views, control, places: places.length, pngs, size: [w, h] };
  });
  console.log(`SIGHT ${res.places} places, picture ${res.size}, control (white, blade) ${res.control}`);
  for (const [n, [v]] of Object.entries(res.views)) if (n.startsWith('same')) console.log(`SIGHT ${n}: white/blade ${v} px`);
  for (const [n, [all, on]] of Object.entries(res.views)) if (!n.startsWith('same')) for (const d of [6.5, 12]) { const q = res.rows.filter((s) => s.name === n && s.d === d); console.log(`SIGHT ${n} at ${d} m: ${all / 2} views (${on} in frame over both distances); white seen in ${q.filter((s) => s.W).length}, clear (white over 60 px or blade over 20) in ${q.filter((s) => s.W > 60 || s.B > 20).length}, blade in ${q.filter((s) => s.B).length}; most ${Math.max(0, ...q.map((s) => s.W))} and ${Math.max(0, ...q.map((s) => s.B))} px; from ${new Set(q.map((s) => `${s.x},${s.z}`)).size} places`); }
  for (const q of res.rows.slice(0, 25)) console.log(`SIGHT   ${q.name} (${q.x}, ${q.z}) ${q.d} m, ${Math.round((q.pitch * 180) / Math.PI)}° down, off ${q.off}: white ${q.W} px, blade ${q.B} px, camera ${q.eye}`);
  fs.writeFileSync(`${out}/rows.json`, JSON.stringify(res.rows)); for (const [n, s] of Object.entries(res.pngs)) fs.writeFileSync(`${out}/${n}.png`, Buffer.from(s, 'base64'));
} finally { await browser.close(); await server.close(); }
process.exit(bad ? 1 : 0);
