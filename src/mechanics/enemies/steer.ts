// Ground steering for enemy ninjas (no navmesh in v1, plan §4 "Movement").
// Seek the goal in a straight line, probing 0.75 m and 1.5 m ahead along the wanted direction:
//   - a rise ≤ MOVE.stepHeight is walked (moveAndCollide steps it), and so is continuous walkable terrain (slope < 50°);
//   - a SOLID obstacle up to JUMP_CLEARANCE (the real fixed-step jump apex minus a margin) is jumped;
//   - a drop ≤ STEER.maxDrop is taken;
//   - anything else — taller solids, steep terrain, deep drops, 'deepWater' / 'killVolume' — is refused.
// When the straight line is refused (or the body is pressed against a wall, from moveAndCollide's contacts) the
// steerer WALL-FOLLOWS: it keeps one side (deflecting up to 170° from the goal direction on that side) until the
// straight line is clear again. A stall (no movement) of STEER.followTimeout switches to the other side once; a second
// stall gives up ('blocked') until the goal changes. Callers add their own net-progress timeouts on top.
import type { Solid, ZoneKind } from '../../core/contract';
import { BODY_SIZE, MAX_WALK_SLOPE_DEG } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { distXZ, forwardFromYaw, yawOf } from '../../core/math';
import type { PhysicsWorld, WallContact } from '../../core/physics';
import { jumpArc, supportOnCap } from '../shared/kinematics';
import { MOVE, NINJA } from '../shared/tuning';

export const STEER = {
  probeClose: 0.3, // m ahead: the first step (hazard edges, corners)
  probeNear: 0.75, // m ahead: obstacle / jump trigger distance
  probeFar: 1.5, // m ahead: look-ahead for walls, drops and hazards
  clearanceMargin: 0.15, // m kept below the real jump apex
  hazardMargin: 0.12, // m the steered body keeps clear of hazard zones (the final per-step check uses none)
  maxDrop: 6, // m: drops deeper than this are refused
  followTimeout: 2.5, // s stalled while wall-following → try the other side (once)
  stallSpeed: 0.3, // m/s: slower than this counts as stalled
  goalMoved: 1, // m: a goal that moves this much starts a fresh steering episode
  deflectDeg: [25, 50, 75, 100, 125, 150, 170] as readonly number[],
  gapStepDeg: 5, // NOTREE: the gap search round a tree trunk, in steps of this many degrees…
  gapMaxDeg: 60, // …to this far either side of the goal (beyond it: the ordinary wall-follow)
  gapReach: 0.75, // m: how far each gap probe looks (row by row through a grove)
  lowMaxDeg: 175, // a walker who never jumps: his search round a low obstacle goes on to this far either side (lowGap)
} as const;

/** Highest obstacle a ninja jumps: the fixed-step apex of NINJA.jumpSpeed (≈ 1.97 m) minus a margin (≈ 1.82 m). */
export const JUMP_CLEARANCE = jumpArc(NINJA.jumpSpeed, false).apex - STEER.clearanceMargin;

const HAZARDS: readonly ZoneKind[] = ['deepWater', 'killVolume'];
const R = BODY_SIZE.ninja.radius;
const H = BODY_SIZE.ninja.height;
const WALK_NORMAL_Y = Math.cos((MAX_WALK_SLOPE_DEG * Math.PI) / 180);
const WALK_GRADE = Math.tan((MAX_WALK_SLOPE_DEG * Math.PI) / 180);
/** m: half the baseline over which the physics takes the ground's gradient (core/physics.ts SLOPE_BASE; footFirst.test.ts holds the two together). */
const SLOPE_BASE = 0.35;

export type SteerResult = 'arrived' | 'moving' | 'blocked';

export interface SteerBody {
  readonly pos: Vec3;
  readonly vel: Vec3;
  readonly grounded: boolean;
}

/**
 * WHO WALKS, for a class that is not built like a ninja (the blue knight stood for good against gravestones 0.7 m high: the feeler took his
 * way for free, being narrower than he is, and the stone for something he would jump). A given body is felt at nearly its full width;
 * `jumps: false`: whatever he would have to jump is a wall, and he goes round it (lowGap). Not given: the ninja's, exactly as ever.
 */
export interface Walker {
  readonly radius: number;
  readonly height: number;
  readonly jumps: boolean;
}

// ALLOCATIONS (perf budget): the hot probes below fill module scratch boxes / ground results that the physics queries
// read synchronously and keep no reference to; every value a caller can hold is still its own.
const HAZARD_BOX: Box3 = { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };
const BODY_BOX: Box3 = { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };
/** bodyBox({ pos: (x, y, z), radius, height }) into the module scratch BODY_BOX: the same arithmetic, no allocation. */
function bodyBoxAt(x: number, y: number, z: number, radius: number, height: number): Box3 {
  BODY_BOX.min.x = x - radius;
  BODY_BOX.min.y = y;
  BODY_BOX.min.z = z - radius;
  BODY_BOX.max.x = x + radius;
  BODY_BOX.max.y = y + height;
  BODY_BOX.max.z = z + radius;
  return BODY_BOX;
}

/** Is a ninja body standing with its feet at `feet` inside (or with its feet dipping into) a hazard zone? */
export function hazardAt(phys: PhysicsWorld, feet: Vec3, margin = 0): boolean {
  return hazardAtXYZ(phys, feet.x, feet.y, feet.z, margin);
}
/** hazardAt with the feet as numbers (no point object). `ahead`: asked by one who looks AHEAD, through walls too, not for a place where a body
 *  stands or arrives: a zone that only gives back whoever comes down behind a wall (Zone.returnOnly) is passed over. */
export function hazardAtXYZ(phys: PhysicsWorld, x: number, y: number, z: number, margin = 0, ahead = false): boolean {
  // = bodyBox({ pos: { x, y: y - 0.5, z }, radius: R + margin, height: H + 0.5 }), into a scratch box
  const r = R + margin;
  const fy = y - 0.5;
  HAZARD_BOX.min.x = x - r;
  HAZARD_BOX.min.y = fy;
  HAZARD_BOX.min.z = z - r;
  HAZARD_BOX.max.x = x + r;
  HAZARD_BOX.max.y = fy + (H + 0.5);
  HAZARD_BOX.max.z = z + r;
  for (let i = 0; i < HAZARDS.length; i++) if (phys.inZone(HAZARD_BOX, HAZARDS[i], ahead)) return true;
  return false;
}

/** Footprint sample offsets (x, z pairs): centre + 4 corners. */
const FOOT: readonly number[] = [0, 0, -R, -R, R, -R, -R, R, R, R];

/** groundTop's result. */
export interface GroundTop {
  y: number;
  solid: boolean;
  trunk: boolean;
  yOther: number;
  otherSolid: boolean;
}
const newGroundTop = (): GroundTop => ({ y: 0, solid: false, trunk: false, yOther: 0, otherSolid: false });
/** The ground sample groundTop reads its physics query into (read before the next query). */
const GT_SAMPLE: { y: number; solid: Solid | null } = { y: 0, solid: null };

/** What a height can be asked of: the world, or the solids near a stretch of a way (GroundNear). */
export type GroundAsked = Pick<PhysicsWorld, 'groundHeight'>;
/** THE GROUND NEAR A STRETCH: `fetch` asks the world once for all solids within `m` of the straight way between two points, and `groundHeight` answers from them
 *  as the world would. Good for that stretch, in this step. */
export class GroundNear implements GroundAsked {
  private phys: PhysicsWorld | null = null;
  private readonly solids: Solid[] = [];
  private n = 0;
  private readonly box: Box3 = { min: { x: 0, y: -1e6, z: 0 }, max: { x: 0, y: 1e6, z: 0 } };
  fetch(phys: PhysicsWorld, x0: number, z0: number, x1: number, z1: number, m: number): void {
    const { min, max } = this.box;
    min.x = Math.min(x0, x1) - m;
    min.z = Math.min(z0, z1) - m;
    max.x = Math.max(x0, x1) + m;
    max.z = Math.max(z0, z1) + m;
    this.phys = phys;
    this.n = phys.queryInto(this.box, this.solids);
  }
  groundHeight(x: number, z: number, fromY: number, out: { y: number; solid: Solid | null } = { y: 0, solid: null }): { y: number; solid: Solid | null } {
    out.y = this.phys!.groundHeightAmong(this.solids, this.n, x, z, fromY, out);
    return out;
  }
}

/** Highest surface under a ninja footprint centred at x/z (centre + 4 corners) at or below `fromY`, and whether a solid
 *  made it. Pass `out` to have it filled and returned instead of a new object (the hot callers below each own one). */
export function groundTop(phys: GroundAsked, x: number, z: number, fromY: number, out?: GroundTop): GroundTop {
  let y = -Infinity;
  let solid = false;
  let trunk = false;
  // NOTREE: the highest support among the samples that are NOT a tree trunk's top (what a body would stand on or jump
  // onto: a trunk top is never support) — the ground beside / under a trunk sample is read below the trunk
  let yOther = -Infinity;
  let otherSolid = false;
  // indexed over a module constant: no per-call tuple arrays, no array-destructuring iterators (a hot allocator)
  for (let i = 0; i < FOOT.length; i += 2) {
    const sx = x + FOOT[i];
    const sz = z + FOOT[i + 1];
    const g = phys.groundHeight(sx, sz, fromY, GT_SAMPLE);
    if (g.y > y + 1e-6) {
      y = g.y;
      solid = g.solid !== null;
      trunk = g.solid !== null && (g.solid.tag === 'trunk' || g.solid.slideTop === true); // (#470: a cap is no floor either)
    }
    if (g.solid !== null && (g.solid.tag === 'trunk' || g.solid.slideTop === true)) phys.groundHeight(sx, sz, g.solid.box.min.y + 0.01, GT_SAMPLE);
    if (g.y > yOther + 1e-6) {
      yOther = g.y;
      otherSolid = g.solid !== null;
    }
  }
  const r = out ?? newGroundTop();
  r.y = y;
  r.solid = solid;
  r.trunk = trunk;
  r.yOther = yOther;
  r.otherSolid = otherSolid;
  return r;
}
/** groundTop(...).y, without a result object (its own scratch: the number is the caller's). */
export function groundTopY(phys: PhysicsWorld, x: number, z: number, fromY: number): number {
  return groundTop(phys, x, z, fromY, GT_Y).y;
}
const GT_Y = newGroundTop();
/** Scratch results of the hot callers (each its own: no caller's value is overwritten by another's query). */
const GT_DESCENT = newGroundTop();
const GT_FOOTING = newGroundTop();
const GT_PROBE = newGroundTop();

/**
 * Bottom of an unwalkable (steeper than MAX_WALK_SLOPE_DEG) downhill TERRAIN slope that starts at x/z, followed along
 * `dir` until it flattens or a solid takes over (≤ 12 m): the height the body would end up at. A walkable or rising
 * spot returns its own height. Used so a near-vertical terrain drop is measured in full (S16), not step by step.
 */
export function steepDescentBottom(phys: PhysicsWorld, x: number, z: number, dir: Vec3, fromY: number): number {
  let g = groundTop(phys, x, z, fromY, GT_DESCENT);
  if (g.solid || phys.terrain.normal(x, z).y >= WALK_NORMAL_Y) return g.y;
  let y = g.y;
  for (let s = 0.25; s <= 12; s += 0.25) {
    const nx = x + dir.x * s;
    const nz = z + dir.z * s;
    g = groundTop(phys, nx, nz, y + MOVE.stepHeight, GT_DESCENT);
    if (g.solid || g.y > y + 1e-3) break;
    y = g.y;
    if (phys.terrain.normal(nx, nz).y >= WALK_NORMAL_Y) break;
  }
  return y;
}

/**
 * Is it safe for a ninja to stand with its feet over x/z when it now stands at `from`? False over a hazard zone or past a
 * drop deeper than STEER.maxDrop. Used for lunges and as the final check on every voluntary move.
 */
export function safeFooting(phys: PhysicsWorld, from: Vec3, x: number, z: number, ahead = false): boolean {
  const top = groundTop(phys, x, z, from.y + MOVE.stepHeight + 0.05, GT_FOOTING).y;
  if (from.y - top > STEER.maxDrop) return false;
  if (supportOnCap(phys, x, top, z, BODY_SIZE.ninja.radius, BODY_SIZE.ninja.height)) return false; // (#470 gate C)
  const l = Math.hypot(x - from.x, z - from.z);
  if (l > 1e-4 && from.y - top > MOVE.stepHeight * 0.25) {
    const bottom = steepDescentBottom(phys, x, z, { x: (x - from.x) / l, y: 0, z: (z - from.z) / l }, from.y + MOVE.stepHeight + 0.05);
    if (from.y - bottom > STEER.maxDrop) return false;
  }
  return !hazardAtXYZ(phys, x, top, z, 0, ahead);
}

/** Would the physics stop a body at x/z, feet at `y`, that walks along `dir` (unit, XZ) — terrain that lifts it, steeper than the walk limit, uphill
 *  along either axis it moves on? (PhysicsWorld's own test: the gradient under the leading edge, its middle and both corners.) A
 *  height gained per step does not show it: a 53° bank crossed at 45° rises 0.375 m in 0.4 m. */
function bankStops(phys: PhysicsWorld, ax0: number, az0: number, y: number, dx: number, dz: number): boolean {
  const t = phys.terrain, r = BODY_SIZE.ninja.radius, here = t.height(ax0, az0);
  for (const ax of [0, 1]) {
    const s = Math.sign(ax ? dz : dx);
    if (Math.abs(ax ? dz : dx) < 1e-3) continue;
    for (let k = -1; k <= 1; k++) {
      const px = ax0 + (ax ? k * r * 0.9 : s * r), pz = az0 + (ax ? s * r : k * r * 0.9), h = t.height(px, pz);
      if (h <= here || h < y - MOVE.stepHeight) continue; // (ground that does not rise; or it walks on a solid over that ground: `y` is the HIGHEST point under it)
      const gx = (t.height(px + SLOPE_BASE, pz) - t.height(px - SLOPE_BASE, pz)) / (2 * SLOPE_BASE);
      const gz = (t.height(px, pz + SLOPE_BASE) - t.height(px, pz - SLOPE_BASE)) / (2 * SLOPE_BASE);
      if ((ax ? gz : gx) * s > 0 && gx * gx + gz * gz > WALK_GRADE * WALK_GRADE) return true;
    }
  }
  return false;
}
/** One line of canWalk: every WALK_LINE.step of it is footing a walker may take from the last (a step up, a drop it takes, no
 *  bank the physics stops it on, no hazard) with room for its body over a step's height. Returns where its feet come out, or null. */
function walkLine(phys: PhysicsWorld, a: Vec3, bx: number, bz: number): Vec3 | null {
  const len = Math.hypot(bx - a.x, bz - a.z), n = Math.max(1, Math.ceil(len / WALK_LINE.step));
  const r = BODY_SIZE.ninja.radius, at = { ...a }, ux = (bx - a.x) / (len || 1), uz = (bz - a.z) / (len || 1);
  for (let i = 1; i <= n; i++) {
    const x = a.x + ((bx - a.x) * i) / n, z = a.z + ((bz - a.z) * i) / n;
    if (bankStops(phys, at.x, at.z, at.y, ux, uz)) return null;
    if (!safeFooting(phys, at, x, z)) return null;
    const y = groundTop(phys, x, z, at.y + MOVE.stepHeight + 0.05, GT_FOOTING).y;
    if (y > at.y + MOVE.stepHeight + 0.05) return null;
    if (!phys.isFree({ min: { x: x - r, y: y + MOVE.stepHeight + 0.05, z: z - r }, max: { x: x + r, y: y + BODY_SIZE.ninja.height, z: z + r } })) return null;
    at.x = x;
    at.y = y;
    at.z = z;
  }
  return at;
}
/** The bounds of canWalk: its sample step (at 0.4 a body's width jumps a gap of 1.1 m), the longest way it judges, how far its bent lines swing out. */
export const WALK_LINE = { step: 0.2, max: 30, bow: 4 } as const;
/**
 * Is there a way ON FOOT from `from` to `to` (feet)? Bounded, no search: the straight line, else one bent to either side round
 * what stands in it, half way or right in front of it; never more than 5 lines. False means "not confirmed", not "none".
 */
export function canWalk(phys: PhysicsWorld, from: Vec3, to: Vec3): boolean {
  const dx = to.x - from.x, dz = to.z - from.z, len = Math.hypot(dx, dz);
  if (len > WALK_LINE.max) return false;
  const there = (p: Vec3 | null) => !!p && Math.abs(p.y - to.y) <= MOVE.stepHeight + 0.05;
  if (there(walkLine(phys, from, to.x, to.z))) return true;
  if (len < 1) return false;
  const bow = Math.min(WALK_LINE.bow, len / 2);
  for (const k of [0.5, 0.05]) for (const s of [1, -1]) {
    const m = walkLine(phys, from, from.x + dx * k - (dz / len) * bow * s, from.z + dz * k + (dx / len) * bow * s);
    if (m && there(walkLine(phys, m, to.x, to.z))) return true;
  }
  return false;
}

/** Farthest distance (≤ `want`) a ninja can travel from `from` along `dir` without entering a hazard or a deep drop. */
export function safeTravel(phys: PhysicsWorld, from: Vec3, dir: Vec3, want: number, stepLen = 0.1): number {
  let ok = 0;
  for (let s = stepLen; s < want; s += stepLen) {
    if (!safeFooting(phys, from, from.x + dir.x * s, from.z + dir.z * s, true)) return ok;
    ok = s;
  }
  return want > 0 && safeFooting(phys, from, from.x + dir.x * want, from.z + dir.z * want, true) ? want : ok;
}

interface Probe {
  readonly ok: boolean;
  /** A solid obstacle within JUMP_CLEARANCE sits at the near probe: jump now. */
  readonly jump: boolean;
  /** Refused by a tree trunk low enough that it would once have been jumped (NOTREE: find the gap round it); for a walker who never
   *  jumps: by anything that low (lowGap). */
  readonly trunk?: boolean;
}
/** Every probe outcome is one of these frozen constants (a probe's answer is a value, never mutated): no allocation. */
const PROBES: readonly Probe[] = [
  Object.freeze({ ok: false, jump: false }),
  Object.freeze({ ok: false, jump: true }),
  Object.freeze({ ok: true, jump: false }),
  Object.freeze({ ok: true, jump: true }),
  Object.freeze({ ok: false, jump: false, trunk: false }),
  Object.freeze({ ok: false, jump: true, trunk: false }),
  Object.freeze({ ok: false, jump: false, trunk: true }),
  Object.freeze({ ok: false, jump: true, trunk: true }),
];
const probeResult = (ok: boolean, jump: boolean, trunk?: boolean): Probe =>
  trunk === undefined ? PROBES[(ok ? 2 : 0) + (jump ? 1 : 0)] : PROBES[4 + (trunk ? 2 : 0) + (jump ? 1 : 0)];

export class Steering {
  /** Wanted horizontal velocity (x/z) for this step. */
  /** Ground it may not step onto from where it is (shared/battle.ts closedGround); undefined: none. */
  closed: ((from: Vec3, x: number, z: number) => boolean) | undefined;
  wish: Vec3 = { x: 0, y: 0, z: 0 };
  /** Set when the path needs a jump this step (the body applies NINJA.jumpSpeed when grounded). */
  jump = false;
  /** Yaw of the direction actually taken (for facing). */
  moveYaw: number | null = null;
  /** True while wall-following (debug). */
  following = false;
  private side: 1 | -1;
  private flips = 0;
  private gaveUp = false;
  private stallT = 0;
  private goal: Vec3 | null = null;
  private walls: WallContact[] = [];
  private jumpCd = 0;

  /** half width of the feeler, its height over ground he walks and over what he jumps onto, and whether that is passable */
  private readonly feelR: number;
  private readonly feelH: number;
  private readonly feelTop: number;
  private readonly jumps: boolean;

  constructor(side: 1 | -1 = 1, walker?: Walker) {
    this.side = side;
    this.feelR = walker ? walker.radius * 0.98 : R * 0.85;
    // (the feeler starts a step's height over the ground: a given body's ends at the top of his head, so he walks under what he fits under)
    this.feelH = walker ? walker.height - MOVE.stepHeight - 0.02 : H - 0.05;
    this.feelTop = walker ? walker.height - 0.02 : H - 0.05;
    this.jumps = walker?.jumps ?? true;
  }

  /** Clear this step's outputs (call once per update before seeking). */
  clearOutputs(): void {
    this.wish = { x: 0, y: 0, z: 0 };
    this.jump = false;
    this.moveYaw = null;
  }

  /** Forget the current episode (new goal, new behaviour). */
  resetEpisode(): void {
    this.following = false;
    this.flips = 0;
    this.gaveUp = false;
    this.stallT = 0;
    this.goal = null;
  }

  tick(dt: number): void {
    this.jumpCd = Math.max(0, this.jumpCd - dt);
  }

  /** Feed the wall contacts of the last moveAndCollide (a body pressed into a wall counts as blocked). */
  observeWalls(walls: WallContact[]): void {
    this.walls = walls;
  }

  /** A grounded red blocked on a level indoor leg: try just that bearing again, with his actual headroom. */
  fitsUnder(phys: PhysicsWorld, pos: Vec3, dir: Vec3, cap: number): boolean {
    if (this.gaveUp || this.pressed(dir)) return false;
    const p = this.probe(phys, pos, dir, cap, true);
    return p.ok && !p.jump;
  }

  /** Probe one direction from `pos` (each probe distance clamped to `cap`). */
  private probe(phys: PhysicsWorld, pos: Vec3, dir: Vec3, cap = Infinity, indoor = false): Probe {
    let jump = false, neededHeadroom = false;
    let carry = -Infinity; // feet height carried over a jumped obstacle
    // (the three probe distances read in order — indexed, so no per-call array or iterator)
    for (let i = 0; i < 3; i++) {
      const d0 = i === 0 ? STEER.probeClose : i === 1 ? STEER.probeNear : STEER.probeFar;
      const d = Math.min(d0, cap);
      const x = pos.x + dir.x * d;
      const z = pos.z + dir.z * d;
      if (this.closed?.(pos, x, z)) return probeResult(false, jump);
      const t = groundTop(phys, x, z, pos.y + JUMP_CLEARANCE, GT_PROBE);
      // NOTREE: a tree TRUNK's top is never what a blade stands on or jumps onto — the support is the ground / ledge /
      // rock beside it; the trunk itself is a collision obstacle (the body check below), walked round through the gap
      // (read into locals now: steepDescentBottom below queries the ground again)
      const tTrunk = t.trunk;
      const gy = tTrunk ? t.yOther : t.y;
      const gSolid = tTrunk ? t.otherSolid : t.solid;
      const rise = gy - pos.y;
      if (rise < -STEER.maxDrop) return probeResult(false, jump);
      // a steep downhill terrain slope: measure the WHOLE drop from where the body stands (S16)
      if (rise < -MOVE.stepHeight * 0.25 && !gSolid && pos.y - steepDescentBottom(phys, x, z, dir, pos.y + JUMP_CLEARANCE) > STEER.maxDrop) return probeResult(false, jump);
      if (hazardAtXYZ(phys, x, gy, z, STEER.hazardMargin, true)) return probeResult(false, jump);
      const step = rise > MOVE.stepHeight;
      if (step && !gSolid && phys.terrain.normal(x, z).y < WALK_NORMAL_Y) return probeResult(false, jump); // steep terrain = wall
      const obstacle = step && gSolid; // a discontinuous rise: must be jumped
      if (obstacle && !this.jumps) return probeResult(false, jump, this.lowAt(phys, x, pos.y, z));
      const feetY = Math.max(step ? gy + 0.02 : Math.max(gy, pos.y) + MOVE.stepHeight + 0.02, carry);
      if (!phys.isFree(bodyBoxAt(x, feetY, z, this.feelR, step ? this.feelTop : this.feelH))) {
        // The usual feeler adds a step to his height. Under a stairwell lip the whole standing body can fit without that extra step.
        if (indoor && !step && !tTrunk && phys.isFree(bodyBoxAt(x, Math.max(gy, pos.y), z, R, H))) {
          neededHeadroom = true;
          continue;
        }
        return probeResult(false, jump, this.jumps ? tTrunk : this.lowAt(phys, x, pos.y, z));
      }
      if (obstacle) {
        carry = gy + 0.02;
        if (d <= STEER.probeNear) jump = true;
      }
    }
    return probeResult(!indoor || neededHeadroom, jump); // a retry must account for the refusal
  }

  /** What blocks a walker who never jumps at x/z, feet at `y`: is it low (nothing of it between jump height and the top of his head)? Taller
   *  things are a wall to everyone, and the ordinary wall-follow's. */
  private lowAt(phys: PhysicsWorld, x: number, y: number, z: number): boolean {
    return phys.isFree(bodyBoxAt(x, y + JUMP_CLEARANCE, z, this.feelR, Math.max(0.05, this.feelTop - JUMP_CLEARANCE)));
  }

  /** Pressed against something low that faces `dir` (`pressed`, for solids a ninja would jump)? */
  private pressedLow(dir: Vec3, y: number): boolean {
    for (const w of this.walls) if (w.solid && w.solid.box.max.y - y <= JUMP_CLEARANCE && w.normal.x * dir.x + w.normal.z * dir.z < -0.7) return true;
    return false;
  }

  /** Pressed against a tree TRUNK facing `dir`? */
  private pressedTrunk(dir: Vec3): boolean {
    for (const w of this.walls) if (w.solid?.tag === 'trunk' && w.normal.x * dir.x + w.normal.z * dir.z < -0.3) return true;
    return false;
  }

  /**
   * NOTREE — the GAP round a tree trunk: the passable direction closest to the goal's, in fine steps either side
   * (STEER.gapStepDeg up to 90°), probed over a short reach (a 1.2 m gap between 0.6 m stems is threaded row by row).
   */
  private trunkGap(phys: PhysicsWorld, body: SteerBody, goalYaw: number): { dir: Vec3; jump: boolean } | null {
    // the current side first (no flip-flopping along a sealed row), and only directions that lead THROUGH the row
    // (≤ STEER.gapMaxDeg off the goal): sideways along a row with no passable gap is the wall-follow's job — exactly
    // what a tall trunk row gets (a low trunk is never worse for pursuit than a tall one)
    // while a wall-follow is under way (the gap search found nothing passable earlier) only ITS side is searched: a
    // sealed row is followed to its end, never flip-flopped along
    const sides: readonly (1 | -1)[] = this.following ? [this.side] : [this.side, -this.side as 1 | -1];
    for (const s of sides)
      for (let deg = STEER.gapStepDeg; deg <= STEER.gapMaxDeg; deg += STEER.gapStepDeg) {
        const d = forwardFromYaw(goalYaw + s * ((deg * Math.PI) / 180));
        const pr = this.probe(phys, body.pos, d, STEER.gapReach);
        if (pr.ok && !(body.grounded && this.pressed(d))) {
          this.side = s;
          return { dir: d, jump: pr.jump };
        }
      }
    return null;
  }

  /**
   * The way round something LOW for a walker who never jumps: between gravestones his way is free over some 15 degrees only, which the
   * wall-follow's 25 to 50 degree steps miss. Fine steps, a short look, the free direction nearest the goal's. Past gapMaxDeg it is a
   * wall-follow: that keeps its side, and takes the other as soon as its own has nothing free (between stones nobody waits for a stall).
   */
  private lowGap(phys: PhysicsWorld, body: SteerBody, goalYaw: number): { dir: Vec3; jump: boolean } | null {
    const near = this.side, far = -this.side as 1 | -1;
    const rounds: readonly (readonly (1 | -1)[])[] = this.following ? [[near], [far]] : [[near, far]];
    for (const sides of rounds)
      for (let deg = STEER.gapStepDeg; deg <= STEER.lowMaxDeg; deg += STEER.gapStepDeg)
        for (const s of sides) {
          const d = forwardFromYaw(goalYaw + s * ((deg * Math.PI) / 180));
          const pr = this.probe(phys, body.pos, d, STEER.gapReach);
          if (!pr.ok || (body.grounded && this.pressed(d))) continue;
          this.side = s;
          if (deg > STEER.gapMaxDeg) this.following = true;
          return { dir: d, jump: pr.jump };
        }
    return null;
  }

  /** Is the body pressed against a wall that faces the direction `dir`? */
  private pressed(dir: Vec3): boolean {
    for (const w of this.walls) if (w.normal.x * dir.x + w.normal.z * dir.z < -0.7) return true;
    return false;
  }

  /**
   * Steer toward `goal` at up to `speed`. Writes `wish` (+ `jump`); 'arrived' within `arrive` m (x/z), 'blocked' when
   * no direction is passable or the episode gave up, else 'moving'.
   */
  /**
   * `capDirect` (S54): clamp each DIRECT probe toward the goal to the remaining distance — for an approach to a
   * validated take-off right in front of a wall (a narrow corridor), where the fixed look-ahead would see the wall
   * beyond the goal. Deflection probes keep their full distance; every hazard / footing / contact check still runs.
   */
  seek(phys: PhysicsWorld, body: SteerBody, goal: Vec3, speed: number, arrive: number, dt: number, capDirect = false): SteerResult {
    this.clearOutputs();
    if (!this.goal || distXZ(this.goal, goal) > STEER.goalMoved) {
      this.resetEpisode();
      this.goal = { ...goal };
    }
    const dx = goal.x - body.pos.x;
    const dz = goal.z - body.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= arrive) {
      this.following = false;
      return 'arrived';
    }
    if (this.gaveUp) return 'blocked';
    const brake = Math.sqrt(2 * NINJA.accel * Math.max(0, dist - arrive * 0.5));
    const v = Math.min(speed, brake);
    const goalYaw = yawOf({ x: dx, y: 0, z: dz });
    const goalDir = forwardFromYaw(goalYaw);
    let dir: Vec3 | null = null;
    let jump = false;
    const direct = this.probe(phys, body.pos, goalDir, capDirect ? dist : Infinity);
    const pressedOn = direct.ok && body.grounded && (this.jumps ? this.pressedTrunk(goalDir) : this.pressedLow(goalDir, body.pos.y));
    const trunkGap = (!direct.ok && direct.trunk) || pressedOn ? (this.jumps ? this.trunkGap(phys, body, goalYaw) : this.lowGap(phys, body, goalYaw)) : null;
    if (direct.ok && !(body.grounded && this.pressed(goalDir))) {
      this.following = false;
      dir = goalDir;
      jump = direct.jump;
    } else if (trunkGap) {
      // NOTREE: a tree trunk in the way (one that would once have been jumped) — through the nearest gap beside it
      // (a wall-follow under way stays engaged: its side is kept, see trunkGap); for a walker who never jumps, round anything low (lowGap)
      dir = trunkGap.dir;
      jump = trunkGap.jump;
    } else {
      // entering a wall-follow: pick the side whose free direction is closest to the goal; then commit to it
      const sides: (1 | -1)[] = this.following ? [this.side] : [this.side, -this.side as 1 | -1];
      this.following = true;
      search: for (const deg of STEER.deflectDeg) {
        for (const s of sides) {
          const d = forwardFromYaw(goalYaw + s * ((deg * Math.PI) / 180));
          const pr = this.probe(phys, body.pos, d);
          if (pr.ok && !(body.grounded && this.pressed(d))) {
            dir = d;
            jump = pr.jump;
            this.side = s;
            break search;
          }
        }
      }
    }
    // stall detection while wall-following (or fully blocked): other side once, then give up
    const moving = Math.hypot(body.vel.x, body.vel.z) > STEER.stallSpeed;
    if ((this.following || !dir) && !moving) this.stallT += dt;
    else if (moving) this.stallT = 0;
    if (this.stallT >= STEER.followTimeout) {
      this.stallT = 0;
      if (this.flips === 0) {
        this.flips = 1;
        this.side = -this.side as 1 | -1;
      } else {
        this.gaveUp = true;
        return 'blocked';
      }
    }
    if (!dir) return 'blocked';
    if (jump && body.grounded && this.jumpCd <= 0) {
      this.jump = true;
      this.jumpCd = 0.4;
    }
    this.wish = { x: dir.x * v, y: 0, z: dir.z * v };
    this.moveYaw = yawOf(dir);
    return 'moving';
  }
}

/**
 * DEFENSIVE MOVES NEVER LEAVE THE CURRENT SURFACE (one rule for the back-step, the throw-band retreat and ring moves):
 * how far (≤ `want`) a body at `from` may move along the horizontal unit `dir` without losing more than `maxDrop` of
 * height relative to its take-off support, and without entering a hazard. Clipped before the edge (0.05 m samples).
 * - kinematic (the back-step, which cannot jump): also no rise above MOVE.stepHeight and the body clear of solids.
 * - steered (retreat, ring): rises are left to steering; on continuous terrain the drop is measured over the last 1 m
 *   of path (an average steeper than 45° plus maxDrop is an edge), so walkable slopes stay allowed.
 */
/** Highest support under the body's inner half (centre + corners at R/2) at or below fromY: the body may stand here. */
export function innerSupport(phys: PhysicsWorld, x: number, z: number, fromY: number): number {
  let y = -Infinity;
  for (let i = 0; i < INNER.length; i += 2) y = Math.max(y, phys.groundHeight(x + INNER[i], z + INNER[i + 1], fromY, GT_SAMPLE).y);
  return y;
}
/** innerSupport from solids fetched beforehand: `near` holds, in its first `n` places, all that can carry these points (PhysicsWorld.groundHeightAmong). */
export function innerSupportAmong(phys: PhysicsWorld, near: readonly Solid[], n: number, x: number, z: number, fromY: number): number {
  let y = -Infinity;
  for (let i = 0; i < INNER.length; i += 2) y = Math.max(y, phys.groundHeightAmong(near, n, x + INNER[i], z + INNER[i + 1], fromY));
  return y;
}
/** innerSupport's sample offsets (x, z pairs), in its order: centre + corners at R/2. */
const INNER: readonly number[] = [0, 0, -R / 2, -R / 2, R / 2, -R / 2, -R / 2, R / 2, R / 2, R / 2];
/** surfaceTravel's sampled heights (reused; surfaceTravel is never re-entered). */
const ST_HEIGHTS: number[] = [];
/** m of its way whose solids are asked for at once, the box round them, and the solids (reused likewise). */
const ST_STRETCH = 3;
const ST_BOX: Box3 = { min: { x: 0, y: -1e6, z: 0 }, max: { x: 0, y: 1e6, z: 0 } };
const ST_NEAR: Solid[] = [];

export function surfaceTravel(phys: PhysicsWorld, from: Vec3, dir: Vec3, want: number, maxDrop: number, kinematic: boolean, hazards = true): number {
  const probeY = from.y + MOVE.stepHeight + 0.05;
  // support under the body's inner half (centre + corners at R/2): the body may never end hanging over the edge
  const base = innerSupport(phys, from.x, from.z, probeY);
  const hs = ST_HEIGHTS;
  hs.length = 0;
  hs.push(base);
  let ok = 0;
  // kinematic (a 0.3 s hop): fine 0.05 m samples; steered goals: 0.2 m (an edge still shows as a drop between samples)
  const ds = kinematic ? 0.05 : 0.2;
  const win = Math.round(1 / ds);
  let asked = -1;
  let n = 0;
  for (let s = ds; s <= want + 1e-9; s += ds) {
    const x = from.x + dir.x * s;
    const z = from.z + dir.z * s;
    // (innerSupport, from the solids near this stretch of the way: a red who looks for a place round a player 40 m off goes 17 such ways in one step)
    if (s > asked) {
      asked = s + ST_STRETCH;
      const m = R / 2 + 0.05, x1 = from.x + dir.x * asked, z1 = from.z + dir.z * asked;
      ST_BOX.min.x = Math.min(x, x1) - m;
      ST_BOX.max.x = Math.max(x, x1) + m;
      ST_BOX.min.z = Math.min(z, z1) - m;
      ST_BOX.max.z = Math.max(z, z1) + m;
      n = phys.queryInto(ST_BOX, ST_NEAR);
    }
    const fromY = Math.max(probeY, hs[hs.length - 1] + MOVE.stepHeight + 0.05);
    let gy = -Infinity;
    for (let i = 0; i < INNER.length; i += 2) gy = Math.max(gy, phys.groundHeightAmong(ST_NEAR, n, x + INNER[i], z + INNER[i + 1], fromY));
    const prev = hs[hs.length - 1];
    if (kinematic) {
      if (base - gy > maxDrop || gy - base > MOVE.stepHeight) break;
      if (!phys.isFree(bodyBoxAt(x, Math.max(gy, from.y) + 0.02, z, R * 0.95, H - 0.05))) break;
    } else {
      const back = hs[Math.max(0, hs.length - win)];
      if (prev - gy > maxDrop || back - gy > Math.min(1, s) + maxDrop) break;
    }
    if (hazards && hazardAtXYZ(phys, x, gy, z, 0, true)) break;
    hs.push(gy);
    ok = s;
  }
  return ok;
}
