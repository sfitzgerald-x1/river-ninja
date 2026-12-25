import { expect, it } from 'vitest';
import { remember } from './recent';

it('keeps the recent moments and lets go of the old ones, however many ids come by', () => {
  const m = new Map<number, number>();
  for (let id = 0; id < 5000; id++) { remember(m, id, id * 0.1, id * 0.1, 1); expect(m.size).toBeLessThanOrEqual(12); }
  expect(m.get(4999)).toBeCloseTo(499.9, 9);
  expect(m.has(4995)).toBe(true);
  expect(m.has(4000)).toBe(false);
});

it('replaces the moment of an id it has, and keeps one still to come', () => {
  const m = new Map<number, number>();
  remember(m, 7, 3.5, 3, 1);
  remember(m, 8, 4, 4, 1);
  remember(m, 7, 4.2, 4.2, 1);
  expect([...m].sort()).toEqual([[7, 4.2], [8, 4]]);
});
