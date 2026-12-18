// The scripted run's measurement window, driven THROUGH the instrumentation's driver hooks (CPU-only): whatever a hook
// throws — an Error, 0, undefined — the window settles, the re-key counter is restored, and the failure surfaces.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { emptyInput } from '../core/input';
import { makeTestLevel } from '../core/testLevel';
import { FIXED_DT } from '../core/contract';
import { stubCanvas } from './headless';

stubCanvas(); // the instrumented renderers' modules expect a document
const G = globalThis as Record<string, unknown>;
G.requestAnimationFrame ??= (cb: (t: number) => void) => setTimeout(() => cb(performance.now()), 1) as unknown as number;
G.cancelAnimationFrame ??= (h: number) => clearTimeout(h);

const { instrument } = await import('./instrument');
const { Probe } = await import('./probe');
const { guardRun, measureWindow } = await import('./window');
const { Loop } = await import('../core/loop');
const { Sim } = await import('../core/sim');

const probe = new Probe(600);
const cap = instrument(probe); // patches Loop / Sim / … for this test file's module graph
const tick = (cb: () => void) => void setTimeout(cb, 1);
const ORIG = THREE.Material.prototype.customProgramCacheKey;

type Hook = 'beforeStep' | 'afterFrame' | 'beforeFollow';
const THROWN: [string, () => unknown][] = [
  ['an Error', () => new Error('boom')],
  ['0', () => 0],
  ['undefined', () => undefined],
];

/** Trigger one call of the hook through the real wrapped game code. */
function fire(hook: Hook): () => void {
  if (hook === 'beforeStep') {
    const sim = new Sim(makeTestLevel());
    return () => sim.step(emptyInput(), FIXED_DT);
  }
  if (hook === 'afterFrame') {
    const loop = new Loop({ step() {}, render() {} });
    return () => {
      loop.start(); // the wrapped render hook runs afterFrame on the first frame
      setTimeout(() => loop.stop(), 30);
    };
  }
  return () => cap.camera?.follow({ x: 0, y: 0, z: 0 }, FIXED_DT, null);
}

describe('measurement window through the driver hooks', () => {
  for (const hook of ['beforeStep', 'afterFrame'] as Hook[])
    for (const [label, value] of THROWN)
      it(`${hook} throwing ${label}: the window rejects, the counter is restored, completion is reported once`, async () => {
        const errors: [unknown, boolean][] = [];
        const run = guardRun(cap, (e, inRun) => errors.push([e, inRun]));
        const thrown = value();
        cap.driver = {
          [hook]() {
            throw thrown;
          },
        };
        const window = measureWindow(run, cap.countRekeys(), tick);
        expect(THREE.Material.prototype.customProgramCacheKey).not.toBe(ORIG); // the counter is installed
        fire(hook)();
        let rejected = false;
        let reason: unknown = 'none';
        try {
          await window;
        } catch (e) {
          rejected = true;
          reason = e;
        }
        expect(rejected).toBe(true);
        expect(Object.is(reason, thrown)).toBe(true);
        expect(THREE.Material.prototype.customProgramCacheKey).toBe(ORIG);
        expect(run.failedFlag).toBe(true);
        expect(cap.driver).toBe(null); // instrument detached the failing driver
        expect(errors).toHaveLength(1);
        expect(Object.is(errors[0][0], thrown)).toBe(true);
        expect(errors[0][1]).toBe(true); // reported as a failure INSIDE the window
      });

  it('a failure outside a window is reported as such (the page publishes completion at once)', () => {
    const errors: [unknown, boolean][] = [];
    guardRun(cap, (e, inRun) => errors.push([e, inRun]));
    cap.driver = {
      beforeStep() {
        throw 0;
      },
    };
    fire('beforeStep')();
    expect(errors).toEqual([[0, false]]);
    expect(THREE.Material.prototype.customProgramCacheKey).toBe(ORIG);
  });

  it('arrival resolves with the counts and restores the counter', async () => {
    const run = guardRun(cap, () => undefined);
    cap.driver = {};
    const window = measureWindow(run, cap.countRekeys(), tick);
    const m = new THREE.MeshBasicMaterial();
    m.customProgramCacheKey();
    setTimeout(() => (run.finished = true), 5);
    const counts = await window;
    expect(counts.get(m)).toBe(1);
    expect(THREE.Material.prototype.customProgramCacheKey).toBe(ORIG);
  });
});
