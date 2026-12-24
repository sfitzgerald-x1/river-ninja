import * as T from 'three';
import { expect, it } from 'vitest';
import { riverSample } from '../../core/physics';
import { Heightfield } from '../../core/terrain';
import { buildAscent, buildJourney } from '../../world';
import { WATER_MAX_DEPTH } from '../../world/water';
import { feeds, receives, shelf, waterfall } from './falls';
import { paddies, terraceWash } from './paddies';
import { riverMeshes } from './pigment';
import { Pond, stillWater } from './pond';

// The submerged toe can land inside the reach even when the curtain
// crosses pool height over a dry bank. Slice every rendered triangle and
// check the entire waterline, including both outer tips, at ≤ 1 cm spacing.
function checkCrossing(sheet: T.Mesh, pool: T.Mesh, y: number) {
  const { index, attributes: { position } } = sheet.geometry;
  if (!index) throw new Error('Expected an indexed waterfall');
  const ray = new T.Raycaster(new T.Vector3(), new T.Vector3(0, -1, 0), 0, 2);
  const a = new T.Vector3(), b = new T.Vector3(), start = new T.Vector3();
  let probes = 0;
  for (let i = 0; i < index.count; i += 3) {
    let first = true;
    for (let k = 0; k < 3; k++) {
      a.fromBufferAttribute(position, index.getX(i + k));
      b.fromBufferAttribute(position, index.getX(i + (k + 1) % 3));
      if ((a.y > y) === (b.y > y)) continue;
      a.lerp(b, (y - a.y) / (b.y - a.y));
      if (first) { start.copy(a); first = false; continue; }
      const steps = Math.max(1, Math.ceil(start.distanceTo(a) / .01));
      for (let j = 0; j <= steps; j++) {
        const p = ray.ray.origin.lerpVectors(start, a, j / steps);
        p.y = y + 1;
        const hit = ray.intersectObject(pool, false)[0];
        if (!hit || Math.abs(hit.point.y - y) > .01) {
          throw new Error(`Dry curtain crossing at ${p.x}, ${y}, ${p.z}`);
        }
        probes++;
      }
      break;
    }
  }
  expect(probes).toBeGreaterThan(0);
}

// Walk the actual draw buffers, including semicircles, mitres, squared
// infill and merged rice terraces. Check the vertical sheets separately.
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
        // A still-water moat mouth (e.g. the Bandit King's east arm at (19.49, 3.40, -113.45))
        // extends into a flowing river's carved plunge pool at the exact same water height:
        // not an air gap, the flowing river carries it.
        if (river && stillWater(river) && rivers.some(other => {
          if (other.flow === 0) return false;
          const hit = riverSample(other, x, z);
          return !!hit && hit.dist <= hit.halfWidth + .001 && Math.abs(hit.surfaceY - y) < .1 && depth <= 2.5;
        })) continue;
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
      for (const fall of falls) {
        const receiver = rivers.find(r => receives(r, fall));
        if (!receiver) throw new Error(`Missing plunge pool at ${fall.foot.x}, ${fall.foot.z}`);
        const sheets = waterfall(fall, field, rivers, ground);
        const pool = riverMeshes(receiver, field, backdrop, falls);
        try { checkCrossing(sheets[0], pool[0], receiver.surfaceY[0]); }
        finally {
          for (const mesh of [...sheets, ...pool]) { mesh.geometry.dispose(); mesh.material.dispose(); }
        }
      }
    } finally { field.dispose(); }
  }, 120_000);
}
