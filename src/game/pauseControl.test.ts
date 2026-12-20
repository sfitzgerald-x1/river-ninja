import { describe, expect, it } from 'vitest';
import { LOCK_SETTLE_MS, PauseControl } from './pauseControl';

/** A fake page: a mouse lock the test flips, a clock, and the lifecycle guard. */
function rig() {
  const s = { locked: true, t: 1000, allowed: true, exits: 0 };
  const pc = new PauseControl({
    allowed: () => s.allowed,
    locked: () => s.locked,
    exitLock: () => {
      s.exits++;
      s.locked = false;
      pc.lockChanged(); // the browser fires pointerlockchange
    },
    now: () => s.t,
  });
  /** The browser released / regained the lock (Esc, alt-tab, a click into the view). */
  const lock = (v: boolean) => {
    s.locked = v;
    pc.lockChanged();
  };
  return { s, pc, lock };
}

describe('PauseControl: one decision for keys and the mouse lock', () => {
  it('Esc with the mouse captured opens the menu once; its own late keydown does not close it', () => {
    const { s, pc, lock } = rig();
    lock(false); // the browser spends Esc on the lock
    expect(pc.paused).toBe(true);
    s.t += 16;
    pc.key(); // Esc's keydown arrives after the release
    expect(pc.paused).toBe(true);
    s.t += 50;
    pc.key(); // a key repeat
    expect(pc.paused).toBe(true);
  });

  it('after the settle window, Esc / Tab / P resumes', () => {
    const { s, pc, lock } = rig();
    lock(false);
    s.t += LOCK_SETTLE_MS + 1;
    pc.key();
    expect(pc.paused).toBe(false);
  });

  it('P queued to resume and the lock returning first: resumes once, never re-pauses', () => {
    const { s, pc, lock } = rig();
    lock(false);
    s.t += LOCK_SETTLE_MS + 1;
    lock(true); // clicked back in before the fixed step read the queued P
    expect(pc.paused).toBe(false);
    pc.key(); // the queued P
    expect(pc.paused).toBe(false);
  });

  it('P queued to resume and the step running first: resumes, and the later lock is a no-op', () => {
    const { s, pc, lock } = rig();
    lock(false);
    s.t += LOCK_SETTLE_MS + 1;
    pc.key();
    expect(pc.paused).toBe(false);
    lock(true);
    expect(pc.paused).toBe(false);
  });

  it('Tab / P with the mouse captured opens the menu AND frees the mouse, without counting that release', () => {
    const { s, pc } = rig();
    pc.key();
    expect(pc.paused).toBe(true);
    expect(s.exits).toBe(1);
    expect(s.locked).toBe(false);
    s.t += 16;
    pc.key(); // the next press closes the menu: the release didn't arm the settle window
    expect(pc.paused).toBe(false);
  });

  it("a deliberate release (the debug picker) does not pause", () => {
    const { pc, lock } = rig();
    pc.ownUnlock();
    lock(false);
    expect(pc.paused).toBe(false);
    lock(true);
    lock(false); // a later, real Esc still pauses
    expect(pc.paused).toBe(true);
  });

  it('neither path pauses while the lifecycle guard is closed (boot, end, fall, respawn swipe)', () => {
    const { s, pc, lock } = rig();
    s.allowed = false;
    lock(false);
    expect(pc.paused).toBe(false);
    pc.key();
    expect(pc.paused).toBe(false);
  });
});
