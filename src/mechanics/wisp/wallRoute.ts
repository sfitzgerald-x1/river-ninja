// GHOST WALL-BYPASS ROUTING VIA THE SHARED GROUND PLANNER (`wayOnFoot` / `footPlanner`):
// Used ONLY when all four conditions hold (Lead e4be6b09):
//   1. The ghost belongs to a battle with acts (`battleOf(level, groupId)?.acts?.length`),
//   2. It is alert and hovering,
//   3. It has had no line of sight to the player for >= 0.5 s, AND
//   4. Its straight-line drift toward the player (or sightTarget) is blocked.
// Reuses the reds' `footPlanner` (`gentle = true`, exact ninja body radius/height matching `WISP.radius`/`WISP.height`),
// limits all ghosts together to at most ONE `wayOnFoot` call per simulation step, caps `'unknown'` waits at 1.5 s with
// a 2.0 s back-off on failure, and clears `held` whenever it stops asking.
import type { Actor, SimContext } from '../../core/contract';
import { distXZ, forwardFromYaw, wrapAngle, type Vec3 } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { GRID } from '../bandit/groundPath';
import { footPlanner } from '../enemies/wayHome';
import { inArena } from '../shared/battle';
import { inPicture } from '../shared/perception';
import { yawToward } from '../shared/targeting';
import { newWayAsker, wayOnFoot, type WayAsker, type WayPlanner } from '../shared/wayOnFoot';
import { chargeIsClear, ghostSpotOk, WISP, type WispHost } from './wisp';

const ASK_MAX = 1.5; // s: max time spent waiting on 'unknown' before backing off
const BACKOFF = 2.0; // s: initial cooldown after timeout / 'none' / 'unproven'
const BACKOFF_MAX = 16.0; // s: cap for exponential backoff on the same unreachable goal
const REPLAN_PLAYER_MOVE = 3.0; // m: drop cached route / reset backoff if player moves this far
const WAYPOINT_REACH = 0.35; // m: reach corner/gate waypoint before turning (matches WISP.radius)

/** Shared per-PhysicsWorld ghost ticket: at most ONE ghost asks `wayOnFoot` every 3 ticks (leaves reds unstarved).
 *  Each ghost keeps its own `footPlanner(phys)` instance (lazy, created only when blocked) so 7 simultaneous ghosts
 *  never evict each other from `GRID.openSlots` (3), while still sharing the same `PhysicsWorld` cell cache & gentle budget. */
const LAST_ASK_TIME = new WeakMap<PhysicsWorld, number>();
const LAST_RISE_TIME = new WeakMap<PhysicsWorld, number>();
const GHOST_ASK_GAP = 0.05; // s (3 ticks at 60 Hz): leaves 2 of 3 steps completely free for reds

export class GhostWallRouter {
  private planner: WayPlanner | null = null;
  private plannerPhys: PhysicsWorld | null = null;
  private held: { from: Vec3; to: Vec3; since: number; asker: WayAsker } | null = null;
  private route: Vec3[] | null = null;
  private idx = 0;
  private goal: Vec3 | null = null;
  private backoffUntil = -Infinity;
  private backoffDur = BACKOFF;
  private failGoal: Vec3 | null = null;
  private tracking: Vec3 | null = null;
  private steer: Vec3 | null = null;
  private nearest = Infinity;
  private stuck = 0;
  /** Counter: how many times a route was obtained and followed (0 on open ground / non-act battles). */
  uses = 0;
  /** Counter: how many `wayOnFoot` calls were issued by this ghost. */
  asks = 0;
  /** Counter: how many distinct search attempts (held queries) were started. */
  attempts = 0;

  clear(): void {
    this.held = null;
    this.route = null;
    this.idx = 0;
    this.goal = null;
    this.backoffDur = BACKOFF;
    this.backoffUntil = -Infinity;
    this.failGoal = null;
  }

  /** True while a foot-route search is pending or a route is actively being followed. */
  active(): boolean {
    return this.held !== null || this.route !== null;
  }

  /** True when the route planner has answered no/timed out and is currently backing off (no way found). */
  failed(now: number): boolean {
    return !this.active() && now < this.backoffUntil;
  }

  /** Blind wraith only. Foot routes round a cylinder; the ghost's sweep must clear its whole box.
   *  Shift a clipped point to the nearest face, leaving room for the waypoint arrival tolerance. */
  blindStep(ctx: SimContext, pos: Vec3, target: Vec3): Vec3 | 'stalled' | null {
    if (this.steer && this.route?.[this.idx] === this.tracking && distXZ(pos, this.steer) <= WAYPOINT_REACH) this.idx++;
    const wp = this.step(ctx, pos, target);
    if (!wp) return null;
    if (wp !== this.tracking) {
      this.steer = null;
      const r = WISP.radius + 0.002, wide = r + 0.5; // as in clearOf
      const { x, y, z } = wp;
      for (const { box: { min, max }, shape } of ctx.physics.querySolids({
        min: { x: x - wide, y: y + WISP.overStep, z: z - wide }, max: { x: x + wide, y: y + WISP.height - 0.05, z: z + wide },
      })) {
        if (shape !== 'cylinder' || x + r <= min.x || x - r >= max.x || z + r <= min.z || z - r >= max.z) continue;
        const m = r + WAYPOINT_REACH;
        const sx = x - min.x < max.x - x ? min.x - m : max.x + m;
        const sz = z - min.z < max.z - z ? min.z - m : max.z + m;
        this.steer = Math.abs(sx - x) < Math.abs(sz - z) ? { x: sx, y, z } : { x, y, z: sz };
        break;
      }
      this.tracking = wp;
      this.nearest = Infinity;
    }
    const distance = distXZ(pos, this.steer ?? wp);
    if (distance < this.nearest - 0.1) {
      this.nearest = distance;
      this.stuck = 0;
    } else if ((this.stuck += ctx.dt) >= 3 - 1e-9) {
      this.clear();
      this.backoffUntil = ctx.time + BACKOFF;
      this.failGoal = { ...target };
      return 'stalled';
    }
    return this.steer ?? wp;
  }

  /**
   * Advance or request a foot route from `pos` to `target`.
   * Returns the next waypoint `Vec3` to drift toward, or `null` when no route is active yet (caller falls back).
   */
  step(ctx: SimContext, pos: Vec3, target: Vec3): Vec3 | null {
    // 0. Same-floor gate (Lead 4fbc192c): ground planner only serves same-floor walls (<= GRID.stairRise vertical gap)
    if (Math.abs(target.y - pos.y) > GRID.stairRise) {
      this.held = null;
      return null;
    }

    // 1. Follow an existing route if still valid for `target`
    if (this.route) {
      if (this.goal && distXZ(this.goal, target) > REPLAN_PLAYER_MOVE) {
        this.clear();
      } else {
        while (this.idx < this.route.length && distXZ(pos, this.route[this.idx]) <= WAYPOINT_REACH) this.idx++;
        if (this.idx < this.route.length) return this.route[this.idx];
        this.clear();
      }
    }

    // 2. Exponential backoff window after timeout / 'none' / 'unproven' (resets if player moved > 3 m)
    if (this.failGoal && distXZ(this.failGoal, target) > REPLAN_PLAYER_MOVE) {
      this.backoffDur = BACKOFF;
      this.backoffUntil = -Infinity;
      this.failGoal = null;
    }
    if (ctx.time < this.backoffUntil) {
      this.held = null;
      return null;
    }

    // 3. Shared per-step ticket (at most one ghost every 3 ticks so reds are never starved)
    const last = LAST_ASK_TIME.get(ctx.physics);
    if (last !== undefined && ctx.time - last < GHOST_ASK_GAP - 1e-9) return null;
    LAST_ASK_TIME.set(ctx.physics, ctx.time);

    if (this.plannerPhys !== ctx.physics || !this.planner) {
      this.plannerPhys = ctx.physics;
      this.planner = footPlanner(ctx.physics);
    }

    if (!this.held) {
      this.held = { from: { ...pos }, to: { ...target }, since: ctx.time, asker: newWayAsker() };
      this.attempts++;
    }
    const h = this.held;
    this.asks++;
    let r = wayOnFoot(h.asker, this.planner, h.from, h.to, ctx.time, GRID.stairRise + 0.1);
    if (r === 'unknown') {
      if (ctx.time - h.since < ASK_MAX) return null;
      r = 'unproven';
    }
    this.held = null;
    if (typeof r === 'string' || r.length === 0) {
      this.backoffUntil = ctx.time + this.backoffDur;
      this.backoffDur = Math.min(BACKOFF_MAX, this.backoffDur * 2);
      this.failGoal = { ...target };
      return null;
    }
    this.backoffDur = BACKOFF;
    this.failGoal = null;
    this.route = [...r];
    this.idx = 0;
    this.goal = { ...target };
    this.uses++;
    while (this.idx < this.route.length && distXZ(pos, this.route[this.idx]) <= WAYPOINT_REACH) this.idx++;
    return this.idx < this.route.length ? this.route[this.idx] : null;
  }
}

/** Bounded search (<= 320 physics probes, at most 1 ghost per step) for a valid `inArena` rising place on the player's
 *  level (|dy| <= 1.2 m) with clear LOS and a valid `chargeIsClear` lane to `player.pos`.
 *  `attempt === 1` prefers spots inside `inPicture`; `attempt >= 2` (or fallback) picks nearest his picture's centre. */
export function findLevelRiseSpot(
  ctx: SimContext,
  host: WispHost,
  member: object,
  player: Actor,
  attempt: number,
  maxProbes = 320,
): { spot: Vec3 | null; probes: number; deferred?: boolean } {
  const lastRise = LAST_RISE_TIME.get(ctx.physics);
  if (lastRise !== undefined && Math.abs(lastRise - ctx.time) < 1e-9) return { spot: null, probes: 0, deferred: true };
  LAST_RISE_TIME.set(ctx.physics, ctx.time);
  const camYaw = ctx.input.cameraYaw;
  let probes = 0;
  let bestInPic: Vec3 | null = null, bestInPicAng = Infinity;
  let bestAny: Vec3 | null = null, bestAnyAng = Infinity;

  for (const r of [4.8, 6.4, 3.6]) {
    for (let k = 0; k < 12; k++) {
      if (probes >= maxProbes) return { spot: bestInPic ?? (attempt >= 2 ? bestAny : null) ?? bestAny, probes };
      const a = camYaw + ((k % 2 === 0 ? 1 : -1) * Math.ceil(k / 2) * Math.PI) / 6;
      const f = forwardFromYaw(a);
      const rx = player.pos.x + f.x * r;
      const rz = player.pos.z + f.z * r;
      if (!inArena(ctx.physics, member, rx, rz, player.pos.y)) continue;
      probes++;
      const g = ctx.physics.groundHeight(rx, rz, player.pos.y + 1.5);
      if (!Number.isFinite(g.y) || Math.abs(g.y - player.pos.y) > 1.2) continue;
      const spot: Vec3 = { x: rx, y: g.y, z: rz };
      probes += 2;
      if (!ghostSpotOk(ctx, host, spot)) continue;
      probes++;
      if (!ctx.physics.lineOfSight({ x: spot.x, y: spot.y + WISP.chest, z: spot.z }, { x: player.pos.x, y: player.pos.y + 1.0, z: player.pos.z })) continue;
      const yaw = yawToward(spot, player.pos);
      const len = distXZ(spot, player.pos) - WISP.charge.short;
      if (len < WISP.charge.minLen || len > WISP.charge.maxLen) continue;
      probes += Math.ceil(len / 0.35) + 4;
      if (!chargeIsClear(ctx, host, spot, yaw, len)) continue;
      const ang = Math.abs(wrapAngle(yawToward(player.pos, spot) - camYaw));
      probes++;
      if (inPicture(ctx, { x: spot.x, y: spot.y + WISP.chest, z: spot.z })) {
        if (ang < bestInPicAng) { bestInPicAng = ang; bestInPic = spot; }
        if (attempt === 1) return { spot: bestInPic, probes };
      }
      if (ang < bestAnyAng) { bestAnyAng = ang; bestAny = spot; }
    }
  }
  return { spot: bestInPic ?? bestAny, probes };
}
