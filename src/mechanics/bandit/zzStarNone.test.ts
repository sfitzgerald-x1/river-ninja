// @ts-nocheck
// PROOF ONLY, never to be merged. See zzStarFights.ts.
import { expect, it } from 'vitest';
import { starFights } from './zzStarFights';
it('without a throw nothing changes: every recorded kind, off and on', () => { for (const [camp, kind, n] of [['fort', 'decent', 120], ['fort', 'skilled', 40], [undefined, 'decent', 40], [undefined, 'skilled', 20]]) { const r = starFights(camp ?? 'court', camp, kind, n, 0); expect(r.thrown).toBe(0); expect(r.same).toBe(r.n); } }, 0);
