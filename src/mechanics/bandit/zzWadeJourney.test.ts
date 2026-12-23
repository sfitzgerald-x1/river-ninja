// @ts-nocheck
// PROOF ONLY, never to be merged. See zzWadePairs.ts.
import { expect, it } from 'vitest';
import { buildJourney } from '../../world/ascent/journey';
import { BENCH_OF } from './fortBench';
import { pairs } from './zzWadePairs';
BENCH_OF.build = () => buildJourney(1);
it('the same 160 on the journey\'s fort, his seal shut', () => { const r = pairs('journey', 'fort', [['decent', 120], ['skilled', 40]], true); expect(r.other, 'differs from the fight without the water rules').toEqual([]); }, 0);
