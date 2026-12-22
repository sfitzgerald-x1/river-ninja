// The crossing that needs Phase, for captures: pages/vfx.html?crossing=<view>[&t=<s>]
//   edge | back | foot (looking down) | flare (in the air, the moment to press) | ghost | caught (t = seconds after it takes him) | far
//   (ghost and caught also show the hint's line; &cost=1: <body data-cost> = ms a frame without and with the crossing)
//   check: is the solid sheet whole over the entire curtain? <body data-solid> = the least opaque pixel of many moments, 0..255
// A stand-in gorge; the drawing is the game's own, from a Crossing record (a 14 m gap, the spray 10.7 m out).
import * as T from 'three';
import type { CharacterView, Crossing, GameEvents, HudView } from '../../core/contract';
import { EventBus } from '../../core/events';
import { v3 } from '../../core/math';
import { createStage } from '../../core/three';
import { InkCharacterRenderer } from '../../render/characters';
import { InkVfx } from '../../render/vfx';
import { InkHud } from '../../ui';
const q = new URLSearchParams(location.search), mode = q.get('crossing') || 'edge', T0 = Number(q.get('t') ?? (mode === 'caught' ? 0.2 : 3));
const stage = createStage(), { scene, camera, renderer } = stage, DECK = 13.4;
scene.background = new T.Color('#cdd5d6'); scene.fog = new T.Fog('#cdd5d6', 45, 170);
scene.add(new T.HemisphereLight('#ffffff', '#9aa09c', 2.1)); const sun = new T.DirectionalLight('#fff4e0', 1.1); sun.position.set(6, 20, 10); scene.add(sun);
const box = (x: number, y: number, z: number, w: number, h: number, d: number, c: string) => { const m = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshLambertMaterial({ color: c })); m.position.set(x, y, z); scene.add(m); };
box(0, -0.5, -7, 160, 1, 60, '#6f8a97'); for (const s of [-1, 1]) for (const [z, d] of [[15, 26], [-29, 26]]) box(s * 32, DECK / 2 - 0.2, z, 56, DECK - 0.4, d, '#6d7069');
for (let i = 0; i < 26; i++) { box(0, DECK - 0.09, 0.26 + i * 0.52, 4, 0.18, 0.46, i % 2 ? '#7b3a2c' : '#6f3427'); box(0, DECK - 0.09, -14.26 - i * 0.52, 4, 0.18, 0.46, i % 2 ? '#7b3a2c' : '#6f3427'); }
for (const s of [-1, 1]) for (const z of [0, -14 - 13]) { for (let i = 0; i < 6; i++) box(s * 1.95, DECK + 0.5, z + 0.8 + i * 2.4, 0.16, 1.1, 0.16, '#5a241b'); box(s * 1.95, DECK + 1, z + 6.6, 0.12, 0.12, 12.4, '#5a241b'); }
const at = (d: number, h: number) => v3(0, DECK + h, -d);
const crossing: Crossing = { id: 7, power: 'phase', lipY: DECK, near: { min: v3(-2, DECK - 0.5, 0), max: v3(2, DECK + 3, 6) }, landing: { min: v3(-2, DECK - 0.5, -24), max: v3(2, DECK + 3, -14) },
  rise: [at(-1, 0.2), at(0.7, 1.4), at(2.4, 2.1), at(4, 2.4), at(5.7, 3.4), at(7.4, 3.8), at(7.9, 3.83)], step: { from: at(7.9, 3.83), to: at(14, 3.8) },
  curtain: { min: v3(-18.5, 0, -10.85), max: v3(18.5, DECK + 12, -10.55) } };
const bus = new EventBus<GameEvents>(), vfx = new InkVfx(); vfx.attach(bus); vfx.init(scene, camera); vfx.setLevel({ backdrop: {}, crossings: [crossing] } as never); vfx.setGroundSampler((_x, z) => ({ y: z > 0 || z < -14 ? DECK : 0, normal: v3(0, 1, 0) }) as never);
const player = { id: 1, kind: 'player', pos: v3(0, DECK, 0.9), vel: v3(), yaw: Math.PI, anim: 'idle', animTime: 0, animProgress: 0, grounded: true, height: 1.7, radius: 0.35, hp: 4, maxHp: 4 } as unknown as CharacterView & { crossingReady?: number };
if (mode === 'back') player.pos.z = 5.5; if (mode === 'far') Object.assign(player, { pos: v3(0, DECK, -15.5), yaw: 0 });
if (mode === 'flare') Object.assign(player, { pos: at(6.2, 3.5), anim: 'jump', grounded: false, crossingReady: 7 });
const hud = new InkHud('study.crossing'); hud.attach(bus); const hv = { hp: 4, maxHp: 4, shuriken: 5, shurikenMax: 5, charge: 0, boss: null, hidden: false, prompt: null, paused: false, dead: false, lockOn: null, mouseLocked: true } as unknown as HudView;
const chars = new InkCharacterRenderer(); chars.init(scene); let time = 0;
const look = () => {
  const p = player.pos, s = mode === 'far' ? -1 : 1;
  if (mode === 'foot') { camera.position.set(1.8, DECK + 4.4, 4); camera.lookAt(0.2, DECK - 7, -9.5); } else { camera.position.set(0.5 * s, p.y + 2.45, p.z + 4.6 * s); camera.lookAt(0.2 * s, p.y + 2.1, p.z - 6 * s); }
  camera.updateMatrixWorld();
};
const step = (n: number) => { for (let i = 0; i < n; i++) { time += 1 / 60; look(); chars.sync([player], 1 / 60, time); vfx.update(1 / 60, [player], time); hud.update(1 / 60, hv); } };
(async () => {
  if (mode === 'check') {
    vfx.update(1 / 60, [player], 1 / 60); const sheet = scene.getObjectByName('Crossing sheet') as T.Mesh<T.BufferGeometry, T.ShaderMaterial>, H = DECK + 12, W = 18.5, w = 1110, h = Math.round(w * H / (2 * W));
    const alone = new T.Scene(), eye = new T.OrthographicCamera(-W, W, H, 0, 0.1, 10), target = new T.WebGLRenderTarget(w, h), px = new Uint8Array(w * h * 4); eye.position.z = 5; sheet.material.blending = T.NoBlending; alone.add(sheet); sheet.position.set(0, 0, 0);
    renderer.setClearColor(0, 0); let least = 255, open = 0; const moments = 400;
    for (let i = 0; i < moments; i++) { sheet.material.uniforms.t.value = i * 0.173 + (i % 7) * 511.3; renderer.setRenderTarget(target); renderer.clear(); renderer.render(alone, eye); renderer.readRenderTargetPixels(target, 0, 0, w, h, px); for (let k = 3; k < px.length; k += 4) { if (px[k] < least) least = px[k]; if (px[k] < 250) open++; } }
    document.body.dataset.solid = JSON.stringify({ least, open, of: w * h * moments, moments }); document.body.dataset.done = '1'; return;
  }
  await chars.ready; step(mode === 'caught' || mode === 'ghost' ? 150 : Math.round(T0 * 60));
  if (mode === 'ghost') { bus.emit('hint', { id: 7, stage: 2 }); step(Math.round(T0 * 60)); }
  if (mode === 'caught') { Object.assign(player, { pos: at(10.3, 2.2), anim: 'hurt', grounded: false }); step(2); bus.emit('playerReturned', { pos: v3(0, DECK, 1.6), reason: 'water' }); bus.emit('hint', { id: 7, stage: 1, firstFall: true }); Object.assign(player, { pos: v3(0, DECK, 1.6), anim: 'idle', grounded: true }); step(Math.max(1, Math.round(T0 * 60))); }
  if (q.has('cost')) {
    const gl = renderer.getContext(), px = new Uint8Array(4), parts = scene.children.filter(o => o.name.startsWith('Crossing') && o.visible);
    const run = (on: boolean) => { for (const o of parts) o.visible = on; const t = performance.now(); for (let i = 0; i < 240; i++) { renderer.render(scene, camera); if (i % 8 === 7) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); } return (performance.now() - t) / 240; };
    run(true); const ms: number[][] = []; for (let i = 0; i < 5; i++) ms.push([run(false), run(true)].map(v => +v.toFixed(3))); for (const o of parts) o.visible = true;
    const t = performance.now(); for (let i = 0; i < 600; i++) vfx.crossings.update(time + i / 60, camera, player); document.body.dataset.cost = JSON.stringify({ size: [renderer.domElement.width, renderer.domElement.height], drawn: ms, updateMs: +((performance.now() - t) / 600).toFixed(4) });
  }
  renderer.render(scene, camera); const c = stage.beginOverlay(); vfx.drawScreen(c, stage.width, stage.height, time, stage.project); if (mode === 'ghost' || mode === 'caught') hud.draw(c, stage.width, stage.height, time, stage.project); document.body.dataset.done = '1';
})();
