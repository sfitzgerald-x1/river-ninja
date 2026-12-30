// WATCH RONIN LEAPS & 3D MULTI-FLOOR STAIR CHASE (`Battle.wandererLeaps`; Captain f625173c / 8c5226c5, Mechanics Lead f5e405c3):
// Active ONLY for the single wanderer whose id matches `battle.wandererLeaps?.id`. Every other wanderer never allocates
// or runs anything here (even in a battle that carries the knight's `Battle.leaps`).
// While the player stays on the same floor (`|floor.y - pos.y| <= levelTol`), nothing here runs either: gallery fights stay
// bit-for-bit identical. Once the player's last grounded floor is on another level, an incremental 3D layered A* (keyed by
// `(ix, iz, iy)` and stepping via `groundHeight(nx, nz, cur.y + stepUp)` so arbitrary stacked spiral floors at any height work
// even 27 m above terrain) walks intact flights and leaps marked breaks both ways with a 1.0 s crouch, 0.55 s parabolic flight
// (every frame `isFree`), safe landing (`playerClear >= 2.0 m`, >= 0.9 m x 1.0 m floor), zero landing damage, and 0.8 s postAttackHold.
import type { AnimState, SimContext } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { clamp, dist3, distXZ, type Box3, type Vec3 } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { battleOf, onGround } from '../shared/battle';
import { arriveOnCap } from '../shared/kinematics';
import { passesThroughBodies } from '../shared/separation';
import { yawToward } from '../shared/targeting';
import { MOVE, NINJA } from '../shared/tuning';
import { hazardAt, STEER } from '../enemies';
import { WANDERER as W, WANDERER_AI as AI } from './tuning';

const R = BODY_SIZE.ninja.radius;
const H = BODY_SIZE.ninja.height;

export interface WandererLeapMark { readonly low: Vec3; readonly high: Vec3 }

export const WANDERER_LEAP = {
  windup: 1.0, // s crouch at take-off facing the landing (no warning, no blow)
  flight: 0.55, // s in the air
  apex: 1.2, // m above the higher end
  settle: 0.3, // s landing settle
  postAttackHold: 0.8, // s after landing before first warning may open
  playerClear: 2.0, // m min horizontal distance from player on landing
  retryWait: 1.0, // s before retrying a blocked landing
  rimStep: 0.5, // m step along rim when sliding off an occupied mark
  rimReach: 4.0, // m max slide along rim to either side
  rimHalf: 0.45, // m clear floor to either side of landing (>= 0.9 m wide)
  ledgeDepthMin: 1.0, // m clear floor along flight line (>= 1.0 m deep)
  levelTol: 1.5, // m Y diff to count as another floor
  endTol: 1.2, // m Y match of a take-off mark to the ronin's current floor
  startWithin: 0.85, // m horizontal dist to take-off mark to begin crouch
  stuck: 2.5, // s without headway toward take-off before skipping mark
  jamClose: 3.0, // s without >= 0.35 m body progress while walking before closing the jammed cell
  jamTtl: 30.0, // s a jammed walk cell stays closed before reopening
  skipFor: 4.0, // s a failed mark is deprioritised
  arrive: 0.65, // m waypoint arrival radius on multi-floor stairs
  reaskMove: 3.0, // m target move before replanning 3D stair path
  replanMinGap: 0.5, // s minimum gap between replans while player walks continuously
  cell: 0.75, // m horizontal grid spacing for 3D layered A*
  maxStepUp: 0.65, // m max riser up per 0.75 m step (handles 0.25–0.35 m spiral treads)
  maxStepDown: 0.9, // m max step down per 0.75 m step (stairs & low curbs; never sheer drops)
  expansionsPerStep: 40, // bounded A* expansions per sim step (keeps peak physics queries <= 620/step and <= 150 steps/search)
  maxExpansions: 6000, // cap per search so unreachable targets fail cleanly
  nearGoalMax: 6.5, // m max distance from an unreachable goal to accept nearest standable node without LOS
  nearLosMax: W.flee.maxRange - 0.5, // m max distance for nearest standable node with direct chest-to-chest LOS
  nearStaleExpansions: 650, // non-improving expansions before accepting a close (< 5 m) bestLos node early
  lags: [0, 0.25, 0.4] as readonly number[],
} as const;

type PlanStep =
  | { kind: 'walk'; pt: Vec3 }
  | { kind: 'leap'; mark: WandererLeapMark; from: Vec3; to: Vec3 };

interface LeapStep { mark: WandererLeapMark; from: Vec3; to: Vec3 }
interface LeapFlight { phase: 'windup' | 'flight' | 'land'; t: number; from: Vec3; to: Vec3; lag: number }

/** Parabolic flight from `a` to `b` at normalized time `f` in 0..1, peaking `apex` m above the higher end. */
export function wandererLeapPoint(a: Vec3, b: Vec3, f: number, lag: number): Vec3 {
  const top = Math.max(a.y, b.y) + WANDERER_LEAP.apex;
  const up = Math.sqrt(top - a.y);
  const s = f * (up + Math.sqrt(top - b.y)) - up;
  const g = b.y > a.y ? Math.max(0, (f - lag) / (1 - lag)) : Math.min(1, f / (1 - lag));
  return { x: a.x + (b.x - a.x) * g, y: top - s * s, z: a.z + (b.z - a.z) * g };
}

/** Return the `wandererLeaps` marks for this actor, or null when absent / belonging to another id. */
export function wandererMarksFor(ctx: SimContext, groupId: number, id: number): readonly WandererLeapMark[] | null {
  const wl = battleOf(ctx.level, groupId)?.wandererLeaps;
  return wl && wl.id === id && wl.marks.length ? wl.marks : null;
}

export interface WandererLeapHost {
  readonly id: number;
  pos: Vec3;
  vel: Vec3;
  grounded: boolean;
  wantYaw: number;
  readonly held: readonly Box3[] | null;
  offGround(ctx: SimContext, q: Vec3): boolean;
  walkTo(ctx: SimContext, wp: Vec3, speed: number, arrive: number, stair: boolean): 'moving' | 'arrived' | 'blocked';
  onLanded(ctx: SimContext, shut: boolean): void;
  onLeapCancel(): void;
}

interface SearchNode {
  key: string;
  pt: Vec3;
  g: number;
  f: number;
  parent: SearchNode | null;
  via?: { mark: WandererLeapMark; from: Vec3; to: Vec3 };
}

interface ActiveSearch {
  goal: Vec3;
  open: SearchNode[];
  bestG: Map<string, number>;
  closed: Set<string>;
  expanded: number;
  steps: number;
  bestClosed: SearchNode | null;
  bestClosedDist: number;
  bestLos: SearchNode | null;
  bestLosDist: number;
  bestLosAt: number;
}

export interface LeapSearchStats {
  maxQueriesStep: number;
  maxStepsSearch: number;
  searches: number;
  totalExpansions: number;
}

const DIRS: readonly [number, number, number][] = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
];

const nodeKey = (p: Vec3): string =>
  `${Math.round(p.x / WANDERER_LEAP.cell)},${Math.round(p.z / WANDERER_LEAP.cell)},${Math.round(p.y / 1.2)}`;

const isStandable = (phys: SimContext['physics'], pt: Vec3): boolean =>
  phys.isFree(bodyBox({ pos: { x: pt.x, y: pt.y + MOVE.stepHeight + 0.02, z: pt.z }, radius: R * 0.85, height: H - MOVE.stepHeight - 0.05 }));

export class WandererLeaper {
  private leap: LeapFlight | null = null;
  private floor: Vec3 | null = null;
  private goalLeap: LeapStep | null = null;
  private askAt = -Infinity;
  private stuckT = 0;
  private readonly skip = new Map<WandererLeapMark, number>();

  private search: ActiveSearch | null = null;
  private plan: PlanStep[] | null = null;
  private planIdx = 0;
  private planAim: Vec3 | null = null;
  private planAt = -Infinity;
  private planPartial = false;
  private unstandable: { at: Vec3; since: number; near: Vec3; holding: boolean } | null = null;
  private noPlanAt = -Infinity;
  private noPlanFor: Vec3 | null = null;
  private stats: LeapSearchStats = { maxQueriesStep: 0, maxStepsSearch: 0, searches: 0, totalExpansions: 0 };
  /** Walk-cells temporarily closed after making no body progress for jamClose s (zero cost when empty). */
  private closedCells = new Map<string, number>();
  private progressPos: Vec3 | null = null;
  private progressT = 0;

  inMotion(): boolean {
    return this.leap !== null;
  }

  crouching(): boolean {
    return this.leap?.phase === 'windup';
  }

  airborne(): boolean {
    return this.leap?.phase === 'flight';
  }

  /** Non-null when holding at the nearest standable node to an unstandable player position (e.g. narrow collapse walk or low stair pocket). */
  holdingUnstandable(): { at: Vec3; since: number } | null {
    const u = this.unstandable;
    return u && u.holding ? { at: u.at, since: u.since } : null;
  }

  /** Cancel an in-progress crouch (e.g. struck by blade or shuriken during windup) without moving the actor. */
  cancelWindup(): void {
    if (this.leap?.phase === 'windup') {
      this.leap = null;
      this.stuckT = 0;
    }
  }

  searchStats(): Readonly<LeapSearchStats> {
    return this.stats;
  }

  /** Run the exact same 3D A* to completion from `host.pos` to `at` (for reachability verification). */
  canReach(ctx: SimContext, host: WandererLeapHost, marks: readonly WandererLeapMark[], at: Vec3): boolean {
    this.reset();
    for (let i = 0; i < Math.ceil(WANDERER_LEAP.maxExpansions / WANDERER_LEAP.expansionsPerStep) + 2; i++) {
      this.stepSearch(ctx, host, marks, at);
      if (this.plan) return true;
      if (!this.search) return false;
    }
    return false;
  }

  anim(): AnimState | null {
    const l = this.leap;
    if (!l) return null;
    if (l.phase === 'windup') return 'crouch';
    if (l.phase === 'land') return 'land';
    return l.t < WANDERER_LEAP.flight * 0.5 ? 'jump' : 'fall';
  }

  reset(): void {
    this.leap = null;
    this.floor = null;
    this.goalLeap = null;
    this.askAt = -Infinity;
    this.stuckT = 0;
    this.progressPos = null;
    this.progressT = 0;
    this.skip.clear();
    this.closedCells.clear();
    this.unstandable = null;
    this.clearPlan();
  }

  private clearPlan(): void {
    this.search = null;
    this.plan = null;
    this.planIdx = 0;
    this.planAim = null;
    this.planPartial = false;
  }

  /** Step active crouch, parabolic flight, or landing settle. True while motion owns the step. */
  stepMotion(ctx: SimContext, host: WandererLeapHost, canContinue: boolean, marks: readonly WandererLeapMark[] | null): boolean {
    const l = this.leap;
    if (!l) return false;
    l.t += ctx.dt;
    if (l.phase === 'land') {
      host.vel.x = host.vel.z = 0;
      if (l.t >= WANDERER_LEAP.settle - 1e-9) this.leap = null;
      return true;
    }
    if (l.phase === 'windup') {
      host.vel.x = host.vel.z = 0;
      const g = this.goalLeap;
      if (!canContinue || !host.grounded || !g || !marks || !this.floor) {
        this.leap = null;
        host.onLeapCancel();
        return true;
      }
      host.wantYaw = yawToward(host.pos, l.to);
      if (l.t < WANDERER_LEAP.windup - 1e-9) return true;
      const land = this.pickLand(ctx, host, g, true);
      if (!land) {
        this.leap = null;
        this.askAt = ctx.time + WANDERER_LEAP.retryWait;
        this.skipMark(ctx, g);
        return true;
      }
      this.leap = { phase: 'flight', t: 0, from: { ...host.pos }, ...land };
      return true;
    }
    // phase === 'flight': parabolic curve, live solid check every frame
    const f = clamp(l.t / WANDERER_LEAP.flight, 0, 1);
    const next = wandererLeapPoint(l.from, l.to, f, l.lag);
    const shut = !ctx.physics.isFree(bodyBox({ pos: { x: next.x, y: next.y + 0.05, z: next.z }, radius: R, height: H - 0.1 }));
    if (!shut) {
      host.vel = { x: (next.x - host.pos.x) / ctx.dt, y: (next.y - host.pos.y) / ctx.dt, z: (next.z - host.pos.z) / ctx.dt };
      host.grounded = false;
      host.pos = next;
      if (l.t < WANDERER_LEAP.flight - 1e-9) return true;
    }
    host.vel = { x: 0, y: 0, z: 0 };
    this.leap = shut ? null : { ...l, phase: 'land', t: 0 };
    if (!shut) host.grounded = !arriveOnCap(ctx.physics, host.pos.x, host.pos.y, host.pos.z, R, H);
    this.goalLeap = null;
    this.stuckT = 0;
    this.noPlanAt = -Infinity;
    this.noPlanFor = null;
    if (this.plan && this.planIdx < this.plan.length && this.plan[this.planIdx].kind === 'leap') this.planIdx++;
    host.onLanded(ctx, shut);
    return true;
  }

  /** Step 3D multi-floor chase / leap approach when the player's last grounded floor is on another level.
   *  Returns true if this step's movement was decided here; false leaves normal wanderer combat untouched. */
  stepChase(ctx: SimContext, host: WandererLeapHost, marks: readonly WandererLeapMark[], targetPos: Vec3 | null): boolean {
    const p = ctx.player;
    if (p?.alive() && !host.offGround(ctx, p.pos)) {
      if (p.view().grounded) {
        this.floor = { ...p.pos };
      } else if (Math.abs(p.vel.y) < 0.05) {
        // Standing on a narrow ledge whose exact center sits slightly off a disc rim
        for (const [ox, oz] of [[0, 0], [0.25, 0], [-0.25, 0], [0, 0.25], [0, -0.25]]) {
          const gy = ctx.physics.groundHeight(p.pos.x + ox, p.pos.z + oz, p.pos.y + 0.4).y;
          if (Math.abs(gy - p.pos.y) <= 0.5) { this.floor = { ...p.pos }; break; }
        }
      }
    } else if (targetPos && !this.floor && !host.offGround(ctx, targetPos)) {
      const gy = ctx.physics.groundHeight(targetPos.x, targetPos.z, targetPos.y + 0.4).y;
      if (Math.abs(gy - targetPos.y) <= 0.5) this.floor = { x: targetPos.x, y: gy, z: targetPos.z };
    }
    const at = this.floor;
    if (!at || host.offGround(ctx, at)) {
      this.goalLeap = null;
      this.stuckT = 0;
      this.unstandable = null;
      this.clearPlan();
      return false;
    }
    const standableGoal = isStandable(ctx.physics, at);
    // Keep same-floor standable gallery fights untouched; enter for other floors, unstandable spots, or an already-active partial hold
    const exitTol = this.plan ? 0.45 : WANDERER_LEAP.levelTol;
    const sameFloor = Math.abs(at.y - host.pos.y) <= exitTol;
    if (standableGoal && sameFloor && !this.unstandable) {
      this.goalLeap = null;
      this.stuckT = 0;
      this.clearPlan();
      return false;
    }
    // If the player moved >= 1.5 m off an unstandable spot onto open standable ground on our floor, drop the hold so he uses his blade
    if (this.unstandable && standableGoal && sameFloor && dist3(this.unstandable.at, at) > 1.0 && distXZ(host.pos, at) <= 6.0 && ctx.physics.lineOfSight({ x: host.pos.x, y: host.pos.y + 1.1, z: host.pos.z }, { x: at.x, y: at.y + 1.1, z: at.z })) {
      this.unstandable = null;
      this.goalLeap = null;
      this.stuckT = 0;
      this.clearPlan();
      return false;
    }
    if (!host.grounded) return false;

    // Already holding at the nearest standable node to this unstandable spot: hand to combat() so his existing throw fires.
    if (this.unstandable?.holding && !this.plan && !this.search) {
      if (dist3(this.unstandable.at, at) <= WANDERER_LEAP.reaskMove && dist3(host.pos, this.unstandable.near) <= 2.0) {
        this.unstandable.at = { ...at };
        return false;
      }
      this.unstandable.holding = false;
    }

    // Keep or refresh 3D stair + leap plan toward `at` (avoid resetting an in-progress search while player walks)
    const stale = !this.planAim || (dist3(this.planAim, at) > WANDERER_LEAP.reaskMove && ctx.time - this.planAt >= WANDERER_LEAP.replanMinGap);
    const failedHere = this.noPlanFor !== null && dist3(this.noPlanFor, at) <= WANDERER_LEAP.reaskMove && ctx.time - this.noPlanAt < 4.0;
    if ((this.search !== null || !this.plan || stale) && !failedHere) {
      this.stepSearch(ctx, host, marks, at);
    }

    if (!this.plan || this.planIdx >= this.plan.length) {
      // Only hold while an incremental search is still running; once a search finishes (either already holding at bestClosed
      // or truly unreachable with no way), return false so wanderer.ts runs combat()/search().
      if (this.search !== null) {
        host.wantYaw = yawToward(host.pos, at);
        return true;
      }
      return false;
    }

    // Advance arrived walk waypoints (tighten final waypoint on partial bestLos plans so he doesn't stop behind a post)
    while (this.planIdx < this.plan.length) {
      const step = this.plan[this.planIdx];
      if (step.kind !== 'walk') break;
      const rad = this.planPartial && this.planIdx === this.plan.length - 1 ? 0.25 : WANDERER_LEAP.arrive;
      if (distXZ(host.pos, step.pt) <= rad && Math.abs(host.pos.y - step.pt.y) <= 1.0) this.planIdx++;
      else break;
    }
    if (this.planIdx >= this.plan.length) {
      if (this.planPartial && this.unstandable) {
        this.unstandable.holding = true;
        this.unstandable.at = { ...at };
      }
      this.clearPlan();
      if (this.closedCells.size > 0) this.closedCells.clear();
      this.progressPos = null;
      this.progressT = 0;
      return false;
    }

    const cur = this.plan[this.planIdx];
    if (cur.kind === 'walk') {
      const prev = this.planIdx > 0 && this.plan[this.planIdx - 1].kind === 'walk' ? (this.plan[this.planIdx - 1] as { kind: 'walk'; pt: Vec3 }).pt : host.pos;
      const stair = Math.abs(cur.pt.y - prev.y) > MOVE.stepHeight * 0.5 || Math.abs(cur.pt.y - host.pos.y) > MOVE.stepHeight * 0.5;
      const rad = this.planPartial && this.planIdx === this.plan.length - 1 ? 0.25 : WANDERER_LEAP.arrive;
      const r = host.walkTo(ctx, cur.pt, W.chaseSpeed, rad, stair);
      if (!this.progressPos || dist3(host.pos, this.progressPos) >= 0.35) {
        this.progressPos = { ...host.pos };
        this.progressT = 0;
      } else {
        this.progressT += ctx.dt;
      }
      if (this.progressT >= WANDERER_LEAP.jamClose) {
        // cur.pt is the next unreached waypoint (arrived cells were already advanced above), i.e. the cell he cannot enter
        this.closedCells.set(nodeKey(cur.pt), ctx.time + WANDERER_LEAP.jamTtl);
        this.stuckT = 0;
        this.progressT = 0;
        this.progressPos = null;
        this.clearPlan();
        return true;
      }
      this.stuckT = r !== 'moving' || Math.hypot(host.vel.x, host.vel.z) < 0.25 ? this.stuckT + ctx.dt : 0;
      if (this.stuckT > WANDERER_LEAP.stuck) {
        this.stuckT = 0;
        this.clearPlan();
      }
      return true;
    }
    this.progressPos = null;
    this.progressT = 0;

    // cur.kind === 'leap': walk to take-off `cur.from`, then crouch & leap to `cur.to`
    const g: LeapStep = { mark: cur.mark, from: cur.from, to: cur.to };
    this.goalLeap = g;
    const d = distXZ(host.pos, g.from), dy = Math.abs(host.pos.y - g.from.y);
    const close = d <= 0.15 && dy <= WANDERER_LEAP.endTol;
    if (d <= WANDERER_LEAP.startWithin && dy <= WANDERER_LEAP.endTol && ctx.time >= this.askAt - 1e-9) {
      const land = this.pickLand(ctx, host, g, close);
      if (land) {
        this.leap = { phase: 'windup', t: 0, from: { ...host.pos }, ...land };
        host.vel.x = host.vel.z = 0;
        host.wantYaw = yawToward(host.pos, land.to);
        return true;
      }
      if (close) {
        this.askAt = ctx.time + WANDERER_LEAP.retryWait;
        this.skipMark(ctx, g);
        return true;
      }
    }
    if (d <= 0.12 && dy <= WANDERER_LEAP.endTol) {
      host.wantYaw = yawToward(host.pos, g.to);
      return true;
    }
    const r = host.walkTo(ctx, g.from, W.chaseSpeed, 0.1, Math.abs(g.from.y - host.pos.y) > MOVE.stepHeight * 0.5);
    this.stuckT = !close && (r !== 'moving' || Math.hypot(host.vel.x, host.vel.z) < 0.25) ? this.stuckT + ctx.dt : 0;
    if (this.stuckT > WANDERER_LEAP.stuck) this.skipMark(ctx, g);
    return true;
  }

  /** Incremental 3D layered A*: walks intact stairs at any height and jumps across marked breaks as graph edges. */
  private stepSearch(ctx: SimContext, host: WandererLeapHost, marks: readonly WandererLeapMark[], at: Vec3): void {
    const phys = ctx.physics;
    let queries = 0;
    const gh = phys.groundHeight(at.x, at.z, at.y + 0.4).y;
    queries++;
    const to = Number.isFinite(gh) && Math.abs(gh - at.y) <= 0.5 ? { x: at.x, y: gh, z: at.z } : { ...at };
    if (!this.search) {
      const startPt = { x: host.pos.x, y: phys.groundHeight(host.pos.x, host.pos.z, host.pos.y + 0.4).y, z: host.pos.z };
      queries++;
      const k0 = nodeKey(startPt);
      const h0 = dist3(startPt, to);
      const root: SearchNode = { key: k0, pt: startPt, g: 0, f: h0, parent: null };
      this.search = {
        goal: to,
        open: [root],
        bestG: new Map([[k0, 0]]),
        closed: new Set(),
        expanded: 0,
        steps: 0,
        bestClosed: null,
        bestClosedDist: Infinity,
        bestLos: null,
        bestLosDist: Infinity,
        bestLosAt: 0,
      };
      this.stats.searches++;
    }
    const s = this.search;
    s.steps++;
    if (s.steps > this.stats.maxStepsSearch) this.stats.maxStepsSearch = s.steps;
    const cell = WANDERER_LEAP.cell;
    const goalChest = { x: s.goal.x, y: s.goal.y + 1.1, z: s.goal.z };
    const goalMid = { x: s.goal.x, y: s.goal.y + 0.9, z: s.goal.z };
    for (let iter = 0; iter < WANDERER_LEAP.expansionsPerStep && s.open.length && s.expanded < WANDERER_LEAP.maxExpansions; iter++) {
      // Pop lowest f
      let bi = 0;
      for (let i = 1; i < s.open.length; i++) if (s.open[i].f < s.open[bi].f) bi = i;
      const cur = s.open[bi];
      s.open[bi] = s.open[s.open.length - 1];
      s.open.pop();
      if (s.closed.has(cur.key)) {
        iter--;
        continue;
      }
      s.closed.add(cur.key);
      s.expanded++;
      this.stats.totalExpansions++;

      if (distXZ(cur.pt, s.goal) <= cell * 1.4 && Math.abs(cur.pt.y - s.goal.y) <= WANDERER_LEAP.levelTol) {
        this.plan = this.reconstruct(cur, s.goal);
        this.planIdx = 0;
        this.planAim = { ...s.goal };
        this.planAt = ctx.time;
        this.planPartial = false;
        this.unstandable = null;
        this.search = null;
        this.noPlanFor = null;
        if (queries > this.stats.maxQueriesStep) this.stats.maxQueriesStep = queries;
        return;
      }

      const dGoal = dist3(cur.pt, s.goal);
      if (dGoal < s.bestClosedDist - 1e-6) {
        s.bestClosedDist = dGoal;
        s.bestClosed = cur;
      }
      if (s.expanded >= 400 && dGoal <= WANDERER_LEAP.nearLosMax && dGoal < s.bestLosDist - 0.5) {
        const horiz = Math.max(0.01, distXZ(cur.pt, s.goal));
        const pitchDeg = (Math.atan2(s.goal.y + 0.9 - (cur.pt.y + AI.eyeHeight), horiz) * 180) / Math.PI;
        if (pitchDeg >= -(NINJA.visionDownDeg - 1) && pitchDeg <= AI.alertUpDeg - 1) {
          queries += 2;
          if (
            phys.lineOfSight({ x: cur.pt.x, y: cur.pt.y + 1.1, z: cur.pt.z }, goalChest) &&
            phys.lineOfSight({ x: cur.pt.x, y: cur.pt.y + AI.eyeHeight, z: cur.pt.z }, goalMid)
          ) {
            s.bestLosDist = dGoal;
            s.bestLos = cur;
            s.bestLosAt = s.expanded;
          }
        }
      }

      // Early accept once we already found a close (< 5 m) direct-LOS standable node and search stopped improving it
      if (s.bestLos && s.bestLosDist <= 5.0 && s.expanded - s.bestLosAt >= WANDERER_LEAP.nearStaleExpansions) {
        break;
      }

      // 8-connected walkable floor/stair neighbours
      for (const [dx, dz, len] of DIRS) {
        const nx = cur.pt.x + dx * cell, nz = cur.pt.z + dz * cell;
        if (host.offGround(ctx, { x: nx, y: cur.pt.y, z: nz })) continue;
        const ny = phys.groundHeight(nx, nz, cur.pt.y + WANDERER_LEAP.maxStepUp).y;
        queries++;
        if (!Number.isFinite(ny)) continue;
        const dy = ny - cur.pt.y;
        if (dy > WANDERER_LEAP.maxStepUp || dy < -WANDERER_LEAP.maxStepDown) continue;
        const np = { x: nx, y: ny, z: nz };
        const nk = nodeKey(np);
        if (s.closed.has(nk)) continue;
        if (this.closedCells.size > 0 && (this.closedCells.get(nk) ?? -Infinity) > ctx.time) continue;
        const ng = cur.g + len * cell + Math.abs(dy) * 0.5;
        if (ng >= (s.bestG.get(nk) ?? Infinity)) continue;
        queries++;
        if (!phys.isFree(bodyBox({ pos: { x: nx, y: ny + MOVE.stepHeight + 0.02, z: nz }, radius: R * 0.85, height: H - MOVE.stepHeight - 0.05 }))) continue;
        queries++;
        if (hazardAt(phys, np, 0)) continue;
        s.bestG.set(nk, ng);
        s.open.push({ key: nk, pt: np, g: ng, f: ng + dist3(np, s.goal), parent: cur });
      }

      // Marked leap edges (both directions) when near either end of a mark
      for (const mark of marks) {
        const pen = ctx.time < (this.skip.get(mark) ?? -Infinity) ? 200 : 0;
        for (const [from, dst] of [[mark.high, mark.low], [mark.low, mark.high]] as const) {
          if (distXZ(cur.pt, from) > cell * 1.8 || Math.abs(cur.pt.y - from.y) > WANDERER_LEAP.endTol) continue;
          const gy = phys.groundHeight(dst.x, dst.z, dst.y + 0.4).y;
          queries++;
          if (!Number.isFinite(gy) || Math.abs(gy - dst.y) > 0.4) continue;
          const np = { x: dst.x, y: gy, z: dst.z };
          const nk = nodeKey(np);
          if (s.closed.has(nk)) continue;
          const ng = cur.g + dist3(cur.pt, from) + 6 + pen;
          if (ng < (s.bestG.get(nk) ?? Infinity)) {
            s.bestG.set(nk, ng);
            s.open.push({ key: nk, pt: np, g: ng, f: ng + dist3(np, s.goal), parent: cur, via: { mark, from, to: np } });
          }
        }
      }
    }

    if (queries > this.stats.maxQueriesStep) this.stats.maxQueriesStep = queries;
    const earlyNear = s.bestLos !== null && s.bestLosDist <= 5.0 && s.expanded - s.bestLosAt >= WANDERER_LEAP.nearStaleExpansions;
    if (!s.open.length || s.expanded >= WANDERER_LEAP.maxExpansions || earlyNear) {
      // Prefer a standable node within throw range that has direct chest-to-chest LOS; fall back to closest node within 6.5 m.
      // If closedCells leaves no way at all, holding bestLos/bestClosed or setting noPlanFor hands to combat()/standOff (throws, never walks in place).
      const pick = s.bestLos ?? (s.bestClosed && s.bestClosedDist <= WANDERER_LEAP.nearGoalMax ? s.bestClosed : null);
      if (pick) {
        const since = this.unstandable?.since ?? ctx.time;
        const near = pick.pt;
        const alreadyThere = dist3(host.pos, near) <= 1.2;
        this.unstandable = { at: { ...at }, since, near, holding: alreadyThere };
        this.plan = alreadyThere ? null : this.reconstruct(pick, near);
        this.planIdx = 0;
        this.planAim = { ...at };
        this.planAt = ctx.time;
        this.planPartial = !alreadyThere;
        this.search = null;
        this.noPlanFor = null;
        return;
      }
      this.search = null;
      this.noPlanAt = ctx.time;
      this.noPlanFor = { ...at };
    }
  }

  private reconstruct(end: SearchNode, goal: Vec3): PlanStep[] {
    const chain: SearchNode[] = [];
    for (let n: SearchNode | null = end; n; n = n.parent) chain.push(n);
    chain.reverse();
    const out: PlanStep[] = [];
    for (let i = 1; i < chain.length; i++) {
      const n = chain[i];
      if (n.via) out.push({ kind: 'leap', ...n.via });
      else out.push({ kind: 'walk', pt: n.pt });
    }
    out.push({ kind: 'walk', pt: goal });
    return out;
  }

  private skipMark(ctx: SimContext, g: LeapStep): void {
    this.skip.set(g.mark, ctx.time + WANDERER_LEAP.skipFor);
    this.goalLeap = null;
    this.stuckT = 0;
    this.clearPlan();
  }

  private pickLand(ctx: SimContext, host: WandererLeapHost, g: LeapStep, near: boolean): { to: Vec3; lag: number } | null {
    const d = distXZ(g.from, g.to);
    if (d < 1e-6) return null;
    const ux = (g.to.x - g.from.x) / d, uz = (g.to.z - g.from.z) / d;
    // First try perpendicular rim slides at the mark itself (fast path)
    for (let k = 0; k * WANDERER_LEAP.rimStep <= WANDERER_LEAP.rimReach + 1e-9; k++) {
      for (const side of k ? [1, -1] : [1]) {
        const off = side * k * WANDERER_LEAP.rimStep;
        const to = this.landOk(ctx, host, { x: g.to.x - uz * off, y: g.to.y, z: g.to.z + ux * off }, ux, uz);
        if (!to) continue;
        const lag = WANDERER_LEAP.lags.find((q) => this.flightClear(ctx, host, to, q));
        if (lag !== undefined) return { to, lag };
        if (!near && k === 0) return null;
      }
    }
    if (!near) return null;
    // Fallback when player stands right beside the landing edge: search nearby open landing deck in 2D
    for (let r = 1; r <= 6; r++) {
      const m = r * WANDERER_LEAP.rimStep;
      for (const [ox, oz] of [[m, 0], [-m, 0], [0, m], [0, -m], [m, m], [m, -m], [-m, m], [-m, -m]]) {
        const to = this.landOk(ctx, host, { x: g.to.x + ox, y: g.to.y, z: g.to.z + oz }, ux, uz);
        if (!to) continue;
        const lag = WANDERER_LEAP.lags.find((q) => this.flightClear(ctx, host, to, q));
        if (lag !== undefined) return { to, lag };
      }
    }
    return null;
  }

  private landOk(ctx: SimContext, host: WandererLeapHost, q: Vec3, ux: number, uz: number): Vec3 | null {
    if (host.held && !onGround(host.held, q.x, q.z)) return null;
    const p = ctx.player;
    if (p?.alive() && distXZ(q, p.pos) < WANDERER_LEAP.playerClear) return null;
    const y = ctx.physics.groundHeight(q.x, q.z, q.y + 0.4).y;
    if (!Number.isFinite(y) || Math.abs(y - q.y) > 0.4) return null;
    const to = { x: q.x, y: y + 0.001, z: q.z };
    if (hazardAt(ctx.physics, to, 0)) return null;
    if (!ctx.physics.isFree(bodyBox({ pos: { x: to.x, y: to.y + 0.05, z: to.z }, radius: R, height: H - 0.1 }))) return null;
    for (const o of ctx.actors) {
      if (o.id === host.id || o === p || !o.alive() || passesThroughBodies(o)) continue;
      const b = o.bounds();
      if (b.max.y > y && b.min.y < y + H && distXZ(o.pos, to) < R + (b.max.x - b.min.x) / 2 + 0.1) return null;
    }
    const w = WANDERER_LEAP.rimHalf;
    if (!this.floorAt(ctx, to.x - uz * w, y, to.z + ux * w) || !this.floorAt(ctx, to.x + uz * w, y, to.z - ux * w)) return null;
    let deep = 0;
    for (const s of [1, -1]) {
      let r = 0;
      const more = (by: number) => this.floorAt(ctx, to.x + ux * s * (r + by), y, to.z + uz * s * (r + by));
      while (r < WANDERER_LEAP.ledgeDepthMin && more(0.1)) r += 0.1;
      for (let i = 0; i < 10 && more(0.01); i++) r += 0.01;
      deep += r;
      if (deep >= WANDERER_LEAP.ledgeDepthMin - 0.04) return to;
    }
    return null;
  }

  private floorAt(ctx: SimContext, x: number, y: number, z: number): boolean {
    if (Math.abs(ctx.physics.groundHeight(x, z, y + 0.3).y - y) > 0.3) return false;
    return ctx.physics.isFree(bodyBox({ pos: { x, y: y + MOVE.stepHeight + 0.05, z }, radius: 0.02, height: 1 }));
  }

  private flightClear(ctx: SimContext, host: WandererLeapHost, to: Vec3, lag: number): boolean {
    const n = Math.ceil(WANDERER_LEAP.flight / FIXED_DT);
    for (let k = 1; k <= n; k++) {
      const q = wandererLeapPoint(host.pos, to, k / n, lag);
      if (host.offGround(ctx, q)) return false;
      if (!ctx.physics.isFree(bodyBox({ pos: { x: q.x, y: q.y + 0.05, z: q.z }, radius: R, height: H - 0.1 }))) return false;
    }
    return true;
  }
}

/** Straight-tread stair steering helper (mirrors indoorWay.ts on risers so stairs never snag). */
export function stairWish(pos: Vec3, wp: Vec3, speed: number, closed: ((from: Vec3, x: number, z: number) => boolean) | undefined): { x: number; z: number } {
  const d = distXZ(pos, wp) || 1;
  const ux = (wp.x - pos.x) / d, uz = (wp.z - pos.z) / d;
  if (closed?.(pos, pos.x + ux * STEER.probeClose, pos.z + uz * STEER.probeClose)) return { x: 0, z: 0 };
  return { x: ux * speed, z: uz * speed };
}
