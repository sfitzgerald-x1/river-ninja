// What the clock promises a class: it pauses and never goes back but for a warning he opens, and it counts the attempts so a failed move is followed by a
// wider one. (That a change between two standing reasons does not set it back is the class's row on the level: here both are simply `standing`.)
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { STALL, StallClock } from './stallClock';

const DT = FIXED_DT;
/** Steps a clock through `secs` s; `what(t)` says [due, standing, opened] for the step at t. → the times it fired, with the attempt it counted. */
const run = (c: StallClock, secs: number, what: (t: number) => [boolean, boolean, boolean]): Array<[number, number]> => {
  const fired: Array<[number, number]> = [];
  for (let i = 0; i * DT < secs - 1e-9; i++) {
    const t = i * DT, [due, standing, opened] = what(t);
    if (c.step(DT, due, standing, opened)) fired.push([Math.round((t + DT) * 1000) / 1000, c.attempt]);
  }
  return fired;
};

describe('StallClock: a leader who cannot attack from where he stands moves on', () => {
  it('fires after 2 s of standing where he cannot attack, and again every 2 s, counting the attempts', () => {
    const f = run(new StallClock(), 7, () => [true, true, false]);
    console.log(`[stall] standing 7 s: fired at ${f.map(([t, n]) => `${t} s (attempt ${n})`).join(', ')}`);
    expect(f.map(([, n]) => n)).toEqual([1, 2, 3]);
    expect(f[0][0]).toBeCloseTo(STALL.after, 2);
    expect(f[1][0]).toBeCloseTo(2 * STALL.after, 2);
  });

  it('pauses on a reason that is not about where he stands (the shared turn), and goes on from where it was', () => {
    // 1.5 s standing, 3 s waiting for the turn, then standing again: 0.5 s more are enough... but the outer bound has passed, so it fires at once.
    const turn = (t: number): [boolean, boolean, boolean] => [true, t < 1.5 || t >= 4.5, false];
    const f = run(new StallClock(), 6, turn);
    console.log(`[stall] 1.5 s standing, 3 s of the turn, standing: fired at ${f[0]?.[0]} s`);
    expect(f.length).toBeGreaterThanOrEqual(1);
    expect(f[0][0]).toBeGreaterThan(4.5);
    expect(f[0][0]).toBeLessThanOrEqual(4.5 + 2 * DT + 1e-9);
    // without an outer bound the 1.5 s are kept and 0.5 s more are needed
    const g = run(new StallClock(2, Infinity), 6, turn);
    expect(g[0][0]).toBeCloseTo(5.0, 2);
  });

  it('does not run while no attack is due', () => {
    expect(run(new StallClock(), 10, () => [false, true, false])).toEqual([]);
  });

  it('only a warning he opens sets it back, and the attempts with it', () => {
    const c = new StallClock();
    const f = run(c, 5, (t) => [true, true, Math.abs(t - 4.5) < DT / 2]);
    expect(f.map(([, n]) => n)).toEqual([1, 2]);
    expect(c.attempt).toBe(0);
    expect(c.waited).toBeLessThan(0.6);
  });

  it('the bound it serves: with a move that takes 3 s to bring a warning, two attempts fit inside 9.3 s', () => {
    // attempt 1 at 2 s finds nothing; attempt 2 at 4 s finds the wider place; flight + charge 3 s → a warning at 7 s
    const f = run(new StallClock(), 9.3, () => [true, true, false]);
    expect(f[1][0] + 3).toBeLessThanOrEqual(9.3);
  });
});
