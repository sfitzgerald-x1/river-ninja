// @ts-nocheck
// PROOF ONLY, never to be merged. See zzMoatStand.ts.
import { expect, it } from 'vitest';
import { stand } from './zzMoatStand';
it('the player who stands and throws: with the moat, the planner as on main (the control) and with his real footing', async () => { expect(await stand([[true, false], [true, true]])).toBeGreaterThan(0); }, 0);
