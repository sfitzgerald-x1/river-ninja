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
import type { ZoneKind } from '../../core/contract';
import { BODY_SIZE, MAX_WALK_SLOPE_DEG } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { distXZ, forwardFromYaw, yawOf } from '../../core/math';
import { bodyBox, type PhysicsWorld, type WallContact } from '../../core/physics';
import { jumpArc } from '../shared/kinematics';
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
} as const;

/** Highest obstacle a ninja jumps: the fixed-step apex of NINJA.jumpSpeed (≈ 1.97 m) minus a margin (≈ 1.82 m). */
export const JUMP_CLEARANCE = jumpArc(NINJA.jumpSpeed, false).apex - STEER.clearanceMargin;

const HAZARDS: readonly ZoneKind[] = ['deepWater', 'killVolume'];
const R = BODY_SIZE.ninja.radius;
const H = BODY_SIZE.ninja.height;
const WALK_NORMAL_Y = Math.cos((MAX_WALK_SLOPE_DEG * Math.PI) / 180);

export type SteerResult = 'arrived' | 'moving' | 'blocked';

export interface SteerBody {
  readonly pos: Vec3;
  readonly vel: Vec3;
  readonly grounded: boolean;
}

/** Is a ninja body standing with its feet at `feet` inside (or with its feet dipping into) a hazard zone? */
export function hazardAt(phys: PhysicsWorld, feet: Vec3, margin = 0): boolean {
  const b: Box3 = bodyBox({ pos: { x: feet.x, y: feet.y - 0.5, z: feet.z }, radius: R + margin, height: H + 0.5 });
  for (const k of HAZARDS) if (phys.inZone(b, k)) return true;
  return false;
}

/** Footprint sample offsets (x, z pairs): centre + 4 corners. */
const FOOT: readonly number[] = [0, 0, -R, -R, R, -R, -R, R, R, R];

/** Highest surface under a ninja footprint centred at x/z (centre + 4 corners) at or below `fromY`, and whether a solid made it. */
export function groundTop(phys: PhysicsWorld, x: number, z: number, fromY: number): { y: number; solid: boolean; trunk: boolean; yOther: number; otherSolid: boolean } {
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
    let g = phys.groundHeight(sx, sz, fromY);
    if (g.y > y + 1e-6) {
      y = g.y;
      solid = g.solid !== null;
      trunk = g.solid !== null && g.solid.tag === 'trunk';
    }
    if (g.solid !== null && g.solid.tag === 'trunk') g = phys.groundHeight(sx, sz, g.solid.box.min.y + 0.01);
    if (g.y > yOther + 1e-6) {
      yOther = g.y;
      otherSolid = g.solid !== null;
    }
  }
  return { y, solid, trunk, yOther, otherSolid };
}

/**
 * Bottom of an unwalkable (steeper than MAX_WALK_SLOPE_DEG) downhill TERRAIN slope that starts at x/z, followed along
 * `dir` until it flattens or a solid takes over (≤ 12 m): the height the body would end up at. A walkable or rising
 * spot returns its own height. Used so a near-vertical terrain drop is measured in full (S16), not step by step.
 */
export function steepDescentBottom(phys: PhysicsWorld, x: number, z: number, dir: Vec3, fromY: number): number {
  let g = groundTop(phys, x, z, fromY);
  if (g.solid || phys.terrain.normal(x, z).y >= WALK_NORMAL_Y) return g.y;
  let y = g.y;
  for (let s = 0.25; s <= 12; s += 0.25) {
    const nx = x + dir.x * s;
    const nz = z + dir.z * s;
    g = groundTop(phys, nx, nz, y + MOVE.stepHeight);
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
export function safeFooting(phys: PhysicsWorld, from: Vec3, x: number, z: number): boolean {
  const top = groundTop(phys, x, z, from.y + MOVE.stepHeight + 0.05).y;
  if (from.y - top > STEER.maxDrop) return false;
  const l = Math.hypot(x - from.x, z - from.z);
  if (l > 1e-4 && from.y - top > MOVE.stepHeight * 0.25) {
    const bottom = steepDescentBottom(phys, x, z, { x: (x - from.x) / l, y: 0, z: (z - from.z) / l }, from.y + MOVE.stepHeight + 0.05);
    if (from.y - bottom > STEER.maxDrop) return false;
  }
  return !hazardAt(phys, { x, y: top, z });
}

/** Farthest distance (≤ `want`) a ninja can travel from `from` along `dir` without entering a hazard or a deep drop. */
export function safeTravel(phys: PhysicsWorld, from: Vec3, dir: Vec3, want: number, stepLen = 0.1): number {
  let ok = 0;
  for (let s = stepLen; s < want; s += stepLen) {
    if (!safeFooting(phys, from, from.x + dir.x * s, from.z + dir.z * s)) return ok;
    ok = s;
  }
  return want > 0 && safeFooting(phys, from, from.x + dir.x * want, from.z + dir.z * want) ? want : ok;
}

interface Probe {
  ok: boolean;
  /** A solid obstacle within JUMP_CLEARANCE sits at the near probe: jump now. */
  jump: boolean;
  /** Refused by a tree trunk low enough that it would once have been jumped (NOTREE: find the gap round it). */
  trunk?: boolean;
}

export class Steering {
  /** Wanted horizontal velocity (x/z) for this step. */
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

  constructor(side: 1 | -1 = 1) {
    this.side = side;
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

  /** Probe one direction from `pos` (each probe distance clamped to `cap`). */
  private probe(phys: PhysicsWorld, pos: Vec3, dir: Vec3, cap = Infinity): Probe {
    let jump = false;
    let carry = -Infinity; // feet height carried over a jumped obstacle
    for (const d0 of [STEER.probeClose, STEER.probeNear, STEER.probeFar]) {
      const d = Math.min(d0, cap);
      const x = pos.x + dir.x * d;
      const z = pos.z + dir.z * d;
      const t = groundTop(phys, x, z, pos.y + JUMP_CLEARANCE);
      // NOTREE: a tree TRUNK's top is never what a blade stands on or jumps onto — the support is the ground / ledge /
      // rock beside it; the trunk itself is a collision obstacle (the body check below), walked round through the gap
      const g = t.trunk ? { y: t.yOther, solid: t.otherSolid } : t;
      const rise = g.y - pos.y;
      if (rise < -STEER.maxDrop) return { ok: false, jump };
      // a steep downhill terrain slope: measure the WHOLE drop from where the body stands (S16)
      if (rise < -MOVE.stepHeight * 0.25 && !g.solid && pos.y - steepDescentBottom(phys, x, z, dir, pos.y + JUMP_CLEARANCE) > STEER.maxDrop) return { ok: false, jump };
      if (hazardAt(phys, { x, y: g.y, z }, STEER.hazardMargin)) return { ok: false, jump };
      const step = rise > MOVE.stepHeight;
      if (step && !g.solid && phys.terrain.normal(x, z).y < WALK_NORMAL_Y) return { ok: false, jump }; // steep terrain = wall
      const obstacle = step && g.solid; // a discontinuous rise: must be jumped
      const feetY = Math.max(step ? g.y + 0.02 : Math.max(g.y, pos.y) + MOVE.stepHeight + 0.02, carry);
      if (!phys.isFree(bodyBox({ pos: { x, y: feetY, z }, radius: R * 0.85, height: H - 0.05 }))) return { ok: false, jump, trunk: t.trunk };
      if (obstacle) {
        carry = g.y + 0.02;
        if (d <= STEER.probeNear) jump = true;
      }
    }
    return { ok: true, jump };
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
    const trunkGap = (!direct.ok && direct.trunk) || (direct.ok && body.grounded && this.pressedTrunk(goalDir)) ? this.trunkGap(phys, body, goalYaw) : null;
    if (direct.ok && !(body.grounded && this.pressed(goalDir))) {
      this.following = false;
      dir = goalDir;
      jump = direct.jump;
    } else if (trunkGap) {
      // NOTREE: a tree trunk in the way (one that would once have been jumped) — through the nearest gap beside it
      // (a wall-follow under way stays engaged: its side is kept, see trunkGap)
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
  for (const [sx, sz] of [[0, 0], [-R / 2, -R / 2], [R / 2, -R / 2], [-R / 2, R / 2], [R / 2, R / 2]]) y = Math.max(y, phys.groundHeight(x + sx, z + sz, fromY).y);
  return y;
}

export function surfaceTravel(phys: PhysicsWorld, from: Vec3, dir: Vec3, want: number, maxDrop: number, kinematic: boolean, hazards = true): number {
  const probeY = from.y + MOVE.stepHeight + 0.05;
  // support under the body's inner half (centre + corners at R/2): the body may never end hanging over the edge
  const groundTop = (_p: PhysicsWorld, x: number, z: number, fromY: number) => ({ y: innerSupport(phys, x, z, fromY) });
  const base = groundTop(phys, from.x, from.z, probeY).y;
  const hs: number[] = [base];
  let ok = 0;
  // kinematic (a 0.3 s hop): fine 0.05 m samples; steered goals: 0.2 m (an edge still shows as a drop between samples)
  const ds = kinematic ? 0.05 : 0.2;
  const win = Math.round(1 / ds);
  for (let s = ds; s <= want + 1e-9; s += ds) {
    const x = from.x + dir.x * s;
    const z = from.z + dir.z * s;
    const g = groundTop(phys, x, z, Math.max(probeY, hs[hs.length - 1] + MOVE.stepHeight + 0.05));
    const prev = hs[hs.length - 1];
    if (kinematic) {
      if (base - g.y > maxDrop || g.y - base > MOVE.stepHeight) break;
      if (!phys.isFree(bodyBox({ pos: { x, y: Math.max(g.y, from.y) + 0.02, z }, radius: R * 0.95, height: H - 0.05 }))) break;
    } else {
      const back = hs[Math.max(0, hs.length - win)];
      if (prev - g.y > maxDrop || back - g.y > Math.min(1, s) + maxDrop) break;
    }
    if (hazards && hazardAt(phys, { x, y: g.y, z })) break;
    hs.push(g.y);
    ok = s;
  }
  return ok;
}
