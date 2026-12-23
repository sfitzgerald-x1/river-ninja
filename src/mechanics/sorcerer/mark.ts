// THE PLACES OF A MARK (`groundTell` 'fireDisc', `places`): worked out once, at the throw. The effects stand their small flames on these places and nowhere
// else, and the bolt harms nobody who is not beside one of them: what is drawn and what harms is one list ("no flame means it is safe", both ways round).
import { BODY_SIZE } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { closestPointOnBox, distXZ, inflateBox, segmentBox } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { riverSegmentsBuffer, riverSegmentsNear } from '../bandit/common';
import { waterAtNear, type RiverSegments } from '../shared/water';

export const MARK = {
  /** m over a floor: a bolt that flies no higher touches who stands there (his height and its own radius) */
  reach: BODY_SIZE.player.height + 0.25,
  /** m: the bolt's own radius (SORCERER.bolt) */
  bolt: 0.25,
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
  /** the ground takes fire there: who stands on its disc burns, whether the bolt itself touches him or not */
  burns?: boolean;
  /** its real way from over `b` on to where it ends, step by step (absent: straight from a body's height over `b` to `a`) */
  flown?: readonly Vec3[];
  /** its whole way, from his palm to where it ends (absent: nobody asks whether it strikes) */
  path?: readonly Vec3[];
  /** x, y, z one after the other. While it flies they may become fewer (`fewer`), never more */
  places: number[];
}

/** The point of its way nearest to x / z, or `ahead` m farther on, at the height at which it flies there. */
function way(m: Mark, x: number, z: number, ahead = 0): Vec3 {
  if (!m.b) return m.a;
  const [dx, dz] = [m.a.x - m.b.x, m.a.z - m.b.z];
  const l = Math.hypot(dx, dz) || 1;
  const on = Math.min(l, Math.max(0, ((x - m.b.x) * dx + (z - m.b.z) * dz) / l + ahead));
  return { x: m.b.x + (dx / l) * on, y: heightAt(m, on, l), z: m.b.z + (dz / l) * on };
}
/** How high it flies `on` m after the streak's beginning. (Its real way, not a line from the floor under `b`: on a stair that floor may be a step lower than
 *  the one it is first low enough over, and places a hand under it promised a hit that never came.) */
const heightAt = (m: Mark, on: number, l: number): number => (m.flown && m.flown.length > 1 ? heightOn(m.flown, on) : m.a.y + (1 - on / l) * (m.b!.y + MARK.reach - m.a.y));
/** The height `on` m along a real way, seen from above. (It covers the same ground in every step but the first and the last: so the step is reckoned, not
 *  looked for) */
function heightOn(q: readonly Vec3[], on: number): number {
  const last = q.length - 1;
  const first = distXZ(q[0], q[1]);
  const step = last > 1 ? distXZ(q[1], q[2]) || first : first;
  let i = on <= first ? 1 : Math.min(last, 2 + Math.floor((on - first) / (step || 1)));
  while (i < last && distXZ(q[0], q[i]) < on - 1e-9) i++;
  const [s, t] = [distXZ(q[0], q[i - 1]), distXZ(q[0], q[i])];
  return on >= t ? q[i].y : q[i - 1].y + (q[i].y - q[i - 1].y) * (t > s ? Math.max(0, on - s) / (t - s) : 1);
}
/** THE PROJECTILE'S OWN QUESTION (combat/shuriken.ts `earliestBody`), step by step over its whole way: does it strike one who stands at x / z on `y`? The
 *  same box, wider by its radius, and the same free line from where it enters. The whole way and not only its low end: who stands on the lip of a step or
 *  a deck juts out over it, and is struck before the bolt is down at the floor below. Where it ends on the edge of a step the far half of its landing
 *  place lies on the tread behind, and nothing of it comes there. */
function meets(world: PhysicsWorld, m: Mark, x: number, y: number, z: number, walls: boolean): boolean {
  const q = m.path;
  if (!q || q.length < 2) return true;
  const { radius, height } = BODY_SIZE.player;
  const body = { min: { x: x - radius, y, z: z - radius }, max: { x: x + radius, y: y + height, z: z + radius } };
  const { min, max } = inflateBox(body, MARK.bolt);
  // (seen from above it is a straight line of equal steps: only those that can come near him are asked)
  const e = q[q.length - 1];
  const [l, step] = [distXZ(q[0], e), distXZ(q[0], q[1])];
  const on = l > 1e-6 ? ((x - q[0].x) * (e.x - q[0].x) + (z - q[0].z) * (e.z - q[0].z)) / l : 0;
  const near = Math.SQRT2 * (radius + MARK.bolt);
  const [first, last] = l > 1e-6 && step > 1e-6 ? [Math.max(1, Math.floor((on - near) / step)), Math.min(q.length - 1, Math.ceil((on + near) / step) + 1)] : [1, q.length - 1];
  for (let i = last; i >= first; i--) {
    const [a, b] = [q[i - 1], q[i]];
    if ((a.x < min.x && b.x < min.x) || (a.x > max.x && b.x > max.x) || (a.z < min.z && b.z < min.z) || (a.z > max.z && b.z > max.z) || (a.y < min.y && b.y < min.y) || (a.y > max.y && b.y > max.y)) continue;
    const d = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
    const h = segmentBox(a, d, { min, max });
    if (!h) continue;
    const entry = { x: a.x + d.x * h.t, y: a.y + d.y * h.t, z: a.z + d.z * h.t };
    if ((!walls && entry.y >= y + 0.02) || world.lineOfSight(entry, closestPointOnBox(body, entry)) || segmentBox(a, d, body)) return true;
  }
  return false;
}
/** What one stands on at x / z, the highest at or under `from`: ground, a floor, or water's surface. `near`: the river segments that can reach there. */
const floorAt = (world: PhysicsWorld, x: number, z: number, from: number, near?: RiverSegments): number => Math.max(world.groundHeight(x, z, from).y, waterAtNear(world, x, z, near)?.surfaceY ?? -Infinity);
/** One buffer a world for those segments. */
const RIVERS = new WeakMap<PhysicsWorld, RiverSegments>();
/** The river segments that can reach the box between `a` and `b`, `by` m wider on every side; undefined = ask them all. The next call takes the buffer
 *  over: only for a pass that ends before it. (perf: `waterAt` asks every segment of the level, 456 on the map, on every step of every bolt's way) */
export function riversNear(world: PhysicsWorld, a: Vec3, b: Vec3, by: number): RiverSegments | undefined {
  let buffer = RIVERS.get(world);
  if (!buffer) RIVERS.set(world, (buffer = riverSegmentsBuffer(world)));
  return riverSegmentsNear(world, Math.min(a.x, b.x) - by, Math.min(a.z, b.z) - by, Math.max(a.x, b.x) + by, Math.max(a.z, b.z) + by, buffer) || undefined;
}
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
  const near = all ? undefined : riversNear(world, m.a, b, 1.1);
  const lost: number[] = [];
  /** the floor at x / z, if the bolt flies low enough over it there and nothing solid stands between: null, no place of the mark */
  const floor = (x: number, z: number): number | null => {
    const w = way(m, x, z);
    const y = floorAt(world, x, z, w.y + MARK.ledge, near);
    // (it touches him while it is low enough over his floor at the latest half a body past his middle)
    const over = way(m, x, z, BODY_SIZE.player.radius).y - y;
    if (over > MARK.reach + 0.01 || y > w.y + MARK.ledge || (walls && !clear(world, w, x, z, y, near))) return null;
    // (nobody stands nearer than half a body to the next step up: it holds him back, and where he then is the bolt must be low enough as it comes to that
    // step. Asked only where it is near its limit)
    if (walls && m.b && over > MARK.reach - 0.4) {
      const l = distXZ(m.a, m.b) || 1;
      for (let d = 0.05; d <= BODY_SIZE.player.radius + 1e-6; d += 0.1) {
        if (floorAt(world, x + ((m.a.x - m.b.x) / l) * d, z + ((m.a.z - m.b.z) / l) * d, y + MARK.ledge, near) < y + 0.05) continue;
        if (way(m, x, z, d - 0.05).y - y > MARK.reach) return null;
        break;
      }
    }
    return y;
  };
  const add = (x: number, z: number) => {
    const y = floor(x, z);
    if (y === null) return;
    if (!(m.burns && Math.hypot(x - m.a.x, z - m.a.z) <= m.radius) && !meets(world, m, x, y, z, walls)) return void lost.push(x, y, z);
    out.push(x, y, z);
  };
  add(m.a.x, m.a.z);
  for (let r = m.radius - MARK.inside; r > MARK.grid / 2; r -= MARK.grid) {
    const n = Math.ceil((2 * Math.PI * r) / MARK.grid);
    for (let i = 0; i < n; i++) add(m.a.x + r * Math.cos((2 * Math.PI * i) / n), m.a.z + r * Math.sin((2 * Math.PI * i) / n));
  }
  if (!m.b) return covered(world, m, out, lost, walls, near, floor);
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
  return covered(world, m, out, lost, walls, near, floor);
}
/** The bolt strikes nobody on the places in `lost`, but it may strike who stands a hand beside one, on the lip of a step: no hit goes without its flame.
 *  Where nothing else marks him the flame moves to where he is struck; if that is no place of the mark (outside its outline, or the bolt flies too high
 *  there), the lost place stays. Behind a wall nobody is harmed, and nothing is marked for him. */
function covered(world: PhysicsWorld, m: Mark, out: number[], lost: readonly number[], walls: boolean, near: ReturnType<typeof riversNear> | undefined, floor: (x: number, z: number) => number | null): number[] {
  const marked = (x: number, y: number, z: number): boolean => {
    for (let i = 0; i < out.length; i += 3) if (Math.abs(out[i + 1] - y) < MARK.storey && Math.hypot(out[i] - x, out[i + 2] - z) <= MARK.beside - 0.05) return true;
    return false;
  };
  const b = m.b ?? m.a;
  const l = distXZ(b, m.a) || 1;
  const within = (x: number, z: number): boolean => {
    if (Math.hypot(x - m.a.x, z - m.a.z) <= m.radius - MARK.inside) return true;
    const [on, off] = [((x - b.x) * (m.a.x - b.x) + (z - b.z) * (m.a.z - b.z)) / l, ((z - b.z) * (m.a.x - b.x) - (x - b.x) * (m.a.z - b.z)) / l];
    return m.b !== undefined && on >= 0 && on <= l && Math.abs(off) <= m.halfWidth! - MARK.inside;
  };
  for (let i = 0; i < lost.length; i += 3) {
    const [x, y, z] = [lost[i], lost[i + 1], lost[i + 2]];
    let stays = false;
    for (let k = 1; k <= 5; k++) for (let a = 0; a < 12; a++) {
      const [u, v] = [x + 0.05 * k * Math.sin((a * Math.PI) / 6), z + 0.05 * k * Math.cos((a * Math.PI) / 6)];
      const f = floorAt(world, u, v, y + MARK.storey, near);
      if (Math.abs(f - y) >= MARK.storey || marked(u, f, v) || !meets(world, m, u, f, v, walls)) continue;
      const own = floor(u, v);
      if (own !== null && Math.abs(own - f) < 1e-6 && within(u, v)) out.push(u, f, v);
      else if (!walls || clear(world, way(m, u, v), u, v, f, near)) stays = true;
    }
    if (stays && !marked(x, y, z)) out.push(x, y, z);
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
