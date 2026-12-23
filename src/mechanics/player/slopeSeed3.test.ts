// MEASURING ONLY, NEVER MERGED: the slope cure on seed 3 (slopeSeeds.ts).
import { expect, it } from 'vitest';
import { newGround, secondLook } from './slopeSeeds';

it('seed 3: the new ground, and the second look from every spot with higher ground near', () => {
  const list = newGround(3);
  expect(list.length).toBeGreaterThan(0);
  secondLook(3, list);
}, 3_400_000);
