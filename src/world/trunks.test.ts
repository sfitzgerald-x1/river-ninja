import { expect, it } from 'vitest';
import { TRUNK_BASE_RADII, TRUNK_COLUMN_HEIGHT, trunkBaseRadius, trunkVariantIndex } from './trunks';

it("World Art's trunk spec: variant index, radii by variant × scale, 0.30 × scale for a great tree, none for bamboo", () => {
  for (const seed of [0, 1, 7919, 123456789, -5, 2 ** 31 - 1]) expect([0, 1, 2]).toContain(trunkVariantIndex(seed));
  expect(trunkVariantIndex(7919)).toBe((Math.imul(7919 ^ (7919 >>> 16), 0x45d9f3b) >>> 10) % 3);
  for (const seed of [3, 7919, 15838]) expect(trunkBaseRadius('blossom', 2, seed)).toBeCloseTo(TRUNK_BASE_RADII[trunkVariantIndex(seed)] * 2, 3);
  expect(trunkBaseRadius('blossom', 1.5, 3, 'great-tree')).toBeCloseTo(0.45, 3);
  expect(trunkBaseRadius('bamboo', 1, 3)).toBeNull();
  expect(TRUNK_COLUMN_HEIGHT).toBe(1.8);
});
