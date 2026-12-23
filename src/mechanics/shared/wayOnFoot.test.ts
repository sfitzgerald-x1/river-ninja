// "Is there a way on foot?": the four answers, the held question, and the check that a route really comes down.
import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../core/math';
import { newWayAsker, wayOnFoot, type WayAnswer, type WayPlanner } from './wayOnFoot';

const RISE = 1;
const v = (x: number, y: number, z = 0): Vec3 => ({ x, y, z });
/** Gives the scripted answers in turn and notes every question (copied: a caller's vector may move on). */
class FakePlanner implements WayPlanner {
  readonly asked: { from: Vec3; to: Vec3; now: number }[] = [];
  constructor(private readonly answers: WayAnswer[]) {}
  path(from: Vec3, to: Vec3, now: number): WayAnswer {
    this.asked.push({ from: { ...from }, to: { ...to }, now });
    const a = this.answers.shift();
    if (a === undefined) throw new Error('asked more often than scripted');
    return a;
  }
}
/** One question, answered at once with `route`. */
const judge = (from: Vec3, route: Vec3[], to: Vec3): WayAnswer => wayOnFoot(newWayAsker(), new FakePlanner([route]), from, to, 0, RISE);

describe('wayOnFoot', () => {
  it("passes 'none', 'unknown' and 'unproven' on as they are", () => {
    for (const a of ['none', 'unknown', 'unproven'] as const) {
      expect(wayOnFoot(newWayAsker(), new FakePlanner([a]), v(0, 2), v(9, 0), 0, RISE)).toBe(a);
    }
  });

  it('gives the route itself when it comes down step by step', () => {
    const route = [v(1, 2), v(2, 1), v(3, 0)];
    expect(judge(v(0, 3), route, v(4, 0))).toBe(route);
    expect(route).toHaveLength(3); // (nothing added to it)
  });

  it('holds the question while both ends move, and asks a new one only after an answer', () => {
    // each of the three final answers ends the question; 'unknown' does not
    for (const end of ['none', 'unproven', [v(5, 0)]] as WayAnswer[]) {
      const planner = new FakePlanner(['unknown', 'unknown', end, 'unknown']);
      const asker = newWayAsker();
      const from = v(0, 0), to = v(9, 0); // (moved in place, as an actor's `pos` is)
      const got: WayAnswer[] = [];
      for (let i = 0; i < 4; i++) {
        got.push(wayOnFoot(asker, planner, from, to, i / 60, RISE));
        from.x += 1;
        to.z += 2;
      }
      expect(got).toEqual(['unknown', 'unknown', end, 'unknown']);
      expect(planner.asked).toEqual([
        { from: v(0, 0), to: v(9, 0), now: 0 },
        { from: v(0, 0), to: v(9, 0), now: 1 / 60 },
        { from: v(0, 0), to: v(9, 0), now: 2 / 60 },
        { from: v(3, 0), to: v(9, 0, 6), now: 3 / 60 },
      ]);
    }
  });

  it('judges the route by the heights the question was asked with', () => {
    const planner = new FakePlanner(['unknown', [v(1, 2), v(2, 1)]]);
    const asker = newWayAsker();
    expect(wayOnFoot(asker, planner, v(0, 3), v(3, 0), 0, RISE)).toBe('unknown');
    expect(wayOnFoot(asker, planner, v(0, 30), v(3, -30), 1 / 60, RISE)).toEqual([v(1, 2), v(2, 1)]);
  });

  it("never gives one asker another's answer, with one planner between them", () => {
    // answers by the question asked, whoever asks: from x = 0 there is a way on the second asking, from x = 100 never
    const seen = new Map<number, number>();
    const route = [v(5, 0)];
    const planner: WayPlanner = {
      path: (from) => {
        const n = (seen.get(from.x) ?? 0) + 1;
        seen.set(from.x, n);
        return n < 2 ? 'unknown' : from.x === 0 ? route : 'none';
      },
    };
    const a = newWayAsker(), b = newWayAsker();
    const askA = (): WayAnswer => wayOnFoot(a, planner, v(0, 0), v(9, 0), 0, RISE);
    const askB = (): WayAnswer => wayOnFoot(b, planner, v(100, 0), v(9, 0), 0, RISE);
    expect(askA()).toBe('unknown');
    expect(askB()).toBe('unknown');
    expect(askA()).toBe(route);
    expect(a.held).toBeNull();
    expect(b.held).toEqual({ from: v(100, 0), to: v(9, 0) }); // (A's answer has not ended B's question)
    expect(askB()).toBe('none');
  });

  it("counts a jump of more than the rise between two points as 'none', up or down", () => {
    expect(judge(v(0, 0), [v(1, 0), v(2, 1), v(3, 0)], v(4, 0))).toHaveLength(3); // (exactly the rise is walked)
    expect(judge(v(0, 0), [v(1, 0), v(2, 1.01), v(3, 1)], v(4, 1))).toBe('none');
    expect(judge(v(0, 2), [v(1, 2), v(2, 0.99), v(3, 1)], v(4, 1))).toBe('none');
  });

  it("checks the first point against `from`'s own height and the last against `to`'s", () => {
    expect(judge(v(0, 3), [v(1, 0), v(2, 0)], v(3, 0))).toBe('none');
    expect(judge(v(0, 0), [v(1, 0), v(2, 0)], v(3, 3))).toBe('none');
    // (a route without a point: the two ends alone)
    expect(judge(v(0, 3), [], v(1, 0))).toBe('none');
    expect(judge(v(0, 1), [], v(1, 0))).toEqual([]);
  });
});
