import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { countRekeys } from './rekeys';
import { measureWindow, type RunState } from './window';

const tick = (cb: () => void) => void setTimeout(cb, 0);

describe('measurement window', () => {
  it('a driver failure mid-run settles the window, restores the re-key counter, then rejects', async () => {
    const orig = THREE.Material.prototype.customProgramCacheKey;
    const state: RunState = { finished: false, failed: null };
    const stop = countRekeys();
    expect(THREE.Material.prototype.customProgramCacheKey).not.toBe(orig);
    setTimeout(() => (state.failed = new Error('driver threw')), 5); // the driver is detached: `finished` never comes
    await expect(measureWindow(state, stop, tick)).rejects.toThrow('driver threw');
    expect(THREE.Material.prototype.customProgramCacheKey).toBe(orig);
  });

  it('arrival resolves with the cleanup result (the counts), counter removed', async () => {
    const orig = THREE.Material.prototype.customProgramCacheKey;
    const state: RunState = { finished: false, failed: null };
    const stop = countRekeys();
    const m = new THREE.MeshBasicMaterial();
    m.customProgramCacheKey();
    setTimeout(() => (state.finished = true), 5);
    const counts = await measureWindow(state, stop, tick);
    expect(counts.get(m)).toBe(1);
    expect(THREE.Material.prototype.customProgramCacheKey).toBe(orig);
  });
});
