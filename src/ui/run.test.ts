import { describe, expect, it, vi } from 'vitest';
import { clock, FALLEN_IN, inscription, results, RunInk } from './run';
import { ABILITY_ORDER } from '../core/contract';
import { dye } from './crest';

function paper() {
  const lines: string[] = [];
  const c = new Proxy({ globalAlpha: 1, fillText: (s: string) => lines.push(s), createLinearGradient: () => ({ addColorStop() {} }) }, {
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
    const result = { time: 90.03, kills: 22, bosses: 4, completed: true, at: 0, deaths: 0 };
    results(c, 1280, 720, { state: 'won', time: 90, kills: 21, bosses: 3, result, rank: null });
    expect(lines).toEqual(['Victory', '01:30.030', '22 kills   ·   4/4 bosses defeated', 'No deaths', expect.stringContaining('Play again')]);
  });
  it.each([0, 2, 3])('reports %i actual defeats on a failed run, not the next encounter', bosses => {
    const { c, lines } = paper();
    results(c, 390, 844, { state: 'dead', time: 85, kills: 9, bosses, rank: null });
    expect(lines).toEqual(['Fallen', '01:25.000', `9 kills   ·   ${bosses}/4 bosses defeated`, expect.stringContaining('Play again')]);
  });
  it('fades the death screen in over FALLEN_IN with a light veil, but shows victory at once', () => {
    const fills: number[] = [];
    const veil = (age: number, state: 'dead' | 'won') => {
      const { c, lines } = paper(); fills.length = 0;
      c.fillRect = (_x, _y, w) => { if (w === 1280) fills.push(c.globalAlpha); };
      results(c, 1280, 720, { state, time: 85, kills: 9, bosses: 1, rank: null }, age);
      return lines;
    };
    expect(veil(0, 'dead')).toEqual([]); expect(Math.max(...fills)).toBe(0);
    expect(veil(0.45, 'dead')).toEqual(['Fallen']);
    expect(veil(FALLEN_IN, 'dead')).toHaveLength(4);
    // The full-screen wash stays slight (the band behind the text is separate).
    expect(fills[0]).toBeGreaterThanOrEqual(0.25); expect(fills[0]).toBeLessThanOrEqual(0.35);
    expect(veil(0, 'won')).toEqual(['Victory', '01:25.000', '9 kills   ·   1/4 bosses defeated', 'No deaths', expect.stringContaining('Play again')]);
    expect(fills[0]).toBe(0.925);
  });
  it.each([[1280, 720], [960, 540], [844, 390], [390, 844], [320, 568]])('keeps text clear of the DOM link at %i×%i', (w, h) => {
    const { c } = paper();
    const stack: number[][] = [];
    let y = 0, scale = 1;
    c.save = () => { stack.push([y, scale]); }; c.restore = () => { [y, scale] = stack.pop()!; };
    c.translate = (_, dy) => { y += dy * scale; }; c.scale = (_, sy) => { scale *= sy; };
    c.fillText = (text, _, dy) => {
      const baseline = y + dy * scale;
      if (text.includes('Play again')) expect(baseline - 18 * scale).toBeGreaterThan(h * 0.84);
      // Above the share link and the Play again pill over it (style.css: bottom 16% + 3.4em, ~40 px tall).
      else expect(baseline + 14 * scale).toBeLessThan(h * 0.84 - (w < 460 ? 130 : 92));
    };
    results(c, w, h, { state: 'won', time: 85, kills: 9, bosses: 4 });
    results(c, w, h, { state: 'dead', time: 85, kills: 9, bosses: 2 });
  });
  it('uses the supplied clock, rounds cooldowns up, and reveals the earned key only after unlock', () => {
    const { c, lines } = paper(), ink = new RunInk();
    const skills = [true, true, false].map((unlocked, i) => ({ id: ABILITY_ORDER[i], unlocked, cooldown: i === 1 ? 4.1 : 0, cooldownMax: 8 }));
    ink.unlock(1); ink.update(0.5); ink.draw(c, 1280, 720, 1, 98.4, 13, skills);
    expect(lines).toContain('01:38'); expect(lines).toContain('13 kills');
    expect(lines).toContain('X'); expect(lines).toContain('R'); expect(lines).toContain('5');
    expect(lines).not.toContain('F'); expect(lines).toContain('NEW ABILITY');
    ink.clear(); lines.length = 0; ink.draw(c, 1280, 720, 1, 0, 0);
    expect(lines).toEqual(['00:00', '0 kills']);
  });
  it.each([0, 0.5, 1])('shows %s Phase charge separately from Fire pips and active seconds', charges => {
    const { c, lines } = paper(), ink = new RunInk();
    let halves = 0, pips = 0, lit = 0;
    c.arc = (_, y, r, from, to) => {
      if (r === 20 && to - from < Math.PI && c.strokeStyle === dye[2]) halves++;
      if (y === 26 && r === 5) pips++;
      if (y === 26 && r === 3.4) lit++;
    };
    ink.draw(c, 960, 540, 1, undefined, 0, [
      { id: 'berserk', unlocked: true, cooldown: 0, cooldownMax: 30, active: 4.2 },
      { id: 'fire', unlocked: true, cooldown: 6.1, cooldownMax: 7, charges: 2, chargesMax: 3 },
      { id: 'phase', unlocked: true, cooldown: charges === 1 ? 0 : 9, cooldownMax: 10, charges, chargesMax: 1, active: charges ? 0 : 0.3 },
    ]);
    expect(halves).toBe(charges * 2); expect([pips, lit]).toEqual([3, 2]);
    expect(lines).toEqual(charges ? ['5s', 'X', 'R', 'F'] : ['5s', 'X', 'R', '1s', 'F']);
  });
  it('times out both the intro and unlock brush strokes', () => {
    const { c } = paper(); c.save = vi.fn();
    inscription(c, 1200, 800, 5, 0, 'Bandit King');
    inscription(c, 1200, 800, 5, 0, '', '1');
    expect(c.save).not.toHaveBeenCalled();
  });
});

describe('deaths', () => {
  it('prints the real count on a victory, and the "No deaths" flourish only when it is actually 0', () => {
    for (const [deaths, line] of [[0, 'No deaths'], [1, '1 death'], [3, '3 deaths']] as const) {
      const { c, lines } = paper();
      const result = { time: 90, kills: 22, bosses: 4, completed: true, at: 0, deaths };
      results(c, 1280, 720, { state: 'won', time: 90, kills: 22, bosses: 4, result, rank: null });
      expect(lines[3]).toBe(line);
      expect(lines.filter(l => l === 'No deaths').length).toBe(deaths === 0 ? 1 : 0);
    }
    // A victory with no count is deathless (until run resume, a death ends the run): the flourish stays.
    const { c, lines } = paper();
    results(c, 1280, 720, { state: 'won', time: 90, kills: 22, bosses: 4, result: { time: 90, kills: 22, bosses: 4, completed: true, at: 0 }, rank: null });
    expect(lines.filter(l => l === 'No deaths').length).toBe(1);
  });
  it('adds the count to the fallen screen when the run tracks it', () => {
    const { c, lines } = paper();
    results(c, 390, 844, { state: 'dead', time: 85, kills: 9, bosses: 2, rank: null, deaths: 4 });
    expect(lines).toContain('9 kills   ·   2/4 bosses defeated   ·   4 deaths');
  });
  it('shows the running count next to the time and kills: faint at 0, dark red once he has fallen', () => {
    const run = new RunInk();
    const draw = (deaths?: number) => {
      const texts: [string, number, string][] = [];
      const c = new Proxy({ globalAlpha: 1, fillStyle: '', fillText(s: string) { texts.push([s, (this as { globalAlpha: number }).globalAlpha, (this as { fillStyle: string }).fillStyle]); } }, {
        get: (o, k) => Reflect.get(o, k) ?? (() => {}),
      }) as unknown as CanvasRenderingContext2D;
      run.draw(c, 1280, 720, 1, 61, 7, undefined, false, deaths);
      return texts;
    };
    expect(draw().some(([s]) => /death/.test(s))).toBe(false);
    const none = draw(0).find(([s]) => s === '0 deaths')!;
    expect(none[1]).toBeLessThan(0.5);
    const two = draw(2).find(([s]) => s === '2 deaths')!;
    expect(two[1]).toBe(1); expect(two[2]).not.toBe(none[2]);
  });
});

it('shows a locked-power cue under its dial for 1.5 s, at most once per 1.2 s per power', () => {
  const ink = new RunInk();
  expect(ink.lockedCue).toBeUndefined();
  ink.locked('fire');
  expect(ink.lockedCue).toBe('Locked · defeat the Dragon Empress');
  ink.update(0.5); ink.locked('fire'); // repeat within the gap: ignored, the cue keeps counting
  ink.update(1.05);
  expect(ink.lockedCue).toBeUndefined();
  ink.locked('fire');
  expect(ink.lockedCue).toBe('Locked · defeat the Dragon Empress');
  ink.locked('phase'); // another power answers at once
  expect(ink.lockedCue).toBe('Locked · defeat the Hollow Ronin');
  ink.clear();
  expect(ink.lockedCue).toBeUndefined();
});
