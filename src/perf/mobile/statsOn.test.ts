import { describe, expect, it } from 'vitest';
import { statsOn } from './statsOn';

const visit = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};

describe('statsOn', () => {
  it('is off for everybody who does not ask', () => {
    expect(statsOn('', visit)).toBe(false);
    expect(statsOn('?seed=4&debug', visit)).toBe(false);
  });
  it('stays for the visit once asked for, until it is switched off', () => {
    const v = visit(), at = () => v;
    expect(statsOn('?stats=1', at)).toBe(true);
    expect(statsOn('?newrun=1', at)).toBe(true);
    expect(statsOn('?stats=0', at)).toBe(false);
    expect(statsOn('', at)).toBe(false);
  });
  it('works where the browser keeps nothing', () => {
    const none = () => { throw new Error('denied'); };
    expect(statsOn('?stats=1', none)).toBe(true);
    expect(statsOn('', none)).toBe(false);
  });
});
