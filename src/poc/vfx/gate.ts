// A barred gate lifting (#449), for captures: pages/vfx.html?gate=<live|restored>&after=<seconds after the event>
//  live:     a fake live `barredGate`: the ink dust off the bar's foot and top, and the HUD's "The way is open"
//  restored: a resume's `restored: true` snapshot: nothing (World Art draws the bar already open)
// The bar here is a greybox stand-in rising over `liftIn` (World Art draws the real bar, its lift and its lock seal).
// Sets <body data-done> once the frame `after` seconds past the event is on screen.
import * as T from 'three';
import type { CharacterView, GameEvents, HudView, Level } from '../../core/contract';
import { EventBus } from '../../core/events';
import { createStage } from '../../core/three';
import { v3 } from '../../core/math';
import { InkVfx } from '../../render/vfx';
import { InkHud } from '../../ui';
import { rehearsal } from './study';

const q = new URLSearchParams(location.search);
const mode = q.get('gate') === 'restored' ? 'restored' : 'live', after = Number(q.get('after') ?? 0.15), liftIn = 1.2;
const stage = createStage();
const { scene, camera, renderer } = stage;
rehearsal(stage);

// A 6 m bar across a gateway 10 m ahead: 3 m high, 0.4 m deep.
const bar = { min: v3(-3, 0, -10.2), max: v3(3, 3, -9.8) };
const mesh = new T.Mesh(new T.BoxGeometry(6, 3, 0.4), new T.MeshLambertMaterial({ color: '#4a3b2c' }));
mesh.position.set(0, 1.5, -10); scene.add(mesh);
for (const x of [-3.6, 3.6]) {
  const post = new T.Mesh(new T.BoxGeometry(1.2, 5, 1.2), new T.MeshLambertMaterial({ color: '#8d8679' }));
  post.position.set(x, 2.5, -10); scene.add(post);
}

const bus = new EventBus<GameEvents>(), vfx = new InkVfx(), hud = new InkHud('river-ninja.sandbox.gate');
vfx.attach(bus); vfx.init(scene, camera); hud.attach(bus);
vfx.setLevel({ backdrop: {} as Level['backdrop'], barredGates: [{ id: 3, bar: [bar], court: { min: v3(-6, -0.5, -20), max: v3(6, 3, -10.5) }, groups: [1] }] });
const player = { id: 1, kind: 'player', pos: v3(0.6, 0, -4), vel: v3(0, 0, 0), yaw: Math.PI, anim: 'idle', grounded: true, height: 1.7, hp: 4, maxHp: 4 } as CharacterView;
const view = { hp: 4, maxHp: 4, shuriken: 3, shurikenMax: 5, charge: 0, boss: null, hidden: false, prompt: null, paused: false, dead: false, lockOn: null } as unknown as HudView;
camera.position.set(1.4, 2.6, 2.2); camera.lookAt(0, 1.2, -10); camera.updateMatrixWorld();

let time = 0, liftAt = Infinity;
const step = (dt: number) => {
  time += dt;
  // The stand-in bar rises over liftIn (eased), as World Art's will.
  const k = Math.min(1, Math.max(0, (time - liftAt) / liftIn));
  mesh.position.y = 1.5 + 3.4 * (k * k * (3 - 2 * k));
  vfx.update(dt, [player], time);
  hud.update(dt, view);
};

(async () => {
  for (let i = 0; i < 30; i++) step(1 / 60);
  liftAt = mode === 'live' ? time : -Infinity;
  bus.emit('barredGate', { gateId: 3, pos: v3(0, 1.5, -10), liftIn, ...(mode === 'restored' ? { restored: true } : {}) });
  const frames = Math.max(1, Math.round(after * 60));
  for (let i = 0; i < frames; i++) step(1 / 60);
  renderer.render(scene, camera);
  const c = stage.beginOverlay();
  vfx.drawScreen(c, stage.width, stage.height, time, stage.project);
  hud.draw(c, stage.width, stage.height, time, stage.project);
  document.body.dataset.done = '1';
})();
