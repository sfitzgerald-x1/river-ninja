import { describe, expect, it } from 'vitest';
import { BOOT, fillTarget } from './bootProgress';

describe('boot progress', () => {
  it('fills in order, never backwards, and stops short of full until the spawn', () => {
    const steps = [BOOT.level, BOOT.scene, BOOT.models, BOOT.warm];
    let last = 0.16; // game.html's pre-module creep
    for (const s of steps) {
      expect(s.to).toBeGreaterThan(last);
      expect(s.ms).toBeGreaterThan(0);
      last = s.to;
    }
    expect(last).toBeLessThan(1);
  });

  it('only moves forward: a late earlier write (the pre-module creep after the level step) leaves it alone', () => {
    expect(fillTarget(Number.NaN, 0.16)).toBe(0.16); // nothing set yet
    expect(fillTarget(Number.NaN, BOOT.level.to)).toBe(BOOT.level.to); // the module first
    expect(fillTarget(BOOT.level.to, 0.16)).toBeNull(); // then the page's creep lands late: ignored
    expect(fillTarget(0.16, BOOT.level.to)).toBe(BOOT.level.to);
    expect(fillTarget(BOOT.warm.to, 1)).toBe(1); // the spawn completes it
    expect(fillTarget(1, 1)).toBeNull();
  });
});
