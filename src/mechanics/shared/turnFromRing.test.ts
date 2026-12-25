// `SharedTurn.ask(…, fromRing)` (the Lead, 25 Dec): a red who waits in an act's ring without a place may ask for a THROW from there. He needs no place for
// it, and it gives him no more right to the turn than his waiting does (`owed` does both; this only the first).
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { SharedTurn } from './turn';

const DT = FIXED_DT, KEEPER = 9, RED = 1, OTHER = 2;
const staged = () => {
  const t = new SharedTurn({ gap: 0.4, pressing: { max: 1, within: 6 } });
  const stage = () => t.stage(KEEPER, new Set([RED, OTHER]), 1);
  stage();
  return { t, stage };
};

describe('SharedTurn.ask fromRing', () => {
  it('a ringed red without a place is refused as ever, for a turn he never gets; asking from the ring he has it in the step after', () => {
    const plain = staged();
    for (let i = 0; i < 120; i++) { plain.stage(); expect(plain.t.ask(RED, i * DT, false, 0.45)).toBe(false); }
    expect(plain.t.ring(RED)).not.toBeNull();

    const ring = staged();
    let at = NaN;
    for (let i = 0; i < 120 && Number.isNaN(at); i++) { ring.stage(); if (ring.t.ask(RED, i * DT, false, 0.45, Infinity, true)) at = i; }
    expect(at).toBe(1); // (asked in step 0, his in step 1: a turn goes to one who asked in the step before)
    expect(ring.t.ring(RED), 'he has still no place').not.toBeNull();
  });

  it('it is no place in the queue: the keeper, who has waited longer, begins first; with `owed` the red would', () => {
    const first = (how: 'fromRing' | 'owed'): number => {
      const { t, stage } = staged();
      // (somebody else's attack is open until 0.5 s; the keeper asks from the start, the red from 0.2 s)
      t.ask(OTHER, 0, true); stage(); t.ask(OTHER, DT, true); t.begin(OTHER, DT, 0.5);
      for (let i = 2; i < 240; i++) {
        const now = i * DT;
        stage();
        if (now >= 0.5 && t.holds(OTHER)) t.end(OTHER, now);
        if (t.ask(KEEPER, now, false, 0.5)) return KEEPER;
        if (now >= 0.2 && t.ask(RED, now, how === 'owed', 0.45, Infinity, how === 'fromRing')) return RED;
      }
      return NaN;
    };
    expect(first('fromRing')).toBe(KEEPER);
    expect(first('owed'), 'the control: an owed answer does go first').toBe(RED);
  });

  it('it is one attack at a time like any other: while his throw is open nobody begins, and the pause follows it', () => {
    const { t, stage } = staged();
    t.ask(RED, 0, false, 0.45, Infinity, true); stage();
    expect(t.ask(RED, DT, false, 0.45, Infinity, true)).toBe(true);
    t.begin(RED, DT, DT + 1.5);
    let other = NaN, ended = NaN;
    for (let i = 2; i < 240 && Number.isNaN(other); i++) {
      const now = i * DT;
      stage();
      if (now >= 1.0 && t.holds(RED)) { t.end(RED, now); ended = now; }
      if (t.ask(KEEPER, now, false, 0.5)) other = now;
    }
    expect(other - ended).toBeGreaterThanOrEqual(0.4 - 1e-6);
    expect(t.stats.clashes).toBe(0);
  });

  it('a held-back red gets nothing by it, nor does anybody while the clocks stand', () => {
    const held = staged();
    held.t.hold(RED, Infinity);
    for (let i = 0; i < 60; i++) { held.stage(); expect(held.t.ask(RED, i * DT, false, 0.45, Infinity, true)).toBe(false); }
    const paused = staged();
    paused.t.pause(0);
    for (let i = 0; i < 60; i++) { paused.stage(); expect(paused.t.ask(RED, i * DT, false, 0.45, Infinity, true)).toBe(false); }
  });
});
