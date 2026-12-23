// @ts-nocheck
// PROOF ONLY, never to be merged. See zzMoatStand.ts.
import { expect, it } from 'vitest';
import { stand } from './zzMoatStand';
it('the player who stands and throws: today, without the moat', async () => { expect(await stand([[false, false]])).toBeGreaterThan(0); }, 0);
