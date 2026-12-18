import * as T from 'three';
import { expect, it } from 'vitest';
import { makeTestLevel } from '../../core/testLevel';
import { box3 } from '../../core/math';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { Grove } from './grove';
import { fanBrush } from './foliage';
import { plantGeometry } from './trees';

function release(grove: Grove) {
  for (const mesh of grove.meshes) mesh.dispose();
  for (const geometry of new Set(grove.meshes.map(m => m.geometry))) geometry.dispose();
  (grove.meshes[0].material as T.Material).dispose();
}

it.each(['5 m relief', 'raised solid'])('anchors stealth cover to %s and caps tips at both LODs', fixture => {
  const raised = fixture === 'raised solid', level = makeTestLevel();
  level.terrain = terrainFromFn(0, 0, 1, 11, 5, x => x / 2);
  const terrain = new Heightfield(level.terrain);
  level.decor = [];
  level.solids = raised ? [{ id: 1, material: 'rock', box: box3(0, 0, 0, 10, 8, 4) }] : [];
  const box = box3(0, raised ? 8 : 0, 0, 10, raised ? 8.85 : 6.2, 4);
  level.zones = [{ id: 2, kind: 'grass', box }];
  const grove = new Grove(level), matrix = new T.Matrix4();
  for (const z of [0, 35]) {
    grove.update(new T.Vector3(5, 6, z));
    let count = 0;
    for (const mesh of grove.meshes) {
      mesh.geometry.computeBoundingBox();
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix);
        const { x, y, z } = new T.Vector3().setFromMatrixPosition(matrix);
        expect(y).toBeCloseTo(raised ? 8 : terrain.height(x, z), 5);
        const tip = mesh.geometry.boundingBox!.max.y * matrix.elements[5];
        const limit = Math.min(1.2, box.max.y - y);
        expect(tip).toBeGreaterThan(.9 * limit);
        expect(tip).toBeLessThanOrEqual(limit + 1e-5);
        count++;
      }
    }
    expect(count).toBe(65);
  }
  release(grove);
});

it('shares geometry but lets each camera cull stands behind it after LOD changes', () => {
  const level = makeTestLevel();
  level.zones = [];
  level.decor = [-32, 32].map(z => ({ id: z + 35, kind: 'pine', pos: { x: 0, y: 0, z }, yaw: 0, seed: 2, scale: 1 }));
  const grove = new Grove(level);
  const camera = new T.PerspectiveCamera(60, 1, .1, 200);
  const frustum = new T.Frustum().setFromProjectionMatrix(camera.projectionMatrix);
  grove.update(camera.position);
  const active = grove.meshes.filter(m => m.visible);
  expect(active).toHaveLength(2);
  expect(active[0].geometry).toBe(active[1].geometry);
  expect(active.filter(m => !m.frustumCulled || frustum.intersectsObject(m))).toEqual([active[0]]);
  grove.update(new T.Vector3(0, 0, 15));
  expect(grove.meshes.filter(m => m.visible && frustum.intersectsObject(m)).map(m => m.name)).toEqual(['pine-2-far']);
  release(grove);
});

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
  release(grove);
});
