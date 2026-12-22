// The shared turn by itself: members that ask, warn and strike on their own clocks, in any order of updates.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { SharedTurn, TURN } from './turn';

interface M { id: number; warn: number; rest: number; readyAt: number; until: number; starts: number[]; longest: number }
const member = (id: number, warn: number, rest: number): M => ({ id, warn, rest, readyAt: 0, until: -1, starts: [], longest: 0 });
/** `secs` of a battle; returns each step's number of live warnings and the attacks as [id, start, end]. */
function fight(t: SharedTurn, ms: M[], secs: number, order: (i: number, ms: M[]) => M[] = (_i, a) => a) {
  const attacks: [number, number, number][] = [];
  let most = 0;
  for (let i = 0; i < secs / FIXED_DT; i++) {
    const now = i * FIXED_DT;
    for (const m of order(i, ms)) {
      if (m.until >= 0) {
        if (now < m.until - 1e-9) continue;
        t.end(m.id, now);
        attacks.push([m.id, m.starts.at(-1)!, now]);
        m.until = -1;
        m.readyAt = now + m.rest;
      } else if (now >= m.readyAt) {
        if (t.ask(m.id, now)) {
          m.until = now + m.warn;
          m.starts.push(now);
          t.begin(m.id, now, m.until + 0.1);
        } else m.longest = Math.max(m.longest, t.waited(m.id, now));
      }
    }
    most = Math.max(most, ms.filter((m) => m.until >= 0).length);
  }
  return { most, attacks };
}
const six = () => [member(1, 0.75, 1), member(2, 1.8, 2), member(3, 1.8, 2), member(4, 0.9, 0.5), member(5, 1.2, 3), member(6, 1, 4)];

describe('the shared turn', () => {
  it('one warning at a time, the pause between them, and nobody waits past 12 s, six of them', () => {
    const t = new SharedTurn({ gap: 0.4 }), ms = six(), { most, attacks } = fight(t, ms, 120);
    expect(most).toBe(1);
    attacks.sort((a, b) => a[1] - b[1]);
    for (let i = 1; i < attacks.length; i++) expect(attacks[i][1] - attacks[i - 1][2]).toBeGreaterThan(0.4 - 1e-6);
    for (const m of ms) {
      expect(m.starts.length, `${m.id}`).toBeGreaterThan(5);
      expect(m.longest, `${m.id}`).toBeLessThan(12);
    }
    expect(t.stats).toMatchObject({ overran: 0, clashes: 0 });
  });
  it('without it the same six overlap', () => {
    const open = { ask: () => true, begin: () => {}, end: () => {}, waited: () => 0 } as unknown as SharedTurn;
    expect(fight(open, six(), 120).most).toBeGreaterThan(2);
  });
  it('the order of updates decides nothing', () => {
    const run = (o: (i: number, a: M[]) => M[]) => fight(new SharedTurn({ gap: 0.4 }), six(), 60, o).attacks;
    const a = run((_i, m) => m);
    expect(run((_i, m) => [...m].reverse())).toEqual(a);
    expect(run((i, m) => [...m.slice(i % 6), ...m.slice(0, i % 6)])).toEqual(a);
  });
  it('an owed answer goes before one who has waited longer', () => {
    const t = new SharedTurn({ gap: 0.4 });
    t.begin(9, 0, 1);
    let got = 0;
    for (let i = 1; i < 120 && !got; i++) {
      const now = i * FIXED_DT;
      if (i === 60) t.end(9, now);
      if (t.ask(1, now)) got = 1;
      else if (i > 30 && t.ask(2, now, true)) got = 2;
    }
    expect(got).toBe(2);
  });
  it('an answer he no longer claims goes back to its place: who has waited longer is first', () => {
    const t = new SharedTurn({ gap: 0.4 });
    t.begin(9, 0, 1);
    let got = 0;
    for (let i = 1; i < 120 && !got; i++) {
      const now = i * FIXED_DT;
      if (i === 60) t.end(9, now);
      if (t.ask(1, now)) got = 1;
      else if (i > 30 && t.ask(2, now, i < 50)) got = 2;
    }
    expect(got).toBe(1);
  });
  it('a turn nobody ends frees itself, and is counted; one who leaves gives it up', () => {
    const t = new SharedTurn({ gap: 0.4 });
    t.begin(1, 0, 0.5);
    let at = NaN;
    for (let i = 1; i < 120 && Number.isNaN(at); i++) if (t.ask(2, i * FIXED_DT)) at = i * FIXED_DT;
    expect(at).toBeGreaterThan(0.9 - 1e-6);
    expect(at).toBeLessThan(0.96);
    expect(t.stats.overran).toBe(1);
    t.begin(2, at, at + 5);
    t.drop(2, at + 0.1);
    expect(t.current()).toBeNull();
  });
  it('pressing: never more than two by their own steps, and all three come to it in turn', () => {
    const W = 6, t = new SharedTurn({ gap: 0.4, pressing: { max: 2, within: W } });
    const ms = [1, 2, 3].map((id) => ({ id, d: 9 + id * 0.3, until: -1, turns: 0 }));
    let most = 0;
    for (let i = 0; i < 90 / FIXED_DT; i++) {
      const now = i * FIXED_DT;
      for (const m of ms) {
        const may = t.mayPress(m.id, now, m.d);
        if (m.until >= 0) {
          if (now >= m.until) { t.end(m.id, now); m.until = -1; m.turns++; }
          continue;
        }
        // (4 m/s in to 2 m; out at a walk to 8 m; one without a place stops short of the line)
        const to = may ? 2 : 8;
        m.d += Math.sign(to - m.d) * Math.min(Math.abs(to - m.d), (may ? 4 : 2.6) * FIXED_DT);
        if (may && m.d <= 2.01 && t.ask(m.id, now)) { m.until = now + 1; t.begin(m.id, now, now + 1.1); }
      }
      most = Math.max(most, ms.filter((m) => m.d < W - 1e-6).length);
    }
    expect(most).toBe(2);
    for (const m of ms) expect(m.turns, `${m.id}`).toBeGreaterThan(8);
    expect(TURN.backAway).toBeGreaterThan(W / 2.6 - 1);
  });
  it('one who stands down asks nothing and holds no place, in the queue or near him; back again, he starts at its end', () => {
    const t = new SharedTurn({ gap: 0.4, pressing: { max: 1, within: 6 } });
    t.begin(9, 0, 5);
    for (let i = 1; i <= 60; i++) { t.ask(1, i * FIXED_DT); t.mayPress(1, i * FIXED_DT, 5); }
    // 1 goes away (the player is out of his reach); 2 has waited less, and gets both
    let place = false;
    for (let i = 61; i <= 120; i++) { t.ask(2, i * FIXED_DT); place = t.mayPress(2, i * FIXED_DT, 5); }
    expect(place).toBe(true);
    expect(t.waited(1, 120 * FIXED_DT)).toBe(0);
    t.end(9, 120 * FIXED_DT);
    let got = 0;
    for (let i = 121; i < 200 && !got; i++) for (const id of [1, 2]) if (!got && t.ask(id, i * FIXED_DT)) got = id;
    expect(got).toBe(2);
  });
  // ---- how a battle opens, and who stands by (Battle.opening, Battle.standBy)
  /** Each step every one of `ms` asks ([id, warning, owed]); the first who may begin, and when. */
  const firstTurn = (t: SharedTurn, ms: [number, number, boolean?][], secs: number, from = 0) => {
    for (let i = Math.round(from / FIXED_DT) + 1; i <= secs / FIXED_DT; i++) for (const [id, warning, owed] of ms) if (t.ask(id, i * FIXED_DT, owed, warning)) return { id, at: i * FIXED_DT };
    return null;
  };
  it('the quiet refuses everyone, an owed answer too; whoever asks in it keeps his waiting time', () => {
    const t = new SharedTurn({ gap: 0.4 });
    t.open(0, { quiet: 1, alone: 3 });
    t.look(new Set([1, 2]));
    expect(firstTurn(t, [[1, 0.5], [2, 0.5, true]], 0.95)).toBeNull();
    expect(t.waited(1, 0.95)).toBeGreaterThan(0.9);
    const got = firstTurn(t, [[1, 0.5], [2, 0.5, true]], 2, 0.95)!;
    expect(got.id).toBe(2);
    expect(got.at).toBeGreaterThan(1 - 1e-6);
    expect(got.at).toBeLessThan(1.05);
  });
  it("the first turn is one's own until `alone`; then anybody's, seen or not", () => {
    const t = new SharedTurn({ gap: 0.4 });
    t.open(0, { quiet: 0.5, alone: 2, first: 9 });
    t.look(new Set([1, 9]));
    expect(firstTurn(t, [[1, 0.5, true]], 1.9), 'he has not asked yet').toBeNull();
    expect(firstTurn(t, [[1, 0.5], [9, 0.5]], 1.97, 1.9)?.id).toBe(9);
    const u = new SharedTurn({ gap: 0.4 });
    u.open(0, { quiet: 0.5, alone: 2, first: 9 });
    const got = firstTurn(u, [[1, 0.5]], 3)!;
    expect(got.id).toBe(1);
    expect(got.at).toBeGreaterThan(2 - 1e-6);
    expect(got.at).toBeLessThan(2.05);
  });
  it('the first one gone: the longest warning in view goes first, whoever waited longer or is owed; after it the queue as ever', () => {
    const t = new SharedTurn({ gap: 0.1 });
    t.open(0, { quiet: 0.5, alone: 5, first: 9 });
    t.look(new Set([1, 2]));
    t.passFirst();
    expect(firstTurn(t, [[1, 0.5, true]], 0.3)).toBeNull();
    const got = firstTurn(t, [[1, 0.5, true], [2, 1.2], [3, 1.8]], 2, 0.3)!;
    expect(got.id, '3 has the longest, but he does not see it').toBe(2);
    t.begin(2, got.at, got.at + 0.5);
    t.end(2, got.at + 0.4);
    expect(firstTurn(t, [[1, 0.5], [2, 1.2], [3, 1.8]], 4, got.at + 0.4)?.id).toBe(1);
  });
  it('one who is held gets no turn and no place and stands in nobody\'s way; let go, he waits from then', () => {
    const t = new SharedTurn({ gap: 0.4 });
    t.hold(1, Infinity);
    expect(firstTurn(t, [[1, 0.5, true]], 1)).toBeNull();
    expect(t.waited(1, 1)).toBe(0);
    expect(t.mayPress(1, 1, 5)).toBe(false);
    expect(t.mayPress(2, 1, 5), 'no limit for the others').toBe(true);
    expect(firstTurn(t, [[1, 0.5, true], [2, 0.5]], 2, 1)?.id).toBe(2);
    t.hold(1, 2.5);
    const got = firstTurn(t, [[1, 0.5]], 4, 2)!;
    expect(got.at).toBeGreaterThan(2.5 - 1e-6);
    expect(got.at).toBeLessThan(2.55);
    expect(t.mayPress(1, got.at, 5)).toBe(true);
  });
  it('until `alone` one place within 6 m, his who has the first turn; then the battle\'s own limit, or none', () => {
    for (const pressing of [undefined, { max: 2, within: 5 }]) {
      const t = new SharedTurn({ gap: 0.4, pressing });
      expect(t.limit(0)).toEqual(pressing);
      t.open(0, { quiet: 0.5, alone: 2, first: 3 });
      expect(t.limit(1.9)).toEqual({ max: 1, within: 6 });
      const may = (i: number) => [1, 2, 3].filter((id) => t.mayPress(id, i * FIXED_DT, 5));
      for (let i = 1; i <= 30; i++) expect(may(i)).toEqual([3]);
      t.passFirst();
      // (3 is gone and asks no more: its place lapses, and one of the others has it)
      let one: number[] = [];
      for (let i = 31; i <= 60; i++) one = [1, 2].filter((id) => t.mayPress(id, i * FIXED_DT, 5));
      expect(one.length).toBe(1);
      expect(t.limit(2)).toEqual(pressing);
      let both: number[] = [];
      for (let i = 120; i <= 125; i++) both = [1, 2].filter((id) => t.mayPress(id, i * FIXED_DT, 4));
      expect(both).toEqual([1, 2]);
    }
  });
});
