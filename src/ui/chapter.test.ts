import { expect, it } from 'vitest';
import { results } from './run';
import type { RunResult, RunView } from '../core/contract';

/** A canvas that records every fillText. */
function paper() {
  const texts: string[] = [];
  const state = { globalAlpha: 1, fillStyle: '' as unknown, strokeStyle: '' as unknown };
  const c = new Proxy(state as Record<string, unknown>, {
    get(t, k) {
      if (k === 'fillText') return (s: string) => texts.push(s);
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (k === 'measureText') return () => ({ width: 100 });
      return Reflect.get(t, k) ?? (() => {});
    },
    set(t, k, v) { t[k as string] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { c, texts };
}
const won = (bosses: number, deaths = 0): RunView => {
  const result = { time: 754.2, kills: 41, bosses, deaths, completed: true } as RunResult;
  return { state: 'won', time: 754.2, kills: 41, bosses, deaths, result } as RunView;
};

it('titles a finished chapter "To be continued" and names the boss behind the shut door, keeping the score', () => {
  for (const [w, h, touch] of [[1280, 720, false], [390, 844, true]] as const) {
    const { c, texts } = paper();
    results(c, w, h, won(2), Infinity, 0, touch);
    expect(texts).toContain('To be continued');
    expect(texts).not.toContain('Victory');
    if (touch) expect(texts).toEqual(expect.arrayContaining(['The Hollow Ronin awaits —', 'the rest of the mountain is coming']));
    else expect(texts).toContain('The Hollow Ronin awaits — the rest of the mountain is coming');
    expect(texts.some(t => t.includes('41 kills') && t.includes('2/4 bosses defeated'))).toBe(true);
    expect(texts.some(t => t.includes('12:34'))).toBe(true);
    expect(texts).toContain('No deaths');
    expect(texts.some(t => t.includes(touch ? 'Tap for a new run' : 'New run'))).toBe(true);
  }
  const one = paper(); results(one.c, 1280, 720, won(1, 3)); // after the King: the Empress waits
  expect(one.texts).toContain('The Dragon Empress awaits — the rest of the mountain is coming');
  expect(one.texts).toContain('3 deaths');
});

it('leaves a full run (all four bosses) exactly as before', () => {
  const { c, texts } = paper();
  results(c, 1280, 720, won(4));
  expect(texts).toContain('Victory');
  expect(texts).not.toContain('To be continued');
  expect(texts.some(t => t.includes('awaits'))).toBe(false);
});
