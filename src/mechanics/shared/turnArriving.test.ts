// `SharedTurn.ask(…, arriving)` (the Lead, 25 Dec): spring's reds were cut down within three seconds of reaching the player. Of 3,835 bids in those
// seconds 57 % were refused because the red stood outside the player's picture: fodder outside it waits until ALL fodder of its lane has been out of
// his view for 3 s, and with a bandit in front of him that never comes. So a member's FIRST attack as he comes in need not wait: it takes the long
// warning (0.8 s) at once. Everything else stands: his place, one warning at a time, the pause, the second between hits, and no place in the queue.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { SharedTurn, TURN } from './turn';

const DT = FIXED_DT, FRONT = 1, BEHIND = 2, VET = 3, OTHER = 4, KEEPER = 9;
const LONG = TURN.behindWarningSec, SHORT = 0.42;
/** A bandit in front of the player, in his picture all the time; a red behind him, out of it. */
const view = (t: SharedTurn, now: number): void => t.setFodderView(new Set([BEHIND]), new Set([FRONT]), now);
/** → the step at which the one behind may begin, asking every step with this warning; NaN: never in `secs`. */
const beginsAt = (arriving: boolean, warning: number, secs = 6, t = new SharedTurn({ gap: 0.4 })): number => {
  for (let i = 0; i * DT < secs; i++) {
    const now = i * DT;
    view(t, now);
    if (t.ask(BEHIND, now, false, warning, Infinity, false, arriving)) return now;
  }
  return NaN;
};

describe('SharedTurn.ask arriving', () => {
  it('behind him with one of the crowd in his view, a red never begins: neither with the short warning nor with the long', () => {
    expect(beginsAt(false, SHORT)).toBeNaN();
    expect(beginsAt(false, LONG)).toBeNaN();
  });

  it('arriving, his first attack begins at once with the long warning, and never with the short one', () => {
    const at = beginsAt(true, LONG);
    console.log(`[arriving] behind him, a bandit in view: plain never in 6 s; arriving with ${LONG} s of warning at ${at.toFixed(3)} s`);
    expect(at).toBeLessThanOrEqual(2 * DT + 1e-9); // (asked in step 0, his in step 1)
    expect(beginsAt(true, SHORT)).toBeNaN();
  });

  it('the class reads the warning it needs: the long one for an arrival, none yet for anybody else behind him', () => {
    const t = new SharedTurn({ gap: 0.4 });
    view(t, 0);
    expect(t.behindWarning(BEHIND, 0)).toBeNull();
    expect(t.behindWarning(BEHIND, 0, true)).toBe(LONG);
    expect(t.behindWarning(FRONT, 0, true), 'in his picture nobody needs it').toBeNull();
  });

  it('once a member: after his first attack he is under the old rule again, though he goes on saying "arriving"', () => {
    const t = new SharedTurn({ gap: 0.4 });
    const at = beginsAt(true, LONG, 6, t);
    t.begin(BEHIND, at, at + 1.0);
    t.end(BEHIND, at + 1.0);
    expect(t.behindWarning(BEHIND, at + 1.0, true)).toBeNull();
    let again = NaN;
    for (let i = Math.round((at + 1.0) / DT) + 1; i * DT < at + 6 && Number.isNaN(again); i++) {
      const now = i * DT;
      view(t, now);
      if (t.ask(BEHIND, now, false, LONG, Infinity, false, true)) again = now;
    }
    expect(again).toBeNaN();
  });

  it('in his picture it changes nothing: the short warning, the same step', () => {
    const at = (arriving: boolean): number => {
      const t = new SharedTurn({ gap: 0.4 });
      for (let i = 0; i < 60; i++) {
        view(t, i * DT);
        if (t.ask(FRONT, i * DT, false, SHORT, Infinity, false, arriving)) return i;
      }
      return NaN;
    };
    expect(at(true)).toBe(at(false));
    expect(at(false)).toBe(1);
  });

  it('it is no place in the queue: one who has waited longer begins first, as without it', () => {
    const first = (arriving: boolean): number => {
      const t = new SharedTurn({ gap: 0.4 });
      // (somebody's attack is open until 0.5 s; the veteran, in view, asks from the start; the one behind from 0.2 s)
      t.setFodderView(new Set([BEHIND]), new Set([FRONT, VET]), 0);
      t.ask(OTHER, 0, true); t.ask(OTHER, DT, true); t.begin(OTHER, DT, 0.5);
      for (let i = 2; i < 240; i++) {
        const now = i * DT;
        t.setFodderView(new Set([BEHIND]), new Set([FRONT, VET]), now);
        if (now >= 0.5 && t.holds(OTHER)) t.end(OTHER, now);
        if (t.ask(VET, now, false, 0.5)) return VET;
        if (now >= 0.2 && t.ask(BEHIND, now, false, LONG, Infinity, false, arriving)) return BEHIND;
      }
      return NaN;
    };
    expect(first(true)).toBe(VET);
    expect(first(false)).toBe(VET);
  });

  it('it is no place either: a ringed red without one is refused as ever', () => {
    const t = new SharedTurn({ gap: 0.4, pressing: { max: 1, within: 6 } });
    const stage = () => t.stage(KEEPER, new Set([BEHIND, OTHER]), 1);
    stage();
    for (let i = 0; i < 120; i++) { stage(); view(t, i * DT); expect(t.ask(BEHIND, i * DT, false, LONG, Infinity, false, true)).toBe(false); }
  });

  it('two arrive behind him together: the second\'s first attack begins no sooner than 4 s after the first\'s', () => {
    const SECOND = 5;
    const t = new SharedTurn({ gap: 0.4 });
    const both = (now: number): void => t.setFodderView(new Set([BEHIND, SECOND]), new Set([FRONT]), now);
    let first = NaN, second = NaN, firstEnd = NaN;
    for (let i = 0; i * DT < 12 && Number.isNaN(second); i++) {
      const now = i * DT;
      both(now);
      if (!Number.isNaN(first) && Number.isNaN(firstEnd) && now >= first + 1.0) { t.end(BEHIND, now); firstEnd = now; }
      if (Number.isNaN(first)) { if (t.ask(BEHIND, now, false, LONG, Infinity, false, true)) { t.begin(BEHIND, now, now + 1.0); first = now; } }
      if (t.ask(SECOND, now, false, LONG, Infinity, false, true)) second = now;
    }
    console.log(`[arriving] two behind him: the first begins at ${first.toFixed(3)} s, the second at ${second.toFixed(3)} s`);
    expect(second - first).toBeGreaterThanOrEqual(TURN.arrivalEverySec - 1e-6);
    expect(second - first).toBeLessThanOrEqual(TURN.arrivalEverySec + 3 * DT + 1e-6);
  });

  it('that spacing is for attacks from outside his picture only: one who arrives in it begins as ever', () => {
    const t = new SharedTurn({ gap: 0.4 });
    const at = beginsAt(true, LONG, 6, t);
    t.begin(BEHIND, at, at + 1.0);
    t.end(BEHIND, at + 1.0);
    let front = NaN;
    for (let i = Math.round((at + 1.0) / DT) + 1; i * DT < at + 6 && Number.isNaN(front); i++) {
      const now = i * DT;
      view(t, now);
      if (t.ask(FRONT, now, false, SHORT, Infinity, false, true)) front = now;
    }
    expect(front - (at + 1.0)).toBeLessThanOrEqual(0.4 + 3 * DT + 1e-6); // (the lane's pause, nothing more)
  });

  it('should his id come back after he was dropped, it arrives anew', () => {
    const t = new SharedTurn({ gap: 0.4 });
    const at = beginsAt(true, LONG, 6, t);
    t.begin(BEHIND, at, at + 1.0);
    t.drop(BEHIND, at + 0.3);
    view(t, at + 0.4);
    expect(t.behindWarning(BEHIND, at + 0.4, true), 'not yet: the last such attack began less than 4 s ago').toBeNull();
    view(t, at + TURN.arrivalEverySec);
    expect(t.behindWarning(BEHIND, at + TURN.arrivalEverySec, true)).toBe(LONG);
  });
});
