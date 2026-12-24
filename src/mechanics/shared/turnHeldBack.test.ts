// `SharedTurn.heldBack`: a read-only look at `hold` (the Lead, 24 Dec), for a class's own queue.
import { describe, expect, it } from 'vitest';
import { SharedTurn } from './turn';

describe('SharedTurn.heldBack', () => {
  it('is true from a hold until its time is over, false for one never held, and for one held to Infinity until released by a new hold', () => {
    const t = new SharedTurn({ gap: 0.4 });
    expect(t.heldBack(1, 0)).toBe(false);
    t.hold(1, 2);
    expect(t.heldBack(1, 0)).toBe(true);
    expect(t.heldBack(1, 1.99)).toBe(true);
    expect(t.heldBack(1, 2)).toBe(false);
    t.hold(2, Infinity);
    expect(t.heldBack(2, 1e6)).toBe(true);
    t.hold(2, 0);
    expect(t.heldBack(2, 0.1)).toBe(false);
  });
  it('agrees with `ask`: one held back is refused, and asking changes nothing for the other; looking changes nothing either', () => {
    const run = (look: boolean) => {
      const t = new SharedTurn({ gap: 0.4 }), got: string[] = [];
      t.hold(1, 1);
      for (let i = 0; i < 180; i++) {
        const now = i / 60;
        if (look) { t.heldBack(1, now); t.heldBack(2, now); }
        const a1 = t.ask(1, now), a2 = !a1 && t.ask(2, now);
        if (a1 && t.heldBack(1, now)) throw new Error('asked and got it while held back');
        const who = a1 ? 1 : a2 ? 2 : 0;
        if (who) { t.begin(who, now, now + 0.5); t.end(who, now); got.push(`${who}@${now.toFixed(3)}`); }
      }
      return got.join(' ');
    };
    const plain = run(false);
    expect(plain.startsWith('2@')).toBe(true);
    expect(plain).toContain('1@');
    expect(run(true)).toBe(plain);
  });
});
