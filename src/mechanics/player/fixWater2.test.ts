// MEASURING ONLY, NEVER MERGED: the return fix (this branch's own player and motor): every return from water and pits, seed 2
import { it } from 'vitest';
import { mainWater } from './netCompare';
it('seed 2', () => mainWater(2, 'fix'), 3_000_000);
