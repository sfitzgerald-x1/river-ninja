// @ts-nocheck
// PROOF ONLY, never to be merged. See zzStarFights.ts. The one bench for the bandits' star rule: the King's 160 on the journey's fort, against players who throw whenever they are free to.
import { expect, it } from 'vitest';
import { buildJourney } from '../../world/ascent/journey';
import { BENCH_OF } from './fortBench';
import { starFights } from './zzStarFights';
BENCH_OF.build = () => buildJourney(1);
for (const [kind, seeds] of [['decent', 120], ['skilled', 40]]) it(`${kind}: the rule off and on`, () => {
  const r = starFights('journey', 'fort', kind, seeds, 0.32);
  expect(r.thrown).toBeGreaterThan(seeds); expect(r.sparksOff, 'no bandit turns a star without the rule').toBe(0); expect(r.sparksOn, 'with it they do').toBeGreaterThan(0);
}, 0);
