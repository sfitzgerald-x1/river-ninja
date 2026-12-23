// THE HUNT PAUSES FOR OTHER ENEMIES: who counts, and from where — the everyday form of huntpause.test.ts.
// SIMULATED: 16.5 · 2 × 8.4 (two hunters only) · 10.5 · 9 + 5 + 10 · 4 × 7 = 95.8 s, 79 of them on the full field: about 24 s of machine.
// NOT HERE: his leaving a camp's fight on foot and coming back among the whole field (17.7 s before anything may happen). The rule it
// shows, the 8 s outlasting the hunt's end, is the rim row's.
import { afterEach, describe, it } from 'vitest';
import { drawnAway, noPause, onlyVanished, othersCount, putBack, rimAndBack } from './huntpause.rows.testkit';

const T = 120_000;
afterEach(putBack);

describe('THE HUNT PAUSES FOR OTHER ENEMIES (short): who counts', () => {
  // GUARDS huntController.ts, fightsOthers: `near ||= dXZ(p.pos, post) <= HUNT_PAUSE.near + 1e-9;` → `… <= HUNT_PAUSE.near + 1.5;`
  it('he draws one of them away: 8 s after he passes 30 m from its post (at 2.5 s) the hunt is on again, never more than five on him (activation on)', () => drawnAway({ activation: true, ahead: 5, seconds: 16.5 }), T);

  for (const activation of [false, true])
    // GUARDS huntController.ts, step: `(near || !this.slots() || ctx.time < this.pauseUntil - 1e-9) && this.phase === 'wave'` → without `|| ctx.time < this.pauseUntil - 1e-9` (back from a death and a loaded save go red too)
    it(`the hunt ends at the rim, he is back 32 m from the post at once: no wave before the pause's own end (activation ${activation ? 'on' : 'off'})`, () => rimAndBack(activation, { back: 430 }), T);

  // GUARDS huntController.ts, fightsOthers: `if (!post || a.hp() <= 0 || a.awareness() !== 'alert') continue;` → `!a.alive()` for `a.hp() <= 0`
  it('one that has only vanished, alive and alert, still counts (activation off)', () => onlyVanished({ activation: false, gone: 1, seconds: 10.5 }), T);

  // GUARDS huntController.ts, slots: `return this.others ? Math.max(0, Math.min(HUNT.strikers, HUNT_PAUSE.onHim - this.others)) : HUNT.strikers;` → `return HUNT.strikers;`
  it('three far ones leave room for two hunters, five for none; one of five falls: room for one (activation off)', () => othersCount({ activation: false, none: null, three: 9, five: 5, falls: 3, four: 10 }), T);

  // GUARDS huntController.ts, fightsOthers: `if (!post || a.hp() <= 0 || a.awareness() !== 'alert') continue;` → without `|| a.awareness() !== 'alert'` (the fifth-joins row goes red too)
  it('no pause: one that is unaware, one posted outside the bounds, one 35 m off that sees him (activation on)', () => noPause({ activation: true, seconds: 7 }), T);
});
