// THE HUNT PAUSES: a loaded save, he is left alone until 8 s after he has stepped out of the ink — the everyday form of
// huntpause.test.ts's row.
// SIMULATED: each load twice, 15 s with the rule and 9 s without it: 3 × 24 = 72 s, about 22 s of machine.
import { afterEach, describe, it } from 'vitest';
import { loadedSave, putBack, type Load } from './huntpause.rows.testkit';

/** Where he runs off to (`k` × 18°, turning): candidates, the first USED of them are run. */
const LOADS: Load[] = [
  { k: 0, activation: true },
  { k: 7, activation: false },
  { k: 14, activation: true },
  { k: 3, activation: false },
  { k: 10, activation: true },
  { k: 17, activation: false },
], USED = 3;
afterEach(putBack);

describe('A LOADED SAVE (short)', () => {
  // GUARDS huntController.ts, step: `if (this.cameBack || (ctx.player as { spawning?: boolean } | null)?.spawning) {` → `if (this.cameBack) {`
  it(`${USED} of ${USED} with no warning until 8 s after his first step, running through sleepers; the hunt on after it in 2 or more; without the rule at least 1`, () =>
    loadedSave({ loads: LOADS.slice(0, USED), seconds: { on: 15, off: 9 }, came: 1, without: 0, which: true }), 120_000);
});
