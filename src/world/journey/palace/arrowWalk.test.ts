// I-1 (ii), THE ARROW WALK (K3) and W3: its ladder, W3's ways up, no slot / chimney, the lane kept clear, the main way through G3.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../../core/contract';
import { buildJourney } from '../../ascent/journey';
import { longForm } from '../mode';
import { ARROW_WALK } from './arrowWalk';
import { HALL_FIRST, hallIsFirst } from './hallIsFirst';
import { LADDER } from './kit';
import { asBuilt } from './lift.testkit';
import { mainWay } from './palace';
import { barrierTop, buried, centreIn, ladder, palaceSolids, slots, waysUp } from './stage.testkit';

const SEEDS = longForm() ? [1, 2, 3, 5, 7, 10, 13, 20, 22, 42, 100, 1000] : [1, 2, 3];
const T = { timeout: 3_600_000 };

describe('the Arrow Walk (I-1 (ii))', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, T, () => {
      const L: Level = asBuilt(() => buildJourney(seed));
      const A = ARROW_WALK;
      const { mine } = palaceSolids(L);
      // (with the hall before the lane it begins behind the new cross wall; west of that lies the hall's forecourt)
      const first = hallIsFirst(L), west = first ? HALL_FIRST.laneFrom : A.lane.x0;
      const court = { x0: west, z0: A.lane.z0, x1: A.lane.x1, z1: A.w3.z1 };
      // (A) every barrier round the lane ≥ 8.2 m over its highest top (W3's parapet, 71.7)
      const lad = ladder(L, court, { x0: first ? HALL_FIRST.mark.x[0] - 0.1 : west - 25, z0: A.lane.z0 - 2, x1: 63, z1: A.g3.z1 + 0.1 });
      console.log(`ARROW WALK seed ${seed}: highest top ${lad.highest.toFixed(2)} (${lad.topTag}); ${lad.barriers} barriers`);
      expect(lad.low).toEqual([]);
      if (first) {
        // (the walls round the hall's forecourt, no longer the lane's own, stand as high over W3's parapet as they did)
        const [x0, z0, x1, z1] = HALL_FIRST.forecourt, need = LADDER.deck + LADDER.parapet + LADDER.margin;
        const round = mine.filter((s) => s.tag === 'court-wall' && s.box.max.x >= x0 - 0.1 && s.box.min.x <= x1 + 0.1 && s.box.max.z >= z0 - 0.1 && s.box.min.z <= z1 + 0.1);
        expect(round.length).toBeGreaterThanOrEqual(4);
        expect(round.filter((s) => barrierTop(L, s) < need - 1e-6).map((s) => `#${s.id} ${barrierTop(L, s)}`)).toEqual([]);
      }
      // (C) W3 is reached on foot from the lane: a flight at its west end and at x 16, ≥ 2 m wide; nothing buried. (With the hall before the lane the
      // west flight is gone, for the hall's way out comes down there: the one at x 16 is left, 43.6 m from the deck's west end instead of 30 at most)
      const decks = mine.filter((s) => s.tag === 'walk-deck' && centreIn(s, { x0: A.w3.x0, z0: A.w3.z0, x1: A.w3.x1, z1: A.w3.z1 }));
      const flights = mine.filter((s) => (s.tag === 'walk-stair' || s.tag === 'rubble') && centreIn(s, { x0: A.w3.x0 - 1, z0: A.w3.z0 - 0.1, x1: A.w3.x1, z1: A.w3.z1 }));
      expect(decks.length).toBeGreaterThan(0);
      // (the deck's parts meet one another, so the gallery is one walk: its flights serve all of it)
      expect(waysUp([{ ...decks[0], box: { min: { ...decks[0].box.min, x: Math.min(...decks.map((d) => d.box.min.x)) }, max: { ...decks[0].box.max, x: Math.max(...decks.map((d) => d.box.max.x)) } } }], flights)).toEqual(first ? [`deck #${decks[0].id}: a point 43.6 m from its nearest way up`] : []);
      expect(buried(L, flights)).toEqual([]);
      // (D) no slot, no chimney (scoped to the Arrow Walk south of the garden; garden-door-house is proven by templeCourt.test.ts)
      const near = L.solids.filter((s) => s.tag !== 'garden-door-house' && s.box.max.x > A.lane.x0 - 25 && s.box.min.x < 64 && s.box.max.z > A.lane.z0 - 6 && s.box.min.z < A.g3.z1);
      expect(slots(L, mine.filter((s) => s.tag !== 'garden-door-house' && s.box.max.z > A.lane.z0 - 6 && s.box.min.z < A.g3.z1), near)).toEqual([]);
      // the lane keeps its 4.5 m: nothing of the palace stands in it below 72 m between its walls, but its end walls
      const inLane = mine.filter((s) => s.box.min.y < 72 && s.box.max.z > A.lane.z0 + 0.01 && s.box.min.z < A.lane.z1 - 0.01 && s.box.max.x > west + 0.01 && s.box.min.x < A.lane.x1);
      // (the flight down from the hall's way out ends 0.1 m into it, its lowest step: that footprint and no further)
      const F = HALL_FIRST.flight, ofFlight = (s: (typeof mine)[number]) => first && s.tag === 'walk-stair' && s.box.min.x >= F.x[0] - 1e-6 && s.box.max.x <= F.x[1] + 1e-6 && s.box.min.z >= F.z[0] - 1e-6;
      expect(F.z[0]).toBeGreaterThanOrEqual(A.lane.z1 - 0.1 - 1e-6);
      expect(inLane.filter((s) => !ofFlight(s)).map((s) => `#${s.id} ${s.tag}`)).toEqual([]);
      // the main way goes through G3's passage
      expect(mainWay(L).some(([x, z]) => x > A.g3.passage[0] && x < A.g3.passage[1] && z > A.g3.z1)).toBe(true);
    });
});
