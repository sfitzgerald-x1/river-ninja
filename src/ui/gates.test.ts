import { describe, expect, it } from 'vitest';
import { InkHud } from './index';
import { AWAY_LINE, BATTLE_LINE, GATE_LINE, GATE_LINE_TIME, drawBattleAway } from './gates';
import { PALETTE } from '../core/palette';
import type { GameEvents, HudView } from '../core/contract';
import { EventBus } from '../core/events';

/** A canvas recording the text it draws. */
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
const view = { hp: 4, maxHp: 4, shuriken: 3, shurikenMax: 5, charge: 0, boss: null, hidden: false, prompt: null, paused: false, dead: false, lockOn: null } as unknown as HudView;
function rig() {
  const hud = new InkHud('test.gates'), bus = new EventBus<GameEvents>(); hud.attach(bus);
  const frame = (dt = 0.1) => { const p = paper(); hud.update(dt, view); hud.draw(p.c, 1280, 720, 0, () => ({ visible: false, x: 0, y: 0 })); return p.texts; };
  return { bus, frame };
}
const lift = (restored?: boolean) => ({ gateId: 3, pos: { x: 0, y: 3, z: 0 }, liftIn: 1.2, ...(restored ? { restored } : {}) });

describe('outside the fight', () => {
  it('takes the slot even without keepers, then yields immediately on return', () => {
    const hud = new InkHud('test.away'), bus = new EventBus<GameEvents>(); hud.attach(bus);
    const draw = (battleAway: HudView['battleAway'], keepers?: HudView['keepers']) => {
      const { c, texts } = paper(); hud.update(.3, { ...view, battleAway, keepers });
      hud.draw(c, 390, 844, 0, () => ({ visible: false, x: 0, y: 0 })); return texts;
    };
    const away = { left: 3, of: 10 }, gate = { gateId: 2, total: 1, fallen: 0, living: [], open: false };
    expect(draw(away)).toContain(AWAY_LINE);
    bus.emit('barredGate', lift());
    expect(draw(away, gate).filter(s => [AWAY_LINE, GATE_LINE, 'Defeat the gatekeeper'].includes(s))).toEqual([AWAY_LINE]);
    const back = draw(null, gate); expect(back).not.toContain(AWAY_LINE); expect(back).toContain('Defeat the gatekeeper');
  });
  it('draws exactly the remaining fraction, clamped, with no numeric text', () => {
    function length(left: number) {
      const { c, texts } = paper(); let end = 0;
      c.lineTo = x => { if (c.fillStyle === PALETTE.scarfRed) end = Math.max(end, x); };
      drawBattleAway(c, { left, of: 10 }, 180); expect(texts).toEqual([AWAY_LINE]); return end;
    }
    const full = length(10); expect(full).toBeGreaterThan(0); expect(length(12)).toBe(full);
    expect(length(3)).toBeCloseTo(.3 * full); expect(length(2.95)).toBeCloseTo(.295 * full); expect(length(-1)).toBe(0);
  });
});

describe('a barred gate lifted: the HUD says the way is open', () => {
  it('a live lift shows the line, quietly, for its time, then it is gone', () => {
    const { bus, frame } = rig();
    expect(frame()).not.toContain(GATE_LINE);
    bus.emit('barredGate', lift());
    expect(frame(0.3)).toContain(GATE_LINE);
    let t = 0.3; while (t < GATE_LINE_TIME - 0.2) { frame(0.2); t += 0.2; }
    for (let i = 0; i < 3; i++) frame(0.2);
    expect(frame()).not.toContain(GATE_LINE);
  });
  it('paired gates (a ground gate and its wall-walk door) lifting on one step show ONE line, not two', () => {
    const { bus, frame } = rig();
    bus.emit('barredGate', { ...lift(), gateId: 4 }); bus.emit('barredGate', { ...lift(), gateId: 5 });
    expect(frame(0.3).filter(t => t === GATE_LINE)).toHaveLength(1);
  });
  it('a restored gate (a resume or restore) says nothing; a new run or a respawn clears a showing line', () => {
    const r = rig();
    r.bus.emit('barredGate', lift(true));
    expect(r.frame(0.3)).not.toContain(GATE_LINE);
    r.bus.emit('barredGate', lift()); expect(r.frame(0.3)).toContain(GATE_LINE);
    r.bus.emit('playerRespawn', { pos: { x: 0, y: 0, z: 0 } }); expect(r.frame()).not.toContain(GATE_LINE);
  });
});
describe('a battle for a heart starts over', () => {
  const again = { groupId: 7, posts: [{ x: 0, y: 0, z: 0 }, { x: 2, y: 0, z: 0 }] };
  it('one quiet line for its time, however many stand up again; then it is gone', () => {
    const { bus, frame } = rig(); expect(frame()).not.toContain(BATTLE_LINE); bus.emit('battleReset', again); expect(frame(0.3).filter(t => t === BATTLE_LINE)).toHaveLength(1);
    for (let t = 0; t < GATE_LINE_TIME; t += 0.2) frame(0.2); expect(frame()).not.toContain(BATTLE_LINE);
  });
  it('the newest of the two lines is shown, never both', () => {
    const { bus, frame } = rig(); bus.emit('barredGate', lift()); frame(0.3); bus.emit('battleReset', again); let texts = frame(0.3); expect(texts).toContain(BATTLE_LINE); expect(texts).not.toContain(GATE_LINE);
    bus.emit('barredGate', lift()); texts = frame(0.3); expect(texts).toContain(GATE_LINE); expect(texts).not.toContain(BATTLE_LINE);
  });
  it('gone when he returns after a death, and in a new run', () => {
    for (const e of ['playerRespawn', 'runStart'] as const) { const { bus, frame } = rig(); bus.emit('battleReset', again); expect(frame(0.3)).toContain(BATTLE_LINE); bus.emit(e, { pos: { x: 0, y: 0, z: 0 } } as never); expect(frame(0.1), e).not.toContain(BATTLE_LINE); }
  });
});
