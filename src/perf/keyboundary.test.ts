// The scripted-key boundary through the game's REAL Input: a press sent before a step's input sample is read by that
// step; when the window then closes, stop()'s keyup leaves nothing latched for the next step. (Sent inside the step —
// after the sample — the same press would surface as a tap one step AFTER the window: the bug this guards.)
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { KeyScript } from './keyscript';
import { countRekeys } from './rekeys';
import { invulnerableDuring, measureWindow, type RunState } from './window';

const G = globalThis as Record<string, unknown>;
G.window ??= new EventTarget();
G.KeyboardEvent ??= class extends Event {
  code: string;
  repeat = false;
  constructor(type: string, init: { code?: string } = {}) {
    super(type);
    this.code = init.code ?? '';
  }
};
const { Input, emptyInput } = await import('../core/input');
const { Sim } = await import('../core/sim');
const { makeTestLevel } = await import('../core/testLevel');
const { FIXED_DT } = await import('../core/contract');
const win = G.window as EventTarget;
const send = (type: 'keydown' | 'keyup', code: string) => win.dispatchEvent(new (G.KeyboardEvent as typeof KeyboardEvent)(type, { code }));

describe('scripted keys at the window boundary (real core Input)', () => {
  it('sent before the sample: the press is read in-window, and nothing is pressed after the window closes', () => {
    const input = new Input();
    const script = new KeyScript([{ code: 'KeyR', at: 0, every: null }], send);
    // the closing step: the script presses (pre-sample), the step samples it, then the window closes
    script.step(0, true);
    const inWindow = input.sample();
    expect(inWindow.pressed.ability2).toBe(true);
    script.stop(); // the window closed: keyup
    for (let i = 0; i < 3; i++) expect(input.sample().pressed.ability2, `step ${i} after the window`).toBe(false);
    input.dispose?.();
  });
  it('(the bug) sent after the sample: the same press surfaces as a tap AFTER the window', () => {
    const input = new Input();
    const script = new KeyScript([{ code: 'KeyR', at: 0, every: null }], send);
    expect(input.sample().pressed.ability2).toBe(false); // the step samples first …
    script.step(0, true); // … then the driver presses inside Sim.step
    script.stop(); // the window closes
    expect(input.sample().pressed.ability2).toBe(true); // a press executed after the measurement
    input.dispose?.();
  });
});

describe('the attack workload is scoped to the window', () => {
  const ORIG = THREE.Material.prototype.customProgramCacheKey;
  const tick = (cb: () => void) => void setTimeout(cb, 0);
  const fresh = (): RunState => ({ finished: false, failed: undefined, failedFlag: false, active: false });
  it('on during the window; restored on success, on a deadline and on a throw', async () => {
    const cap = { invulnerable: false };
    const seen: boolean[] = [];
    // success
    const ok = fresh();
    await invulnerableDuring(cap, () => {
      seen.push(cap.invulnerable);
      setTimeout(() => (ok.finished = true), 2);
      return measureWindow(ok, countRekeys(), tick, 1000);
    });
    expect(cap.invulnerable).toBe(false);
    // deadline
    let now = 0;
    await expect(invulnerableDuring(cap, () => measureWindow(fresh(), countRekeys(), (cb) => ((now += 50), tick(cb)), 200, () => now))).rejects.toThrow(/deadline/);
    expect(cap.invulnerable).toBe(false);
    // a driver failure
    const failed = fresh();
    failed.failedFlag = true;
    failed.failed = 0;
    await expect(invulnerableDuring(cap, () => measureWindow(failed, countRekeys(), tick, 1000))).rejects.toBe(0);
    expect(cap.invulnerable).toBe(false);
    // a throw before the window even opens
    await expect(invulnerableDuring(cap, () => Promise.reject(new Error('setup')))).rejects.toThrow('setup');
    expect(cap.invulnerable).toBe(false);
    expect(seen).toEqual([true]);
    expect(THREE.Material.prototype.customProgramCacheKey).toBe(ORIG);
  });
});

describe('the key clock is SIM time (hit-stop / slow motion scale it)', () => {
  it('a press at T fires before the first step whose sim time reaches T, even through a 0.1× hit-stop', () => {
    const sim = new Sim(makeTestLevel());
    const sent: { type: string; simT: number; loopT: number }[] = [];
    let loopT = 0;
    const script = new KeyScript([{ code: 'KeyR', at: 0.5, every: null }], (type) => sent.push({ type, simT: sim.time, loopT }));
    let t0 = -1;
    const starts: number[] = [];
    for (let i = 0; i < 120 && !sent.length; i++) {
      // a hit-stop: steps 10 … 40 run at 0.1× (the game's scale), the loop's clock does not slow
      const scale = i >= 10 && i < 40 ? 0.1 : 1;
      script.step(sim.time, true); // the pre-input hook, on the sim clock
      if (t0 < 0) t0 = script.clockStart;
      starts.push(sim.time);
      sim.step(emptyInput(), FIXED_DT * scale);
      loopT += FIXED_DT;
    }
    expect(sent.length).toBe(1);
    const fired = sent[0];
    // the first step starting at sim time ≥ T: this one, not the one before
    expect(fired.simT - t0).toBeGreaterThanOrEqual(0.5 - 1e-9);
    expect(starts[starts.length - 2] - t0).toBeLessThan(0.5);
    // the loop's unscaled clock had passed T long before (the bug: it would have fired ≈ 0.45 s of loop time early)
    expect(fired.loopT).toBeGreaterThan(0.5 + 0.4);
  });
});
