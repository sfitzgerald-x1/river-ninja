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
  it('the game turns it on once, before its loop starts; with that call both are on', () => {
    const main = SOURCES['./main.ts'];
    const calls = [...main.matchAll(/\bsetTrueAmbush\(([^;]*)\);/g)];
    expect(calls.map((c) => c[1])).toEqual(['trueAmbushFor(PRACTICE, params)']);
    expect(main.indexOf('loop.start();')).toBeGreaterThan(calls[0].index!);
    setTrueAmbush(trueAmbushFor(false, new URLSearchParams('')));
    expect([WHITE_ARRIVAL.inView, WHITE_AMBUSH.on]).toEqual([true, true]);
  });
  it('?marks=1 brings the drawn marks back in a practice start only', () => {
    const q = (s: string) => new URLSearchParams(s);
    expect([trueAmbushFor(true, q('marks=1')), trueAmbushFor(false, q('marks=1')), trueAmbushFor(true, q('')), trueAmbushFor(true, q('marks=0'))])
      .toEqual([false, true, true, true]);
  });
});
