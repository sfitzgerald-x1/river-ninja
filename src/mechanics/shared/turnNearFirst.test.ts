// NEAR BEFORE FAR (the captain, 26 December): in a battle with tides a pressing place held from beyond the limit's `within`, and not yet served, gives way
// to one who asks from within it. Off, the turn is what it was, step for step.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { SharedTurn, TURN } from './turn';

const W = 6;
const make = (on: boolean, max = 3): SharedTurn => {
  const t = new SharedTurn({ gap: 0.4, pressing: { max, within: W } });
  t.nearFirst(on);
  return t;
};
/** Everybody in `who` asks for a place on step `i` at his distance; who may. */
const step = (t: SharedTurn, i: number, who: [number, number][]): number[] => who.filter(([id, d]) => t.mayPress(id, i * FIXED_DT, d)).map(([id]) => id);

describe('the shared turn: near before far (tides only)', () => {
  it('three far holders, one asks from arm\'s length: off he waits out their 6 s; on he has a place in the same step, the longest far holder\'s', () => {
    const waits: Record<string, number> = {};
    for (const on of [false, true]) {
      const t = make(on);
      // 11 took his place first, then 12, then 13: all 9 m off, standing, never served
      step(t, 1, [[11, 9]]); step(t, 2, [[11, 9], [12, 9]]); step(t, 3, [[11, 9], [12, 9], [13, 9]]);
      let got = -1;
      for (let i = 4; i <= 4 + 8 / FIXED_DT && got < 0; i++) if (step(t, i, [[11, 9], [12, 9], [13, 9], [1, 1.8]]).includes(1)) got = i;
      waits[String(on)] = (got - 4) * FIXED_DT;
      // (11 had been told yes earlier in that same step; from the next one on he is without)
      if (on) expect(step(t, got + 1, [[11, 9], [12, 9], [13, 9], [1, 1.8]]).sort((a, b) => a - b), 'the one who held his longest gave it up').toEqual([1, 12, 13]);
    }
    console.log(`[nearFirst] a man at 1.8 m behind three unserved holders at 9 m waits ${waits.false.toFixed(2)} s off, ${waits.true.toFixed(2)} s on`);
    expect(waits.true).toBe(0);
    expect(waits.false).toBeGreaterThan(TURN.pressFor - 0.1);
  });
  it('nobody who holds the turn, has had it, or has been told to back away gives way; nor does a near holder', () => {
    const t = make(true);
    step(t, 1, [[11, 9], [12, 9], [13, 5]]);
    // 11 begins a long warning from where he stands, as soon as the turn lets him
    let k = 2;
    for (; k <= 40 && !t.ask(11, k * FIXED_DT); k++) step(t, k, [[11, 9], [12, 9], [13, 5]]);
    expect(k, 'he was let begin').toBeLessThan(40);
    t.begin(11, k * FIXED_DT, k * FIXED_DT + 30);
    expect(t.holds(11)).toBe(true);
    let may: number[] = [];
    for (let i = k; i <= k + 30; i++) may = step(t, i, [[11, 9], [12, 9], [13, 5], [1, 2]]);
    expect(may, '12 (far, unserved, idle) is the only one who can give way: 11 holds the turn, 13 is near').toEqual([11, 13, 1]);
    // now nobody far and idle is left: a second near asker waits like anybody, though 11 stands far off
    for (let i = k + 31; i <= k + 61; i++) may = step(t, i, [[11, 9], [13, 5], [1, 2], [2, 2]]);
    expect(may).toEqual([11, 13, 1]);
  });
  it('a far asker never takes a place by the rule, and a free place still goes by the queue, far or near', () => {
    const t = make(true);
    step(t, 1, [[11, 9], [12, 9], [13, 9]]);
    let may: number[] = [];
    for (let i = 2; i <= 30; i++) may = step(t, i, [[11, 9], [12, 9], [13, 9], [14, 7]]);
    expect(may).toEqual([11, 12, 13]);
    const u = make(true);
    for (let i = 1; i <= 5; i++) may = step(u, i, [[21, 12], [22, 2]]);
    expect(may, 'two free places: both have one').toEqual([21, 22]);
  });
  it('no to and fro: a place given by the rule is safe from it for 1.5 s, and he who gave his up takes none by it in that time', () => {
    const t = make(true, 1);
    step(t, 1, [[11, 6.1]]);
    // 1 asks from 5.9 m and has it; from then on whoever is without stands at 5.9 m and the holder at 6.1 m: the worst case at the line
    const log: [number, number][] = [];
    let holder = 11;
    for (let i = 2; i <= 2 + 5 / FIXED_DT; i++) {
      const other = holder === 11 ? 1 : 11;
      // (the one without asks last, so his yes is the step's last word)
      if (step(t, i, [[holder, 6.1], [other, 5.9]]).includes(other)) { log.push([other, i * FIXED_DT]); holder = other; }
    }
    console.log(`[nearFirst] at the 6 m line the place changes hands at ${log.map(([id, at]) => `${at.toFixed(2)} s → ${id}`).join(', ')}`);
    expect(log[0][0]).toBe(1);
    expect(log.length).toBeGreaterThan(2);
    for (let k = 1; k < log.length; k++) expect(log[k][1] - log[k - 1][1], 'never sooner than nearKeep').toBeGreaterThanOrEqual(TURN.nearKeep - 1e-6);
  });
  it('a far holder within 8 m who is coming nearer keeps his place; standing there, or farther off, he gives way', () => {
    const run = (d0: number, speed: number): boolean => {
      const t = make(true, 1);
      let d = d0;
      step(t, 1, [[11, d]]);
      let gave = false;
      for (let i = 2; i <= 6 && !gave; i++) {
        d = Math.max(W + 0.05, d - speed * FIXED_DT);
        gave = step(t, i, [[11, d], [1, 2]]).includes(1);
      }
      return gave;
    };
    expect(run(7.5, 4.5), 'running in from 7.5 m').toBe(false);
    expect(run(7.5, 0), 'standing at 7.5 m').toBe(true);
    expect(run(9.5, 4.5), 'running in, but still beyond 8 m').toBe(true);
    // (the line itself counts as within, like the 6 m: one step in from 8.02 m to 8.00 m)
    const t8 = make(true, 1);
    step(t8, 1, [[11, 8.02]]);
    expect(step(t8, 2, [[11, 8.0], [1, 2]]), 'coming nearer, at 8.00 m exactly').toEqual([11]);
  });
  it('the keeper\'s place and an opening\'s one place are not touched', () => {
    const t = make(true, 3);
    t.stage(99, new Set([11, 12, 1]));
    let may: number[] = [];
    for (let i = 1; i <= 5; i++) may = step(t, i, [[99, 12], [11, 9], [12, 9]]);
    expect(may).toEqual([99, 11, 12]);
    for (let i = 6; i <= 10; i++) may = step(t, i, [[99, 12], [11, 9], [12, 9], [1, 2]]);
    expect(may, 'the far keeper keeps his; the longest far red gives way').toEqual([99, 12, 1]);
    const o = make(true, 3);
    o.open(0, { quiet: 0.5, alone: 2, first: 31 });
    for (let i = 1; i <= 20; i++) may = step(o, i, [[31, 12], [1, 2]]);
    expect(may, 'until `alone` the one place is the first\'s, there or not').toEqual([31]);
  });
  it('OFF, the turn is what it was: the same answers on every step of a crowded minute, with the switch never set and with it set false', () => {
    const script = (i: number): [number, number][] => [[11, 9 - (i % 240) * 0.02], [12, 8], [13, 2 + (i % 90) * 0.05], [14, 3], [15, 10 - (i % 400) * 0.02], [1, 1.8]];
    const play = (t: SharedTurn): string => {
      const out: string[] = [];
      for (let i = 1; i <= 60 / FIXED_DT; i++) {
        const may = step(t, i, script(i));
        const who = may.find((id) => id % 2 === 1 && t.ask(id, i * FIXED_DT));
        if (who !== undefined && i % 45 === 0) { t.begin(who, i * FIXED_DT, i * FIXED_DT + 0.5); t.end(who, i * FIXED_DT + 0.4); }
        out.push(may.join(','));
      }
      return out.join('|');
    };
    const never = play(new SharedTurn({ gap: 0.4, pressing: { max: 3, within: W } }));
    expect(play(make(false))).toBe(never);
    expect(play(make(true)), 'and on it differs here, or the script proves nothing').not.toBe(never);
  });
});
