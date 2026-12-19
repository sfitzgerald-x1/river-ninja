// Tests for shared rest.ts (the two checks every class's canSleep needs beyond its own state). Kept in their own file so
// the rule and its tests land together without the rest of shared.test.ts.
import { describe, expect, it } from 'vitest';
import type { SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { makeTestLevel } from '../../core/testLevel';
import { StubPlayer, TrainingDummy } from './testing/stubs';
import { bodyNearby, memberAtRest, SLEEP_BODY_CLEARANCE, SLEEP_OVERLAP } from './rest';

const AT = (x: number, z: number, y = 0): Vec3 => ({ x, y, z });

function world() {
  const sim = new Sim(makeTestLevel());
  return { sim, ctx: (): SimContext => sim.context(emptyInput(), FIXED_DT) };
}

describe('memberAtRest (the group check of every canSleep)', () => {
  it('unaware and motionless only; a moving unaware mate, an aware one and a mate that says so keep the group awake; the dead do not', () => {
    const { sim, ctx } = world();
    const p = new StubPlayer({ spawn: AT(-15, 0) });
    const mate = new TrainingDummy({ id: 73, pos: AT(-15, 9), awareness: 'unaware' });
    for (const a of [p, mate]) sim.add(a);
    expect(memberAtRest(mate)).toBe(true);
    mate.vel.x = 0.4; // walking home, unaware: it still pushes its neighbours
    expect(memberAtRest(mate)).toBe(false);
    mate.vel.x = 0;
    (mate as unknown as { aware: string }).aware = 'suspicious';
    expect(memberAtRest(mate)).toBe(false);
    (mate as unknown as { aware: string }).aware = 'unaware';
    let rest = false;
    (mate as unknown as { atRest: () => boolean }).atRest = () => rest; // a class that answers for itself
    expect(memberAtRest(mate)).toBe(false);
    rest = true;
    mate.vel.x = 3; // …is believed even while moving (its own rule knows why)
    expect(memberAtRest(mate)).toBe(true);
    rest = false;
    mate.receiveHit({ attackerId: p.id, kind: 'swipe', damage: 9_999, heavy: true, pos: mate.pos, dir: { x: 0, y: 0, z: 1 }, knockback: { x: 0, y: 0, z: 0 } } as never, ctx());
    expect(mate.alive()).toBe(false);
    expect(memberAtRest(mate)).toBe(true);
  });
  it('bodyNearby: neighbours at rest count while their bodies still overlap, by the pair\'s real radii (two wide bodies beyond SLEEP_OVERLAP)', () => {
    const { sim, ctx } = world();
    const p = new StubPlayer({ spawn: AT(-15, 0) });
    // kind 'shogun' is the widest body in BODY_SIZE (radius 0.85): the pair overlaps out to 1.7 m centre to centre
    const a = new TrainingDummy({ id: 76, kind: 'shogun', pos: AT(10, 40), awareness: 'unaware' });
    const b = new TrainingDummy({ id: 77, kind: 'shogun', pos: AT(10, 41.6), awareness: 'unaware' });
    for (const x of [p, a, b]) sim.add(x);
    expect(memberAtRest(b)).toBe(true);
    expect(bodyNearby(ctx(), a)).toBe(true); // 1.6 m apart, radii 0.85 + 0.85: separation is still moving them
    expect(bodyNearby(ctx(), b)).toBe(true);
    b.pos.z = 40 + 1.7 + 0.1; // clear of each other: two bodies at rest
    expect(bodyNearby(ctx(), a)).toBe(false);
    // two ordinary bodies (0.35 + 0.35) 0.9 m apart do not overlap: the SLEEP_OVERLAP floor (0.8) is all that applies
    const c = new TrainingDummy({ id: 78, pos: AT(30, 40), awareness: 'unaware' });
    const d = new TrainingDummy({ id: 79, pos: AT(30, 40.9), awareness: 'unaware' });
    sim.add(c);
    sim.add(d);
    expect(bodyNearby(ctx(), c)).toBe(false);
    d.pos.z = 40.78;
    expect(bodyNearby(ctx(), c)).toBe(true);
  });
  it('bodyNearby: any other living body within the clearance (any group, any faction) keeps a sleeper awake; the dead and the far do not', () => {
    const { sim, ctx } = world();
    const p = new StubPlayer({ spawn: AT(-15, 0) });
    const sleeper = new TrainingDummy({ id: 74, pos: AT(10, 40), awareness: 'unaware' });
    const walker = new TrainingDummy({ id: 75, pos: AT(10, 40 + SLEEP_BODY_CLEARANCE + 0.2), awareness: 'unaware' });
    for (const a of [p, sleeper, walker]) sim.add(a);
    expect(bodyNearby(ctx(), sleeper)).toBe(false);
    walker.pos.z -= 0.4; // inside the clearance, but standing still and unaware: two bodies at rest do not move each other
    expect(bodyNearby(ctx(), sleeper)).toBe(false);
    const z0 = walker.pos.z;
    walker.pos.z = sleeper.pos.z + SLEEP_OVERLAP - 0.1; // overlapping: separation is still moving them, at rest or not
    expect(bodyNearby(ctx(), sleeper)).toBe(true);
    walker.pos.z = z0;
    expect(bodyNearby(ctx(), sleeper)).toBe(false);
    walker.vel.z = -1.2; // …walking: it will push
    expect(bodyNearby(ctx(), sleeper)).toBe(true);
    walker.vel.z = 0;
    (walker as unknown as { aware: string }).aware = 'suspicious'; // …or stirred: it is about to move
    expect(bodyNearby(ctx(), sleeper)).toBe(true);
    (walker as unknown as { aware: string }).aware = 'unaware';
    walker.vel.z = -1.2;
    walker.pos.y += 3.5; // on a deck above: not a body that can touch it
    expect(bodyNearby(ctx(), sleeper)).toBe(false);
    walker.pos.y -= 3.5;
    walker.receiveHit({ attackerId: p.id, kind: 'swipe', damage: 9_999, heavy: true, pos: walker.pos, dir: { x: 0, y: 0, z: 1 }, knockback: { x: 0, y: 0, z: 0 } } as never, ctx());
    expect(bodyNearby(ctx(), sleeper)).toBe(false); // a corpse does not push (a class's own body-discovery rule is separate)
  });
});
