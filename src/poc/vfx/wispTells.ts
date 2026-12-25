// The wisps' tells on the Hollow Ronin's REAL court, for captures: pages/vfx.html?wisp=<1..6>&after=<s>
// The ascent level with the real world renderer (its fog), the Paper Vow wisps, the game's VFX ground sampler, and the
// wisps' real event shapes (rn/enemies-wisp 9310edb: a 1.5 m ± 20° cut, a cancellable rise): 1 a rise · 2 a charge's windup (reads at once) · 3 the dash (the cut still a warning) ·
// 4 the cut lit (past dangerStart) · 5 a charge cancelled in its windup, fading · 6 two at once (a rise and a charge).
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
const shot = Number(q.get('wisp') ?? 1), after = Number(q.get('after') ?? 0.3);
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

// The player mid-court, the Ronin behind his wisps; each shot scripts the wisps' real event shapes (WISP tuning:
// a 1.0 m rise for 1.2 s; a charge's lane at the player's heading, a 1.5 m ± 20° cut, dangerStart ≥ 1.0 s).
const player = view(1, 'player', D(46, 131), 0);
const ronin = view(9, 'shogun', D(46, 141), Math.PI, { boss: 'hollowRonin' });
const wispA = view(41, 'ninja', D(44, 137), 0, { ninjaClass: 'wisp', hp: 1, maxHp: 1, height: 1.7 });
const wispB = view(42, 'ninja', D(51.5, 137), 0, { ninjaClass: 'wisp', hp: 1, maxHp: 1, height: 1.7 });
const views = [ronin, player, wispA, wispB];
const lane = (w: CharacterView, id: number, startTime: number) => {
  const a = { ...w.pos }, to = player.pos, dx = to.x - a.x, dz = to.z - a.z, len = Math.hypot(dx, dz), k = Math.max(0, len - 1.2) / len;
  const b = v3(a.x + dx * k, a.y, a.z + dz * k);
  w.yaw = toward(a, b);
  return { ownerId: w.id, kind: 'wispStrike' as const, a, b, halfWidth: 0.35, radius: 1.5, halfAngleDeg: 20, yaw: w.yaw,
    duration: 1.0 + 0.25 + 1 / 60, dangerStart: 1.0, startTime, tellId: id };
};
// A high chase view, looking down over his shoulder: the lane and the narrow cut in front of him, clear of his back.
camera.position.set(player.pos.x - 1.0, player.pos.y + 6.8, player.pos.z - 3.6);
camera.lookAt(player.pos.x - 0.6, player.pos.y, player.pos.z + 3.0); camera.updateMatrixWorld();

let time = 0;
const step = (dt: number) => { time += dt; world.update(camera, time, dt, views); chars.sync(views, dt, time); vfx.update(dt, views, time); };

(async () => {
  await chars.ready;
  for (let i = 0; i < 30; i++) step(1 / 60);
  if (shot === 1 || shot === 6) {
    if (shot === 1) views.splice(views.indexOf(wispA), 1); // not yet risen
    bus.emit('groundTell', { ownerId: 41, kind: 'wispRise', a: { ...wispA.pos }, radius: 1.0, duration: 1.2, startTime: time, tellId: 1, dangerStart: 1.2 });
    if (shot === 6) { wispA.anim = 'rise'; wispA.animProgress = 0.3; }
  }
  if (shot >= 2 && shot <= 6) {
    const w = shot === 6 ? wispB : wispA, tell = lane(w, 3, time);
    bus.emit('groundTell', tell);
    bus.emit('enemyTelegraph', { enemyId: w.id, pos: { ...tell.b }, kind: 'rush', duration: tell.dangerStart });
    // He reads it and sidesteps out of the cut (the dodge it asks for), so the frame shows the cut beside him, not under him.
    player.pos.x += 1.3; player.yaw = Math.PI / 2; player.anim = 'dodge';
    w.anim = 'windup';
    if (shot === 3 || shot === 4) {
      // The dash: 0.5 s windup, then along the lane at 16 m/s, planted at b.
      const n = Math.round(after * 60);
      for (let i = 0; i < n; i++) {
        const t = (i + 1) / 60;
        if (t > 0.5) { const f = Math.min(1, ((t - 0.5) * 16) / Math.hypot(tell.b.x - tell.a.x, tell.b.z - tell.a.z)); w.anim = f < 1 ? 'rush' : 'attack';
          w.pos.x = tell.a.x + (tell.b.x - tell.a.x) * f; w.pos.z = tell.a.z + (tell.b.z - tell.a.z) * f; }
        step(1 / 60);
      }
    }
    if (shot === 5) { for (let i = 0; i < 15; i++) step(1 / 60); bus.emit('groundTellCancel', { ownerId: 41, tellId: 3 }); w.anim = 'hurt'; }
  }
  const frames = shot === 3 || shot === 4 ? 0 : Math.max(1, Math.round(after * 60));
  for (let i = 0; i < frames; i++) step(1 / 60);
  post.render(renderer, scene, camera, time);
  const c = stage.beginOverlay(); vfx.drawScreen(c, stage.width, stage.height, time, stage.project);
  document.body.dataset.done = '1';
})();
