// AABB kinematic physics over a Level's solids. Owned by the captain.
// Movement / AI modules own their *controllers*; this file only answers "where can a box go?".
// Need more queries? Ask the captain (send the diff).

import type { Level, Solid, Zone, ZoneKind } from './contract';
import type { AABB, Vec2 } from './math';
import { overlaps } from './math';

/** A moving box. `pos` is FEET CENTER. */
export interface Body {
  pos: Vec2;
  vel: Vec2;
  w: number;
  h: number;
  /** When true, one-way platforms are ignored (drop-through). Caller clears it. */
  dropThrough?: boolean;
}

export const bodyBounds = (b: { pos: Vec2; w: number; h: number }): AABB => ({
  x: b.pos.x - b.w / 2,
  y: b.pos.y - b.h,
  w: b.w,
  h: b.h,
});

export interface Contacts {
  ground: Solid | null;
  ceiling: Solid | null;
  wallLeft: Solid | null;
  wallRight: Solid | null;
  /** Velocity components that were cancelled by collisions this move (px/s), e.g. for landing impact. */
  impactX: number;
  impactY: number;
}

export interface RayHit {
  point: Vec2;
  normal: Vec2;
  solid: Solid;
  /** 0..1 along the segment. */
  t: number;
}

const CELL = 256;
const EPS = 0.01;
/** Max distance moved per collision sub-step (prevents tunneling at parkour speeds). */
const MAX_STEP = 8;

export class PhysicsWorld {
  readonly level: Level;
  private grid = new Map<number, Solid[]>();
  private dynamic: Solid[] = [];

  constructor(level: Level) {
    this.level = level;
    for (const s of level.solids) this.insert(s);
  }

  private key(cx: number, cy: number): number {
    return (cx + 32768) * 65536 + (cy + 32768);
  }

  private insert(s: Solid): void {
    const r = s.rect;
    for (let cx = Math.floor(r.x / CELL); cx <= Math.floor((r.x + r.w) / CELL); cx++)
      for (let cy = Math.floor(r.y / CELL); cy <= Math.floor((r.y + r.h) / CELL); cy++) {
        const k = this.key(cx, cy);
        let arr = this.grid.get(k);
        if (!arr) this.grid.set(k, (arr = []));
        arr.push(s);
      }
  }

  /** Add a solid at runtime (e.g. a fort gate). Moving solids should use setDynamicSolids instead. */
  addSolid(s: Solid): void {
    this.level.solids.push(s);
    this.insert(s);
  }

  /** Replace the per-frame list of dynamic solids (moving platforms, closing gates). Checked linearly. */
  setDynamicSolids(list: Solid[]): void {
    this.dynamic = list;
  }

  /** All solids whose rect overlaps `r` (one-way platforms included). */
  querySolids(r: AABB): Solid[] {
    const out = new Set<Solid>();
    for (let cx = Math.floor(r.x / CELL); cx <= Math.floor((r.x + r.w) / CELL); cx++)
      for (let cy = Math.floor(r.y / CELL); cy <= Math.floor((r.y + r.h) / CELL); cy++) {
        const arr = this.grid.get(this.key(cx, cy));
        if (arr) for (const s of arr) if (overlaps(s.rect, r)) out.add(s);
      }
    for (const s of this.dynamic) if (overlaps(s.rect, r)) out.add(s);
    return [...out];
  }

  /** Solid (non-one-way) overlap test. */
  blocked(r: AABB): boolean {
    for (const s of this.querySolids(r)) if (!s.oneWay) return true;
    return false;
  }

  zonesAt(r: AABB, kind?: ZoneKind): Zone[] {
    return this.level.zones.filter((z) => (kind === undefined || z.kind === kind) && overlaps(z.rect, r));
  }

  inZone(r: AABB, kind: ZoneKind): boolean {
    for (const z of this.level.zones) if (z.kind === kind && overlaps(z.rect, r)) return true;
    return false;
  }

  /**
   * Move a body by vel*dt, resolving collisions axis-by-axis in small sub-steps.
   * Mutates body.pos; zeroes the blocked velocity components. Returns contacts.
   */
  moveAndCollide(body: Body, dt: number): Contacts {
    const c: Contacts = { ground: null, ceiling: null, wallLeft: null, wallRight: null, impactX: 0, impactY: 0 };
    const dx = body.vel.x * dt;
    const dy = body.vel.y * dt;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / MAX_STEP));
    const sx = dx / steps;
    const sy = dy / steps;
    for (let i = 0; i < steps; i++) {
      if (sx !== 0 && body.vel.x !== 0) this.stepX(body, sx, c);
      if (sy !== 0 && body.vel.y !== 0) this.stepY(body, sy, c);
    }
    // Touch probes: report walls/ground even when not moving into them this frame.
    const b = bodyBounds(body);
    if (!c.ground) c.ground = this.probe({ x: b.x, y: b.y + b.h, w: b.w, h: 1 }, true, body);
    if (!c.wallLeft) c.wallLeft = this.probe({ x: b.x - 1, y: b.y + 2, w: 1, h: b.h - 4 }, false, body);
    if (!c.wallRight) c.wallRight = this.probe({ x: b.x + b.w, y: b.y + 2, w: 1, h: b.h - 4 }, false, body);
    return c;
  }

  private probe(r: AABB, allowOneWay: boolean, body: Body): Solid | null {
    for (const s of this.querySolids(r)) {
      if (s.oneWay) {
        if (!allowOneWay || body.dropThrough) continue;
        // only counts as ground if feet are at its top
        if (Math.abs(s.rect.y - body.pos.y) > 1.5) continue;
      }
      return s;
    }
    return null;
  }

  private stepX(body: Body, sx: number, c: Contacts): void {
    body.pos.x += sx;
    const b = bodyBounds(body);
    for (const s of this.querySolids(b)) {
      if (s.oneWay) continue;
      if (sx > 0) {
        body.pos.x = s.rect.x - body.w / 2 - EPS;
        c.wallRight = s;
      } else {
        body.pos.x = s.rect.x + s.rect.w + body.w / 2 + EPS;
        c.wallLeft = s;
      }
      c.impactX = body.vel.x;
      body.vel.x = 0;
      return;
    }
  }

  private stepY(body: Body, sy: number, c: Contacts): void {
    const prevFeet = body.pos.y;
    body.pos.y += sy;
    const b = bodyBounds(body);
    for (const s of this.querySolids(b)) {
      if (s.oneWay) {
        // land on one-way platforms only when falling and previously above them
        if (sy <= 0 || body.dropThrough || prevFeet > s.rect.y + EPS) continue;
      }
      if (sy > 0) {
        body.pos.y = s.rect.y - EPS;
        c.ground = s;
      } else {
        body.pos.y = s.rect.y + s.rect.h + body.h + EPS;
        c.ceiling = s;
      }
      c.impactY = body.vel.y;
      body.vel.y = 0;
      return;
    }
  }

  /** Segment raycast against solids (one-way platforms only hit from above when `includeOneWay`). */
  raycast(from: Vec2, to: Vec2, includeOneWay = false): RayHit | null {
    const minX = Math.min(from.x, to.x);
    const minY = Math.min(from.y, to.y);
    const r: AABB = { x: minX, y: minY, w: Math.abs(to.x - from.x) + 1, h: Math.abs(to.y - from.y) + 1 };
    let best: RayHit | null = null;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    for (const s of this.querySolids(r)) {
      if (s.oneWay && (!includeOneWay || dy <= 0)) continue;
      const hit = segAabb(from, dx, dy, s.rect);
      if (hit && (!best || hit.t < best.t)) best = { ...hit, solid: s };
    }
    return best;
  }

  /** True if nothing solid blocks the straight line between a and b (enemy sight lines). */
  lineOfSight(a: Vec2, b: Vec2): boolean {
    return this.raycast(a, b) === null;
  }
}

function segAabb(o: Vec2, dx: number, dy: number, r: AABB): { point: Vec2; normal: Vec2; t: number } | null {
  let tmin = 0;
  let tmax = 1;
  let nx = 0;
  let ny = 0;
  if (Math.abs(dx) < 1e-9) {
    if (o.x < r.x || o.x > r.x + r.w) return null;
  } else {
    let t1 = (r.x - o.x) / dx;
    let t2 = (r.x + r.w - o.x) / dx;
    let n = -1;
    if (t1 > t2) {
      [t1, t2] = [t2, t1];
      n = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      nx = n;
      ny = 0;
    }
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }
  if (Math.abs(dy) < 1e-9) {
    if (o.y < r.y || o.y > r.y + r.h) return null;
  } else {
    let t1 = (r.y - o.y) / dy;
    let t2 = (r.y + r.h - o.y) / dy;
    let n = -1;
    if (t1 > t2) {
      [t1, t2] = [t2, t1];
      n = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      nx = 0;
      ny = n;
    }
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }
  if (tmin === 0 && nx === 0 && ny === 0) {
    // origin inside the box
    return { point: { ...o }, normal: { x: 0, y: 0 }, t: 0 };
  }
  return { point: { x: o.x + dx * tmin, y: o.y + dy * tmin }, normal: { x: nx, y: ny }, t: tmin };
}
