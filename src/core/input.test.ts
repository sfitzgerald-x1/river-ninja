import { afterEach, describe, expect, it } from 'vitest';
import { Input } from './input';

/** A stand-in window (tests run in node): records listeners so a test can deliver key events. */
function fakeWindow() {
  const listeners = new Map<string, ((e: unknown) => void)[]>();
  const w = {
    addEventListener: (type: string, fn: (e: unknown) => void) => {
      listeners.set(type, [...(listeners.get(type) ?? []), fn]);
    },
    removeEventListener: () => {},
  };
  const fire = (type: string, e: Record<string, unknown>) =>
    (listeners.get(type) ?? []).forEach((fn) => fn({ preventDefault() {}, ...e }));
  return { w, fire };
}

const g = globalThis as unknown as { window?: unknown };
const saved = g.window;
afterEach(() => {
  g.window = saved;
});

describe('Input: a held pause key is one press', () => {
  it("an auto-repeat that arrives first (Esc's own keydown spent on the pointer lock) does not toggle pause", () => {
    const { w, fire } = fakeWindow();
    g.window = w;
    const input = new Input();
    fire('keydown', { code: 'Escape', repeat: true });
    expect(input.sample().pressed.pause).toBeFalsy();
    input.dispose();
  });

  it('a fresh press still toggles, and its repeats do not press again', () => {
    const { w, fire } = fakeWindow();
    g.window = w;
    const input = new Input();
    fire('keydown', { code: 'KeyP', repeat: false });
    expect(input.sample().pressed.pause).toBe(true);
    fire('keydown', { code: 'KeyP', repeat: true });
    expect(input.sample().pressed.pause).toBeFalsy();
    input.dispose();
  });
});

describe('Input: the stick between two steps', () => {
  it('a push that begins and ends there is told once as `moved`, and moves nobody; a held one is told in every step', () => {
    g.window = fakeWindow().w;
    const input = new Input(), told = () => { const { move, moved } = input.sample(); return [move.x, move.y, moved]; };
    expect(told()).toEqual([0, 0, false]);
    input.setVirtual({}, { x: 0.4, y: 0 });
    input.setVirtual({}, { x: 0, y: 0 });
    expect([told(), told()]).toEqual([[0, 0, true], [0, 0, false]]);
    input.setVirtual({}, { x: 0, y: 1 });
    expect([told(), told()]).toEqual([[0, 1, true], [0, 1, true]]);
    input.setVirtual({}, { x: 0, y: 0 });
    expect([told(), told()], 'let go').toEqual([[0, 0, false], [0, 0, false]]);
    input.dispose();
  });
});
