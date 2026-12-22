// DENSE GROWTH: how deep a body stands in growth thick enough to slow and hide it (the Lead's ruling, 2026-12-22). ONE function
// answers for everyone: the player's motor, the walkers and perception. Three sources only, each on its own; where they overlap the
// greatest depth counts, never the sum:
//   1. a hunt flagged `denseOffTrail`: everything inside its bounds that is off its trails, clearings and glades. "Off a trail" is
//      the hunt's own exact test (HuntGround.onTrail: farther than `trailHalf` from every segment of every named path);
//   2. a `Level.growths` entry: the same ground with nobody hunting in it, read by the same code (it has no glades);
//   3. elsewhere, a 'thicket' zone flagged `dense`.
// Prepared once per level; a call allocates nothing.
import type { Growth, Hunt, Level, SimContext, Zone } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';

/** m: the depth at which the growth's limits are whole (they blend in linearly from its edge). */
export const DENSE_FULL_DEPTH = 2.5;
/** m: depths are exact up to here and never reported deeper. */
export const DENSE_MAX_DEPTH = 4;
/** m above the terrain: a hunt's growth has no top of its own in the level. Above anything the player can do (6.4 m). */
export const HUNT_GROWTH_TOP = 8;
/** m: "on a trail" where the hunt gives no `trailHalf` (contract: Hunt.trailHalf). */
const TRAIL_HALF = 2.5;
const CELL = 4;
const KEY = 4096;
const EPS = 1e-9;

// (read structurally until the contract's two optional flags land)
const isDenseHunt = (h: Hunt): boolean => (h as { denseOffTrail?: boolean }).denseOffTrail === true;
const isDenseZone = (z: Zone): boolean => z.kind === 'thicket' && (z as { dense?: boolean }).dense === true;

/** A hunt's or a growth's clear ground: ax, az, bx, bz per trail segment, bucketed by every cell from which its edge is within reach. */
interface Ground {
  bounds: readonly { x: number; z: number }[];
  half: number;
  segs: Float64Array;
  cells: Map<number, Int32Array>;
  disks: readonly { pos: Vec3; radius: number }[];
}
interface Prepared {
  hunts: readonly Hunt[] | undefined;
  nh: number;
  growths: readonly Growth[] | undefined;
  ng: number;
  zones: readonly Zone[];
  nz: number;
  grounds: Ground[];
  boxes: Zone[];
}
const prepared = new WeakMap<Level, Prepared>();

function segDist(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const ex = bx - ax;
  const ez = bz - az;
  const len2 = ex * ex + ez * ez;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / len2)) : 0;
  return Math.hypot(ax + t * ex - x, az + t * ez - z);
}

function groundOf(level: Level, h: Growth, glades: Hunt['glades'] = []): Ground {
  const half = h.trailHalf ?? TRAIL_HALF;
  const segs: number[] = [];
  for (const id of h.trails) {
    const p = (level.paths ?? []).find((q) => q.id === id);
    if (p) for (let k = 1; k < p.points.length; k++) segs.push(p.points[k - 1].x, p.points[k - 1].z, p.points[k].x, p.points[k].z);
  }
  const lists = new Map<number, number[]>();
  const pad = half + DENSE_MAX_DEPTH;
  for (let i = 0; i < segs.length; i += 4) {
    const x0 = Math.floor((Math.min(segs[i], segs[i + 2]) - pad) / CELL);
    const x1 = Math.floor((Math.max(segs[i], segs[i + 2]) + pad) / CELL);
    const z0 = Math.floor((Math.min(segs[i + 1], segs[i + 3]) - pad) / CELL);
    const z1 = Math.floor((Math.max(segs[i + 1], segs[i + 3]) + pad) / CELL);
    for (let ix = x0; ix <= x1; ix++)
      for (let iz = z0; iz <= z1; iz++) {
        const l = lists.get(ix * KEY + iz);
        if (l) l.push(i);
        else lists.set(ix * KEY + iz, [i]);
      }
  }
  const cells = new Map<number, Int32Array>();
  for (const [k, l] of lists) cells.set(k, Int32Array.from(l));
  return { bounds: h.bounds, half, segs: Float64Array.from(segs), cells, disks: [...(h.clearings ?? []), ...glades] };
}

function prepare(level: Level): Prepared {
  const p = prepared.get(level);
  if (p && p.hunts === level.hunts && p.nh === (level.hunts?.length ?? 0) && p.growths === level.growths && p.ng === (level.growths?.length ?? 0) && p.zones === level.zones && p.nz === level.zones.length) return p;
  const q: Prepared = {
    hunts: level.hunts,
    nh: level.hunts?.length ?? 0,
    growths: level.growths,
    ng: level.growths?.length ?? 0,
    zones: level.zones,
    nz: level.zones.length,
    grounds: [...(level.hunts ?? []).filter(isDenseHunt).map((h) => groundOf(level, h, h.glades)), ...(level.growths ?? []).map((g) => groundOf(level, g))],
    boxes: level.zones.filter(isDenseZone),
  };
  prepared.set(level, q);
  return q;
}

/** Depth off the hunt's clear ground, measured in from its bounds too, so nothing jumps at either edge. 0: clear, or outside. */
function huntDepth(g: Ground, x: number, z: number): number {
  let d = DENSE_MAX_DEPTH;
  let inside = false;
  const b = g.bounds;
  for (let i = 0, j = b.length - 1; i < b.length; j = i++) {
    const p = b[i];
    const q = b[j];
    if (p.z > z !== q.z > z && x < ((q.x - p.x) * (z - p.z)) / (q.z - p.z) + p.x) inside = !inside;
    d = Math.min(d, segDist(x, z, p.x, p.z, q.x, q.z));
  }
  if (!inside) return 0;
  for (const c of g.disks) d = Math.min(d, Math.hypot(x - c.pos.x, z - c.pos.z) - c.radius);
  const l = g.cells.get(Math.floor(x / CELL) * KEY + Math.floor(z / CELL));
  if (l) for (let k = 0; k < l.length; k++) d = Math.min(d, segDist(x, z, g.segs[l[k]], g.segs[l[k] + 1], g.segs[l[k] + 2], g.segs[l[k] + 3]) - g.half);
  return d > EPS ? d : 0;
}

/** How deep (m) a body with its FEET at `pos` (Actor.pos) stands in dense growth: 0 when clear, at most DENSE_MAX_DEPTH. A level
 *  with none answers after one map lookup. */
export function denseDepth(ctx: Pick<SimContext, 'level' | 'physics'>, pos: Vec3): number {
  const p = prepare(ctx.level);
  let d = 0;
  for (let i = 0; i < p.grounds.length; i++) {
    const g = huntDepth(p.grounds[i], pos.x, pos.z);
    if (g > d) d = g;
  }
  if (d > 0 && pos.y >= ctx.physics.terrainHeight(pos.x, pos.z) + HUNT_GROWTH_TOP) d = 0;
  for (let i = 0; i < p.boxes.length; i++) {
    const b = p.boxes[i].box;
    if (pos.y >= b.max.y || pos.y < b.min.y) continue;
    d = Math.max(d, Math.min(DENSE_MAX_DEPTH, pos.x - b.min.x, b.max.x - pos.x, pos.z - b.min.z, b.max.z - pos.z));
  }
  return d;
}

/** m: how far a point lies inside a source's growth (at most DENSE_MAX_DEPTH) or, negative, outside it: never farther from its
 *  nearest growth than this says. (huntDepth, kept signed.) */
function clearance(g: Ground, x: number, z: number): number {
  let d = DENSE_MAX_DEPTH;
  let inside = false;
  const b = g.bounds;
  for (let i = 0, j = b.length - 1; i < b.length; j = i++) {
    const p = b[i];
    const q = b[j];
    if (p.z > z !== q.z > z && x < ((q.x - p.x) * (z - p.z)) / (q.z - p.z) + p.x) inside = !inside;
    d = Math.min(d, segDist(x, z, p.x, p.z, q.x, q.z));
  }
  if (!inside) d = -d;
  for (const c of g.disks) d = Math.min(d, Math.hypot(x - c.pos.x, z - c.pos.z) - c.radius);
  const l = g.cells.get(Math.floor(x / CELL) * KEY + Math.floor(z / CELL));
  if (l) for (let k = 0; k < l.length; k++) d = Math.min(d, segDist(x, z, g.segs[l[k]], g.segs[l[k] + 1], g.segs[l[k] + 2], g.segs[l[k] + 3]) - g.half);
  return d;
}

/** Does the square of half-width `h` round (x, z) reach into this source's growth, feet at `y`? Not by test points: a square is
 *  given up only when its centre is farther from the growth than its own corners, else it is quartered (to 1 cm). */
function touches(physics: SimContext['physics'], g: Ground, x: number, z: number, h: number, y: number): boolean {
  const d = clearance(g, x, z);
  if (d > EPS && y < physics.terrainHeight(x, z) + HUNT_GROWTH_TOP) return true;
  if (d <= -h * Math.SQRT2 || h < 0.005) return false;
  const q = h / 2;
  return touches(physics, g, x - q, z - q, q, y) || touches(physics, g, x + q, z - q, q, y) || touches(physics, g, x - q, z + q, q, y) || touches(physics, g, x + q, z + q, q, y);
}

/** Does any part of a body at `b` reach into dense growth? (denseDepth goes by his feet: a body standing just outside it still
 *  overlaps it, and is no better hidden there than one inside.) False on a level with none, after one map lookup. */
export function denseTouched(physics: SimContext['physics'], b: Box3): boolean {
  const p = prepare(physics.level);
  for (let i = 0; i < p.boxes.length; i++) {
    const z = p.boxes[i].box;
    if (b.min.x < z.max.x && b.max.x > z.min.x && b.min.y < z.max.y && b.max.y > z.min.y && b.min.z < z.max.z && b.max.z > z.min.z) return true;
  }
  const h = (b.max.x - b.min.x) / 2; // (a body's footprint is square)
  for (let i = 0; i < p.grounds.length; i++) if (touches(physics, p.grounds[i], (b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2, h, b.min.y)) return true;
  return false;
}

/** 0 … 1: how much of the growth's limits a body at this depth has taken on. */
export const denseShare = (depth: number): number => Math.min(1, depth / DENSE_FULL_DEPTH);

/** A gait's speed at this depth: `speed` in the open, easing to `limit` (MOVE.dense.walk / .run …) at DENSE_FULL_DEPTH. Never
 *  faster than `speed`. */
export const denseSpeed = (speed: number, limit: number, depth: number): number => speed + (Math.min(speed, limit) - speed) * denseShare(depth);
