import { describe, expect, it } from 'vitest';
import { InkHud } from './index';
import { results } from './run';
import type { GameEvents, HudView } from '../core/contract';
import { EventBus } from '../core/events';
import { PALETTE as P } from '../core/palette';

/** A canvas that records every fillText (with its alpha and fill) and every fillRect / arc fill colour. */
function paper() {
  const texts: { s: string; alpha: number; fill: string }[] = [], rects: { fill: string; alpha: number }[] = [], arcs: string[] = [], strokes: string[] = [];
  const state = { globalAlpha: 1, fillStyle: '' as unknown, strokeStyle: '' as unknown };
  const c = new Proxy(state as Record<string, unknown>, {
    get(t, k) {
      if (k === 'fillText') return (s: string) => texts.push({ s, alpha: t.globalAlpha as number, fill: String(t.fillStyle) });
      if (k === 'fillRect') return () => rects.push({ fill: String(t.fillStyle), alpha: t.globalAlpha as number });
      if (k === 'fill') return () => arcs.push(String(t.fillStyle));
      if (k === 'stroke') return () => strokes.push(String(t.strokeStyle));
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (k === 'measureText') return () => ({ width: 100 });
      return Reflect.get(t, k) ?? (() => {});
    },
    set(t, k, v) { t[k as string] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { c, texts, rects, arcs, strokes };
}
const view = (o: Partial<HudView> = {}): HudView => ({ hp: 3, maxHp: 5, shuriken: 3, shurikenMax: 5, charge: 0, boss: null,
  hidden: false, prompt: null, paused: false, dead: false, lockOn: null, ...o });
const setup = () => {
  const hud = new InkHud('test.rewards'), bus = new EventBus<GameEvents>(); hud.attach(bus);
  const frame = (v: HudView, dt = 1 / 60) => { const p = paper(); hud.update(dt, v); hud.draw(p.c, 1280, 720, 0, () => ({ visible: false, x: 0, y: 0 })); return p; };
  return { hud, bus, frame };
};

describe('kill streak', () => {
  it('shows the count and tier seals, flourishes on a new tier, and fades quietly when it ends', () => {
    const { bus, frame } = setup();
    let v = view({ streak: { count: 0, tier: 0, best: 0 } });
    expect(frame(v).texts.some(t => t.s === 'streak')).toBe(false);
    bus.emit('streak', { count: 3, tier: 1 }); v = view({ streak: { count: 3, tier: 1, best: 3 } });
    const shown = frame(v);
    expect(shown.texts.some(t => t.s === '3')).toBe(true); expect(shown.texts.some(t => t.s === 'streak')).toBe(true);
    // One lit tier seal (scarf red), two faint.
    expect(shown.rects.filter(r => r.fill === P.scarfRed && r.alpha > 0.5).length).toBeGreaterThanOrEqual(1);
    bus.emit('streakEnd', { count: 3, reason: 'hit' }); v = view({ streak: { count: 0, tier: 0, best: 3 } });
    const fading = frame(v, 0.3).texts.find(t => t.s === '3')!;
    expect(fading.alpha).toBeGreaterThan(0); expect(fading.alpha).toBeLessThan(1);
    expect(frame(v, 0.7).texts.some(t => t.s === '3')).toBe(false);
  });
  it('marks a streak kill’s score weight subtly beside it, and nothing for an ordinary kill', () => {
    const { bus, frame } = setup();
    bus.emit('streak', { count: 7, tier: 2 });
    const v = view({ streak: { count: 7, tier: 2, best: 7 } });
    bus.emit('playerKill', { targetId: 4, weight: 1, tier: 2, streak: 7, how: 'hit' });
    expect(frame(v).texts.some(t => t.s.startsWith('×'))).toBe(false);
    bus.emit('playerKill', { targetId: 5, weight: 1.5, tier: 2, streak: 7, how: 'hit' });
    expect(frame(v).texts.find(t => t.s === '×1.5')?.fill).toBe(P.scarfRed);
    expect(frame(v, 1.3).texts.some(t => t.s === '×1.5')).toBe(false);
  });
  it('prints the best streak on the end screens (from a tier-1 streak up)', () => {
    for (const [best, line] of [[9, true], [2, false]] as const) {
      const p = paper();
      results(p.c, 1280, 720, { state: 'won', time: 90, kills: 22, bosses: 4, rank: null }, Infinity, best);
      expect(p.texts.some(t => t.s.includes('best streak 9')), `best ${best}`).toBe(line);
      const q = paper();
      results(q.c, 1280, 720, { state: 'dead', time: 90, kills: 22, bosses: 2, rank: null }, Infinity, best);
      expect(q.texts.some(t => t.s.includes('best streak 9')), `fallen best ${best}`).toBe(line);
    }
  });
});

describe('heal, ink spill and Fire charge', () => {
  it('brushes a whole-pip heal into the health bar in its source’s tint, then settles', () => {
    for (const [source, tint] of [['finisher', P.scarfRed], ['boss', P.gold], ['assassination', '#2b3f7a']] as const) {
      const { bus, frame } = setup();
      const v = view({ hp: 3, maxHp: 5 });
      frame(v);
      bus.emit('heal', { amount: 1, source });
      // The glow over the refilled pip (the bar's own red is opaque; the glow is translucent).
      const glow = (r: { fill: string; alpha: number }) => r.fill === tint && r.alpha > 0 && r.alpha < 0.99;
      expect(frame(view({ hp: 4, maxHp: 5 }), 0.2).rects.some(glow), source).toBe(true);
      expect(frame(view({ hp: 4, maxHp: 5 }), 0.7).rects.some(glow)).toBe(false);
    }
  });
  it('ticks each ability the ink spill recharged, with the seconds it gained, and only those', () => {
    const { bus, frame } = setup();
    const abilities = [
      { id: 'berserk', unlocked: true, cooldown: 12, cooldownMax: 30 },
      { id: 'fire', unlocked: true, cooldown: 3, cooldownMax: 6, charges: 1, chargesMax: 3 },
      { id: 'phase', unlocked: true, cooldown: 2, cooldownMax: 4, charges: 0.5, chargesMax: 1 },
    ] as HudView['abilities'];
    bus.emit('inkSpill', { pos: { x: 0, y: 0, z: 0 }, tier: 1, fire: 2, phase: 0.5, berserk: 0 });
    const t = frame(view({ abilities })).texts.map(x => x.s);
    expect(t).toContain('+2s'); expect(t).toContain('+0.5s'); expect(t.some(s => s.startsWith('+') && s !== '+2s' && s !== '+0.5s')).toBe(false);
    expect(frame(view({ abilities }), 1).texts.some(x => x.s.startsWith('+'))).toBe(false);
  });
  it('rings the Fire dial while it charges: level marks lit to the level the release would cast', () => {
    const { frame } = setup();
    const abilities = [{ id: 'fire', unlocked: true, cooldown: 0, cooldownMax: 6, charges: 3, chargesMax: 3 }] as HudView['abilities'];
    const warm = (f: string) => f === '#ff8121' || f === P.scarfRed;
    const base = frame(view({ abilities })).strokes.filter(warm).length;
    const lit = (level: 1 | 2 | 3) => frame(view({ abilities, fireCharge: { level, progress: 0.4, holding: true } })).strokes.filter(warm).length - base;
    expect(lit(1)).toBe(1); expect(lit(2)).toBe(2); expect(lit(3)).toBe(3);
  });
});

describe('prompts', () => {
  it('shows Finish from combat’s finish cue every time, and never from an enemy’s finishable flag alone', () => {
    const { frame } = setup();
    const said = (v: HudView) => frame(v).texts.map(t => t.s);
    expect(said(view({ affordances: ['attack'] }))).not.toContain('Finish');
    for (let i = 0; i < 5; i++) expect(said(view({ affordances: ['attack', 'finish'] }))).toContain('Finish');
  });
});
