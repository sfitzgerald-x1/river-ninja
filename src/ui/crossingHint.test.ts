import { describe, expect, it } from 'vitest';
import type { GameEvents, HudView } from '../core/contract';
import { EventBus } from '../core/events';
import { CrossingHint, FALL_TIME, FIRST_FALL } from './crossingHint';
import { InkHud } from './index';
import { powers } from './run';

/** The real HUD, and every word it writes in a frame. */
function rig(touch = false) {
  const hud = new InkHud('test.crossing'), bus = new EventBus<GameEvents>(); hud.attach(bus);
  const words = (dt = 0.25, o: Partial<HudView> = {}) => {
    const texts: string[] = [], c = new Proxy({} as Record<string, unknown>, { get: (t, k) => (k === 'fillText' ? (s: string) => texts.push(s) : k === 'measureText' ? (s: string) => ({ width: 11 * s.length }) : /^create/.test(String(k)) ? () => ({ addColorStop() {} }) : Reflect.get(t, k) ?? (() => {})) }) as unknown as CanvasRenderingContext2D;
    hud.update(dt, { hp: 4, maxHp: 4, shuriken: 3, shurikenMax: 5, charge: 0, boss: null, hidden: false, prompt: null, paused: false, dead: false, lockOn: null, touchControls: touch, ...o } as HudView); hud.draw(c, 1280, 720, 0, () => ({ visible: false, x: 0, y: 0 })); return texts; };
  return { bus, words };
}
const LINE = ['Jump, then', powers.phase[0], 'Phase through the spray'], shown = (t: string[]) => LINE.every(w => t.includes(w));

describe('the line at a crossing that needs Phase', () => {
  it('shows at stage 1 and 2 with his own key between its words, in that order, and goes at 0', () => {
    const { bus, words } = rig(); expect(shown(words())).toBe(false);
    for (const stage of [1, 2] as const) {
      bus.emit('hint', { id: 3, stage }); const t = words(); expect(shown(t)).toBe(true); expect(LINE.map(w => t.indexOf(w))).toEqual([...LINE.map(w => t.indexOf(w))].sort((a, b) => a - b));
      for (let i = 0; i < 40; i++) expect(shown(words())).toBe(true); // (it stays for as long as he stands there)
      bus.emit('hint', { id: 3, stage: 0 }); words(); expect(shown(words())).toBe(false);
    }
  });
  it('another crossing\'s 0 does not hide this one; a respawn does', () => {
    const { bus, words } = rig(); bus.emit('hint', { id: 3, stage: 1 }); words(); bus.emit('hint', { id: 9, stage: 0 }); words(); expect(shown(words())).toBe(true);
    bus.emit('playerRespawn', {} as GameEvents['playerRespawn']); words(); expect(shown(words())).toBe(false);
  });
  it('without the power it says whose it is, and no key', () => {
    const { bus, words } = rig(); bus.emit('hint', { id: 3, stage: 1, lacksPower: true }); const t = words(); expect(t).toContain('Phase is needed here: the Hollow Ronin’s power'); expect(shown(t)).toBe(false);
  });
  it('on touch the words alone, never a key (the button pulses)', () => {
    const { bus, words } = rig(true); bus.emit('hint', { id: 3, stage: 1 }); const t = words(); expect(t).toContain('Jump, then Phase through the spray'); expect(t).not.toContain(powers.phase[0]);
  });
  it('the first fall says it is harmless, once, for a few seconds, even with the line hidden', () => {
    const { bus, words } = rig(); bus.emit('hint', { id: 3, stage: 0, firstFall: true }); expect(words()).toContain(FIRST_FALL);
    let s = 0.25; while (s < FALL_TIME) { words(); s += 0.25; } expect(words()).not.toContain(FIRST_FALL); bus.emit('hint', { id: 3, stage: 1 }); expect(words()).not.toContain(FIRST_FALL);
  });
  it('nothing of it on the pause sheet, and paused time does not use it up', () => {
    const { bus, words } = rig(); bus.emit('hint', { id: 3, stage: 1, firstFall: true }); words(); for (let i = 0; i < 40; i++) expect(words(0.25, { paused: true })).not.toContain('Jump, then'); const t = words(); expect(shown(t)).toBe(true); expect(t).toContain(FIRST_FALL);
  });
});
it('the first fall alone holds the captions back for as long as its words show', () => {
  const bus = new EventBus<GameEvents>(), hint = new CrossingHint(); hint.attach(bus); expect(hint.showing).toBe(false);
  bus.emit('hint', { id: 1, stage: 0, firstFall: true }); hint.update(1 / 60); expect(hint.showing).toBe(true); hint.update(FALL_TIME); expect(hint.showing).toBe(false);
});
it('a lesson hidden behind the line is not spent: it is taught in full once the line has gone', () => {
  const { bus, words } = rig(), lesson = { affordances: ['waterRun'], mouseLocked: true } as Partial<HudView>, taught = () => words(1 / 60, lesson).includes('Hold to sprint across water');
  bus.emit('hint', { id: 1, stage: 1 }); for (let i = 0; i < 600; i++) expect(taught()).toBe(false); // (10 s: longer than any lesson stands)
  bus.emit('hint', { id: 1, stage: 0 }); let n = 0; for (let i = 0; i < 120; i++) if (taught()) n++; expect(n).toBeGreaterThan(60);
});
