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

  it('a long frame still counts as 0.1 s at most, and is followed by three steps at most: the rest is let go for good', () => {
    const l = started(1000);
    l.at(4000);
    expect(l.renders[0].frameDt).toBe(0.1); // (the watch for slow computers goes by it)
    expect(l.steps.length).toBe(3);
    l.at(4017);
    expect(l.steps.length).toBe(4);
  });

  describe('paced', () => {
    /** `n` ticks of a screen at `hz`, each up to `jitter` ms off its time; returns the steps of every picture drawn */
    function ticks(l: ReturnType<typeof started>, hz: number, n: number, jitter = 0): number[] {
      const out: number[] = [];
      for (let i = 1; i <= n; i++) {
        const drawn = l.renders.length, steps = l.steps.length;
        l.at(1000 + (i * 1000) / hz + (i % 3 - 1) * jitter);
        if (l.renders.length > drawn) out.push(l.steps.length - steps);
      }
      return out;
    }

    it.each([[60, 0], [60, 0.4], [120, 0.4], [90, 0.4], [144, 0.4]])('30 even pictures with two steps each on a screen at %i Hz (ticks %f ms off)', (hz, jitter) => {
      const l = started(1000);
      l.loop.pace = { fps: 30, maxSteps: 3 };
      const steps = ticks(l, hz, hz * 4, jitter);
      expect(steps.length).toBeGreaterThanOrEqual(hz === 144 ? 114 : 118);
      expect(steps.length).toBeLessThanOrEqual(120);
      if (hz !== 144) expect(new Set(steps)).toEqual(new Set([2]));
      expect(l.steps.length / 240).toBeCloseTo(1, 1); // and the game runs at its own speed
      for (const r of l.renders) expect(r.alpha).toBeGreaterThanOrEqual(0);
    });

    it('never more than its steps: what is beyond is let go, for the picture too, and does not come back later', () => {
      const l = started(1000);
      l.loop.pace = { fps: 30, maxSteps: 3 };
      l.at(1100); // six steps are due
      expect(l.steps.length).toBe(3);
      expect(l.renders[0].frameDt).toBeCloseTo(3 * FIXED_DT, 6);
      expect(l.renders[0].alpha).toBeLessThan(0.01);
      l.at(1100 + 1000 / 30);
      expect(l.steps.length).toBe(5);
      l.at(1100 + 1000 / 30 + 50); // three are due and three are run: nothing lost at 20 a second
      expect(l.steps.length).toBe(8);
      expect(l.renders[2].frameDt).toBeCloseTo(0.05, 6);
    });

    it('can be switched while it runs, and is off by default', () => {
      const l = started(1000);
      expect(l.loop.pace).toBeNull();
      for (let i = 1; i <= 60; i++) l.at(1000 + (i * 1000) / 60);
      expect(l.renders.length).toBe(60);
      l.loop.pace = { fps: 30, maxSteps: 3 };
      for (let i = 61; i <= 120; i++) l.at(1000 + (i * 1000) / 60);
      expect(l.renders.length).toBe(90);
      l.loop.pace = null;
      l.at(1000 + (121 * 1000) / 60);
      expect(l.renders.length).toBe(91);
    });

    it("the load of a Galaxy S24 Ultra (4 ms a step and 16 for the rest; as a fight begins 12.5 and 36): even, and no piling up", () => {
      /** the screen ticks at 60 Hz; a picture that takes longer is followed by the next tick after it */
      const play = (pace: Loop['pace']) => {
        const pictures: number[] = [], fights = () => pictures.length > 100 && pictures.length < 110;
        let next: ((now: number) => void) | null = null, n = 0, last = 0, tick = 0;
        clock = 0;
        vi.stubGlobal('requestAnimationFrame', (f: (now: number) => void) => ((next = f), 1));
        const loop = new Loop({
          step: () => { clock += fights() ? 12.5 : 4; n++; },
          render: () => { clock += fights() ? 36 : 16; pictures.push(tick - last); last = tick; },
        });
        loop.pace = pace;
        loop.start();
        while (pictures.length < 300) {
          tick = Math.max(tick + 1000 / 60, Math.floor(clock / (1000 / 60) + 1e-6) * (1000 / 60));
          clock = Math.max(clock, tick);
          next!(tick);
        }
        loop.stop();
        return { calm: pictures.slice(150), fight: Math.max(...pictures.slice(100, 115)), steps: n };
      };
      const open = play(null), even = play({ fps: 30, maxSteps: 3 });
      const jerks = (p: number[]) => p.filter((v, i) => i > 0 && Math.abs(v - p[i - 1]) > 5).length;
      console.log(`[pace] open: ${jerks(open.calm)} jerks in ${open.calm.length}, fight's worst ${open.fight.toFixed(0)} ms | paced: ${jerks(even.calm)} jerks, worst ${even.fight.toFixed(0)} ms`);
      expect(jerks(even.calm)).toBe(0);
      expect(even.calm.every((v) => Math.abs(v - 1000 / 30) < 0.01)).toBe(true);
      // (measured on the phone without any limit: 115.6 ms)
      expect(open.fight).toBeLessThan(85);
      expect(even.fight).toBeLessThan(85);
    });
  });
});
