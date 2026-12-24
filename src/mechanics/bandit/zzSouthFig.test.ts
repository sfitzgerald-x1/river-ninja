// @ts-nocheck
// PROBE ONLY
import { it } from 'vitest';
import { stand } from './zzSouthFig';
it('south', async () => { await stand([[false, true], [true, true]], 10); }, 0);
