import { BODY_SIZE, type Actor, type Battle, type SimContext } from '../../core/contract';
import { distXZ, forwardFromYaw, yawOf, type Box3, type Vec3 } from '../../core/math';
import { bodyBox, type PhysicsWorld } from '../../core/physics';
import { onActiveGround, onGround } from '../shared/battle';
import { TURN } from '../shared/turn';
import { groundTop, hazardAt } from './steer';

type Place = (ctx: SimContext, actor: Actor, target: Vec3, side: number, exact: boolean) => Vec3 | undefined;
type CanFollow = (world: PhysicsWorld, actor: Actor, x: number, z: number, y: number) => boolean;
interface Four {
  mates: Fan[]; place: Place; canFollow: CanFollow; floor: number; checked?: Vec3; rotation: number; fallback: boolean;
}
interface Fan {
  four: Four; id: number; bearing: number; side: number; until: number; target: Vec3;
  actor?: Actor; offset?: Vec3; ordinaryBow?: boolean; released?: 'close' | 'arrived' | 'blocked';
  progress?: { distance: number; at: number };
}
// Called before the shell constructs the four. Restart must revoke the order even if the shell reuses a body.
const marks = new WeakMap<PhysicsWorld, Map<number, Fan>>();
const assigned = new WeakMap<Actor, Fan>();
export const tideFan = (actor: Actor): Fan | undefined => assigned.get(actor);

export function spread(ctx: SimContext, ids: readonly number[], at: Vec3, exit: Vec3, place: Place, canFollow: CanFollow, lanes: readonly number[] = ids): void {
  const p = ctx.player?.pos;
  if (!p) return;
  const axis = yawOf({ x: at.x - p.x, y: 0, z: at.z - p.z });
  // The shell lines them up across the exit, left to right. Reverse the order if he got behind it.
  const order = (at.x - p.x) * (at.x - exit.x) + (at.z - p.z) * (at.z - exit.z) >= 0 ? 1 : -1;
  let group = marks.get(ctx.physics);
  if (!group) marks.set(ctx.physics, group = new Map());
  const four: Four = { mates: [], place, canFollow, floor: exit.y, rotation: 0, fallback: false };
  for (const id of ids) {
    const i = lanes.indexOf(id);
    forgetFan(ctx.physics, id);
    const bearing = axis + order * (1.5 - i) * Math.PI / 3;
    const fan = { four, id, bearing, side: i < 2 ? order : -order, target: { ...exit }, until: ctx.time + 1.5 };
    four.mates.push(fan);
    group.set(id, fan);
  }
}

/** The warning strip is not a destination. Give a bow 3 m of ground in every direction,
 * including across joins. Near a seam, split the disc's bounding square at the box faces:
 * each resulting cell is wholly in or wholly out, so test the ones the disc touches. */
export function bowInside(ground: readonly Box3[], x: number, z: number): boolean {
  const r = 3;
  if (onGround(ground, x, z, -r)) return true;
  if (!onGround(ground, x, z)) return false;
  const cuts = (axis: 'x' | 'z', c: number) => {
    const edges = [c - r, c + r];
    for (const box of ground) for (const t of [box.min[axis], box.max[axis]]) if (Math.abs(t - c) < r) edges.push(t);
    return edges.sort((a, b) => a - b);
  };
  const xs = cuts('x', x), zs = cuts('z', z);
  for (let i = 1; i < xs.length; i++) for (let j = 1; j < zs.length; j++) {
    const a = xs[i - 1], b = xs[i], c = zs[j - 1], d = zs[j];
    if (a === b || c === d || Math.hypot(Math.max(a - x, x - b, 0), Math.max(c - z, z - d, 0)) >= r) continue;
    if (!onGround(ground, (a + b) / 2, (c + d) / 2)) return false;
  }
  return true;
}

/** Shorten the radius first. Never use the tower's upper storeys as a runner's floor. */
export function footPlace(ctx: SimContext, battle: Battle, target: Vec3): Vec3 | undefined {
  const p = ctx.player!.pos, world = ctx.physics;
  for (let r = TURN.ring.max; r >= TURN.ring.min; r -= 2) {
    const x = p.x + (target.x - p.x) * r / TURN.ring.max, z = p.z + (target.z - p.z) * r / TURN.ring.max;
    if (!onActiveGround(world, battle, x, z, target.y, false)) continue;
    const g = groundTop(world, x, z, target.y + 2.5);
    if (g.trunk || Math.abs(g.y - target.y) > 4 || !onActiveGround(world, battle, x, z, g.y, false)) continue;
    const pos = { x, y: g.y, z };
    if (!hazardAt(world, pos, 0.12) && world.isFree(bodyBox({ pos, ...BODY_SIZE.ninja }))) return pos;
  }
}

/** Check the four together. A rock on one ray should rotate the whole fan, not put two men
 * on one ray. Only if every orientation fails do they keep their own closest legal places. */
function fit(ctx: SimContext, four: Four): void {
  const p = ctx.player!.pos;
  four.checked = { ...p };
  const running = four.mates.filter(m => !m.released && m.actor?.alive());
  const nearest = new Map<Fan, Vec3>();
  const tryPlace = (m: Fan, degrees: number, exact: boolean) => {
    const dir = forwardFromYaw(m.bearing + degrees * Math.PI / 180);
    const ideal = { x: p.x + dir.x * TURN.ring.max, y: four.floor, z: p.z + dir.z * TURN.ring.max };
    return four.place(ctx, m.actor!, ideal, m.side, exact);
  };
  four.fallback = true;
  const rotations = [0, -15, 15, -30, 30, -45, 45];
  if (four.rotation) rotations.unshift(...rotations.splice(rotations.indexOf(four.rotation), 1));
  for (const degrees of rotations) {
    const places: Vec3[] = [];
    for (const m of running) {
      const pos = tryPlace(m, degrees, true);
      if (!pos) {
        // Check the obstructed spoke first at the next orientation, not its clear neighbours.
        running.unshift(...running.splice(places.length, 1));
        break;
      }
      if (!nearest.has(m)) nearest.set(m, pos);
      places.push(pos);
    }
    if (places.length !== running.length) continue;
    four.fallback = false;
    four.rotation = degrees;
    running.forEach((m, i) => nearest.set(m, places[i]));
    break;
  }
  for (const m of running) {
    let pos = nearest.get(m);
    if (!pos) for (const degrees of rotations) {
      pos = tryPlace(m, degrees, false);
      if (pos) break;
    }
    m.ordinaryBow = !pos && m.actor!.view().ninjaClass === 'archer';
    m.target = pos ?? { ...m.actor!.pos };
    m.offset = pos && { x: pos.x - p.x, y: 0, z: pos.z - p.z };
  }
}

export function forgetFan(world: PhysicsWorld, id: number): void {
  const group = marks.get(world), actor = group?.get(id)?.actor;
  if (actor) assigned.delete(actor);
  group?.delete(id);
}

export function fanHold(ctx: SimContext, actor: Actor): boolean {
  const fan = assigned.get(actor);
  return !!fan && ctx.time < fan.until - 1e-9;
}

/** A blocked bow takes her ordinary reposition, not a blind or unverified firing place. */
export function fanRun(ctx: SimContext, actor: Actor): Vec3 | undefined {
  const fan = marks.get(ctx.physics)?.get(actor.id);
  if (!fan || fan.released || !ctx.player) return;
  const { four } = fan, p = ctx.player.pos, here = actor.pos;
  if (!fan.actor) {
    for (const m of four.mates) {
      m.actor = m === fan ? actor : ctx.actors.find(a => a.id === m.id && a.alive());
      if (m.actor) assigned.set(m.actor, m);
    }
    fit(ctx, four);
  } else if (fan.actor !== actor) return;
  else if (four.checked && distXZ(p, four.checked) > 2) fit(ctx, four);
  const to = fan.target;
  if (!fan.offset) {
    // No legal ray. Bows have their own hold-aware repositioning; the others may not
    // start a warning or leap just because every mark was blocked.
    if (!fanHold(ctx, actor)) fan.released = 'blocked';
    else if (!fan.ordinaryBow) return here;
    return;
  }
  // Between full fits the ring follows the player, but never drag a legal mark over the edge.
  const tx = p.x + fan.offset.x, tz = p.z + fan.offset.z;
  if ((tx !== to.x || tz !== to.z) && four.canFollow(ctx.physics, actor, tx, tz, to.y)) {
    to.x = tx;
    to.z = tz;
  }
  const distance = distXZ(here, to);
  // The point is standable, not necessarily reachable in a straight line (e.g. across the
  // tower). After 1.5 s without a metre of progress, ordinary pursuit gets its routes back.
  if (!fan.progress || distance <= fan.progress.distance - 1) fan.progress = { distance, at: ctx.time };
  if (distance <= 0.4) fan.released = 'arrived';
  else if (!fanHold(ctx, actor) && distXZ(here, p) <= 6) fan.released = 'close';
  else if (ctx.time - fan.progress.at >= 1.5 - 1e-9) fan.released = 'blocked';
  if (fan.released) {
    fan.until = ctx.time;
    return;
  }
  // Only steer a marked fighter, only around his own three. Never displace a body.
  let x = (to.x - here.x) / distance, z = (to.z - here.z) / distance;
  for (const mate of four.mates) {
    const a = mate.actor;
    if (!a || mate === fan || !a.alive()) continue;
    const d = distXZ(here, a.pos);
    if (d >= 4.5 || d < 1e-5) continue;
    const force = (4.5 - d) / d;
    x += (here.x - a.pos.x) * force;
    z += (here.z - a.pos.z) * force;
  }
  const ahead = Math.min(3, distance) / Math.max(1, Math.hypot(x, z));
  return { x: here.x + ahead * x, y: to.y, z: here.z + ahead * z };
}
