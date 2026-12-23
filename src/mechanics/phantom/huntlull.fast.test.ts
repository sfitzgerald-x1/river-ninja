// THE LULL BY WHERE HE STANDS, on the lit trail — the everyday form of huntlull.test.ts (dense growth: huntlull.dense.fast.test.ts).
// Shorter lulls (4 s, 15 m) after waves of one warning; the rows and what they expect are the full form's.
// SIMULATED: 16 + 12 · 14 + 11 · 13 = 66 s.
import { afterEach, describe, it } from 'vitest';
import { changeOfGround, itsMetres, onALitTrail, putBack, shipped } from './huntlull.rows.testkit';

const T = 120_000;
afterEach(putBack);

describe('THE LULL BY WHERE HE STANDS (short): the lit trail', () => {
  // GUARDS hunt.ts, HUNT_LULL: `lit: 1, dense: 1` → `lit: 2, dense: 1`
  it('both factors are 1 as shipped', () => shipped());

  // GUARDS huntController.ts, step: `if (rate !== 1) this.lullGain += ctx.dt * (rate - 1);` → removed (the change of ground and dense growth go red too)
  it('a 4 s lull: 8 s on a lit trail, factor 2; 4 s on an unlit one (activation on)', () => onALitTrail({ activation: true, wave: 1, lull: 4, seconds: { lit: 16, dark: 12 } }), T);

  // GUARDS huntController.ts, step: `this.lullTravel += HUNT_LULL.travel ? d * rate : d;` → `this.lullTravel += d;`
  it('its metres: 15 m become 30 m; `travel` off: 15 m (activation off)', () => itsMetres({ activation: false, wave: 1, travel: 15, seconds: { both: 14, secondsOnly: 11 } }), T);

  // GUARDS huntController.ts, step: `if (rate !== 1) this.lullGain += ctx.dt * (rate - 1);` → the same with ` else this.lullGain = 0;` after it
  it('a change of ground resets nothing: 2 s on the lit trail, then beside it: 2 + 3 = 5 s (activation on)', () => changeOfGround({ activation: true, wave: 1, lull: 4, on: 2, seconds: 13 }), T);
});
