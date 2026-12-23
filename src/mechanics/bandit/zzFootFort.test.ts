// @ts-nocheck
// PROOF ONLY, never to be merged. See zzFootPairs.ts.
import { expect, it } from 'vitest';
import { control, pairs } from './zzFootPairs';
let sound = false;
it('control', () => { const c = control('fort'); expect(c.less, 'places changed or taken').toBe(0); expect(c.add, 'places added').toBeGreaterThan(0); sound = true; }, 0);
it('his recorded 160 on the ordinary fort', () => { if (!sound) throw new Error('the control is red: nothing is played'); pairs('fort', 'fort', [['decent', 120], ['skilled', 40]]); }, 0);
