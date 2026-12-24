// The white assassins at a shrine that names its own quiet (`Checkpoint.quiet`): the three places in phantom.ts that ask whether he is at a shrine ask by its
// boxes alone. At every other shrine they answer as they did: `was` is the old question, word for word.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { box3, Rng, type Vec3 } from '../../core/math';
import { inShrineQuiet } from '../shared/shrineQuiet';
import { PHANTOM_AI } from './phantom';

const at = { x: 40, y: 0, z: 40 }, plain = { checkpoints: [{ id: 1, shrine: true, pos: at }, { id: 2, pos: { x: 0, y: 0, z: 0 } }] } as unknown as Level;
const boxed = { checkpoints: [{ id: 1, shrine: true, pos: at, quiet: [box3(36, -1, 38, 44, 3, 42)] }] } as unknown as Level;
const was = (p: Vec3, r: number) => plain.checkpoints!.some((c) => c.shrine && Math.hypot(c.pos.x - p.x, c.pos.z - p.z) <= r);

describe('a white assassin and a shrine’s quiet', () => {
  for (const [name, r] of [['notices nobody', PHANTOM_AI.noticeShrine], ['is led to no place', PHANTOM_AI.shrineReach]] as const) {
    it(`${name} at an ordinary shrine: the old answer at 200 places, at any height`, () => {
      const rng = new Rng(7);
      let yes = 0;
      for (let k = 0; k < 200; k++) {
        const p = { x: at.x + rng.range(-1.5 * r, 1.5 * r), y: rng.range(-20, 20), z: at.z + rng.range(-1.5 * r, 1.5 * r) };
        expect(inShrineQuiet(plain, p, r)).toBe(was(p, r));
        if (was(p, r)) yes++;
      }
      expect([yes > 20, yes < 180]).toEqual([true, true]);
    });
    it(`${name} in the boxes of one that names them, and not a step outside, within the old radius`, () => {
      expect(inShrineQuiet(boxed, { x: 43.9, y: 0, z: 41.9 }, r)).toBe(true);
      expect(inShrineQuiet(boxed, { x: 44.2, y: 0, z: 40 }, r)).toBe(false);
      expect(inShrineQuiet(boxed, { x: 40, y: 0, z: 42.2 }, r)).toBe(false);
    });
  }
});
