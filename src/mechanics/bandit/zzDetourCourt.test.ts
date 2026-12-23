// @ts-nocheck
// PROOF ONLY, never to be merged. See zzDetourPairs.ts.
import { expect, it } from 'vitest';
import { pairs } from './zzDetourPairs';
it('his 60 on the bench court', () => { const r = pairs('court', undefined, [['decent', 40], ['skilled', 20]]); expect(r.other, 'differs although his detour was never stuck').toEqual([]); }, 0);
