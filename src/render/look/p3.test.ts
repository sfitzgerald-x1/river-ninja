import { describe, expect, it } from 'vitest';
import { RICHER_KEY, richerColours, saveRicherColours } from './p3';

function memory() {
  const map = new Map<string, string>();
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
}

describe('richer colours', () => {
  it('are on for whoever never chose, and a choice is remembered both ways', () => {
    const storage = memory();
    expect(richerColours(storage)).toBe(true);
    saveRicherColours(false, storage);
    expect(storage.getItem(RICHER_KEY)).toBe('off');
    expect(richerColours(storage)).toBe(false);
    saveRicherColours(true, storage);
    expect(richerColours(storage)).toBe(true);
  });

  it('are on where the browser stores nothing or refuses', () => {
    const refuses = { getItem: () => { throw Error('blocked'); }, setItem: () => { throw Error('blocked'); } };
    expect(richerColours(null)).toBe(true);
    expect(richerColours(refuses)).toBe(true);
    expect(() => saveRicherColours(false, refuses)).not.toThrow();
  });
});
