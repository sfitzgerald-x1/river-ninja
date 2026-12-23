// MEASURING ONLY, NEVER MERGED: seed 2 of the rescue clock's comparison with main (clockCompare.ts).
import { it } from 'vitest';
import { compareNet, compareWater } from './clockCompare';

it('water and pits, seed 2', () => compareWater(2), 3_000_000);
it('the net round every top, seed 2', () => compareNet(2), 3_400_000);
