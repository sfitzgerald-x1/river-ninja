// @ts-nocheck
// PROOF ONLY, never to be merged. See zzFootPairs.ts.
import { expect, it } from 'vitest';
import { buildJourney } from '../../world/ascent/journey';
import { BENCH_OF } from './fortBench';
import { control, pairs } from './zzFootPairs';
BENCH_OF.build = () => buildJourney(1);
let sound = false;
it('control', () => { const c = control('journey'); expect(c.less, 'places changed or taken').toBe(0); expect(c.add, 'places added').toBeGreaterThan(0); sound = true; }, 0);
it('the same 160 on the journey\'s fort, his seal shut', () => { if (!sound) throw new Error('the control is red: nothing is played'); pairs('journey', 'fort', [['decent', 120], ['skilled', 40]], true); }, 0);
