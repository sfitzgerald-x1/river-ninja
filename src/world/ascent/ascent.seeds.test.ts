import { describe, expect, it } from 'vitest';
import { exceptRoninsDoor } from './knownGaps.testkit';
import { ascentOf } from './memo';
import { checkAscentRoute } from './route';
import { validateAscent } from './validate';

const T = { timeout: 900_000 };
// (split from ascent.test.ts so vitest can run its heavy validations in parallel: CI wall time)

// (the one body change of the split: the five-seed validation, once a loop inside one test, is one test per seed, in
//  two files so vitest runs them in parallel — seeds 7 and 42: ascent.seeds2.test.ts)
describe('the ascent (buildAscent)', () => {
  for (const seed of [1, 2, 3])
    it(`validates clean on seed ${seed} (all ascent rules) with the route walkable bottom to top`, T, () => {
      const l = ascentOf(seed);
      expect(exceptRoninsDoor(validateAscent(l)), `seed ${seed}`).toEqual([]);
      expect(checkAscentRoute(l), `seed ${seed} route`).toEqual([]);
    });
});
