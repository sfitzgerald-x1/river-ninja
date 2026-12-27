import { describe, expect, it } from 'vitest';
import { actionOpacity, victoryLayout, VICTORY_IN } from './victory';
import { VICTORY_LOCK, victoryReveal } from './victoryActions';
import type { RunView } from '../core/contract';

const entry = { at: 0, time: 2898.767, kills: 162, bosses: 4, deaths: 0, completed: true };
const clear = (rank: number | null, count: number): RunView => ({
  state: 'won',
  ...entry,
  result: entry,
  rank,
  leaderboard: Array(count).fill(entry),
});

describe('victory reveal', () => {
  it.each(['keydown', 'pointerdown', 'click'])('swallows every %s for two seconds; a fresh press then works', type => {
    const page = new EventTarget();
    const reveal = victoryReveal(page, false, 100);
    let actions = 0;
    const press = (repeat = false) => page.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { repeat }));
    page.addEventListener(type, e => { if (!(e as KeyboardEvent).repeat) actions++; });
    expect(reveal.age(500)).toBeCloseTo(0.4);
    for (let i = 0; i < 12; i++) expect(press(type === 'keydown' && i % 2 === 0)).toBe(false); // still striking after the last blow
    expect(reveal.age(501)).toBeCloseTo(0.401); // and no press hurries the picture along
    expect(reveal.locked(100 + VICTORY_LOCK * 1000 - 1)).toBe(true);
    expect(reveal.locked(100 + VICTORY_LOCK * 1000)).toBe(false);
    expect(VICTORY_LOCK).toBeGreaterThan(VICTORY_IN); // the whole score stands before anything can be pressed
    reveal.release();
    if (type === 'keydown') press(true);
    expect(actions).toBe(0);
    press();
    expect(actions).toBe(1);
  });

  it('finishes in under two seconds, immediately with reduced motion', () => {
    const page = new EventTarget();
    for (const reduced of [true, false]) {
      const reveal = victoryReveal(page, reduced, 100);
      expect(actionOpacity(reveal.age(100))).toBe(reduced ? 1 : 0);
      expect(actionOpacity(reveal.age(1900))).toBe(1);
      expect(reveal.locked(1900)).toBe(true); // reduced motion shows it at once, but locks it just as long
      reveal.release();
    }
  });
});

describe('centred victory column', () => {
  for (const [w, h] of [
    [1920, 1080],
    [1280, 720],
    [390, 844],
    [844, 390],
    [320, 568],
    [568, 320],
  ]) {
    it(`keeps a top five plus the current run above the controls at ${w}×${h}`, () => {
      for (const [rank, count, visible] of [
        [1, 1, 1],
        [3, 5, 5],
        [5, 10, 5],
        [8, 10, 6],
        [null, 10, 6],
      ] as const) {
        const layout = victoryLayout(w, h, clear(rank, count), w < 900);
        expect(layout.n).toBe(visible);
        expect(layout.top).toBeGreaterThan(0);
        expect(layout.pitch).toBeGreaterThanOrEqual(14);
        expect(layout.controls).toBeGreaterThan(layout.top + layout.hero + layout.header + layout.pitch * visible);
        expect(layout.button).toBeGreaterThanOrEqual(48);
        expect(layout.controls + layout.button).toBeLessThan(h);
      }
    });
  }
});
