// Fire in the ink world, for captures: pages/vfx.html?inkFire=<ring|ground|player>&after=<s>
//  ring:   the Dragon Empress's closing fire ring (groundTell fireRing, radius 8, band 1.6, 1.6 s), round the player
//  ground: her burning ground (fireZone patches, radius 1.2, 4 s) where her fan bolts fell
//  player: the player's charged Fire (level 3) bursting on her heavies' line
//  lane:   the Shogun master's fire lane (groundTell fireLine, flat ends, 1.0 s): its warning, then its ignition
//  elane:  the Dragon Empress's own fire lane (rounded caps, half width 1.4, 0.5 s warning) from her feet, 14 m
//  ward:   her court's fire ward raised (the gate closing), seen from inside the court
// On the journey: her real court (the world renderer and ink post), her and the player's models, the chase camera.
import type { CharacterView, GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { createStage } from '../../core/three';
import { v3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { InkCharacterRenderer } from '../../render/characters';
import { InkVfx } from '../../render/vfx';
import { InkWorldRenderer } from '../../render/world';
import { InkPost } from '../../render/ink/post';

const q = new URLSearchParams(location.search);
const mode = q.get('inkFire') ?? 'ring', after = Number(q.get('after') ?? 0.6), overhead = q.get('cam') === 'over';
// fair=1: the ruled fire fields (#389): her ring's 0.7 s warning before its 1.6 s close, her lane's 0.5 s, her patches'
// 0.5 s grace, and low fire (hurtHeight 0.6). burn=<s>: how long her patches burn (a short one shows its afterglow).
const fair = q.get('fair') === '1', burn = Number(q.get('burn') ?? 4);
const level = buildJourney(1);
const spawn = level.spawns.enemies.find(s => s.boss === 'dragonEmpress')!;
// Her court's water channel is being removed from the world: drop the water within her court here, as it will be.
level.rivers = level.rivers.filter(r => !r.points.some(p => Math.hypot(p.x - spawn.pos.x, p.y - spawn.pos.z) < 24));
const physics = new PhysicsWorld(level);
/** Her real spawn id (her boss-sight fading keys on it). */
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

const floor = (x: number, z: number, near: number) => physics.groundHeight(x, z, near + 1).y;
const at = (x: number, z: number) => v3(x, floor(x, z, spawn.pos.y), z);
const her = at(spawn.pos.x, spawn.pos.z);
const player = at(spawn.pos.x, spawn.pos.z - 6.5);
const view = (id: number, kind: CharacterView['kind'], p: Vec3, yaw: number, extra: Partial<CharacterView> = {}): CharacterView => ({
  id, kind, pos: { ...p }, vel: v3(0, 0, 0), yaw, anim: 'idle', animTime: 0, animProgress: 0, comboIndex: 0, charge: 0,
  grounded: true, wallNormal: null, climbDir: null, height: kind === 'player' ? 1.7 : 1.9, hp: 60, maxHp: 120,
  invulnerable: false, hitFlash: 0, awareness: 'alert', hidden: false, aim: null, targetId: null, ...extra,
} as CharacterView);
const toward = (a: Vec3, b: Vec3) => Math.atan2(b.x - a.x, b.z - a.z);
const views = [view(HER, 'shogun', her, toward(her, player), { boss: 'dragonEmpress' }), view(1, 'player', player, toward(player, her))];
const shogunAt = at(her.x + 3.5, her.z - 1);
if (mode === 'lane') views.push(view(8, 'shogun', shogunAt, toward(shogunAt, player), { boss: 'shogun', height: 2.5 }));
// The chase camera: 6.5 m behind the player, looking past him at her.
const dx = her.x - player.x, dz = her.z - player.z, d = Math.hypot(dx, dz);
camera.position.set(player.x - (dx / d) * 6.5 + (dz / d) * 1.3, player.y + 3.1, player.z - (dz / d) * 6.5 - (dx / d) * 1.3);
camera.lookAt(her.x, her.y + 0.6, her.z); camera.updateMatrixWorld();
// &cam=over: straight down on the effect's centre.
const ringAt = at(player.x + 0.6, player.z + 1.2);
// Her lane laid across the view (1.5 m past the player) so its whole shape shows: 14 m.
const mid = at(player.x + (dx / d) * 1.5, player.z + (dz / d) * 1.5), sx = -dz / d, sz = dx / d;
const laneStart = at(mid.x - sx * 7, mid.z - sz * 7), laneEnd = at(mid.x + sx * 7, mid.z + sz * 7);
const overAt = mode === 'elane' ? mid : ringAt;
if (overhead) { camera.position.set(overAt.x, overAt.y + (mode === 'elane' ? 19 : 16), overAt.z + 0.01); camera.lookAt(overAt.x, overAt.y, overAt.z); camera.updateMatrixWorld(); }
// inkFire=ward: from her place, looking at the nearest stretch of her fort's ward. &ward=ground: the nearest stretch
// standing on the ground (its box buried), seen at standing height, so its foot line meets the visible ground.
const fort = level.forts.find(f => f.id === 2);
const groundWard = q.get('ward') === 'ground';
if (mode === 'ward' && fort?.wards?.length) {
  let best = fort.wards[0], bd = Infinity;
  for (const b of fort.wards) {
    if (groundWard && physics.groundHeight((b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2, b.min.y + 8).y < b.min.y + 1) continue;
    const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2, dd = Math.hypot(cx - her.x, cz - her.z);
    if (dd < bd) { bd = dd; best = b; }
  }
  // From her place in the court, at head height, looking level across the court at that stretch.
  const cx = (best.min.x + best.max.x) / 2, cz = (best.min.z + best.max.z) / 2;
  if (groundWard) {
    const gy = physics.groundHeight(cx, cz, best.min.y + 8).y, dd = Math.hypot(her.x - cx, her.z - cz);
    const ux = (her.x - cx) / dd, uz = (her.z - cz) / dd;
    camera.position.set(cx + ux * 10, gy + 1.7, cz + uz * 10); camera.lookAt(cx, gy + 1.2, cz);
  } else camera.position.set(her.x, her.y + 2.2, her.z), camera.lookAt(cx, her.y + 2.6, cz);
  camera.updateMatrixWorld();
}

let time = 0;
const step = (dt: number) => { time += dt; world.update(camera, time, dt, views); chars.sync(views, dt, time); vfx.update(dt, views, time); };

(async () => {
  await chars.ready;
  bus.emit('bossEngaged', { enemyId: HER, fortId: 2, name: 'The Dragon Empress', boss: 'dragonEmpress' });
  for (let i = 0; i < 30; i++) step(1 / 60);
  if (mode === 'ring') {
    const c = ringAt;
    bus.emit('groundTell', { ownerId: HER, kind: 'fireRing', a: c, radius: 8, halfWidth: 0.8, duration: fair ? 2.3 : 1.6, startTime: time,
      ...(fair ? { dangerStart: 0.7, hurtHeight: 0.6 } : {}) });
  } else if (mode === 'lane') {
    // His lane from his feet through the player's spot, 9 m.
    const dx2 = player.x - shogunAt.x, dz2 = player.z - shogunAt.z, d2 = Math.hypot(dx2, dz2);
    const b = at(shogunAt.x + (dx2 / d2) * 9, shogunAt.z + (dz2 / d2) * 9);
    bus.emit('groundTell', { ownerId: 8, kind: 'fireLine', a: { ...shogunAt }, b, halfWidth: 0.9, duration: 1.0, startTime: time });
  } else if (mode === 'elane') {
    bus.emit('groundTell', { ownerId: HER, kind: 'fireLine', a: laneStart, b: laneEnd, halfWidth: 1.4, duration: fair ? 0.8 : 0.5, startTime: time,
      ...(fair ? { dangerStart: 0.5, hurtHeight: 0.6 } : {}) });
  } else if (mode === 'ward') {
    if (fort) bus.emit('gate', { fortId: fort.id, closed: false, closeIn: 0.8 });
  } else if (mode === 'ground') {
    [[-1.6, 1.4], [0.4, 2.6], [2.2, 0.8], [-0.4, -1.2], [1.4, 4.2]].forEach(([ox, oz], i) =>
      bus.emit('fireZone', { id: 900 + i, ownerId: HER, faction: 'enemy', pos: at(player.x + ox, player.z + oz), radius: 1.2, duration: burn,
        ...(fair ? { dangerStart: 0.5, hurtHeight: 0.6 } : {}) }));
  } else {
    const p = at((player.x + her.x) / 2 - 3.2, (player.z + her.z) / 2 - 0.5); // in the open, left of the posts
    // The player's Fire in flight, then its charged burst.
    bus.emit('throw', { ownerId: 1, projectileId: 4242, pos: { x: player.x, y: player.y + 1.2, z: player.z }, vel: { x: (p.x - player.x) * 3, y: 0, z: (p.z - player.z) * 3 }, kind: 'fireBolt' });
    for (let i = 0; i < 12; i++) step(1 / 60);
    bus.emit('projectileImpact', { projectileId: 4242, pos: { x: p.x, y: p.y + 0.5, z: p.z }, normal: { x: 0, y: 1, z: 0 }, onEntity: false, level: 3, radius: 3.4 });
  }
  for (let i = 0; i < Math.round(after * 60); i++) step(1 / 60);
  post.render(renderer, scene, camera, time);
  const c = stage.beginOverlay(); vfx.drawScreen(c, stage.width, stage.height, time, stage.project);
  document.body.dataset.done = '1';
})();
