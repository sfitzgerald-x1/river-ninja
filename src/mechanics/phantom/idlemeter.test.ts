// The forest bench's no-idle meter: progress counts, time in a state does not; only a hit on a member of the measured group
// is an exchange. Sol's two false passes (the landing review, round 2) are pinned as NEGATIVE cases: the meter must report
// them as idle beyond the 3 s bound (so the bench's assertion fails on them).
import { describe, expect, it } from 'vitest';
import { IdleMeter, type IdleMember } from './idlemeter';

const DT = 1 / 60;
const member = (seq: string, seqT: number, id = 1): IdleMember => ({ id, groupId: 301, seq, seqT, sees: true });

/** Runs `s` seconds of frames; `at(t)` gives the members, `hits(t)` the hit targets of that frame. */
function run(s: number, at: (t: number) => IdleMember[], hits: (i: number) => number[] = () => [], grounded = true): IdleMeter {
  const m = new IdleMeter();
  for (let i = 0; i <= Math.round(s / DT); i++) m.frame(i * DT, at(i * DT), grounded, hits(i));
  return m;
}

describe('the forest bench idle meter', () => {
  it('a member PROGRESSING through its sequence (timer advancing, phases changing) is never idle', () => {
    const phases = ['vanish', 'gone', 'tell', 'leap', 'recover'];
    const m = run(10, (t) => {
      const k = t % 5;
      return [member(phases[Math.min(4, Math.floor(k))], k - Math.floor(k))];
    });
    expect(m.max).toBeLessThan(0.05);
  });

  it('NEGATIVE (Sol, round 2, 1): a recovery FROZEN 6 s (timer held at 0), in sight, player standing, no hits → idle > 3 s (the bound fails)', () => {
    const m = run(6, () => [member('recover', 0)]);
    expect(m.max).toBeGreaterThan(5.9);
    expect(m.max).toBeGreaterThan(3); // (the bench's assert would FAIL on this — as it must)
  });

  it('NEGATIVE (Sol, round 2, 2): hits every 2 s on a NON-member phantom do not reset the pursuing group → idle > 3 s', () => {
    const m = run(15, () => [member('none', 0)], (i) => (i % 120 === 0 ? [999] : []));
    expect(m.max).toBeGreaterThan(14);
  });

  it('a hit on a member of the measured group every 2 s IS the exchange going on: idle stays ≤ 2 s', () => {
    const m = run(15, () => [member('none', 0)], (i) => (i % 120 === 0 ? [1] : []));
    expect(m.max).toBeLessThanOrEqual(2.0 + 1e-6);
  });

  it('a player out of their sight, or not standing (hanging / clinging: the stated hiding place), is not idle time', () => {
    const unseen = run(8, () => [{ ...member('none', 0), sees: false }]);
    expect(unseen.max).toBe(0);
    const hanging = run(8, () => [member('none', 0)], () => [], false);
    expect(hanging.max).toBe(0);
  });
});
