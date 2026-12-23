// DEEP WATER, for every enemy on foot: is a place too deep to stand in, and where is the nearest dry one? No state and no class in here: how wide
// and tall he is, where he may stand and when he asks again are the asker's own business.
import { MAX_WALK_SLOPE_DEG, type Solid, type Zone } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { isUnstandableTop } from './kinematics';
import { ENEMY_WADE_DEPTH, MOVE } from './tuning';

/** m of water over the floor that an enemy on foot still wades: the default everywhere here. A class that differs passes its own. */
export const WADES = ENEMY_WADE_DEPTH;

/** The river segments that can reach an area (pairs: river index, segment index, in the first `n` entries of `segs`).
 *  `segs` is sized ONCE (two entries per segment of the level) and never grows. */
export interface RiverSegments {
  readonly segs: Int32Array;
  n: number;
}

/**
 * `phys.waterAt(x, z)`, skipping the call when no river segment can reach x / z — an allocation-free broad phase read
 * LIVE from the level's rivers every time (the contract lets River points / widths be edited in place: nothing is
 * cached). Conservative: waterAt is wet only within the nearest segment's interpolated half-width, which never exceeds
 * the larger end width / 2, so a point beyond that from EVERY segment is dry and the answer is identical. (The engine's
 * waterAt measures with Math.hypot, which allocates: the King's planner samples thousands of cells.)
 */
export function waterAtNear(phys: PhysicsWorld, x: number, z: number, near?: RiverSegments): ReturnType<PhysicsWorld['waterAt']> {
  const rivers = phys.level.rivers;
  if (near) {
    // only the segments that can reach the area `near` was built for (riverSegmentsNear): the same test on each
    const s = near.segs;
    for (let k = 0; k < near.n; k += 2) if (segReaches(rivers[s[k]], s[k + 1], x, z)) return phys.waterAt(x, z);
    return null;
  }
  for (const r of rivers) for (let i = 0; i < r.points.length - 1; i++) if (segReaches(r, i, x, z)) return phys.waterAt(x, z);
  return null;
}

/** Is x / z within river `r`'s segment `i`'s larger end half-width (+ 1 cm)? (waterAtNear's broad-phase test) */
function segReaches(r: PhysicsWorld['level']['rivers'][number], i: number, x: number, z: number): boolean {
  const a = r.points[i];
  const b = r.points[i + 1];
  const ex = b.x - a.x;
  const ez = b.y - a.y;
  const l2 = ex * ex + ez * ez || 1;
  const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.y) * ez) / l2));
  const dx = x - (a.x + ex * t);
  const dz = z - (a.y + ez * t);
  const half = Math.max(r.widths[i], r.widths[i + 1]) / 2 + 0.01;
  return dx * dx + dz * dz <= half * half;
}

/** Scratch (read synchronously, never handed out): the floor under a point, and the box asked about. */
const FLOOR: { y: number; solid: Solid | null } = { y: 0, solid: null };
const SWEPT: Zone[] = [];
const NO_ZONES: readonly Zone[] = [];
const BOX: Box3 = { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };
function boxAt(x: number, y0: number, y1: number, z: number, r: number): Box3 {
  BOX.min.x = x - r;
  BOX.min.y = y0;
  BOX.min.z = z - r;
  BOX.max.x = x + r;
  BOX.max.y = y1;
  BOX.max.z = z + r;
  return BOX;
}

/**
 * Would a body at x / z stand in a RIVER too deep for it: its surface more than `wade` m above the FLOOR there, the first one at or
 * below `fromY` (terrain or a solid's top: a deck or a stone above the water is dry)? 1 cm of grace, so that a bed of exactly
 * `wade` is waded. No floor is looked for, and nothing allocated, where no river is near. (Zones are not asked about: for a caller
 * whose footing rule has refused them already.)
 */
export function tooWet(phys: PhysicsWorld, x: number, z: number, fromY: number, wade: number = WADES): boolean {
  const w = waterAtNear(phys, x, z);
  return w !== null && w.surfaceY - phys.groundHeight(x, z, fromY, FLOOR).y > wade + 0.01;
}

/** Would a body stand too deep at x / z, its feet looked for from `y` down: river water more than `wades` m over the floor (tooWet),
 *  or a 'deepWater' ZONE there, with or without a river? */
export function tooDeep(phys: PhysicsWorld, x: number, y: number, z: number, wades: number = WADES): boolean {
  if (tooWet(phys, x, z, y, wades)) return true;
  if (!phys.inZone(boxAt(x, -1e6, y + wades, z, 0.01), 'deepWater')) return false; // (none in the whole column: no floor is looked for)
  const floor = phys.groundHeight(x, z, y, FLOOR).y;
  return phys.inZone(boxAt(x, floor, floor + wades, z, 0.01), 'deepWater');
}

/** nearestDry: how far it looks (m), in how many directions, the stride it walks each of them in, how far on it must still be dry, how much deeper than
 *  where he stands the water may get on the way (an uneven bed is no deeper water), and the drop he goes down when his class names none. */
const LOOK = { reach: 20, rays: 16, stride: 0.25, beyond: 1.5, uneven: 0.1, drop: 1.5 } as const;
/** THE MOST ONE CALL DOES: 1,280 candidate strides (16 directions x 80), and 7,041 looks at the floor (`groundHeight`): 1 where he stands, 3 a stride (under
 *  his middle and, in water, under both his shoulders), and up to 5 more on each of the 640 even strides, the only ones that can be the goal (2 for the depth
 *  there, 2 for the depth LOOK.beyond farther on, 1 for how steep it is). Each stride also asks once for room and once for each hazard.
 *  It ends at the first dry place, so a bank 5 m off costs about a quarter; whoever gets `null` waits before asking again. */
export const NEAREST_DRY_MOST = LOOK.rays * Math.round(LOOK.reach / LOOK.stride);
const STRIDE_RISE = LOOK.stride * Math.tan((MAX_WALK_SLOPE_DEG * Math.PI) / 180);

/** One stride of a body on foot to x / z, its feet at `y`: the height of its feet there, or null (too steep, no room, no floor). */
function stride(phys: PhysicsWorld, x: number, y: number, z: number, body: BodySize): number | null {
  if (!phys.terrain.inside(x, z)) return null;
  const g = phys.groundHeight(x, z, y + MOVE.stepHeight, FLOOR);
  const at = g.y;
  if (g.solid ? isUnstandableTop(g.solid) : at - y > STRIDE_RISE || (at - y > 0.02 && phys.terrain.slopeDeg(x, z) > MAX_WALK_SLOPE_DEG)) return null;
  // (solids only, from step height up: the bed rising before its feet, and a step, are no wall. The WHOLE body: the motor stops one that is 1 cm too wide)
  const room = boxAt(x, at + MOVE.stepHeight + 0.01, at + body.height, z, body.radius);
  if (phys.querySolids(room).length > 0) return null;
  // (a hazard counts from his soles up)
  return phys.inZone(boxAt(x, at - 0.05, at + body.height, z, body.radius), 'killVolume') ? null : at;
}

/** m of river over the floor at x / z, its feet at `y` (0: dry, or a zone without a river). */
const riverOver = (phys: PhysicsWorld, x: number, y: number, z: number): number => {
  const w = waterAtNear(phys, x, z);
  return w ? Math.max(0, w.surfaceY - y) : 0;
};
/** The same over the floor a shoulder is above, looked for from a step over his feet. */
const riverBeside = (phys: PhysicsWorld, x: number, y: number, z: number): number => {
  const w = waterAtNear(phys, x, z);
  return w ? Math.max(0, w.surfaceY - phys.groundHeight(x, z, y + MOVE.stepHeight, FLOOR).y) : 0;
};

export interface BodySize {
  readonly radius: number;
  readonly height: number;
  /** m: the deepest drop he walks down (LOOK.drop when his class names none). */
  readonly drop?: number;
}

/** What the asker says of one leg: 'inside' = it ends where he may stand, and he may walk it; 'outside' = it ends where he may not stand, but one who has not
 *  come in yet may walk it; 'blocked' = nobody walks it, come in or not. */
type Leg = 'inside' | 'outside' | 'blocked';

/**
 * The nearest place where a `body` standing at `from` (feet) is out of deep water, or null: ground it can stand on, not too deep there (tooDeep), nor
 * LOOK.beyond m farther on (no hump in mid-river), clear of every hazard, and reached ON FOOT in a straight line: no ground steeper than it
 * walks, no drop deeper than `body.drop`, room for it all along, no hazard from its soles up, and never through deeper water than it stands in, under its
 * middle or either shoulder.
 * HAZARDS are the two zone kinds that harm or take a body away: 'killVolume', never on the way, and 'deepWater', out of the very ones he stands in but
 * never into another, however near, nor back into one he has left.
 * A `returnOnly` ZONE IS A CURRENT HERE LIKE ANY OTHER, ALONG THE ROUTE AS WELL AS AT THE GOAL. (The steering that looks ahead passes over such a zone,
 * `PhysicsWorld.inZone` with `ahead`; this search does not: it sends a body there on foot.)
 * Everything else is the asker's `may`: a battle's edge, a boss's ward, and burning ground, which is no zone and comes and goes.
 * `may(x, z, fromX, fromZ)`: what is this leg to him (a battle's ground, a guard's box, a keep-out)? Asked once of where he stands (a leg of no length:
 * 'blocked' there is null at once), then of every stride there is footing for. An asker with a hard edge tests the whole LEG, one that looks at x / z
 * alone can miss what is narrower than a stride. On each way he may come in from 'outside' once and never leave again; a 'blocked' leg ends that way,
 * come in or not (a keep-out before the battle's ground); only an 'inside' leg ends at a goal. No `may`: all is 'inside'.
 * A HINT, SAMPLED EVERY 0.25 m: whoever walks it keeps his own footing rules at every step.
 * NULL MEANS NONE, never "safe to stand": what he does then is his class's affair; nothing here sends him anywhere.
 * A search (NEAREST_DRY_MOST): keep the answer until the body is there, and ask again only when it makes no headway.
 */
export function nearestDry(phys: PhysicsWorld, from: Readonly<Vec3>, body: BodySize, wades: number = WADES, may?: (x: number, z: number, fromX: number, fromZ: number) => Leg): Vec3 | null {
  const origin: Leg = may ? may(from.x, from.z, from.x, from.z) : 'inside';
  if (origin === 'blocked') return null;
  const y0 = phys.groundHeight(from.x, from.z, from.y + MOVE.stepHeight, FLOOR).y;
  const deepest = Math.max(wades, riverOver(phys, from.x, y0, from.z)) + LOOK.uneven;
  const drop = body.drop ?? LOOK.drop;
  // every direction is walked outward at once, a stride at a time; one that is barred is left out from there on
  // (`in`: has he come in yet on this way? From then on an edge is an edge)
  // (the currents his body touches: `on` = those of the last stride, at first the ones he stands in; it may only grow shorter)
  const current = (x: number, y: number, z: number) => phys.zonesAt(boxAt(x, y - 0.05, y + body.height, z, body.radius), 'deepWater', ((SWEPT.length = 0), SWEPT));
  const start: readonly Zone[] = current(from.x, y0, from.z).slice();
  const rays: { ux: number; uz: number; y: number; in: boolean; fall: number; on: readonly Zone[] }[] = [];
  for (let k = 0; k < LOOK.rays; k++) {
    const a = (k * 2 * Math.PI) / LOOK.rays;
    rays.push({ ux: Math.sin(a), uz: Math.cos(a), y: y0, in: origin === 'inside', fall: 0, on: start });
  }
  for (let n = 1; n * LOOK.stride <= LOOK.reach && rays.length; n++)
    for (let k = 0; k < rays.length; ) {
      const ray = rays[k];
      const x = from.x + ray.ux * n * LOOK.stride;
      const z = from.z + ray.uz * n * LOOK.stride;
      const y = stride(phys, x, ray.y, z, body);
      // (what he goes down faster than he can walk, stride after stride: one drop)
      ray.fall = y !== null && ray.y - y > STRIDE_RISE ? ray.fall + ray.y - y : 0;
      const leg: Leg = y === null ? 'blocked' : may ? may(x, z, x - ray.ux * LOOK.stride, z - ray.uz * LOOK.stride) : 'inside';
      const swept = y === null ? NO_ZONES : current(x, y, z);
      const sx = ray.uz * body.radius;
      const sz = -ray.ux * body.radius;
      if (
        y === null ||
        ray.fall > drop ||
        leg === 'blocked' ||
        (ray.in && leg === 'outside') ||
        swept.some((c) => !ray.on.includes(c)) ||
        riverOver(phys, x, y, z) > deepest ||
        riverBeside(phys, x + sx, y, z + sz) > deepest ||
        riverBeside(phys, x - sx, y, z - sz) > deepest
      ) {
        rays.splice(k, 1);
        continue;
      }
      ray.y = y;
      ray.in = leg === 'inside';
      if (swept.length !== ray.on.length) ray.on = swept.length ? swept.slice() : NO_ZONES;
      k++;
      if (n % 2 || tooDeep(phys, x, y + 0.05, z, wades)) continue; // (a place every 0.5 m is enough)
      const bx = x + ray.ux * LOOK.beyond;
      const bz = z + ray.uz * LOOK.beyond;
      if (!phys.terrain.inside(bx, bz) || tooDeep(phys, bx, y + MOVE.stepHeight + 0.05, bz, wades)) continue;
      if (leg !== 'inside') continue;
      // (ground he can stand on, not a cliff's face a hand's breadth past the water: he would slide down it)
      if (!phys.groundHeight(x, z, y + 0.05, FLOOR).solid && phys.terrain.slopeDeg(x, z) > MAX_WALK_SLOPE_DEG) continue;
      // (its whole body, its feet dipping in included: the steering's own rule for a zone)
      const all = boxAt(x, y - 0.5, y + body.height, z, body.radius);
      if (phys.inZone(all, 'deepWater') || phys.inZone(all, 'killVolume')) continue;
      return { x, y, z };
    }
  return null;
}
