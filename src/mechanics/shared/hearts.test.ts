import { describe, expect, it } from 'vitest';
import { maxPipsForKills, nextHeartAt } from './hearts';
import { PLAYER } from './tuning';

describe('kill-earned heart pips (the user: start 4, +1 at 10 / 25 / 60 kills, 7 at most)', () => {
  it('the tuning: 4 to 7, one ascending threshold per extra pip', () => {
    const h = PLAYER.hearts;
    expect([h.start, h.max, [...h.kills]]).toEqual([4, 7, [10, 25, 60]]);
    expect(h.kills.length).toBe(h.max - h.start);
    for (let i = 1; i < h.kills.length; i++) expect(h.kills[i]).toBeGreaterThan(h.kills[i - 1]);
  });
  it('pips by kills: 4 below 10, 5 from 10, 6 from 25, 7 from 60 and never more', () => {
    expect([0, 9, 10, 24, 25, 59, 60, 67, 500].map(maxPipsForKills)).toEqual([4, 4, 5, 5, 6, 6, 7, 7, 7]);
  });
  it('the next pip: 10, then 25, then 60, then none', () => {
    expect([0, 9, 10, 24, 25, 59, 60, 90].map(nextHeartAt)).toEqual([10, 10, 25, 25, 60, 60, null, null]);
  });
});
