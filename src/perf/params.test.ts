import { describe, expect, it } from 'vitest';
import { keyHeldAt, readRunParams, runDeadline } from './params';

const read = (s: string) => readRunParams(new URLSearchParams(s));

describe('perf run timing inputs', () => {
  it('defaults', () => {
    expect(read('run=1')).toEqual({ params: { speed: 9, look: 1, tail: 2, hold: 0, foliage: 0, deadline: null, engage: false, keys: [] }, errors: [] });
    expect(read('run=1&foliage').params.foliage).toBe(1);
    expect(read('run=1&speed=0&tail=0&hold=25&deadline=5&look=0').params).toMatchObject({ speed: 0, look: 0, tail: 0, hold: 25, foliage: 0, deadline: 5 });
  });
  it('rejects non-finite and out-of-range values instead of carrying a NaN', () => {
    for (const bad of ['tail=oops', 'speed=NaN', 'hold=Infinity', 'deadline=0', 'deadline=-3', 'deadline=Infinity', 'look=', 'speed=-1', 'foliage=x', 'tail=1e999']) {
      const r = read(`run=1&${bad}`);
      expect(r.errors, bad).toHaveLength(1);
      expect(r.errors[0]).toContain(bad.split('=')[0]);
      for (const v of Object.values(r.params)) if (typeof v === 'number') expect(Number.isFinite(v), bad).toBe(true);
    }
    expect(read('tail=oops&speed=x').errors).toHaveLength(2);
  });
  it('the deadline is always finite', () => {
    const p = read('run=1&speed=0').params;
    expect(runDeadline(p, 400)).toBe(Math.min(1800, 400 / 0.5 + 2 + 60));
    expect(runDeadline(read('hold=25').params, 0)).toBe(85);
    expect(runDeadline(read('deadline=7').params, 1e9)).toBe(7);
    expect(runDeadline(p, 1e12)).toBe(1800);
  });
  it('a huge but finite explicit or hold deadline is capped in seconds before any conversion (no Infinity ms)', () => {
    for (const q of ['run=1&speed=0&deadline=1e308', 'run=1&hold=1e308', 'run=1&deadline=99999']) {
      const r = read(q);
      expect(r.errors, q).toEqual([]);
      const d = runDeadline(r.params, 400);
      expect(d, q).toBe(1800);
      expect(Number.isFinite(d * 1000), q).toBe(true);
    }
  });
});

describe('scripted key presses', () => {
  it('parses Code@t[/every] and rejects bad items', () => {
    const r = readRunParams(new URLSearchParams('keys=KeyR@2/3,KeyX@5'));
    expect(r.errors).toEqual([]);
    expect(r.params.keys).toEqual([{ code: 'KeyR', at: 2, every: 3 }, { code: 'KeyX', at: 5, every: null }]);
    for (const bad of ['KeyR', 'KeyR@x', 'KeyR@-1', 'KeyR@1/0.1', 'KeyR@1/Infinity', '@3']) expect(readRunParams(new URLSearchParams(`keys=${bad}`)).errors, bad).toHaveLength(1);
  });
  it('presses last 0.15 s, repeating', () => {
    const k = { code: 'KeyR', at: 2, every: 3 };
    expect([1.9, 2, 2.1, 2.2, 5.05, 5.2].map((t) => keyHeldAt(k, t))).toEqual([false, true, true, false, true, false]);
    expect(keyHeldAt({ code: 'KeyX', at: 5, every: null }, 8.05)).toBe(false);
  });
});
