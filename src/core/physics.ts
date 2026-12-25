// Kinematic 3D physics over a Level: terrain heightfield + axis-aligned box solids. Owned by the captain.
// Movement / AI modules own their *controllers*; this file only answers "where can a body go / what is there?".
// Need more queries? Ask the captain (send the diff).
import type { Level, River, Solid, Zone, ZoneKind } from './contract';
import { MAX_WALK_SLOPE_DEG } from './contract';
import type { Box3, Vec3 } from './math';
import { boxesOverlap } from './math';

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

/**
 * Planar length. Delegates to the engine's own Math.hypot so every engine computes exactly what main did (a hand-rolled
 * copy of V8's algorithm matched Chrome / node bit for bit but rounded differently from JavaScriptCore's builtin and
 * flipped a river-edge water test there — PR #128 review). Kept as a named helper for the call sites.
 */
export function hypot2(a: number, b: number): number {
  return Math.hypot(a, b);
}

/** Horizontal unit normal pointing from a cylinder solid's axis toward (x, z). */
function radialNormal(s: Solid, x: number, z: number): Vec3 {
  const dx = x - (s.box.min.x + s.box.max.x) / 2;
  const dz = z - (s.box.min.z + s.box.max.z) / 2;
  const l = hypot2(dx, dz) || 1;
  return { x: dx / l, y: 0, z: dz / l };
}

/** Scratch for the allocation-free segment tests: the hit's normal kind and where to evaluate it. */
interface SegHit {
  t: number;
  /** 0: box face (nx, ny, nz) · 1: cylinder side (radial at px, pz) · 2: cylinder cap (0, ny, 0) */
  kind: number;
  nx: number;
  ny: number;
  nz: number;
  px: number;
  pz: number;
}

/** The normal object of a SegHit (allocated: it is part of a returned hit). */
function segNormal(s: Solid, h: SegHit): Vec3 {
  if (h.kind === 1) return radialNormal(s, h.px, h.pz);
  if (h.kind === 2) return { x: 0, y: h.ny, z: 0 };
  return { x: h.nx, y: h.ny, z: h.nz };
}

/** segmentCylinder without allocation: fills `out`, returns whether it hit (same arithmetic, same tie rules). */
function segCylInto(fx: number, fy: number, fz: number, dx: number, dy: number, dz: number, s: Solid, out: SegHit): boolean {
  const cx = (s.box.min.x + s.box.max.x) / 2;
  const cz = (s.box.min.z + s.box.max.z) / 2;
  const r = Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z) / 2;
  const ox = fx - cx;
  const oz = fz - cz;
  const lo = s.box.min.y - 1e-9;
  const hi = s.box.max.y + 1e-9;
  // starts inside the cylinder (within its height): hit at t=0
  if (ox * ox + oz * oz <= r * r && fy >= lo && fy <= hi) {
    out.t = 0;
    out.kind = 1;
    out.px = fx;
    out.pz = fz;
    return true;
  }
  const a = dx * dx + dz * dz;
  let found = false;
  if (a > 1e-12) {
    const bq = 2 * (ox * dx + oz * dz);
    const c = ox * ox + oz * oz - r * r;
    const disc = bq * bq - 4 * a * c;
    if (disc >= 0) {
      const t = (-bq - Math.sqrt(disc)) / (2 * a);
      const y = fy + dy * t;
      if (t >= 0 && t <= 1 && y >= lo && y <= hi) {
        found = true;
        out.t = t;
        out.kind = 1;
        out.px = fx + dx * t;
        out.pz = fz + dz * t;
      }
    }
  }
  // caps (top, then bottom)
  if (Math.abs(dy) > 1e-12) {
    for (let k = 0; k < 2; k++) {
      const y = k === 0 ? s.box.max.y : s.box.min.y;
      const t = (y - fy) / dy;
      if (t < 0 || t > 1 || (found && t >= out.t)) continue;
      const x = fx + dx * t - cx;
      const z = fz + dz * t - cz;
      if (x * x + z * z <= r * r) {
        found = true;
        out.t = t;
        out.kind = 2;
        out.ny = k === 0 ? 1 : -1;
      }
    }
  }
  return found;
}

/** math.segmentBox without allocation (slab test, axes x, y, z in order, the same strict tie rules). */
function segBoxInto(fx: number, fy: number, fz: number, dx: number, dy: number, dz: number, b: Box3, out: SegHit): boolean {
  let tmin = 0;
  let tmax = 1;
  let nx = 0;
  let ny = 0;
  let nz = 0;
  for (let ax = 0; ax < 3; ax++) {
    const od = ax === 0 ? dx : ax === 1 ? dy : dz;
    const oo = ax === 0 ? fx : ax === 1 ? fy : fz;
    const mn = ax === 0 ? b.min.x : ax === 1 ? b.min.y : b.min.z;
    const mx = ax === 0 ? b.max.x : ax === 1 ? b.max.y : b.max.z;
    if (Math.abs(od) < 1e-12) {
      if (oo < mn || oo > mx) return false;
      continue;
    }
    let t1 = (mn - oo) / od;
    let t2 = (mx - oo) / od;
    let sgn = -1;
    if (t1 > t2) {
      const tt = t1;
      t1 = t2;
      t2 = tt;
      sgn = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      nx = ax === 0 ? sgn : 0;
      ny = ax === 1 ? sgn : 0;
      nz = ax === 2 ? sgn : 0;
    }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return false;
  }
  out.t = tmin;
  out.kind = 0;
  out.nx = nx;
  out.ny = ny;
  out.nz = nz;
  return true;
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

/** bodyBox into `out` (feet at `y`): the same arithmetic, no allocation. */
function fillBodyBox(out: Box3, b: { pos: Vec3; radius: number; height: number }, y: number): Box3 {
  out.min.x = b.pos.x - b.radius;
  out.min.y = y;
  out.min.z = b.pos.z - b.radius;
  out.max.x = b.pos.x + b.radius;
  out.max.y = y + b.height;
  out.max.z = b.pos.z + b.radius;
  return out;
}

const box = (): Box3 => ({ min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } });
const segHit = (): SegHit => ({ t: 0, kind: 0, nx: 0, ny: 0, nz: 0, px: 0, pz: 0 });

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
  /** SLIDE-OFF CAP (contract #470): the flagged solid (`slideTop`) whose top stopped the body's descent or holds it up
   *  at the end of this move — vertical COLLISION only, never footing: when it is set, `grounded` is false and
   *  `groundSolid` is null. The caller sheds the body off it. Null (or absent) otherwise. */
  capStop?: Solid | null;
}

export interface MoveOptions {
  /** Max height auto-stepped onto while grounded (stairs, small rocks). Default 0.4 m. */
  stepHeight?: number;
  /** Snap down to ground within this distance when previously grounded and not moving up (slopes, stairs). Default 0.3 m. */
  snapDown?: number;
  /** Was the body grounded last step (enables step-up + snap-down). */
  wasGrounded?: boolean;
}

export interface WaterHit {
  surfaceY: number;
  depth: number;
  river: River;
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
/** River squares (m); how far from the origin water may lie for them, and how many may be visited to file a level's rivers.
 *  A level past either has no squares: every river is asked for every point. */
const WATER_CELL = 8;
const WATER_FAR = 1e5;
const WATER_MOST = 1 << 18;
const UP = Object.freeze({ x: 0, y: 1, z: 0 });
const EPS = 0.001;
/** Max distance per collision sub-step (prevents tunnelling at parkour speeds). */
const MAX_STEP = 0.2;
const WALK_NORMAL_Y = Math.cos((MAX_WALK_SLOPE_DEG * Math.PI) / 180);
const WALK_GRADE = Math.tan((MAX_WALK_SLOPE_DEG * Math.PI) / 180);
/** Half-baseline (m) of the terrain-gradient probe that blocks sustained steep climbs (smooths small facets). */
const SLOPE_BASE = 0.35;

/** Where one step of `moveAndCollide` began: what `lowRoom` goes back to. `w0` / `wx`: how many contacts there were before it / after its x move. */
interface StepStart {
  x: number; y: number; z: number; vx: number; vy: number; vz: number; dx: number; sy: number; dz: number; stepH: number; w0: number; wx: number;
  ix: number; iy: number; iz: number;
  /** Did it stand when the substep began; and what the contacts said of ground and ceiling then. */
  stood: boolean; grounded: boolean; groundSolid: Solid | null; groundNormal: Vec3; ceiling: Solid | null; capStop: Solid | null;
}

/** A body at rest: what `moveAndCollide` was asked when it came out where it went in, and its answer. Values only, nothing the caller holds. */
interface Still {
  rev: number; x: number; y: number; z: number; vy: number; radius: number; height: number; dt: number; stepH: number; snap: number; stood: boolean;
  /** The answer: its vel.y afterwards, and of the contacts what is not always empty for a body at rest. `flat`: the normal is UP itself. */
  vyOut: number; impactY: number; grounded: boolean; groundSolid: Solid | null; capStop: Solid | null; flat: boolean; nx: number; ny: number; nz: number;
}

/** Open-work rail: blocks movement, climbing and hanging as before, while sight, arrows and player shurikens pass both ways. */
export function isOpenRail(s: Solid): boolean {
  if (s.openRail) return true;
  const b = s.box;
  return b.max.y - b.min.y <= 1.2 && Math.min(b.max.x - b.min.x, b.max.z - b.min.z) <= 0.35 && /(?:^|-)rail$/.test(s.tag ?? '');
}

export class PhysicsWorld {
  readonly level: Level;
  readonly terrain: Heightfield;
  private grid = new Map<number | string, Solid[]>();
  private dynamic: Solid[] = [];
  private stamp = 0;
  private marks = new WeakMap<Solid, number>();
  /** Insertion order of static solids: querySolids returns candidates in this order, independent of the grid cell size
   *  and of how many cells a query spans (tie-breaks between equally near faces must not depend on grid traversal). */
  private order = new WeakMap<Solid, number>();
  private nextOrder = 0;
  /** Some solid was filed more than once, or came to one list twice because two of its squares share a key: a square may
   *  then hold it twice, or out of insertion order, so the one-square short paths (queryInto, anyOverlap) are off for good. */
  private repeats = false;
  /** Bumped by every change of the solids, static or dynamic. */
  private solidsRev = 0;
  /** The last rest of each body, by its `pos` object. */
  private still = new WeakMap<Vec3, Still>();

  constructor(level: Level) {
    this.level = level;
    this.terrain = new Heightfield(level.terrain);
    for (const s of level.solids) this.insert(s);
  }

  private key(cx: number, cz: number): number | string {
    // Two biased 15-bit coordinates fit a signed 31-bit small integer. Keep distant keys disjoint.
    if (cx >= -16384 && cx < 16384 && cz >= -16384 && cz < 16384) return ((cx + 16384) << 15) | (cz + 16384);
    return String((cx + 32768) * 65536 + (cz + 32768));
  }

  private insert(s: Solid): void {
    this.solidsRev++;
    if (this.order.has(s)) this.repeats = true;
    else this.order.set(s, this.nextOrder++);
    const b = s.box;
    for (let cx = Math.floor(b.min.x / CELL); cx <= Math.floor(b.max.x / CELL); cx++)
      for (let cz = Math.floor(b.min.z / CELL); cz <= Math.floor(b.max.z / CELL); cz++) {
        const k = this.key(cx, cz);
        let arr = this.grid.get(k);
        if (!arr) this.grid.set(k, (arr = []));
        // two far-apart squares can share a key, so one solid can come to the same list twice (then it is the last in it)
        else if (arr[arr.length - 1] === s) this.repeats = true;
        arr.push(s);
      }
  }

  /** Add a static solid at runtime (e.g. a gate closing behind the player). */
  addSolid(s: Solid): void {
    this.level.solids.push(s);
    this.insert(s);
  }

  /** Replace the per-step list of moving solids (lifts, swinging logs). Checked linearly. Call it again after moving one in
   *  place (the same array will do): a body at rest is not checked anew until then. This holds for static solids and for `slideTop` /
   *  `shape` too: whoever changes one in place has to announce it with this call. (It does not file a static solid anew: one that
   *  moves is still only found in the grid squares it was added in.) */
  setDynamicSolids(list: Solid[]): void {
    this.dynamic = list;
    this.dynamicRev++;
    this.solidsRev++;
  }

  private dynamicRev = 0;

  /** The dynamic solids currently in the world (gate leaves, seals, wards), in list order. Read-only. */
  dynamicSolids(): readonly Solid[] {
    return this.dynamic;
  }

  /** Bumped on every setDynamicSolids call: callers that cache anything derived from solids (route planners) compare
   *  it to know when to invalidate (a gate, seal or ward opened or closed). Cheaper than comparing the list. */
  dynamicVersion(): number {
    return this.dynamicRev;
  }

  /** All solids whose box overlaps `b`: statics in insertion order, then dynamic solids in list order. A new array the
   *  caller may keep. */
  querySolids(b: Box3): Solid[] {
    const out: Solid[] = [];
    this.queryInto(b, out);
    return out;
  }

  // Scratch (allocation-free steady state). Each internal call site owns its list / box: a list is valid until that
  // site's next call; none is ever returned to a caller. The lists are COUNTED (queryInto / zoneCandidates return how
  // many leading entries are this call's; the rest are stale): emptying an array with `length = 0` drops its backing
  // store in V8, so every next push reallocated it (perf, 2026-12-21: ≈ 28 KiB a sim step on the journey).
  private readonly qCands: Solid[] = [];
  private readonly qGround: Solid[] = [];
  private readonly qUnder: Solid[] = [];
  private readonly qCeil: Solid[] = [];
  private readonly qProbe: Solid[] = [];
  private readonly qRay: Solid[] = [];
  private readonly faceKeys: number[] = [];
  private readonly bMove = box();
  private readonly bFree = box();
  private readonly bPush = box();
  private readonly bUnder = box();
  private readonly bProbe = box();
  private readonly bRay = box();
  private readonly bDepen = box();
  private readonly qDepen: Solid[] = [];
  private readonly hit = segHit();
  private readonly hitBest = segHit();
  private readonly ts: number[] = [];
  private readonly under = { y: 0, solid: null as Solid | null };
  private readonly byOrder = (p: Solid, q: Solid): number => (this.order.get(p) ?? 0) - (this.order.get(q) ?? 0);

  /** querySolids into the first n entries of `out` (later entries are stale: never read them); returns n. */
  queryInto(b: Box3, out: Solid[]): number {
    const x0 = Math.floor(b.min.x / CELL);
    const x1 = Math.floor(b.max.x / CELL);
    const z0 = Math.floor(b.min.z / CELL);
    const z1 = Math.floor(b.max.z / CELL);
    let n = 0;
    // one square holds each of its solids once, already in insertion order (unless `repeats`): no marks, no sort
    if (x0 === x1 && z0 === z1 && !this.repeats) {
      const arr = this.grid.get(this.key(x0, z0));
      if (arr) for (let i = 0; i < arr.length; i++) if (solidOverlaps(arr[i], b)) out[n++] = arr[i];
      const dyn = this.dynamic;
      for (let i = 0; i < dyn.length; i++) if (solidOverlaps(dyn[i], b)) out[n++] = dyn[i];
      return n;
    }
    const st = ++this.stamp;
    for (let cx = x0; cx <= x1; cx++)
      for (let cz = z0; cz <= z1; cz++) {
        const arr = this.grid.get(this.key(cx, cz));
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) {
          const s = arr[i];
          if (this.marks.get(s) === st) continue;
          this.marks.set(s, st);
          if (solidOverlaps(s, b)) out[n++] = s;
        }
      }
    // insertion sort by insertion order: allocation-free (Array#sort allocates its sort state on every call), and the
    // candidate lists are short; long lists keep the library sort (over exactly the n entries)
    if (n > 24) {
      out.length = n;
      out.sort(this.byOrder);
    } else
      for (let i = 1; i < n; i++) {
        const v = out[i];
        const k = this.order.get(v) ?? 0;
        let j = i - 1;
        while (j >= 0 && (this.order.get(out[j]) ?? 0) > k) {
          out[j + 1] = out[j];
          j--;
        }
        out[j + 1] = v;
      }
    const dyn = this.dynamic;
    for (let i = 0; i < dyn.length; i++) if (solidOverlaps(dyn[i], b)) out[n++] = dyn[i]; // dynamic solids follow, in list order
    return n;
  }

  /** Does any solid (static or dynamic) overlap `b`? (= querySolids(b).length > 0, without building the list) */
  private anyOverlap(b: Box3): boolean {
    const x0 = Math.floor(b.min.x / CELL);
    const x1 = Math.floor(b.max.x / CELL);
    const z0 = Math.floor(b.min.z / CELL);
    const z1 = Math.floor(b.max.z / CELL);
    // one square: nothing to mark (as in queryInto)
    if (x0 === x1 && z0 === z1 && !this.repeats) {
      const arr = this.grid.get(this.key(x0, z0));
      if (arr) for (let i = 0; i < arr.length; i++) if (solidOverlaps(arr[i], b)) return true;
      const dyn = this.dynamic;
      for (let i = 0; i < dyn.length; i++) if (solidOverlaps(dyn[i], b)) return true;
      return false;
    }
    const st = ++this.stamp;
    for (let cx = x0; cx <= x1; cx++)
      for (let cz = z0; cz <= z1; cz++) {
        const arr = this.grid.get(this.key(cx, cz));
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) {
          const s = arr[i];
          if (this.marks.get(s) === st) continue;
          this.marks.set(s, st);
          if (solidOverlaps(s, b)) return true;
        }
      }
    const dyn = this.dynamic;
    for (let i = 0; i < dyn.length; i++) if (solidOverlaps(dyn[i], b)) return true;
    return false;
  }

  /** Is this box free of solids and above the terrain? */
  isFree(b: Box3): boolean {
    return !this.anyOverlap(b) && this.overTerrain(b);
  }
  private overTerrain(b: Box3): boolean {
    // Terrain clearance uses the SAME footprint as groundUnder (centre + corners at 0.9 of the half-width), so a body
    // resting on a slope at its support height is free there (snap-down and stand-up checks rely on this).
    const t = this.terrain;
    const cx = (b.min.x + b.max.x) / 2;
    const cz = (b.min.z + b.max.z) / 2;
    const rx = ((b.max.x - b.min.x) / 2) * 0.9;
    const rz = ((b.max.z - b.min.z) / 2) * 0.9;
    const center = t.height(cx, cz);
    if (!(b.min.y >= center - EPS)) return false;
    return b.min.y >= Math.max(center, t.height(cx - rx, cz - rz), t.height(cx + rx, cz - rz), t.height(cx - rx, cz + rz), t.height(cx + rx, cz + rz)) - EPS;
  }

  /** Terrain height at x/z. */
  terrainHeight(x: number, z: number): number {
    return this.terrain.height(x, z);
  }

  private groundProbe: Box3 = { min: { x: 0, y: -1e6, z: 0 }, max: { x: 0, y: 0, z: 0 } };

  /** Highest walkable surface at x/z at or below `fromY` (terrain or box top). Pass `out` to have it filled and
   *  returned instead of a new object (allocation-free). */
  groundHeight(x: number, z: number, fromY = Infinity, out?: { y: number; solid: Solid | null }): { y: number; solid: Solid | null } {
    let best = this.terrain.height(x, z);
    let solid: Solid | null = null;
    const limit = fromY + EPS;
    if (limit > best) {
      const probe = this.groundProbe; // reused: querySolids reads it synchronously and keeps no reference
      probe.min.x = x - 0.01;
      probe.min.z = z - 0.01;
      probe.max.x = x + 0.01;
      probe.max.y = fromY;
      probe.max.z = z + 0.01;
      const q = this.qGround;
      for (let i = 0, n = this.queryInto(probe, q); i < n; i++) {
        const s = q[i];
        if (s.box.max.y <= limit && s.box.max.y > best) {
          best = s.box.max.y;
          solid = s;
          if (best === limit) break; // no later top can strictly improve it
        }
      }
    }
    if (!out) return { y: best, solid };
    out.y = best;
    out.solid = solid;
    return out;
  }

  /** `groundHeight(x, z, fromY).y` for one of many points of a short stretch, the same to the bit: `near` holds, in its first `n` places, the solids of a
   *  box round all of them over every height (queryInto), so the world is asked for them once and not at every point. Good for this step only. */
  groundHeightAmong(near: readonly Solid[], n: number, x: number, z: number, fromY: number, out?: { solid: Solid | null }): number {
    let best = this.terrain.height(x, z);
    if (out) out.solid = null;
    const limit = fromY + EPS;
    if (n === 0 || limit <= best) return best;
    const probe = this.groundProbe;
    probe.min.x = x - 0.01;
    probe.min.z = z - 0.01;
    probe.max.x = x + 0.01;
    probe.max.y = fromY;
    probe.max.z = z + 0.01;
    for (let i = 0; i < n; i++) {
      const s = near[i];
      if (s.box.max.y <= limit && s.box.max.y > best && solidOverlaps(s, probe)) {
        best = s.box.max.y;
        if (out) out.solid = s;
      }
    }
    return best;
  }

  /** `isFree(b)` from solids fetched beforehand, as in groundHeightAmong: `near` holds, in its first `n` places, all that can touch `b`. */
  isFreeAmong(near: readonly Solid[], n: number, b: Box3): boolean {
    for (let i = 0; i < n; i++) if (solidOverlaps(near[i], b)) return false;
    return this.overTerrain(b);
  }

  /** Zones overlapping `b` (optionally of one kind), in level order. Broad-phase: an 8 m grid of zone indices, rebuilt
   *  lazily whenever `level.zones` is replaced or changes length (the ascent has ≈ 1,080 zones; a linear scan per query
   *  per actor per step showed). To edit a zone's bounds or reorder zones at runtime, REPLACE `level.zones` with a new
   *  array (in-place edits of the same length are not seen by the grid). Pass `out` to have it cleared, filled and
   *  returned instead of a new array (allocation-free). */
  zonesAt(b: Box3, kind?: ZoneKind, out: Zone[] = []): Zone[] {
    const zs = this.level.zones;
    out.length = 0;
    const zc = this.zoneOut;
    for (let k = 0, n = this.zoneCandidates(b); k < n; k++) {
      const z = zs[zc[k]];
      if ((kind === undefined || z.kind === kind) && boxesOverlap(z.box, b)) out.push(z);
    }
    return out;
  }
  /** Does the box touch a zone of this kind? `ahead`: asked for a place he may get to, not for where a body is: `Zone.returnOnly` is passed over. */
  inZone(b: Box3, kind: ZoneKind, ahead = false): boolean {
    const zs = this.level.zones;
    const zc = this.zoneOut;
    for (let k = 0, n = this.zoneCandidates(b); k < n; k++) {
      const i = zc[k];
      if (zs[i].kind === kind && !(ahead && zs[i].returnOnly) && boxesOverlap(zs[i].box, b)) return true;
    }
    return false;
  }

  private zoneGrid = new Map<number | string, number[]>();
  private zoneGridOf: Zone[] | null = null;
  private zoneGridLen = -1;
  private zoneMarks: Uint32Array = new Uint32Array(0);
  private zoneStamp = 0;
  private readonly zoneOut: number[] = [];

  /** Indices of zones whose grid cells the box touches, ascending (level order), each once: the first n entries of the
   *  scratch `zoneOut` (later ones stale), valid until the next call (both callers iterate it at once). Returns n. */
  private zoneCandidates(b: Box3): number {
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
    const x0 = Math.floor(b.min.x / ZONE_CELL), x1 = Math.floor(b.max.x / ZONE_CELL);
    const z0 = Math.floor(b.min.z / ZONE_CELL), z1 = Math.floor(b.max.z / ZONE_CELL);
    const out = this.zoneOut;
    let n = 0;
    if (x0 === x1 && z0 === z1) {
      // Already in level order. Duplicate filings from distant key aliases are adjacent.
      const arr = this.zoneGrid.get(this.key(x0, z0));
      if (arr) for (let i = 0; i < arr.length; i++) if (!i || arr[i] !== arr[i - 1]) out[n++] = arr[i];
      return n;
    }
    if (this.zoneStamp === 0xffffffff) {
      this.zoneMarks.fill(0); // Uint32Array marks would truncate a larger stamp: wrap around safely
      this.zoneStamp = 0;
    }
    const st = ++this.zoneStamp;
    for (let cx = x0; cx <= x1; cx++)
      for (let cz = z0; cz <= z1; cz++) {
        const arr = this.zoneGrid.get(this.key(cx, cz));
        if (!arr) continue;
        for (let j = 0; j < arr.length; j++) {
          const i = arr[j];
          if (this.zoneMarks[i] === st) continue;
          this.zoneMarks[i] = st;
          out[n++] = i;
        }
      }
    for (let i = 1; i < n; i++) {
      // insertion sort (allocation-free; candidate lists are short and nearly sorted)
      const v = out[i];
      let j = i - 1;
      while (j >= 0 && out[j] > v) {
        out[j + 1] = out[j];
        j--;
      }
      out[j + 1] = v;
    }
    return n;
  }

  private readonly river = { dist: 0, halfWidth: 0, surfaceY: 0, along: 0 };
  /** Per square that water can touch, river by river in level order: river index, how many segments, their indices ascending.
   *  null: this level's rivers cannot be filed. */
  private waterGrid: Map<number | string, number[]> | null = null;
  /** What the squares were filed from. */
  private waterOf: River[] | null = null;
  private readonly waterKey: { r: River; points: River['points']; n: number; widths: number[]; m: number }[] = [];

  /** Water at x/z: surface height and depth (surface − terrain), or null when not in a river.
   *  A hit fills and returns `out` if supplied, otherwise a fresh record. A miss leaves `out` untouched.
   *  Asks only the segments filed in the point's square. A new `level.rivers`, river, `points` or `widths` array, or another length of
   *  one, is seen at once, and surfaces are read live; a point or width written IN PLACE has to be announced: `riversChanged`. */
  waterAt(x: number, z: number, out?: Partial<WaterHit>): WaterHit | null {
    const rivers = this.level.rivers;
    if (!this.waterFiled(rivers)) this.fileRivers(rivers);
    const grid = this.waterGrid;
    if (!grid) {
      for (let i = 0; i < rivers.length; i++) {
        const r = rivers[i];
        if (!riverReaches(r, x, z)) continue;
        const hit = this.waterIn(r, riverSampleInto(r, x, z, this.river), x, z, out);
        if (hit) return hit;
      }
      return null;
    }
    if (!(Math.abs(x) <= WATER_FAR && Math.abs(z) <= WATER_FAR)) return null; // (NaN too)
    const near = grid.get(this.key(Math.floor(x / WATER_CELL), Math.floor(z / WATER_CELL)));
    if (!near) return null;
    for (let k = 0; k < near.length; ) {
      const r = rivers[near[k]], from = k + 2;
      k = from + near[k + 1];
      const hit = this.waterIn(r, riverSampleInto(r, x, z, this.river, near, from, k), x, z, out);
      if (hit) return hit;
    }
    return null;
  }

  /** Call after writing a river's point or width in place (`points[i].x = …`, `widths[i] = …`). */
  riversChanged(): void {
    this.waterOf = null;
  }

  private waterIn(r: River, s: { dist: number; halfWidth: number; surfaceY: number } | null, x: number, z: number, out?: Partial<WaterHit>): WaterHit | null {
    if (!s || !(s.dist <= s.halfWidth)) return null;
    const depth = s.surfaceY - this.terrain.height(x, z);
    if (!(depth > 0)) return null;
    if (!out) return { surfaceY: s.surfaceY, depth, river: r };
    out.surfaceY = s.surfaceY;
    out.depth = depth;
    out.river = r;
    return out as WaterHit;
  }

  /** Are the squares those of these rivers? */
  private waterFiled(rivers: River[]): boolean {
    const key = this.waterKey;
    if (this.waterOf !== rivers || key.length !== rivers.length) return false;
    for (let i = 0; i < key.length; i++) {
      const o = key[i], r = rivers[i];
      if (o.r !== r || o.points !== r.points || o.n !== r.points.length || o.widths !== r.widths || o.m !== r.widths.length) return false;
    }
    return true;
  }

  private fileRivers(rivers: River[]): void {
    this.waterKey.length = 0;
    for (const r of rivers) this.waterKey.push({ r, points: r.points, n: r.points.length, widths: r.widths, m: r.widths.length });
    this.waterOf = rivers;
    this.waterGrid = null;
    const grid = new Map<number | string, number[]>();
    const at = (v: number) => Math.floor(v / WATER_CELL);
    let visits = 0;
    for (let ri = 0; ri < rivers.length; ri++) {
      const { points: p, widths: w } = rivers[ri], n = p.length - 1;
      if (n < 1) continue;
      let most = 0;
      for (let i = 0; i <= n; i++) most = Math.max(most, w[i] / 2 + 0.01);
      for (const q of p) if (!(Math.abs(q.x) + most <= WATER_FAR && Math.abs(q.y) + most <= WATER_FAR)) return;
      /** Every square of segment i's box, wider by h. false: too many. */
      const squares = (i: number, h: number, each: (k: number | string, cx: number, cz: number) => void): boolean => {
        const a = p[i], b = p[i + 1];
        const x0 = at(Math.min(a.x, b.x) - h), x1 = at(Math.max(a.x, b.x) + h), z0 = at(Math.min(a.y, b.y) - h), z1 = at(Math.max(a.y, b.y) + h);
        if (x1 < x0 || z1 < z0) return true; // (a width below zero)
        if ((visits += (x1 - x0 + 1) * (z1 - z0 + 1)) > WATER_MOST) return false;
        for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) each(this.key(cx, cz), cx, cz);
        return true;
      };
      // how far off this river's water can come from, for each square it can touch: the widest of the segments reaching it (riverReaches' box)
      const reach = new Map<number | string, number>();
      for (let i = 0; i < n; i++) {
        const h = Math.max(w[i], w[i + 1]) / 2 + 0.01;
        if (!squares(i, h, (k) => void reach.set(k, Math.max(reach.get(k) ?? h, h)))) return;
      }
      // the NEAREST segment decides, wide or narrow: a square holds every segment as near as that, not only those that reach it
      const mine = new Map<number | string, number[]>();
      for (let i = 0; i < n; i++) {
        const a = p[i], b = p[i + 1];
        const ok = squares(i, most, (k, cx, cz) => {
          const h = reach.get(k);
          if (h === undefined) return;
          const dx = Math.max(0, Math.min(a.x, b.x) - (cx + 1) * WATER_CELL, cx * WATER_CELL - Math.max(a.x, b.x));
          const dz = Math.max(0, Math.min(a.y, b.y) - (cz + 1) * WATER_CELL, cz * WATER_CELL - Math.max(a.y, b.y));
          if (dx * dx + dz * dz > h * h) return;
          const list = mine.get(k);
          if (list) list.push(i);
          else mine.set(k, [i]);
        });
        if (!ok) return;
      }
      for (const [k, list] of mine) {
        let all = grid.get(k);
        if (!all) grid.set(k, (all = []));
        all.push(ri, list.length);
        for (const i of list) all.push(i);
      }
    }
    this.waterGrid = grid;
  }

  /**
   * Move a body by vel*dt, resolving collisions axis-by-axis (x, z, then y) in small sub-steps against solids and terrain.
   * Mutates body.pos and zeroes blocked velocity components. Returns contacts.
   */
  moveAndCollide(body: Body, dt: number, opts: MoveOptions = {}): Contacts {
    const stepH = opts.stepHeight ?? 0.4;
    const snap = opts.snapDown ?? 0.3;
    // AT REST (no sideways speed, not rising) and asked exactly what it was asked when it last came out where it went in: the same answer.
    // (vel.x and vel.z are ±0 here and stay as they are. Object.is: -0 is another question. A body moving sideways pays no lookup)
    const { pos, vel } = body;
    const { x: px, y: py, z: pz } = pos;
    const vy0 = vel.y;
    const stood = !!opts.wasGrounded;
    const rests = vel.x === 0 && vel.z === 0 && vy0 <= 0;
    const k = rests ? this.still.get(pos) : undefined;
    if (
      k && k.rev === this.solidsRev && Object.is(k.y, py) && Object.is(k.x, px) && Object.is(k.z, pz) && Object.is(k.vy, vy0) && k.stood === stood &&
      Object.is(k.radius, body.radius) && Object.is(k.height, body.height) && Object.is(k.dt, dt) && Object.is(k.stepH, stepH) && Object.is(k.snap, snap)
    ) {
      vel.y = k.vyOut;
      this.keepInBounds(body);
      return { grounded: k.grounded, groundNormal: k.flat ? UP : { x: k.nx, y: k.ny, z: k.nz }, groundSolid: k.groundSolid, ceiling: null, walls: [], impact: { x: 0, y: k.impactY, z: 0 }, capStop: k.capStop };
    }
    const c: Contacts = { grounded: false, groundNormal: UP, groundSolid: null, ceiling: null, walls: [], impact: { x: 0, y: 0, z: 0 }, capStop: null };
    const dx = body.vel.x * dt;
    const dy = body.vel.y * dt;
    const dz = body.vel.z * dt;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) / MAX_STEP));
    let grounded = stood;
    // A body that STARTS inside a box solid (a gate closed on it, a resume pose a little wrong): out along the SHORTEST
    // horizontal way first. The axis sweep below resolves a hit against the face ahead of the move — for a body already
    // inside a solid that face can be metres behind it (and the terrain then lifts the body onto whatever it lands in).
    this.depenetrate(body, c);
    for (let i = 0; i < steps; i++) {
      const x0 = body.pos.x;
      const y0 = body.pos.y;
      const z0 = body.pos.z;
      const sy = body.vel.y === 0 && dy === 0 ? 0 : dy / steps;
      const vx = body.vel.x;
      const vz = body.vel.z;
      const w0 = c.walls.length;
      const ix = c.impact.x;
      const iz = c.impact.z;
      const vy = body.vel.y;
      const iy = c.impact.y;
      const { grounded: g0, groundSolid, groundNormal, ceiling, capStop } = c;
      if (body.vel.x !== 0) this.stepHoriz(body, 'x', dx / steps, c, grounded ? stepH : 0);
      const wx = c.walls.length;
      if (body.vel.z !== 0) this.stepHoriz(body, 'z', dz / steps, c, grounded ? stepH : 0);
      const high = body.pos.y; // (a step climbed on the way is checked for head room where it is climbed)
      this.stepY(body, sy, c);
      if ((body.pos.y > high + Math.max(0, sy) + 1e-9 && this.overhead(body, y0)) || (sy > 0 && c.ceiling && this.sunk(body)))
        this.lowRoom(body, c, { x: x0, y: y0, z: z0, vx, vy, vz, dx: dx / steps, sy, dz: dz / steps, stepH: grounded ? stepH : 0, w0, wx, ix, iy, iz, stood: grounded, grounded: g0, groundSolid, groundNormal, ceiling, capStop: capStop ?? null });
      grounded = c.grounded;
    }
    // snap down slopes / stairs
    if (!c.grounded && opts.wasGrounded && body.vel.y <= 0) {
      const g = this.groundUnder(body, body.pos.y + EPS);
      // (a slide-off cap is never snapped onto — and the snap does not look through it to the floor beneath: contract #470)
      if (g && !g.solid?.slideTop && body.pos.y - g.y <= snap && this.isFree(fillBodyBox(this.bFree, body, g.y + EPS))) {
        const normal = this.groundNormal(body, g.solid);
        body.pos.y = g.y + EPS;
        c.grounded = true;
        c.groundSolid = g.solid;
        c.groundNormal = normal;
      }
    }
    // touch probes for walls when not moving into them
    if (c.walls.length === 0) this.probeWalls(body, c);
    if (rests && c.walls.length === 0 && !c.ceiling && Object.is(pos.y, py) && Object.is(pos.x, px) && Object.is(pos.z, pz)) this.remember(k, body, vy0, dt, stepH, snap, stood, c);
    this.keepInBounds(body);
    return c;
  }

  /** World bounds (read live, for a remembered rest too). */
  private keepInBounds(body: Body): void {
    const lb = this.level.bounds;
    body.pos.x = Math.min(Math.max(body.pos.x, lb.min.x + body.radius), lb.max.x - body.radius);
    body.pos.z = Math.min(Math.max(body.pos.z, lb.min.z + body.radius), lb.max.z - body.radius);
  }

  /** Keep the answer `c` for a body that came out where it went in with `vy`. `k`: its record so far, filled anew (no allocation). */
  private remember(k: Still | undefined, body: Body, vy: number, dt: number, stepH: number, snap: number, stood: boolean, c: Contacts): void {
    const { pos, radius, height } = body;
    const { grounded, groundSolid, groundNormal: n } = c;
    const flat = n === UP;
    const capStop = c.capStop ?? null;
    if (!k) {
      this.still.set(pos, {
        rev: this.solidsRev, x: pos.x, y: pos.y, z: pos.z, vy, radius, height, dt, stepH, snap, stood,
        vyOut: body.vel.y, impactY: c.impact.y, grounded, groundSolid, capStop, flat, nx: n.x, ny: n.y, nz: n.z,
      });
      return;
    }
    k.rev = this.solidsRev;
    k.x = pos.x;
    k.y = pos.y;
    k.z = pos.z;
    k.vy = vy;
    k.radius = radius;
    k.height = height;
    k.dt = dt;
    k.stepH = stepH;
    k.snap = snap;
    k.stood = stood;
    k.vyOut = body.vel.y;
    k.impactY = c.impact.y;
    k.grounded = grounded;
    k.groundSolid = groundSolid;
    k.capStop = capStop;
    k.flat = flat;
    k.nx = n.x;
    k.ny = n.y;
    k.nz = n.z;
  }

  /** Does a solid that was over the body's head with its feet at `y0` overlap it where it stands now? */
  private overhead(body: Body, y0: number): boolean {
    const q = this.qProbe;
    for (let i = 0, n = this.queryInto(fillBodyBox(this.bFree, body, body.pos.y), q); i < n; i++) if (q[i].box.min.y >= y0 + body.height - 2 * EPS) return true;
    return false;
  }

  /** Are the body's feet below the terrain? (A jump stopped at the head by a beam while the slope under it went on rising: the next
   *  step would lift the body out of the ground and into the beam.) */
  private sunk(body: Body): boolean {
    const g = this.groundUnder(body, body.pos.y + EPS);
    return !!g && g.solid === null && g.y > body.pos.y + 1e-9; // (not EPS: standing is EPS OVER the ground, and the head has no more than that to spare)
  }

  /**
   * THE GROUND NEVER LIFTS A BODY INTO WHAT IS ABOVE IT: up a slope under a beam, a bridge, a roof, the place where its head would no
   * longer fit stops it like a wall. (It was lifted in, and the next step along the beam put it out at the beam's END, metres away.)
   * Of the step it keeps the axis that has the room, else none of it. The kept axis is swept AGAIN from where the step began: the way it
   * went the first time was only clear beside the other axis' move, which is taken back (Sol: it kept a z that lay inside a side wall).
   */
  private lowRoom(body: Body, c: Contacts, o: StepStart): void {
    const x1 = body.pos.x;
    const z1 = body.pos.z;
    const first = { vx: body.vel.x, vz: body.vel.z, ix: c.impact.x, iz: c.impact.z, xs: c.walls.slice(o.w0, o.wx), zs: c.walls.slice(o.wx) };
    for (const keep of ['x', 'z', ''] as const) {
      const moves = keep === 'x' ? o.vx !== 0 && x1 !== o.x : keep === 'z' ? o.vz !== 0 && z1 !== o.z : true;
      if (!moves) continue;
      body.pos.x = o.x;
      body.pos.y = o.y;
      body.pos.z = o.z;
      // the axis taken back keeps what stopped it the first time; the kept one starts afresh
      body.vel.x = keep === 'x' ? o.vx : first.vx;
      body.vel.z = keep === 'z' ? o.vz : first.vz;
      c.impact.x = keep === 'x' ? o.ix : first.ix;
      c.impact.z = keep === 'z' ? o.iz : first.iz;
      c.walls.length = o.w0;
      if (keep !== 'x') c.walls.push(...first.xs);
      if (keep !== 'z') c.walls.push(...first.zs);
      if (keep) this.stepHoriz(body, keep, keep === 'x' ? o.dx : o.dz, c, o.stepH);
      // up and down too it starts afresh: what the first try said of ground and ceiling was said of another place
      const ground = (): void => { Object.assign(c, { grounded: o.grounded, groundSolid: o.groundSolid, groundNormal: o.groundNormal, ceiling: o.ceiling, capStop: o.capStop }); };
      ground();
      body.vel.y = o.vy;
      c.impact.y = o.iy;
      // (rising too: the head may be free where it goes now, though the first try hit a ceiling. Sol: the jump lost its speed)
      this.stepY(body, o.sy, c);
      if (this.overhead(body, o.y) || (o.sy > 0 && c.ceiling && this.sunk(body))) {
        if (keep) continue;
        // (its feet were below the ground: no room to lift it out here. It stays as it was)
        body.pos.y = o.y;
        body.vel.y = 0;
        ground();
        c.grounded ||= o.stood && o.sy <= 0;
      }
      const stop = (ax: 'x' | 'z', d: number): void => {
        if (d === 0 || body.vel[ax] === 0) return; // (a wall had stopped it already: its contact and its impact stand)
        const normal = { x: 0, y: 0, z: 0 };
        normal[ax] = d > 0 ? -1 : 1;
        c.walls.push({ normal, solid: null });
        c.impact[ax] = body.vel[ax];
        body.vel[ax] = 0;
      };
      if (keep !== 'x') stop('x', x1 - o.x);
      if (keep !== 'z') stop('z', z1 - o.z);
      return;
    }
  }

  /** The ground normal groundUnder reports (callers only read it): +Y on a solid, else the terrain
   *  normal under the body's centre. */
  private groundNormal(body: Body, solid: Solid | null): Vec3 {
    return solid ? UP : this.terrain.normal(body.pos.x, body.pos.z);
  }

  /** Highest ground under the body footprint at or below `fromY`: a scratch result valid until the next call (its
   *  normal comes from groundNormal, evaluated before the body moves). */
  private groundUnder(body: Body, fromY: number): { y: number; solid: Solid | null } | null {
    const r = body.radius * 0.9;
    let best = -Infinity;
    let solid: Solid | null = null;
    let capTop = -Infinity;
    let cap: Solid | null = null;
    // terrain: sample centre + 4 corners, use centre normal
    const t = this.terrain;
    const th = Math.max(t.height(body.pos.x, body.pos.z), t.height(body.pos.x - r, body.pos.z - r), t.height(body.pos.x + r, body.pos.z - r), t.height(body.pos.x - r, body.pos.z + r), t.height(body.pos.x + r, body.pos.z + r));
    best = th; // terrain has no underside: always a ground candidate, even above the feet (walking uphill, spawns)
    // Solids are probed with the FULL collision radius (terrain keeps the 0.9 corner sampling): horizontal collision
    // uses the full box, so a narrower support probe left a body that had just stepped up onto a lip — or was
    // leaving a box edge — unsupported while still overlapping the edge (wide bodies never got up a 0.3 m step).
    const rs = body.radius;
    const probe = this.bUnder;
    probe.min.x = body.pos.x - rs;
    probe.min.y = fromY - 50;
    probe.min.z = body.pos.z - rs;
    probe.max.x = body.pos.x + rs;
    probe.max.y = fromY + EPS;
    probe.max.z = body.pos.z + rs;
    const q = this.qUnder;
    for (let i = 0, n = this.queryInto(probe, q); i < n; i++) {
      const s = q[i];
      const top = s.box.max.y;
      if (top > probe.max.y) continue;
      if (s.slideTop === true && top > capTop) {
        capTop = top;
        cap = s;
      }
      if (top > best) {
        best = top;
        solid = s;
      }
    }
    // a slideTop cap level with the highest solid or ground under the footprint: the body is on the cap, whatever the level's
    // order (the ground too: a slope's corner sample can tie a cap whose drop is right under the body's centre)
    if (cap && capTop >= best - EPS) solid = cap;
    if (best === -Infinity) return null;
    const out = this.under;
    out.y = best;
    out.solid = solid;
    return out;
  }

  /** Does a solid overlapping `b` rise above `y`? (= querySolids(b).some(s => s.box.max.y > y)) */
  private anyAbove(b: Box3, y: number): boolean {
    const q = this.qProbe;
    for (let i = 0, n = this.queryInto(b, q); i < n; i++) if (q[i].box.max.y > y) return true;
    return false;
  }

  /**
   * Push a body out of the BOX solids it overlaps (its feet below their top, its head above their bottom) along the
   * shortest horizontal way that leaves it free — never upward (a step-up stays the axis sweep's, capped at stepHeight).
   * When no horizontal way is free the body stays where it is (the sweep then ignores that solid: it can walk out).
   */
  private depenetrate(body: Body, c: Contacts): void {
    for (let pass = 0; pass < 3; pass++) {
      const bb = fillBodyBox(this.bDepen, body, body.pos.y);
      let moved = false;
      const q = this.qDepen;
      for (let i = 0, n = this.queryInto(bb, q); i < n; i++) {
        const s = q[i];
        if (s.shape === 'cylinder') continue; // (round stems: the sweep's radial push)
        if (s.box.max.y <= body.pos.y + EPS || s.box.min.y >= body.pos.y + body.height - EPS) continue;
        if (s.box.max.x <= bb.min.x + EPS || s.box.min.x >= bb.max.x - EPS || s.box.max.z <= bb.min.z + EPS || s.box.min.z >= bb.max.z - EPS) continue;
        const x0 = body.pos.x;
        const z0 = body.pos.z;
        // only the faces on the body CENTRE's side of the solid's mid-planes: never across the solid (a seal leaf)
        const outs: [axis: 'x' | 'z', to: number][] = [
          ['x', x0 < (s.box.min.x + s.box.max.x) / 2 ? s.box.min.x - body.radius - EPS : s.box.max.x + body.radius + EPS],
          ['z', z0 < (s.box.min.z + s.box.max.z) / 2 ? s.box.min.z - body.radius - EPS : s.box.max.z + body.radius + EPS],
        ];
        outs.sort((a, b) => Math.abs(a[1] - (a[0] === 'x' ? x0 : z0)) - Math.abs(b[1] - (b[0] === 'x' ? x0 : z0)));
        for (const [axis, to] of outs) {
          body.pos[axis] = to;
          if (this.isFree(fillBodyBox(this.bFree, body, body.pos.y))) {
            const normal = { x: 0, y: 0, z: 0 };
            normal[axis] = to > (axis === 'x' ? x0 : z0) ? 1 : -1;
            c.walls.push({ normal, solid: s });
            moved = true;
            break;
          }
          body.pos.x = x0;
          body.pos.z = z0;
        }
        if (moved) break;
      }
      if (!moved) return;
    }
  }

  private readonly slopeNormal = { x: 0, y: 0, z: 0 };

  private stepHoriz(body: Body, ax: 'x' | 'z', d: number, c: Contacts, stepH: number): void {
    if (d === 0) return;
    // the solids the body ALREADY overlaps before this step (depenetrate found no free way out): the sweep must not
    // "resolve" them against a face behind the body — it may walk out of them
    const pre = fillBodyBox(this.bDepen, body, body.pos.y);
    body.pos[ax] += d;
    const bb = fillBodyBox(this.bMove, body, body.pos.y);
    // solids
    let hit: Solid | null = null;
    // Resolve against the NEAREST blocking face along the move first (statics and dynamics together): resolving a
    // farther solid first could leave the body embedded in a nearer one (e.g. a closing gate in front of a wall).
    const cands = this.qCands;
    const nc = this.queryInto(bb, cands);
    // Step-up first: if every solid the proposed footprint touches is low enough to step onto, climb straight to the
    // highest of them (a low lip in front of a higher step must not stall the body at the lip).
    if (stepH > 0 && nc) {
      let top = -Infinity;
      let allLow = true;
      for (let i = 0; i < nc; i++) {
        const s = cands[i];
        if (s.box.max.y <= body.pos.y + EPS) continue;
        // (a slide-off cap is never stepped onto: contract #470 — it stays a plain obstacle)
        if (s.box.max.y - body.pos.y > stepH || s.slideTop) {
          allLow = false;
          break;
        }
        top = Math.max(top, s.box.max.y);
      }
      // (falls through: the solid loop below skips tops now under the feet, and the terrain checks still apply)
      if (allLow && top > -Infinity && this.isFree(fillBodyBox(this.bFree, body, top + EPS)) && !this.capSupports(body, top + EPS)) body.pos.y = top + EPS;
    }
    if (nc > 1) {
      // distance of each solid's ACTUAL blocking face along the move (round stems: the circle's face at this footprint)
      const other: 'x' | 'z' = ax === 'x' ? 'z' : 'x';
      const keys = this.faceKeys;
      for (let i = 0; i < nc; i++) {
        const sd = cands[i];
        if (sd.shape !== 'cylinder') {
          keys[i] = d > 0 ? sd.box.min[ax] : -sd.box.max[ax];
          continue;
        }
        const c = (sd.box.min[ax] + sd.box.max[ax]) / 2;
        const co = (sd.box.min[other] + sd.box.max[other]) / 2;
        const r = Math.min(sd.box.max.x - sd.box.min.x, sd.box.max.z - sd.box.min.z) / 2;
        const g = Math.max(0, Math.abs(co - body.pos[other]) - body.radius);
        const h = g < r ? Math.sqrt(r * r - g * g) : 0;
        keys[i] = d > 0 ? c - h : -(c + h);
      }
      // stable insertion sort on precomputed keys (= Array#sort by face(p) − face(q), without its allocations)
      for (let i = 1; i < nc; i++) {
        const v = cands[i];
        const k = keys[i];
        let j = i - 1;
        while (j >= 0 && keys[j] > k) {
          cands[j + 1] = cands[j];
          keys[j + 1] = keys[j];
          j--;
        }
        cands[j + 1] = v;
        keys[j + 1] = k;
      }
    }
    for (let i = 0; i < nc; i++) {
      const s = cands[i];
      // ignore solids we are standing on top of (within epsilon)
      if (s.box.max.y <= body.pos.y + EPS) continue;
      // (already inside it before the step — strictly, on every axis: not a hit along the move)
      if (s.shape !== 'cylinder' && s.box.min.x < pre.max.x - EPS && s.box.max.x > pre.min.x + EPS && s.box.min.z < pre.max.z - EPS && s.box.max.z > pre.min.z + EPS && s.box.min.y < pre.max.y - EPS && s.box.max.y > pre.min.y + EPS) {
        // ...it may walk OUT of it the near way (away from its mid-plane), never deeper in or through it
        if ((body.pos[ax] - d - (s.box.min[ax] + s.box.max[ax]) / 2) * d >= 0) continue;
        body.pos[ax] -= d;
        const normal = { x: 0, y: 0, z: 0 };
        normal[ax] = d > 0 ? -1 : 1;
        c.walls.push({ normal, solid: s });
        c.impact[ax] = body.vel[ax];
        body.vel[ax] = 0;
        return;
      }
      hit = s;
      // try step-up (never onto a slide-off cap: contract #470 — it stays a plain obstacle)
      if (stepH > 0 && !s.slideTop && s.box.max.y - body.pos.y <= stepH) {
        // (and the footprint stepped up is not held by a neighbouring slide-off cap: contract #470)
        if (this.isFree(fillBodyBox(this.bFree, body, s.box.max.y + EPS)) && !this.capSupports(body, s.box.max.y + EPS)) {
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
        const dist = hypot2(px - cx, pz - cz);
        const ox = body.pos.x;
        const oz = body.pos.z;
        let pushed = false;
        if (dist > 1e-6) {
          const nx = (px - cx) / dist;
          const nz = (pz - cz) / dist;
          const push = r - dist + EPS;
          body.pos.x += nx * push;
          body.pos.z += nz * push;
          if (this.anyAbove(fillBodyBox(this.bPush, body, body.pos.y), body.pos.y + EPS)) {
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
    // Step-up can change y, but the leading edge only uses the original x/z bounds.
    const t = this.terrain;
    const lead = ax === 'x' ? (d > 0 ? bb.max.x : bb.min.x) : d > 0 ? bb.max.z : bb.min.z;
    const hx = ax === 'x' ? lead : body.pos.x;
    const hz = ax === 'z' ? lead : body.pos.z;
    const h = t.height(hx, hz);
    if (h > body.pos.y + EPS) {
      const n = t.normalInto(hx, hz, this.slopeNormal);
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
      if ((k === 0 && Object.is(px, hx) && Object.is(pz, hz) ? h : t.height(px, pz)) <= body.pos.y + EPS) continue;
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
    const l = hypot2(nx, nz) || 1;
    c.walls.push({ normal: { x: nx / l, y: 0, z: nz / l }, solid: null });
    c.impact[ax] = body.vel[ax];
    body.vel[ax] = 0;
  }

  private stepY(body: Body, d: number, c: Contacts): void {
    const prev = body.pos.y;
    body.pos.y += d;
    if (d > 0) {
      const bb = fillBodyBox(this.bMove, body, body.pos.y);
      // the LOWEST ceiling above the head wins (never stop at a higher one and end inside a lower neighbour)
      let ceil: Solid | null = null;
      const q = this.qCeil;
      for (let i = 0, n = this.queryInto(bb, q); i < n; i++) {
        const s = q[i];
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
    if (g && body.pos.y <= g.y + EPS && g.solid?.slideTop) {
      // SLIDE-OFF CAP (contract #470): the collision stands (the body stops on it), but it is no footing — not grounded,
      // no ground solid (including support carried from an earlier substep); the cap is reported in `capStop`
      body.pos.y = g.y + EPS;
      c.grounded = false;
      c.groundSolid = null;
      c.groundNormal = UP;
      c.capStop = g.solid;
      if (body.vel.y < 0) {
        c.impact.y = body.vel.y;
        body.vel.y = 0;
      }
      return;
    }
    if (g && body.pos.y <= g.y + EPS) {
      c.capStop = null;
      const normal = this.groundNormal(body, g.solid);
      body.pos.y = g.y + EPS;
      c.grounded = c.grounded || (g.solid !== null || normal.y >= WALK_NORMAL_Y);
      c.groundSolid = g.solid;
      c.groundNormal = normal;
      if (body.vel.y < 0) {
        c.impact.y = body.vel.y;
        body.vel.y = 0;
      }
    }
  }

  /** Would a body with its feet at `y` rest on a slide-off cap (the highest support under its footprint a cap)? */
  private capSupports(body: Body, y: number): boolean {
    const y0 = body.pos.y;
    body.pos.y = y;
    const g = this.groundUnder(body, y + EPS);
    body.pos.y = y0;
    return !!g && !!g.solid?.slideTop && g.y >= y - 2 * EPS;
  }

  private probeWalls(body: Body, c: Contacts): void {
    const bb = fillBodyBox(this.bMove, body, body.pos.y);
    const e = 0.05;
    const p = this.bProbe;
    // four thin slabs round the body (+x, −x, +z, −z, in that order); the first-authored solid in each is the wall
    for (let k = 0; k < 4; k++) {
      p.min.y = bb.min.y + 0.2;
      p.max.y = bb.max.y - 0.1;
      if (k < 2) {
        p.min.x = k === 0 ? bb.max.x : bb.min.x - e;
        p.max.x = k === 0 ? bb.max.x + e : bb.min.x;
        p.min.z = bb.min.z;
        p.max.z = bb.max.z;
      } else {
        p.min.x = bb.min.x;
        p.max.x = bb.max.x;
        p.min.z = k === 2 ? bb.max.z : bb.min.z - e;
        p.max.z = k === 2 ? bb.max.z + e : bb.min.z;
      }
      const s = this.queryInto(p, this.qProbe) > 0 ? this.qProbe[0] : undefined;
      if (s)
        c.walls.push({
          normal: s.shape === 'cylinder' ? radialNormal(s, body.pos.x, body.pos.z) : { x: k === 0 ? -1 : k === 1 ? 1 : 0, y: 0, z: k === 2 ? -1 : k === 3 ? 1 : 0 },
          solid: s,
        });
    }
  }

  /** Segment raycast against solids and terrain. Solids for which `skip` is true are passed through (the camera). */
  raycast(from: Vec3, to: Vec3, skip?: (s: Solid) => boolean): RayHit | null {
    const h = this.hitBest;
    const kind = this.castInto(from, to, h, false, skip);
    if (kind === RAY_MISS) return null;
    const t = h.t;
    if (kind === RAY_SOLID) {
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const dz = to.z - from.z;
      return { t, normal: segNormal(this.raySolid!, h), solid: this.raySolid, point: { x: from.x + dx * t, y: from.y + dy * t, z: from.z + dz * t } };
    }
    if (kind === RAY_INSIDE) return { t: 0, normal: this.terrain.normal(from.x, from.z), solid: null, point: { ...from } };
    const pt = { x: h.px, y: h.ny, z: h.pz };
    return { t, normal: this.terrain.normal(pt.x, pt.z), solid: null, point: pt };
  }

  /** True if nothing blocks the straight line between a and b (enemy sight lines). Allocation-free.
   *  Identical to `raycast(a, b) === null` (the equivalence test in src/perf/losEquivalence.test.ts holds it there), but
   *  faster in dense places: it needs only WHETHER a solid is hit, so it visits just the grid cells along the segment
   *  (not every cell of its bounding box) and stops at the first solid hit; only when no solid is hit does it run the
   *  same terrain march as raycast. */
  lineOfSight(a: Vec3, b: Vec3, skip?: (s: Solid) => boolean): boolean {
    // beyond any sight line in play (long, or far from the origin, where a coordinate's own rounding outgrows the walk's
    // pad), the whole-box path (raycast's own), so the cell walk's padding bound below holds
    if (
      Math.abs(b.x - a.x) + Math.abs(b.z - a.z) > LOS_WALK_MAX ||
      Math.max(Math.abs(a.x), Math.abs(a.z), Math.abs(b.x), Math.abs(b.z)) > LOS_WALK_MAX_COORD
    )
      return this.castInto(a, b, this.hitBest, false, skip) === RAY_MISS;
    if (this.anySolidOnSegment(a, b, skip)) return false;
    return this.castInto(a, b, this.hitBest, true, skip) === RAY_MISS;
  }

  /** Does the segment a→b hit any solid (static or dynamic) by the same tests as castInto (the padded bounding-box
   *  filter, then segBoxInto / segCylInto)? Visits only the grid cells the segment passes through, widened by
   *  LOS_CELL_PAD, column by column: a hit point lies on the segment inside the solid's (closed) box, so its cell is one
   *  the solid was inserted into and one this walk visits; the pad covers rounding at cell edges. Extra candidates are
   *  harmless (each is still tested exactly), so the answer equals the whole-box query's. */
  private anySolidOnSegment(from: Vec3, to: Vec3, skip?: (s: Solid) => boolean): boolean {
    const fx = from.x;
    const fy = from.y;
    const fz = from.z;
    const dx = to.x - fx;
    const dy = to.y - fy;
    const dz = to.z - fz;
    const PAD = 1e-6; // castInto's broad-phase pad: the same candidate filter
    const q = this.bRay;
    q.min.x = Math.min(fx, to.x) - PAD;
    q.min.y = Math.min(fy, to.y) - PAD;
    q.min.z = Math.min(fz, to.z) - PAD;
    q.max.x = Math.max(fx, to.x) + PAD;
    q.max.y = Math.max(fy, to.y) + PAD;
    q.max.z = Math.max(fz, to.z) + PAD;
    const h = this.hit;
    const st = ++this.stamp;
    // The walk must visit every solid the exact tests can report hit. A box hit and a cylinder cap hit lie inside the
    // solid's box up to rounding (≪ 1 mm). A cylinder SIDE hit is decided by the quadratic's discriminant, which
    // rounding can push to ≥ 0 when the line passes just outside: by at most ≈ 6e-8 · |start − axis| (disc's absolute
    // error ≤ ~16 eps · a · |o|², so dist² − r² ≤ ~3.5e-15 · |o|²). |o| ≤ the segment's span + the solid's size, so the
    // pad grows with the span (1e-7 per m, a ×1.6 margin); LOS_WALK_MAX keeps it under a few mm.
    const P = LOS_CELL_PAD + 1e-7 * (Math.abs(dx) + Math.abs(dz) + 64);
    const x0 = q.min.x - P;
    const x1 = q.max.x + P;
    const flatX = Math.abs(dx) < 1e-12;
    for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) {
      // the segment's z extent over this column's x slab (widened by P), clipped to the segment
      let zlo: number;
      let zhi: number;
      if (flatX) {
        zlo = q.min.z;
        zhi = q.max.z;
      } else {
        let ta = (Math.max(x0, cx * CELL - P) - fx) / dx;
        let tb = (Math.min(x1, (cx + 1) * CELL + P) - fx) / dx;
        if (ta > tb) {
          const tt = ta;
          ta = tb;
          tb = tt;
        }
        if (ta < 0) ta = 0;
        if (tb > 1) tb = 1;
        if (ta > tb) continue;
        const za = fz + dz * ta;
        const zb = fz + dz * tb;
        zlo = Math.min(za, zb);
        zhi = Math.max(za, zb);
      }
      for (let cz = Math.floor((zlo - P) / CELL); cz <= Math.floor((zhi + P) / CELL); cz++) {
        const arr = this.grid.get(this.key(cx, cz));
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) {
          const s = arr[i];
          if (this.marks.get(s) === st) continue;
          this.marks.set(s, st);
          if (skip?.(s) || !solidOverlaps(s, q)) continue;
          if (s.shape === 'cylinder' ? segCylInto(fx, fy, fz, dx, dy, dz, s, h) : segBoxInto(fx, fy, fz, dx, dy, dz, s.box, h)) return true;
        }
      }
    }
    const dyn = this.dynamic;
    for (let i = 0; i < dyn.length; i++) {
      const s = dyn[i];
      if (skip?.(s) || !solidOverlaps(s, q)) continue;
      if (s.shape === 'cylinder' ? segCylInto(fx, fy, fz, dx, dy, dz, s, h) : segBoxInto(fx, fy, fz, dx, dy, dz, s.box, h)) return true;
    }
    return false;
  }

  private raySolid: Solid | null = null;

  /** Push the grid-line crossings of one axis into `ts` (as raycast's terrain march). */
  private crossings(ts: number[], o: number, dd: number, origin: number, maxT: number): void {
    if (Math.abs(dd) < 1e-12) return;
    const cs = this.terrain.data.cellSize;
    const a = (o - origin) / cs;
    const b = (o + dd * maxT - origin) / cs;
    for (let k = Math.ceil(Math.min(a, b)); k <= Math.floor(Math.max(a, b)); k++) {
      const t = (origin + k * cs - o) / dd;
      if (t > 0 && t < maxT) ts.push(t);
    }
  }

  /**
   * The raycast, allocation-free: returns RAY_MISS / RAY_SOLID (hit in `out` + this.raySolid) / RAY_INSIDE (starts under
   * the terrain) / RAY_TERRAIN (t in out.t, the point in out.px, out.ny (y), out.pz).
   */
  /** `terrainOnly`: skip the solids (the caller already knows none is hit; found stays false), terrain march only. */
  private castInto(from: Vec3, to: Vec3, out: SegHit, terrainOnly = false, skip?: (s: Solid) => boolean): number {
    const fx = from.x;
    const fy = from.y;
    const fz = from.z;
    const dx = to.x - fx;
    const dy = to.y - fy;
    const dz = to.z - fz;
    // broad-phase bounds are padded a hair so a zero-width axis-aligned ray exactly on a seam between two coplanar
    // boxes still collects both candidates (boxesOverlap is strict); the exact segment tests below are unchanged
    const PAD = 1e-6;
    const q = this.bRay;
    q.min.x = Math.min(fx, to.x) - PAD;
    q.min.y = Math.min(fy, to.y) - PAD;
    q.min.z = Math.min(fz, to.z) - PAD;
    q.max.x = Math.max(fx, to.x) + PAD;
    q.max.y = Math.max(fy, to.y) + PAD;
    q.max.z = Math.max(fz, to.z) + PAD;
    let found = false;
    const h = this.hit;
    const qr = this.qRay;
    if (!terrainOnly) for (let i = 0, n = this.queryInto(q, qr); i < n; i++) {
      const s = qr[i];
      if (skip?.(s)) continue;
      const ok = s.shape === 'cylinder' ? segCylInto(fx, fy, fz, dx, dy, dz, s, h) : segBoxInto(fx, fy, fz, dx, dy, dz, s.box, h);
      if (ok && (!found || h.t < out.t)) {
        found = true;
        out.t = h.t;
        out.kind = h.kind;
        out.nx = h.nx;
        out.ny = h.ny;
        out.nz = h.nz;
        out.px = h.px;
        out.pz = h.pz;
        this.raySolid = s;
      }
    }
    // terrain: the bilinear heightfield is piecewise-quadratic along a segment, with kinks where the ray crosses
    // cell boundaries. March over those crossings (so a crest on a grid line between two samples cannot be skipped),
    // and inside each piece test the parabola's minimum as well as its end; bisect the earliest sign change.
    const maxT = found ? out.t : 1;
    const hf = this.terrain; // terrain clearance of the segment at t: fy + dy·t − height(fx + dx·t, fz + dz·t)
    let lastT = 0;
    let lastClearance = fy + dy * 0 - hf.height(fx + dx * 0, fz + dz * 0);
    if (lastClearance < 0) return found && out.t === 0 ? RAY_SOLID : RAY_INSIDE;
    const td = this.terrain.data;
    const ts = this.ts;
    ts.length = 0;
    ts.push(0, maxT);
    this.crossings(ts, fx, dx, td.originX, maxT);
    this.crossings(ts, fz, dz, td.originZ, maxT);
    // ascending (numbers: any correct sort gives the same sequence); insertion sort is allocation-free for the usual
    // few dozen crossings, very long rays keep the library sort
    if (ts.length > 96) ts.sort(ascending);
    else
      for (let i = 1; i < ts.length; i++) {
        const v = ts[i];
        let j = i - 1;
        while (j >= 0 && ts[j] > v) {
          ts[j + 1] = ts[j];
          j--;
        }
        ts[j + 1] = v;
      }
    for (let i = 1; i < ts.length; i++) {
      const t0 = ts[i - 1];
      const t1 = ts[i];
      if (t1 - t0 < 1e-12) continue;
      // A skipped tiny interval can leave a gap. Only reuse identical sample times.
      const fa = Object.is(t0, lastT) ? lastClearance : fy + dy * t0 - hf.height(fx + dx * t0, fz + dz * t0);
      const tm = (t0 + t1) / 2;
      const fm = fy + dy * tm - hf.height(fx + dx * tm, fz + dz * tm);
      const fb = fy + dy * t1 - hf.height(fx + dx * t1, fz + dz * t1);
      lastT = t1;
      lastClearance = fb;
      // f(u) on u ∈ [0, 1] through the three samples: fa + B u + A u²
      const A = 2 * fa - 4 * fm + 2 * fb;
      const B = -3 * fa + 4 * fm - fb;
      // candidates 0.5, 1 and the parabola's minimum when inside (0, 1), visited in ascending order
      let uv = 2;
      if (A > 1e-12) {
        const m = -B / (2 * A);
        if (m > 0 && m < 1) uv = m;
      }
      let lo = t0;
      let hit = -1;
      for (let k = 0; k < 3; k++) {
        const u = uv < 0.5 ? (k === 0 ? uv : k === 1 ? 0.5 : 1) : uv < 1 ? (k === 0 ? 0.5 : k === 1 ? uv : 1) : k === 0 ? 0.5 : k === 1 ? 1 : 2;
        if (u > 1) break;
        const t = t0 + (t1 - t0) * u;
        const clearance = Object.is(t, tm) ? fm : Object.is(t, t1) ? fb : fy + dy * t - hf.height(fx + dx * t, fz + dz * t);
        if (clearance < 0) {
          hit = t;
          break;
        }
        lo = t;
      }
      if (hit < 0) continue;
      let hi = hit;
      for (let k = 0; k < 24; k++) {
        const mid = (lo + hi) / 2;
        if (fy + dy * mid - hf.height(fx + dx * mid, fz + dz * mid) < 0) hi = mid;
        else lo = mid;
      }
      if (!found || hi < out.t) {
        out.t = hi;
        out.px = fx + dx * hi;
        out.ny = fy + dy * hi; // the point's y
        out.pz = fz + dz * hi;
        return RAY_TERRAIN;
      }
      break;
    }
    return found ? RAY_SOLID : RAY_MISS;
  }
}

/** m: how far lineOfSight's cell walk widens the segment's footprint (rounding at cell edges; far above float error). */
const LOS_CELL_PAD = 1e-3;
/** m (|Δx| + |Δz|): longer sight lines use the whole-box path (no gameplay line comes near; keeps the walk's pad small). */
const LOS_WALK_MAX = 4096;
/** m: sight lines with an end farther than this from the origin on x or z use the whole-box path too (at 2^20 m a
 *  coordinate's rounding is ~1e-10 m, far below the walk's pad; every level lies within a few km). */
const LOS_WALK_MAX_COORD = 2 ** 20;
const RAY_MISS = 0;
const RAY_SOLID = 1;
const RAY_INSIDE = 2;
const RAY_TERRAIN = 3;
const ascending = (p: number, q: number): number => p - q;

/** Nearest point on a river centreline: distance, interpolated half-width and surface height. */
export function riverSample(r: River, x: number, z: number): { dist: number; halfWidth: number; surfaceY: number; along: number } | null {
  const out = { dist: 0, halfWidth: 0, surfaceY: 0, along: 0 };
  return riverSampleInto(r, x, z, out);
}

/** Can any segment of `r` reach x / z? Its box, wider by its larger end half-width (+ 1 cm): water never lies farther out. Read live on
 *  every call, nothing is kept. Only for a level whose rivers have no squares (`PhysicsWorld.waterGrid`). */
function riverReaches(r: River, x: number, z: number): boolean {
  const p = r.points, w = r.widths;
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i], b = p[i + 1], h = Math.max(w[i], w[i + 1]) / 2 + 0.01;
    if (x >= Math.min(a.x, b.x) - h && x <= Math.max(a.x, b.x) + h && z >= Math.min(a.y, b.y) - h && z <= Math.max(a.y, b.y) + h) return true;
  }
  return false;
}

/** riverSample into `out` (returned), or null: no per-segment result objects. With `segs`: only the segments segs[from] … segs[to - 1]
 *  (`along` is then without meaning). */
export function riverSampleInto<T extends { dist: number; halfWidth: number; surfaceY: number; along: number }>(
  r: River, x: number, z: number, out: T, segs?: readonly number[], from = 0, to = r.points.length - 1,
): T | null {
  // nearest segment tracked in scalars (one result object per call at most; was one per closer segment). The winner is
  // the segment main's loop picks with the engine's Math.hypot and a strict `<` (equidistant segments: the first), but
  // the builtin (a boxed result: ~860 KiB per sim step on the journey, 22 rivers / 450 segments per waterAt) is called
  // only where squared distances cannot decide: Math.hypot is within a few ulps (~1e-15) of the true length, so a
  // squared distance more than 1e-9 relatively larger / smaller orders the hypot values the same way. Near a tie, and
  // outside the normal range (squares near underflow / overflow, NaN), both lengths come from the builtin, as in main;
  // the winner's length is the builtin's.
  let found = false;
  let bDist = 0; // the builtin's length of the best segment, valid when bKnown
  let bKnown = false;
  let bdx = 0;
  let bdz = 0;
  let bD2 = 0;
  let bHalf = 0;
  let bSurf = 0;
  let bAlong = 0;
  let acc = 0;
  for (let k = from; k < to; k++) {
    const i = segs ? segs[k] : k;
    const a = r.points[i];
    const b = r.points[i + 1];
    const ex = b.x - a.x;
    const ez = b.y - a.y;
    const l2 = ex * ex + ez * ez || 1;
    const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.y) * ez) / l2));
    const px = a.x + ex * t;
    const pz = a.y + ez * t;
    const dx = x - px;
    const dz = z - pz;
    const d2 = dx * dx + dz * dz;
    let better: boolean;
    let known = false; // whether `dist` below holds this segment's builtin length
    let dist = 0;
    if (!found) better = true;
    else if (bD2 > 1e-200 && bD2 < 1e300 && d2 > bD2 * (1 + 1e-9)) better = false; // clearly farther
    else if (bD2 > 1e-200 && bD2 < 1e300 && d2 > 1e-200 && d2 < bD2 * (1 - 1e-9)) better = true; // clearly nearer
    else {
      // a near-tie (or out of range): main's own comparison, on the builtin's lengths
      if (!bKnown) {
        bDist = Math.hypot(bdx, bdz);
        bKnown = true;
      }
      dist = Math.hypot(dx, dz);
      known = true;
      better = dist < bDist;
    }
    const length = Math.sqrt(l2);
    if (better) {
      found = true;
      bKnown = known;
      bDist = dist;
      bdx = dx;
      bdz = dz;
      bD2 = d2;
      bHalf = (r.widths[i] + (r.widths[i + 1] - r.widths[i]) * t) / 2;
      bSurf = r.surfaceY[i] + (r.surfaceY[i + 1] - r.surfaceY[i]) * t;
      bAlong = acc + length * t;
    }
    acc += length;
  }
  if (!found) return null;
  out.dist = bKnown ? bDist : Math.hypot(bdx, bdz);
  out.halfWidth = bHalf;
  out.surfaceY = bSurf;
  out.along = bAlong;
  return out;
}
