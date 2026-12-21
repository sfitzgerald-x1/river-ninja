import { describe, expect, it } from 'vitest';
import type { Fort } from '../core/contract';
import { buildAscent, buildJourney, ASCENT_ROUTE } from '../world';
import { ascentJourneyDraft } from '../world/relief.draft';
import { Rail, type RailPoint } from './route';
import { fortsPassed, standPlan, STAND_CORRIDOR, standStartSearch } from './standStart';

const box = (x0: number, z0: number, x1: number, z1: number) => ({ min: { x: x0, y: 0, z: z0 }, max: { x: x1, y: 10, z: z1 } });
// a straight route north along x = 0, z 0 → 1000; forts centred at z 100, 400, 700 (40 m square), each entered by a
// gate in its south wall and left by an exit seal in its north wall; the last has no exit seal (the run's last hall)
const rail = new Rail([{ x: 0, z: 0 }, { x: 0, z: 500 }, { x: 0, z: 1000 }]);
const forts = [100, 400, 700].map((z, i) => ({
  id: i + 1,
  bounds: box(-20, z - 20, 20, z + 20),
  courtyard: box(-15, z - 15, 15, z + 15),
  gate: box(-2, z - 20.3, 2, z - 19.7),
  entrances: [],
  seal: i < 2 ? [box(-3, z + 19.7, 3, z + 20.3)] : undefined,
})) as unknown as Fort[];
const level = { forts };

describe('perf stand start: the forts behind a stand are beaten, as in real play', () => {
  it('Rail.project: arc length of the nearest route point; Rail.distance: off the route', () => {
    expect(rail.project(0, 0)).toBe(0);
    expect(rail.project(30, 250)).toBe(250);
    expect(rail.project(-5, 999)).toBe(999);
    expect(rail.project(0, 5000)).toBe(5000); // past the end: measured on along the last segment
    expect(rail.project(0, -30)).toBe(-30); // before the start
    expect(rail.project(40, 1000)).toBe(1000); // beside the end: nothing past it
    expect([rail.distance(30, 250), rail.distance(0, 1040), rail.distance(-7, 3)]).toEqual([30, 40, 7]);
  });
  it('counts the forts passed (beyond each exit) as a prefix; a fort the stand is inside is not passed', () => {
    expect(fortsPassed(level, 0, 50)).toBe(0); // before the first
    expect(fortsPassed(level, 5, 100)).toBe(0); // inside the first: its fight is the place measured
    expect(fortsPassed(level, 30, 250)).toBe(1); // past the first
    expect(fortsPassed(level, 0, 589)).toBe(2); // past two
    expect(fortsPassed(level, 0, 700)).toBe(2); // inside the third
    expect(fortsPassed(level, 0, 725)).toBe(3); // beyond the last hall's far wall
    expect(fortsPassed(level, 35, 721)).toBe(3); // …off-centre too
    expect(fortsPassed(level, 35, 715)).toBe(2); // beside it, not beyond it
  });
  it('a stand off the route is refused (fail closed)', () => {
    expect(standPlan(level, rail, 30, 250)).toEqual({ skip: 1 });
    expect('error' in standPlan(level, rail, 200, 250)).toBe(true);
  });
  it('the query: at = the stand (y kept when given), skip = n; an explicit ?at= start is left alone', () => {
    expect(new URLSearchParams(standStartSearch('run=1&hold=12&stand=-12,589,67.4', { x: -12, z: 589, y: 67.4 }, 3)!).toString()).toBe('run=1&hold=12&stand=-12%2C589%2C67.4&at=-12%2C67.4%2C589&skip=3');
    expect(new URLSearchParams(standStartSearch('hold=12', { x: 1, z: 2 }, 0)!).get('at')).toBe('1,2');
    expect(standStartSearch('at=leg4-gorge&hold=12&stand=55,767,78', { x: 55, z: 767, y: 78 }, 3)).toBeNull();
  });

  /** The perf page's journey rail: the layout's paths in their listed order (src/poc/perf/main.ts routeFor). */
  function journeyRail(): Rail {
    const out: RailPoint[] = [];
    for (const p of ascentJourneyDraft().paths)
      for (const [x, , z] of p.points) {
        const last = out[out.length - 1];
        if (last && Math.hypot(last.x - x, last.z - z) > 60) continue;
        out.push({ x, z });
      }
    return new Rail(out);
  }

  it('real layouts: past the last fort (centreline and Sol\'s off-centre pose), inside it, the trail pose, and off the route (Sol, #458)', () => {
    const cases = [
      {
        name: 'ascent',
        level: buildAscent(1),
        rail: new Rail(ASCENT_ROUTE.map((p) => ({ x: p.x, z: p.z }))),
        expect: [
          { at: [0, 280], skip: 4, why: 'centreline, past the Shogun hall' },
          { at: [40, 272], skip: 4, why: "Sol's off-centre pose past the hall's rear edge (z 271)" },
          { at: [0, 258], skip: 3, why: 'inside the hall' },
          { at: [400, 272], refused: true, why: 'far off the route' },
        ],
      },
      {
        name: 'journey',
        level: buildJourney(1),
        rail: journeyRail(),
        expect: [
          { at: [0, 880], skip: 4, why: 'centreline, past the Shogun hall' },
          { at: [40, 863], skip: 4, why: 'off-centre, past the rear edge (z 861)' },
          { at: [0, 848], skip: 3, why: 'inside the hall' },
          { at: [-12, 589], skip: 3, why: 'the trail pose' },
          { at: [400, 589], refused: true, why: 'far off the route' },
        ],
      },
    ];
    for (const c of cases)
      for (const e of c.expect) {
        const plan = standPlan(c.level, c.rail, e.at[0], e.at[1]);
        if ('refused' in e) expect('error' in plan, `${c.name}: ${e.why}`).toBe(true);
        else expect(plan, `${c.name}: ${e.why} (${c.rail.distance(e.at[0], e.at[1]).toFixed(0)} m off the route, corridor ${STAND_CORRIDOR})`).toEqual({ skip: e.skip });
      }
  }, 120_000);
});
