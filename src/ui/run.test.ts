import { describe, expect, it, vi } from 'vitest';
import { clock, inscription, results, RunInk } from './run';

function paper() {
  const lines: string[] = [];
  const c = new Proxy({ globalAlpha: 1, fillText: (s: string) => lines.push(s) }, {
    get: (o, k) => Reflect.get(o, k) ?? (() => {}),
  }) as unknown as CanvasRenderingContext2D;
  return { c, lines };
}

describe('four-boss scroll', () => {
  it('rounds once across minute boundaries and never wraps a long run at 60 minutes', () => {
    expect(clock(59.9999, true)).toBe('01:00.000');
    expect(clock(60.014, true)).toBe('01:00.014');
    expect(clock(3601)).toBe('60:01');
  });
  it('keeps the supplied order for ties and marks the ranked run only once', () => {
    const { c, lines } = paper();
    const scores = [{ time: 90, kills: 10 }, { time: 90, kills: 22 }];
    results(c, 1280, 720, { won: true, time: 90, kills: 22, reached: 4, scores, place: 2 });
    expect(lines.filter(v => v === 'YOU')).toHaveLength(1);
    expect(lines.indexOf('10')).toBeLessThan(lines.indexOf('YOU'));
    expect(lines.indexOf('22')).toBeGreaterThan(lines.indexOf('YOU'));
  });
  it('shows progress and no rank on death even when the board is empty', () => {
    const { c, lines } = paper();
    results(c, 390, 844, { won: false, time: 85, kills: 9, reached: 3, scores: [] });
    expect(lines).toContain('REACHED BOSS  III'); expect(lines).not.toContain('YOU');
    expect(lines.some(v => v.includes('first time'))).toBe(true);
  });
  it('uses the supplied clock, rounds cooldowns up, and reveals the earned key only after unlock', () => {
    const { c, lines } = paper(), ink = new RunInk();
    const skills = [true, true, false].map((unlocked, i) => ({ unlocked, cooldown: i === 1 ? 4.1 : 0, cooldownMax: 8 }));
    ink.unlock(1); ink.update(0.5); ink.draw(c, 1280, 720, 1, 98.4, 13, skills);
    expect(lines).toContain('01:38'); expect(lines).toContain('13 kills');
    expect(lines).toContain('V'); expect(lines).toContain('G'); expect(lines).toContain('5');
    expect(lines).not.toContain('Z'); expect(lines).toContain('NEW ABILITY');
    ink.clear(); lines.length = 0; ink.draw(c, 1280, 720, 1, 0, 0);
    expect(lines).toEqual(['00:00', '0 kills']);
  });
  it('times out both the intro and unlock brush strokes', () => {
    const { c } = paper(); c.save = vi.fn();
    inscription(c, 1200, 800, 5, 0, 'Bandit King');
    inscription(c, 1200, 800, 5, 0, '', '1');
    expect(c.save).not.toHaveBeenCalled();
  });
});
