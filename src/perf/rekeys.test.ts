import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { countRekeys } from './rekeys';

describe('re-key counter window', () => {
  it('counts only between start and stop, restores the original method, and survives a throw in the window', () => {
    const orig = THREE.Material.prototype.customProgramCacheKey;
    const a = new THREE.MeshBasicMaterial();
    const b = new THREE.MeshLambertMaterial();
    a.customProgramCacheKey(); // before: not counted
    const stop = countRekeys();
    let counts: Map<object, number> | null = null;
    try {
      a.customProgramCacheKey();
      a.customProgramCacheKey();
      b.customProgramCacheKey();
      throw new Error('measurement failed');
    } catch {
      /* the window ends in finally regardless */
    } finally {
      counts = stop();
    }
    expect(THREE.Material.prototype.customProgramCacheKey).toBe(orig);
    expect(counts.get(a)).toBe(2);
    expect(counts.get(b)).toBe(1);
    a.customProgramCacheKey(); // after: not counted
    expect(counts.get(a)).toBe(2);
    expect(stop()).toBe(counts); // idempotent
    expect(THREE.Material.prototype.customProgramCacheKey).toBe(orig);
  });

  it('a later patch on top is left in place; ours becomes a silent pass-through', () => {
    const proto = { customProgramCacheKey: () => 'k' } as { customProgramCacheKey(): string };
    const stop = countRekeys(proto);
    const ours = proto.customProgramCacheKey;
    const theirs = function (this: object) {
      return ours.call(this) + '!';
    };
    proto.customProgramCacheKey = theirs;
    const counts = stop();
    expect(proto.customProgramCacheKey).toBe(theirs);
    expect(proto.customProgramCacheKey()).toBe('k!');
    expect(counts.size).toBe(0);
  });
});
