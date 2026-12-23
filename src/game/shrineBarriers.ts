// Shrines and barriers: which standing places near a resume shrine lie on the FAR SIDE of a wall, a gate, a floor or a
// cliff from it. Owned by the captain. Pure (a level in, records out); the game never runs it: the level tests do.
//
// WHY: a shrine is a resume point. Taken from the wrong side of a barrier, a death puts the player past that barrier. The
// reach rule (`shrineInReach`) is a cheap look along a few lanes and may favour him (a look passes a slot his body does not);
// the level rule here (`shrineBarrierProblems`) keeps shrines away from barriers in the first place, so nothing hangs on it.
//
// THE FAR SIDE is judged by walking, not by sight: a flood of the places a body can stand, run backwards from the shrine.
// Each link is a step, an easy hop up (HOP), any drop, or a slide down a steep bank; THE WHOLE BODY fits all
// along it, 0.7 m wide: upright, or crouched where he keeps to the ground (never through a slot he only sees through). So the top of a
// cliff over the shrine is not its far side (he drops to it), and the foot of one under it is. A place whose walk to the shrine is more
// than DETOUR longer than the straight line, or that has none, is on the far side of whatever stands between. Every gate
// counts as SHUT: the forts' gates, their seals and the barred gates' bars.
import type { Level, Solid } from '../core/contract';
import { CROUCH_HEIGHT, MAX_WALK_SLOPE_DEG } from '../core/contract';
import type { Box3, Vec3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { SHRINE, visionOf } from '../world/shrines';
import { SHRINE_CHEST, resumePointsOf, retiredTo, shrineInReach, shrinesOf, validReturnPose } from './resume';
import { fortGroups } from './runSave';

/** No standing place on the far side of a barrier within this of a shrine (m, horizontal). */
export const BARRIER_CLEAR = 5;
/** The ground looked at around the shrine (m each way), its grid (m), an easy hop up (m) and across (cells),
 *  and how far out a fall may carry him (cells: 2.5 m). */
const FLOOD_R = 14, CELL = 0.25, HOP = 1.25, STRIDE = 4, FALL = 10;
/** The body (the player's), upright and crouched, lifted by one step so a stair's next tread doesn't block it. */
const BODY = { r: 0.35, h: 1.7, low: CROUCH_HEIGHT, step: 0.45 };
/** Half the width looked at on a slide (m): slim, or a sheer bank's own ground would count as in the way. */
const SLIM = 0.015;
/** A far patch smaller than this (m²) is a post's or a boulder's top, not the other side of anything. */
const MIN_PATCH = 1.5;
/** How far above and below the shrine surfaces are looked for (m). */
const BAND = 12;
/** A local way is at most this much longer than the straight line (m). */
const DETOUR = 15;
/** The ground a zone's way to its shrine may use, about the two of them (m). */
const ZONE_ROUND = 10;
/** How far apart the places looked at in a zone are (m). */
const ZONE_FINE = 0.1;
/** How far beside a solid's critical line a place is looked at (m), so the body is free there: the physics' own skin. */
const EDGE = 0.001;

export type BarrierKind = 'gate' | 'wall' | 'floor' | 'cliff';
export interface FarPatch {
  shrineId: number;
  shrine: string;
  kind: BarrierKind;
  /** the solid in the way (its tag), or 'terrain' */
  by: string;
  /** the patch's nearest place to the shrine: feet, its horizontal distance and its height over the shrine */
  at: Vec3;
  dist: number;
  dy: number;
  /** the whole patch's area over the ground looked at (m²) */
  area: number;
  /** by the reach rule with every gate shut: does the shrine still count from any place of the patch? (its first such place) */
  counts: Vec3 | null;
}

/** The barred gates of a level that has them (`Level.barredGates` is not on every branch yet). */
type Barred = { barredGates?: { bar: Box3[] }[] };

/** Every gate of the level as a solid, shut. */
export function shutGates(level: Level): Solid[] {
  const boxes = [...(level.forts ?? []).flatMap((f) => [...(f.gate ? [f.gate] : []), ...(f.seal ?? [])]), ...((level as Barred).barredGates ?? []).flatMap((g) => g.bar)];
  return boxes.map((box, i): Solid => ({ id: 980_000 + i, box, material: 'wood', tag: 'gate', slideTop: true }));
}

/** `slide`: ground too steep to stand on, that a body only slides down: a way to the shrine may pass it, nobody is ever AT it.
 *  `low`: he only fits there crouched. */
interface Place { x: number; y: number; z: number; ix: number; iz: number; slide?: true; low?: true }
type Cells = Map<string, Place[]>;
/** The ground looked at, in plan. */
interface Area { x0: number; x1: number; z0: number; z1: number }

const MIN_NORMAL = Math.cos((MAX_WALK_SLOPE_DEG * Math.PI) / 180);

type Ground = { y: number; solid: Solid | null };
/** The body's box with its feet at `y`, `h` tall. */
const body = (x: number, y: number, z: number, h: number): Box3 => ({ min: { x: x - BODY.r, y: y + BODY.step, z: z - BODY.r }, max: { x: x + BODY.r, y: y + h, z: z + BODY.r } });
const steep = (ph: PhysicsWorld, x: number, z: number, g: Ground): boolean => !g.solid && ph.terrain.normal(x, z).y < MIN_NORMAL;
/** Can he stand there: upright (his full height), only crouched, or not at all (0)? */
const stands = (ph: PhysicsWorld, x: number, z: number, g: Ground): number =>
  g.solid?.slideTop || steep(ph, x, z, g) ? 0 : ph.isFree(body(x, g.y, z, BODY.h)) ? BODY.h : ph.isFree(body(x, g.y, z, BODY.low)) ? BODY.low : 0;

/** The surfaces at (x, z), from the top down, between the heights `y0` and `y1`. */
function surfaces(ph: PhysicsWorld, x: number, z: number, y0: number, y1: number): Ground[] {
  const out: Ground[] = [];
  let from = y1;
  for (let k = 0; k < 12; k++) {
    const g = ph.groundHeight(x, z, from);
    if (!Number.isFinite(g.y) || g.y < y0) break;
    out.push({ y: g.y, solid: g.solid });
    if (!g.solid) break; // the terrain: nothing under it
    from = Math.min(g.y, g.solid.box.min.y) - 0.01;
  }
  return out;
}

/** Every place a body can stand (or slides down) on the grid (its origin at `c`) over `area`, by cell, within BAND of the heights `y0` … `y1`. */
function places(ph: PhysicsWorld, c: Vec3, area: Area, y0: number, y1: number): Cells {
  const out: Cells = new Map();
  for (let ix = Math.ceil((area.x0 - c.x) / CELL); c.x + ix * CELL <= area.x1; ix++)
    for (let iz = Math.ceil((area.z0 - c.z) / CELL); c.z + iz * CELL <= area.z1; iz++) {
      const x = c.x + ix * CELL, z = c.z + iz * CELL, here: Place[] = [];
      for (const g of surfaces(ph, x, z, y0 - BAND, y1 + BAND)) {
        const h = stands(ph, x, z, g);
        if (h) here.push({ x, y: g.y, z, ix, iz, ...(h === BODY.low ? { low: true as const } : {}) });
        else if (steep(ph, x, z, g) && ph.isFree({ min: { x: x - SLIM, y: g.y + BODY.step, z: z - SLIM }, max: { x: x + SLIM, y: g.y + BODY.h, z: z + SLIM } })) here.push({ x, y: g.y, z, ix, iz, slide: true });
      }
      if (here.length) out.set(`${ix},${iz}`, here);
    }
  return out;
}

const chest = (p: Vec3): Vec3 => ({ x: p.x, y: p.y + SHRINE_CHEST, z: p.z });

/** No solid in the box (the ground is judged apart: a bank he slides down is always in his body's way). */
const noSolid = (ph: PhysicsWorld, b: Box3): boolean => ph.querySolids(b).length === 0;

/** May a body go from `a` to `b` (a step, an easy hop up, a drop or a slide) with room for ALL of it the whole way? */
function links(ph: PhysicsWorld, a: Place, b: Place): boolean {
  const slide = !!(a.slide || b.slide), up = b.y - a.y, d = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(1, Math.ceil(d / CELL));
  if (up > (slide ? 0 : HOP)) return false; // (onto a slide, and off it, only downhill)
  const at = (k: number, y: number, h: number): Box3 => body(a.x + ((b.x - a.x) * k) / n, y, a.z + ((b.z - a.z) * k) / n, h);
  const all = (f: (k: number) => boolean): boolean => { for (let k = 0; k <= n; k++) if (!f(k)) return false; return true; };
  // ON THE GROUND: he keeps to it, upright or, the whole way, crouched
  if (!slide && Math.abs(up) <= Math.max(BODY.step, (d * Math.sqrt(1 - MIN_NORMAL * MIN_NORMAL)) / MIN_NORMAL)) {
    const along = (h: number) => all((k) => ph.isFree(at(k, a.y + (up * k) / n, h)));
    if ((!a.low && !b.low && along(BODY.h)) || along(BODY.low)) return true;
  }
  if (a.low || b.low) return false;
  // IN THE AIR, upright: across at the higher end's height, and up or down beside the lower one
  const y = Math.max(a.y, b.y), low = Math.min(a.y, b.y), foot = up > 0 ? 0 : n;
  const column: Box3 = { min: at(foot, low, BODY.h).min, max: at(foot, y, BODY.h).max };
  if (!slide) return ph.isFree(column) && all((k) => ph.isFree(at(k, y, BODY.h)));
  const eye = y + SHRINE_CHEST;
  return noSolid(ph, column) && all((k) => noSolid(ph, at(k, y, BODY.h))) && ph.lineOfSight({ x: a.x, y: eye, z: a.z }, { x: b.x, y: eye, z: b.z }) && ph.lineOfSight({ x: b.x, y: eye, z: b.z }, { x: b.x, y: b.y + 0.6, z: b.z });
}

/** The places within `reach` cells of `p` and farther than `beyond`. */
function around(cells: Cells, p: Place, reach: number, beyond = 0): Place[] {
  const out: Place[] = [];
  for (let dx = -reach; dx <= reach; dx++) for (let dz = -reach; dz <= reach; dz++) if (dx * dx + dz * dz > beyond * beyond && dx * dx + dz * dz <= reach * reach) out.push(...(cells.get(`${p.ix + dx},${p.iz + dz}`) ?? []));
  return out;
}

/** The flood, backwards from the shrine at `c` (the grid's origin), shortest walks first: every place with a LOCAL way to it, no
 *  more than DETOUR longer than the straight line, is `home`. (A longer way round, up the last staircase say, is a stretch he would
 *  skip.) `walk`: the walked distance (m, in plan) of every place with any way at all, the home ones, the slides and those too far. */
function homeSide(ph: PhysicsWorld, cells: Cells, c: Vec3): { home: Set<Place>; walk: Map<Place, number> } {
  const walk = new Map<Place, number>(), done = new Set<Place>(), home = new Set<Place>();
  const straight = (p: Place) => Math.hypot(p.x - c.x, p.z - c.z);
  // (where is there anything to fall from? the highest place by blocks of FALL cells, so level ground never looks for one)
  const tops = new Map<string, number>(), block = (i: number) => Math.floor(i / FALL);
  for (const p of [...cells.values()].flat()) { const k = `${block(p.ix)},${block(p.iz)}`; tops.set(k, Math.max(tops.get(k) ?? -Infinity, p.y)); }
  const overhead = (p: Place): boolean => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if ((tops.get(`${block(p.ix) + i},${block(p.iz) + j}`) ?? -Infinity) > p.y + HOP) return true;
    return false;
  };
  // (by whole cells of walk: no link is shorter than one cell, so a bucket's places are final when it is opened)
  const buckets: Place[][] = [];
  const reach = (p: Place, d: number) => {
    if (d >= (walk.get(p) ?? Infinity) - 1e-9) return;
    walk.set(p, d);
    (buckets[Math.floor(d / CELL + 1e-6)] ??= []).push(p);
  };
  for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) for (const p of cells.get(`${dx},${dz}`) ?? []) if (!p.slide && Math.abs(p.y - c.y) < 0.6) reach(p, straight(p));
  for (let k = 0; k < buckets.length; k++)
    for (const b of buckets[k] ?? []) {
      if (done.has(b)) continue;
      done.add(b);
      const d = walk.get(b)!;
      if (!b.slide && d <= straight(b) + DETOUR) home.add(b);
      const from = around(cells, b, STRIDE);
      if (overhead(b)) from.push(...around(cells, b, FALL, STRIDE).filter((a) => a.y > b.y + HOP)); // (a fall carries him farther out)
      for (const a of from) {
        const to = d + CELL * Math.hypot(a.ix - b.ix, a.iz - b.iz);
        if (!done.has(a) && to < (walk.get(a) ?? Infinity) - 1e-9 && links(ph, a, b)) reach(a, to);
      }
    }
  return { home, walk };
}

/** The WHOLE connected patches off the home side that hold one of `seeds` (two neighbours at about one height are connected).
 *  Measured whole, before anything is cut to a radius or a box: a sliver inside one can be the edge of a court beyond it. */
function wholePatches(cells: Cells, home: Set<Place>, seeds: Place[]): Place[][] {
  const taken = new Set<Place>(), out: Place[][] = [];
  for (const p0 of seeds) {
    if (p0.slide || home.has(p0) || taken.has(p0)) continue;
    taken.add(p0);
    const patch = [p0];
    for (let i = 0; i < patch.length; i++) for (const q of around(cells, patch[i], 1)) if (!q.slide && !home.has(q) && !taken.has(q) && Math.abs(q.y - patch[i].y) < 0.6) { taken.add(q); patch.push(q); }
    if (patch.length * CELL * CELL >= MIN_PATCH) out.push(patch);
  }
  return out;
}

/** The standing place about the patch where `measure` is least, looked for between the grid's cells too (FINE m). */
function nearest(ph: PhysicsWorld, patch: Place[], measure: (p: Vec3) => number): { at: Vec3; d: number } {
  let best: { at: Vec3; d: number } = { at: patch[0], d: measure(patch[0]) };
  for (const p of patch) if (measure(p) < best.d) best = { at: p, d: measure(p) };
  const from = best.d;
  for (const p of patch) {
    if (measure(p) > from + 2 * CELL) continue;
    for (let i = -FINE_N; i <= FINE_N; i++)
      for (let j = -FINE_N; j <= FINE_N; j++) {
        const x = p.x + i * FINE, z = p.z + j * FINE, g = ph.groundHeight(x, z, p.y + BODY.step), q = { x, y: g.y, z };
        if (Math.abs(g.y - p.y) <= BODY.step && measure(q) < best.d && stands(ph, x, z, g)) best = { at: q, d: measure(q) };
      }
  }
  return { at: { x: best.at.x, y: best.at.y, z: best.at.z }, d: best.d };
}
/** The search between the grid's cells (m); it stays within a cell, so it never crosses a wall (a body's width parts them). */
const FINE = 0.05, FINE_N = Math.round(CELL / FINE);

/** What stands between a far place and the shrine. */
function barrier(ph: PhysicsWorld, p: Vec3, c: Vec3): { kind: BarrierKind; by: string } {
  const hit = ph.raycast(chest(p), chest(c));
  // (in plain sight: then what stops his body on the straight way, a slot's or a doorway's edge?)
  const narrow = (): Solid | undefined => {
    const n = Math.max(1, Math.ceil(Math.hypot(c.x - p.x, c.z - p.z) / 0.05));
    for (let k = 0; k <= n; k++) {
      const box = body(p.x + ((c.x - p.x) * k) / n, p.y + ((c.y - p.y) * k) / n, p.z + ((c.z - p.z) * k) / n, BODY.h), s = ph.querySolids(box)[0];
      if (s) return s;
    }
    return undefined;
  };
  const s = hit ? hit.solid : narrow();
  if (!s) return { kind: 'cliff', by: 'terrain' }; // the ground itself, or in plain sight with no way up or across
  const by = s.tag ?? `solid ${s.id}`;
  if (s.tag === 'gate') return { kind: 'gate', by };
  // (a slab one of them stands on, with the other under it)
  const over = Math.max(p.y, c.y), under = Math.min(p.y, c.y);
  if (over - under >= 1.5 && s.box.max.y <= over + 0.1 && s.box.min.y >= under + 1) return { kind: 'floor', by };
  return { kind: 'wall', by };
}

const shut = (level: Level): PhysicsWorld => {
  const ph = new PhysicsWorld(level);
  ph.setDynamicSolids(shutGates(level));
  return ph;
};

/** The far-side patches that come within `radius` (m, horizontal) of each resume shrine, gates shut. */
export function farPatches(level: Level, radius = BARRIER_CLEAR): FarPatch[] {
  const ph = shut(level);
  return shrinesOf(level).flatMap((s) => {
    const c = s.pos, cells = places(ph, c, { x0: c.x - FLOOD_R, x1: c.x + FLOOD_R, z0: c.z - FLOOD_R, z1: c.z + FLOOD_R }, c.y, c.y);
    const { home } = homeSide(ph, cells, c), d = (p: Vec3) => Math.hypot(p.x - c.x, p.z - c.z);
    const out: FarPatch[] = [];
    for (const patch of wholePatches(cells, home, [...cells.values()].flat().filter((p) => d(p) <= radius + 2 * CELL))) {
      const near = nearest(ph, patch, d);
      if (near.d > radius) continue;
      const counts = [near.at, ...patch].find((p) => shrineInReach(p, s, ph));
      out.push({ shrineId: s.id, shrine: s.name ?? `shrine ${s.id}`, ...barrier(ph, near.at, c), at: near.at, dist: near.d, dy: near.at.y - c.y, area: patch.length * CELL * CELL, counts: counts ? { x: counts.x, y: counts.y, z: counts.z } : null });
    }
    return out.sort((a, b) => a.dist - b.dist);
  });
}

/** One far patch as the level rule reports it. */
export const farPatchProblem = (p: FarPatch): string =>
  `shrine ${p.shrineId} '${p.shrine}': the far side of a ${p.kind} (${p.by}) is ${p.dist.toFixed(1)} m away at (${p.at.x.toFixed(1)}, ${p.at.y.toFixed(1)}, ${p.at.z.toFixed(1)}), ${p.dy >= 0 ? '+' : ''}${p.dy.toFixed(1)} m (≥ ${BARRIER_CLEAR})`;

/** Where to look for standing places in a zone, in plan: every ZONE_FINE and on its very edges, and, so that no place between those
 *  is missed however narrow, at the CRITICAL COORDINATES of the solids near it. The room the body's centre has among boxes is
 *  bounded by their faces moved out by its half-width, by their own edges (standing on top) and by the zone's edges, so each
 *  separate room has a corner where two of those cross, and its sides run along them. Looked at are both: the crossings of each solid's
 *  lines with those of the solids that can bound one room with it (their moved-out faces touch), and each line every ZONE_FINE
 *  along its solid, so that the places of a narrow room chain to each other. (By neighbourhood, not every line with every other:
 *  the count grows with the solids in the zone, not with their square.)
 *  UNPROVED still: a room under EDGE wide; one bounded by a cylinder's curve (its box's lines are used), by the ground's own slope or steps
 *  (terrain has no lines), or by the edges of kerbs lower than a step, seen from the ground between them. Those are found only
 *  where a regular place, or another solid's line, falls into them. */
function zonePlan(ph: PhysicsWorld, z: Box3): { x: number; z: number }[] {
  const steps = (a: number, b: number): number[] => { const n = Math.max(1, Math.ceil((b - a) / ZONE_FINE)); return Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n); };
  const xs = steps(z.min.x, z.max.x), zs = steps(z.min.z, z.max.z), out: { x: number; z: number }[] = [], seen = new Set<string>();
  const look = (x: number, zz: number) => {
    const k = `${Math.round(x * 1e4)},${Math.round(zz * 1e4)}`;
    if (!seen.has(k)) { seen.add(k); out.push({ x, z: zz }); }
  };
  for (const x of xs) for (const zz of zs) look(x, zz);
  const lines = (a: number, b: number, lo: number, hi: number): number[] => [a - BODY.r - EDGE, a + EDGE, b - EDGE, b + BODY.r + EDGE].filter((v) => v >= lo && v <= hi);
  // the solids within `by` of the box in plan, at the heights a body in the zone can have (never beyond the zone's own neighbourhood)
  const near = (b: Box3, by: number): Solid[] => ph.querySolids({
    min: { x: Math.max(b.min.x - by, z.min.x - BODY.r - EDGE), y: z.min.y - EDGE, z: Math.max(b.min.z - by, z.min.z - BODY.r - EDGE) },
    max: { x: Math.min(b.max.x + by, z.max.x + BODY.r + EDGE), y: z.max.y + BODY.h, z: Math.min(b.max.z + by, z.max.z + BODY.r + EDGE) },
  });
  const along = BODY.r + 2 * ZONE_FINE;
  for (const { box: b } of near(z, BODY.r + EDGE)) {
    const lx = lines(b.min.x, b.max.x, z.min.x, z.max.x), lz = lines(b.min.z, b.max.z, z.min.z, z.max.z);
    if (lx.length) for (const zz of zs) if (zz >= b.min.z - along && zz <= b.max.z + along) for (const x of lx) look(x, zz);
    if (lz.length) for (const x of xs) if (x >= b.min.x - along && x <= b.max.x + along) for (const zz of lz) look(x, zz);
    // (each pair is met from both its solids, so one's x with the other's z is enough)
    if (lx.length) for (const { box: q } of near(b, 2 * (BODY.r + EDGE))) for (const zz of lines(q.min.z, q.max.z, z.min.z, z.max.z)) for (const x of lx) look(x, zz);
  }
  return out;
}

/** The walk (m) from each of the zone's places to the shrine, where it has one: straight onto a place of the flood (`walk`,
 *  `homeSide`'s), the shortest such way, or by way of other places of the zone, followed shortest first; every link adds its own
 *  length. `enough`: is that walk short enough for that place? (If all are by their first links, the chains are not looked at.) */
function zoneWalks(ph: PhysicsWorld, cells: Cells, walk: ReadonlyMap<Place, number>, all: Place[], enough: (p: Place, d: number) => boolean): Map<Place, number> {
  const total = new Map<Place, number>(), apart = (p: Place, q: Place) => Math.hypot(p.x - q.x, p.z - q.z);
  // (by ZONE_FINE of walk; a link can be shorter than that, so a place may be opened again within its bucket, never in an earlier one)
  const buckets: Place[][] = [], bucket = (d: number) => Math.floor(d / ZONE_FINE);
  const reach = (p: Place, d: number) => { total.set(p, d); (buckets[bucket(d)] ??= []).push(p); };
  for (const p of all) {
    const onto: { q: Place; d: number }[] = [];
    for (const q of [...(cells.get(`${p.ix},${p.iz}`) ?? []), ...around(cells, p, STRIDE)]) { const w = walk.get(q); if (w !== undefined && !q.slide) onto.push({ q, d: w + apart(p, q) }); }
    const first = onto.sort((a, b) => a.d - b.d).find(({ q }) => links(ph, p, q));
    if (first) reach(p, first.d);
  }
  if (all.every((p) => enough(p, total.get(p) ?? Infinity))) return total;
  const side = 2 * ZONE_FINE, blocks = new Map<string, Place[]>(), block = (v: number) => Math.floor(v / side);
  for (const p of all) { const k = `${block(p.x)},${block(p.z)}`, b = blocks.get(k); if (b) b.push(p); else blocks.set(k, [p]); }
  for (let k = 0; k < buckets.length; k++)
    for (const q of buckets[k] ?? []) {
      const d = total.get(q)!;
      if (bucket(d) !== k) continue; // (a shorter way was found since: done already)
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++)
          for (const p of blocks.get(`${block(q.x) + i},${block(q.z) + j}`) ?? []) {
            const l = apart(p, q);
            if (l <= side + 1e-9 && d + l < (total.get(p) ?? Infinity) - 1e-9 && links(ph, p, q)) reach(p, d + l);
          }
    }
  return total;
}

/** THE ZONES' RULE: a zone arms its shrine with no line of sight, so EVERY place in it a body can stand at, however small, has a
 *  local way to the shrine (gates shut; at most DETOUR longer than the straight line, the last steps inside the zone counted), and
 *  it holds at least one. (What "every" leaves out: `zonePlan`.) */
export function shrineZoneProblems(level: Level): string[] {
  const ph = shut(level), out: string[] = [];
  for (const s of shrinesOf(level))
    for (const [k, z] of (s.activateZones ?? []).entries()) {
      const c = s.pos, name = `shrine ${s.id} '${s.name ?? ''}': activation zone ${k}`;
      const area = { x0: Math.min(c.x, z.min.x) - ZONE_ROUND, x1: Math.max(c.x, z.max.x) + ZONE_ROUND, z0: Math.min(c.z, z.min.z) - ZONE_ROUND, z1: Math.max(c.z, z.max.z) + ZONE_ROUND };
      const cells = places(ph, c, area, Math.min(c.y, z.min.y), Math.max(c.y, z.max.y)), { walk } = homeSide(ph, cells, c);
      // every place in the zone, whether or not the grid has one there
      const all: Place[] = [];
      for (const { x, z: zz } of zonePlan(ph, z))
        for (const g of surfaces(ph, x, zz, z.min.y, z.max.y)) {
          const h = stands(ph, x, zz, g);
          if (h) all.push({ x, y: g.y, z: zz, ix: Math.round((x - c.x) / CELL), iz: Math.round((zz - c.z) / CELL), ...(h === BODY.low ? { low: true as const } : {}) });
        }
      if (!all.length) out.push(`${name} holds no place to stand`);
      const straight = (p: Vec3) => Math.hypot(p.x - c.x, p.z - c.z), enough = (p: Vec3, d: number) => d <= straight(p) + DETOUR;
      const total = zoneWalks(ph, cells, walk, all, enough);
      // (each kind by its place nearest to the shrine)
      const nearestOf = (ps: Place[]) => ps.reduce((a, b) => (straight(b) < straight(a) ? b : a));
      const where = (p: Vec3, n: number) => `at (${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}): ${n} of its ${all.length} places, ${ZONE_FINE} m apart and along the solids' edges`;
      const none = all.filter((p) => !total.has(p)), long = all.filter((p) => total.has(p) && !enough(p, total.get(p)!));
      if (none.length) {
        const p = nearestOf(none), b = barrier(ph, p, c);
        out.push(`${name} arms it from the far side of a ${b.kind} (${b.by}), ${where(p, none.length)}`);
      }
      if (long.length) {
        const p = nearestOf(long), d = total.get(p)!;
        out.push(`${name} arms it from where the way to it is too long (${d.toFixed(1)} m, ${(d - straight(p)).toFixed(1)} m more than the straight line; at most ${DETOUR}), ${where(p, long.length)}`);
      }
    }
  return out;
}

/** THE LEVEL RULE: no resume shrine within BARRIER_CLEAR m of the far side of a barrier, and no activation zone reaching to
 *  the far side of one (every gate shut). */
export function shrineBarrierProblems(level: Level): string[] {
  return [...farPatches(level).map(farPatchProblem), ...shrineZoneProblems(level)];
}

/** m clear of a gate leaf's sweep: a body's radius and a hand. */
const LEAF_CLEAR = 0.6;
/** m: nobody with a clear line this near an exit; this near when he sees farther than FAR_SIGHT (the Mechanics Lead's). */
const EXIT_QUIET = 24;
const EXIT_QUIET_FAR = 36;
const FAR_SIGHT = 16;

/** THE EXITS' RULE (Checkpoint.bossExit): each belongs to a fort whose boss is a mini-boss, one per fort; it lies inside that
 *  boss's own arena or past it, never in another's nor beyond a later one (its boss may still live), and is listed where it comes
 *  on the route (of points reached in one step the last on the route counts); a body can stand on it, out of every door's swing; and nobody but the
 *  beaten boss's own men, who are gone when he comes back, is near enough with a clear line, nor any ambush. (No barrier rule:
 *  an exit is never reached by coming near.) A retired id is gone from the level, and its line ends at a resume point or at the
 *  start. */
export function bossExitProblems(level: Level): string[] {
  const out: string[] = [], ph = new PhysicsWorld(level), seen = new Set<number>(); // (the doors and seals open: more is seen)
  const inside = (p: Vec3, b: Box3) => p.x >= b.min.x && p.x <= b.max.x && p.z >= b.min.z && p.z <= b.max.z;
  for (const c of level.checkpoints) {
    if (c.bossExit === undefined) continue;
    const at = `exit ${c.id} '${c.name ?? ''}'`, f = level.forts.find((q) => q.id === c.bossExit), { x, z } = c.pos;
    const boss = f && level.spawns.enemies.find((e) => e.id === f.bossSpawnId);
    if (c.shrine) out.push(`${at}: it is a shrine too`);
    if (!f) { out.push(`${at}: no fort ${c.bossExit}`); continue; }
    if (f.bossSpawnId >= 0 && (!boss || (boss.boss ?? 'shogun') === 'shogun')) out.push(`${at}: fort ${f.id} has no mini-boss`);
    if (seen.has(f.id)) out.push(`${at}: fort ${f.id} has another exit`);
    seen.add(f.id);
    const p = validReturnPose(ph, c.pos);
    if (!p) { out.push(`${at}: no valid resume pose there`); continue; }
    if (!inside(p, f.courtyard) && z <= f.courtyard.max.z) out.push(`${at}: neither in fort ${f.id}'s arena nor past it`);
    for (const g of level.forts) {
      if (g.id !== f.id && inside(p, g.courtyard)) out.push(`${at}: in fort ${g.id}'s arena`);
      if (g.courtyard.max.z > f.courtyard.max.z && p.z > g.courtyard.max.z) out.push(`${at}: beyond fort ${g.id}'s arena, whose boss may still live`);
      for (const l of g.gateLeaves ?? []) if (Math.abs(p.y - l.hinge.y) < l.height + 2 && Math.hypot(x - l.hinge.x, z - l.hinge.z) < l.width + LEAF_CLEAR) out.push(`${at}: in the swing of fort ${g.id}'s door`);
    }
    const route = resumePointsOf(level), n = route.indexOf(c);
    const wrong = route.find((q, k) => (q.pos.z < f.courtyard.min.z && k > n) || (q.pos.z > Math.max(f.courtyard.max.z, p.z) && k < n));
    if (wrong) out.push(`${at}: listed on the wrong side of resume point ${wrong.id}`);
    const gone = fortGroups(level).find((g) => g.fortId === f.id)!.ids;
    const chest = { x: p.x, y: p.y + SHRINE.chest, z: p.z };
    for (const e of level.spawns.enemies) {
      if (gone.has(e.id)) continue;
      if (e.ambush) {
        if (Math.hypot(e.ambush.at.x - x, e.ambush.at.z - z) < e.ambush.radius + SHRINE.ambushPlus) out.push(`${at}: in the trigger of ambusher ${e.id}`);
        continue;
      }
      const quiet = visionOf(e) > FAR_SIGHT ? EXIT_QUIET_FAR : EXIT_QUIET;
      const near = [e.pos, ...(e.patrol ?? [])].find((q) => Math.hypot(q.x - x, q.z - z) < quiet && ph.lineOfSight({ x: q.x, y: q.y + SHRINE.eye, z: q.z }, chest));
      if (near) out.push(`${at}: enemy ${e.id} has a clear line from ${Math.hypot(near.x - x, near.z - z).toFixed(1)} m (none within ${quiet})`);
    }
  }
  for (const r of level.retiredShrines ?? []) {
    if (level.checkpoints.some((c) => c.id === r.id)) out.push(`retired resume point ${r.id} is still in the level`);
    if (retiredTo(level, r.id) === undefined) out.push(`retired resume point ${r.id}: its line ends at no resume point`);
  }
  return out;
}

/** Where a resume point stood on an earlier map (mapShrines.test.ts records them). */
export interface FormerPoint { id: number; pos: Vec3 }

/** THE TABLE'S RULE (Level.retiredShrines): every resume point an earlier map had is still there or has an entry; the entry
 *  leads to one in the same compartment, or, only where none remains in it, to an earlier one. The valley runs north, so a
 *  compartment is judged by z against each arena and each barred gate that stands across it; a gate that stands along the
 *  valley (its bar thinner in x) is not judged. */
export function retiredShrineProblems(level: Level, former: readonly FormerPoint[]): string[] {
  const out: string[] = [], points = resumePointsOf(level);
  const lines = [
    ...level.forts.map((f) => ({ z: (f.courtyard.min.z + f.courtyard.max.z) / 2, by: `fort ${f.id}'s arena` })),
    ...(level.barredGates ?? []).flatMap((g) => g.bar.filter((b) => b.max.z - b.min.z <= b.max.x - b.min.x).map((b) => ({ z: (b.min.z + b.max.z) / 2, by: `barred gate ${g.id}` }))),
  ];
  const between = (a: Vec3, b: Vec3) => lines.find((l) => a.z < l.z !== b.z < l.z)?.by;
  for (const w of former) {
    if (points.some((c) => c.id === w.id)) continue;
    if (!(level.retiredShrines ?? []).some((r) => r.id === w.id)) { out.push(`resume point ${w.id} is gone without an entry in retiredShrines`); continue; }
    const to = points.find((c) => c.id === retiredTo(level, w.id));
    const his = level.forts.find((f) => f.id === to?.bossExit);
    if (his && w.pos.z <= his.courtyard.max.z) out.push(`retired resume point ${w.id} leads to exit ${to!.id}, which a run saved there need not have earned`);
    const same = points.filter((c) => !between(w.pos, c.pos));
    const by = to && between(w.pos, to.pos);
    if (same.length && (!to || by)) out.push(`retired resume point ${w.id} leads ${to ? `to ${to.id}, across ${by}` : "to the run's start"}, though ${same.map((c) => c.id).join(', ')} stands in its own compartment`);
    else if (to && by && to.pos.z > w.pos.z) out.push(`retired resume point ${w.id} leads ahead to ${to.id}, across ${by}`);
    else if (!to && points.some((c) => c.pos.z < w.pos.z)) out.push(`retired resume point ${w.id} leads to the run's start, though earlier points remain`);
  }
  return out;
}
