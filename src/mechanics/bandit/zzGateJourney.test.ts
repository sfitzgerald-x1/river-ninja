// @ts-nocheck
// PROOF ONLY, never to be merged. See zzGateRun.ts.
import { expect, it } from 'vitest';
import { buildJourney } from '../../world/ascent/journey';
import { BENCH_OF } from './fortBench';
import { control, fights } from './zzGateRun';
BENCH_OF.build = () => buildJourney(1);
let sound = false;
it('control', () => { expect(control('journey').length).toBeGreaterThanOrEqual(3); sound = true; }, 0);
it('the same 160 on the fort of the JOURNEY, the one a player meets, its leaves shut', () => { if (!sound) throw new Error('no gate in this bench: nothing is played'); fights('journey', 'fort', [['decent', 120], ['skilled', 40]], true); }, 0);
