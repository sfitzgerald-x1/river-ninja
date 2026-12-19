// THE EMPRESS's COURT HAS NO WAY ROUND (the lead, from the user: "right now I can just run around it"): on the journey
// the ground behind her court stands at the rims' top; today's layout is not touched (no journey: the pass returns 0).
import { describe, expect, it } from 'vitest';
import { Heightfield } from '../core/terrain';
import { ASCENT } from './ascent/layout';
import { buildAscentPreview, EMPRESS_RIMS, journeyOf } from './relief';
import { ascentJourneyDraft } from './relief.draft';

describe("the Empress's rims", () => {
  it("today's layout has no journey: not one cell", () => expect(journeyOf(ASCENT)).toBeNull());
  for (const seed of [1, 2, 3])
    it(`journey seed ${seed}: behind her court the rock stands at ${EMPRESS_RIMS.top}`, () => {
      const lv = buildAscentPreview(ascentJourneyDraft(), seed).level;
      const hf = new Heightfield(lv.terrain);
      for (const r of EMPRESS_RIMS.rects)
        for (let x = Math.ceil(r.x0 / 2) * 2; x <= r.x1; x += 2)
          for (let z = Math.ceil(r.z0 / 2) * 2; z <= r.z1; z += 2) expect(hf.height(x, z), `(${x}, ${z})`).toBeGreaterThanOrEqual(EMPRESS_RIMS.top - 1e-6);
    }, 600_000);
});
