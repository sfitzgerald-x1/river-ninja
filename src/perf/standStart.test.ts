import { describe, expect, it } from 'vitest';
import { buildAscent, buildJourney } from '../world';
import { Rail } from './route';
import { atWithStandError, standPlan, STAND_SNAP, StandStart, standStartSearch } from './standStart';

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

describe('the stand start wiring (Sol, #458): a refusal reaches the caller on every path; ?at + &stand is refused', () => {
  const level = { sections: [{ id: 'leg4-forest', pos: { x: 18, y: 68, z: 568 }, skip: 3 }] };
  const page = (stand: { x: number; z: number; y?: number }, search = 'run=1&hold=12') => {
    let q = search;
    const s = new StandStart(stand, () => q, (n) => (q = n));
    return { s, query: () => q };
  };
  it('prebuilt path: a refused stand REJECTS (not swallowed with fetch errors)', async () => {
    const { s } = page({ x: 44.5, z: 235.5 });
    await expect(s.fromPrebuilt(async () => level)).rejects.toThrow('not within');
    expect(s.done).toBe(false);
    expect(() => s.booted()).toThrow('refusing');
  });
  it('prebuilt path: a fetch / parse failure is caught; the build path then applies it, or booted() refuses', async () => {
    const a = page({ x: 18, z: 568 });
    await a.s.fromPrebuilt(async () => {
      throw new Error('HTTP 404');
    });
    expect(a.s.done).toBe(false);
    expect(() => a.s.booted()).toThrow('refusing');
    a.s.apply(level); // the build path
    expect(() => a.s.booted()).not.toThrow();
    const b = page({ x: 44.5, z: 235.5 });
    await b.s.fromPrebuilt(async () => null);
    expect(() => b.s.apply(level)).toThrow('not within'); // build path: refused too
  });
  it('prebuilt path: an accepted stand hands the game its start once', async () => {
    const { s, query } = page({ x: 18, z: 568, y: 68 });
    await s.fromPrebuilt(async () => level);
    expect(s.info).toEqual({ at: '18,68,568', section: 'leg4-forest', requested: 3 });
    expect(new URLSearchParams(query()).get('skip')).toBe('3');
    s.apply(level); // the level the game built agrees: fine
    expect(s.done).toBe(true);
  });
  it('the build path re-judges an accepted stand: a built level that disagrees (or refuses it) is refused (Sol, #458)', async () => {
    const { s } = page({ x: 18, z: 568, y: 68 });
    await s.fromPrebuilt(async () => ({ sections: [{ id: 'leg4-forest', pos: { x: 18, y: 68, z: 568 }, skip: 2 }] })); // a hand-edited asset
    expect(s.info?.requested).toBe(2);
    expect(() => s.apply(level)).toThrow('refusing'); // the level built from the code: skip 3
    const b = page({ x: 18, z: 568 });
    await b.s.fromPrebuilt(async () => level);
    expect(() => b.s.apply({ sections: [] })).toThrow('not within'); // the built level has no such section
  });
  it('an explicit ?at= with a &stand= is refused outright', () => {
    expect(atWithStandError(new URLSearchParams('at=start&hold=12&stand=18,568'), true)).toMatch('refused');
    expect(atWithStandError(new URLSearchParams('at=leg4-forest&hold=12'), false)).toBeNull();
    expect(atWithStandError(new URLSearchParams('hold=12&stand=18,568'), true)).toBeNull();
    const { s } = page({ x: 18, z: 568 }, 'at=start&hold=12&stand=18,568');
    expect(() => s.apply(level)).toThrow('refused'); // and the wiring itself never lets one through
  });
});

