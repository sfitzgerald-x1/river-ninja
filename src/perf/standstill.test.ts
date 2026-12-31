import { afterEach, expect, it, vi } from 'vitest';
import { atStandstill, moved } from './standstill';

afterEach(() => { vi.useRealTimers(); });

it('gives a wait up after 15 s without a move, however long it has gone on, and not once it is called off', () => {
  vi.useFakeTimers();
  const end = vi.fn(), never = vi.fn(), off = atStandstill(15_000, never);
  atStandstill(15_000, end);
  for (let s = 0; s < 60; s += 10) { vi.advanceTimersByTime(10_000); moved(); }
  expect(end).not.toHaveBeenCalled();
  off();
  vi.advanceTimersByTime(15_000);
  expect(end).not.toHaveBeenCalled(); // (the tick after the last move still saw it)
  vi.advanceTimersByTime(500);
  expect(end).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(60_000);
  expect(end).toHaveBeenCalledOnce();
  expect(never).not.toHaveBeenCalled();
});
