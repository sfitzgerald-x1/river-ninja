// The Hollow Ronin's cut marks on his REAL court, for captures: pages/vfx.html?roninGround=<1..6>&after=<s>
// The ascent level and the real world renderer and ink post, with the Lead's layout-2 pieces added as solids (terraces,
// stairs, rocks, the fallen torii beam: their dressing is World Art's, not landed yet), the game's own VFX ground
// sampler, and a scripted mark per shot:
//  1 court floor, string cut 1   2 the stone plinth, cut 2   3 floor → a player on the NW terrace (1.2 m), cut 3
//  4 a feint across floor and terrace   5 NE terrace top (1.6 m) → a player on the floor   6 floor → a stair step
import type { CharacterView, GameEvents, Solid } from '../../core/contract';
import { EventBus } from '../../core/events';
import { createStage } from '../../core/three';
import { v3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { chooseLevel } from '../../game/registry';
import { InkCharacterRenderer } from '../../render/characters';
import { InkVfx } from '../../render/vfx';
import { InkWorldRenderer } from '../../render/world';
import { InkPost } from '../../render/ink/post';

const q = new URLSearchParams(location.search);
const shot = Number(q.get('roninGround') ?? 1), after = Number(q.get('after') ?? 0.35);
const level = await chooseLevel(new URLSearchParams('level=ascent'));
const spawn = level.spawns.enemies.find(s => s.boss === 'hollowRonin')!;
const OX = spawn.pos.x - 46, OZ = spawn.pos.z - 138;
let physics = new PhysicsWorld(level);
const F = physics.groundHeight(spawn.pos.x, spawn.pos.z, spawn.pos.y + 1).y;
const D = (x: number, z: number, h = 0) => v3(x + OX, F + h, z + OZ);
const R = (x0: number, z0: number, x1: number, z1: number, h: number, i: number) =>
  ({ id: 900000 + i, box: { min: { x: x0 + OX, y: F - 0.5, z: z0 + OZ }, max: { x: x1 + OX, y: F + h, z: z1 + OZ } }, material: 'stone', tag: 'terrace' }) as unknown as Solid;
level.solids.push(R(33, 138.5, 37, 145.5, 1.2, 1), R(33.5, 145.5, 36.5, 146.1, 0.8, 2), R(33.5, 146.1, 36.5, 146.7, 0.4, 3),
  R(55.2, 138.5, 59, 144.5, 1.6, 4), R(55.7, 144.5, 58.5, 145.1, 1.2, 5), R(55.7, 145.1, 58.5, 145.7, 0.8, 6), R(55.7, 145.7, 58.5, 146.3, 0.4, 7),
  R(47, 119.6, 54, 121.2, 0.8, 8), R(34.3, 125.8, 35.7, 127.2, 2.4, 9), R(57, 119.8, 58.6, 121.2, 2.4, 10), R(44, 147.0, 48, 147.8, 2.0, 11));
physics = new PhysicsWorld(level);

const stage = createStage();
const { scene, camera, renderer } = stage;
const bus = new EventBus<GameEvents>(), world = new InkWorldRenderer(), vfx = new InkVfx(), chars = new InkCharacterRenderer(), post = new InkPost();
world.init(level, scene, renderer, bus);
vfx.attach(bus); vfx.init(scene, camera); chars.init(scene);
const g = { y: 0, normal: { x: 0, y: 1, z: 0 } };
vfx.setGroundSampler((x, z, nearY) => { const h = physics.groundHeight(x, z, nearY + 0.5); g.y = h.y; if (h.solid) { g.normal.x = 0; g.normal.y = 1; g.normal.z = 0; } else physics.terrain.normalInto(x, z, g.normal); return g; });
vfx.setLevel?.(level); vfx.setPhysics?.(physics);
post.setSize(stage.width, stage.height, Math.min(2, devicePixelRatio));

const view = (id: number, kind: CharacterView['kind'], p: Vec3, yaw: number, extra: Partial<CharacterView> = {}): CharacterView => ({
  id, kind, pos: { ...p }, vel: v3(0, 0, 0), yaw, anim: 'idle', animTime: 0, animProgress: 0, comboIndex: 0, charge: 0,
  grounded: true, wallNormal: null, climbDir: null, height: kind === 'player' ? 1.7 : 1.85, hp: 60, maxHp: 120,
  invulnerable: false, hitFlash: 0, awareness: 'alert', hidden: false, aim: null, targetId: null, ...extra,
} as CharacterView);
const toward = (a: Vec3, b: Vec3) => Math.atan2(b.x - a.x, b.z - a.z);

// Each shot: where he cuts from, where the player stands, and the marks (origin, index, portal).
type Mark = { at: Vec3; index?: number; portal?: number };
const shots: Record<number, { ronin: Vec3; player: Vec3; marks: Mark[] }> = {
  1: { ronin: D(46, 134), player: D(46, 131.8), marks: [{ at: D(46, 134), index: 1 }] },
  2: { ronin: D(35, 129.5, 0.6), player: D(35, 127.3, 0.6), marks: [{ at: D(35, 129.5, 0.6), index: 2 }] },
  3: { ronin: D(38.6, 142), player: D(36.4, 142, 1.2), marks: [{ at: D(38.6, 142), index: 3 }] },
  4: { ronin: D(39, 139), player: D(36.6, 141, 1.2), marks: [{ at: D(39, 139), portal: 0 }, { at: D(38.8, 143.6), portal: 1 }, { at: D(34.6, 137.2), portal: 2 }] },
  5: { ronin: D(56.4, 141.5, 1.6), player: D(54.2, 141.5), marks: [{ at: D(56.4, 141.5, 1.6), index: 1 }] },
  6: { ronin: D(35, 148.0), player: D(35, 145.8, 0.8), marks: [{ at: D(35, 148.0), index: 2 }] },
};
const s = shots[shot] ?? shots[1];
const player = view(1, 'player', s.player, toward(s.player, s.ronin));
const ronin = view(9, 'shogun', s.ronin, toward(s.ronin, s.player), { boss: 'hollowRonin' });
const views = [ronin, player];
// The chase camera: behind the player, looking past him at the Ronin.
const dx = s.ronin.x - s.player.x, dz = s.ronin.z - s.player.z, d = Math.hypot(dx, dz) || 1;
const lift = shot === 2 || shot === 6 ? 4.6 : 2.7; // over the terrace that would block the plinth and stair views
camera.position.set(s.player.x - (dx / d) * 5.6 + (dz / d) * 1.2, s.player.y + lift, s.player.z - (dz / d) * 5.6 - (dx / d) * 1.2);
camera.lookAt(s.ronin.x, s.ronin.y + 0.4, s.ronin.z); camera.updateMatrixWorld();

let time = 0;
const step = (dt: number) => { time += dt; world.update(camera, time, dt, views); chars.sync(views, dt, time); vfx.update(dt, views, time); };

(async () => {
  await chars.ready;
  for (let i = 0; i < 30; i++) step(1 / 60);
  for (const m of s.marks) {
    bus.emit('groundTell', { ownerId: 9, kind: 'cutWedge', a: m.at, radius: 2.6, halfAngleDeg: 60, yaw: toward(m.at, s.player), duration: 0.6,
      startTime: time, ...(m.index ? { index: m.index } : {}), portalId: m.portal ?? 0 });
  }
  const frames = Math.max(1, Math.round(after * 60));
  for (let i = 0; i < frames; i++) step(1 / 60);
  post.render(renderer, scene, camera, time);
  const c = stage.beginOverlay(); vfx.drawScreen(c, stage.width, stage.height, time, stage.project);
  document.body.dataset.done = '1';
})();
