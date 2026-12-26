// WHO IS BIDDING (the Lead, 26 December; the drill yard, beside the sanmon): a man in the player's picture who asks for nothing must not count as "one of
// them is in view" for the 3 s of `setFodderView`. The runner asks this of the turn; the turn's own play does not change.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { SharedTurn } from './turn';

describe('SharedTurn.bidding', () => {
  it('is true for one who asked on this step or the one before and for a holder, false for one who only waits for a place or has stopped asking', () => {
    const t = new SharedTurn({ gap: 0.4, pressing: { max: 6, within: 6 } });
    const at = (i: number) => i * FIXED_DT;
    expect(t.bidding(1, at(1))).toBe(false); // (never asked)
    t.ask(1, at(1), false, 0.5, 0.9); // (the turn names its next on the following step)
    expect(t.bidding(1, at(1))).toBe(true);
    expect(t.ask(1, at(2), false, 0.5, 0.9)).toBe(true); // (let, but he has not begun)
    t.begin(1, at(2), at(2) + 0.9);
    expect(t.bidding(1, at(30))).toBe(true); // (a holder, long after his asking)
    t.ask(2, at(30), false, 0.5, 0.9); // (refused: 1 holds the lane)
    expect(t.bidding(2, at(30))).toBe(true);
    expect(t.bidding(2, at(31))).toBe(true); // (the step after)
    expect(t.bidding(2, at(33))).toBe(false); // (he stopped asking)
    t.mayPress(3, at(33), 4); // (asks for a place near the player, not for a turn)
    expect(t.bidding(3, at(33))).toBe(false);
    t.end(1, at(60));
    expect(t.bidding(1, at(60))).toBe(false);
  });
});
