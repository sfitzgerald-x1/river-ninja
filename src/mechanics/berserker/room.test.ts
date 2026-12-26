// THE BERSERKER IN A CLOSED ROOM (Battle.room): the fortress's armoury, 14 x 22 m under a 5.5 m ceiling, with two weapon racks. The real berserker,
// player and battle runner. The player is put where he runs to (at his own running speed) and is made whole every step.
import { describe, expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT, type EnemySpawn, type InputState, type Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, clamp, rightFromYaw, type Vec3 } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { arena, flatLevel, solid } from '../archer/testkit';
import { Battles } from '../enemies/battle';
import { yawToward } from '../shared/targeting';
import { BERSERKER as B, BerserkerActor } from './index';

const G = 544, ID = 3521;
/** The room's half width and half length, and its ceiling. */
const X = 7, Z = 11, CEILING = 5.5;
const RUN = 8.5; // m/s: the player's run
const ASIDE = 1.5; // m off the middle of a rush's lane: clear of it (halfWidth 0.87)
const P = (x: number, z: number, y = 0): Vec3 => ({ x, y, z });

/** The racks flank the middle: between them a lane 5.2 m wide, clear for the 12 m from their north ends (z = 1) to the south wall (z = -11). */
function armoury(enemies: EnemySpawn[]): Level {
  const base = flatLevel([
    solid(box3(-X - 0.5, 0, -Z - 0.5, X + 0.5, CEILING, -Z)),
    solid(box3(-X - 0.5, 0, Z, X + 0.5, CEILING, Z + 0.5)),
    solid(box3(-X - 0.5, 0, -Z, -X, CEILING, Z)),
    solid(box3(X, 0, -Z, X + 0.5, CEILING, Z)),
    solid(box3(-X - 0.5, CEILING, -Z - 0.5, X + 0.5, 6.2, Z + 0.5), 'wood', { tag: 'roof' }),
    solid(box3(-3.4, 0, -5, -2.6, 2.2, 1), 'wood', { tag: 'weapon-rack' }),
    solid(box3(2.6, 0, -5, 3.4, 2.2, 1), 'wood', { tag: 'weapon-rack' }),
  ]);
  return {
    ...base,
    spawns: { ...base.spawns, enemies },
    battles: [{ groupId: G, room: true, gap: 0.4, pressing: { max: 4, within: 6 }, ground: [box3(-X, -1, -Z, X, CEILING, Z)] }],
  };
}

describe('the berserker in a closed room', () => {
  it('the armoury, 60 s: he rushes, stuns himself on the wall, never leaves the floor, and no leap goes through the ceiling', () => {
    const spawns: EnemySpawn[] = [{ id: ID, kind: 'ninja', class: 'berserker', pos: P(0, -1.5), yaw: Math.PI, groupId: G }];
    const level = armoury(spawns), he = P(0, -8);
    const w = arena(spawns, { ...he }, { level }), battles = new Battles(level);
    const b = w.enemies[0] as BerserkerActor;
    expect(b).toBeInstanceOf(BerserkerActor);
    const health = (w.player as unknown as { health: { hp: number; max: number } }).health;

    /** One step, with him at `he` and his camera behind him, inside the walls, on the berserker (no rush begins unseen). */
    const step = () => {
      health.hp = health.max;
      Object.assign(w.player.pos, he);
      const yaw = yawToward(he, b.pos), i: InputState = scriptedInput([], [], [], yaw);
      i.cameraPos = P(clamp(he.x - Math.sin(yaw) * 3, -X + 0.4, X - 0.4), clamp(he.z - Math.cos(yaw) * 3, -Z + 0.4, Z - 0.4), 2.2);
      i.fovY = Math.PI / 3;
      i.aspect = 16 / 9;
      w.sim.step(i, FIXED_DT);
      battles.step(w.sim.context(i, FIXED_DT));
    };
    const runTo = (to: Vec3) => {
      const dx = to.x - he.x, dz = to.z - he.z, d = Math.hypot(dx, dz), k = d > RUN * FIXED_DT ? (RUN * FIXED_DT) / d : 1;
      he.x += dx * k;
      he.z += dz * k;
    };
    /** Out of the lane of the rush that has just begun: the nearer side with room for him. */
    const aside = (): Vec3 => {
      const r = rightFromYaw(b.yaw), off = (he.x - b.pos.x) * r.x + (he.z - b.pos.z) * r.z;
      if (Math.abs(off) >= ASIDE) return { ...he };
      const sides = [ASIDE, -ASIDE].map((s) => P(he.x + r.x * (s - off), he.z + r.z * (s - off)));
      sides.sort((p, q) => Math.hypot(p.x - he.x, p.z - he.z) - Math.hypot(q.x - he.x, q.z - he.z));
      const free = (p: Vec3) => Math.abs(p.x) < X && Math.abs(p.z) < Z && w.sim.physics.isFree(bodyBox({ pos: { ...p, y: 0.05 }, ...BODY_SIZE.player }));
      return sides.find(free) ?? sides[0];
    };

    step(); // (everybody is placed)
    w.alertAll();

    // HIS PLAN: a wall at his back at one end of the middle line. He stands still for a rush's warning, steps aside as it runs, waits out the
    // opening after it, then runs to the other end. A chop he meets by stepping back toward his wall, so the berserker stays on the room's side of him.
    let end = -1, stand = 8, was = b.debug().action;
    let out: Vec3 | null = null; // where he steps to, out of the rush under way
    let afterRush = false; // in the opening after a rush
    let alive = true, stunSteps = 0, maxTopY = -Infinity, leapTop = -Infinity;
    const low = P(Infinity, Infinity, Infinity), high = P(-Infinity, -Infinity, -Infinity);
    for (let k = 0; k < Math.round(60 / FIXED_DT); k++) {
      const { action, attack } = b.debug();
      if (action === 'rush' && was !== 'rush') out = aside();
      if (action !== 'rush' && was === 'rush') {
        out = null;
        afterRush = true;
        end = b.pos.z < 0 ? 1 : -1;
        stand = 8;
      }
      if (action !== 'stun' && action !== 'recover') afterRush = false;
      if (action === 'leap') stand = 9.6;
      was = action;
      if (out) runTo(out);
      else if (!afterRush && !(action === 'tell' && attack === 'rush')) runTo(P(0, end * stand));

      step();

      alive &&= w.player.alive() && b.alive();
      const now = b.debug().action, top = b.pos.y + B.height;
      if (now === 'stun') stunSteps++;
      if (now === 'leap') leapTop = Math.max(leapTop, top);
      maxTopY = Math.max(maxTopY, top);
      for (const a of ['x', 'y', 'z'] as const) {
        low[a] = Math.min(low[a], b.pos[a]);
        high[a] = Math.max(high[a], b.pos[a]);
      }
    }
    console.log('[armoury 60s]', { rush: b.stats.rush, wallStuns: b.stats.wallStuns, chop: b.stats.chop, combo: b.stats.combo, maxTopY });

    expect(alive, 'both live through it').toBe(true);
    // 1. he rushes
    expect(b.stats.rush).toBeGreaterThanOrEqual(4);
    // 2. he stuns himself on the wall
    expect(b.stats.wallStuns).toBeGreaterThanOrEqual(1);
    expect(w.events('wallContact', (p) => p.id === ID).length).toBeGreaterThanOrEqual(1);
    expect(stunSteps, 'steps in the stun').toBeGreaterThan(0);
    // 3. he never leaves the floor (the extremes over every step)
    expect(low.x).toBeGreaterThanOrEqual(-X);
    expect(high.x).toBeLessThanOrEqual(X);
    expect(low.z).toBeGreaterThanOrEqual(-Z);
    expect(high.z).toBeLessThanOrEqual(Z);
    expect(low.y).toBeGreaterThanOrEqual(-0.05);
    // 4. he leaps, and never through the ceiling
    expect(b.stats.chop).toBeGreaterThanOrEqual(1);
    expect(leapTop, 'a chop has flown').toBeGreaterThan(B.height + 1);
    expect(maxTopY).toBeLessThanOrEqual(CEILING + 1e-4);
  }, 30_000);
});
