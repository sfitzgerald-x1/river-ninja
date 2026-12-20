import { describe, expect, it } from 'vitest';
import { BOOT } from './bootProgress';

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
});
