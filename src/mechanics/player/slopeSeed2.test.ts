// MEASURING ONLY, NEVER MERGED: the slope cure on seed 2 (slopeSeeds.ts).
import { expect, it } from 'vitest';
import { newGround, secondLook } from './slopeSeeds';

it('seed 2: the new ground, and the second look from every spot with higher ground near', () => {
  const list = newGround(2);
  expect(list.length).toBeGreaterThan(0);
  secondLook(2, list);
}, 3_400_000);
