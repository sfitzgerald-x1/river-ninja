import { afterEach, describe, expect, it } from 'vitest';
import { WHITE_ARRIVAL } from '../mechanics/phantom/appear';
import { WHITE_AMBUSH } from '../render/vfx/whiteAmbush';
import { setTrueAmbush, trueAmbushFor } from './whiteAmbush';

const SOURCES = import.meta.glob('../**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
/** The game's own code: no tests, test kits, benches or POC pages (`./` is src/game, `../` is src). */
const shipped = () => Object.entries(SOURCES).filter(([f]) => !/\.test\.ts$|testkit|kit\.ts$|^\.\.\/(poc|perf)\//.test(f));
const SETS = /\bWHITE_ARRIVAL\s*\.\s*inView\s*=(?!=)|\bWHITE_AMBUSH\s*\.\s*on\s*=(?!=)/;

afterEach(() => setTrueAmbush(false));

describe('the white ninjas\' true ambush', () => {
  it('sets both halves together, never one alone', () => {
    for (const on of [true, false, true]) {
      setTrueAmbush(on);
      expect([WHITE_ARRIVAL.inView, WHITE_AMBUSH.on]).toEqual([on, on]);
    }
  });
  it('nothing else in the game sets either switch', () => {
    expect(shipped().filter(([, s]) => SETS.test(s)).map(([f]) => f)).toEqual(['./whiteAmbush.ts']);
  });
  it('the game sets it once, before its loop starts; in an ordinary run both halves are off until the hunters come', () => {
    const main = SOURCES['./main.ts'];
    const calls = [...main.matchAll(/\bsetTrueAmbush\(([^;]*)\);/g)];
    expect(calls.map((c) => c[1])).toEqual(['trueAmbushFor(PRACTICE, params)']);
    expect(main.indexOf('loop.start();')).toBeGreaterThan(calls[0].index!);
    setTrueAmbush(trueAmbushFor(false, new URLSearchParams('')));
    expect([WHITE_ARRIVAL.inView, WHITE_AMBUSH.on]).toEqual([false, false]);
  });
  it('?ambush=1 turns it on in a practice start only', () => {
    const q = (v: string) => new URLSearchParams(v);
    expect([trueAmbushFor(true, q('ambush=1')), trueAmbushFor(false, q('ambush=1')), trueAmbushFor(true, q('')), trueAmbushFor(true, q('ambush=0'))])
      .toEqual([true, false, false, false]);
  });
});
