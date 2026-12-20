// `PhantomActor.interruptForSequencer` (the enemies coder's diff, for the Hollow Ronin's half-health beat): a strike under
// way is cancelled WITH ITS TELL (cancelSequence 'blocked'), leaving the phantom sane — no strike from that sequence,
// its strike window and melee slot released, on its ordinary cooldown, able to strike again; a phantom with no strike
// under way is untouched. Nothing on main calls it.
import { describe, expect, it } from 'vitest';
import { alertOn, at, flatLevel, setup, spawn } from './testkit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;

describe('interruptForSequencer', () => {
  it('a phantom interrupted mid-TELL: teleportCancelled, no strike from it, back to no sequence; it strikes again later', () => {
    const w = setup([spawn(801, at(0, 0, 8), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    const ph = w.phantoms[0] as B;
    alertOn(w, ph);
    let i = 0;
    for (; i < 60 * 15 && ph.seq !== 'tell'; i++) w.step();
    expect(ph.seq).toBe('tell');
    const hp0 = w.player.hp();
    const cancels0 = w.events('teleportCancelled').length;
    const swipes0 = w.events('swipe', (p) => p.ownerId === ph.id).length;
    ph.interruptForSequencer(w.ctx());
    expect(ph.seq).toBe('none');
    expect(w.events('teleportCancelled').length).toBe(cancels0 + 1);
    // no strike from the cancelled sequence (its tell would have ended within 0.5 s)
    for (let k = 0; k < 60; k++) w.step();
    expect(w.events('swipe', (p) => p.ownerId === ph.id).length).toBe(swipes0);
    expect(w.player.hp()).toBe(hp0);
    // it strikes again afterwards (its ordinary cooldown, then a fresh sequence with its own tell)
    let again = false;
    for (let k = 0; k < 60 * 15 && !again; k++) {
      w.step();
      again = w.events('swipe', (p) => p.ownerId === ph.id).length > swipes0;
    }
    expect(again).toBe(true);
  });

  it('a phantom with NO strike under way is untouched (no event, no state change)', () => {
    const w = setup([spawn(802, at(0, 0, 8), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    const ph = w.phantoms[0] as B;
    w.step();
    expect(ph.seq).toBe('none');
    const n0 = w.log.length;
    const pos0 = { ...ph.pos };
    ph.interruptForSequencer(w.ctx());
    expect(ph.seq).toBe('none');
    expect(w.log.length).toBe(n0);
    expect(ph.pos).toEqual(pos0);
  });
});
