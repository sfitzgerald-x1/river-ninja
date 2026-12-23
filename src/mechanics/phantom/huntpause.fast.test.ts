// THE HUNT PAUSES FOR OTHER ENEMIES: a camp's fight and the pause's end — the everyday form of huntpause.test.ts. The rest of it:
// huntpause.others (who counts), .debt and .debtlong (the sleeper he hits while five are on him), .back (a death), .save (a loaded save).
// SIMULATED: 10 + 10 · 22 + 5 × 3 = 37 · 16.3 = 73.3 s, about 22 s of machine (4.4 s for a fight of about 15 s).
import { afterEach, describe, it } from 'vitest';
import { alarms, campFromTheStart, lastFalls, putBack } from './huntpause.rows.testkit';

const T = 120_000;
/** When the camp is alerted (s): candidates, the first USED of them are run. A warning counts as open for 0.75 s, and these five are 0.7 s
 *  apart: every warning that begins between 2.25 s and 5.8 s is open at one of them. */
const MOMENTS = [3.0, 3.7, 4.4, 5.1, 5.8, 6.5, 7.2, 7.9, 2.3, 1.6], USED = 5;
afterEach(putBack);

describe('THE HUNT PAUSES FOR OTHER ENEMIES (short): a camp\'s fight', () => {
  // GUARDS huntController.ts, step: `if (near) this.pauseUntil = ctx.time + ctx.dt + HUNT_PAUSE.rest;` → removed (every row with a camp near goes red)
  it('he fights a camp from the start: hunters may wake, no wave, no warning; without the rule they strike (activation on)', () => campFromTheStart({ activation: true, seconds: 10, bar: 0 }), T);

  // GUARDS phantom.ts, huntFallBack: `if ((this.seq === 'vanish' || this.seq === 'gone') && !this.huntShadow) {` → `… || this.seq === 'gone' || this.seq === 'tell') && …` (an open warning is called off; the fifth-joins row goes red too)
  it(`the camp alerted at ${USED} moments: no wave and no warning from then on; one that had begun is cut as ever (activation on, off, on …)`, () =>
    alarms({ activation: (k) => k % 2 === 0, moments: MOMENTS.slice(0, USED), tail: 3, bar: 0, which: true }), T);

  // GUARDS huntController.ts, step: `this.pauseUntil = ctx.time + ctx.dt + HUNT_PAUSE.rest;` → without `+ HUNT_PAUSE.rest` (drawn away and the rim go red too)
  it('the last of them falls: the first wave no sooner than 8 s later, and then it does come (activation off)', () => lastFalls({ activation: false, dies: [1.5, 3], seconds: 16.3 }), T);
});
