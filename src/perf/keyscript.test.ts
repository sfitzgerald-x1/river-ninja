import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { KeyScript } from './keyscript';
import { countRekeys } from './rekeys';
import { measureWindow, type RunState } from './window';

const ORIG = THREE.Material.prototype.customProgramCacheKey;
afterEach(() => expect(THREE.Material.prototype.customProgramCacheKey).toBe(ORIG));

describe('scripted keys', () => {
  it('a deadline closes the window mid-press: stop() releases, and a later step presses nothing again', async () => {
    const sent: string[] = [];
    const script = new KeyScript([{ code: 'KeyR', at: 0, every: 0.5 }, { code: 'KeyX', at: 0.1, every: null }], (type, code) => sent.push(`${type} ${code}`));
    const run: RunState = { finished: false, failed: undefined, failedFlag: false, active: false };
    let t = 0;
    let now = 0;
    // each tick = one fixed step; the run never finishes (finished stays false), so the deadline ends it
    const tick = (cb: () => void) => {
      t += 1 / 60;
      script.step(t, true);
      now += 1000 / 60;
      setTimeout(cb, 0);
    };
    let stopped = false;
    try {
      await expect(measureWindow(run, countRekeys(), tick, 140, () => now)).rejects.toThrow(/deadline/);
    } finally {
      stopped = true;
      script.stop();
    }
    expect(stopped).toBe(true);
    expect(run.finished).toBe(false); // (the deadline case the driver must not keep stepping in)
    const atStop = sent.length;
    // keys held at the deadline were released by stop()
    const held = new Map<string, boolean>();
    for (const e of sent) held.set(e.split(' ')[1], e.startsWith('keydown'));
    expect([...held.values()].some(Boolean)).toBe(false);
    // the next step(s), e.g. a frame already queued, press nothing
    for (let i = 0; i < 60; i++) script.step((t += 1 / 60), true);
    expect(sent.length).toBe(atStop);
    script.stop(); // idempotent
    expect(sent.length).toBe(atStop);
  });

  it('the clock starts when gameplay accepts input; aliases share one press', () => {
    const sent: string[] = [];
    const script = new KeyScript([{ code: 'KeyW', at: 0, every: null }, { code: 'ArrowUp', at: 0.1, every: null }], (type, code) => sent.push(`${type} ${code}`));
    for (let i = 0; i < 30; i++) script.step(i / 60, false); // spawning: nothing
    expect(sent).toEqual([]);
    for (let i = 30; i < 120; i++) script.step(i / 60, true);
    expect(script.clockStart).toBeCloseTo(0.5, 6);
    expect(sent).toEqual(['keydown KeyW', 'keyup KeyW']);
    expect(script.presses).toBe(1);
  });
});
