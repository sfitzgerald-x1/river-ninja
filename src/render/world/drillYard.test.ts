import * as T from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { Heightfield } from '../../core/terrain';
import { buildJourney } from '../../world/ascent/journey';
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
  const { mesh, ready } = drillYard(level.solids, field)!;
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
  for (const { box: { min, max }, tag } of props) {
    const solid = new T.Box3(new T.Vector3().copy(min), new T.Vector3().copy(max));
    const region = solid.clone().expandByScalar(1);
    let reach = 0, top = -Infinity, count = 0;
    for (let i = 0; i < p.count; ++i) {
      v.fromBufferAttribute(p, i);
      if (!region.containsPoint(v) || v.y < 68.025) continue; // ignore the snow print
      reach = Math.max(reach, solid.distanceToPoint(v));
      top = Math.max(top, v.y);
      ++count;
    }
    expect(count, tag).toBeGreaterThan(0);
    expect(reach, tag).toBeLessThanOrEqual(.25);
    if (tag === 'dais') expect(top).toBe(max.y);
  }
  mesh.geometry.dispose();
  mesh.material.dispose();
  expect(dispose).toHaveBeenCalledTimes(1);
}, 60_000);
