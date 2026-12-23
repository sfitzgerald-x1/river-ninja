// MEASURING ONLY, NEVER MERGED: the return fix (this branch's own player and motor): every return from water and pits, seed 3
import { it } from 'vitest';
import { mainWater } from './netCompare';
it('seed 3', () => mainWater(3, 'fix'), 3_000_000);
