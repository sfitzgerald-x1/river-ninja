// @ts-nocheck
// PROOF ONLY, never to be merged. See zzStarFights.ts.
import { expect, it } from 'vitest';
import { starFights } from './zzStarFights';
it('skilled, throwing whenever he is free to: his fort, the rule off and on', () => { const r = starFights('fort', 'fort', 'skilled', 40, 0.32); expect(r.thrown).toBeGreaterThan(40); expect(r.sparksOff, "no bandit turns a star without the rule").toBe(0); expect(r.sparksOn, "with it they do").toBeGreaterThan(0); }, 0);
