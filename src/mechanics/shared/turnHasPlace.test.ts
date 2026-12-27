// WHO HOLDS A PRESSING PLACE (the calmer drill yard's count, 26 December: up to fourteen alert men stood within 6 m of the player with four pressing, and the
// count could not tell the four with a place from those who stood near without one; the Enemies coder: the question belongs on the turn, read-only, beside the
// private `isThere`; `mayPress` won't do, it asks FOR a place and may grant one).
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { SharedTurn } from './turn';

const W = 6, MAX = 4;
const make = (): SharedTurn => new SharedTurn({ gap: 0.4, pressing: { max: MAX, within: W } });

describe('who holds a pressing place', () => {
  it('the four who were let press hold one; the two refused do not; asking changes nothing', () => {
    const t = make(), ids = [1, 2, 3, 4, 5, 6];
    let now = 0;
    const let_: number[] = [];
    for (let i = 1; i <= 30; i++) {
      now = i * FIXED_DT;
      for (const id of ids) if (t.mayPress(id, now, 3) && !let_.includes(id)) let_.push(id);
    }
    expect(let_.length).toBe(MAX);
    const held = ids.filter((id) => t.hasPlace(id, now));
    expect(held.sort()).toEqual([...let_].sort());
    // (asked a thousand times, nobody gains or loses a place by it)
    for (let k = 0; k < 1000; k++) for (const id of ids) t.hasPlace(id, now);
    expect(ids.filter((id) => t.hasPlace(id, now)).sort()).toEqual([...let_].sort());
    now += FIXED_DT;
    const refused = ids.filter((id) => !let_.includes(id));
    for (const id of refused) expect(t.mayPress(id, now, 3)).toBe(false);
    console.log(`[has place] let press ${let_.join(', ')}; hold a place ${held.join(', ')}; refused ${refused.join(', ')}`);
  });

  it('one who is dropped holds none; with no pressing limit nobody holds one', () => {
    const t = make();
    for (let i = 1; i <= 10; i++) t.mayPress(7, i * FIXED_DT, 2);
    expect(t.hasPlace(7, 10 * FIXED_DT)).toBe(true);
    t.drop(7, 11 * FIXED_DT);
    expect(t.hasPlace(7, 11 * FIXED_DT)).toBe(false);
    const free = new SharedTurn({ gap: 0.4 });
    expect(free.mayPress(7, FIXED_DT, 2)).toBe(true);
    expect(free.hasPlace(7, FIXED_DT)).toBe(false);
  });
});
