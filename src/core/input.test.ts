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
