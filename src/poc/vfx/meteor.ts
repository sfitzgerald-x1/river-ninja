// The Dragon Empress's meteor, for captures: pages/vfx.html?meteor&after=<s>&cam=<floor|top|wide>
//  The nearest raised top in her real court (a solid 1.5–8 m above her floor, at least 2 m each way) is marked for 1 s
//  (groundTell kind 'meteor') while her dragon dives from above her onto it; the blast lands at 1 s; then it burns 4 s.
//  floor: from the court floor below the top · top: on the top, behind the player standing there · wide: her and the top.
// On the journey: her real court (the world renderer and ink post), her and the player's models.
import type { CharacterView, GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { createStage } from '../../core/three';
import { v3, type Box3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { InkCharacterRenderer } from '../../render/characters';
import { InkVfx } from '../../render/vfx';
import { InkWorldRenderer } from '../../render/world';
import { InkPost } from '../../render/ink/post';

const q = new URLSearchParams(location.search);
const after = Number(q.get('after') ?? 0.6), cam = q.get('cam') ?? 'floor';
const level = buildJourney(1);
const spawn = level.spawns.enemies.find(s => s.boss === 'dragonEmpress')!;
// Her court's water channel is being removed from the world: drop the water within her court here, as it will be.
level.rivers = level.rivers.filter(r => !r.points.some(p => Math.hypot(p.x - spawn.pos.x, p.y - spawn.pos.z) < 24));
const physics = new PhysicsWorld(level);
/** Her real spawn id. */
const HER = spawn.id;
const stage = createStage();
const { scene, camera, renderer } = stage;
const bus = new EventBus<GameEvents>(), world = new InkWorldRenderer(), vfx = new InkVfx(), chars = new InkCharacterRenderer(), post = new InkPost();
world.init(level, scene, renderer, bus);
vfx.attach(bus); vfx.init(scene, camera); chars.init(scene);
const g = { y: 0, normal: { x: 0, y: 1, z: 0 } };
vfx.setGroundSampler((x, z, nearY) => { const h = physics.groundHeight(x, z, nearY + 0.5); g.y = h.y; if (h.solid) { g.normal.x = 0; g.normal.y = 1; g.normal.z = 0; } else physics.terrain.normalInto(x, z, g.normal); return g; });
vfx.setLevel?.(level); vfx.setPhysics?.(physics);
post.setSize(stage.width, stage.height, Math.min(2, devicePixelRatio));

const her = v3(spawn.pos.x, physics.groundHeight(spawn.pos.x, spawn.pos.z, spawn.pos.y + 1).y, spawn.pos.z);
// The nearest raised top: what a player would camp on.
let top: Box3 | undefined, best = Infinity;
for (const s of level.solids) {
  const b = s.box, h = b.max.y - her.y, cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2, d = Math.hypot(cx - her.x, cz - her.z);
  if (h < 1.5 || h > 8 || b.max.x - b.min.x < 2 || b.max.z - b.min.z < 2 || d > 30 || d < 4) continue;
  if (physics.groundHeight(cx, cz, b.max.y + 0.5).y > b.max.y + 0.05) continue; // something stands on it: not a top
  if (d < best) { best = d; top = b; }
}
console.warn(`meteor top ${top ? `${top.min.x.toFixed(1)},${top.min.z.toFixed(1)}..${top.max.x.toFixed(1)},${top.max.z.toFixed(1)} y ${top.max.y.toFixed(1)} (her floor ${her.y.toFixed(1)}, ${best.toFixed(1)} m)` : 'none'}`);
const t = top!, a = v3((t.min.x + t.max.x) / 2, t.max.y, (t.min.z + t.max.z) / 2);
const box: Box3 = { min: { x: t.min.x, y: t.max.y, z: t.min.z }, max: { x: t.max.x, y: t.max.y, z: t.max.z } };
const from = v3(her.x, her.y + 6, her.z);
const view = (id: number, kind: CharacterView['kind'], p: Vec3, yaw: number, extra: Partial<CharacterView> = {}): CharacterView => ({
  id, kind, pos: { ...p }, vel: v3(0, 0, 0), yaw, anim: 'idle', animTime: 0, animProgress: 0, comboIndex: 0, charge: 0,
  grounded: true, wallNormal: null, climbDir: null, height: kind === 'player' ? 1.7 : 1.9, hp: 60, maxHp: 120,
  invulnerable: false, hitFlash: 0, awareness: 'alert', hidden: false, aim: null, targetId: null, ...extra,
} as CharacterView);
const toward = (p: Vec3, o: Vec3) => Math.atan2(o.x - p.x, o.z - p.z);
const views = [view(HER, 'shogun', her, toward(her, a), { boss: 'dragonEmpress', anim: 'cast' }), view(1, 'player', a, toward(a, her))];
// Cameras.
const dx = a.x - her.x, dz = a.z - her.z, d = Math.hypot(dx, dz), ux = dx / d, uz = dz / d;
if (cam === 'top') {
  camera.position.set(a.x + ux * 4.2 - uz * 1.2, a.y + 2.6, a.z + uz * 4.2 + ux * 1.2); camera.lookAt(a.x - ux * 2, a.y + 0.4, a.z - uz * 2);
} else if (cam === 'wide') {
  const mx = (a.x + her.x) / 2, mz = (a.z + her.z) / 2;
  camera.position.set(mx - uz * (d + 8), her.y + 6, mz + ux * (d + 8)); camera.lookAt(mx, her.y + 3.5, mz);
} else {
  // From the court floor beside the top (square to her line), looking up at it.
  camera.position.set(a.x - uz * 9, her.y + 1.7, a.z + ux * 9); camera.lookAt(a.x, a.y + 0.4, a.z);
}
camera.updateMatrixWorld();

let time = 0;
const step = (dt: number) => { time += dt; world.update(camera, time, dt, views); chars.sync(views, dt, time); vfx.update(dt, views, time); };

(async () => {
  await chars.ready;
  bus.emit('bossEngaged', { enemyId: HER, fortId: 2, name: 'The Dragon Empress', boss: 'dragonEmpress' });
  for (let i = 0; i < 30; i++) step(1 / 60);
  bus.emit('groundTell', { ownerId: HER, kind: 'meteor', a: { ...a }, box, from: { ...from }, duration: 1, burnFor: 4, startTime: time });
  for (let i = 0; i < Math.round(after * 60); i++) step(1 / 60);
  post.render(renderer, scene, camera, time);
  const c = stage.beginOverlay(); vfx.drawScreen(c, stage.width, stage.height, time, stage.project);
  document.body.dataset.done = '1';
})();
