// Movement & parkour motor (3D): the kinematic controller of the player. It alone owns pos / vel / yaw and every
// locomotion state (docs/mechanics/plan.md §2). Combat steers it only through the per-step MotorDirective.
//
// Integration convention (shared/kinematics.ts): semi-implicit Euler at FIXED_DT — gravity into vel.y first, then
// physics.moveAndCollide moves the body by vel·dt.
//
// Mode overview (MotorMode → finer internal flags):
//   ground  — run / sprint (while held) / walk / sneak / crouch; vault + wall-run entries on wall contact (never a climb:
//             climbs attach only from the air — a jump-started airtime or a real fall — and head-on contact with a
//             climbable face on the ground just stops the body)
//   air     — jump, double jump, wall jump, coyote, buffer, apex hang, jump cut
//   slide   — slide, long jump out, crawl (`crawling`) under low ceilings
//   dodge / airDash — i-frame windows (the roll's tail is jump- and attack-cancellable)
//   wallRun — along the wall (`runUp` false) or straight up it (`runUp` true)
//   wallSlide, climb (`climbZone` for 'climb' volumes), ledgeHang, mantle (`vaulting` for vaults)
//   hurt / dead
//
// Invariants:
//   - The body never rests overlapping a solid: mantles / vaults follow a pre-validated collision-free path.
//   - Wall freshness (plan §2 R1): a wall run, a wall jump and the double-jump refill need a FRESH wall.
//   - The air dash is restored only by standing on the ground or finishing a mantle (R2).
//   - Keyboard 8-way (M-8DIR): propulsion and every decision use the keys held NOW; only the FACING sees the release
//     grace — after a staggered two-key release on the ground the body keeps the world-space diagonal it was moving
//     along until it stops or a key is held (never in the air). The body yaw IS the published view yaw, so every
//     no-stick fallback (backstep, unsteered air dash, a no-stick jump's facing) goes where the body visibly faces.
import { GATE_NUDGE_SPEED } from '../../core/gates';
import type { AnimState, ControlCue, FireZoneView, GameEvents, InputState, Level, SimContext, Solid, SurfaceKind } from '../../core/contract';
import { BODY_SIZE, CROUCH_HEIGHT, FIXED_DT, MAX_WALK_SLOPE_DEG, moveDirWorld } from '../../core/contract';
import type { Box3, Vec2, Vec3 } from '../../core/math';
import { angleDiff, box3, boxContainsXZ, boxesOverlap, clamp, dampAngle, forwardFromYaw, lerp, rightFromYaw, smoothstep, yawOf } from '../../core/math';
import { bodyBox, type Contacts, type WallContact } from '../../core/physics';
import { fireField } from '../shared/fire';
import { applyGravity, arriveOnCap, isSlideTop, onCap, placeOnGround, UNSTANDABLE_EXIT_MAX_DROP } from '../shared/kinematics';
import { denseDepth, denseShare } from '../shared/growth';
import { FREE, type MotorDirective, type MotorMode, type MotorView } from '../shared/player';
import { ABILITY, COMBAT, FIRE, MOVE, PLAYER, REACH, STEEP } from '../shared/tuning';

export const BODY_R = BODY_SIZE.player.radius;
/** v5.1: the free Phase step's motor rules — shared ABILITY.phase.stepLockout / airSteps (the defaults hold until those
 *  keys are on main): the lockout between two applied steps, and the steps per AIRBORNE period. */
const PHASE_V51 = {
  stepLockout: (ABILITY.phase as { stepLockout?: number }).stepLockout ?? 0.5,
  airSteps: (ABILITY.phase as { airSteps?: number }).airSteps ?? 2,
};
/** Pick 2 / v4.9: a Phase step ends at least this far (m) from hostile burning ground (body footprint to the patch
 *  edge) — more than one tick of sprint (0.21 m), so the commit tick's own ground movement cannot reach the fire.
 *  (To mirror as shared ABILITY.phase.fireClearance.) */
const PHASE_FIRE_CLEARANCE = 0.3;
/** v4.10 / v4.11: the spacing (m) of the world-aligned lattice that settles a fire overlap whose named samples are wet. */
const FIRE_GRID = 0.05;
export const STAND_HEIGHT = BODY_SIZE.player.height;
const EPS = 1e-6;
const DEG = Math.PI / 180;

/**
 * Motor-internal thresholds that are not gameplay tuning (shared/tuning.ts MOVE holds every gameplay number).
 * Reported to the mechanics lead.
 */
export const LOCAL = {
  /** m/s pushed into the wall while wall-running / sliding / climbing so the contact never flickers. */
  wallPress: 1,
  /** LIP-SLIDE (the leg 3 slot line's finding): a wall-attached state (wall slide / cling, a climb held down) that asks
   *  to move DOWN but is held up — not grounded, on ground he cannot stand on (a steep lip under the footprint) — lets go
   *  after this long (s), and the air / slope rules take him down. Before it a wall slide could rest at zero velocity
   *  for as long as forward was held into the face. */
  unstandableRelease: 0.2,
  /** s of a climb leap (speed decays from climbLeapSpeed to climbUpSpeed: ≈ 1.4 m). */
  climbLeapTime: 0.2,
  /** Body top sits this far below the ledge top while hanging. */
  hangDrop: 0.1,
  /** R7 standing: the share of the footprint that must be supported, the narrowest contributing top, the terrain grid. */
  standMinArea: 0.15,
  standMinWidth: 0.12,
  standBlock: 0.05, // m: heightfield cells finer than this are judged at their own nodes, all in the band (R8c)
  /** s a released key of a held keyboard diagonal still counts (M-8DIR: no facing snap on a two-key release). */
  keyReleaseGrace: 0.07,
  /** rad/s: the minimum (linear) body turn onto the heading for keyboard input — 45° in ≈ 0.065 s. */
  keyTurnRate: 12,
  /** m from the body centre to an overhanging slab's outer edge that can still be grabbed (an eave ≤ ≈ 1 m deep). */
  eaveReach: 0.9,
  /** m/s of horizontal speed toward an eave that counts as intent to grab it with no stick (review S1). */
  eaveMinSpeed: 2,
  /** Input (or velocity) counts as "toward the wall" above this dot product with −normal. */
  towardDot: 0.3,
  skidTime: 0.15,
  /** Footstep intervals (s): plan §1.5. */
  footWalk: 0.32,
  footRun: 0.24,
  footSprint: 0.17,
  /** × jumpSpeed upward pop when climbing out of the top of a 'climb' zone. */
  climbZoneTopPop: 0.55,
  /** Landing events below this impact speed are not emitted (stairs, snap-down, teleports). */
  minLandImpact: 2,
  /** Mantle / vault paths clear the top by this much. */
  mantleClearance: 0.05,
  /** Mantle / vault paths are validated with a body pose every this many meters. */
  pathSample: 0.1,
  /** Physics resting epsilon: a body rests this far above its support (core/physics EPS). */
  restEps: 0.001,
  /** DENSE GROWTH (speeds: MOVE.dense): the time constants (s) of the easing in and out, and the most (m/s²) the easing
   *  may take off him: a sprint wades in, it never hits a wall. */
  denseIn: 0.4,
  denseOut: 0.2,
  denseMaxDecel: 9.8,
  /** … and (s) the fading of a sprint carried in from outside, so that skimming along the edge is no way to keep one. */
  denseSprintOut: 1,
  /** … and (s) of sprinting in the clear before he is carrying a sprint in at all. */
  denseSprintEarn: 0.5,
  /** m: the assassination snapTo is refused beyond this ground-plane distance (v4.1); upward, above
   *  COMBAT.assassinLevelTolerance (a behind assassination legitimately snaps a victim's step higher). */
  snapMaxDist: 4.5,
  /** m: a hazard return settles no higher than this above the shore / last safe ground it searches around (M-RETURN). */
  returnMaxRise: 1.0,
  /** the widest ring (m) searched round a return's base, on its own side of every wall and gate (MOVE.safeReturnRadius is the usual one) */
  returnWiden: 6,
  /** Feet at least this far under the surface count as wading (speed × waterSpeedMul, loud). */
  wadeMinDepth: 0.05,
  /**
   * W-ENTRY: a sprint that walks off DRY ground into water starts a water run with the feet up to this far under the
   * surface (skimSurfaceTol elsewhere): a bank that meets half a metre of water at once is run onto, not waded into.
   * Proposed shared name MOVE.waterRunEntryDepth.
   */
  waterRunEntryDepth: (MOVE as { waterRunEntryDepth?: number }).waterRunEntryDepth ?? 0.8,
  /** W-ENTRY: an entry from the bed rises to the surface at most this much per tick (no pop of the body or the camera). */
  skimRisePerTick: 0.12,
  waterRunStep: 0.15, // M-WATER: a water run follows a surface step where one water record meets another (river → pond, reach → reach): down up to this at each join, up out of this ONE budget per run
  /** A jump into a climbable face within this angle of its normal climbs even at sprint speed (lead ruling). */
  climbHeadOnDeg: 30,
  /** VINES TAKE HOLD FROM THE GROUND (user, 2026-12-23: "climbing vines should auto activate upon running up to them"): the wish within this
   *  angle of the vine's normal, forward held. Vines only; every other climbable face still wants a jump. */
  vineGrabDeg: 40,
  /** ... a vine whose top is less than this (m) above the feet is a step to vault or mantle, not a climb (as the climb cue has it). */
  vineGrabMinTop: 1.5,
  /** ... and not again for this long (s, counted on the ground) after he let go of one or climbed down to its foot, unless he turns away. */
  vineGrabPause: 0.5,
  /** The uphill sample of the lip exception must be within this of the footprint support (m). */
  steepLipTol: 0.1,
  /** Normal-y hysteresis for a body that is already grounded (≈ 0.75° of slope): no flicker on a wobbling ≈ 50° bank. */
  steepGroundHyst: 0.01,
  /** The no-walking-into-refused-ground guard looks at least this far ahead along the step (m). */
  steepGuardAhead: 0.15,
  /** A terrain block (core's slope rule stopping a grounded step) keeps the push into it stripped within this (m). */
  terrainBlockRadius: 0.3,
  /** Pushing within this angle (°) of straight into a remembered terrain block also drops the tangential part. */
  blockStraightDeg: 20,
  /** While pressed against a terrain block, the walk anim starts above this speed (m/s) held this long (s). */
  blockAnimStart: 0.6,
  blockAnimHold: 0.15,
  /** Contour steering against a terrain block shows 'walk' after this much coherent displacement (m). */
  blockGlideDist: 0.09,
  /** s the locomotion anim hysteresis outlives the last terrain-block contact. */
  blockAnimMemory: 0.5,
  /** …and walking stops only below this speed (m/s) held blockAnimHold. */
  blockAnimStop: 0.12,
  /** Tangential travel in the grounded hysteresis band may not raise the support by more than this (m). */
  bandRiseTol: 0.005,
  // --- parkour flow (v3, plan §9.3) ---
  /** Climb speed multiplier on `material: 'vine'` faces. */
  vineClimbMul: 1.15,
  /** s the overspeed bleed is paused after any parkour move (refreshed by each further move): a chain keeps its speed. */
  flowWindow: 0.8,
  /** Speed vault: from this fraction of run speed the vault keeps the entry speed through the move (duration = path / speed). */
  speedVaultFrac: 0.95,
  /** Shortest speed vault (s): a thin fence or rail at run speed goes by in one quick arc of about this long. */
  vaultMinTime: 0.15,
  /** Speed mantle: reaching a ledge with at least this fraction of run speed toward it, forward held → pull-over. */
  speedMantleFrac: 0.9,
  speedMantleTime: 0.25,
  /** A speed mantle takes an edge as low as this above the feet (m): waist height. */
  speedMantleWaist: 0.6,

  /** Wall run up after a jump (plain walls, head-on): height gained (m), duration (s), and the post-apex window (s). */
  jumpRunUpHeight: 2.5,
  jumpRunUpTime: 0.4,
  jumpRunUpApexWindow: 0.15,
  // --- WALL KICKS (v3.1, plan §10.4: one rule set for every airborne wall contact that is not a head-on climb) ---
  /** Horizontal speed (m/s) an airborne contact needs to STICK (cling or along-run). */
  kickMinSpeed: 5,
  /** …only this much right after a kick: a kick that reaches a facing wall sticks again (zig-zag with Space only). */
  kickRestickSpeed: 1,
  kickRestickWindow: 0.8,
  /** Cling: slide down no faster than this (m/s) for clingTime (s), then an ordinary wall slide. */
  clingSlide: 1.5,
  clingTime: 0.35,
  /** Kick velocity: away from the wall and up (a fixed angle, no aiming; apex ≈ + 1.7 m above the kick point). */
  kickAway: 7,
  kickUp: 10.65, // vy for a kickApex rise
  kickApex: 1.7,
  /**
   * HEIGHT BUDGET (aggregate, per airtime; review of v3.1): no WALL MOVE — run up, kick, along-run lift — raises the
   * feet above the airtime's base (the ground, a climb or a climbable hang) + liftCap, and no plain (non-climbable)
   * edge above base + liftCap + body + hand reach (= edgeCap) can be grabbed / mantled / vaulted in that airtime,
   * however the body got up there (double jump, dash, …). Derived from the legitimate best cases: a ground jump (apex
   * ≈ 2.2 m) + the post-jump run up (2.5 m) ≈ 4.5 m of feet → a 6.65 m edge (single wall ≤ 7.0 m); a 2.5–4 m alley's
   * kicks to 4.35 m of feet hang from a 6.5 m roof. 9 m and the 12–14 m towers stay out of reach without a vine.
   */
  liftCap: 4.5,
  /** Share of the along-wall speed a kick keeps, and how far (°) the stick may bias it along the wall. */
  kickKeepAlong: 0.85,
  kickBiasDeg: 25,
  /** Space up to kickBuffer s BEFORE touching a wall kicks on contact; up to kickCoyote s AFTER leaving it still kicks. */
  kickBuffer: 0.15,
  kickCoyote: 0.15,
  /** Kicks per airtime; the same wall again (same face, or the same facing within kickSameDeg less than kickSameDist
   *  along it) gives no height — only a push away — until another wall or the ground. */
  maxKicks: 4,
  kickSameDeg: 45,
  kickSameDist: 1.5,
  /** s after a kick the kicked face cannot be stuck to again (pushing into it never re-sticks). */
  kickNoRestick: 0.3,
  /** s after a kick before the next kick (never twice off the same contact). */
  kickRearm: 0.12,
  /** Thin round stems (bamboo) deflect: radius (m) up to which a cylinder is a stem, the dead-centre band (m) that
   *  may still stop the body, and the share of speed kept sliding around it. */
  thinStemRadius: 0.3,
  /** NOTREE: the outward speed (m/s) that slides a body off a tree trunk's top (it is not a standing place). */
  treeTopShove: 3,
  /** NOTREE: the minimum extra fall speed (m/s) at which a trunk top's held height is paid back in the air. */
  treeDebtRate: 9,
  /** NOTREE: the sample spacing (m) of a top exit's swept path — thinner than any wall that could hide between samples. */
  topExitStep: 0.1,
  /** NOTREE: seconds a chosen top-exit bearing is kept while its path stays clear (no flipping between symmetric
   *  obstacles). */
  topExitCommit: 0.25,
  stemDeadCentre: 0.08,
  stemKeep: 0.97,
  /** …a dead-centre hit slips past at this share of speed (a bump, not a stop). */
  stemDeadKeep: 0.85,
  stemHold: 0.12,
  stemAimDeg: 35,
  stemMaxTurnDeg: 55,
  stemMaxHeadingDeg: 85,
  /** s of a kick's flight during which stick input toward the kicked wall is ignored (ends at the next wall / ground). */
  kickFlight: 0.6,
  /** An along-run entered after a kick is capped at sprint + this (m/s): no accelerating run → kick loops. */
  kickRunCapOver: 1.5,
  // --- control cues (HudView.affordances) ---
  /** m ahead the 'jump' cue looks for an obstacle, a ledge or a drop. */
  cueAhead: 2,
  /** s of running at run speed without sprinting before the 'sprint' cue. */
  cueSprintAfter: 1.5,
  /** m to the nearest grass / thicket for the 'sneak' cue. */
  cueCoverRange: 3,
  /** m to a climbable face on the ground for the 'climb' ("jump onto it") cue. */
  cueClimbRange: 1.5,
  /** m ahead the 'waterRun' cue looks for deep water while sprinting. */
  cueWaterRange: 4,
  /** m: … and no farther below his feet than this; once the cue shows it stays until the water is farther than cueWaterDropOff
   *  below (no flicker from stone to stone). A tip, not a promise that the run will start: it only stays off high bridges. */
  cueWaterDrop: 4,
  cueWaterDropOff: 5,
  /** m above the normal hand reach a ledge may be for the 'doubleJump' (ledge just out of reach) cue. */
  cueLedgeAbove: 1.5,
  /** A mantle onto a top narrower than this (m) arrives standing (no exit speed): trunk perches, posts. */
  perchSize: 1.2,
  // --- automatic landing roll (user, 24 Dec: fall from tall height without attacking → roll on landing, touchable) ---
  /** m fallen from airtime peak before landing triggers an automatic parkour roll (above normal jump 2.25 m & DJ 3.95 m). */
  autoRollMinFall: 5.0,
  /** s full duration of the automatic landing roll (uses the dodge roll clip and emits 'dodge' for sound/trails). */
  autoRollTime: 0.35,
  /** s from roll start when dodge, jump, or attack may cancel the roll (Lead: never locked into a warned blow). */
  autoRollCancelFrom: 0.15,
  /** Fast low crouched run speed (m/s) when holding Shift while crouched with no enemy actively alerted (between sneak 2.2 and run 8.5). */
  crouchSprintSpeed: 4.8,
  /** Early-tap buffer (s): a Shift tap in the last 0.2 s of the stealth-roll cooldown fires as soon as it ends. */
  stealthRollBuffer: 0.2,
  /** m/s minimum roll speed when moving or steering on landing (preserves faster entry speed up to sprintSpeed). */
  autoRollMinSpeed: 6.5,
  /** m/s short roll speed forward when landing stationary (≈ 1.58 m; skipped if full length is not clear). */
  autoRollStillSpeed: 4.5,
  /** m minimum safe distance ahead when moving/steering; below this, skip the roll and land standing. */
  autoRollMinLen: 0.8,
} as const;

/** Minimum seconds between silent crouch rolls (user choice: Variant B with 1.25 s cooldown; single source of truth). */
export const STEALTH_ROLL_COOLDOWN = 1.25;
/**
 * A wall FACE identified by its plane (horizontal normal + plane coordinate) and its extent along the plane — NOT by
 * solid id: coplanar pieces of one wall (the world's vinedBlock splits a wall into plain | vine | plain) are the same
 * face and share freshness, kicks and height history (review of flow A, B2).
 */
export interface FaceKey {
  nx: number;
  nz: number;
  /** Plane coordinate along the normal's dominant axis. */
  c: number;
  /** Extent along the face. */
  lo: number;
  hi: number;
  /** A solid belonging to a `Level.runLines` polyline: the whole curve counts as one face. */
  runLineId?: string;
}
export function faceOf(s: Solid, n: Vec3): FaceKey {
  const b = s.box;
  const runLineId = (s as { runLineId?: string }).runLineId;
  if (Math.abs(n.x) >= Math.abs(n.z)) return { nx: n.x, nz: n.z, c: n.x > 0 ? b.max.x : b.min.x, lo: b.min.z, hi: b.max.z, ...(runLineId ? { runLineId } : {}) };
  return { nx: n.x, nz: n.z, c: n.z > 0 ? b.max.z : b.min.z, lo: b.min.x, hi: b.max.x, ...(runLineId ? { runLineId } : {}) };
}
/** Same physical face: facing within FACE_SAME_DEG, the same plane (± 0.15 m), extents touching or < FACE_GAP apart. */
const FACE_SAME_COS = Math.cos((45 * Math.PI) / 180);
const FACE_GAP = 1.5;
export function sameFace(a: FaceKey, b: FaceKey): boolean {
  if (a.runLineId || b.runLineId) return a.runLineId === b.runLineId;
  return a.nx * b.nx + a.nz * b.nz > FACE_SAME_COS && Math.abs(a.c - b.c) < 0.15 && a.lo - FACE_GAP < b.hi && b.lo - FACE_GAP < a.hi;
}

/** Structural mirror of `RunLine` (contract.ts) so motor.ts compiles cleanly before and after the contract patch lands.
 *  Note for level authors: the player body is an axis-aligned box (half-width BODY_R = 0.35 m), so on a slanting stretch
 *  the line should sit a further `BODY_R * (|nx| + |nz| - 1)` m outward (up to 14.5 cm at 45°) clear of box corners. */
interface RunLineView {
  id: string;
  pts: readonly { x: number; z: number; topY: number }[];
  side: 1 | -1 | 'both';
}
interface RunLineProj {
  cx: number; cz: number; topY: number;
  nx: number; nz: number; tx: number; tz: number;
  dist: number; s: number; totalLen: number;
}
function projectRunLine(line: RunLineView, x: number, z: number): RunLineProj | null {
  const pts = line.pts;
  if (pts.length < 2) return null;
  let best: RunLineProj | null = null;
  let acc = 0;
  let totalLen = 0;
  for (let i = 0; i < pts.length - 1; i++) totalLen += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].z - pts[i].z);
  if (totalLen < 1e-6) return null;
  for (let i = 0; i < pts.length - 1; i++) {
    const p = pts[i], q = pts[i + 1], dx = q.x - p.x, dz = q.z - p.z, len = Math.hypot(dx, dz);
    if (len < 1e-6) continue;
    const t = clamp(((x - p.x) * dx + (z - p.z) * dz) / (len * len), 0, 1);
    const cx = p.x + dx * t, cz = p.z + dz * t, topY = lerp(p.topY, q.topY, t);
    const tx = dx / len, tz = dz / len, lx = -tz, lz = tx;
    const sd = (x - cx) * lx + (z - cz) * lz;
    if (line.side === 1 && sd < -0.35) { acc += len; continue; }
    if (line.side === -1 && sd > 0.35) { acc += len; continue; }
    const sgn = line.side === 'both' ? (sd >= 0 ? 1 : -1) : line.side;
    const dist = Math.hypot(x - cx, z - cz);
    if (!best || dist < best.dist) {
      best = { cx, cz, topY, nx: lx * sgn, nz: lz * sgn, tx, tz, dist, s: acc + len * t, totalLen };
    }
    acc += len;
  }
  return best;
}

/** Limited like running (contract: Zone.dense), and a combat drive in any of them. Not here = untouched: knockback, mantles,
 *  vaults, ledge moves and climbs. Rolls and air dashes are held by where they began. */
export const DENSE_MODES: readonly MotorMode[] = ['ground', 'air', 'slide', 'wallRun', 'swim'];

/** The motor's global horizontal speed cap (m/s): max(sprint + 1.5, the slide / long-jump maximum). */
export const SPEED_CAP = Math.max(MOVE.sprintSpeed + 1.5, MOVE.slideMaxSpeed);
/** Ground contacts whose normal y is below this are too steep to stand on (core's MAX_WALK_SLOPE_DEG): slide. */
const STEEP_NY = Math.cos((MAX_WALK_SLOPE_DEG * Math.PI) / 180);

/** cos(climbHeadOnDeg), with a 1e-9 tolerance so an exact 30° approach is head-on in every orientation (float rounding). */
/** The slide attack's anim (shared seam canSlideAttack). */
const isSlideAttack = (d: MotorDirective): boolean => d.anim?.anim === 'slideAttack';
const HEAD_ON_COS = Math.cos(LOCAL.climbHeadOnDeg * (Math.PI / 180)) - 1e-9;
const VINE_COS = Math.cos(LOCAL.vineGrabDeg * (Math.PI / 180)) - 1e-9;

type JumpKind = GameEvents['jump']['kind'];

/** NOTREE (user: "Drop tree climbing: trees are scenery you collide with at the base"): a solid tagged 'trunk' is
 *  collision only — no climb, ledge grab, mantle, vault, wall run, cling or wall jump; it deflects like a stem; its
 *  top is not a standing place. */
const isTree = (s: Solid | null | undefined): boolean => s?.tag === 'trunk';
/** A boss WARD (Fort.wards: a dynamic solid while the boss is engaged): it collides like any solid but is never a
 *  surface for parkour — no wall run, wall jump / cling, ledge grab, mantle, vault or climb on it, never a height source. */
const isWard = (s: Solid | null | undefined): boolean => s?.tag === 'ward';
/** NOTREE + WARD: a tree trunk or a boss ward is collision only for parkour (the lead: "treat 'ward' like 'trunk'"):
 *  no climb, grab, mantle, vault, wall run, cling or wall jump; never a standing place on top. (A trunk also deflects
 *  like a stem; a ward is a wall: he stops at it and slides along it.) */
/** SLIDE-TOP (`Solid.slideTop`, the Mechanics Lead's ruling: a pagoda's eave, a thin wall's or screen's top, a pier, a
 *  bell's dome): its top is never a floor, support, step-up or return pose (shed like a trunk's), and its faces are never
 *  grabbed, mantled, climbed, vaulted or wall-run; otherwise an ordinary solid: it stops him like a wall (no stem
 *  deflection, which stays a trunk's). Read through a structural type so this merges cleanly before and after the field. */
const noParkour = (s: Solid | null | undefined): boolean => isTree(s) || isWard(s) || isSlideTop(s);
type WallFaceLabel = '+x' | '-x' | '+z' | '-z';
const faceLabel = (n: Vec3): WallFaceLabel => (Math.abs(n.x) >= Math.abs(n.z) ? (n.x >= 0 ? '+x' : '-x') : n.z >= 0 ? '+z' : '-z');
/** Explicit opt-in wall-run permission on a `slideTop` solid:
 *  `true` = all upright faces ≥ wallRunMinWidth, or a list of outward face labels (`'+x' | '-x' | '+z' | '-z'`).
 *  Standing on top, ledge grabs, mantles, vaults, climbs, clings and vertical run-ups stay forbidden. */
export const hasRunSide = (s: Solid | null | undefined, n: Vec3): boolean => {
  const r = s?.runSide;
  return r === true || (Array.isArray(r) && r.includes(faceLabel(n)));
};

export interface Ledge {
  top: number;
  /** Wall normal (horizontal unit, pointing out of the wall toward the body). */
  normal: Vec3;
  /** Feet position on top of the ledge after the mantle. */
  dest: Vec3;
  /** Body height that fits at `dest` (standing, or crouched under a low roof). */
  destH: number;
  solid: Solid;
}

export interface MotorStepResult {
  /** A ground dodge or an air dash started this step (the Player resets the directive and interrupts combat). */
  dodgeStarted: boolean;
  /** Landing speed (m/s) if the motor landed this step, else 0. */
  landImpact: number;
  modeChanged: boolean;
}

/** Body passed to the pre-move hook (actor separation): the motor's own pos / vel objects. */
export interface MoveBody {
  pos: Vec3;
  vel: Vec3;
  radius: number;
  height: number;
}

/** This step's control input (mutable: a wall jump removes the input toward the wall). */
interface Ctl {
  input: InputState;
  d: MotorDirective;
  /** World move direction (length 0..1), after the wall-jump input lock. */
  wish: Vec3;
  wishMag: number;
  /** Raw stick (x = right, y = forward) for climbing / hanging (W/S/A/D as seen facing the wall). */
  stick: Vec2;
  /** World move direction BEFORE the wall-jump / kick lock (a deliberate air dash goes where the stick points). */
  rawWish?: Vec3;
}


const dotXZ = (a: Vec3, b: Vec3): number => a.x * b.x + a.z * b.z;
const lenXZ = (a: Vec3): number => Math.hypot(a.x, a.z);
const unitXZ = (a: Vec3): Vec3 => {
  const l = Math.hypot(a.x, a.z);
  return l > 1e-9 ? { x: a.x / l, y: 0, z: a.z / l } : { x: 0, y: 0, z: 0 };
};
const dist3 = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Move the horizontal velocity toward (tx, tz) by at most `step`. */
function steerXZ(vel: Vec3, tx: number, tz: number, step: number): void {
  const dx = tx - vel.x;
  const dz = tz - vel.z;
  const l = Math.hypot(dx, dz);
  if (l <= step || l < 1e-9) {
    vel.x = tx;
    vel.z = tz;
  } else {
    vel.x += (dx / l) * step;
    vel.z += (dz / l) * step;
  }
}

/** REVEAL: the clearance (m) a reveal push leaves beyond touching (the overlap is resolved by exactly overlap + skin). */
const REVEAL_SKIN = 0.02;

/** Static solids of a level (moving / runtime-dynamic solids are never "safe ground"). */
const staticSolids = new WeakMap<Level, Set<Solid>>();
function isStatic(level: Level, s: Solid): boolean {
  let set = staticSolids.get(level);
  if (!set || set.size !== level.solids.length) staticSolids.set(level, (set = new Set(level.solids)));
  return set.has(s);
}

const ATTACHED: readonly MotorMode[] = ['climb', 'ledgeHang', 'mantle', 'wallRun', 'wallSlide'];

export class Motor implements MotorView {
  pos: Vec3;
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw: number;
  mode: MotorMode = 'air';
  modeTime = 0;
  grounded = false;
  wallNormal: Vec3 | null = null;
  height: number = STAND_HEIGHT;
  sneaking = false;
  sprinting = false;
  dodgeInvulnerable = false;
  crouched = false;
  /** True when any enemy within combat range is actively alerted (or a boss is engaged), set by Player before step(). */
  enemiesAlerted = false;
  /** True during a roll started while crouched with no enemy actively alerted (quiet, low visibility, ends crouched). */
  stealthRoll = false;
  /** True while holding Shift in crouch with no enemy actively alerted (fast low crouched run). */
  crouchSprinting = false;
  /** Variant B: remaining cooldown (s) before another unalerted stealth roll may start (normal alerted combat dodge ignores this). */
  private stealthRollCd = 0;
  private stealthRollBuf = 0;
  /** Keeps crouch after a stealth roll even when KeyC toggle was cleared by input.ts; cleared by sneak tap, jump, or alert. */
  private stealthCrouchHold = false;
  /** Suppresses input.down.sneak after Shift broke crouch during an active alert; cleared on sneak release or fresh press. */
  private sneakSuppressed = false;
  /** Sim seconds this motor has run (anim timing). */
  time = 0;
  /** Called before every free-moving collision move (ground / air / slide / dodge / air dash / hurt): actor separation. */
  beforeMove: ((ctx: SimContext, body: MoveBody, grounded: boolean) => void) | null = null;
  /** THE DOOR-LINE NUDGE (the Lead's rule; the captain's `GameEvents.gateNudge`): the inward unit axis the Player hands
   *  in for THIS step while a fort's gate controller is nudging him off its gate / ward line, else null. See
   *  nudgeDisplace: a per-step DISPLACEMENT, never a velocity. */
  gateNudge: { x: number; z: number } | null = null;

  // --- jumping ---
  private jumpPending = false;
  private sincePress = Infinity;
  /** Seconds since the body left the ground without jumping (coyote). */
  airTime = 0;
  private canCoyote = false;
  /** Consecutive grounded steps on STANDABLE support (see standable()); ≥ 2 (or a real landing) refreshes the budget. */
  private standTicks = 0;
  /** This grounded stretch has STOOD (standTicks reached 2): walking off its edge keeps coyote time. Reset on landing. */
  private stood = false;
  /** This step's directive drives the body (an attack: setVelXZ, or an anim with moveScale ≤ 0): no sprint, no skim start,
   *  no slide / vault / wall run entered from the forced velocity. */
  private driven = false;
  /** The SLIDE ATTACK holds the slide's low profile (crouched, no jump) until its directive ends. */
  private slideAtk = false;
  /** Where the last Phase step itself ended: before that tick's ordinary movement. */
  phasedTo: Vec3 = { x: 0, y: 0, z: 0 };
  /** Times he has been put somewhere (reset: a respawn, a return, any other placement) instead of moving there. */
  placements = 0;
  /** The 'waterRun' cue is up for water ahead (its limit is wider while it is). */
  private cueWater = false;
  airJumpAvailable = true;
  airDashAvailable = true;
  /** v5.1: Phase steps left in this AIRBORNE period (PHASE_V51.airSteps; refilled exactly where the air dash is). */
  airPhaseLeft: number = PHASE_V51.airSteps;
  /** v5.1: seconds until the next Phase step is allowed (PHASE_V51.stepLockout after an APPLIED step; 0 = ready). */
  phaseLockT = 0;
  /** v5.1: why the last phaseStep was blocked ('lockout' / 'airSteps' / 'geometry'); undefined when not blocked. */
  phaseBlock: 'lockout' | 'airSteps' | 'state' | 'geometry' | undefined = undefined;
  private jumpCutArmed = false;
  lastJump: JumpKind | null = null;
  // --- sprint ---
  /** The sprint key (X, or Shift held ≥ sprintHold) is held this step (sprint lasts only while held). */
  sprintHeld = false;
  /** Released sprint on the ground: brake to run speed firmly (sprintReleaseDecel) until at or below it. */
  private sprintBrake = false;
  // --- walls ---
  wallCoyoteT = Infinity;
  private lastWallN: Vec3 = { x: 0, y: 0, z: -1 };
  private lastWallSolid: Solid | null = null;
  private attachN: Vec3 = { x: 0, y: 0, z: -1 };
  private attachSolid: Solid | null = null;
  /** Active `Level.runLines` polyline while wall-running along a curving fence, else null. */
  private activeRunLine: RunLineView | null = null;
  private activeRunLineSign: 1 | -1 = 1;
  private stickT = 0;
  lockT = 0;
  private lockN: Vec3 = { x: 0, y: 0, z: 0 };
  /** Wall freshness (R1): the last wall used this airtime and what it already granted. */
  private usedWall: FaceKey | null = null;
  private usedRan = false;
  private usedJumped = false;
  runUp = false;
  private runDir: Vec3 = { x: 0, y: 0, z: 1 };
  private runSpeed = 0;
  // --- climb / ledge / mantle / vault ---
  climbZone = false;
  climbDir: Vec2 | null = null;
  private leapT = 0;
  private leapDir: Vec2 = { x: 0, y: 1 };
  private climbLeapCd = 0;
  /** Re-attach cooldown after letting go / dropping (no ledge, climb, wall run or wall slide meanwhile). */
  attachCd = 0;
  /** > 0: no vine takes hold of him from the ground (vineGrabPause). */
  private vineCd = 0;
  /** ... and the normal of the vine he left (turning away from it ends the pause). */
  private vineN: Vec3 = { x: 0, y: 0, z: 0 };
  /** (b′) the ledge he just let go of from a BLOCKED-mantle hang: not grabbed again until he has moved 1.0 m (plan) away
   *  from where he let go, or 3 s have passed (landed or not). */
  noRegrab: { solid: Solid; x: number; z: number; t: number } | null = null;
  /** Set when a door-line nudge pulled him off a face: NOTHING re-attaches (wall run / slide / climb, ledge or eave grab,
   *  air mantle) until he is grounded — not just for the usual regrab delay (the movement reviewer's b19150d blocker: an air
   *  dash put him back on the ledge he was nudged off). Only the nudge sets it; ordinary play keeps the regrab as it was. */
  private nudgeNoAttach = false;
  private ledge: Ledge | null = null;
  vaulting = false;
  private mantlePath: Vec3[] = [];
  private mantleCum: number[] = [];
  private mantleH: number = STAND_HEIGHT;
  private mantleDur: number = MOVE.mantleTime;
  private mantleExit: Vec3 = { x: 0, y: 0, z: 0 };
  /** Last collision-free pose on the current mantle path. */
  private lastValid: Vec3 = { x: 0, y: 0, z: 0 };
  // --- slide / dodge ---
  private slideT = 0;
  private slideYaw = 0;
  crawling = false;
  private sneakPressT = Infinity;
  dodgeCd = 0;
  private dashDir: Vec3 = { x: 0, y: 0, z: 1 };
  /** True while the current 'dodge' mode is an automatic landing roll (touchable, no dodgeCd, cancelable from 0.15 s). */
  private autoRoll = false;
  private autoRollDur = 0;
  private autoRollSpeed = 0;
  /** Peak Y reached during the current airborne stretch (for the 5 m automatic landing roll). */
  private fallPeakY = 0;
  /** True if an attack/drive animation ran during the current airborne stretch (suppresses automatic landing roll). */
  private airAttacked = false;
  /** Active ground tells (fire rings, rain marks, cages, lines) tracked from ctx.events so auto-roll never rolls into harm. */
  private boundEvents: SimContext['events'] | null = null;
  private groundTells: { ownerId: number; tellId?: number; kind: string; a: Vec3; b?: Vec3; radius: number; halfWidth: number; until: number }[] = [];
  /** Increments with every dodge / air dash (the Player emits perfectDodge once per serial). */
  dodgeSerial = 0;
  private hurtFor: number = PLAYER.hitstun;
  // --- feedback ---
  private landT = 0;
  private skidT = 0;
  private footT = 0;
  groundSolid: Solid | null = null;
  /** Last validated safe ground (isSafeSpot): the hazard return point. */
  lastSafe: Vec3;
  anim: AnimState = 'fall';
  private animStart = 0;
  animTime = 0;
  /** Horizontal velocity before this step's collision (what a wall cancelled is added back). */
  private vPre: Vec3 = { x: 0, y: 0, z: 0 };
  /** NOTREE: metres a trunk top held him above his free fall (paid back in the air; 0 once on real ground). */
  private topDebt = 0;
  /** NOTREE: the highest feet of this airtime, and whether it touched a trunk / ward top (the landing reports the clear
   *  fall from that height, never what the top's hold and payback made of it). */
  private airTopY = 0;
  private touchedTop = false;
  /** NOTREE: on an un-standable top until clear of every top or grounded on real ground (see onTopExit). */
  private topExitActive = false;
  /** NOTREE: the committed exit bearing (kept ≥ topExitCommit s while its swept path stays clear), its reach, its time. */
  private topExitDir: { x: number; z: number } | null = null;
  private topExitL = 1;
  private topExitAt = -Infinity;
  /** SLIDE-TOP (contract #470): seconds his footprint has been on a flagged cap with EVERY exit blocked (no collision-free
   *  sideways path off it). The player turns this into its validated safe return (an unstuck return: no damage). */
  private slideTopBlockedT = 0;
  /** Seconds on a slide-off cap with every exit blocked (0 when not; the player's safe return reads it). */
  get slideTopBlocked(): number {
    return this.slideTopBlockedT;
  }
  /** Directive one-shots queued during a scripted move (mantle / vault / air dash), applied on its exit. */
  private queuedVelXZ: { x: number; z: number } | null = null;
  private queuedVelY: number | undefined = undefined;
  private queuedYaw: number | undefined = undefined;
  // --- water ---
  /** Running on the water surface (mode 'ground', anim 'waterSkim'). */
  skimming = false;
  private skimT = 0;
  /** Standing / walking with the feet in shallow water (speed × waterSpeedMul, splashes, loud). */
  wading = false;
  /** W-ENTRY: the last grounded tick stood on dry ground (no water over the feet) — this tick's water is an entry. */
  private dryPrev = false;
  /** W-ENTRY: a run started from the bed is still rising to the surface (≤ LOCAL.skimRisePerTick per tick). */
  private skimRising = false;
  /**
   * W-ENTRY.1: the water level a rising run is bound to — the entry surface, then only what the ordinary per-run join
   * budget / grade rule allow (the rise chased the CURRENT surface: a staircase of 0.15 m bands lifted him 8.9 m).
   */
  private skimLevel = 0;
  /** A water run sank / was dashed out of: no new one until speed is really below skim speed, or dry ground. */
  private skimSpent = false;
  /** A water run is under way since the last dry support: skimT counts its ONE budget (skimming + airtime). */
  private skimRun = false;
  /** M-WATER.1: the surface rise taken at water JOINS in this run — ONE LOCAL.waterRunStep budget per run, reset only
   *  where a new run starts (a cascade landing, an airborne interval or a further join never resets it). */
  private skimJoinUp = 0;
  private swimCalmT = 0;
  private swimRestored = false;
  private mantleS = 0;
  /** This airtime began with a jump of any kind (climbs may attach); else only after climbFallMin of real falling. */
  private lastDt: number = FIXED_DT;
  private jumpAir = false;
  private fallT = 0;
  /** This airtime contained a wall run: no climb until a jump (a wall run never turns into a climb by itself). */
  private runAir = false;
  /** A jump left the ground / a wall this very step. */
  private takeoffTick = false;
  /** The current wall run (and the airtime after it) started without a jump (ground, slide, walk off an edge). */
  private runFromGround = false;
  /** Normal of the too-steep terrain the body rested on in the last move (null: none). */
  private steepN: Vec3 | null = null;
  /** Sliding down a too-steep slope (mode stays 'air'; view anim 'slide'). */
  steepSliding = false;
  private steepS = 0;
  /** Last steep normal slid on, and consecutive frames without steep contact during the slide (hysteresis). */
  private lastSteepN: Vec3 | null = null;
  /** Horizontal speed the current steep slide was entered with (caps the ground slide out of it). */
  private steepEntryH = 0;
  /** Core blocked a grounded step at too-steep terrain: its horizontal normal and where (terrainBlockRadius). */
  /** Seconds left of the flow window (overspeed bleed paused). */
  flowT = 0;
  /** Control-cue bookkeeping: first use of move / look, and how long the player has run without sprinting. */
  private usedMove = false;
  /** KEYBOARD 8-way (M-8DIR): the last digital key signs, the release-grace timer and the diagonal it holds. */
  private kbPrev: { x: number; y: number } | null = null;
  private kbGraceT = 0;
  private kbGraceDir: { x: number; y: number } = { x: 0, y: 0 };
  private kbStopHold = false;
  /** MotorView.moveIntent: the world-space unit direction the motor propels toward this step from the keys / stick held
   *  NOW (zero when none) — combat's directional lights read it. */
  moveIntent: { x: number; z: number } = { x: 0, z: 0 };
  /** MotorView.snapResult: what became of this step's snapTo — 'applied' / 'blocked'; undefined when none was asked. */
  snapResult: 'applied' | 'blocked' | undefined = undefined;
  /** The facing the release grace holds this step (world yaw), else null. */
  private kbFaceYaw: number | null = null;
  /** This step's move input is digital (keyboard): the faster, linear facing turn applies. */
  private digital = false;
  private usedLook = false;
  private firstLookYaw: number | null = null;
  private plainRunT = 0;
  /** Wall kicks this airtime, and the walls kicked off (for the same-wall height rule). */
  private kicks = 0;
  private kickLog: FaceKey[] = [];
  /** Wall kicks so far this airtime (debug / tests). */
  /** (debug / tests) this airtime's wall history: fresh on every grounded step. */
  get wallHistory(): { runUpUsed: boolean; kicks: number; kickLog: number; baseY: number; standTicks: number } {
    return { runUpUsed: this.jumpRunUpUsed, kicks: this.kicks, kickLog: this.kickLog.length, baseY: this.kickBaseY, standTicks: this.standTicks };
  }
  /** MotorView.steepContact: the feet rest on a non-walkable slope this step (the body is about to slide). */
  get steepContact(): boolean {
    return !!this.steepN || this.steepSliding;
  }
  get kickCount(): number {
    return this.kicks;
  }
  /** Seconds since the last wall kick (MotorView `sinceWallKick`; Infinity before any). */
  sinceWallKick = Infinity;
  /** Sliding around a thin stem: its contact normal, the tangent taken, and how long to keep steering along it. */
  private stemN: Vec3 = { x: 0, y: 0, z: 0 };
  private stemTan: Vec3 = { x: 0, y: 0, z: 0 };
  private stemT = 0;
  private stemC: Vec3 = { x: 0, y: 0, z: 0 };
  private stemR = 0;
  /** The pending press is being held for a wall just ahead (lives for kickBuffer). */
  private kickHold = false;
  /** This airtime began with an ORDINARY ground jump and nothing since (no double jump, kick, dash, wall contact):
   *  only then is the post-jump run up available (review of v3.1). */
  private runUpEligible = false;
  /** Feet height the kick height budget is measured from (the ground, a climb or a hang of this airtime). */
  private kickBaseY = 0;
  /** Cling time left (wallSlide mode + 'wallCling' anim). */
  private clingT = 0;
  /** The face just kicked off: not stuck to again for kickNoRestick s. */
  private noRestick: (FaceKey & { t: number }) | null = null;
  /** The current run up a wall: its duration and initial vertical speed (ground run-ups vs. the post-jump run-up). */
  private runUpT: number = MOVE.wallRunUpTime;
  private runUpV0: number = MOVE.wallRunUpSpeed;
  /** The post-jump wall run up was used this airtime. */
  private jumpRunUpUsed = false;
  /** Seconds since the apex of the current airtime (−1 while rising / grounded). */
  private sinceApex = -1;
  private terrainBlockN: Vec3 | null = null;
  /** How tall he was when it stopped him: under something low (core's `lowRoom`, a contact without a solid too) he fits once he is lower. */
  private terrainBlockH = 0;
  private terrainBlockAt: Vec3 | null = null;
  /** Where the current terrain block was first met (the idle-glide anchor). */
  private blockAnchor: Vec3 | null = null;
  /** Horizontal unit wish direction of the current step (null: no input). */
  private wishDir: Vec3 | null = null;
  /** Locomotion anim hysteresis while pressed against a remembered terrain block (S2). */
  private blockMoving = false;
  private blockFastT = 0;
  private blockSlowT = 0;
  /** Seconds the anim hysteresis stays on after the last terrain-block contact. */
  private blockRecentT = 0;
  private steepMiss = 0;
  /** Recent shoreline: the last grounded pose that was dry and hazard-free (centre of the hazard-return search). */
  shore: Vec3 = { x: 0, y: 0, z: 0 };
  /** Last checkpoint (set by the Player): a fallback of the validated return search. */
  checkpoint: Vec3 | null = null;
  private feetWet = false;
  private strokeT = 0;
  private walls: WallContact[] = [];
  private lastImpactY = 0;
  private placed = false;

  private ctx!: SimContext;
  private d: MotorDirective = FREE;
  private res: MotorStepResult = { dodgeStarted: false, landImpact: 0, modeChanged: false };

  constructor(
    readonly id: number,
    spawn: Vec3,
    yaw = 0,
  ) {
    this.pos = { ...spawn };
    this.lastSafe = { ...spawn };
    this.shore = { ...spawn };
    this.yaw = yaw;
  }

  // ------------------------------------------------------------------ MotorView + debug readouts
  center(): Vec3 {
    return { x: this.pos.x, y: this.pos.y + this.height * 0.6, z: this.pos.z };
  }
  bounds(h = this.height, pos: Vec3 = this.pos): Box3 {
    return bodyBox({ pos, radius: BODY_R, height: h });
  }
  /** Jump-buffer seconds left (debug HUD). */
  bufferLeft(): number {
    return this.jumpPending ? Math.max(0, MOVE.jumpBuffer - this.sincePress) : 0;
  }
  /** Coyote seconds left (debug HUD). */
  coyoteLeft(): number {
    return this.mode === 'air' && this.canCoyote ? Math.max(0, MOVE.coyoteTime - this.airTime) : 0;
  }
  /** Height of the feet above the ground below (MotorView `airHeight`; 0 when grounded). */
  get airHeight(): number {
    if (this.grounded || !this.ctx) return 0;
    return Math.max(0, this.pos.y - this.ctx.physics.groundHeight(this.pos.x, this.pos.z, this.pos.y + 0.01).y);
  }

  speedXZ(): number {
    return lenXZ(this.vel);
  }
  /** The collision-free path of the current mantle / vault (tests, debug). */
  mantleRoute(): readonly Vec3[] {
    return this.mantlePath;
  }
  /** Timed states report 0..1 over their full duration; looping states report 0 (plan §1.6). */
  animProgress(): number {
    switch (this.mode) {
      case 'dodge':
        return clamp(this.modeTime / MOVE.dodgeTime, 0, 1);
      case 'airDash':
        return clamp(this.modeTime / MOVE.airDashTime, 0, 1);
      case 'mantle':
        return clamp(this.modeTime / this.mantleDur, 0, 1);
      case 'wallRun':
        return this.runUp ? clamp(this.modeTime / this.runUpT, 0, 1) : 0; // wallRunUp is timed; along loops
      case 'hurt':
        return clamp(this.modeTime / this.hurtFor, 0, 1);
      case 'dead': // (the fall: advances over the respawn delay, then holds at 1 — Characters play the ragdoll on it)
        return clamp(this.modeTime / PLAYER.respawnDelay, 0, 1);
      default:
        return this.anim === 'land' ? clamp(1 - this.landT / MOVE.landTime, 0, 1) : 0;
    }
  }

  // ------------------------------------------------------------------ external commands (Player)
  /**
   * Teleport and clear every state (respawn / hazard return / POC teleport). Lifts the feet onto the ground and
   * resolves ground support immediately, so the first actionable tick on the ground is a ground action.
   */
  /** `settled`: `pos` is an already validated, settled pose (a hazard return) — placed as is, no second ground placement. */
  reset(pos: Vec3, physics: SimContext['physics'] | null, yaw = this.yaw, settled = false): void {
    this.placements++;
    this.clearKeyboard(); // (a respawn / teleport forgets the keyboard history)
    // (#470 gate B: a reset / return / respawn pose on a slideTop cap is RELOCATED to the nearest pose off it — he is never
    //  left at such a pose; none within 3 m where he fits, on his own side: put there ungrounded, and the shed takes him on
    //  the first step)
    let leftOnCap = false;
    if (physics && arriveOnCap(physics, pos.x, pos.y, pos.z, BODY_R, STAND_HEIGHT)) {
      const q = this.playerOffCap(physics, pos);
      if (q) pos = { x: q.x, y: q.y + LOCAL.restEps, z: q.z };
      else leftOnCap = true;
    }
    this.pos.x = pos.x;
    this.pos.y = pos.y;
    this.pos.z = pos.z;
    this.denseV = Infinity;
    this.denseK = 0;
    this.denseAt = 0;
    this.densePhaseAt = 0;
    this.denseSprint = 0;
    this.clearSprint = 0;
    this.denseBurst = 0;
    this.sinceDensePhase = Infinity;
    this.vel.x = this.vel.y = this.vel.z = 0;
    this.cueWater = false;
    this.yaw = yaw;
    this.height = STAND_HEIGHT;
    this.crouched = false;
    this.stealthRoll = false;
    this.crouchSprinting = false;
    this.stealthRollCd = 0;
    this.stealthRollBuf = 0;
    this.stealthCrouchHold = false;
    this.sneakSuppressed = false;
    this.grounded = false;
    this.wallNormal = null;
    this.walls = [];
    this.groundSolid = null;
    this.sneaking = false;
    this.sprinting = false;
    this.sprintHeld = false;
    this.sprintBrake = false;
    this.dodgeInvulnerable = false;
    this.autoRoll = false;
    this.fallPeakY = pos.y;
    this.airAttacked = false;
    this.groundTells = [];
    this.dodgeCd = 0;
    this.jumpPending = false;
    this.sincePress = Infinity;
    this.airTime = 0;
    this.canCoyote = false;
    this.jumpCutArmed = false;
    this.airJumpAvailable = true;
    this.airDashAvailable = true;
    this.airPhaseLeft = PHASE_V51.airSteps; // (v5.1: the air steps come back with the air dash)
    this.lastJump = null;
    this.wallCoyoteT = Infinity;
    this.lastWallSolid = null;
    this.attachSolid = null;
    this.activeRunLine = null;
    this.stickT = 0;
    this.lockT = 0;
    this.freshReset();
    this.standTicks = 0; // (the reset itself refreshed; standing is then counted by groundTick)
    this.stood = true;
    this.slideAtk = false;
    this.runUp = false;
    this.runSpeed = 0;
    this.climbZone = false;
    this.climbDir = null;
    this.leapT = 0;
    this.climbLeapCd = 0;
    this.attachCd = 0;
    this.vineCd = 0;
    this.nudgeNoAttach = false;
    this.ledge = null;
    this.vaulting = false;
    this.mantlePath = [];
    this.mantleCum = [];
    this.slideT = 0;
    this.crawling = false;
    this.sneakPressT = Infinity;
    this.hurtFor = PLAYER.hitstun;
    this.landT = 0;
    this.skidT = 0;
    this.footT = 0;
    this.lastImpactY = 0;
    this.jumpAir = false;
    this.runAir = false;
    this.runFromGround = false;
    this.steepN = null;
    this.steepSliding = false;
    this.steepS = 0;
    this.lastSteepN = null;
    this.steepMiss = 0;
    this.terrainBlockN = null;
    this.terrainBlockAt = null;
    this.blockMoving = false;
    this.blockFastT = 0;
    this.blockSlowT = 0;
    this.blockRecentT = 0;
    this.blockAnchor = null;
    this.flowT = 0;
    this.kicks = 0;
    this.kickLog = [];
    this.sinceWallKick = Infinity;
    this.clingT = 0;
    this.noRestick = null;
    this.stemT = 0;
    this.kickHold = false;
    this.jumpRunUpUsed = false;
    this.sinceApex = -1;
    this.fallT = 0;
    this.vPre = { x: 0, y: 0, z: 0 };
    this.topDebt = 0;
    this.airTopY = pos.y;
    this.touchedTop = false;
    this.topExitActive = false;
    this.topExitDir = null;
    this.slideTopBlockedT = 0;
    this.clearQueued();
    this.skimming = false;
    this.skimSpent = false;
    this.skimRun = false;
    this.swimCalmT = 0;
    this.swimRestored = false;
    this.skimT = 0;
    this.dryPrev = false;
    this.skimRising = false;
    this.skimLevel = 0;
    this.wading = false;
    this.strokeT = 0;
    this.mode = 'air';
    this.heldUpT = 0; // (LIP-SLIDE: every mode change clears the held-up time)
    this.modeTime = 0;
    if (physics) {
      // (M-RETURN 2: a bounded placement — a pose whose footprint corners straddle a wall keeps its own height; when
      //  playerOffCap found no way off a boxed-in cap, stay on the cap rather than taking a neighbour's height from placeOnGround)
      if (!settled) {
        const q = leftOnCap ? null : this.placeBounded(this.pos, physics);
        this.pos.y = q ? q.y : this.centreGround(this.pos, physics); // (refused: onto the ground under the centre)
      }
      this.placed = true;
      this.resolveSupport(physics);
      if (this.isSafeSpotIn(physics, this.pos)) this.lastSafe = { ...this.pos };
    }
    this.anim = this.grounded ? 'idle' : 'fall';
    this.animStart = this.time;
    this.animTime = 0;
  }

  /** Enter hitstun with a knockback impulse (`heavy` → PLAYER.hitstunHeavy). */
  hurt(knockback: Vec3, heavy: boolean): void {
    // M-ABORT: a hit during an unfinished RAISED mantle first rolls back to the approach / hang pose — the half-climbed
    // lift is never gifted to the knockback (main: 70 of 171 hit timings / angles topped a 7.5 m wall from the floor)
    if (this.raisedMantle()) this.abortMantle(true);
    this.vel.x = knockback.x;
    this.vel.y = knockback.y;
    this.vel.z = knockback.z;
    this.hurtFor = heavy ? PLAYER.hitstunHeavy : PLAYER.hitstun;
    this.dodgeInvulnerable = false;
    this.jumpPending = false;
    this.jumpCutArmed = false;
    this.sprintHeld = false;
    this.sprinting = false;
    this.sneaking = false;
    this.crawling = false;
    this.vaulting = false;
    this.climbZone = false;
    this.climbDir = null;
    this.wallNormal = null;
    this.leapT = 0;
    this.mantlePath = [];
    this.clearQueued();
    this.skimming = false;
    if (knockback.y > 0) this.grounded = false;
    this.clearSteep(); // a hit (or death) ends the steep slide (S3)
    this.mode = 'hurt';
    this.heldUpT = 0; // (LIP-SLIDE: every mode change clears the held-up time)
    this.modeTime = 0;
    this.updateAnim(); // the view reflects the hit right away (before the next step)
  }

  die(knockback: Vec3 = { x: 0, y: 0, z: 0 }): void {
    this.hurt(knockback, true);
    this.mode = 'dead';
    this.heldUpT = 0; // (LIP-SLIDE: every mode change clears the held-up time)
    this.updateAnim();
  }

  // ------------------------------------------------------------------ step
  step(ctx: SimContext, input: InputState, d: MotorDirective = FREE): MotorStepResult {
    // dodgeNow: dodge this step exactly as if the dodge key had just been pressed (same eligibility, same i-frames)
    if (d.dodgeNow && !input.pressed.dodge) input = { ...input, pressed: { ...input.pressed, dodge: true } };
    // an attack drives the body this step: its forced velocity starts no slide / vault / wall run / skim
    this.driven = !!d.setVelXZ || (!!d.anim && d.moveScale <= 0);
    // (v4.1: airborne too — no wall run / speed mantle entered from a forced drive, whatever the frame started as)
    if (this.driven && d.allowParkour) d = { ...d, allowParkour: false };
    this.ctx = ctx;
    if (ctx.events !== this.boundEvents) {
      this.boundEvents = ctx.events;
      this.groundTells = [];
      ctx.events.on('groundTell', (e) => {
        this.groundTells.push({
          ownerId: e.ownerId,
          tellId: e.tellId,
          kind: e.kind,
          a: { ...e.a },
          b: e.b ? { ...e.b } : undefined,
          radius: e.radius ?? 0,
          halfWidth: e.halfWidth ?? 0,
          until: this.time + Math.max(0.1, e.duration) + 1.5,
        });
      });
      ctx.events.on('groundTellCancel', (e) => {
        this.groundTells = this.groundTells.filter((g) => !(g.ownerId === e.ownerId && g.tellId === e.tellId));
      });
      ctx.events.on('groundTellEnd', (e) => {
        this.groundTells = this.groundTells.filter((g) => !(g.ownerId === e.ownerId && g.tellId === e.tellId));
      });
    }
    this.d = d;
    const dt = ctx.dt;
    this.lastDt = dt;
    this.takeoffTick = false;
    const prevMode = this.mode;
    this.phaseLockT = this.phaseLockT - dt > 1e-9 ? this.phaseLockT - dt : 0;
    this.sinceDensePhase += dt;
    this.res = { dodgeStarted: false, landImpact: 0, modeChanged: false };
    this.prepare(ctx.physics);
    if (this.mode !== 'air') {
      this.fallPeakY = this.pos.y;
      this.airAttacked = false;
    } else {
      if (this.pos.y > this.fallPeakY) this.fallPeakY = this.pos.y;
      if (d.anim) this.airAttacked = true;
    }
    this.time += dt;
    this.modeTime += dt;
    this.dodgeCd = Math.max(0, this.dodgeCd - dt);
    this.stealthRollCd = Math.max(0, this.stealthRollCd - dt);
    this.stealthRollBuf = Math.max(0, this.stealthRollBuf - dt);
    this.lockT = Math.max(0, this.lockT - dt);
    this.attachCd = Math.max(0, this.attachCd - dt);
    if (this.nudgeNoAttach) {
      if (this.grounded || this.mode === 'swim') this.nudgeNoAttach = false;
      else this.attachCd = Math.max(this.attachCd, dt); // airborne after a nudge let-go: every attach stays shut
    }
    this.climbLeapCd = Math.max(0, this.climbLeapCd - dt);
    this.landT = Math.max(0, this.landT - dt);
    this.flowT = Math.max(0, this.flowT - dt);
    this.sinceWallKick += dt;
    if (this.noRestick) {
      this.noRestick.t -= dt;
      if (this.noRestick.t <= 0) this.noRestick = null;
    }
    this.skidT = Math.max(0, this.skidT - dt);
    this.wallCoyoteT += dt;
    this.sincePress += dt;
    this.sneakPressT += dt;
    const live = this.mode !== 'dead' && this.mode !== 'hurt';
    this.keyboard8(input, live, dt);
    if (live && input.pressed.jump) {
      this.jumpPending = true;
      this.sincePress = 0;
      this.kickHold = false;
    }
    // (a press held for a wall just ahead lives for kickBuffer; any other for jumpBuffer)
    if (this.sincePress > (this.kickHold ? LOCAL.kickBuffer : MOVE.jumpBuffer) + EPS) this.jumpPending = false;
    if (live && input.pressed.sneak) this.sneakPressT = 0;

    // Directive one-shot precedence (plan §1.1, review R-f):
    //   mode                         | snapTo (body fits)        | snapYaw                    | setVelXZ / setVelY          | ROOTED
    //   ground / air / slide / dodge | teleport                  | yaw now (beats faceYaw)    | replace the mode's motion   | stops the body
    //   / swim                       |                           |                            | this step                   |
    //   climb / hang / wall run /    | ends the state → air,     | ends the state → air, yaw  | apply once in the air       | ignored while
    //   wall slide                   | no re-attach for          | kept, no re-attach for     | (after the state ended)     | attached
    //                                | ledgeRegrabDelay          | ledgeRegrabDelay           |                             |
    //   mantle / vault / air dash    | aborts the move → air     | queued, applied on exit    | queued, applied on exit     | never affects
    //   (scripted)                   | (from the valid pose)     |                            | (a zero XZ is not queued)   | scripted moves
    const scripted = this.mode === 'mantle' || this.mode === 'airDash';
    this.snapResult = undefined;
    this.phaseBlock = undefined;
    // v5.1 (user: free steps, "two phases in the air for each jump"): the motor rate-limits the step itself —
    // PHASE_V51.stepLockout between two applied steps, at most airSteps per airborne period; a step refused here
    // costs nothing ('blocked') and moves nothing
    // v5.2 (review B3): an AIR step is anything but standing on dry ground the refill rule accepts — `grounded` alone is
    // not enough (a skim is grounded; a 5 cm tread touched for one tick is grounded, then gone)
    const airStep = !(this.grounded && this.stood && !this.skimming);
    const wasGrounded = this.grounded; // (v5.3: an airborne step keeps the coyote window it had — a step never changes the jumps)
    // v5.2 (review B1): a step is taken only from GROUND states, FREE AIR (airborne, not attached) and calm SWIMMING —
    // never while a move lifts him or holds him on geometry (mantle / vault, ledge hang, climb, wall run / cling,
    // hurt): a step out of a mantle kept its partial lift and enabled a double jump from it (an 8.2 m gate topped)
    const freeState = this.mode === 'ground' || this.mode === 'slide' || this.mode === 'dodge' || this.mode === 'air' || this.mode === 'airDash' || this.mode === 'swim';
    if (d.phaseStep) this.densePhaseAt = denseShare(denseDepth(ctx, this.pos)); // (where it is launched from, not where he was last step)
    const gate = d.phaseStep ? (!freeState ? 'state' : this.phaseLockT > 1e-9 || (this.densePhaseAt > 0 && this.sinceDensePhase < MOVE.dense.phaseEvery - EPS) ? 'lockout' : airStep && this.airPhaseLeft <= 0 ? 'airSteps' : null) : null;
    let phase = d.phaseStep && !gate ? this.phaseEnd(d.phaseStep, ctx.physics, ctx) : null;
    // (v4.3: 'applied' only with REAL displacement — at least minDistance on the ground plane; else nothing moves)
    if (phase && Math.hypot(phase.x - this.pos.x, phase.z - this.pos.z) < ABILITY.phase.minDistance - 1e-9) phase = null;
    if (d.phaseStep && !phase) {
      this.snapResult = 'blocked'; // (shortened below minDistance, or refused by the lockout / the air steps: nothing moves)
      this.phaseBlock = gate ?? 'geometry';
    }
    const snapAsk = phase ?? (d.phaseStep ? null : d.snapTo ?? null);
    if (snapAsk) {
      const to = phase ? { ...phase } : { x: snapAsk.x, y: snapAsk.y + 0.02, z: snapAsk.z };
      // (v4.1) the assassination snap is BOUNDED: never more than LOCAL.snapMaxRise above the feet (it never grants
      // height), never more than LOCAL.snapMaxDist away on the ground plane; and (as before) the body must fit
      const bounded = !!phase || (to.y - this.pos.y <= COMBAT.assassinLevelTolerance + 0.02 + 1e-9 && Math.hypot(to.x - this.pos.x, to.z - this.pos.z) <= LOCAL.snapMaxDist + 1e-9);
      if (!bounded || !ctx.physics.isFree(this.bounds(this.height, to))) this.snapResult = 'blocked'; // (nothing moves: combat refunds)
      else {
        this.snapResult = 'applied';
        if (phase) {
          this.phasedTo = { ...to };
          this.phaseLockT = PHASE_V51.stepLockout; // (v5.1)
          if (this.densePhaseAt > 0) this.sinceDensePhase = 0;
          if (airStep) this.airPhaseLeft = Math.max(0, this.airPhaseLeft - 1);
        }
        if (scripted) this.detachScripted(); // (a mantle / air dash: aborted into the air from the valid pose)
        else if (ATTACHED.includes(this.mode)) {
          // ends climb / hang / wall run into 'air' (no re-grab for ledgeRegrabDelay); the velocity is KEPT
          const v = { ...this.vel };
          this.detachScripted();
          this.vel.x = v.x;
          this.vel.y = v.y;
          this.vel.z = v.z;
        }
        const tx = to.x - this.pos.x;
        const tz = to.z - this.pos.z;
        const travel = Math.hypot(tx, tz);
        this.pos.x = to.x;
        this.pos.y = to.y;
        this.pos.z = to.z;
        // a relocation is not a landing: standing is counted afresh (no wall-budget / double-jump refresh from it)
        this.standTicks = 0;
        // (#470 gate B) a relocation (a Phase end, an assassination snap) onto a slideTop cap: not grounded there — he falls and
        // the shed takes him on the next step
        if (arriveOnCap(ctx.physics, to.x, to.y, to.z, BODY_R, this.height)) {
          this.grounded = false;
          this.canCoyote = false;
          if (this.mode === 'ground' || this.mode === 'slide') this.setMode('air');
        }
        if (phase) {
          // (grounded only where the end rests on its support; a phase across a drop ends in the air at its height)
          const g = ctx.physics.groundHeight(to.x, to.z, to.y + 0.01);
          if (to.y - g.y > 0.06) {
            this.grounded = false;
            if (wasGrounded) this.canCoyote = false; // (a ground step over a drop: no coyote from it; an air step: unchanged)
            if (this.mode === 'ground' || this.mode === 'slide') this.setMode('air');
          }
        }
        if (travel >= 1) {
          // a TELEPORT (the PHASE step): carry on along the travel direction at no more than run speed
          const sp = Math.min(this.speedXZ(), MOVE.runSpeed);
          this.vel.x = (tx / travel) * sp;
          this.vel.z = (tz / travel) * sp;
        }
        if (this.skimming) {
          // an assassination snap ends a water run (no instant re-skim) — and a rising entry with it (W-ENTRY)
          this.skimming = false;
          this.skimSpent = true;
          this.skimRising = false;
        }
      }
    }
    const scriptedNow = this.mode === 'mantle' || this.mode === 'airDash';
    if (d.snapYaw !== undefined) {
      if (scriptedNow) this.queuedYaw = d.snapYaw;
      else {
        if (ATTACHED.includes(this.mode)) this.detachScripted();
        this.yaw = d.snapYaw;
      }
    }
    if (scriptedNow) {
      if (d.setVelXZ && (d.setVelXZ.x !== 0 || d.setVelXZ.z !== 0)) this.queuedVelXZ = { ...d.setVelXZ };
      if (d.setVelY !== undefined) this.queuedVelY = d.setVelY;
    } else {
      if (d.setVelXZ && !this.skimming) {
        this.vel.x = d.setVelXZ.x;
        this.vel.z = d.setVelXZ.z;
      }
      if (d.setVelY !== undefined && !(this.mode === 'swim' && d.setVelY > 0)) {
        this.vel.y = d.setVelY;
        this.jumpCutArmed = false; // a pogo keeps its full lift even if Space is released this step
      }
    }
    // climbs attach only from the air (user rule): a jump-started airtime, or a real fall of ≥ climbFallMin
    if (this.grounded || this.mode === 'ground' || this.mode === 'slide' || this.mode === 'dodge') {
      this.jumpAir = false;
      this.runAir = false;
      this.runFromGround = false;
      this.fallT = 0;
    } else if (this.mode === 'air' || this.mode === 'airDash' || this.mode === 'hurt') this.fallT += dt;
    // the ONE water-run budget keeps counting across surface jumps and re-landings on the water
    if (this.skimRun && (this.skimming || this.mode === 'air' || this.mode === 'airDash')) this.skimT += dt;

    let wish = live ? moveDirWorld(input) : { x: 0, y: 0, z: 0 };
    const rawWish = { ...wish };
    const wl = lenXZ(wish);
    this.moveIntent = wl > 1e-6 ? { x: wish.x / wl, z: wish.z / wl } : { x: 0, z: 0 };
    if (this.lockT > 0) {
      const into = -dotXZ(wish, this.lockN);
      if (into > 0) wish = { x: wish.x + this.lockN.x * into, y: 0, z: wish.z + this.lockN.z * into };
    }
    // around a thin stem: input pointing into it steers along the tangent taken (same magnitude) — the stick is not
    // changed, the body just keeps sliding round and turns back onto the input heading once past
    this.stemT = Math.max(0, this.stemT - dt);
    if (this.stemT > 0 && dotXZ(wish, this.stemN) < 0) {
      // … only while the input line would still run into the stem (then it turns straight back onto the heading)
      const m = lenXZ(wish);
      const ux = wish.x / m;
      const uz = wish.z / m;
      const rx = this.stemC.x - this.pos.x;
      const rz = this.stemC.z - this.pos.z;
      const ahead = rx * ux + rz * uz > 0;
      const lateral = Math.abs(rx * uz - rz * ux);
      // (only for input aimed nearly straight at it: deliberate steering round it is left alone)
      const aimed = -(ux * this.stemN.x + uz * this.stemN.z) >= Math.cos(LOCAL.stemAimDeg * DEG);
      if (ahead && aimed && lateral < this.stemR + 0.02) wish = { x: this.stemTan.x * m, y: 0, z: this.stemTan.z * m };
      else this.stemT = 0;
    }
    const k: Ctl = { input, d, wish, wishMag: lenXZ(wish), stick: live ? { ...input.move } : { x: 0, y: 0 }, rawWish };
    this.wishDir = k.wishMag > 0.1 ? { x: wish.x / k.wishMag, y: 0, z: wish.z / k.wishMag } : null;
    this.updateSprint(k);
    // a STEP directive (a maxSpeed at or below walk speed — the charge pose): the sprint keys do nothing
    this.updateDense();
    const stepMode = d.maxSpeed !== undefined && d.maxSpeed <= MOVE.walkSpeed + 1e-9;
    if (stepMode || this.driven) {
      this.sprintHeld = false; // (a sprint attack ends the sprint: the lunge is combat's)
      this.sprintBrake = false;
    }
    this.dodgeInvulnerable = false;
    if (this.mode !== 'climb') this.climbDir = null;

    switch (this.mode) {
      case 'ground':
        this.groundStep(k);
        break;
      case 'slide':
        this.slideStep(k);
        break;
      case 'dodge':
        this.dodgeStep(k);
        break;
      case 'airDash':
        this.airDashStep(k);
        break;
      case 'wallRun':
        this.wallRunStep(k);
        break;
      case 'wallSlide':
        this.wallSlideStep(k);
        break;
      case 'climb':
        this.climbStep(k);
        break;
      case 'ledgeHang':
        this.ledgeHangStep(k);
        break;
      case 'mantle':
        this.mantleStep(k);
        break;
      case 'hurt':
      case 'dead':
        this.hurtStep(k);
        break;
      case 'swim':
        this.swimStep(k);
        break;
      default: // 'air'
        this.airStep(k);
    }
    // AN OVERHANG EDGE IS A LEDGE (eaves, lips, wall-walk parapets): airborne, or in a run up / wall run / cling /
    // climb beneath a slab whose outer edge is within hand reach → hang on that edge (takes priority over a run up /
    // kick; a run up or climb that reaches the underside transfers to the edge instead of stalling under it)
    // (the reviewer: with ground 0.38 m under the hang, LANDING must not clear it — W + jump mashed re-grabbed 8 times in
    //  4 s. The ledge stays blocked until he has moved 1.0 m (plan) from it or 3 s have passed, landed or not.)
    if (this.noRegrab) {
      // (moved 1.0 m away from the LEDGE — its solid's plan footprint — not from where he let go: walking on under a deck
      //  is not away from it)
      const nb = this.noRegrab.solid.box;
      const away = Math.hypot(Math.max(nb.min.x - this.pos.x, 0, this.pos.x - nb.max.x), Math.max(nb.min.z - this.pos.z, 0, this.pos.z - nb.max.z));
      this.noRegrab.t += this.ctx.dt;
      if (this.noRegrab.t >= 3 || away > 1) this.noRegrab = null;
    }
    if (d.allowParkour && this.attachCd <= 0 && (this.mode === 'air' || this.mode === 'wallRun' || this.mode === 'wallSlide' || this.mode === 'climb')) {
      const L = this.eaveAhead(k);
      if (L) this.eaveHang(L.ledge, L.hang, k);
    }
    if (this.mode !== 'ground') {
      this.skimming = false;
      this.wading = false;
    }
    this.waterEntrySplash();
    // (the height-budget base: the ground, or the current height while climbing a climbable face)
    // (standing = the shared standable predicate held ≥ 2 steps: a toe on a sliver never rebases it)
    if ((this.grounded && (this.mode === 'ground' || this.mode === 'slide') && this.standTicks >= 2) || this.mode === 'climb') this.kickBaseY = this.pos.y;
    // GLOBAL horizontal speed cap (review of flow A): nothing in parkour may exceed max(sprint + 1.5, slideMaxSpeed);
    // the air dash keeps its own fixed speed
    {
      const cap = this.mode === 'airDash' ? Math.max(SPEED_CAP, MOVE.airDashSpeed) : SPEED_CAP;
      const h = Math.hypot(this.vel.x, this.vel.z);
      if (h > cap) {
        this.vel.x *= cap / h;
        this.vel.z *= cap / h;
      }
    }

    // W-ENTRY.1 (B2): the deep entry needs ACTUAL, immediately preceding dry grounded support — any tick that ends off
    // the ground clears it (an airborne landing on the bed keeps skimSurfaceTol: the stale flag let a jump into 0.7 m of
    // water start a run from the bed)
    if (!this.grounded) this.dryPrev = false;
    // W-ENTRY.2: …and ANY tick that ends standing on dry ground authorises it (a run that ended on a one-tick dry lip
    // came through skimStep → groundTick, which never set it: the next deep entry was refused)
    else if (!this.skimming && (this.mode === 'ground' || this.mode === 'slide') && !this.ctx.physics.waterAt(this.pos.x, this.pos.z)) this.dryPrev = true;

    // stealth state from the FINAL mode of the step: slow sneaking on the ground (never on the first airborne step)
    // or during a stealth roll; fast crouched run counts as walking for eyes (Variant B).
    this.sneaking =
      live &&
      (this.stealthRoll ||
        (this.mode === 'ground' &&
          this.grounded &&
          this.crouched &&
          (input.down.sneak || this.stealthCrouchHold) &&
          this.speedXZ() <= MOVE.sneakSpeed + 0.5));
    const wallMode = this.mode === 'wallRun' || this.mode === 'wallSlide' || this.mode === 'ledgeHang' || (this.mode === 'climb' && !this.climbZone);
    this.wallNormal = wallMode ? { ...this.attachN } : null;
    this.sprinting = this.sprintHeld && !this.crouched && (this.mode === 'ground' || this.mode === 'air' || this.mode === 'slide' || this.mode === 'wallRun');
    this.res.modeChanged = this.mode !== prevMode;
    this.updateAnim();
    return this.res;
  }

  /**
   * snapTo / snapYaw ended an attached or scripted state: drop to the air from the current (valid) pose. Nothing
   * re-attaches for ledgeRegrabDelay even with the direction still held; the yaw is left to the caller.
   */
  private detachScripted(): void {
    this.attachCd = MOVE.ledgeRegrabDelay;
    this.clearQueued();
    this.leapT = 0;
    this.vaulting = false;
    this.climbZone = false;
    this.mantlePath = [];
    this.ledge = null;
    this.vel.x = this.vel.y = this.vel.z = 0;
    this.canCoyote = false;
    this.tryStand();
    this.setMode('air');
  }

  /**
   * One-time placement + ground support resolution (feet onto the ground footprint, grounded on supported ground).
   * The Player calls it BEFORE combat.update on the first update, so combat sees a grounded motor on tick one.
   */
  prepare(ph: SimContext['physics'], dt?: number): void {
    if (dt !== undefined) this.lastDt = dt; // the UPCOMING step's dt: jumpBuffered projects through it (S2)
    if (this.placed) return;
    this.placed = true;
    const q = this.placeBounded(this.pos, ph); // (M-RETURN 2: never lifted up a wall)
    this.pos.y = q ? q.y : this.centreGround(this.pos, ph);
    this.resolveSupport(ph);
  }

  private clearQueued(): void {
    this.queuedVelXZ = null;
    this.queuedVelY = undefined;
    this.queuedYaw = undefined;
  }

  /** Exit of a scripted move: apply the one-shots combat asked for meanwhile. */
  private applyQueued(): void {
    if (this.queuedVelXZ) {
      this.vel.x = this.queuedVelXZ.x;
      this.vel.z = this.queuedVelXZ.z;
    }
    if (this.queuedVelY !== undefined) {
      this.vel.y = this.queuedVelY;
      this.jumpCutArmed = false;
    }
    if (this.queuedYaw !== undefined) this.yaw = this.queuedYaw;
    this.clearQueued();
  }

  // ------------------------------------------------------------------ sprint (only while held)
  /**
   * Sprint lasts only while its key is held (v2.3): X down, or Shift held ≥ MOVE.sprintHold (the Shift PRESS is the
   * dodge roll; a hold becomes sprint when the roll ends — it never cuts a roll). The stick alone never keeps a
   * sprint alive. A held sprint key beats a toggled sneak (lead ruling).
   */
  private updateSprint(k: Ctl): void {
    const { input } = k;
    const m = this.mode;
    const was = this.sprintHeld;
    const trigger = input.down.sprint || input.held.dodge >= MOVE.sprintHold - EPS;
    const live = m !== 'hurt' && m !== 'dead';
    this.sprintHeld = live && trigger && k.wishMag > 0.1;
    if (was && !this.sprintHeld && m === 'ground' && this.grounded) this.sprintBrake = true;
    if (this.sprintHeld || m !== 'ground') this.sprintBrake = false;
  }

  // ------------------------------------------------------------------ modes
  private groundStep(k: Ctl): void {
    const { input, d } = k;
    if (this.skimming) return this.skimStep(k);
    this.qualifyStanding();
    if (this.slideAtk) {
      if (isSlideAttack(d)) return this.slideAttackStep(k);
      // the attack is over: stand up if there is headroom (else stay crouched — sneaking — until there is)
      this.slideAtk = false;
      if (!input.down.sneak) this.tryStand();
    }
    if (this.jumpPending && d.allowJump && this.tryStand()) {
      this.stealthCrouchHold = false;
      this.crouchSprinting = false;
      this.stealthRollBuf = 0;
      this.jump(MOVE.jumpSpeed, 'ground', true);
      return this.airMove(k);
    }
    const stealthCrouch = this.crouched && !this.enemiesAlerted;
    if (input.pressed.dodge && stealthCrouch && this.stealthRollCd > 0 && this.stealthRollCd <= LOCAL.stealthRollBuffer) {
      this.stealthRollBuf = LOCAL.stealthRollBuffer;
    }
    const stealthRollBlocked = stealthCrouch && this.stealthRollCd > 0;
    const dodgeTrigger = input.pressed.dodge || (stealthCrouch && this.stealthRollBuf > 0 && this.stealthRollCd <= 0);
    if (dodgeTrigger && d.allowDodge && this.dodgeCd <= 0 && !stealthRollBlocked) {
      this.stealthRollBuf = 0;
      this.startDodge(k);
      return this.dodgeStep(k);
    }
    if (d.allowParkour && !this.wading && !this.crouchSprinting && this.sneakPressT <= MOVE.jumpBuffer + EPS && input.down.sneak && this.speedXZ() >= MOVE.slideMinSpeed) {
      this.startSlide();
      return this.slideStep(k);
    }
    // (no climb from the ground — climb zones and climbable faces attach only from the air, after a jump or a fall; VINES alone take hold of a
    // body that walks or runs up to them: vineFromGround)
    if (this.vineCd > 0) this.vineCd = k.wishMag > 0.1 && dotXZ(k.wish, this.vineN) > 0 ? 0 : Math.max(0, this.vineCd - this.ctx.dt);
    // Crouch + Shift rule (user, 25 Dec): while no enemy is actively alerted, holding Shift in crouch stays crouched
    // at a faster low run (`crouchSprintSpeed`), and tapping Shift rolls stealthily and ends crouched. Once an enemy is
    // actively alerted, Shift breaks crouch as before. The crouch key (Ctrl / C) always stands up / toggles cleanly.
    if (input.pressed.sneak) {
      if (this.stealthCrouchHold) {
        this.stealthCrouchHold = false;
        this.sneakSuppressed = input.down.sneak;
      } else {
        this.sneakSuppressed = false;
      }
    } else if (input.released.sneak) {
      this.stealthCrouchHold = false;
      this.sneakSuppressed = false;
    } else if (!input.down.sneak) {
      this.sneakSuppressed = false;
    }
    if (this.enemiesAlerted && this.sprintHeld) {
      this.sneakSuppressed = true;
      this.stealthCrouchHold = false;
      (input as { clearSneak?: () => void }).clearSneak?.();
    }
    const wantCrouch = (input.down.sneak && !this.sneakSuppressed) || this.stealthCrouchHold;
    if (wantCrouch && (!this.sprintHeld || !this.enemiesAlerted)) this.crouch();
    else if (this.crouched) this.tryStand();
    this.crouchSprinting = this.crouched && this.sprintHeld && !this.enemiesAlerted;
    this.groundRun(k);
    this.vel.y = applyGravity(this.vel.y, this.ctx.dt, false, d.gravityScale);
    const c = this.move(true);
    if (!this.grounded) {
      this.leaveGround();
      if (d.allowParkour) this.airParkour(k);
      return;
    }
    if (d.allowParkour && this.vineFromGround(k)) return;
    if (d.allowParkour && !this.crouched && this.groundParkour(k)) return;
    if (this.groundWater()) return;
    this.groundTick(c);
  }

  /**
   * One step of a SLIDE ATTACK (combat drives it): the slide's low profile (crouch height — it still passes under what
   * the slide passes under), no jump / long jump / slide restart / parkour, and the slide's momentum — combat's setVelXZ
   * when it sends one (already applied this step), else the slide's own friction along the current direction.
   */
  private slideAttackStep(k: Ctl): void {
    const { d } = k;
    const dt = this.ctx.dt;
    this.jumpPending = false;
    this.crouch();
    if (!d.setVelXZ) {
      const sp = this.speedXZ();
      if (sp > 1e-6) {
        const f = Math.max(0, sp - MOVE.slideFriction * dt) / sp;
        this.vel.x *= f;
        this.vel.z *= f;
      }
    }
    if (d.snapYaw === undefined && this.speedXZ() > 0.5) this.yaw = yawOf(this.vel);
    this.vel.y = applyGravity(this.vel.y, dt, false, d.gravityScale);
    const c = this.move(true);
    if (!this.grounded) {
      this.leaveGround();
      return;
    }
    if (this.groundWater()) return;
    this.groundTick(c);
  }

  /**
   * Airborne through the water surface this step: land on it at water-run speed, else plunge into deep water (swim);
   * shallow water just lets the body fall to the bed (wade). True when the mode changed.
   */
  private airWater(prevY: number): boolean {
    if (this.vel.y > 0) return false;
    const w = this.ctx.physics.waterAt(this.pos.x, this.pos.z);
    if (!w || this.pos.y > w.surfaceY) return false;
    // a real surface crossing may start a skim; skim contact never calls land() (review B3)
    if (prevY >= w.surfaceY - 0.05 && this.canSkim(w.surfaceY)) {
      this.startSkim(w.surfaceY);
      return true;
    }
    // descending in deep water — crossing now or already under (a short swim-jump tap) — is swimming
    if (w.depth >= MOVE.shallowDepth && (prevY >= w.surfaceY - 0.05 || this.pos.y <= w.surfaceY - MOVE.swimEnterDepth * 0.5)) {
      this.enterSwim();
      this.vel.y = Math.max(this.vel.y, -3); // the plunge is damped by the water
      return true;
    }
    return false;
  }

  /** Grounded in water: start a water run at speed, start swimming when deep, else wade. True when the mode changed. */
  private groundWater(): boolean {
    const w = this.ctx.physics.waterAt(this.pos.x, this.pos.z);
    this.wading = false;
    if (!w || this.pos.y > w.surfaceY + 0.02) {
      this.dryPrev = true;
      return false;
    }
    // "dry" = not yet wading-capped: a film under the wading threshold (or a run already going) still counts as the bank
    const entry = this.dryPrev;
    this.dryPrev = this.pos.y >= w.surfaceY - LOCAL.wadeMinDepth;
    if (this.canSkim(w.surfaceY, entry ? LOCAL.waterRunEntryDepth : MOVE.skimSurfaceTol)) {
      this.startSkim(w.surfaceY, entry);
      return true;
    }
    if (this.speedXZ() < MOVE.skimMinSpeed) this.skimSpent = false; // the sunk run is really over: a new one may start later
    if (w.depth >= MOVE.shallowDepth && this.pos.y <= w.surfaceY - MOVE.swimEnterDepth) {
      this.enterSwim();
      return true;
    }
    this.wading = this.pos.y < w.surfaceY - LOCAL.wadeMinDepth; // a film at the waterline is not wading (no brake before a skim)
    return false;
  }

  /**
   * May a water run start here? Fast enough, budget left (ONE per departure from dry ground), not spent, the feet within
   * skimSurfaceTol of the surface (a real crossing or near-surface contact — never from the bed), and the standing body
   * at the surface plus the vertical path up to it free of solids.
   */
  private canSkim(surfaceY: number, tol: number = MOVE.skimSurfaceTol): boolean {
    // a water run starts only from the player's own speed — never from an attack's forced velocity (a running one is kept)
    if (this.driven) return false;
    if (this.speedXZ() < MOVE.skimMinSpeed || this.skimSpent) return false;
    if (this.skimRun && this.skimT >= MOVE.skimTime - EPS) return false;
    if (this.pos.y < surfaceY - tol - 1e-9) return false; // (W-ENTRY.2: the exact limit counts — 0.800 m runs, 0.801 m does not)
    const lo = Math.min(this.pos.y, surfaceY);
    const hi = Math.max(this.pos.y, surfaceY) + STAND_HEIGHT;
    // W-ENTRY.1: a deep entry (a rise from the bed) is refused when a living body stands in the rise column — here or
    // anywhere along the ground he covers while rising (he wades)
    if (surfaceY - this.pos.y > MOVE.skimSurfaceTol) {
      const sp = this.speedXZ();
      const ux = sp > 1e-6 ? this.vel.x / sp : 0;
      const uz = sp > 1e-6 ? this.vel.z / sp : 0;
      const reach = Math.ceil((surfaceY - this.pos.y) / LOCAL.skimRisePerTick) * sp * this.ctx.dt;
      for (let d = 0; d <= reach + 1e-9; d += 0.2) if (this.occupied({ x: this.pos.x + ux * d, y: lo, z: this.pos.z + uz * d }, hi - lo)) return false;
    }
    const b = this.bounds(STAND_HEIGHT, { x: this.pos.x, y: lo, z: this.pos.z });
    b.max.y = hi;
    return this.ctx.physics.isFree(b);
  }

  private startSkim(surfaceY: number, rise = false): void {
    this.skimming = true;
    if (!this.skimRun) {
      this.skimRun = true;
      this.skimT = 0;
      this.skimJoinUp = 0;
    }
    this.wading = false;
    // W-ENTRY: from the bed the body RISES to the surface at a bounded rate (the run counts from this tick: no wading cap)
    this.skimRising = rise && surfaceY - this.pos.y > LOCAL.skimRisePerTick;
    this.skimLevel = surfaceY;
    this.pos.y = this.skimRising ? this.pos.y + LOCAL.skimRisePerTick : surfaceY;
    this.vel.y = 0;
    this.grounded = true;
    this.crawling = false;
    this.tryStand();
    this.footT = 0;
    this.setMode('ground');
    this.splash(MOVE.splashSkim);
  }

  /**
   * Running on the water: feet held at the surface, speed only decays (MOVE.skimDecel), steering allowed; sinks below
   * skimMinSpeed or after skimTime; Space jumps off the surface; a bank ends it on dry ground.
   */
  private skimStep(k: Ctl): void {
    const { d, input } = k;
    const dt = this.ctx.dt;
    if (input.pressed.dodge && d.allowDodge && this.airDashAvailable && this.dodgeCd <= 0) {
      // Shift on the water = an air dash along the wish; it ends the run (landing on the water again → swim)
      this.skimming = false;
      this.skimSpent = true;
      this.grounded = false;
      this.canCoyote = false;
      this.startAirDash(k, null);
      return this.airDashStep(k);
    }
    if (this.jumpPending && d.allowJump) {
      this.skimming = false;
      this.splash(MOVE.splashSkim);
      this.jump(MOVE.jumpSpeed, 'ground', true);
      this.runUpEligible = false; // (the run up belongs to an ordinary ground jump, not a skim jump)
      return this.airMove(k);
    }
    let speed = Math.max(0, this.speedXZ() - MOVE.skimDecel * dt);
    let yaw = lenXZ(this.vel) > 0.1 ? yawOf(this.vel) : this.yaw;
    if (k.wishMag > 0.1 && d.allowTurn) yaw = dampAngle(yaw, yawOf(k.wish), MOVE.sprintTurnRate, dt);
    // combat drives / moveScale are ignored on the water: the run only decays (skimDecel), never ground-brakes
    const dir = forwardFromYaw(yaw);
    this.vel.x = dir.x * speed;
    this.vel.z = dir.z * speed;
    this.vel.y = 0;
    this.yaw = yaw;
    const from = { ...this.pos };
    const slow = this.denseFactor(); // (the step asks for the speed the move is allowed, dense growth included)
    const want = { x: this.vel.x * slow, z: this.vel.z * slow };
    const c = this.move(false);
    const ph = this.ctx.physics;
    if (c.walls.length && this.skimStepUp(from, want)) return; // a low bank lip: step onto it, keep the speed
    const w = ph.waterAt(this.pos.x, this.pos.z);
    if (!w || (c.grounded && this.pos.y > w.surfaceY + 0.01)) {
      // reached a bank / left the river
      this.skimming = false;
      if (c.grounded) {
        this.grounded = true;
        this.groundTick(c);
        return;
      }
      this.leaveGround();
      return;
    }
    if (this.speedXZ() < MOVE.skimMinSpeed - EPS || this.skimT >= MOVE.skimTime - EPS) {
      // sink
      this.skimming = false;
      this.skimSpent = true;
      this.grounded = false;
      this.canCoyote = false;
      this.setMode('air');
      return;
    }
    if (this.skimRising) {
      // W-ENTRY: still rising from the bed to the run's water level — ≤ LOCAL.skimRisePerTick per tick, into a free
      // column only. W-ENTRY.1: the rise has ONE target, fixed at the entry: the entry surface. A change of the sampled
      // surface while rising is validated against that level exactly as a run at the surface would validate it (the
      // grade rule; at a join the ONE per-run upward budget, skimJoinUp): a rise the budget does not cover ENDS the run
      // at the height reached — the unsatisfied part of the entry offset is not a budget. Downward changes are free.
      const dyL = w.surfaceY - this.skimLevel;
      if (Math.abs(dyL) > 1e-9) {
        const runL = Math.hypot(this.pos.x - from.x, this.pos.z - from.z);
        const joinL = ph.waterAt(from.x, from.z)?.river !== w.river;
        const gradeL = MOVE.skimFollowSlope * runL;
        const allowL = dyL > 0 ? LOCAL.waterRunStep - this.skimJoinUp : LOCAL.waterRunStep;
        if (dyL > Math.max(gradeL, joinL ? allowL : 0) + 1e-4) {
          this.skimming = false;
          this.skimRising = false;
          this.skimSpent = true;
          this.grounded = c.grounded;
          this.canCoyote = false;
          if (!c.grounded) this.setMode('air');
          return;
        }
        if (joinL && dyL > gradeL + 1e-4) this.skimJoinUp += dyL;
        this.skimLevel = w.surfaceY;
      }
      const up = this.skimLevel - this.pos.y;
      if (up > 0) {
        const col = this.bounds(STAND_HEIGHT, { x: this.pos.x, y: this.pos.y, z: this.pos.z });
        col.max.y = this.skimLevel + STAND_HEIGHT;
        if (!ph.isFree(col) || this.occupied({ x: this.pos.x, y: this.pos.y, z: this.pos.z }, this.skimLevel + STAND_HEIGHT - this.pos.y)) {
          // something over the water (a deck, a body that moved in): the run ends here. W-ENTRY.1 (B3): his state comes from ACTUAL support —
          // grounded only on real ground under him; else swimming in deep water, or falling to the bed (never ground
          // manufactured over the water)
          this.skimming = false;
          this.skimRising = false;
          this.skimSpent = true;
          this.canCoyote = false;
          this.grounded = c.grounded;
          if (!c.grounded) {
            if (w.depth >= MOVE.shallowDepth && this.pos.y <= w.surfaceY - MOVE.swimEnterDepth) this.enterSwim();
            else this.setMode('air');
          }
          return;
        }
        const step = Math.min(LOCAL.skimRisePerTick, up);
        this.pos.y += step;
        this.skimRising = up > LOCAL.skimRisePerTick;
        this.grounded = true;
        this.footT -= dt;
        if (this.footT <= 0) {
          this.footT += LOCAL.footSprint;
          this.ctx.events.emit('footstep', { id: this.id, pos: { ...this.pos }, run: true, surface: 'water' });
          this.splash(MOVE.splashSkim);
        }
        return;
      }
      this.skimRising = false;
    }
    // follow the surface only up to skimFollowSlope, and only into a free pose (review S1) — M-WATER: and across a
    // surface STEP of up to LOCAL.waterRunStep between two water records or along a riffle (a few cm where a river
    // meets a pond), without a stop or an airborne tick; a bigger drop is a cascade (airborne; the run resumes below)
    const run = Math.hypot(this.pos.x - from.x, this.pos.z - from.z);
    const dy = w.surfaceY - this.pos.y;
    // (the step tolerance only where the water RECORD changes under him — a join; within one record a steep surface is
    // rapids / a fall and keeps the skimFollowSlope limit: review S1)
    // A step DOWN at a join keeps its own LOCAL.waterRunStep; a step UP comes out of ONE waterRunStep budget per run
    // (skimJoinUp) — never a staircase of joins (review B1: +0.15 m at every join climbed 9.3 m in one run).
    const join = ph.waterAt(from.x, from.z)?.river !== w.river;
    const grade = MOVE.skimFollowSlope * run;
    const allowance = dy > 0 ? LOCAL.waterRunStep - this.skimJoinUp : LOCAL.waterRunStep;
    const maxDy = Math.max(grade, join ? allowance : 0) + 1e-4;
    if (dy < -maxDy) {
      // over a lip (waterfall, steep rapids): airborne, fall
      this.skimming = false;
      this.grounded = false;
      this.canCoyote = false;
      this.setMode('air');
      return;
    }
    const lo = Math.min(this.pos.y, w.surfaceY);
    const probe = this.bounds(STAND_HEIGHT, { x: this.pos.x, y: lo, z: this.pos.z });
    probe.max.y = Math.max(this.pos.y, w.surfaceY) + STAND_HEIGHT;
    if (dy > maxDy || !ph.isFree(probe)) {
      // rising water / an obstacle: the run ends in an ordinary ground or wall contact
      this.skimming = false;
      this.skimSpent = true;
      this.grounded = c.grounded;
      this.canCoyote = false;
      if (!c.grounded) this.setMode('air');
      return;
    }
    if (join && dy > grade + 1e-4) this.skimJoinUp += dy;
    this.pos.y = w.surfaceY;
    this.grounded = true;
    this.footT -= dt;
    if (this.footT <= 0) {
      this.footT += LOCAL.footSprint;
      this.ctx.events.emit('footstep', { id: this.id, pos: { ...this.pos }, run: true, surface: 'water' });
      this.splash(MOVE.splashSkim);
    }
  }

  /**
   * Into deep water. Water is NOT ground for the restores: the double jump / air dash come back only after swimRecover s
   * of calm swimming (one of each, so a swimmer can jump-and-dash once to reach a bank). The water-run budget is used
   * up: no new run until dry support. In deep water there is no dodge (Shift is not consulted): get out first.
   */
  /**
   * A skim blocked by a walkable lip up to MOVE.stepHeight above the feet: a clearance-checked step onto its top at the
   * intended position (no snap-down to the submerged bed). The run ends on that top with its speed kept.
   */
  private skimStepUp(from: Vec3, want: { x: number; z: number }): boolean {
    const ph = this.ctx.physics;
    const dt = this.ctx.dt;
    const dir = unitXZ({ x: want.x, y: 0, z: want.z });
    const r9 = BODY_R * 0.9;
    // the body touches a lip with its full radius before its 0.9 R support footprint is over it: also try a target a
    // little further in (≤ 0.1 m), so physics will actually stand it on the top
    for (const extra of [0, BODY_R - r9 + 0.06]) {
      const to = { x: from.x + want.x * dt + dir.x * extra, y: 0, z: from.z + want.z * dt + dir.z * extra };
      // the support physics would stand on: the highest of the five footprint samples (0.9 R)
      let g = ph.groundHeight(to.x, to.z, from.y + MOVE.stepHeight + 0.01);
      for (const [dx, dz] of [[-r9, -r9], [r9, -r9], [-r9, r9], [r9, r9]]) {
        const h = ph.groundHeight(to.x + dx, to.z + dz, from.y + MOVE.stepHeight + 0.01);
        if (h.y > g.y) g = h;
      }
      if (g.y <= from.y + EPS || g.y > from.y + MOVE.stepHeight + EPS) continue;
      if (noParkour(g.solid)) continue; // (NOTREE / WARD: never stepped up onto a trunk or ward top)
      to.y = g.y + LOCAL.restEps;
      if (onCap(ph, to, BODY_R, STAND_HEIGHT)) continue; // (#470: the shared full-footprint cap probe)
      const path = this.bounds(STAND_HEIGHT, { x: from.x, y: to.y, z: from.z });
      if (!ph.isFree(path) || !ph.isFree(this.bounds(STAND_HEIGHT, to))) continue;
      this.pos.x = to.x;
      this.pos.y = to.y;
      this.pos.z = to.z;
      this.vel.x = want.x;
      this.vel.z = want.z;
      this.vel.y = 0;
      this.skimming = false;
      this.grounded = true;
      this.groundSolid = g.solid;
      this.setMode('ground');
      this.groundTick({ grounded: true, groundNormal: { x: 0, y: 1, z: 0 }, groundSolid: g.solid, ceiling: null, walls: [], impact: { x: 0, y: 0, z: 0 } });
      return true;
    }
    return false;
  }

  private enterSwim(): void {
    this.skimming = false;
    this.skimRun = true; // the budget is used up until dry support, whether or not a skim had started
    this.skimT = MOVE.skimTime;
    this.swimCalmT = 0;
    this.swimRestored = false;
    this.wading = false;
    this.crawling = false;
    this.tryStand();
    this.grounded = false;
    this.jumpCutArmed = false;
    this.lastJump = null;
    this.freshReset();
    this.strokeT = MOVE.swimStroke * 0.5;
    this.setMode('swim');
  }

  /**
   * Swimming at the surface (deep river outside 'deepWater' zones): wish × swimSpeed, feet held swimFloat under the
   * surface (never below the bed), Space = jump × waterJumpMul, banks / ledges / climbable faces can be grabbed.
   */
  private swimStep(k: Ctl): void {
    const { d } = k;
    const dt = this.ctx.dt;
    const ph = this.ctx.physics;
    const w = ph.waterAt(this.pos.x, this.pos.z);
    if (!w || this.pos.y > w.surfaceY + 0.05) {
      this.setMode('air');
      this.canCoyote = false;
      return this.airMove(k);
    }
    // the height origin follows the swimmer's float position (no kick / resource refresh): a swimmer that surfaced from
    // the bed grabs a bank as one that entered at the surface does
    this.kickBaseY = this.pos.y;
    if (this.jumpPending && d.allowJump) {
      this.splash(0.5);
      this.jump(MOVE.jumpSpeed * MOVE.waterJumpMul, 'ground', true);
      this.runUpEligible = false; // (the run up belongs to an ordinary ground jump, not a swim jump)
      return this.airMove(k);
    }
    if (this.speedXZ() < MOVE.skimMinSpeed) this.calmTick();
    else this.swimCalmT = 0;
    // horizontal
    if (!d.setVelXZ) {
      const moving = k.wishMag > 0.01 && d.moveScale > 0;
      const top = Math.min(MOVE.swimSpeed, d.maxSpeed ?? Infinity) * Math.min(1, k.wishMag) * d.moveScale;
      const dir = unitXZ(k.wish);
      steerXZ(this.vel, moving ? dir.x * top : 0, moving ? dir.z * top : 0, MOVE.swimAccel * dt);
    }
    if (d.allowTurn && this.speedXZ() > 0.3 && d.snapYaw === undefined) this.yaw = dampAngle(this.yaw, yawOf(this.vel), MOVE.turnRate, dt);
    // vertical: float at the surface (feet swimFloat below it, never below the bed)
    const bed = ph.terrainHeight(this.pos.x, this.pos.z);
    const target = Math.max(bed + 0.02, w.surfaceY - MOVE.swimFloat);
    this.vel.y = clamp((target - this.pos.y) * 6, -4, MOVE.swimSpeed); // a submerged body swims up; collisions resolve it
    this.move(false);
    // strokes
    this.strokeT -= dt;
    if (this.speedXZ() > 0.5 && this.strokeT <= 0) {
      this.strokeT = MOVE.swimStroke;
      this.splash(MOVE.splashStroke);
    }
    const w2 = ph.waterAt(this.pos.x, this.pos.z);
    if (!w2 || w2.depth < MOVE.shallowDepth - MOVE.swimExitHysteresis) {
      // shallow enough to stand: wade out
      this.setMode(this.grounded ? 'ground' : 'air');
      if (this.mode === 'air') this.canCoyote = false;
      return;
    }
    if (!d.allowParkour || this.attachCd > 0) return;
    for (const wall of this.solidWalls()) {
      const n = wall.normal;
      if (-dotXZ(k.wish, n) < LOCAL.towardDot) continue;
      // a swimmer's head is above the water: low tops (rocks, banks, decks) are climbed straight out of the water
      const L = this.ledgeAhead(n, MOVE.ledgeReachUp, MOVE.swimReachDown);
      if (L && L.top < this.pos.y + this.height - MOVE.ledgeReachDown && this.tryMantle(L, k)) return;
      if (L && this.tryHang(L, k)) return;
      if (wall.solid.climbable && this.climbableFace(n, wall.solid)) return this.enterClimb(n, wall.solid);
    }
  }

  /** `splash` at the water surface under the body. */
  private splash(size: number): void {
    const w = this.ctx.physics.waterAt(this.pos.x, this.pos.z);
    if (!w) return;
    this.ctx.events.emit('splash', { pos: { x: this.pos.x, y: w.surfaceY, z: this.pos.z }, size: clamp(size, 0, 1) });
  }

  /** Entry splash whenever the feet go under the surface (wading in, falling in, sinking from a water run). */
  private waterEntrySplash(): void {
    const w = this.ctx.physics.waterAt(this.pos.x, this.pos.z);
    const wet = !!w && this.pos.y < w.surfaceY - 0.02;
    if (wet && !this.feetWet) this.splash(clamp(Math.hypot(this.speedXZ(), this.vel.y) / 12, 0.2, 1));
    this.feetWet = wet;
  }

  private airStep(k: Ctl): void {
    const { input, d } = k;
    this.airTime += this.ctx.dt;
    if (this.jumpPending && d.allowJump) {
      const canKick = d.allowParkour && this.kickReady();
      const wall = canKick ? this.solidWalls().find((w) => this.stickable(w.solid, w.normal) && !this.recentlyKicked(w.solid, w.normal)) : undefined;
      if (this.canCoyote && this.airTime <= MOVE.coyoteTime + EPS && this.tryStand()) this.jump(MOVE.jumpSpeed, 'ground', true);
      else if (wall) this.kick(wall.normal, wall.solid, k);
      else if (canKick && this.wallCoyoteT <= LOCAL.kickCoyote + EPS && this.lastWallSolid && this.stickable(this.lastWallSolid, this.lastWallN)) this.kick(this.lastWallN, this.lastWallSolid, k);
      else if (canKick && this.sincePress <= LOCAL.kickBuffer + EPS && (this.kickHold || this.wallImminent())) {
        // a wall is just ahead: hold the press for a kick on contact (kickBuffer) instead of spending the double jump
        this.kickHold = true;
      } else if (this.airJumpAvailable) {
        this.airJumpAvailable = false;
        this.jump(MOVE.doubleJumpSpeed, 'double', true);
      }
    }
    // no air dash with the feet under deep water (a swim-jump's rise / a sinking body): dash once clear of the surface
    if (input.pressed.dodge && d.allowDodge && this.airDashAvailable && this.dodgeCd <= 0 && !this.underDeepWater()) {
      this.startAirDash(k, null);
      return this.airDashStep(k);
    }
    this.airMove(k);
  }

  /**
   * STEEP-SLOPE SLIDE (lead ruling v2.2): airborne and resting on terrain steeper than core's MAX_WALK_SLOPE_DEG, the
   * body slides down the fall line — gravity along the surface minus Coulomb friction (steepFriction) and linear drag
   * (steepDrag) — with no control into the slope and reduced sideways steering (steepSteerAccel, ≤ steepSideMax).
   * It is not ground: no ground / coyote jump, no roll, no air-resource refresh (a remaining double jump / air dash may
   * be used); it exits to 'ground' on walkable ground (keeping the downhill momentum; 'slide' with C held) or to plain
   * air when it leaves the surface. Mode stays 'air' (combat: air actions only); the view shows 'slide'.
   */
  private steepSlide(k: Ctl, n: Vec3): void {
    const dt = this.ctx.dt;
    const ny = clamp(n.y, 0, 1);
    const sinT = Math.sqrt(1 - ny * ny);
    const down = unitXZ({ x: n.x, y: 0, z: n.z }); // horizontal fall line (the normal leans downhill)
    const side = { x: -down.z, y: 0, z: down.x };
    if (this.steepS === 0) {
      // carry the downhill speed in AS IS (re-review B1: dividing by the normal's y inflated a sprint ×3 on steep faces)
      this.steepS = Math.max(0, dotXZ(this.vel, down));
      this.steepEntryH = lenXZ(this.vel);
    }
    const acc = MOVE.gravity * (sinT - STEEP.friction * ny) - STEEP.drag * this.steepS;
    this.steepS = Math.max(0, this.steepS + acc * dt);
    let lateral = dotXZ(this.vel, side);
    const steer = k.wishMag > 0.1 && k.d.allowTurn ? dotXZ(k.wish, side) : 0;
    if (steer !== 0) lateral += steer * STEEP.steerAccel * dt;
    else lateral -= Math.sign(lateral) * Math.min(Math.abs(lateral), STEEP.steerAccel * dt);
    lateral = clamp(lateral, -STEEP.sideMax, STEEP.sideMax);
    const along = this.steepS * ny; // horizontal component of the surface speed
    this.vel.x = down.x * along + side.x * lateral;
    this.vel.z = down.z * along + side.z * lateral;
    this.vel.y = -this.steepS * sinT - 0.5; // follow the surface down (physics keeps the feet on it)
    // follow the NEXT footprint's real support (core stands the body on the highest of its five samples, which on curved
    // terrain differs from the centre-normal prediction); bounded so a genuine drop-off is a fall, not a snap (B1)
    if (dt > 0) {
      const h = this.footprintTerrain(this.pos.x + this.vel.x * dt, this.pos.z + this.vel.z * dt);
      const vy = (h - this.pos.y) / dt;
      if (vy > -STEEP.followMaxVy && vy < 0) this.vel.y = Math.min(this.vel.y, vy - STEEP.followMargin);
    }
    if (Math.hypot(this.vel.x, this.vel.z) > 0.3) this.yaw = dampAngle(this.yaw, yawOf(this.vel), MOVE.turnRate, dt); // feet-first down the fall line
  }

  /** Terminal surface speed of the steep slide on a slope with normal `n` (gravity along it = friction + drag). */
  private steepTerminal(n: Vec3 | null): number {
    if (!n) return 0;
    const ny = clamp(n.y, 0, 1);
    const sinT = Math.sqrt(1 - ny * ny);
    return Math.max(0, (MOVE.gravity * (sinT - STEEP.friction * ny)) / STEEP.drag);
  }

  /** Core's terrain support under a footprint at (x, z): the highest of the centre and the four 0.9 R corners. */
  private footprintTerrain(x: number, z: number): number {
    const t = this.ctx.physics.terrain;
    const r = BODY_R * 0.9;
    return Math.max(t.height(x, z), t.height(x - r, z - r), t.height(x - r, z + r), t.height(x + r, z - r), t.height(x + r, z + r));
  }

  /**
   * Is the terrain at (x, z) (centre normal `n`) really too steep to stand on? Also steep a body radius UPHILL: a steep
   * centre normal with the flat top right uphill is a rounded lip the footprint already stands on, not a slope.
   */
  private steepTerrain(x: number, z: number, n: Vec3, lim: number = STEEP_NY): boolean {
    if (n.y >= lim) return false;
    const h = Math.hypot(n.x, n.z);
    if (h < 1e-9) return true;
    if (this.behindEdge(x, z, n, lim)) return false;
    const t = this.ctx.physics.terrain;
    const ux = x - (n.x / h) * BODY_R;
    const uz = z - (n.z / h) * BODY_R;
    if (t.normal(ux, uz).y < lim) return true;
    // the lip exception needs the walkable uphill sample to BE the support (S1b): within steepLipTol of the five-point
    // footprint support there — an unrelated shelf nearby does not count
    return Math.abs(t.height(ux, uz) - this.footprintTerrain(x, z)) > LOCAL.steepLipTol;
  }

  /**
   * BEHIND A CLIFF'S TOP EDGE: the terrain normal is taken over half a grid cell to each side (1 m on the journey), so there it averages
   * the drop into the gentle ground his feet are on, and calls that too steep. Where that ground rises toward the edge he hung there: too
   * steep to stand, and "downhill" by the average was uphill under his feet. So the ground under his feet decides, but only
   *  - where the average looks further than his own footprint does (on a finer grid it is no average over an edge);
   *  - where that ground does not climb the way the average calls uphill, and as far as the average looks that way nothing stands higher than
   *    a step over it: the steepness is the drop's. At the FOOT of a bank it is the bank's, and nothing changes there;
   *  - and only when the ground under his feet is within the walk limit in ITS steepest direction: the five points core stands him on (the
   *    centre, the four corners) make four triangles, and each of them is. (Each pair of points within the limit is not enough: a slope of 52°
   *    across them passed, and he had a fresh jump off it.) A ledge narrower than his feet never is.
   */
  private behindEdge(x: number, z: number, n: Vec3, lim: number): boolean {
    const t = this.ctx.physics.terrain, r = BODY_R * 0.9;
    const reach = t.data.cellSize * 0.5, h = Math.hypot(n.x, n.z);
    if (reach <= r) return false;
    const c = t.height(x, z);
    for (let d = 0.25; d <= 1; d += 0.25) if (t.height(x - (n.x / h) * reach * d, z - (n.z / h) * reach * d) > c + MOVE.stepHeight) return false;
    const nw = t.height(x - r, z - r), ne = t.height(x + r, z - r), sw = t.height(x - r, z + r), se = t.height(x + r, z + r);
    if ((ne + se - nw - sw) * -n.x + (sw + se - nw - ne) * -n.z > 1e-6) return false;
    // a triangle of the centre and two neighbouring corners `a`, `b`: its rise outward, (a + b) / 2 − c over r, and along the side, b − a over 2 r
    const most = (2 * r * Math.sqrt(1 - lim * lim)) / lim;
    const gentle = (a: number, b: number) => Math.hypot(a + b - 2 * c, b - a) <= most;
    return gentle(nw, ne) && gentle(ne, se) && gentle(se, sw) && gentle(sw, nw);
  }

  /**
   * The grounding test at the PROPOSED next centre (same box-support rule, same lip exception, same five-point support):
   * if it would refuse the ground there, remove the step's uphill component.
   */
  private refuseSteepUphill(): void {
    if (this.ctx.dt <= 0) return;
    const hit = this.refusedAhead();
    if (!hit) return;
    const n = hit.n;
    const h = Math.hypot(n.x, n.z);
    if (h < 1e-9) return;
    const ux = -n.x / h; // uphill (the normal leans downhill)
    const uz = -n.z / h;
    const up = this.vel.x * ux + this.vel.z * uz;
    if (up > 0) {
      this.vel.x -= ux * up;
      this.vel.z -= uz * up;
      this.guardBlocked(); // (anim hysteresis: a stop at the guard is like a stop at core's block)
    }
    // what is left: downhill movement may walk off onto the steep slope (it then slides down); contour movement that
    // still leads onto refused ground (a curved bank) stops instead
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (sp < 1e-6 || -(this.vel.x * ux + this.vel.z * uz) > 0.1 * sp) return;
    const again = this.refusedAhead();
    if (!again) return;
    // inside the grounded hysteresis band (standing on 50…50.75° after walking down): genuinely tangential travel
    // stays allowed when both the current and the proposed ground are in the band and the support does not rise (S1);
    // entry from walkable ground and any climb stay blocked
    const t = this.ctx.physics.terrain;
    const band = (y: number) => y >= STEEP_NY - LOCAL.steepGroundHyst && y < STEEP_NY;
    const rise = this.footprintTerrain(again.x, again.z) - this.footprintTerrain(this.pos.x, this.pos.z);
    if (band(t.normal(this.pos.x, this.pos.z).y) && band(again.n.y) && rise <= LOCAL.bandRiseTol) return;
    this.vel.x = this.vel.z = 0;
    this.guardBlocked();
  }

  /** The refused-ground guard stopped (part of) this step: the locomotion anim gets the block hysteresis (S2). */
  private guardBlocked(): void {
    if (this.blockRecentT <= 0 && !this.terrainBlockN) this.blockAnchor = { ...this.pos };
    this.blockRecentT = LOCAL.blockAnimMemory;
  }

  /**
   * The grounding test at a probe ahead along the current horizontal velocity (at least steepGuardAhead, so the body
   * stops at a stable distance instead of creeping in step by step): the terrain normal there when that ground would be
   * refused (same box-support rule, same lip exception, same five-point support), else null. It uses the full walk
   * limit, while the grounding test refuses only steepGroundHyst below it: a margin between "do not walk there" and
   * "not ground", so no step ends on refused ground.
   */
  private refusedAhead(): { n: Vec3; x: number; z: number } | null {
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (sp < 1e-6) return null;
    const ahead = Math.max(sp * this.ctx.dt, LOCAL.steepGuardAhead);
    const x = this.pos.x + (this.vel.x / sp) * ahead;
    const z = this.pos.z + (this.vel.z / sp) * ahead;
    const ph = this.ctx.physics;
    const n = ph.terrain.normal(x, z);
    if (n.y >= STEEP_NY) return null;
    // terrain far below (a platform edge, a tree perch, a deck gap) is not the next step's support: no guard (B1)
    if (this.footprintTerrain(x, z) < this.pos.y - MOVE.snapDown) return null;
    const box = ph.groundHeight(x, z, this.pos.y + MOVE.stepHeight);
    if (box.solid && box.y >= this.footprintTerrain(x, z) - STEEP.boxTol) return null; // a box to step onto
    return this.steepTerrain(x, z, n, STEEP_NY) ? { n, x, z } : null;
  }

  /** Still over the same too-steep terrain, its support within steepGraceGap below the feet (no solid in between). */
  private nearSteepSupport(): boolean {
    const ph = this.ctx.physics;
    const h = this.footprintTerrain(this.pos.x, this.pos.z);
    const gap = this.pos.y - h;
    if (gap < -EPS || gap > STEEP.graceGap) return false;
    if (ph.groundHeight(this.pos.x, this.pos.z, this.pos.y + EPS).solid) return false;
    return this.steepTerrain(this.pos.x, this.pos.z, ph.terrain.normal(this.pos.x, this.pos.z));
  }

  private clearSteep(): void {
    this.steepSliding = false;
    this.steepS = 0;
    this.steepMiss = 0;
  }

  private underDeepWater(): boolean {
    const w = this.ctx.physics.waterAt(this.pos.x, this.pos.z);
    return !!w && w.depth >= MOVE.shallowDepth && this.pos.y < w.surfaceY - 0.02;
  }

  /** Air physics + the air → ground / wall / ledge / climb transitions. */
  private airMove(k: Ctl): void {
    const { input, d } = k;
    if (this.jumpCutArmed) {
      if (this.vel.y <= 0) this.jumpCutArmed = false;
      else if (!input.down.jump) {
        this.vel.y *= MOVE.jumpCutMul;
        this.jumpCutArmed = false;
      }
    }
    // resting on a too-steep slope (not rising away from it); one or two missed contact frames on curved terrain keep
    // the slide (hysteresis) while still descending onto the same slope
    let n: Vec3 | null = this.vel.y <= 0 ? this.steepN : null;
    // M-WATER (iv): sprinting off a bank whose face is steep terrain, out over water — a projectile, not a slide down
    // the bank's face (the slide turned 12.5 m/s into a drop and no water run could start): fast, not yet sliding,
    // moving out along the slope's fall line, water below the feet
    if (n && !this.steepSliding && this.speedXZ() >= MOVE.skimMinSpeed && this.vel.x * n.x + this.vel.z * n.z > 0) {
      const w = this.ctx.physics.waterAt(this.pos.x, this.pos.z);
      if (w && w.surfaceY < this.pos.y) n = null;
    }
    if (n) this.steepMiss = 0;
    else if (this.steepSliding && this.vel.y <= 0 && this.steepMiss < STEEP.graceTicks && this.lastSteepN && this.nearSteepSupport()) {
      n = this.lastSteepN;
      this.steepMiss++;
    }
    const sliding = !!n;
    if (!sliding) {
      this.steepS = 0;
      this.steepMiss = 0;
    }
    this.sinceApex = this.vel.y > 0 ? -1 : this.sinceApex < 0 ? 0 : this.sinceApex + this.ctx.dt;
    this.steepSliding = sliding;
    if (sliding) {
      this.lastSteepN = { ...n! };
      this.steepSlide(k, n!);
    } else {
      this.airControl(k);
      this.vel.y = applyGravity(this.vel.y, this.ctx.dt, input.down.jump, d.gravityScale);
    }
    if (this.crouched) this.tryStand();
    const prevY = this.pos.y;
    this.move(false);
    if (this.airWater(prevY)) {
      this.steepSliding = false;
      return;
    }
    if (this.grounded) {
      const fromSlide = this.steepSliding;
      const surfaceSpeed = this.steepS; // the slide's speed along the slope, captured before it is cleared
      const fallDrop = this.fallPeakY - this.pos.y;
      const hadAirAtk = this.airAttacked || Boolean(d.anim);
      this.clearSteep();
      this.land();
      // off a steep slide with C held: carry the downhill SURFACE speed onto the walkable ground and keep sliding (S2)
      const sneakSlide = input.down.sneak && (fromSlide || this.sneakPressT <= MOVE.jumpBuffer + EPS);
      if (d.allowParkour && sneakSlide && fromSlide && surfaceSpeed >= MOVE.slideMinSpeed) {
        const dir = unitXZ(this.vel);
        if (lenXZ(dir) > 0) {
          // hard guard: never faster than the speed the steep slide was entered with or that slope's terminal speed
          const cap = Math.max(this.steepEntryH, this.steepTerminal(this.lastSteepN));
          const sp = Math.min(Math.max(this.speedXZ(), surfaceSpeed), cap);
          this.vel.x = dir.x * sp;
          this.vel.z = dir.z * sp;
        }
        this.startSlide();
      } else if (d.allowParkour && sneakSlide && this.speedXZ() >= MOVE.slideMinSpeed) this.startSlide();
      else if (input.pressed.dodge && d.allowDodge && this.dodgeCd <= 0) {
        this.startDodge(k);
      } else if (
        fallDrop >= LOCAL.autoRollMinFall &&
        !hadAirAtk &&
        d.allowParkour &&
        d.allowDodge &&
        !(this.jumpPending && d.allowJump) &&
        this.standable(this.pos) &&
        this.tryAutoRoll(k)
      ) {
        // automatic landing roll started (touchable, safe-room verified)
      } else this.setMode('ground');
      return;
    }
    if (this.steepN) this.canCoyote = false; // a too-steep slope is not ground: no coyote / ground jump from it
    if (d.allowParkour) this.airParkour(k);
  }

  private slideStep(k: Ctl): void {
    const { input, d } = k;
    const dt = this.ctx.dt;
    // SLIDE ATTACK (canSlideAttack): combat's 'slideAttack' anim ends the slide on this step and hands the body over —
    // ground mode (an attack mode: no interrupt), still crouched; groundStep keeps the low profile while it lasts
    if (isSlideAttack(d)) {
      this.crawling = false;
      this.slideAtk = true;
      this.setMode('ground');
      return this.groundStep(k);
    }
    if (this.jumpPending && d.allowJump && this.tryStand()) {
      this.crawling = false;
      this.jump(MOVE.slideJumpSpeed, 'ground', true); // long jump: horizontal speed kept
      this.flow();
      return this.airMove(k);
    }
    if (input.pressed.dodge && d.allowDodge && this.dodgeCd <= 0) {
      this.crawling = false;
      this.startDodge(k);
      return this.dodgeStep(k);
    }
    let speed = this.speedXZ();
    const startedCrawling = this.crawling; // (the slide branch already steered on the tick the slide becomes a crawl)
    if (!this.crawling) {
      this.slideT += dt;
      if (k.wishMag > 0.1) this.slideYaw = dampAngle(this.slideYaw, yawOf(k.wish), MOVE.slideSteerRate, dt);
      speed = Math.max(0, speed - MOVE.slideFriction * dt);
      if (this.slideT >= MOVE.slideTime - EPS || speed <= MOVE.slideEndSpeed) {
        if (this.canStand()) return this.endSlide(k);
        this.crawling = true;
      }
    }
    if (this.crawling) {
      // (M-CRAWL: during a slide ATTACK the crawl never snaps — the cut's wedge follows the body. As in the open slide,
      //  the body steers (damped, once per tick) only during the cut's start-up and holds its heading through the
      //  active frames and the recovery; an ordinary crawl keeps its snap to the stick)
      const cut = d.anim?.anim === 'slideAttack';
      if (k.wishMag > 0.1 && !cut) this.slideYaw = yawOf(k.wish);
      else if (k.wishMag > 0.1 && startedCrawling && (d.anim?.time ?? Infinity) < COMBAT.slideAttack.startup - EPS) this.slideYaw = dampAngle(this.slideYaw, yawOf(k.wish), MOVE.slideSteerRate, dt);
      speed = MOVE.slideEndSpeed;
      if (this.canStand()) return this.endSlide(k);
    }
    const dir = forwardFromYaw(this.slideYaw);
    this.vel.x = dir.x * speed;
    this.vel.z = dir.z * speed;
    this.yaw = this.slideYaw;
    this.vel.y = applyGravity(this.vel.y, dt, false, d.gravityScale);
    const c = this.move(true);
    if (!this.grounded) {
      this.crawling = false;
      this.leaveGround();
      return;
    }
    if (this.slideWater()) return;
    if (!this.crawling && this.speedXZ() < 0.5 && this.canStand()) return this.endSlide(k); // slid into a wall / rooted
    this.groundTick(c);
  }

  /** A slide reaching water ends there: skim at the shoreline when fast, swim when deep, else wade (no slide in water). */
  private slideWater(): boolean {
    const w = this.ctx.physics.waterAt(this.pos.x, this.pos.z);
    if (!w || this.pos.y > w.surfaceY - 0.02) return false;
    this.crawling = false;
    if (this.canStand() && this.canSkim(w.surfaceY)) {
      this.tryStand();
      this.startSkim(w.surfaceY);
      return true;
    }
    if (w.depth >= MOVE.shallowDepth && this.pos.y <= w.surfaceY - MOVE.swimEnterDepth) {
      this.enterSwim();
      return true;
    }
    this.tryStand();
    this.setMode('ground');
    this.wading = true;
    return true;
  }

  private endSlide(k: Ctl): void {
    this.crawling = false;
    this.flow();
    this.setMode('ground');
    if (this.sprintHeld) {
      // Sprint-slide exit: with Shift held out of a slide, stand up into sprint and clear the C toggle (matches main).
      this.stealthCrouchHold = false;
      this.sneakSuppressed = true;
      (k.input as { clearSneak?: () => void }).clearSneak?.();
      this.tryStand();
    } else if (!k.input.down.sneak) {
      this.tryStand();
    }
    this.groundRun(k);
    this.vel.y = applyGravity(this.vel.y, this.ctx.dt, false, k.d.gravityScale);
    const c = this.move(true);
    if (!this.grounded) this.leaveGround();
    else this.groundTick(c);
  }

  private dodgeStep(k: Ctl): void {
    const t = this.modeTime;
    if (this.autoRoll) {
      if (t >= this.autoRollDur - EPS) return this.endRoll(k);
      this.dodgeInvulnerable = false; // Lead ruling: automatic landing roll is touchable (real Shift press gives i-frames)
      if (t >= LOCAL.autoRollCancelFrom - EPS) {
        if (k.input.pressed.dodge && k.d.allowDodge && this.dodgeCd <= 0) {
          this.autoRoll = false;
          this.modeTime = 0; // fresh dodge timer so the player gets the full i-frame window
          this.startDodge(k);
          return this.dodgeStep(k);
        }
        if (this.jumpPending && k.d.allowJump && this.grounded && this.tryStand()) {
          this.autoRoll = false;
          this.jump(MOVE.jumpSpeed, 'ground', true);
          return this.airMove(k);
        }
        if (k.d.anim || k.input.pressed.attack || k.input.pressed.throw || k.input.down.attack) return this.endRoll(k);
      }
      const sp = this.burstSpeed(this.autoRollSpeed, this.denseBurst);
      this.vel.x = this.dashDir.x * sp;
      this.vel.z = this.dashDir.z * sp;
      this.vel.y = applyGravity(this.vel.y, this.ctx.dt, false, k.d.gravityScale);
      const was = this.grounded;
      this.move(was);
      if (this.grounded && !was) this.land();
      return;
    }
    if (t >= MOVE.dodgeTime - EPS) return this.endRoll(k);
    this.dodgeInvulnerable = t >= MOVE.dodgeIFrameStart - EPS && t <= MOVE.dodgeIFrameEnd + EPS;
    if (t >= MOVE.dodgeCancelFrom - EPS) {
      if (this.jumpPending && k.d.allowJump && this.grounded && this.tryStand()) {
        this.jump(MOVE.jumpSpeed, 'ground', true); // roll → jump keeps the roll speed
        return this.airMove(k);
      }
      // canStartAttack bargain: combat started an action in the roll's tail → the roll ends this step
      if (k.d.anim) return this.endRoll(k);
    }
    if (this.stealthRoll && k.input.released.sneak) this.stealthCrouchHold = false;
    const sp = this.burstSpeed(lerp(MOVE.dodgeSpeedStart, MOVE.dodgeSpeedEnd, clamp(t / MOVE.dodgeTime, 0, 1)), this.denseBurst);
    this.vel.x = this.dashDir.x * sp;
    this.vel.z = this.dashDir.z * sp;
    this.vel.y = applyGravity(this.vel.y, this.ctx.dt, false, k.d.gravityScale);
    const was = this.grounded;
    this.move(was);
    if (this.grounded && !was) this.land();
  }

  private endRoll(k: Ctl): void {
    const keepCrouch = this.stealthRoll && this.stealthCrouchHold;
    this.dodgeInvulnerable = false;
    this.autoRoll = false;
    this.stealthRoll = false;
    if (keepCrouch) {
      this.crouch();
      // Clamp exit speed to crouch speed so the first ground tick after a stealth roll stays quiet (noise 0, sneaking = true)
      const cap = this.sprintHeld && !this.enemiesAlerted ? LOCAL.crouchSprintSpeed : MOVE.sneakSpeed;
      const sp = this.speedXZ();
      if (sp > cap) {
        const s = cap / sp;
        this.vel.x *= s;
        this.vel.z *= s;
      }
    } else if (!k.input.down.sneak || this.sneakSuppressed) this.tryStand();
    if (this.grounded) {
      this.setMode('ground');
      return this.groundStep(k);
    }
    this.setMode('air');
    this.canCoyote = false;
    return this.airMove(k);
  }

  private airDashStep(k: Ctl): void {
    const t = this.modeTime;
    if (t >= MOVE.airDashTime - EPS) {
      this.vel.x *= MOVE.airDashExitMul;
      this.vel.z *= MOVE.airDashExitMul;
      this.applyQueued();
      this.setMode('air');
      this.canCoyote = false;
      return this.airMove(k);
    }
    this.dodgeInvulnerable = t >= MOVE.airDashIFrameStart - EPS && t <= MOVE.airDashIFrameEnd + EPS;
    const sp = this.burstSpeed(MOVE.airDashSpeed, this.denseBurst);
    this.vel.x = this.dashDir.x * sp;
    this.vel.z = this.dashDir.z * sp;
    this.vel.y = 0;
    this.move(false);
    if (this.grounded) {
      this.land();
      this.setMode('ground'); // dash into the floor keeps the speed
    }
  }

  private wallRunStep(k: Ctl): void {
    const { input, d } = k;
    const dt = this.ctx.dt;
    const n = this.attachN;
    const t = this.modeTime;
    if (this.jumpPending && d.allowJump && this.wallSpace(n, k)) return this.airMove(k);
    if (input.pressed.dodge && d.allowDodge && this.airDashAvailable && this.dodgeCd <= 0) {
      this.leaveWall(n);
      this.startAirDash(k, n);
      return this.airDashStep(k);
    }
    if (input.pressed.sneak) return this.letGo(n, k);
    // (a run a kick landed on holds like a cling for clingTime whatever the stick says: a ladder needs only Space)
    const held = this.kicks > 0 && this.modeTime < LOCAL.clingTime;
    if (!d.allowParkour || (dotXZ(k.wish, n) > 0.5 && !held)) {
      this.leaveWall(n);
      return this.airMove(k);
    }
    const line = this.activeRunLine;
    if (line) {
      if (t >= MOVE.wallRunTime - EPS) {
        this.leaveWall(n);
        return this.airMove(k);
      }
      const proj = projectRunLine(line, this.pos.x, this.pos.z);
      const pastEnd = !proj || (this.activeRunLineSign > 0 ? proj.s >= proj.totalLen - 0.05 : proj.s <= 0.05);
      if (pastEnd || this.pos.y > proj.topY - 0.3 || proj.dist > 1.2) {
        this.leaveWall(n);
        return this.airMove(k);
      }
      this.attachN = { x: proj.nx, y: 0, z: proj.nz };
      this.runDir = { x: proj.tx * this.activeRunLineSign, y: 0, z: proj.tz * this.activeRunLineSign };
      this.vel.y = applyGravity(this.vel.y, dt, false, MOVE.wallRunGravityMul);
      if (this.vel.y > 0 && this.pos.y + this.vel.y * dt > this.kickBaseY + LOCAL.liftCap) this.vel.y = Math.max(0, (this.kickBaseY + LOCAL.liftCap - this.pos.y) / dt);
      const signedDist = (this.pos.x - proj.cx) * proj.nx + (this.pos.z - proj.cz) * proj.nz;
      const pull = clamp((BODY_R + 0.03 - signedDist) / dt, -4, 4);
      this.vel.x = this.runDir.x * this.runSpeed + proj.nx * pull;
      this.vel.z = this.runDir.z * this.runSpeed + proj.nz * pull;
      this.yaw = yawOf(this.runDir);
      const px0 = this.pos.x, pz0 = this.pos.z;
      this.move(false);
      this.vel.x = this.runDir.x * this.runSpeed;
      this.vel.z = this.runDir.z * this.runSpeed;
      if (this.grounded) {
        this.land();
        this.setMode('ground');
        return;
      }
      const moved = Math.hypot(this.pos.x - px0, this.pos.z - pz0);
      if (moved < 0.3 * this.runSpeed * dt) return this.leaveWall(this.attachN);
      this.wallCoyoteT = 0;
      return;
    }
    if (this.runUp) {
      if (t >= this.runUpT - EPS) return this.endRunUp(k);
      const f = t / this.runUpT;
      this.vel.y = this.runUpV0 * (1 - f * f);
      // (the aggregate lift cap: a run up never carries the feet above base + liftCap)
      if (this.pos.y + this.vel.y * this.ctx.dt > this.kickBaseY + LOCAL.liftCap) this.vel.y = Math.max(0, (this.kickBaseY + LOCAL.liftCap - this.pos.y) / this.ctx.dt);
      this.vel.x = -n.x * LOCAL.wallPress;
      this.vel.z = -n.z * LOCAL.wallPress;
    } else {
      if (t >= MOVE.wallRunTime - EPS) {
        this.leaveWall(n);
        return this.airMove(k);
      }
      this.vel.y = applyGravity(this.vel.y, dt, false, MOVE.wallRunGravityMul);
      if (this.vel.y > 0 && this.pos.y + this.vel.y * dt > this.kickBaseY + LOCAL.liftCap) this.vel.y = Math.max(0, (this.kickBaseY + LOCAL.liftCap - this.pos.y) / dt); // (lift cap)
      this.vel.x = this.runDir.x * this.runSpeed - n.x * LOCAL.wallPress;
      this.vel.z = this.runDir.z * this.runSpeed - n.z * LOCAL.wallPress;
      this.yaw = yawOf(this.runDir);
    }
    const movingUp = this.vel.y > 0;
    this.move(false);
    this.vel.x -= -n.x * LOCAL.wallPress; // the press is not real speed
    this.vel.z -= -n.z * LOCAL.wallPress;
    if (this.grounded) {
      this.land();
      this.setMode('ground');
      return;
    }
    if ((this.runUp || movingUp) && !(this.attachSolid && isSlideTop(this.attachSolid))) {
      const L = this.ledgeAhead(n);
      // gate on the ledge actually found: it may belong to an ADJACENT (climbable) solid, not the wall being run
      if (L && !this.noGrabFromGroundRun(L.solid) && this.tryHang(L, k)) return;
    }
    if (!this.touching(n)) {
      if (this.runUp) return this.endRunUp(k);
      return this.leaveWall(n);
    }
    this.wallCoyoteT = 0;
  }

  /** DENSE GROWTH (shared/growth.ts): the horizontal speed it allows him now (Infinity: none about him), and how far (0..1) its
   *  limits have come in: by his depth in it, eased in time as well, so nothing snaps at its edge. */
  private denseV = Infinity;
  private denseK = 0;
  /** 0..1 by depth alone, this step. */
  private denseAt = 0;
  /** `denseAt` where the running roll / air dash began: it is slowed by that to its end, or not at all. */
  private denseBurst = 0;
  /** 0..1 by depth where this step's Phase step is launched. */
  private densePhaseAt = 0;
  /** Seconds since the last Phase step begun in the growth. */
  private sinceDensePhase = Infinity;
  /** The ceiling of a sprint he carried in from outside, fading to his run (0: none — a sprint never starts in here). It is
   *  for that one stay: only LOCAL.denseSprintEarn of real sprinting in the clear earns the next, so weaving over the edge
   *  keeps none. */
  private denseSprint = 0;
  /** Seconds he has now been sprinting on foot in the clear (a dash or a wall run with the sprint key held is not a sprint). */
  private clearSprint = 0;
  private updateDense(): void {
    const dt = this.ctx.dt;
    const was = this.denseAt;
    const at = (this.denseAt = denseShare(denseDepth(this.ctx, this.pos)));
    const run = MOVE.runSpeed;
    const speed = this.speedXZ();
    if (at > 0) {
      if (was === 0) this.denseSprint = this.clearSprint >= LOCAL.denseSprintEarn ? clamp(speed, run, MOVE.sprintSpeed) : 0;
      this.clearSprint = 0;
    } else if (!this.sprintHeld || speed <= run) this.clearSprint = 0;
    else if (this.mode === 'ground' && this.grounded && !this.crouched) this.clearSprint += dt; // (his feet on the ground: a wall run, a slide, a roll or a flight at speed keeps what he has and earns nothing)
    if (this.denseSprint > 0) {
      this.denseSprint = run + (this.denseSprint - run) * Math.exp(-dt / LOCAL.denseSprintOut);
      if (!this.sprintHeld || speed <= run || this.denseSprint < run + 0.1) this.denseSprint = 0;
    }
    if (at === 0 && this.denseV === Infinity) return;
    // (the sprint keys give a run in here; no release brake)
    if (at > 0 && this.denseSprint === 0) this.sprintHeld = false;
    this.denseK += (at - this.denseK) * (1 - Math.exp(-dt / (at > this.denseK ? LOCAL.denseIn : LOCAL.denseOut)));
    // (his run at this depth, or the sprint he carried in; back to the global cap in the clear)
    const target = at > 0 ? lerp(Math.max(run, this.denseSprint), MOVE.dense.run, at) : SPEED_CAP;
    const from = this.denseV === Infinity ? Math.max(target, speed) : this.denseV > target ? Math.max(target, Math.min(this.denseV, speed)) : this.denseV;
    const eased = target + (from - target) * Math.exp(-dt / (from > target ? LOCAL.denseIn : LOCAL.denseOut));
    // (faster than a run with no sprint carried in — a dash, a second clip of the edge: slowed as hard as the ease allows)
    const over = at > 0 && this.denseSprint === 0 && from > run;
    this.denseV = Math.max(over ? target : eased, from - LOCAL.denseMaxDecel * dt);
    if (at === 0 && this.denseV > SPEED_CAP - 0.1) {
      this.denseV = Infinity;
      this.denseK = 0;
    }
  }
  /** A scripted speed in the growth: never above his run there (whole at full depth). */
  private burstSpeed(v: number, at: number): number {
    return lerp(v, Math.min(v, MOVE.dense.run), at);
  }
  /** Holds his own travel to `denseV` and a combat drive to his run there. A roll and an air dash are held by where they
   *  began; a knockback and a mantle are not touched. */
  private slowInDense(): void {
    const f = this.denseFactor();
    if (f === 1) return;
    this.vel.x *= f;
    this.vel.z *= f;
  }
  /** What `slowInDense` leaves of his speed (0..1). Exempt (contract: Zone.dense): the drives of a kill that needs an enemy
   *  in the required state within reach — a drop assassination's plunge, a finisher's lunge. */
  private denseFactor(): number {
    if (this.denseV === Infinity || !DENSE_MODES.includes(this.mode)) return 1;
    const v = this.speedXZ();
    if (this.d.setVelXZ && !this.skimming) {
      const a = this.d.anim?.anim as string | undefined;
      return v > 0 && a !== 'assassinate' && a !== 'finisher' ? this.burstSpeed(v, this.denseAt) / v : 1;
    }
    return v > this.denseV ? this.denseV / v : 1;
  }

  /** End of a run straight up a wall (climbable or not — a wall run never becomes a climb): wall slide when pressing in, else fall away. */
  private endRunUp(k: Ctl): void {
    const n = this.attachN;
    if (this.touching(n) && dotXZ(k.wish, n) < -LOCAL.towardDot) {
      this.flow(); // (the end of a run up)
      this.enterWallSlide(n, this.attachSolid);
      return this.wallSlideStep(k);
    }
    this.leaveWall(n);
    return this.airMove(k);
  }

  /** LIP-SLIDE: seconds a wall-attached state has been held up from below while not grounded (LOCAL.unstandableRelease).
   *  Reset on attaching to a wall and on every mode change: a stretch interrupted by anything else starts again. */
  private heldUpT = 0;
  /** After an attached state's move: true once a DOWNWARD move (`want`, m this step) was held up — he moved less than a
   *  quarter of it — while not grounded, for LOCAL.unstandableRelease; resets whenever he moves down or stands. */
  private heldUpOnUnstandable(y0: number, want: number): boolean {
    if (want < -1e-4 && !this.grounded && this.pos.y - y0 > want * 0.25) {
      this.heldUpT += this.ctx.dt;
      if (this.heldUpT >= LOCAL.unstandableRelease - 1e-9) {
        this.heldUpT = 0;
        return true;
      }
    } else this.heldUpT = 0;
    return false;
  }

  private wallSlideStep(k: Ctl): void {
    const { input, d } = k;
    const n = this.attachN;
    if (this.jumpPending && d.allowJump) {
      if (this.wallSpace(n, k)) return this.airMove(k);
    }
    if (input.pressed.dodge && d.allowDodge && this.airDashAvailable && this.dodgeCd <= 0) {
      this.leaveWall(n);
      this.startAirDash(k, n);
      return this.airDashStep(k);
    }
    if (input.pressed.sneak) return this.letGo(n, k);
    if (!d.allowParkour) {
      this.leaveWall(n);
      return this.airMove(k);
    }
    const toward = -dotXZ(k.wish, n) >= LOCAL.towardDot;
    // (a wall slide never turns into a climb: climbs attach from 'air' / 'swim' only)
    const clinging = this.clingT > 0;
    if (clinging) this.clingT = Math.max(0, this.clingT - this.ctx.dt);
    // (a cling holds by itself for clingTime; only holding toward the wall renews the ordinary wall stick)
    if (toward) this.stickT = MOVE.wallStick;
    else if (!clinging) {
      this.stickT -= this.ctx.dt;
      if (this.stickT <= 0) {
        this.leaveWall(n);
        return this.airMove(k);
      }
    }
    this.vel.y = Math.max(clinging ? -LOCAL.clingSlide : -MOVE.wallSlideSpeed, applyGravity(this.vel.y, this.ctx.dt, false, d.gravityScale));
    this.vel.x = -n.x * LOCAL.wallPress;
    this.vel.z = -n.z * LOCAL.wallPress;
    const y0 = this.pos.y;
    const want = this.vel.y * this.ctx.dt;
    this.move(false);
    this.vel.x = this.vel.z = 0;
    if (this.grounded) {
      this.heldUpT = 0;
      this.land();
      this.setMode('ground');
      return;
    }
    // LIP-SLIDE: held up on ground he cannot stand on → let go (the air / slope rules take him down)
    if (this.heldUpOnUnstandable(y0, want)) {
      this.leaveWall(n);
      return this.airMove(k);
    }
    if (toward || clinging) {
      const L = this.ledgeAhead(n);
      if (L && !this.noGrabFromGroundRun(L.solid) && this.tryHang(L, k)) return;
    }
    if (!this.touching(n)) return this.leaveWall(n);
    this.wallCoyoteT = 0;
  }

  private climbStep(k: Ctl): void {
    const { input, d } = k;
    const dt = this.ctx.dt;
    const n = this.attachN;
    const st = k.stick;
    this.climbDir = { x: clamp(st.x, -1, 1), y: clamp(st.y, -1, 1) };
    if (input.pressed.dodge && d.allowDodge && this.airDashAvailable && this.dodgeCd <= 0) {
      const zone = this.climbZone; // capture before leaveWall clears it
      this.leaveWall(n);
      this.startAirDash(k, zone ? null : n);
      return this.airDashStep(k);
    }
    if (input.pressed.sneak || !d.allowParkour) return this.letGo(n, k);
    // Space: S + Space jumps away, otherwise a climb leap along the held direction (default up)
    if (this.jumpPending && d.allowJump) {
      // on a vine strand, A / D + Space (or S + Space) jumps off it — there is no sideways climbing to leap along
      const strandJump = this.isStrand(this.attachSolid) && Math.abs(st.x) > 0.5;
      if (st.y < -0.5 || strandJump) {
        if (this.climbZone) {
          const back = forwardFromYaw(k.input.cameraYaw);
          this.vel.x = -back.x * MOVE.wallJumpAway;
          this.vel.z = -back.z * MOVE.wallJumpAway;
          this.climbZone = false;
          this.jump(MOVE.wallJumpUp, 'wall', false);
          return this.airMove(k);
        }
        this.freshReset(); // a climb makes its own face fresh again
        this.wallJump(n, this.attachSolid, k);
        return this.airMove(k);
      }
      if (this.climbLeapCd <= 0) {
        this.jumpPending = false;
        const l = Math.hypot(st.x, st.y);
        this.leapDir = l > 0.3 ? { x: st.x / l, y: st.y / l } : { x: 0, y: 1 };
        this.leapT = LOCAL.climbLeapTime;
        this.climbLeapCd = MOVE.climbLeapCooldown;
        this.flow();
        this.emitJump('wall');
      }
    }
    const leaping = this.leapT > 0;
    let side: number;
    let up: number;
    if (leaping) {
      const sp = lerp(MOVE.climbUpSpeed, MOVE.climbLeapSpeed, this.leapT / LOCAL.climbLeapTime);
      side = this.leapDir.x * sp;
      up = this.leapDir.y * sp;
      this.leapT = Math.max(0, this.leapT - dt);
    } else {
      side = st.x * MOVE.climbSideSpeed;
      up = st.y > 0 ? st.y * MOVE.climbUpSpeed : st.y * MOVE.climbDownSpeed;
    }
    if (this.isStrand(this.attachSolid)) side = 0; // a strand is narrower than the body: no sideways climbing on it
    if (this.attachSolid?.material === 'vine' && !this.climbZone) {
      // vines (plan §9.3): an ordinary climbable face, climbed a little faster
      side *= LOCAL.vineClimbMul;
      up *= LOCAL.vineClimbMul;
    }
    if (this.climbZone) return this.climbZoneMove(k, side, up);
    const facingYaw = yawOf({ x: -n.x, y: 0, z: -n.z });
    this.yaw = facingYaw;
    const right = rightFromYaw(facingYaw);
    this.vel.x = right.x * side - n.x * LOCAL.wallPress;
    this.vel.z = right.z * side - n.z * LOCAL.wallPress;
    this.vel.y = up;
    const before = { ...this.pos };
    const round = this.attachSolid?.shape === 'cylinder' ? this.attachSolid : null;
    this.move(false);
    // LIP-SLIDE: climbing DOWN onto ground he cannot stand on, held up there → let go
    if (up < 0 && this.heldUpOnUnstandable(before.y, up * dt)) return this.letGo(n, k);
    this.vel.x = right.x * side;
    this.vel.z = right.z * side;
    if (round) {
      // A / D orbit a round trunk: re-seat against it on the new bearing, the radial normal follows (lead ruling)
      this.snugToCylinder(round);
      n.x = this.attachN.x;
      n.z = this.attachN.z;
    }
    // (at a VINE's foot a step aside, forward let go, takes him off it too: it took hold of him by itself, so it lets him go as easily)
    const aside = !leaping && this.attachSolid?.material === 'vine' && st.y <= 0 && Math.abs(st.x) > 0.5;
    if (this.grounded && (up < 0 || aside)) {
      this.vineN = { ...n };
      this.vineCd = LOCAL.vineGrabPause;
      this.setMode('ground');
      return;
    }
    // sideways: the body centre stays over a climbable face — a plain (sheer) neighbour piece is not climbed onto,
    // whatever order the solids come in (world review: vinedBlock)
    if (!round && Math.abs(side) > 0.01 && !this.climbableAtCentre(n)) {
      this.pos.x = before.x;
      this.pos.z = before.z;
      this.vel.x = this.vel.z = 0;
    }
    if (up > 0) {
      // directly under a lip (a roof slab over the face): look further up for its top surface (review R-d)
      const under = !this.ctx.physics.isFree(this.bounds(this.height, { x: this.pos.x, y: this.pos.y + 0.05, z: this.pos.z }));
      // look down to the knees too: a climb that attached with the body top already above a short face's top (a
      // partial-stick jump onto a crate) must still auto-mantle, not run off the face into a wall slide (M3)
      const L = this.ledgeAhead(n, under ? MOVE.overhangReach : MOVE.ledgeReachUp, Math.max(MOVE.ledgeReachDown, this.height - 0.4));
      if (L) {
        if (leaping && this.tryHang(L, k)) return; // a leap ends in a hang …
        if (!leaping && this.tryMantle(L, k)) return; // … plain climbing tops out on its own
      }
    }
    if (!this.climbableFace(n, this.attachSolid)) {
      if (Math.abs(side) > 0.01 && Math.abs(up) < 0.01) {
        // sideways off the edge of the climbable face: stay on it
        this.pos.x = before.x;
        this.pos.z = before.z;
        this.vel.x = this.vel.z = 0;
        return;
      }
      if (this.touching(n)) {
        this.enterWallSlide(n, this.attachSolid);
        return;
      }
      return this.leaveWall(n);
    }
    this.wallCoyoteT = 0;
  }

  /** 'climb' zones (vines / nets, no solid): W/S up/down, A/D sideways relative to the camera; leaps like a face. */
  private climbZoneMove(k: Ctl, side: number, up: number): void {
    const right = rightFromYaw(k.input.cameraYaw);
    this.vel.x = right.x * side;
    this.vel.z = right.z * side;
    this.vel.y = up;
    this.move(false);
    if (!this.inClimbZone()) {
      if (this.vel.y > 0) this.vel.y = Math.max(this.vel.y, MOVE.jumpSpeed * LOCAL.climbZoneTopPop);
      this.climbZone = false;
      this.canCoyote = false;
      this.setMode('air');
      return;
    }
    if (this.grounded && up < 0) {
      this.climbZone = false;
      this.setMode('ground');
    }
  }

  private ledgeHangStep(k: Ctl): void {
    const { input, d } = k;
    const L = this.ledge!;
    const n = L.normal;
    this.vel.x = this.vel.y = this.vel.z = 0;
    this.grounded = false;
    this.yaw = yawOf({ x: -n.x, y: 0, z: -n.z });
    if (this.jumpPending && d.allowJump) {
      if (k.stick.y < -0.5) {
        this.attachCd = MOVE.ledgeRegrabDelay;
        const plain = !L.solid.climbable;
        // off a PLAIN edge it is a wall move (review B1 / R6 M4): it obeys the kick eligibility and the face history —
        // a kick left: its rise is bounded by the airtime's remaining liftCap (none off a face already kicked) and it
        // is recorded like a kick; no kick left: a DROP-AWAY (the horizontal push, no rise, nothing consumed)
        const kickable = plain && this.kickReady();
        const rise = plain && kickable && !this.kickedSame(L.solid, n) ? Math.max(0, this.kickBaseY + LOCAL.liftCap - this.pos.y) : 0;
        this.wallJump(n, L.solid, k, 'ledge'); // S + Space: jump away
        if (plain) {
          this.vel.y = Math.min(this.vel.y, Math.sqrt(2 * MOVE.gravity * rise));
          if (kickable) {
            this.kicks++;
            this.kickLog.push(faceOf(L.solid, n));
          }
        }
        return this.airMove(k);
      }
      this.jumpPending = false;
      if (this.tryMantle(L, k)) return;
      // (the Lead's (b′), "never stuck": a JUMP in a hang whose mantle is BLOCKED lets go — he drops, as the let-go key
      //  does — instead of doing nothing; a blocked hang stays a rest while he presses nothing, S + jump still throws him
      //  off. A jump buffered from the grab itself (before ledgeHangMin) is spent without dropping him.)
      if (this.modeTime >= MOVE.ledgeHangMin - EPS) {
        // …and that ledge is not grabbed again until he has landed, swum or moved 1 m (plan) away (the reviewer: the drop is
        // 0.29 m, so with jump mashed he would climb straight back into the same blocked hang)
        this.noRegrab = { solid: L.solid, x: this.pos.x, z: this.pos.z, t: 0 };
        return this.letGo(n, k);
      }
    }
    if (!d.allowParkour || input.pressed.sneak) return this.letGo(n, k);
    if (this.modeTime >= MOVE.ledgeHangMin - EPS && k.stick.y > 0.5) this.tryMantle(L, k); // blocked mantle: stay hanging
  }

  private mantleStep(k: Ctl): void {
    if (this.mantlePath.length < 2) {
      // (M-CRASH: never index an empty route — no move under way: ordinary air physics)
      this.mantlePath = [];
      this.setMode('air');
      return this.airStep(k);
    }
    const T = this.mantleDur;
    const t = clamp(this.modeTime / T, 0, 1);
    const path = this.mantlePath;
    const to = path[path.length - 1];
    if (t >= 1 - EPS) {
      // (R8: a rejected RAISED destination rolls back to the approach side — never left up near the landing)
      const raised = !this.vaulting && path.length > 0 && to.y > path[0].y + 0.3;
      if (!this.ctx.physics.isFree(this.bounds(this.mantleH, to))) return this.abortMantle(raised); // something moved in
      if (this.inHazard(this.bounds(this.mantleH, to))) return this.abortMantle(raised); // (D2: a hazard over the landing)
      if (this.occupied(to, this.mantleH)) return this.abortMantle(raised); // … or a living body stepped onto the landing
      {
        // the SETTLED pose (onto the current support) must be free, unoccupied and outside every hazard too
        const sup0 = this.standable(to) ? this.supportUnder(to) : null;
        if (sup0 !== null && to.y - sup0 <= 0.06 + EPS) {
          const at0 = { x: to.x, y: sup0 + 0.001, z: to.z };
          const b0 = this.bounds(this.mantleH, at0);
          if (this.inHazard(b0) || this.occupied(at0, this.mantleH)) return this.abortMantle(true);
        }
      }
      this.pos.x = to.x;
      this.pos.y = to.y;
      this.pos.z = to.z;
      this.height = this.mantleH;
      this.crouched = this.mantleH < STAND_HEIGHT;
      const keep = this.vaulting || k.stick.y > 0.5 || k.wishMag > 0.5;
      const wasVault = this.vaulting;
      const start = path[0];
      // (R7) the COMPLETION tick validates the support too: a mantle whose landing is gone grants no rise — back to the
      // approach side (unoccupied, outside hazards) or the safe-ground fallback, never finished in the air up there
      if (!wasVault && to.y > start.y + 0.3 && (this.supportUnder(to) === null || !this.standable(to))) return this.abortMantle(true);
      this.vel.x = keep ? this.mantleExit.x : 0;
      this.vel.z = keep ? this.mantleExit.z : 0;
      this.vel.y = 0;
      this.vaulting = false;
      this.mantlePath = [];
      // the tolerance only FINDS a candidate surface (review B3): settle onto the CURRENT support, collision-checked, and
      // ground / refresh only when the feet end within 5 mm of it — else finish in the air (physics lands it normally)
      let settled = false;
      if (this.standable(to)) {
        const sup = this.supportUnder(to);
        if (sup !== null && to.y - sup <= 0.06 + EPS) {
          const at = { x: to.x, y: sup + 0.001, z: to.z };
          if (this.ctx.physics.isFree(this.bounds(this.mantleH, at))) {
            this.pos.y = at.y;
            settled = Math.abs(this.pos.y - sup) <= 0.005;
          }
        }
      }
      if (settled && arriveOnCap(this.ctx.physics, this.pos.x, this.pos.y, this.pos.z, BODY_R, this.mantleH)) settled = false; // (#470 gate B: arriving on a slideTop cap — no grounding, no landing; the shared exit takes it)
      if (!settled) {
        // the landing surface is gone (a removed / moved platform): no ground, no refresh, no ground or coyote jump
        this.grounded = false;
        this.canCoyote = false;
        this.standTicks = 0;
        this.applyQueued();
        this.setMode('air');
        return;
      }
      // settled on real support: grounded; the budget (fresh walls, height origin, double jump / air dash — R2) is
      // restored by the standable rule on the next step that is still standing there (a one-tick platform gives none)
      this.standTicks = 1;
      this.stood = false;
      this.grounded = true;
      this.flow(); // a vault / mantle keeps the chain's speed
      this.dryReset();
      this.applyQueued();
      this.setMode('ground');
      return;
    }
    const s = (this.vaulting ? t : smoothstep(0, 1, t)) * this.mantleCum[this.mantleCum.length - 1];
    const p = this.pathAt(s);
    const prev = { ...this.pos };
    // M-ABORT: a blocked intermediate sample of a RAISED mantle rolls back to the approach side too (a gate / shutter
    // closing over the route kept him at the half-climbed height: an 8.2 m gate topped from it)
    const raisedNow = this.raisedMantle();
    if (!this.ctx.physics.isFree(this.bounds(this.mantleH, p))) return this.abortMantle(raisedNow); // a (dynamic) solid moved in
    if (this.inHazard(this.bounds(this.mantleH, p))) return this.abortMantle(raisedNow); // (re-checked: never mantle into a hazard)
    // (D1) the landing's support must still be there: a platform that vanished mid-move gives no rise
    if (this.supportUnder(to) === null) return this.abortMantle(true); // (back to the approach side: no rise from it)
    this.mantleS = s;
    this.pos.x = p.x;
    this.pos.y = p.y;
    this.pos.z = p.z;
    this.lastValid = { ...p };
    const dt = Math.max(this.ctx.dt, 1e-4);
    this.vel.x = (this.pos.x - prev.x) / dt;
    this.vel.y = (this.pos.y - prev.y) / dt;
    this.vel.z = (this.pos.z - prev.z) / dt;
    this.grounded = false;
  }

  /** M-ABORT: an unfinished mantle (not a vault) whose landing is more than 0.3 m above its start. */
  private raisedMantle(): boolean {
    const path = this.mantlePath;
    return this.mode === 'mantle' && !this.vaulting && path.length > 1 && path[path.length - 1].y > path[0].y + 0.3;
  }

  /** The path got blocked mid-move: back to the last free pose, drop the route, resume air physics. */
  private abortMantle(approachSide = false): void {
    // the last valid pose may be covered too (a solid sweeping in): walk back along the traversed samples to a pose
    // that is free NOW; failing that, the validated safe-ground fallback (review S2). `approachSide`: the landing is
    // gone or unsafe — back to where the move started (the approach side), so the aborted move grants no rise
    const ph = this.ctx.physics;
    // (R7: a candidate must also be unoccupied by a living body; an approach-side return never keeps height above the
    //  move's start — when the start is covered the fallback is safe ground, not a higher pose on the path)
    const free = (q: Vec3) => ph.isFree(this.bounds(this.mantleH, q)) && !this.inHazard(this.bounds(this.mantleH, q)) && !this.occupied(q, this.mantleH); // (D2)
    const startY = this.mantlePath.length ? this.mantlePath[0].y : -Infinity;
    const low = (q: Vec3) => !approachSide || q.y <= startY + 0.05;
    let back: Vec3 | null = approachSide && this.mantlePath.length && free(this.mantlePath[0]) ? { ...this.mantlePath[0] } : null;
    if (!back && low(this.lastValid)) back = free(this.lastValid) ? { ...this.lastValid } : null;
    if (!back && this.mantlePath.length) {
      for (let s = this.mantleS; s >= -EPS && !back; s -= LOCAL.pathSample) {
        const q = this.pathAt(Math.max(0, s));
        if (low(q) && free(q)) back = q;
      }
    }
    if (!back) back = this.safeReturn(ph, approachSide ? startY + 0.05 : Infinity); // validated search — never a rejected pose
    if (!back) {
      // nothing validates anywhere (R8c): FAIL EXPLICITLY — no placement at a rejected pose; the mantle ends in place as
      // an ordinary fall from the current pose (gravity takes over)
      back = { ...this.pos };
    }
    this.pos.x = back.x;
    this.pos.y = back.y;
    this.pos.z = back.z;
    this.lastValid = { ...back };
    this.mantlePath = [];
    this.mantleCum = [];
    this.vaulting = false;
    this.vel.x = this.vel.y = this.vel.z = 0;
    this.grounded = false;
    this.canCoyote = false;
    this.attachCd = MOVE.ledgeRegrabDelay;
    this.clearQueued();
    this.setMode('air');
  }

  private pathAt(s: number): Vec3 {
    const p = this.mantlePath;
    const c = this.mantleCum;
    if (p.length === 0) return { ...this.pos }; // (M-CRASH: never index an empty route)
    for (let i = 1; i < p.length; i++) {
      if (s <= c[i] + EPS || i === p.length - 1) {
        const seg = c[i] - c[i - 1];
        const f = seg > EPS ? clamp((s - c[i - 1]) / seg, 0, 1) : 1;
        return { x: lerp(p[i - 1].x, p[i].x, f), y: lerp(p[i - 1].y, p[i].y, f), z: lerp(p[i - 1].z, p[i].z, f) };
      }
    }
    return { ...p[p.length - 1] };
  }

  private hurtStep(k: Ctl): void {
    const dt = this.ctx.dt;
    if (this.mode === 'hurt' && this.modeTime >= this.hurtFor - EPS) {
      if (this.grounded) {
        this.setMode('ground');
        return this.groundStep(k);
      }
      this.setMode('air');
      this.canCoyote = false;
      return this.airStep(k);
    }
    steerXZ(this.vel, 0, 0, (this.grounded ? MOVE.groundDecel : MOVE.airDecel) * dt);
    this.tryStand();
    this.vel.y = applyGravity(this.vel.y, dt, false, 1);
    const was = this.grounded;
    this.move(was && this.vel.y <= 0);
    if (this.grounded && !was) this.land();
  }

  // ------------------------------------------------------------------ wall freshness (R1)
  private sameWall(s: Solid, n: Vec3): boolean {
    const u = this.usedWall;
    return !!u && sameFace(u, faceOf(s, n));
  }
  /** May this wall still grant a wall run this airtime? */
  canRunOn(s: Solid, n: Vec3): boolean {
    if (s.tag === 'trunk' || isWard(s) || s.shape === 'cylinder') return false; // never wall-run on a tree, boss ward, or round post
    if (isSlideTop(s) && !hasRunSide(s, n)) return false; // slideTop solids stay closed unless explicitly permitted via runSide
    const width = Math.abs(n.x) > Math.abs(n.z) ? s.box.max.z - s.box.min.z : s.box.max.x - s.box.min.x;
    if (width < MOVE.wallRunMinWidth) return false; // tree trunks / posts: no wall run, sprinting in just stops you
    return !this.sameWall(s, n) || (!this.usedRan && !this.usedJumped);
  }
  /** May this wall still grant a wall jump (and the double-jump refill) this airtime? */
  canJumpOff(s: Solid | null, n: Vec3): boolean {
    if (!s) return false;
    return !this.sameWall(s, n) || !this.usedJumped;
  }
  private markWall(s: Solid, n: Vec3, what: 'run' | 'jump'): void {
    if (!this.sameWall(s, n)) {
      this.usedWall = faceOf(s, n);
      this.usedRan = false;
      this.usedJumped = false;
    }
    if (what === 'run') this.usedRan = true;
    else this.usedJumped = true;
  }
  /** A parkour move happened: pause the overspeed bleed for the flow window (plan §9.3). */
  private flow(): void {
    this.flowT = LOCAL.flowWindow;
  }

  /**
   * STANDABLE support at p (R7 / R8 — ONE area rule, no centre-height cut): the support within MOVE.stepHeight below the
   * feet covers ≥ LOCAL.standMinArea of the footprint (a 2R × 2R square), measured as the UNION of the supporting
   * regions clipped to the footprint — each part of the footprint counted once:
   *  - walkable solid tops at least LOCAL.standMinWidth wide in their narrow dimension (a cylinder as its area-equal
   *    inscribed square), exact rectangle union;
   *  - walkable terrain by heightfield CELL (a cell counts where its clipped part's height range meets the band and its
   *    gradient is walkable; cells finer than LOCAL.standBlock are judged in blocks that must be walkable throughout),
   *    grouped into 4-connected PATCHES — a patch narrower than standMinWidth in either axis contributes nothing.
   * Slivers, rails, stacked trims, needles and aliasing ridges are not floors; stairs (any seam), slopes up to the walk
   * limit, broad banks, beams ≥ 0.12 m, perches and decks are.
   */
  private standable(p: Vec3): boolean {
    const ph = this.ctx.physics;
    const R = BODY_R;
    const A = 4 * R * R;
    const lo = p.y - MOVE.stepHeight;
    const hi = p.y + 0.06;
    const W = LOCAL.standMinWidth - 1e-9;
    const x0 = p.x - R, x1 = p.x + R, z0 = p.z - R, z1 = p.z + R;
    type Rect = [number, number, number, number]; // x0, x1, z0, z1 (clipped to the footprint)
    const clip = (ax: number, bx: number, az: number, bz: number): Rect | null => {
      const r: Rect = [Math.max(ax, x0), Math.min(bx, x1), Math.max(az, z0), Math.min(bz, z1)];
      return r[1] - r[0] > 1e-9 && r[3] - r[2] > 1e-9 ? r : null;
    };
    // --- solids: eligible tops, clipped
    const solids: Rect[] = [];
    const fp: Box3 = { min: { x: x0, y: lo - 0.01, z: z0 }, max: { x: x1, y: p.y + 0.01, z: z1 } };
    for (const s of ph.querySolids(fp)) {
      const b = s.box;
      if (b.max.y < lo - EPS || b.max.y > p.y + 0.01) continue; // (a top above the feet is an obstacle, not support)
      if (noParkour(s)) continue; // (NOTREE / WARD: a trunk or ward top is never a floor)
      let bx0 = b.min.x, bx1 = b.max.x, bz0 = b.min.z, bz1 = b.max.z;
      if (Math.min(bx1 - bx0, bz1 - bz0) < W) continue; // a sliver / rail / trim: collision, not a floor
      if (s.shape === 'cylinder') {
        const cx = (bx0 + bx1) / 2, cz = (bz0 + bz1) / 2;
        const rad = Math.min(bx1 - bx0, bz1 - bz0) / 2;
        // Clip the footprint against the real circular disc in 8 narrow strips (exact to <0.1% and unions cleanly with boxes/terrain;
        // replaces the old 0.886*r area-equal square that fell 0.7–1.0 m short of the E/W/N/S rims on wide round platforms).
        const sx0 = Math.max(x0, cx - rad), sx1 = Math.min(x1, cx + rad);
        if (sx1 - sx0 > 1e-9) {
          const N = 8, dx = (sx1 - sx0) / N;
          for (let i = 0; i < N; i++) {
            const ax = sx0 + i * dx, bx = ax + dx;
            const mx = (ax + bx) * 0.5 - cx;
            const hz = Math.sqrt(Math.max(0, rad * rad - mx * mx));
            const r = clip(ax, bx, cz - hz, cz + hz);
            if (r) solids.push(r);
          }
        }
        continue;
      }
      const r = clip(bx0, bx1, bz0, bz1);
      if (r) solids.push(r);
    }
    // --- terrain: walkable cells / blocks, then 4-connected patches
    const terrain: Rect[] = [];
    if (!this.steepSliding) {
      const t = ph.terrain;
      const d = t.data;
      const cs = d.cellSize;
      // the judged unit is the heightfield CELL itself (R8c: a 5 cm block's five samples could all hit ridge tops while
      // the cells between them are floor — every cell is judged on its own, and only valid cells join a patch)
      const fine = cs < LOCAL.standBlock;
      const blk = cs;
      const ox = d.originX;
      const oz = d.originZ;
      const i0 = Math.floor((x0 - ox) / blk), i1 = Math.floor((x1 - ox - 1e-9) / blk);
      const j0 = Math.floor((z0 - oz) / blk), j1 = Math.floor((z1 - oz - 1e-9) / blk);
      const ni = i1 - i0 + 1, nj = j1 - j0 + 1;
      const ok = new Uint8Array(ni * nj);
      const rects: (Rect | null)[] = new Array(ni * nj).fill(null);
      for (let i = 0; i < ni; i++)
        for (let j = 0; j < nj; j++) {
          const r = clip(ox + (i0 + i) * blk, ox + (i0 + i + 1) * blk, oz + (j0 + j) * blk, oz + (j0 + j + 1) * blk);
          if (!r) continue;
          if (fine) {
            // a fine cell is judged at its own four NODES (read straight from the grid) — the whole cell must be support:
            // every node in the band and the cell's own gradient walkable
            const ci = Math.min(Math.max(i0 + i, 0), d.cols - 2), cj = Math.min(Math.max(j0 + j, 0), d.rows - 2);
            const h00 = d.heights[cj * d.cols + ci], h10 = d.heights[cj * d.cols + ci + 1];
            const h01 = d.heights[(cj + 1) * d.cols + ci], h11 = d.heights[(cj + 1) * d.cols + ci + 1];
            if (h00 < lo || h00 > hi || h10 < lo || h10 > hi || h01 < lo || h01 > hi || h11 < lo || h11 > hi) continue;
            const gx = (h10 - h00 + h11 - h01) / (2 * cs), gz = (h01 - h00 + h11 - h10) / (2 * cs);
            if (1 / Math.sqrt(1 + gx * gx + gz * gz) < STEEP_NY) continue;
            ok[i * nj + j] = 1;
            rects[i * nj + j] = r;
            continue;
          }
          const pts = [[r[0], r[2]], [r[1], r[2]], [r[0], r[3]], [r[1], r[3]], [(r[0] + r[1]) / 2, (r[2] + r[3]) / 2]];
          let mn = Infinity, mx = -Infinity, all = true;
          for (const [x, z] of pts) {
            const h = t.height(x, z);
            mn = Math.min(mn, h);
            mx = Math.max(mx, h);
            if (h < lo || h > hi) all = false;
          }
          const cx = (r[0] + r[1]) / 2, cz = (r[2] + r[3]) / 2;
          // a coarse cell meets the band somewhere (real broad ground)
          void all;
          const inBand = mx >= lo && mn <= hi;
          if (!inBand || t.normal(cx, cz).y < STEEP_NY) continue;
          ok[i * nj + j] = 1;
          rects[i * nj + j] = r;
        }
      const seen = new Uint8Array(ni * nj);
      for (let k = 0; k < ni * nj; k++) {
        if (!ok[k] || seen[k]) continue;
        const comp: number[] = [];
        const stack = [k];
        seen[k] = 1;
        let ax = Infinity, bx = -Infinity, az = Infinity, bz = -Infinity;
        while (stack.length) {
          const c = stack.pop()!;
          comp.push(c);
          const r = rects[c]!;
          ax = Math.min(ax, r[0]); bx = Math.max(bx, r[1]); az = Math.min(az, r[2]); bz = Math.max(bz, r[3]);
          const ci = Math.floor(c / nj), cj = c % nj;
          for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const a = ci + di, bb = cj + dj;
            if (a < 0 || a >= ni || bb < 0 || bb >= nj) continue;
            const n = a * nj + bb;
            if (ok[n] && !seen[n]) {
              seen[n] = 1;
              stack.push(n);
            }
          }
        }
        if (bx - ax < W || bz - az < W) continue; // a patch narrower than standMinWidth: not a floor
        for (const c of comp) terrain.push(rects[c]!);
      }
    }
    // --- the union, each part once (terrain cells never overlap each other; solids may overlap anything)
    let area = 0;
    for (const r of terrain) area += (r[1] - r[0]) * (r[3] - r[2]);
    if (solids.length) {
      const xs = [...new Set(solids.flatMap((r) => [r[0], r[1]]))].sort((a, b) => a - b);
      const zs = [...new Set(solids.flatMap((r) => [r[2], r[3]]))].sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i++)
        for (let j = 0; j + 1 < zs.length; j++) {
          const cx = (xs[i] + xs[i + 1]) / 2, cz = (zs[j] + zs[j + 1]) / 2;
          if (!solids.some((r) => cx > r[0] && cx < r[1] && cz > r[2] && cz < r[3])) continue;
          const cell = (xs[i + 1] - xs[i]) * (zs[j + 1] - zs[j]);
          // (already counted as terrain? subtract the overlap so the footprint part counts once)
          let over = 0;
          for (const r of terrain) {
            const w = Math.min(xs[i + 1], r[1]) - Math.max(xs[i], r[0]);
            const h = Math.min(zs[j + 1], r[3]) - Math.max(zs[j], r[2]);
            if (w > 0 && h > 0) over += w * h;
          }
          area += cell - over;
        }
    }
    return area >= LOCAL.standMinArea * A - 1e-9;
  }

  /** The support height under the CENTRE of p (≤ 6 cm below the feet), else null. */
  private supportUnder(p: Vec3): number | null {
    const ph = this.ctx.physics;
    let best: number | null = null;
    const r = BODY_R - 0.005;
    for (const [dx, dz] of [[0, 0], [-r, -r], [-r, r], [r, -r], [r, r]]) {
      const g = ph.groundHeight(p.x + dx, p.z + dz, p.y + 0.05);
      if (noParkour(g.solid)) continue; // (NOTREE / WARD: a trunk or ward top is never support)
      if (p.y - g.y <= 0.06 && (best === null || g.y > best)) best = g.y;
    }
    return best;
  }

  /**
   * The second standing step, judged BEFORE this step's inputs (R6 M3): a body that landed / finished a mantle last step
   * and is still on standable support gets its refresh now, so a jump pressed on this very step launches with it.
   */
  private qualifyStanding(): void {
    if (!this.grounded || this.standTicks !== 1 || !this.standable(this.pos)) return;
    this.standTicks = 2;
    this.stood = true;
    this.standRefresh();
  }

  /** Standing on real ground: a fresh wall history, and (dry ground) the double jump and air dash back. */
  private standRefresh(): void {
    this.freshReset();
    const w = this.ctx.physics.waterAt(this.pos.x, this.pos.z);
    if (!w || this.pos.y > w.surfaceY + 0.02) {
      this.airJumpAvailable = true;
      this.airDashAvailable = true;
    this.airPhaseLeft = PHASE_V51.airSteps; // (v5.1: the air steps come back with the air dash)
    }
  }

  /** Ground, a climb or a ledge hang make every wall fresh again. */
  private freshReset(): void {
    this.jumpRunUpUsed = false; // (ground, a climb or a hang: a new post-jump run up)
    this.kicks = 0; // (… and new kicks: every wall is fresh again)
    this.kickLog = [];
    this.kickBaseY = this.pos.y;
    this.runUpEligible = false;
    this.usedWall = null;
    this.usedRan = false;
    this.usedJumped = false;
  }

  // ------------------------------------------------------------------ wall / ledge / vault entries
  /** Walls touched this step that are solid boxes (steep terrain is neither runnable nor climbable). A boss WARD and a
   *  SLIDE-TOP solid are never parkour surfaces (they only collide): no wall run, cling, slide, kick or climb from them,
   *  climbable or not (contract #470). */
  private solidWalls(): (WallContact & { solid: Solid })[] {
    return this.walls.filter((w): w is WallContact & { solid: Solid } => w.solid !== null && !isWard(w.solid) && !isSlideTop(w.solid));
  }

  private touching(n: Vec3): boolean {
    return this.walls.some((w) => w.solid !== null && !isWard(w.solid) && (!isSlideTop(w.solid) || (this.mode === 'wallRun' && hasRunSide(w.solid, w.normal))) && w.normal.x * n.x + w.normal.z * n.z > 0.9);
  }

  /**
   * A VINE TAKES HOLD OF HIM FROM THE GROUND: he walks, runs or sneaks straight at it (vineGrabDeg) with forward held, and climbs on as long as
   * he holds it. Not while combat has the body (a blow, a charge, a throw, locked on), and not along or past it. Dodge, slide and hurt never
   * come here (their own modes). A strand is taken wherever the body overlaps it, a wide vine where the body's middle is on it.
   */
  private vineFromGround(k: Ctl): boolean {
    const { d } = k;
    if (this.vineCd > 0 || this.attachCd > 0 || k.wishMag <= 0.1 || k.stick.y <= 0.5) return false;
    // (locked on: `targetId`. `faceYaw` alone is sent only round an attack)
    if (d.anim || d.moveScale < 1 || d.maxSpeed !== undefined || d.faceYaw !== undefined || (d.targetId ?? null) !== null) return false;
    for (const w of this.solidWalls()) {
      const n = w.normal;
      if (-dotXZ(k.wish, n) / k.wishMag < VINE_COS) continue;
      const b = this.bounds(), ahead = this.ctx.physics.querySolids(this.aheadBox(n, 0.08, b.min.y + 0.2, b.max.y - 0.1, false));
      const mid = (s: Solid): boolean => { const f = faceOf(s, n), c = Math.abs(n.z) > Math.abs(n.x) ? this.pos.x : this.pos.z; return c >= f.lo && c <= f.hi; };
      const vine = ahead.find((s) => s.material === 'vine' && s.climbable && !noParkour(s) && s.box.max.y - this.pos.y >= LOCAL.vineGrabMinTop && (this.isStrand(s, n) || mid(s)));
      if (!vine) continue;
      this.enterClimb(n, vine);
      if ((this.mode as MotorMode) === 'climb') return true;
    }
    return false;
  }

  /**
   * Grounded wall contact: vault low obstacles, run up / along tall faces. Climbable faces are never climbed from the
   * ground, and a head-on contact (within climbHeadOnDeg of the normal) never wall-runs them either — the body stops;
   * a glancing sprint may still run ALONG a climbable face (never up it).
   */
  private groundParkour(k: Ctl): boolean {
    const vin = this.vPre;
    const speed = lenXZ(vin);
    for (const w of this.solidWalls()) {
      const n = w.normal;
      const into = -dotXZ(vin, n);
      const toward = -dotXZ(k.wish, n);
      if (toward < LOCAL.towardDot && into < 0.5) continue;
      const faceH = this.faceTop(n) - this.pos.y;
      if (speed >= MOVE.vaultMinSpeed && faceH <= MOVE.vaultMaxHeight && faceH > MOVE.stepHeight && this.tryVault(n, speed, k)) return true;
      if (this.attachCd > 0) continue;
      // head-on at a climbable face on the ground: stop there (no wall run carrying the body up — user rule, B1)
      if (w.solid.climbable && k.wishMag > 0.1 && toward / k.wishMag >= HEAD_ON_COS) continue;
      if (faceH >= MOVE.wallMinHeight && speed >= MOVE.wallRunMinSpeed && into > 0.5 && this.canRunOn(w.solid, n)) {
        const angle = Math.atan2(into, Math.sqrt(Math.max(0, speed * speed - into * into))) / DEG;
        if (w.solid.climbable && angle > MOVE.wallRunAlongMaxAngleDeg) continue; // climbable: only ALONG, never up
        if (angle >= MOVE.wallRunMinApproachDeg) {
          this.startWallRun(n, w.solid, vin);
          return true;
        }
      }
    }
    if (this.attachCd <= 0 && (this.tryRunLine(k, true) || this.tryRunSide(k, true))) return true;
    return false;
  }

  /** Enter an along-only wall run on a `slideTop` solid that explicitly permits it via `runSide`.
   *  Never vaults, climbs, clings, grabs a ledge, or runs vertically up the face. */
  private tryRunSide(k: Ctl, fromGround: boolean): boolean {
    const vin = this.vPre;
    const speed = lenXZ(vin);
    if (speed < MOVE.wallRunMinSpeed) return false;
    const recent = !fromGround && this.kicks > 0 && this.sinceWallKick <= LOCAL.kickRestickWindow + EPS;
    for (const w of this.walls) {
      if (!w.solid || !isSlideTop(w.solid) || !hasRunSide(w.solid, w.normal)) continue;
      const n = w.normal;
      const faceH = w.solid.box.max.y - this.pos.y;
      if (faceH < MOVE.wallMinHeight || !this.canRunOn(w.solid, n) || this.recentlyKicked(w.solid, n)) continue;
      const into = -dotXZ(vin, n);
      const toward = -dotXZ(k.wish, n);
      if (toward < LOCAL.towardDot && into < 0.5) continue;
      if (fromGround && into <= 0.5) continue;
      if (!fromGround && into <= 0.5 && !recent) continue;
      const angle = Math.atan2(Math.max(0, into), Math.sqrt(Math.max(0, speed * speed - into * into))) / DEG;
      if (angle > MOVE.wallRunAlongMaxAngleDeg) continue;
      if (fromGround && angle < MOVE.wallRunMinApproachDeg) continue;
      this.startWallRun(n, w.solid, vin, 'along');
      if (!fromGround) this.kickIfBuffered(k);
      return true;
    }
    return false;
  }

  /** Find a `Level.runLines` polyline referenced by `s.runLineId`, if any. */
  private runLineFor(s: Solid): RunLineView | null {
    const id = (s as { runLineId?: string }).runLineId;
    if (!id) return null;
    const lines = (this.ctx.physics.level as { runLines?: readonly RunLineView[] }).runLines;
    return lines?.find((l) => l.id === id) ?? null;
  }

  /** Enter a wall run along a `Level.runLines` polyline when touching a solid that names it (even when `slideTop` is true
   *  or each box is narrower than `wallRunMinWidth`). Never vaults, climbs, clings, or grabs a ledge. */
  private tryRunLine(k: Ctl, fromGround: boolean): boolean {
    const vin = this.vPre;
    const speed = lenXZ(vin);
    if (speed < MOVE.wallRunMinSpeed) return false;
    const recent = !fromGround && this.kicks > 0 && this.sinceWallKick <= LOCAL.kickRestickWindow + EPS;
    for (const w of this.walls) {
      if (!w.solid || isWard(w.solid) || isTree(w.solid)) continue;
      const line = this.runLineFor(w.solid);
      if (!line) continue;
      const proj = projectRunLine(line, this.pos.x, this.pos.z);
      if (!proj || proj.dist > 1.2) continue;
      if (proj.topY - this.pos.y < MOVE.wallMinHeight || this.pos.y > proj.topY - 0.5) continue;
      const n: Vec3 = { x: proj.nx, y: 0, z: proj.nz };
      if ((this.sameWall(w.solid, n) && (this.usedRan || this.usedJumped)) || this.recentlyKicked(w.solid, n)) continue;
      const into = -dotXZ(vin, n);
      const toward = -dotXZ(k.wish, n);
      if (toward < LOCAL.towardDot && into < 0.5) continue;
      if (fromGround && into <= 0.5) continue;
      if (!fromGround && into <= 0.5 && !recent) continue;
      const tanDot = vin.x * proj.tx + vin.z * proj.tz;
      const angle = Math.atan2(Math.max(0, into), Math.abs(tanDot)) / DEG;
      if (angle > MOVE.wallRunAlongMaxAngleDeg) continue;
      if (fromGround && angle < MOVE.wallRunMinApproachDeg) continue;
      const dirSign: 1 | -1 = tanDot >= 0 ? 1 : -1;
      if (dirSign > 0 ? proj.s >= proj.totalLen - 0.2 : proj.s <= 0.2) continue;
      this.startWallRun(n, w.solid, vin, 'along');
      this.activeRunLine = line;
      this.activeRunLineSign = dirSign;
      this.runDir = { x: proj.tx * dirSign, y: 0, z: proj.tz * dirSign };
      this.vel.x = this.runDir.x * this.runSpeed;
      this.vel.z = this.runDir.z * this.runSpeed;
      this.yaw = yawOf(this.runDir);
      if (!fromGround) this.kickIfBuffered(k);
      return true;
    }
    return false;
  }

  /** User rule: a climb attaches only while airborne in an airtime that began with a jump, or after a real fall. */
  /**
   * Lead ruling (v2.1 item 5): a grounded player is never lifted onto a CLIMBABLE wall without Space — no ledge grab
   * during (or in the airtime after) a wall run that started without a jump, when the wall is climbable. Plain walls
   * keep along-run → ledge hang → mantle; a run that started from a jump may grab any edge.
   */
  private noGrabFromGroundRun(solid: Solid | null): boolean {
    return this.runFromGround && !!solid?.climbable;
  }

  private climbAllowed(): boolean {
    if (this.takeoffTick) return false; // never on the takeoff tick itself: a climb is entered from 'air'
    return this.jumpAir || (!this.runAir && this.fallT >= MOVE.climbMinAirTime - EPS);
  }

  /**
   * MotorView.jumpBuffered: a buffered Space press that would fire as a GROUND jump as soon as the directive allows
   * a jump (grounded, or airborne within coyote time). Combat ends a swipe on it instead of letting the motor jump.
   */
  get jumpBuffered(): boolean {
    // PROJECTED through the upcoming step: its dt is handed in by prepare(physics, dt) before combat.update (hit-stop
    // included); step() first ages the press by dt and drops it past jumpBuffer, so the press must survive that to fire
    const dt = this.lastDt;
    if (!this.jumpPending || this.sincePress + dt > MOVE.jumpBuffer + EPS) return false;
    if ((this.mode === 'ground' || this.mode === 'slide') && this.grounded) return true;
    return this.mode === 'air' && this.canCoyote && this.airTime + dt <= MOVE.coyoteTime + EPS;
  }

  /** Airborne wall contact: ledge grab, wall run (along / up), climb, wall slide; climb zones. */
  private airParkour(k: Ctl): void {
    if (this.attachCd > 0) return; // just let go: nothing re-attaches yet
    const vin = this.vPre;
    const speed = lenXZ(vin);
    // a corner contact reports two faces: try the one whose normal most opposes the wish (or the velocity) first
    const ref = k.wishMag > 0.1 ? k.wish : vin;
    // coplanar contacts (one face split into pieces): a climbable piece decides a head-on climb, a plain piece a glancing
    // wall run — independent of the order the solids were emitted (world review: vinedBlock)
    const headOnRef = k.wishMag > 0.1;
    const pref = (w: { normal: Vec3; solid: Solid }): number => {
      const head = headOnRef && -dotXZ(k.wish, w.normal) / k.wishMag >= HEAD_ON_COS;
      return w.solid.climbable === head ? 0 : 1;
    };
    const walls = this.solidWalls().sort((a, b) => {
      const d = -dotXZ(ref, b.normal) - -dotXZ(ref, a.normal); // most opposing first
      return Math.abs(d) > 1e-6 ? d : pref(a) - pref(b);
    });
    for (const w0 of walls) {
      if (this.thinStem(w0.solid)) continue; // (thin stems: no wall run, climb, slide, cling or kick — they deflect)
      let w = w0;
      const n = w.normal;
      const into = -dotXZ(vin, n);
      const toward = -dotXZ(k.wish, n);
      if (toward < LOCAL.towardDot && into < 0.5) continue;
      // a VINE STRAND flush in a plain wall (the only way up that face): a head-on contact anywhere the body overlaps
      // the strand at all takes the strand, whichever of the coplanar solids core reported (lead ruling, item f)
      if (!w.solid.climbable && k.wishMag > 0.1 && toward / k.wishMag >= HEAD_ON_COS) {
        const strand = this.strandAhead(n);
        if (strand) w = { normal: n, solid: strand };
      }
      // SPEED MANTLE (plan §9.3): reaching a ledge at ≥ run speed toward it with forward held pulls straight over — no
      // hang, rising or not; the edge may be anywhere from the waist up to the usual reach above the head
      const fwdHeld = k.wishMag > 0.1 && toward / k.wishMag >= LOCAL.towardDot;
      if (fwdHeld && into >= MOVE.runSpeed * LOCAL.speedMantleFrac) {
        const L = this.ledgeAhead(n, MOVE.ledgeReachUp, Math.max(MOVE.ledgeReachDown, this.height - LOCAL.speedMantleWaist));
        if (L && !this.noGrabFromGroundRun(L.solid) && this.trySpeedMantle(L, k, vin)) return;
      }
      if (this.vel.y <= MOVE.ledgeGrabMaxVy) {
        const L = this.ledgeAhead(n);
        if (L && !this.noGrabFromGroundRun(L.solid) && this.tryHang(L, k)) return;
      }
      const faceH = this.faceTop(n) - this.pos.y;
      // Climbable faces (user rule + lead ruling): a jump INTO the face while holding toward it within
      // climbHeadOnDeg of its normal climbs at any speed; a glancing approach may wall-run; otherwise climb.
      // "holding toward the face" is about the stick's DIRECTION (a half-stick walk on a diagonal still counts)
      const towardDir = k.wishMag > 0.1 ? toward / k.wishMag : 0;
      const climbable = w.solid.climbable && towardDir >= LOCAL.towardDot && this.climbableFace(n, w.solid);
      const headOn = k.wishMag > 0.1 && toward / k.wishMag >= HEAD_ON_COS;
      // a jump pressed on the very tick before impact: keep the mandatory air tick (no climb yet) but do not let a wall
      // run consume the airtime — the next contact climbs
      if (climbable && headOn && this.jumpAir && this.takeoffTick) return;
      if (climbable && this.climbAllowed() && headOn) return this.enterClimb(n, w.solid);
      // WALL RUN UP AFTER A JUMP (plan §9.3): head-on into a PLAIN wall while rising or just past the apex → straight up
      // jumpRunUpHeight more, once per airtime; a head-on airborne contact never runs up otherwise
      const plain = !w.solid.climbable && w.solid.shape !== 'cylinder';
      const stickable = this.stickable(w.solid, n) && faceH >= MOVE.wallMinHeight;
      if (plain && headOn && stickable && !this.recentlyKicked(w.solid, n)) {
        const window = this.vel.y > 0 || (this.sinceApex >= 0 && this.sinceApex <= LOCAL.jumpRunUpApexWindow + EPS);
        if (this.runUpEligible && this.jumpAir && !this.jumpRunUpUsed && window && this.canRunOn(w.solid, n)) {
          this.startJumpRunUp(n, w.solid, vin);
          return this.kickIfBuffered(k); // (the kick buffer covers a run-up entry too)
        }
      }
      // STICK (wall kicks, plan §10.4): any other airborne contact with a wide wall (plain, or climbable off its normal)
      // at ≥ kickMinSpeed — less right after a kick — sticks: glancing → the along-run, steeper → a CLING
      if (stickable && !this.recentlyKicked(w.solid, n)) {
        const recent = this.kicks > 0 && this.sinceWallKick <= LOCAL.kickRestickWindow + EPS;
        if (speed >= (recent ? LOCAL.kickRestickSpeed : LOCAL.kickMinSpeed) && (into > 0.5 || recent)) {
          const tan = Math.sqrt(Math.max(0, speed * speed - into * into));
          const angle = Math.atan2(Math.max(0, into), tan) / DEG;
          // (a kick that reaches a facing wall sticks again the same way: glancing at speed → an along-run, else a cling)
          if (angle <= MOVE.wallRunAlongMaxAngleDeg && speed >= MOVE.wallRunMinSpeed && this.canRunOn(w.solid, n)) {
            this.startWallRun(n, w.solid, vin, 'along');
            return this.kickIfBuffered(k);
          }
          this.startCling(n, w.solid);
          return this.kickIfBuffered(k);
        }
      }
      // (a strand is taken head-on only: a glancing jump along the wall passes it)
      if (climbable && this.climbAllowed() && !this.isStrand(w.solid, n)) return this.enterClimb(n, w.solid);
      // a fall too short to climb yet: keep falling against the face (a climb then attaches from 'air', never from a
      // wall slide); after a wall run the climbable face is just a wall to slide down
      if (climbable && !this.runAir) continue;
      // (holding toward the wall is about the stick's DIRECTION: a walk-in on a diagonal slides too)
      if (this.vel.y < 0 && towardDir >= LOCAL.towardDot) return this.enterWallSlide(n, w.solid);
    }
    if (this.tryRunLine(k, false) || this.tryRunSide(k, false)) return;
    if (k.stick.y > 0.5 && this.climbAllowed() && this.inClimbZone()) this.enterClimbZone();
  }

  /**
   * Start a wall run. `kind`: 'ground' = from the ground (along or up by the approach angle), 'along' = an airborne
   * glancing contact (never upward), 'up' = the post-jump run up (startJumpRunUp: eligibility + once per airtime).
   * Every airborne vertical run goes through 'up' (review B2.3).
   */
  private startWallRun(n: Vec3, solid: Solid, vin: Vec3, kind: 'ground' | 'along' | 'up' = 'ground'): void {
    this.heldUpT = 0; // (LIP-SLIDE: attaching to a wall starts the held-up timer afresh)
    if (this.onTopExit()) return; // (NOTREE: no wall state starts off an un-standable top)
    const speed = lenXZ(vin);
    const into = Math.max(0, -dotXZ(vin, n));
    const tan = { x: vin.x + n.x * into, y: 0, z: vin.z + n.z * into };
    const angle = Math.atan2(into, lenXZ(tan)) / DEG;
    this.markWall(solid, n, 'run');
    this.runUpEligible = false;
    this.runFromGround = !this.jumpAir; // from the ground, a slide, or a walk off an edge — anything but a jumped airtime
    this.runAir = true;
    this.jumpAir = false;
    this.attachN = { ...n };
    this.attachSolid = solid;
    // (wall runs and kicks never restore the double jump or the air dash: plan §10.4)
    this.jumpCutArmed = false;
    this.lastJump = null;
    this.canCoyote = false;
    this.grounded = false;
    this.runUp = kind === 'up' || (kind === 'ground' && angle > MOVE.wallRunAlongMaxAngleDeg);
    this.runUpT = MOVE.wallRunUpTime;
    this.runUpV0 = MOVE.wallRunUpSpeed;
    if (this.runUp) {
      // a run up a wall (from the ground or after a jump) counts as that wall's first kick for height (plan §10.4)
      this.kickLog.push(faceOf(solid, n));
      this.jumpRunUpUsed = true; // (one vertical run per airtime, from the ground or after a jump)
      this.yaw = yawOf({ x: -n.x, y: 0, z: -n.z });
      this.vel.x = this.vel.z = 0;
      this.vel.y = MOVE.wallRunUpSpeed;
    } else {
      this.runDir = unitXZ(tan);
      this.runSpeed = clamp(Math.max(speed, MOVE.wallRunSpeed), 0, Math.max(MOVE.sprintSpeed, MOVE.wallRunSpeed));
      if (this.kicks > 0) this.runSpeed = Math.min(this.runSpeed, MOVE.sprintSpeed + LOCAL.kickRunCapOver); // (no kick loops)
      this.vel.y = MOVE.wallRunLift; // (exactly: an along-run never carries a jump's rise up the wall)
      // the tangent velocity is the clamped run speed from the FIRST tick (a jump on that tick cannot carry more)
      this.vel.x = this.runDir.x * this.runSpeed;
      this.vel.z = this.runDir.z * this.runSpeed;
      this.yaw = yawOf(this.runDir);
    }
    this.lockT = 0;
    this.setMode('wallRun');
    this.emitWallContact(n);
  }

  /** A wall the stick rule applies to: a solid face at least wallRunMinWidth wide — never a trunk, a post or a strand. */
  private stickable(s: Solid, n: Vec3): boolean {
    if (s.tag === 'trunk' || isWard(s) || isSlideTop(s) || s.shape === 'cylinder' || this.isStrand(s, n)) return false;
    const width = Math.abs(n.x) > Math.abs(n.z) ? s.box.max.z - s.box.min.z : s.box.max.x - s.box.min.x;
    return width >= MOVE.wallRunMinWidth;
  }

  /** The face just kicked off (pushing into it after the kick must not re-stick). */
  private recentlyKicked(s: Solid, n: Vec3): boolean {
    const r = this.noRestick;
    return !!r && sameFace(r, faceOf(s, n));
  }

  /** CLING: stuck to the wall, sliding down ≤ clingSlide for clingTime, then an ordinary wall slide (mode wallSlide). */
  private startCling(n: Vec3, solid: Solid): void {
    this.heldUpT = 0; // (LIP-SLIDE: attaching to a wall starts the held-up timer afresh)
    if (this.onTopExit()) return; // (NOTREE: no wall state starts off an un-standable top)
    this.enterWallSlide(n, solid);
    this.runUpEligible = false;
    this.lockT = 0;
    this.clingT = LOCAL.clingTime;
    this.stickT = 0; // (the cling's own hold, then the wall stick only while holding toward the wall)
    if (this.vel.y < -LOCAL.clingSlide) this.vel.y = -LOCAL.clingSlide;
  }

  /** Space pressed up to kickBuffer s before the contact that just stuck: kick on it now. */
  private kickIfBuffered(k: Ctl): void {
    if (!this.jumpPending || !k.d.allowJump || this.sincePress > LOCAL.kickBuffer + EPS) return;
    if (!this.kickReady() || !k.d.allowParkour) return;
    this.kick(this.attachN, this.attachSolid, k);
    this.airMove(k);
  }

  /**
   * Space on a wall (wall run or wall slide / cling): a KICK if one is available off this face (a wide face, under
   * maxKicks, rearmed), else the double jump if it is unspent (pushing off a little) — exactly what the cue advertises.
   */
  private wallSpace(n: Vec3, k: Ctl): boolean {
    // Favor climbing a valid ledge above over kicking backwards off a wall (user, 25 Dec):
    // during a vertical `runUp`, `kickedSame` is already true so a normal `kick()` adds 0 height and only throws him
    // backwards; if he is pushing into the wall (or neutral) and a valid ledge lies above, boost straight UP instead.
    if (k.d.allowParkour && this.mode === 'wallRun' && this.runUp) {
      const plan = this.wallUpPlan(n, this.attachSolid, k.wish, k.wishMag);
      if (plan) {
        if (plan.kind === 'dj') {
          this.leaveWall(n);
          this.airJumpAvailable = false;
          this.vel.x = -n.x * 1.2;
          this.vel.z = -n.z * 1.2;
          this.jump(Math.min(MOVE.doubleJumpSpeed, Math.sqrt(2 * MOVE.gravity * plan.rise)), 'double', true);
        } else {
          this.jumpPending = false; // let the ongoing wallRunUp finish carrying him up into the ledge
        }
        return true;
      }
    }
    // (off a run line or runSide wall he kicks as off any wall, though its pieces shed him)
    if (k.d.allowParkour && this.attachSolid && (this.activeRunLine !== null || this.stickable(this.attachSolid, n) || hasRunSide(this.attachSolid, n)) && this.kickReady()) {
      this.kick(n, this.attachSolid, k);
      return true;
    }
    if (this.airJumpAvailable) {
      this.leaveWall(n);
      this.airJumpAvailable = false;
      this.vel.x = n.x * 2;
      this.vel.z = n.z * 2;
      this.jump(MOVE.doubleJumpSpeed, 'double', true);
      return true;
    }
    return false;
  }

  /** A kick is available: under maxKicks this airtime and kickRearm s past the last one. */
  private kickReady(): boolean {
    return this.kicks < LOCAL.maxKicks && this.sinceWallKick >= LOCAL.kickRearm - EPS;
  }

  /** Is this wall the same as one already kicked off this airtime (no height from it)? */
  private kickedSame(solid: Solid | null, n: Vec3): boolean {
    // only the LAST face kicked off (or run up) counts: another face in between makes this one fresh again
    const last = this.kickLog.at(-1);
    if (!last) return false;
    return solid ? sameFace(last, faceOf(solid, n)) : true;
  }


  /**
   * KICK off a wall (cling, along-run, run-up, wall slide, or within kickCoyote of leaving one): a fixed push away along
   * the normal and up (no aiming) keeping kickKeepAlong of the along-wall speed; the stick only biases it ± kickBiasDeg
   * along the wall. The first kick off a wall this airtime gains full height; the same wall again only pushes away.
   * Kicks never restore the double jump or the air dash; at most maxKicks per airtime.
   */
  /** True if the player's steering favors climbing a reachable ledge above rather than kicking off the wall (user, 25 Dec).
   *  Single source of truth shared by `wallSpace()`, `kick()`, and `wouldWallUp()` (HUD affordance). */
  private wantsWallUp(n: Vec3, wish: Vec3, wishMag: number): boolean {
    // Already chaining wall-to-wall kicks in this airtime -> keep kicking across!
    if (this.kicks >= 1) return false;
    const away = wishMag > 0.1 ? dotXZ(wish, n) / wishMag : 0;
    if (away > 0.25) return false; // clearly holding away from the wall -> wall kick
    // Along-wall run: only favor up if deliberately turning INTO the wall (> ~50° toward it), not while running along it
    if (this.mode === 'wallRun' && !this.runUp) return away < -0.65;
    // Neutral input inside a narrow chimney/alley (opposite wall within 5 m behind him): keep Space-only wall-jumping across
    if (wishMag <= 0.1) {
      const ph = this.ctx.physics;
      const ox = this.pos.x + n.x * (BODY_R + 0.05), oy = this.pos.y + STAND_HEIGHT * 0.5, oz = this.pos.z + n.z * (BODY_R + 0.05);
      const hit = ph.raycast({ x: ox, y: oy, z: oz }, { x: ox + n.x * 5, y: oy, z: oz + n.z * 5 });
      if (hit) return false;
    }
    return true;
  }

  /** Single source of truth for BOTH steering and rise math when Space is pressed on a wall (shared by `wallSpace()`,
   *  `kick()`, and `wouldWallUp()` / HUD affordances so the hint and the move can never disagree). */
  private wallUpPlan(n: Vec3, solid: Solid | null, wish: Vec3, wishMag: number): { kind: 'hop' | 'dj' | 'keepRun'; rise: number } | null {
    if (!this.wantsWallUp(n, wish, wishMag)) return null;
    const capLeft = Math.max(0, this.kickBaseY + LOCAL.liftCap - this.pos.y);
    const djApex = (MOVE.doubleJumpSpeed * MOVE.doubleJumpSpeed) / (2 * MOVE.gravity);
    const canDj = this.airJumpAvailable && this.kickLog.length <= 1;
    if (this.mode === 'wallRun' && this.runUp) {
      if (this.kickLog.length > 1) return null;
      const remRise = canDj ? Math.min(djApex, capLeft) : Math.max(0.5, Math.min(2.2, capLeft));
      if (remRise > 0.05 && this.ledgeAbove(n, remRise)) return { kind: canDj ? 'dj' : 'keepRun', rise: remRise };
      return null;
    }
    const rise = this.kickedSame(solid, n) ? 0 : Math.min(LOCAL.kickApex, capLeft);
    if (rise > 0.05 && this.ledgeAbove(n, rise)) return { kind: 'hop', rise };
    const djRise = canDj ? Math.min(djApex, capLeft) : 0;
    if (djRise > rise && djRise > 0.05 && this.ledgeAbove(n, djRise)) return { kind: 'dj', rise: djRise };
    return null;
  }

  /** True if pressing Space right now on this wall would climb up onto a valid ledge above rather than kick away. */
  private wouldWallUp(input: InputState): boolean {
    const wish = moveDirWorld(input);
    return this.wallUpPlan(this.attachN, this.attachSolid, wish, lenXZ(wish)) !== null;
  }

  /** True if a valid, reachable, unblocked ledge lies directly above on this wall within `rise` (same rules as ledgeAhead). */
  private ledgeAbove(n: Vec3, rise: number): boolean {
    const L = this.ledgeAhead(n, rise + MOVE.ledgeReachUp, 0);
    if (!L || L.top <= this.pos.y + STAND_HEIGHT - 0.1) return false;
    const topY = Math.max(this.pos.y + 0.1, L.top - STAND_HEIGHT + 0.05);
    const ox = this.pos.x + n.x * 0.04, oz = this.pos.z + n.z * 0.04;
    return this.pathFree([{ x: ox, y: this.pos.y, z: oz }, { x: ox, y: topY, z: oz }], STAND_HEIGHT);
  }

  private kick(n: Vec3, solid: Solid | null, k: Ctl): void {
    // first kick off this wall: up to kickApex of rise, never above kickBaseY + liftCap; the same wall: none
    const rise = this.kickedSame(solid, n) ? 0 : Math.min(LOCAL.kickApex, this.kickBaseY + LOCAL.liftCap - this.pos.y);
    const height = rise > 0.05;
    let hopUp = false;
    const plan = this.wallUpPlan(n, solid, k.wish, k.wishMag);
    if (plan?.kind === 'hop') {
      hopUp = true;
    } else if (plan?.kind === 'dj') {
      // Player double-tapped Space early against a wall with a reachable ledge above: spend the unspent double jump
      // straight UP along the wall (clamped to liftCap) instead of throwing him backwards off it.
      this.leaveWall(n);
      this.airJumpAvailable = false;
      this.vel.x = -n.x * 1.2;
      this.vel.z = -n.z * 1.2;
      const upV = Math.min(MOVE.doubleJumpSpeed, Math.sqrt(2 * MOVE.gravity * plan.rise));
      this.jump(upV, 'double', true);
      return;
    }
    if (hopUp) {
      // Upward hop along the wall toward the reachable ledge above (same kick budget as kick(), zero extra reach;
      // shares the single tail below so arrivalScan's mode-write count stays 1).
      this.vel.x = -n.x * 1.2;
      this.vel.z = -n.z * 1.2;
      this.vel.y = Math.max(this.vel.y, LOCAL.kickUp * Math.sqrt(rise / LOCAL.kickApex));
      this.lockT = 0;
      this.yaw = yawOf({ x: -n.x, y: 0, z: -n.z });
    } else {
      const tx = -n.z;
      const tz = n.x;
      const along = (this.vel.x * tx + this.vel.z * tz) * LOCAL.kickKeepAlong;
      const bias = k.wishMag > 0.1 ? clamp((k.wish.x * tx + k.wish.z * tz) / k.wishMag, -1, 1) * Math.tan(LOCAL.kickBiasDeg * DEG) * LOCAL.kickAway : 0;
      const t = clamp(along + bias, -MOVE.sprintSpeed, MOVE.sprintSpeed); // (the kept tangent never exceeds sprint)
      this.vel.x = n.x * LOCAL.kickAway + tx * t;
      this.vel.z = n.z * LOCAL.kickAway + tz * t;
      // (no height = nothing ADDED: the current vertical speed is kept, never raised)
      this.vel.y = height ? Math.max(this.vel.y, LOCAL.kickUp * Math.sqrt(rise / LOCAL.kickApex)) : this.vel.y;
      // pushing INTO the kicked wall never cancels the kick: that part of the stick is ignored for the kick's flight
      // (until the next wall or the ground); it withholds air control only — it never adds speed
      this.lockT = LOCAL.kickFlight;
      this.lockN = { ...n };
      const into = -dotXZ(k.wish, n);
      if (into > 0) {
        k.wish = { x: k.wish.x + n.x * into, y: 0, z: k.wish.z + n.z * into };
        k.wishMag = lenXZ(k.wish);
      }
      this.yaw = yawOf(this.vel);
    }
    this.kicks++;
    if (solid) this.kickLog.push(faceOf(solid, n));
    this.noRestick = solid ? { ...faceOf(solid, n), t: LOCAL.kickNoRestick } : null;
    this.sinceWallKick = 0;
    this.runUpEligible = false;
    this.clingT = 0;
    this.lastWallSolid = solid;
    this.lastWallN = { ...n };
    this.wallCoyoteT = Infinity;
    this.jumpPending = false;
    this.canCoyote = false;
    this.jumpCutArmed = false; // (a fixed kick: releasing Space does not cut it)
    this.leapT = 0;
    this.climbZone = false;
    this.grounded = false;
    this.flow();
    this.setMode('air');
    this.emitJump('wall');
  }

  /** A wide wall within kickBuffer of travel ahead (Space now is held for a kick on contact, not a double jump). */
  private wallImminent(): boolean {
    const sp = this.speedXZ();
    if (sp < LOCAL.kickRestickSpeed) return false;
    const b = this.bounds();
    const look = LOCAL.kickBuffer + 3 * FIXED_DT; // (a little beyond the buffer: the press must not fall short of it)
    const dx = this.vel.x * look;
    const dz = this.vel.z * look;
    const box: Box3 = {
      min: { x: Math.min(b.min.x, b.min.x + dx), y: b.min.y + 0.3, z: Math.min(b.min.z, b.min.z + dz) },
      max: { x: Math.max(b.max.x, b.max.x + dx), y: b.max.y - 0.1, z: Math.max(b.max.z, b.max.z + dz) },
    };
    return this.ctx.physics.querySolids(box).some((o) => {
      const nx = Math.abs(dx) > Math.abs(dz) ? -Math.sign(dx) : 0;
      const nz = nx === 0 ? -Math.sign(dz) : 0;
      return this.stickable(o, { x: nx, y: 0, z: nz }) && !o.climbable;
    });
  }

  /** The post-jump run up a plain wall: straight up jumpRunUpHeight over jumpRunUpTime (vy = v0·(1 − f²)). */
  private startJumpRunUp(n: Vec3, solid: Solid, vin: Vec3): void {
    this.startWallRun(n, solid, vin, 'up');
    this.jumpRunUpUsed = true;
    this.runUp = true;
    this.runUpT = LOCAL.jumpRunUpTime;
    this.runUpV0 = (1.5 * LOCAL.jumpRunUpHeight) / LOCAL.jumpRunUpTime;
    this.yaw = yawOf({ x: -n.x, y: 0, z: -n.z });
    this.vel.x = this.vel.z = 0;
    this.vel.y = this.runUpV0;
  }

  /** Speed mantle: pull over the ledge in speedMantleTime and leave along the entry direction at ≥ run speed. */
  private trySpeedMantle(L: Ledge, k: Ctl, vin: Vec3): boolean {
    const entry = lenXZ(vin);
    if (!this.tryMantle(L, k)) return false;
    if (this.mode !== 'mantle' || this.mantlePath.length < 2) return true; // (M-CRASH: done / aborted on its first step)
    this.mantleDur = LOCAL.speedMantleTime;
    if (this.mantleExit.x === 0 && this.mantleExit.z === 0) return true; // (a perch: arrive standing)
    const fwd = { x: -L.normal.x, y: 0, z: -L.normal.z };
    const v = entry > 1e-6 ? { x: vin.x / entry, y: 0, z: vin.z / entry } : fwd;
    const dir = dotXZ(v, fwd) > 0.3 ? v : fwd;
    const exit = Math.min(entry, SPEED_CAP); // the measured entry speed (no floor), under the global cap (review)
    this.mantleExit = { x: dir.x * exit, y: 0, z: dir.z * exit };
    this.yaw = yawOf(dir);
    return true;
  }

  private enterWallSlide(n: Vec3, solid: Solid | null): void {
    this.heldUpT = 0; // (LIP-SLIDE: attaching to a wall starts the held-up timer afresh)
    if (this.onTopExit()) return; // (NOTREE: no wall state starts off an un-standable top)
    this.attachN = { ...n };
    this.attachSolid = solid;
    this.stickT = MOVE.wallStick;
    this.jumpCutArmed = false;
    this.yaw = yawOf({ x: -n.x, y: 0, z: -n.z });
    if (this.vel.y < -MOVE.wallSlideSpeed) this.vel.y = -MOVE.wallSlideSpeed;
    this.setMode('wallSlide');
    this.emitWallContact(n);
  }

  private enterClimb(n: Vec3, solid: Solid | null): void {
    this.heldUpT = 0; // (LIP-SLIDE: attaching to a wall starts the held-up timer afresh)
    if (this.onTopExit()) return; // (NOTREE: no wall state starts off an un-standable top)
    if (solid && solid.shape !== 'cylinder') this.centreOnNarrow(n, solid);
    this.attachN = { ...n };
    if (solid?.shape === 'cylinder') this.snugToCylinder(solid); // round trunk: face its axis, radial normal
    this.attachSolid = solid;
    this.climbZone = false;
    this.leapT = 0;
    this.vel.x = this.vel.y = this.vel.z = 0;
    this.grounded = false;
    this.tryStand();
    this.freshReset();
    this.airJumpAvailable = true;
    this.airDashAvailable = true; // a climb restores both (water ruling)
    this.airPhaseLeft = PHASE_V51.airSteps; // (v5.1: the air steps come back with the air dash)
    this.jumpCutArmed = false;
    this.lastJump = null;
    this.yaw = yawOf({ x: -n.x, y: 0, z: -n.z });
    this.setMode('climb');
    this.emitWallContact(n);
  }

  /**
   * Round trunk (Solid.shape 'cylinder'): put the body at the closest free distance from the axis along the current
   * bearing and take the radial normal there (A / D then orbit the trunk: the bearing changes, the normal follows).
   */
  private snugToCylinder(s: Solid): void {
    const cx = (s.box.min.x + s.box.max.x) / 2;
    const cz = (s.box.min.z + s.box.max.z) / 2;
    const rc = Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z) / 2;
    let dx = this.pos.x - cx;
    let dz = this.pos.z - cz;
    let d = Math.hypot(dx, dz);
    if (d < 1e-6) {
      dx = this.attachN.x;
      dz = this.attachN.z;
      d = Math.hypot(dx, dz) || 1;
    }
    const nx = dx / d;
    const nz = dz / d;
    const ph = this.ctx.physics;
    const at = (r: number): Vec3 => ({ x: cx + nx * r, y: this.pos.y, z: cz + nz * r });
    let lo = rc;
    let hi = Math.max(d, rc + BODY_R * Math.SQRT2 + 0.05);
    if (!ph.isFree(this.bounds(this.height, at(hi)))) {
      this.attachN = { x: nx, y: 0, z: nz };
      return;
    }
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) / 2;
      if (ph.isFree(this.bounds(this.height, at(mid)))) hi = mid;
      else lo = mid;
    }
    const p = at(hi);
    this.pos.x = p.x;
    this.pos.z = p.z;
    this.attachN = { x: nx, y: 0, z: nz };
    this.yaw = yawOf({ x: -nx, y: 0, z: -nz });
  }

  /**
   * A vine strand: a `material: 'vine'` climbable face narrower ALONG THE FACE than the body (a single flush column —
   * the world's strands are thin layers, so the width is measured along the face of normal `n`, not the thin depth).
   */
  private isStrand(s: Solid | null, n: Vec3 = this.attachN): boolean {
    if (!s?.climbable || s.material !== 'vine' || s.shape === 'cylinder') return false;
    const f = faceOf(s, n);
    return f.hi - f.lo < 2 * BODY_R + 0.1;
  }

  /**
   * NOTREE / WARD — THE TOP-EXIT PREDICATE: true from the moment he is on an un-standable top (a trunk or ward) until he
   * is clear of it (his footprint no longer over ANY such top) or grounded on real ground. While it holds, NO
   * wall-attached state can START — wall run, cling, wall slide, climb, climb zone, ledge hang, mantle — whatever the
   * input: every such entry checks it (startWallRun, startCling, enterWallSlide, enterClimb, enterClimbZone, tryHang,
   * tryMantle; a new wall state must check it too). The top exit owns his horizontal motion for those ticks.
   */
  private onTopExit(): boolean {
    return this.topExitActive;
  }

  /** NOTREE: is his (square) footprint over a trunk / ward top whose surface is within 0.5 m under his feet? Exact: a
   *  round trunk by the square-to-circle distance, a box by overlap. */
  private overAnyTop(): boolean {
    const R = BODY_R;
    const p = this.pos;
    const fp: Box3 = { min: { x: p.x - R, y: p.y - 0.5, z: p.z - R }, max: { x: p.x + R, y: p.y + 0.05, z: p.z + R } };
    for (const s of this.ctx.physics.querySolids(fp)) {
      if (!noParkour(s)) continue;
      const b = s.box;
      if (b.max.y < p.y - 0.5 || b.max.y > p.y + 0.05) continue;
      if (b.max.x <= p.x - R || b.min.x >= p.x + R || b.max.z <= p.z - R || b.min.z >= p.z + R) continue;
      if (s.shape !== 'cylinder') return true;
      const cx = (b.min.x + b.max.x) / 2;
      const cz = (b.min.z + b.max.z) / 2;
      const rad = Math.min(b.max.x - b.min.x, b.max.z - b.min.z) / 2;
      const dx = Math.max(Math.abs(p.x - cx) - R, 0);
      const dz = Math.max(Math.abs(p.z - cz) - R, 0);
      if (Math.hypot(dx, dz) < rad) return true;
    }
    return false;
  }

  /**
   * NOTREE: the direction to shed a body off a trunk top. A direction is CLEAR when the WHOLE PATH is free — the box his
   * standing footprint sweeps from each sample to the next, samples ≤ 0.1 m apart (a wall thinner than the step cannot
   * hide between two of them; the same construction as shared kinematics' exitBadness) — out to 1 m (footing or free fall
   * beyond both do), and that end pose is not over another top. Tried in order: his own horizontal
   * motion, outward from the top's centre, the 8 bearings from outward; failing all, toward the nearest free pose not on
   * a top (rings 0.5–2 m). Re-probed every step, judged from his own position (a pair of tops never flips it).
   */
  private topExit(top: Solid): { x: number; z: number } {
    const ph = this.ctx.physics;
    const y = this.pos.y;
    const onTop = (x: number, z: number) => {
      const r = BODY_R * 0.9;
      for (const [dx, dz] of [[0, 0], [-r, -r], [r, -r], [-r, r], [r, r]]) {
        const g = ph.groundHeight(x + dx, z + dz, y + 0.05);
        if (noParkour(g.solid) && g.y >= y - 0.3) return true;
      }
      return false;
    };
    const y0 = Math.max(y, top.box.max.y) + 0.01; // (the swept box clears the top he stands on)
    const rs = BODY_R - 0.01;
    const sweep: Box3 = { min: { x: 0, y: y0, z: 0 }, max: { x: 0, y: y0 + STAND_HEIGHT, z: 0 } };
    const pathFree = (x: number, z: number) => {
      const L = Math.hypot(x - this.pos.x, z - this.pos.z);
      const n = Math.max(1, Math.ceil(L / LOCAL.topExitStep));
      let px = this.pos.x;
      let pz = this.pos.z;
      for (let i = 1; i <= n; i++) {
        const qx = this.pos.x + ((x - this.pos.x) * i) / n;
        const qz = this.pos.z + ((z - this.pos.z) * i) / n;
        sweep.min.x = Math.min(px, qx) - rs;
        sweep.max.x = Math.max(px, qx) + rs;
        sweep.min.z = Math.min(pz, qz) - rs;
        sweep.max.z = Math.max(pz, qz) + rs;
        if (!ph.isFree(sweep)) return false;
        px = qx;
        pz = qz;
      }
      return true;
    };
    const fits = (x: number, z: number) => pathFree(x, z) && !onTop(x, z);
    const clear = (dx: number, dz: number) => fits(this.pos.x + dx, this.pos.z + dz);
    const keep0 = this.topExitDir;
    const pick0 = (d: { x: number; z: number }, L = 1) => {
      if (!keep0 || keep0.x * d.x + keep0.z * d.z < 0.999) this.topExitAt = this.time;
      this.topExitDir = d;
      this.topExitL = L;
      return d;
    };
    // SLIDE-TOP (contract #470): the exit order is — a clear exit WITH footing (ground ≤ UNSTANDABLE_EXIT_MAX_DROP below,
    // not another cap, no kill volume or deep water), else a clear exit (he falls), else, every exit blocked, his
    // validated safe return (the player's, after slideTopBlockHold s). Trunk and ward tops keep their order exactly.
    if (isSlideTop(top)) {
      const footing = (x: number, z: number) => {
        const g = ph.groundHeight(x, z, y + 0.05);
        if (!Number.isFinite(g.y) || noParkour(g.solid) || y - g.y > UNSTANDABLE_EXIT_MAX_DROP) return false;
        // (ground to stand on, not a cliff face: the footprint's corners within a walkable rise of each other)
        let lo = g.y, hi = g.y;
        for (const [dx, dz] of [[-BODY_R, -BODY_R], [BODY_R, -BODY_R], [-BODY_R, BODY_R], [BODY_R, BODY_R]]) {
          const h = ph.groundHeight(x + dx, z + dz, y + 0.05).y;
          lo = Math.min(lo, h);
          hi = Math.max(hi, h);
        }
        if (hi - lo > 2 * BODY_R * Math.tan(MAX_WALK_SLOPE_DEG * DEG)) return false;
        const body = this.bounds(STAND_HEIGHT, { x, y: g.y + 0.02, z });
        return !ph.inZone(body, 'killVolume') && !ph.inZone(body, 'deepWater');
      };
      const b = top.box;
      let ox = this.pos.x - (b.min.x + b.max.x) / 2, oz = this.pos.z - (b.min.z + b.max.z) / 2;
      const f = forwardFromYaw(this.yaw);
      let od = Math.hypot(ox, oz);
      if (od < 1e-3) [ox, oz, od] = [f.x, f.z, 1];
      const base = Math.atan2(ox / od, oz / od);
      const sp = Math.hypot(this.vel.x, this.vel.z);
      const cands: { x: number; z: number; L: number }[] = [];
      if (sp > 0.5) cands.push({ x: this.vel.x / sp, z: this.vel.z / sp, L: 1 });
      for (const k of [0, 1, -1, 2, -2, 3, -3, 4]) cands.push({ x: Math.sin(base + (k * Math.PI) / 4), z: Math.cos(base + (k * Math.PI) / 4), L: 1 });
      for (let ring = 0.5; ring <= 2 + 1e-9; ring += 0.25) for (let k = 0; k < 16; k++) cands.push({ x: Math.sin(base + (k * Math.PI) / 8), z: Math.cos(base + (k * Math.PI) / 8), L: ring });
      // (the committed bearing is kept while its way stays clear and, if it had footing, still has it)
      if (keep0 && this.time - this.topExitAt < LOCAL.topExitCommit && fits(this.pos.x + keep0.x * this.topExitL, this.pos.z + keep0.z * this.topExitL)) {
        this.slideTopBlockedT = 0;
        return keep0;
      }
      let fallback: { x: number; z: number; L: number } | null = null;
      for (const c of cands) {
        const x = this.pos.x + c.x * c.L, z = this.pos.z + c.z * c.L;
        if (!fits(x, z)) continue;
        if (footing(x, z)) { this.slideTopBlockedT = 0; return pick0({ x: c.x, z: c.z }, c.L); }
        fallback ??= c;
      }
      if (fallback) { this.slideTopBlockedT = 0; return pick0({ x: fallback.x, z: fallback.z }, fallback.L); }
      this.slideTopBlockedT += this.ctx.dt;
      return { x: ox / od, z: oz / od };
    }
    // (a bearing chosen within topExitCommit s is kept while its swept path stays clear — a body between symmetric
    //  obstacles does not flip each tick)
    const keep = keep0;
    if (keep && this.time - this.topExitAt < LOCAL.topExitCommit && pathFree(this.pos.x + keep.x * this.topExitL, this.pos.z + keep.z * this.topExitL))
      return keep;
    const pick = pick0;
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (sp > 0.5 && clear(this.vel.x / sp, this.vel.z / sp)) return pick({ x: this.vel.x / sp, z: this.vel.z / sp });
    const b = top.box;
    let ox = this.pos.x - (b.min.x + b.max.x) / 2;
    let oz = this.pos.z - (b.min.z + b.max.z) / 2;
    // (a long slab — a ward — sheds him across its SHORT axis, never along it; exactly centred, his facing's short-axis
    //  side, else +)
    const ex = b.max.x - b.min.x;
    const ez = b.max.z - b.min.z;
    const f = forwardFromYaw(this.yaw);
    if (ex > 2 * ez) {
      ox = 0;
      if (Math.abs(oz) < 1e-3) oz = f.z < 0 ? -1 : 1;
    } else if (ez > 2 * ex) {
      oz = 0;
      if (Math.abs(ox) < 1e-3) ox = f.x < 0 ? -1 : 1;
    }
    let od = Math.hypot(ox, oz);
    if (od < 1e-3) {
      ox = f.x;
      oz = f.z;
      od = 1;
    }
    ox /= od;
    oz /= od;
    const base = Math.atan2(ox, oz);
    for (const k of [0, 1, -1, 2, -2, 3, -3, 4]) {
      const a = base + (k * Math.PI) / 4;
      if (clear(Math.sin(a), Math.cos(a))) return pick({ x: Math.sin(a), z: Math.cos(a) });
    }
    for (let ring = 0.5; ring <= 2 + 1e-9; ring += 0.25)
      for (let k = 0; k < 16; k++) {
        const a = base + (k * Math.PI) / 8;
        if (fits(this.pos.x + Math.sin(a) * ring, this.pos.z + Math.cos(a) * ring)) return pick({ x: Math.sin(a), z: Math.cos(a) }, ring);
      }
    return pick({ x: ox, z: oz });
  }

  /** A THIN round stem (bamboo canes, posts): a cylinder of radius ≤ thinStemRadius that is not climbable — and ANY
   *  tree trunk (NOTREE, user: "trees are scenery you collide with at the base"): collision only, it deflects. */
  private thinStem(s: Solid | null): boolean {
    if (isTree(s)) return true;
    if (!s || s.shape !== 'cylinder' || s.climbable) return false;
    return Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z) / 2 <= LOCAL.thinStemRadius + 1e-9;
  }

  /**
   * THIN STEMS DEFLECT (world review, bamboo): a contact with a thin round stem slides the body around it along the
   * tangent on the side of its offset with the pre-contact speed (× stemKeep); only a contact within stemDeadCentre
   * of dead centre stops it. The input heading is untouched (the body steers back to it once past).
   */
  private deflectStems(c: Contacts): void {
    for (const w of c.walls) {
      if (!this.thinStem(w.solid)) continue;
      const s = w.solid!;
      const v = this.vPre;
      const sp = Math.hypot(v.x, v.z);
      if (sp < 0.5) continue;
      const dx = v.x / sp;
      const dz = v.z / sp;
      const cx = (s.box.min.x + s.box.max.x) / 2;
      const cz = (s.box.min.z + s.box.max.z) / 2;
      // signed offset of the stem's axis from the body's line of travel
      const off = (cx - this.pos.x) * dz - (cz - this.pos.z) * dx;
      // tangent of the contact normal, on the side away from the stem; dead centre (± stemDeadCentre): a bump — the body
      // still slips past, on whichever side is free (the offset's side first, else to the right), a little slower
      const n = w.normal;
      const dead = Math.abs(off) <= LOCAL.stemDeadCentre;
      let tx: number;
      let tz: number;
      if (!dead) {
        tx = -n.z;
        tz = n.x;
        if (tx * dx + tz * dz < 0) {
          tx = -tx;
          tz = -tz;
        }
        // a nearly head-on hit would turn the body almost square: slip past at stemMaxTurnDeg instead (smoother)
        if (tx * dx + tz * dz < Math.cos(LOCAL.stemMaxTurnDeg * DEG)) {
          const side = tx * dz - tz * dx > 0 ? 1 : -1; // (right of travel: +)
          const c = Math.cos(LOCAL.stemMaxTurnDeg * DEG);
          const sn = Math.sin(LOCAL.stemMaxTurnDeg * DEG);
          tx = dx * c + dz * side * sn;
          tz = dz * c - dx * side * sn;
        }
      } else {
        // the side: away from the axis when there is any offset (off > 0: the stem lies to the travel's left), else right
        const right = { x: dz, z: -dx };
        const sgn = off > 1e-3 ? 1 : off < -1e-3 ? -1 : 1;
        const pick = (g: number) => {
          const p = { x: this.pos.x + right.x * g * 0.3, y: this.pos.y, z: this.pos.z + right.z * g * 0.3 };
          return this.ctx.physics.isFree(this.bounds(this.height, p));
        };
        const g = pick(sgn) ? sgn : pick(-sgn) ? -sgn : 0;
        if (g === 0) continue; // boxed in: stop
        tx = (dx + right.x * g) / Math.SQRT2;
        tz = (dz + right.z * g) / Math.SQRT2;
      }
      // never compound deflections off a clump past stemMaxHeadingDeg from the INPUT heading: then it is a wall (core's
      // collision stands: the body slides / stops as at any obstacle)
      const h = this.wishDir;
      if (h && tx * h.x + tz * h.z < Math.cos(LOCAL.stemMaxHeadingDeg * DEG)) continue;
      const keep = sp * (dead ? LOCAL.stemDeadKeep : LOCAL.stemKeep);
      this.vel.x = tx * keep;
      this.vel.z = tz * keep;
      // keep steering around it for a moment (the input steering would otherwise turn the body back into the stem)
      this.stemN = { x: n.x, y: 0, z: n.z };
      this.stemTan = { x: tx, y: 0, z: tz };
      this.stemC = { x: cx, y: 0, z: cz };
      this.stemR = BODY_R + (s.box.max.x - s.box.min.x) / 2;
      this.stemT = LOCAL.stemHold;
      // and the vPre the parkour checks read is the deflected motion, not a hit
      this.vPre = { x: this.vel.x, y: this.vPre.y, z: this.vel.z };
    }
  }

  /** A climbable solid right in front of the body's centre line (± 0.1 m along the face). */
  private climbableAtCentre(n: Vec3): boolean {
    // (NOTREE: a tree trunk is never climbed — see climbableFace)
    const cx = this.pos.x - n.x * (BODY_R + 0.05);
    const cz = this.pos.z - n.z * (BODY_R + 0.05);
    const probe: Box3 = { min: { x: cx - 0.1, y: this.pos.y + 0.3, z: cz - 0.1 }, max: { x: cx + 0.1, y: this.pos.y + this.height - 0.2, z: cz + 0.1 } };
    return this.ctx.physics.querySolids(probe).some((o) => o.climbable && !noParkour(o));
  }

  /** A vine strand the body's front overlaps at all (no sideways inset), facing −n. */
  private strandAhead(n: Vec3): Solid | null {
    const b = this.bounds();
    const probe = this.aheadBox(n, 0.08, b.min.y + 0.2, b.max.y - 0.1, false);
    return this.ctx.physics.querySolids(probe).find((o) => this.isStrand(o, n)) ?? null;
  }

  /** On a face narrower than the body (tree trunks), centre the attachment on it laterally — only into a free pose. */
  private centreOnNarrow(n: Vec3, solid: Solid): void {
    const alongX = Math.abs(n.z) > Math.abs(n.x); // the face runs along X when its normal is ±Z
    const lo = alongX ? solid.box.min.x : solid.box.min.z;
    const hi = alongX ? solid.box.max.x : solid.box.max.z;
    if (hi - lo >= 2 * BODY_R + 0.1) return;
    const c = (lo + hi) / 2;
    const to = alongX ? { x: c, y: this.pos.y, z: this.pos.z } : { x: this.pos.x, y: this.pos.y, z: c };
    if (!this.ctx.physics.isFree(this.bounds(this.height, to))) return;
    this.pos.x = to.x;
    this.pos.z = to.z;
  }

  private enterClimbZone(): void {
    this.heldUpT = 0; // (LIP-SLIDE: attaching to a wall starts the held-up timer afresh)
    if (this.onTopExit()) return; // (NOTREE: no wall state starts off an un-standable top)
    this.climbZone = true;
    this.leapT = 0;
    this.vel.x = this.vel.y = this.vel.z = 0;
    this.grounded = false;
    this.freshReset();
    this.airJumpAvailable = true;
    this.airDashAvailable = true;
    this.airPhaseLeft = PHASE_V51.airSteps; // (v5.1: the air steps come back with the air dash)
    this.jumpCutArmed = false;
    this.lastJump = null;
    this.setMode('climb');
  }

  /** Grab a ledge (hang), unless there is no room to hang: then try the mantle straight away. */
  private tryHang(L: Ledge, k: Ctl): boolean {
    if (this.onTopExit()) return false; // (NOTREE: no wall state starts off an un-standable top)
    if (this.noRegrab && this.noRegrab.solid.id === L.solid.id) return false; // (b′: just dropped from its blocked hang; by id: a ledge search may hand back a copy)
    const ph = this.ctx.physics;
    let hang: Vec3 | null = { x: this.pos.x, y: L.top - LOCAL.hangDrop - STAND_HEIGHT, z: this.pos.z };
    if (!ph.isFree(this.bounds(STAND_HEIGHT, hang))) hang = ph.isFree(this.bounds(STAND_HEIGHT)) ? { ...this.pos } : null; // under an overhang: hang where we are
    if (!hang) return this.tryMantle(L, k);
    if (this.inHazard(this.bounds(STAND_HEIGHT, hang))) return false; // (never hang inside a kill volume / hazard zone)
    const wasWall = this.mode === 'wallRun' || this.mode === 'climb' || this.mode === 'wallSlide';
    // a hang on a CLIMBABLE face restores both and makes walls fresh (water ruling e); on a sheer (plain) wall it
    // restores nothing — its mantle onto standable ground does (review B2.5: no refill from any plain-wall contact)
    if (L.solid.climbable) {
      this.freshReset();
      this.airJumpAvailable = true;
      this.airDashAvailable = true;
    this.airPhaseLeft = PHASE_V51.airSteps; // (v5.1: the air steps come back with the air dash)
    }
    this.jumpCutArmed = false;
    this.lastJump = null;
    this.attachN = { ...L.normal };
    this.attachSolid = L.solid;
    this.ledge = L;
    this.yaw = yawOf({ x: -L.normal.x, y: 0, z: -L.normal.z });
    this.pos.y = hang.y;
    this.pos.x = hang.x;
    this.pos.z = hang.z;
    this.height = STAND_HEIGHT;
    this.crouched = false;
    this.stealthRoll = false;
    this.crouchSprinting = false;
    this.stealthRollBuf = 0;
    this.stealthCrouchHold = false;
    this.sneakSuppressed = false;
    this.vel.x = this.vel.y = this.vel.z = 0;
    this.grounded = false;
    if (!wasWall) this.emitWallContact(L.normal);
    this.setMode('ledgeHang');
    return true;
  }

  /** Pick 2 / v4.8 / v4.10: does the body's footprint at feet `q`, grown by `grow`, touch fire that burns the player?
   *  (per hostile patch: patchBurns) */
  private fireBurns(ctx: SimContext, q: Vec3, grow: number, exempt?: ReadonlySet<number>, dryMemo?: Map<string, boolean>): boolean {
    // per hostile patch, against the footprint grown by `grow` — or by 0 for a patch in `exempt` (v4.9: the patches he
    // started in)
    return fireField(ctx.physics).views().some((v) => this.patchBurns(ctx, v, q, exempt?.has(v.id) ? 0 : grow, dryMemo));
  }
  /** v4.11: fire-lattice samples taken (a cost probe for tests); the dry lattice points per footprint position of
   *  the current phaseEnd search. */
  fireGridSamples = 0;
  private fireDryPts = new Map<string, number[]>();
  /**
   * v4.9 / v4.10: does hostile patch `v` burn the footprint at feet `q` grown by `grow`? The field's own rule per point
   * (within the radius, inside the height band, and DRY — water deeper than FIRE.waterDepth puts that point out), and
   * the patch is unsafe if ANY point of the grown footprint inside it is dry. Sampled: the centre, the four corners,
   * the four edge midpoints and the point nearest the patch centre; when every one of those inside the patch is
   * submerged (it might still hide a dry point between them), a 5 cm grid over the grown footprint decides — only a
   * fully submerged overlap is safe.
   */
  private patchBurns(ctx: SimContext, v: FireZoneView, q: Vec3, grow: number, dryMemo?: Map<string, boolean>): boolean {
    if (v.faction === 'player' || q.y < v.pos.y - FIRE.below || q.y > v.pos.y + FIRE.height) return false;
    const r = BODY_R + grow;
    const nx = Math.min(q.x + r, Math.max(q.x - r, v.pos.x));
    const nz = Math.min(q.z + r, Math.max(q.z - r, v.pos.z));
    if (Math.hypot(nx - v.pos.x, nz - v.pos.z) > v.radius) return false; // (no overlap at all)
    // whether a DRY point of the overlap exists depends only on the plan position: shared across the heights tested
    const key = dryMemo ? `p|${q.x},${q.z},${r},${v.id}` : '';
    const known = dryMemo?.get(key);
    if (known !== undefined) return known;
    const inside = (x: number, z: number) => Math.hypot(x - v.pos.x, z - v.pos.z) <= v.radius;
    // (the field's water rule per point; memoised per point for the whole search — every patch and candidate share it)
    const dry = (x: number, z: number) => {
      const wk = dryMemo ? `w|${x},${z}` : '';
      const c = dryMemo?.get(wk);
      if (c !== undefined) return c;
      const w = ctx.physics.waterAt(x, z);
      const d = !(w && w.depth > FIRE.waterDepth);
      dryMemo?.set(wk, d);
      return d;
    };
    let out = false;
    const named: [number, number][] = [[nx, nz], [q.x, q.z]];
    for (const sx of [-1, 0, 1]) for (const sz of [-1, 0, 1]) if (sx || sz) named.push([q.x + sx * r, q.z + sz * r]);
    for (const [x, z] of named)
      if (inside(x, z) && dry(x, z)) {
        out = true;
        break;
      }
    if (!out) {
      // every named point inside the patch is submerged: establish that the whole overlap is — the DRY points of the 5 cm
      // lattice over the grown footprint, anchored to the CANDIDATE footprint with v4.10's exact arithmetic (v4.11.1: a
      // world-aligned lattice sampled other points and changed real decisions), found once per footprint position and
      // shared by every patch and height; the patch burns if any of them lies inside it
      const fk = `f|${q.x},${q.z},${r}`;
      let pts = dryMemo ? this.fireDryPts.get(fk) : undefined;
      if (!pts) {
        pts = [];
        const n = Math.max(2, Math.ceil((2 * r) / FIRE_GRID));
        for (let i = 0; i <= n; i++)
          for (let j = 0; j <= n; j++) {
            const x = q.x - r + (2 * r * i) / n;
            const z = q.z - r + (2 * r * j) / n;
            this.fireGridSamples++;
            if (dry(x, z)) pts.push(x, z);
          }
        if (dryMemo) this.fireDryPts.set(fk, pts);
      }
      for (let k = 0; k < pts.length; k += 2)
        if (inside(pts[k], pts[k + 1])) {
          out = true;
          break;
        }
    }
    dryMemo?.set(key, out);
    return out;
  }
  /** v4.8: the feet height the five-point footprint would settle at below `p` (the highest support under it). */
  private footLandY(ph: SimContext['physics'], p: Vec3): number {
    const fr = BODY_R * 0.9;
    let y = -Infinity;
    for (const [ox, oz] of [[0, 0], [-fr, -fr], [fr, -fr], [-fr, fr], [fr, fr]]) y = Math.max(y, ph.groundHeight(p.x + ox, p.z + oz, p.y + 0.01).y);
    return y + LOCAL.restEps;
  }

  /** Mantle onto a ledge along a validated collision-free path; false (nothing changes) when no path fits. */
  /**
   * A living body (enemy, dummy…) stands where a vault / mantle would land: centres closer than the two radii (review:
   * a vault onto a blade brought centres to 0.44 m). Moving occupants are re-checked before the final pose.
   */
  private occupied(p: Vec3, h: number): boolean {
    for (const a of this.ctx.actors) {
      if (a.id === this.id || !a.alive()) continue;
      const b = a.bounds();
      const r = Math.min(b.max.x - b.min.x, b.max.z - b.min.z) / 2;
      if (b.max.y <= p.y + 0.05 || b.min.y >= p.y + h) continue;
      if (Math.hypot(a.pos.x - p.x, a.pos.z - p.z) < BODY_R + r) return true;
    }
    return false;
  }

  private tryMantle(L: Ledge, k: Ctl, vault = false, exitSpeed: number = MOVE.mantleExitSpeed): boolean {
    if (this.onTopExit()) return false; // (NOTREE: no wall state starts off an un-standable top)
    const path = this.planPath(L.dest, L.top + LOCAL.mantleClearance, L.normal, L.destH);
    if (!path || path.length < 2) return false; // (planPath's samples are checked against hazard zones too: pathFree)
    // an occupied landing (where the move ENDS — beyond the wall for a vault): no vault / mantle, just collide / hang
    if (this.occupied(L.dest, L.destH) || this.occupied(path[path.length - 1], L.destH)) return false;
    this.mantlePath = path;
    this.mantleCum = [0];
    for (let i = 1; i < path.length; i++) this.mantleCum.push(this.mantleCum[i - 1] + dist3(path[i - 1], path[i]));
    this.lastValid = { ...path[0] };
    // (no double-jump refill on ENTRY — review S2: only a supported completion restores it)
    this.jumpCutArmed = false;
    this.lastJump = null;
    this.attachN = { ...L.normal };
    this.attachSolid = L.solid;
    this.mantleH = L.destH;
    this.height = Math.min(this.height, L.destH);
    this.crouched = this.height < STAND_HEIGHT;
    this.vaulting = vault;
    this.mantleDur = vault ? MOVE.vaultTime : MOVE.mantleTime;
    const fwd = { x: -L.normal.x, y: 0, z: -L.normal.z };
    // a perch (a trunk top, a post) smaller than perchSize: arrive standing, do not run off the far side
    const sb = L.solid?.box;
    const perch = !vault && !!sb && Math.min(sb.max.x - sb.min.x, sb.max.z - sb.min.z) < LOCAL.perchSize;
    if (perch) exitSpeed = 0;
    this.mantleExit = { x: fwd.x * exitSpeed, y: 0, z: fwd.z * exitSpeed };
    this.yaw = yawOf(fwd);
    this.vel.x = this.vel.y = this.vel.z = 0;
    this.grounded = false;
    this.ledge = null;
    this.setMode('mantle');
    this.mantleStep(k);
    return true;
  }

  /**
   * Collision-free mantle / vault path from the current pose to `dest`: (out along the wall normal when an overhang
   * is in the way,) straight up outside the face until the feet clear `clearY`, across above the destination, then
   * down onto it. Every sampled pose is checked with isFree at body height `h`. Null when no candidate path fits.
   */
  planPath(dest: Vec3, clearY: number, n: Vec3, h: number): Vec3[] | null {
    const start = { ...this.pos };
    for (const out of [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5]) {
      const o = { x: start.x + n.x * out, y: start.y, z: start.z + n.z * out };
      const upY = Math.max(clearY, start.y, dest.y);
      const pts: Vec3[] = [start];
      if (out > 0) pts.push(o);
      pts.push({ x: o.x, y: upY, z: o.z }, { x: dest.x, y: upY, z: dest.z }, { ...dest });
      if (this.pathFree(pts, h)) return pts;
    }
    return null;
  }

  private pathFree(pts: Vec3[], h: number): boolean {
    const ph = this.ctx.physics;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const n = Math.max(1, Math.ceil(dist3(a, b) / LOCAL.pathSample));
      for (let j = i === 1 ? 0 : 1; j <= n; j++) {
        const f = j / n;
        const p = { x: lerp(a.x, b.x, f), y: lerp(a.y, b.y, f), z: lerp(a.z, b.z, f) };
        const bb = this.bounds(h, p);
        if (!ph.isFree(bb) || this.inHazard(bb)) return false; // (a grab / mantle never carries the body into a hazard)
      }
    }
    return true;
  }

  /** The box overlaps a kill volume or a deep-water hazard zone (review B4: no grab / transfer / mantle into one). */
  /**
   * v5.2 (review B2): the box an end pose is judged by against hazard zones — the SAME volume the hazard itself uses
   * (hazardBox): the body, or, when the end is under the water surface (a swimmer's or a submerged end), the whole water
   * column under the footprint down to the bed — an authored boundary-water zone sits well under the surface.
   */
  private endHazardBox(ph: SimContext['physics'], h: number, p: Vec3): Box3 {
    const b = this.bounds(h, p);
    const w = ph.waterAt(p.x, p.z);
    if (w && w.depth >= MOVE.shallowDepth && p.y < w.surfaceY - 0.02) b.min.y = Math.min(b.min.y, ph.groundHeight(p.x, p.z, p.y + 0.01).y);
    return b;
  }
  /** v5.2 (B2): the end is clear of hazards as judged by endHazardBox — and of BOUNDARY WATER by PHASE_FIRE_CLEARANCE
   *  sideways too, so the commit tick's own movement (≤ run speed) cannot carry him in (as for hostile fire, v4.9). */
  private endInHazard(ph: SimContext['physics'], h: number, p: Vec3): boolean {
    const b = this.endHazardBox(ph, h, p);
    if (this.inHazard(b)) return true;
    const c = PHASE_FIRE_CLEARANCE;
    return ph.inZone(box3(b.min.x - c, b.min.y, b.min.z - c, b.max.x + c, b.max.y, b.max.z + c), 'deepWater');
  }
  private inHazard(b: Box3): boolean {
    const ph = this.ctx.physics;
    return ph.inZone(b, 'killVolume') || ph.inZone(b, 'deepWater');
  }

  /**
   * Vault: grounded at speed into an obstacle ≤ vaultMaxHeight. Lands beyond it when it is thin and the far side is
   * free, else on top of it. Horizontal speed is kept. Rejected (just collide) when no collision-free path exists.
   */
  private tryVault(n: Vec3, speed: number, k: Ctl): boolean {
    const ph = this.ctx.physics;
    const fwd = { x: -n.x, y: 0, z: -n.z };
    const top = this.faceTop(n);
    const solidsAhead = ph.querySolids(this.aheadBox(n, 0.05, this.pos.y + 0.05, top - 0.01));
    if (!solidsAhead.length) return false;
    if (solidsAhead.some(noParkour)) return false; // (NOTREE: a trunk is never a vault obstacle)
    const ax = Math.abs(fwd.x) > 0.5 ? 'x' : 'z';
    const s = ax === 'x' ? fwd.x : fwd.z;
    const face = this.pos[ax] + s * BODY_R;
    let far = face;
    for (const o of ph.querySolids(this.aheadBox(n, 2, this.pos.y + 0.05, top - 0.01))) {
      if (o.box.max.y > top + 0.01) return false; // something taller behind: not a vault
      far = s > 0 ? Math.max(far, o.box.max[ax]) : Math.min(far, o.box.min[ax]);
    }
    const depth = Math.abs(far - face);
    const cands: Vec3[] = [];
    if (depth <= 1.6) {
      const beyond = { ...this.pos };
      beyond[ax] = far + s * (BODY_R + 0.05);
      beyond.y = ph.groundHeight(beyond.x, beyond.z, top + 0.05).y;
      const y0 = beyond.y;
      placeOnGround(ph, beyond, BODY_R, 0.5);
      // (M-RETURN audit: never a landing the footprint placement lifted up a wall)
      if (beyond.y >= this.pos.y - 1.5 && beyond.y - y0 <= MOVE.stepHeight + 1e-9) cands.push(beyond);
    }
    const onTop = { ...this.pos, y: top + 0.01 };
    onTop[ax] = face + s * (BODY_R + 0.05);
    cands.push(onTop);
    const exit = Math.max(speed, MOVE.vaultMinSpeed);
    const fast = speed >= MOVE.runSpeed * LOCAL.speedVaultFrac;
    for (const dest of cands) {
      const L: Ledge = { top, normal: { ...n }, dest, destH: STAND_HEIGHT, solid: solidsAhead[0] };
      if (this.tryMantle(L, k, true, exit)) {
        // SPEED VAULT (plan §9.3): at ≥ run speed the vault takes as long as the entry speed needs to cover it, so the
        // horizontal speed never drops (a thin fence or rail goes by in one quick arc); slower approaches as before
        // (M-CRASH: tryMantle runs the move's FIRST step at once — it can already have completed or aborted, which
        //  clears mantlePath; only a vault still under way gets its duration)
        if (fast && this.mode === 'mantle' && this.mantlePath.length >= 2) {
          const p = this.mantlePath;
          const horiz = Math.hypot(p[p.length - 1].x - p[0].x, p[p.length - 1].z - p[0].z);
          this.mantleDur = clamp(horiz / speed, LOCAL.vaultMinTime, MOVE.vaultTime);
        }
        return true;
      }
    }
    return false;
  }

  /** Thin box just in front of the body face toward −n (depth `d`), between y0 and y1. */
  private aheadBox(n: Vec3, d: number, y0: number, y1: number, inset = true): Box3 {
    const b = this.bounds();
    const box: Box3 = { min: { x: b.min.x, y: y0, z: b.min.z }, max: { x: b.max.x, y: y1, z: b.max.z } };
    if (n.x < -0.5) {
      box.min.x = b.max.x;
      box.max.x = b.max.x + d;
    } else if (n.x > 0.5) {
      box.max.x = b.min.x;
      box.min.x = b.min.x - d;
    } else if (n.z < -0.5) {
      box.min.z = b.max.z;
      box.max.z = b.max.z + d;
    } else {
      box.max.z = b.min.z;
      box.min.z = b.min.z - d;
    }
    // shrink sideways a little so a neighbouring face does not count
    if (!inset) return box;
    if (Math.abs(n.x) > 0.5) {
      box.min.z += 0.05;
      box.max.z -= 0.05;
    } else {
      box.min.x += 0.05;
      box.max.x -= 0.05;
    }
    return box;
  }

  /** Top of the contiguous stack of solids in front of the body face (from the feet up). */
  private faceTop(n: Vec3): number {
    const ph = this.ctx.physics;
    let top = this.pos.y;
    let lo = this.pos.y + 0.05;
    for (let i = 0; i < 12; i++) {
      let best = -Infinity;
      for (const o of ph.querySolids(this.aheadBox(n, 0.06, lo, lo + 0.06))) best = Math.max(best, o.box.max.y);
      if (best <= top + 1e-4) break;
      top = best;
      lo = top - 0.01;
    }
    return top;
  }

  /**
   * Is there a climbable solid face in front of the body (toward −n) over most of its height? `solid` (the CONTACTED or
   * attached solid) is authoritative: its unshrunk overlap with the probe counts, so a corner contact with a few mm of
   * lateral overlap still climbs (review B2). The sideways inset applies only when searching for OTHER solids.
   */
  private climbableFace(n: Vec3, solid: Solid | null = null): boolean {
    const b = this.bounds();
    const y0 = b.min.y + 0.2;
    const y1 = b.max.y - 0.1;
    if (solid?.climbable && !noParkour(solid) && boxesOverlap(this.aheadBox(n, 0.08, y0, y1, false), solid.box)) return true;
    return this.ctx.physics.querySolids(this.aheadBox(n, 0.08, y0, y1)).some((o) => o.climbable && !noParkour(o));
  }

  private inClimbZone(): boolean {
    return this.ctx.physics.inZone(this.bounds(), 'climb');
  }

  /**
   * A grabbable ledge on the wall with normal n: a solid whose top is within ledgeReachUp above / ledgeReachDown below
   * the body top, in front of the body (or over it: an overhang), with a free body-sized box on top of it.
   */
  ledgeAhead(n: Vec3, reachUp: number = MOVE.ledgeReachUp, reachDown: number = MOVE.ledgeReachDown): Ledge | null {
    const ph = this.ctx.physics;
    const b = this.bounds();
    const top = b.max.y;
    const fwd = { x: -n.x, y: 0, z: -n.z };
    const probe: Box3 = {
      min: { x: Math.min(b.min.x, b.min.x + fwd.x * 0.45), y: top - reachDown, z: Math.min(b.min.z, b.min.z + fwd.z * 0.45) },
      max: { x: Math.max(b.max.x, b.max.x + fwd.x * 0.45), y: top + reachUp, z: Math.max(b.max.z, b.max.z + fwd.z * 0.45) },
    };
    // (thin round stems — bamboo canes — are never grab targets: their tops are not ledges)
    // … and (the aggregate height budget) no plain edge above this airtime's edge cap — climbing is the way up there
    // (+ 0.05 m allowance for contact tolerance: the demonstrated ceiling is a 6.70 m edge from flat ground)
    const edgeCap = this.kickBaseY + LOCAL.liftCap + STAND_HEIGHT + MOVE.ledgeReachUp + 0.05;
    const cands = ph
      .querySolids(probe)
      .filter((o) => !this.thinStem(o) && !isWard(o) && !isSlideTop(o) && o.box.max.y >= top - reachDown - EPS && o.box.max.y <= top + reachUp + EPS && (o.climbable || this.mode === 'climb' || o.box.max.y <= edgeCap));
    cands.sort((a, c) => c.box.max.y - a.box.max.y);
    for (const o of cands) {
      // No hang through an overhead floor/deck (spring garden walk): candidate must present an outer face in front of
      // the player, not already cover his body centre overhead in XZ (use real disc for cylinders so 45° rims catch).
      // Exception while climbing up under a roof eave (e.g. Heron Gate #130): allow only if `planPath` finds a real
      // mantle path out and over the eave (never a dead hang under closed boards).
      const insideOverhead =
        o.shape === 'cylinder'
          ? Math.hypot(this.pos.x - (o.box.min.x + o.box.max.x) * 0.5, this.pos.z - (o.box.min.z + o.box.max.z) * 0.5) <
            Math.min(o.box.max.x - o.box.min.x, o.box.max.z - o.box.min.z) * 0.5 - 0.02
          : this.pos.x > o.box.min.x + 0.02 && this.pos.x < o.box.max.x - 0.02 && this.pos.z > o.box.min.z + 0.02 && this.pos.z < o.box.max.z - 0.02;
      if (insideOverhead && this.mode !== 'climb') continue;
      const T = o.box.max.y;
      for (const dd of [2 * BODY_R + 0.05, BODY_R + 0.05, 0.05, 0]) {
        const cx = this.pos.x + fwd.x * dd;
        const cz = this.pos.z + fwd.z * dd;
        if (!boxContainsXZ(o.box, cx, cz)) continue;
        for (const h of [STAND_HEIGHT, CROUCH_HEIGHT]) {
          const dest = { x: cx, y: T + 0.01, z: cz };
          // No catch where a railing / obstacle on the rim blocks the pull-up across the edge into `dest`
          const rim = { x: (this.pos.x + cx) * 0.5, y: T + 0.01, z: (this.pos.z + cz) * 0.5 };
          if (ph.isFree(this.bounds(h, dest)) && ph.isFree(this.bounds(h, rim))) {
            if (insideOverhead && !this.planPath(dest, T + LOCAL.mantleClearance, n, h)) continue;
            return { top: T, normal: { ...n }, dest, destH: h, solid: o };
          }
        }
      }
    }
    return null;
  }

  /**
   * An overhanging slab's OUTER edge in hand reach (see the step hook). The approach direction d is toward the wall
   * while attached, else the horizontal velocity (or the facing). The slab: above the chest, its underside at most
   * 0.6 m above the head, its top in the overhang grab band (chest … overhangReach above the head) and within the
   * airtime's edge cap (unless climbing). Its outer edge: where a ray from the body centre leaves the slab backward
   * (the body is under it) or enters it forward (about to pass under), within eaveReach (0.9 m) of the centre — an
   * overhang deeper than ≈ 1 m is not grabbed from the wall. The hang pose (outside the edge, facing the building), the
   * way there and a standing destination on top must all be free. Null when nothing qualifies.
   */
  eaveAhead(k: Ctl): { ledge: Ledge; hang: Vec3 } | null {
    const ph = this.ctx.physics;
    const COS60 = 0.5;
    // MOVEMENT INTENT toward the edge (review S1): attached — the wall (a climb / run up always transfers; an along-run
    // or a cling only with the stick held toward its wall: a kick wins otherwise); in the air — the stick, or a
    // horizontal velocity ≥ 2 m/s (not right after a wall kick: then only the stick counts). No facing fallback.
    let ray: Vec3 | null = null;
    let stickDir: Vec3 | null = k.wishMag > 0.1 ? { x: k.wish.x / k.wishMag, y: 0, z: k.wish.z / k.wishMag } : null;
    let velOk = false;
    if (this.mode !== 'air') {
      const wn = this.mode === 'climb' ? this.attachN : (this.wallNormal ?? this.attachN); // (the wall being run / slid on)
      const w = { x: -wn.x, y: 0, z: -wn.z };
      const lifting = this.mode === 'climb' || (this.mode === 'wallRun' && this.runUp);
      if (!lifting && !(stickDir && dotXZ(stickDir, w) >= COS60)) return null;
      ray = w;
      stickDir = w;
    } else {
      velOk = this.speedXZ() >= LOCAL.eaveMinSpeed && this.sinceWallKick > LOCAL.kickFlight;
      ray = stickDir ?? (velOk ? unitXZ(this.vel) : null);
    }
    if (!ray) return null;
    const top = this.pos.y + this.height;
    const reach = LOCAL.eaveReach;
    const probe: Box3 = {
      min: { x: this.pos.x - reach - BODY_R, y: top - 0.05, z: this.pos.z - reach - BODY_R },
      max: { x: this.pos.x + reach + BODY_R, y: top + MOVE.overhangReach + 0.05, z: this.pos.z + reach + BODY_R },
    };
    const edgeCap = this.kickBaseY + LOCAL.liftCap + STAND_HEIGHT + MOVE.ledgeReachUp + 0.05;
    const climbing = this.mode === 'climb';
    for (const o of ph.querySolids(probe)) {
      const b = o.box;
      if (this.thinStem(o) || o.shape === 'cylinder' || isWard(o) || isSlideTop(o)) continue; // (SLIDE-TOP: never an eave to grab)
      if (b.min.y < this.pos.y + STAND_HEIGHT * 0.5 || b.min.y > top + 0.6) continue; // a slab above the chest, near the head
      const T = b.max.y;
      if (T < top - MOVE.ledgeReachDown || T > top + MOVE.overhangReach + EPS) continue;
      if (!climbing && !o.climbable && T > edgeCap) continue;
      // the edge along the ray: backward out of the slab (under it) or forward into it (about to pass under); the
      // normal comes from the same FINITE crossing (no zero normals on cardinal rays)
      const inside = boxContainsXZ(b, this.pos.x, this.pos.z);
      const dir = inside ? { x: -ray.x, z: -ray.z } : { x: ray.x, z: ray.z };
      const cross: { t: number; n: Vec3 }[] = [];
      if (Math.abs(dir.x) > 1e-6) {
        const px = inside ? (dir.x > 0 ? b.max.x : b.min.x) : dir.x > 0 ? b.min.x : b.max.x;
        cross.push({ t: (px - this.pos.x) / dir.x, n: { x: inside ? Math.sign(dir.x) : -Math.sign(dir.x), y: 0, z: 0 } });
      }
      if (Math.abs(dir.z) > 1e-6) {
        const pz = inside ? (dir.z > 0 ? b.max.z : b.min.z) : dir.z > 0 ? b.min.z : b.max.z;
        cross.push({ t: (pz - this.pos.z) / dir.z, n: { x: 0, y: 0, z: inside ? Math.sign(dir.z) : -Math.sign(dir.z) } });
      }
      if (!cross.length) continue;
      let pick: { t: number; n: Vec3 };
      if (inside) pick = cross.reduce((m, c) => (c.t < m.t ? c : m));
      else {
        pick = cross.reduce((m, c) => (c.t > m.t ? c : m));
        if (pick.t < 0) continue;
        const ex = this.pos.x + dir.x * pick.t, ez = this.pos.z + dir.z * pick.t;
        if (ex < b.min.x - 1e-6 || ex > b.max.x + 1e-6 || ez < b.min.z - 1e-6 || ez > b.max.z + 1e-6) continue;
      }
      const t = pick.t;
      const nrm: Vec3 | null = pick.n;
      // intent toward the building through this edge: the stick within 60°, or the velocity ≥ eaveMinSpeed into it
      const into = { x: -nrm.x, y: 0, z: -nrm.z };
      const intent = (!!stickDir && dotXZ(stickDir, into) >= COS60) || (velOk && dotXZ(this.vel, into) >= LOCAL.eaveMinSpeed);
      if (!intent) continue;
      if (!nrm || t > reach) continue;
      const ex = this.pos.x + dir.x * t, ez = this.pos.z + dir.z * t;
      // hang outside the edge, facing the building; the way out from under it and up must be free
      const hang = { x: ex + nrm.x * (BODY_R + 0.03), y: T - LOCAL.hangDrop - STAND_HEIGHT, z: ez + nrm.z * (BODY_R + 0.03) };
      if (nrm.x !== 0) hang.z = this.pos.z;
      else hang.x = this.pos.x;
      if (!ph.isFree(this.bounds(STAND_HEIGHT, hang)) || this.inHazard(this.bounds(STAND_HEIGHT, hang))) continue;
      const via = { x: hang.x, y: Math.min(this.pos.y, hang.y), z: hang.z };
      if (!this.pathFree([{ ...this.pos }, { x: via.x, y: this.pos.y, z: via.z }, hang], this.height)) continue;
      // a standing (or crouched) place on top, just inside the edge
      for (const dd of [2 * BODY_R + 0.05, BODY_R + 0.05]) {
        const cx = hang.x - nrm.x * (BODY_R + 0.03 + dd), cz = hang.z - nrm.z * (BODY_R + 0.03 + dd);
        if (!boxContainsXZ(b, cx, cz)) continue;
        for (const h of [STAND_HEIGHT, CROUCH_HEIGHT]) {
          const dest = { x: cx, y: T + 0.01, z: cz };
          const rim = { x: (hang.x + cx) * 0.5, y: T + 0.01, z: (hang.z + cz) * 0.5 };
          if (ph.isFree(this.bounds(h, dest)) && ph.isFree(this.bounds(h, rim))) return { ledge: { top: T, normal: nrm, dest, destH: h, solid: o }, hang };
        }
      }
    }
    return null;
  }

  /** Move to the eave's hang pose (validated by eaveAhead) and hang there; the normal mantle follows. */
  private eaveHang(L: Ledge, hang: Vec3, k: Ctl): void {
    if (this.noRegrab && this.noRegrab.solid.id === L.solid.id) return; // (b′: just dropped from its blocked hang)
    // a climb upward that reaches the underside carries straight on over the edge (as climbing to any top does)
    const climbingUp = this.mode === 'climb' && k.stick.y > 0.1;
    if (this.mode === 'climb' || this.mode === 'wallRun' || this.mode === 'wallSlide') this.leaveWall(this.attachN);
    this.pos.x = hang.x;
    this.pos.z = hang.z;
    this.pos.y = hang.y;
    this.runUp = false;
    if (climbingUp && this.tryMantle(L, k)) return;
    if (!this.tryHang(L, k)) this.tryMantle(L, k);
  }

  // ------------------------------------------------------------------ safe ground (hazard return)
  /**
   * The validated return search (hazards, blocked mantles): the shoreline and rings around it (0.5 m steps out to
   * MOVE.safeReturnRadius, each spot on the base's own side: sameSide), then the last safe ground and its rings, then wider rings
   * (LOCAL.returnWiden) round both, then the checkpoint, then the level spawn — each accepted only at its settled, validated pose. Null when nothing anywhere validates.
   */
  safeReturn(ph: SimContext['physics'], capY = Infinity, anchorsIgnoreBodies = false, anchorsOnly = false): Vec3 | null {
    // M-RETURN: a return goes to the bank the player came from, never UP — every candidate around the shore / the last
    // safe ground settles no more than LOCAL.returnMaxRise above that base (and placedSafe refuses any candidate the
    // footprint placement would lift more than a step: a footprint straddling a wall is rejected, not raised)
    // (M-RETURN 3: the checkpoint and the spawn are searched AROUND too — an authored point straddling a cliff edge is
    //  replaced by a nearby pose physics accepts; M-RETURN 4/5: an authored base is first normalised to the ground
    //  supporting its CENTRE, so the rise cap is measured from there. One search — no refinement, no retry: a level
    //  whose spawn / checkpoints are valid standing poses always validates here)
    this.returnSearches++;
    const anchors: Vec3[] = [];
    if (this.checkpoint) anchors.push({ ...this.checkpoint, y: this.centreGround(this.checkpoint, ph) });
    const sp = ph.level.spawns.player;
    anchors.push({ ...sp, y: this.centreGround(sp, ph) });
    const own: Vec3[] = anchorsOnly ? [] : [{ ...this.shore }, { ...this.lastSafe }];
    // (M-RETURN 5: never a pose at or under the level's kill cutoff — the same `bounds.min.y + 2` the Player kills at)
    const floor = ph.level.bounds.min.y + 2;
    let bodies = true;
    const tryAt = (c: Vec3, maxY: number): Vec3 | null => {
      const placed = this.placedSafe(c, ph);
      // (R8: never onto a living body; a caller's height cap — a mantle rollback never ends above the move's start)
      return placed && placed.y > floor && placed.y <= Math.min(maxY, capY) + 1e-9 && !(bodies && this.occupied(placed, STAND_HEIGHT)) ? placed : null;
    };
    const near = MOVE.safeReturnRadius, wide = LOCAL.returnWiden;
    const search = (list: Vec3[], from: number, to: number): Vec3 | null => {
      for (const spot of list) {
        const maxY = spot.y + LOCAL.returnMaxRise;
        // (a door or a seal has shut over it, or right beside it, since he stood there: from just beside it, on the side HE is on now)
        const base = this.besideShut(ph, spot);
        const hit = from === 0 ? tryAt({ ...base }, maxY) : null;
        if (hit) return hit;
        // (THE SAME SIDE: a spot round the base only where he could have walked to it from there)
        for (let r = from + 0.5; r <= to + 1e-9; r += 0.5) {
          const n = Math.max(8, Math.round((2 * Math.PI * r) / 0.5));
          for (let i = 0; i < n; i++) {
            const a = (i / n) * Math.PI * 2;
            const x = base.x + Math.cos(a) * r;
            const z = base.z + Math.sin(a) * r;
            const h = tryAt({ x, y: ph.groundHeight(x, z, base.y + 1.5).y, z }, maxY);
            if (h && this.sameSide(ph, base, h)) return h;
          }
        }
      }
      return null;
    };
    // (his own ground first, near the shore and near the last safe ground, as ever; only when neither will do a wider ring round both,
    //  before he is sent back to a shrine or to the start)
    const free = search(own, 0, near) ?? search(own, near, wide) ?? search(anchors, 0, wide);
    if (free || !anchorsIgnoreBodies) return free;
    // M-RETURN 6: occupancy by a living body never invalidates an AUTHORED anchor (checkpoint, spawn) — with no free pose
    // anywhere, the anchors (and their rings) are taken ignoring bodies; ordinary separation parts them (the player is in
    // his hurt-invulnerability window). Lethal only when no pose is valid ignoring bodies.
    bodies = false;
    return search(anchors, 0, wide);
  }

  /**
   * A return's base a solid has shut on (a fort's door, a seal, a barred gate: his body no longer fits there): moved out of
   * it across its THIN side, to the side his body is on now, so the search round it never begins on the other side. A door or a
   * seal counts within 0.1 m of his body too: he ran through, it shut behind him, and the last spot he stood on just fits on
   * its far side. The same object when nothing stands in it, or it cannot be freed.
   */
  private besideShut(ph: SimContext['physics'], base: Vec3): Vec3 {
    let q = base;
    for (let i = 0; i < 3; i++) {
      const body = this.bounds(STAND_HEIGHT, { x: q.x, y: q.y + 0.05, z: q.z });
      const near = { min: { x: body.min.x - 0.1, y: body.min.y, z: body.min.z - 0.1 }, max: { x: body.max.x + 0.1, y: body.max.y, z: body.max.z + 0.1 } };
      const shut = ph.querySolids(near).find((o) => {
        const w = o.tag === 'gate' || o.tag === 'ward' ? near : body;
        return o.shape !== 'cylinder' && o.box.max.y > q.y + MOVE.stepHeight && o.box.min.y < w.max.y && o.box.min.x < w.max.x && o.box.max.x > w.min.x && o.box.min.z < w.max.z && o.box.max.z > w.min.z;
      });
      if (!shut) return q;
      const b = shut.box, k = b.max.x - b.min.x <= b.max.z - b.min.z ? 'x' : 'z';
      const his = this.pos[k] >= (b.min[k] + b.max[k]) / 2;
      q = { ...q, [k]: his ? b.max[k] + BODY_R + 0.12 : b.min[k] - BODY_R - 0.12 };
    }
    return base;
  }

  /**
   * THE SAME SIDE (the Lead: a return puts him only where he could have WALKED to from the spot it was looking for, never the
   * far side of anything). Straight from `a` to `b`: ground to walk on all the way (no rise over a step, no drop deeper than
   * a return may rise, no boundary water, no kill volume), and his whole body swept between them meets no solid (a shut gate
   * and a boss seal are solids) and no terrain — at the higher of the two heights, or lifted by a step, or by as much as a
   * return may rise (a kerb; a bank's edge under the base). The base itself may be a spot his body no longer fits (half in a
   * wall): the sweep may begin up to 1 m along, where three lines of sight from the base's centre are clear to there.
   * OR HE CAN WALK IT, step by step, up a ramp under a low roof (Sol: no straight line at one height fits there): every 0.25 m of it his whole
   * standing body, at the height it would stand at there (`footing`), is swept on to the next: no solid, no terrain, and no more than a step up.
   */
  private sameSide(ph: SimContext['physics'], a: Vec3, b: Vec3): boolean {
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.25));
    let y = a.y;
    let walks = true;
    let foot = { x: a.x, y: this.footing(ph, a.x, a.z, a.y), z: a.z };
    let wet = ph.inZone(this.bounds(STAND_HEIGHT, { x: a.x, y: a.y + LOCAL.restEps, z: a.z }), 'deepWater'); // (an authored spot at the water's edge)
    for (let i = 1; i <= n; i++) {
      const x = a.x + ((b.x - a.x) * i) / n;
      const z = a.z + ((b.z - a.z) * i) / n;
      const g = ph.groundHeight(x, z, y + MOVE.stepHeight + 0.01).y;
      if (!Number.isFinite(g) || g < y - LOCAL.returnMaxRise) {
        // (he stood at an EDGE, his middle past it and only the rim of his footprint on the ground: as far as that reaches, no
        //  ground under the line is no gap. The sweep below still meets every wall on it)
        walks = false;
        if (Math.hypot(x - a.x, z - a.z) <= BODY_R + 0.05) continue;
        return false;
      }
      if (g > y + MOVE.stepHeight + 0.01) return false;
      y = g;
      const body = this.bounds(STAND_HEIGHT, { x, y: y + LOCAL.restEps, z });
      if (walks) {
        const next = { x, y: this.footing(ph, x, z, y), z };
        walks = next.y - foot.y <= MOVE.stepHeight + 0.01 && this.sweepClear(foot.x, foot.z, x, z, Math.max(foot.y, next.y) + 0.01, STAND_HEIGHT, ph);
        foot = next;
      }
      if (i < n && ph.inZone(body, 'killVolume')) return false;
      if (i < n && ph.inZone(body, 'deepWater')) { if (!wet) return false; } else wet = false; // (out of the water at once, never into it)
      // (nor through a river he would have to swim: from a rock in it the way does not lead to a bank. On a bridge over one he is dry)
      const w = ph.waterAt(x, z);
      if (w && w.surfaceY - y >= MOVE.shallowDepth) return false;
    }
    if (Math.abs(b.y - y) > MOVE.stepHeight + 0.01) return false;
    if (walks) return true;
    const top = Math.max(a.y, b.y) + 0.01;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    for (const s of [0, 0.25, 0.5, 0.75, 1]) {
      const f = len > 0 ? Math.min(1, s / len) : 1;
      const from = { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f };
      for (const up of [0, MOVE.stepHeight, LOCAL.returnMaxRise]) {
        const y0 = top + up;
        const seen = s === 0 || [0.3, 0.9, 1.5].every((h) => ph.lineOfSight({ x: a.x, y: y0 + h, z: a.z }, { x: from.x, y: y0 + h, z: from.z }));
        if (seen && this.sweepClear(from.x, from.z, b.x, b.z, y0, STAND_HEIGHT, ph)) return true;
      }
    }
    return false;
  }

  /** How high his feet are where he stands with his middle over (x, z), the ground there at `y`: on the highest ground under his footprint, and on
   *  whatever he would step onto there. */
  private footing(ph: SimContext['physics'], x: number, z: number, y: number): number {
    const r = BODY_R * 0.9;
    let h = y;
    for (const dx of [-r, r]) for (const dz of [-r, r]) h = Math.max(h, ph.terrainHeight(x + dx, z + dz));
    const b = this.bounds(STAND_HEIGHT, { x, y: h, z });
    for (const s of ph.querySolids(b)) if (!s.slideTop && s.box.max.y <= y + MOVE.stepHeight + 0.01) h = Math.max(h, s.box.max.y);
    return h;
  }

  /** The nearest pose off any slideTop cap on rings 0.5–3 m round `pos` where the player's whole body fits and can reach
   *  from `pos` on his own side (`offEdge`), or null (left on the cap ungrounded, and shed on the first step). */
  private playerOffCap(ph: SimContext['physics'], pos: Vec3): Vec3 | null {
    const reach = 1.5;
    for (let r = 0.5; r <= 3 + 1e-9; r += 0.5) {
      const n = Math.max(8, Math.round((2 * Math.PI * r) / 0.5));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const qx = pos.x + Math.cos(a) * r, qz = pos.z + Math.sin(a) * r;
        const g = ph.groundHeight(qx, qz, pos.y + reach);
        if (!Number.isFinite(g.y) || isSlideTop(g.solid)) continue;
        let y = g.y;
        for (const sx of [-BODY_R, BODY_R]) for (const sz of [-BODY_R, BODY_R]) y = Math.max(y, ph.terrainHeight(qx + sx, qz + sz));
        if (arriveOnCap(ph, qx, y, qz, BODY_R, STAND_HEIGHT)) continue;
        const body = { min: { x: qx - BODY_R, y: y + 0.01, z: qz - BODY_R }, max: { x: qx + BODY_R, y: Math.max(y + 0.01, pos.y) + STAND_HEIGHT, z: qz + BODY_R } };
        if (!ph.isFree(body)) continue;
        const q = { x: qx, y, z: qz };
        if (!this.offEdge(ph, pos, q)) continue;
        return q;
      }
    }
    return null;
  }

  /** Could he go straight over the edge of the top at `a` and come down at `b`? His whole body swept level between them, over
   *  the higher of the two, meets no solid (a wall, a shut gate, a boss seal) and no terrain, and never crosses a shut gate or
   *  boss seal at any height between `a` and `b`. (The way down at `b` is playerOffCap's own test.) */
  private offEdge(ph: SimContext['physics'], a: Vec3, b: Vec3): boolean {
    const top = ph.groundHeight(a.x, a.z, a.y + MOVE.stepHeight).y;
    const high = Math.max(a.y, b.y, Number.isFinite(top) ? top : a.y) + 0.01;
    if (!this.sweepClear(a.x, a.z, b.x, b.z, high, STAND_HEIGHT, ph)) return false;
    const low = Math.min(a.y, b.y) + 0.01;
    const enc = box3(Math.min(a.x, b.x) - BODY_R, low, Math.min(a.z, b.z) - BODY_R, Math.max(a.x, b.x) + BODY_R, high + STAND_HEIGHT, Math.max(a.z, b.z) + BODY_R);
    for (const s of ph.querySolids(enc)) {
      if (s.tag !== 'gate' && s.tag !== 'ward') continue;
      const sb = s.box, k = sb.max.x - sb.min.x <= sb.max.z - sb.min.z ? 'x' : 'z', mid = (sb.min[k] + sb.max[k]) / 2;
      if ((a[k] - mid) * (b[k] - mid) <= 0 || (b[k] + BODY_R > sb.min[k] && b[k] - BODY_R < sb.max[k])) return false;
    }
    return true;
  }

  /** His shore and last safe ground are a placement no valid pose was found near, and he has stood nowhere safe since. */
  anchorsUnproven = false;

  /** How many safe-return searches this motor has run (tests: a failed return searches once, never every tick). */
  returnSearches = 0;

  /**
   * The box tested against 'deepWater' hazard zones (M4). Normally the body; while swimming or sunk in deep water (not
   * skimming) the whole WATER COLUMN under the footprint, from the river bed up to the head — the world's hazard boxes
   * sit well under the surface so wading above them is free, and a floating swimmer's body never reaches them.
   */
  hazardBox(ph: SimContext['physics']): Box3 {
    const b = this.bounds();
    if (this.skimming) return b;
    const w = ph.waterAt(this.pos.x, this.pos.z);
    // "sunk" = swimming, or airborne with the feet under the surface over deep water (sinking from a run / a plunge);
    // a GROUNDED wader keeps the plain body box even where the centre bed sample is deep (steep banks)
    const sunk = this.mode === 'swim' || (!!w && !this.grounded && w.depth >= MOVE.shallowDepth && this.pos.y < w.surfaceY - 0.02);
    if (!sunk) return b;
    b.min.y = Math.min(b.min.y, ph.groundHeight(this.pos.x, this.pos.z, this.pos.y + 0.01).y);
    return b;
  }

  /**
   * P-ANCHORS: the nearest VALID return pose to the body — the current pose itself when it validates (placedSafe: the
   * RETURN_POSE rules, and above the kill cutoff), else the nearest of the rings around it (0.5 m steps out to
   * MOVE.safeReturnRadius), never more than LOCAL.returnMaxRise above the feet — and puts the motor's own anchors there:
   * `shore` and `lastSafe` (the Player sets its checkpoint anchor from the result). Null — and nothing changes — when
   * nothing near validates (the previous anchors stay, so the next hazard is never made lethal by this call).
   */
  resetReturnAnchors(ph: SimContext['physics'], checkpoint?: Vec3): Vec3 {
    const floor = ph.level.bounds.min.y + 2;
    const maxY = this.pos.y + LOCAL.returnMaxRise;
    const ok = (c: Vec3) => {
      const p = this.placedSafe(c, ph);
      return p && p.y > floor && p.y <= maxY + 1e-9 ? p : null;
    };
    let pose = ok({ ...this.pos });
    const under = ph.groundHeight(this.pos.x, this.pos.z, this.pos.y + MOVE.stepHeight).y;
    const below = { x: this.pos.x, y: Number.isFinite(under) ? Math.min(this.pos.y, under) : this.pos.y, z: this.pos.z };
    for (let r = 0.5; !pose && r <= MOVE.safeReturnRadius + 1e-9; r += 0.5) {
      const n = Math.max(8, Math.round((2 * Math.PI * r) / 0.5));
      for (let i = 0; i < n && !pose; i++) {
        const a = (i / n) * Math.PI * 2;
        const x = this.pos.x + Math.cos(a) * r;
        const z = this.pos.z + Math.sin(a) * r;
        pose = ok({ x, y: ph.groundHeight(x, z, this.pos.y + 1.5).y, z });
        // (put in mid-air: the ground he will come down on counts as his spot too)
        if (pose && !this.sameSide(ph, this.pos, pose) && !this.sameSide(ph, below, pose)) pose = null;
      }
    }
    // (NOWHERE VALID round the placement: the anchors still leave wherever he was before it. The shore and the last safe
    //  ground are the placement itself, searched round again when a return needs them; the checkpoint is the caller's (the
    //  game's last shrine), and only without one the level's spawn)
    const near = pose ?? { x: this.pos.x, y: Math.max(this.centreGround(this.pos, ph), ph.level.bounds.min.y), z: this.pos.z };
    this.shore = { ...near };
    this.lastSafe = { ...near };
    this.checkpoint = { ...(pose ?? checkpoint ?? ph.level.spawns.player) };
    this.anchorsUnproven = !pose;
    return this.checkpoint;
  }

  /** Where a reset at `c` would place the feet (placeOnGround), if that placed pose is a safe spot; else null. */
  placedSafe(c: Vec3, ph: SimContext['physics']): Vec3 | null {
    const p = this.placeBounded(c, ph);
    // (M-RETURN 2: when the bound refuses the lift, the pose is judged where it actually STANDS — on the centre's ground)
    const s = this.safePose(ph, p ?? { ...c, y: this.centreGround(c, ph) });
    // (M-RETURN 3: accepted only where the normal collision solver leaves it — one idle physics step must not move it)
    return s && this.settles(s, ph) ? s : null;
  }

  /**
   * The PHASE step's end pose (v4.1, PlayerDirective.phaseStep, ABILITY.phase), or null when it is shortened below
   * minDistance. Travel is HORIZONTAL along `dir`, at most `distance`, the whole body swept in pathSample steps: the first
   * solid or kill-volume face ends it at the last free point. It never grants height: grounded, the path follows
   * WALKABLE ground (a rise steeper than the walk limit or a step above stepHeight ends it like a wall; ground falling
   * away by more than snapDown is crossed at the current height); airborne, the feet keep their height. Living bodies
   * are passed through, but the end is never inside one (shortened to contact − 0.1 m); the end needs standable,
   * hazard-free ground within safeDrop below it (else shortened to the last point that has it). Pick 2: the end is
   * never on BURNING ground lit by the other side (shared fireField): the body's footprint grown by PHASE_FIRE_CLEARANCE
   * touches no hostile patch — a step ACROSS fire onto clear ground is fine (the far end is tried first), a step into
   * fire stops short; when he STARTS in fire any end out of it will do (no standoff); his own side's fire never counts.
   */
  private phaseEnd(dir: { x: number; z: number }, ph: SimContext['physics'], ctx?: SimContext): Vec3 | null {
    const A = this.densePhaseAt > 0 ? { ...ABILITY.phase, distance: lerp(ABILITY.phase.distance, MOVE.dense.phaseStep, this.densePhaseAt) } : ABILITY.phase;
    const l = Math.hypot(dir.x, dir.z);
    if (!(l > 1e-6)) return null;
    const ux = dir.x / l, uz = dir.z / l;
    const h = this.height;
    const ground = this.grounded && (this.mode === 'ground' || this.mode === 'slide' || this.mode === 'dodge');
    const step = LOCAL.pathSample;
    const fr = BODY_R * 0.9; // (the five-point footprint physics stands on — walking's support rule)
    const FOOT = [[0, 0], [-fr, -fr], [fr, -fr], [-fr, fr], [fr, fr]];
    const path: { p: Vec3; s: number }[] = [];
    let prev = { ...this.pos };
    // v4.4: once the path loses walkable support (ground falling away beyond snapDown) its height is FIXED for the rest
    // of the sweep — no step-up onto a far face (a far deck at the same height or lower is a valid end; higher: a wall)
    let floating = !ground;
    for (let s = step; s <= A.distance + 1e-9; s += step) {
      const q = { x: this.pos.x + ux * s, y: prev.y, z: this.pos.z + uz * s };
      if (!floating) {
        // v4.2: FOOTPRINT-aware support (the leading corners meet a ramp, kerb, step or stair before the centre does);
        // when the body's box itself meets a riser first, the step-up walking uses (≤ stepHeight, walkable, head room)
        const reach = prev.y + MOVE.stepHeight + 0.01;
        const support = (pts: number[][]) => {
          let top = -Infinity;
          let walk = true;
          for (const [dx, dz] of pts) {
            const g = ph.groundHeight(q.x + dx, q.z + dz, reach);
            if (g.y > top) {
              top = g.y;
              walk = !!g.solid || ph.terrain.normal(q.x + dx, q.z + dz).y >= STEEP_NY;
            }
          }
          return { top, walk };
        };
        let { top, walk } = support(FOOT);
        if (!ph.isFree(this.bounds(h, { ...q, y: Math.max(top + LOCAL.restEps, prev.y - MOVE.snapDown) }))) {
          const er = BODY_R - 0.002;
          const box = support([[-er, -er], [er, -er], [-er, er], [er, er], [0, er], [0, -er], [er, 0], [-er, 0]]);
          if (box.top > top) ({ top, walk } = box);
        }
        const rise = top - prev.y;
        if (rise > MOVE.stepHeight + 1e-9 || (rise > 0.01 && !walk)) break; // a rise it could not walk
        if (rise >= -MOVE.snapDown) q.y = Math.max(top + LOCAL.restEps, prev.y - MOVE.snapDown); // follow the ground
        else floating = true; // (ground falling away further: crossed at the current height, from here on)
      }
      // CONTINUOUS sweep (v4.2; v4.4: by the actual time of overlap): the body's box moved over the whole segment at the
      // higher of the two heights (a step up lifts in place, a step down drops at the far end) — a solid or kill volume
      // narrower than the sample spacing cannot be skipped, and a corner passed diagonally is not hit by mistake
      const b = this.bounds(h, q);
      const yy = Math.max(prev.y, q.y);
      const lift = this.bounds(h, { x: prev.x, y: yy, z: prev.z });
      if (!ph.isFree(lift) || ph.inZone(lift, 'killVolume')) break;
      if (!ph.isFree(b) || ph.inZone(b, 'killVolume') || !this.sweepClear(prev.x, prev.z, q.x, q.z, yy, h)) {
        // v4.5: stopped by a solid / kill volume inside this segment — end at its first contact (bisected to < 1 mm
        // along the segment at the segment's height), not at the previous sample
        let lo = 0;
        let hiF = 1;
        const L = Math.hypot(q.x - prev.x, q.z - prev.z);
        const pt = (f: number) => ({ x: prev.x + (q.x - prev.x) * f, y: yy, z: prev.z + (q.z - prev.z) * f });
        while ((hiF - lo) * L > 0.0005) {
          const mid = (lo + hiF) / 2;
          const m = pt(mid);
          const mb = this.bounds(h, m);
          if (ph.isFree(mb) && !ph.inZone(mb, 'killVolume') && this.sweepClear(prev.x, prev.z, m.x, m.z, yy, h)) lo = mid;
          else hiF = mid;
        }
        if (lo * L > 1e-4) path.push({ p: pt(lo), s: s - step + lo * L });
        break;
      }
      path.push({ p: q, s });
      prev = q;
    }
    if (!path.length) return null;
    const last = path[path.length - 1].s;
    /** The pose at travel distance t along the path (linear between samples). */
    const poseAt = (t: number): Vec3 => {
      if (t >= last) return { ...path[path.length - 1].p };
      let a: { p: Vec3; s: number } = { p: this.pos, s: 0 };
      for (const n of path) {
        if (n.s >= t) {
          const f = (t - a.s) / (n.s - a.s);
          return { x: a.p.x + (n.p.x - a.p.x) * f, y: a.p.y + (n.p.y - a.p.y) * f, z: a.p.z + (n.p.z - a.p.z) * f };
        }
        a = n;
      }
      return { ...path[path.length - 1].p };
    };
    const STANDOFF = 0.1;
    /** A living body within the stand-off AHEAD of t along the path (contact − 0.1 m), sampled finer than any body. */
    const crowded = (t: number) => {
      for (let k = 0; k <= 4; k++) {
        const u = Math.min(last, t + ((STANDOFF - 1e-4) * k) / 4);
        if (this.occupied(poseAt(u), h)) return true;
        if (u >= last) break;
      }
      return false;
    };
    // pick 2 / v4.8 / v4.9: hostile fire at the END — the footprint grown by PHASE_FIRE_CLEARANCE (≥ 0 when he started
    // in fire) at the ground under the centre, at the feet as placed, and at the footprint's landing below them; an
    // AIRBORNE end is validated at that end and the landing column directly below it — where his own air speed carries
    // him AFTER the step is his own jump (ballistic), not the step's. The resolved step is never rewound (v4.9: contact
    // state, events and resources come from the published pose). KNOWN BOUNDARY: the fire state is as of this actor's
    // turn in the step (a patch a LATER actor lights on this very tick is not seen).
    // (v4.9: the patches he STARTED in only need the end clear of them (≥ 0); every other one keeps the full clearance)
    const startIn = new Set<number>();
    if (ctx) for (const v of fireField(ph).views()) if (this.patchBurns(ctx, v, this.pos, 0)) startIn.add(v.id);
    const dryMemo = new Map<string, boolean>(); // (v4.11: one dry-overlap answer per plan position and patch)
    this.fireDryPts.clear();
    const burning = (q: Vec3): boolean => (ctx ? this.fireBurns(ctx, q, PHASE_FIRE_CLEARANCE, startIn, dryMemo) : false);
    /** Standable, hazard-free ground within safeDrop below p (SETTLED feet compared), never deep water nor fire. */
    const endOk = (p: Vec3) => {
      const g = ph.groundHeight(p.x, p.z, p.y + 0.01);
      const land = { x: p.x, y: g.y + LOCAL.restEps, z: p.z };
      if (p.y - land.y > A.safeDrop + 1e-9) return false;
      // v5.1 (safeDrop ∞): an end IN THE AIR needs no standable ground below — free air movement; only the end itself
      // must be clear of a kill volume / deep-water zone and the landing column clear of fire (below); a deepWater zone
      // under it is fine (he would be returned, unhurt)
      const airborneEnd = p.y - land.y > 0.06;
      if (airborneEnd) {
        if (this.endInHazard(ph, h, p)) return false;
        return !(burning(land) || burning(p) || burning({ x: p.x, y: this.footLandY(ph, p), z: p.z }));
      }
      if (!this.standable(land)) return false;
      if (onCap(ph, land, BODY_R, STAND_HEIGHT)) return false; // (#470: the shared full-footprint cap probe)
      if (this.inHazard(this.bounds(STAND_HEIGHT, land)) || this.endInHazard(ph, h, p)) return false;
      // (pick 2 / v4.8: never onto hostile burning ground — as placed, and as it would settle)
      if (burning(land) || burning(p) || burning({ x: p.x, y: this.footLandY(ph, p), z: p.z })) return false;
      const w = ph.waterAt(land.x, land.z);
      return !(w && w.depth >= MOVE.shallowDepth && land.y < w.surfaceY); // never ends in deep water
    };
    for (let i = path.length - 1; i >= 0; i--) {
      const { p, s } = path[i];
      if (s < A.minDistance - 1e-9) return null;
      if (this.occupied(p, h)) continue; // (inside a body: further back)
      if (crowded(s)) {
        // the exact contact point ahead of s (bisection), then the end at contact − 0.1 m
        let lo = s;
        let hi = Math.min(last, s + STANDOFF);
        for (let k = 0; k < 14; k++) {
          const mid = (lo + hi) / 2;
          if (this.occupied(poseAt(mid), h)) hi = mid;
          else lo = mid;
        }
        const t = hi - STANDOFF;
        if (t < A.minDistance - 1e-9) return null;
        const q = poseAt(t);
        if (!this.occupied(q, h) && !crowded(t) && endOk(q)) return q;
        continue;
      }
      if (endOk(p)) return { ...p };
    }
    return null;
  }

  /**
   * v4.4: the body box (radius BODY_R, height h, feet at y) moved STRAIGHT and horizontally from (ax, az) to (bx, bz)
   * touches no solid, no kill volume and no terrain — judged by the actual time of overlap per candidate (the swept
   * AABB: overlap on every axis at the same time; the enclosing box only FINDS candidates). v4.5: a ROUND solid by the
   * exact time the body's box meets its circle (the body centre's path against the rectangle rounded by the circle's
   * radius); TERRAIN by traversing the heightfield cells each of the five footprint paths crosses and taking the exact
   * maximum of the bilinear surface along each piece — nothing narrower than a sample can be skipped.
   */
  sweepClear(ax: number, az: number, bx: number, bz: number, y: number, h: number, ph: SimContext['physics'] = this.ctx.physics): boolean {
    const R = BODY_R;
    const dx = bx - ax;
    const dz = bz - az;
    const enc: Box3 = { min: { x: Math.min(ax, bx) - R, y, z: Math.min(az, bz) - R }, max: { x: Math.max(ax, bx) + R, y: y + h, z: Math.max(az, bz) + R } };
    const span = (a0: number, d: number, lo: number, hi: number): [number, number] => {
      // centre(t) = a0 + d·t; the body [c − R, c + R] overlaps (lo, hi) while c − R < hi and c + R > lo
      if (Math.abs(d) < 1e-12) return a0 - R < hi && a0 + R > lo ? [0, 1] : [1, 0];
      let t0 = (lo - R - a0) / d;
      let t1 = (hi + R - a0) / d;
      if (t0 > t1) [t0, t1] = [t1, t0];
      return [Math.max(0, t0), Math.min(1, t1)];
    };
    /** The time interval [t0, t1] the moving body overlaps box `o` on every axis at once, or null. */
    const when = (o: Box3): [number, number] | null => {
      if (o.max.y <= y || o.min.y >= y + h) return null;
      const [x0, x1] = span(ax, dx, o.min.x, o.max.x);
      const [z0, z1] = span(az, dz, o.min.z, o.max.z);
      const t0 = Math.max(x0, z0);
      const t1 = Math.min(x1, z1);
      return t0 < t1 ? [t0, t1] : null;
    };
    /** The body centre's path (open interval, unclipped) inside |x − cx| < hx, |z − cz| < hz. */
    const rect = (cx: number, cz: number, hx: number, hz: number): [number, number] => {
      const ax0 = (lo: number, hi: number, a0: number, d: number): [number, number] => {
        if (Math.abs(d) < 1e-12) return a0 > lo && a0 < hi ? [-Infinity, Infinity] : [1, 0];
        const t0 = (lo - a0) / d;
        const t1 = (hi - a0) / d;
        return t0 < t1 ? [t0, t1] : [t1, t0];
      };
      const [x0, x1] = ax0(cx - hx, cx + hx, ax, dx);
      const [z0, z1] = ax0(cz - hz, cz + hz, az, dz);
      return [Math.max(x0, z0), Math.min(x1, z1)];
    };
    /** The body centre's path (open interval) inside the circle (px, pz, r). */
    const disc = (px: number, pz: number, r: number): [number, number] => {
      const fx = ax - px;
      const fz = az - pz;
      const A = dx * dx + dz * dz;
      const B = 2 * (fx * dx + fz * dz);
      const C = fx * fx + fz * fz - r * r;
      if (A < 1e-18) return C < 0 ? [-Infinity, Infinity] : [1, 0];
      const D = B * B - 4 * A * C;
      if (D <= 0) return [1, 0];
      const q = Math.sqrt(D);
      return [(-B - q) / (2 * A), (-B + q) / (2 * A)];
    };
    /** Does the moving body's box ever overlap the round solid (circle-vs-rectangle, the physics' own rule)? */
    const roundHit = (b: Box3): boolean => {
      const cx = (b.min.x + b.max.x) / 2;
      const cz = (b.min.z + b.max.z) / 2;
      const rc = Math.min(b.max.x - b.min.x, b.max.z - b.min.z) / 2;
      // the body box overlaps the circle while its CENTRE is inside the rectangle (half R) rounded by rc — a convex
      // set, so the path meets it in one interval: the union of its two slabs and four corner discs
      let lo = Infinity;
      let hi = -Infinity;
      for (const [t0, t1] of [rect(cx, cz, R + rc, R), rect(cx, cz, R, R + rc), disc(cx - R, cz - R, rc), disc(cx + R, cz - R, rc), disc(cx - R, cz + R, rc), disc(cx + R, cz + R, rc)]) {
        if (t0 < t1) {
          lo = Math.min(lo, t0);
          hi = Math.max(hi, t1);
        }
      }
      return Math.max(lo, 0) < Math.min(hi, 1);
    };
    for (const sd of ph.querySolids(enc)) {
      if (!when(sd.box)) continue;
      if ((sd as { shape?: string }).shape !== 'cylinder') return false;
      if (roundHit(sd.box)) return false;
    }
    for (const z of ph.level.zones) if (z.kind === 'killVolume' && when(z.box)) return false;
    // terrain: the five footprint paths (centre + corners at 0.9 R, the physics' clearance samples), cell by cell —
    // within a cell the bilinear surface along a straight path is a quadratic in t: its exact maximum per piece
    const T = ph.terrain;
    const td = T.data;
    const cs = td.cellSize;
    const fr = R * 0.9;
    for (const [ox, oz] of [[0, 0], [-fr, -fr], [fr, -fr], [-fr, fr], [fr, fr]]) {
      const px = ax + ox;
      const pz = az + oz;
      const ts = [0, 1];
      // breakpoints: every interior grid line, AND both exact clamp coordinates Heightfield.height() uses (origin and
      // origin + (n − 1.000001)·cell) — beyond a clamp the surface is constant along that axis, so a piece straddling
      // it is not one quadratic (v4.6)
      const cross = (p0: number, d: number, g0: number, n: number) => {
        if (Math.abs(d) < 1e-12) return;
        const lo = Math.min(p0, p0 + d);
        const hi = Math.max(p0, p0 + d);
        const at = (X: number) => {
          if (X > lo && X < hi) {
            const t = (X - p0) / d;
            if (t > 0 && t < 1) ts.push(t);
          }
        };
        at(g0);
        at(g0 + (n - 1.000001) * cs);
        for (let k = Math.max(1, Math.ceil((lo - g0) / cs)); k <= n - 2 && g0 + k * cs < hi; k++) at(g0 + k * cs);
      };
      cross(px, dx, td.originX, td.cols);
      cross(pz, dz, td.originZ, td.rows);
      ts.sort((a, b) => a - b);
      const hAt = (t: number) => T.height(px + dx * t, pz + dz * t);
      for (let i = 0; i + 1 < ts.length; i++) {
        const t0 = ts[i];
        const t1 = ts[i + 1];
        if (t1 - t0 < 1e-12) continue;
        const f0 = hAt(t0);
        const f1 = hAt(t1);
        const tm = (t0 + t1) / 2;
        const fm = hAt(tm);
        let top = Math.max(f0, f1, fm);
        const w = (t1 - t0) / 2;
        const qa = (f0 + f1 - 2 * fm) / (2 * w * w);
        const qb = (f1 - f0) / (2 * w);
        if (qa < -1e-12) {
          const tv = tm - qb / (2 * qa);
          if (tv > t0 && tv < t1) top = Math.max(top, fm - (qb * qb) / (4 * qa));
        }
        if (y < top - 0.001) return false; // (the physics EPS)
      }
    }
    return true;
  }

  /**
   * v4.2: a clear pose for the end of a wedged still Phase — `stored` (the last pose during it that overlapped no body)
   * re-validated NOW (free, supported within snapDown, out of hazards and deep water, no living body), else the nearest
   * such pose within 1.5 m; each reached by a swept straight line from where he is. Null: stay (separation works).
   */
  /**
   * REVEAL (abilities review; a PHASE reveal only): the pose that takes him out of every given body's circle on the step
   * the Phase ends, or null when none is valid. Each overlapping body in turn (deepest first): OUTWARD along the line
   * from its centre to his by exactly the overlap + REVEAL_SKIN; that blocked → the two perpendiculars; neither → the
   * nearest valid pose ON HIS OWN SIDE of that body (the half-plane he is in) no further than his radius + the body's +
   * the skin. NEVER through the body's centre (no opposite-side fallback). A pose is valid when the standing body is free
   * there, the WHOLE path to it is swept clear (never across a wall, a ward or a seal face), it is in no hazard, it
   * overlaps no other listed body, and — grounded — it has ground within stepHeight of the feet (never off a deeper drop)
   * that is not a trunk or ward top. Velocity and mode are the caller's (untouched). Every displacement is therefore
   * ≤ BODY_R + the body's radius + REVEAL_SKIN.
   */
  revealPose(bodies: { x: number; z: number; r: number }[]): Vec3 | null {
    const ph = this.ctx.physics;
    const grounded = this.grounded;
    const h = this.height;
    const clearOf = (p: Vec3, except?: { x: number; z: number; r: number }) =>
      bodies.every((b) => b === except || Math.hypot(p.x - b.x, p.z - b.z) >= BODY_R + b.r + REVEAL_SKIN * 0.5);
    const valid = (from: Vec3, x: number, z: number): Vec3 | null => {
      let y = from.y;
      if (grounded) {
        const g = ph.groundHeight(x, z, from.y + MOVE.stepHeight);
        if (!Number.isFinite(g.y) || Math.abs(from.y - LOCAL.restEps - g.y) > MOVE.stepHeight + 1e-6) return null;
        if (g.solid && (g.solid.tag === 'trunk' || g.solid.tag === 'ward')) return null;
        y = g.y + LOCAL.restEps;
      }
      const t = { x, y, z };
      if (!ph.isFree(this.bounds(h, t)) || this.inHazard(this.bounds(h, t))) return null;
      if (!this.sweepClear(from.x, from.z, x, z, Math.max(from.y, y), h)) return null;
      return t;
    };
    let p: Vec3 = { ...this.pos };
    const order = bodies
      .map((b) => ({ b, over: BODY_R + b.r - Math.hypot(p.x - b.x, p.z - b.z) }))
      .filter((o) => o.over > 0)
      .sort((a, b) => b.over - a.over);
    for (const { b } of order) {
      const dx = p.x - b.x;
      const dz = p.z - b.z;
      const d = Math.hypot(dx, dz);
      const need = BODY_R + b.r + REVEAL_SKIN;
      if (d >= need - REVEAL_SKIN) continue; // (cleared by an earlier push)
      let n: { x: number; z: number };
      if (d > 1e-6) n = { x: dx / d, z: dz / d };
      else {
        const f = forwardFromYaw(this.yaw);
        n = { x: -f.x, z: -f.z }; // (dead centre: his own side is behind him)
      }
      const perp = Math.sqrt(Math.max(0, need * need - d * d));
      const tries = [
        { x: b.x + n.x * need, z: b.z + n.z * need }, // outward: the overlap + the skin
        { x: p.x - n.z * perp, z: p.z + n.x * perp },
        { x: p.x + n.z * perp, z: p.z - n.x * perp },
      ];
      let got: Vec3 | null = null;
      for (const t of tries) {
        const v = valid(p, t.x, t.z);
        if (v && clearOf(v, b) && Math.hypot(v.x - b.x, v.z - b.z) >= need - 1e-6) {
          got = v;
          break;
        }
      }
      if (!got) {
        // the nearest valid pose on his own side of this body (the half-plane (q − b)·n ≥ 0), within `need` of him
        search: for (let r = 0.05; r <= need + 1e-9; r += 0.05) {
          const k = Math.max(8, Math.round((2 * Math.PI * r) / 0.05));
          for (let i = 0; i < k; i++) {
            const a = (i / k) * Math.PI * 2;
            const x = p.x + Math.cos(a) * r;
            const z = p.z + Math.sin(a) * r;
            if ((x - b.x) * n.x + (z - b.z) * n.z < 0) continue;
            if (Math.hypot(x - b.x, z - b.z) < need - 1e-6) continue;
            const v = valid(p, x, z);
            if (v && clearOf(v, b)) {
              got = v;
              break search;
            }
          }
        }
      }
      if (!got) return null; // (no valid pose: the ordinary separation / unwedge timer take it)
      p = got;
    }
    return clearOf(p) ? p : null;
  }

  unwedgeTarget(stored: Vec3 | null): Vec3 | null {
    const ph = this.ctx.physics;
    const clear = (at: Vec3): Vec3 | null => {
      const g = ph.groundHeight(at.x, at.z, at.y + MOVE.stepHeight);
      if (!Number.isFinite(g.y) || at.y - g.y > MOVE.snapDown + 0.05) return null;
      const p = { x: at.x, y: g.y + LOCAL.restEps, z: at.z };
      if (arriveOnCap(ph, p.x, p.y, p.z, BODY_R, STAND_HEIGHT)) return null; // (#470 gate B: arriving on a slideTop cap — no grounding, no landing; the shared exit takes it)
      const b = this.bounds(STAND_HEIGHT, p);
      if (!ph.isFree(b) || this.inHazard(b) || this.occupied(p, STAND_HEIGHT)) return null;
      const w = ph.waterAt(p.x, p.z);
      if (w && w.depth >= MOVE.shallowDepth && p.y < w.surfaceY) return null;
      return p;
    };
    // (v4.4: every rollback is a CONTINUOUS sweep of the real body, and never longer than 1.5 m — the cached pose too)
    const swept = (to: Vec3) =>
      Math.hypot(to.x - this.pos.x, to.z - this.pos.z) <= 1.5 + 1e-9 && this.sweepClear(this.pos.x, this.pos.z, to.x, to.z, Math.max(this.pos.y, to.y), STAND_HEIGHT);
    if (stored) {
      const v = clear(stored);
      if (v && swept(v)) return v;
    }
    for (let r = 0.1; r <= 1.5 + 1e-9; r += 0.1) {
      const n = Math.max(8, Math.round((2 * Math.PI * r) / 0.1));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const v = clear({ x: this.pos.x + Math.cos(a) * r, y: this.pos.y, z: this.pos.z + Math.sin(a) * r });
        if (v && swept(v)) return v;
      }
    }
    return null;
  }

  /** One idle physics step from `p` (standing body, zero velocity, grounded) leaves it within the rest epsilon. */
  settles(p: Vec3, ph: SimContext['physics']): boolean {
    const body = { pos: { ...p }, vel: { x: 0, y: 0, z: 0 }, radius: BODY_R, height: STAND_HEIGHT };
    // (#470: a slideTop cap ANYWHERE under the full footprint — the shared downward probe: never a place to put him)
    if (onCap(ph, p, BODY_R, STAND_HEIGHT)) return false;
    ph.moveAndCollide(body, FIXED_DT, { wasGrounded: true, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
    return Math.abs(body.pos.y - p.y) <= LOCAL.restEps + 0.002 && Math.hypot(body.pos.x - p.x, body.pos.z - p.z) <= 0.002;
  }

  /**
   * placeOnGround with a bound (M-RETURN): the footprint placement raises the feet to the highest terrain under its
   * corners — unbounded, so a pose beside a cliff would land on its top. Null when it would lift the feet more than
   * MOVE.stepHeight above `c` (the footprint straddles a wall: rejected, not raised).
   */
  placeBounded(c: Vec3, ph: SimContext['physics']): Vec3 | null {
    const p = { ...c };
    placeOnGround(ph, p, BODY_R);
    // (the lift is measured from the ground under the CENTRE — an authored pose below the ground still rises onto it)
    return p.y - this.centreGround(c, ph) > MOVE.stepHeight + 1e-9 ? null : p;
  }

  /** The feet height on the ground under the centre of `c` (reach 1.5 m up, as placeOnGround), never below `c`. */
  centreGround(c: Vec3, ph: SimContext['physics']): number {
    const g = ph.groundHeight(c.x, c.z, c.y + 1.5).y;
    return Math.max(c.y, g + 0.01);
  }

  isSafeSpot(pos: Vec3): boolean {
    return this.isSafeSpotIn(this.ctx.physics, pos);
  }

  private isSafeSpotIn(ph: SimContext['physics'], pos: Vec3): boolean {
    return this.safePose(ph, pos) !== null;
  }

  /**
   * The SETTLED pose physics would rest the standing body at near `pos` (five-point footprint support + resting epsilon),
   * if it is safe ground there; else null (review B1). Safe means: the standing body is free and inside the level
   * bounds; it is supported by static ground — a box top under the centre (never a box edge), or continuous walkable
   * terrain (centre normal ≥ safeNormalY, every footprint sample within safeSlopeDrop); its feet are dry (above any water);
   * and, inflated by hazardMargin horizontally, it overlaps no 'deepWater' / 'killVolume' zone AT THAT SETTLED HEIGHT.
   */
  safePose(ph: SimContext['physics'], pos: Vec3): Vec3 | null {
    const r = BODY_R * 0.9;
    const from = pos.y + 0.1;
    const samples = [[0, 0], [-r, -r], [r, -r], [-r, r], [r, r]].map(([dx, dz]) => ph.groundHeight(pos.x + dx, pos.z + dz, from));
    let top = samples[0];
    for (const g of samples) if (g.y > top.y) top = g;
    if (!Number.isFinite(top.y) || Math.abs(top.y - pos.y) > 0.3) return null;
    const centre = samples[0];
    if (top.solid) {
      if (!isStatic(ph.level, top.solid) || noParkour(top.solid)) return null; // (NOTREE / WARD: never a return pose on one)
      if (centre.y < top.y - 0.05) return null; // standing on a box edge with the centre unsupported
      for (const g of samples) if (g.y < top.y - 0.3) return null;
    } else {
      if (ph.terrain.normal(pos.x, pos.z).y < MOVE.safeNormalY) return null;
      for (const g of samples) if (g.y < top.y - MOVE.safeSlopeDrop) return null;
    }
    for (const g of samples) if (g.solid && g.y >= top.y - 0.05 && !isStatic(ph.level, g.solid)) return null;
    const settled = { x: pos.x, y: top.y + LOCAL.restEps, z: pos.z };
    const b = this.bounds(STAND_HEIGHT, settled);
    if (!ph.isFree(b)) return null;
    if (onCap(ph, settled, BODY_R, STAND_HEIGHT)) return null; // (#470: the shared full-footprint cap probe)
    const lb = ph.level.bounds;
    if (b.min.x < lb.min.x || b.max.x > lb.max.x || b.min.z < lb.min.z || b.max.z > lb.max.z || b.min.y < lb.min.y || b.max.y > lb.max.y) return null;
    const m = MOVE.hazardMarginXZ;
    const wide: Box3 = { min: { x: b.min.x - m, y: b.min.y - MOVE.hazardMarginY, z: b.min.z - m }, max: { x: b.max.x + m, y: b.max.y, z: b.max.z + m } };
    if (ph.inZone(wide, 'deepWater') || ph.inZone(wide, 'killVolume')) return null;
    // dry feet: water matters only when the feet are in it (bridges and stepping stones over a river are dry ground;
    // a hazard return never puts you back into water, not even wadeable water next to a hazard)
    const w = ph.waterAt(settled.x, settled.z);
    if (w && settled.y <= w.surfaceY + 0.02) return null;
    return settled;
  }

  /** Ground support right now (spawn, respawn, teleport): grounded state without waiting for a physics step. */
  /** #470: does the idle physics step from where he is stop his full footprint on a slideTop cap (core's `capStop`)?
   *  Placements only (a reset, a return): never per step. */
  private capUnderFootprint(ph: SimContext['physics']): boolean {
    return onCap(ph, this.pos, BODY_R, this.height); // (#470: the shared full-footprint cap probe)
  }

  private resolveSupport(ph: SimContext['physics']): void {
    // the same footprint physics stands on (centre + corners at 0.9 R), not just the centre height (slopes)
    const r = BODY_R * 0.9;
    let top = -Infinity;
    let solid: Solid | null = null;
    for (const [dx, dz] of [[0, 0], [-r, -r], [r, -r], [-r, r], [r, r]]) {
      const g = ph.groundHeight(this.pos.x + dx, this.pos.z + dz, this.pos.y + 0.05);
      if (g.y > top) {
        top = g.y;
        solid = g.solid;
      }
    }
    if ((noParkour(solid) && top >= this.pos.y - 0.05) || this.capUnderFootprint(ph)) {
      // NOTREE: a placement (teleport, respawn, resume, a return) onto a trunk top is no support — not grounded, no jumps
      // restored from it; the next step sheds him off. (#470: the same for a slideTop cap anywhere under his FULL
      // footprint, between the five samples too — the idle physics step's `capStop`)
      this.airJumpAvailable = false;
      this.airDashAvailable = false;
      return;
    }
    if (top >= this.pos.y - 0.05 && top <= this.pos.y + 0.05) {
      this.grounded = true;
      this.groundSolid = solid;
      this.clearSteep();
      this.mode = 'ground';
      this.heldUpT = 0; // (LIP-SLIDE: every mode change clears the held-up time)
      this.modeTime = 0;
      this.airJumpAvailable = true;
      this.airDashAvailable = true;
    this.airPhaseLeft = PHASE_V51.airSteps; // (v5.1: the air steps come back with the air dash)
    }
  }

  // ------------------------------------------------------------------ transitions
  private setMode(m: MotorMode): void {
    if (m !== 'wallRun') this.activeRunLine = null;
    if (m !== 'dodge') this.autoRoll = false;
    if (m !== 'air') this.clearSteep(); // a dash, hit, death, attachment or landing ends the steep slide (S3)
    if (this.mode !== m) {
      this.mode = m;
      this.modeTime = 0;
      this.heldUpT = 0; // (LIP-SLIDE: a held-up stretch never carries across a mode change)
    }
  }

  private emitJump(kind: JumpKind): void {
    this.lastJump = kind;
    this.jumpAir = true;
    this.takeoffTick = kind !== 'wall' || this.mode !== 'climb'; // (a climb leap stays attached)
    this.runAir = false;
    this.runFromGround = false;
    this.ctx.events.emit('jump', { id: this.id, pos: { ...this.pos }, kind });
  }

  private emitWallContact(n: Vec3): void {
    const p = { x: this.pos.x - n.x * BODY_R, y: this.pos.y + this.height * 0.6, z: this.pos.z - n.z * BODY_R };
    this.ctx.events.emit('wallContact', { id: this.id, pos: p, normal: { ...n } });
  }

  private jump(speed: number, kind: JumpKind, cut: boolean): void {
    this.vel.y = speed;
    this.runUpEligible = kind === 'ground';
    this.jumpPending = false;
    this.canCoyote = false;
    this.jumpCutArmed = cut;
    this.grounded = false;
    this.crawling = false;
    this.setMode('air');
    this.emitJump(kind);
  }

  private wallJump(n: Vec3, solid: Solid | null, k: Ctl, kind: JumpKind = 'wall'): void {
    const vn = dotXZ(this.vel, n);
    // tangential speed kept; normal speed replaced by the push-off (climb / ledge jumps away — wall contacts KICK)
    const away = MOVE.wallJumpAway;
    this.vel.x = this.vel.x - n.x * vn + n.x * away;
    this.vel.z = this.vel.z - n.z * vn + n.z * away;
    this.vel.y = MOVE.wallJumpUp;
    this.lockT = MOVE.wallJumpLock;
    this.lockN = { ...n };
    const into = -dotXZ(k.wish, n);
    if (into > 0) {
      k.wish = { x: k.wish.x + n.x * into, y: 0, z: k.wish.z + n.z * into };
      k.wishMag = lenXZ(k.wish);
    }
    if (solid) this.markWall(solid, n, 'jump');
    this.flow();
    this.yaw = yawOf(this.vel);
    this.sinceWallKick = 0; // every jump off a wall (climb leap, ledge / eave jump-away) opens combat's drop window
    // (no double-jump refill from any wall: plan §10.4 / review B2)
    this.lastWallSolid = solid;
    this.lastWallN = { ...n };
    this.wallCoyoteT = Infinity;
    this.jumpPending = false;
    this.canCoyote = false;
    this.jumpCutArmed = false;
    this.leapT = 0;
    this.climbZone = false;
    this.grounded = false;
    this.setMode('air');
    this.emitJump(kind);
  }

  private leaveGround(): void {
    this.jumpAir = false;
    this.runAir = false;
    this.fallT = 0;
    this.setMode('air');
    // stepping onto a too-steep slope is not leaving ground, and a toe on a sliver was never standing: no coyote jump
    this.canCoyote = !this.steepN && this.stood;
    this.airTime = 0;
    this.crawling = false;
    this.tryStand();
  }

  /** Natural detach (wall ended, run over, stick released): wall coyote starts. */
  private leaveWall(n: Vec3): void {
    if (this.mode === 'wallRun') this.flow(); // the end of a wall run
    this.wallCoyoteT = 0;
    this.lastWallN = { ...n };
    this.lastWallSolid = this.attachSolid;
    this.canCoyote = false;
    this.leapT = 0;
    this.climbZone = false;
    this.setMode('air');
  }

  /** C: deliberate let-go from any attached mode — no wall coyote, nothing re-attaches for ledgeRegrabDelay. */
  private letGo(n: Vec3, k: Ctl): void {
    const zone = this.climbZone;
    this.leaveWall(n);
    this.vineN = { ...n };
    this.vineCd = LOCAL.vineGrabPause;
    this.wallCoyoteT = Infinity;
    this.attachCd = MOVE.ledgeRegrabDelay;
    this.ledge = null;
    this.vel.x = zone ? 0 : n.x * 0.5;
    this.vel.z = zone ? 0 : n.z * 0.5;
    if (this.vel.y > 0) this.vel.y = 0;
    return this.airMove(k);
  }

  private land(): void {
    const impact = Math.max(0, this.lastImpactY);
    if (impact >= LOCAL.minLandImpact) this.ctx.events.emit('land', { id: this.id, pos: { ...this.pos }, impact });
    this.res.landImpact = impact;
    const w = this.ctx.physics.waterAt(this.pos.x, this.pos.z);
    if (w && this.pos.y <= w.surfaceY + 0.02) {
      this.swimCalmT = 0;
      this.swimRestored = false;
    }
    this.jumpCutArmed = false;
    this.lastJump = null;
    this.canCoyote = false;
    // only a STANDABLE landing refreshes the budget: at once after a real landing (vertical speed absorbed), else
    // after standTicks ≥ 2 grounded steps on standable support (groundTick) — never from a toe on a sliver
    this.standTicks = 0;
    this.stood = false;
    if (impact >= LOCAL.minLandImpact && this.standable(this.pos)) {
      this.standTicks = 2;
      this.stood = true;
      this.standRefresh();
    }
    this.leapT = 0;
    this.footT = 0;
    if (impact > MOVE.hardLandSpeed) this.landT = MOVE.landTime;
  }

  private startSlide(): void {
    const v = unitXZ(this.vel);
    this.slideYaw = lenXZ(v) > 0 ? yawOf(v) : this.yaw;
    const sp = this.speedXZ();
    const boosted = Math.max(sp, Math.min(MOVE.slideMaxSpeed, sp * MOVE.slideBoost));
    const dir = forwardFromYaw(this.slideYaw);
    this.vel.x = dir.x * boosted;
    this.vel.z = dir.z * boosted;
    this.slideT = 0;
    this.crawling = false;
    this.sneakPressT = Infinity;
    this.crouch();
    this.setMode('slide');
  }

  private startDodge(k: Ctl): void {
    const fwd = forwardFromYaw(this.yaw);
    const wasCrouched = this.crouched;
    this.autoRoll = false;
    // Latch stealth roll at start: crouched + no enemy actively alerted. If noticed mid-roll, finishes as it began.
    this.stealthRoll = wasCrouched && !this.enemiesAlerted;
    if (this.stealthRoll) {
      this.stealthCrouchHold = true;
      this.sneakSuppressed = false;
      this.stealthRollCd = STEALTH_ROLL_COOLDOWN;
      this.stealthRollBuf = 0;
    } else if (this.enemiesAlerted) {
      this.stealthCrouchHold = false;
      this.sneakSuppressed = true;
      (k.input as { clearSneak?: () => void }).clearSneak?.();
    }
    this.crouchSprinting = false;
    this.dashDir = k.wishMag > 0.1 ? unitXZ(k.wish) : { x: -fwd.x, y: 0, z: -fwd.z }; // no input: back-step
    if (k.wishMag > 0.1) this.yaw = yawOf(this.dashDir);
    this.dodgeCd = MOVE.dodgeCooldown;
    this.dodgeSerial++;
    this.crawling = false;
    this.skimming = false;
    this.d = FREE; // the cancelled action's drive / impulses must not move this tick (review R-a)
    k.d = FREE;
    this.crouch();
    this.denseBurst = this.denseAt;
    this.setMode('dodge');
    this.res.dodgeStarted = true;
    this.ctx.events.emit('dodge', { id: this.id, pos: { ...this.pos }, dir: { ...this.dashDir }, air: false });
  }

  /** Point-to-segment horizontal distance for checking linear ground tells (fireLine, rushLane, chain). */
  private segDistXZ(px: number, pz: number, a: Vec3, b: Vec3): number {
    const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz;
    if (l2 < 1e-6) return Math.hypot(px - a.x, pz - a.z);
    const t = clamp(((px - a.x) * dx + (pz - a.z) * dz) / l2, 0, 1);
    return Math.hypot(px - (a.x + dx * t), pz - (a.z + dz * t));
  }

  /** True if (px, pz) lies inside any active groundTell (burning fireRing, fireCage, fireDisc, meteor/rain, fireLine, etc.). */
  private inGroundTell(px: number, pz: number): boolean {
    if (this.groundTells.length === 0) return false;
    const now = this.time;
    this.groundTells = this.groundTells.filter((g) => g.until >= now);
    for (const g of this.groundTells) {
      const pad = BODY_R + 0.2;
      if (g.b) {
        if (this.segDistXZ(px, pz, g.a, g.b) <= (g.halfWidth || g.radius || 1.2) + pad) return true;
      } else {
        const rad = g.radius > 0 ? g.radius : 1.5;
        if (Math.hypot(px - g.a.x, pz - g.a.z) <= rad + pad) return true;
      }
    }
    return false;
  }

  /** Automatic parkour roll on landing from ≥ LOCAL.autoRollMinFall (5 m): checks full safe distance ahead so it never
   *  rolls over an edge, into water/killVolume, a wall, an enemy, a burning/marked groundTell, or out of a battle ground.
   *  Stationary landings require the whole length clear (skip, never shorten, on small ledges/roofs). */
  private tryAutoRoll(k: Ctl): boolean {
    const steering = k.wishMag > 0.1;
    const moving = steering || lenXZ(this.vel) > 0.5;
    const dir = steering ? unitXZ(k.wish) : lenXZ(this.vel) > 0.5 ? unitXZ(this.vel) : forwardFromYaw(this.yaw);
    const speed = moving
      ? clamp(Math.max(this.speedXZ(), LOCAL.autoRollMinSpeed), LOCAL.autoRollMinSpeed, MOVE.sprintSpeed)
      : LOCAL.autoRollStillSpeed;
    const fullDist = speed * LOCAL.autoRollTime;
    const ph = this.ctx.physics;
    const battles = (ph.level.battles ?? []).filter((b) =>
      b.ground?.some((box) => this.pos.x >= box.min.x && this.pos.x <= box.max.x && this.pos.z >= box.min.z && this.pos.z <= box.max.z)
    );
    let safe = 0;
    let curY = this.pos.y;
    const step = 0.25;
    const checkTo = fullDist + BODY_R;
    const steps = Math.max(1, Math.ceil(checkTo / step));
    for (let i = 1; i <= steps; i++) {
      const s = Math.min(checkTo, i * step);
      const px = this.pos.x + dir.x * s;
      const pz = this.pos.z + dir.z * s;
      const g = ph.groundHeight(px, pz, curY + MOVE.stepHeight);
      if (!Number.isFinite(g.y)) break;
      if (curY - g.y > 0.6 || g.y - curY > MOVE.stepHeight) break;
      if (noParkour(g.solid)) break;
      if (!g.solid && ph.terrain.normal(px, pz).y < STEEP_NY) break;
      const cBox = this.bounds(CROUCH_HEIGHT, { x: px, y: g.y + 0.04, z: pz });
      if (!ph.isFree(cBox)) break;
      if (ph.inZone(cBox, 'deepWater') || ph.inZone(cBox, 'killVolume')) break;
      const w = ph.waterAt(px, pz);
      if (w && w.depth > 0.25) break;
      if (this.inGroundTell(px, pz)) break;
      if (battles.length > 0 && battles.some((b) => !b.ground?.some((box) => px >= box.min.x + BODY_R && px <= box.max.x - BODY_R && pz >= box.min.z + BODY_R && pz <= box.max.z - BODY_R))) break;
      let hitEnemy = false;
      for (const a of this.ctx.actors) {
        if (a.id === this.id || a.kind === 'player' || !a.alive()) continue;
        if (Math.abs(a.pos.y - g.y) > 1.8) continue;
        if (Math.hypot(a.pos.x - px, a.pos.z - pz) <= BODY_R + 0.65) { hitEnemy = true; break; }
      }
      if (hitEnemy) break;
      curY = g.y;
      safe = Math.min(fullDist, s - BODY_R);
    }
    // Check standing clearance at the final resting spot
    if (safe >= LOCAL.autoRollMinLen) {
      const fx = this.pos.x + dir.x * safe, fz = this.pos.z + dir.z * safe;
      const fg = ph.groundHeight(fx, fz, curY + MOVE.stepHeight);
      if (!Number.isFinite(fg.y) || !ph.isFree(this.bounds(STAND_HEIGHT, { x: fx, y: fg.y + 0.04, z: fz }))) safe = 0;
    }
    // Stationary landing on a small place (0.8 m ledge, 3×3 m roof): skip rather than shorten if full length isn't clear
    if (!moving && safe < fullDist - 0.05) return false;
    if (safe < LOCAL.autoRollMinLen) return false;
    this.autoRoll = true;
    this.autoRollSpeed = speed;
    this.autoRollDur = clamp(safe / speed, LOCAL.autoRollMinLen / speed, LOCAL.autoRollTime);
    this.dashDir = { ...dir };
    this.yaw = yawOf(dir);
    this.crawling = false;
    this.skimming = false;
    this.landT = 0; // replaces the hard-landing stagger/anim
    this.crouch();
    this.denseBurst = this.denseAt;
    this.dodgeInvulnerable = false;
    this.setMode('dodge');
    this.ctx.events.emit('dodge', { id: this.id, pos: { ...this.pos }, dir: { ...this.dashDir }, air: false });
    return true;
  }

  /** Air dash: horizontal along the move input, else away from `wallN` (when on a wall), else facing. */
  private startAirDash(k: Ctl, wallN: Vec3 | null): void {
    // the raw stick, except during a kick's flight off a PLAIN wall: a dash cannot bring the body straight back onto the
    // sheer face it just kicked off (the height budget); back onto a climbable face is fine (climbing is the way up)
    const plainFlight = this.lockT > 0 && this.sinceWallKick <= LOCAL.kickFlight + EPS && !this.lastWallSolid?.climbable;
    const raw = !plainFlight && k.rawWish && lenXZ(k.rawWish) > 0.1 ? k.rawWish : null;
    this.dashDir = raw ? unitXZ(raw) : k.wishMag > 0.1 ? unitXZ(k.wish) : wallN ? { x: wallN.x, y: 0, z: wallN.z } : forwardFromYaw(this.yaw);
    this.yaw = yawOf(this.dashDir);
    this.airDashAvailable = false;
    this.runUpEligible = false;
    this.dodgeCd = MOVE.dodgeCooldown;
    this.dodgeSerial++;
    this.d = FREE;
    k.d = FREE;
    this.jumpCutArmed = false;
    this.wallCoyoteT = Infinity; // a dash cancels the wall coyote
    this.leapT = 0;
    this.climbZone = false;
    this.grounded = false;
    this.denseBurst = this.denseAt;
    this.setMode('airDash');
    this.res.dodgeStarted = true;
    this.ctx.events.emit('dodge', { id: this.id, pos: { ...this.pos }, dir: { ...this.dashDir }, air: true });
  }

  // ------------------------------------------------------------------ helpers
  private groundRun(k: Ctl): void {
    const { d } = k;
    const dt = this.ctx.dt;
    const strafing = d.faceYaw !== undefined && !this.sprintHeld && d.snapYaw === undefined;
    // STEP (charge pose, user: "once charged … step slower while holding the pose"): a directive maxSpeed at or below
    // walk speed is a crisp step — up to the cap / down to rest at ≥ COMBAT.chargeStepAccel, any direction at the cap,
    // the body held on faceYaw; MOVE.strafeSpeed is ignored (the cap is lower)
    if (d.maxSpeed !== undefined && d.maxSpeed <= MOVE.walkSpeed + 1e-9 && !d.setVelXZ && !this.crouched) {
      if (strafing) this.yaw = dampAngle(this.yaw, d.faceYaw!, MOVE.faceTurnRate, dt);
      const moving = k.wishMag > 0.01 && d.moveScale > 0;
      const dir = moving ? unitXZ(k.wish) : { x: 0, y: 0, z: 0 };
      const v = moving ? d.maxSpeed * Math.min(1, k.wishMag) * d.moveScale : 0;
      const a = Math.max(COMBAT.chargeStepAccel, MOVE.groundAccel);
      steerXZ(this.vel, dir.x * v, dir.z * v, a * dt);
      if (!strafing) this.turnBody(k, false, d.snapYaw !== undefined, false); // (the charge step: no keyboard grace)
      return;
    }
    let top: number = this.crouchSprinting ? LOCAL.crouchSprintSpeed : this.crouched ? MOVE.sneakSpeed : this.sprintHeld ? MOVE.sprintSpeed : d.faceYaw !== undefined ? MOVE.strafeSpeed : k.wishMag < 0.5 ? MOVE.walkSpeed : MOVE.runSpeed;
    // (dense growth: the crouch and the walk have their own slower speeds; a run is held by denseV)
    if (this.denseK > 0 && (this.crouched || top === MOVE.walkSpeed)) top = lerp(top, this.crouched ? MOVE.dense.sneak : MOVE.dense.walk, this.denseK);
    if (this.wading) top *= MOVE.waterSpeedMul;
    if (d.maxSpeed !== undefined) top = Math.min(top, d.maxSpeed);
    const turnLock = d.snapYaw !== undefined || d.setVelXZ !== undefined;
    if (strafing) this.yaw = dampAngle(this.yaw, d.faceYaw!, MOVE.faceTurnRate, dt);
    if (d.setVelXZ) return;
    const moving = k.wishMag > 0.01 && d.moveScale > 0;
    if (!moving) {
      steerXZ(this.vel, 0, 0, MOVE.groundDecel * dt);
      return;
    }
    const dir = unitXZ(k.wish);
    const mag = Math.min(1, k.wishMag) * d.moveScale;
    const sp = this.speedXZ();
    const along = dotXZ(this.vel, dir);
    const target = top * mag;
    // CARVE at speed: a wish change ≤ carveMaxDeg rotates the velocity toward the stick at sprintTurnRate, speed kept
    const turn = sp > 0.5 ? Math.abs(angleDiff(yawOf(k.wish), yawOf(this.vel))) / DEG : 0;
    const carvable = turn <= MOVE.carveMaxDeg + 1e-9; // (epsilon: exactly carveMaxDeg carves in every orientation)
    if (!this.crouched && !this.wading && !strafing && sp >= MOVE.runSpeed * MOVE.carveMinSpeedFrac && carvable) {
      const vy = yawOf(this.vel);
      const diff = angleDiff(vy, yawOf(k.wish)); // signed, from the velocity heading to the wish
      const ny = vy + clamp(diff, -MOVE.sprintCarveRate * dt, MOVE.sprintCarveRate * dt);
      const spd = this.nextSpeed(sp, target, dt);
      const f = forwardFromYaw(ny);
      this.vel.x = f.x * spd;
      this.vel.z = f.z * spd;
      return this.turnBody(k, strafing, turnLock);
    }
    if (sp > MOVE.skidSpeed && along < -0.5 * sp) this.skidT = LOCAL.skidTime;
    let t = target;
    if (along > target) {
      // above the cap: sneaking / wading / a deliberate walk-magnitude stick brake normally; a released sprint brakes
      // firmly; momentum from a slide, wall run or wall jump bleeds slowly
      if (this.crouched || this.wading || target < MOVE.runSpeed * 0.9) {
        steerXZ(this.vel, dir.x * target, dir.z * target, MOVE.groundDecel * dt);
        return this.turnBody(k, strafing, turnLock);
      }
      // (flow window: a parkour chain keeps its speed — the bleed pauses; a released sprint still brakes)
      const bleed = this.sprintBrake ? MOVE.sprintReleaseDecel : this.flowT > 0 ? 0 : MOVE.overspeedDecel;
      t = Math.max(target, Math.min(along, sp - bleed * dt));
    } else if (this.sprintBrake) this.sprintBrake = false;
    // the gentle sprint ramp only while the wish is roughly ahead; a reversal (> carveMaxDeg) brakes at groundAccel
    const accel = carvable && t > MOVE.runSpeed && sp >= MOVE.runSpeed * 0.98 ? MOVE.sprintAccel : MOVE.groundAccel;
    steerXZ(this.vel, dir.x * t, dir.z * t, accel * dt);
    this.turnBody(k, strafing, turnLock);
  }

  /** Speed magnitude toward `target`: up at groundAccel (sprintAccel above run speed), down per the brake rules. */
  private nextSpeed(sp: number, target: number, dt: number): number {
    if (sp < target) return Math.min(target, sp + (sp >= MOVE.runSpeed * 0.98 ? MOVE.sprintAccel : MOVE.groundAccel) * dt);
    if (target < MOVE.runSpeed * 0.9) return Math.max(target, sp - MOVE.groundDecel * dt);
    const rate = this.sprintBrake ? MOVE.sprintReleaseDecel : this.flowT > 0 ? 0 : MOVE.overspeedDecel;
    const v = Math.max(target, sp - rate * dt);
    if (v <= target + 1e-9) this.sprintBrake = false;
    return v;
  }

  private turnBody(k: Ctl, strafing: boolean, turnLock: boolean, graceOk = true): void {
    if (!strafing && k.d.allowTurn && !turnLock && this.speedXZ() > 0.5) {
      const target = graceOk && this.kbFaceYaw !== null ? this.kbFaceYaw : yawOf(this.vel);
      const damped = dampAngle(this.yaw, target, this.sprintHeld ? MOVE.sprintCarveRate : MOVE.turnRate, this.ctx.dt);
      if (!this.digital) this.yaw = damped;
      else {
        // KEYBOARD (M-8DIR): at least a constant-rate turn onto the heading — the exponential tail (a slow swing into
        // the last few degrees of a 45° step) is what made the 8 directions feel soft; never overshoots
        const diff = angleDiff(this.yaw, target);
        const lin = Math.sign(diff) * Math.min(Math.abs(diff), LOCAL.keyTurnRate * this.ctx.dt);
        const dmp = angleDiff(this.yaw, damped);
        this.yaw += Math.abs(lin) > Math.abs(dmp) ? lin : dmp;
      }
    }
  }

  /**
   * KEYBOARD 8-WAY (M-8DIR 2, user: "8 directional movements for when two directions are pressed at once"). The input is
   * NEVER changed: propulsion, steering and every decision use the keys held now. Digital input only (move components
   * exactly 0 / ±1, or ±√½ after core's normalisation) gets the FACING rules: a linear LOCAL.keyTurnRate turn (turnBody),
   * and a FACING-ONLY release grace — one key of a held diagonal released: the facing holds the diagonal for
   * LOCAL.keyReleaseGrace (no swing toward the cardinal); the second released inside it: the body brakes as always and
   * its facing stays on the diagonal until it stops or a key is held again; the grace expires with a key still held:
   * the facing turns to the heading. A fresh key press, analog input, death and reset() cancel it.
   */
  private keyboard8(input: InputState, live: boolean, dt: number): void {
    const m = input.move;
    const on = (v: number) => Math.abs(v) < 1e-9 || Math.abs(Math.abs(v) - 1) < 1e-9 || Math.abs(Math.abs(v) - Math.SQRT1_2) < 1e-6;
    const digital = live && on(m.x) && on(m.y) && (Math.abs(m.x) < 1e-9 || Math.abs(m.y) < 1e-9 || Math.abs(Math.abs(m.x) - Math.abs(m.y)) < 1e-6);
    this.digital = digital && (Math.abs(m.x) > 1e-9 || Math.abs(m.y) > 1e-9);
    if (!digital) return this.clearKeyboard();
    const cur = { x: Math.sign(Math.round(m.x * 2)), y: Math.sign(Math.round(m.y * 2)) };
    const prev = this.kbPrev;
    this.kbPrev = cur;
    const g = this.kbGraceDir;
    const none = cur.x === 0 && cur.y === 0;
    const oneKey = (c: { x: number; y: number }) => (c.x === 0) !== (c.y === 0);
    const within = (c: { x: number; y: number }, d: { x: number; y: number }) => (c.x === 0 || c.x === d.x) && (c.y === 0 || c.y === d.y);
    const noNewKey = !!prev && within(cur, prev); // (a FRESH press cancels the grace)
    // (M-8DIR 3: never in the air — airborne facing stays on its velocity-based path, exactly as on main)
    if (!this.grounded) {
      this.kbGraceT = 0;
      this.kbStopHold = false;
      this.kbFaceYaw = null;
      return;
    }
    let hold = false;
    // (both released inside the grace: the facing stays until the body has STOPPED or a key is held again)
    if (this.kbStopHold) hold = none && this.speedXZ() > 0.05;
    else if (this.kbGraceT > 0) {
      this.kbGraceT -= dt;
      if (none && noNewKey) this.kbStopHold = hold = true;
      else if (oneKey(cur) && within(cur, g) && noNewKey && this.kbGraceT > 1e-9) hold = true;
      else this.kbGraceT = 0;
    } else if (prev && prev.x !== 0 && prev.y !== 0 && oneKey(cur) && within(cur, prev)) {
      this.kbGraceDir = { ...prev };
      this.kbGraceT = LOCAL.keyReleaseGrace;
      // LATCH a WORLD-SPACE heading (M-8DIR 3): the diagonal the body was moving along — a camera turning afterwards
      // never rotates a body nobody is steering
      this.kbFaceYaw = this.speedXZ() > 0.5 ? yawOf(this.vel) : this.yaw;
      hold = true;
    }
    if (!hold) {
      this.kbStopHold = false;
      this.kbFaceYaw = null;
    }
  }

  private clearKeyboard(): void {
    this.kbPrev = null;
    this.kbGraceT = 0;
    this.kbStopHold = false;
    this.kbFaceYaw = null;
  }

  private airControl(k: Ctl): void {
    const { d } = k;
    const dt = this.ctx.dt;
    const strafing = d.faceYaw !== undefined && !this.sprintHeld && d.snapYaw === undefined;
    if (strafing) this.yaw = dampAngle(this.yaw, d.faceYaw!, MOVE.faceTurnRate, dt);
    if (d.setVelXZ) return;
    // a kick's flight (kickFlight, plan §10.4): the push away from the wall is not steered — air control acts on the
    // along-wall component only (withholds control; never adds speed)
    const flight = this.lockT > 0 && this.sinceWallKick <= LOCAL.kickFlight + EPS;
    const pushN = flight ? dotXZ(this.vel, this.lockN) : 0;
    if (flight && pushN > 0) {
      this.vel.x -= this.lockN.x * pushN;
      this.vel.z -= this.lockN.z * pushN;
    }
    this.airSteer(k, dt);
    if (flight && pushN > 0) {
      const now = dotXZ(this.vel, this.lockN);
      this.vel.x += this.lockN.x * (pushN - now);
      this.vel.z += this.lockN.z * (pushN - now);
    }
    if (!strafing && d.allowTurn && d.snapYaw === undefined && this.speedXZ() > 0.5) this.yaw = dampAngle(this.yaw, yawOf(this.vel), MOVE.turnRate, dt);
  }

  private airSteer(k: Ctl, dt: number): void {
    const { d } = k;
    const moving = k.wishMag > 0.01 && d.moveScale > 0;
    if (!moving) {
      steerXZ(this.vel, 0, 0, MOVE.airDecel * dt);
      return;
    }
    let top: number = this.sprintHeld ? MOVE.sprintSpeed : d.faceYaw !== undefined ? MOVE.strafeSpeed : MOVE.runSpeed;
    if (d.maxSpeed !== undefined) top = Math.min(top, d.maxSpeed);
    const dir = unitXZ(k.wish);
    const along = dotXZ(this.vel, dir);
    const target = Math.max(top * Math.min(1, k.wishMag) * d.moveScale, along); // never brakes momentum along the input
    steerXZ(this.vel, dir.x * target, dir.z * target, MOVE.airAccel * dt);
  }

  /** THE DOOR-LINE NUDGE, applied once per nudged step AFTER the motor's own step (the Lead's rule): whatever his input,
   *  mode or scripted path (a mantle, a hang, a roll, a wall run, the air), the step ends at least GATE_NUDGE_SPEED · dt
   *  further along the axis than it began; only the world stops it (a collision-checked move). It is a displacement, not
   *  a velocity: his velocity and his facing are untouched, so nothing carries on after the last nudged step, nothing
   *  turns where his next attack goes, and a motion already faster along the axis (a wall run) is kept as it is. Across
   *  the axis nothing changes; nothing is damaged, staggered or cancelled. `before` is his position before the step. */
  nudgeDisplace(ctx: SimContext, before: Vec3): void {
    const n = this.gateNudge;
    if (!n || this.mode === 'dead') return;
    const along = (this.pos.x - before.x) * n.x + (this.pos.z - before.z) * n.z;
    const need = GATE_NUDGE_SPEED * ctx.dt - along;
    if (need <= 1e-6) return;
    const onFloor = this.mode === 'ground' || this.mode === 'slide';
    const body = { pos: this.pos, vel: { x: (n.x * need) / ctx.dt, y: 0, z: (n.z * need) / ctx.dt }, radius: BODY_R, height: this.height };
    ctx.physics.moveAndCollide(body, ctx.dt, { wasGrounded: onFloor, stepHeight: onFloor ? MOVE.stepHeight : 0, snapDown: onFloor ? MOVE.snapDown : 0 });
    // the wall-attached modes hold onto a face: moved off it (away from it, or along it past its end), his hands no longer
    // reach it — he lets go into the air at once (no regrab for ledgeRegrabDelay), never hanging or clinging on nothing
    // (the movement reviewer's ff3624e blocker: a nudged ledge hang stayed hanging 0.5 m past the wall's end)
    const attached = this.mode === 'ledgeHang' || this.mode === 'climb' || this.mode === 'wallSlide' || this.mode === 'wallRun';
    if (!attached) return;
    const wn = this.mode === 'ledgeHang' ? this.ledge?.normal : this.mode === 'climb' ? this.attachN : (this.wallNormal ?? this.attachN);
    if (!wn) return;
    const reach = BODY_R + 0.2;
    const handY = this.mode === 'ledgeHang' ? this.pos.y + this.height * 0.9 : this.pos.y + this.height * 0.6;
    const from = { x: this.pos.x, y: handY, z: this.pos.z };
    const to = { x: this.pos.x - wn.x * reach, y: handY, z: this.pos.z - wn.z * reach };
    const lowFrom = { x: this.pos.x, y: this.pos.y + this.height * 0.5, z: this.pos.z };
    const lowTo = { x: this.pos.x - wn.x * reach, y: lowFrom.y, z: this.pos.z - wn.z * reach };
    if (ctx.physics.raycast(from, to) || ctx.physics.raycast(lowFrom, lowTo)) return;
    this.leaveWall(wn);
    this.wallCoyoteT = Infinity;
    this.attachCd = MOVE.ledgeRegrabDelay;
    this.nudgeNoAttach = true; // … and nothing re-attaches before he lands
    this.ledge = null;
    this.vel.x = this.vel.z = 0;
    if (this.vel.y > 0) this.vel.y = 0;
    this.setMode('air');
  }

  private move(wasGrounded: boolean): Contacts {
    const d = this.d;
    const free = this.mode === 'ground' || this.mode === 'air' || this.mode === 'slide' || this.mode === 'dodge' || this.mode === 'swim';
    // directive velocities win over the mode's own motion in the free modes (ROOTED stops a roll, a pogo lifts fully)
    if (free && d.setVelXZ && !this.skimming) {
      // skimming: combat drives are ignored (the run keeps its velocity); swimming: capped at swim speed
      let { x, z } = d.setVelXZ;
      const l = Math.hypot(x, z);
      if (this.mode === 'swim' && l > MOVE.swimSpeed) {
        x *= MOVE.swimSpeed / l;
        z *= MOVE.swimSpeed / l;
      }
      // (v4.1: a SPRINT-ATTACK drive is capped at sprint speed on unsupported travel — off a ledge it never outruns a
      //  sprint; other combat impulses are not capped)
      const unsupported = () => {
        // v4.2: the ACTUAL destination's support — the five-point footprint there (what physics stands it on) within
        // snapDown of the feet, not a projected slope allowance (a 0.31–0.5 m deck edge passed that); stairs down
        // (one riser ≤ snapDown under the footprint) stay supported travel
        // (airborne already — off the ledge, descending onto the ground below — is unsupported travel too)
        if (!wasGrounded) return true;
        const dt = this.ctx.dt;
        const fr = BODY_R * 0.9;
        let top = -Infinity;
        for (const [dx, dz] of [[0, 0], [-fr, -fr], [fr, -fr], [-fr, fr], [fr, fr]])
          top = Math.max(top, this.ctx.physics.groundHeight(this.pos.x + x * dt + dx, this.pos.z + z * dt + dz, this.pos.y + 0.05).y);
        return this.pos.y - LOCAL.restEps - top > MOVE.snapDown + 1e-6; // (settled feet: a riser of exactly snapDown is a step)
      };
      if (d.anim?.anim === 'sprintAttack' && l > MOVE.sprintSpeed && unsupported()) {
        x *= MOVE.sprintSpeed / l;
        z *= MOVE.sprintSpeed / l;
      }
      this.vel.x = x;
      this.vel.z = z;
    }
    if (free && d.setVelY !== undefined && !(this.mode === 'swim' && d.setVelY > 0)) {
      this.vel.y = applyGravity(d.setVelY, this.ctx.dt, false, d.gravityScale);
      if (d.setVelY > 0) wasGrounded = false;
    }
    // never walk INTO ground the grounding test below would refuse (re-review S1): a grounded step whose proposed centre
    // is on too-steep terrain loses its uphill component (contour and downhill movement, jumps, box step-ups stay)
    const groundMove = wasGrounded && (this.mode === 'ground' || this.mode === 'slide' || this.mode === 'dodge') && !this.skimming;
    if (groundMove) {
      this.refuseSteepUphill();
      // core stopped a grounded step at too-steep terrain (a terrain "wall": its slope rule): while the body stays
      // where it was stopped and still pushes into it, keep that push stripped, so the body rests there instead of
      // re-accelerating into it every other step (walk ↔ idle treadmill); moving away or turning off releases it
      const bn = this.terrainBlockN;
      if (bn && this.terrainBlockAt) {
        const into = this.vel.x * bn.x + this.vel.z * bn.z;
        const away = Math.hypot(this.pos.x - this.terrainBlockAt.x, this.pos.z - this.terrainBlockAt.z);
        if (into < 0 && away <= LOCAL.terrainBlockRadius && this.height >= this.terrainBlockH - 1e-9) {
          this.vel.x -= bn.x * into;
          this.vel.z -= bn.z * into;
          // input nearly straight into the remembered grade: no residual tangent jitter either (S2); deliberate contour
          // steering (further off the normal) keeps its tangential part
          const w = this.wishDir;
          if (w && -(w.x * bn.x + w.z * bn.z) >= Math.cos(LOCAL.blockStraightDeg * DEG)) this.vel.x = this.vel.z = 0;
        } else this.terrainBlockN = this.terrainBlockAt = null;
      }
    } else this.terrainBlockN = this.terrainBlockAt = null;
    this.slowInDense();
    const body = { pos: this.pos, vel: this.vel, radius: BODY_R, height: this.height };
    if (this.beforeMove && (free || this.mode === 'airDash' || this.mode === 'hurt' || this.mode === 'dead')) this.beforeMove(this.ctx, body, wasGrounded);
    // NOTREE: the height a trunk top held him up (topDebt) is paid back in the air, at least treeDebtRate m/s faster than
    // his own fall, so the top never lengthens a jump (a planted trunk is no stepping stone across a gap)
    let debtV = 0;
    if (this.topDebt > 0 && !wasGrounded && this.vel.y < 0) {
      const dt = this.ctx.dt;
      const extra = Math.min(this.topDebt, Math.max(-this.vel.y, LOCAL.treeDebtRate) * dt);
      debtV = extra / dt;
      this.topDebt -= extra;
      this.vel.y -= debtV;
    }
    this.vPre = { ...this.vel };
    const c = this.ctx.physics.moveAndCollide(body, this.ctx.dt, { wasGrounded, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
    if (debtV && this.vel.y < 0) this.vel.y += debtV; // (the payback is displacement, not a faster fall)
    if (c.grounded && !noParkour(c.groundSolid)) this.topDebt = 0;
    // what a wall cancelled is added back to the pre-collision velocity (impact holds the cancelled components)
    this.vPre.x = this.vel.x + c.impact.x;
    this.vPre.z = this.vel.z + c.impact.z;
    // (NOTREE: the payback is not fall speed — the reported impact is capped at his real fall, as with no trunk)
    this.lastImpactY = c.impact.y < 0 ? Math.max(0, -c.impact.y - debtV) : 0;
    if (this.touchedTop && c.grounded && !noParkour(c.groundSolid) && this.lastImpactY > 0) {
      const drop = Math.max(0, this.airTopY - this.pos.y);
      this.lastImpactY = Math.min(MOVE.maxFallSpeed, Math.sqrt(2 * MOVE.gravity * MOVE.fallGravityMul * drop));
    }
    if (c.grounded && !noParkour(c.groundSolid)) {
      this.airTopY = this.pos.y;
      this.touchedTop = false;
    } else this.airTopY = Math.max(this.airTopY, this.pos.y);
    if (free || this.mode === 'airDash') this.deflectStems(c);
    // core's snap-down grounds a body that was grounded whatever the terrain normal: terrain support steeper than the
    // walk limit is NOT ground for the motor (no ground actions, no refresh) — the steep slide takes over (S1)
    // A steep CENTRE normal at a terrain LIP (the flat top just uphill — e.g. stepping off a cliff-band box onto the
    // plateau behind its rounded edge) is not a slope the body stands on: core supports it on the flat top's footprint
    // samples, so it counts as ground there (also when core itself left it ungrounded on that contact).
    // A box top level with the terrain at the feet (core's tie-break reports the terrain) is box support, not a slope.
    this.steepN = null;
    // hysteresis: a body that WAS grounded keeps ground down to steepGroundHyst below the walk limit (no flicker on a
    // curved bank whose normal wobbles around 50°); landing still needs the full walk limit
    const lim = wasGrounded ? STEEP_NY - LOCAL.steepGroundHyst : STEEP_NY;
    if (c.groundSolid === null && c.groundNormal.y < STEEP_NY) {
      const box = this.ctx.physics.groundHeight(this.pos.x, this.pos.z, this.pos.y + STEEP.boxTol);
      if (box.solid && this.pos.y - box.y <= STEEP.boxTol) {
        c.grounded = true;
        c.groundSolid = box.solid;
      } else if (this.steepTerrain(this.pos.x, this.pos.z, c.groundNormal, lim)) {
        c.grounded = false;
        this.steepN = { ...c.groundNormal };
      } else c.grounded = true;
    }
    // SLIDE-TOP (contract #470): core reports a flagged cap that holds him up as `capStop` (vertical collision, never
    // footing: not grounded, no ground solid); a trunk's or a ward's top still arrives as ground and is rejected here
    const capStop = (c as { capStop?: Solid | null }).capStop ?? null;
    const shedTop: Solid | null = c.grounded && noParkour(c.groundSolid) ? c.groundSolid : capStop;
    if (shedTop) {
      // NOTREE / WARD: a tree trunk's or a boss ward's TOP is not a standing place and never a source of height, air time or distance: he is not
      // grounded on it; the contact does not arrest his fall for free — the fall speed carries through it (gravity keeps
      // accumulating) and the height it held him up is a DEBT paid back in the air after it; and he is shed off along an
      // exit that is actually clear (his own motion, else outward, else the nearest clear of 8 bearings), never faster
      // than he arrived (treeTopShove is the minimum that gets a resting body off)
      const dt = this.ctx.dt;
      // (a payback attempted this step did not happen — the top stopped it: refund it; what carries through is his REAL
      //  fall speed, never the payback, so it does not compound)
      if (debtV) this.topDebt += debtV * dt;
      this.touchedTop = true;
      this.topExitActive = true;
      const realVy = this.vPre.y + debtV;
      if (realVy < 0) {
        this.vel.y = realVy;
        this.topDebt += -realVy * dt;
      }
      // (no wall cling / run held up by a top: holding toward a wall beside it is not a perch)
      if (this.mode === 'wallSlide' || this.mode === 'wallRun') {
        this.attachSolid = null;
        this.setMode('air');
      }
      const dir = this.topExit(shedTop);
      const sp = Math.hypot(this.vel.x, this.vel.z);
      const along = sp > 1e-6 ? (this.vel.x * dir.x + this.vel.z * dir.z) / sp : 0;
      if (!(sp >= LOCAL.treeTopShove && along > 0.999)) {
        this.vel.x = dir.x * LOCAL.treeTopShove;
        this.vel.z = dir.z * LOCAL.treeTopShove;
        // (and the body itself moves off this step — held input toward a wall beside the top must not cancel the shove)
        const to = { x: this.pos.x + dir.x * LOCAL.treeTopShove * dt, y: this.pos.y, z: this.pos.z + dir.z * LOCAL.treeTopShove * dt };
        if (this.ctx.physics.isFree(this.bounds(this.height, to))) {
          this.pos.x = to.x;
          this.pos.z = to.z;
        }
      }
      c.grounded = false;
      c.groundSolid = null;
      this.canCoyote = false;
    }
    if (this.topExitActive && (c.grounded || !this.overAnyTop())) {
      this.topExitActive = false;
      this.topExitDir = null;
    }
    if (!this.topExitActive) this.slideTopBlockedT = 0;
    this.grounded = c.grounded;
    this.groundSolid = c.grounded ? c.groundSolid : null;
    this.walls = c.walls;
    if (groundMove) {
      const tw = c.walls.find((w) => w.solid === null);
      if (tw) {
        const h = Math.hypot(tw.normal.x, tw.normal.z);
        if (h > 1e-6) {
          if (!this.terrainBlockN) this.blockAnchor = { x: this.pos.x, y: this.pos.y, z: this.pos.z }; // (first contact)
          this.terrainBlockN = { x: tw.normal.x / h, y: 0, z: tw.normal.z / h };
          this.terrainBlockAt = { x: this.pos.x, y: this.pos.y, z: this.pos.z };
          this.terrainBlockH = this.height;
        }
      }
    }
    return c;
  }

  /** Footsteps + last safe ground, once per grounded step. */
  private groundTick(c: Contacts): void {
    const ph = this.ctx.physics;
    const sp = this.speedXZ();
    const b = this.bounds();
    const water = ph.waterAt(this.pos.x, this.pos.z);
    if (sp > 0.5) {
      this.footT -= this.ctx.dt;
      if (this.footT <= 0) {
        const sprint = sp > MOVE.runSpeed + 1;
        const run = sp > MOVE.walkSpeed + 0.5 && !this.crouched;
        const surface: SurfaceKind = water && water.surfaceY >= this.pos.y - 0.05 ? 'water' : ph.inZone(b, 'grass') ? 'grass' : (c.groundSolid?.material ?? 'terrain');
        this.ctx.events.emit('footstep', { id: this.id, pos: { ...this.pos }, run, surface });
        if (surface === 'water') this.splash(MOVE.splashWade);
        this.footT += !run ? LOCAL.footWalk : sprint ? LOCAL.footSprint : LOCAL.footRun;
      }
    } else this.footT = 0;
    if (!this.grounded || this.skimming) return;
    // EVERY grounded step (landing, step-up, slide, a mantle's last frame, a bank out of the water, a snap) passes here;
    // the budget refreshes only on STANDABLE support held for ≥ 2 steps (the same predicate land() uses)
    this.standTicks = this.standable(this.pos) ? this.standTicks + 1 : 0;
    if (this.standTicks >= 2) {
      this.stood = true;
      this.standRefresh();
    }
    const dry = !water || this.pos.y > water.surfaceY + 0.02;
    if (!dry && sp < MOVE.skimMinSpeed) this.calmTick(); // standing / wading in water
    if (dry) {
      this.dryReset();
      // (never on terrain too steep to stand on: core may keep a body snap-grounded running down a steep slope)
      const walkable = !!this.groundSolid || ph.terrain.normal(this.pos.x, this.pos.z).y >= STEEP_NY;
      if (walkable && !ph.inZone(b, 'deepWater') && !ph.inZone(b, 'killVolume')) this.shore = { ...this.pos };
    }
    if (this.mode === 'ground') {
      const safe = this.safePose(ph, this.pos);
      if (safe) {
        this.lastSafe = safe;
        this.anchorsUnproven = false;
      }
    }
  }

  /** Calm in water (swimming or wading below skim speed): after swimRecover s, one double jump + one air dash back. */
  private calmTick(): void {
    this.skimSpent = false;
    this.swimCalmT += this.ctx.dt;
    if (!this.swimRestored && this.swimCalmT >= MOVE.swimRecover - EPS) {
      this.swimRestored = true;
      this.airJumpAvailable = true;
      this.airDashAvailable = true;
    this.airPhaseLeft = PHASE_V51.airSteps; // (v5.1: the air steps come back with the air dash)
    }
  }

  /** Dry support (or a finished mantle): a new water-run budget. */
  private dryReset(): void {
    this.swimCalmT = 0;
    this.swimRestored = false;
    this.skimRun = false;
    this.skimT = 0;
    this.skimSpent = false;
  }

  canStand(): boolean {
    return this.height >= STAND_HEIGHT || this.ctx.physics.isFree(this.bounds(STAND_HEIGHT, { x: this.pos.x, y: this.pos.y + 0.005, z: this.pos.z }));
  }

  /** Stand up if there is headroom (feet-anchored). */
  private tryStand(): boolean {
    if (!this.canStand()) return false;
    this.height = STAND_HEIGHT;
    this.crouched = false;
    this.stealthRoll = false;
    this.crouchSprinting = false;
    this.stealthRollBuf = 0;
    this.stealthCrouchHold = false;
    this.sneakSuppressed = false;
    return true;
  }

  private crouch(): void {
    this.height = CROUCH_HEIGHT;
    this.crouched = true;
  }

  private updateAnim(): void {
    const a = this.computeAnim();
    if (a !== this.anim) {
      this.anim = a;
      this.animStart = this.time;
    }
    this.animTime = this.time - this.animStart;
  }

  /**
   * CONTROL CUES (HudView.affordances): what the player can do RIGHT NOW with the movement keys — cheap probes only
   * (a few box queries and height samples). Call once per step after step(); the HUD decides what to teach.
   */
  affordances(input: InputState, ctx: SimContext): ControlCue[] {
    const out: ControlCue[] = [];
    const ph = ctx.physics;
    const dt = ctx.dt;
    const m = this.mode;
    const sp = this.speedXZ();
    // move / look: until first used, then never again
    if (lenXZ(moveDirWorld(input)) > 0.1) this.usedMove = true;
    if (this.firstLookYaw === null) this.firstLookYaw = input.cameraYaw;
    else if (Math.abs(angleDiff(this.firstLookYaw, input.cameraYaw)) > 0.05) this.usedLook = true;
    if (!this.usedLook) out.push('look');
    if (!this.usedMove) out.push('move');
    if (m === 'dead' || m === 'hurt') return out.filter(() => false);
    const f = forwardFromYaw(this.yaw);
    const fwd = { x: f.x, y: 0, z: f.z };
    const grounded = this.grounded && (m === 'ground' || m === 'slide');
    const air = m === 'air' || m === 'airDash';
    // jump: grounded with an obstacle, a ledge or a drop within cueAhead ahead
    if (grounded && m === 'ground') {
      const box: Box3 = {
        min: { x: Math.min(this.pos.x, this.pos.x + fwd.x * LOCAL.cueAhead) - BODY_R, y: this.pos.y + MOVE.stepHeight + 0.05, z: Math.min(this.pos.z, this.pos.z + fwd.z * LOCAL.cueAhead) - BODY_R },
        max: { x: Math.max(this.pos.x, this.pos.x + fwd.x * LOCAL.cueAhead) + BODY_R, y: this.pos.y + 1.2, z: Math.max(this.pos.z, this.pos.z + fwd.z * LOCAL.cueAhead) + BODY_R },
      };
      const obstacle = ph.querySolids(box).some((o) => o.box.max.y - this.pos.y <= REACH.ledgeGrabStep && !o.climbable);
      const g = ph.groundHeight(this.pos.x + fwd.x * LOCAL.cueAhead, this.pos.z + fwd.z * LOCAL.cueAhead, this.pos.y + 0.5).y;
      if (obstacle || g < this.pos.y - 1) out.push('jump');
    }
    // doubleJump: falling with it unspent and real air below
    if (air && this.airJumpAvailable) {
      const high = this.vel.y <= 0 && this.pos.y - ph.groundHeight(this.pos.x, this.pos.z, this.pos.y).y >= 2;
      // … or a ledge just out of reach in front (within a double jump's rise above the hands)
      const back = { x: -fwd.x, y: 0, z: -fwd.z };
      const L = !high && sp > 0.5 ? this.ledgeAhead(back, MOVE.ledgeReachUp + LOCAL.cueLedgeAbove) : null;
      if (high || (L && L.top > this.pos.y + this.height + MOVE.ledgeReachUp)) out.push('doubleJump');
    }
    // sprint: running at run speed on the ground for a while without sprinting
    this.plainRunT = grounded && !this.sprinting && sp >= MOVE.runSpeed * 0.95 ? this.plainRunT + dt : 0;
    if (this.plainRunT > LOCAL.cueSprintAfter) out.push('sprint');
    // slide: fast on the ground (C / Ctrl would slide); sneak: slow on the ground near cover (zone check only)
    if (grounded && m === 'ground' && !this.crouched && sp >= MOVE.slideMinSpeed) out.push('slide');
    if (grounded && m === 'ground' && !this.sneaking && sp <= MOVE.walkSpeed + 0.5) {
      const b = this.bounds();
      const r = LOCAL.cueCoverRange;
      const near: Box3 = { min: { x: b.min.x - r, y: b.min.y, z: b.min.z - r }, max: { x: b.max.x + r, y: b.max.y, z: b.max.z + r } };
      if (ph.inZone(near, 'grass') || ph.inZone(near, 'thicket')) out.push('sneak');
    }
    // climb: a climbable face ahead — airborne within reach, or on the ground within cueClimbRange ("jump onto it")
    if (air || (grounded && m === 'ground')) {
      const reach = air ? 0.6 : LOCAL.cueClimbRange;
      const ahead: Box3 = {
        min: { x: Math.min(this.pos.x, this.pos.x + fwd.x * reach) - 0.2, y: this.pos.y + 0.3, z: Math.min(this.pos.z, this.pos.z + fwd.z * reach) - 0.2 },
        max: { x: Math.max(this.pos.x, this.pos.x + fwd.x * reach) + 0.2, y: this.pos.y + 1.5, z: Math.max(this.pos.z, this.pos.z + fwd.z * reach) + 0.2 },
      };
      const moving = air ? sp > 0.5 : true;
      // (on the ground a vine needs no jump: no cue that asks for one)
      const face = ph.querySolids(ahead).some((o) => o.climbable && !noParkour(o) && o.box.max.y - this.pos.y >= 1.5 && (air || o.material !== 'vine'));
      if (face && moving) out.push('climb');
    }
    // wallRun: at speed (sprinting on the ground, or airborne) alongside a runnable plain wall within ≈ 1 m
    if (((grounded && this.sprinting) || air) && sp >= MOVE.wallRunMinSpeed) {
      const side = { x: -fwd.z, z: fwd.x };
      for (const sgn of [1, -1]) {
        const cx = this.pos.x + side.x * sgn * (BODY_R + 0.5);
        const cz = this.pos.z + side.z * sgn * (BODY_R + 0.5);
        const box: Box3 = { min: { x: cx - 0.5, y: this.pos.y + 0.3, z: cz - 0.5 }, max: { x: cx + 0.5, y: this.pos.y + 1.5, z: cz + 0.5 } };
        const n = { x: -side.x * sgn, y: 0, z: -side.z * sgn };
        if (ph.querySolids(box).some((o) => !o.climbable && o.box.max.y - this.pos.y >= MOVE.wallMinHeight && this.canRunOn(o, n))) {
          out.push('wallRun');
          break;
        }
      }
    }
    // wallJump only when Space would really kick (or leap off a climb); otherwise the double jump, if that is what Space does
    if (m === 'climb') out.push('wallJump');
    else if (m === 'wallRun' || m === 'wallSlide') {
      if (this.wouldWallUp(input)) out.push('mantle');
      else if (this.kickReady() && this.attachSolid && (this.activeRunLine !== null || this.stickable(this.attachSolid, this.attachN) || hasRunSide(this.attachSolid, this.attachN))) out.push('wallJump');
      else if (this.airJumpAvailable) out.push('doubleJump');
    }
    if (m === 'ledgeHang') out.push('ledge', 'mantle');
    // water: run on it (sprinting toward water within cueWaterRange with the budget left, or skimming); swim
    if (this.skimming) out.push('waterRun');
    else if (grounded && this.sprinting && !this.skimSpent) {
      const w = ph.waterAt(this.pos.x + fwd.x * LOCAL.cueWaterRange, this.pos.z + fwd.z * LOCAL.cueWaterRange);
      this.cueWater = !!w && w.depth >= MOVE.shallowDepth && this.pos.y - w.surfaceY <= (this.cueWater ? LOCAL.cueWaterDropOff : LOCAL.cueWaterDrop);
      if (this.cueWater) out.push('waterRun');
    } else if (grounded) this.cueWater = false;
    if (m === 'swim') out.push('swim');
    return out;
  }

  private computeAnim(): AnimState {
    const sp = this.speedXZ();
    switch (this.mode) {
      case 'ground':
        if (this.landT > 0) return 'land';
        if (this.skidT > 0) return 'skid';
        if (this.skimming) return 'waterSkim';
        if (this.crouched) return this.crouchSprinting ? 'sneak' : sp > MOVE.sneakSpeed + 0.5 ? 'slide' : sp > 0.3 ? 'sneak' : 'crouch'; // fast crouchSprint steps, never slides
        if (this.terrainBlockN) this.blockRecentT = LOCAL.blockAnimMemory;
        if (this.blockRecentT > 0) {
          // at (or just off) a terrain block: locomotion anim hysteresis — no walk ↔ idle flicker from tiny back-and-forth
          // motion or from core's block stopping a creep along the bank for a tick or two (S2). Walking starts above
          // blockAnimStart held blockAnimHold, or after blockGlideDist of coherent displacement (deliberate contour
          // steering: no idle glide); it stops only below blockAnimStop held blockAnimHold (a slow creep keeps walking).
          const dt = this.ctx.dt;
          this.blockRecentT = Math.max(0, this.blockRecentT - dt);
          this.blockFastT = sp > LOCAL.blockAnimStart ? this.blockFastT + dt : 0;
          this.blockSlowT = sp < LOCAL.blockAnimStop ? this.blockSlowT + dt : 0;
          const a = this.blockAnchor;
          const glided = !!a && Math.hypot(this.pos.x - a.x, this.pos.z - a.z) > LOCAL.blockGlideDist && sp >= 0.15;
          if (!this.blockMoving && (glided || this.blockFastT >= LOCAL.blockAnimHold - EPS)) {
            this.blockMoving = true;
            this.blockSlowT = 0;
            this.blockAnchor = { ...this.pos };
          } else if (this.blockMoving && this.blockSlowT >= LOCAL.blockAnimHold - EPS) {
            this.blockMoving = false;
            this.blockAnchor = { ...this.pos }; // (the next start needs another real move)
          }
          if (!this.blockMoving) return 'idle';
          if (sp <= MOVE.walkSpeed + 0.5) return 'walk';
        } else {
          this.blockMoving = sp >= 0.3;
          this.blockFastT = 0;
          this.blockSlowT = 0;
        }
        if (sp < 0.3) return 'idle';
        if (sp <= MOVE.walkSpeed + 0.5) return 'walk';
        if (this.sprinting && sp > MOVE.runSpeed) return 'sprint';
        return 'run';
      case 'air':
        if (this.steepSliding) return 'slide';
        if (this.vel.y > 0) return this.lastJump === 'wall' || this.lastJump === 'ledge' ? 'wallJump' : this.lastJump === 'double' ? 'doubleJump' : 'jump';
        return 'fall';
      case 'wallRun':
        return this.runUp ? 'wallRunUp' : 'wallRun';
      case 'wallSlide':
        return this.clingT > 0 ? 'wallCling' : 'wallSlide';
      case 'mantle':
        return this.vaulting ? 'vault' : 'mantle';
      case 'slide':
        return this.crawling ? 'sneak' : 'slide';
      default:
        return this.mode; // dodge, airDash, wallSlide, climb, ledgeHang, swim, hurt, dead
    }
  }
}
