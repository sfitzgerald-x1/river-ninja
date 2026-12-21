// The Bandit King's chop-leap landing, for captures: pages/vfx.html?king=<old|warn|lit>&after=<seconds>
//  old:  today's ring, from dropStart alone (his old 3.0 m radius), `after` s into the dive
//  warn: the announced landing tell (kind 'landing', his TRUE reach 3.5 m), `after` s into its 0.6 s warning
//  lit:  the same, on its landing frame: groundTellLit, land and groundTellEnd on one step, drawn lit at 3.5 m
// A 3.0 m and a 3.5 m guide circle are drawn on the floor (pale grey, thin) so the size reads. Sets <body data-done>.
import * as T from 'three';
import type { CharacterView, GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { createStage } from '../../core/three';
import { v3 } from '../../core/math';
import { InkCharacterRenderer } from '../../render/characters';
import { InkVfx } from '../../render/vfx';

const q = new URLSearchParams(location.search);
const mode = q.get('king') ?? 'warn', after = Number(q.get('after') ?? 0.4);
const stage = createStage();
const { scene, camera, renderer } = stage;
scene.background = new T.Color('#efe9dc');
scene.add(new T.HemisphereLight('#ffffff', '#b9b0a0', 2.2));
const sun = new T.DirectionalLight('#ffffff', 1.6); sun.position.set(4, 9, 6); scene.add(sun);
const ground = new T.Mesh(new T.PlaneGeometry(60, 60), new T.MeshLambertMaterial({ color: '#d9d1c1' }));
ground.rotation.x = -Math.PI / 2; scene.add(ground);
for (const r of [3.0, 3.5]) {
  const guide = new T.Mesh(new T.RingGeometry(r - 0.015, r + 0.015, 96), new T.MeshBasicMaterial({ color: r === 3 ? '#a9a296' : '#8d8578' }));
  guide.rotation.x = -Math.PI / 2; guide.position.set(0, 0.012, 0); scene.add(guide);
}

const bus = new EventBus<GameEvents>(), vfx = new InkVfx(), chars = new InkCharacterRenderer();
vfx.attach(bus); vfx.init(scene, camera); chars.init(scene);

const view = (id: number, kind: CharacterView['kind'], pos: T.Vector3, yaw: number, extra: Partial<CharacterView> = {}): CharacterView => ({
  id, kind, pos: v3(pos.x, pos.y, pos.z), vel: v3(0, 0, 0), yaw, anim: 'idle', animTime: 0, animProgress: 0, comboIndex: 0, charge: 0,
  grounded: true, wallNormal: null, climbDir: null, height: kind === 'player' ? 1.7 : 2.1, hp: 30, maxHp: 30,
  invulnerable: false, hitFlash: 0, awareness: 'alert', hidden: false, aim: null, targetId: null, ...extra,
} as CharacterView);
const king = view(2, 'ninja', new T.Vector3(0, 0, -5), 0, { boss: 'banditKing' } as Partial<CharacterView>);
const player = view(1, 'player', new T.Vector3(0.6, 0, 4.2), Math.PI);
const views = [king, player];
// The chase camera: behind the player, looking past him at the landing point (the origin).
camera.position.set(1.4, 3.4, 10.5); camera.lookAt(0, 0.4, -0.5); camera.updateMatrixWorld();

let time = 0;
const step = (dt: number) => {
  time += dt;
  chars.sync(views, dt, time);
  vfx.update(dt, views, time);
};

(async () => {
  await chars.ready;
  bus.emit('bossEngaged', { enemyId: 2, boss: 'banditKing', name: 'The Bandit King', fortId: 1 });
  for (let i = 0; i < 20; i++) step(1 / 60);
  const t0 = time;
  // His leap: from 5 m behind the landing point, in the air through the dive.
  king.anim = 'jump'; king.grounded = false;
  if (mode !== 'old') {
    bus.emit('groundTell', { ownerId: 2, kind: 'landing', a: v3(0, 0, 0), radius: 3.5, duration: 0.8, dangerStart: 0.6, startTime: t0,
      tellId: 5, litEvent: true } as unknown as GameEvents['groundTell']);
  }
  bus.emit('dropStart', { ownerId: 2, from: v3(0, 0, -5), to: v3(0, 0, 0), duration: 0.6, radius: 3.0 });
  const frames = Math.max(1, Math.round((mode === 'lit' ? 0.6 : after) * 60));
  for (let i = 0; i < frames; i++) {
    const k = Math.min(1, (i + 1) / 36);
    king.pos.z = -5 + 5 * k; king.pos.y = 3.2 * Math.sin(Math.PI * k);
    step(1 / 60);
  }
  if (mode === 'lit') {
    // The landing tick: lit, his landing (the damage), its end — all one step; then its frame is drawn.
    king.pos.y = 0; king.pos.z = 0; king.anim = 'dropLand'; king.grounded = true;
    bus.emit('groundTellLit', { ownerId: 2, tellId: 5 });
    bus.emit('land', { id: 2, pos: v3(0, 0, 0), impact: 14 });
    bus.emit('groundTellEnd' as never, { ownerId: 2, tellId: 5 } as never);
    step(1 / 60);
  }
  renderer.render(scene, camera);
  const c = stage.beginOverlay(); vfx.drawScreen(c, stage.width, stage.height, time, stage.project);
  document.body.dataset.done = '1';
})();
