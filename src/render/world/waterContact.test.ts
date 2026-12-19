import * as T from 'three';
import { expect, it } from 'vitest';
import { riverSample } from '../../core/physics';
import { Heightfield } from '../../core/terrain';
import { buildAscent, buildJourney } from '../../world';
import { WATER_MAX_DEPTH } from '../../world/water';
import { feeds, receives, shelf } from './falls';
import { paddies, terraceWash } from './paddies';
import { riverMeshes } from './pigment';
import { Pond, stillWater } from './pond';

// Walk the actual draw buffers, not just the world records' centrelines.
// This includes semicircles, mitres, the squared infill and the merged rice
// terraces. Only waterfall()'s explicit vertical sheet and spray are omitted.
for (const [name, build] of Object.entries({ Ascent: buildAscent, Journey: buildJourney })) {
  it.each([1, 42])(`${name} seed %i seats every rendered water surface in its own terrain`, seed => {
    const level = build(seed), { rivers, falls = [], backdrop } = level;
    const ground = new Heightfield(level.terrain), field = new T.Texture();
    const plots = paddies(level), point = new T.Vector3();
    let vertices = 0;
    function check(mesh: T.Mesh<T.BufferGeometry, T.ShaderMaterial>, label: string, river?: typeof rivers[number]) {
      const pos = mesh.geometry.attributes.position;
      const ring = river && stillWater(river) && river.points.length > 2 &&
        river.points[0].x === river.points.at(-1)!.x && river.points[0].y === river.points.at(-1)!.y;
      const ends = river ? falls.filter(f => feeds(river, f) || receives(river, f)) : [];
      mesh.updateMatrixWorld();
      for (let i = 0; i < pos.count; i++) {
        const { x, y, z } = point.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        const depth = y - ground.height(x, z);
        vertices++;
        if (depth <= 1.5) continue;
        // A carved swimming bed is not an air gap. Permit the deep part of
        // a run or the island pond only at its own physics water level. Never
        // grant this exception to a court channel or rice terrace.
        if (river && (ring || river.flow !== 0)) {
          const hit = riverSample(river, x, z);
          if (hit && hit.dist <= hit.halfWidth + .001 && Math.abs(hit.surfaceY - y) < .1 &&
              depth <= (ring ? WATER_MAX_DEPTH : 2.5)) continue;
          // The squared pool join fills the space between the physics cap
          // and the sheet. Older diagonal lips can cross one cliff cell.
          // Restrict both to the declared end, span and elevation.
          if (ends.some(f => {
            const at = feeds(river, f) ? f.lip : f.foot;
            return Math.abs(y - at.y) <= .5 && Math.hypot(x - at.x, z - at.z) <= f.halfWidth + 1 &&
              depth <= (shelf(f) ? 2.6 : Math.min(5, f.drop + 2.5));
          })) continue;
        }
        throw new Error(`${label} vertex ${i} at ${point.toArray()} is ${depth} m above its bed`);
      }
      mesh.geometry.dispose(); mesh.material.dispose();
    }
    try {
      if (plots.size) check(terraceWash(plots, field, backdrop)!, 'paddies');
      for (const [i, r] of rivers.entries()) {
        if (plots.has(r)) continue;
        if (stillWater(r)) {
          const pond = new Pond(r, field, rivers, ground, falls);
          try { check(pond.mesh, `still water ${i}`, r); }
          finally { pond.mouth?.uniforms.wetMap.value.dispose(); pond.dispose(); }
        } else {
          for (const mesh of riverMeshes(r, field, backdrop, falls)) check(mesh, `reach ${i}`, r);
        }
      }
      expect(vertices).toBeGreaterThan(0);
    } finally { field.dispose(); }
  }, 120_000);
}
