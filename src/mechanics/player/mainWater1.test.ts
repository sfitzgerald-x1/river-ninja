// MEASURING ONLY, NEVER MERGED: main's own returns from water and pits, seed 1: does one land behind something shut?
import { it } from 'vitest';
import { mainWater } from './netCompare';
it('seed 1', () => mainWater(1), 3_000_000);
