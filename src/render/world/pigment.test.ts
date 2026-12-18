import * as T from 'three';
import { describe, expect, it } from 'vitest';
import { riverSample } from '../../core/physics';
import { makeTestLevel } from '../../core/testLevel';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { ground, riverMesh } from './pigment';

// Geometry tests need no WebGL or canvas and protect the renderer → physics alignment.
describe('ink terrain', () => {
  it('preserves row-major heights, origin, spacing and up-facing normals', () => {
    const data = terrainFromFn(-12, 14, 3, 4, 5, (x, z) => x * .2 + z * .11);
    const { geometry: g } = ground(data, new T.MeshBasicMaterial());
    const { position, normal } = g.attributes;
    for (let i = 0; i < position.count; i++) {
      expect(position.getX(i)).toBe(-12 + (i % 4) * 3);
      expect(position.getZ(i)).toBe(14 + Math.floor(i / 4) * 3);
      expect(position.getY(i)).toBeCloseTo(data.heights[i]);
      expect(normal.getY(i)).toBeGreaterThan(.9);
    }
  });

  it('stitches a steep bilinear saddle to planar neighbours within 5 cm of collision', () => {
    const data = terrainFromFn(-2, 4, 2, 3, 3, (x, z) => Math.min(x, 0) * Math.min(z - 6, 0) - x - z + 5);
    const terrain = new Heightfield(data), mesh = ground(data, new T.MeshBasicMaterial());
    const ray = new T.Raycaster(new T.Vector3(), new T.Vector3(0, -1, 0));
    let error = 0;
    for (let x = -2; x <= 2; x += .125) for (let z = 4; z <= 8; z += .125) {
      ray.ray.origin.set(x, 12, z);
      const hit = ray.intersectObject(mesh)[0];
      error = Math.max(error, Math.abs(hit.point.y - terrain.height(x, z)));
    }
    expect(error).toBeLessThanOrEqual(.05);
    // Each interior edge, including saddle-to-flat transitions, belongs to two triangles.
    const index = mesh.geometry.index!, pos = mesh.geometry.attributes.position;
    const edges = new Map<string, number>();
    for (let i = 0; i < index.count; i++) {
      const a = index.getX(i), b = index.getX(i % 3 === 2 ? i - 2 : i + 1);
      const x = (pos.getX(a) + pos.getX(b)) / 2, z = (pos.getZ(a) + pos.getZ(b)) / 2;
      if (Math.abs(x) === 2 || z === 4 || z === 8) continue;
      const key = `${Math.min(a, b)}:${Math.max(a, b)}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
    expect(new Set(edges.values())).toEqual(new Set([2]));
  });

  it('matches riverSample on slopes, inner and outer bends, banks and round caps', () => {
    const level = makeTestLevel();
    const river = { points: [{ x: 0, y: -3 }, { x: 0, y: 1 }, { x: 3, y: 5 }], widths: [2, 4, 6], surfaceY: [2, 1, -1], flow: 2 };
    for (const sign of [-1, 1]) {
      const r = { ...river, points: river.points.map(p => ({ x: sign * p.x, y: p.y })) };
      const m = riverMesh(r, new T.Texture(), level.backdrop);
      const ray = new T.Raycaster(new T.Vector3(), new T.Vector3(0, -1, 0));
      for (const [u, z] of [[0, -1], [1.5, 3], [-1.8, 1], [0, 1], [1, .4], [1, .9], [-1.3, 2],
        [1.49, -1], [1.51, -1], [-2.02, 1], [0, -3.98], [0, -4.01], [3, 7.96], [3, 8.01]]) {
        const x = u * sign, sample = riverSample(r, x, z)!;
        ray.ray.origin.set(x, 12, z);
        const hit = ray.intersectObject(m)[0];
        if (sample.dist > sample.halfWidth) expect(hit).toBeUndefined();
        else {
          expect(hit?.point.y, `surface at ${x}, ${z}`).toBeCloseTo(sample.surfaceY, 4);
          expect(hit?.uv?.y).toBeCloseTo(sample.along, 4);
        }
      }
    }
  });
});
