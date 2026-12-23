// THE LULL BY WHERE HE STANDS, deep in dense growth — the everyday form of huntlull.test.ts's row, with its own 22 s lull and waves of two
// (a shorter lull would not tell "seen for a few seconds" from "heard all the time").
// SIMULATED: 22 + 33 + 33 = 88 s.
// NOT HERE: walking and sneaking there (the runner is the one most easily noticed; the two others only in the full form).
import { afterEach, describe, it } from 'vitest';
import { deepInDenseGrowth, putBack } from './huntlull.rows.testkit';

afterEach(putBack);

describe('THE LULL BY WHERE HE STANDS (short): dense growth', () => {
  // GUARDS huntController.ts, lullRate: `&& denseDepth(ctx, p.pos) >= DENSE_FULL_DEPTH - 1e-9` → removed (the trail's 22 s become 11)
  it('factor 0.5: heard, 11 s; a runner 15 s and more; heard on the trail 22 s (activation off)', () =>
    deepInDenseGrowth({ activation: false, wave: 2, lull: 22, gaits: ['run'], seconds: { heard: 22, gait: 33, trail: 33 } }), 120_000);
});
