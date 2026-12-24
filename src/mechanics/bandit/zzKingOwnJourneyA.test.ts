// @ts-nocheck
// PROOF ONLY, never to be merged. See zzKingOwnPairs.ts.
import { expect, it } from 'vitest';
import { buildJourney } from '../../world/ascent/journey';
import { BENCH_OF } from './fortBench';
import { pairs } from './zzKingOwnPairs';
BENCH_OF.build = () => buildJourney(1);
it('half A of the same 160 on the journey\'s fort, his seal shut', () => { const r = pairs('journey', 'fort', [['decent', 60], ['skilled', 20]], true); expect(r.over.filter((q) => q.includes('errors')), 'fights that broke off (the bars are for both halves together, from the lines)').toEqual([]); }, 0);
