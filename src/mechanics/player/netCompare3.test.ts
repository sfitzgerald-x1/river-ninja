// MEASURING ONLY, NEVER MERGED: seed 3 of the third net's comparison with main (netCompare.ts).
import { it } from 'vitest';
import { compareNet, compareWater } from './netCompare';

it('water and pits, seed 3', () => compareWater(3), 3_000_000);
it('the net round every top, seed 3', () => compareNet(3), 3_400_000);
