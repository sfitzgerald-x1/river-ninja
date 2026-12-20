import { describe, expect, it } from 'vitest';
import { InkHud } from './index';
import { HEART_LINE, LINE_TIME, PIP_ROW, pipLayout } from './hearts';
import type { GameEvents, HudView } from '../core/contract';
import { EventBus } from '../core/events';
import { PALETTE as P } from '../core/palette';

/** A canvas recording its text and the pip sockets (ink rects at the sockets' 0.81 alpha) in the bar's own space. */
function paper() {
  const texts: string[] = [], sockets: { x: number; w: number }[] = [];
  const state = { globalAlpha: 1, fillStyle: '' as unknown, strokeStyle: '' as unknown };
  const c = new Proxy(state as Record<string, unknown>, {
    get(t, k) {
      if (k === 'fillText') return (s: string) => texts.push(s);
      if (k === 'fillRect') return (x: number, y: number, w: number) => {
        if (t.fillStyle === P.ink && Math.abs((t.globalAlpha as number) - 0.81) < 1e-6 && y === -6) sockets.push({ x, w });
      };
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (k === 'measureText') return () => ({ width: 100 });
      return Reflect.get(t, k) ?? (() => {});
    },
    set(t, k, v) { t[k as string] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { c, texts, sockets };
}
const view = (hp: number, maxHp: number): HudView => ({ hp, maxHp, shuriken: 3, shurikenMax: 5, charge: 0, boss: null,
  hidden: false, prompt: null, paused: false, dead: false, lockOn: null } as HudView);
function rig() {
  const hud = new InkHud('test.hearts'), bus = new EventBus<GameEvents>(); hud.attach(bus);
  const frame = (hp: number, maxHp: number, dt = 0.1) => {
    const p = paper(); hud.update(dt, view(hp, maxHp)); hud.draw(p.c, 1280, 720, 0, () => ({ visible: false, x: 0, y: 0 }));
    return p;
  };
  return { hud, bus, frame };
}
const up = (maxHp: number, kills: number, nextAt: number | null, gained: boolean) => ({ maxHp, kills, nextAt, gained });
const progressLabel = (texts: string[]) => texts.find(s => / \/ /.test(s));

describe('kill-earned heart pips', () => {
  it('lays out 4 to 7 pips, 24 px each up to five and narrower past it, never wider than a small bar', () => {
    expect(pipLayout(4)).toEqual({ slots: 4, w: 24 });
    expect(pipLayout(5)).toEqual({ slots: 5, w: 24 });
    for (const n of [6, 7]) { const l = pipLayout(n); expect(l.slots).toBe(n); expect(l.slots * l.w).toBeLessThanOrEqual(PIP_ROW + 1e-9); }
    const { frame } = rig();
    for (const n of [4, 5, 6, 7]) {
      const s = frame(n, n).sockets;
      expect(s).toHaveLength(n);
      expect(Math.max(...s.map(q => q.x + q.w))).toBeLessThanOrEqual(PIP_ROW);
    }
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

  it('shows the kills toward the next pip, each foe once, and hides it once all seven are earned', () => {
    const { bus, frame } = rig();
    bus.emit('maxHealthUp', up(4, 7, 10, false));
    expect(progressLabel(frame(4, 4).texts)).toBe('7 / 10');
    bus.emit('playerKill', { targetId: 31, weight: 1, tier: 0, streak: 1, how: 'hit' });
    bus.emit('playerKill', { targetId: 31, weight: 1, tier: 0, streak: 1, how: 'hit' }); // the same foe: once
    bus.emit('playerKill', { targetId: 32, weight: 1, tier: 0, streak: 2, how: 'fire' });
    expect(progressLabel(frame(4, 4).texts)).toBe('9 / 10');
    bus.emit('maxHealthUp', up(5, 10, 25, true));
    expect(progressLabel(frame(5, 5).texts)).toBe('10 / 25');
    bus.emit('maxHealthUp', up(7, 60, null, true));
    expect(progressLabel(frame(7, 7).texts)).toBeUndefined();
  });

  it('leaves runtime actors (reinforcements, wisps: ids from 10 000) out of the count, as the game does', () => {
    const { bus, frame } = rig();
    bus.emit('maxHealthUp', up(4, 7, 10, false));
    bus.emit('playerKill', { targetId: 10_000, weight: 1, tier: 0, streak: 1, how: 'hit' });
    bus.emit('playerKill', { targetId: 10_417, weight: 1, tier: 0, streak: 2, how: 'thrown' });
    expect(progressLabel(frame(4, 4).texts)).toBe('7 / 10');
    bus.emit('playerKill', { targetId: 9_999, weight: 1, tier: 0, streak: 3, how: 'hit' });
    expect(progressLabel(frame(4, 4).texts)).toBe('8 / 10');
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
