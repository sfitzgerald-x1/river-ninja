// @ts-nocheck
// PROOF ONLY, never to be merged. See zzMoatStand.ts. THE ONE BENCH for the moat: ten players who run round the fort through it and then stand at six places and throw, today
// (no moat, his planner as on main) against the moat with his second look. In his 160 ordinary fights the King is never in the water.
import { expect, it } from 'vitest';
import { stand } from './zzMoatStand';
it('the moat: today against the moat with the King\'s second look', async () => { expect(await stand([[false, false], [true, true]])).toBeGreaterThan(0); }, 0);
