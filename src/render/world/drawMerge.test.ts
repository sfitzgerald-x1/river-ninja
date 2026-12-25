// Fewer draws, the same picture: the merged ground and bridge lamps submit exactly the triangles, vertices and
// material of the separate meshes. Counts are logged for the two bench views.
import * as T from 'three';
import { expect, it } from 'vitest';
import { Heightfield } from '../../core/terrain';
import { buildJourney } from '../../world';
import { firstBridge } from './firstBridge';
import { ground } from './ground';
import { paperLamps } from './paperLamps';
import { terrainBlocks, terrainTiles } from './tiles';
import { timberBridges } from './timberBridges';
import { winterBridges } from './winterBridges';

const plane = () => new T.Mesh(new T.PlaneGeometry(512, 512, 256, 256).rotateX(-Math.PI / 2), new T.MeshBasicMaterial());

it('joins 2 × 2 tiles over shared buffers and keeps every tile as an exact view', () => {
  const source = plane(), separate = terrainTiles(source, 80), blocks = terrainBlocks(source, 80);
  expect(separate).toHaveLength(49);
  expect(blocks).toHaveLength(16);
  const views = blocks.flatMap(b => b.tiles);
  expect(views).toHaveLength(separate.length);
  expect(blocks.reduce((sum, b) => sum + b.mesh.geometry.index!.count, 0)).toBe(source.geometry.index!.count);
  const drawn = (g: T.BufferGeometry) => {
    const { start, count } = g.drawRange;
    return Array.from(g.index!.array).slice(start, count === Infinity ? undefined : start + count);
  };
  // Tiles are told apart by their bounds. Same order of triangles within each.
  const key = (g: T.BufferGeometry) => `${g.boundingBox!.min.x},${g.boundingBox!.min.z}`;
  const before = new Map(separate.map(t => [key(t.geometry), t.geometry]));
  for (const { mesh, tiles } of blocks) {
    const g = mesh.geometry;
    expect(mesh.material).toBe(source.material);
    expect(mesh.matrix.equals(new T.Matrix4())).toBe(true);
    for (const name in source.geometry.attributes) expect(g.attributes[name]).toBe(source.geometry.attributes[name]);
    let next = 0;
    for (const { geometry: view } of tiles) {
      const old = before.get(key(view))!;
      expect(view.index).toBe(g.index);
      expect(view.drawRange.start).toBe(next);
      next += view.drawRange.count;
      expect(drawn(view)).toEqual(drawn(old));
      expect(view.boundingSphere).toEqual(old.boundingSphere);
      expect(g.boundingBox!.containsBox(view.boundingBox!)).toBe(true);
    }
    expect(next).toBe(g.index!.count);
    expect(g.boundingSphere!.radius).toBeGreaterThan(0);
  }
  source.geometry.dispose(); source.material.dispose();
});

it('leaves a small ground whole', () => {
  const source = new T.Mesh(new T.PlaneGeometry(10, 10, 4, 4), new T.MeshBasicMaterial());
  expect(terrainBlocks(source)).toEqual([{ mesh: source, tiles: [source] }]);
  source.geometry.dispose(); source.material.dispose();
});

it('handles no lamps and a single bridge', () => {
  expect(paperLamps([])).toBeUndefined();
  const one = new T.Mesh(new T.BufferGeometry(), new T.MeshBasicMaterial());
  expect(paperLamps([one])).toBe(one);
});

it('merges the journey: identical lamps, and fewer draws at the start and at the cherry', () => {
  const level = buildJourney(1), terrain = new Heightfield(level.terrain);
  const spans = [firstBridge(level.solids), ...timberBridges(level.solids).spans, winterBridges(level.solids, terrain, level.rivers)]
    .filter(b => b !== undefined);
  expect(spans.length).toBeGreaterThan(1);
  const lamps = spans.map(b => b.lamps);
  const paint = (m: T.Material) => ({ ...m.toJSON(), uuid: '' });
  for (const { material, matrix, castShadow, receiveShadow, renderOrder, layers } of lamps) {
    expect(paint(material)).toEqual(paint(lamps[0].material));
    expect(matrix.equals(new T.Matrix4())).toBe(true);
    expect([castShadow, receiveShadow, renderOrder, layers.mask]).toEqual([false, false, 0, 1]);
  }
  const copies = lamps.map(l => l.geometry.clone());
  const merged = paperLamps(lamps)!;
  // Three sorts opaque draws by material id: lamps must still follow all the timber.
  for (const b of spans) for (const m of b.meshes) if (m.material instanceof T.MeshLambertMaterial)
    expect(merged.material.id).toBeGreaterThan(m.material.id);
  for (const name of ['position', 'color', 'normal']) {
    const all = merged.geometry.attributes[name].array;
    let at = 0;
    for (const g of copies) for (const n of g.attributes[name].array) if (all[at++] !== n) throw Error(`${name} ${at - 1} moved`);
    expect(at).toBe(all.length);
  }
  let base = 0, at = 0;
  for (const g of copies) {
    for (const i of g.index!.array) if (merged.geometry.index!.getX(at++) !== base + i) throw Error(`index ${at - 1} moved`);
    base += g.attributes.position.count;
  }
  expect(at).toBe(merged.geometry.index!.count);

  const floor = ground(level.terrain, new T.MeshBasicMaterial(), level.solids);
  const separate = terrainTiles(floor, 80).map(t => t.geometry), blocks = terrainBlocks(floor, 80).map(b => b.mesh.geometry);
  const { player, playerYaw } = level.spawns;
  // `cherry` as in pages/world-art.html, on this level's ground. The chase camera is the one of src/perf/budget.test.ts.
  const views = { start: { x: player.x, z: player.z, yaw: playerYaw }, cherry: { x: -53.63, z: -272.975, yaw: .7854 } };
  for (const [name, { x, z, yaw }] of Object.entries(views)) {
    const camera = new T.PerspectiveCamera(60, 16 / 9, .1, 4000), y = terrain.height(x, z);
    camera.position.set(x - Math.sin(yaw) * 4.5, y + 2.2, z - Math.cos(yaw) * 4.5);
    camera.lookAt(x + Math.sin(yaw) * 6, y + 1.2, z + Math.cos(yaw) * 6);
    camera.updateMatrixWorld();
    const frustum = new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const seen = (list: T.BufferGeometry[]) => list.filter(g => {
      if (!g.boundingSphere) g.computeBoundingSphere();
      return frustum.intersectsSphere(g.boundingSphere!);
    });
    const faces = (list: T.BufferGeometry[]) => list.reduce((sum, g) => sum + g.index!.count / 3, 0);
    const old = [seen(separate), seen(copies)], now = [seen(blocks), seen([merged.geometry])];
    const removed = old.flat().length - now.flat().length;
    console.log(`[draws] ${name}: ground ${old[0].length} → ${now[0].length}, bridge lamps ${old[1].length} → ${now[1].length}: ${removed} removed; triangles ${faces(old.flat())} → ${faces(now.flat())}`);
    expect(now[0].length).toBeLessThanOrEqual(20);
    expect(removed).toBeGreaterThanOrEqual(40);
  }
}, 120_000);
