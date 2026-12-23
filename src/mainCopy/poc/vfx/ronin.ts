// The Hollow Ronin's marked cuts, for captures: pages/vfx.html?ronin=<string|feint|beat>&after=<seconds>
//  string: a three-cut teleport string; each cut is marked 36 ticks before it lands, cut to cut 54 ticks
//  feint:  three portals open, each marked; the two fakes end (teleportCancelled 'feint') at 0.3 s
//  beat:   his half-health beat (bossPhase beat 1.0): the HUD sting; the centre portal (teleport events, no wedge) at 18–54 ticks
// Sets <body data-done> once the frame `after` seconds into the script is on screen.
import * as T from 'three';
import type { CharacterView, GameEvents, HudView } from '../../core/contract';
import { EventBus } from '../../core/events';
import { createStage } from '../../core/three';
import { v3 } from '../../core/math';
import { InkCharacterRenderer } from '../../render/characters';
import { InkVfx } from '../../render/vfx';
import { InkHud } from '../../ui';

const q = new URLSearchParams(location.search);
const mode = q.get('ronin') ?? 'string', after = Number(q.get('after') ?? 0.3);
const stage = createStage();
const { scene, camera, renderer } = stage;
scene.background = new T.Color('#efe9dc');
scene.add(new T.HemisphereLight('#ffffff', '#b9b0a0', 2.2));
const sun = new T.DirectionalLight('#ffffff', 1.6); sun.position.set(4, 9, 6); scene.add(sun);
const ground = new T.Mesh(new T.PlaneGeometry(80, 80), new T.MeshLambertMaterial({ color: '#d9d1c1' }));
ground.rotation.x = -Math.PI / 2; scene.add(ground);

const bus = new EventBus<GameEvents>(), vfx = new InkVfx(), chars = new InkCharacterRenderer(), hud = new InkHud('poc.ronin');
vfx.attach(bus); vfx.init(scene, camera); chars.init(scene); hud.attach(bus);
vfx.setGroundSampler(() => ({ y: 0, normal: { x: 0, y: 1, z: 0 } }));

const view = (id: number, kind: CharacterView['kind'], x: number, z: number, yaw: number, extra: Partial<CharacterView> = {}): CharacterView => ({
  id, kind, pos: v3(x, 0, z), vel: v3(0, 0, 0), yaw, anim: 'idle', animTime: 0, animProgress: 0, comboIndex: 0, charge: 0,
  grounded: true, wallNormal: null, climbDir: null, height: kind === 'player' ? 1.7 : 1.85, hp: 60, maxHp: 120,
  invulnerable: false, hitFlash: 0, awareness: 'alert', hidden: false, aim: null, targetId: null, ...extra,
} as CharacterView);
// The player at the court's south side facing +z; the chase camera 6.5 m behind and up.
const player = view(1, 'player', 0, -2.5, 0);
const ronin = view(9, 'shogun', 0, 4, Math.PI, { boss: 'hollowRonin' });
const views = [ronin, player];
camera.position.set(1.4, 3.6, -2.5 - 6.2); camera.lookAt(0, 0.6, 3); camera.updateMatrixWorld();
const hudView = (): HudView => ({ hp: 4, maxHp: 5, shuriken: 3, shurikenMax: 5, charge: 0, hidden: false, prompt: null, paused: false,
  dead: false, lockOn: null, boss: { name: 'The Hollow Ronin', hp: ronin.hp, maxHp: ronin.maxHp, id: 'hollowRonin' } } as HudView);

let time = 0;
const script: [number, () => void][] = [];
const at = (t: number, f: () => void) => script.push([t, f]);
const T60 = 1 / 60;
const cut = (x: number, z: number, yaw: number, extra: Partial<GameEvents['groundTell']>) =>
  bus.emit('groundTell', { ownerId: 9, kind: 'cutWedge', a: v3(x, 0, z), radius: 2.6, halfAngleDeg: 60, yaw, duration: 0.6, startTime: time, ...extra });
const toward = (x: number, z: number) => Math.atan2(player.pos.x - x, player.pos.z - z);

if (mode === 'string') {
  // Three cuts from three points round the player, 54 ticks apart: 18 bodyless, then 36 marked.
  const pts: [number, number][] = [[-2.6, 2.4], [2.8, 1.2], [-0.4, 3.6]];
  pts.forEach(([x, z], i) => {
    const t0 = i * 54 * T60;
    at(t0, () => {
      bus.emit('teleport', { actorId: 9, phase: 'vanish', from: v3(ronin.pos.x, 0, ronin.pos.z), to: v3(x, 0, z), duration: 18 * T60 });
      ronin.presence = 0;
    });
    at(t0 + 18 * T60, () => {
      bus.emit('teleport', { actorId: 9, phase: 'appear', from: v3(ronin.pos.x, 0, ronin.pos.z), to: v3(x, 0, z), duration: 36 * T60 });
      ronin.pos = v3(x, 0, z); ronin.yaw = toward(x, z); ronin.presence = 1;
      cut(x, z, toward(x, z), { index: i + 1 });
      bus.emit('enemyTelegraph', { enemyId: 9, pos: v3(x, 1, z), kind: 'leap', duration: 36 * T60 });
    });
  });
} else if (mode === 'feint') {
  const pts: [number, number][] = [[-3, 2.2], [0, 4], [3, 2.2]];
  at(0, () => { bus.emit('teleport', { actorId: 9, phase: 'vanish', from: v3(0, 0, 4), to: v3(0, 0, 4), duration: 18 * T60 }); ronin.presence = 0; });
  at(18 * T60, () => pts.forEach(([x, z], i) => {
    bus.emit('teleport', { actorId: 9, phase: 'appear', from: v3(0, 0, 4), to: v3(x, 0, z), duration: 36 * T60, portalId: i });
    cut(x, z, toward(x, z), { portalId: i });
  }));
  // The fakes end: the left and right portals; he comes out of the centre one.
  at(18 * T60 + 0.3, () => [0, 2].forEach(i => bus.emit('teleportCancelled', { actorId: 9, pos: v3(pts[i][0], 0, pts[i][1]), reason: 'feint', portalId: i })));
} else {
  at(0, () => {
    bus.emit('bossPhase', { enemyId: 9, fortId: 3, phase: 2, boss: 'hollowRonin', beat: 1 });
    bus.emit('teleport', { actorId: 9, phase: 'vanish', from: v3(0, 0, 4), to: v3(0, 0, 3), duration: 18 * T60 });
    ronin.secondHalf = true;
  });
  for (let k = 0; k <= 18; k++) at(k * T60, () => { ronin.presence = 1 - k / 18; });
  at(18 * T60, () => {
    bus.emit('teleport', { actorId: 9, phase: 'appear', from: v3(0, 0, 4), to: v3(0, 0, 3), duration: 36 * T60 });
    ronin.pos = v3(0, 0, 3); ronin.yaw = Math.PI; // the re-form is not a cut: no wedge (as the mechanics emit it)
  });
  for (let k = 0; k <= 6; k++) at((54 + k) * T60, () => { ronin.presence = k / 6; });
}

const step = (dt: number) => {
  time += dt;
  while (script.length && script[0][0] <= time - 0.5 + 1e-6) script.shift()![1]();
  chars.sync(views, dt, time);
  vfx.update(dt, views, time);
  hud.update(dt, hudView());
};

(async () => {
  await chars.ready;
  script.sort((a, b) => a[0] - b[0]);
  bus.emit('bossEngaged', { enemyId: 9, fortId: 3, name: 'The Hollow Ronin', boss: 'hollowRonin' });
  for (let i = 0; i < 30; i++) step(T60); // settle; the script starts at 0.5 s
  const frames = Math.max(0, Math.round(after * 60));
  for (let i = 0; i < frames; i++) step(T60);
  renderer.render(scene, camera);
  const c = stage.beginOverlay();
  vfx.drawScreen(c, stage.width, stage.height, time, stage.project);
  hud.draw(c, stage.width, stage.height, time, stage.project);
  document.body.dataset.done = '1';
})();
