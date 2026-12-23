// THE HUNT's GROUND (Level.hunts): the exact test of its bounds, trails, clearings and glades, and the plan geometry it uses.
// Pure: a level and a hunt in, no sim. Moved UNCHANGED from phantom/hunt.ts (which re-exports it) so that shared code — the
// dense growth's rule — reads the same one implementation without an import loop.
// Owned by the mechanics lead.
import type { Hunt, Level } from '../../core/contract';
import type { Vec3 } from '../../core/math';

/** m: a trail's half-width where the hunt authors none (`Hunt.trailHalf`), and the trail index's bucket. */
export const HUNT_GROUND = { trailHalf: 2.5, cell: 4 } as const;

/** Is (x, z) inside the closed polygon `poly` (either winding; edges and vertices count as inside)? Even-odd rule. */
export function insidePolygon(poly: readonly { x: number; z: number }[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (segDist(x, z, a, b) < 1e-9) return true; // on an edge or a vertex
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}


/** Distance in plan from (x, z) to the segment a–b. */
export function segDist(x: number, z: number, a: { x: number; z: number }, b: { x: number; z: number }): number {
  const ex = b.x - a.x, ez = b.z - a.z;
  const len2 = ex * ex + ez * ez;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / len2)) : 0;
  return Math.hypot(a.x + t * ex - x, a.z + t * ez - z);
}

/** Inside a closed XZ disk (distance ≤ radius). */
export function inDisk(d: { pos: Vec3; radius: number }, x: number, z: number): boolean {
  return Math.hypot(x - d.pos.x, z - d.pos.z) <= d.radius;
}

/**
 * The hunt's ground, prepared once: "ON A TRAIL" = XZ distance ≤ `trailHalf` to the nearest segment of any named path
 * (each path's own consecutive points; paths are not joined to one another), or inside a clearing — EXACT, with the
 * segments bucketed by a coarse grid so a test reads a handful of them.
 */
export class HuntGround {
  readonly hunt: Hunt;
  private readonly half: number;
  private readonly segs: { a: Vec3; b: Vec3 }[] = [];
  private readonly buckets = new Map<string, number[]>();
  constructor(level: Level, hunt: Hunt) {
    this.hunt = hunt;
    this.half = hunt.trailHalf ?? HUNT_GROUND.trailHalf;
    for (const id of hunt.trails) {
      const p = (level.paths ?? []).find((q) => q.id === id);
      if (!p) continue;
      for (let k = 1; k < p.points.length; k++) this.segs.push({ a: p.points[k - 1], b: p.points[k] });
    }
    const c = HUNT_GROUND.cell;
    this.segs.forEach((s, i) => {
      const x0 = Math.floor((Math.min(s.a.x, s.b.x) - this.half) / c), x1 = Math.floor((Math.max(s.a.x, s.b.x) + this.half) / c);
      const z0 = Math.floor((Math.min(s.a.z, s.b.z) - this.half) / c), z1 = Math.floor((Math.max(s.a.z, s.b.z) + this.half) / c);
      for (let ix = x0; ix <= x1; ix++)
        for (let iz = z0; iz <= z1; iz++) {
          const k = `${ix},${iz}`;
          const l = this.buckets.get(k);
          if (l) l.push(i);
          else this.buckets.set(k, [i]);
        }
    });
  }
  /** Is (x, z) inside the hunt's bounds (edges inside)? */
  inside(x: number, z: number): boolean {
    return insidePolygon(this.hunt.bounds, x, z);
  }
  /** Is (x, z) on a trail (exact)? */
  onTrail(x: number, z: number): boolean {
    if ((this.hunt.clearings ?? []).some((cl) => inDisk(cl, x, z))) return true;
    const l = this.buckets.get(`${Math.floor(x / HUNT_GROUND.cell)},${Math.floor(z / HUNT_GROUND.cell)}`);
    if (!l) return false;
    for (const i of l) if (segDist(x, z, this.segs[i].a, this.segs[i].b) <= this.half + 1e-9) return true;
    return false;
  }
  /** The glade (x, z) is inside, or null. */
  glade(x: number, z: number): { pos: Vec3; radius: number } | null {
    return (this.hunt.glades ?? []).find((g) => inDisk(g, x, z)) ?? null;
  }
  /** At least `clear` metres beyond every glade's edge. */
  clearOfGlades(x: number, z: number, clear: number): boolean {
    return (this.hunt.glades ?? []).every((g) => Math.hypot(x - g.pos.x, z - g.pos.z) >= g.radius + clear - 1e-9);
  }
}
