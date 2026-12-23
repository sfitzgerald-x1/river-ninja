// THE HUNT PAUSES FOR OTHER ENEMIES: the sleeper he hits while five are on him — the everyday form of huntpause.test.ts (the glade, the
// bounds and the long wait: huntpause.debtlong.fast.test.ts).
// SIMULATED: 2 × 8.5 · 2 × 6.5 · 12 · 2 × 5 = 52 s, one hunter in the field: far cheaper than the camp fights' rate (at which it were 15 s).
import { afterEach, describe, it } from 'vitest';
import { fifthJoins, fourOnHim, putBack, realHit, struckEveryStep } from './huntpause.rows.testkit';

const T = 120_000;
afterEach(putBack);

describe('A SLEEPER HE HITS WHILE FIVE ARE ON HIM (short)', () => {
  for (const [kind, activation] of [['throw', true], ['ability2', false]] as const)
    // GUARDS phantom.ts, receiveHit: `if (bySource ? hc!.gladeThrown(…) || hc!.untouchable(this, ctx.player, true) : …) return NO_HIT;` → without `|| hc!.untouchable(this, ctx.player, true)`
    it(`a real ${kind === 'throw' ? 'shuriken' : 'Ink Fire'} from 10 m: never six on him, no second hit; its strike within 3 s of one falling (activation ${activation ? 'on' : 'off'})`, () => realHit(activation, { kinds: [kind], falls: 4, seconds: 8.5 }), T);

  for (const activation of [false, true]) {
    // GUARDS huntController.ts, untouchable: `if (this.waits(h) || (…)) return true;` → without `this.waits(h) ||` (the real throws and the long debt go red too)
    it(`struck again on every step: only the hit that woke it lands (activation ${activation ? 'on' : 'off'})`, () => struckEveryStep(activation, { falls: 3, seconds: 6.5 }), T);

    // GUARDS huntController.ts, step 4: `if (on < HUNT_PAUSE.onHim && !this.resting() && !inShelter && !this.quietHeld(ctx.time)) {` → `on < HUNT_PAUSE.onHim - 1` (every row whose debt is paid with four on him goes red too)
    it(`with four on him it answers at once (activation ${activation ? 'on' : 'off'})`, () => fourOnHim(activation, { seconds: 5 }), T);
  }

  // GUARDS huntController.ts, step 4: `if (answerer && this.owed!.told && on >= HUNT_PAUSE.onHim && answerer.huntRole() === 'striker') answerer.huntFallBack(ctx, null);` → removed
  it('the fifth joins in as its warning is open: that warning runs its course, nothing opens after it (activation off)', () => fifthJoins(false, { seconds: 12 }), T);
});
