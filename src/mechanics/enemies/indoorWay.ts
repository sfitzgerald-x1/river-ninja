// INDOORS (Battle.indoors; Mechanics Lead 6cdf4000, Captain 168a856a):
// A pressing red who gets no nearer to the player asks the two-floor ground planner for a way on foot
// through doorways and up inner stairs, and walks it. Caps total reds inside + routing in at INDOORS.maxRouted
// and routes reds trapped indoors straight back out as soon as the player leaves behind a wall.
import type { SimContext } from '../../core/contract';
import { BODY_SIZE } from '../../core/contract';
import { dist3, distXZ, type Box3, type Vec3 } from '../../core/math';
import { battleOf } from '../shared/battle';
import { MOVE } from '../shared/tuning';
import { GRID, GroundPlanner, isPartial, PENDING } from '../bandit/groundPath';
import { newWayAsker, wayOnFoot, type WayAsker, type WayPlanner } from '../shared/wayOnFoot';
import { canWalk, groundTopY } from './steer';
import { mayWalk, WAY, type Limits } from './wayHome';

const R = BODY_SIZE.ninja.radius;
const H = BODY_SIZE.ninja.height;

export const INDOORS = {
  stuckSec: 1.5, // s without getting nearer before asking to enter
  outStuckSec: 0.15, // s when indoors and player has walked outside behind a wall: ask immediately
  nearer: 0.3, // m: less than this is not nearer
  floorTolerance: 0.25, // less than one riser
  maxRouted: 3, // reds of one squad who may be indoors, asking, or walking an indoor route at once
  reaskAimMove: 2, // m the player may move before re-asking (the old route is walked meanwhile)
  arrive: 0.45, // m: at a waypoint
  noRouteCd: 2.5, // s pause after 'none' / 'unproven' (entering)
  outNoRouteCd: 0.5, // s pause when routing out of a building
  askMax: 10, // s before an open question counts as 'unproven'
  beside: 2.2, // m (XZ) from him, in sight and…
  besideDy: 1, // …within this height: he is there, and fights as ever
  legStall: 1.5, // s without getting nearer to the next waypoint: drop route and re-ask
  stalls: 2, // consecutive stalls before pausing
  joinAhead: 4, // join the answered route at the farthest of its first points walkable straight from here
  lapse: 0.1, // s without stepping: forget current route/question (keep cooldown)
} as const;

export const indoorsOn = (ctx: SimContext, groupId: number | undefined): boolean =>
  battleOf(ctx.level, groupId)?.indoors === true;

/** One-ray check: is a standing body at `p` under a ceiling or roof (inside a storey)? */
export const underRoof = (phys: SimContext['physics'], p: Vec3): boolean =>
  phys.raycast({ x: p.x, y: p.y + 0.5, z: p.z }, { x: p.x, y: p.y + 8.5, z: p.z }) !== null;

/** Clear chest-to-chest line of sight between `from` and `to` (feet positions). */
const openTo = (phys: SimContext['physics'], from: Vec3, to: Vec3): boolean =>
  phys.lineOfSight({ x: from.x, y: from.y + H * 0.6, z: from.z }, { x: to.x, y: to.y + BODY_SIZE.player.height * 0.6, z: to.z });

/** The two-floor planner for doorways and interior stairs (shared cell cache per world, own search state per red). */
export const indoorPlanner = (phys: SimContext['physics']): WayPlanner & { sampled(): number } => {
  const g = new GroundPlanner(phys, R, H, GRID.maxRise, WAY.wade, GRID.deckTwo, false, 2, false);
  g.gentle = true;
  return {
    path: (from, to, now) => {
      const r = g.path(from, to, 1, now);
      return r === PENDING ? 'unknown' : isPartial(r) ? 'unproven' : (r ?? 'none');
    },
    sampled: () => g.stats().sampled,
  };
};

const indoorTickets = new WeakMap<object, { served: number; queue: { who: object; at: number }[] }>();
/** Round-robin: at most one asker runs A* per sim step in a world. */
export function indoorTicket(phys: object, who: object, now: number): boolean {
  let t = indoorTickets.get(phys);
  if (!t) indoorTickets.set(phys, (t = { served: NaN, queue: [] }));
  t.queue = t.queue.filter((q) => now - q.at <= INDOORS.lapse);
  const mine = t.queue.find((q) => q.who === who);
  if (mine) mine.at = now;
  else t.queue.push({ who, at: now });
  if (t.served === now || t.queue[0].who !== who) return false;
  t.queue.shift();
  t.served = now;
  return true;
}

export interface IndoorHost {
  room?: Box3;
  admitted?: boolean;
  pos: Vec3;
  grounded: boolean;
  mayClose: boolean;
  following: boolean;
  climbingApproaching: boolean;
  limits: Limits;
  countOccupants(now: number): { total: number; inside: number };
  keepProgress(): void;
  onRouteStart(): void;
  onDrop(): void;
}

export type IndoorDecision =
  | { kind: 'pass' }
  | { kind: 'hold' }
  | { kind: 'walk'; wp: Vec3; stair: boolean };

/** Self-contained indoor-routing state for one red ninja. */
export class IndoorWay {
  private at = -Infinity;
  private planner: WayPlanner | null = null;
  private asker: WayAsker = newWayAsker();
  private askedAt = -Infinity;
  private askedFor: Vec3 = { x: 0, y: 0, z: 0 };
  private aim: Vec3 = { x: 0, y: 0, z: 0 };
  private route: Vec3[] | null = null;
  private idx = 0;
  private legBest = Infinity;
  private legT = 0;
  private stalls = 0;
  private best = Infinity;
  private stuckFor: Vec3 = { x: 0, y: 0, z: 0 };
  private stuckT = 0;
  private noRouteUntil = -Infinity;

  status(now: number): 'asking' | 'walking' | null {
    return now - this.at > INDOORS.lapse ? null : this.route ? 'walking' : this.asker.held ? 'asking' : null;
  }

  step(ctx: SimContext, host: IndoorHost, aim: Vec3, unreachableTime: number): IndoorDecision {
    const phys = ctx.physics, now = ctx.time;
    if (now - this.at > INDOORS.lapse) this.resetSession(aim);
    this.at = now;

    const room = host.room;
    const meIn = room ? !!host.admitted : underRoof(phys, host.pos);
    const aimIn = !!room || underRoof(phys, aim);
    const open = openTo(phys, host.pos, aim);
    const leaving = meIn && !aimIn && !open;

    if (room) {
      // Only a pressing blade may enter. An accepted path up the stairs survives a change of places.
      const threshold = Math.abs(host.pos.y - aim.y) < INDOORS.floorTolerance &&
        host.pos.x >= room.min.x - R && host.pos.x <= room.max.x + R && host.pos.z >= room.min.z - R && host.pos.z <= room.max.z + R;
      if (!meIn && !host.mayClose && threshold) {
        this.drop(host);
        return { kind: 'hold' };
      }
    } else if (!meIn && aimIn) {
      const { total, inside } = host.countOccupants(now);
      if (inside >= INDOORS.maxRouted) {
        // Building is already full: drop any in-flight route too and hold outside (Row 3's `full` is true)
        this.drop(host);
        this.noRouteUntil = now + INDOORS.noRouteCd;
        return { kind: 'hold' };
      }
      if (this.route === null && total >= INDOORS.maxRouted) {
        // 3 reds are already inside or routing in: don't start a 4th route, keep moving outside
        this.drop(host);
        this.noRouteUntil = now + INDOORS.noRouteCd;
        return { kind: 'pass' };
      }
    }

    const beside = distXZ(host.pos, aim) <= INDOORS.beside && Math.abs(host.pos.y - aim.y) <= INDOORS.besideDy && open;
    if ((!host.mayClose && !leaving && !(room && this.route)) || beside) {
      this.drop(host);
      return { kind: 'pass' };
    }

    // Hold noProgress while an answer is pending so under-balcony overheadRate doesn't drop pursuit
    if (now >= this.noRouteUntil && (this.asker.held === null || now - this.askedAt < unreachableTime)) host.keepProgress();

    if (this.route === null) {
      const d = dist3(host.pos, aim);
      if (this.best === Infinity || dist3(this.stuckFor, aim) > INDOORS.reaskAimMove) {
        this.best = d;
        this.stuckFor = { ...aim };
      }
      const nearer = d <= this.best - INDOORS.nearer;
      if (nearer) this.best = d;
      this.stuckT = nearer && !host.following ? 0 : this.stuckT + ctx.dt;
    }

    const stuckLim = leaving ? INDOORS.outStuckSec : INDOORS.stuckSec;
    if (this.asker.held !== null || (this.route !== null ? dist3(this.aim, aim) > INDOORS.reaskAimMove : this.stuckT >= stuckLim)) {
      this.ask(ctx, host, aim, leaving, open);
    }
    return this.route !== null ? this.walk(ctx, host, this.route, leaving) : { kind: 'pass' };
  }

  private resetSession(aim: Vec3): void {
    this.asker = newWayAsker();
    this.askedFor = { ...aim };
    this.aim = { ...aim };
    this.route = null;
    this.idx = 0;
    this.legBest = Infinity;
    this.legT = 0;
    this.stalls = 0;
    this.best = Infinity;
    this.stuckFor = { ...aim };
    this.stuckT = 0;
  }

  private drop(host: IndoorHost): void {
    if (this.route !== null) host.onDrop();
    this.route = null;
    this.asker.held = null;
    this.best = Infinity;
    this.stuckT = 0;
    this.stalls = 0;
  }

  private noWay(host: IndoorHost, now: number, leaving: boolean): void {
    this.drop(host);
    this.stuckT = leaving ? INDOORS.outStuckSec : INDOORS.stuckSec;
    this.noRouteUntil = now + (leaving ? INDOORS.outNoRouteCd : INDOORS.noRouteCd);
  }

  private ask(ctx: SimContext, host: IndoorHost, aim: Vec3, leaving: boolean, open: boolean): void {
    const phys = ctx.physics, now = ctx.time, fresh = this.asker.held === null;
    if (fresh) {
      if (now < this.noRouteUntil || !host.grounded) return;
      if (this.route === null && !leaving && host.climbingApproaching) return;
      if (!host.room && !leaving && host.countOccupants(now).total >= INDOORS.maxRouted) {
        this.noRouteUntil = now + INDOORS.noRouteCd;
        return;
      }
    }
    if (!indoorTicket(phys, this, now)) return;
    const to = { x: aim.x, y: groundTopY(phys, aim.x, aim.z, aim.y + MOVE.stepHeight), z: aim.z };
    if (fresh) {
      if (this.route === null && open && canWalk(phys, host.pos, to)) {
        this.best = Infinity;
        this.stuckT = 0;
        return;
      }
      this.askedAt = now;
      this.askedFor = { ...aim };
    }
    const r = wayOnFoot(this.asker, (this.planner ??= indoorPlanner(phys)), host.pos, to, now, GRID.stairRise + 0.1);
    if (r === 'unknown') {
      if (now - this.askedAt >= INDOORS.askMax) this.noWay(host, now, leaving);
      return;
    }
    if (r === 'none' || r === 'unproven') return this.noWay(host, now, leaving);
    let k = Math.min(r.length - 1, INDOORS.joinAhead);
    while (k >= 0 && !(Math.abs(r[k].y - host.pos.y) <= INDOORS.besideDy && distXZ(r[k], host.pos) <= WAY.leg && mayWalk(phys, host.pos, [r[k]], host.limits))) k--;
    if (k < 0) {
      if (++this.stalls >= INDOORS.stalls) this.noWay(host, now, leaving);
      return;
    }
    const route = r.slice(k);
    if (!mayWalk(phys, host.pos, route, host.limits)) return this.noWay(host, now, leaving);
    this.route = route;
    this.idx = 0;
    this.aim = { ...this.askedFor };
    this.legBest = Infinity;
    this.legT = 0;
    this.best = Infinity;
    this.stuckT = 0;
    host.onRouteStart();
  }

  private walk(ctx: SimContext, host: IndoorHost, route: readonly Vec3[], leaving: boolean): IndoorDecision {
    while (this.idx < route.length && distXZ(host.pos, route[this.idx]) <= INDOORS.arrive && Math.abs(host.pos.y - route[this.idx].y) <= INDOORS.besideDy) {
      this.idx++;
      this.legBest = Infinity;
      this.legT = 0;
    }
    if (this.idx >= route.length) {
      this.drop(host);
      return { kind: 'pass' };
    }
    const wp = route[this.idx], d = distXZ(host.pos, wp);
    if (d < this.legBest - 0.1) {
      this.legBest = d;
      this.legT = 0;
    } else this.legT += ctx.dt;
    if (this.legT > INDOORS.legStall) {
      const stalls = this.stalls + 1;
      if (stalls >= INDOORS.stalls) this.noWay(host, ctx.time, leaving);
      else {
        this.drop(host);
        this.stalls = stalls;
        this.stuckT = leaving ? INDOORS.outStuckSec : INDOORS.stuckSec;
      }
      return { kind: 'pass' };
    }
    const from = this.idx > 0 ? route[this.idx - 1] : host.pos;
    return { kind: 'walk', wp, stair: Math.abs(wp.y - from.y) > MOVE.stepHeight };
  }
}
