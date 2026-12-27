// `TurnLanes.gap` (the Lead, 25 Dec): the far lane's own pause. Spring's archers took a turn about every 3 s (twenty warnings a minute) on the battle's
// `gap` of 0.4 s, which the blades' lane needs as it is. With this one number the bows can be spaced without slowing a single blade.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { SharedTurn, type TurnSpec } from './turn';

const DT = FIXED_DT, A = 1, B = 2, X = 3, Y = 4;
const spec = (farGap?: number): TurnSpec => ({ gap: 0.4, lanes: { far: [A, B], ...(farGap === undefined ? {} : { gap: farGap }) } });

/** `first` begins as soon as he may (a warning of `warn` s) and ends `open` s later; `second` asks from the step `first` begins. → the s from the first's end
 *  to the second's turn. */
const after = (s: TurnSpec, first: number, second: number, warn: number, open: number): number => {
  const t = new SharedTurn(s);
  let begun = NaN, ended = NaN;
  for (let i = 0; i < 1200; i++) {
    const now = i * DT;
    if (Number.isNaN(begun)) {
      if (t.ask(first, now, false, warn, now + warn + 0.3)) { t.begin(first, now, now + warn + 0.3); begun = now; }
      continue;
    }
    if (Number.isNaN(ended) && now >= begun + open - 1e-9) { t.end(first, now); ended = now; }
    if (t.ask(second, now, false, warn, now + warn + 0.3)) return now - ended;
  }
  return NaN;
};

describe('TurnLanes.gap: the far lane has a pause of its own', () => {
  it('absent, a second bow follows the first after the battle\'s gap, as ever', () => {
    const d = after(spec(), A, B, 1.2, 1.5);
    console.log(`[farGap] no far gap: the next bow's turn ${d.toFixed(3)} s after the first's end`);
    expect(d).toBeGreaterThanOrEqual(0.4 - 1e-9);
    expect(d).toBeLessThanOrEqual(0.4 + 2 * DT + 1e-9);
  });

  it('with 2.5 s, the next bow waits 2.5 s after an arrow that was let go: the same archer or another', () => {
    const other = after(spec(2.5), A, B, 1.2, 1.5), same = after(spec(2.5), A, A, 1.2, 1.5);
    console.log(`[farGap] far gap 2.5: another bow ${other.toFixed(3)} s after, the same one ${same.toFixed(3)} s`);
    for (const d of [other, same]) {
      expect(d).toBeGreaterThanOrEqual(2.5 - 1e-9);
      expect(d).toBeLessThanOrEqual(2.5 + 2 * DT + 1e-9);
    }
  });

  it('a draw called off before its warning ran has hit nobody: the battle\'s gap follows it, not the far one', () => {
    const d = after(spec(2.5), A, B, 1.2, 0.5);
    console.log(`[farGap] far gap 2.5, draw called off at 0.5 s of 1.2: the next bow ${d.toFixed(3)} s after`);
    expect(d).toBeLessThanOrEqual(0.4 + 2 * DT + 1e-9);
  });

  it('the blades\' pause is the battle\'s gap whatever the far one is', () => {
    const plain = after(spec(), X, Y, 0.5, 0.7), spaced = after(spec(2.5), X, Y, 0.5, 0.7);
    console.log(`[farGap] blades: ${plain.toFixed(3)} s without, ${spaced.toFixed(3)} s with a far gap of 2.5`);
    expect(spaced).toBe(plain);
    // (with two lanes a blade's hit also keeps `sep` = 1 s from the last blade's: a 0.5 s warning may open 0.5 s after it, which is over the 0.4 s gap)
    expect(plain).toBeLessThanOrEqual(0.5 + 2 * DT + 1e-9);
  });

  it('one lane: a battle without lanes has no far gap to read', () => {
    const d = after({ gap: 0.4 }, A, B, 1.2, 1.5);
    expect(d).toBeLessThanOrEqual(0.4 + 2 * DT + 1e-9);
  });
  it('setLaneGap: a part of the battle has its own pause, and null gives the battle\'s own back (autumn: 2 s where the garden has 3)', () => {
    /** the s from the first bow's end to the second's turn, on a turn that already stands */
    const next = (t: SharedTurn, from: number): { d: number; at: number } => {
      let begun = NaN, ended = NaN;
      for (let i = 0; i < 1200; i++) {
        const now = from + i * DT;
        if (Number.isNaN(begun)) {
          if (t.ask(A, now, false, 1.2, now + 1.5)) { t.begin(A, now, now + 1.5); begun = now; }
          continue;
        }
        if (Number.isNaN(ended) && now >= begun + 1.5 - 1e-9) { t.end(A, now); ended = now; }
        if (!Number.isNaN(ended) && t.ask(B, now, false, 1.2, now + 1.5)) { t.begin(B, now, now + 1.5); t.end(B, now + DT); return { d: now - ended, at: now + 10 }; }
      }
      return { d: NaN, at: from };
    };
    const t = new SharedTurn(spec(3));
    const own = next(t, 0);
    t.setLaneGap(2);
    const act = next(t, own.at);
    t.setLaneGap(null);
    const back = next(t, act.at);
    console.log(`[farGap] the battle's own 3 s: ${own.d.toFixed(3)} s; setLaneGap(2): ${act.d.toFixed(3)} s; setLaneGap(null): ${back.d.toFixed(3)} s`);
    for (const [d, want] of [[own.d, 3], [act.d, 2], [back.d, 3]] as const) {
      expect(d).toBeGreaterThanOrEqual(want - 1e-9);
      expect(d).toBeLessThanOrEqual(want + 2 * DT + 1e-9);
    }
    // (one lane: nothing to set, nothing changes)
    const plain = new SharedTurn({ gap: 0.4 });
    expect(() => plain.setLaneGap(2)).not.toThrow();
  });
});
