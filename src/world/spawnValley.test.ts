// THE VALLEY BEHIND THE SPAWN (the user: "we should improve the valley shape when looking behind you from the spawn"),
// on the real journey build: behind both palisade sections (x 46 … 56 and 74 … 86, the west gatepost's foot too) the ground within 8 m of the gate
// line stands as a spur ≥ 28 m (only the gatehouse's span and the river's arch, x 57 … 73, open onto the low floor — their
// tops nobody reaches); the 'valley' line is not crossed with the gate and palisades as built; the rear is declared.
import { describe, expect, it } from 'vitest';
import { Heightfield } from '../core/terrain';
import { buildJourney } from './ascent/journey';
import { RELIEF_OF } from './ascent/build';
import { lineReport, reliefFeatures, sheerFaces } from './relief';

describe('the valley behind the spawn (journey)', () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: spurs behind both palisades, the valley line holds, the rear declared`, () => {
      const lv = buildJourney(seed);
      const info = RELIEF_OF.get(lv)!;
      const hf = new Heightfield(lv.terrain);
      let lo = Infinity;
      let at = '';
      for (const [x0, x1] of [[46, 56], [74, 86]] as const)
        for (let x = x0; x <= x1; x += 1)
          for (let z = -436; z >= -444; z -= 1) {
            const h = hf.height(x, z);
            if (h < lo) [lo, at] = [h, `(${x}, ${z})`];
          }
      console.log(`SPAWN seed ${seed}: lowest ground behind the palisades within 8 m of the gate line ${lo.toFixed(2)} at ${at}`);
      expect(lo, `low ground behind a palisade at ${at}`).toBeGreaterThanOrEqual(28);
      const v = lineReport(lv, info.layout, info, seed).find((r) => r.line === 'valley');
      expect(v, 'the valley line').toBeTruthy();
      expect(v!.crossed, 'the valley crossed').toBe(false);
      expect(sheerFaces(lv, reliefFeatures(info).inFeature).length, 'undeclared faces').toBe(0);
    }, 1200000);
});
