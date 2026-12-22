import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FIXED_DT } from './contract';
import { Loop } from './loop';

describe('Loop', () => {
  let frame: ((now: number) => void) | null = null;
  let clock = 0;

  beforeEach(() => {
    frame = null;
    vi.stubGlobal('performance', { now: () => clock });
    vi.stubGlobal('requestAnimationFrame', (f: (now: number) => void) => ((frame = f), 1));
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });
  afterEach(() => vi.unstubAllGlobals());

  /** a loop started when performance.now() reads `at` ms, recording what it was asked to do */
  function started(at: number) {
    clock = at;
    const steps: number[] = [];
    const renders: { alpha: number; frameDt: number }[] = [];
    const loop = new Loop({ step: (dt) => void steps.push(dt), render: (alpha, frameDt) => void renders.push({ alpha, frameDt }) });
    loop.start();
    return { loop, steps, renders, at: (now: number) => frame!(now) };
  }

  it('a first frame stamped before start() neither runs time backwards nor holds the sim up', () => {
    const l = started(5000);
    l.at(2000); // three seconds "early", as after a long load
    expect(l.renders[0]).toEqual({ alpha: 0, frameDt: 0 });
    expect(l.steps.length).toBe(0);
    for (let i = 1; i <= 30; i++) l.at(2000 + i * 20); // 0.6 s of ordinary frames
    expect(l.steps.length).toBeGreaterThanOrEqual(35); // 36 steps are due, give or take rounding
    expect(l.steps.length).toBeLessThanOrEqual(36);
    for (const r of l.renders) {
      expect(r.frameDt).toBeGreaterThanOrEqual(0);
      expect(r.alpha).toBeGreaterThanOrEqual(0);
      expect(r.alpha).toBeLessThan(1);
    }
  });

  it('an ordinary first frame is counted in full', () => {
    const l = started(1000);
    l.at(1020);
    expect(l.steps).toEqual([FIXED_DT]);
    expect(l.renders[0].frameDt).toBeCloseTo(0.02, 9);
  });

  it('a long frame still counts as 0.1 s at most', () => {
    const l = started(1000);
    l.at(4000);
    expect(l.renders[0].frameDt).toBe(0.1);
  });
});
