import { describe, expect, it } from 'vitest';
import { InkHud } from './index';
import { HEART_LINE, Hearts, LINE_TIME, PIP_ROW, pipLayout } from './hearts';
import hearts from './hearts.ts?raw';
import type { GameEvents, HudView } from '../core/contract';
import { EventBus } from '../core/events';
import { PALETTE as P } from '../core/palette';
import { HeartTracker } from '../game/hearts';
import { PLAYER } from '../mechanics/shared/tuning';

/** A canvas recording its text and the pip sockets (ink rects at the sockets' 0.81 alpha) in the bar's own space. */
function paper() {
  const texts: string[] = [], sockets: { x: number; w: number }[] = [], full: { x: number; w: number }[] = [];
  const state = { globalAlpha: 1, fillStyle: '' as unknown, strokeStyle: '' as unknown };
  const c = new Proxy(state as Record<string, unknown>, {
    get(t, k) {
      if (k === 'fillText') return (s: string) => texts.push(s);
      if (k === 'fillRect') return (x: number, y: number, w: number) => {
        if (t.fillStyle === P.ink && Math.abs((t.globalAlpha as number) - 0.81) < 1e-6 && y === -6) sockets.push({ x, w });
        if (t.fillStyle === P.scarfRed && t.globalAlpha === 1 && y === -5) full.push({ x, w });
      };
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (k === 'measureText') return () => ({ width: 100 });
      return Reflect.get(t, k) ?? (() => {});
    },
    set(t, k, v) { t[k as string] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { c, texts, sockets, full };
}
/** `unique`: the game's unique kill count this frame (`HudView.run.uniqueKills`). */
const view = (hp: number, maxHp: number, unique?: number): HudView => ({ hp, maxHp, shuriken: 3, shurikenMax: 5, charge: 0,
  boss: null, hidden: false, prompt: null, paused: false, dead: false, lockOn: null,
  ...(unique === undefined ? {} : { run: { state: 'running', time: 60, kills: unique, uniqueKills: unique, bosses: 0 } }) } as HudView);
function rig() {
  const hud = new InkHud('test.hearts'), bus = new EventBus<GameEvents>(); hud.attach(bus);
  const frame = (hp: number, maxHp: number, dt = 0.1, unique?: number) => {
    const p = paper(); hud.update(dt, view(hp, maxHp, unique)); hud.draw(p.c, 1280, 720, 0, () => ({ visible: false, x: 0, y: 0 }));
    return p;
  };
  return { hud, bus, frame };
}
/** For the label and the line only: the stroke's start (`prevAt`) is the game's own in the threshold tests below. */
const up = (maxHp: number, kills: number, nextAt: number | null, gained: boolean) => ({ maxHp, kills, nextAt, prevAt: 0, gained });
const progressLabel = (texts: string[]) => texts.find(s => / \/ /.test(s));

describe('kill-earned heart pips', () => {
  it('lays out 4 to 8 pips, 24 px each up to five and narrower past it, never wider than a small bar', () => {
    expect(pipLayout(4)).toEqual({ slots: 4, w: 24 });
    expect(pipLayout(5)).toEqual({ slots: 5, w: 24 });
    expect(pipLayout(6)).toEqual({ slots: 6, w: PIP_ROW / 6 });
    expect(pipLayout(7)).toEqual({ slots: 7, w: PIP_ROW / 7 });
    expect(pipLayout(8)).toEqual({ slots: 8, w: 17 });
    expect(pipLayout(9)).toEqual({ slots: 8, w: 17 }); // never more than every well gives
    for (const n of [6, 7, 8]) { const l = pipLayout(n); expect(l.slots).toBe(n); expect(l.slots * l.w).toBeLessThanOrEqual(PIP_ROW + 1e-9); }
    const { frame } = rig();
    for (const n of [4, 5, 6, 7, 8]) {
      const s = frame(n, n).sockets;
      expect(s).toHaveLength(n);
      expect(Math.max(...s.map(q => q.x + q.w))).toBeLessThanOrEqual(PIP_ROW);
    }
  });

  it('eight hearts: one less is exactly one whole heart less, the last; a heal of one fills just that one', () => {
    const { frame, bus, hud } = rig(), all = frame(8, 8).full, seven = frame(7, 8).full; expect(all).toHaveLength(8); expect(seven).toEqual(all.slice(0, 7)); for (let hp = 4; hp <= 8; hp++) expect(frame(hp, 8).full, `${hp} of 8`).toEqual(all.slice(0, hp));
    frame(7, 8); bus.emit('heal', { amount: 1, source: 'well' } as GameEvents['heal']); const r = (hud as unknown as { rewards: { healFrom: number; healTo: number } }).rewards; expect([r.healFrom, r.healTo]).toEqual([7, 7]);
  });
  it('the eighth heart blooms in the last slot', () => {
    const h = new Hearts();
    h.up({ maxHp: 8, kills: 0, nextAt: null, prevAt: 0, gained: true });
    expect(h.blooming()).toBe(7);
  });

  it('a pip earned shows its line for about 2.5 s; a respawn or restore (not gained) shows none', () => {
    const { bus, frame } = rig();
    bus.emit('maxHealthUp', up(4, 0, 10, false));
    for (let i = 0; i < 30; i++) expect(frame(4, 4).texts).not.toContain(HEART_LINE);
    bus.emit('maxHealthUp', up(5, 10, 25, true));
    let shown = 0;
    for (let t = 0; t < LINE_TIME + 1; t += 0.1) if (frame(5, 5).texts.includes(HEART_LINE)) shown++;
    expect(shown * 0.1).toBeGreaterThan(LINE_TIME - 0.3);
    expect(shown * 0.1).toBeLessThanOrEqual(LINE_TIME + 0.1);
    expect(frame(5, 5).texts).not.toContain(HEART_LINE);
    bus.emit('maxHealthUp', up(5, 10, 25, false)); // the respawn after it
    expect(frame(5, 5).texts).not.toContain(HEART_LINE);
  });

  it('a heart from a mini-boss or a well: the new pip blooms, without the line about fallen foes; one from kills has both', () => {
    for (const source of ['boss', 'well', undefined] as const) {
      const { hud, bus, frame } = rig(); bus.emit('maxHealthUp', up(4, 0, null, false)); frame(4, 4); bus.emit('maxHealthUp', { ...up(5, 0, null, true), source }); let line = 0;
      expect(hud.hearts.blooming(), source ?? 'kills').toBe(4); for (let t = 0; t < LINE_TIME; t += 0.1) if (frame(5, 5).texts.includes(HEART_LINE)) line++;
      if (source) expect(line, source).toBe(0); else expect(line).toBeGreaterThan(10);
    }
  });
  it('no hearts from kills (`nextAt` null) at 4 hearts: no counter from the first frame on, whatever he kills', () => {
    const { bus, frame } = rig(); expect(progressLabel(frame(4, 4).texts)).toBeUndefined(); bus.emit('maxHealthUp', up(4, 0, null, false));
    for (let k = 0; k <= 30; k++) { const texts = frame(4, 4, 0.1, k).texts; expect(progressLabel(texts), `${k} kills`).toBeUndefined(); expect(texts).not.toContain(HEART_LINE); }
  });

  it('shows the game\'s own unique count toward the next pip, and hides it once all seven are earned', () => {
    const { bus, frame } = rig();
    bus.emit('maxHealthUp', up(4, 7, 10, false));
    expect(progressLabel(frame(4, 4, 0.1, 7).texts)).toBe('7 / 10');
    expect(progressLabel(frame(4, 4, 0.1, 9).texts)).toBe('9 / 10');
    bus.emit('maxHealthUp', up(7, 60, null, true));
    expect(progressLabel(frame(7, 7, 0.1, 60).texts)).toBeUndefined();
  });

  it('a threshold kill counts once: its maxHealthUp and its playerKill show 10, not 11', () => {
    const { bus, frame } = rig();
    bus.emit('maxHealthUp', up(4, 9, 10, false));
    expect(progressLabel(frame(4, 4, 0.1, 9).texts)).toBe('9 / 10');
    // The game's hit listener counts the kill and sends the pip; combat's playerKill for the same kill follows.
    bus.emit('maxHealthUp', up(5, 10, 25, true));
    bus.emit('playerKill', { targetId: 31, weight: 1, tier: 0, streak: 1, how: 'hit' });
    expect(progressLabel(frame(5, 5, 0.1, 10).texts)).toBe('10 / 25');
  });

  it('after a reload, re-killing an id the game already counted does not move the counter', () => {
    const { bus, frame } = rig();
    bus.emit('maxHealthUp', up(4, 9, 10, false)); // the restore's sync
    bus.emit('playerKill', { targetId: 12, weight: 1, tier: 0, streak: 1, how: 'hit' }); // an escort counted before the reload
    expect(progressLabel(frame(4, 4, 0.1, 9).texts)).toBe('9 / 10');
    // Without the view's count the HUD shows the last maxHealthUp's, never a count of its own.
    bus.emit('playerKill', { targetId: 13, weight: 1, tier: 0, streak: 2, how: 'hit' });
    expect(progressLabel(frame(4, 4).texts)).toBe('9 / 10');
  });

  it('a gain still showing ends on the respawn\'s sync (a pip earned in the death beat says nothing after)', () => {
    const { hud, bus, frame } = rig();
    bus.emit('maxHealthUp', up(4, 9, 10, false));
    frame(4, 4, 0.1, 9);
    bus.emit('maxHealthUp', up(5, 10, 25, true)); // an in-flight shuriken's kill as he dies
    expect(frame(0, 5, 0.1, 10).texts).toContain(HEART_LINE);
    bus.emit('maxHealthUp', up(5, 10, 25, false)); // the respawn
    expect(frame(5, 5, 0.1, 10).texts).not.toContain(HEART_LINE);
    expect((hud as unknown as { hearts: { blooming(): number } }).hearts.blooming()).toBe(-1);
  });

  it('a new run starts the count over', () => {
    const { bus, frame } = rig();
    bus.emit('maxHealthUp', up(6, 30, 60, false));
    expect(progressLabel(frame(6, 6).texts)).toBe('30 / 60');
    bus.emit('runStart', {} as GameEvents['runStart']);
    expect(progressLabel(frame(4, 4).texts)).toBeUndefined(); // nothing until the game says where the count stands
    bus.emit('maxHealthUp', up(4, 0, 10, false)); // the new run's spawn
    expect(progressLabel(frame(4, 4).texts)).toBe('0 / 10');
  });
});

// The thresholds are the game's (10 / 25 / 60 today, 14 / 36 / 75 as the mazes land): the HUD reads both ends of the step
// from `maxHealthUp`, `nextAt` and `prevAt`, and holds no number of its own.
describe.each([[[...PLAYER.hearts.kills]], [[14, 36, 75]]])('the kill counter follows the game\'s thresholds %j', steps => {
  const [a, b, c] = steps;
  /** The game's own event at `kills`, from its own rule. */
  const at = (kills: number, gained = false) => { const t = new HeartTracker({ start: 4, max: 7, kills: steps }); if (!gained) return t.sync(kills); t.sync(kills - 1); return t.onKills(kills)!; };
  const shown = (h: ReturnType<typeof rig>, kills: number) => progressLabel(h.frame(4, 7, 0.1, kills).texts);
  const fill = (h: ReturnType<typeof rig>) => (h.hud as unknown as { hearts: Hearts }).hearts.progress();
  it('a new run before any kill: nothing until the game speaks, then 0 of the first', () => {
    const h = rig(); h.bus.emit('runStart', {} as GameEvents['runStart']);
    expect(shown(h, 0)).toBeUndefined();
    h.bus.emit('maxHealthUp', at(0)); expect(shown(h, 0)).toBe(`0 / ${a}`); expect(fill(h)).toBe(0);
    expect(shown(h, a - 1)).toBe(`${a - 1} / ${a}`); expect(fill(h)).toBeCloseTo((a - 1) / a, 9);
    h.bus.emit('maxHealthUp', at(a, true)); expect(shown(h, a)).toBe(`${a} / ${b}`); expect(fill(h)).toBe(0);
  });
  it('the game\'s sync in the middle of a step (it sends one after every spawn, resume and restore): its numbers, and the stroke filled from the last pip', () => {
    const h = rig(), k = b + 4; h.bus.emit('runStart', {} as GameEvents['runStart']);
    h.bus.emit('maxHealthUp', at(k)); expect(shown(h, k)).toBe(`${k} / ${c}`); expect(fill(h)).toBeCloseTo(4 / (c - b), 9);
    h.bus.emit('maxHealthUp', at(k)); shown(h, k); expect(fill(h)).toBeCloseTo(4 / (c - b), 9); // (a respawn)
  });
  it('every pip earned, on the kill and on a resume: no counter', () => {
    const h = rig(); h.bus.emit('maxHealthUp', at(c, true)); expect(shown(h, c)).toBeUndefined();
    h.bus.emit('maxHealthUp', at(c + 9)); expect(shown(h, c + 9)).toBeUndefined();
  });
});
it('the HUD\'s heart counter keeps no threshold of its own', () => { expect(hearts).not.toMatch(/\b(10, 25, 60|14, 36, 75)\b|KILL_PIPS/); });

