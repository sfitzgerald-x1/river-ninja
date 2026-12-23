// THE HUNT PAUSES FOR OTHER ENEMIES: the debt of a sleeper he hits while five are on him, over time, in the glade, over the bounds — the
// everyday form of huntpause.test.ts.
// SIMULATED: 28 · 20 · 12 · 2 × 6 · 9 = 81 s, one hunter in the field: far cheaper than the camp fights' rate (at which it were 24 s).
// NOT HERE: that the debt lasts 70 s, and 60 s in the glade. Shown here: 24 s (past the ordinary lull's 22 s) and 6 s.
import { afterEach, describe, it } from 'vitest';
import { debtInTheGlade, debtLapses, farPostsGlade, fromOutside, longDebt, putBack } from './huntpause.rows.testkit';

const T = 120_000;
afterEach(putBack);

describe('THE DEBT, FIVE ON HIM (short)', () => {
  // GUARDS huntController.ts, step: `const answerer = this.owed ? this.owed.by : null;` → `this.owed && ctx.time < 20 ? this.owed.by : null` (a debt that lapses)
  it('24 s of it: it neither lapses nor lets him strike it; one falls, and it is paid (activation on)', () => longDebt(true, { falls: 24, seconds: 28 }), T);

  // GUARDS huntController.ts, truceBroken: `(this.owed !== null && !this.owed.waited)` → `this.owed !== null` (the far posts go red too)
  it('he takes it into the glade for 6 s, one falls meanwhile: no warning, the truce whole; out again, it is paid (activation off)', () => debtInTheGlade(false, { out: 12, falls: 9, seconds: 20 }), T);

  // GUARDS huntController.ts, step 4: `const inShelter = !!this.owed!.waited && !!c && this.ground.glade(c.x, c.z) !== null;` → `= false`
  it('far posts, into the glade at once, one falls while his own hit still holds the truce open: not collected there (activation on)', () => farPostsGlade(true, { out: 7, seconds: 12 }), T);

  // GUARDS huntController.ts, untouchable: `if ((this.resting() || this.others >= HUNT_PAUSE.onHim) && h.huntRole() === 'asleep' && !this.isInside(p)) return true;` → without `|| this.others >= HUNT_PAUSE.onHim`
  it('from outside the bounds, five on him: his hit does not land; with four it does, and it answers (activation off)', () => fromOutside(false, { seconds: 6 }), T);

  // GUARDS huntController.ts, step 1: `reason === 'left' && h.huntHitRecently(ctx.time) && !this.waits(h) && !this.quietHeld(ctx.time)` → without `&& !this.waits(h)`
  it('it lapses as he leaves the bounds: home, and never a strike, also once there is room (activation on)', () => debtLapses(true, { falls: 4, seconds: 9 }), T);
});
