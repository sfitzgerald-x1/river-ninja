// Melee hit-shape queries against ctx.actors. Owned by the mechanics lead.
// Angles are world radians as in GameEvents.swipe: 0 = +x, PI/2 = DOWN (y grows downward).
//
// WALLS BLOCK MELEE: every targets*() query requires an unobstructed segment from the attack origin to the
// target's body (clearPath) unless called with `throughWalls: true`. One-way platforms never block.
import type { Actor, Facing, Faction, SimContext } from '../../core/contract';
import type { AABB, Vec2 } from '../../core/math';
import { circleOverlapsRect, clamp, overlaps } from '../../core/math';

const TAU = Math.PI * 2;
export const deg = (d: number): number => (d * Math.PI) / 180;

/**
 * A sword arc: the sweep runs from `arcStart` to `arcEnd` (directed — VFX draws the stroke in that order)
 * around `center`. Exactly the fields of GameEvents.swipe.
 */
export interface Arc {
  center: Vec2;
  radius: number;
  arcStart: number;
  arcEnd: number;
}

/**
 * Build a world-space arc from facing-relative degrees (as authored in tuning.ts for a RIGHT-facing actor:
 * 0 = forward, negative = up, positive = down). Facing left mirrors it across the vertical axis.
 */
export function facingArc(center: Vec2, facing: Facing, radius: number, fromDeg: number, toDeg: number): Arc {
  const m = (d: number) => (facing === 1 ? deg(d) : Math.PI - deg(d));
  return { center, radius, arcStart: m(fromDeg), arcEnd: m(toDeg) };
}

/** Is world angle `a` inside the (undirected) span between arcStart and arcEnd? */
export function angleInArc(a: number, arcStart: number, arcEnd: number): boolean {
  const lo = Math.min(arcStart, arcEnd);
  const span = Math.abs(arcEnd - arcStart);
  if (span >= TAU) return true;
  const d = (((a - lo) % TAU) + TAU) % TAU;
  return d <= span + 1e-9;
}

/**
 * Entry parameter t ∈ [0,1] at which the segment from→to first touches the rectangle (0 when it starts inside),
 * or null when it misses. Use it for swept projectiles (earliest impact wins) and sight / reach tests.
 */
export function segmentRectT(from: Vec2, to: Vec2, r: AABB): number | null {
  let t0 = 0;
  let t1 = 1;
  const d = [to.x - from.x, to.y - from.y];
  const o = [from.x, from.y];
  const lo = [r.x, r.y];
  const hi = [r.x + r.w, r.y + r.h];
  for (let i = 0; i < 2; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      if (o[i] < lo[i] || o[i] > hi[i]) return null;
    } else {
      let a = (lo[i] - o[i]) / d[i];
      let b = (hi[i] - o[i]) / d[i];
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a);
      t1 = Math.min(t1, b);
      if (t0 > t1) return null;
    }
  }
  return t0;
}

const inRect = (x: number, y: number, r: AABB): boolean => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

/**
 * Does the rectangle touch the pie slice? Exact on the slice's two straight edges; the curved edge and the
 * interior are sampled (every ≤ 5° of arc and a grid of rect points), which cannot miss a body-sized rect.
 */
export function rectInArc(r: AABB, arc: Arc): boolean {
  const c = arc.center;
  if (!circleOverlapsRect(c, arc.radius, r)) return false;
  const span = Math.abs(arc.arcEnd - arc.arcStart);
  if (span >= TAU) return true;
  if (inRect(c.x, c.y, r)) return true;
  // the two straight edges of the slice
  for (const a of [arc.arcStart, arc.arcEnd]) {
    const tip = { x: c.x + Math.cos(a) * arc.radius, y: c.y + Math.sin(a) * arc.radius };
    if (segmentRectT(c, tip, r) !== null) return true;
  }
  // points on the curved edge
  const lo = Math.min(arc.arcStart, arc.arcEnd);
  const n = Math.max(2, Math.ceil(span / deg(5)));
  for (let i = 0; i <= n; i++) {
    const a = lo + (span * i) / n;
    if (inRect(c.x + Math.cos(a) * arc.radius, c.y + Math.sin(a) * arc.radius, r)) return true;
  }
  // rect points inside the slice
  const xs = [r.x, r.x + r.w / 2, r.x + r.w, clamp(c.x, r.x, r.x + r.w)];
  const ys = [r.y, r.y + r.h / 4, r.y + r.h / 2, r.y + (3 * r.h) / 4, r.y + r.h, clamp(c.y, r.y, r.y + r.h)];
  const r2 = arc.radius * arc.radius;
  for (const x of xs)
    for (const y of ys) {
      const dx = x - c.x;
      const dy = y - c.y;
      if (dx * dx + dy * dy <= r2 && angleInArc(Math.atan2(dy, dx), arc.arcStart, arc.arcEnd)) return true;
    }
  return false;
}

/**
 * Is there an unobstructed straight line from `origin` to the body `r`? Tries the point of the body nearest the
 * origin, then its centre, head and feet (each pulled 2 px inside). Solids block; one-way platforms do not.
 */
export function clearPath(ctx: SimContext, origin: Vec2, r: AABB): boolean {
  const ix = Math.min(2, r.w / 2);
  const iy = Math.min(2, r.h / 2);
  const cx = r.x + r.w / 2;
  const pts: Vec2[] = [
    { x: clamp(origin.x, r.x + ix, r.x + r.w - ix), y: clamp(origin.y, r.y + iy, r.y + r.h - iy) },
    { x: cx, y: r.y + r.h / 2 },
    { x: cx, y: r.y + iy },
    { x: cx, y: r.y + r.h - iy },
  ];
  for (const p of pts) if (ctx.physics.lineOfSight(origin, p)) return true;
  return false;
}

export type ActorFilter = (a: Actor) => boolean;

export interface HitQueryOptions {
  /** Skip the wall check (only for attacks that are meant to penetrate terrain). */
  throughWalls?: boolean;
}

/** Living actors of any faction other than `faction`. */
export const hostileTo =
  (faction: Faction): ActorFilter =>
  (a) =>
    a.alive() && a.faction !== faction;

/** Actors passing `filter` whose body touches the arc and is reachable from the arc centre. */
export function targetsInArc(ctx: SimContext, arc: Arc, filter: ActorFilter, opts: HitQueryOptions = {}): Actor[] {
  return ctx.actors.filter((a) => {
    if (!filter(a)) return false;
    const b = a.bounds();
    return rectInArc(b, arc) && (opts.throughWalls || clearPath(ctx, arc.center, b));
  });
}

/** Actors passing `filter` whose body touches the circle and is reachable from its centre. */
export function targetsInCircle(ctx: SimContext, center: Vec2, radius: number, filter: ActorFilter, opts: HitQueryOptions = {}): Actor[] {
  return ctx.actors.filter((a) => {
    if (!filter(a)) return false;
    const b = a.bounds();
    return circleOverlapsRect(center, radius, b) && (opts.throughWalls || clearPath(ctx, center, b));
  });
}

/**
 * Actors passing `filter` whose body overlaps `rect` and is reachable from `origin` (the attacker's torso centre —
 * the box itself may poke into terrain). Pass `origin: null` only for attacks meant to ignore walls.
 */
export function targetsInRect(ctx: SimContext, rect: AABB, origin: Vec2 | null, filter: ActorFilter): Actor[] {
  return ctx.actors.filter((a) => {
    if (!filter(a)) return false;
    const b = a.bounds();
    return overlaps(b, rect) && (origin === null || clearPath(ctx, origin, b));
  });
}

/**
 * A box in front of an actor: `w` wide starting at the actor's leading edge offset by `gap`, `h` tall,
 * its bottom `lift` px above the feet. For boss sweeps / thrusts / slams.
 */
export function frontRect(pos: Vec2, facing: Facing, halfBodyW: number, w: number, h: number, gap = 0, lift = 0): AABB {
  const x0 = facing === 1 ? pos.x + halfBodyW + gap : pos.x - halfBodyW - gap - w;
  return { x: x0, y: pos.y - lift - h, w, h };
}

/**
 * Remembers who an attack already hit so each target is struck once per swing.
 * `const once = new HitOnce(); … for (const t of targetsInArc(...)) if (once.first(t.id)) deliverHit(...)`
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
