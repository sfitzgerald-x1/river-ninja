// THE HUNT PAUSES: back from a death he is left alone for 8 s — the everyday form of huntpause.test.ts's row (a loaded save:
// huntpause.save.fast.test.ts).
// SIMULATED: each death twice, with the rule (dies + 1.2 + 14) and without it (dies + 1.2 + 8): 30.4 + 32.6 = 63 s, about 19 s of machine.
import { afterEach, describe, it } from 'vitest';
import { backFromADeath, putBack, type Death } from './huntpause.rows.testkit';

/** Candidates, the first USED of them are run: keep one that strikes, and one of each activation. */
const DEATHS: Death[] = [
  { dies: 3.0, activation: true, strikes: true },
  { dies: 4.1, activation: false, strikes: false },
  { dies: 3.6, activation: false, strikes: true },
  { dies: 4.8, activation: true, strikes: false },
  { dies: 6.0, activation: true, strikes: true },
], USED = 2;
afterEach(putBack);

describe('BACK FROM A DEATH (short)', () => {
  // GUARDS huntController.ts, on 'playerRespawn': `if (this.fell) this.cameBack = true;` → removed
  it(`${USED} of ${USED} with no warning for 8 s, one struck sleeper hit once at most, then the hunt is on again; without the rule at least 1; the same up to the death`, () =>
    backFromADeath({ deaths: DEATHS.slice(0, USED), tail: { on: 14, off: 8 }, came: 1, without: 0, which: true }), 120_000);
});
