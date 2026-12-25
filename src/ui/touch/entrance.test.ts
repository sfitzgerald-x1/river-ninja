import { afterEach, expect, it, vi } from 'vitest';
import type { Input } from '../../core/input';
import { createTouchControls } from './index';
import type { TouchHud } from './hints';
import { Gestures } from './gestures';

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it('hides the pad for the whole entrance, keeps Menu, then fades back only on return to play', () => {
  // Only the two top-level elements and their state matter here. The fullscreen sibling follows the pad in CSS.
  class ElementStub extends EventTarget {
    hidden = false;
    dataset = {}; style = {}; classList = { add: vi.fn(), remove: vi.fn(), toggle: vi.fn() };
    append = vi.fn(); appendChild = vi.fn(); after = vi.fn(); setAttribute = vi.fn(); remove = vi.fn();
    querySelector() { return new ElementStub(); }
    querySelectorAll() { return []; }
  }
  const body = new ElementStub();
  vi.stubGlobal('document', Object.assign(new EventTarget(), { body, createElement: () => new ElementStub(), documentElement: {} }));
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: true }));
  vi.stubGlobal('navigator', {});
  const pad = createTouchControls({ setVirtual: vi.fn() } as unknown as Input, new ElementStub() as unknown as HTMLCanvasElement);
  const [layer, menu] = body.append.mock.calls[0] as ElementStub[];
  const hud = { paused: false, dead: false, run: { state: 'running' }, shuriken: 5 } as TouchHud;
  pad.update(hud);
  expect(layer.hidden).toBe(false);
  for (const skippable of [false, true]) {
    pad.update({ ...hud, bossEntrance: { progress: 0.5, skippable } });
    expect(layer.hidden).toBe(true);
    expect(menu.hidden).toBe(false);
  }
  pad.update(hud);
  expect(layer.hidden).toBe(false);
  expect(layer.classList.toggle).toHaveBeenLastCalledWith('returning', true);
  pad.update({ ...hud, paused: true });
  expect(layer.hidden).toBe(true);
  pad.dispose();
});

it('drops pre-shot combat, the hold timer and the skip finger, but keeps the live stick', () => {
  vi.useFakeTimers();
  const presses: string[] = [];
  const g = new Gestures({ setVirtual: d => { if (d.attack || d.chargeAttack || d.jump) presses.push(d.attack ? 'attack' : 'jump'); }, addLook: vi.fn(), cancelTouchCharge: vi.fn() }, 1);
  g.start(0, 60, 200, 'stick'); g.drag(0, 60, 140, 10);
  g.start(1, 440, 220, 'jump'); g.start(2, 340, 180, 'heavy');
  g.setEntrance(true);
  presses.length = 0;
  g.start(3, 300, 200, 'look'); g.drag(0, 60, 179, 30);
  expect(g.move.y).toBe(0);
  g.setEntrance(false);
  expect(g.move.y).toBeGreaterThan(0);
  expect(g.down.sprint).toBe(false);
  vi.advanceTimersByTime(500);
  for (const id of [1, 2, 3]) g.end(id, 300, 200, false);
  expect(presses).toEqual([]);
  g.start(4, 440, 220, 'jump');
  expect(presses).toEqual(['jump']);
});

it('accepts a fresh stick during the shot but never resurrects a released one', () => {
  const g = new Gestures({ setVirtual: vi.fn(), addLook: vi.fn(), cancelTouchCharge: vi.fn() }, 1);
  g.setEntrance(true);
  g.start(1, 60, 200, 'stick'); g.drag(1, 60, 150, 0);
  g.end(1, 60, 150, false);
  g.start(2, 80, 200, 'stick');
  g.setEntrance(false);
  expect(g.stick.id).toBe(2);
  expect(Math.hypot(g.move.x, g.move.y)).toBe(0);
  g.drag(2, 80, 150, 30);
  expect(g.move.y).toBe(1);
});
