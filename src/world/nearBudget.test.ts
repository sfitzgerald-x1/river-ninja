// The planting limits around the paths (LEG_BUDGET.near): what stands near the camera is what costs while playing.
import { describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { buildJourney } from './ascent/journey';
import { densestNearPaths, LEG_BUDGET, legBudgetProblems } from './relief';

/** A bare level: one straight path from (0, 0) to (0, 400), and `n` pieces of grass at (x, z). */
const planted = (n: number, x: number, z: number): Level =>
  ({
    decor: Array.from({ length: n }, () => ({ kind: 'grass', pos: { x, y: 0, z } })),
    solids: [],
    zones: [],
    paths: [{ id: 'road', width: 3, surface: 'earth', points: [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 400 }] }],
  }) as unknown as Level;
const [near, far] = LEG_BUDGET.near;

describe('the planting limits near the paths', () => {
  it('finds the densest place, also between two points of a path', () => {
    const [w] = densestNearPaths(planted(50, 5, 205));
    expect(w.decor).toBe(50);
    expect(w.path).toBe('road');
    expect(Math.abs(w.z - 205)).toBeLessThanOrEqual(near.r);
  });

  it('fails above each limit, names the place, and passes at the limit', () => {
    expect(legBudgetProblems(planted(near.decor, 0, 200))).toEqual([]);
    const problems = legBudgetProblems(planted(near.decor + 1, 0, 200));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(`${near.decor + 1} decor within ${near.r} m of (`);
    expect(problems[0]).toContain("on 'road'");
    // 100 m beside the road: outside the near ring, inside the far one
    expect(legBudgetProblems(planted(far.decor, 100, 200))).toEqual([]);
    expect(legBudgetProblems(planted(far.decor + 1, 100, 200))[0]).toMatch(/within 140 m/);
  });

  it('does not count what stands far from every path', () => {
    expect(legBudgetProblems(planted(far.decor * 2, 200, 200))).toEqual([]);
  });

  it('seed 1: town-road stays within its measured 4,200 near-path plant ceiling', () => {
    // 4,200 within 60 m (Performance, 2026-12-24, measured beside town-road at (-23, 31) on 458b7f9c: 4,116–4,156 plants, p95 11.4 ms both ways, GPU 4.3 and 3.5 ms)
    const l = buildJourney(1);
    const town = { ...l, paths: (l.paths ?? []).filter((p) => p.id === 'town-road') };
    expect(town.paths.length).toBeGreaterThan(0);
    const [w60, w140] = densestNearPaths(town);
    expect(w60.decor, `town-road at (${w60.x}, ${w60.z})`).toBeLessThanOrEqual(4200);
    expect(w140.decor, `town-road at (${w140.x}, ${w140.z})`).toBeLessThanOrEqual(far.decor);
  }, 120_000);
});
