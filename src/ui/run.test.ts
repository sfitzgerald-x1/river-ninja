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
  it('prints only the finished score on an unranked victory, even if the running totals differ', () => {
    const { c, lines } = paper();
    const result = { time: 90.03, kills: 22, bosses: 4, completed: true, at: 0 };
    results(c, 1280, 720, { state: 'won', time: 90, kills: 21, bosses: 3, result, rank: null });
    expect(lines).toEqual(['Victory', '01:30.030', '22 kills   ·   4/4 bosses defeated', 'No deaths', expect.stringContaining('New run')]);
  });
  it.each([0, 2, 3])('reports %i actual defeats on a failed run, not the next encounter', bosses => {
    const { c, lines } = paper();
    results(c, 390, 844, { state: 'dead', time: 85, kills: 9, bosses, rank: null });
    expect(lines).toEqual(['Defeated', '01:25.000', `9 kills   ·   ${bosses}/4 bosses defeated`, expect.stringContaining('New run')]);
  });
  it.each([[1280, 720], [960, 540], [844, 390], [390, 844], [320, 568]])('keeps text clear of the DOM link at %i×%i', (w, h) => {
    const { c } = paper();
    const stack: number[][] = [];
    let y = 0, scale = 1;
    c.save = () => { stack.push([y, scale]); }; c.restore = () => { [y, scale] = stack.pop()!; };
    c.translate = (_, dy) => { y += dy * scale; }; c.scale = (_, sy) => { scale *= sy; };
    c.fillText = (text, _, dy) => {
      const baseline = y + dy * scale;
      if (text.includes('New run')) expect(baseline - 18 * scale).toBeGreaterThan(h * 0.84);
      else expect(baseline + 14 * scale).toBeLessThan(h * 0.84 - (w < 460 ? 90 : 48));
    };
    results(c, w, h, { state: 'won', time: 85, kills: 9, bosses: 4 });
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
