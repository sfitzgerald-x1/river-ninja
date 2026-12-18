// Job 3.5: the Shogun master cuts the player's THROWN Fire like a shuriken once the unreachable guard is armed.
import { describe, expect, it } from 'vitest';
import type { HitInfo } from '../../../core/contract';
import { box3 } from '../../../core/math';
import { deliverHit, makeHit, type MechanicsHitInfo } from '../../shared/damage';
import { MASTER_AI } from './master';
import { at, engage, masterSpawn, setup, solid, templeHall } from './testkit';

describe('job 3.5: the master and the player Fire', () => {
  it('a player on a narrow pillar top: after unreachableAfter, the thrown Fire is cut (no damage); a burn tick is not a projectile', () => {
    const level = templeHall();
    level.solids.push(solid(box3(7.4, 0, -8.6, 8.6, 4.6, -7.4), 'stone', 'perch'));
    const w = setup(at(8, 4.6, -8), masterSpawn(), level);
    w.run(0.05);
    engage(w);
    w.run(MASTER_AI.unreachableAfter + 0.5);
    const hp = w.master.hp();
    const thrown = deliverHit(w.ctx(), w.master, { ...makeHit(w.player, w.master, { kind: 'fire', damage: 18, poiseDamage: 25, heavy: false, knockback: 0 }), thrown: true } as MechanicsHitInfo as HitInfo);
    expect(thrown.applied).toBe(false);
    expect(w.master.hp()).toBe(hp);
    const tick = deliverHit(w.ctx(), w.master, makeHit({ id: 1, pos: w.master.pos } as never, w.master, { kind: 'fire', damage: 1, poiseDamage: 0, heavy: false, knockback: 0 }));
    expect(tick.applied).toBe(true); // (kind 'fire', not thrown: a burn tick lands)
  });
});
