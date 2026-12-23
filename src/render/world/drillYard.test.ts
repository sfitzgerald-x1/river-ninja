import * as T from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { Heightfield } from '../../core/terrain';
import { buildJourney } from '../../world/ascent/journey';
import { NORTH_LIFT } from '../../world/northLift';
import { drillYard } from './drillYard';

afterEach(() => { vi.restoreAllMocks(); });

it('leaves the Journey solids and garrison untouched and adds just one opaque draw', async () => {
  const level = buildJourney(1);
  const field = new Heightfield(level.terrain);
  const before = JSON.stringify([level.solids, level.spawns]);
  const atlas = new T.Texture<HTMLImageElement>();
  const dispose = vi.spyOn(atlas, 'dispose');
  const load = vi.spyOn(T.TextureLoader.prototype, 'load').mockImplementation((_url, onLoad) => {
    onLoad?.(atlas);
    return atlas;
  });
  expect(drillYard([], field)).toBeUndefined();
  expect(load).not.toHaveBeenCalled();
  const { mesh, ready, lamps } = drillYard(level.solids, field)!;
  await ready;
  expect(JSON.stringify([level.solids, level.spawns]) === before).toBe(true);
  expect(load).toHaveBeenCalledTimes(1);
  // One leaf, one material, no groups, no transparent back-face or shadow pass.
  expect(mesh.children).toHaveLength(0);
  expect(mesh.castShadow).toBe(false);
  expect(mesh.material).toBeInstanceOf(T.MeshBasicMaterial);
  expect(mesh.material.visible).toBe(true);
  expect(mesh.material.transparent).toBe(false);
  expect(mesh.material.map).toBe(atlas);
  const g = mesh.geometry;
  expect(g.groups).toHaveLength(0);
  expect(g.boundingSphere!.radius).toBeLessThan(55);
  expect(g.index!.count).toBeGreaterThan(0);
  expect(g.attributes.position.array.every(Number.isFinite)).toBe(true);
  expect(g.attributes.uv.array.every(Number.isFinite)).toBe(true);

  // In the fighting lanes, even the ends of the crossbars, broken arrows
  // and blade tips must stay within 25 cm of the actual box, in 3D.
  const props = level.solids.filter(s => s.tag === 'weapon-rack' || s.tag === 'drill-post' ||
    (s.tag === 'dais' && s.box.min.z === 802));
  expect(props).toHaveLength(11);
  const v = new T.Vector3();
  const p = g.attributes.position;
  // Each pool lands below an actual light on the gallery, not a post in the lane.
  const wall = level.solids.find(s => s.tag === 'walk-deck' && s.box.max.x === 24.13 && s.box.max.z === 792)!;
  expect(lamps!.w).toBe(5);
  expect(lamps!.z).toBe(wall.box.max.z);
  for (const side of [-1, 1]) {
    const x = lamps!.x + side * lamps!.w;
    const floor = field.height(x, lamps!.z + .5);
    let reach = 0;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      if (Math.abs(v.x - x) > .5 || Math.abs(v.z - lamps!.z) > 1) continue;
      expect(v.y).toBeGreaterThan(floor + .8);
      expect(v.y).toBeLessThan(wall.box.max.y);
      reach = Math.max(reach, v.z - lamps!.z);
    }
    expect(reach).toBeGreaterThan(.2);
    expect(reach).toBeLessThan(.27);
  }
  for (const { box: { min, max }, tag } of props) {
    const solid = new T.Box3(new T.Vector3().copy(min), new T.Vector3().copy(max));
    const region = solid.clone().expandByScalar(1);
    let reach = 0, count = 0;
    const corners = new Set<string>();
    for (let i = 0; i < p.count; ++i) {
      v.fromBufferAttribute(p, i);
      if (!region.containsPoint(v) || v.y < 68.025 + (NORTH_LIFT.on ? NORTH_LIFT.dy : 0)) continue; // ignore the snow print
      reach = Math.max(reach, solid.distanceToPoint(v));
      if (tag === 'dais' && (v.x === min.x || v.x === max.x) && (v.z === min.z || v.z === max.z)) {
        expect(v.y - max.y).toBeCloseTo(.012, 4);
        corners.add(`${v.x},${v.z}`);
      }
      ++count;
    }
    expect(count, tag).toBeGreaterThan(0);
    expect(reach, tag).toBeLessThanOrEqual(.25);
    if (tag === 'dais') expect(corners.size).toBe(4);
  }
  mesh.geometry.dispose();
  mesh.material.dispose();
  expect(dispose).toHaveBeenCalledTimes(1);

  // A failed load must leave the original stone exposed, not a blank panel.
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  load.mockImplementationOnce((_url, _onLoad, _onProgress, onError) => {
    onError?.(new Error('missing atlas'));
    return new T.Texture<HTMLImageElement>();
  });
  const fallback = drillYard(level.solids, field)!;
  await fallback.ready;
  expect(fallback.mesh.material.visible).toBe(false);
  expect(fallback.lamps!.w).toBe(0);
  expect(JSON.stringify([level.solids, level.spawns]) === before).toBe(true);
  fallback.mesh.geometry.dispose();
  fallback.mesh.material.dispose();
}, 60_000);
