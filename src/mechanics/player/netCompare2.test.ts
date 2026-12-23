// MEASURING ONLY, NEVER MERGED: seed 2 of the third net's comparison with main (netCompare.ts).
import { it } from 'vitest';
import { compareNet, compareWater } from './netCompare';

it('water and pits, seed 2', () => compareWater(2), 3_000_000);
it('the net round every top, seed 2', () => compareNet(2), 3_400_000);
