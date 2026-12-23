import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FIXED_DT } from './contract';
import { Loop } from './loop';

// An error in one frame is reported and costs that frame only: the loop asks for the next one all the same.

describe('Loop: a frame that throws', () => {
  let frames: ((now: number) => void)[];
  let now: number;
  beforeEach(() => {
    frames = [];
    now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.stubGlobal('requestAnimationFrame', (fn: (t: number) => void) => frames.push(fn));
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  /** One frame of `steps` fixed steps (and a little, against rounding). */
  const frame = (steps: number) => {
    now += (steps * FIXED_DT + 0.0005) * 1000;
    const fn = frames.shift();
    if (!fn) throw new Error('no frame was asked for');
    fn(now);
  };

  it('in a step: the error is seen, the next frame comes, and the failed step is not run again', () => {
    let steps = 0;
    let renders = 0;
    const loop = new Loop({
      step: () => {
        steps++;
        if (steps === 2) throw new Error('step broke');
      },
      render: () => void renders++,
    });
    loop.start();
    frame(1);
    expect([steps, renders]).toEqual([1, 1]);
    expect(() => frame(1)).toThrow('step broke');
    expect([steps, renders]).toEqual([2, 1]);
    expect(frames).toHaveLength(1);
    frame(1);
    expect([steps, renders]).toEqual([3, 2]);
    loop.stop();
  });

  it('in the drawing: the same', () => {
    let steps = 0;
    let renders = 0;
    const loop = new Loop({
      step: () => void steps++,
      render: () => {
        renders++;
        if (renders === 1) throw new Error('drawing broke');
      },
    });
    loop.start();
    expect(() => frame(1)).toThrow('drawing broke');
    expect(frames).toHaveLength(1);
    frame(1);
    expect([steps, renders]).toEqual([2, 2]);
    loop.stop();
  });

  it('once stopped, it asks for no more', () => {
    const loop = new Loop({ step: () => {}, render: () => {} });
    loop.start();
    loop.stop();
    frame(1);
    expect(frames).toHaveLength(0);
  });

  // one that stops and starts again inside a frame must leave ONE chain, thrown or not, from a step or from the drawing
  it.each([
    ['step', true],
    ['step', false],
    ['render', true],
    ['render', false],
  ] as const)('stopped and started again in a %s (throwing: %s): one chain goes on', (where, throws) => {
    let once = true;
    const again = () => {
      if (!once) return;
      once = false;
      loop.stop();
      loop.start();
      if (throws) throw new Error('broke');
    };
    let renders = 0;
    const loop: Loop = new Loop({
      step: () => void (where === 'step' && again()),
      render: () => {
        renders++;
        if (where === 'render') again();
      },
    });
    loop.start();
    if (throws) expect(() => frame(1)).toThrow('broke');
    else frame(1);
    expect(frames).toHaveLength(1);
    const before = renders;
    frame(1);
    expect(renders).toBe(before + 1);
    expect(frames).toHaveLength(1);
    loop.stop();
  });

  it('ten in a row, and it gives up; one good frame in between starts the count again', () => {
    let steps = 0;
    const loop = new Loop({
      step: () => {
        steps++;
        if (steps !== 10) throw new Error('lasting');
      },
      render: () => {},
    });
    loop.start();
    for (let i = 0; i < 9; i++) expect(() => frame(1)).toThrow('lasting');
    frame(1); // the good one
    for (let i = 0; i < 10; i++) expect(() => frame(1)).toThrow('lasting');
    expect(steps).toBe(20);
    expect(frames).toHaveLength(0);
    expect(loop.running).toBe(false);
  });

  it('at 120 Hz too: a frame that only draws does not clear the count', () => {
    let steps = 0;
    let renders = 0;
    const loop = new Loop({
      step: () => {
        steps++;
        throw new Error('lasting');
      },
      render: () => void renders++,
    });
    loop.start();
    let errors = 0;
    for (let i = 0; i < 60 && frames.length; i++) {
      try {
        frame(i % 2); // a frame without a step, then one with
      } catch {
        errors++;
      }
    }
    expect(errors).toBe(10);
    expect(steps).toBe(10);
    expect(renders).toBeGreaterThanOrEqual(9);
    expect(frames).toHaveLength(0);
  });

  it('paused: a drawing that fails now and then never adds up, one that fails for good stops the loop after ten', () => {
    let renders = 0;
    let lasting = false;
    const loop = new Loop({
      step: () => {},
      render: () => {
        renders++;
        if (lasting || renders % 20 === 0) throw new Error('drawing');
      },
    });
    loop.start();
    loop.paused = true;
    const run = (count: number) => {
      let errors = 0;
      for (let i = 0; i < count && frames.length; i++) {
        try {
          frame(1);
        } catch {
          errors++;
        }
      }
      return errors;
    };
    expect(run(399)).toBe(19);
    expect(frames).toHaveLength(1);
    lasting = true;
    expect(run(50)).toBe(10);
    expect(frames).toHaveLength(0);
  });
});
