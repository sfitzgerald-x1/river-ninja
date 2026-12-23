// 3D melee hit volumes queried against ctx.actors. Owned by the mechanics lead.
//
// Shapes (all tested against the targets' axis-aligned body boxes, Actor.bounds()):
//   Wedge   — a horizontal pie slice with thickness: sword swipes, ninja slashes, the shogun's sweep.
//             `dir` is the BISECTOR of the arc (same as GameEvents.swipe.dir), `arc` the total swept angle.
//   Sphere  — charge spin (with a height band), slam impact, anti-air.
//   Capsule — a thick segment: thrusts and lunges.
//   Ring    — an expanding ground shockwave.
// WALLS BLOCK MELEE: every targets*() query requires an unobstructed line from the attack origin to the target's
// body (clearPath: solids and terrain block) unless called with `throughWalls: true`.
import type { Actor, Faction, SimContext } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { boxCenter, clamp, closestPointOnBox, forwardFromYaw, sphereOverlapsBox } from '../../core/math';

const TAU = Math.PI * 2;
export const deg = (d: number): number => (d * Math.PI) / 180;

export interface Wedge {
  /** Apex of the slice (attacker's chest). */
  center: Vec3;
  /** Horizontal unit bisector of the arc. */
  dir: Vec3;
  radius: number;
  /** Total swept angle in radians (≥ 2π = full circle). */
  arc: number;
  /** The slice spans center.y − halfHeight … center.y + halfHeight (or use yMin / yMax for a ground-hugging band). */
  halfHeight: number;
  yMin?: number;
  yMax?: number;
}

/** Wedge in front of a body facing `yaw`. */
export function facingWedge(center: Vec3, yaw: number, radius: number, arcDeg: number, halfHeight: number): Wedge {
  return { center, dir: forwardFromYaw(yaw), radius, arc: deg(arcDeg), halfHeight };
}

/** Rotate `v` around unit `axis` by `angle` (right-handed). */
export function rotateAround(v: Vec3, axis: Vec3, angle: number): Vec3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const d = axis.x * v.x + axis.y * v.y + axis.z * v.z;
  return {
    x: v.x * c + (axis.y * v.z - axis.z * v.y) * s + axis.x * d * (1 - c),
    y: v.y * c + (axis.z * v.x - axis.x * v.z) * s + axis.y * d * (1 - c),
    z: v.z * c + (axis.x * v.y - axis.y * v.x) * s + axis.z * d * (1 - c),
  };
}

/**
 * `planeNormal` for a GameEvents.swipe: the up vector tilted by `tiltDeg` around the swipe's bisector `dir`
 * (0 = flat horizontal swipe, ±20 = diagonal cuts, 75–90 = overhead chop). Hit tests keep using the horizontal Wedge.
 */
export function swipePlaneNormal(dir: Vec3, tiltDeg: number): Vec3 {
  return rotateAround({ x: 0, y: 1, z: 0 }, dir, deg(tiltDeg));
}

/** 2D segment (ox,oz)→(ox+dx,oz+dz) vs rectangle [x0,x1]×[z0,z1]: do they intersect? */
function segRectXZ(ox: number, oz: number, dx: number, dz: number, x0: number, x1: number, z0: number, z1: number): boolean {
  let t0 = 0;
  let t1 = 1;
  const o = [ox, oz];
  const d = [dx, dz];
  const lo = [x0, z0];
  const hi = [x1, z1];
  for (let i = 0; i < 2; i++) {
    if (Math.abs(d[i]) < 1e-12) {
      if (o[i] < lo[i] || o[i] > hi[i]) return false;
    } else {
      let a = (lo[i] - o[i]) / d[i];
      let b = (hi[i] - o[i]) / d[i];
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a);
      t1 = Math.min(t1, b);
      if (t0 > t1) return false;
    }
  }
  return true;
}

/** Does the body box touch the wedge? Exact on the slice's straight edges; the curved edge and interior are sampled. */
export function boxInWedge(b: Box3, w: Wedge): boolean {
  const yLo = w.yMin ?? w.center.y - w.halfHeight;
  const yHi = w.yMax ?? w.center.y + w.halfHeight;
  if (b.max.y < yLo || b.min.y > yHi) return false;
  const cx = w.center.x;
  const cz = w.center.z;
  const qx = clamp(cx, b.min.x, b.max.x);
  const qz = clamp(cz, b.min.z, b.max.z);
  const r2 = w.radius * w.radius;
  if ((qx - cx) ** 2 + (qz - cz) ** 2 > r2) return false;
  if (w.arc >= TAU - 1e-9) return true;
  if (qx === cx && qz === cz) return true; // apex inside the footprint
  const mid = Math.atan2(w.dir.x, w.dir.z); // yaw of the bisector
  const half = w.arc / 2;
  const inArc = (x: number, z: number): boolean => {
    let a = Math.atan2(x - cx, z - cz) - mid;
    a = ((a + Math.PI) % TAU + TAU) % TAU - Math.PI;
    return Math.abs(a) <= half + 1e-9;
  };
  // the two straight edges
  for (const a of [mid - half, mid + half]) if (segRectXZ(cx, cz, Math.sin(a) * w.radius, Math.cos(a) * w.radius, b.min.x, b.max.x, b.min.z, b.max.z)) return true;
  // points on the curved edge
  const n = Math.max(2, Math.ceil(w.arc / deg(5)));
  for (let i = 0; i <= n; i++) {
    const a = mid - half + (w.arc * i) / n;
    const x = cx + Math.sin(a) * w.radius;
    const z = cz + Math.cos(a) * w.radius;
    if (x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z) return true;
  }
  // footprint points inside the slice
  const xs = [b.min.x, (b.min.x + b.max.x) / 2, b.max.x, qx];
  const zs = [b.min.z, (b.min.z + b.max.z) / 2, b.max.z, qz];
  for (const x of xs) for (const z of zs) if ((x - cx) ** 2 + (z - cz) ** 2 <= r2 && inArc(x, z)) return true;
  return false;
}

/** Closest point on segment a→b to point p. */
export function closestPointOnSegment(a: Vec3, b: Vec3, p: Vec3): Vec3 {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const l2 = dx * dx + dy * dy + dz * dz;
  const t = l2 < 1e-12 ? 0 : clamp(((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - a.z) * dz) / l2, 0, 1);
  return { x: a.x + dx * t, y: a.y + dy * t, z: a.z + dz * t };
}

/** Capsule (segment a→b with radius) vs body box — conservative two-pass closest-point test. */
export function capsuleOverlapsBox(a: Vec3, b: Vec3, radius: number, box: Box3): boolean {
  let p = closestPointOnSegment(a, b, boxCenter(box));
  let q = closestPointOnBox(box, p);
  p = closestPointOnSegment(a, b, q);
  q = closestPointOnBox(box, p);
  return (p.x - q.x) ** 2 + (p.y - q.y) ** 2 + (p.z - q.z) ** 2 <= radius * radius;
}

/**
 * Is there an unobstructed straight line from `origin` to the body box? Tries the point of the body nearest the
 * origin, then its centre, head and shins (each pulled inside). Solids and terrain block.
 */
export function clearPath(ctx: SimContext, origin: Vec3, b: Box3): boolean {
  const inset = (lo: number, hi: number, v: number, m: number) => clamp(v, Math.min(lo + m, (lo + hi) / 2), Math.max(hi - m, (lo + hi) / 2));
  const c = boxCenter(b);
  const pts: Vec3[] = [
    { x: inset(b.min.x, b.max.x, origin.x, 0.05), y: inset(b.min.y, b.max.y, origin.y, 0.15), z: inset(b.min.z, b.max.z, origin.z, 0.05) },
    c,
    { x: c.x, y: b.max.y - 0.15, z: c.z },
    { x: c.x, y: Math.min(b.min.y + 0.35, c.y), z: c.z },
  ];
  for (const p of pts) if (ctx.physics.lineOfSight(origin, p)) return true;
  return false;
}

export type ActorFilter = (a: Actor) => boolean;

export interface HitQueryOptions {
  /** Skip the wall check (only for attacks that are meant to penetrate terrain). */
  throughWalls?: boolean;
  /** Origin of the wall check when it is not the shape's own centre / start (e.g. the attacker's chest for a far slam). */
  origin?: Vec3;
}

/** Living actors of any faction other than `faction`. */
export const hostileTo =
  (faction: Faction): ActorFilter =>
  (a) =>
    a.alive() && a.faction !== faction;

function query(ctx: SimContext, filter: ActorFilter, opts: HitQueryOptions, origin: Vec3, test: (b: Box3) => boolean): Actor[] {
  return ctx.actors.filter((a) => {
    if (!filter(a)) return false;
    const b = a.bounds();
    return test(b) && (opts.throughWalls || clearPath(ctx, opts.origin ?? origin, b));
  });
}

/** Actors whose body touches the wedge and is reachable from its apex. */
export function targetsInWedge(ctx: SimContext, wedge: Wedge, filter: ActorFilter, opts: HitQueryOptions = {}): Actor[] {
  return query(ctx, filter, opts, wedge.center, (b) => boxInWedge(b, wedge));
}

/** Actors whose body touches the sphere (optionally only inside the height band yMin..yMax) and is reachable from its centre. */
export function targetsInSphere(ctx: SimContext, center: Vec3, radius: number, filter: ActorFilter, opts: HitQueryOptions & { yMin?: number; yMax?: number; feetMin?: number } = {}): Actor[] {
  // yMin / yMax: the body must reach into the band (any part). feetMin: the body's FEET must be at or above this
  // height (overhead attacks that must not catch a body standing on the attacker's ground).
  return query(
    ctx,
    filter,
    opts,
    center,
    (b) => (opts.yMin === undefined || b.max.y >= opts.yMin) && (opts.yMax === undefined || b.min.y <= opts.yMax) && (opts.feetMin === undefined || b.min.y >= opts.feetMin - 1e-9) && sphereOverlapsBox(center, radius, b),
  );
}

/** Actors whose body touches the capsule a→b and is reachable from `a`. */
export function targetsInCapsule(ctx: SimContext, a: Vec3, b: Vec3, radius: number, filter: ActorFilter, opts: HitQueryOptions = {}): Actor[] {
  return query(ctx, filter, opts, a, (box) => capsuleOverlapsBox(a, b, radius, box));
}

/**
 * Ground shockwave: actors whose feet are within `band` m above `center.y` and whose horizontal distance from
 * `center` lies within `thickness`/2 of the ring radius (a jump clears it). Wall check from the ring centre raised 0.5 m.
 */
export function targetsInRing(ctx: SimContext, center: Vec3, ringRadius: number, thickness: number, band: number, filter: ActorFilter, opts: HitQueryOptions = {}): Actor[] {
  const origin = { x: center.x, y: center.y + 0.5, z: center.z };
  return query(ctx, filter, opts, origin, (b) => {
    if (b.min.y > center.y + band || b.max.y < center.y - 0.5) return false;
    const qx = clamp(center.x, b.min.x, b.max.x);
    const qz = clamp(center.z, b.min.z, b.max.z);
    const near = Math.hypot(qx - center.x, qz - center.z);
    const far = Math.hypot(Math.max(Math.abs(b.min.x - center.x), Math.abs(b.max.x - center.x)), Math.max(Math.abs(b.min.z - center.z), Math.abs(b.max.z - center.z)));
    return near <= ringRadius + thickness / 2 && far >= ringRadius - thickness / 2;
  });
}

/**
 * Remembers who an attack already hit so each target is struck once per swing.
 * `const once = new HitOnce(); … for (const t of targetsInWedge(...)) if (once.first(t.id)) deliverHit(...)`
 */
export class HitOnce {
  private seen = new Set<number>();
  first(id: number): boolean {
    if (this.seen.has(id)) return false;
    this.seen.add(id);
    return true;
  }
  reset(): void {
    this.seen.clear();
  }
}
