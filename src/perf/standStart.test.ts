import { describe, expect, it } from 'vitest';
import { buildAscent, buildJourney } from '../world';
import { Rail } from './route';
import { standPlan, STAND_SNAP, standStartSearch } from './standStart';

describe('perf stand start: the forts behind a stand are the level\'s own count (its sections), else refused', () => {
  const level = { sections: [
    { id: 'a', pos: { x: 0, y: 0, z: 0 } },
    { id: 'b', pos: { x: 0, y: 0, z: 100 }, skip: 1 },
    { id: 'c', pos: { x: 4, y: 0, z: 200 }, skip: 2 },
    { id: 'd', pos: { x: -4, y: 0, z: 200 }, skip: 3 },
  ] };
  it('a stand within STAND_SNAP of a section takes its skip; none near, or near ones that disagree, is refused', () => {
    expect(standPlan(level, 1, 2)).toEqual({ skip: 0, section: 'a' });
    expect(standPlan(level, 3, 104)).toEqual({ skip: 1, section: 'b' });
    expect('error' in standPlan(level, 0, 50)).toBe(true);
    expect('error' in standPlan(level, 0, 100 + STAND_SNAP + 0.5)).toBe(true);
    expect('error' in standPlan(level, 0, 200)).toBe(true); // c and d both within reach, 2 ≠ 3
    expect('error' in standPlan({}, 0, 0)).toBe(true);
  });
  it('the query: at = the stand (y kept when given), skip = n; an explicit ?at= start is left alone', () => {
    expect(new URLSearchParams(standStartSearch('run=1&hold=12&stand=-12,589,67.4', { x: -12, z: 589, y: 67.4 }, 3)!).toString()).toBe('run=1&hold=12&stand=-12%2C589%2C67.4&at=-12%2C67.4%2C589&skip=3');
    expect(new URLSearchParams(standStartSearch('hold=12', { x: 1, z: 2 }, 0)!).get('at')).toBe('1,2');
    expect(standStartSearch('at=leg4-gorge&hold=12&stand=55,767,78', { x: 55, z: 767, y: 78 }, 3)).toBeNull();
  });

  it("real layouts: Sol's stands and every earlier pose are refused unless at a section; at one, the section's count (Sol, #458)", () => {
    const cases = [
      {
        name: 'ascent',
        level: buildAscent(1),
        refused: [
          [16.5, 23.5, "Sol's (stand=16.5,23.5,23.53): beside the Empress's fort (the plane rule said 2, the truth is 1)"],
          [40, 272, "Sol's off-centre pose past the Shogun hall"],
          [0, 280, 'centreline past the Shogun hall'],
          [0, 258, 'inside the Shogun hall'],
          [400, 272, 'far off the route'],
        ],
        at: [
          ['A2-entry', 1],
          ['leg-3', 2],
          ['A4-entry', 3],
        ],
      },
      {
        name: 'journey',
        level: buildJourney(1),
        refused: [
          [44.5, 235.5, "Sol's (stand=44.5,235.5,30.06): across the river bend from the Empress's fort"],
          [-12, 589, 'the old trail pose (37 m from leg4-forest)'],
          [0, 880, 'past the Shogun hall'],
          [400, 589, 'far off the route'],
        ],
        at: [
          ['A2-entry', 1],
          ['leg3-gorge', 2],
          ['leg4-forest', 3],
          ['A4-entry', 3],
        ],
      },
    ] as const;
    for (const c of cases) {
      for (const [x, z, why] of c.refused) expect('error' in standPlan(c.level, x, z), `${c.name}: ${why}`).toBe(true);
      for (const [id, skip] of c.at) {
        const s = c.level.sections!.find((q) => q.id === id)!;
        expect(s.skip ?? 0, `${c.name} ${id}: the authored count`).toBe(skip);
        expect(standPlan(c.level, s.pos.x + 3, s.pos.z - 2), `${c.name}: 3.6 m from ${id}`).toEqual({ skip, section: id });
      }
    }
  }, 120_000);
});

describe('Rail', () => {
  const rail = new Rail([{ x: 0, z: 0 }, { x: 0, z: 500 }, { x: 0, z: 1000 }]);
  it('project: arc length of the nearest route point, measured on past either end; distance: off the polyline', () => {
    expect([rail.project(0, 0), rail.project(30, 250), rail.project(-5, 999)]).toEqual([0, 250, 999]);
    expect([rail.project(0, 5000), rail.project(0, -30), rail.project(40, 1000)]).toEqual([5000, -30, 1000]);
    expect([rail.distance(30, 250), rail.distance(0, 1040), rail.distance(-7, 3)]).toEqual([30, 40, 7]);
  });
});
