import { describe, expect, it } from 'vitest';
import { DEBUG_PARAMS, debugAllowed, gatedParams } from './debugGate';

describe('debug gate (the deployed site ignores debug parameters and the menu)', () => {
  it('allows debug only in the dev server or a VITE_DEBUG=1 build', () => {
    expect(debugAllowed({ DEV: true })).toBe(true);
    expect(debugAllowed({ DEV: false, VITE_DEBUG: '1' })).toBe(true);
    expect(debugAllowed({ DEV: false })).toBe(false);
    expect(debugAllowed({ DEV: false, VITE_DEBUG: '0' })).toBe(false);
  });

  it('a production build strips every debug parameter and keeps the rest', () => {
    const all = DEBUG_PARAMS.map((k) => `${k}=1`).join('&');
    const q = gatedParams(`?${all}&seed=3&level=journey&newrun`, false);
    for (const k of DEBUG_PARAMS) expect(q.has(k)).toBe(false);
    expect(q.get('seed')).toBe('3');
    expect(q.get('level')).toBe('journey');
    expect(q.has('newrun')).toBe(true);
  });

  it('a debug build keeps them', () => {
    const q = gatedParams('?at=boss2&skip=1&bosshp=1&debug', true);
    expect(q.get('at')).toBe('boss2');
    expect(q.get('skip')).toBe('1');
    expect(q.get('bosshp')).toBe('1');
    expect(q.has('debug')).toBe(true);
  });
});
