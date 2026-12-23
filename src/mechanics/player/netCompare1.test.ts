// MEASURING ONLY, NEVER MERGED: seed 1 of the third net's comparison with main (netCompare.ts).
import { it } from 'vitest';
import { compareNet, compareWater } from './netCompare';

it('water and pits, seed 1', () => compareWater(1), 3_000_000);
it('the net round every top, seed 1', () => compareNet(1), 3_400_000);
