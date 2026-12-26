// `SharedTurn.setCloseQuarters` (the Lead, 25 Dec): where nobody can back away from him, a place is for one who can use it now. Autumn's pagoda, by the
// Enemies coder's count: 92 places went to reds still on the lawn (64 never bid while they held one), reds within 3 m asked 32,785 times and got one 28
// times, and 170 s of place were spent "backing away" on a balcony. His picture plays no part (the trial that went by it churned, and is withdrawn).
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { SharedTurn, TURN, type TurnSpec } from './turn';

const DT = FIXED_DT, NEAR = 3, EDGE = 6.5, LAWN = 15;
const one: TurnSpec = { gap: 0.4, pressing: { max: 1, within: 6 } };
const three: TurnSpec = { gap: 0.4, pressing: { max: 3, within: 6 } };
const steps = (secs: number) => Math.round(secs / DT);

/** Who holds a place at the end of each step. `dist(id, now)` gives each one's distance; `act` runs before the asks. */
const run = (spec: TurnSpec, close: boolean, secs: number, ids: number[], dist: (id: number, now: number) => number, act?: (t: SharedTurn, now: number, has: Set<number>) => void) => {
  const t = new SharedTurn(spec);
  const first = new Map<number, number>();
  let most = 0, has = new Set<number>();
  const log: Set<number>[] = [];
  for (let i = 0; i < steps(secs); i++) {
    const now = i * DT;
    t.setCloseQuarters(close);
    act?.(t, now, has);
    for (const id of ids) if (dist(id, now) < Infinity) t.mayPress(id, now, dist(id, now));
    // (who holds a place when the step is over: one who was told yes and then gave way to one at the ring in the same step holds none)
    const places = (t as unknown as { places: Map<number, unknown> }).places;
    has = new Set(ids.filter((id) => places.has(id)));
    for (const id of has) if (!first.has(id)) first.set(id, now);
    most = Math.max(most, has.size);
    log.push(has);
  }
  return { first, most, log, t };
};

describe('setCloseQuarters: a place is for one who can use it now', () => {
  it('the fault, as a control: not in close quarters the free place goes to the longest waiter, though he is on the lawn and another stands at 3 m', () => {
    // 1 holds from the start and is dropped at 2 s; 2 (lawn) waits from 0.5 s, 3 (at 3 m) from 1 s
    const from: Record<number, number> = { 1: 0, 2: 0.5, 3: 1 };
    const r = run(one, false, 4, [1, 2, 3], (id, now) => (now < from[id] - 1e-9 || (id === 1 && now >= 2 - 1e-9) ? Infinity : id === 2 ? LAWN : NEAR), (t, now) => { if (Math.abs(now - 2) < DT / 2) t.drop(1, now); });
    console.log(`[ring] control: the lawn waiter has the place at ${r.first.get(2)?.toFixed(3)} s, the one at 3 m ${r.first.has(3) ? 'at ' + r.first.get(3)!.toFixed(3) + ' s' : 'never in 4 s'}`);
    expect(r.first.get(2)).toBeLessThanOrEqual(2 + 2 * DT + 1e-9);
    expect(r.first.has(3)).toBe(false);
    expect(r.most).toBe(1);
  });

  it('in close quarters the same free place goes to the one who stands at the ring, whatever their waiting', () => {
    const from: Record<number, number> = { 1: 0, 2: 0.5, 3: 1 };
    const r = run(one, true, 4, [1, 2, 3], (id, now) => (now < from[id] - 1e-9 || (id === 1 && now >= 2 - 1e-9) ? Infinity : id === 2 ? LAWN : NEAR), (t, now) => { if (Math.abs(now - 2) < DT / 2) t.drop(1, now); });
    console.log(`[ring] close: the one at 3 m has the place at ${r.first.get(3)?.toFixed(3)} s; the lawn waiter ${r.first.has(2) ? 'at ' + r.first.get(2)!.toFixed(3) : 'not in 4 s'}`);
    expect(r.first.get(3)).toBeLessThanOrEqual(2 + 2 * DT + 1e-9);
    expect(r.first.has(2)).toBe(false);
    expect(r.most).toBe(1);
  });

  it('a holder still on the lawn gives the place up in the step one at the ring asks; not in close quarters he keeps it TURN.pressFor s and more', () => {
    const d = (id: number, now: number) => (id === 1 ? LAWN : now < 1 - 1e-9 ? Infinity : NEAR);
    const off = run(one, false, 12, [1, 2], d), on = run(one, true, 12, [1, 2], d);
    console.log(`[ring] lawn holder, one at 3 m asks from 1.000 s: his at ${on.first.get(2)?.toFixed(3)} s in close quarters, at ${off.first.get(2)?.toFixed(3)} s without`);
    expect(off.first.get(2)).toBeGreaterThanOrEqual(TURN.pressFor - 1e-6);
    expect(on.first.get(2)).toBeLessThanOrEqual(1 + DT + 1e-9);
    expect(on.most).toBe(1);
    expect(off.most).toBe(1);
  });

  it('not at the line itself: a holder within TURN.closeFarBy of the ring is not sent off so; he makes room by the old tenure', () => {
    const d = (id: number, now: number) => (id === 1 ? EDGE + TURN.closeFarBy - 0.1 : now < 1 - 1e-9 ? Infinity : NEAR);
    const r = run(one, true, 12, [1, 2], d);
    expect(r.first.get(2)).toBeGreaterThanOrEqual(TURN.pressFor - 1e-6);
    expect(r.most).toBe(1);
  });

  it('a lawn holder in the middle of an attack finishes it: the place changes hands when his turn is over, not before', () => {
    let begun = NaN, until = NaN;
    const r = run(one, true, 8, [1, 2], (id, now) => (id === 1 ? LAWN : now < 1 - 1e-9 ? Infinity : NEAR), (t, now, has) => {
      if (Number.isNaN(begun) && has.has(1) && now >= 0.5 && t.ask(1, now, false, 0.8, 3.0)) { t.begin(1, now, now + 3.0); begun = now; until = now + 3.0; }
      if (!Number.isNaN(until) && now >= until - 1e-9) { t.end(1, now); until = NaN; }
    });
    console.log(`[ring] the lawn holder attacks from ${begun.toFixed(3)} s for 3 s: the one at 3 m has the place at ${r.first.get(2)?.toFixed(3)} s`);
    expect(begun).toBeGreaterThan(0); // (the attack did begin: else this row shows nothing)
    expect(r.first.get(2)).toBeGreaterThanOrEqual(begun + 3.0 - 1e-6);
    expect(r.first.get(2)).toBeLessThanOrEqual(begun + 3.0 + 4 * DT + 1e-9);
    expect(r.most).toBe(1);
  });

  it('nobody is rotated faster: two at the ring and one place, the holder who has not had his turn keeps it TURN.pressFor s', () => {
    const r = run(one, true, 12, [1, 2], (id, now) => (id === 2 && now < 0.5 - 1e-9 ? Infinity : NEAR));
    expect(r.first.get(2)).toBeGreaterThanOrEqual(TURN.pressFor - 1e-6);
    expect(r.first.get(2)).toBeLessThanOrEqual(TURN.pressFor + 4 * DT + 1e-9);
    expect(r.most).toBe(1);
  });

  it('one told to make room is rid of his place in that step (not in close quarters he fills it TURN.backAway s if he cannot get away)', () => {
    const d = (id: number, now: number) => (id === 2 && now < 0.5 - 1e-9 ? Infinity : NEAR);
    const off = run(one, false, 14, [1, 2], d), on = run(one, true, 14, [1, 2], d);
    console.log(`[ring] the holder cannot back away: the next has the place at ${on.first.get(2)?.toFixed(3)} s in close quarters, at ${off.first.get(2)?.toFixed(3)} s without`);
    expect(off.first.get(2)).toBeGreaterThanOrEqual(TURN.pressFor + TURN.backAway - 1e-6);
    expect(on.first.get(2)).toBeLessThanOrEqual(TURN.pressFor + 4 * DT + 1e-9);
  });

  it('one who is not there sends nobody off: with only a lawn waiter asking, the holder at the ring keeps his place for good', () => {
    const r = run(one, true, 20, [1, 2], (id) => (id === 1 ? NEAR : LAWN));
    expect(r.first.has(2)).toBe(false);
    expect(r.log.every((h) => h.has(1))).toBe(true);
  });

  it('and with nobody at the ring a lawn waiter gets the free place as ever (no place stands empty for want of one who is near)', () => {
    const r = run(one, true, 4, [2], (id, now) => (now < 0.5 - 1e-9 ? Infinity : LAWN));
    expect(r.first.get(2)).toBeLessThanOrEqual(0.5 + DT + 1e-9);
  });

  it('twelve reds, three places, 60 s: never more than three, never a lawn holder two steps running while one at the ring waits, and all nine who come near get a place', () => {
    // 1-3 take the places from the lawn and walk in over 12 s; 4-12 stand at 2 to 4 m from 1 s on; everybody attacks 1 s after getting a place (served), when the lane is free
    const ids = Array.from({ length: 12 }, (_, i) => i + 1);
    const d = (id: number, now: number) => (id <= 3 ? Math.max(NEAR, LAWN - now) : now < 1 - 1e-9 ? Infinity : 2 + (id % 3));
    const since = new Map<number, number>();
    let bad = 0, run2 = 0, holder: { id: number; until: number } | null = null;
    const r = run(three, true, 60, ids, d, (t, now, has) => {
      for (const id of ids) if (has.has(id)) { if (!since.has(id)) since.set(id, now); } else since.delete(id);
      if (holder && now >= holder.until - 1e-9) { t.end(holder.id, now); holder = null; }
      if (!holder) for (const id of has) if (now - since.get(id)! >= 1 && t.ask(id, now, false, 0.45, 0.6)) { t.begin(id, now, now + 0.6); holder = { id, until: now + 0.6 }; break; }
      const farHolder = [...has].some((id) => d(id, now) > EDGE + TURN.closeFarBy && id !== holder?.id);
      const nearWaiter = ids.some((id) => !has.has(id) && d(id, now) <= EDGE);
      run2 = farHolder && nearWaiter ? run2 + 1 : 0;
      if (run2 > 2) bad++;
    });
    const got = ids.filter((id) => id > 3 && r.first.has(id)).length;
    console.log(`[ring] 12 reds, 3 places, 60 s: most ${r.most} at once; ${got} of the 9 at the ring got a place; steps with a lawn holder beside a waiting near one, more than two running: ${bad}`);
    expect(r.most).toBeLessThanOrEqual(3);
    expect(bad).toBe(0);
    expect(got).toBe(9);
  });

  it('off again: the step the runner stops saying so, everything is as ever (a lawn holder keeps his place from one at the ring)', () => {
    const t = new SharedTurn(one);
    expect(t.mayPress(1, 0, LAWN)).toBe(true);
    t.setCloseQuarters(false);
    for (let i = 1; i < steps(3); i++) {
      expect(t.mayPress(1, i * DT, LAWN)).toBe(true);
      expect(t.mayPress(2, i * DT, NEAR)).toBe(false);
    }
  });
});

describe('closeQuarters: the switch can be read', () => {
  it('is off until the runner says so, and follows its call both ways', () => {
    const t = new SharedTurn({ gap: 0.4, pressing: { max: 3, within: 6 } } as ConstructorParameters<typeof SharedTurn>[0]);
    expect(t.closeQuarters).toBe(false);
    t.setCloseQuarters(true);
    expect(t.closeQuarters).toBe(true);
    t.setCloseQuarters(false);
    expect(t.closeQuarters).toBe(false);
  });
});

describe('NEAR BEFORE FAR in the pagoda: close quarters and an act with tides at once (the Lead, c63f0456)', () => {
  // 1 holds at 7 m and is never served: past `within`, but not "clearly not there" (within + clear + closeFarBy), so the ring's own rule leaves him alone. 2 asks from 2 m, from 1 s on
  const HOLD = 7, CLOSE = 2, ASKS = 1;
  const play = (near: boolean, dist: (id: number, now: number) => number, secs = 6) => run(one, true, secs, [1, 2], dist, (t) => t.nearFirst(near));
  const still = (id: number, now: number) => (id === 1 ? HOLD : now < ASKS - 1e-9 ? Infinity : CLOSE);

  it('a holder at 7 m whom nobody has served gives way in the very step one asks from 2 m; without the rule he keeps his place', () => {
    expect(HOLD).toBeLessThan(one.pressing!.within + TURN.clear + TURN.closeFarBy);
    const on = play(true, still), off = play(false, still);
    expect([on.first.get(1), off.first.get(1)]).toEqual([0, 0]);
    expect(on.first.get(2)).toBeCloseTo(ASKS, 6);
    expect(on.most).toBe(1);
    expect(off.first.get(2) ?? Infinity).toBeGreaterThan(ASKS + 1);
  });

  it('and the two do not swap back sooner than TURN.nearKeep, though they change places in the next step', () => {
    const turned = (id: number, now: number) => (now < ASKS + DT - 1e-9 ? still(id, now) : id === 1 ? CLOSE : HOLD);
    const r = play(true, turned), at = r.log.map((has) => (has.has(1) ? 1 : has.has(2) ? 2 : 0));
    const swaps = at.flatMap((id, i) => (i > 0 && id !== at[i - 1] ? [i * DT] : []));
    expect(swaps[0]).toBeCloseTo(ASKS, 6);
    expect(swaps.length).toBeGreaterThan(1);
    for (let i = 1; i < swaps.length; i++) expect(swaps[i] - swaps[i - 1]).toBeGreaterThanOrEqual(TURN.nearKeep - 1e-6);
  });
});
