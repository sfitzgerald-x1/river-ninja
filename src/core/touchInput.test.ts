import { beforeAll, describe, expect, it } from 'vitest';
import { Input } from './input';

// minimal window stub: the Input constructor only registers listeners
beforeAll(() => {
  const g = globalThis as unknown as { window?: unknown };
  if (!g.window) g.window = { addEventListener: () => undefined, removeEventListener: () => undefined };
});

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
});
