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
import { bodyNearby, memberAtRest, SLEEP_BODY_CLEARANCE, SLEEP_OVERLAP, SLEEP_OVERLAP_MARGIN } from './rest';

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

// THE COST OF ASKING: every sleeper calls bodyNearby on every step, and it reads every actor in the sim. Whatever it asks
// of an actor far away is therefore paid (sleepers x actors) times a step: `alive()` first cost ~15 000 calls a step at the
// Ronin's court with the palace's enemies in the level.
// The first two rows fail if `alive()` (or any other question) is put back in front of the distance test; the third passes
// with either order: it holds the ANSWER, which must not depend on it.
describe('bodyNearby asks nothing of a far actor', () => {
  /** `n` dummies `gap` m apart in a row, each counting the questions it is asked */
  function row(n: number, gap: number) {
    const { sim, ctx } = world();
    const asked = { n: 0 };
    const all = Array.from({ length: n }, (_, i) => {
      const d = new TrainingDummy({ id: 100 + i, pos: AT(i * gap, 40), awareness: 'unaware' });
      const o = d as unknown as Record<string, (...x: unknown[]) => unknown>;
      for (const m of ['alive', 'bounds', 'awareness', 'view', 'hp']) {
        const f = o[m]?.bind(d);
        if (f) o[m] = (...x) => (asked.n++, f(...x));
      }
      sim.add(d);
      return d;
    });
    return { all, asked, ctx };
  }
  it('no call at all on an actor beyond SLEEP_BODY_CLEARANCE, however many there are', () => {
    const { all, asked, ctx } = row(120, SLEEP_BODY_CLEARANCE + 0.01);
    const c = ctx();
    asked.n = 0;
    for (const a of all) expect(bodyNearby(c, a)).toBe(false);
    expect(asked.n).toBe(0);
  });
  it('with neighbours in reach, the questions grow with the number of sleepers, not with its square', () => {
    const cost = (n: number) => {
      const { all, asked, ctx } = row(n, 2);
      const c = ctx();
      asked.n = 0;
      for (const a of all) bodyNearby(c, a);
      return asked.n;
    };
    const a = cost(40);
    const b = cost(160);
    expect(a).toBeGreaterThan(0);
    expect(b).toBeLessThan(a * 4.5); // four times the sleepers (the square would be sixteen times)
  });
  it('the same answer as asking alive() first, for every order of the tests: dead, far, high and non-finite actors included', () => {
    const { sim, ctx } = world();
    const self = new TrainingDummy({ id: 90, pos: AT(0, 40), awareness: 'unaware' });
    const other = new TrainingDummy({ id: 91, pos: AT(1, 40), awareness: 'unaware' });
    sim.add(self);
    sim.add(other);
    const o = other as unknown as { alive: () => boolean; atRest?: () => boolean };
    const span = (d: TrainingDummy) => (d.bounds().max.x - d.bounds().min.x) / 2;
    const aliveFirst = (alive: boolean, rest: boolean): boolean => {
      if (!alive) return false;
      const dx = other.pos.x - self.pos.x, dz = other.pos.z - self.pos.z, dy = other.pos.y - self.pos.y, d2 = dx * dx + dz * dz;
      if (d2 > SLEEP_BODY_CLEARANCE * SLEEP_BODY_CLEARANCE || dy > 3 || dy < -3) return false;
      const reach = span(self) + span(other) + SLEEP_OVERLAP_MARGIN;
      return !(d2 > SLEEP_OVERLAP * SLEEP_OVERLAP && rest && d2 > reach * reach);
    };
    const xs = [0, 0.7, 0.75, 0.79, 0.81, 1.5, SLEEP_BODY_CLEARANCE, SLEEP_BODY_CLEARANCE + 1e-9, 60, NaN, Infinity, -Infinity];
    const ys = [0, 3, 3.0001, -3, -3.0001, NaN, Infinity];
    let yes = 0;
    for (const x of xs) for (const y of ys) for (const alive of [true, false]) for (const rest of [true, false]) {
      other.pos.x = x;
      other.pos.y = y;
      o.alive = () => alive;
      o.atRest = () => rest;
      const want = aliveFirst(alive, rest);
      expect(bodyNearby(ctx(), self), `x ${x} y ${y} alive ${alive} rest ${rest}`).toBe(want);
      if (!alive) expect(want).toBe(false); // a dead or removed actor never keeps a sleeper awake, wherever its body was left
      yes += Number(want);
    }
    expect(yes).toBeGreaterThan(20);
  });
});
