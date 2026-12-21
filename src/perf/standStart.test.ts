import { describe, expect, it } from 'vitest';
import type { Fort } from '../core/contract';
import { buildAscent, buildJourney, ASCENT_ROUTE } from '../world';
import { ascentJourneyDraft } from '../world/relief.draft';
import { Rail, type RailPoint } from './route';
import { fortsPassed, standStartSearch } from './standStart';

const box = (x0: number, z0: number, x1: number, z1: number) => ({ min: { x: x0, y: 0, z: z0 }, max: { x: x1, y: 10, z: z1 } });
// a straight route north along x = 0, z 0 → 1000; forts centred at z 100, 400, 700 (each 40 m square on the route)
const rail = new Rail([{ x: 0, z: 0 }, { x: 0, z: 500 }, { x: 0, z: 1000 }]);
const forts = [100, 400, 700].map((z, i) => ({ id: i + 1, bounds: box(-20, z - 20, 20, z + 20) }) as unknown as Fort);
const level = { forts };

describe('perf stand start: the forts behind a stand are beaten, as in real play', () => {
  it('Rail.project: arc length of the nearest route point', () => {
    expect(rail.project(0, 0)).toBe(0);
    expect(rail.project(30, 250)).toBe(250);
    expect(rail.project(-5, 999)).toBe(999);
    expect(rail.project(0, 5000)).toBe(5000); // past the end: measured on along the last segment
    expect(rail.project(0, -30)).toBe(-30); // before the start
    expect(rail.project(40, 1000)).toBe(1000); // beside the end: nothing past it
  });
  it('counts the forts passed as a prefix; a fort the stand is inside is not passed', () => {
    expect(fortsPassed(level, rail, 0, 50)).toBe(0); // before the first
    expect(fortsPassed(level, rail, 5, 100)).toBe(0); // inside the first: its fight is the place measured
    expect(fortsPassed(level, rail, 30, 250)).toBe(1); // past the first
    expect(fortsPassed(level, rail, 0, 589)).toBe(2); // the trail pose's place: past two
    expect(fortsPassed(level, rail, 0, 700)).toBe(2); // inside the third
    expect(fortsPassed(level, rail, 0, 950)).toBe(3);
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

  it('a stand past the LAST fort beats every fort, on both layouts (Sol, #458: the ascent route ends at the Shogun hall centre)', () => {
    const cases = [
      { name: 'ascent', level: buildAscent(1), rail: new Rail(ASCENT_ROUTE.map((p) => ({ x: p.x, z: p.z }))), past: { x: 0, z: 280 }, inLast: { x: 0, z: 258 } },
      { name: 'journey', level: buildJourney(1), rail: journeyRail(), past: { x: 0, z: 880 }, inLast: { x: 0, z: 848 } },
    ];
    for (const c of cases) {
      const last = c.level.forts[c.level.forts.length - 1].bounds;
      expect(c.past.z > last.max.z, `${c.name}: the test point is past the last fort`).toBe(true);
      expect(fortsPassed(c.level, c.rail, c.past.x, c.past.z), c.name).toBe(c.level.forts.length);
      expect(fortsPassed(c.level, c.rail, c.inLast.x, c.inLast.z), `${c.name}: inside the last fort`).toBe(c.level.forts.length - 1);
    }
  }, 120_000);
});
