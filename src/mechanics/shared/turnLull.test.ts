// TEMPO: `TurnSpec.lull` (docs/mechanics/tempo.md, the Lead, 24 Dec). The fight calls the one who has rested longest once nobody's warning has been open for
// `lull` s. These rows know no class: three members who say they rest, and what the turn answers.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { SharedTurn, TURN } from './turn';

const DT = FIXED_DT;
/** Steps a turn for `secs`: every step each of `who` says he rests (since `since[id]`), and `each` may act on what the turn answers. */
function run(t: SharedTurn, from: number, secs: number, since: Record<number, number>, each?: (now: number, called: number | null) => void): { calls: [number, number][]; end: number } {
  const calls: [number, number][] = [];
  let last: number | null = null, now = from;
  for (let i = 0; i < Math.round(secs / DT); i++) {
    now = from + i * DT;
    let called: number | null = null;
    for (const id of Object.keys(since).map(Number)) {
      t.rests(id, now, since[id]);
      if (t.called(id, now)) called = id;
    }
    if (called !== null && called !== last) calls.push([called, +now.toFixed(3)]);
    last = called;
    each?.(now, called);
  }
  return { calls, end: now + DT };
}

describe('SharedTurn.lull', () => {
  it('without `lull` nobody is ever called, and saying that one rests changes no answer of the turn', () => {
    const fight = (rest: boolean) => {
      const t = new SharedTurn({ gap: 0.4 }), got: string[] = [];
      for (let i = 0; i < 600; i++) {
        const now = i * DT;
        if (rest) { t.rests(3, now, 0); expect(t.called(3, now)).toBe(false); }
        for (const id of [1, 2]) if (t.ask(id, now, false, 0.5)) { t.begin(id, now, now + 1); got.push(`${id}@${now.toFixed(3)}`); }
        for (const id of [1, 2]) if (t.holds(id) && got.length && now - Number(got[got.length - 1].split('@')[1]) >= 0.8) t.end(id, now);
      }
      return got.join(' ');
    };
    expect(fight(true)).toBe(fight(false));
    expect(fight(false).split(' ').length).toBeGreaterThan(5);
  });

  it('nobody is called before `lull` s; then the one who has rested longest, and nobody else', () => {
    const t = new SharedTurn({ gap: 0.4, lull: 1.0 });
    const { calls } = run(t, 0, 1.2, { 1: 0.5, 2: 0, 3: 0.2 });
    expect(calls.length).toBe(1);
    expect(calls[0][0]).toBe(2);
    expect(calls[0][1]).toBeGreaterThanOrEqual(1.0 - 1e-6);
    expect(calls[0][1]).toBeLessThanOrEqual(1.0 + 2 * DT + 1e-6);
  });

  it('one who is called and begins ends the call; the next call comes `lull` s after his attack is over, and goes to another', () => {
    const t = new SharedTurn({ gap: 0.4, lull: 1.0 });
    const since: Record<number, number> = { 1: 0, 2: 0.1, 3: 0.2 };
    let over = NaN, began = NaN, wants = false;
    const { calls } = run(t, 0, 4, since, (now, called) => {
      // (as a class does it: the call ends his rest, and from then on he asks in every step until he may begin)
      if (called === 1 && Number.isNaN(began)) { wants = true; delete since[1]; }
      if (wants && t.ask(1, now, false, 0.5)) { t.begin(1, now, now + 1); began = now; wants = false; }
      if (t.holds(1) && now - began >= 0.9) { t.end(1, now); over = now; since[1] = now; }
      if (t.holds(1)) for (const id of [2, 3]) expect(t.called(id, now), 'nobody is called while a warning is open').toBe(false);
    });
    expect(calls[0][0]).toBe(1);
    expect(began - calls[0][1], 'he begins within two steps of the call').toBeLessThanOrEqual(2 * DT + 1e-6);
    expect(Number.isNaN(over)).toBe(false);
    const second = calls.find(([id, at]) => at > over);
    expect(second?.[0]).toBe(2);
    expect(second![1] - over).toBeGreaterThanOrEqual(1.0 - 1e-6);
    expect(second![1] - over).toBeLessThanOrEqual(1.0 + 2 * DT + 1e-6);
  });

  it('one who is called and does not begin loses the call after TURN.callFor, and each of three is called before the first again', () => {
    const t = new SharedTurn({ gap: 0.4, lull: 1.0 });
    const { calls } = run(t, 0, 1.0 + 4 * (TURN.callFor + 3 * DT), { 1: 0, 2: 0.1, 3: 0.2 });
    expect(calls.slice(0, 4).map(([id]) => id)).toEqual([1, 2, 3, 1]);
    expect(calls[1][1] - calls[0][1]).toBeGreaterThanOrEqual(TURN.callFor - 1e-6);
    expect(calls[1][1] - calls[0][1]).toBeLessThanOrEqual(TURN.callFor + 3 * DT + 1e-6);
  });

  it('no call while the clocks stand, while one is held back, or while somebody who asked may begin', () => {
    const paused = new SharedTurn({ gap: 0.4, lull: 1.0 });
    paused.pause(0);
    expect(run(paused, 0, 3, { 1: 0 }).calls).toEqual([]);

    const held = new SharedTurn({ gap: 0.4, lull: 1.0 });
    held.hold(1, Infinity);
    expect(run(held, 0, 3, { 1: 0, 2: 0.5 }).calls.map(([id]) => id).includes(1)).toBe(false);
    expect(run(new SharedTurn({ gap: 0.4, lull: 1.0 }), 0, 3, { 1: 0, 2: 0.5 }).calls[0][0]).toBe(1);

    const asked = new SharedTurn({ gap: 0.4, lull: 1.0 });
    let begun = false;
    const { calls } = run(asked, 0, 1.5, { 1: 0 }, (now) => {
      // (9 asks from 0.9 s on and may begin in the step after: the turn is his, and nobody is called over him)
      if (!begun && now >= 0.9 && asked.ask(9, now, false, 0.5)) { asked.begin(9, now, now + 1); begun = true; }
    });
    expect(begun).toBe(true);
    expect(calls).toEqual([]);
  });

  it('of those who rest, one in his picture is called before a fodder outside it', () => {
    const t = new SharedTurn({ gap: 0.4, lull: 1.0 });
    t.setFodderView(new Set([1]), new Set([2]), 0); // (1 has rested longer, and is outside his picture)
    const { calls } = run(t, 0, 1.2, { 1: 0, 2: 0.1 });
    expect(calls[0][0]).toBe(2);
    const plain = new SharedTurn({ gap: 0.4, lull: 1.0 });
    expect(run(plain, 0, 1.2, { 1: 0, 2: 0.1 }).calls[0][0], 'the control: with both in his picture it is the longer rest').toBe(1);
  });

  it('a `gap` longer than `lull` does not make the fight wait longer than `lull`', () => {
    const at = (lull?: number) => {
      const t = new SharedTurn({ gap: 2, ...(lull === undefined ? {} : { lull }) });
      t.ask(1, 0, false, 0.5); t.ask(1, DT, false, 0.5); t.begin(1, DT, 1); t.end(1, 0.5);
      for (let i = 0; i < 300; i++) { const now = 0.5 + i * DT; if (t.ask(2, now, false, 0.5)) return +(now - 0.5).toFixed(3); }
      return NaN;
    };
    expect(at()).toBeGreaterThanOrEqual(2 - 1e-6);
    expect(at(1.0)).toBeGreaterThanOrEqual(1.0 - 1e-6);
    expect(at(1.0)).toBeLessThanOrEqual(1.0 + 3 * DT + 1e-6);
  });
  it('the dial does not shorten the bows\' own pause: with lanes.gap 2.5 and lull 1.0 the next bow still waits 2.5 s after an arrow; without lanes.gap it is the dial\'s second at the most', () => {
    const wait = (farGap?: number): number => {
      const t = new SharedTurn({ gap: 2.0, lull: 1.0, lanes: { far: [1, 2], ...(farGap === undefined ? {} : { gap: farGap }) } });
      let begun = NaN, ended = NaN;
      for (let i = 0; i < 1200; i++) {
        const now = i * FIXED_DT;
        if (Number.isNaN(begun)) { if (t.ask(1, now, false, 1.2, now + 1.5)) { t.begin(1, now, now + 1.5); begun = now; } continue; }
        if (Number.isNaN(ended) && now >= begun + 1.5 - 1e-9) { t.end(1, now); ended = now; }
        if (t.ask(2, now, false, 1.2, now + 1.5)) return now - ended;
      }
      return NaN;
    };
    const own = wait(2.5), none = wait();
    console.log(`[lull] the next bow after an arrow: lanes.gap 2.5 → ${own.toFixed(3)} s; no lanes.gap (battle's gap 2.0, lull 1.0) → ${none.toFixed(3)} s`);
    expect(own).toBeGreaterThanOrEqual(2.5 - 1e-9);
    expect(own).toBeLessThanOrEqual(2.5 + 2 * FIXED_DT + 1e-9);
    expect(none).toBeGreaterThanOrEqual(1.0 - 1e-9);
    expect(none).toBeLessThanOrEqual(1.0 + 2 * FIXED_DT + 1e-9);
  });
});
