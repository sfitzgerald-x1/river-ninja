import { afterEach, describe, expect, it, vi } from 'vitest';
import { Input } from '../../core/input';
import { Gestures, RADIUS } from './gestures';

function setup() {
  const input = { setVirtual: vi.fn(), addLook: vi.fn(), cancelTouchCharge: vi.fn() };
  const g = new Gestures(input, 1);
  const attack: boolean[] = [];
  input.setVirtual.mockImplementation(down => attack.push(!!down.attack));
  return { input, g, attack };
}

afterEach(() => vi.useRealTimers());

it('pulses only pause and lets the HUD reset any held stick before resume', () => {
  const { g, input } = setup();
  const pulses: boolean[] = [];
  input.setVirtual.mockImplementation(down => {
    expect(down.attack).toBeFalsy();
    pulses.push(!!down.pause);
  });
  g.start(1, 50, 50, 'stick'); g.drag(1, 80, 50, 0);
  g.pause();
  expect(pulses.slice(-2)).toEqual([true, false]);
  expect(g.move.x).toBeGreaterThan(0);
  g.reset(); g.pause();
  expect(g.move).toEqual({ x: 0, y: 0 });
  expect(pulses.slice(-3)).toEqual([false, true, false]);
});

describe('floating stick', () => {
  it('starts at the contact, filters jitter and scales travel continuously', () => {
    const { g } = setup();
    g.start(0, 70, 280, 'stick');
    g.drag(0, 73, 276, 0);
    expect(Math.hypot(g.move.x, g.move.y)).toBe(0);
    g.drag(0, 70, 253, 10);
    expect(g.move.y).toBeCloseTo(0.5);
    expect(g.down.sprint).toBe(false);
    g.drag(0, 70 + RADIUS, 280, 20);
    expect(g.down.sprint).toBe(true);
    g.drag(0, 130, 200, 30);
    expect(g.move.x).toBeCloseTo(0.6);
    expect(g.move.y).toBeCloseTo(0.8);
    expect(Math.hypot(g.stick.dx, g.stick.dy)).toBeCloseTo(RADIUS);
    g.end(0, 130, 200, false);
    expect(g.move).toEqual({ x: 0, y: 0 });
    expect(g.down.sprint).toBe(false);
  });

  it('double-pushes through neutral, not on consecutive moves or slow pushes', () => {
    const { g } = setup();
    g.start(1, 100, 100, 'stick');
    g.drag(1, 100, 70, 0);
    g.drag(1, 100, 69, 30);
    expect(g.down.sprint).toBe(false);
    g.drag(1, 100, 100, 90);
    g.drag(1, 100, 70, 140);
    expect(g.down.sprint).toBe(true);
    g.drag(1, 100, 100, 180);
    expect(g.down.sprint).toBe(false);
    g.drag(1, 100, 70, 600);
    expect(g.down.sprint).toBe(false);
  });
});

describe('look and sword share the right thumb', () => {
  it('never attacks on open-ground taps or cancellation', () => {
    vi.useFakeTimers();
    const { g, input, attack } = setup();
    g.start(1, 250, 240, 'look');
    vi.advanceTimersByTime(199);
    expect(attack).toEqual([]);
    g.end(1, 259, 240, false);
    expect(attack).toEqual([]);
    g.start(2, 260, 240, 'look');
    g.end(2, 260, 240, true);
    vi.advanceTimersByTime(300);
    expect(attack).not.toContain(true);
    expect(input.addLook).not.toHaveBeenCalled();
  });

  it('keeps the joystick vector on directional light presses', () => {
    const { g, input } = setup();
    const strikes: number[][] = [];
    input.setVirtual.mockImplementation((down, move) => {
      if (down.attack) strikes.push([move.x, move.y]);
    });
    g.start(1, 80, 240, 'stick');
    for (const [x, y] of [[80, 180], [80, 300], [140, 240]]) {
      g.drag(1, x, y, 10);
      g.start(2, 250, 240, 'heavy');
      g.end(2, 250, 240, false);
    }
    expect(strikes).toEqual([[0, 1], [0, -1], [1, expect.closeTo(0)]]);
  });

  it('never charges or strikes from a hold on open ground', () => {
    vi.useFakeTimers();
    const { g, attack } = setup();
    g.start(2, 250, 240, 'look');
    vi.advanceTimersByTime(200);
    expect(g.down.chargeAttack).toBeFalsy();
    vi.advanceTimersByTime(800);
    g.end(2, 250, 240, false);
    expect(attack).toEqual([]);
  });

  it('counts initial motion, commits at 10 px and never taps on drag-back or a fast flick', () => {
    vi.useFakeTimers();
    const { g, input, attack } = setup();
    g.start(1, 210, 300, 'look');
    g.drag(1, 213, 303, 5);
    expect(input.addLook).not.toHaveBeenCalled();
    g.drag(1, 216, 308, 10);
    vi.advanceTimersByTime(500);
    g.end(1, 210, 300, false);
    g.start(2, 220, 300, 'look');
    g.end(2, 260, 300, false);
    expect(input.addLook.mock.calls).toEqual([[6, 8], [-6, -8], [40, 0]]);
    expect(attack).not.toContain(true);
  });
});

describe('sword button', () => {
  afterEach(() => vi.unstubAllGlobals());

  // Contact onsets from the S24 recordings; the video shows flashes, not exact lift times.
  it.each([
    [5, [0, 230, 340, 520, 690]],
    [12, [0, 490, 730, 940, 1170, 1370, 1740, 1960, 2160, 2500, 2640, 2820]],
  ] as const)('delivers all %i taps as quick presses through Input, no heavy', (count, onsets) => {
    vi.useFakeTimers();
    vi.stubGlobal('window', new EventTarget());
    const input = new Input();
    const g = new Gestures(input, 1);
    let t = 0, quick = 0;
    for (const start of onsets) {
      vi.advanceTimersByTime(start - t);
      g.start(0, 738, 170, 'heavy');
      expect(g.swordHeld).toBe(true);
      expect(input.sample().pressed.attack).toBe(false);
      vi.advanceTimersByTime(80);
      t = start + 80;
      g.drag(0, 723, 170, t);
      g.end(0, 723, 170, false);
      const stroke = input.sample();
      if (stroke.pressed.attack) quick++;
      expect(stroke.pressed.heavy || stroke.pressed.chargeAttack).toBe(false);
      expect(input.sample().released.attack).toBe(true);
    }
    vi.advanceTimersByTime(500);
    expect(input.sample().pressed.heavy).toBe(false);
    expect(quick).toBe(count);
    expect(input.takeLook(0)).toEqual({ x: 0, y: 0 });
    input.dispose();
  });

  it('taps up to 199 ms; catches a late timer using touch event time', () => {
    vi.useFakeTimers();
    const { g, input, attack } = setup();
    g.start(0, 0, 0, 'heavy', 5);
    vi.advanceTimersByTime(199);
    g.end(0, 0, 0, false, 204);
    expect(attack).toEqual([true, false]);
    const heavy: boolean[] = [];
    input.setVirtual.mockImplementation(down => heavy.push(!!down.chargeAttack));
    g.start(0, 0, 0, 'heavy', 210);
    g.end(0, 0, 0, false, 410);
    vi.advanceTimersByTime(250);
    expect(heavy).toEqual([true, false]);
  });

  it('cancels pending strokes on lost contact, reuse, cancellation and reset', () => {
    vi.useFakeTimers();
    const { g, input } = setup();
    const blows: string[] = [];
    input.setVirtual.mockImplementation(down => {
      if (down.attack || down.heavy || down.chargeAttack) blows.push('unexpected');
    });
    for (const cancel of [() => g.reconcile([]), () => g.reconcile([{ identifier: 1 }], [{ identifier: 1 }]),
      () => g.end(1, 0, 0, true), () => g.reset()]) {
      g.start(1, 0, 0, 'heavy');
      vi.advanceTimersByTime(199);
      cancel();
      vi.advanceTimersByTime(250);
      g.end(1, 0, 0, false);
      expect(g.swordHeld).toBe(false);
    }
    expect(blows).toEqual([]);
  });

  it('fires a contextual blow immediately and never repeats on lift or starts a windup', () => {
    vi.useFakeTimers();
    const { g, attack } = setup();
    g.contextReady = true;
    g.start(2, 0, 0, 'heavy');
    expect(attack).toEqual([true, false]);
    g.contextReady = false;
    vi.advanceTimersByTime(1200);
    g.end(2, 0, 0, false);
    expect(attack).toEqual([true, false]);
  });

  it('does not strike after a system cancellation before or after sampling the charge', () => {
    vi.useFakeTimers();
    vi.stubGlobal('window', new EventTarget());
    const input = new Input();
    const g = new Gestures(input, 1);
    for (const sample of [true, false]) for (const cancel of [() => g.end(1, 775, 150, true), () => g.reset(), () => g.pause(),
      () => g.reconcile([]), () => g.setEntrance(true)]) {
      g.start(1, 715, 150, 'heavy');
      vi.advanceTimersByTime(350);
      if (sample) expect(input.sample().pressed.chargeAttack).toBe(true);
      cancel();
      g.end(1, 775, 150, false);
      g.setEntrance(false);
      for (let i = 0; i < 2; i++) {
        const s = input.sample();
        expect(s.pressed.attack || s.pressed.chargeAttack || s.down.chargeAttack || s.released.chargeAttack).toBe(false);
      }
    }
    input.dispose();
  });

  it('charges once at 200 ms, tolerates a slide and leaves the stick and camera independent', () => {
    vi.useFakeTimers();
    const { g, input, attack } = setup();
    g.start(1, 60, 400, 'stick');
    g.drag(1, 60, 320, 10);
    input.setVirtual.mockClear();
    g.start(2, 310, 380, 'heavy');
    g.start(3, 311, 380, 'heavy');
    g.drag(2, 210, 360, 20);
    g.start(4, 240, 200, 'look');
    g.drag(4, 280, 220, 50);
    expect(input.addLook).toHaveBeenCalledWith(40, 20);
    vi.advanceTimersByTime(199);
    expect(input.setVirtual).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(g.down.chargeAttack).toBe(true);
    g.drag(2, 180, 320, 250);
    expect(input.addLook).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1300);
    expect(input.setVirtual).toHaveBeenCalledTimes(1);
    expect(g.down.chargeAttack).toBe(true);
    expect(g.move.y).toBe(1);
    g.end(2, 210, 360, false);
    expect(g.down.chargeAttack).toBe(false);
    expect(attack).not.toContain(true);
  });
});

describe('boss abilities and restart', () => {
  it('sends Fire immediately and preserves the stick through simultaneous ability taps', () => {
    const { g, attack } = setup();
    g.start(1, 70, 320, 'stick');
    g.start(2, 270, 330, 'ability2');
    expect(g.down.ability2).toBe(true);
    g.drag(1, 70, 230, 10);
    g.drag(2, 130, 250, 15);
    for (const action of ['ability1', 'ability3'] as const) {
      g.start(3, 270, 300, action);
      expect(g.down[action]).toBe(true);
      expect(g.move.y).toBe(1);
      g.end(3, 270, 300, false);
      expect(g.down[action]).toBe(false);
    }
    expect(g.down).toMatchObject({ sprint: true, ability2: true });
    g.end(2, 130, 250, false);
    expect(g.down).toMatchObject({ sprint: true, ability2: false });
    expect(attack).not.toContain(true);
  });

  it('releases an ability that becomes locked without swallowing the next press', () => {
    const { g } = setup();
    g.start(0, 260, 450, 'ability2');
    g.cancelButton('ability2');
    expect(g.down.ability2).toBe(false);
    g.start(1, 260, 450, 'ability2');
    expect(g.down.ability2).toBe(true);
    g.reset();
    expect(g.down.ability2).toBe(false);
  });

  it('restarts only on a fresh tap, never on a stale lift, drag, cancel or charge', () => {
    vi.useFakeTimers();
    const { g, input, attack } = setup();
    g.start(0, 240, 240, 'look');
    g.reset();
    g.end(0, 240, 240, false);
    g.start(1, 100, 280, 'restart');
    vi.advanceTimersByTime(500);
    g.end(1, 100, 280, true);
    g.start(2, 300, 240, 'restart');
    g.end(2, 260, 240, false);
    expect(input.addLook).not.toHaveBeenCalled();
    expect(attack).not.toContain(true);
    g.start(3, 90, 280, 'restart');
    g.end(3, 90, 280, false);
    expect(attack.slice(-2)).toEqual([true, false]);
  });
});

describe('independent touch identifiers', () => {
  it('cancels missing owners without a slash and preserves a live finger on another target', () => {
    vi.useFakeTimers();
    const { g, attack } = setup();
    g.start(0, 70, 320, 'stick');
    g.drag(0, 70, 240, 10);
    g.start(2, 280, 180, 'look');
    g.start(3, 320, 400, 'jump');
    g.start(4, 250, 400, 'throw');
    const live = [{ identifier: 3 }];
    expect(g.reconcile(live)).toBe(true);
    expect(g.stick.id).toBeNull();
    expect(g.move).toEqual({ x: 0, y: 0 });
    expect(g.down).toMatchObject({ sprint: false, jump: true, throw: false });
    vi.advanceTimersByTime(300);
    expect(attack).not.toContain(true);
    expect(g.reconcile(live)).toBe(false);
  });

  it('frees a reused identifier before assigning its fresh contact', () => {
    vi.useFakeTimers();
    const { g } = setup();
    g.start(0, 240, 200, 'heavy');
    vi.advanceTimersByTime(250);
    expect(g.down.chargeAttack).toBe(true);
    const fresh = [{ identifier: 0 }];
    expect(g.reconcile(fresh, fresh)).toBe(true);
    g.start(0, 100, 250, 'stick');
    g.drag(0, 160, 250, 300);
    expect(g.down.chargeAttack).toBe(false);
    expect(g.move.x).toBe(1);
    expect(g.reconcile(fresh, fresh)).toBe(true);
    g.start(0, 80, 200, 'stick');
    expect(g.stick).toMatchObject({ id: 0, x: 80, y: 200 });
    expect(g.move).toEqual({ x: 0, y: 0 });
  });

  it('keeps roles across halves and ignores competing fingers', () => {
    const { g, input } = setup();
    g.start(7, 90, 200, 'stick');
    g.start(3, 250, 220, 'look');
    g.start(0, 315, 350, 'jump');
    g.start(5, 20, 100, 'stick');
    g.start(6, 300, 300, 'jump');
    g.drag(7, 250, 200, 50);
    g.drag(3, 110, 180, 60);
    g.end(6, 300, 300, false);
    g.end(5, 20, 100, true);
    expect(g.down.jump).toBe(true);
    expect(g.move.x).toBe(1);
    expect(input.addLook).toHaveBeenCalledWith(-140, -40);
    g.end(3, 110, 180, false);
    g.end(0, 315, 350, true);
    expect(g.down.jump).toBe(false);
    expect(g.down.sprint).toBe(true);
  });

  it('releases only the cancelled finger, even while charging', () => {
    vi.useFakeTimers();
    const { g } = setup();
    g.start(3, 300, 430, 'heavy');
    g.start(5, 270, 560, 'lock');
    g.start(7, 280, 600, 'throw');
    vi.advanceTimersByTime(250);
    g.end(5, 270, 560, true);
    expect(g.down).toMatchObject({ chargeAttack: true, lock: false, throw: true });
    g.end(3, 300, 430, true);
    expect(g.down).toMatchObject({ chargeAttack: false, throw: true });
    g.end(7, 280, 600, false);
    expect(g.down.throw).toBe(false);
  });

  it('keeps Sneak at the rim through Dodge until the motor breaks crouch', () => {
    const { g, input } = setup();
    g.start(1, 80, 200, 'stick');
    g.start(2, 300, 300, 'sneak');
    g.end(2, 300, 300, false);
    g.drag(1, 80, 120, 0);
    expect(g.down.sneak).toBe(true);
    expect(g.down.sprint).toBe(false);
    g.start(3, 300, 200, 'dodge');
    expect(g.down).toMatchObject({ sneak: true, sprint: false, dodge: true });
    input.setVirtual.mockClear();
    expect(g.clearSneak()).toBe(true);
    expect(g.down).toMatchObject({ sneak: false, sprint: true, dodge: true });
    expect(g.clearSneak()).toBe(false);
    expect(input.setVirtual).toHaveBeenCalledOnce();
  });

  it('clears held actions, stick, pending charge and owners on reset', () => {
    vi.useFakeTimers();
    const { g, attack } = setup();
    g.start(1, 80, 200, 'stick');
    g.drag(1, 80, 140, 10);
    g.start(2, 250, 220, 'look');
    g.start(3, 300, 300, 'throw');
    g.reset();
    vi.advanceTimersByTime(500);
    expect(attack).not.toContain(true);
    expect(Object.values(g.down).some(Boolean)).toBe(false);
    expect(g.move).toEqual({ x: 0, y: 0 });
    g.start(4, 300, 300, 'throw');
    expect(g.down.throw).toBe(true);
  });
});
