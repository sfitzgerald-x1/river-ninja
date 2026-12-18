// Kinematic 3D physics over a Level: terrain heightfield + axis-aligned box solids. Owned by the captain.
// Movement / AI modules own their *controllers*; this file only answers "where can a body go / what is there?".
// Need more queries? Ask the captain (send the diff).
import type { Level, River, Solid, Zone, ZoneKind } from './contract';
import { MAX_WALK_SLOPE_DEG } from './contract';
import type { Box3, Vec3 } from './math';
import { boxesOverlap, segmentBox } from './math';
import { Heightfield } from './terrain';

/** A moving body: vertical box of half-width `radius` (x/z) and `height`; `pos` is FEET. */
export interface Body {
  pos: Vec3;
  vel: Vec3;
  radius: number;
  height: number;
}

export const bodyBox = (b: { pos: Vec3; radius: number; height: number }): Box3 => ({
  min: { x: b.pos.x - b.radius, y: b.pos.y, z: b.pos.z - b.radius },
  max: { x: b.pos.x + b.radius, y: b.pos.y + b.height, z: b.pos.z + b.radius },
});

export interface WallContact {
  /** Horizontal unit normal pointing out of the wall toward the body. */
  normal: Vec3;
  /** The solid, or null for steep terrain. */
  solid: Solid | null;
}

export interface Contacts {
  grounded: boolean;
  /** Ground surface normal (terrain normal or +Y for box tops). */
  groundNormal: Vec3;
  /** Solid stood on, or null when on terrain / airborne. */
  groundSolid: Solid | null;
  ceiling: Solid | null;
  /** Walls touched this move (at most one per axis direction). */
  walls: WallContact[];
  /** Velocity components cancelled by collisions (m/s), e.g. landing impact = -impact.y. */
  impact: Vec3;
}

export interface MoveOptions {
  /** Max height auto-stepped onto while grounded (stairs, small rocks). Default 0.4 m. */
  stepHeight?: number;
  /** Snap down to ground within this distance when previously grounded and not moving up (slopes, stairs). Default 0.3 m. */
  snapDown?: number;
  /** Was the body grounded last step (enables step-up + snap-down). */
  wasGrounded?: boolean;
}

export interface RayHit {
  point: Vec3;
  normal: Vec3;
  /** Solid hit, or null for terrain. */
  solid: Solid | null;
  /** 0..1 along the segment. */
  t: number;
}

const CELL = 16;
const EPS = 0.001;
/** Max distance per collision sub-step (prevents tunnelling at parkour speeds). */
const MAX_STEP = 0.2;
const WALK_NORMAL_Y = Math.cos((MAX_WALK_SLOPE_DEG * Math.PI) / 180);
const WALK_GRADE = Math.tan((MAX_WALK_SLOPE_DEG * Math.PI) / 180);
/** How far past the leading edge the sustained-slope probe looks (m). */
const SLOPE_PROBE_AHEAD = 0.4;

export class PhysicsWorld {
  readonly level: Level;
  readonly terrain: Heightfield;
  private grid = new Map<number, Solid[]>();
  private dynamic: Solid[] = [];
  private stamp = 0;
  private marks = new WeakMap<Solid, number>();

  constructor(level: Level) {
    this.level = level;
    this.terrain = new Heightfield(level.terrain);
    for (const s of level.solids) this.insert(s);
  }

  private key(cx: number, cz: number): number {
    return (cx + 32768) * 65536 + (cz + 32768);
  }

  private insert(s: Solid): void {
    const b = s.box;
    for (let cx = Math.floor(b.min.x / CELL); cx <= Math.floor(b.max.x / CELL); cx++)
      for (let cz = Math.floor(b.min.z / CELL); cz <= Math.floor(b.max.z / CELL); cz++) {
        const k = this.key(cx, cz);
        let arr = this.grid.get(k);
        if (!arr) this.grid.set(k, (arr = []));
        arr.push(s);
      }
  }

  /** Add a static solid at runtime (e.g. a gate closing behind the player). */
  addSolid(s: Solid): void {
    this.level.solids.push(s);
    this.insert(s);
  }

  /** Replace the per-step list of moving solids (lifts, swinging logs). Checked linearly. */
  setDynamicSolids(list: Solid[]): void {
    this.dynamic = list;
  }

  /** All solids whose box overlaps `b`. */
  querySolids(b: Box3): Solid[] {
    const out: Solid[] = [];
    const st = ++this.stamp;
    for (let cx = Math.floor(b.min.x / CELL); cx <= Math.floor(b.max.x / CELL); cx++)
      for (let cz = Math.floor(b.min.z / CELL); cz <= Math.floor(b.max.z / CELL); cz++) {
        const arr = this.grid.get(this.key(cx, cz));
        if (!arr) continue;
        for (const s of arr) {
          if (this.marks.get(s) === st) continue;
          this.marks.set(s, st);
          if (boxesOverlap(s.box, b)) out.push(s);
        }
      }
    for (const s of this.dynamic) if (boxesOverlap(s.box, b)) out.push(s);
    return out;
  }

  /** Is this box free of solids and above the terrain? */
  isFree(b: Box3): boolean {
    if (this.querySolids(b).length) return false;
    // Terrain clearance uses the SAME footprint as groundUnder (centre + corners at 0.9 of the half-width), so a body
    // resting on a slope at its support height is free there (snap-down and stand-up checks rely on this).
    const t = this.terrain;
    const cx = (b.min.x + b.max.x) / 2;
    const cz = (b.min.z + b.max.z) / 2;
    const rx = ((b.max.x - b.min.x) / 2) * 0.9;
    const rz = ((b.max.z - b.min.z) / 2) * 0.9;
    return b.min.y >= Math.max(t.height(cx, cz), t.height(cx - rx, cz - rz), t.height(cx + rx, cz - rz), t.height(cx - rx, cz + rz), t.height(cx + rx, cz + rz)) - EPS;
  }

  /** Terrain height at x/z. */
  terrainHeight(x: number, z: number): number {
    return this.terrain.height(x, z);
  }

  /** Highest walkable surface at x/z at or below `fromY` (terrain or box top). */
  groundHeight(x: number, z: number, fromY = Infinity): { y: number; solid: Solid | null } {
    let best = this.terrain.height(x, z);
    let solid: Solid | null = null;
    const probe: Box3 = { min: { x: x - 0.01, y: -1e6, z: z - 0.01 }, max: { x: x + 0.01, y: fromY, z: z + 0.01 } };
    for (const s of this.querySolids(probe)) {
      if (s.box.max.y <= fromY + EPS && s.box.max.y > best) {
        best = s.box.max.y;
        solid = s;
      }
    }
    return { y: best, solid };
  }

  zonesAt(b: Box3, kind?: ZoneKind): Zone[] {
    return this.level.zones.filter((z) => (kind === undefined || z.kind === kind) && boxesOverlap(z.box, b));
  }
  inZone(b: Box3, kind: ZoneKind): boolean {
    for (const z of this.level.zones) if (z.kind === kind && boxesOverlap(z.box, b)) return true;
    return false;
  }

  /** Water at x/z: surface height and depth (surface − terrain), or null when not in a river. */
  waterAt(x: number, z: number): { surfaceY: number; depth: number; river: River } | null {
    for (const r of this.level.rivers) {
      const s = riverSample(r, x, z);
      if (s && s.dist <= s.halfWidth) {
        const depth = s.surfaceY - this.terrain.height(x, z);
        if (depth > 0) return { surfaceY: s.surfaceY, depth, river: r };
      }
    }
    return null;
  }

  /**
   * Move a body by vel*dt, resolving collisions axis-by-axis (x, z, then y) in small sub-steps against solids and terrain.
   * Mutates body.pos and zeroes blocked velocity components. Returns contacts.
   */
  moveAndCollide(body: Body, dt: number, opts: MoveOptions = {}): Contacts {
    const stepH = opts.stepHeight ?? 0.4;
    const snap = opts.snapDown ?? 0.3;
    const c: Contacts = { grounded: false, groundNormal: { x: 0, y: 1, z: 0 }, groundSolid: null, ceiling: null, walls: [], impact: { x: 0, y: 0, z: 0 } };
    const dx = body.vel.x * dt;
    const dy = body.vel.y * dt;
    const dz = body.vel.z * dt;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) / MAX_STEP));
    let grounded = !!opts.wasGrounded;
    for (let i = 0; i < steps; i++) {
      if (body.vel.x !== 0) this.stepHoriz(body, 'x', dx / steps, c, grounded ? stepH : 0);
      if (body.vel.z !== 0) this.stepHoriz(body, 'z', dz / steps, c, grounded ? stepH : 0);
      this.stepY(body, body.vel.y === 0 && dy === 0 ? 0 : dy / steps, c);
      grounded = c.grounded;
    }
    // snap down slopes / stairs
    if (!c.grounded && opts.wasGrounded && body.vel.y <= 0) {
      const g = this.groundUnder(body, body.pos.y + EPS);
      if (g && body.pos.y - g.y <= snap && this.isFree({ ...bodyBox({ ...body, pos: { ...body.pos, y: g.y + EPS } }) })) {
        body.pos.y = g.y + EPS;
        c.grounded = true;
        c.groundSolid = g.solid;
        c.groundNormal = g.normal;
      }
    }
    // touch probes for walls when not moving into them
    if (c.walls.length === 0) this.probeWalls(body, c);
    // world bounds
    const lb = this.level.bounds;
    body.pos.x = Math.min(Math.max(body.pos.x, lb.min.x + body.radius), lb.max.x - body.radius);
    body.pos.z = Math.min(Math.max(body.pos.z, lb.min.z + body.radius), lb.max.z - body.radius);
    return c;
  }

  /** Highest ground under the body footprint at or below `fromY`. */
  private groundUnder(body: Body, fromY: number): { y: number; solid: Solid | null; normal: Vec3 } | null {
    const r = body.radius * 0.9;
    let best = -Infinity;
    let solid: Solid | null = null;
    // terrain: sample centre + 4 corners, use centre normal
    const t = this.terrain;
    const th = Math.max(t.height(body.pos.x, body.pos.z), t.height(body.pos.x - r, body.pos.z - r), t.height(body.pos.x + r, body.pos.z - r), t.height(body.pos.x - r, body.pos.z + r), t.height(body.pos.x + r, body.pos.z + r));
    best = th; // terrain has no underside: always a ground candidate, even above the feet (walking uphill, spawns)
    // Solids are probed with the FULL collision radius (terrain keeps the 0.9 corner sampling): horizontal collision
    // uses the full box, so a narrower support probe left a body that had just stepped up onto a lip — or was
    // leaving a box edge — unsupported while still overlapping the edge (wide bodies never got up a 0.3 m step).
    const rs = body.radius;
    const probe: Box3 = { min: { x: body.pos.x - rs, y: fromY - 50, z: body.pos.z - rs }, max: { x: body.pos.x + rs, y: fromY + EPS, z: body.pos.z + rs } };
    for (const s of this.querySolids(probe)) {
      const top = s.box.max.y;
      if (top <= fromY + EPS && top > best) {
        best = top;
        solid = s;
      }
    }
    if (best === -Infinity) return null;
    const normal = solid ? { x: 0, y: 1, z: 0 } : t.normal(body.pos.x, body.pos.z);
    return { y: best, solid, normal };
  }

  private stepHoriz(body: Body, ax: 'x' | 'z', d: number, c: Contacts, stepH: number): void {
    if (d === 0) return;
    body.pos[ax] += d;
    let bb = bodyBox(body);
    // solids
    let hit: Solid | null = null;
    for (const s of this.querySolids(bb)) {
      // ignore solids we are standing on top of (within epsilon)
      if (s.box.max.y <= body.pos.y + EPS) continue;
      hit = s;
      // try step-up
      if (stepH > 0 && s.box.max.y - body.pos.y <= stepH) {
        const up = { ...body, pos: { ...body.pos, y: s.box.max.y + EPS } };
        if (this.isFree(bodyBox(up))) {
          body.pos.y = s.box.max.y + EPS;
          hit = null;
          continue;
        }
      }
      break;
    }
    if (hit) {
      if (d > 0) body.pos[ax] = hit.box.min[ax] - body.radius - EPS;
      else body.pos[ax] = hit.box.max[ax] + body.radius + EPS;
      const normal = { x: 0, y: 0, z: 0 };
      normal[ax] = d > 0 ? -1 : 1;
      c.walls.push({ normal, solid: hit });
      c.impact[ax] = body.vel[ax];
      body.vel[ax] = 0;
      return;
    }
    // terrain: too-steep rise blocks
    bb = bodyBox(body);
    const t = this.terrain;
    const lead = ax === 'x' ? (d > 0 ? bb.max.x : bb.min.x) : d > 0 ? bb.max.z : bb.min.z;
    const hx = ax === 'x' ? lead : body.pos.x;
    const hz = ax === 'z' ? lead : body.pos.z;
    const h = t.height(hx, hz);
    if (h > body.pos.y + EPS) {
      const n = t.normal(hx, hz);
      const rise = h - body.pos.y;
      // Sustained grade over ~(radius + 0.4 m): catches steep slopes climbed in small per-step rises (which slip under
      // the per-step threshold), while a single small steep facet/bump on walkable ground still steps up.
      const ahead = Math.sign(d) * SLOPE_PROBE_AHEAD;
      const h2 = t.height(ax === 'x' ? lead + ahead : hx, ax === 'z' ? lead + ahead : hz);
      const grade = (h2 - t.height(body.pos.x, body.pos.z)) / (body.radius + SLOPE_PROBE_AHEAD);
      if ((n.y < WALK_NORMAL_Y && rise > stepH * 0.5) || grade > WALK_GRADE) {
        body.pos[ax] -= d;
        const nn = { x: n.x, y: 0, z: n.z };
        const l = Math.hypot(nn.x, nn.z) || 1;
        c.walls.push({ normal: { x: nn.x / l, y: 0, z: nn.z / l }, solid: null });
        c.impact[ax] = body.vel[ax];
        body.vel[ax] = 0;
      }
    }
  }

  private stepY(body: Body, d: number, c: Contacts): void {
    const prev = body.pos.y;
    body.pos.y += d;
    const bb = bodyBox(body);
    if (d > 0) {
      for (const s of this.querySolids(bb)) {
        if (s.box.min.y >= prev + body.height - EPS) {
          body.pos.y = s.box.min.y - body.height - EPS;
          c.ceiling = s;
          c.impact.y = body.vel.y;
          body.vel.y = 0;
          return;
        }
      }
      // rising into a slope: never end a step below the terrain
      const up = this.groundUnder(body, body.pos.y + EPS);
      if (up && up.solid === null && body.pos.y < up.y) body.pos.y = up.y + EPS;
      return;
    }
    // falling / resting: find ground under the footprint between prev and new feet
    const g = this.groundUnder(body, prev + EPS);
    if (g && body.pos.y <= g.y + EPS) {
      body.pos.y = g.y + EPS;
      c.grounded = c.grounded || (g.solid !== null || g.normal.y >= WALK_NORMAL_Y);
      c.groundSolid = g.solid;
      c.groundNormal = g.normal;
      if (body.vel.y < 0) {
        c.impact.y = body.vel.y;
        body.vel.y = 0;
      }
    }
  }

  private probeWalls(body: Body, c: Contacts): void {
    const bb = bodyBox(body);
    const e = 0.05;
    const probes: [Box3, Vec3][] = [
      [{ min: { x: bb.max.x, y: bb.min.y + 0.2, z: bb.min.z }, max: { x: bb.max.x + e, y: bb.max.y - 0.1, z: bb.max.z } }, { x: -1, y: 0, z: 0 }],
      [{ min: { x: bb.min.x - e, y: bb.min.y + 0.2, z: bb.min.z }, max: { x: bb.min.x, y: bb.max.y - 0.1, z: bb.max.z } }, { x: 1, y: 0, z: 0 }],
      [{ min: { x: bb.min.x, y: bb.min.y + 0.2, z: bb.max.z }, max: { x: bb.max.x, y: bb.max.y - 0.1, z: bb.max.z + e } }, { x: 0, y: 0, z: -1 }],
      [{ min: { x: bb.min.x, y: bb.min.y + 0.2, z: bb.min.z - e }, max: { x: bb.max.x, y: bb.max.y - 0.1, z: bb.min.z } }, { x: 0, y: 0, z: 1 }],
    ];
    for (const [p, n] of probes) {
      const s = this.querySolids(p)[0];
      if (s) c.walls.push({ normal: n, solid: s });
    }
  }

  /** Segment raycast against solids and terrain. */
  raycast(from: Vec3, to: Vec3): RayHit | null {
    const d = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
    const q: Box3 = {
      min: { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), z: Math.min(from.z, to.z) },
      max: { x: Math.max(from.x, to.x), y: Math.max(from.y, to.y), z: Math.max(from.z, to.z) },
    };
    let best: RayHit | null = null;
    for (const s of this.querySolids(q)) {
      const h = segmentBox(from, d, s.box);
      if (h && (!best || h.t < best.t)) best = { t: h.t, normal: h.normal, solid: s, point: { x: from.x + d.x * h.t, y: from.y + d.y * h.t, z: from.z + d.z * h.t } };
    }
    // terrain march
    const len = Math.hypot(d.x, d.y, d.z);
    const stepLen = this.terrain.data.cellSize * 0.5;
    const n = Math.max(1, Math.ceil(len / stepLen));
    const maxT = best ? best.t : 1;
    let prevT = 0;
    let prevAbove = from.y - this.terrain.height(from.x, from.z);
    if (prevAbove < 0) return best && best.t === 0 ? best : { t: 0, normal: this.terrain.normal(from.x, from.z), solid: null, point: { ...from } };
    for (let i = 1; i <= n; i++) {
      const t = (i / n) * 1;
      if (t > maxT + 1e-9) break;
      const px = from.x + d.x * t;
      const pz = from.z + d.z * t;
      const above = from.y + d.y * t - this.terrain.height(px, pz);
      if (above < 0) {
        // bisect
        let lo = prevT;
        let hi = t;
        for (let k = 0; k < 10; k++) {
          const mid = (lo + hi) / 2;
          const a = from.y + d.y * mid - this.terrain.height(from.x + d.x * mid, from.z + d.z * mid);
          if (a < 0) hi = mid;
          else lo = mid;
        }
        const pt = { x: from.x + d.x * hi, y: from.y + d.y * hi, z: from.z + d.z * hi };
        if (!best || hi < best.t) best = { t: hi, normal: this.terrain.normal(pt.x, pt.z), solid: null, point: pt };
        break;
      }
      prevT = t;
      prevAbove = above;
    }
    void prevAbove;
    return best;
  }

  /** True if nothing blocks the straight line between a and b (enemy sight lines). */
  lineOfSight(a: Vec3, b: Vec3): boolean {
    return this.raycast(a, b) === null;
  }
}

/** Nearest point on a river centreline: distance, interpolated half-width and surface height. */
export function riverSample(r: River, x: number, z: number): { dist: number; halfWidth: number; surfaceY: number; along: number } | null {
  let best: { dist: number; halfWidth: number; surfaceY: number; along: number } | null = null;
  let acc = 0;
  for (let i = 0; i < r.points.length - 1; i++) {
    const a = r.points[i];
    const b = r.points[i + 1];
    const ex = b.x - a.x;
    const ez = b.y - a.y;
    const l2 = ex * ex + ez * ez || 1;
    const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.y) * ez) / l2));
    const px = a.x + ex * t;
    const pz = a.y + ez * t;
    const dist = Math.hypot(x - px, z - pz);
    if (!best || dist < best.dist)
      best = {
        dist,
        halfWidth: (r.widths[i] + (r.widths[i + 1] - r.widths[i]) * t) / 2,
        surfaceY: r.surfaceY[i] + (r.surfaceY[i + 1] - r.surfaceY[i]) * t,
        along: acc + Math.sqrt(l2) * t,
      };
    acc += Math.sqrt(l2);
  }
  return best;
}
