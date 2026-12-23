// @ts-nocheck
// PROOF ONLY, never to be merged. See zzStarFights.ts.
import { expect, it } from 'vitest';
import { starFights } from './zzStarFights';
it('skilled, a star every 3.2 s: his fort, the rule off and on', () => { const r = starFights('fort', 'fort', 'skilled', 40, 3.2); expect(r.thrown).toBeGreaterThan(40); expect(r.sparksOn, 'the rule turns stars that land without it').toBeGreaterThan(r.sparksOff); }, 0);
