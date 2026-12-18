import { describe, expect, it } from 'vitest';
import { snowAt } from './snow';

const lvl = (snow?: { line: number; full: number }) => ({ backdrop: { paper: '', ink: '', wash: '', accent: '', sunDir: { x: 0, y: 1, z: 0 }, fog: 0, seed: 1, snow } });

describe('snowAt', () => {
  it('is 0 without a snow band, and for a degenerate band', () => {
    expect(snowAt(lvl(), 100)).toBe(0);
    expect(snowAt(lvl({ line: 40, full: 40 }), 100)).toBe(0);
    expect(snowAt(lvl({ line: 60, full: 40 }), 100)).toBe(0);
  });
  it('ramps linearly from the snow line to full intensity, clamped', () => {
    const l = lvl({ line: 40, full: 60 });
    expect(snowAt(l, 0)).toBe(0);
    expect(snowAt(l, 40)).toBe(0);
    expect(snowAt(l, 50)).toBeCloseTo(0.5);
    expect(snowAt(l, 60)).toBe(1);
    expect(snowAt(l, 90)).toBe(1);
  });
  it('returns 0, never NaN, for non-finite heights or band endpoints', () => {
    const l = lvl({ line: 40, full: 60 });
    expect(snowAt(l, NaN)).toBe(0);
    expect(snowAt(l, Infinity)).toBe(0);
    expect(snowAt(l, -Infinity)).toBe(0);
    expect(snowAt(lvl({ line: NaN, full: 60 }), 50)).toBe(0);
    expect(snowAt(lvl({ line: 40, full: Infinity }), 50)).toBe(0);
    expect(snowAt(lvl({ line: -Infinity, full: 60 }), 50)).toBe(0);
    expect(snowAt(lvl({ line: -Infinity, full: Infinity }), 50)).toBe(0);
  });
});
