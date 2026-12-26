// THE MARK FOR A WARNING OPENED FROM OUTSIDE HIS PICTURE (the captain, 26 December; the Enemies coder's print of a red behind the drill yard's racks: his star's
// long warning opened with him inside the frame but hidden by a merlon, and the HUD drew no mark at all). The turn knows who began under the "behind" exception:
// the runner told it on that step who is outside the picture. A class's view asks `beganUnseen` while its warning shows and sets `CharacterView.signHidden`.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { SharedTurn, TURN } from './turn';

const W = 6, SEEN = 1, HIDDEN = 2;
const make = (): SharedTurn => new SharedTurn({ gap: 0.4, pressing: { max: 4, within: W } });
/** He asks every step with this warning until he is let begin; the step he began on, or null. `view` tells the turn who is in the picture, every step. */
const until = (t: SharedTurn, id: number, from: number, secs: number, warning: number, view: ((now: number) => void) | null): number | null => {
  for (let i = 1; i * FIXED_DT <= secs; i++) {
    const now = from + i * FIXED_DT;
    view?.(now);
    if (!t.mayPress(id, now, 3) || !t.ask(id, now, false, warning, warning + 0.3)) continue;
    t.begin(id, now, now + warning + 0.3);
    return now;
  }
  return null;
};

describe('who began from outside his picture', () => {
  it('one in the picture begins: not unseen; nobody holds a turn: not unseen', () => {
    const t = make(), view = (now: number): void => t.setFodderView(new Set([HIDDEN]), new Set([SEEN]), now);
    expect(t.beganUnseen(SEEN)).toBe(false);
    const at = until(t, SEEN, 0, 2, 0.45, view);
    expect(at).not.toBeNull();
    expect(t.beganUnseen(SEEN)).toBe(false);
    expect(t.beganUnseen(HIDDEN)).toBe(false);
  });

  it('one outside it begins after the wait, with the long warning: unseen from that step until he gives the turn back, even if he comes into view meanwhile', () => {
    const t = make(), allOut = (now: number): void => t.setFodderView(new Set([SEEN, HIDDEN]), new Set(), now);
    // (with the short warning he is never let begin from out there)
    expect(until(t, HIDDEN, 0, TURN.behindGraceSec + 1, 0.45, allOut)).toBeNull();
    expect(t.beganUnseen(HIDDEN)).toBe(false);
    const at = until(t, HIDDEN, TURN.behindGraceSec + 1, 2, TURN.behindWarningSec, allOut);
    expect(at).not.toBeNull();
    expect(t.beganUnseen(HIDDEN)).toBe(true);
    expect(t.beganUnseen(SEEN)).toBe(false);
    // (the player turns to him while the warning runs: it was opened unseen all the same, and the mark stays with it)
    t.setFodderView(new Set(), new Set([SEEN, HIDDEN]), at! + 0.2);
    expect(t.beganUnseen(HIDDEN)).toBe(true);
    t.end(HIDDEN, at! + TURN.behindWarningSec + 0.3);
    expect(t.beganUnseen(HIDDEN)).toBe(false);
    console.log(`[began unseen] waited ${TURN.behindGraceSec} s out of view, began at ${at!.toFixed(3)} s with ${TURN.behindWarningSec} s: unseen true until the turn was given back`);
  });

  it('the same holder beginning again to stretch his attack keeps what was settled when the turn became his (an archer leaving a hold)', () => {
    const t = make(), allOut = (now: number): void => t.setFodderView(new Set([HIDDEN]), new Set(), now);
    const at = until(t, HIDDEN, 0, TURN.behindGraceSec + 3, TURN.behindWarningSec, allOut);
    expect(at).not.toBeNull();
    // (he is in the picture by now, and begins again for the same attack: opened unseen it stays)
    t.setFodderView(new Set(), new Set([HIDDEN]), at! + 0.3);
    t.begin(HIDDEN, at! + 0.3, at! + 2);
    expect(t.beganUnseen(HIDDEN)).toBe(true);
    t.end(HIDDEN, at! + 2);
    // (and the other way round: begun in view, stretched while out of it: never unseen)
    const u = make(), inView = (now: number): void => u.setFodderView(new Set(), new Set([SEEN]), now);
    const bt = until(u, SEEN, 0, 2, 0.45, inView);
    expect(bt).not.toBeNull();
    u.setFodderView(new Set([SEEN]), new Set(), bt! + 0.1);
    u.begin(SEEN, bt! + 0.1, bt! + 2);
    expect(u.beganUnseen(SEEN)).toBe(false);
  });

  it('a pause takes the turn away and the answer with it; a battle whose runner never names the picture never says unseen', () => {
    const t = make(), allOut = (now: number): void => t.setFodderView(new Set([HIDDEN]), new Set(), now);
    const at = until(t, HIDDEN, 0, TURN.behindGraceSec + 3, TURN.behindWarningSec, allOut);
    expect(at).not.toBeNull();
    expect(t.beganUnseen(HIDDEN)).toBe(true);
    t.pause(at! + 0.1);
    expect(t.beganUnseen(HIDDEN)).toBe(false);
    const plain = make();
    expect(until(plain, SEEN, 0, 2, 0.45, null)).not.toBeNull();
    expect(plain.beganUnseen(SEEN)).toBe(false);
  });
});
