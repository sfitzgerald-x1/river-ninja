// @ts-nocheck
// PROOF ONLY, never to be merged. See zzGateRun.ts.
import { expect, it } from 'vitest';
import { control, fights } from './zzGateRun';
let sound = false;
it('control', () => { expect(control('fort').length).toBeGreaterThanOrEqual(3); sound = true; }, 0);
it('his recorded 160 on the fort of the ordinary bench', () => { if (!sound) throw new Error('no gate in this bench: nothing is played'); fights('fort', 'fort', [['decent', 120], ['skilled', 40]]); }, 0);
it('his 60 on the bench court (no gate there)', () => fights('court', undefined, [['decent', 40], ['skilled', 20]]), 0);
