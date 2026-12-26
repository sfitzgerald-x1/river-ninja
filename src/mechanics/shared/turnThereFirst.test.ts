// WHO STANDS THERE GOES FIRST (the Lead, 26 December; the drill yard): the blades' lane is one queue for a cut from arm's length and a star from the
// ring. By waiting alone, eight throwers hold it against the men beside him. On, one who holds a pressing place within reach goes before one who does
// not (a preference: after two such turns running the next goes by the old order, the owed and then the longest waiter, so with throwers who have waited
// it is about two turns in three); off, the turn is what it was, step for step.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { SharedTurn, TURN } from './turn';

const W = 6, WARN = 0.5, OVER = 0.9;
type Who = { id: number; dist: number; press: boolean; from?: number };
interface Run { turns: number[]; firstAt: Map<number, number> }
/** Everybody asks every step from his `from` on (the throwers for the turn alone, the others for a place first); whoever is let begins, and his attack is
 *  over `OVER` s later. */
const play = (t: SharedTurn, who: Who[], secs: number): Run => {
  const turns: number[] = [], firstAt = new Map<number, number>();
  let over = null as { id: number; at: number } | null;
  for (let i = 1; i * FIXED_DT <= secs; i++) {
    const now = i * FIXED_DT;
    if (over && now >= over.at) {
      t.end(over.id, now);
      over = null;
    }
    for (const w of who) {
      if (now < (w.from ?? 0)) continue;
      if (w.press && !t.mayPress(w.id, now, w.dist)) continue;
      if (over?.id === w.id || !t.ask(w.id, now, false, WARN, OVER)) continue;
      t.begin(w.id, now, now + OVER);
      over = { id: w.id, at: now + OVER };
      turns.push(w.id);
      if (!firstAt.has(w.id)) firstAt.set(w.id, now);
    }
  }
  return { turns, firstAt };
};
const yard = (on: boolean | null): SharedTurn => {
  const t = new SharedTurn({ gap: 0.4, pressing: { max: 4, within: W } });
  t.nearFirst(true);
  if (on !== null) t.thereFirst(on);
  return t;
};
const throwers: Who[] = Array.from({ length: 8 }, (_, k) => ({ id: 3000 + k, dist: 10 + 0.25 * k, press: false }));
const bandits: Who[] = [3423, 3424, 3426].map((id, k) => ({ id, dist: 1.4 + 0.05 * k, press: true, from: 1 }));
const share = (r: Run, ids: Who[]): number => r.turns.filter((id) => ids.some((w) => w.id === id)).length / r.turns.length;

describe('the shared turn: who stands there goes first (the drill yard)', () => {
  it('eight throwers from 10 m and three men at arm\'s length: off the men wait their turn in a queue of eleven; on they have two turns in three, from their first step', () => {
    const off = play(yard(false), [...throwers, ...bandits], 24), on = play(yard(true), [...throwers, ...bandits], 24);
    const first = (r: Run): number => Math.min(...bandits.map((b) => r.firstAt.get(b.id) ?? Infinity)) - 1;
    console.log(`[thereFirst] 24 s, 8 throwers + 3 at arm's length: off ${off.turns.length} turns, the three have ${(100 * share(off, bandits)).toFixed(0)} %, first after ${first(off).toFixed(2)} s; on ${on.turns.length} turns, ${(100 * share(on, bandits)).toFixed(0)} %, first after ${first(on).toFixed(2)} s`);
    expect(on.turns.length, 'nobody attacks more often for it').toBe(off.turns.length);
    expect(share(off, bandits)).toBeLessThan(0.4);
    expect(share(on, bandits)).toBeGreaterThan(0.6);
    expect(share(on, bandits), 'the others keep their third').toBeLessThan(0.7);
    expect(first(on), 'a man who comes to him is next, not ninth').toBeLessThan(OVER + 0.4 + 2 * FIXED_DT + 1e-9);
    expect(first(off)).toBeGreaterThan(first(on) + 3);
    // (no run of the three is longer than TURN.thereTurns while a thrower asks)
    let run = 0, longest = 0;
    for (const id of on.turns.slice(on.turns.findIndex((x) => bandits.some((b) => b.id === x)))) {
      run = bandits.some((b) => b.id === id) ? run + 1 : 0;
      longest = Math.max(longest, run);
    }
    expect(longest).toBe(TURN.thereTurns);
    // (the throwers' third goes round among them by their waiting: nobody has a second turn before each of the others has had his first)
    const thrown = on.turns.filter((id) => throwers.some((w) => w.id === id));
    expect(thrown.length).toBeGreaterThanOrEqual(6);
    expect(new Set(thrown.slice(0, throwers.length)).size, 'no thrower twice before the others once').toBe(Math.min(thrown.length, throwers.length));
  });
  it('off, and never called, are the same turn step for step; so is on with nobody standing there, or with everybody', () => {
    const all = [...throwers, ...bandits];
    expect(play(yard(false), all, 24).turns).toEqual(play(yard(null), all, 24).turns);
    expect(play(yard(true), throwers, 24).turns).toEqual(play(yard(null), throwers, 24).turns);
    expect(play(yard(true), bandits, 24).turns).toEqual(play(yard(null), bandits, 24).turns);
  });
  it('a place held from beyond reach is not standing there: he waits like a thrower', () => {
    // 21 holds a place from 9 m (a free place goes to whoever asks), 22 from 2 m; six throwers besides
    const far: Who = { id: 21, dist: 9, press: true }, near: Who = { id: 22, dist: 2, press: true };
    const six = throwers.slice(0, 6);
    const r = play(yard(true), [...six, far, near], 24);
    const n = (id: number): number => r.turns.filter((x) => x === id).length;
    console.log(`[thereFirst] a place at 9 m ${n(21)} turns, a place at 2 m ${n(22)} turns, six throwers ${six.map((w) => n(w.id)).join('/')}`);
    expect(n(22)).toBeGreaterThan(2 * n(21));
    expect(n(21), 'he waits like a thrower').toBeLessThanOrEqual(Math.max(...six.map((w) => n(w.id))) + 1);
  });
  it('two lanes: the far lane\'s order is the same on and off; only the blades\' lane changes', () => {
    const bows: Who[] = [31, 32, 33].map((id) => ({ id, dist: 20, press: false }));
    const make = (on: boolean): SharedTurn => {
      const t = new SharedTurn({ gap: 0.4, pressing: { max: 4, within: W }, lanes: { far: bows.map((b) => b.id) } });
      t.nearFirst(true);
      t.thereFirst(on);
      return t;
    };
    // (one attack at a time in this harness, so the lanes alternate; what is compared is who of the far lane goes in which order)
    const farOrder = (r: Run): number[] => r.turns.filter((id) => bows.some((b) => b.id === id));
    const off = play(make(false), [...throwers.slice(0, 4), ...bandits, ...bows], 24), on = play(make(true), [...throwers.slice(0, 4), ...bandits, ...bows], 24);
    expect(farOrder(on).length).toBeGreaterThan(3);
    const k = Math.min(farOrder(on).length, farOrder(off).length);
    expect(farOrder(on).slice(0, k)).toEqual(farOrder(off).slice(0, k));
    expect(share(on, bandits)).toBeGreaterThan(share(off, bandits));
  });
});
