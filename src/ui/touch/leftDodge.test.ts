import { afterEach, expect, it, vi } from 'vitest';
import { Input } from '../../core/input';
import { Gestures, type StickMode } from './gestures';
import { stickPreference } from './layout';

afterEach(() => vi.unstubAllGlobals());

function setup(mode: StickMode = 'dodge') {
  vi.stubGlobal('window', new EventTarget());
  const input = new Input();
  const g = new Gestures(input, 1);
  g.setMode(mode);
  g.start(1, 80, 230, 'stick');
  g.drag(1, 80, 200, 0);
  return { input, g };
}

it('fires on push two, not lift; the other thumb can tap Attack in the same step', () => {
  const { input, g } = setup();
  g.drag(1, 80, 230, 100);
  g.start(2, 720, 200, 'heavy', 270);
  g.drag(1, 104, 206, 280); // 45 degrees, still in the cone
  g.end(2, 720, 200, false, 295);
  const s = input.sample();
  expect(s.pressed).toMatchObject({ attack: true, dodge: true, sprint: false });
  expect(s.move.x).toBeGreaterThan(0);
  expect(s.move.y).toBeCloseTo(s.move.x);
  g.drag(1, 120, 190, 305);
  expect(input.sample().pressed).toMatchObject({ dodge: false, sprint: true });
});

it('keeps the second direction for exactly one step even on a fast lift', () => {
  const { input, g } = setup();
  g.drag(1, 80, 230, 90); g.drag(1, 95, 200, 135);
  g.end(1, 95, 200, false, 139);
  const s = input.sample();
  expect(s.pressed.dodge).toBe(true);
  expect(s.move.x / s.move.y).toBeCloseTo(0.5);
  expect(input.sample().move).toEqual({ x: 0, y: 0 });
});

it.each([
  ['quick reversal through centre', 230, 80, 260, 125],
  ['turn just outside the cone', 230, 105, 206, 125],
  ['never recentred', 215, 80, 200, 125],
  ['late push', 230, 80, 200, 281],
] as const)('does not dodge: %s', (_, middle, x, y, t) => {
  const { input, g } = setup();
  g.drag(1, 80, middle, 80); g.drag(1, x, y, t);
  expect(input.sample().pressed.dodge).toBe(false);
});

it('switching cancels pending pushes, keeps rim sprint and restores double-push sprint', () => {
  const { g, input } = setup('sprint');
  g.drag(1, 80, 230, 50); g.setMode('dodge'); g.drag(1, 80, 200, 100);
  expect(input.sample().pressed.dodge).toBe(false);
  g.drag(1, 80, 178, 110);
  expect(input.sample().down.sprint).toBe(true);
  g.setMode('sprint'); g.drag(1, 80, 230, 120); g.drag(1, 80, 200, 140);
  expect(input.sample().down.sprint).toBe(false);
  g.drag(1, 80, 230, 160); g.drag(1, 80, 200, 180);
  expect(input.sample().pressed).toMatchObject({ sprint: true, dodge: false });
});

it('Classic still double-pushes to sprint even on reversal and dodges on button down', () => {
  const { g, input } = setup('classic');
  g.drag(1, 80, 230, 50); g.drag(1, 80, 260, 90);
  expect(input.sample().pressed).toMatchObject({ sprint: true, dodge: false });
  g.start(2, 630, 210, 'dodge');
  expect(input.sample().pressed.dodge).toBe(true);
});

it('starts Classic, opts into Dodge and remembers Sprint even across Classic and reload', () => {
  const store = new Map();
  vi.stubGlobal('localStorage', { getItem: store.get.bind(store), setItem: store.set.bind(store) });
  const p = stickPreference();
  expect(p.mode).toBe('classic');
  p.toggleLayout(); expect(p.mode).toBe('dodge');
  p.toggleAction(); expect(stickPreference().mode).toBe('sprint');
  p.toggleLayout(); const restored = stickPreference();
  expect(restored.mode).toBe('classic');
  restored.toggleLayout(); expect(restored.mode).toBe('sprint');
});
