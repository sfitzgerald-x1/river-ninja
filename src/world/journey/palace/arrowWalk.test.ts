// I-1 (ii), THE ARROW WALK (K3) and W3: its ladder, W3's ways up, no slot / chimney, the lane kept clear, the main way through G3.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../../core/contract';
import { buildJourney } from '../../ascent/journey';
import { longForm } from '../mode';
import { ARROW_WALK } from './arrowWalk';
import { asBuilt } from './lift.testkit';
import { MAIN_WAY } from './palace';
import { buried, centreIn, ladder, palaceSolids, slots, waysUp } from './stage.testkit';

const SEEDS = longForm() ? [1, 2, 3, 5, 7, 10, 13, 20, 22, 42, 100, 1000] : [1, 2, 3];
const T = { timeout: 3_600_000 };

describe('the Arrow Walk (I-1 (ii))', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, T, () => {
      const L: Level = asBuilt(() => buildJourney(seed));
      const A = ARROW_WALK;
      const { mine } = palaceSolids(L);
      const court = { x0: A.lane.x0, z0: A.lane.z0, x1: A.lane.x1, z1: A.w3.z1 };
      // (A) every barrier round the lane ≥ 8.2 m over its highest top (W3's parapet, 71.7)
      const lad = ladder(L, court, { x0: A.lane.x0 - 25, z0: A.lane.z0 - 2, x1: 63, z1: A.g3.z1 + 0.1 });
      console.log(`ARROW WALK seed ${seed}: highest top ${lad.highest.toFixed(2)} (${lad.topTag}); ${lad.barriers} barriers`);
      expect(lad.low).toEqual([]);
      // (C) W3 is reached on foot from the lane: a flight at its west end and at x 16, ≥ 2 m wide; nothing buried
      const decks = mine.filter((s) => s.tag === 'walk-deck' && centreIn(s, { x0: A.w3.x0, z0: A.w3.z0, x1: A.w3.x1, z1: A.w3.z1 }));
      const flights = mine.filter((s) => (s.tag === 'walk-stair' || s.tag === 'rubble') && centreIn(s, { x0: A.w3.x0 - 1, z0: A.w3.z0 - 0.1, x1: A.w3.x1, z1: A.w3.z1 }));
      expect(decks.length).toBeGreaterThan(0);
      // (the deck's parts meet one another, so the gallery is one walk: its two flights serve all of it)
      expect(waysUp([{ ...decks[0], box: { min: { ...decks[0].box.min, x: Math.min(...decks.map((d) => d.box.min.x)) }, max: { ...decks[0].box.max, x: Math.max(...decks.map((d) => d.box.max.x)) } } }], flights)).toEqual([]);
      expect(buried(L, flights)).toEqual([]);
      // (D) no slot, no chimney
      const near = L.solids.filter((s) => s.box.max.x > A.lane.x0 - 25 && s.box.min.x < 64 && s.box.max.z > A.lane.z0 - 6 && s.box.min.z < A.g3.z1 + 6);
      expect(slots(L, mine.filter((s) => s.box.max.z > A.lane.z0 - 6), near)).toEqual([]);
      // the lane keeps its 4.5 m: nothing of the palace stands in it below 72 m between its walls, but its end walls
      const inLane = mine.filter((s) => s.box.min.y < 72 && s.box.max.z > A.lane.z0 + 0.01 && s.box.min.z < A.lane.z1 - 0.01 && s.box.max.x > A.lane.x0 && s.box.min.x < A.lane.x1);
      expect(inLane.map((s) => `#${s.id} ${s.tag}`)).toEqual([]);
      // the main way goes through G3's passage
      expect(MAIN_WAY.some(([x, z]) => x > A.g3.passage[0] && x < A.g3.passage[1] && z > A.g3.z1)).toBe(true);
    });
});
