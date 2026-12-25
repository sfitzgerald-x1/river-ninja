// `setLaneSep` (the Lead, 25 Dec): the lanes' second for a PART of a battle. The garden is one battle with four acts, so `TurnLanes.sep` would be every season's.
// Summer's ordinary player (v6, twenty fights): 27 pairs of two different attackers' hits within 2 s, 7 of them at the turn's 1.0 s exactly; the good one has 7.
// With this the runner can widen that second in one act, and no battle that never calls it moves.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { SharedTurn, TURN, type TurnSpec } from './turn';

const DT = FIXED_DT, BOW = 1, BLADE = 3;
const two = (sep?: number): TurnSpec => ({ gap: 0.4, lanes: { far: [BOW], ...(sep === undefined ? {} : { sep }) } });

/** A bow begins at 0 with a 1.2 s warning and one hit (at 1.2 s); a blade asks every step from then with a 0.5 s warning and one hit. → the s between the
 *  two hits when the blade is let begin first after the arrow. `set`: what the runner sets at step 0 (undefined: it never calls). */
const between = (spec: TurnSpec, set?: number | null): number => {
  const t = new SharedTurn(spec);
  if (set !== undefined) t.setLaneSep(set);
  let arrow = NaN;
  for (let i = 0; i < 1200; i++) {
    const now = i * DT;
    if (Number.isNaN(arrow)) {
      if (!t.ask(BOW, now, false, 1.2, 1.2)) continue;
      t.begin(BOW, now, now + 1.2);
      arrow = now + 1.2;
      continue;
    }
    if (now >= arrow - 1e-9) t.end(BOW, now);
    // (the blade's hit must not come BEFORE the arrow either: he only asks once his own hit would land after it)
    if (now + 0.5 < arrow - 1e-9) continue;
    if (t.ask(BLADE, now, false, 0.5, 0.5)) return now + 0.5 - arrow;
  }
  return NaN;
};

describe('setLaneSep: the lanes\' second for one act of a battle', () => {
  it('never called: a blade\'s hit follows an arrow\'s after the battle\'s own second, as ever', () => {
    const d = between(two());
    console.log(`[laneSep] never set: blade ${d.toFixed(3)} s after the arrow (TURN.laneSepSec ${TURN.laneSepSec})`);
    expect(d).toBeGreaterThanOrEqual(TURN.laneSepSec - 1e-6);
    expect(d).toBeLessThanOrEqual(TURN.laneSepSec + 2 * DT + 1e-9);
  });

  it('set to 2 s: the blade\'s hit comes 2 s after the arrow\'s, not 1', () => {
    const d = between(two(), 2);
    console.log(`[laneSep] set 2.0: blade ${d.toFixed(3)} s after the arrow`);
    expect(d).toBeGreaterThanOrEqual(2 - 1e-6);
    expect(d).toBeLessThanOrEqual(2 + 2 * DT + 1e-9);
  });

  it('null gives the battle\'s own back: its `lanes.sep` if it has one, else TURN.laneSepSec', () => {
    const t = new SharedTurn(two(1.5));
    expect(t.laneSep).toBe(1.5);
    t.setLaneSep(2);
    expect(t.laneSep).toBe(2);
    t.setLaneSep(null);
    expect(t.laneSep).toBe(1.5);
    const plain = new SharedTurn(two());
    plain.setLaneSep(2);
    plain.setLaneSep(null);
    expect(plain.laneSep).toBe(TURN.laneSepSec);
    expect(between(two(1.5), null)).toBe(between(two(1.5)));
  });

  it('a battle that never calls it is the same turn, step for step, as before the method existed', () => {
    // (the same asks against two turns; one is told its own number, which changes nothing)
    const a = new SharedTurn(two()), b = new SharedTurn(two());
    b.setLaneSep(TURN.laneSepSec);
    const log: string[] = [], lot: string[] = [];
    for (const [t, out] of [[a, log], [b, lot]] as const) {
      let held = -1;
      for (let i = 0; i < 900; i++) {
        const now = i * DT;
        if (held >= 0 && now >= held - 1e-9) { t.end(BOW, now); t.end(BLADE, now); held = -1; }
        for (const [id, warn] of [[BOW, 1.2], [BLADE, 0.5]] as const) {
          if (t.holds(id) || !t.ask(id, now, false, warn, warn)) continue;
          t.begin(id, now, now + warn);
          out.push(`${i}:${id}`);
          held = Math.max(held, now + warn + 0.2);
        }
      }
    }
    expect(log.length).toBeGreaterThan(10);
    expect(lot).toEqual(log);
  });

  it('one lane: nothing to set, and nothing changes', () => {
    // (a turn goes to whoever has asked two steps running: the first yes comes at the same step with and without the call)
    const first = (set: boolean): number => {
      const t = new SharedTurn({ gap: 0.4 });
      if (set) t.setLaneSep(2);
      expect(t.laneSep).toBeNull();
      for (let i = 0; i < 60; i++) if (t.ask(BLADE, i * DT, false, 0.5, 0.5)) return i;
      return -1;
    };
    expect(first(true)).toBeGreaterThanOrEqual(0);
    expect(first(true)).toBe(first(false));
  });
});
