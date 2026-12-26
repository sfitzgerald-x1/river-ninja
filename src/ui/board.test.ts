import { describe, expect, it } from 'vitest';
import { clearTime, results, shortDate } from './run';
import { victoryLayout } from './victory';
import type { RunResult, RunView } from '../core/contract';

/** A canvas recording each fillText with its screen position (translate / scale tracked through save / restore). */
function paper() {
  const texts: { s: string; x: number; y: number; style: unknown; k: number; px: number }[] = [];
  let m = { tx: 0, ty: 0, k: 1 };
  const stack: (typeof m)[] = [];
  const state = { globalAlpha: 1, fillStyle: '' as unknown, strokeStyle: '' as unknown };
  const c = new Proxy(state as Record<string, unknown>, {
    get(t, key) {
      if (key === 'save') return () => stack.push({ ...m });
      if (key === 'restore') return () => { m = stack.pop() ?? m; };
      if (key === 'translate') return (x: number, y: number) => { m.tx += m.k * x; m.ty += m.k * y; };
      if (key === 'scale') return (sx: number) => { m.k *= sx; };
      if (key === 'fillText') return (s: string, x: number, y: number) => texts.push({ s, x: m.tx + m.k * x, y: m.ty + m.k * y, style: t.fillStyle, k: m.k, px: m.k * Number(/(\d+(?:\.\d+)?)px/.exec(String(t.font ?? ''))?.[1] ?? 0) });
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (key === 'measureText') return (s: string) => ({ width: s.length * 9 });
      return Reflect.get(t, key) ?? (() => {});
    },
    set(t, key, v) { t[key as string] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { c, texts };
}
const day = new Date(2026, 11, 20, 12).getTime();
const entry = (time: number, kills: number, deaths: number, daysAgo: number): RunResult =>
  ({ time, kills, deaths, bosses: 4, completed: true, at: day - daysAgo * 86_400_000 });
const others = [1302.4, 1344.9, 1391.0, 1455.7, 1502.3, 1567.8, 1611.2, 1689.5, 1744.0, 1802.6].map((t, i) => entry(t, 40 + i, i % 3, i + 2));
const victory = (mine: RunResult, board: RunResult[], rank: number | null): RunView =>
  ({ state: 'won', time: mine.time, kills: mine.kills, bosses: 4, deaths: mine.deaths, rank, result: mine, leaderboard: board });
const SIZES = [[1280, 720, false], [390, 844, true]] as const;
/** Every board row cell — rank, time, kills, deaths — and the "this run" label, at its real font size. */
const rowCells = (texts: { s: string; px: number }[]) =>
  texts.filter(t => /^\d+(:\d\d\.\d)?$/.test(t.s) || t.s === 'this run');
function aboveButtons(texts: { y: number; px: number }[], w: number, h: number, run: RunView, touch: boolean) {
  const { controls } = victoryLayout(w, h, run, touch);
  for (const t of texts) expect(t.y + t.px / 2, `${w}×${h}`).toBeLessThan(controls);
}

describe('the local leaderboard on the victory screen', () => {
  it('formats a clear time as m:ss.s and a date short', () => {
    expect(clearTime(1385.42)).toBe('23:05.4');
    expect(clearTime(64.96)).toBe('1:05.0');
    expect(shortDate(day)).toBe('Dec 20');
  });

  it('a first clear: one row, highlighted, with a quiet "New best"; everything above the Play again pill', () => {
    for (const [w, h, touch] of SIZES) {
      const mine = entry(1385.42, 61, 0, 0), { c, texts } = paper();
      results(c, w, h, victory(mine, [mine], 1), Infinity, 9, touch);
      const s = texts.map(t => t.s);
      expect(s).toContain('Your clears'); expect(s).toContain('New best');
      for (const cell of ['1', '23:05.4', '61', '0', 'Dec 20']) expect(s).toContain(cell);
      expect(s).not.toContain('this run');
      aboveButtons(texts, w, h, victory(mine, [mine], 1), touch);
      expect(texts.find(t => t.s === '23:05.4')!.style).not.toBe(texts.find(t => t.s === 'Time')!.style); // its row in red
    }
  });

  it('a mid-board placing highlights its own row in place; no "New best" below first', () => {
    for (const [w, h, touch] of SIZES) {
      const mine = entry(1420.18, 57, 1, 0), board = [...others.slice(0, 3), mine, ...others.slice(3, 7)];
      const { c, texts } = paper();
      results(c, w, h, victory(mine, board, 4), Infinity, 0, touch);
      const s = texts.map(t => t.s);
      expect(s).not.toContain('New best'); expect(s).not.toContain('this run');
      const rowY = (cell: string) => texts.find(t => t.s === cell)!.y;
      expect(rowY('23:40.2')).toBeGreaterThan(rowY(clearTime(others[2].time)));
      expect(rowY('23:40.2')).toBeLessThan(rowY(clearTime(others[3].time)));
      const red = texts.find(t => t.s === '23:40.2')!.style;
      expect(texts.find(t => t.s === clearTime(others[0].time))!.style).not.toBe(red);
      aboveButtons(texts, w, h, victory(mine, board, 4), touch);
    }
  });

  it('an unranked run: the best five, then "this run" beneath it — still above the Play again pill', () => {
    for (const [w, h, touch] of SIZES) {
      const mine = entry(1950.73, 63, 3, 0), { c, texts } = paper();
      results(c, w, h, victory(mine, others, null), Infinity, 0, touch);
      const s = texts.map(t => t.s);
      expect(s).toContain('this run'); expect(s).toContain('32:30.7');
      expect(s.filter(t => /^\d+:\d\d\.\d$/.test(t))).toEqual([...others.slice(0, 5), mine].map(t => clearTime(t.time)));
      const last = texts.find(t => t.s === clearTime(others[4].time))!.y;
      expect(texts.find(t => t.s === '32:30.7')!.y).toBeGreaterThan(last);
      aboveButtons(texts, w, h, victory(mine, others, null), touch);
    }
  });

  it('a landscape phone (844×390) and other small screens: the board rows never print under 10 px, all above the pills', () => {
    for (const [w, h] of [[844, 390], [960, 540], [640, 360], [640, 280], [568, 260], [390, 844], [375, 667], [320, 568], [1280, 720]] as const) {
      for (const [mine, board, rank] of [
        [entry(1950.73, 63, 3, 0), others, null],
        [entry(1420.18, 57, 1, 0), [...others.slice(0, 3), entry(1420.18, 57, 1, 0), ...others.slice(3, 9)], 4],
      ] as const) {
        const { c, texts } = paper();
        results(c, w, h, victory(mine, [...board], rank), Infinity, 0, w < 460);
        const rows = texts.filter(t => /^\d+:\d\d\.\d$/.test(t.s));
        expect(rows.length).toBeGreaterThanOrEqual(1); // at the least, this run's own line
        for (const t of rowCells(texts)) expect(t.px, `${w}×${h} ${t.s}`).toBeGreaterThanOrEqual(10);
        aboveButtons(texts, w, h, victory(mine, [...board], rank), w < 460);
        // This run is always on screen: in its row, or on its own line.
        expect(texts.some(t => t.s === clearTime(mine.time))).toBe(true);
      }
    }
  });

  it('a compact board keeps this run: placed below the shown rows, its line carries its rank', () => {
    const mine = entry(1745.0, 50, 2, 0), board = [...others.slice(0, 8), mine, others[8]];
    const { c, texts } = paper();
    results(c, 320, 568, victory(mine, board, 9), Infinity, 0, true);
    const s = texts.map(t => t.s);
    expect(s).toContain(clearTime(mine.time)); expect(s).toContain('9'); expect(s).not.toContain('this run');
  });

  it('on the smallest screens the compact board drops rows, never the 10 px floor, and always keeps this run', () => {
    for (const [w, h] of [[640, 280], [568, 260]] as const) {
      for (const rank of [null, 1, 7] as const) {
        const mine = entry(rank === 1 ? 1200.5 : rank === 7 ? 1650.0 : 1950.73, 63, 3, 0);
        const board = rank === null ? others : rank === 1 ? [mine, ...others.slice(0, 9)] : [...others.slice(0, 6), mine, ...others.slice(6, 9)];
        const { c, texts } = paper();
        results(c, w, h, victory(mine, board, rank), Infinity, 0, true);
        for (const t of rowCells(texts)) expect(t.px, `${w}×${h} rank ${rank}: ${t.s}`).toBeGreaterThanOrEqual(10);
        expect(texts.some(t => t.s === clearTime(mine.time)), `${w}×${h} rank ${rank}: this run`).toBe(true);
        const s = texts.map(t => t.s);
        if (rank === null) expect(s).toContain('this run');
        if (rank === 1) expect(s).toContain('New best');
      }
    }
  });

  it('a chapter finish (no board from the game) draws no board', () => {
    const { c, texts } = paper();
    const result = { time: 754.2, kills: 41, bosses: 2, deaths: 0, completed: true, at: day } as RunResult;
    results(c, 1280, 720, { state: 'won', time: 754.2, kills: 41, bosses: 2, deaths: 0, result, rank: null } as RunView, Infinity, 0, false);
    const s = texts.map(t => t.s);
    expect(s).toContain('To be continued'); expect(s).not.toContain('Your clears');
  });

  it('the DOM owns the single Play again action; a victory with no board (practice) has no board', () => {
    const { c, texts } = paper();
    results(c, 1280, 720, { state: 'won', time: 900, kills: 30, bosses: 4, deaths: 0, rank: undefined,
      result: { time: 900, kills: 30, bosses: 4, deaths: 0, completed: true, at: day } } as RunView, Infinity, 0, false);
    const s = texts.map(t => t.s);
    expect(s.some(t => t.includes('Play again'))).toBe(false);
    expect(s).not.toContain('Your clears');
    const tap = paper(); results(tap.c, 390, 844, victory(entry(900, 30, 0, 0), [entry(900, 30, 0, 0)], 1), Infinity, 0, true);
    expect(tap.texts.map(t => t.s)).not.toContain('Tap to play again');
  });
});
