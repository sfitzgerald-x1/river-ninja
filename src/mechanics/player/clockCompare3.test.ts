// MEASURING ONLY, NEVER MERGED: seed 3 of the rescue clock's comparison with main (clockCompare.ts).
import { it } from 'vitest';
import { compareNet, compareWater } from './clockCompare';

it('water and pits, seed 3', () => compareWater(3), 3_000_000);
it('the net round every top, seed 3', () => compareNet(3), 3_400_000);
