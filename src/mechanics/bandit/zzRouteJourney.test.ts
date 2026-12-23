// @ts-nocheck
// PROOF ONLY, never to be merged. See zzRoutePairs.ts.
import { expect, it } from 'vitest';
import { buildJourney } from '../../world/ascent/journey';
import { BENCH_OF } from './fortBench';
import { pairs } from './zzRoutePairs';
BENCH_OF.build = () => buildJourney(1);
it('the same 160 on the journey\'s fort, his seal shut', () => { const r = pairs('journey', 'fort', [['decent', 120], ['skilled', 40]], true); expect(r.over, 'over the lead\'s bar (14f12832)').toEqual([]); }, 0);
