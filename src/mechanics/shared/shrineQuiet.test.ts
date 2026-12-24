import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { inShrineQuiet } from './shrineQuiet';

const level = (checkpoints: unknown[]): Level => ({ checkpoints }) as unknown as Level;
const at = (x: number, y: number, z: number) => ({ x, y, z });

describe("a shrine's quiet: one question for every class", () => {
  const plain = level([{ pos: at(0, 10, 0), shrine: true }, { pos: at(100, 10, 0) }]);

  it('a shrine without its own quiet answers as the asking class\'s circle did: its radius in plan, its height', () => {
    expect(inShrineQuiet(plain, at(15, 10, 0), 15, 6)).toBe(true);
    expect(inShrineQuiet(plain, at(15.01, 10, 0), 15, 6)).toBe(false);
    expect(inShrineQuiet(plain, at(9, 16, 12), 15, 6)).toBe(true);
    expect(inShrineQuiet(plain, at(9, 16.01, 12), 15, 6)).toBe(false);
    expect(inShrineQuiet(plain, at(9, 13.5, 12), 15, 3)).toBe(false); // (the ronin's 3 m)
    expect(inShrineQuiet(plain, at(9, 500, 12), 15)).toBe(true); // (a class that asks no height)
  });

  it('a checkpoint that is no shrine gives no quiet', () => {
    expect(inShrineQuiet(plain, at(100, 10, 0), 15, 6)).toBe(false);
  });

  it('a shrine that names its own quiet is answered by its boxes alone, for every class, height included', () => {
    // (a terrace 17 by 8.5 m at 13 m, the shrine not in its middle; the floor at its foot is at 10 m)
    const garden = level([{ pos: at(2, 13, 3), shrine: true, quiet: [box3(-6, 12.9, 0, 11, 16, 8.5)] }]);
    expect(inShrineQuiet(garden, at(10, 13, 8), 15, 6)).toBe(true); // on the terrace
    expect(inShrineQuiet(garden, at(2, 10, 9.5), 15, 6)).toBe(false); // at its foot, 6.5 m from the shrine: no quiet
    expect(inShrineQuiet(garden, at(2, 10, 3), 15, 6)).toBe(false); // under the terrace's level
    expect(inShrineQuiet(garden, at(2, 10, 9.5), 15)).toBe(false); // nor for a class that asks no height
    expect(inShrineQuiet(garden, at(2, 13, 3), 1, 1)).toBe(true); // a class's smaller circle does not shrink it
  });

  it('several shrines: any one of them is enough, and one\'s own quiet does not change another\'s circle', () => {
    const two = level([
      { pos: at(0, 0, 0), shrine: true, quiet: [box3(-1, -1, -1, 1, 3, 1)] },
      { pos: at(50, 0, 0), shrine: true },
    ]);
    expect(inShrineQuiet(two, at(5, 0, 0), 15, 6)).toBe(false);
    expect(inShrineQuiet(two, at(40, 0, 0), 15, 6)).toBe(true);
    expect(inShrineQuiet(two, at(0.5, 0, 0.5), 15, 6)).toBe(true);
  });

  it('a level without checkpoints has no quiet', () => {
    expect(inShrineQuiet(level(undefined as unknown as unknown[]), at(0, 0, 0), 15, 6)).toBe(false);
  });
});
