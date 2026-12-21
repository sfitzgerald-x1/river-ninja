import { describe, expect, it } from 'vitest';
import { installMemoryStorage, MemoryStorage } from './memoryStorage';

describe('perf runs never write the player save: an in-memory localStorage', () => {
  it('behaves as Storage and keeps nothing outside itself', () => {
    const s = new MemoryStorage();
    expect(s.getItem('a')).toBeNull();
    s.setItem('a', '1');
    s.setItem('b', '2');
    expect([s.length, s.getItem('a'), s.key(1)]).toEqual([2, '1', 'b']);
    s.removeItem('a');
    expect(s.getItem('a')).toBeNull();
    s.clear();
    expect(s.length).toBe(0);
  });
  it("shadows a window-like object's localStorage: the real one is never written", () => {
    const real = new MemoryStorage();
    const win = Object.create({ get localStorage() { return real; } }) as { localStorage: Storage };
    const mem = installMemoryStorage(win)!;
    expect(mem).not.toBeNull();
    win.localStorage.setItem('river-ninja.run.journey.1', '{}');
    expect(real.length).toBe(0);
    expect(mem.getItem('river-ninja.run.journey.1')).toBe('{}');
  });
  it('reports failure when the property cannot be replaced', () => {
    const win = {};
    Object.defineProperty(win, 'localStorage', { value: new MemoryStorage(), configurable: false, writable: false });
    expect(installMemoryStorage(win)).toBeNull();
  });
});
