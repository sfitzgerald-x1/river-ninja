// Decor silhouettes for sight-line tests (decor is invisible to physics): each drawn item as one or two vertical
// cylinders, and the first one a segment passes through. Used by the spawn-frame and the ambush-concealment tests.
import type { Decor, Level } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { DECOR_SIZE } from '../../world/metrics';

/** A decor item's drawn silhouette as one or two vertical cylinders [radius, y0, y1] (trunks are solids already). */
export function silhouettes(d: Decor): [number, number, number][] {
  const sz = DECOR_SIZE[d.kind];
  if (!sz) return [];
  const s = d.scale;
  switch (d.kind) {
    case 'bamboo':
      return [[1.45, d.pos.y + 0.45 * sz.h * s, d.pos.y + sz.h * s]]; // the leaf crown (render bamboo: stem bounds + 1.45 m)
    case 'pine':
    case 'blossom':
    case 'maple':
      return [[(sz.w / 2) * s, d.pos.y + 0.45 * sz.h * s, d.pos.y + sz.h * s]]; // the crown above the trunk
    case 'rock':
      return d.tag === 'path-edge' ? [[s / 2, d.pos.y, d.pos.y + s]] : [[(sz.w / 2) * s, d.pos.y, d.pos.y + sz.h * s]];
    case 'mist':
    case 'campfire':
    case 'routeMarker':
      return [];
    default:
      return [[(sz.w / 2) * s, d.pos.y, d.pos.y + sz.h * s]];
  }
}

/** The first decor whose silhouette (+ margin) the segment a → b passes through, or null. */
export function decorBlocking(level: Level, a: Vec3, b: Vec3, margin: number, skip: (d: Decor) => boolean): Decor | null {
  for (const d of level.decor) {
    if (skip(d)) continue;
    for (const [r, y0, y1] of silhouettes(d)) {
      const R = r + margin;
      // closest approach in x/z of the segment to the axis, then the segment's height there
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((d.pos.x - a.x) * dx + (d.pos.z - a.z) * dz) / L2));
      const cx = a.x + dx * t - d.pos.x;
      const cz = a.z + dz * t - d.pos.z;
      if (cx * cx + cz * cz > R * R) continue;
      // the span of t over which the segment is inside the cylinder's circle
      const A = L2;
      const B = 2 * ((a.x - d.pos.x) * dx + (a.z - d.pos.z) * dz);
      const C = (a.x - d.pos.x) ** 2 + (a.z - d.pos.z) ** 2 - R * R;
      const disc = B * B - 4 * A * C;
      if (disc < 0) continue;
      const t0 = Math.max(0, (-B - Math.sqrt(disc)) / (2 * A));
      const t1 = Math.min(1, (-B + Math.sqrt(disc)) / (2 * A));
      if (t0 > t1) continue;
      const ya = a.y + (b.y - a.y) * t0;
      const yb = a.y + (b.y - a.y) * t1;
      if (Math.max(ya, yb) >= y0 - margin && Math.min(ya, yb) <= y1 + margin) return d;
    }
  }
  return null;
}

