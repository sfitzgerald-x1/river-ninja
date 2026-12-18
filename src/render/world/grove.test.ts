import * as T from 'three';
import { expect, it } from 'vitest';
import { makeTestLevel } from '../../core/testLevel';
import { Grove } from './grove';
import { fanBrush } from './foliage';
import { plantGeometry } from './trees';

it('uses volumetric vegetation at both distances; far trees reduce mesh cost', () => {
  for (const kind of ['pine', 'blossom', 'bamboo', 'grass', 'reeds', 'bush'] as const) {
    const near = plantGeometry(kind, 0, true), far = plantGeometry(kind, 0, false);
    expect(far.index!.count).toBeLessThan(near.index!.count);
    for (const g of [near, far]) {
      g.computeBoundingBox();
      expect(Math.min(...g.boundingBox!.getSize(new T.Vector3()).toArray())).toBeGreaterThan(.25);
      g.dispose();
    }
  }
});

it('keeps the wood gutter opaque and tapers each foliage dab to transparent edges', () => {
  const stamp = fanBrush();
  const rgba = stamp.image.data!;
  const alpha = (u: number, v: number) => rgba[(Math.floor(v * 512) * 512 + Math.floor(u * 512)) * 4 + 3];
  expect(alpha(.04, .04)).toBe(255);
  expect(alpha(.594, .5)).toBe(255);
  for (const uv of [.194, .994]) {
    expect(alpha(uv, .01)).toBe(0);
    expect(alpha(uv, .99)).toBe(0);
  }
  stamp.dispose();
});

it('reuses mesh instances when crossing LOD thresholds', () => {
  const level = makeTestLevel();
  level.zones = [];
  level.decor = [0, 4].map(x => ({ id: x + 1, kind: 'pine', pos: { x, y: 0, z: 0 }, yaw: 0, seed: 2, scale: 1 }));
  const grove = new Grove(level);
  expect(grove.meshes).toHaveLength(2);
  for (const [x, near, far] of [[0, 2, 0], [44, 1, 1], [65, 0, 2], [280, 0, 0]]) {
    grove.update(new T.Vector3(x, 0, 0));
    expect(grove.meshes.map(m => m.count)).toEqual([near, far]);
  }
  for (const m of grove.meshes) { m.dispose(); m.geometry.dispose(); }
  (grove.meshes[0].material as T.Material).dispose();
});
