import * as T from 'three';
import { describe, expect, it } from 'vitest';
import { riverSample } from '../../core/physics';
import { makeTestLevel } from '../../core/testLevel';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { ground, riverMeshes } from './pigment';
import { terrainTiles } from './tiles';
import { snowBand } from './snow';
import { snowAt } from '../../core/snow';

// Geometry tests need no WebGL or canvas and protect the renderer → physics alignment.
describe('ink terrain', () => {
  it('matches core accumulation for ground and bamboo, including invalid or absent bands',()=>{
    const level=makeTestLevel(),b=level.backdrop;
    for(const snow of [undefined,{line:0,full:0},{line:0,full:NaN},{line:30,full:22}]) {
      b.snow=snow;
      expect(snowBand(b)).toBeUndefined();
    }
    b.snow={line:47,full:58};
    const band=snowBand(b)!;
    for(const h of [0,47,49,52.5,57,58,90])
      expect(T.MathUtils.clamp((h-band.x)*band.y,0,1)).toBeCloseTo(snowAt(level,h));
  });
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

  it('gives a non-grid aligned plateau one surface, including shared edges and stitched cells', () => {
    const data = terrainFromFn(0, 0, 2, 9, 9, (x, z) => x < 2 && z < 2 ? 3 : 4);
    const source = data.heights.slice();
    const mesh = ground(data, new T.MeshBasicMaterial(), [2.15, 6.43].map((z, id) => ({
      id, material: 'rock', box: { min: { x: 3.76, y: -5, z }, max: { x: 9.66, y: 4, z: id ? 9.9 : 6.43 } },
    })));
    expect(data.heights).toEqual(source);
    const ray = new T.Raycaster(new T.Vector3(), new T.Vector3(0, -1, 0));
    for (const z of [2.15, 3.99, 6.42, 6.43, 6.46, 9.9]) for (let x = 3.76; x < 9.67; x += .1) {
      ray.ray.origin.set(x, 6, z);
      expect(ray.intersectObject(mesh)[0].point.y).toBeCloseTo(3.976, 5);
    }
    ray.ray.origin.set(13, 6, 13);
    expect(ray.intersectObject(mesh)[0].point.y).toBe(4);
  });

  it('partitions a large field without dropping triangles or duplicating attributes', () => {
    const source = new T.Mesh(new T.PlaneGeometry(512, 512, 256, 256).rotateX(-Math.PI / 2), new T.MeshBasicMaterial());
    const tiles = terrainTiles(source);
    expect(tiles.length).toBeGreaterThan(1);
    expect(tiles.reduce((sum, t) => sum + t.geometry.index!.count, 0)).toBe(source.geometry.index!.count);
    const p = new T.Vector3();
    for (const { geometry } of tiles) {
      expect(geometry.attributes.position).toBe(source.geometry.attributes.position);
      expect(geometry.attributes.normal).toBe(source.geometry.attributes.normal);
      expect(geometry.boundingSphere!.radius).toBeLessThan(100);
      for (const i of geometry.index!.array) {
        if (!geometry.boundingBox!.containsPoint(p.fromBufferAttribute(geometry.attributes.position, i))) throw new Error('culled tile corner');
      }
      geometry.dispose();
    }
    source.geometry.dispose(); source.material.dispose();
  });

  it('never interpolates across a height step in legacy unsplit data', () => {
    const river = { points: [0, 4, 6, 11].map(y => ({ x: 0, y })), widths: [4, 4, 4, 4], surfaceY: [22, 22, 0, 0], flow: 2 };
    const meshes = riverMeshes(river, new T.Texture(), makeTestLevel().backdrop);
    expect(meshes).toHaveLength(1);
    for (const z of [-1, 2, 4.5, 5.5, 8, 12]) {
      const hits = new T.Raycaster(new T.Vector3(.23, 25, z), new T.Vector3(0, -1, 0)).intersectObjects(meshes);
      if(z>4 && z<6) { expect(hits).toHaveLength(0); continue; }
      expect(hits).toHaveLength(1);
      expect(hits[0].point.y).toBeCloseTo(riverSample(river, .23, z)!.surfaceY);
      expect(hits[0].uv!.y).toBeCloseTo(z < 0 ? 0 : Math.min(z, 11));
    }
    for (const mesh of meshes) { mesh.material.dispose(); mesh.geometry.dispose(); }
  });

  it('closes a tight inside bend with a sloping wash rather than a vertical wall', () => {
    const river = { points: [{ x: 0, y: -4 }, { x: 0, y: 0 }, { x: 4, y: 0 }], widths: [2, 2, 2], surfaceY: [1.5, 1, .5], flow: 1 };
    const [m] = riverMeshes(river, new T.Texture(), makeTestLevel().backdrop);
    const ray = new T.Raycaster(new T.Vector3(.6, 1, -.25), new T.Vector3(0, 0, -1));
    const hit=ray.intersectObject(m)[0];
    expect(hit.point.z).toBeCloseTo(-.6,1);
    expect(Math.abs(hit.face!.normal.y)).toBeGreaterThanOrEqual(Math.cos(Math.PI/18));
    ray.ray.origin.y = 1.1;
    expect(ray.intersectObject(m)[0].point.z).toBeLessThan(-.8);
    m.material.dispose(); m.geometry.dispose();
  });

  it('matches riverSample on slopes, inner and outer bends, banks and round caps', () => {
    const level = makeTestLevel();
    const river = { points: [{ x: 0, y: -3 }, { x: 0, y: 1 }, { x: 3, y: 5 }], widths: [2, 4, 6], surfaceY: [1.6, 1, .25], flow: 2 };
    for (const sign of [-1, 1]) {
      const r = { ...river, points: river.points.map(p => ({ x: sign * p.x, y: p.y })) };
      const [m] = riverMeshes(r, new T.Texture(), level.backdrop);
      const ray = new T.Raycaster(new T.Vector3(), new T.Vector3(0, -1, 0));
      for (const [u, z] of [[0, -1], [1.5, 3], [-1.8, 1], [0, 1], [1, .4], [1, .9], [-1.3, 2],
        [1.49, -1], [1.51, -1], [-2.02, 1], [0, -3.98], [0, -4.01], [3, 7.96], [3, 8.01]]) {
        const x = u * sign, sample = riverSample(r, x, z)!;
        ray.ray.origin.set(x, 12, z);
        const hit = ray.intersectObject(m)[0];
        if (sample.dist > sample.halfWidth) expect(hit).toBeUndefined();
        else {
          // Physics steps across the inside bisector. A continuous wash
          // must deviate there; keep the centreline within two millimetres.
          const tolerance=u>0 && z<1 ? .055 : u===0 ? .002 : .00005;
          expect(Math.abs(hit.point.y-sample.surfaceY), `surface at ${x}, ${z}`).toBeLessThan(tolerance);
          expect(hit?.uv?.y).toBeCloseTo(sample.along, 4);
        }
      }
    }
  });
});
