// Melee hit-shape queries against ctx.actors. Owned by the mechanics lead.
// Angles are world radians as in GameEvents.swipe: 0 = +x, PI/2 = DOWN (y grows downward).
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
  return d <= span;
}

/** Does the rectangle touch the pie slice? Samples the rect's centre, corners, edge midpoints and closest point. */
export function rectInArc(r: AABB, arc: Arc): boolean {
  const c = arc.center;
  if (!circleOverlapsRect(c, arc.radius, r)) return false;
  if (Math.abs(arc.arcEnd - arc.arcStart) >= TAU) return true;
  if (c.x >= r.x && c.x <= r.x + r.w && c.y >= r.y && c.y <= r.y + r.h) return true;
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

export type ActorFilter = (a: Actor) => boolean;

/** Living actors of any faction other than `faction`. */
export const hostileTo =
  (faction: Faction): ActorFilter =>
  (a) =>
    a.alive() && a.faction !== faction;

export function targetsInArc(ctx: SimContext, arc: Arc, filter: ActorFilter): Actor[] {
  return ctx.actors.filter((a) => filter(a) && rectInArc(a.bounds(), arc));
}

export function targetsInCircle(ctx: SimContext, center: Vec2, radius: number, filter: ActorFilter): Actor[] {
  return ctx.actors.filter((a) => filter(a) && circleOverlapsRect(center, radius, a.bounds()));
}

export function targetsInRect(ctx: SimContext, rect: AABB, filter: ActorFilter): Actor[] {
  return ctx.actors.filter((a) => filter(a) && overlaps(a.bounds(), rect));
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
