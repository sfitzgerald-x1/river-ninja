// NO SOLID ROCK ON THE HUNTERS' GROUND (the lead's ruling: on many of the scattered rocks a player stood where no hunter can
// arrive, and could rest there for good). On the 12 seeds:
//  - no solid tagged 'rock' has its box's centre inside `Level.hunts[0].bounds` (the rule written out here, not the build's);
//  - the small decor stones stay (they are no physics), and so do the scatter's rocks outside the bounds;
//  - every rock the forest left out is in the stretch's record as removed, and none of those ids is on the level.
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { buildJourney } from '../ascent/journey';
import { STRETCH_OF } from '../stretch';
import { FOREST_HUNT, FOREST_HUNT_OF, inPolygon } from './forestHunt';

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const mid = (s: Solid) => ({ x: (s.box.min.x + s.box.max.x) / 2, z: (s.box.min.z + s.box.max.z) / 2 });

describe("the hunters' ground carries no solid rock", () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, { timeout: 600_000 }, () => {
      const L = buildJourney(seed);
      const hunt = L.hunts![0];
      expect(hunt.id).toBe(FOREST_HUNT.id);
      const inside = (p: { x: number; z: number }) => inPolygon(hunt.bounds, p.x, p.z);
      const rocks = L.solids.filter((s) => s.tag === 'rock');
      expect(rocks.filter((s) => inside(mid(s))).map((s) => `#${s.id} (${mid(s).x.toFixed(1)}, ${mid(s).z.toFixed(1)})`)).toEqual([]);
      expect(rocks.length).toBeGreaterThan(0);
      expect(L.decor.some((d) => d.kind === 'rock' && inside(d.pos))).toBe(true);
      const gone = FOREST_HUNT_OF.get(L)!.removed.solids;
      const recorded = new Set((STRETCH_OF.get(L)!.replaced ?? []).filter((q) => q.kind === 'solid' && q.removed).map((q) => q.id));
      expect(new Set(gone).size).toBe(gone.length);
      expect(gone.filter((id) => !recorded.has(id) || L.solids.some((s) => s.id === id))).toEqual([]);
    });
});
