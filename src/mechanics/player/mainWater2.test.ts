// MEASURING ONLY, NEVER MERGED: main's own returns from water and pits, seed 2: does one land behind something shut?
import { it } from 'vitest';
import { mainWater } from './netCompare';
it('seed 2', () => mainWater(2), 3_000_000);
