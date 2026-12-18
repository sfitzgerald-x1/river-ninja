import { describe, expect, it } from 'vitest';
import type { SimContext } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { FIXED_DT } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { makeTestLevel } from '../../core/testLevel';
import { fireField } from './fire';
import { fireLeavesPath, fireReachFrom } from './firepath';

function world() {
  const sim = new Sim(makeTestLevel());
  const ctx = (): SimContext => sim.context(emptyInput(), FIXED_DT);
  const fire = fireField(sim.physics);
  const ground = (x: number, z: number): Vec3 => ({ x, y: sim.physics.groundHeight(x, z, 50).y, z });
  return { sim, ctx, fire, ground };
}

describe('fire path (shared/firepath.ts)', () => {
  // an open, flat patch of the test range (the same spot the fire tests use)
  const rect = { x0: -22, z0: -2, x1: -8, z1: 12 };

  it("open ground with no fire: a route exists; a candidate over the player's own feet leaves none", () => {
    const w = world();
    const from = w.ground(-18, 5);
    const to = w.ground(-12, 5);
    expect(fireLeavesPath(w.ctx(), from, to, { rect })).toBe(true);
    expect(fireLeavesPath(w.ctx(), from, to, { rect, candidate: { pos: { ...from }, radius: 1.5 } })).toBe(false);
  });

  it('a candidate beside the straight line is walked round; one that would cover the goal is refused', () => {
    const w = world();
    const from = w.ground(-18, 5);
    const to = w.ground(-12, 5);
    expect(fireLeavesPath(w.ctx(), from, to, { rect, candidate: { pos: w.ground(-15, 5), radius: 1.2 } })).toBe(true);
    expect(fireLeavesPath(w.ctx(), from, to, { rect, candidate: { pos: { ...to }, radius: 1.2 } })).toBe(false);
  });

  it("the goal's actual point must not burn: a candidate whose rim just covers the goal is refused although the last edge's midpoint is clear", () => {
    const w = world();
    const from = w.ground(-18, 5);
    const to = w.ground(-12, 5);
    // centred 2.19 m beyond the goal with radius 2.2: the goal is 1 cm inside the patch
    expect(fireLeavesPath(w.ctx(), from, to, { rect, candidate: { pos: w.ground(-12 + 2.19, 5), radius: 2.2 } })).toBe(false);
    // and clear of it (rim + the player's half-width short of the goal): a route exists
    expect(fireLeavesPath(w.ctx(), from, to, { rect, candidate: { pos: w.ground(-12 + 2.9, 5), radius: 2.2 } })).toBe(true);
  });

  it('several candidates together (a fire line) block as their union: a line across the whole rect leaves no route', () => {
    const w = world();
    const from = w.ground(-18, 5);
    const to = w.ground(-12, 5);
    const line: { pos: Vec3; radius: number }[] = [];
    for (let z = -2; z <= 12; z += 1.0) line.push({ pos: w.ground(-15, z), radius: 0.9 });
    expect(fireLeavesPath(w.ctx(), from, to, { rect, candidates: line })).toBe(false);
    expect(fireLeavesPath(w.ctx(), from, to, { rect, candidates: line.slice(0, 4) })).toBe(true); // a short line is walked round
  });

  it("fire burning the player's feet may be walked out of; a hostile patch he is NOT standing in blocks from the first edge", () => {
    const w = world();
    const from = w.ground(-18, 5);
    const to = w.ground(-12, 5);
    w.fire.ignite(w.ctx(), { ownerId: 900, faction: 'enemy', pos: { ...from }, radius: 1.5, duration: 6, hitKind: 'enemyFire' });
    expect(fireLeavesPath(w.ctx(), from, to, { rect })).toBe(true); // out of his own patch, then on
    // a wall of fire across the whole rect between him and the goal: no unburnt crossing is left
    for (let z = -2; z <= 12; z += 1.5) w.fire.ignite(w.ctx(), { ownerId: 900, faction: 'enemy', pos: w.ground(-15, z), radius: 1.2, duration: 6, hitKind: 'enemyFire' });
    expect(fireLeavesPath(w.ctx(), from, to, { rect })).toBe(false);
  });

  it('fireReachFrom: ONE flood answers many goals exactly as fireLeavesPath does for each; ignoreFire = plain walkability', () => {
    const w = world();
    const from = w.ground(-18, 5);
    // a wall of fire across the rect at x = -15, with the player's own patch under him
    w.fire.ignite(w.ctx(), { ownerId: 900, faction: 'enemy', pos: { ...from }, radius: 1.5, duration: 6, hitKind: 'enemyFire' });
    for (let z = -2; z <= 12; z += 1.5) w.fire.ignite(w.ctx(), { ownerId: 900, faction: 'enemy', pos: w.ground(-15, z), radius: 1.2, duration: 6, hitKind: 'enemyFire' });
    const goals = [w.ground(-20, 2), w.ground(-20, 9), w.ground(-17, 10), w.ground(-12, 5), w.ground(-10, 0), w.ground(-9, 11)];
    const flood = fireReachFrom(w.ctx(), from, { rect });
    const one = goals.map((g) => flood.reaches(g));
    const each = goals.map((g) => fireLeavesPath(w.ctx(), from, g, { rect }));
    expect(one).toEqual(each);
    expect(one).toEqual([true, true, true, false, false, false]); // his side yes, across the wall no
    // ignoring fire, every goal is walkable; a candidate still blocks
    const plain = fireReachFrom(w.ctx(), from, { rect, ignoreFire: true });
    expect(goals.every((g) => plain.reaches(g))).toBe(true);
    const line: { pos: Vec3; radius: number }[] = [];
    for (let z = -2; z <= 12; z += 1.0) line.push({ pos: w.ground(-13, z), radius: 0.9 });
    expect(fireReachFrom(w.ctx(), from, { rect, ignoreFire: true, candidates: line }).reaches(w.ground(-10, 0))).toBe(false);
  });
});
