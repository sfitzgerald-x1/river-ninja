// Kinematic 3D physics over a Level: terrain heightfield + axis-aligned box solids. Owned by the captain.
// Movement / AI modules own their *controllers*; this file only answers "where can a body go / what is there?".
// Need more queries? Ask the captain (send the diff).
import type { Level, River, Solid, Zone, ZoneKind } from './contract';
import { MAX_WALK_SLOPE_DEG } from './contract';
import type { Box3, Vec3 } from './math';
import { boxesOverlap, segmentBox } from './math';

/** Does solid `s` overlap box `b`? Boxes by AABB; 'cylinder' solids by circle-vs-rect in x/z (plus the y range). */
export function solidOverlaps(s: Solid, b: Box3): boolean {
  if (!boxesOverlap(s.box, b)) return false;
  if (s.shape !== 'cylinder') return true;
  const cx = (s.box.min.x + s.box.max.x) / 2;
  const cz = (s.box.min.z + s.box.max.z) / 2;
  const r = Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z) / 2;
  const px = Math.max(b.min.x, Math.min(cx, b.max.x));
  const pz = Math.max(b.min.z, Math.min(cz, b.max.z));
  return (px - cx) ** 2 + (pz - cz) ** 2 < r * r;
}

/** Horizontal unit normal pointing from a cylinder solid's axis toward (x, z). */
function radialNormal(s: Solid, x: number, z: number): Vec3 {
  const dx = x - (s.box.min.x + s.box.max.x) / 2;
  const dz = z - (s.box.min.z + s.box.max.z) / 2;
  const l = Math.hypot(dx, dz) || 1;
  return { x: dx / l, y: 0, z: dz / l };
}

/** Segment vs vertical cylinder (inscribed in s.box): entry t in [0,1] and normal, or null. */
function segmentCylinder(from: Vec3, d: Vec3, s: Solid): { t: number; normal: Vec3 } | null {
  const cx = (s.box.min.x + s.box.max.x) / 2;
  const cz = (s.box.min.z + s.box.max.z) / 2;
  const r = Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z) / 2;
  const ox = from.x - cx;
  const oz = from.z - cz;
  const inY = (t: number) => {
    const y = from.y + d.y * t;
    return y >= s.box.min.y - 1e-9 && y <= s.box.max.y + 1e-9;
  };
  // starts inside the cylinder (within its height): hit at t=0
  if (ox * ox + oz * oz <= r * r && inY(0)) return { t: 0, normal: radialNormal(s, from.x, from.z) };
  const a = d.x * d.x + d.z * d.z;
  let best: { t: number; normal: Vec3 } | null = null;
  if (a > 1e-12) {
    const bq = 2 * (ox * d.x + oz * d.z);
    const c = ox * ox + oz * oz - r * r;
    const disc = bq * bq - 4 * a * c;
    if (disc >= 0) {
      const t = (-bq - Math.sqrt(disc)) / (2 * a);
      if (t >= 0 && t <= 1 && inY(t)) best = { t, normal: radialNormal(s, from.x + d.x * t, from.z + d.z * t) };
    }
  }
  // caps (top / bottom)
  if (Math.abs(d.y) > 1e-12) {
    for (const [y, ny] of [[s.box.max.y, 1], [s.box.min.y, -1]] as const) {
      const t = (y - from.y) / d.y;
      if (t < 0 || t > 1 || (best && t >= best.t)) continue;
      const x = from.x + d.x * t - cx;
      const z = from.z + d.z * t - cz;
      if (x * x + z * z <= r * r) best = { t, normal: { x: 0, y: ny, z: 0 } };
    }
  }
  return best;
}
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

/** Broad-phase grid cell (m). 4 m (was 16): dense groves put hundreds of thin trunks in one 16 m cell; measured on the
 *  valley (seed 1): densest-forest moveAndCollide 12.77 → 1.71 ms / 1,000 steps (same 452 contacts), 20k mixed 3–30 m
 *  raycasts 64.2 → 59.5 ms (same 7,715 hits), world build ≈ 0.4 ms either way. */
const CELL = 4;
/** Zone broad-phase cell (m): zones are few and large (rivers, groves, arenas) next to thousands of solids. */
const ZONE_CELL = 8;
const EPS = 0.001;
/** Max distance per collision sub-step (prevents tunnelling at parkour speeds). */
const MAX_STEP = 0.2;
const WALK_NORMAL_Y = Math.cos((MAX_WALK_SLOPE_DEG * Math.PI) / 180);
const WALK_GRADE = Math.tan((MAX_WALK_SLOPE_DEG * Math.PI) / 180);
/** Half-baseline (m) of the terrain-gradient probe that blocks sustained steep climbs (smooths small facets). */
const SLOPE_BASE = 0.35;

export class PhysicsWorld {
  readonly level: Level;
  readonly terrain: Heightfield;
  private grid = new Map<number, Solid[]>();
  private dynamic: Solid[] = [];
  private stamp = 0;
  private marks = new WeakMap<Solid, number>();
  /** Insertion order of static solids: querySolids returns candidates in this order, independent of the grid cell size
   *  and of how many cells a query spans (tie-breaks between equally near faces must not depend on grid traversal). */
  private order = new WeakMap<Solid, number>();
  private nextOrder = 0;

  constructor(level: Level) {
    this.level = level;
    this.terrain = new Heightfield(level.terrain);
    for (const s of level.solids) this.insert(s);
  }

  private key(cx: number, cz: number): number {
    return (cx + 32768) * 65536 + (cz + 32768);
  }

  private insert(s: Solid): void {
    if (!this.order.has(s)) this.order.set(s, this.nextOrder++);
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
          if (solidOverlaps(s, b)) out.push(s);
        }
      }
    // insertion sort by insertion order: allocation-free (Array#sort allocates its sort state on every call), and the
    // candidate lists are short; long lists keep the library sort
    if (out.length > 24) out.sort((p, q) => (this.order.get(p) ?? 0) - (this.order.get(q) ?? 0));
    else
      for (let i = 1; i < out.length; i++) {
        const v = out[i];
        const k = this.order.get(v) ?? 0;
        let j = i - 1;
        while (j >= 0 && (this.order.get(out[j]) ?? 0) > k) {
          out[j + 1] = out[j];
          j--;
        }
        out[j + 1] = v;
      }
    for (const s of this.dynamic) if (solidOverlaps(s, b)) out.push(s); // dynamic solids follow, in list order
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

  private groundProbe: Box3 = { min: { x: 0, y: -1e6, z: 0 }, max: { x: 0, y: 0, z: 0 } };

  /** Highest walkable surface at x/z at or below `fromY` (terrain or box top). */
  groundHeight(x: number, z: number, fromY = Infinity): { y: number; solid: Solid | null } {
    let best = this.terrain.height(x, z);
    let solid: Solid | null = null;
    const probe = this.groundProbe; // reused: querySolids reads it synchronously and keeps no reference
    probe.min.x = x - 0.01;
    probe.min.z = z - 0.01;
    probe.max.x = x + 0.01;
    probe.max.y = fromY;
    probe.max.z = z + 0.01;
    for (const s of this.querySolids(probe)) {
      if (s.box.max.y <= fromY + EPS && s.box.max.y > best) {
        best = s.box.max.y;
        solid = s;
      }
    }
    return { y: best, solid };
  }

  /** Zones overlapping `b` (optionally of one kind), in level order. Broad-phase: an 8 m grid of zone indices, rebuilt
   *  lazily whenever `level.zones` is replaced or changes length (the ascent has ≈ 1,080 zones; a linear scan per query
   *  per actor per step showed). To edit a zone's bounds or reorder zones at runtime, REPLACE `level.zones` with a new
   *  array (in-place edits of the same length are not seen by the grid). */
  zonesAt(b: Box3, kind?: ZoneKind): Zone[] {
    const zs = this.level.zones;
    const out: Zone[] = [];
    for (const i of this.zoneCandidates(b)) {
      const z = zs[i];
      if ((kind === undefined || z.kind === kind) && boxesOverlap(z.box, b)) out.push(z);
    }
    return out;
  }
  inZone(b: Box3, kind: ZoneKind): boolean {
    const zs = this.level.zones;
    for (const i of this.zoneCandidates(b)) if (zs[i].kind === kind && boxesOverlap(zs[i].box, b)) return true;
    return false;
  }

  private zoneGrid = new Map<number, number[]>();
  private zoneGridOf: Zone[] | null = null;
  private zoneGridLen = -1;
  private zoneMarks: Uint32Array = new Uint32Array(0);
  private zoneStamp = 0;

  /** Indices of zones whose grid cells the box touches, ascending (level order), each once. */
  private zoneCandidates(b: Box3): number[] {
    const zs = this.level.zones;
    if (this.zoneGridOf !== zs || this.zoneGridLen !== zs.length) {
      this.zoneGrid.clear();
      for (let i = 0; i < zs.length; i++) {
        const zb = zs[i].box;
        for (let cx = Math.floor(zb.min.x / ZONE_CELL); cx <= Math.floor(zb.max.x / ZONE_CELL); cx++)
          for (let cz = Math.floor(zb.min.z / ZONE_CELL); cz <= Math.floor(zb.max.z / ZONE_CELL); cz++) {
            const k = this.key(cx, cz);
            let arr = this.zoneGrid.get(k);
            if (!arr) this.zoneGrid.set(k, (arr = []));
            arr.push(i);
          }
      }
      this.zoneGridOf = zs;
      this.zoneGridLen = zs.length;
      this.zoneMarks = new Uint32Array(zs.length);
      this.zoneStamp = 0;
    }
    if (this.zoneStamp === 0xffffffff) {
      this.zoneMarks.fill(0); // Uint32Array marks would truncate a larger stamp: wrap around safely
      this.zoneStamp = 0;
    }
    const st = ++this.zoneStamp;
    const out: number[] = [];
    for (let cx = Math.floor(b.min.x / ZONE_CELL); cx <= Math.floor(b.max.x / ZONE_CELL); cx++)
      for (let cz = Math.floor(b.min.z / ZONE_CELL); cz <= Math.floor(b.max.z / ZONE_CELL); cz++) {
        const arr = this.zoneGrid.get(this.key(cx, cz));
        if (!arr) continue;
        for (const i of arr) {
          if (this.zoneMarks[i] === st) continue;
          this.zoneMarks[i] = st;
          out.push(i);
        }
      }
    for (let i = 1; i < out.length; i++) {
      // insertion sort (allocation-free; candidate lists are short and nearly sorted)
      const v = out[i];
      let j = i - 1;
      while (j >= 0 && out[j] > v) {
        out[j + 1] = out[j];
        j--;
      }
      out[j + 1] = v;
    }
    return out;
  }

  /** Water at x/z: surface height and depth (surface − terrain), or null when not in a river. */
  waterAt(x: number, z: number): { surfaceY: number; depth: number; river: River } | null {
    for (const r of this.level.rivers) {
      // broad phase: outside the river's bounds padded by its widest half-width no segment can be within reach
      const bb = riverBounds(r);
      if (x < bb.minX || x > bb.maxX || z < bb.minZ || z > bb.maxZ) continue;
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
    // Resolve against the NEAREST blocking face along the move first (statics and dynamics together): resolving a
    // farther solid first could leave the body embedded in a nearer one (e.g. a closing gate in front of a wall).
    const cands = this.querySolids(bb);
    // Step-up first: if every solid the proposed footprint touches is low enough to step onto, climb straight to the
    // highest of them (a low lip in front of a higher step must not stall the body at the lip).
    if (stepH > 0 && cands.length) {
      let top = -Infinity;
      let allLow = true;
      for (const s of cands) {
        if (s.box.max.y <= body.pos.y + EPS) continue;
        if (s.box.max.y - body.pos.y > stepH) {
          allLow = false;
          break;
        }
        top = Math.max(top, s.box.max.y);
      }
      // (falls through: the solid loop below skips tops now under the feet, and the terrain checks still apply)
      if (allLow && top > -Infinity && this.isFree(bodyBox({ ...body, pos: { ...body.pos, y: top + EPS } }))) body.pos.y = top + EPS;
    }
    if (cands.length > 1) {
      // distance of each solid's ACTUAL blocking face along the move (round stems: the circle's face at this footprint)
      const other: 'x' | 'z' = ax === 'x' ? 'z' : 'x';
      const face = (sd: Solid): number => {
        if (sd.shape !== 'cylinder') return d > 0 ? sd.box.min[ax] : -sd.box.max[ax];
        const c = (sd.box.min[ax] + sd.box.max[ax]) / 2;
        const co = (sd.box.min[other] + sd.box.max[other]) / 2;
        const r = Math.min(sd.box.max.x - sd.box.min.x, sd.box.max.z - sd.box.min.z) / 2;
        const g = Math.max(0, Math.abs(co - body.pos[other]) - body.radius);
        const h = g < r ? Math.sqrt(r * r - g * g) : 0;
        return d > 0 ? c - h : -(c + h);
      };
      cands.sort((p, q) => face(p) - face(q));
    }
    for (const s of cands) {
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
      if (hit.shape === 'cylinder') {
        // Round stem: push the body's footprint out of the circle along the radial direction (so a body slides
        // AROUND a trunk instead of catching on box corners) and cancel only the velocity component into the stem.
        const cx = (hit.box.min.x + hit.box.max.x) / 2;
        const cz = (hit.box.min.z + hit.box.max.z) / 2;
        const r = Math.min(hit.box.max.x - hit.box.min.x, hit.box.max.z - hit.box.min.z) / 2;
        const px = Math.max(bb.min.x, Math.min(cx, bb.max.x));
        const pz = Math.max(bb.min.z, Math.min(cz, bb.max.z));
        const dist = Math.hypot(px - cx, pz - cz);
        const ox = body.pos.x;
        const oz = body.pos.z;
        let pushed = false;
        if (dist > 1e-6) {
          const nx = (px - cx) / dist;
          const nz = (pz - cz) / dist;
          const push = r - dist + EPS;
          body.pos.x += nx * push;
          body.pos.z += nz * push;
          if (this.querySolids(bodyBox(body)).some((s) => s.box.max.y > body.pos.y + EPS)) {
            body.pos.x = ox;
            body.pos.z = oz;
          } else {
            pushed = true;
            const vn = body.vel.x * nx + body.vel.z * nz;
            if (vn < 0) {
              body.vel.x -= vn * nx;
              body.vel.z -= vn * nz;
              c.impact.x += vn * nx;
              c.impact.z += vn * nz;
            }
            c.walls.push({ normal: { x: nx, y: 0, z: nz }, solid: hit });
          }
        }
        if (!pushed) {
          // centre inside the footprint (or the push is blocked): undo this axis' step
          body.pos[ax] -= d;
          c.walls.push({ normal: radialNormal(hit, body.pos.x, body.pos.z), solid: hit });
          c.impact[ax] = body.vel[ax];
          body.vel[ax] = 0;
        }
        return;
      }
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
      if (n.y < WALK_NORMAL_Y && rise > stepH * 0.5) {
        this.blockSlope(body, ax, d, c, n.x, n.z);
        return;
      }
    }
    // Sustained steep slope at ANY orientation: a body can climb a steep slope in small per-step rises that slip under
    // the per-step test above, and on a slope that is not axis-aligned the leading edge centre underestimates the grade.
    // So sample the leading footprint (centre + both corners, as groundUnder does), take the terrain GRADIENT there over
    // a ~0.7 m baseline (small facets / bumps on walkable ground still step up), and block the step when the terrain
    // lifts the body there, is steeper than the walk limit, and this axis step goes uphill on it.
    const lat = body.radius * 0.9;
    for (let k = -1; k <= 1; k++) {
      const px = ax === 'x' ? lead : body.pos.x + k * lat;
      const pz = ax === 'z' ? lead : body.pos.z + k * lat;
      if (t.height(px, pz) <= body.pos.y + EPS) continue;
      const gx = (t.height(px + SLOPE_BASE, pz) - t.height(px - SLOPE_BASE, pz)) / (2 * SLOPE_BASE);
      const gz = (t.height(px, pz + SLOPE_BASE) - t.height(px, pz - SLOPE_BASE)) / (2 * SLOPE_BASE);
      const uphill = (ax === 'x' ? gx : gz) * Math.sign(d);
      if (uphill > 0 && gx * gx + gz * gz > WALK_GRADE * WALK_GRADE) {
        this.blockSlope(body, ax, d, c, -gx, -gz);
        return;
      }
    }
  }

  /** Undo an axis step into too-steep terrain; report it as a wall whose normal points down the slope. */
  private blockSlope(body: Body, ax: 'x' | 'z', d: number, c: Contacts, nx: number, nz: number): void {
    body.pos[ax] -= d;
    const l = Math.hypot(nx, nz) || 1;
    c.walls.push({ normal: { x: nx / l, y: 0, z: nz / l }, solid: null });
    c.impact[ax] = body.vel[ax];
    body.vel[ax] = 0;
  }

  private stepY(body: Body, d: number, c: Contacts): void {
    const prev = body.pos.y;
    body.pos.y += d;
    const bb = bodyBox(body);
    if (d > 0) {
      // the LOWEST ceiling above the head wins (never stop at a higher one and end inside a lower neighbour)
      let ceil: Solid | null = null;
      for (const s of this.querySolids(bb)) {
        if (s.box.min.y >= prev + body.height - EPS && (!ceil || s.box.min.y < ceil.box.min.y)) ceil = s;
      }
      if (ceil) {
        body.pos.y = ceil.box.min.y - body.height - EPS;
        c.ceiling = ceil;
        c.impact.y = body.vel.y;
        body.vel.y = 0;
        return;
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
      if (s) c.walls.push({ normal: s.shape === 'cylinder' ? radialNormal(s, body.pos.x, body.pos.z) : n, solid: s });
    }
  }

  /** Segment raycast against solids and terrain. */
  raycast(from: Vec3, to: Vec3): RayHit | null {
    const d = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
    // broad-phase bounds are padded a hair so a zero-width axis-aligned ray exactly on a seam between two coplanar
    // boxes still collects both candidates (boxesOverlap is strict); the exact segment tests below are unchanged
    const PAD = 1e-6;
    const q: Box3 = {
      min: { x: Math.min(from.x, to.x) - PAD, y: Math.min(from.y, to.y) - PAD, z: Math.min(from.z, to.z) - PAD },
      max: { x: Math.max(from.x, to.x) + PAD, y: Math.max(from.y, to.y) + PAD, z: Math.max(from.z, to.z) + PAD },
    };
    let best: RayHit | null = null;
    for (const s of this.querySolids(q)) {
      const h = s.shape === 'cylinder' ? segmentCylinder(from, d, s) : segmentBox(from, d, s.box);
      if (h && (!best || h.t < best.t)) best = { t: h.t, normal: h.normal, solid: s, point: { x: from.x + d.x * h.t, y: from.y + d.y * h.t, z: from.z + d.z * h.t } };
    }
    // terrain: the bilinear heightfield is piecewise-quadratic along a segment, with kinks where the ray crosses
    // cell boundaries. March over those crossings (so a crest on a grid line between two samples cannot be skipped),
    // and inside each piece test the parabola's minimum as well as its end; bisect the earliest sign change.
    const maxT = best ? best.t : 1;
    const f = (t: number) => from.y + d.y * t - this.terrain.height(from.x + d.x * t, from.z + d.z * t);
    if (f(0) < 0) return best && best.t === 0 ? best : { t: 0, normal: this.terrain.normal(from.x, from.z), solid: null, point: { ...from } };
    const td = this.terrain.data;
    const ts: number[] = [0, maxT];
    const cross = (o: number, dd: number, origin: number) => {
      if (Math.abs(dd) < 1e-12) return;
      const a = (o - origin) / td.cellSize;
      const b = (o + dd * maxT - origin) / td.cellSize;
      for (let k = Math.ceil(Math.min(a, b)); k <= Math.floor(Math.max(a, b)); k++) {
        const t = (origin + k * td.cellSize - o) / dd;
        if (t > 0 && t < maxT) ts.push(t);
      }
    };
    cross(from.x, d.x, td.originX);
    cross(from.z, d.z, td.originZ);
    ts.sort((p, q) => p - q);
    for (let i = 1; i < ts.length; i++) {
      const t0 = ts[i - 1];
      const t1 = ts[i];
      if (t1 - t0 < 1e-12) continue;
      const fa = f(t0);
      const fm = f((t0 + t1) / 2);
      const fb = f(t1);
      // f(u) on u ∈ [0, 1] through the three samples: fa + B u + A u²
      const A = 2 * fa - 4 * fm + 2 * fb;
      const B = -3 * fa + 4 * fm - fb;
      const cands = [0.5, 1];
      if (A > 1e-12) {
        const uv = -B / (2 * A);
        if (uv > 0 && uv < 1) cands.push(uv);
      }
      cands.sort((p, q) => p - q);
      let lo = t0;
      let hit = -1;
      for (const u of cands) {
        const t = t0 + (t1 - t0) * u;
        if (f(t) < 0) {
          hit = t;
          break;
        }
        lo = t;
      }
      if (hit < 0) continue;
      let hi = hit;
      for (let k = 0; k < 24; k++) {
        const mid = (lo + hi) / 2;
        if (f(mid) < 0) hi = mid;
        else lo = mid;
      }
      const pt = { x: from.x + d.x * hi, y: from.y + d.y * hi, z: from.z + d.z * hi };
      if (!best || hi < best.t) best = { t: hi, normal: this.terrain.normal(pt.x, pt.z), solid: null, point: pt };
      break;
    }
    return best;
  }

  /** True if nothing blocks the straight line between a and b (enemy sight lines). */
  lineOfSight(a: Vec3, b: Vec3): boolean {
    return this.raycast(a, b) === null;
  }
}

/** Nearest point on a river centreline: distance, interpolated half-width and surface height. */
const riverBoxes = new WeakMap<River, { minX: number; maxX: number; minZ: number; maxZ: number; n: number }>();
/** XZ bounds of a river's centre line padded by its widest half-width (recomputed if its point count changes). */
function riverBounds(r: River): { minX: number; maxX: number; minZ: number; maxZ: number } {
  let b = riverBoxes.get(r);
  if (!b || b.n !== r.points.length) {
    let hw = 0;
    for (const w of r.widths) hw = Math.max(hw, w / 2);
    b = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity, n: r.points.length };
    for (const p of r.points) {
      b.minX = Math.min(b.minX, p.x - hw - 1e-3);
      b.maxX = Math.max(b.maxX, p.x + hw + 1e-3);
      b.minZ = Math.min(b.minZ, p.y - hw - 1e-3);
      b.maxZ = Math.max(b.maxZ, p.y + hw + 1e-3);
    }
    riverBoxes.set(r, b);
  }
  return b;
}

export function riverSample(r: River, x: number, z: number): { dist: number; halfWidth: number; surfaceY: number; along: number } | null {
  // nearest segment tracked in scalars: one result object per call (was one per closer segment found)
  let found = false;
  let bDist = 0;
  let bHalf = 0;
  let bSurf = 0;
  let bAlong = 0;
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
    if (!found || dist < bDist) {
      found = true;
      bDist = dist;
      bHalf = (r.widths[i] + (r.widths[i + 1] - r.widths[i]) * t) / 2;
      bSurf = r.surfaceY[i] + (r.surfaceY[i + 1] - r.surfaceY[i]) * t;
      bAlong = acc + Math.sqrt(l2) * t;
    }
    acc += Math.sqrt(l2);
  }
  return found ? { dist: bDist, halfWidth: bHalf, surfaceY: bSurf, along: bAlong } : null;
}
