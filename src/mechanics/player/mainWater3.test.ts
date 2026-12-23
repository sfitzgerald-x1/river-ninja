// MEASURING ONLY, NEVER MERGED: main's own returns from water and pits, seed 3: does one land behind something shut?
import { it } from 'vitest';
import { mainWater } from './netCompare';
it('seed 3', () => mainWater(3), 3_000_000);
