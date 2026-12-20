// A boss ward's corner with the ward up, for captures: pages/vfx.html?wardCorner=<sw|se>&after=<s>
// &nudge=1: the door line's push instead — the player on the Ronin's gate line, nudged inward every tick (gateNudge).
// The journey (HEAD 2: the Ronin's court live, his ring and its wall caps), the real world renderer and ink post,
// and the Ronin's ward raised by its gate event; the camera inside the court on that corner.
import type { CharacterView, GameEvents } from '../../core/contract';
import { v3 } from '../../core/math';
import { InkCharacterRenderer } from '../../render/characters';
import { EventBus } from '../../core/events';
import { createStage } from '../../core/three';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { InkVfx } from '../../render/vfx';
import { InkWorldRenderer } from '../../render/world';
import { InkPost } from '../../render/ink/post';

const q = new URLSearchParams(location.search);
const corner = q.get('wardCorner') === 'se' ? 'se' : 'sw', after = Number(q.get('after') ?? 1.6);
const level = buildJourney(1);
const fort = level.forts.find(f => f.id === 3)!;
const stage = createStage();
const { scene, camera, renderer } = stage;
const bus = new EventBus<GameEvents>(), world = new InkWorldRenderer(), vfx = new InkVfx(), post = new InkPost();
world.init(level, scene, renderer, bus);
vfx.attach(bus); vfx.init(scene, camera);
const physics = new PhysicsWorld(level);
vfx.setLevel?.(level); vfx.setPhysics?.(physics);
post.setSize(stage.width, stage.height, Math.min(2, devicePixelRatio));
// The court's floor and its ring corners (the ward's centre lines).
const F = Math.min(...(fort.wards ?? []).map(b => b.min.y));
const target = corner === 'sw' ? { x: 29.8, z: 488.8 } : { x: 62.2, z: 488.8 };
camera.position.set(corner === 'sw' ? 41 : 51, F + 4.2, 499); camera.lookAt(target.x, F + 6, target.z); camera.updateMatrixWorld();

let time = 0;
if (q.get('nudge') === '1') {
  // The gate's middle, the court's middle (its wards' centre), and the inward axis between them.
  const g = fort.gate!, wards = fort.wards ?? [];
  const gx = (g.min.x + g.max.x) / 2, gz = (g.min.z + g.max.z) / 2;
  const cx = wards.reduce((a, b) => a + (b.min.x + b.max.x) / 2, 0) / Math.max(1, wards.length);
  const cz = wards.reduce((a, b) => a + (b.min.z + b.max.z) / 2, 0) / Math.max(1, wards.length);
  const l = Math.hypot(cx - gx, cz - gz) || 1, dir = v3((cx - gx) / l, 0, (cz - gz) / l);
  const pos = v3(gx + dir.x * 0.3, 0, gz + dir.z * 0.3);
  const floor = () => { pos.y = physics.groundHeight(pos.x, pos.z, F + 3).y; };
  floor();
  const chars = new InkCharacterRenderer(); chars.init(scene);
  const player = {
    id: 1, kind: 'player', pos, vel: v3(dir.x * 1.2, 0, dir.z * 1.2), yaw: Math.atan2(-dir.x, -dir.z), anim: 'idle', animTime: 0, animProgress: 0,
    comboIndex: 0, charge: 0, grounded: true, wallNormal: null, climbDir: null, height: 1.7, hp: 5, maxHp: 5, invulnerable: false,
    hitFlash: 0, awareness: 'alert', hidden: false, aim: null, targetId: null,
  } as unknown as CharacterView;
  const views = [player];
  const aim = () => { camera.position.set(pos.x + dir.x * 4.2, pos.y + 2.4, pos.z + dir.z * 4.2); camera.lookAt(pos.x, pos.y + 0.6, pos.z); camera.updateMatrixWorld(); };
  aim();
  const stepN = (dt: number) => { time += dt; world.update(camera, time, dt, views); chars.sync(views, dt, time); vfx.update(dt, views, time); };
  (async () => {
    await chars.ready;
    for (let i = 0; i < 20; i++) stepN(1 / 60);
    bus.emit('gate', { fortId: fort.id, closed: false, closeIn: 0.8 });
    for (let i = 0; i < Math.round(after * 60); i++) {
      // The core walks him inward a step each tick (its motor half) and says so: gateNudge.
      pos.x += dir.x * 1.2 / 60; pos.z += dir.z * 1.2 / 60; floor();
      bus.emit('gateNudge', { fortId: fort.id, actorId: 1, dir: { ...dir }, minClear: 0.4 });
      stepN(1 / 60); aim();
    }
    post.render(renderer, scene, camera, time);
    document.body.dataset.done = '1';
  })();
} else {
  const step = (dt: number) => { time += dt; world.update(camera, time, dt, []); vfx.update(dt, [], time); };
  for (let i = 0; i < 20; i++) step(1 / 60);
  bus.emit('gate', { fortId: fort.id, closed: false, closeIn: 0.8 });
  for (let i = 0; i < Math.round(after * 60); i++) step(1 / 60);
  post.render(renderer, scene, camera, time);
  document.body.dataset.done = '1';
}
