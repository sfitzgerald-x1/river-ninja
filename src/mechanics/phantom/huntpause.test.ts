// THE HUNT PAUSES FOR OTHER ENEMIES (HUNT_PAUSE; the Mechanics Lead, 2026-12-22): a camp's reds, a lone blue or ronin posted in the bamboo.
// While he fights one of them near its post no wave of white hunters opens; afterwards they come back, never more than five on him in all.
// The full form (nightly); its rows are in huntpause.rows.testkit.ts, the everyday form in huntpause*.fast.test.ts.
import { afterEach, describe, it } from 'vitest';
import { alarms, backFromADeath, campFromTheStart, debtInTheGlade, debtLapses, drawnAway, farPostsGlade, fifthJoins, fourOnHim, fromOutside, lastFalls, loadedSave, longDebt, noPause, onlyVanished, othersCount, outAndBack, putBack, realHit, rimAndBack, struckEveryStep } from './huntpause.rows.testkit';

const T = 600_000;
afterEach(putBack);

describe('THE HUNT PAUSES FOR OTHER ENEMIES', () => {
  it('he fights a camp from the start: hunters may wake, no wave opens, no warning; without the rule they strike', () => campFromTheStart({ activation: true, seconds: 40, bar: 3 }), T);

  it('60 fights, the camp alerted at 60 moments: no wave opens and no warning from then on; one that had begun is cut as ever', () =>
    alarms({ activation: () => true, moments: Array.from({ length: 60 }, (_, k) => 3 + k * 0.2), tail: 6, bar: 5 }), T);

  it('the last of them falls: the first wave no sooner than 8 s later, and then it does come', () => lastFalls({ activation: true, dies: [15, 20], seconds: 45 }), T);

  it('he draws one of them 40 m into the bamboo: 8 s after he passes 30 m from its post the hunt is on again, never more than five on him', () => drawnAway({ activation: true, ahead: 0, seconds: 40 }), T);

  it('he leaves the hunt from a camp\'s fight and is back before the 8 s are over, far from the camp: they still count', () => outAndBack({ activation: true, seconds: 40 }), T);

  for (const activation of [false, true])
    it(`the reviewer's case, step for step (activation ${activation ? 'on' : 'off'}): the hunt ends at the rim, he is back 32 m from the post at once: no wave before the pause's own end`, () => rimAndBack(activation, { back: 520 }), T);

  it('one that has only vanished for a moment, alive and alert, still counts', () => onlyVanished({ activation: true, gone: 5, seconds: 30 }), T);

  it('others still on him count: three of them leave room for two hunters, five for none', () => othersCount({ activation: true, none: 40, three: 40, five: 40, falls: 20, four: 45 }), T);

  for (const activation of [false, true])
    describe(`a sleeper he hits while five are on him (activation ${activation ? 'on' : 'off'})`, () => {
      it('the reviewer\u2019s case, a real shuriken or Ink Fire from 10 m: never six on him, no second hit; its warned strike within 3 s of one falling', () => realHit(activation, { kinds: ['throw', 'ability2'], falls: 8, seconds: 13 }), T);

      it('struck again on every step: only the hit that woke it lands', () => struckEveryStep(activation, { falls: 8, seconds: 13 }), T);

      it('70 s of it: the debt neither lapses nor lets him strike it; the first of the five falls, and it is paid', () => longDebt(activation, { falls: 70, seconds: 75 }), T);

      it('the fifth joins in as its warning is open: that warning runs its course, and nothing opens after it', () => fifthJoins(activation, { seconds: 20 }), T);

      it('with four on him it answers at once', () => fourOnHim(activation, { seconds: 6 }), T);

      it('he takes the debt into the glade, five on him: 60 s there, one of them falls meanwhile: no warning, the truce whole; out again with four, it is paid', () => debtInTheGlade(activation, { out: 66, falls: 40, seconds: 76 }), T);

      it('the reviewer\u2019s case: they are posted far off (no 8 s), he steps into the glade at once, one falls at 1.1 s while his own hit still holds the truce open: not collected there', () => farPostsGlade(activation, { out: 20, seconds: 30 }), T);

      it('from outside the bounds, five on him: his hit does not land, nobody wakes; with four it does, and it answers him', () => fromOutside(activation, { seconds: 6 }), T);

      it('the debt lapses as he leaves the bounds: it goes home and never strikes, also once there is room', () => debtLapses(activation, { falls: 6, seconds: 14 }), T);
    });

  it('back from a death: 20 of 20 with no warning for 8 s, sleepers in reach and one of them struck; without the rule some; the same up to the death', () =>
    backFromADeath({ deaths: Array.from({ length: 20 }, (_, k) => ({ dies: 6 + k * 0.35, activation: k % 2 === 0, strikes: k % 3 === 0 })), tail: { on: 16, off: 16 }, came: 15, without: 5 }), T);

  it('a loaded save: 20 of 20 with no warning until 8 s after he has stepped out of the ink, running through sleepers; without the rule some', () =>
    loadedSave({ loads: Array.from({ length: 20 }, (_, k) => ({ k, activation: k % 2 === 0 })), seconds: { on: 16, off: 16 }, came: 15, without: 5 }), T);

  it('no pause: one that is unaware, one posted outside the bounds, one that holds its post 35 m off and sees him', () => noPause({ activation: true, seconds: 30 }), T);
});
