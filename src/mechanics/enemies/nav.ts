// Pursuit through the parkour space (v3 stage A, plan §4): a navigation graph of standable SURFACES (the terrain and
// every solid top a ninja can stand on) and LINKS between them, each a validated manoeuvre with a cost in seconds:
//   walk  — an adjacent top within a step (≤ MOVE.stepHeight)
//   hop   — jump onto a top ≤ the hop apex − 0.15 m (kinematic arc, swept)
//   ledge — hop, hang from a top edge (≤ apex + body + MOVE.ledgeReachUp above the feet), mantle (house roofs, walls)
//   climb — a `climbable` face of any height: hop onto it, climb, mantle (v2); a climbable STRAND narrower than a body
//           (a vine, ≥ PURSUIT.strandMin wide) leads to the full-size top behind / above it (S53)
//   kickUp — wall kicks up an alley between two facing plain walls, then the ledge grab + mantle
//   drop  — step off an edge onto a surface ≤ PURSUIT.maxDrop below, never into a hazard or water
// Built once per PhysicsWorld (prepareNav at level load, else lazily on the first query) from its STATIC solids +
// terrain (no authored data; dynamic solids — a closed gate — are checked at query and commit time, S51), cached,
// deterministic. Trunks ('trunk') are never surfaces. Every link's body volumes are validated at build time against
// solids and hazards (the hop and kick arcs densely, with the same pose functions the ninja executes); the ninja
// re-validates them (and living bodies) before and during the manoeuvre.
// Routes: A* over link arrivals with a bounded amount of work per query (PURSUIT.maxExpansions expanded and
// PURSUIT.routeWork relaxed links): a query that runs out returns no route (the squad throws and retries after
// PURSUIT.noRouteRetry) — an approximation that trades completeness on huge searches for a bounded frame cost.
import { BODY_SIZE } from '../../core/contract';
import type { Solid } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { boxesOverlap, yawOf } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { onCapAt } from '../shared/kinematics';
import { MOVE, NINJA } from '../shared/tuning';
import { climbBody, CLIMB, JUMP_APEX, validateClimb, type ClimbPlan } from './climb';
import { hazardAt, JUMP_CLEARANCE, STEER } from './steer';

const R = BODY_SIZE.ninja.radius;
const H = BODY_SIZE.ninja.height;

export const PURSUIT = {
  /** Master switch (benchmarks compare with and without pursuit in one process). */
  enabled: true,
  maxInTransit: 2, // pursuers per squad on the way up at once (the climb tokens)
  multiFloorInTransit: 4, // pursuers from ground on a multi-floor climb (≥ 2 up-links); those already on lower floors keep climbing
  sampleStep: 0.75, // m between link samples along an edge
  hopMax: JUMP_CLEARANCE, // a top this far above the feet is hopped onto (apex − 0.15 m)
  /** a top edge up to this far above the feet is grabbed: hop apex + body + the player's ledge reach */
  ledgeMax: JUMP_APEX + H + MOVE.ledgeReachUp,
  hangReach: MOVE.ledgeReachUp, // hands reach this far above the body top when hanging
  maxDrop: 10, // m: drops onto a surface at most this far below
  hopTime: 0.45, // s for a hop arc
  hopClear: 0.35, // m the hop arc clears the higher end by
  hangTime: 0.2, // s hanging before the pull-up (the grab reads on screen)
  dropOutTime: 0.15, // s to step out over an edge before falling
  edgeInset: 0.3, // m past an edge that a link ends / starts on a top (plus the body radius)
  planRadius: 45, // m: ground links farther than this from both the pursuer and the target are ignored
  maxExpansions: 600, // A* budget per query step (expanded links)…
  routeWork: 4000, // …and relaxed links (hard per-step cap: keeps frame cost bounded)
  routeResumeSteps: 3, // extra steps a budget-exhausted query may continue from its saved heap (1 + 3 = 4 steps = 0.067 s)
  queriesPerStep: 1, // route queries per Sim per step (the rest wait a step: no stacked spikes)
  noRouteRetry: 2, // s: after a failed query for a target surface, no new query for it this long
  walkDetour: 1.25, // walking distance factor on the ground (steering detours)
  secondLinkPenalty: 3, // s added to a link starting within secondLinkRadius of a squad-mate's planned link
  secondLinkRadius: 2.5,
  occupiedRadius: 1.2, // m: an up link landing this close to a living body…
  occupiedPenalty: 4, // …costs this many seconds more (another column is preferred)
  linkMemory: 8, // s a squad-mate's up link stays "taken" for that penalty after it committed
  footing: 0.6, // s a ninja that arrives on the player's surface needs before it may attack
  surfaceDelay: 0.8, // s after the FIRST arrival on a surface before any slash may be telegraphed there
  knockStagger: 0.6, // s stagger on landing after being knocked off a wall / hang / mantle / hop
  holdMax: 1, // s a manoeuvre blocked by a living body is held before it is aborted
  startClear: 0.05, // m: a manoeuvre starts only with no living body closer than 2R − this to the take-off pose
  approachCap: 4, // s without progress toward a link start → the link is rejected
  takeoffTurn: 1.5, // s a tower take-off's holder may go without getting nearer or launching while another waits for it
  takeoffClear: 4 * R, // m from a tower take-off held by another: a body's length of clear floor between the two
  retryCooldown: 3, // s a rejected link (and pursuit by this ninja) waits
  replanEvery: 0.5, // s between route refreshes while walking
  // KICK-UP (wall kicks in an alley: two facing plain walls 2.5–4 m apart, zig-zag up, grab the top, mantle)
  kickGapMin: 2.5,
  kickGapMax: 4,
  kickMax: 4, // kicks at most
  kickTop: 6.5, // m: highest top edge above the alley floor
  kickGain: 1.7, // m of height gained per kick (at most)
  kickTime: 0.32, // s per kick (wall to wall)
  kickArc: 0.3, // m the kick arc bulges above the straight rise
  sweepStep: 0.05, // m between conservative body samples along a hop / kick arc (build, commit and execution)
  strandMin: 0.3, // m: a climbable strand at least this wide leads up its face to the top behind it (vines, S53)
  sampleShifts: [0, 0.15, -0.15, 0.3, -0.3, 0.38, -0.38], // m: edge-sample shifts tried for standing room (≤ half the 0.75 m step)
  groundCell: 16, // m: ground links are indexed in cells this size (a query gathers only cells near pursuer / target)
  liveRetries: 4, // re-runs of A* per query after excluding links a foreign solid (closed gate, added solid) blocks
  shoutGap: 10, // s: the first pursuit commit after this long shouts (a chase's first commit)
  kickMargin: 0.1, // m: a dodging player's body this close to a hanging / mantling ninja kicks it off
  kickReachDown: 0.4, // m: …including a hanging ninja's dangling legs below its body box
  kickReachUp: 0.2, // m: …and its hands on the edge above it (a roll along the roof edge kicks the hands)
};

export const GROUND = -1;
export type LinkKind = 'walk' | 'hop' | 'ledge' | 'climb' | 'drop' | 'kickUp';

export interface NavLink {
  id: number;
  kind: LinkKind;
  /** Surface the manoeuvre starts on / ends on (GROUND or a solid id). */
  from: number;
  to: number;
  /** Feet position where the manoeuvre starts (on `from`) and ends (on `to`). */
  start: Vec3;
  end: Vec3;
  /** Manoeuvre time (s), excluding the walk to `start`. */
  time: number;
  /** Outward normal of the edge (horizontal unit) — facing direction is −normal for up links. */
  normal: Vec3;
  /** Ledge / climb / kickUp links: the plan the v2 climb machinery executes (kickUp: its final grab and mantle). */
  plan?: ClimbPlan;
  /** kickUp: the wall contacts in order (feet poses) and each contact's wall normal (into the alley). */
  kicks?: { pos: Vec3; normal: Vec3 }[];
}

/** Highest support under a ninja footprint at x/z at or below fromY: height and the surface id (null: a trunk top). */
export function supportAt(phys: PhysicsWorld, x: number, z: number, fromY: number): { y: number; id: number | null } {
  let y = -Infinity;
  let solid: Solid | null = null;
  for (const [sx, sz] of [
    [0, 0],
    [-R * 0.9, -R * 0.9],
    [R * 0.9, -R * 0.9],
    [-R * 0.9, R * 0.9],
    [R * 0.9, R * 0.9],
  ]) {
    const g = phys.groundHeight(x + sx, z + sz, fromY);
    if (g.y > y + 1e-6) {
      y = g.y;
      solid = g.solid;
    }
  }
  if (solid && (solid.tag === 'trunk' || solid.slideTop)) return { y, id: null }; // (#470: a slideTop cap is no support)
  if (Number.isFinite(y) && onCapAt(phys, x, y, z, R, H)) return { y, id: null }; // (#470: the full footprint on a slideTop cap — the shared probe, not the centre sample)
  return { y, id: solid ? solid.id : GROUND };
}

/** The surface a body with its feet at `pos` stands on (GROUND for terrain or anything unknown). */
export function surfaceAt(phys: PhysicsWorld, pos: Vec3): number {
  // fast path: feet on the terrain itself (one height sample instead of five footprint probes)
  if (Math.abs(pos.y - phys.terrain.height(pos.x, pos.z)) < 0.05 && phys.groundHeight(pos.x, pos.z, pos.y + 0.15).solid === null) return GROUND;
  const s = supportAt(phys, pos.x, pos.z, pos.y + 0.15);
  if (s.id === null || pos.y - s.y > 0.6) return GROUND;
  return s.id;
}

const HAZARDS = ['deepWater', 'killVolume'] as const;
const unionBox = (a: Box3, b: Box3): Box3 => ({
  min: { x: Math.min(a.min.x, b.min.x), y: Math.min(a.min.y, b.min.y), z: Math.min(a.min.z, b.min.z) },
  max: { x: Math.max(a.max.x, b.max.x), y: Math.max(a.max.y, b.max.y), z: Math.max(a.max.z, b.max.z) },
});
const hazardBox = (phys: PhysicsWorld, b: Box3): boolean => HAZARDS.some((k) => phys.inZone(b, k));
/** Does the swept hull of two body boxes touch a hazard zone (deep water, kill volume)? (runtime step checks, B16) */
export const sweptHazard = (phys: PhysicsWorld, a: Box3, b: Box3): boolean => hazardBox(phys, unionBox(a, b));

/**
 * Feet pose along a hop from `a` to `b` at progress k (0..1): the body rises first (to the higher end + hopClear at
 * k = 0.55) and only then travels over — so it never cuts the edge it jumps onto — and settles onto `b`.
 */
export function hopPose(a: Vec3, b: Vec3, k: number): Vec3 {
  const peak = Math.max(a.y, b.y) + PURSUIT.hopClear;
  const up = 0.55;
  const y = k <= up ? a.y + (peak - a.y) * Math.sin((Math.PI / 2) * (k / up)) : peak + (b.y - peak) * ((k - up) / (1 - up)) ** 2;
  const u = Math.min(1, Math.max(0, (k - 0.35) / 0.6));
  const kx = u * u * (3 - 2 * u);
  return { x: a.x + (b.x - a.x) * kx, y, z: a.z + (b.z - a.z) * kx };
}

/** Is the whole hop arc free of solids and hazards (sampled every ≤ PURSUIT.sweepStep = 0.05 m of travel: sweepArc)? */
function hopClear(phys: PhysicsWorld, a: Vec3, b: Vec3): boolean {
  return sweepArc(phys, (k) => hopPose(a, b, k), hopLength(a, b)) === null;
}
/** Arc length estimate of a hop (for the sample count). */
export const hopLength = (a: Vec3, b: Vec3): number => Math.hypot(b.x - a.x, Math.abs(b.y - a.y) + 2 * PURSUIT.hopClear, b.z - a.z);

/**
 * Feet pose along ONE kick segment from `a` to `b` at progress u (0..1): eased across the alley, rising on a quarter
 * sine plus a PURSUIT.kickArc bulge. The single pose function of the kick — graph build, commit check and execution.
 */
export function kickPose(a: Vec3, b: Vec3, u: number): Vec3 {
  const e = u * u * (3 - 2 * u);
  return { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * Math.sin((Math.PI / 2) * u) + Math.sin(Math.PI * u) * PURSUIT.kickArc, z: a.z + (b.z - a.z) * e };
}

/**
 * Conservative sweep of a manoeuvre arc `pose(k)`, k 0..1, sampled every ≤ PURSUIT.sweepStep of travel: every sampled
 * body free of solids, the hull of each consecutive pair free of hazard zones (a thin zone between two samples is
 * caught), and — when given — of living bodies. Returns the first blocker or null.
 */
export function sweepArc(phys: PhysicsWorld, pose: (k: number) => Vec3, length: number, bodies: ((b: Box3) => boolean) | null = null): 'solid' | 'hazard' | 'body' | null {
  const n = Math.max(8, Math.ceil(length / PURSUIT.sweepStep));
  let prev = climbBody({ ...pose(0), y: pose(0).y + 0.02 });
  for (let i = 1; i <= n; i++) {
    const p = pose(i / n);
    const b = climbBody({ ...p, y: p.y + 0.02 });
    if (!phys.isFree(b)) return 'solid';
    if (hazardBox(phys, unionBox(prev, b))) return 'hazard';
    if (bodies && bodies(b)) return 'body';
    prev = b;
  }
  return null;
}

/** Arc length estimate of a kick segment (for the sample count). */
export const kickLength = (a: Vec3, b: Vec3): number => Math.hypot(b.x - a.x, b.y - a.y + 2 * PURSUIT.kickArc, b.z - a.z);

/** Can a ninja stand with its feet at p (body free, supported within 0.05 m, no hazard / water)? */
function standable(phys: PhysicsWorld, p: Vec3): boolean {
  if (!phys.isFree(climbBody({ ...p, y: p.y + 0.02 }))) return false;
  if (hazardAt(phys, p, STEER.hazardMargin)) return false;
  return true;
}

/** The ledge plan for an edge sample (shared by ledge / climb / kickUp). */
function plan_(s: Solid, f: { axis: 'x' | 'z'; n: Vec3 }, a: number, out: Vec3, over: Vec3, top: number): ClimbPlan {
  return {
    solidId: s.id,
    kind: 'ledge',
    stand: out,
    faceYaw: yawOf({ x: -f.n.x, y: 0, z: -f.n.z }),
    normal: { ...f.n },
    top,
    over,
    key: `${s.id}:${f.axis}${f.n.x + f.n.z}:${a.toFixed(2)}`,
  };
}

// (a small-integer key — ±4096 cells × 16 m = ±65 km on x, ±32768 cells on z — so a Map lookup never boxes it;
// collision-free over that range, like the old wider key)
const cellKey = (cx: number, cz: number): number => (cx + 4096) * 65536 + (cz + 32768);



/**
 * The whole kick-up from `from` through the wall contacts `seq`, swept densely along the executed arcs (kickPose)
 * against solids and hazards (and living bodies when given). Shared by the graph build and the commit check (B16).
 */
export function kickSweep(phys: PhysicsWorld, from: Vec3, seq: readonly { pos: Vec3 }[], bodies: ((b: Box3) => boolean) | null): 'solid' | 'hazard' | 'body' | null {
  let prev = from;
  for (const k of seq) {
    const a = prev;
    const r = sweepArc(phys, (u) => kickPose(a, k.pos, u), kickLength(a, k.pos), bodies);
    if (r) return r;
    prev = k.pos;
  }
  return null;
}

/** Feet height at which a body hangs from an edge at `top` (hands just over it). */
export const hangFeetY = (top: number): number => top - H - PURSUIT.hangReach + 0.1;

export class NavGraph {
  readonly links: NavLink[] = [];
  readonly out = new Map<number, NavLink[]>();
  /** Surfaces (solid ids) that have at least one standable spot. */
  readonly surfaces = new Set<number>();
  /** Wide built round platforms (`shape === 'cylinder'`, `rad >= 2.5 m`, e.g. summer tower) that use radial rim sampling. */
  private readonly wideCylinders = new Set<number>();
  isWideCylinder(id: number): boolean {
    return this.wideCylinders.has(id);
  }
  buildMs = 0;

  /** The STATIC world the graph is built against (the level's solids + terrain; no dynamic solids: S51). */
  private readonly phys: PhysicsWorld;
  /** Ground links bucketed by cell (PURSUIT.groundCell): a query gathers only the cells near pursuer and target. */
  private readonly groundCells = new Map<number, NavLink[]>();
  /** Ids of the solids the graph was built against (anything else the live world reports is dynamic / new). */
  private readonly staticIds = new Set<number>();
  /** Route-query work counters (tests / benches). */
  queries = 0;
  relaxed = 0;

  constructor(private readonly live: PhysicsWorld) {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    // S51: a gate closed at build time must not be baked in — build against the static geometry only
    this.phys = new PhysicsWorld(live.level);
    for (const s of live.level.solids) this.staticIds.add(s.id);
    const banks: Omit<NavLink, 'id'>[] = [];
    for (const s of live.level.solids) if (s.tag !== 'trunk' && !s.slideTop) this.edgesOf(s, banks); // (#470: no climb edge onto a slideTop cap)
    // Append only after every old link: IDs also break search ties.
    for (const l of banks) {
      this.add(l);
      this.add({ ...l, from: l.to, to: GROUND, start: l.end, end: l.start, normal: { x: 0, y: 0, z: -l.normal.z } });
    }
    for (const l of this.links) {
      let arr = this.out.get(l.from);
      if (!arr) this.out.set(l.from, (arr = []));
      arr.push(l);
      if (l.from === GROUND) {
        const k = cellKey(Math.floor(l.start.x / PURSUIT.groundCell), Math.floor(l.start.z / PURSUIT.groundCell));
        let c = this.groundCells.get(k);
        if (!c) this.groundCells.set(k, (c = []));
        c.push(l);
      }
    }
    this.buildMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
  }

  /** Ground links whose start lies within `r` of `p` (from the cell index; deduplicated by the caller's set). */
  private groundAround(p: Vec3, r: number): void {
    const c = PURSUIT.groundCell;
    const gen = this.gGen;
    for (let cx = Math.floor((p.x - r) / c); cx <= Math.floor((p.x + r) / c); cx++)
      for (let cz = Math.floor((p.z - r) / c); cz <= Math.floor((p.z + r) / c); cz++) {
        const arr = this.groundCells.get(cellKey(cx, cz));
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) {
          const l = arr[i];
          if (this.gStamp[l.id] === gen || hypot2(l.start.x - p.x, l.start.z - p.z) > r) continue;
          this.gStamp[l.id] = gen;
          this.gIds[this.gCount++] = l.id;
        }
      }
  }

  /**
   * Is a link blocked RIGHT NOW by a solid the graph was NOT built with (a closed gate, a lift, a solid added at
   * runtime)? Its whole conservative swept volume (take-off, the column / arc up to the top edge, the landing) is
   * tested through the public querySolids, filtered against the static set captured at build (fails CLOSED).
   * v4.2 S4: called LAZILY — only for the links of a route A* has already chosen (a handful per query), never per
   * expanded link; a blocked one is excluded and the search re-run (bounded), see route().
   */
  private liveBlocked(l: NavLink): boolean {
    if (l.kind === 'walk') return false;
    const vol = this.sweptVolume(l);
    for (const s of this.live.querySolids(vol)) if (!this.staticIds.has(s.id) && boxesOverlap(s.box, vol)) return true;
    return false;
  }
  /** Lazy foreign-solid checks done (tests / benches). */
  liveChecks = 0;
  /** Intermediate GROUND-leg physics samples done in `groundLineClear` (tests / benches). */
  groundLegSamples = 0;
  private sBest = new Float64Array(0);
  private sPrev = new Int32Array(0);
  private sStamp = new Uint32Array(0);
  private sGen = 0;
  /** Per-surface non-dominated expanded arrivals `[x, z, cost, ...]` for the current `sGen` (reused arrays, zero alloc). */
  private readonly surfExp = new Map<number, { gen: number; pts: number[] }>();
  /** At most one in-flight resumable query (routeTicket allows 1 query/step/Sim). Auto-lapses if not resumed on the next step. */
  private pending: {
    askerId: number;
    gen: number;
    at: number;
    start: Vec3;
    from: number;
    to: number;
    target: Vec3;
    stepsLeft: number;
    goal: number;
    goalCost: number;
    retriesLeft: number;
    avoid: readonly NavLink[];
    rejected: ReadonlySet<number>;
    occupied: readonly Vec3[];
  } | null = null;

  private readonly volumes = new Map<number, Box3>();
  /** A conservative AABB of everything the manoeuvre's body passes through (cached per link). */
  private sweptVolume(l: NavLink): Box3 {
    let v = this.volumes.get(l.id);
    if (v) return v;
    const top = Math.max(l.start.y, l.end.y, l.plan ? l.plan.top + CLIMB.lift : -Infinity, l.kind === 'hop' ? Math.max(l.start.y, l.end.y) + PURSUIT.hopClear : -Infinity);
    v = unionBox(unionBox(climbBody({ ...l.start, y: l.start.y + 0.02 }), climbBody({ ...l.end, y: l.end.y + 0.02 })), unionBox(climbBody({ ...l.start, y: top }), climbBody({ ...l.end, y: top })));
    if (l.kicks) for (const k of l.kicks) v = unionBox(v, climbBody({ ...k.pos, y: k.pos.y + PURSUIT.kickArc }));
    this.volumes.set(l.id, v);
    return v;
  }

  /**
   * KICK-UP from the alley floor in front of wall `s` (outward normal f.n): a facing wall 2.5–4 m across, ≤ kickMax
   * kicks of ≤ kickGain each, alternating walls and ending against `s` at the hang height; then the ledge grab + mantle
   * (validated like a ledge: the column from the floor, the mantle sweep, the landing). Every kick segment is swept.
   */
  private kickUp(s: Solid, f: { n: Vec3 }, ex: number, ez: number, out: Vec3, overFeet: Vec3, over: Vec3, top: number, plan: ClimbPlan): void {
    const phys = this.phys;
    // the facing wall: the first solid across the alley at chest height, with the alley clear up to it
    let gap = -1;
    for (let d = 2 * R + 0.1; d <= PURSUIT.kickGapMax + 0.05; d += 0.1) {
      const p = { x: ex + f.n.x * d, z: ez + f.n.z * d };
      const probe = { min: { x: p.x - 0.02, y: out.y + 1.2, z: p.z - 0.02 }, max: { x: p.x + 0.02, y: out.y + 1.6, z: p.z + 0.02 } };
      if (!phys.isFree(probe)) {
        gap = d;
        break;
      }
    }
    if (gap < PURSUIT.kickGapMin || gap > PURSUIT.kickGapMax) return;
    const hy = hangFeetY(top);
    const kicks = Math.ceil((hy - out.y) / PURSUIT.kickGain);
    if (kicks < 1 || kicks > PURSUIT.kickMax) return;
    const nearA = { x: ex + f.n.x * (R + 0.05), z: ez + f.n.z * (R + 0.05) };
    const nearB = { x: ex + f.n.x * (gap - R - 0.05), z: ez + f.n.z * (gap - R - 0.05) };
    // contacts from the last (against s, at the hang height) backwards, alternating walls
    const seq: { pos: Vec3; normal: Vec3 }[] = [];
    for (let i = kicks; i >= 1; i--) {
      const onA = (kicks - i) % 2 === 0;
      const xz = onA ? nearA : nearB;
      seq.unshift({ pos: { x: xz.x, y: out.y + ((hy - out.y) * i) / kicks, z: xz.z }, normal: onA ? { ...f.n } : { x: -f.n.x, y: 0, z: -f.n.z } });
    }
    // the far wall must stand where it is kicked
    for (const k of seq) {
      if (k.normal.x === f.n.x && k.normal.z === f.n.z) continue;
      const w = { x: k.pos.x - k.normal.x * (R + 0.15), z: k.pos.z - k.normal.z * (R + 0.15) };
      if (phys.isFree({ min: { x: w.x - 0.05, y: k.pos.y + 0.6, z: w.z - 0.05 }, max: { x: w.x + 0.05, y: k.pos.y + 1.2, z: w.z + 0.05 } })) return;
    }
    // every segment swept densely along the REAL eased arc (kickPose — the one the ninja executes), against solids
    // and hazards (B16)
    if (kickSweep(phys, out, seq, null) !== null) return;
    const p: ClimbPlan = { ...plan, kind: 'ledge', stand: { ...nearA, y: out.y } as Vec3 };
    if (validateClimb(phys, p, out.y, null) !== null) return;
    void over;
    this.add({ kind: 'kickUp', from: supportAt(phys, out.x, out.z, out.y + 0.3).id ?? GROUND, to: s.id, start: out, end: overFeet, time: kicks * PURSUIT.kickTime + PURSUIT.hangTime + CLIMB.mantleTime, normal: f.n, plan: p, kicks: seq });
  }

  private add(l: Omit<NavLink, 'id'>): void {
    this.links.push({ ...l, id: this.links.length });
  }

  /**
   * S53: a climb link up a climbable STRAND (narrower than a body, ≥ PURSUIT.strandMin) to the full-size top behind /
   * above it: the column in front of the strand, the mantle sweep over its top and the landing are validated as for any
   * climb; the strand itself is never a standing surface (the link ends on the solid under the landing).
   */
  private strandLink(s: Solid, f: { axis: 'x' | 'z'; at: number; n: Vec3; lo: number; hi: number }): void {
    const phys = this.phys;
    const top = s.box.max.y;
    const a = (f.lo + f.hi) / 2;
    const ex = f.axis === 'x' ? f.at : a;
    const ez = f.axis === 'x' ? a : f.at;
    let over: Vec3 | null = null;
    let to = -1;
    for (const inset of [PURSUIT.edgeInset, 0]) {
      const o = { x: ex - f.n.x * (R + inset), y: top + CLIMB.lift, z: ez - f.n.z * (R + inset) };
      const g = phys.groundHeight(o.x, o.z, top + 0.05);
      if (!g.solid || g.solid.id === s.id || g.solid.tag === 'trunk' || g.solid.slideTop || Math.abs(g.y - top) > 0.05) continue;
      const sup = supportAt(phys, o.x, o.z, top + 0.05);
      if (sup.id === null || Math.abs(sup.y - top) > 0.05 || !standable(phys, { ...o, y: top })) continue;
      over = o;
      to = g.solid.id;
      break;
    }
    if (!over) return;
    const out = { x: ex + f.n.x * (R + 0.03), y: 0, z: ez + f.n.z * (R + 0.03) };
    const below = supportAt(phys, out.x, out.z, top - 0.05);
    if (below.id === null || !Number.isFinite(below.y)) return;
    out.y = below.y;
    const rise = top - out.y;
    if (rise < 1 || !standable(phys, out)) return;
    const roomOut = { x: ex + f.n.x * (CLIMB.standRoom + R), y: out.y, z: ez + f.n.z * (CLIMB.standRoom + R) };
    const room = unionBox(climbBody({ ...out, y: out.y + 0.02 }), climbBody({ ...roomOut, y: out.y + 0.02 }));
    if (!phys.isFree(room) || Math.abs(phys.groundHeight(roomOut.x, roomOut.z, out.y + 0.5).y - out.y) > 0.3) return;
    const plan: ClimbPlan = { ...plan_(s, f, a, out, over, top), kind: 'climb' };
    if (validateClimb(phys, plan, out.y, null) !== null) return;
    this.surfaces.add(to);
    const time = PURSUIT.hopTime + Math.max(0, rise - JUMP_APEX - CLIMB.mantleStart) / CLIMB.speed + CLIMB.mantleTime;
    this.add({ kind: 'climb', from: below.id, to, start: out, end: { ...over, y: top }, time, normal: f.n, plan });
  }

  /** Sample the top edge(s) of a solid and add the up / down / walk links through each sample. */
  private edgesOf(s: Solid, banks: Omit<NavLink, 'id'>[]): void {
    const phys = this.phys;
    const b = s.box;
    const top = b.max.y;
    if (s.shape === 'cylinder') {
      const cx = (b.min.x + b.max.x) / 2;
      const cz = (b.min.z + b.max.z) / 2;
      const rad = Math.min(b.max.x - b.min.x, b.max.z - b.min.z) / 2;
      if (rad >= 2.5) { // wide built round platforms (e.g. summer tower); smaller cylinders/boulders stay unchanged
        this.wideCylinders.add(s.id);
        const count = Math.max(8, Math.round((2 * Math.PI * rad) / (PURSUIT.sampleStep * 2)));
        for (let k = 0; k < count; k++) {
          const th = (2 * Math.PI * k) / count;
          const n = { x: Math.cos(th), y: 0, z: Math.sin(th) };
          const ex = cx + n.x * rad;
          const ez = cz + n.z * rad;
          // A body's collision box is an axis-aligned square of half-width R, so its extent along radial normal n is R*(|nx|+|nz|)
          const rAlong = R * (Math.abs(n.x) + Math.abs(n.z));
          let over: Vec3 | null = null;
          for (const inset of [PURSUIT.edgeInset, 0, -0.2]) {
            const o = { x: ex - n.x * (rAlong + inset), y: top + CLIMB.lift, z: ez - n.z * (rAlong + inset) };
            const sup = supportAt(phys, o.x, o.z, top + 0.05);
            if (sup.id === s.id && Math.abs(sup.y - top) < 0.05 && standable(phys, { ...o, y: top })) {
              over = o;
              break;
            }
          }
          if (!over) continue;
          this.surfaces.add(s.id);
          const out = { x: ex + n.x * (rAlong + 0.03), y: 0, z: ez + n.z * (rAlong + 0.03) };
          const level = supportAt(phys, out.x, out.z, top + MOVE.stepHeight + 0.05);
          const below = level.id !== null && Math.abs(level.y - top) <= MOVE.stepHeight ? level : supportAt(phys, out.x, out.z, top - 0.05);
          if (below.id === null || !Number.isFinite(below.y)) continue;
          out.y = below.y;
          const rise = top - below.y;
          const overFeet = { ...over, y: top };
          if (rise <= MOVE.stepHeight) {
            if (below.id !== s.id && below.id !== GROUND && standable(phys, out)) {
              this.add({ kind: 'walk', from: below.id, to: s.id, start: out, end: overFeet, time: 0.2, normal: n });
              this.add({ kind: 'walk', from: s.id, to: below.id, start: overFeet, end: out, time: 0.2, normal: { x: -n.x, y: 0, z: -n.z } });
            }
            continue;
          }
          const outStandable = standable(phys, out);
          if (outStandable && rise <= PURSUIT.maxDrop && phys.waterAt(out.x, out.z) === null) {
            const fall = unionBox(climbBody({ ...out, y: out.y + 0.02 }), climbBody({ ...out, y: top + 0.02 }));
            const step = unionBox(climbBody({ ...overFeet, y: top + 0.02 }), climbBody({ ...out, y: top + 0.02 }));
            if (phys.isFree(fall) && phys.isFree(step) && !hazardBox(phys, fall)) {
              const fallT = Math.sqrt((2 * rise) / Math.abs(MOVE.gravity));
              this.add({ kind: 'drop', from: s.id, to: below.id, start: overFeet, end: out, time: PURSUIT.dropOutTime + fallT, normal: n });
            }
          }
          if (!outStandable) continue;
          if (rise <= PURSUIT.hopMax) {
            if (hopClear(phys, out, overFeet)) this.add({ kind: 'hop', from: below.id, to: s.id, start: out, end: overFeet, time: PURSUIT.hopTime, normal: n });
            continue;
          }
          const ledge = rise <= PURSUIT.ledgeMax;
          if (!ledge && !s.climbable) continue;
          const plan: ClimbPlan = {
            solidId: s.id,
            kind: ledge ? 'ledge' : 'climb',
            stand: out,
            faceYaw: yawOf({ x: -n.x, y: 0, z: -n.z }),
            normal: { ...n },
            top,
            over,
            key: `${s.id}:c${k}`,
          };
          if (ledge) {
            if (validateClimb(phys, plan, out.y, null) !== null) continue;
            this.add({ kind: 'ledge', from: below.id, to: s.id, start: out, end: overFeet, time: PURSUIT.hopTime + PURSUIT.hangTime + CLIMB.mantleTime, normal: n, plan });
            continue;
          }
          const roomOut = { x: ex + n.x * (CLIMB.standRoom + R), y: out.y, z: ez + n.z * (CLIMB.standRoom + R) };
          const room = unionBox(climbBody({ ...out, y: out.y + 0.02 }), climbBody({ ...roomOut, y: out.y + 0.02 }));
          if (!phys.isFree(room) || Math.abs(phys.groundHeight(roomOut.x, roomOut.z, out.y + 0.5).y - out.y) > 0.3) continue;
          if (validateClimb(phys, plan, out.y, null) !== null) continue;
          const time = PURSUIT.hopTime + Math.max(0, rise - JUMP_APEX - CLIMB.mantleStart) / CLIMB.speed + CLIMB.mantleTime;
          this.add({ kind: 'climb', from: below.id, to: s.id, start: out, end: overFeet, time, normal: n, plan });
        }
        return;
      }
    }
    const faces = [
      { axis: 'x' as const, at: b.min.x, n: { x: -1, y: 0, z: 0 }, lo: b.min.z, hi: b.max.z },
      { axis: 'x' as const, at: b.max.x, n: { x: 1, y: 0, z: 0 }, lo: b.min.z, hi: b.max.z },
      { axis: 'z' as const, at: b.min.z, n: { x: 0, y: 0, z: -1 }, lo: b.min.x, hi: b.max.x },
      { axis: 'z' as const, at: b.max.z, n: { x: 0, y: 0, z: 1 }, lo: b.min.x, hi: b.max.x },
    ];
    for (const f of faces) {
      if (f.hi - f.lo < 2 * R + 0.02) {
        // S53: a climbable strand narrower than a body (a flush vine) leads up its face to the top behind it
        if (s.climbable && f.hi - f.lo >= PURSUIT.strandMin) this.strandLink(s, f);
        continue;
      }
      const count = Math.max(1, Math.floor((f.hi - f.lo - 2 * R) / PURSUIT.sampleStep) + 1);
      const span = f.hi - f.lo - 2 * R;
      for (let k = 0; k < count; k++) {
        const a0 = count === 1 ? (f.lo + f.hi) / 2 : f.lo + R + (span * k) / (count - 1);
        // a sample whose outside spot has no standing room (a narrow corridor ending at this face) is shifted along
        // the edge, up to ± PURSUIT.sampleShift, to the first spot where a body fits (S54: 1.1 m corridors)
        let a = a0;
        for (const sh of PURSUIT.sampleShifts) {
          const aa = a0 + sh;
          if (aa < f.lo + R - 1e-9 || aa > f.hi - R + 1e-9) continue;
          const ox = (f.axis === 'x' ? f.at : aa) + f.n.x * (R + 0.03);
          const oz = (f.axis === 'x' ? aa : f.at) + f.n.z * (R + 0.03);
          const below = supportAt(phys, ox, oz, top - 0.05);
          if (below.id !== null && Number.isFinite(below.y) && standable(phys, { x: ox, y: below.y, z: oz })) {
            a = aa;
            break;
          }
        }
        const ex = f.axis === 'x' ? f.at : a;
        const ez = f.axis === 'x' ? a : f.at;
        // on top, just inside the edge (narrow ledges: the body may overhang the edge a little, as the player's does)
        let over: Vec3 | null = null;
        for (const inset of [PURSUIT.edgeInset, 0, -0.2]) {
          const o = { x: ex - f.n.x * (R + inset), y: top + CLIMB.lift, z: ez - f.n.z * (R + inset) };
          const sup = supportAt(phys, o.x, o.z, top + 0.05);
          if (sup.id === s.id && Math.abs(sup.y - top) < 0.05 && standable(phys, { ...o, y: top })) {
            over = o;
            break;
          }
        }
        if (!over) continue;
        this.surfaces.add(s.id);
        // outside the edge: the spot below (ground or another top)
        const out = { x: ex + f.n.x * (R + 0.03), y: 0, z: ez + f.n.z * (R + 0.03) };
        // an adjacent top within a step (walk), else the surface below the edge
        const level = supportAt(phys, out.x, out.z, top + MOVE.stepHeight + 0.05);
        const below = level.id !== null && Math.abs(level.y - top) <= MOVE.stepHeight ? level : supportAt(phys, out.x, out.z, top - 0.05);
        if (below.id === null || !Number.isFinite(below.y)) continue;
        out.y = below.y;
        const rise = top - below.y;
        const overFeet = { ...over, y: top };
        if (rise <= MOVE.stepHeight) {
          // an adjacent surface at (nearly) the same height: walk both ways (dedupe: only from the lower id side)
          if (below.id !== s.id && below.id !== GROUND && standable(phys, out)) {
            this.add({ kind: 'walk', from: below.id, to: s.id, start: out, end: overFeet, time: 0.2, normal: f.n });
            this.add({ kind: 'walk', from: s.id, to: below.id, start: overFeet, end: out, time: 0.2, normal: { x: -f.n.x, y: 0, z: -f.n.z } });
          } else if (below.id === GROUND && rise > 0 && f.axis === 'z' && s.material === 'wood' &&
              (s.tag === 'garden-bridge' || s.tag === 'border-bridge') && standable(phys, out) && !phys.waterAt(out.x, out.z)) {
            // Both arches run along z: only the end planks meet a bank across that face, never the rails or sides.
            const step = unionBox(climbBody({ ...out, y: top + 0.02 }), climbBody({ ...overFeet, y: top + 0.02 }));
            if (phys.isFree(step) && !hazardBox(phys, step)) banks.push({ kind: 'walk', from: GROUND, to: s.id, start: out, end: overFeet, time: 0.2, normal: f.n });
          }
          continue;
        }
        const outStandable = standable(phys, out);
        // DROP: from just inside the edge, step out and fall onto the surface below
        if (outStandable && rise <= PURSUIT.maxDrop && phys.waterAt(out.x, out.z) === null) {
          const fall = unionBox(climbBody({ ...out, y: out.y + 0.02 }), climbBody({ ...out, y: top + 0.02 }));
          const step = unionBox(climbBody({ ...overFeet, y: top + 0.02 }), climbBody({ ...out, y: top + 0.02 }));
          if (phys.isFree(fall) && phys.isFree(step) && !hazardBox(phys, fall)) {
            const fallT = Math.sqrt((2 * rise) / Math.abs(MOVE.gravity));
            this.add({ kind: 'drop', from: s.id, to: below.id, start: overFeet, end: out, time: PURSUIT.dropOutTime + fallT, normal: f.n });
          }
        }
        if (!outStandable) continue;
        // UP: hop / ledge / climb from the outside spot onto this top
        if (rise <= PURSUIT.hopMax) {
          if (hopClear(phys, out, overFeet)) this.add({ kind: 'hop', from: below.id, to: s.id, start: out, end: overFeet, time: PURSUIT.hopTime, normal: f.n });
          continue;
        }
        const plan: ClimbPlan = {
          solidId: s.id,
          kind: s.climbable ? 'climb' : 'ledge',
          stand: out,
          faceYaw: yawOf({ x: -f.n.x, y: 0, z: -f.n.z }),
          normal: { ...f.n },
          top,
          over,
          key: `${s.id}:${f.axis}${f.n.x + f.n.z}:${a.toFixed(2)}`,
        };
        // a top edge within reach is grabbed (hop, hang, mantle) — climbable or not; taller climbable faces are climbed;
        // taller plain walls with a facing wall across an alley are KICKED up (zig-zag); others wait for stage B
        const ledge = rise <= PURSUIT.ledgeMax;
        if (!ledge && !s.climbable) {
          if (rise <= PURSUIT.kickTop) this.kickUp(s, f, ex, ez, out, overFeet, over, top, plan_(s, f, a, out, over, top));
          continue;
        }
        plan.kind = ledge ? 'ledge' : 'climb';
        if (ledge) {
          if (validateClimb(phys, plan, out.y, null) !== null) continue;
          this.add({ kind: 'ledge', from: below.id, to: s.id, start: out, end: overFeet, time: PURSUIT.hopTime + PURSUIT.hangTime + CLIMB.mantleTime, normal: f.n, plan });
          continue;
        }
        // a climb starts with a hop from standing room in front of the face (as v2)
        const roomOut = { x: ex + f.n.x * (CLIMB.standRoom + R), y: out.y, z: ez + f.n.z * (CLIMB.standRoom + R) };
        const room = unionBox(climbBody({ ...out, y: out.y + 0.02 }), climbBody({ ...roomOut, y: out.y + 0.02 }));
        if (!phys.isFree(room) || Math.abs(phys.groundHeight(roomOut.x, roomOut.z, out.y + 0.5).y - out.y) > 0.3) continue;
        if (validateClimb(phys, plan, out.y, null) !== null) continue;
        const time = PURSUIT.hopTime + Math.max(0, rise - JUMP_APEX - CLIMB.mantleStart) / CLIMB.speed + CLIMB.mantleTime;
        this.add({ kind: 'climb', from: below.id, to: s.id, start: out, end: overFeet, time, normal: f.n, plan });
      }
    }
  }

  /**
   * Cheapest route (links in order) from `start` (feet, on surface `from`) to the surface `to` (the target's), or null.
   * Walking on a surface costs distance / NINJA.chaseSpeed (× walkDetour on the ground); `avoid` = squad-mates'
   * planned links (a link starting near one costs PURSUIT.secondLinkPenalty more, so a second pursuer flanks);
   * `rejected` link ids are skipped.
   */
  /** Step along ground from `a` to `b` every 1 m; returns the first blocking Solid, 'cliff' (steep rise / drop / deep water), or null if clear. */
  private groundLineClear(a: Vec3, b: Vec3): Solid | 'cliff' | null {
    const dx = b.x - a.x, dz = b.z - a.z;
    const dist = hypot2(dx, dz);
    if (dist < 0.8) return null;
    const steps = Math.ceil(dist);
    let py = a.y;
    for (let i = 1; i <= steps; i++) {
      this.groundLegSamples++;
      const t = i / steps;
      const x = a.x + dx * t, z = a.z + dz * t;
      const probe = {
        min: { x: x - R, y: py + MOVE.stepHeight + 0.05, z: z - R },
        max: { x: x + R, y: py + H, z: z + R },
      };
      for (const s of this.live.querySolids(probe)) {
        if (boxesOverlap(s.box, probe)) return s;
      }
      const g = this.live.groundHeight(x, z, py + MOVE.stepHeight + 0.35);
      if (!Number.isFinite(g.y)) return 'cliff';
      if (g.y - py > MOVE.stepHeight + 0.35 || py - g.y > 2.2) return 'cliff';
      const w = this.live.waterAt(x, z);
      if (w && w.surfaceY - g.y > 0.7) return 'cliff';
      py = g.y;
    }
    return Math.abs(py - b.y) > MOVE.stepHeight + 0.5 ? 'cliff' : null;
  }

  /** True if a GROUND walk leg `a -> b` is blocked by a solid / cliff with no walkable flank within `maxDetour` (12 m). */
  private groundLegBlocked(a: Vec3, b: Vec3): boolean {
    const hit = this.groundLineClear(a, b);
    if (!hit) return false;
    const dx = b.x - a.x, dz = b.z - a.z;
    const dist = hypot2(dx, dz);
    if (dist < 0.8) return false;
    const px = -dz / dist, pz = dx / dist;
    const mx = (a.x + b.x) * 0.5, mz = (a.z + b.z) * 0.5;
    const tryVia = (vx: number, vz: number): boolean => {
      const g = this.live.groundHeight(vx, vz, Math.max(a.y, b.y) + 2.0);
      const w = this.live.waterAt(vx, vz);
      if (!Number.isFinite(g.y) || g.solid !== null || (w && w.surfaceY - g.y > 0.7)) return false;
      const mid = { x: vx, y: g.y, z: vz };
      return this.groundLineClear(a, mid) === null && this.groundLineClear(mid, b) === null;
    };
    if (hit === 'cliff') {
      for (const off of [4, -4, 8, -8]) if (tryVia(mx + px * off, mz + pz * off)) return false;
      return true;
    }
    // Solid obstacle: check whether we can walk around its box within 12 m perpendicular detour (houses / round towers pass; 65 m terrace walls fail)
    const pad = R + 0.6;
    const bx = hit.box;
    const corners: [number, number][] = [
      [bx.min.x - pad, mz],
      [bx.max.x + pad, mz],
      [mx, bx.min.z - pad],
      [mx, bx.max.z + pad],
    ];
    for (const [cx, cz] of corners) {
      const detour = hypot2(cx - a.x, cz - a.z) + hypot2(b.x - cx, b.z - cz) - dist;
      if (detour <= 6 && tryVia(cx, cz)) return false;
    }
    return true;
  }

  /** Collect links in `out` blocked by live foreign solids OR by an unwalkable intermediate GROUND leg (e.g. dropping off the back of a 65 m terrace). */
  private blockedLinks(out: readonly NavLink[]): NavLink[] {
    const bad: NavLink[] = [];
    for (const l of out) if ((this.liveChecks++, this.liveBlocked(l))) bad.push(l);
    if (bad.length > 0) return bad;
    for (let i = 0; i + 1 < out.length; i++) {
      const a = out[i], b = out[i + 1];
      if (a.to === GROUND && b.from === GROUND && this.groundLegBlocked(a.end, b.start)) {
        // Reject this drop link AND sibling drops off the same face normal on `a.from`, so retries don't step 1 m along the same blocked terrace edge.
        bad.push(a);
        const list = this.out.get(a.from);
        if (list) {
          for (const sib of list) {
            if (sib.id !== a.id && sib.to === GROUND && sib.normal.x * a.normal.x + sib.normal.z * a.normal.z > 0.9) bad.push(sib);
          }
        }
        return bad;
      }
    }
    return bad;
  }

  route(start: Vec3, from: number, target: Vec3, to: number, avoid: readonly NavLink[] = [], rejected: ReadonlySet<number> = new Set(), occupied: readonly Vec3[] = []): NavLink[] | null {
    // A* over the static graph, then the chosen links are checked against solids the graph was not built with and
    // intermediate GROUND legs are checked for walkability; a blocked one is excluded and the search re-run.
    let skip: ReadonlySet<number> = rejected;
    for (let k = 0; k <= PURSUIT.liveRetries; k++) {
      const r = this.routeOnce(start, from, target, to, avoid, skip, occupied);
      if (!r) return null;
      const blocked = this.blockedLinks(r);
      if (blocked.length === 0) return r;
      const next = new Set(skip);
      for (const l of blocked) next.add(l.id);
      skip = next;
    }
    return null;
  }

  /** Asker id currently holding a resumable multi-step query at `now` (s), or -1 if none / lapsed. */
  pendingAsker(now: number): number {
    if (this.pending && now - this.pending.at > 0.025) this.pending = null;
    return this.pending ? this.pending.askerId : -1;
  }

  /**
   * Resumable single-step route search: runs at most `PURSUIT.routeWork` relaxations and `PURSUIT.maxExpansions`
   * expansions in THIS step. If a `from === GROUND` search exhausts the step's budget with open heap nodes and
   * `stepsLeft > 0`, saves its state (auto-lapsing if not resumed on the very next step) and returns `{ status: 'pending' }`.
   * Note: gated to `from === GROUND` until `B15` (`ledge(-1 -> 86)` in `terraces()`) is cured; gate comes off with that cure.
   */
  routeStep(
    askerId: number,
    now: number,
    start: Vec3,
    from: number,
    target: Vec3,
    to: number,
    avoid: readonly NavLink[] = [],
    rejected: ReadonlySet<number> = new Set(),
    occupied: readonly Vec3[] = [],
  ): { status: 'done'; route: NavLink[] | null } | { status: 'pending' } {
    if (from === to) {
      if (this.pending?.askerId === askerId) this.pending = null;
      return { status: 'done', route: [] };
    }
    if (this.pending && now - this.pending.at > 0.025) this.pending = null;
    const p = this.pending;
    const resuming =
      p !== null &&
      p.gen === this.sGen &&
      p.gen === this.qGen &&
      p.askerId === askerId &&
      p.from === from &&
      p.to === to &&
      hypot2(p.target.x - target.x, p.target.z - target.z) <= 2.0;
    if (!resuming) {
      this.pending = null;
      this.initSearch(start, from, target, to, avoid, rejected, occupied);
      return this.continueSearch(askerId, now, start, from, target, to, PURSUIT.routeResumeSteps, -1, Infinity, PURSUIT.liveRetries, avoid, rejected, occupied, false);
    }
    return this.continueSearch(p.askerId, now, p.start, p.from, p.target, p.to, p.stepsLeft, p.goal, p.goalCost, p.retriesLeft, p.avoid, p.rejected, p.occupied, true);
  }

  private initSearch(start: Vec3, from: number, target: Vec3, to: number, avoid: readonly NavLink[], rejected: ReadonlySet<number>, occupied: readonly Vec3[]): void {
    this.pending = null;
    const n = this.links.length;
    if (this.sBest.length !== n) {
      this.sBest = new Float64Array(n);
      this.sPrev = new Int32Array(n);
      this.sStamp = new Uint32Array(n);
      this.gStamp = new Uint32Array(n);
      this.gIds = new Int32Array(n);
    }
    const gen = ++this.sGen;
    this.heap.clear();
    const hk = (to === GROUND ? PURSUIT.walkDetour : 1) / NINJA.chaseSpeed;
    this.queries++;
    this.gCount = 0;
    this.gGen++;
    this.groundAround(start, PURSUIT.planRadius);
    this.groundAround(target, PURSUIT.planRadius);
    sortIds(this.gIds, this.gCount);
    this.work = 0;
    this.qGen = gen;
    this.qTo = to;
    this.qHk = hk;
    this.qTarget = target;
    this.qGroundN = this.gCount;
    this.qRejected = rejected;
    this.qAvoid = avoid;
    this.qOccupied = occupied;
    this.relax(start, from, 0, -1);
  }

  private continueSearch(
    askerId: number,
    now: number,
    start: Vec3,
    from: number,
    target: Vec3,
    to: number,
    stepsLeft: number,
    goal: number,
    goalCost: number,
    retriesLeft: number,
    avoid: readonly NavLink[],
    rejected: ReadonlySet<number>,
    occupied: readonly Vec3[],
    resetWork: boolean,
  ): { status: 'done'; route: NavLink[] | null } | { status: 'pending' } {
    const gen = this.qGen;
    const sBest = this.sBest;
    const sPrev = this.sPrev;
    const sStamp = this.sStamp;
    const heap = this.heap;
    const hk = this.qHk;
    if (resetWork) this.work = 0;
    let expansions = 0;
    while (heap.size && expansions < PURSUIT.maxExpansions && this.work < PURSUIT.routeWork) {
      const f = heap.topCost();
      const id = heap.pop();
      if (f >= goalCost) break;
      const l = this.links[id];
      const cost = sStamp[id] === gen ? sBest[id] : Infinity;
      if (f > cost + hypot2(l.end.x - target.x, l.end.z - target.z) * hk + 1e-9) continue; // stale entry
      if (l.to === to) {
        const c = cost + (hypot2(l.end.x - target.x, l.end.z - target.z) * (to === GROUND ? PURSUIT.walkDetour : 1)) / NINJA.chaseSpeed;
        if (c < goalCost) {
          goalCost = c;
          goal = l.id;
        }
        continue;
      }
      if (this.isDominated(l.to, l.end, cost, gen)) continue;
      expansions++;
      this.relax(l.end, l.to, cost, l.id);
    }
    this.relaxed += this.work;
    const budgetHit = heap.size > 0 && (expansions >= PURSUIT.maxExpansions || this.work >= PURSUIT.routeWork) && heap.topCost() < goalCost;
    if (budgetHit && stepsLeft > 0) {
      this.pending = { askerId, gen, at: now, start, from, to, target, stepsLeft: stepsLeft - 1, goal, goalCost, retriesLeft, avoid, rejected, occupied };
      return { status: 'pending' };
    }
    this.pending = null;
    if (goal < 0) return { status: 'done', route: null };
    const out: NavLink[] = [];
    for (let id = goal; id >= 0; id = sStamp[id] === gen ? sPrev[id] : -1) out.unshift(this.links[id]);
    const blocked = this.blockedLinks(out);
    if (blocked.length === 0) return { status: 'done', route: out };
    if (retriesLeft <= 0) return { status: 'done', route: null };
    const next = new Set(rejected);
    for (const l of blocked) next.add(l.id);
    this.initSearch(start, from, target, to, avoid, next, occupied);
    return this.continueSearch(askerId, now, start, from, target, to, PURSUIT.routeResumeSteps, -1, Infinity, retriesLeft - 1, avoid, next, occupied, false);
  }

  private routeOnce(start: Vec3, from: number, target: Vec3, to: number, avoid: readonly NavLink[], rejected: ReadonlySet<number>, occupied: readonly Vec3[]): NavLink[] | null {
    this.pending = null;
    if (from === to) return [];
    // ALLOCATION-FREE search (v5.6 nav): per-graph typed arrays and one reused heap; no closures, tuples, spreads or
    // per-edge objects in the loops. Same order of work, same costs, same heap — results and tie-breaks identical.
    // A* over link arrivals: best[link id] = cost to reach link.end; heuristic = the straight walk from link.end to the
    // target as the final leg is costed (× walkDetour on the ground). It may over-estimate a route that crosses a long
    // raised walkway toward a ground target (bounded: ≤ walkDetour × optimal) — in exchange a far target no longer
    // expands the whole graph (measured 7–14 ms → see the report)
    const n = this.links.length;
    if (this.sBest.length !== n) {
      this.sBest = new Float64Array(n);
      this.sPrev = new Int32Array(n);
      this.sStamp = new Uint32Array(n);
      this.gStamp = new Uint32Array(n);
      this.gIds = new Int32Array(n);
    }
    const gen = ++this.sGen;
    const sBest = this.sBest;
    const sPrev = this.sPrev;
    const sStamp = this.sStamp;
    const heap = this.heap;
    heap.clear();
    const hk = (to === GROUND ? PURSUIT.walkDetour : 1) / NINJA.chaseSpeed;
    // ground links near the pursuer or the target, gathered ONCE per query from the cell index (S52), deduplicated by a
    // stamp and visited in ascending id (the deterministic order)
    this.queries++;
    this.gCount = 0;
    this.gGen++;
    this.groundAround(start, PURSUIT.planRadius);
    this.groundAround(target, PURSUIT.planRadius);
    sortIds(this.gIds, this.gCount); // in place, ascending (no typed-array sort buffer, no subarray view)
    this.work = 0;
    // the query's context for relax() (fields, not a closure: one shared, optimisable method)
    this.qGen = gen;
    this.qTo = to;
    this.qHk = hk;
    this.qTarget = target;
    this.qGroundN = this.gCount;
    this.qRejected = rejected;
    this.qAvoid = avoid;
    this.qOccupied = occupied;
    this.relax(start, from, 0, -1);
    let goal = -1;
    let goalCost = Infinity;
    let expansions = 0;
    // bounded work per query (an unreachable target would otherwise relax every link in range)
    while (heap.size && expansions < PURSUIT.maxExpansions && this.work < PURSUIT.routeWork) {
      const f = heap.topCost();
      const id = heap.pop();
      if (f >= goalCost) break;
      const l = this.links[id];
      const cost = sStamp[id] === gen ? sBest[id] : Infinity;
      if (f > cost + hypot2(l.end.x - target.x, l.end.z - target.z) * hk + 1e-9) continue; // stale entry
      if (l.to === to) {
        const c = cost + (hypot2(l.end.x - target.x, l.end.z - target.z) * (to === GROUND ? PURSUIT.walkDetour : 1)) / NINJA.chaseSpeed;
        if (c < goalCost) {
          goalCost = c;
          goal = l.id;
        }
        continue;
      }
      if (this.isDominated(l.to, l.end, cost, gen)) continue;
      expansions++;
      this.relax(l.end, l.to, cost, l.id);
    }
    this.relaxed += this.work;
    if (goal < 0) return null;
    const out: NavLink[] = [];
    for (let id = goal; id >= 0; id = sStamp[id] === gen ? sPrev[id] : -1) out.unshift(this.links[id]);
    return out;
  }
  private isDominated(surf: number, pos: Vec3, cost: number, gen: number): boolean {
    const se = this.surfExp.get(surf);
    if (!se || se.gen !== gen) return false;
    const detour = surf === GROUND ? PURSUIT.walkDetour : 1;
    const pts = se.pts;
    for (let k = 0; k < pts.length; k += 3) {
      if (pts[k + 2] + (hypot2(pts[k] - pos.x, pts[k + 1] - pos.z) * detour) / NINJA.chaseSpeed <= cost + 1e-6) return true;
    }
    return false;
  }

  /** Relax every link leaving `surf` from `fromPos` (cost so far `base`, reached through link `parent`). */
  private relax(fromPos: Vec3, surf: number, base: number, parent: number): void {
    const gen = this.qGen;
    const sBest = this.sBest;
    const sPrev = this.sPrev;
    const sStamp = this.sStamp;
    const ground = this.gIds;
    const rejected = this.qRejected;
    const avoid = this.qAvoid;
    const occupied = this.qOccupied;
    const target = this.qTarget;
    const hk = this.qHk;
    const onGround = surf === GROUND;
    const detour = onGround ? PURSUIT.walkDetour : 1; // (the cost keeps its exact form: (d × detour) / speed)
    // Per-surface triangle-inequality dominance (covers both GROUND and raised platforms): if an earlier expansion on
    // `surf` at `(px, pz)` with cost `pc` already reaches `fromPos` at cost `<= base`, then for every outgoing link `l`
    // on `surf`, `pc + walk(p, l.start) <= pc + walk(p, fromPos) + walk(fromPos, l.start) <= base + walk(fromPos, l.start)`.
    let se = this.surfExp.get(surf);
    if (!se) {
      se = { gen, pts: [] };
      this.surfExp.set(surf, se);
    } else if (se.gen !== gen) {
      se.gen = gen;
      se.pts.length = 0;
    } else if (this.isDominated(surf, fromPos, base, gen)) {
      return;
    }
    se.pts.push(fromPos.x, fromPos.z, base);
    const list = onGround ? NO_LINKS : (this.out.get(surf) ?? NO_LINKS);
    const count = onGround ? this.qGroundN : list.length;
    const R2 = 2 * R;
    // (distances through hypot2: Math.hypot bit for bit, no boxed arguments or result)
    for (let i = 0; i < count; i++) {
      const l = onGround ? this.links[ground[i]] : list[i];
      if (this.work >= PURSUIT.routeWork) return; // the work budget is checked inside the relaxation loop (S52)
      this.work++;
      if (rejected.has(l.id)) continue;
      const c0 = base + (hypot2(fromPos.x - l.start.x, fromPos.z - l.start.z) * detour) / NINJA.chaseSpeed + l.time;
      const b = sStamp[l.id] === gen ? sBest[l.id] : Infinity;
      if (c0 >= b) continue; // (penalties are ≥ 0: no need to cost them)
      if (l.to !== this.qTo && this.isDominated(l.to, l.end, c0, gen)) continue;
      // penalties: a squad-mate's planned link nearby (a second pursuer flanks), and a landing a living body occupies
      let second = false;
      for (let j = 0; j < avoid.length; j++) {
        const o = avoid[j];
        if ((o.id !== l.id && o.kind !== 'walk' && hypot2(o.start.x - l.start.x, o.start.z - l.start.z) < PURSUIT.secondLinkRadius) || o.id === l.id) {
          second = true;
          break;
        }
      }
      let landed = false;
      if (l.kind !== 'walk' && l.kind !== 'drop')
        for (let j = 0; j < occupied.length; j++) {
          const o = occupied[j];
          if (hypot2(o.x - l.end.x, o.z - l.end.z) < R2 && Math.abs(o.y - l.end.y) < H) {
            landed = true;
            break;
          }
        }
      // (v5.7b: the penalties are summed FIRST, then added — the exact association of the original
      // `c0 + penalty(l)`; regrouping changes the last bit and can flip a tie between two links)
      const c = c0 + ((second ? PURSUIT.secondLinkPenalty : 0) + (landed ? PURSUIT.occupiedPenalty : 0));
      if (c < b) {
        sBest[l.id] = c;
        sPrev[l.id] = parent;
        sStamp[l.id] = gen;
        this.heap.push(l.id, c + hypot2(l.end.x - target.x, l.end.z - target.z) * hk);
      }
    }
  }
  private qGen = 0;
  private qTo = GROUND;
  private qHk = 0;
  private qTarget: Vec3 = { x: 0, y: 0, z: 0 };
  private qGroundN = 0;
  private qRejected: ReadonlySet<number> = new Set();
  private qAvoid: readonly NavLink[] = [];
  private qOccupied: readonly Vec3[] = [];
  private readonly heap = new MinHeap();
  private work = 0;
  private gStamp = new Uint32Array(0);
  private gIds = new Int32Array(0);
  private gCount = 0;
  private gGen = 0;
}

const NO_LINKS: readonly NavLink[] = [];

/**
 * Math.hypot(a, b) as V8 computes it, bit for bit, without allocating — for two reasons: ALLOCATION (V8's builtin takes
 * and returns BOXED numbers; the heap profile of the search put almost all of its allocation there) and DETERMINISM
 * ACROSS ENGINES (other engines' Math.hypot may differ in the last bit — WebKit's libm does for (1, 5) — while this
 * function gives the same bits everywhere, so every engine plans the same routes). Same algorithm as V8's (src/builtins/math.tq: scale by the
 * larger magnitude, Kahan-summed squares, sqrt × max) — verified identical on 2·10⁷ random pairs incl. zeros,
 * negatives and tiny values; the routes and every hash are unchanged.
 */
function hypot2(a: number, b: number): number {
  const x = Math.abs(a);
  const y = Math.abs(b);
  if (x === Infinity || y === Infinity) return Infinity;
  if (x !== x || y !== y) return NaN;
  const max = x > y ? x : y;
  if (max === 0) return 0;
  let sum = 0;
  let comp = 0;
  let n = x / max;
  let t = n * n - comp;
  let q = sum + t;
  comp = q - sum - t;
  sum = q;
  n = y / max;
  t = n * n - comp;
  q = sum + t;
  comp = q - sum - t;
  sum = q;
  return Math.sqrt(sum) * max;
}

/** In-place ascending heapsort of a[0..n) (unique link ids): no allocation. */
function sortIds(a: Int32Array, n: number): void {
  const down = (i: number, size: number): void => {
    for (;;) {
      const l = 2 * i + 1;
      if (l >= size) return;
      const r = l + 1;
      const m = r < size && a[r] > a[l] ? r : l;
      if (a[m] <= a[i]) return;
      const t = a[i];
      a[i] = a[m];
      a[m] = t;
      i = m;
    }
  };
  for (let i = (n >> 1) - 1; i >= 0; i--) down(i, n);
  for (let end = n - 1; end > 0; end--) {
    const t = a[0];
    a[0] = a[end];
    a[end] = t;
    down(0, end);
  }
}

/** A small binary min-heap of (id, cost), reused across queries (no tuples, no destructuring swaps). */
class MinHeap {
  private ids: number[] = [];
  private cs: number[] = [];
  private n = 0;
  get size(): number {
    return this.n;
  }
  clear(): void {
    this.n = 0;
  }
  topCost(): number {
    return this.cs[0];
  }
  push(id: number, c: number): void {
    let i = this.n++;
    this.ids[i] = id;
    this.cs[i] = c;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.cs[p] <= this.cs[i]) break;
      this.swap(i, p);
      i = p;
    }
  }
  /** Removes the top and returns its id (read topCost() first for its cost). */
  pop(): number {
    const top = this.ids[0];
    const last = this.n - 1;
    this.swap(0, last);
    this.n--;
    let i = 0;
    for (;;) {
      const l = 2 * i + 1;
      const r = l + 1;
      let m = i;
      if (l < this.n && this.cs[l] < this.cs[m]) m = l;
      if (r < this.n && this.cs[r] < this.cs[m]) m = r;
      if (m === i) break;
      this.swap(i, m);
      i = m;
    }
    return top;
  }
  private swap(a: number, b: number): void {
    const ti = this.ids[a];
    this.ids[a] = this.ids[b];
    this.ids[b] = ti;
    const tc = this.cs[a];
    this.cs[a] = this.cs[b];
    this.cs[b] = tc;
  }
}

const cache = new WeakMap<PhysicsWorld, NavGraph>();
/** The nav graph of a simulation's world (built on first use, cached per PhysicsWorld). */
const stepQueries = new WeakMap<PhysicsWorld, { t: number; n: number }>();
/** May a route query run this step (PURSUIT.queriesPerStep per Sim)? Counts it when it may. */
export function routeTicket(phys: PhysicsWorld, time: number): boolean {
  let q = stepQueries.get(phys);
  if (!q || q.t !== time) stepQueries.set(phys, (q = { t: time, n: 0 }));
  if (q.n >= PURSUIT.queriesPerStep) return false;
  q.n++;
  return true;
}

export function navFor(phys: PhysicsWorld): NavGraph {
  let g = cache.get(phys);
  if (!g) cache.set(phys, (g = new NavGraph(phys)));
  return g;
}

/**
 * Build (and cache) the pursuit nav graph of a simulation's world now — call at level load so the first chase does
 * not pay for it mid-fight (S50). Idempotent; pursuit builds it lazily otherwise.
 */
export function prepareNav(physics: PhysicsWorld): void {
  navFor(physics);
}
