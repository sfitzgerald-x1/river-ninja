// THE PLACES OF A MARK (`groundTell` 'fireDisc', `places`): worked out once, at the throw. The effects stand their small flames on these places and nowhere
// else, and the bolt harms nobody who is not beside one of them: what is drawn and what harms is one list ("no flame means it is safe", both ways round).
import { BODY_SIZE } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { distXZ } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { riverSegmentsBuffer, riverSegmentsNear } from '../bandit/common';
import { waterAtNear, type RiverSegments } from '../shared/water';

export const MARK = {
  /** m over a floor: a bolt that flies no higher touches who stands there (his height and its own radius) */
  reach: BODY_SIZE.player.height + 0.25,
  /** m of unevenness of the ground under its way */
  slack: 0.1,
  /** m a ledge may lie over its way and still be touched */
  ledge: 0.5,
  /** m between two places */
  grid: 0.2,
  /** m that the outermost places lie within the edge: on the edge itself a bolt only grazes who stands there, and may miss him */
  inside: 0.05,
  /** m from the streak's beginning in which its corners have no places: the bolt is still a hand too high to touch him there with its side */
  corner: 0.15,
  /** m from a place at which his body still stands in its flame */
  beside: 0.25,
  /** m of height between a place and the floor under him, on a slope or a stair: more is another storey */
  storey: 0.35,
  /** s its flames must have stood before it harms anybody */
  stood: 0.5 as number,
} as const;

/** The way of a bolt over the ground: it comes in over the streak from `b`, where it can first touch who stands, down to its landing place `a`. */
export interface Mark {
  a: Vec3;
  radius: number;
  b?: Vec3;
  halfWidth?: number;
  since: number;
  /** x, y, z one after the other. While it flies they may become fewer (`fewer`), never more */
  places: number[];
}

/** The point of its way nearest to x / z, at the height at which it flies there. */
function way(m: Mark, x: number, z: number): Vec3 {
  if (!m.b) return m.a;
  const [dx, dz] = [m.a.x - m.b.x, m.a.z - m.b.z];
  const k = Math.min(1, Math.max(0, ((x - m.b.x) * dx + (z - m.b.z) * dz) / (dx * dx + dz * dz || 1)));
  return { x: m.b.x + dx * k, y: m.a.y + (1 - k) * (m.b.y + MARK.reach - m.a.y), z: m.b.z + dz * k };
}
/** What one stands on at x / z, the highest at or under `from`: ground, a floor, or water's surface. `near`: the river segments that can reach there. */
const floorAt = (world: PhysicsWorld, x: number, z: number, from: number, near?: RiverSegments): number => Math.max(world.groundHeight(x, z, from).y, waterAtNear(world, x, z, near)?.surfaceY ?? -Infinity);
/** One buffer a world for those segments. */
const RIVERS = new WeakMap<PhysicsWorld, RiverSegments>();
/** Does anything solid stand by the mark? If not, nobody on it needs a line of sight: that is most marks, and nearly all the time this takes. */
function walled(world: PhysicsWorld, m: Mark): boolean {
  const b = m.b ?? m.a;
  const [low, high] = [Math.min(m.a.y, b.y), Math.max(m.a.y, b.y)];
  return world.querySolids({ min: { x: Math.min(m.a.x, b.x) - 1.1, y: low - 0.5, z: Math.min(m.a.z, b.z) - 1.1 }, max: { x: Math.max(m.a.x, b.x) + 1.1, y: high + MARK.reach + 1, z: Math.max(m.a.z, b.z) + 1.1 } }).length > 0;
}
/** Nothing solid between its way and who stands at x / z on `floor`, on the level. */
function clear(world: PhysicsWorld, w: Vec3, x: number, z: number, floor: number, near?: RiverSegments): boolean {
  if (Math.hypot(x - w.x, z - w.z) < 1e-3) return true;
  const y = Math.max(w.y, floor + 0.5, floorAt(world, w.x, w.z, w.y + MARK.ledge, near) + 0.5);
  return world.lineOfSight({ x: w.x, y, z: w.z }, { x, y, z });
}

/** Every place of the mark on which it harms who stands there. (perf: `waterAt` asks every river segment of the level, at each of some 150 places; so the few
 *  that can reach the mark are picked out once. `all`: ask them all, for the test that holds the two against each other.) */
export function placesOf(world: PhysicsWorld, m: Mark, all = false): number[] {
  const out: number[] = [];
  const walls = walled(world, m);
  const b = m.b ?? m.a;
  let buffer = RIVERS.get(world);
  if (!buffer) RIVERS.set(world, (buffer = riverSegmentsBuffer(world)));
  const near = (!all && riverSegmentsNear(world, Math.min(m.a.x, b.x) - 1.1, Math.min(m.a.z, b.z) - 1.1, Math.max(m.a.x, b.x) + 1.1, Math.max(m.a.z, b.z) + 1.1, buffer)) || undefined;
  const add = (x: number, z: number) => {
    const w = way(m, x, z);
    const y = floorAt(world, x, z, w.y + MARK.ledge, near);
    if (w.y - y > MARK.reach + MARK.slack || y > w.y + MARK.ledge || (walls && !clear(world, w, x, z, y, near))) return;
    out.push(x, y, z);
  };
  add(m.a.x, m.a.z);
  for (let r = m.radius - MARK.inside; r > MARK.grid / 2; r -= MARK.grid) {
    const n = Math.ceil((2 * Math.PI * r) / MARK.grid);
    for (let i = 0; i < n; i++) add(m.a.x + r * Math.cos((2 * Math.PI * i) / n), m.a.z + r * Math.sin((2 * Math.PI * i) / n));
  }
  if (!m.b) return out;
  const l = distXZ(m.a, m.b);
  const [ux, uz] = [(m.a.x - m.b.x) / l, (m.a.z - m.b.z) / l];
  const wide = m.halfWidth! - MARK.inside;
  const [n, k] = [Math.ceil(l / MARK.grid), Math.ceil(wide / MARK.grid)];
  for (let i = 0; i <= n; i++)
    for (let j = -k; j <= k; j++) {
      const [on, off] = [(l * i) / n, (wide * j) / k];
      if (on < MARK.corner && Math.abs(off) > BODY_SIZE.player.radius) continue;
      const [x, z] = [m.b.x + ux * on - uz * off, m.b.z + uz * on + ux * off];
      if (Math.hypot(x - m.a.x, z - m.a.z) > m.radius - MARK.inside) add(x, z); // (the disc has its own)
    }
  return out;
}

/** May its bolt harm him whose feet are at `p`? He is beside one of its places, on that floor, their flames have stood long enough, and no wall stands
 *  between its way and him by now (a gate may have shut since; one that has opened adds no place). */
export function harms(world: PhysicsWorld, m: Mark, p: Vec3, now: number): boolean {
  if (now < m.since + MARK.stood - 1e-6) return false;
  const floor = floorAt(world, p.x, p.z, p.y);
  const q = m.places;
  for (let i = 0; i < q.length; i += 3) if (Math.abs(q[i + 1] - floor) < MARK.storey && Math.hypot(q[i] - p.x, q[i + 2] - p.z) <= MARK.beside) return !walled(world, m) || clear(world, way(m, p.x, p.z), p.x, p.z, floor);
  return false;
}

/** Something solid has moved while it flies (a gate has shut): the places that are left, always out of those it had. `stops`: where its way ends by now, if
 *  that is short of its landing place. What has gone does not come back: its flames would have to stand their half second again. */
export function fewer(world: PhysicsWorld, m: Mark, stops: Vec3 | null): number[] {
  if (stops && !m.b) return [];
  const b = m.b ?? m.a;
  const l = distXZ(m.a, b) || 1;
  const along = (x: number, z: number) => ((x - b.x) * (m.a.x - b.x) + (z - b.z) * (m.a.z - b.z)) / l;
  const end = stops ? along(stops.x, stops.z) : Infinity;
  const walls = walled(world, m);
  const out: number[] = [];
  for (let i = 0; i < m.places.length; i += 3) {
    const [x, y, z] = [m.places[i], m.places[i + 1], m.places[i + 2]];
    if (along(x, z) <= end && (!walls || clear(world, way(m, x, z), x, z, y))) out.push(x, y, z);
  }
  return out;
}
