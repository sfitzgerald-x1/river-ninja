// HELD (`heldBy.testkit.ts`) on written tracks: every "not held" stands beside the nearest track that is.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../core/contract';
import { heldBy, type Held, type HeldSample } from './heldBy.testkit';

const ticksOf = (seconds: number) => Math.round(seconds / FIXED_DT);
/** `n` ticks on one spot with a direction held, off his feet unless `over` says otherwise */
const air = (n: number, over: Partial<HeldSample> = {}): HeldSample[] =>
  Array.from({ length: n }, () => ({ pos: { x: 0, y: 5, z: 0 }, grounded: false, mode: 'air', directionHeld: true, ...over }));
const feet = (n: number, over: Partial<HeldSample> = {}) => air(n, { grounded: true, mode: 'ground', ...over });
/** the answer to every tick of a track */
const answers = (...parts: HeldSample[][]): (Held | null)[] => {
  const h = heldBy();
  return parts.flat().map((s) => h.tick(s));
};
const everHeld = (...parts: HeldSample[][]) => answers(...parts).some((a) => a !== null);

describe('held: a hang', () => {
  it('1.9 s is not one; 2 s is, at its last tick and not before', () => {
    expect(everHeld(air(ticksOf(1.9)))).toBe(false);
    const a = answers(air(ticksOf(2)));
    expect(a.slice(0, -1).every((r) => r === null)).toBe(true);
    expect(a.at(-1)).toEqual({ how: 'hang', at: { x: 0, y: 5, z: 0 }, ticks: ticksOf(2), changes: 0 });
  });
  it('1.9 s between two stands on his feet is not one; 2 s after a stand on the same spot is', () => {
    expect(everHeld(feet(60), air(ticksOf(1.9)), feet(120))).toBe(false);
    expect(answers(feet(60), air(ticksOf(2))).at(-1)).toMatchObject({ how: 'hang', ticks: ticksOf(2) });
  });
  it('while it lasts the answer goes on, and counts', () => {
    expect(answers(air(ticksOf(3))).at(-1)).toMatchObject({ how: 'hang', ticks: ticksOf(3), changes: 0 });
  });
  it('the place in the answer is a copy: the player moves his own `pos` on', () => {
    const pos = { x: 1, y: 2, z: 3 };
    const r = answers(air(ticksOf(2), { pos })).at(-1);
    pos.x = 9;
    expect(r?.at).toEqual({ x: 1, y: 2, z: 3 });
  });
  it('a slow slide of 1 m in 2 s is not held; one of 0.5 m is', () => {
    const slide = (metres: number) => air(ticksOf(6)).map((s, i) => ({ ...s, pos: { x: 0, y: 5 - (metres * i) / ticksOf(2), z: 0 } }));
    expect(everHeld(slide(1))).toBe(false);
    expect(answers(slide(0.5)).at(-1)).toMatchObject({ how: 'hang' });
  });
});

describe('held: a shake', () => {
  it('three changes in 2 s are not one; four are', () => {
    expect(everHeld(feet(30), air(30), feet(30), air(30))).toBe(false);
    expect(answers(feet(24), air(24), feet(24), air(24), feet(24)).at(-1)).toEqual({ how: 'shake', at: { x: 0, y: 5, z: 0 }, ticks: ticksOf(2), changes: 4 });
  });
  it('four changes spread over more than 2 s are not one; the same four closer together are', () => {
    const four = (each: number) => [feet(each), air(each), feet(each), air(each), feet(each)];
    expect(everHeld(...four(45))).toBe(false); // (from the first change to the fourth: 2.25 s)
    expect(everHeld(...four(30))).toBe(true); // (1.5 s)
  });
  it('while it lasts the changes of the whole of it are counted', () => {
    const flicker = Array.from({ length: 10 }, (_, i) => (i % 2 ? air(24) : feet(24)));
    expect(answers(...flicker).at(-1)).toEqual({ how: 'shake', at: { x: 0, y: 5, z: 0 }, ticks: 240, changes: 9 });
  });
  it('the same changes on his way (3 m/s) are not one', () => {
    const run = [feet(24), air(24), feet(24), air(24), feet(24)].flat();
    expect(everHeld(run)).toBe(true);
    expect(everHeld(run.map((s, i) => ({ ...s, pos: { x: 3 * i * FIXED_DT, y: 5, z: 0 } })))).toBe(false);
  });
});

describe('held: what is not', () => {
  it('running against a wall on his feet is not; off them on the same spot is', () => {
    expect(everHeld(feet(ticksOf(5)))).toBe(false);
    expect(everHeld(air(ticksOf(5)))).toBe(true);
  });
  it('one jump on the spot is not; a second one within the 2 s makes a shake', () => {
    // (0.3 m high: what decides is the changes, not the distance)
    const hop = air(24).map((s, i) => ({ ...s, pos: { x: 0, y: 5 + 0.3 * Math.sin((Math.PI * (i + 1)) / 25), z: 0 } }));
    expect(everHeld(feet(120), hop, feet(120))).toBe(false);
    expect(everHeld(feet(120), hop, feet(24), hop, feet(120))).toBe(true);
  });
  it('swimming and hanging by his hands are not; in the air for as long is', () => {
    expect(everHeld(air(ticksOf(5), { mode: 'swim' }))).toBe(false);
    expect(everHeld(air(ticksOf(5), { mode: 'ledgeHang' }))).toBe(false);
    expect(everHeld(air(ticksOf(5), { mode: 'air' }))).toBe(true);
  });
  it('no direction held is not; letting go for one tick starts the count again', () => {
    expect(everHeld(air(ticksOf(5), { directionHeld: false }))).toBe(false);
    const letGo = air(1, { directionHeld: false });
    expect(everHeld(air(100), letGo, air(ticksOf(2) - 1))).toBe(false);
    expect(answers(air(100), letGo, air(ticksOf(2))).at(-1)).toMatchObject({ how: 'hang', ticks: ticksOf(2) });
    // the changes before it do not count either
    expect(everHeld(feet(24), air(24), feet(24), letGo, air(24), feet(96))).toBe(false);
    expect(everHeld(feet(24), air(24), feet(24), air(24), feet(96))).toBe(true);
  });
});
