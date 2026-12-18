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
const { Input } = await import('../core/input');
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
