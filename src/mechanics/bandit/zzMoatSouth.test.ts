// @ts-nocheck
// PROOF ONLY, never to be merged: the moat on, the King's nine starts in the stream, a player standing south of his fort who throws a shuriken every 3.2 s for 67 s (nine times 67 s = 10 minutes a place).
import { it } from 'vitest';
import { stand } from './zzMoatSouth';
it('the moat on, the south', async () => { await stand([[false, true], [true, true]], 9); }, 0);
