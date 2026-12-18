import { beforeAll, describe, expect, it } from 'vitest';
import { Input } from './input';

// minimal window stub: the Input constructor only registers listeners
// minimal window stub that can dispatch the key / blur listeners the Input registers
const listeners = new Map<string, ((e: unknown) => void)[]>();
beforeAll(() => {
  (globalThis as unknown as { window: unknown }).window = {
    addEventListener: (t: string, fn: (e: unknown) => void) => listeners.set(t, [...(listeners.get(t) ?? []), fn]),
    removeEventListener: () => undefined,
  };
});
const fire = (type: string, code = '') => {
  for (const fn of listeners.get(type) ?? []) fn({ code, repeat: false, preventDefault: () => undefined });
};

describe('Input virtual (touch) controls', () => {
  it('a virtual joystick drives move and virtual buttons press / release actions like a pad', () => {
    const inp = new Input();
    inp.setVirtual({ attack: true }, { x: 0, y: 0.8 });
    const a = inp.sample();
    expect(a.move.y).toBeCloseTo(0.8);
    expect(a.down.attack).toBe(true);
    expect(a.pressed.attack).toBe(true);
    const b = inp.sample();
    expect(b.pressed.attack).toBe(false);
    expect(b.down.attack).toBe(true);
    inp.setVirtual({}, { x: 0, y: 0 });
    const c = inp.sample();
    expect(c.released.attack).toBe(true);
    expect(c.move.x).toBe(0);
    expect(c.move.y).toBe(0);
  });

  it('a tap that presses and releases between two steps still registers as one press', () => {
    const inp = new Input();
    inp.setVirtual({ attack: true }, { x: 0, y: 0 });
    inp.setVirtual({}, { x: 0, y: 0 });
    const a = inp.sample();
    expect(a.pressed.attack).toBe(true);
    const b = inp.sample();
    expect(b.released.attack).toBe(true);
    expect(b.pressed.attack).toBe(false);
  });

  it('touch-drag look accumulates like mouse movement', () => {
    const inp = new Input();
    inp.addLook(12, -4);
    inp.addLook(3, 1);
    const l = inp.takeLook(1 / 60);
    expect(l.x).toBe(15);
    expect(l.y).toBe(-3);
    expect(inp.takeLook(1 / 60).x).toBe(0);
  });

  it('keyboard and touch holding the same action never double-press or release early', () => {
    listeners.clear();
    const inp = new Input();
    inp.setVirtual({ attack: true }, { x: 0, y: 0 });
    expect(inp.sample().pressed.attack).toBe(true);
    inp.setVirtual({ jump: true }, { x: 0, y: 0 });
    expect(inp.sample().pressed.jump).toBe(true);
    fire('keydown', 'Space'); // Space = jump while the touch button already holds it
    const a = inp.sample();
    expect(a.pressed.jump).toBe(false);
    fire('keyup', 'Space'); // releasing the key must not release the touch hold
    const b = inp.sample();
    expect(b.released.jump).toBe(false);
    expect(b.down.jump).toBe(true);
  });

  it('window blur releases virtual controls', () => {
    listeners.clear();
    const inp = new Input();
    inp.setVirtual({ sprint: true }, { x: 0, y: 1 });
    inp.sample();
    fire('blur');
    const s = inp.sample();
    expect(s.down.sprint).toBe(false);
    expect(s.released.sprint).toBe(true);
    expect(s.move.y).toBe(0);
  });

  it('a virtual jump clears a toggled sneak, like the Space key', () => {
    listeners.clear();
    const inp = new Input();
    fire('keydown', 'KeyC'); // toggle sneak on
    expect(inp.sample().down.sneak).toBe(true);
    inp.setVirtual({ jump: true }, { x: 0, y: 0 });
    expect(inp.sample().down.sneak).toBe(false);
  });

  it('mouse buttons merge with keys and touch through one path (no double press, no early release)', () => {
    listeners.clear();
    const canvasListeners = new Map<string, ((e: unknown) => void)[]>();
    const canvas = {
      addEventListener: (t: string, fn: (e: unknown) => void) => canvasListeners.set(t, [...(canvasListeners.get(t) ?? []), fn]),
      removeEventListener: () => undefined,
      focus: () => undefined,
    } as unknown as HTMLElement;
    const inp = new Input(canvas);
    (inp as unknown as { pointerLock: boolean }).pointerLock = false;
    const mouse = (type: string, button: number) => {
      const e = { button, preventDefault: () => undefined };
      for (const fn of canvasListeners.get(type) ?? []) fn(e);
      for (const fn of listeners.get(type) ?? []) fn(e);
    };
    mouse('mousedown', 0); // left click = attack
    expect(inp.sample().pressed.attack).toBe(true);
    inp.setVirtual({ attack: true }, { x: 0, y: 0 }); // touch strike while the mouse already holds attack: no second press
    expect(inp.sample().pressed.attack).toBe(false);
    inp.setVirtual({}, { x: 0, y: 0 }); // lifting the touch must not release the held mouse button
    const a = inp.sample();
    expect(a.released.attack).toBe(false);
    expect(a.down.attack).toBe(true);
    mouse('mouseup', 0);
    expect(inp.sample().released.attack).toBe(true);
  });

  it('X / R / F press only the abilities (Berserk / Fire / Phase); E throws (user design)', () => {
    listeners.clear();
    const inp = new Input();
    for (const [code, action] of [['KeyX', 'ability1'], ['KeyR', 'ability2'], ['KeyF', 'ability3'], ['KeyE', 'throw']] as const) {
      fire('keydown', code);
      const s = inp.sample();
      const pressed = Object.entries(s.pressed).filter(([, v]) => v).map(([k]) => k);
      expect(pressed).toEqual([action]);
      fire('keyup', code);
      inp.sample();
    }
  });

  it('right mouse presses and releases only `heavy` (it is no longer a throw alias; review #54)', () => {
    listeners.clear();
    const canvasListeners = new Map<string, ((e: unknown) => void)[]>();
    const canvas = {
      addEventListener: (t: string, fn: (e: unknown) => void) => canvasListeners.set(t, [...(canvasListeners.get(t) ?? []), fn]),
      removeEventListener: () => undefined,
      focus: () => undefined,
    } as unknown as HTMLElement;
    const inp = new Input(canvas);
    (inp as unknown as { pointerLock: boolean }).pointerLock = false;
    const mouse = (type: string, button: number) => {
      const e = { button, preventDefault: () => undefined };
      for (const fn of canvasListeners.get(type) ?? []) fn(e);
      for (const fn of listeners.get(type) ?? []) fn(e);
    };
    const only = (m: Record<string, boolean>) => Object.entries(m).filter(([, v]) => v).map(([k]) => k);
    mouse('mousedown', 2);
    expect(only(inp.sample().pressed)).toEqual(['heavy']);
    expect(only(inp.sample().pressed)).toEqual([]); // held: no second press
    mouse('mouseup', 2);
    expect(only(inp.sample().released)).toEqual(['heavy']);
  });

  it('gamepad RB = heavy, B = dodge, Y = throw (review #54)', () => {
    listeners.clear();
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
    const pad = { connected: true, buttons, axes: [0, 0, 0, 0] };
    const nav = globalThis as unknown as { navigator?: unknown };
    const prev = nav.navigator;
    Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => [pad] }, configurable: true, writable: true });
    try {
      const inp = new Input();
      const only = (m: Record<string, boolean>) => Object.entries(m).filter(([, v]) => v).map(([k]) => k);
      for (const [idx, action] of [[5, 'heavy'], [1, 'dodge'], [3, 'throw']] as const) {
        buttons[idx].pressed = true;
        expect(only(inp.sample().pressed)).toEqual([action]);
        buttons[idx].pressed = false;
        expect(only(inp.sample().released)).toEqual([action]);
      }
    } finally {
      Object.defineProperty(globalThis, 'navigator', { value: prev, configurable: true, writable: true });
    }
  });
});
