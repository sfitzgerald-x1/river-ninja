// THE LULL BY WHERE HE STANDS (HUNT_LULL; the Mechanics Lead, 2026-12-22: the thick bamboo is to push the player onto the paths): on a
// lit trail the hunt rests longer, at full depth in dense growth and noticed it rests less. Both factors are 1 by default.
// The full form (nightly); its rows are in huntlull.rows.testkit.ts, the everyday form in huntlull*.fast.test.ts.
import { afterEach, describe, it } from 'vitest';
import { changeOfGround, deepInDenseGrowth, itsMetres, onALitTrail, putBack, shipped } from './huntlull.rows.testkit';

afterEach(putBack);

describe('THE LULL BY WHERE HE STANDS', () => {
  it('both factors are 1 as shipped', () => shipped());

  it('ON A LIT TRAIL, factor 2: an 8 s lull lasts 16 s; on an unlit one 8 s', () => onALitTrail({ activation: true, wave: 2, lull: 8, seconds: { lit: 60, dark: 60 } }), 120_000);

  it('its metres too: walking the lit trail at 6 m/s, 30 m become 60 m; `travel` off: 30 m', () => itsMetres({ activation: true, wave: 2, travel: 30, seconds: { both: 60, secondsOnly: 60 } }), 120_000);

  it('DEEP IN DENSE GROWTH, factor 0.5: heard, the 22 s lull lasts 11 s; otherwise only the hunter that has just cut him still sees him, for a few seconds (the shadows pace 13 m off, a runner is seen and heard at 12 there): 15 s and more; heard on the trail: 22 s', () =>
    deepInDenseGrowth({ activation: true, wave: 2, lull: 22, gaits: ['run', 'walk', 'sneak'], seconds: { heard: 75, gait: 75, trail: 75 } }), 240_000);

  it('A CHANGE OF GROUND resets nothing: 4 s on the lit trail (factor 2), then beside it at the ordinary rate: 4 + 6 = 10 s', () => changeOfGround({ activation: true, wave: 2, lull: 8, on: 4, seconds: 60 }), 120_000);
});
