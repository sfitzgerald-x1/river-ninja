import { describe, expect, it } from 'vitest';
import { FAR_VARIANTS } from './farField';
import { SCRIPTABLE_KEYS, SCRIPT_ACTIONS, codeHeldAt, keyGroups, keyHeldAt, readRunParams, runDeadline } from './params';

const read = (s: string) => readRunParams(new URLSearchParams(s));

describe('perf run timing inputs', () => {
  it('defaults', () => {
    expect(read('run=1')).toEqual({ params: { speed: 9, look: 1, tail: 2, hold: 0, foliage: 0, deadline: null, engage: false, lookYaw: null, census: false, far: 'stock', stand: null, keys: [] }, errors: [], warnings: [] });
    expect(read('run=1&foliage').params.foliage).toBe(1);
    expect(read('run=1&speed=0&tail=0&hold=25&deadline=5&look=0').params).toMatchObject({ speed: 0, look: 0, tail: 0, hold: 25, foliage: 0, deadline: 5 });
    expect(read('run=1&look=today')).toMatchObject({ params: { look: 1 }, errors: [] });
    expect(read('run=1&look=aaa')).toMatchObject({ params: { look: 1 }, errors: [] });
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
    for (const bad of ['KeyR', 'KeyR@x', 'KeyR@-1', 'KeyR@1/0.1', 'KeyR@1/Infinity', '@3', 'KeyRR@3', 'Tab@1', 'KeyC@1', 'KeyR@1,', ',KeyR@1', 'KeyR@1,,KeyX@2'])
      expect(readRunParams(new URLSearchParams(`keys=${encodeURIComponent(bad)}`)).errors, bad).toHaveLength(1);
  });
  it('presses last 0.15 s, repeating', () => {
    const k = { code: 'KeyR', at: 2, every: 3 };
    expect([1.9, 2, 2.1, 2.2, 5.05, 5.2].map((t) => keyHeldAt(k, t))).toEqual([false, true, true, false, true, false]);
    expect(keyHeldAt({ code: 'KeyX', at: 5, every: null }, 8.05)).toBe(false);
  });
});

describe('key script codes and overlaps', () => {
  const src = Object.values(import.meta.glob('../core/input.ts', { query: '?raw', import: 'default', eager: true }))[0] as string;
  const block = (name: string) => src.slice(src.indexOf(`const ${name}`), src.indexOf('};', src.indexOf(`const ${name}`)));
  it('every scriptable code is a held game binding (not pause / debug / a toggle) with the action the game gives it', () => {
    const keymap = block('KEYMAP');
    for (const code of SCRIPTABLE_KEYS) {
      const m = new RegExp(`\\b${code}: '([a-z0-9]+)'`).exec(keymap);
      expect(m, code).not.toBeNull();
      expect(['pause', 'debug']).not.toContain(m![1]);
      expect(SCRIPT_ACTIONS[code], code).toBe(m![1]);
      expect(block('TOGGLES')).not.toContain(code);
    }
  });
  it('aliases of one action (KeyW + ArrowUp → forward) merge into one key state: no early release', () => {
    const g = keyGroups([{ code: 'KeyW', at: 0, every: null }, { code: 'ArrowUp', at: 0.1, every: null }]);
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ action: 'forward', code: 'KeyW' });
    // KeyW alone would release at 0.15; ArrowUp holds forward to 0.25
    expect([0, 0.14, 0.16, 0.24, 0.26].map((t) => codeHeldAt(g[0], t))).toEqual([true, true, true, true, false]);
  });
  it('entries for the same code merge into one key state (no early release, one count per rising edge)', () => {
    const g = keyGroups([{ code: 'KeyR', at: 1, every: null }, { code: 'KeyR', at: 1.1, every: null }, { code: 'KeyX', at: 1, every: null }]);
    expect(g.map((x) => x.code)).toEqual(['KeyR', 'KeyX']);
    expect(g.map((x) => x.action)).toEqual(['ability2', 'ability1']);
    const r = g[0];
    // held 1.0 … 1.25 continuously (the first entry's release at 1.15 does not cut the second's hold)
    const states = [0.95, 1, 1.1, 1.16, 1.2, 1.26].map((t) => codeHeldAt(r, t));
    expect(states).toEqual([false, true, true, true, true, false]);
    let edges = 0;
    let prev = false;
    for (let t = 0; t < 2; t += 1 / 60) {
      const h = codeHeldAt(r, t);
      if (h && !prev) edges++;
      prev = h;
    }
    expect(edges).toBe(1);
  });
});

describe('far-ground variant and stand point inputs (ignored when bad, never fatal)', () => {
  it('every valid variant is taken as given; absent is stock', () => {
    for (const v of FAR_VARIANTS) {
      const r = read(`run=1&far=${v}`);
      expect(r.params.far).toBe(v);
      expect([r.errors, r.warnings]).toEqual([[], []]);
    }
    expect(read('run=1').params.far).toBe('stock');
  });
  it('an invalid variant is ignored with a warning (stock), not a startup error', () => {
    for (const bad of ['far=Z', 'far=a', 'far=', 'far=AB']) {
      const r = read(`run=1&${bad}`);
      expect(r.params.far, bad).toBe('stock');
      expect(r.errors, bad).toEqual([]);
      expect(r.warnings, bad).toHaveLength(1);
    }
  });
  it('both stand forms: x,z and x,z,y (spaces allowed)', () => {
    expect(read('hold=5&stand=55,767').params.stand).toEqual({ x: 55, z: 767 });
    expect(read('hold=5&stand=55, 767 ,78').params.stand).toEqual({ x: 55, z: 767, y: 78 });
    expect(read('hold=5&stand=-21.5,204').warnings).toEqual([]);
  });
  it('a malformed or blank stand falls back to the default pose (null) with a warning — a blank token is not 0', () => {
    for (const bad of ['stand=', 'stand=1', 'stand=1,', 'stand=,2', 'stand= ,2', 'stand=1,2,', 'stand=1,2,3,4', 'stand=a,b', 'stand=1,Infinity', 'stand=1e999,2', 'stand=1,2,NaN']) {
      const r = read(`run=1&hold=5&${bad}`);
      expect(r.params.stand, bad).toBeNull();
      expect(r.errors, bad).toEqual([]);
      expect(r.warnings, bad).toHaveLength(1);
    }
  });
});
