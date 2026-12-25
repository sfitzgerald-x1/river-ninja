import { describe, expect, it } from 'vitest';
import { PACE_30, paceOn } from './paceOn';

const visit = () => {
  const kept = new Map<string, string>();
  return () => ({ getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
};
const PHONE = true, DESKTOP = false;

describe('paceOn', () => {
  it('a phone gets 30 even pictures without anything in the address, a desktop does not', () => {
    expect(paceOn('', PHONE, visit())).toBe(PACE_30);
    expect(paceOn('?stats=1', PHONE, visit())).toBe(PACE_30);
    expect(paceOn('', DESKTOP, visit())).toBeNull();
    expect(paceOn('?stats=1', DESKTOP, visit())).toBeNull();
  });
  it('pace=off wins on a phone, also after the game has started itself anew, until pace=30 asks for it again', () => {
    for (const off of ['?pace=off', '?pace=0']) {
      const v = visit();
      expect(paceOn(off, PHONE, v), off).toBeNull();
      expect(paceOn('', PHONE, v), off).toBeNull();
      expect(paceOn('?pace=30', PHONE, v), off).toBe(PACE_30);
      expect(paceOn('', PHONE, v), off).toBe(PACE_30);
    }
  });
  it('a desktop has it only if asked, for the visit, and pace=off ends it', () => {
    const v = visit();
    expect(paceOn('?stats=1&pace=30', DESKTOP, v)).toBe(PACE_30);
    expect(paceOn('', DESKTOP, v)).toBe(PACE_30);
    expect(paceOn('?pace=off', DESKTOP, v)).toBeNull();
    expect(paceOn('', DESKTOP, v)).toBeNull();
  });
  it('knows no other pace: then each device has its own', () => {
    for (const s of ['?pace=60', '?pace=1', '?pace=', '?pace=abc']) {
      expect(paceOn(s, DESKTOP, visit()), s).toBeNull();
      expect(paceOn(s, PHONE, visit()), s).toBe(PACE_30);
    }
  });
  it('works where nothing can be kept', () => {
    const none = () => { throw new Error('no storage'); };
    expect(paceOn('?pace=30', DESKTOP, none)).toBe(PACE_30);
    expect(paceOn('', DESKTOP, none)).toBeNull();
    expect(paceOn('', PHONE, none)).toBe(PACE_30);
    expect(paceOn('?pace=off', PHONE, none)).toBeNull();
  });
});
