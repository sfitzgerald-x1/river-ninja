import { it, expect } from 'vitest';
import { chooseLook } from './choice';

it('keeps a cold Today boot on touch-first devices unless explicitly selected', () => {
  for (const q of ['', 'tier=high', 'look=today&tier=high&fx=grade', 'look=1'])
    expect(chooseLook(new URLSearchParams(q), true)).toBe(false);
  for (const coarse of [true, false]) {
    expect(chooseLook(new URLSearchParams('look=aaa'), coarse)).toBe(true);
    expect(chooseLook(new URLSearchParams('look=today'), coarse)).toBe(false);
  }
});

it('keeps initial desktop rollout opt-in', () => {
  expect(chooseLook(new URLSearchParams(), false)).toBe(false);
});
