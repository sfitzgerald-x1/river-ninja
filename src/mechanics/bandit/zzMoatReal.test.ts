// @ts-nocheck
// PROOF ONLY, never to be merged. See zzMoatReal.ts. THE ONE BENCH for the moat, on the journey's own ground: the moat off against on, both with the King's water rules, his second look and
// his step in the water. Ten players run round the fort and then stand at six places and throw. Red if one of the bars does not hold.
import { expect, it } from 'vitest';
import { stand } from './zzMoatReal';
it('the moat on the journey\'s ground: off against on', async () => { expect(await stand([[false, true], [true, true]], Number(process.env.MOAT_ROUNDS ?? 10)), 'bars that do not hold').toEqual([]); }, 0);
