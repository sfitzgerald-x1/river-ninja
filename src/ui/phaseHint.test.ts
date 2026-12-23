import { describe, expect, it } from 'vitest';
import type { GameEvents, HudView } from '../core/contract';
import { EventBus } from '../core/events';
import { InkHud } from './index';
import { powers } from './run';

/** The real HUD, and every word it writes in a frame. */
function rig(touch = false, w = 1280, h = 720) {
  const hud = new InkHud('test.phasehint'), bus = new EventBus<GameEvents>(); hud.attach(bus);
  const words = (dt = 0.25, o: Partial<HudView> = {}) => {
    const texts: string[] = [], c = new Proxy({} as Record<string, unknown>, { get: (t, k) => (k === 'fillText' ? (s: string) => texts.push(s) : k === 'measureText' ? (s: string) => ({ width: 11 * s.length }) : /^create/.test(String(k)) ? () => ({ addColorStop() {} }) : k in t ? t[k as string] : () => {}), set: (t, k, v) => { t[k as string] = v; return true; } }) as unknown as CanvasRenderingContext2D;
    hud.update(dt, { hp: 4, maxHp: 4, shuriken: 3, shurikenMax: 5, charge: 0, boss: null, hidden: false, prompt: null, paused: false, dead: false, lockOn: null, touchControls: touch, ...o } as HudView); hud.draw(c, w, h, 0, () => ({ visible: false, x: 0, y: 0 })); return texts;
  };
  return { bus, words };
}
const LINE = ['Phase while you run:', 'hold a direction and press', powers.phase[0]], shown = (t: string[]) => LINE.every(w => t.includes(w));

describe('the reminder at the collapsed bridge', () => {
  it('shows only while the game sends a stage, with his own key where he needs it, and goes at 0', () => {
    const { bus, words } = rig(); for (let i = 0; i < 20; i++) expect(shown(words())).toBe(false);
    for (const stage of [1, 2] as const) {
      bus.emit('hint', { id: 3, stage }); const t = words(); expect(shown(t)).toBe(true); expect(LINE.map(w => t.indexOf(w))).toEqual([...LINE.map(w => t.indexOf(w))].sort((a, b) => a - b));
      for (let i = 0; i < 40; i++) expect(shown(words())).toBe(true);
      bus.emit('hint', { id: 9, stage: 0 }); words(); expect(shown(words())).toBe(true); // (another place's 0 is not his)
      bus.emit('hint', { id: 3, stage: 0 }); words(); expect(shown(words())).toBe(false);
    }
  });
  it('a first fall alone says nothing: not before the game asks for it', () => { const { bus, words } = rig(), before = words(); bus.emit('hint', { id: 3, stage: 0, firstFall: true }); for (let i = 0; i < 20; i++) expect(words().filter(t => /water|Phase|direction/.test(t))).toEqual(before.filter(t => /water|Phase|direction/.test(t))); });
  it('without the power there is nothing to remind him of', () => { const { bus, words } = rig(); bus.emit('hint', { id: 3, stage: 2, lacksPower: true }); for (let i = 0; i < 8; i++) expect(shown(words())).toBe(false); });
  it('on touch it names the button, never a key', () => { const { bus, words } = rig(true); bus.emit('hint', { id: 3, stage: 2 }); const t = words(); expect(t).toContain('Phase while you run:'); expect(t).toContain('hold a direction and tap Phase'); expect(t).not.toContain(powers.phase[0]); });
  it('a respawn takes it away until the game sends it again; paused time shows nothing of it', () => {
    const { bus, words } = rig(); bus.emit('hint', { id: 3, stage: 2 }); words(); expect(shown(words(0.25, { paused: true }))).toBe(false); expect(shown(words())).toBe(true);
    bus.emit('playerRespawn', {} as GameEvents['playerRespawn']); words(); expect(shown(words())).toBe(false); bus.emit('hint', { id: 3, stage: 2 }); expect(shown(words())).toBe(true);
  });
  it('a lesson hidden behind it is not spent: it is taught in full once the reminder has gone', () => {
    const { bus, words } = rig(), lesson = { affordances: ['waterRun'], mouseLocked: true } as Partial<HudView>, taught = () => words(1 / 60, lesson).includes('Hold to sprint across water');
    bus.emit('hint', { id: 1, stage: 2 }); for (let i = 0; i < 600; i++) expect(taught()).toBe(false);
    bus.emit('hint', { id: 1, stage: 0 }); let n = 0; for (let i = 0; i < 120; i++) if (taught()) n++; expect(n).toBeGreaterThan(60);
  });
});
