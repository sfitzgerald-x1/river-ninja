// The blue heavy's armour, for captures: pages/vfx.html?armour=<guard|front|back|thrown>&after=<seconds>
//  guard:  a sword swing deflected off his front guard (deflect, guard: true)
//  thrown: a shuriken ricocheting off his front guard (its trail ends on the guard)
//  front:  a blow landing through his front armour (hit, armoured: 'heavy' or ?light)
//  back:   a clean blow from behind (hit, no armour): today's full ink burst
// Sets <body data-done> once the frame `after` seconds past the event is on screen.
import * as T from 'three';
import type { CharacterView, GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { createStage } from '../../core/three';
import { v3 } from '../../core/math';
import { InkCharacterRenderer } from '../../render/characters';
import { InkVfx } from '../../render/vfx';

const q = new URLSearchParams(location.search);
const mode = q.get('armour') ?? 'guard', after = Number(q.get('after') ?? 0.05);
const stage = createStage();
const { scene, camera, renderer } = stage;
scene.background = new T.Color('#efe9dc');
scene.add(new T.HemisphereLight('#ffffff', '#b9b0a0', 2.2));
const sun = new T.DirectionalLight('#ffffff', 1.6); sun.position.set(4, 9, 6); scene.add(sun);
const ground = new T.Mesh(new T.PlaneGeometry(60, 60), new T.MeshLambertMaterial({ color: '#d9d1c1' }));
ground.rotation.x = -Math.PI / 2; scene.add(ground);

const bus = new EventBus<GameEvents>(), vfx = new InkVfx(), chars = new InkCharacterRenderer();
vfx.attach(bus); vfx.init(scene, camera); chars.init(scene);

// He faces +z; the player stands in front (guard, front, thrown) or behind (back).
const behind = mode === 'back';
const view = (id: number, kind: CharacterView['kind'], z: number, yaw: number, extra: Partial<CharacterView> = {}): CharacterView => ({
  id, kind, pos: v3(0, 0, z), vel: v3(0, 0, 0), yaw, anim: 'idle', animTime: 0, animProgress: 0, comboIndex: 0, charge: 0,
  grounded: true, wallNormal: null, climbDir: null, height: kind === 'player' ? 1.7 : 1.9, hp: 30, maxHp: 30,
  invulnerable: false, hitFlash: 0, awareness: 'alert', hidden: false, aim: null, targetId: null, ...extra,
} as CharacterView);
const heavy = view(7, 'ninja', 0, 0, { ninjaClass: 'heavy', guard: behind ? 'open' : 'deflect', guardArcDeg: 55 });
const player = view(1, 'player', behind ? -1.6 : 1.6, behind ? 0 : Math.PI, { anim: 'attack', animProgress: 0.45 });
const views = [heavy, player];
// The game's chase camera: 6.5 m behind the player, a little up and to the side, looking past him at the heavy.
const side = behind ? -1 : 1;
camera.position.set(1.1, 2.5, side * (1.6 + 6.4)); camera.lookAt(0, 1.2, 0); camera.updateMatrixWorld();

let time = 0;
const step = (dt: number) => {
  time += dt;
  chars.sync(views, dt, time);
  vfx.update(dt, views, time);
};

(async () => {
  await chars.ready;
  for (let i = 0; i < 30; i++) step(1 / 60);
  // Melee contact as combat reports it: body-centred (the VFX puts it out on his armour), travelling from the player.
  const pos = v3(0, 1.05, 0), dir = v3(0, 0, behind ? 1 : -1);
  if (mode === 'guard' || mode === 'thrown') {
    if (mode === 'thrown') {
      // A shuriken in flight toward him: its trail ends on the guard and the weapon glances off.
      bus.emit('throw', { ownerId: 1, projectileId: 900, pos: v3(0, 1.25, 1.2), vel: v3(0, 0, -22), kind: 'shuriken' });
      step(1 / 60);
    }
    bus.emit('deflect', { attackerId: 1, targetId: 7, pos, dir, guard: true, kind: mode === 'thrown' ? 'shuriken' : 'swipe' } as GameEvents['deflect']);
  } else {
    bus.emit('hit', { attackerId: 1, targetId: 7, pos, damage: 1, kind: 'swipe', dir, killed: false, heavy: false,
      ...(mode === 'front' ? { armoured: q.has('light') ? 'light' : 'heavy' } : {}) });
  }
  const frames = Math.max(1, Math.round(after * 60));
  for (let i = 0; i < frames; i++) step(1 / 60);
  renderer.render(scene, camera);
  const c = stage.beginOverlay(); vfx.drawScreen(c, stage.width, stage.height, time, stage.project);
  document.body.dataset.done = '1';
})();
