// WHAT A CAMP BANDIT'S QUESTION MAY COST A STEP: at most GRID.askCells new cells, all of a world together; the answer is the one a search
// in one go gives, also when a gate shuts or the two move meanwhile; and the throwaway search while loading leaves no trace.
import { describe, expect, it, vi } from 'vitest';
import type { Solid } from '../../core/contract';
import { box3, Rng, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { newWayAsker, wayOnFoot, type WayPlanner } from '../shared/wayOnFoot';
import { gentlePlanner, GRID, GroundPlanner, isPartial, PENDING, type PathResult, warmUpSearch } from './groundPath';
import { flatLevel } from './testkit';

const at = (x: number, z: number): Vec3 => ({ x, y: 0, z });
/** A camp's clutter: `n` boxes a walker has to go round. */
const clutter = (seed: number, n = 40): Solid[] => {
  const rng = new Rng(seed);
  return Array.from({ length: n }, (_, k) => {
    const x = rng.range(-16, 16), z = rng.range(-16, 16);
    return { id: k + 1, box: box3(x, 0, z, x + rng.range(1, 6), 2.5, z + rng.range(0.5, 4)), material: 'wood' } as Solid;
  });
};
const world = (seed: number) => new PhysicsWorld(flatLevel(clutter(seed)));
/** Asked step after step until it is answered; the most new cells in one step, and how many steps. */
function ask(p: GroundPlanner, from: Vec3, to: Vec3, t0 = 0, between: (step: number) => void = () => {}) {
  let r: PathResult = PENDING, most = 0, steps = 0;
  while (r === PENDING && steps < 2000) {
    const before = p.stats().sampled;
    r = p.path(from, to, 1, t0 + steps / 60);
    most = Math.max(most, p.stats().sampled - before);
    steps++;
    if (r === PENDING) between(steps);
  }
  return { r, most, steps };
}
const length = (from: Vec3, r: PathResult) => {
  if (!Array.isArray(r)) return isPartial(r) ? 'partial' : r === null ? 'none' : 'pending';
  let l = 0, a = from;
  for (const q of r) { l += Math.hypot(q.x - a.x, q.z - a.z); a = q; }
  return l.toFixed(3);
};
const ENDS: [Vec3, Vec3][] = [[at(-20, -20), at(20, 20)], [at(20, -20), at(-20, 20)], [at(0, -20), at(3, 20)]];

describe("a camp bandit's question to his planner", () => {
  it('spread over steps, at most askCells new cells in each: the same route as in one go', () => {
    let spread = 0;
    for (let seed = 1; seed <= 12; seed++)
      for (const [a, b] of ENDS) {
        const once = new GroundPlanner(world(seed), 0.35, 1.7, 1.5).path(a, b, 1);
        const g = ask(gentlePlanner(world(seed), 0.35, 1.7, 1.5), a, b);
        expect(g.r, `seed ${seed}`).toEqual(once);
        // (a search that proves there is none may look at the nine cells round the goal once more)
        expect(g.most, `seed ${seed}`).toBeLessThanOrEqual(GRID.askCells + (g.r === null ? 9 : 0));
        if (g.steps > 1) spread++;
      }
    expect(spread, 'questions that took more than one step').toBeGreaterThan(20);
  });
  it('six bandits asking at once share the same few cells a step, and all get their answer', () => {
    const phys = world(3), six = Array.from({ length: 6 }, (_, k) => ({ p: gentlePlanner(phys, 0.35, 1.7, 1.5), a: at(-20 + 4 * k, -20), r: PENDING as PathResult }));
    for (let i = 0; i < 600 && six.some((q) => q.r === PENDING); i++) {
      const before = six[0].p.stats().sampled;
      for (const q of six) if (q.r === PENDING) q.r = q.p.path(q.a, at(3, 20), 1, i / 60);
      expect(six[0].p.stats().sampled - before).toBeLessThanOrEqual(GRID.askCells);
    }
    for (const q of six) expect(length(q.a, q.r)).toBe(length(q.a, new GroundPlanner(world(3), 0.35, 1.7, 1.5).path(q.a, at(3, 20), 1)));
  });
  it('a gate shuts while the question is open: the answer is that of the world with the gate shut', () => {
    const wall = (g: boolean): Solid[] => [
      { id: 1, box: box3(-30, 0, -0.5, -2, 3, 0.5), material: 'stone' },
      { id: 2, box: box3(2, 0, -0.5, 18, 3, 0.5), material: 'stone' },
      ...(g ? [{ id: 9, box: box3(-2, 0, -0.5, 2, 3, 0.5), material: 'wood' } as Solid] : []),
    ];
    const phys = new PhysicsWorld(flatLevel(wall(false)));
    const p = gentlePlanner(phys, 0.35, 1.7, 1.5);
    const g = ask(p, at(0, -15), at(0, 15), 0, (step) => { if (step === 1) phys.setDynamicSolids([wall(true)[2]]); });
    expect(g.steps).toBeGreaterThan(1);
    const shut = new GroundPlanner(new PhysicsWorld(flatLevel(wall(true))), 0.35, 1.7, 1.5).path(at(0, -15), at(0, 15), 1);
    expect(length(at(0, -15), g.r)).toBe(length(at(0, -15), shut));
    expect((g.r as Vec3[]).some((q) => q.x > 17), 'round the wall, not through the gate').toBe(true);
  });
  it('the two move while the question is open: it is answered for the places it was asked for', () => {
    const phys = world(5), p = gentlePlanner(phys, 0.35, 1.7, 1.5), asker = newWayAsker(), [a, b] = ENDS[0];
    const plan: WayPlanner = { path: (f, t, now) => { const r = p.path(f, t, 1, now); return r === PENDING ? 'unknown' : isPartial(r) ? 'unproven' : (r ?? 'none'); } };
    let r = wayOnFoot(asker, plan, a, b, 0, 1), steps = 1;
    for (; r === 'unknown' && steps < 600; steps++) r = wayOnFoot(asker, plan, at(a.x + steps, a.z), at(b.x - steps, b.z), steps / 60, 1);
    expect(steps).toBeGreaterThan(1);
    expect(r).toEqual(new GroundPlanner(world(5), 0.35, 1.7, 1.5).path(a, b, 1));
  });
  it('an ordinary planner (the Bandit King) is not held back', () => {
    const [a, b] = ENDS[0];
    const g = ask(new GroundPlanner(world(4), 0.35, 1.7, 1.5), a, b);
    expect(g.most).toBeGreaterThan(GRID.askCells);
  });
  it('the throwaway search while loading draws no random number', () => {
    const spy = vi.spyOn(Math, 'random');
    warmUpSearch();
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
