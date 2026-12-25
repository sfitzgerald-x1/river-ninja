import { describe, expect, it } from 'vitest';
import { PACE_30, paceOn } from './paceOn';

const visit = () => {
  const kept = new Map<string, string>();
  return () => ({ getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
};

describe('paceOn', () => {
  it('is off unless asked for, stays for the visit, and ends with pace=0', () => {
    const v = visit();
    expect(paceOn('', v)).toBeNull();
    expect(paceOn('?stats=1&pace=30', v)).toBe(PACE_30);
    expect(paceOn('', v)).toBe(PACE_30);
    expect(paceOn('?pace=0', v)).toBeNull();
    expect(paceOn('', v)).toBeNull();
  });
  it('knows no other pace, and works where nothing can be kept', () => {
    for (const s of ['?pace=60', '?pace=1', '?pace=', '?pace=abc']) expect(paceOn(s, visit()), s).toBeNull();
    const none = () => { throw new Error('no storage'); };
    expect(paceOn('?pace=30', none)).toBe(PACE_30);
    expect(paceOn('', none)).toBeNull();
  });
});
