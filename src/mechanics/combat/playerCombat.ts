// The player's weapons (3D): shadow-swipe combo, air swipe, circular charge spin, shurikens, assassinations and the
// lock-on — one PlayerCombatModule plugged into the Player actor (shared/player.ts, plan §1.1 and §3). Owned by combat.
//
// Combat never writes the player's pos / vel / yaw. Each step update() reads ctx.input + the MotorView (previous step's
// motor state), advances its machines, delivers hits (deliverHit only), spawns shurikens (throwShuriken only), emits
// events and RETURNS a fresh MotorDirective: one-shots (snapYaw, setVelXZ, setVelY, snapTo) appear only on the step
// that needs them, so an interrupted action can never leave the motor locked.
//
// ACTION MACHINE (one at a time)                          OVERLAYS (independent)
//   null ─attack (the prompt shows), assassination target→ assassinate ('behind': strike + ROOTED)      lock-on (Q / MMB)
//                                                  plunge ('above') → strike → assassinate        shuriken throw (R / RMB)
//   null ─attack (buffered)→ swipe[i] ─buffered press from the chain point→ swipe[i+1]           ammo regen
//   swipe ─finished while the press is still held ≥ chargeHold→ windup ─release→ spin → null
//   any ─interrupt(hurt | dead | dodge | parkour | respawn)→ null (charge lost)
import type { AbilityId, Action, Actor, AnimState, CharacterView, ControlCue, GameEvents, HitInfo, HitKind, InputState, ProjectileLike, SimContext, Solid } from '../../core/contract';
import { BODY_SIZE, FIXED_DT, MAX_WALK_SLOPE_DEG, moveDirWorld } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { addScaled3, boxCenter, clamp, dist3, distXZ, forwardFromYaw, lerp, norm3, segmentBoxT, sub3, yawOf } from '../../core/math';
import { attackBegan } from '../shared/arrival';
import { hitCrossesEdge, standsBy } from '../shared/battle';
import { deliverHit, makeHit } from '../shared/damage';
import { fireField } from '../shared/fire';
import { throwShuriken, type EnemyActor, type ShurikenFactory } from '../shared/enemy';
import { boxInWedge, clearPath, deg, facingWedge, HitOnce, hostileTo, swipePlaneNormal, targetsInSphere, targetsInWedge, type Wedge } from '../shared/hitbox';
import { APPROACH_RANGE, assassinationSnap, findApproachTarget, findAssassinationTarget, findBackstabTarget, inFrame, isMajorEnemy, isUnawareForAssassination, type AssassinationTarget } from '../shared/perception';
import { canAttackIn, canSlideAttack, canSprintAttack, canStartAttack, canThrowIn, FREE, isPlayerActor, ROOTED, type AnimOverride, type CombatHud, type InterruptReason, type MotorDirective, type MotorMode, type MotorView, type PlayerActor, type PlayerCombatModule } from '../shared/player';
import { angleTo, chestOf, isStairGuard, isThrowEligible, leadPoint, THROW_SCREEN_NDC, pickLockTarget, pickSoftTarget, stepTowardTarget, throwAim, throwDirection, yawToward } from '../shared/targeting';
import { ABILITY, ARCHER, COMBAT, DROP, LAUNCH, MOVE, NINJA, PHANTOM, REWARD, STEALTH, STROKES } from '../shared/tuning';
import { finishable, FODDER_KILL_SHARE, inkSpill, isFodderKill, StreakState, type KillHow } from './reward';
import { AbilityState } from './abilities';
import { airUnder, APEX_VY, bodyless, diveTarget, DROP_ANIM, DROP_HIT_KIND, DROP_LAND_ANIM, dropNumbers, LAND_GRAZE, LAUNCH_RISE } from './drop';
import { DEPTH, stepDisplacement, stepVelocity, swipeTiming, type SwipeEventExtra, type SwipeRhythm } from './depth';
import { AutoAim } from './autoAim';
import { AUTO, mayTurnTo, offYaw, pickAutoTarget, pickConeTarget, sees, type Blow } from './autoTarget';
import { activeTargetables, assassinationTargets, beyond, hiddenButAlive, hiddenPhantom, LockOn, targetables, untargetableNow } from './lockOn';
import { isCuttable, Shuriken } from './shuriken';

/**
 * SPRINT / SLIDE ATTACK names the contract is adding (AnimState, HitKind, ControlCue): one typed constant each until
 * they land (plan §11.7).
 */
export const SPRINT_ANIM: AnimState = 'sprintAttack';
export const SLIDE_ANIM: AnimState = 'slideAttack';
export const SPRINT_HIT: HitKind = 'sprintSlash';
export const SLIDE_HIT: HitKind = 'legSweep';
export const CUE_SPRINT = 'sprintAttack' as ControlCue;
/** DENIED PRESSES (GameEvents.abilityDenied): why an UNLOCKED power's press was refused. */
type DenyReason = GameEvents['abilityDenied']['reason'];
/** LOCKED POWERS: the press fields of X / R / F and the power each one belongs to (GameEvents.abilityLocked). */
const LOCKED_KEYS: ReadonlyArray<readonly [string, AbilityId]> = [
  ['ability1', 'berserk'],
  ['ability2', 'fire'],
  ['ability3', 'phase'],
];
export const CUE_SLIDE = 'slideAttack' as ControlCue;
/** A base special move riding the swipe machinery (wedge, whiff cost, progress, footwork). */
export type SpecialMove = 'sprint' | 'slide' | 'heavy' | 'launcher' | Directional;
/** V2 directional lights (STROKES): the stick at the press against the attack bearing (lock, else target, else camera). */
export type Directional = 'thrust' | 'back' | 'wide';
const isDirectional = (m: SpecialMove | undefined): m is Directional => m === 'thrust' || m === 'back' || m === 'wide';
/** Lights that still chain like a combo step (the thrust is step 1, a wide arc any step). */
const chainsAsLight = (m: SpecialMove | undefined) => !m || m === 'thrust' || m === 'wide';
/** THE OPENERS: a sprint / slide attack that HIT AN ENEMY (a body hit applied — a cut projectile does not count) opens light
 *  two's timed window (DEPTH.sprintChain / slideChain) … */
const opensLink = (a: { move?: SpecialMove; hitEnemy?: boolean }) => !!a.hitEnemy && ((a.move === 'sprint' && DEPTH.sprintChain) || (a.move === 'slide' && DEPTH.slideChain));
/** …and it links only through a READ press: one that fell INSIDE its timed window (an early press forfeits it). */
const linksAsLight = (a: { move?: SpecialMove; hitEnemy?: boolean; linkPress?: boolean; linkForfeit?: boolean }) => opensLink(a) && !!a.linkPress && !a.linkForfeit;
/** A sprint / slide attack (an OPENER). */
const isOpener = (m: SpecialMove | undefined) => m === 'sprint' || m === 'slide';
/** The two committed strokes on the HEAVY button (plan §11.10, STROKES). */
export type Stroke = 'heavy' | 'launcher';
/** V4 contract names (PR #54). */
export const ACTION_HEAVY: Action = 'heavy';
export const HEAVY_ANIM: AnimState = 'heavyAttack';
export const LAUNCHER_ANIM: AnimState = 'launcher';
export const HEAVY_HIT: HitKind = 'heavy';
export const LAUNCHER_HIT: HitKind = 'launcher';
export const CUE_HEAVY: ControlCue = 'heavy';
/** V3 ability cues (typed shim until the contract's ControlCue has them). */
export const CUE_BERSERK = 'berserk' as ControlCue;
export const CUE_FIRE = 'fire' as ControlCue;
export const CUE_PHASE = 'phase' as ControlCue;
/** A9: hold R to charge Fire (proposed ControlCue 'fireCharge'). */
export const CUE_FIRE_CHARGE = 'fireCharge' as ControlCue;
/** A10: the finisher prompt (proposed ControlCue 'finish'; HudView.prompt 'Finish'). */
export const CUE_FINISH = 'finish' as ControlCue;
/** A10: the streak's tier-3 perk (any fodder at or below REWARD.streak.tier3FinishHpFrac is finishable) — kept only if
 *  the bench shows a masher cannot reach tier 3. OFF by that rule: the 40-seed gauntlet's button masher reached tier 3
 *  in 3 of 40 runs (the gate: ≤ 1). */
export const TIER3_PERK = { on: false };
/** A10: the finisher itself (tests of what a plain swing does to a downed / launched enemy switch it off). */
export const FINISHER = { on: true };
/** THE SWING BOUNCE: the recoil's length in attack-clock seconds (0.125 s of real time under Berserk's ×2). */
export const SWING_RECOIL = 0.25;
/**
 * A10 THE OPENERS (lead's ruling): a finisher — its prompt and cue — is available only on a target whose CURRENT
 * finishable state one of the player's deliberate OPENERS opened: hit kind → its window in ticks (shared
 * REWARD.finisher.openers). Never a light hit, incl. the light combo's third.
 */
export const FINISHER_OPENERS = REWARD.finisher.openers as Readonly<Record<string, number>>;
/** Dragon's Breath secondary invocation on charged circle attack (Captain 1290043f): expanding ground fire ring on spin
 *  release, scaled by the held fireball's 3 charge levels (5 / 6.5 / 8 m; 0.6 / 0.75 / 0.9 s; linear 0 -> radius over
 *  SWIRL_FIRE_EXPAND s, then short lingering ground burn). */
export const SWIRL_FIRE = [
  { level: 1 as const, radius: 5.0, duration: 0.6, damage: 16, poise: 22, knockback: 11, lift: 0.25 },
  { level: 2 as const, radius: 6.5, duration: 0.75, damage: 24, poise: 34, knockback: 13, lift: 0.25 },
  { level: 3 as const, radius: 8.0, duration: 0.9, damage: 34, poise: 48, knockback: 15, lift: 0.25 },
] as const;
const SWIRL_FIRE_EXPAND = 0.25;
const SWIRL_FIRE_FLOOR_BAND = 1.2;
const SWIRL_FIRE_BURN_DAMAGE = 4;
const SWIRL_FIRE_BURN_INTERVAL = 0.3;
/** C: straight-run rear approach prompt & kept-press thresholds (2.2–APPROACH_RANGE m; Captain db80fd5d). */
const APPROACH_MIN_SPEED = MOVE.runSpeed * 0.6;
const APPROACH_KEEP_SPEED = MOVE.runSpeed * 0.45;
const APPROACH_COS = Math.cos(deg(35));
const APPROACH_KEEP_COS = 0.5;
const APPROACH_HOLD_MAX = 0.85;
/** A10 STEALTH HEAL switch (bench: decent / skilled with the heal on vs off). */
export const STEALTH_HEAL = { on: true };
/** A10: a launched target is finishable while its feet are at most this far above the player's (m). */
// A10 (lead's ruling): the finisher's reach and the lunge are measured IN PLAN, with a height tolerance — the target's
// feet at most 2.2 m above and 1.0 m below the player's (a launched blade is executed as he comes down: the lunge stays
// on the ground and the strike is drawn upward)
const LAUNCHED_FINISH_RISE = 2.2;
const FINISH_BELOW = 1.0;
/** Sword hits (the bleeding boss's beads are taken by the sword only). */
const SWORD_KINDS = new Set(['swipe', 'spin', 'heavy', 'launcher', 'sprintSlash', 'legSweep', 'drop']);
export const CUE_LAUNCHER: ControlCue = 'launcher';
const isStroke = (m: SpecialMove | undefined): m is Stroke => m === 'heavy' || m === 'launcher';
/** The 'heavy' cue shows for an armoured / committed soft or locked target within this (m). */
const HEAVY_CUE_RANGE = 8;

/** Float slack for frame-counted windows (n · FIXED_DT vs. a tuning value). */
const EPS = 1e-6;
/** A plunge strikes when the feet are this close above the target's head (or the motor lands). */
const PLUNGE_STRIKE_GAP = 0.3;
/** Plunge steering speed cap (m/s). */
const PLUNGE_MAX_XZ = 14;
/** A plunge that lands this far above the target's head (stuck on a ledge) is abandoned instead of striking. */
const PLUNGE_ABORT_GAP = 1.0;
/**
 * Assassination anim: the strike lands at exactly this progress in both variants (plan §1.6) — a plunge's fall is
 * 0 → STRIKE_PROGRESS, a behind-kill starts there; then STRIKE_PROGRESS → 1 over COMBAT.assassinTime.
 */
export const STRIKE_PROGRESS = 0.3;
/** Modes the body is attached to a wall in: a plunge may start from them (the motor lets go on the snapYaw). */
const ATTACHED_MODES: readonly MotorMode[] = ['climb', 'ledgeHang', 'wallSlide', 'wallRun'];
/** A plunge whose feet end up this far below the target's feet has missed it. */
const PLUNGE_BELOW = 0.5;
/** Lower bound on the plunge's time-to-impact estimate (one 60 Hz step). */
const MIN_IMPACT_TIME = 1 / 60;
/** Ledge guard of the swipe lunge: probe the ground this far ahead of the feet… */
const LEDGE_PROBE = 0.6;
/** …and stop forcing the lunge when it is more than this far below them. */
const LEDGE_DROP = 1.0;
/** The steepest descent a walkable slope allows per metre (the total-drop guard is relative to it). */
const WALK_GRADE = Math.tan((MAX_WALK_SLOPE_DEG * Math.PI) / 180);
/** Water deeper than this over the ground ahead ends a stepped attack (the motor would skim off on it). */
const WATER_EDGE = 0.1;
/** A stepped move held back by the support limits may make its distance up this long past its planned time (s). */
const STEP_CATCHUP = 0.1;
/** The cap on an attack-driven speed over water the body is not already skimming / swimming (below MOVE.skimMinSpeed). */
const SHALLOW_SPEED = MOVE.skimMinSpeed * 0.8;
/** AUTO TARGET: what each attack's picks must know of it (its blade and its step toward the target). The dodge counter is
 *  the first light with its own dash (swipeAim); the wide arc's step goes to the stick (startDirectional). */
const BLOW = {
  light: COMBAT.swipes.map((s, i): Blow => ({ radius: s.radius, halfHeight: s.halfHeight, lunge: COMBAT.swipeLungeMax[i], skip: COMBAT.stepSkipGap })),
  air: { radius: COMBAT.airSwipe.radius, halfHeight: COMBAT.airSwipe.halfHeight, lunge: 0, skip: 0 } as Blow,
  heavy: { radius: STROKES.heavy.radius, halfHeight: STROKES.heavy.halfHeight, lunge: STROKES.heavy.lungeMax, skip: COMBAT.stepSkipGap } as Blow,
  launcher: { radius: STROKES.launcher.radius, halfHeight: STROKES.launcher.halfHeight, lunge: STROKES.launcher.lungeMax, skip: COMBAT.stepSkipGap } as Blow,
  sprint: { radius: COMBAT.sprintAttack.radius, halfHeight: COMBAT.sprintAttack.halfHeight, lunge: COMBAT.sprintAttack.travel, skip: 0 } as Blow,
  thrust: { radius: STROKES.thrust.reach, halfHeight: STROKES.thrust.halfHeight, lunge: STROKES.thrust.lungeMax, skip: 0 } as Blow,
  back: { radius: STROKES.backSlash.radius, halfHeight: STROKES.backSlash.halfHeight, lunge: 0, skip: 0 } as Blow, // (it cuts before it hops)
  wide: { radius: STROKES.wideArc.radius, halfHeight: STROKES.wideArc.halfHeight, lunge: STROKES.wideArc.sidestep, skip: 0 } as Blow,
};
/** A lock without a clear throw line for longer than this (s) yields the THROW to the auto pick (review S3). */
const LOCK_THROW_YIELD = 0.5;

type SwipeSpec = {
  startup: number;
  active: number;
  recovery: number;
  radius: number;
  arcDeg: number;
  halfHeight: number;
  tiltDeg: number;
  damage: number;
  poise: number;
  knockback: number;
  heavy?: boolean;
};

interface SwipeAction {
  /** D: intended target id when started from a sneak/Phase backstab opening (marks only that target's hit). */
  backstabTargetId?: number;
  kind: 'swipe';
  /** BOUNCE: at least one target of this swing DEFLECTED it (HitResultEx.deflected). */
  deflected?: boolean;
  spec: SwipeSpec;
  index: number;
  air: boolean;
  t: number;
  first: boolean;
  yaw: number;
  /** AUTO TARGET: the body turns from this yaw to `yaw` within the start-up (seen, not cut); absent = it snaps. */
  turnFrom?: number;
  /** Full lunge speed of this combo step (ground swipes; 0 for air swipes). */
  step: number;
  /** The lunge is still being forced (ground swipes, until the end of the active frames, a ledge or leaving the ground). */
  driving: boolean;
  /** DEPTH.footPlant: the step's total distance (m) and duration (s); after it the body is planted. */
  stepDist: number;
  stepT: number;
  /** The motor left the ground during the swipe: no more forcing at all (not even the plant). */
  loose: boolean;
  /** Metres of the step commanded so far (a tick held back by the support limits is made up afterwards). */
  done: number;
  /** The soft / locked target chosen at the start: the lunge re-aims its speed at it every step and stops dead at it. */
  target: Actor | null;
  /** The blade has struck its target: the lunge stops (never chase a body the hit knocked back). */
  struck: boolean;
  once: HitOnce;
  pogo: boolean;
  /** How it was pressed (DEPTH.rhythm / riposte). */
  rhythm: SwipeRhythm;
  /** Combat clock at its start. */
  startT: number;
  /** It damaged a hostile or cut a projectile during its active frames. */
  connected: boolean;
  /** THE OPENERS: an enemy hit was APPLIED (a cut projectile does not count) — only that opens the link's window. */
  hitEnemy?: boolean;
  /** THE OPENERS: an attack press fell inside the link's timed window (light two starts) … */
  linkPress?: boolean;
  /** … or one came EARLY (before the window opened): the link is forfeited for this opener (a mash never links). */
  linkForfeit?: boolean;
  /** It hit nothing (DEPTH.whiffCost): its recovery is longer and it cannot be dodge / jump-cancelled at first. */
  whiffed: boolean;
  /** Its length as started (startup + active + recovery) — the animProgress base before any whiff extension. */
  baseTotal: number;
  /** The end of its active frames has been seen (the rhythm window is opened from that moment). */
  activeDone: boolean;
  /** V2.4: the slide cut's body yaw on its first active frame (the wedge's heading is clamped around it). */
  cutYaw0?: number;
  /** V2.5: the lowest / highest heading offsets used so far in this cut (the whole cut fits one window). */
  cutLo?: number;
  cutHi?: number;
  /** A step in another direction than the facing (the wide arc's sidestep, the back slash's hop), and from when (s). */
  stepYaw?: number;
  stepFrom?: number;
  /** A press (either button) made during a heavy's start-up / active frames: a mashed heavy has no H → L link. */
  mashed?: boolean;
  /** A SPRINT ATTACK / SLIDE ATTACK (plan §11.7), not a combo step; `carry` = the slide's entry velocity. */
  move?: SpecialMove;
  carry?: { x: number; z: number };
}
interface WindupAction {
  kind: 'windup';
  t: number;
  first: boolean;
  /** Seconds held on dry ground during this wind-up (0 while in shallow water / swimming; starts when walking out). */
  fireHeld?: number;
  /** Touch single-button hold (`chargeAttack`): release before full strikes heavy/launcher, at full strikes spin; cancel drops with no blow. */
  touch?: { heavyKind: 'heavy' | 'launcher'; chain: boolean };
}
interface SwirlFireWave {
  pos: Vec3;
  level: 1 | 2 | 3;
  radius: number;
  duration: number;
  damage: number;
  poise: number;
  knockback: number;
  lift: number;
  shadow: boolean;
  t: number;
  /** Victims that already received the wave's main fire blast. */
  hit: HitOnce;
  /** Shared with the launching SpinAction so anyone inside blade reach is pushed once, never twice. */
  pushed: Set<number>;
  /** Last lingering ground-burn tick time per victim id. */
  burnAt: Map<number, number>;
}
interface SpinAction {
  kind: 'spin';
  t: number;
  first: boolean;
  charge: number;
  yaw: number;
  once: HitOnce;
  /** It started on the ground; once the body leaves it mid-step the drive stops (an airborne spin keeps its drive). */
  ground0: boolean;
  loose: boolean;
  /** Metres of its step commanded so far. */
  done: number;
  fireWave?: SwirlFireWave;
}
interface PlungeAction {
  kind: 'plunge';
  t: number;
  first: boolean;
  target: Actor;
  yaw: number;
  /** The motor has left the ground since the plunge began (stepping off a ledge takes a few steps). */
  airborne: boolean;
  /** Target became protected mid-plunge (standsBy / battle edge): stop horizontal homing and fall straight down. */
  untracked?: boolean;
  /** Estimated fall time to the target's head (anim progress 0 → STRIKE_PROGRESS over it, clamped until contact). */
  est: number;
  /** A2: started while PHASED — the prompt's rule (a phased player may assassinate an alerted light enemy) holds at the
   *  contact too (the plunge itself ends the invisibility). */
  viaPhase?: boolean;
}
interface AssassinAction {
  kind: 'assassinate';
  t: number;
  first: boolean;
  yaw: number;
  snapTo: Vec3 | null;
  /** Seconds the plunge before this strike took (0 for 'behind'); reported in animTime. */
  lead: number;
  /** A10: a FINISHER (the execution of a finishable enemy) rather than an assassination: REWARD.finisher.duration,
   *  anim 'finisher', protected only while combat's protection window runs. */
  finisher?: boolean;
  /** A10: the action's length when it is not the full execution (a finisher the receiver did not accept as lethal is
   *  cut to an ordinary light's recovery). */
  dur?: number;
  /** A10: the finisher's LUNGE — a glide along `f` at `v` m/s for its first `T` s (the execution and its protection
   *  started on its first tick). */
  lunge?: { f: Vec3; v: number; T: number };
}
/**
 * T1.5.1: would the HUD projector draw a mark at `p`? The camera frame from the view (aim, horizontal heading), in front
 * of the camera and inside |NDC x|, |NDC y| ≤ THROW_SCREEN_NDC — the projector's bounds from `fovY` / `aspect` when the
 * view carries them, else the picker's 16:9 / 60° constants (shared targeting's own on-screen rule).
 */
function onScreenMark(view: InputState, p: Vec3): boolean {
  const a = view.aimDir;
  const al = Math.hypot(a.x, a.y, a.z) || 1;
  const ax = a.x / al;
  const ay = a.y / al;
  const az = a.z / al;
  const hl = Math.hypot(ax, az);
  if (hl < 1e-6) return true;
  const rx = az / hl;
  const rz = -ax / hl;
  const ux = -rz * ay;
  const uy = rz * ax - rx * az;
  const uz = rx * ay;
  const ex = p.x - view.cameraPos.x;
  const ey = p.y - view.cameraPos.y;
  const ez = p.z - view.cameraPos.z;
  const depth = ex * ax + ey * ay + ez * az;
  if (depth <= 0.1) return false;
  const proj = view as InputState & { fovY?: number; aspect?: number };
  let tanX: number;
  let tanY: number;
  if (typeof proj.fovY === 'number' && typeof proj.aspect === 'number' && proj.fovY > 0 && proj.aspect > 0) {
    tanY = Math.tan(proj.fovY / 2) * THROW_SCREEN_NDC;
    tanX = tanY * proj.aspect;
  } else {
    tanX = Math.tan((COMBAT.throwAutoScreenDegX * Math.PI) / 180);
    tanY = Math.tan((COMBAT.throwAutoScreenDegY * Math.PI) / 180);
  }
  return Math.abs(ex * rx + ez * rz) <= depth * tanX && Math.abs(ex * ux + ey * uy + ez * uz) <= depth * tanY;
}
/** Every action records whether it started in the cancellable tail of a dodge roll (see canStartAttack). */
/** The DROP ATTACK (plan §10.4): a short hang (the tell), a committed dive, the landing (hit or miss recovery). */
interface DropAction {
  kind: 'drop';
  phase: 'hang' | 'dive' | 'land';
  t: number;
  first: boolean;
  /** Seconds in the current phase. */
  phaseT: number;
  /** Feet height when the dive (not the hang) began. */
  startY: number;
  /** The landing point FROZEN when the dive commits (the ring), its target and the landing SURFACE height under it. */
  to: Vec3;
  target: Actor | null;
  surfaceY: number;
  yaw: number;
  /** Landing: a DIRECT body hit (only that chains into the combo — a shockwave-only graze does not). */
  hit: boolean;
  land: number;
  offBody: Vec3 | null;
  /** Combat clock at the impact. */
  impactAt: number;
  /** For how long (game s) his feet have not left `stallFrom` since the press (through hang + dive; Lead 5c62f827). */
  stalled: number;
  /** Dive-only stall time (to count `dropEarlyStalls` when press-inclusive timer releases earlier than dive-only). */
  diveStalled: number;
  /** Where his feet were when that began. */
  readonly stallFrom: Vec3;
}
/** THE SWING BOUNCE (the heavy samurai's guard): a short RECOIL recovery after a swing every target of which deflected. */
interface RecoilAction {
  kind: 'recoil';
  t: number;
  first: boolean;
  /** s of attack-clock time (× the attack rate: 0.125 s under Berserk). */
  dur: number;
}
type CombatAction = (SwipeAction | WindupAction | SpinAction | PlungeAction | AssassinAction | DropAction | RecoilAction) & { inRoll?: boolean };

export interface PlayerCombatDeps {
  shuriken: ShurikenFactory;
  /** Register a projectile combat spawned itself (the Fire bolt) in the kit's live registry. */
  track?: (p: ProjectileLike) => void;
  /** Live projectiles the kit's factory created (enables cutting enemy shurikens with the sword). */
  projectiles?: () => readonly ProjectileLike[];
  /** Drop dead projectiles from that registry; called once at the start of every combat update. */
  prune?: () => void;
}

const swipeTotal = (s: SwipeSpec) => s.startup + s.active + s.recovery;
/** The anim a knocked-down light enemy shows (THE OPENERS' downed bonus). */
const KNOCKDOWN_ANIM: AnimState = 'knockdown';
/** A whiffed swipe inside its dodge / jump lock (DEPTH A). */
/** A dodge pressed within this long before a dodge lock (whiff, missed drop) ends is buffered and fires as it ends. */
export const DODGE_LOCK_BUFFER = 0.1;
/** What renderers and enemy AI read as the attack's phase (proposed CharacterView.attackPhase). */
export type AttackPhase = 'startup' | 'active' | 'recovery';
/**
 * A swipe's animProgress, monotonic: up to the end of the active frames it runs on the swipe's ORIGINAL length; a whiff's
 * longer recovery then maps the contact progress to 1 (it never rewinds).
 */
const swipeProgress = (a: SwipeAction): number => {
  const ca = a.spec.startup + a.spec.active;
  if (a.t < ca) return clamp(a.t / a.baseTotal, 0, 1);
  const p0 = ca / a.baseTotal;
  const rec = swipeTotal(a.spec) - ca;
  return clamp(p0 + ((1 - p0) * (a.t - ca)) / Math.max(rec, 1e-6), 0, 1);
};
const swipePhase = (a: SwipeAction): AttackPhase => (a.t < a.spec.startup - EPS ? 'startup' : a.t < a.spec.startup + a.spec.active - EPS ? 'active' : 'recovery');
/**
 * The swipe's timings / damage for how it was pressed (DEPTH B / C). Rhythm off: the table as is. With rhythm on only a
 * TIMED third swipe keeps the finisher's heavy / poise / knockback; a mashed or late third hits like a light swipe.
 */
function shapeSwipe(base: SwipeSpec, index: number, air: boolean, rhythm: SwipeRhythm): SwipeSpec {
  if (air || rhythm === 'normal') return base;
  const t = swipeTiming(base, rhythm);
  const light = COMBAT.swipes[0];
  if (rhythm === 'riposte') {
    const fin = COMBAT.swipes[2];
    return { ...base, startup: t.startup, damage: base.damage * DEPTH.riposteDamageMul, heavy: true, poise: fin.poise, knockback: fin.knockback };
  }
  if (rhythm === 'timed') return { ...base, startup: t.startup, damage: base.damage * DEPTH.timedDamageMul };
  // mash / late: the plain swipe (mash slower, optionally weaker); a third one is not the heavy finisher
  const s = { ...base, startup: t.startup, damage: rhythm === 'mash' ? base.damage * DEPTH.mashDamageMul : base.damage };
  return index === 2 ? { ...s, heavy: false, poise: light.poise, knockback: light.knockback } : s;
}
/** A ground swipe may be cancelled by a jump from the combo chain point (never inside its active frames). */
/** The cut sweep stops this fraction of a step short of the projectile's first impact (never at / past the surface). */
const CUT_T_EPS = 1e-4;
/** CONTROL CUE 'cutArrow': lead time (s) — a projectile reaching the blade's reach within this, a swing now cuts it. */
/**
 * How far (3D, m) each telegraphed attack kind can reach the player from where the attacker stands (the 'dodge' cue):
 * melee kinds by their range + lunge, projectiles by their throw / bow range.
 */
const TELEGRAPH_REACH: Record<NonNullable<CharacterView['telegraph']>, number> = {
  slash: NINJA.meleeRange + NINJA.slashLunge * NINJA.slashLungeTime + 0.6,
  sweep: 4.6,
  slam: 5.5,
  thrust: 9.5,
  leap: PHANTOM.appearDistMax + 1,
  throw: NINJA.throwRangeMax + 2,
  shoot: ARCHER.maxRange + 2,
  rush: 10, // a charging dash-strike
  fire: 20, // a thrown fire pot
};
/** The farthest any hostile can matter to the cue scan (lock range, the 25 m throw / fight radius, the longest telegraph
 *  reach): a body beyond it is skipped before its view is built (perf: the per-step view of every hostile was the
 *  scan's largest allocation). */
export const CUE_SCAN_RANGE = Math.max(COMBAT.lockRange, 25, ...Object.values(TELEGRAPH_REACH));
/** A dive that has not met the ground / water / its target after this long ends (never stuck). */
const DIVE_MAX_TIME = 3;
/** A dive that hangs this long (game s) with no surface or head to land on just ends: by its rim on a cliff, or on a slide-off top's edge, where
 *  the aim pulls him back as fast as the top sheds him. Not sooner: a top may still shed him in time, and the dive goes on and hits (0.16 s in
 *  the Movement Audit's dives)… */
const DIVE_STALL_TIME = 0.25;
/** …if his feet have stayed within this (m) all the while. The falling speed does not tell: a contact zeroes it also while the aim carries him
 *  along an edge, and a slide-off top leaves it running while he hangs. (Caught on an eave he still drifts toward his aim, less at every step.) */
const DIVE_STALL_MOVE = 0.05;
/** D3: how far a moving dive target may pull the landing point away from the ring frozen at the commit (m). */
const DIVE_TRACK = 0.5;
/** Horizontal gap between two bodies' surfaces (m), as stepTowardTarget measures it. */
const surfaceGap = (a: Actor, b: Actor): number => {
  const ab = a.bounds();
  const bb = b.bounds();
  return Math.hypot(b.pos.x - a.pos.x, b.pos.z - a.pos.z) - (ab.max.x - ab.min.x) / 2 - (bb.max.x - bb.min.x) / 2;
};
const jumpCancelFrom = (s: SwipeSpec) => Math.max(COMBAT.comboChainFrom, s.startup + s.active);
const inActive = (t: number, s: { startup: number; active: number }) => t >= s.startup - EPS && t < s.startup + s.active - EPS;

/** Charge 0..1 for a press held `holdT` seconds: 0 at COMBAT.chargeHold, 1 at COMBAT.chargeFull. */
export const chargeFor = (holdT: number): number => {
  const c = (holdT - COMBAT.chargeHold) / (COMBAT.chargeFull - COMBAT.chargeHold);
  return c <= EPS ? 0 : c >= 1 - EPS ? 1 : c; // snap only the exact boundaries (n · FIXED_DT float residue)
};
/** Touch `chargeAttack` wind-up time from entry (200 ms after touch-down) to full spin ring (1.00 s total, matching desktop). */
export const TOUCH_CHARGE_FULL = 0.8;

/** Spin numbers for a charge value. */
export function spinFor(charge: number) {
  const s = COMBAT.spin;
  return {
    radius: lerp(s.radiusMin, s.radiusMax, charge),
    damage: lerp(s.damageMin, s.damageMax, charge),
    poise: lerp(s.poiseMin, s.poiseMax, charge),
    speed: lerp(s.speedMin, s.speedMax, charge),
    heavy: charge >= s.heavyFrom - EPS,
  };
}

/** T1.1: the throw preview's reused scratch (no allocation per previewed step). */
const PREVIEW_BODIES: { a: Actor; box: Box3; vx: number; vz: number }[] = [];
/** T1.4: the hostile bodies' bounds and velocities, snapshotted ONCE per step for every preview of that step. */
let PREVIEW_N = 0;
let PREVIEW_AT = NaN;
/** (the snapshot is also keyed by the world it was taken in: two sims can share a sim time) */
let PREVIEW_WORLD: unknown = null;
/** T1.4: no contact with a body whose centre is behind the launch plane during the first LAUNCH_CLEAR m of travel. */
export const LAUNCH_CLEAR = 0.6;
const PV_DIR = { x: 0, y: 0, z: 0 };
const PV_LEAD = { x: 0, y: 0, z: 0 };
const PV_P = { x: 0, y: 0, z: 0 };
const PV_Q = { x: 0, y: 0, z: 0 };
const PV_D = { x: 0, y: 0, z: 0 };
const PV_AT = { x: 0, y: 0, z: 0 };
const PV_BOX: Box3 = { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };
const PV_REAL: Box3 = { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };
const PV_ENTRY = { x: 0, y: 0, z: 0 };
const PV_CP = { x: 0, y: 0, z: 0 };
const PV_GROUND: { y: number; solid: Solid | null } = { y: 0, solid: null };
const segT = segmentBoxT;
/** How far gravity has pulled a player's shuriken down `t` seconds after it left: the closed form of the semi-implicit
 *  whole steps of Shuriken.flightStep (½·g·tg·(tg + dt) at every step's end). */
function shurikenDropAt(t: number): number {
  const tg = Math.max(0, t - COMBAT.shurikenFlatTime);
  return 0.5 * COMBAT.shurikenGravity * tg * (tg + FIXED_DT);
}
/** How far above its goal, `d` m away, a LOCKED shuriken is aimed (m): nothing within throwAutoRange, beyond it the drop
 *  gained since that range (so there is no jump there). Past the end of its life it is raised no further. */
function lockedRaise(d: number): number {
  if (d <= COMBAT.throwAutoRange) return 0;
  const t = Math.min(d / COMBAT.shurikenSpeed, COMBAT.throwLife);
  return Math.max(0, shurikenDropAt(t) - shurikenDropAt(COMBAT.throwAutoRange / COMBAT.shurikenSpeed));
}
/** The unit direction of a LOCKED shuriken from `origin` at `goal` (the lock's led chest): straight at it within
 *  throwAutoRange, raised against the drop beyond. */
function lockedShurikenDir(origin: Vec3, goal: Vec3): Vec3 {
  const to = sub3(goal, origin);
  to.y += lockedRaise(dist3(origin, goal));
  return norm3(to);
}
/** Margin (m) on the "out of reach" side before HudView.lockOutOfReach flips back to in-reach (stops edge flicker).
 *  Always errs on the out-of-reach side — never move this margin to the in-reach side, or the mark could say "within
 *  reach" when a throw falls short. */
const LOCK_REACH_MARGIN = 0.5;
/** Would `weapon`, launched from `origin` along the unit `dir`, meet the moving body `real` (velocity `vx`, `vz`) before
 *  its life ends (shortened by `marginM` m for hysteresis) or it meets the terrain? Mirrors Shuriken.flightStep at whole
 *  steps (if Shuriken.flightStep ever changes, shurikenrange.test.ts's `hit === !lockOutOfReach` row holds them together).
 *  Solids are not looked at: cover on the way does not put a target out of reach. */
function flightReaches(ctx: SimContext, origin: Vec3, dir: Vec3, weapon: 'shuriken' | 'fire', real: Box3, vx = 0, vz = 0, marginM = 0): boolean {
  const bolt = weapon === 'fire';
  const sp = bolt ? ABILITY.fire.boltSpeed : COMBAT.shurikenSpeed;
  const radius = bolt ? ABILITY.fire.boltRadius : COMBAT.shurikenRadius;
  const life = Math.max(0, (bolt ? ABILITY.fire.range / ABILITY.fire.boltSpeed : COMBAT.throwLife) - marginM / sp);
  if (life <= EPS) return false;
  const box = PV_BOX;
  const d = PV_D;
  if (bolt && vx === 0 && vz === 0) {
    box.min.x = real.min.x - radius;
    box.min.y = real.min.y - radius;
    box.min.z = real.min.z - radius;
    box.max.x = real.max.x + radius;
    box.max.y = real.max.y + radius;
    box.max.z = real.max.z + radius;
    const dist = sp * life;
    d.x = dir.x * dist;
    d.y = dir.y * dist;
    d.z = dir.z * dist;
    return segT(origin, d, box) >= 0;
  }
  const dt = FIXED_DT;
  const p = PV_P;
  p.x = origin.x;
  p.y = origin.y;
  p.z = origin.z;
  let vy = dir.y * sp;
  for (let t = 0; life - t > EPS; t += dt) {
    const stepDt = Math.min(dt, life - t);
    if (!bolt && t >= COMBAT.shurikenFlatTime - EPS) vy -= COMBAT.shurikenGravity * stepDt;
    d.x = dir.x * sp * stepDt;
    d.y = vy * stepDt;
    d.z = dir.z * sp * stepDt;
    const k = t + stepDt;
    const ox = vx * k;
    const oz = vz * k;
    box.min.x = real.min.x - radius + ox;
    box.min.y = real.min.y - radius;
    box.min.z = real.min.z - radius + oz;
    box.max.x = real.max.x + radius + ox;
    box.max.y = real.max.y + radius;
    box.max.z = real.max.z + radius + oz;
    const ht = segT(p, d, box);
    // (entered below the terrain: the ground caught it first)
    if (ht >= 0) return bolt || p.y + d.y * ht >= ctx.physics.terrainHeight(p.x + d.x * ht, p.z + d.z * ht);
    p.x += d.x;
    p.y += d.y;
    p.z += d.z;
    if (!bolt && p.y < ctx.physics.terrainHeight(p.x, p.z)) return false;
  }
  return false;
}
/** T1.1: `bodyless` without the allocating view(): the actor's `noBodyContact` flag, and its `presence` FIELD when it
 *  keeps one (the Hollow Ronin, the phantom and the Bandit King do; an actor without one always has its body). */
export function cheapBodyless(a: Actor): boolean {
  const x = a as { noBodyContact?: boolean; presence?: unknown };
  return x.noBodyContact === true || (typeof x.presence === 'number' && x.presence < PHANTOM.hittablePresence);
}

export class PlayerCombat implements PlayerCombatModule {
  private action: CombatAction | null = null;
  readonly lock = new LockOn();
  // attack press / hold tracking (own clock — works for scripted input and the real Input alike)
  private holding = false;
  private holdT = 0;
  private chargeArmed = false;
  private buffer = 0;
  /** The attack buffer survives the one step deferred by a jump-cancel (it must not expire before start() sees it). */
  private carryAttack = false;
  // combo
  private lastIndex: number | null = null;
  private sinceSwipe = Infinity;
  /**
   * Seconds since the last jump press made during a swipe — our own copy of the motor's jump buffer (MOVE.jumpBuffer),
   * used only while the motor does not publish `MotorView.jumpBuffered`.
   */
  private jumpPressT = Infinity;
  private airSwipes = 0;
  // shurikens
  private shurikenMax: number = COMBAT.shurikenMax;
  private ammo: number = this.shurikenMax;
  private regenT = 0;
  private throwCd = 0;
  /**
   * The current throw, from its press: released (spawned) at COMBAT.throwStartup, its upper-body anim override lasts
   * COMBAT.throwAnimTime. `dir` = the aim captured at the press (camera ray); `released` once the shuriken left the hand.
   */
  private throwing: { t: number; dir: Vec3; released: boolean; target?: Actor | null; shadow?: boolean } | null = null;
  // assassination prompt
  private assassin: AssassinationTarget | null = null;
  /** C: 2.2–5 m straight-run rear approach target (early 'Assassinate' prompt; press kept until <= 2.2 m). */
  private approach: AssassinationTarget | null = null;
  private approachPending: { target: Actor; until: number } | null = null;
  private chargeNow = 0;
  private chargeStageNow: 'heavy' | 'spin' | undefined = undefined;
  private touchChargeBuffer = 0;
  private touchChargeQuickRelease = false;
  /** The swipe lunge velocity forced this step (see swipeDrive), else null. */
  private drive: { x: number; z: number } | null = null;
  /** The attack press that started the current hold was released THIS step (its time is already in holdT). */
  private releasedNow = false;
  /**
   * A charge release that came while its swipe was still running (e.g. a whiff's longer recovery) after the hold had
   * reached chargeHold: the spin it asked for starts as soon as that swipe ends (never silently lost).
   */
  private pendingSpin = false;
  // combat depth (see depth.ts)
  /** Combat's own clock (sum of the step dts). */
  private clock = 0;
  /** Clock of the last attack press. */
  private pressAt = -Infinity;
  /** Clock at which the last ground swipe's active frames end (the rhythm window is measured from it). */
  private prevActiveEnd = -Infinity;
  /** The rhythm window of the current combo: [opens, closes] on the combat clock, or null. */
  private window: { opens: number; closes: number; announced: boolean } | null = null;
  /** Clock of the last perfect dodge (riposte), whether it was used, and a press waiting for the roll to allow it. */
  private perfectAt = -Infinity;
  private riposteUsed = true;
  private ripostePending = false;
  private bus: SimContext['events'] | null = null;
  /** Kind of the last swipe and whether it whiffed (POC debug / HUD). */
  private last: { rhythm: SwipeRhythm; whiffed: boolean; air: boolean; index: number; move?: SpecialMove } | null = null;
  /** CONTROL CUES computed at the end of the last update (empty when dead / interrupted). */
  private cues: ControlCue[] = [];
  /** Combat clock of the last wall kick (a 'wall' jump event). */
  private kickAt = -Infinity;
  /** V2: the back slash's cooldown ends at this combat clock. */
  private backReadyAt = -Infinity;
  /** HEAVY button buffer (s left), like the attack buffer. */
  private heavyBuffer = 0;
  /** V3: the boss abilities' state (charges, cooldowns, active effects). */
  readonly ab = new AbilityState();
  /** V3 Fire: a cast under way (the bolt leaves the hand at ABILITY.fire.startup). */
  /** FIRE's cast (A9: hold to charge). `holding` while R is down (the press step counts as held); `level` 1–3 by hold
   *  time (ABILITY.fire.levelTimes), never past the charges owned; the charges are spent and the bolt leaves on release
   *  (at the earliest `startup` after the press). */
  private casting: { t: number; dir: Vec3; target: Actor | null; shadow?: boolean; holding: boolean; held: number; level: 1 | 2 | 3 } | null = null;
  /** Active Dragon's Breath charged-swirl ground fire waves (0.6–0.9 s each; cleared only on respawn). */
  private readonly swirlWaves: SwirlFireWave[] = [];
  /** A9: the last committed Phase step's clock (the motor's stepLockout, mirrored for the cue and the press). */
  private lastStepAt = -Infinity;
  /** A9 (the demo-video bug): R / F pressed while busy (a swing, a throw, a dodge, a landing) are BUFFERED like the
   *  attack — COMBAT.attackBuffer of REAL time — and fire on the first legal frame; a hurt, a dodge or death clears them.
   *  The buffer spends nothing by itself and fires once per press. F keeps the stick it was pressed with. */
  private fireBuf = 0;
  private phaseBuf = 0;
  private phaseBufMove = { x: 0, y: 0 };
  /** DENIED PRESSES: why a buffered press could not act yet (emitted as abilityDenied if its buffer runs out unused). */
  private fireBufWhy: DenyReason | null = null;
  private phaseBufWhy: DenyReason | null = null;
  /** This step's real (un-hit-stopped) length. */
  private realDtNow = 0;
  // ---- A10 the fodder-kill reward
  readonly streak = new StreakState();
  /** The player's hits seen on the bus since the last update (kills → streak / spill / heal; sword hits → ink beads). */
  private readonly hitQueue: { targetId: number; kind: string; killed: boolean; pos: Vec3 }[] = [];
  /** The player's HP at combat's last look (a drop = damage taken: the streak ends). */
  private lastHp = NaN;
  /** The finishable enemy the prompt names this step (null when none, or when an assassination prompt wins). */
  /** D: sneaking/Phased rear backstab target (heavy/berserker/lieutenant), priority below assassinate and above Finish. */
  private backstabTarget: Actor | null = null;
  private finishTarget: Actor | null = null;
  /** A10 STEALTH HEAL: whether each assassination's victim was AWARE at the strike (anything but 'unaware'), by id. */
  private readonly assassinAware = new Map<number, boolean>();
  /** Spawn ids whose CURRENT life already paid (heal, ink spill, streak step): a body that reports `killed` twice pays
   *  once. An enemy that comes back when the world goes back to the last save is taken out again (`forgetKills`): its
   *  next kill pays again. What counts for the run (score, kill-earned hearts) is the game's own unique count. */
  private readonly killed = new Set<number>();
  /** AUTO TARGET: whom the last sword attack went at (a running combo stays on him). */
  private comboTarget: Actor | null = null;
  /** A10 OPENERS: targets whose current finishable state one of HIS openers opened (id → when, and its window's end). */
  private readonly openedBy = new Map<number, { at: number; until: number }>();
  /** When the last PROTECTED finisher began (REWARD.finisher.protectGap). */
  private lastFinisherAt = -Infinity;
  /** A2 Phase: this step's phaseStep direction (one-shot), and the step whose motor result must still be read. */
  private phaseDir: { x: number; z: number } | null = null;
  private phasePending: { from: Vec3; dir: Vec3; gapOk: boolean; time: number } | null = null;
  /** A3: the directive this step's update returned (afterMotor adds what a committed Phase step grants THIS step). */
  private lastDirective: MotorDirective | null = null;
  /** A2: the Phase step's i-frames run until this combat-clock time (EXACTLY ABILITY.phase.iframes from the press). */
  private stepIframesUntil = -Infinity;
  /** A2: the last tick a protected window (a step's i-frames or the dodge's) was active, and the dodge block after a
   *  step's i-frames (no dodge until it ends: two protected windows are separated by ABILITY.phase.iframeGap). */
  private lastProtectedAt = -Infinity;
  private dodgeBlockUntil = -Infinity;
  /** A2: the attack that ended an invisibility strikes "from the shadows" (× strikeDamageMul, heavy) — bound to THAT
   *  accepted attack: a sword action, a throw or a cast (never an assassination); used once, on its first strike. */
  private shadow: { action?: CombatAction; throw?: object; cast?: object; at?: number } | null = null;
  /** A4 Fire: the STICKY pick shared by the mark and the press (the marked enemy is the one that gets hit). */
  /** T1.5 each weapon's resolved target and mark (per step), the step's shared pick, and the release count. */
  private readonly wAim: Record<'shuriken' | 'fire', { step: number; T: Actor | null; mark: Actor | null; pick: Actor | null; vx: number; vz: number; freshStep: number; wasFresh: boolean }> = {
    shuriken: { step: NaN, T: null, mark: null, pick: null, vx: 0, vz: 0, freshStep: -10, wasFresh: false },
    fire: { step: NaN, T: null, mark: null, pick: null, vx: 0, vz: 0, freshStep: -10, wasFresh: false },
  };
  /** Step counter for idle throw/Fire preview cadence (every 3rd step while not aiming/throwing/casting; Captain 0d8d2221). */
  private previewStep = 0;
  /** Counter of actual previewContact sweeps run (read by cadence tests). */
  previewSweeps = 0;
  private pickStep = NaN;
  private pickNow: Actor | null = null;
  /** Releases whose pressed target could not be met by either vector (rule 3 (c)). */
  aimBrokenAtRelease = 0;
  /** The HUD's second mark (proposed HudView.fireTarget): Fire's own mark when it differs from throwTarget. */
  private fireTargetNow: Vec3 | null = null;
  /** (tests / bench) each weapon's MARK at its last press (what its own preview promised). */
  readonly pressPredicted: { shuriken: Actor | null; fire: Actor | null } = { shuriken: null, fire: null };
  /** This step's motor view (fireTargetAt's callers do not pass it). */
  private motorNow: MotorView | null = null;
  /** This step's standing-in-water state (shared by wind-up fire gathering and release). */
  private inWaterNow = false;
  /** (one predicate instance: no closure per step; T1.1 — a CHEAP body test with no view() call: an actor's own
   *  `noBodyContact` flag and its `presence` field when it keeps one (the Hollow Ronin, the phantom, the Bandit King);
   *  an actor without the field always has its body) */
  private readonly bodied = (a: Actor): boolean => !cheapBodyless(a) && !untargetableNow(a) && !hiddenPhantom(a); // (the throw / Fire pick: bodied, targetable, not an un-agro white)
  /** In a level with battles, free throw / Fire auto-aim also skips enemies across an unwon battle's edge (outside a battle: `this.bodied` unchanged). */
  private throwFilter(ctx: SimContext, self: Actor): (a: Actor) => boolean {
    return ctx.level.battles ? (a) => this.bodied(a) && !hitCrossesEdge(ctx, a, self.id) : this.bodied;
  }
  /** A2: the sim time of the last ability-clock tick (the Player skips combat.update while hurt: the clocks catch up). */
  private abilityTime = NaN;
  /** B1: the look and stick at the last accepted attack / heavy press (what a buffered press executes with). */
  private pressSnap: { cameraYaw: number; move: { x: number; y: number } } | null = null;
  /** …and the heavy button's own (V2.2 B1). */
  private heavySnap: { cameraYaw: number; move: { x: number; y: number } } | null = null;
  /** The camera yaw at the charge RELEASE (a delayed spin still goes where the camera looked then). */
  private releaseYaw: number | null = null;
  /** C4: the throw auto-target — one sticky pick shared by every thrown projectile (the Fire bolt reuses it). */
  readonly autoAim = new AutoAim();
  /** A throw is possible right now (ammo, cooldown, mode, nothing pending): the auto-target is kept fresh while it is. */
  private throwPossible = false;
  /** Seconds the live lock has had no clear line from the chest (throws yield to the auto pick after LOCK_THROW_YIELD). */
  private lockOccludedT = 0;
  /** Combat clock of the last attack action started (swipe, spin, drop, assassination, throw): the one hook "any attack
   *  ends X" rules (PHASE) read. */
  lastAttackAt = -Infinity;
  /** Seconds of continuous grounded sprint (the sprint attack needs COMBAT.sprintAttack.minSprint). */
  private sprintT = 0;
  /** The current slide already cut (one slide attack per slide). */
  private slideCutUsed = false;
  /** The lock target's chest when last seen, and whether it is unseen now (see update()). */
  private lockSeen: Vec3 | null = null;
  private lockUnseen = false;
  /** HudView.lockOutOfReach: would E (while R charges: the Fire bolt) fall short of the lock now — see updateLockReach. */
  private lockOutOfReachNow = false;
  /** Target id + weapon of the last lockOutOfReachNow reading (so 0.5 m hysteresis applies only to the same lock & weapon). */
  private lockReachId: number | null = null;
  private lockReachWeapon: 'shuriken' | 'fire' = 'shuriken';
  /** Where combat aims at the lock target: its live feet / chest, or the frozen last-seen chest while it is unseen. */
  private lockAimPos(lt: Actor): Vec3 {
    return this.lockUnseen && this.lockSeen ? this.lockSeen : lt.pos;
  }
  /** Combat clock until which a locked player still faces the target after an attack / charge / throw. */
  private faceUntil = -Infinity;
  /** The camera yaw of this step's input (the charge step faces it). */
  private cameraYaw = 0;
  /** D1: feet height of the surface the current airtime began from (ground, roof, ledge, wall / climb let go); NaN
   *  until the first step (a spawn / respawn in mid-air counts its own height as the launch). */
  private launchY = NaN;
  /** A dive stalled on a cliff in this airtime: no second one until he has touched ground, water or a wall (mashing attack would hang him there). */
  private dropSpent = false;
  /** Counter (Lead 5c62f827): dives released earlier because stillness was counted from the press (0 in Watch/spring). */
  dropEarlyStalls = 0;
  /** The impact step of a drop: its noise goes on that step's directive. */
  private dropNoise = false;
  /**
   * B. The RHYTHM clock: real (unscaled) seconds, so hit-stop never moves the timed window. The host scales the step
   * dt by a `timeScale` event's scale for its duration (real s); combat mirrors that from the event (until SimContext
   * publishes the factor itself) — a host that does not apply hit-stop passes FIXED_DT and nothing is divided.
   */
  private rclock = 0;
  private freezeLeft = 0;
  private freezeScale = 1;
  /** Absolute dodge / jump lock (combat clock): a whiff's or a missed drop's, whatever action runs meanwhile. */
  private lockUntil = -Infinity;
  /** A dodge pressed in the last DODGE_LOCK_BUFFER of a lock: fired on the step the lock ends. */
  private dodgeQueued = false;

  constructor(private deps: PlayerCombatDeps) {}

  // ------------------------------------------------------------------------------------------ PlayerCombatModule
  /** Chest of who a throw would hit now (lock in sight → auto pick), null when none or no throw is possible. */
  private throwTargetNow: Vec3 | null = null;
  hud(): CombatHud & { affordances: ControlCue[]; fireTarget?: Vec3 | null } {
    const lockOn = this.lock.target ? (this.lockUnseen && this.lockSeen ? { ...this.lockSeen } : chestOf(this.lock.target)) : null;
    return {
      affordances: this.cues,
      shuriken: this.ammo,
      shurikenMax: this.shurikenMax,
      charge: this.chargeNow,
      ...(this.chargeStageNow ? { chargeStage: this.chargeStageNow } : {}),
      prompt: (this.assassin || this.approach) && this.action === null ? 'Assassinate' : this.backstabTarget && this.action === null ? ('Backstab' as never) : this.finishTarget && (this.action === null || this.recoveryCancelsToFinisher()) ? ('Finish' as never) : null,
      lockOn,
      // (a shuriken flies at the lock all the same and drops short: it never goes at somebody he did not lock; a Fire
      // release is refused — see handleCast)
      ...(lockOn && this.lockOutOfReachNow ? { lockOutOfReach: true } : {}),
      throwTarget: this.throwTargetNow,
      ...(this.fireTargetNow ? { fireTarget: this.fireTargetNow } : {}), // (T1.5: HudView.fireTarget, #210 — absent unless Fire is ready and its target differs)
      abilities: this.ab.views(),
      // A10 (proposed HudView.streak): the kill streak — count, tier and the best this run
      streak: { count: this.streak.count, tier: this.streak.tier, best: this.streak.best },
      // A9 (proposed HudView field): Fire's charge while R is held (the attack rate is CharacterView's: attackRate())
      ...(this.casting?.holding ? { fireCharge: this.fireChargeView() } : this.swirlFireChargeView() ? { fireCharge: this.swirlFireChargeView()! } : {}),
    } as CombatHud & { affordances: ControlCue[] };
  }

  // ---- V3 abilities (PlayerCombatModule's optional seam)
  grantAbility(id: AbilityId): void {
    this.ab.grant(id);
  }
  clearAbilities(): void {
    this.ab.clear();
  }
  abilities(): readonly AbilityId[] {
    return this.ab.list();
  }
  refill(): void {
    this.ammo = this.shurikenMax;
    this.ab.refill();
    this.lastHp = NaN; // (A10: a restore / resume sets HP — that step's change is not damage)
  }
  /** How many shurikens he can carry from now on (the hidden finds). `gained`: he has just found one, so the hand grows by what the
   *  maximum grew; the ones he had thrown are not refilled. Otherwise his hand is full (a spawn, a resume). It outlives a
   *  death, a respawn and a refill: only the next call changes it. */
  setShurikenMax(max: number, gained: boolean): void {
    const old = this.shurikenMax;
    this.shurikenMax = Math.max(0, Math.floor(max));
    if (gained) this.ammo = Math.min(this.shurikenMax, this.ammo + Math.max(0, this.shurikenMax - old));
    else this.ammo = this.throwing && !this.throwing.released ? Math.max(0, this.shurikenMax - 1) : this.shurikenMax;
    if (this.ammo >= this.shurikenMax) this.regenT = 0;
  }

  interrupt(reason: InterruptReason): void {
    this.action = null;
    // transient state never outlives an interruption: the rhythm window (no later swipeWindow), an unused riposte, the
    // wall-kick drop window, a queued dodge, the cues of the interrupted moment
    this.cues = [];
    this.assassin = null;
    this.approach = null;
    this.approachPending = null;
    this.backstabTarget = null;
    this.finishTarget = null; // (the HUD reads it before the next update recomputes it: no `Finish` on a body that is gone)
    this.throwTargetNow = null;
    this.window = null;
    this.perfectAt = -Infinity;
    this.riposteUsed = true;
    this.ripostePending = false;
    this.kickAt = -Infinity;
    this.dodgeQueued = false;
    this.pendingSpin = false;
    this.chargeNow = 0;
    this.chargeStageNow = undefined;
    this.touchChargeBuffer = 0;
    this.touchChargeQuickRelease = false;
    this.sprintT = 0;
    this.pressSnap = null;
    this.heavySnap = null;
    this.releaseYaw = null;
    this.casting = null;
    this.fireBuf = 0; // (A9: a hurt, a dodge or death clears the ability buffers)
    this.phaseBuf = 0;
    this.shadow = null;
    this.phaseDir = null;
    // (v4.4 seam) a Phase attempt pending this step is dropped when the step's update is interrupted: a hit or death
    // inside it — the Player discards the directive's phaseStep and the motor answers 'blocked' — commits nothing
    this.phasePending = null;
    // the still Phase ends on damage, a hazard return, death (moving, dodging and parkour do not end it)
    if ((reason === 'hurt' || reason === 'hazard' || reason === 'dead' || reason === 'respawn') && this.ab.stillLeft > 0) this.ab.endStill();
    if (reason === 'respawn') this.swirlWaves.length = 0;
    if (reason === 'dead' || reason === 'respawn') {
      this.ab.vanishLeft = 0;
      this.ab.endBerserk(); // (cut short by death / respawn: its cooldown starts now)
      this.stepIframesUntil = -Infinity;
      this.dodgeBlockUntil = -Infinity;
      this.lockUntil = -Infinity;
      this.autoAim.clear(); // (S2) no sticky pick survives death
      this.throwPossible = false;
      this.lockOccludedT = 0;
      this.launchY = NaN;
      this.dropSpent = false;
    }
    this.chargeNow = 0;
    this.chargeArmed = false;
    this.holding = false;
    this.buffer = 0;
    this.heavyBuffer = 0; // V2.3 B1: no queued heavy survives an interruption either
    this.carryAttack = false;
    this.lastIndex = null;
    this.assassin = null;
    this.drive = null;
    if (this.throwing && !this.throwing.released) this.ammo = Math.min(this.shurikenMax, this.ammo + 1); // never left the hand
    this.throwing = null;
    if (reason === 'dead' || reason === 'respawn') {
      this.lock.drop();
      this.lockOutOfReachNow = false;
      this.lockReachId = null;
      this.airSwipes = 0;
      if (reason === 'respawn') this.lastHp = NaN; // (A10: the respawn's HP reset is not damage; the death ended the streak)
      if (reason === 'respawn') {
        this.ammo = this.shurikenMax;
        this.regenT = 0;
      }
    }
  }

  update(ctx: SimContext, self: PlayerActor, motor: MotorView): MotorDirective {
    const input = ctx.input;
    const dt = ctx.dt;
    this.deps.prune?.();
    this.clock += dt;
    this.previewStep++;
    // the rhythm clock in real seconds: a step the host shortened for hit-stop counts its real length
    const scaled = this.freezeLeft > 0 && dt < FIXED_DT - 1e-9;
    const realDt = scaled ? dt / this.freezeScale : dt;
    if (this.freezeLeft > 0) this.freezeLeft = Math.max(0, this.freezeLeft - realDt);
    this.rclock += realDt;
    this.realDtNow = realDt;
    this.cameraYaw = input.cameraYaw;
    // V3 abilities: clocks — in SIM time since their last tick (the Player skips combat.update while hurt: no clock
    // pauses in hitstun)
    this.advanceClocks(ctx, motor);
    this.rewards(ctx, self);
    this.lockedPresses(ctx);
    this.motorNow = motor;
    const wFoot = ctx.physics.waterAt(motor.pos.x, motor.pos.z);
    this.inWaterNow = motor.mode === 'swim' || (!!wFoot && wFoot.surfaceY > motor.pos.y + 0.05);
    this.phasePending = null; // (an unanswered step — no afterMotor call — never commits)
    if (motor.dodgeInvulnerable || this.clock < this.stepIframesUntil - EPS) this.lastProtectedAt = this.clock;
    if (Number.isNaN(this.launchY) || motor.grounded || motor.mode === 'swim' || ATTACHED_MODES.includes(motor.mode)) {
      this.launchY = motor.pos.y;
      this.dropSpent = false;
    }
    if (this.bus !== ctx.events) {
      // the perfect-dodge riposte listens for the player's own perfectDodge (emitted while the hit resolves)
      this.bus = ctx.events;
      const id = self.id;
      ctx.events.on('perfectDodge', (e) => {
        if (e.id !== id) return;
        this.perfectAt = this.clock;
        this.riposteUsed = false;
        this.ripostePending = false;
      });
      // A10: every hit by the player (kills feed the streak, the ink spill and the finisher's heal; sword hits on a
      // bleeding boss take its beads) — the shuriken's and Fire's land in the projectile pass, after this update
      ctx.events.on('hit', (e) => {
        if (e.attackerId === id) this.hitQueue.push({ targetId: e.targetId, kind: e.kind as string, killed: e.killed, pos: { ...e.pos } });
        // A10 OPENERS: a finisher must be EARNED by a deliberate opener — its hit records the target (and its window)
        const ticks = e.attackerId === id ? FINISHER_OPENERS[e.kind as string] : undefined;
        if (ticks !== undefined) this.openedBy.set(e.targetId, { at: this.clock, until: this.clock + ticks * FIXED_DT });
      });
      // hit-stop: the host scales the next steps' dt by `scale` for `duration` real seconds (the rhythm clock undoes it)
      ctx.events.on('timeScale', (e) => {
        if (e.scale > 0 && e.scale < 1 && e.duration > 0) {
          this.freezeScale = e.scale;
          this.freezeLeft = e.duration;
        }
      });
      // a boss whose encounter resets into bodyless limbo is no longer a lock target (the Hollow Ronin's reset)
      ctx.events.on('bossDisengaged', (e) => {
        if (this.lock.target?.id === e.enemyId) this.lock.drop();
      });
      // a wall kick opens the drop's kick window (until the motor publishes MotorView.sinceWallKick)
      ctx.events.on('jump', (e) => {
        if (e.id === id && e.kind === 'wall') this.kickAt = this.clock;
      });
    }
    if (input.pressed.attack) {
      this.pressAt = this.rclock;
      if (this.riposteOpen()) this.ripostePending = true;
    }
    if (!this.riposteOpen()) this.ripostePending = false;
    if (this.window && !this.window.announced && this.rclock >= this.window.opens - EPS) {
      this.window.announced = true;
      ctx.events.emit('swipeWindow', { ownerId: self.id, duration: Math.max(0, this.window.closes - this.rclock) });
    }
    // ---- timers
    if (this.downedBonused.size) {
      for (const tid of [...this.downedBonused]) {
        const t = ctx.actors.find((o) => o.id === tid);
        if (!t || t.view().anim !== 'knockdown') this.downedBonused.delete(tid);
      }
    }
    if (this.ammo < this.shurikenMax) {
      this.regenT += dt;
      if (this.regenT >= COMBAT.shurikenRegen - EPS) {
        this.ammo++;
        this.regenT = 0;
      }
    } else this.regenT = 0;
    this.throwCd = Math.max(0, this.throwCd - dt * this.attackRate());
    if (this.carryAttack) this.carryAttack = false;
    else this.buffer = Math.max(0, this.buffer - dt);
    this.heavyBuffer = input.pressed.heavy ? COMBAT.attackBuffer : Math.max(0, this.heavyBuffer - dt);
    if (input.pressed.chargeAttack) {
      this.touchChargeBuffer = COMBAT.attackBuffer;
      this.touchChargeQuickRelease = !!input.released.chargeAttack && !input.down.chargeAttack;
    } else {
      this.touchChargeBuffer = Math.max(0, this.touchChargeBuffer - dt);
      if (!input.down.chargeAttack && !input.released.chargeAttack) {
        this.touchChargeBuffer = 0;
        this.touchChargeQuickRelease = false;
      }
    }
    // V2.3 B2: a snapshot never outlives its buffer
    if (this.buffer <= 0 && !input.pressed.attack) this.pressSnap = null;
    if (this.heavyBuffer <= 0) this.heavySnap = null;
    // B1 (V2.1): the attack goes where the player LOOKED at the CLICK — the camera yaw and the stick are saved with each
    // accepted light / heavy press and a buffered press executes with that snapshot (a live lock still resolves live)
    // (V2.2 B1: each button's buffer owns its snapshot; the action that wins dispatch consumes ITS look and stick)
    // (V2.6 ruling: the RAW stick at the click, always — the motor's moveIntent is its previous step and is NOT read)
    const stickNow = (): { x: number; y: number } => ({ ...input.move });
    if (input.pressed.attack) this.pressSnap = { cameraYaw: input.cameraYaw, move: stickNow() };
    if (input.pressed.heavy) this.heavySnap = { cameraYaw: input.cameraYaw, move: stickNow() };
    if (this.action?.kind !== 'swipe') this.sinceSwipe += dt;
    this.jumpPressT += dt;
    if (input.pressed.jump && this.action?.kind === 'swipe') this.jumpPressT = 0;
    if (motor.grounded) this.airSwipes = 0;
    this.sprintT = motor.sprinting && motor.grounded && motor.mode === 'ground' ? this.sprintT + dt : 0;
    if (motor.mode !== 'slide') this.slideCutUsed = false;
    // ---- attack hold clock: holdT = time from the press step to THIS step, the release step included
    this.releasedNow = false;
    if (input.pressed.attack) {
      this.holding = true;
      this.holdT = 0;
      this.buffer = COMBAT.attackBuffer;
      // THE OPENERS: the link exists only inside its timed window. A press inside it (after an applied enemy hit) links;
      // an EARLY press — before the window opens, a mash through the slash — forfeits the link and is consumed (it is
      // not kept for the window); a press after the window waits like any press and starts light ONE.
      // openers 3: once FORFEITED, every click up to the end of what would have been the window is consumed too (it
      // leaves no buffer — nothing replays as light one after the recovery), and the window's cue is never shown
      const o = this.action;
      let consumed = false;
      if (o?.kind === 'swipe' && !o.air && isOpener(o.move) && (DEPTH.sprintChain || DEPTH.slideChain)) {
        const w = this.window;
        const inWindow = !!w && opensLink(o) && this.rclock >= w.opens - EPS && this.rclock <= w.closes + EPS;
        const early = !o.activeDone || (!!w && this.rclock < w.opens - EPS);
        if (inWindow && !o.linkForfeit) o.linkPress = true;
        else if (early || (o.linkForfeit && inWindow)) {
          o.linkForfeit = true;
          if (w) w.announced = true; // (the beat stays for classification; no cue for a window that cannot be used)
          this.buffer = 0;
          consumed = true;
        }
      }
      // B5: a TIMED press (judged on the real-time rhythm clock) must not expire while the action that holds it runs
      // its course in SIMULATION time (slowed by hit-stop): after a direct drop hit it waits out the landing recovery,
      // before a combo step's chain point it waits for that point — it then starts with its original press time
      const q = this.action;
      if (!consumed && DEPTH.rhythm && this.rhythmOfPress() === 'timed') {
        if (q?.kind === 'drop' && q.phase === 'land' && q.hit) this.buffer = Math.max(this.buffer, q.land - q.phaseT + FIXED_DT + EPS);
        else if (q?.kind === 'swipe' && !q.air && q.index < 2) {
          const chainAt = Math.max(COMBAT.comboChainFrom, q.spec.startup + q.spec.active);
          this.buffer = Math.max(this.buffer, chainAt - q.t + FIXED_DT + EPS);
        }
      }
    } else if (this.holding) {
      this.holdT += dt * this.attackRate();
      if (!input.down.attack) {
        this.holding = false;
        this.releasedNow = true;
        this.releaseYaw = input.cameraYaw;
      }
    }

    // AN UNSEEN LOCK TARGET IS AIMED AT WHERE IT WAS LAST SEEN (Ronin feint / phantom teleports): while its presence is
    // below PHANTOM.hittablePresence the lock is kept but every lock point combat uses (swipe yaw, lunge sizing, throw
    // aim, faceYaw, the HUD lock point) is FROZEN at its chest when last seen; live again on the first visible step
    const lt0 = this.lock.target;
    const unseen = !!lt0 && hiddenButAlive(ctx, lt0);
    this.lock.heldPoint = unseen && this.lockSeen ? this.lockSeen : null;
    this.lock.update(ctx, self, unseen);
    const lt1 = this.lock.target;
    if (!lt1) {
      this.lockSeen = null;
      this.lockUnseen = false;
    } else if (lt1 !== lt0 || !unseen) {
      this.lockUnseen = hiddenButAlive(ctx, lt1);
      if (!this.lockUnseen || !this.lockSeen) this.lockSeen = chestOf(lt1);
    } else this.lockUnseen = true;
    const a = this.action;
    if (a) {
      const rate = a.kind === 'swipe' || a.kind === 'windup' || a.kind === 'spin' || a.kind === 'recoil' ? this.attackRate() : 1;
      a.t += dt * rate;
      if (a.kind === 'windup') a.fireHeld = this.inWaterNow ? 0 : (a.fireHeld ?? 0) + dt * rate;
      a.first = false;
    }
    // an action in progress dies when the motor leaves the modes that can attack (the real Player also interrupts)
    // (an action started in the cancellable tail of a dodge roll keeps running while the motor still reports 'dodge':
    // the real motor ends the roll when it sees the action's anim; the StubPlayer just lets the roll run out)
    const keeps = (k: CombatAction) =>
      k.kind === 'plunge' || k.kind === 'assassinate' || k.kind === 'drop' || canAttackIn(motor.mode) || (motor.mode === 'dodge' && k.inRoll) || (k.kind === 'swipe' && k.move === 'slide' && motor.mode === 'slide');
    // an air swipe that reaches the water ends there (no late hit, no pogo off the surface)
    const splashed = this.action?.kind === 'swipe' && this.action.air && motor.mode === 'swim';
    if (this.action && (splashed || motor.mode === 'hurt' || motor.mode === 'dead' || !keeps(this.action))) {
      this.action = null;
      this.chargeArmed = false;
      this.chargeStageNow = undefined;
      this.touchChargeQuickRelease = false;
      this.window = null;
    }
    // a jump-cancel hands this step to the motor's jump: no new action may start on it (a queued attack keeps its
    // buffer and becomes an air swipe next step) — otherwise a pending attack would eat the jump and loop ground swipes
    const jumpCancelled = this.advance(ctx, self, motor);
    // ONE predicate for the prompt and for its activation: idle, a mode that can attack, a valid opening
    // (not on a jump-cancel step: the jump keeps priority and E is not replayed afterwards)
    this.assassin = !jumpCancelled && this.action === null ? this.opening(ctx, self, motor) : null;
    this.approach = !jumpCancelled && this.action === null && !this.assassin ? this.approachOpening(ctx, self, motor) : null;
    if (jumpCancelled) this.approachPending = null;
    this.backstabTarget = !jumpCancelled && this.action === null && !this.assassin && !this.approach && !this.approachPending && motor.grounded && canStartAttack(motor) && motor.mode !== 'swim' ? findBackstabTarget(targetables.of(ctx, self, COMBAT.swipes[0].radius), self) : null;
    // A10: the FINISHER prompt — only where no assassination or backstab prompt shows
    // (on the ground only: the execution is rooted — an air attack on a launched enemy stays a juggle)
    // (REWARD.finisher.cancelsRecovery: also from the RECOVERY of a ground move of his that hit — never its start-up or
    // active frames — the sweep / launcher / heavy that opened the window flows into the execution)
    this.finishTarget = FINISHER.on && !jumpCancelled && (this.action === null || this.recoveryCancelsToFinisher()) && !this.assassin && !this.approach && !this.approachPending && !this.backstabTarget && !this.casting && motor.grounded && canStartAttack(motor) ? this.findFinishable(ctx, self, motor) : null;
    const attackedBefore = this.lastAttackAt;
    if (!jumpCancelled) this.useAbilities(ctx, self, motor);
    const before = this.action;
    if (!jumpCancelled) this.start(ctx, self, motor);
    else if (this.buffer > EPS) this.carryAttack = true;
    if (this.action && this.action !== before) this.action.inRoll = motor.mode === 'dodge';
    // a release past chargeHold while the swipe still runs: keep the spin for when it ends
    if (this.releasedNow && this.chargeArmed && this.holdT >= COMBAT.chargeHold - EPS && this.action?.kind === 'swipe') this.pendingSpin = true;
    if (input.pressed.attack || (this.action && this.action.kind !== 'swipe')) this.pendingSpin = false;
    if (!this.holding && this.action?.kind !== 'windup' && !this.pendingSpin) this.chargeArmed = false;
    if (this.action?.kind === 'windup' && this.action.touch) {
      const c = this.action.t / TOUCH_CHARGE_FULL;
      this.chargeNow = c <= EPS ? 0 : c >= 1 - EPS ? 1 : c;
      this.chargeStageNow = this.chargeNow >= 1 - EPS ? 'spin' : 'heavy';
    } else {
      this.chargeNow = this.action?.kind === 'windup' ? chargeFor(this.holdT) : 0;
      this.chargeStageNow = undefined;
    }
    const pogo = this.strike(ctx, self, motor);
    this.stepSwirlWaves(ctx, self);
    this.drive = this.swipeDrive(ctx, self, motor); // after the strike: contact brakes the lunge on the same tick
    // C4: while a throw is possible keep the auto-target pick fresh (sticky); otherwise it waits
    const ltl = this.lockLive(ctx);
    if (!this.lockUnseen) this.lockOccludedT = ltl && !ctx.physics.lineOfSight(motor.center(), chestOf(ltl), isStairGuard) ? this.lockOccludedT + dt : 0;
    const busy = this.action?.kind === 'assassinate' || this.action?.kind === 'plunge';
    this.throwPossible = this.ammo > 0 && this.throwCd <= EPS && canThrowIn(motor.mode) && (!this.throwing || this.throwing.released) && !busy;
    // (A6: a target without a body — a Ronin's evade, a phantom mid-teleport — is never ranked: it cannot shadow a
    // valid alternate)
    // T1.1: ONE pick for both weapons — kept fresh while EITHER could fire now
    const fireCould = !busy && this.ab.fireReady() && canThrowIn(motor.mode);
    const throwingNow = input.pressed.throw || (!!this.throwing && !this.throwing.released);
    const castingNow = input.pressed.ability2 || !!this.casting || this.fireBuf > 0;
    if ((this.throwPossible || fireCould) && DEPTH.throwAuto) {
      if (this.throwPossible) this.resolveAim(ctx, self, motor, 'shuriken', throwingNow);
      if (fireCould) this.resolveAim(ctx, self, motor, 'fire', castingNow);
    }
    this.handleThrow(ctx, self, motor);
    this.handleCast(ctx, self, motor);
    this.updateLockReach(ctx); // (after the cast's start and release: the flag is about the weapon in hand on this very step)
    // PHASE (still) ends on ANY attack (swipe, release, throw, fire, drop, sprint / slide attack, assassination): that
    // attack strikes from the shadows
    // attack strikes from the shadows — bound to THAT accepted attack (a cast, a throw or a sword action; an
    // assassination or plunge never: it kills anyway)
    if (this.ab.stillLeft > 0 && this.lastAttackAt !== attackedBefore) {
      this.ab.endStill();
      const act = this.action;
      if (this.casting && this.casting.t <= dt + EPS) this.casting.shadow = true;
      else if (this.throwing && !this.throwing.released && this.throwing.t <= EPS) this.throwing.shadow = true;
      else if (act && act.kind !== 'assassinate' && act.kind !== 'plunge') this.shadow = { action: act };
    }
    if (this.shadow?.action && this.action !== this.shadow.action) this.shadow = null;
    let d = this.directive(motor, pogo);
    this.ctxDodgePressed = !!input.pressed.dodge;
    d = this.abilityDirective(d, motor);
    // the dodge / jump lock of a whiff or a missed drop holds whatever action runs (B3); a dodge pressed in its last
    // DODGE_LOCK_BUFFER is kept and fires on the step the lock ends (earlier presses are dropped)
    if (this.locked()) {
      if (input.pressed.dodge && this.lockUntil - this.clock <= DODGE_LOCK_BUFFER + EPS) this.dodgeQueued = true;
      d = { ...d, allowDodge: false, allowJump: false };
    } else if (this.dodgeQueued && !(this.clock < this.dodgeBlockUntil - EPS)) {
      this.dodgeQueued = false;
      // A2.2: the directive requests the dodge itself (MotorDirective.dodgeNow — the motor's seams read it); the input
      // write stays only as the fallback for a motor without dodgeNow (main's today): both mean ONE dodge on this step
      if (d.allowDodge) {
        d = { ...d, dodgeNow: true };
        input.pressed.dodge = true;
      }
    }
    this.cues = this.affordances(ctx, self, motor, d);
    this.lastDirective = d;
    return d;
  }

  /**
   * CONTROL CUES: what the player can do RIGHT NOW (the HUD decides what to show). Cheap: one pass over the actors
   * (distance first, a line-of-sight ray only for the few candidates in range), ≤ 3 projectiles, pickLockTarget once.
   */
  private affordances(ctx: SimContext, self: PlayerActor, motor: MotorView, d: MotorDirective): ControlCue[] {
    // every cue reuses the predicate of the action it advertises (a cue that lies teaches the wrong thing — review S5)
    const out: ControlCue[] = [];
    const a = this.action;
    const me = chestOf(self);
    // a press now would start a swipe: idle, or a ground swipe at its chain point (the same rule as start())
    // (the gate applies only while that opener's link is switched ON: with it off the cue is main's)
    const openerLinkEnabled = a?.kind === 'swipe' && (a.move === 'sprint' ? DEPTH.sprintChain : a.move === 'slide' && DEPTH.slideChain);
    const openerCanChain = !openerLinkEnabled ||
      (opensLink(a) && !a.linkForfeit && !!this.window && this.rclock >= this.window.opens - EPS && this.rclock <= this.window.closes + EPS);
    const chainable = !!a && a.kind === 'swipe' && !a.air && a.index < 2 && a.t >= Math.max(COMBAT.comboChainFrom, a.spec.startup + a.spec.active) - EPS && openerCanChain;
    const free = canStartAttack(motor) && (!a || chainable);
    // the timed window advertises only while a timed follow-up is actually possible (a chainable swipe, or idle within
    // the combo with a next step to come)
    const windowOpen =
      free && !!this.window && this.rclock >= this.window.opens - EPS && this.rclock <= this.window.closes + EPS && (chainable || (!a && this.nextIndex() > 0));
    // attack: the target the swipe would really pick, and its body inside the blade's height band
    const hh = COMBAT.swipes[0].halfHeight;
    const nextIdx = Math.min(2, chainable && a?.kind === 'swipe' ? a.index + 1 : this.nextIndex());
    const nb = COMBAT.swipes[nextIdx];
    const mt = free ? this.swipeAim(ctx, self, motor, nextIdx, 'normal', nb.startup + nb.active).target : null;
    // (and in sight NOW: a lock kept through its loss-of-sight grace does not advertise a swing at a hidden body)
    const strikable = !!mt && mt.bounds().max.y >= me.y - hh && mt.bounds().min.y <= me.y + hh && this.inSight(ctx, me, mt, chestOf(mt));
    let fight = false;
    let throwable = false;
    let telegraph = false;
    let lockable = 0;
    for (const o of ctx.actors) {
      if (o === self || !o.alive() || o.faction === self.faction || untargetableNow(o)) continue;
      const c = chestOf(o);
      const dx = c.x - me.x;
      const dz = c.z - me.z;
      // beyond every range below (squared, with a 1e-6 margin): skipped without its view or Math.hypot (both allocate);
      // anything nearer is judged exactly as before
      const dy = c.y - me.y;
      if (dx * dx + dy * dy + dz * dz > CUE_SCAN_RANGE * CUE_SCAN_RANGE * (1 + 1e-6) || hiddenPhantom(o)) continue;
      const h = Math.hypot(dx, dz);
      const d3 = Math.hypot(dx, c.y - me.y, dz);
      // (his view only where it decides something: beyond the other ranges, or once he is seen)
      const near = d3 <= Math.max(COMBAT.lockRange, 25);
      let tel = near ? undefined : o.view().telegraph;
      if (!near && d3 > (tel ? TELEGRAPH_REACH[tel] : 0)) continue;
      const seen = this.inSight(ctx, me, o, c);
      // Aim cues (lock-on, throw, incoming ranged tell) look through watch-guard; melee cues (charge) never do.
      const aimSeen = seen || ctx.physics.lineOfSight(me, c, isStairGuard);
      if (!aimSeen) continue;
      if (near && !telegraph) tel = o.view().telegraph;
      // charge: an ALERT hostile close, in direct melee sight and at the player's level (one a spin could actually meet)
      if (seen && h <= 6 && Math.abs(c.y - me.y) <= COMBAT.spin.halfHeight + 0.9 && o.awareness() === 'alert') fight = true;
      // dodge: a wind-up in sight whose attack can reach the player from where it stands
      if (tel && d3 <= TELEGRAPH_REACH[tel]) telegraph = true;
      if (d3 <= COMBAT.lockRange) lockable++;
      if (d3 <= 25 && !hitCrossesEdge(ctx, o, self.id) && angleTo(ctx.input.cameraPos, ctx.input.aimDir, c) <= COMBAT.aimAssistAngle) throwable = true;
    }
    if ((strikable && free) || windowOpen) out.push('attack');
    // HEAVY / LAUNCHER cues: the heavy against armour (a major, a heavy samurai) or a COMMITTED wind-up; the launcher when
    // the combo's third step is pending against a light enemy
    if (free && motor.grounded) {
      const launcherNext = this.heavyPressBecomes(a) === 'launcher';
      const armouredOf = (t: Actor) => isMajorEnemy(t) || t.view().ninjaClass === 'heavy' || t.view().guard === 'deflect';
      if (launcherNext) {
        // (only against a LAUNCHABLE light enemy the launcher itself would reach: see launchable())
        if (this.launchable(ctx, self, motor)) out.push(CUE_LAUNCHER);
      } else {
        // the heavy is taught from the first encounter: an armoured (or committed-wind-up) soft / locked target within
        // HEAVY_CUE_RANGE, before the player has ever pressed it
        const ht = this.lockLive(ctx) ?? this.softPick(ctx, self, this.wantDir(ctx), BLOW.heavy, HEAVY_CUE_RANGE);
        if (ht && Math.hypot(ht.pos.x - motor.pos.x, ht.pos.z - motor.pos.z) <= HEAVY_CUE_RANGE && (armouredOf(ht) || ht.view().telegraphCommitted)) out.push(CUE_HEAVY);
      }
    }
    const assnHold = !!(this.assassin || this.approach || this.approachPending);
    if (!a && !assnHold && canSlideAttack(motor) && !this.slideCutUsed) out.push(CUE_SLIDE);
    else if (!a && !assnHold && canSprintAttack(motor) && this.sprintT >= COMBAT.sprintAttack.minSprint - EPS && !this.specialOffBearing(ctx, self, motor)) out.push(CUE_SPRINT);
    if (a?.kind === 'windup' || (fight && canStartAttack(motor) && !a)) out.push('charge');
    // throw: the same gates as the action (ammo, mode, cooldown, no throw pending, not mid-assassination)
    const busy = a?.kind === 'assassinate' || a?.kind === 'plunge';
    const throwReady = this.ammo > 0 && canThrowIn(motor.mode) && this.throwCd <= EPS && (!this.throwing || this.throwing.released) && !busy;
    const lockThrow = !!this.lock.target && this.lock.target.alive() && !this.lockUnseen && ctx.physics.lineOfSight(me, chestOf(this.lock.target), isStairGuard);
    // the throw cue: a throw is possible and it would go somewhere (the lock, the auto pick, or — auto off — the cone)
    // (re-judged after this step's throw: a throw just pressed or cooling down shows no mark)
    // who the throw would REALLY hit: the throw lock (in sight — occluded, it would hit the cover: nobody), else the auto
    // pick; with a live lock the free-aim cone never advertises a throw (S3)
    let intended: Actor | null = null;
    const tl0 = throwReady && this.throwPossible ? this.throwLock(ctx) : null;
    if (tl0) {
      // a live LOCK owns the aim: the mark is the first body the throw at it would contact (S1)
      intended = ctx.physics.lineOfSight(motor.center(), chestOf(tl0), isStairGuard) ? tl0 : null;
      if (intended && DEPTH.throwAuto) intended = this.firstBodyOnThrow(ctx, self, motor, intended);
      if (intended && (hitCrossesEdge(ctx, intended, self.id) || hiddenPhantom(intended))) intended = null;
    } else if (throwReady && this.throwPossible && DEPTH.throwAuto) {
      // T1.5: the shuriken's OWN mark (its resolved target, when its preview contacts it)
      this.resolveAim(ctx, self, motor, 'shuriken');
      intended = this.wAim.shuriken.mark;
    } else if (throwReady && this.throwPossible) intended = this.autoAim.target && this.autoAim.target.alive() ? this.autoAim.target : null;
    // A3: when no shuriken can leave NOW (none in hand, on cooldown, mid-throw) the mark is the FIRE shot — only when a
    // cast could start now (the same gates as the press: idle, a charge ready, a throwing mode), and it names the
    // FIRST body along the bolt's own path (its speed and radius), cover first → no mark
    const fireNow = !a && !this.casting && this.ab.fireReady() && canThrowIn(motor.mode) && !busy;
    // A9: while R is HELD (charging) the mark is Fire's — the release goes where it points
    const fireHeld = !!this.casting?.holding;
    if (DEPTH.throwAuto && (fireHeld || (!(throwReady && this.throwPossible) && fireNow))) {
      const lt = this.lockLive(ctx);
      if (lt && !bodyless(lt) && ctx.physics.lineOfSight(motor.center(), chestOf(lt), isStairGuard)) {
        intended = this.firstBodyOnThrow(ctx, self, motor, lt, true);
        if (intended && (hitCrossesEdge(ctx, intended, self.id) || hiddenPhantom(intended))) intended = null;
      } else {
        this.resolveAim(ctx, self, motor, 'fire');
        intended = this.wAim.fire.mark;
      }
    }
    // T1.5.1: no mark the HUD cannot draw (a live lock may sit off screen after the camera turns: the lock is kept, the
    // mark is not shown)
    this.throwTargetNow = intended && DEPTH.throwAuto && onScreenMark(ctx.input, chestOf(intended)) ? chestOf(intended) : null;
    // T1.5: Fire's own mark as a SECOND mark (HudView.fireTarget) when a cast could start and it differs — T1.5.1: under
    // a live LOCK too (the lock owns both weapons' aim; Fire's first contact at the lock is its mark)
    this.fireTargetNow = null;
    if (DEPTH.throwAuto && throwReady && this.throwPossible && fireNow) {
      const lt = this.lockLive(ctx);
      let mR: Actor | null;
      if (lt) {
        mR = !bodyless(lt) && ctx.physics.lineOfSight(motor.center(), chestOf(lt), isStairGuard) ? this.firstBodyOnThrow(ctx, self, motor, lt, true) : null;
        if (mR && (hitCrossesEdge(ctx, mR, self.id) || hiddenPhantom(mR))) mR = null;
      } else {
        this.resolveAim(ctx, self, motor, 'fire');
        mR = this.wAim.fire.mark;
      }
      if (mR && mR !== intended && onScreenMark(ctx.input, chestOf(mR))) this.fireTargetNow = chestOf(mR);
    }
    if (throwReady && (DEPTH.throwAuto ? !!intended : this.lock.target ? lockThrow : throwable)) out.push('throw');
    // (in a level with battles: only whom Q would take)
    if (!this.lock.target && lockable > 0 && pickLockTarget(targetables.of(ctx, self, COMBAT.lockRange), self, ctx.input)) out.push('lockOn');
    if (this.lock.target && this.lock.switchCandidate(ctx, self)) out.push('switchTarget');
    if ((this.assassin || this.approach) && this.action === null) out.push(this.assassin?.kind === 'above' ? 'plunge' : 'assassinate');
    else if (this.backstabTarget && this.action === null) out.push('backstab');
    else if (this.finishTarget && (this.action === null || this.recoveryCancelsToFinisher())) out.push(CUE_FINISH);
    else if (!a && this.dropReady(ctx, self, motor)) out.push('dropAttack');
    if (free && this.cutWouldLand(ctx, self, motor)) out.push('cutArrow');
    if (telegraph && d.allowDodge !== false && (motor.mode === 'ground' || motor.mode === 'air' || motor.mode === 'slide')) out.push('dodge');
    // V3 abilities: available right now (unlocked, charged, off cooldown, and — Fire / Phase — nothing else running)
    if (motor.mode !== 'dead') {
      const idle = !a && !this.casting;
      if (this.ab.berserkReady()) out.push(CUE_BERSERK);
      if (idle && this.ab.fireReady() && canThrowIn(motor.mode)) out.push(CUE_FIRE);
      // A9: 'fireCharge' — a charged cast is possible (≥ 2 charges: hold R) or one is being held
      if (this.casting?.holding || (idle && this.ab.fireReady() && this.ab.fireCharges >= 2 - EPS && canThrowIn(motor.mode))) out.push(CUE_FIRE_CHARGE);
      // the step (free) whenever the motor would take one: off its lockout, and in the air only with air steps left
      const airLeft = (motor as { airPhaseLeft?: number }).airPhaseLeft;
      const stepOk = this.ab.stepReady() && this.stepLockoutOver() && (motor.grounded || airLeft === undefined || airLeft > 0);
      if (idle && (stepOk || this.ab.stillReady())) out.push(CUE_PHASE);
    }
    return out;
  }

  /**
   * cutArrow: a swipe pressed NOW would cut a hostile projectile — the swipe the press would start (its facing from the
   * soft aim, its own start-up and active frames), the projectile's path over that time (≤ 3 considered), and the cut
   * point reached before the projectile's first impact (cover, or the player's own body) and in sight of the blade.
   */
  private cutWouldLand(ctx: SimContext, self: PlayerActor, motor: MotorView): boolean {
    const list = this.deps.projectiles?.();
    if (!list) return false;
    // the swipe a press on the NEXT step would start: its spec, facing, step (the same rule and curve as startSwipe,
    // support-limited) and active frames; the projectile moves once more (this step) before that press
    const air = !motor.grounded && motor.mode !== 'swim';
    const a = this.action;
    // the press would not swing at all: an assassination / plunge or a drop attack takes it (review S2)
    if (!a && (this.assassin || (air && this.dropReady(ctx, self, motor)))) return false;
    // R5 S2: while the next press would be a SPRINT / SLIDE attack the cue is suppressed (its own planner is not
    // previewed yet)
    if (!a && ((canSlideAttack(motor) && !this.slideCutUsed) || (canSprintAttack(motor) && this.sprintT >= COMBAT.sprintAttack.minSprint - EPS))) return false;
    // S3 (V2.1): nor while the next press would be a DIRECTIONAL light (its stroke and step are not previewed)
    if (motor.grounded) {
      const idx = !a ? this.nextIndex() : a.kind === 'swipe' && !a.air && (chainsAsLight(a.move) || linksAsLight(a)) && a.index < 2 ? a.index + 1 : -1;
      if (idx >= 0 && this.directionalOf(ctx, self, motor, idx)) return false;
    }
    const index = Math.min(2, a?.kind === 'swipe' ? a.index + 1 : this.nextIndex());
    // the SPEC the next press would really start: the combo step and how the press lands in the rhythm window
    let rhythm: SwipeRhythm = 'normal';
    if (!air && index > 0 && DEPTH.rhythm) {
      const dd = this.rclock + FIXED_DT - this.prevActiveEnd;
      rhythm = dd < DEPTH.timedWindowStart - EPS ? 'mash' : dd > DEPTH.timedWindowEnd + EPS ? 'late' : 'timed';
    }
    const base: SwipeSpec = air ? COMBAT.airSwipe : COMBAT.swipes[index];
    const spec = shapeSwipe(base, index, air, rhythm);
    const lungeTime = spec.startup + spec.active;
    const { target, yaw } = this.swipeAim(ctx, self, motor, index, rhythm, lungeTime);
    const f = forwardFromYaw(yaw);
    const planned = air ? 0 : this.plannedStep(self, target, index, rhythm, lungeTime, (base.startup + base.active) / lungeTime);
    const stepDist = planned > 0 && motor.grounded ? Math.min(planned, this.supportedRun(ctx, motor, f, planned).run) : 0;
    const stepT = DEPTH.stepFrac.swipe[index] * lungeTime;
    const disp = (t: number) => {
      const u = Math.min(1, t / Math.max(stepT, 1e-6));
      return stepDist * (1 - (1 - u) * (1 - u));
    };
    const c0 = motor.center();
    const centreAt = (t: number) => ({ x: c0.x + f.x * disp(t), y: c0.y, z: c0.z + f.z * disp(t) });
    const bodyR = BODY_SIZE.player.radius;
    const halfH = motor.height / 2;
    let n = 0;
    for (const p of list) {
      if (!p.alive() || !isCuttable(p)) continue;
      const v = p.view();
      if (v.stuck || v.owner === self.faction) continue;
      if (n++ >= 3) break;
      const r = p.radius;
      const posAt = (i: number) => ({ x: v.pos.x + v.vel.x * i * FIXED_DT, y: v.pos.y + v.vel.y * i * FIXED_DT, z: v.pos.z + v.vel.z * i * FIXED_DT });
      const samples = (q0: Vec3, q1: Vec3) => {
        const len = Math.hypot(q1.x - q0.x, q1.y - q0.y, q1.z - q0.z);
        const m = Math.max(1, Math.ceil(len / Math.max(0.05, r)));
        return Array.from({ length: m + 1 }, (_, k) => ({ x: q0.x + ((q1.x - q0.x) * k) / m, y: q0.y + ((q1.y - q0.y) * k) / m, z: q0.z + ((q1.z - q0.z) * k) / m }));
      };
      const touches = (q: Vec3, c: Vec3) => Math.hypot(q.x - c.x, q.z - c.z) <= bodyR + r && Math.abs(q.y - c.y) <= halfH + r;
      // the segment it flies on THIS step (before the press): body or cover first → nothing to cut
      const blocked = (i: number, c: Vec3) => {
        const q0 = posAt(i);
        const q1 = posAt(i + 1);
        return !ctx.physics.lineOfSight(q0, q1) || samples(q0, q1).some((q) => touches(q, c));
      };
      if (blocked(0, c0)) continue;
      // action step j (a.t = j · dt) runs on absolute step 1 + j: the projectile's segment then is posAt(1 + j) → posAt(2 + j)
      for (let j = 0; j * FIXED_DT < lungeTime - EPS; j++) {
        const t = j * FIXED_DT;
        const c = centreAt(t);
        if (t >= spec.startup - EPS) {
          const w = facingWedge(c, yaw, spec.radius, spec.arcDeg, spec.halfHeight);
          for (const q of samples(posAt(1 + j), posAt(2 + j))) {
            if (touches(q, c)) break; // it reaches the body before the blade
            if (boxInWedge({ min: addScaled3(q, { x: 1, y: 1, z: 1 }, -r), max: addScaled3(q, { x: 1, y: 1, z: 1 }, r) }, w) && ctx.physics.lineOfSight(c, q)) return true;
          }
        }
        if (blocked(1 + j, c)) break;
      }
    }
    return false;
  }

  /**
   * A jump the motor will perform as soon as the directive allows it: pressed this step, or still in the motor's
   * jump buffer. The motor's own `jumpBuffered` wins when it publishes one — specified as still valid through the
   * UPCOMING motor step (the motor projects its buffer by the current dt); until then we mirror its buffer with the
   * same constant, which matches the motor at the expiry boundary.
   */
  private jumpWanted(ctx: SimContext, motor: MotorView): boolean {
    if (ctx.input.pressed.jump) return true;
    const published = motor.jumpBuffered;
    if (published !== undefined) return published;
    return this.jumpPressT <= MOVE.jumpBuffer + EPS;
  }

  // ------------------------------------------------------------------------------------------ transitions
  /** Advance / finish the running action; true exactly when a ground swipe was jump-cancelled on this step. */
  private advance(ctx: SimContext, self: PlayerActor, motor: MotorView): boolean {
    const a = this.action;
    if (!a) return false;
    switch (a.kind) {
      case 'swipe':
        if (!a.activeDone && a.t >= a.spec.startup + a.spec.active - EPS) {
          a.activeDone = true;
          // THE SWING BOUNCE: decided when the active frames end — some target deflected the swing and NONE was hit (a
          // cleave through the heavy's guard into another enemy continues): a RECOIL recovery replaces the swing's own
          // (no combo advance — the string restarts —, the attack buffers cleared, a dodge allowed from its first tick,
          // neither a finisher opening nor a recovery to cancel)
          if (a.deflected && !a.hitEnemy) {
            this.action = { kind: 'recoil', t: 0, first: true, dur: SWING_RECOIL };
            this.lastIndex = null;
            this.buffer = 0;
            this.heavyBuffer = 0;
            this.pressSnap = null;
            this.heavySnap = null;
            return false;
          }
          const over = a.t - (a.spec.startup + a.spec.active); // sim seconds past the end of the active frames
          if (!a.connected && DEPTH.whiffCost) {
            // A. it hit nothing: a longer recovery, and no dodge / jump for whiffDodgeLock — an ABSOLUTE lock on combat,
            // so a buffered next swipe cannot shed it
            a.whiffed = true;
            a.spec = { ...a.spec, recovery: a.spec.recovery + DEPTH.whiffRecoverExtra };
            this.lockUntil = Math.max(this.lockUntil, this.clock - over + DEPTH.whiffDodgeLock);
          }
          // S3: a sprint attack that CONNECTED has the shorter planted recovery (a miss keeps the full one + the whiff costs)
          if (a.move === 'sprint' && a.connected) a.spec = { ...a.spec, recovery: COMBAT.sprintAttack.recoveryHit };
          // THE OPENERS: a connected sprint / slide attack opens light two's timed window from its real active end
          if (opensLink(a) && DEPTH.rhythm) {
            this.prevActiveEnd = this.rclock - over;
            // (an opener already forfeited by an early click never shows the cue)
            this.window = { opens: this.prevActiveEnd + DEPTH.timedWindowStart / this.attackRate(), closes: this.prevActiveEnd + DEPTH.timedWindowEnd / this.attackRate(), announced: !!a.linkForfeit };
          }
        }
        if (this.last && this.action === a) this.last.whiffed = a.whiffed;
        if (a.t >= swipeTotal(a.spec) - EPS) {
          if (!a.air) {
            // a sprint / slide attack or a heavy never chains: the next press is swipe 1; the launcher ENDS the combo as the
            // light finisher would
            // (an opener's link happens only inside its window, during the recovery: once it has recovered the next press
            // is light ONE)
            this.lastIndex = a.move === 'launcher' ? 2 : chainsAsLight(a.move) ? a.index : null;
            this.sinceSwipe = 0;
          }
          this.action = null;
        } else if (!a.air && (chainsAsLight(a.move) || (a.move === 'launcher' && a.connected)) && motor.grounded && !this.locked() && this.jumpWanted(ctx, motor) && a.t >= jumpCancelFrom(a.spec) - EPS) {
          // jump-cancel (like the dodge): from the chain point a jump — pressed now or still buffered by the motor —
          // ends a ground swipe on the step the motor jumps; the combo index survives
          this.lastIndex = a.index;
          this.sinceSwipe = 0;
          this.action = null;
          this.window = null; // the next attack is an air swipe
          return true;
        }
        return false;
      case 'windup':
        if (a.touch) {
          const full = a.t / TOUCH_CHARGE_FULL >= 1 - EPS;
          if (ctx.input.released.chargeAttack || this.touchChargeQuickRelease) {
            this.touchChargeQuickRelease = false;
            this.releaseTouchCharge(ctx, self, motor, a.touch, full);
          } else if (!ctx.input.down.chargeAttack) {
            // cancelled without release (Input.cancelTouchCharge / blur / menu / entrance): break off with no blow
            this.action = null;
            this.chargeNow = 0;
            this.chargeStageNow = undefined;
          }
          return false;
        }
        if (!this.holding) this.startSpin(ctx, self, motor);
        return false;
      case 'spin': {
        const s = COMBAT.spin;
        const rec = a.t - s.active;
        if (a.t >= s.active + s.recovery - EPS) this.action = null;
        else if (rec >= s.cancelFrom - EPS && ctx.input.pressed.jump && motor.grounded) this.action = null; // jump-cancel
        return false;
      }
      case 'plunge': {
        const t = a.target;
        if (!t.alive() || !ctx.actors.includes(t) || a.t >= COMBAT.assassinPlungeMaxTime - EPS) {
          this.action = null; // gone / dead / too long: abort (no event, no hit, invulnerability ends this step)
          return false;
        }
        if (hitCrossesEdge(ctx, t, self.id) || standsBy(ctx.physics, t)) a.untracked = true;
        const gap = motor.pos.y - t.bounds().max.y;
        if (motor.pos.y < t.pos.y - PLUNGE_BELOW) {
          this.action = null; // fell past it (or it was lifted away): no strike from below
          return false;
        }
        if (!motor.grounded) a.airborne = true;
        if (gap <= PLUNGE_STRIKE_GAP || (motor.grounded && a.airborne)) {
          // the strike needs contact: close horizontally, nothing in between, the target still unaware, and no battle's
          // rule turning the blow (he stands by now, or its edge lies between them): else an ordinary landing
          const contact =
            gap <= PLUNGE_ABORT_GAP &&
            distXZ(motor.pos, t.pos) <= COMBAT.assassinAboveRadius &&
            clearPath(ctx, motor.center(), t.bounds()) &&
            (isUnawareForAssassination(t.awareness()) || !!a.viaPhase) &&
            !standsBy(ctx.physics, t) &&
            !hitCrossesEdge(ctx, t, self.id);
          if (contact) this.assassinate(ctx, self, t, yawToward(motor.pos, t.pos), null, a.t);
          else this.action = null;
        }
        return false;
      }
      case 'assassinate':
        if (a.t >= (a.dur ?? (a.finisher ? REWARD.finisher.duration : COMBAT.assassinTime)) - EPS) this.action = null;
        return false;
      case 'recoil':
        if (a.t >= a.dur - EPS) this.action = null;
        return false;
      case 'drop':
        this.advanceDrop(ctx, self, motor, a);
        return false;
    }
  }

  /** The drop's phases: hang → dive (until the ground, water or the target's head) → landing recovery. */
  private advanceDrop(ctx: SimContext, self: PlayerActor, motor: MotorView, a: DropAction): void {
    a.phaseT += ctx.dt;
    // As soon as the dive's target is protected by an unwon battle's edge, stop tracking it and keep heading down to a.to.
    if (a.target && hitCrossesEdge(ctx, a.target, self.id)) a.target = null;
    if (a.phase === 'hang') {
      // (Lead 5c62f827) Count stillness from the press through hang + dive so a player already resting on a cliff face
      // never hangs > 0.30 s motionless; an ordinary dive moves on step 1 of dive and resets a.stalled to 0 immediately.
      if (dist3(motor.pos, a.stallFrom) <= DIVE_STALL_MOVE) a.stalled += ctx.dt;
      else {
        a.stalled = 0;
        Object.assign(a.stallFrom, motor.pos);
      }
      if (a.phaseT >= DROP.startup - EPS) {
        a.phase = 'dive';
        a.phaseT = 0;
        a.startY = motor.pos.y;
      }
      return;
    }
    if (a.phase === 'dive') {
      if (motor.mode === 'swim') {
        // into water: no shockwave, normal swimming
        this.emitDropImpact(ctx, self, motor.pos, 0, Math.max(0, a.startY - motor.pos.y), false);
        this.action = null;
        return;
      }
      // physical ground first: the impact resolves against THAT surface (a slab, a closed gate, a roof)
      if (motor.grounded && a.phaseT > EPS) {
        this.dropImpact(ctx, self, motor, a, null, motor.pos.y);
        return;
      }
      // B2: steep, non-walkable support stops the fall without grounding the motor — a terminal contact too (the
      // motor's slide takes over at once); until MotorView publishes steepContact, a ray under the feet + a stalled fall
      const stalled = a.phaseT > 2 * ctx.dt && motor.vel.y > -0.5 * DROP.diveSpeed;
      // (his feet alone tell: on a slide-off top the motor lets the falling speed run on, so it reads as a full dive there)
      if (dist3(motor.pos, a.stallFrom) <= DIVE_STALL_MOVE) {
        a.stalled += ctx.dt;
        if (a.phaseT > 2 * ctx.dt) a.diveStalled += ctx.dt;
      } else {
        a.stalled = 0;
        a.diveStalled = 0;
        Object.assign(a.stallFrom, motor.pos);
      }
      if (stalled) {
        // (the body rests on a slope by its rim: the surface under its centre can be ≈ radius · tan(slope) below the feet)
        const hit = ctx.physics.raycast({ x: motor.pos.x, y: motor.pos.y + 0.1, z: motor.pos.z }, { x: motor.pos.x, y: motor.pos.y - 1.5, z: motor.pos.z });
        if (hit) {
          this.dropImpact(ctx, self, motor, a, null, hit.point.y);
          this.action = null; // no landing recovery on a slope: the motor slides
          return;
        }
      }
      // a body is a landing surface only while it is in the world, alive, vertically at the feet (−0.5 … 0.3 m to its
      // head), within directRadius and with nothing solid between the feet and its head (B1)
      const t = a.target;
      if (t && t.alive() && ctx.actors.includes(t) && !bodyless(t)) {
        const head = t.bounds().max.y;
        const gap = motor.pos.y - head;
        const onHead =
          gap >= -0.5 &&
          gap <= 0.3 &&
          distXZ(motor.pos, t.pos) <= DROP.directRadius &&
          ctx.physics.lineOfSight({ x: motor.pos.x, y: motor.pos.y + 0.05, z: motor.pos.z }, { x: t.pos.x, y: head - 0.05, z: t.pos.z });
        if (onHead) {
          this.dropImpact(ctx, self, motor, a, t, t.pos.y);
          return;
        }
      }
      // stalled with nothing to land on: no impact, no recovery, no lock — he slides or falls on and can act at once
      if (a.stalled >= DIVE_STALL_TIME - EPS) {
        if (a.diveStalled < DIVE_STALL_TIME - EPS) this.dropEarlyStalls++;
        this.action = null;
        this.dropSpent = true;
        return;
      }
      if (a.phaseT > DIVE_MAX_TIME) this.action = null; // an exceptional safety net only
      return;
    }
    // landing recovery; the motor's slide takes over on steep ground
    if (motor.mode === 'slide' || a.phaseT >= a.land - EPS) {
      this.action = null;
      if (a.hit) {
        // (a DIRECT hit only — a shockwave-only graze gives no free combo step)
        // a hit chains: the dive counts as combo step 1 — the next press is step 2, timed when pressed in the window
        // that opened at the impact
        this.lastIndex = 0;
        this.sinceSwipe = 0;
      }
    }
  }

  /** The landing: direct hit under the blade, a light shockwave around it, events, noise, recovery. */
  /**
   * The landing on the surface at height `surfaceY` (the ground / roof reached, or the one the struck body stands on):
   * the height factor is startY − surfaceY (D2, as predicted). Direct hit under the blade, a light shockwave around it —
   * both only with a clear line from the impact (never through the floor it landed on). DIRECT → landHit + the timed
   * follow-up; shockwave only (a graze) → LAND_GRAZE, no combo step; nothing → landMiss + the dodge lock (D4).
   */
  private dropImpact(ctx: SimContext, self: PlayerActor, motor: MotorView, a: DropAction, body: Actor | null, surfaceY: number): void {
    const at = { x: motor.pos.x, y: surfaceY, z: motor.pos.z };
    const n = dropNumbers(a.startY - surfaceY);
    const hostile = hostileTo(self.faction);
    const centre = { x: at.x, y: at.y + 0.6, z: at.z };
    let direct = false;
    let graze = false;
    const struck = new Set<number>();
    for (const t of targetsInSphere(ctx, centre, DROP.directRadius, hostile, { yMin: at.y - 1, yMax: at.y + 2.2 })) {
      if (t !== body && !clearPath(ctx, centre, t.bounds())) continue;
      struck.add(t.id);
      const res = this.deliver(ctx, t, makeHit(self, t, { kind: DROP_HIT_KIND, damage: n.directDamage, knockback: DROP.waveKnockback * 0.6, heavy: true, poiseDamage: n.directPoise, from: at, lift: 0 }));
      direct = direct || res.applied;
    }
    for (const t of targetsInSphere(ctx, centre, n.waveRadius, hostile, { yMin: at.y - 1, yMax: at.y + 1 })) {
      if (struck.has(t.id) || !clearPath(ctx, centre, t.bounds())) continue;
      const res = this.deliver(ctx, t, makeHit(self, t, { kind: DROP_HIT_KIND, damage: n.waveDamage, knockback: DROP.waveKnockback, heavy: false, poiseDamage: COMBAT.swipes[0].poise, from: at, lift: 0.2 }));
      graze = graze || res.applied;
    }
    this.emitDropImpact(ctx, self, at, n.waveRadius, n.height, direct || graze, direct);
    this.dropNoise = true;
    a.phase = 'land';
    a.phaseT = 0;
    a.first = true; // the landing's one-shots
    a.hit = direct;
    a.land = direct ? DROP.landHit : graze ? LAND_GRAZE : DROP.landMiss;
    const hit = direct;
    if (!direct && !graze) this.lockUntil = Math.max(this.lockUntil, this.clock + DROP.landMissLock);
    a.impactAt = this.clock;
    a.offBody = body ? { x: motor.pos.x - body.pos.x, y: 0, z: motor.pos.z - body.pos.z } : null;
    if (hit) {
      this.prevActiveEnd = this.rclock;
      this.window = DEPTH.rhythm ? { opens: this.rclock + DEPTH.timedWindowStart / this.attackRate(), closes: this.rclock + DEPTH.timedWindowEnd / this.attackRate(), announced: false } : null;
    }
  }

  /** `hit` = it damaged someone (VFX); `direct` (extra field) = a body was struck under the blade. */
  private emitDropImpact(ctx: SimContext, self: PlayerActor, pos: Vec3, radius: number, height: number, hit: boolean, direct = false): void {
    const e = { ownerId: self.id, pos: { ...pos }, radius, height, hit, direct };
    ctx.events.emit('dropImpact', e);
  }

  /**
   * The drop conditions (rule 1 b): airborne and falling (or within ≈ 0.1 s of the apex) — or attached to a wall /
   * climb / ledge — with ≥ DROP.minHeight of air below; ≥ DROP.kickMinHeight within DROP.kickWindow of a wall kick;
   * ≥ FORCED_MIN_HEIGHT with sneak held (down + attack).
   */
  private dropReady(ctx: SimContext, self: PlayerActor, motor: MotorView): boolean {
    const attached = ATTACHED_MODES.includes(motor.mode);
    if (!attached && motor.mode !== 'air') return false;
    if (this.dropSpent) return false;
    const g = airUnder(ctx, self, motor.pos);
    // the kick window (plan §10.4: "jump into a wall, kick up, come down with a drop"): any time within kickWindow of a
    // wall kick — rising off the kick included — with kickMinHeight of air below
    // the motor's own clock (every real wall kick) or, on a motor that does not publish it, the 'wall' jump event
    const sinceKick = Math.min(motor.sinceWallKick ?? Infinity, this.clock - this.kickAt);
    if (sinceKick <= DROP.kickWindow + EPS && g.height >= DROP.kickMinHeight - EPS) return true;
    if (!attached && motor.vel.y > APEX_VY) return false;
    if (g.height < DROP.minHeight - EPS) return false;
    // D1: a real height advantage — the airtime began from a surface ≥ LAUNCH_RISE above the landing surface (a plain
    // or double jump from the same level never dives); attached, the wall / climb point itself is the launch
    const plan = this.dropPlan(ctx, self, motor);
    return this.launchY - plan.surfaceY >= LAUNCH_RISE - EPS;
  }

  /** V2.2 B3: THE landing plan — one cone-filtered choice used by eligibility (dropReady), the cue and execution. */
  private dropPlan(ctx: SimContext, self: PlayerActor, motor: MotorView): { g: ReturnType<typeof airUnder>; to: Vec3; target: Actor | null; surfaceY: number } {
    const g = airUnder(ctx, self, motor.pos);
    const lt = this.lock.target && this.lock.target.alive() && !this.lockUnseen ? this.lock.target : null;
    return { g, ...diveTarget(ctx, self, motor.pos, g.below, lt, { yaw: ctx.input.cameraYaw, half: COMBAT.softHalfAngle }) };
  }

  private startDrop(ctx: SimContext, self: PlayerActor, motor: MotorView): void {
    this.lastAttackAt = this.clock;
    const { to, target, surfaceY } = this.dropPlan(ctx, self, motor);
    const dive = Math.max(0, motor.pos.y - (target ? target.bounds().max.y : to.y));
    const duration = DROP.startup + dive / DROP.diveSpeed;
    // B3 (V2.1): FACING is separate from the landing: the live lock (wherever it is), else the camera at the press —
    // an assisted target is inside the camera cone, so facing it never turns the body away from the look
    // (V2.2 B3: the FACING never follows the landing assist: the live / last-seen lock, else the camera at the press)
    const llive = this.lockLive(ctx);
    const yaw = llive ? yawToward(motor.pos, this.lockAimPos(llive)) : ctx.input.cameraYaw;
    this.action = { kind: 'drop', phase: 'hang', t: 0, first: true, phaseT: 0, startY: motor.pos.y, to, target, surfaceY, yaw, hit: false, land: 0, offBody: null, impactAt: -Infinity, stalled: 0, diveStalled: 0, stallFrom: { ...motor.pos } };
    this.chargeArmed = false;
    // the ring: the frozen landing point and the shockwave of THIS height (startY − landing surface, as at the impact)
    ctx.events.emit('dropStart', { ownerId: self.id, from: { ...motor.pos }, to: { ...to }, duration, radius: dropNumbers(motor.pos.y - surfaceY).waveRadius });
  }

  /**
   * The assassination opening the prompt advertises (and a press would take): any opening when an attack may start;
   * from a wall (climb / hang / wall slide / wall run) only a plunge ('above') — E lets go and plunges.
   */
  private opening(ctx: SimContext, self: PlayerActor, motor: MotorView): AssassinationTarget | null {
    if (motor.mode === 'swim') return null; // no assassination from the water (a plunge needs footing above the target)
    // (filtered BEFORE choosing: a phased-out phantom never hides the next opening)
    const found = (): AssassinationTarget | null => findAssassinationTarget(assassinationTargets.of(ctx, self, Math.max(COMBAT.assassinBehindRange, COMBAT.assassinAboveRadius)), self);
    if (canStartAttack(motor)) return found();
    if (!ATTACHED_MODES.includes(motor.mode)) return null;
    const o = found();
    return o?.kind === 'above' ? o : null;
  }

  /** C: true when horizontal velocity is at least `minSpeed` and aimed within `minCos` of `target`. */
  private straightAt(motor: MotorView, target: Actor, minSpeed: number, minCos: number): boolean {
    const sp = Math.hypot(motor.vel.x, motor.vel.z);
    if (sp < minSpeed) return false;
    const dx = target.pos.x - motor.pos.x;
    const dz = target.pos.z - motor.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 1e-6) return false;
    return (motor.vel.x * dx + motor.vel.z * dz) / (sp * d) >= minCos;
  }

  /** C: 2.2–5 m rear approach prompt — grounded and running/sprinting straight at an eligible enemy's back. */
  private approachOpening(ctx: SimContext, self: PlayerActor, motor: MotorView): AssassinationTarget | null {
    if (!motor.grounded || motor.mode === 'swim' || !canStartAttack(motor)) return null;
    if (Math.hypot(motor.vel.x, motor.vel.z) < APPROACH_MIN_SPEED) return null;
    return findApproachTarget(targetables.of(ctx, self, APPROACH_RANGE), self, (t) => this.straightAt(motor, t, APPROACH_MIN_SPEED, APPROACH_COS));
  }

  /** Start a new action from presses / holds. */
  private start(live: SimContext, self: PlayerActor, motor: MotorView): void {
    // V2.3 B2: the winning press's own look and stick — the light paths use the light snapshot, the heavy branch its
    // own; a drop takes the snapshot of the button that triggered it
    const snap = (sn: { cameraYaw: number; move: { x: number; y: number } } | null): SimContext =>
      sn ? { ...live, input: { ...live.input, cameraYaw: sn.cameraYaw, move: sn.move } } : live;
    const ctx = snap(this.pressSnap);
    const hctx = snap(this.heavySnap);
    const input = ctx.input;
    const a = this.action;
    // assassination replaces the swipe when the prompt shows (this.assassin is only set where it may start)
    // (attack only: E is the shuriken now; `interact` is gamepad-only and not read by combat)
    // C: validate any kept approach press before choosing this step's action (no pulling, no longer reach)
    if (this.approachPending) {
      const ap = this.approachPending;
      const cancelBtn = input.pressed.dodge || input.pressed.jump || input.pressed.throw || input.pressed.heavy || input.pressed.ability1 || input.pressed.ability2 || input.pressed.ability3;
      const stillRunning = motor.grounded && canStartAttack(motor) && ap.target.alive() && this.clock <= ap.until + EPS && this.straightAt(motor, ap.target, APPROACH_KEEP_SPEED, APPROACH_KEEP_COS);
      if (a || cancelBtn || !stillRunning) this.approachPending = null;
    }
    // Saved 5 m press ONLY assassinates its intended target (never a different ninja entering contact first).
    const takeAssassin = !a && this.assassin && (input.pressed.attack || (this.approachPending !== null && this.assassin.kind === 'behind' && this.assassin.target === this.approachPending.target));
    if (takeAssassin) {
      const { target, kind } = this.assassin!;
      this.approachPending = null;
      this.buffer = 0;
      this.chargeArmed = false;
      // an assassination cancels a throw still in the hand: no shuriken leaves during the silent kill, ammo refunded
      if (this.throwing && !this.throwing.released) {
        this.ammo = Math.min(this.shurikenMax, this.ammo + 1);
        this.throwing = null;
      }
      if (kind === 'behind') {
        const snap = assassinationSnap(target, BODY_SIZE.player.radius);
        this.assassinate(ctx, self, target, snap.yaw, snap.pos);
      } else {
        const est = clamp((motor.pos.y - target.bounds().max.y) / COMBAT.assassinPlungeSpeed, MIN_IMPACT_TIME, COMBAT.assassinPlungeMaxTime);
        this.action = { kind: 'plunge', t: 0, first: true, target, yaw: yawToward(motor.pos, target.pos), airborne: !motor.grounded, est, viaPhase: this.ab.stillLeft > 0 };
        this.lastAttackAt = this.clock; // (S3) the attack starts at the press, not at the impact
      }
      this.assassin = null;
      this.approach = null;
      return;
    }
    // C: kept press reaches contact (<= 2.2 m) after enemy became alerted / lost opening → ordinary light attack (not rush)
    if (!a && this.approachPending) {
      const d = Math.hypot(this.approachPending.target.pos.x - motor.pos.x, this.approachPending.target.pos.z - motor.pos.z);
      if (d <= COMBAT.assassinBehindRange + EPS) {
        this.approachPending = null;
        this.buffer = 0;
        this.chargeArmed = false;
        this.startSwipe(ctx, self, motor, 0, false, 'normal');
        return;
      }
      // Still running in (2.2–5 m): keep holding the press without starting sprintAttack or pulling
      this.buffer = 0;
      this.chargeArmed = false;
      return;
    }
    // C: fresh attack press during 2.2–5 m straight-run approach prompt → keep it until <= 2.2 m (never rush attack)
    if (!a && this.approach && input.pressed.attack) {
      this.approachPending = { target: this.approach.target, until: this.clock + APPROACH_HOLD_MAX };
      this.buffer = 0;
      this.chargeArmed = false;
      return;
    }
    // D: BACKSTAB (heavy / berserker / lieutenant from behind while sneaking or Phased): ordinary light swipe,
    // no snap, ordinary recovery; tag ONLY the intended target's hit `backstab: true` because attacking breaks concealment.
    if (!a && !this.assassin && !this.approach && !this.approachPending && this.backstabTarget && input.pressed.attack) {
      const targetId = this.backstabTarget.id;
      this.backstabTarget = null;
      this.buffer = 0;
      this.chargeArmed = false;
      this.startSwipe(ctx, self, motor, 0, false, 'normal');
      if (this.action?.kind === 'swipe') this.action.backstabTargetId = targetId;
      return;
    }
    // A10: the FINISHER replaces the swing when its prompt shows (also out of a hitting move's recovery)
    if ((!a || this.recoveryCancelsToFinisher()) && this.finishTarget && input.pressed.attack) {
      // (the LUNGE's path refused — blocked, a drop, hostile fire, deep water: the press is an ordinary attack)
      if (this.startFinisher(ctx, self, motor, this.finishTarget)) return;
    }
    // the DROP ATTACK: attack pressed in the air with height below (rule 1 b) — before the air swipe (c); the plunge
    // prompt (a) is handled above
    if (!a && (input.pressed.attack || this.heavyBuffer > 0)) {
      const dctx = input.pressed.attack ? ctx : hctx;
      if (this.dropReady(dctx, self, motor)) {
        this.buffer = 0;
        this.heavyBuffer = 0;
        this.startDrop(dctx, self, motor);
        return;
      }
    }
    // SPRINT / SLIDE ATTACK (base moves, plan §11.7): attack during a real slide → the leg cut (one per slide); attack
    // after ≥ minSprint of sprinting → the rush slash. Before the general gate: the slide is not an attack mode.
    if (!a && this.buffer > 0) {
      if (canSlideAttack(motor) && !this.slideCutUsed) {
        this.buffer = 0;
        this.slideCutUsed = true;
        this.startSpecial(ctx, self, motor, 'slide');
        return;
      }
      if (canSprintAttack(motor) && this.sprintT >= COMBAT.sprintAttack.minSprint - EPS && !this.specialOffBearing(ctx, self, motor)) {
        this.buffer = 0;
        this.startSpecial(ctx, self, motor, 'sprint');
        return;
      }
      // B2 (V2.1): a REFUSED sprint / slide attack (the camera too far off the run) is a PLAIN swipe along the camera —
      // never a directional light, never nothing
      if (canSprintAttack(motor) && this.sprintT >= COMBAT.sprintAttack.minSprint - EPS) {
        this.buffer = 0;
        this.startSwipe(ctx, self, motor, this.nextIndex(), false, 'normal');
        return;
      }
    }
    if (!canStartAttack(motor)) return;
    // HEAVY / LAUNCHER (plan §11.10): the heavy button on the ground. In the air it does nothing in V1 (the drop above
    // takes it when its conditions hold).
    const airborne = !(motor.grounded || motor.mode === 'swim');
    if (this.heavyBuffer > 0 && airborne) {
      // (after a stalled dive no second one can start in this airtime: the press is an air swing, as the light one is)
      if (!this.dropSpent) this.heavyBuffer = 0;
      else if (!a) {
        this.heavyBuffer = 0;
        if (this.airSwipes < COMBAT.airSwipe.perAirtime) {
          this.startSwipe(hctx, self, motor, this.airSwipes, true);
          this.airSwipes++;
          return;
        }
      }
    }
    // TOUCH SINGLE-BUTTON HOLD (`chargeAttack`, Captain cde98da6): starts dedicated wind-up at 200 ms without a preliminary
    // quick blow; release before full ring → heavy/launcher, release at full ring → spin; cancel (!down && !released) → no blow.
    if (this.touchChargeBuffer > 0 && !airborne && (live.input.down.chargeAttack || live.input.released.chargeAttack || this.touchChargeQuickRelease)) {
      if (!a) {
        const heavyKind = this.heavyPressBecomes(null) === 'launcher' ? 'launcher' : 'heavy';
        const touch = { heavyKind, chain: false } as const;
        this.touchChargeBuffer = 0;
        this.action = { kind: 'windup', t: 0, first: true, touch };
        live.events.emit('chargeStart', { ownerId: self.id, pos: motor.center() });
        if (live.input.released.chargeAttack || this.touchChargeQuickRelease) {
          this.touchChargeQuickRelease = false;
          this.releaseTouchCharge(live, self, motor, touch, false);
        }
        return;
      }
      const next = this.heavyPressBecomes(a);
      if (next && a.kind === 'swipe' && a.t >= Math.max(COMBAT.comboChainFrom, a.spec.startup + a.spec.active) - EPS) {
        const touch = { heavyKind: next, chain: true } as const;
        this.touchChargeBuffer = 0;
        this.action = { kind: 'windup', t: 0, first: true, touch };
        live.events.emit('chargeStart', { ownerId: self.id, pos: motor.center() });
        if (live.input.released.chargeAttack || this.touchChargeQuickRelease) {
          this.touchChargeQuickRelease = false;
          this.releaseTouchCharge(live, self, motor, touch, false);
        }
        return;
      }
    }
    if (this.heavyBuffer > 0 && !airborne) {
      const H = STROKES.heavy;
      // the heavy executes with ITS press's look and stick (B1): its own local context
      if (!a) {
        this.heavyBuffer = 0;
        if (DEPTH.riposte && this.riposteOpen()) {
          // the dodge-counter's heavy form: the perfect dodge's riposte, as a heavy
          this.ripostePending = false;
          this.riposteUsed = true;
          this.startStroke(hctx, self, motor, 'heavy', H.counterStartup);
        } else if (this.heavyPressBecomes(a) === 'launcher') this.startStroke(hctx, self, motor, 'launcher', STROKES.launcher.startup);
        else this.startStroke(hctx, self, motor, 'heavy', H.startup);
        return;
      }
      // from a LIGHT swipe's chain window (a wide arc counts as a light): L → H (start-up chainStartup), or L, L → the
      // LAUNCHER (L, wide, H is a legal string)
      const next = this.heavyPressBecomes(a);
      if (next && a.kind === 'swipe' && a.t >= Math.max(COMBAT.comboChainFrom, a.spec.startup + a.spec.active) - EPS) {
        this.heavyBuffer = 0;
        if (next === 'launcher') this.startStroke(hctx, self, motor, 'launcher', STROKES.launcher.startup);
        else this.startStroke(hctx, self, motor, 'heavy', H.chainStartup);
        return;
      }
      // (a heavy never chains into a heavy: the buffered press waits for the end of its recovery)
    }
    // LINK (H → L): only after a heavy that HIT, a light press from link.from into its recovery starts light step 2
    if (a?.kind === 'swipe' && a.move === 'heavy' && a.t < a.spec.startup + a.spec.active - EPS && (input.pressed.attack || input.pressed.heavy) && !a.first) a.mashed = true;
    if (this.buffer > 0 && a?.kind === 'swipe' && a.move === 'heavy' && a.connected && !(DEPTH.linkMashGuard && a.mashed) && a.t >= a.spec.startup + a.spec.active + STROKES.link.from - EPS && motor.grounded) {
      this.buffer = 0;
      this.startSwipe(ctx, self, motor, 1, false, 'normal');
      return;
    }
    // C. a riposte: the first swipe pressed within riposteWindow of a perfect dodge (a press made during the roll waits
    // for the roll to allow it); the combo then continues from step 2
    if (DEPTH.riposte && this.ripostePending && this.riposteOpen() && (!a || (a.kind === 'swipe' && a.t >= a.spec.startup + a.spec.active - EPS))) {
      this.ripostePending = false;
      this.riposteUsed = true;
      this.buffer = 0;
      this.startSwipe(ctx, self, motor, 0, false, 'riposte');
      return;
    }
    // charge: the swipe finished and the press that started it is still held (or was released on this very step
    // having reached the threshold: windup + release in one step)
    if (!a && this.chargeArmed && (this.holding || this.releasedNow || this.pendingSpin) && this.holdT >= COMBAT.chargeHold - EPS) {
      this.action = { kind: 'windup', t: 0, first: true };
      ctx.events.emit('chargeStart', { ownerId: self.id, pos: motor.center() });
      if (this.releasedNow || this.pendingSpin) this.startSpin(ctx, self, motor);
      this.pendingSpin = false;
      return;
    }
    if (this.buffer <= 0) return;
    if (!a) {
      this.buffer = 0;
      // SWIM RULE: in the water an attack is the ground chain (no air-swipe budget, no pogo); the lunge is never forced
      // there (swipeDrive stops forcing whenever the motor is not grounded), the motor caps drives at swim speed anyway
      if (motor.grounded || motor.mode === 'swim') {
        const index = this.nextIndex();
        const dirMove = motor.grounded ? this.directionalOf(ctx, self, motor, index) : null;
        if (dirMove) this.startDirectional(ctx, self, motor, dirMove, index);
        else this.startSwipe(ctx, self, motor, index, false, index > 0 ? this.rhythmOfPress() : 'normal');
      }
      else if (this.airSwipes < COMBAT.airSwipe.perAirtime) {
        this.startSwipe(ctx, self, motor, this.airSwipes, true);
        this.airSwipes++;
      }
      return;
    }
    // buffered chain into the next combo step (cancels recovery; never cuts the active frames short)
    if (a.kind === 'swipe' && !a.air && (chainsAsLight(a.move) || linksAsLight(a)) && a.index < 2 && a.t >= Math.max(COMBAT.comboChainFrom, a.spec.startup + a.spec.active) - EPS && (motor.grounded || motor.mode === 'swim')) {
      this.buffer = 0;
      const dirMove = motor.grounded ? this.directionalOf(ctx, self, motor, a.index + 1) : null;
      if (dirMove) {
        this.startDirectional(ctx, self, motor, dirMove, a.index + 1);
        return;
      }
      this.startSwipe(ctx, self, motor, a.index + 1, false, this.rhythmOfPress());
    }
  }

  /** B. How the press that is starting the next combo step was timed against the previous swipe's active frames. */
  private rhythmOfPress(): SwipeRhythm {
    if (!DEPTH.rhythm) return 'normal';
    const d = this.pressAt - this.prevActiveEnd;
    if (d < DEPTH.timedWindowStart - EPS) return 'mash';
    if (d > DEPTH.timedWindowEnd + EPS) return 'late';
    return 'timed';
  }

  private riposteOpen(): boolean {
    return DEPTH.riposte && !this.riposteUsed && this.clock - this.perfectAt <= DEPTH.riposteWindow + EPS;
  }

  private nextIndex(): number {
    if (this.lastIndex === null || this.lastIndex >= 2 || this.sinceSwipe > COMBAT.comboReset + EPS) return 0;
    return this.lastIndex + 1;
  }

  /** THE BEARING (plan §11.10a) of an attack with no lock and NOBODY IN REACH: where the camera LOOKS (`input.cameraYaw`
   *  at the press) — never the move input. With an enemy in reach a sword attack goes at the closest one, wherever the
   *  camera looks (AUTO TARGET, `autoPick`). The charge spin, the slide cut and the drop attack keep their own aim. */
  private wantDir(ctx: SimContext): Vec3 {
    return forwardFromYaw(ctx.input.cameraYaw);
  }

  /** Soft targeting: the lock target if it is in reach, else the best enemy around the wanted direction. */
  /**
   * Who a swipe goes at and where it faces (review B2). A LIVE LOCK OWNS THE YAW: the swipe faces the locked enemy and
   * lunges at it only within its lunge range (else a free step toward it); soft targeting (and the riposte's own pick)
   * only when unlocked. startSwipe, the attack cue and the cutArrow projection all resolve through here.
   */
  private swipeAim(ctx: SimContext, self: PlayerActor, motor: MotorView, index: number, rhythm: SwipeRhythm, lungeTime: number, stroke?: Blow): { target: Actor | null; yaw: number } {
    const lt = this.lockLive(ctx);
    // an unseen lock: face where it was last seen, a free step (never a lunge at where it really is)
    if (lt && this.lockUnseen && this.lockSeen) return { target: null, yaw: yawToward(motor.pos, this.lockSeen) };
    if (lt) {
      const need = surfaceGap(self, lt) - COMBAT.strikeDistance;
      const cap = stroke?.lunge ?? (rhythm === 'riposte' ? DEPTH.riposteStep * lungeTime : COMBAT.swipeLungeMax[Math.min(index, 2)]);
      return { target: need <= cap + EPS ? lt : null, yaw: yawToward(motor.pos, lt.pos) };
    }
    const want = this.wantDir(ctx);
    // AUTO TARGET: the closest one this very blow can reach; else, as before, the best inside the cone round the look (under the same rules)
    const air = !motor.grounded && motor.mode !== 'swim';
    let blow = stroke ?? (air ? BLOW.air : BLOW.light[Math.min(index, 2)]);
    // (the dodge counter dashes; pressed in the air it does not, and its blade is still the first light's)
    if (rhythm === 'riposte') blow = air ? { ...blow, halfHeight: BLOW.light[0].halfHeight } : { ...blow, lunge: DEPTH.riposteStep * lungeTime };
    const auto = this.autoPick(ctx, self, blow);
    const target = auto ?? (rhythm === 'riposte' ? (this.riposteTarget(ctx, self, blow) ?? this.softPick(ctx, self, want, blow)) : this.softPick(ctx, self, want, blow));
    return { target, yaw: target ? yawToward(motor.pos, target.pos) : yawOf(want) };
  }

  /** The first living hostile body a throw at `aimed` would meet (straight, at COMBAT.shurikenRadius), or null when
   *  cover comes first. */
  /** T1.4: snapshot the hostile bodies (bounds, velocity) once per step; every preview of the step reads it. */
  private snapshotBodies(ctx: SimContext, self: PlayerActor): void {
    if (PREVIEW_AT === ctx.time && PREVIEW_WORLD === ctx.physics) return;
    PREVIEW_AT = ctx.time;
    PREVIEW_WORLD = ctx.physics;
    const maxReach = Math.max(COMBAT.shurikenSpeed * COMBAT.throwLife, ABILITY.fire.range) + COMBAT.throwLeadSpeedCap * (COMBAT.throwLife + COMBAT.throwStartup) + 2;
    const lock = this.lock.target;
    const aim = ctx.input.aimDir;
    const cam = ctx.input.cameraPos;
    const cullBehind = !lock && Math.hypot(aim.x, aim.z) > 1e-3;
    let n = 0;
    for (const a of ctx.actors) {
      // (an untargetable actor — a phased-out phantom — is no contact: the correction never re-picks it;
      //  far or behind-camera actors fall away before bounds/flight sweep — measured from cameraPos with full flight-closure
      //  margin so no body on screen or able to close into flight reach is ever skipped: Captain 0d8d2221 / 9d4e9b28, Lead dd67088e)
      if (a === self || !a.alive() || a.faction === self.faction || beyond(self.pos, a, maxReach) || cheapBodyless(a) || untargetableNow(a)) continue;
      if (cullBehind && (a.pos.x - cam.x) * aim.x + (a.pos.z - cam.z) * aim.z < -4) continue;
      const b = PREVIEW_BODIES[n] ?? (PREVIEW_BODIES[n] = { a, box: { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } }, vx: 0, vz: 0 });
      const bb = a.bounds();
      b.a = a;
      b.box.min.x = bb.min.x;
      b.box.min.y = bb.min.y;
      b.box.min.z = bb.min.z;
      b.box.max.x = bb.max.x;
      b.box.max.y = bb.max.y;
      b.box.max.z = bb.max.z;
      const v = (a as { vel?: Vec3 }).vel;
      b.vx = v?.x ?? 0;
      b.vz = v?.z ?? 0;
      n++;
    }
    PREVIEW_N = n;
  }

  /** Valid kept mark check (fast, no raycast/sweep): alive, bodied, targetable, within reach, same side of battle edge. */
  private keptMarkValid(ctx: SimContext, self: PlayerActor, origin: Vec3, m: Actor | null, range: number): boolean {
    if (!m || !m.alive() || cheapBodyless(m) || untargetableNow(m) || hiddenPhantom(m)) return false;
    const ch = chestOf(m);
    if (Math.hypot(ch.x - origin.x, ch.y - origin.y, ch.z - origin.z) > range + 1e-4) return false;
    return !ctx.level.battles || !hitCrossesEdge(ctx, m, self.id);
  }

  /** The mark's preview with the LOCK as the aim (unchanged rule): the first body the ready weapon contacts. */
  private firstBodyOnThrow(ctx: SimContext, self: PlayerActor, motor: MotorView, aimed: Actor | null, bolt = false): Actor | null {
    this.snapshotBodies(ctx, self);
    return this.previewContact(ctx, motor, aimed, bolt ? 'fire' : 'shuriken');
  }

  /**
   * T1.4 THE REAL TRAJECTORY PREVIEW: the first BODY a `weapon` released at `aimed` would contact — aimed exactly as the
   * release will aim it: the bodies where they will be at the release (`throwStartup` / Fire's `startup` from now, then
   * along the flight, constant velocity), led at the projectile's own speed (shared leadPoint's cap), the shuriken's
   * drop, each projectile's own radius, cover first (→ null), and no contact with a body behind the launch plane during
   * the first LAUNCH_CLEAR m. Allocation-light: the step's body snapshot and reused scratch.
   */
  private previewContact(ctx: SimContext, motor: MotorView, aimed: Actor | null, weapon: 'shuriken' | 'fire', dirOverride: Vec3 | null = null, atRelease = false): Actor | null {
    this.previewSweeps++;
    const bolt = weapon === 'fire';
    const o = motor.center();
    const sp = bolt ? ABILITY.fire.boltSpeed : COMBAT.shurikenSpeed;
    const radius = bolt ? ABILITY.fire.boltRadius : COMBAT.shurikenRadius;
    // (one step short of the projectile's life: a contact on its very last step is not promised)
    const life = (bolt ? ABILITY.fire.range / ABILITY.fire.boltSpeed : COMBAT.throwLife) - FIXED_DT;
    // the body updates between this step's press and the release: the throw releases when its clock (0 on the press
    // step, + dt per step after) reaches throwStartup; the cast's clock already counts the press step
    // (A9 Berserk: the attack clocks run attackRate × faster)
    const rate = this.attackRate();
    const rel = bolt ? Math.max(0, Math.ceil(ABILITY.fire.startup / (FIXED_DT * rate) - 1e-6) - 1) : Math.ceil(COMBAT.throwStartup / (FIXED_DT * rate) - 1e-6);
    const delay = rel * FIXED_DT;
    const delayUsed = atRelease ? 0 : delay;
    const dir = PV_DIR;
    let ti = -1;
    for (let i = 0; i < PREVIEW_N; i++) if (PREVIEW_BODIES[i].a === aimed) ti = i;
    if (dirOverride) {
      dir.x = dirOverride.x;
      dir.y = dirOverride.y;
      dir.z = dirOverride.z;
    } else if (aimed && ti >= 0) {
      // the target's chest at the release, then led over the flight (two iterations, shared leadPoint's speed cap)
      const b = PREVIEW_BODIES[ti];
      const cap = Math.hypot(b.vx, b.vz) > COMBAT.throwLeadSpeedCap ? COMBAT.throwLeadSpeedCap / Math.hypot(b.vx, b.vz) : 1;
      const cx = (b.box.min.x + b.box.max.x) / 2 + b.vx * delayUsed;
      const cz = (b.box.min.z + b.box.max.z) / 2 + b.vz * delayUsed;
      const ch = chestOf(aimed);
      const L = PV_LEAD;
      L.x = cx;
      L.y = ch.y;
      L.z = cz;
      for (let it = 0; it < 2; it++) {
        const ft = Math.hypot(L.x - o.x, L.y - o.y, L.z - o.z) / sp;
        L.x = cx + b.vx * cap * ft;
        L.z = cz + b.vz * cap * ft;
      }
      let l = Math.hypot(L.x - o.x, L.y - o.y, L.z - o.z) || 1;
      // (the lock's own throw is raised against the drop beyond throwAutoRange: throwDir's rule, for the same target)
      const raise = !bolt && aimed === this.throwLock(ctx) ? lockedRaise(l) : 0;
      if (raise > 0) {
        L.y += raise;
        l = Math.hypot(L.x - o.x, L.y - o.y, L.z - o.z) || 1;
      }
      dir.x = (L.x - o.x) / l;
      dir.y = (L.y - o.y) / l;
      dir.z = (L.z - o.z) / l;
    } else {
      const d0 = throwAim(ctx, o, ctx.input, null, null, sp);
      dir.x = d0.x;
      dir.y = d0.y;
      dir.z = d0.z;
    }
    const vx = dir.x * sp;
    let vy = dir.y * sp;
    const vz = dir.z * sp;
    const p = PV_P;
    const q = PV_Q;
    const d = PV_D;
    const box = PV_BOX;
    const at = PV_AT;
    p.x = o.x;
    p.y = o.y;
    p.z = o.z;
    const dt = FIXED_DT;
    for (let t = 0; t < life; t += dt) {
      if (!bolt && t >= COMBAT.shurikenFlatTime - EPS) vy -= COMBAT.shurikenGravity * dt;
      q.x = p.x + vx * dt;
      q.y = p.y + vy * dt;
      q.z = p.z + vz * dt;
      d.x = q.x - p.x;
      d.y = q.y - p.y;
      d.z = q.z - p.z;
      const travelled = t * sp;
      const wall = ctx.physics.raycast(p, q, isStairGuard);
      let best: Actor | null = null;
      let bestT = wall?.t ?? Infinity;
      for (let i = 0; i < PREVIEW_N; i++) {
        const b = PREVIEW_BODIES[i];
        const k = delayUsed + t + dt; // the body where it is at the end of this flight step
        const ox = b.vx * k;
        const oz = b.vz * k;
        if (travelled < LAUNCH_CLEAR) {
          // (the launch plane: a body hugging the thrower's back is not contacted at the spawn)
          const cx = (b.box.min.x + b.box.max.x) / 2 + b.vx * delayUsed - o.x;
          const cy = (b.box.min.y + b.box.max.y) / 2 - o.y;
          const cz = (b.box.min.z + b.box.max.z) / 2 + b.vz * delayUsed - o.z;
          if (cx * dir.x + cy * dir.y + cz * dir.z <= 0) continue;
        }
        box.min.x = b.box.min.x - radius + ox;
        box.min.y = b.box.min.y - radius;
        box.min.z = b.box.min.z - radius + oz;
        box.max.x = b.box.max.x + radius + ox;
        box.max.y = b.box.max.y + radius;
        box.max.z = b.box.max.z + radius + oz;
        let ht = segT(p, d, box);
        if (ht >= 0 && ht < bestT) {
          // the projectile's cover rule: the inflated box's entry must see the real body, else the real box decides
          const real = PV_REAL;
          real.min.x = b.box.min.x + ox;
          real.min.y = b.box.min.y;
          real.min.z = b.box.min.z + oz;
          real.max.x = b.box.max.x + ox;
          real.max.y = b.box.max.y;
          real.max.z = b.box.max.z + oz;
          const entry = PV_ENTRY;
          entry.x = p.x + d.x * ht;
          entry.y = p.y + d.y * ht;
          entry.z = p.z + d.z * ht;
          const cp = PV_CP;
          cp.x = Math.min(Math.max(entry.x, real.min.x), real.max.x);
          cp.y = Math.min(Math.max(entry.y, real.min.y), real.max.y);
          cp.z = Math.min(Math.max(entry.z, real.min.z), real.max.z);
          if (!ctx.physics.lineOfSight(entry, cp, isStairGuard)) ht = segT(p, d, real);
        }
        if (ht >= 0 && ht < bestT) {
          bestT = ht;
          best = b.a;
        }
      }
      if (best) return best;
      if (wall) return null; // cover first
      if (ctx.physics.groundHeight(q.x, q.z, q.y + 0.5, PV_GROUND).y > q.y) return null; // into the ground
      p.x = q.x;
      p.y = q.y;
      p.z = q.z;
      void at;
    }
    return null;
  }

  /**
   * T1.5 FIRST-CONTACT CORRECTION, PER WEAPON (the lead's one-piece design): each weapon resolves ITS OWN target from
   * the shared pick T (sticky). Its real trajectory preview (as the release will aim it) gives the first contact: T → T
   * is aimed and MARKED for that weapon; another body that is ELIGIBLE by the shared picker's own candidate rules
   * (isThrowEligible: alive, hostile, in range, on screen, an oblivious one only near the crosshair) is promoted to T and
   * checked once more (two passes) — marked only if its own preview then contacts it; an INELIGIBLE first contact is
   * never steered at (the aim stays, NO mark: no promise); no contact (cover) → aimed, no mark. A null pick: no
   * correction at all — a free throw along the crosshair, no mark. A live lock owns the aim as before (not here).
   * Cached per step and weapon.
   */
  private resolveAim(ctx: SimContext, self: PlayerActor, motor: MotorView, w: 'shuriken' | 'fire', forceFresh = false): Actor | null {
    const c = this.wAim[w];
    if (c.step === ctx.time && (!forceFresh || c.wasFresh)) return c.T;
    c.step = ctx.time;
    if (this.pickStep !== ctx.time) {
      this.pickStep = ctx.time;
      this.pickNow = DEPTH.throwAuto ? this.autoAim.update(ctx, self, motor.center(), ctx.input, this.throwFilter(ctx, self)) : null;
    }
    const o = motor.center();
    const pv = (this.pickNow as { vel?: Vec3 } | null)?.vel;
    const pvx = pv?.x ?? 0, pvz = pv?.z ?? 0;
    // While not aiming (live lock) or throwing/casting, reuse the trajectory preview for 2 steps after each fresh sweep
    // (every 3rd step), clearing the mark immediately if the kept target died, vanished, left reach, crossed a battle edge,
    // or suddenly changed velocity (Captain 0d8d2221).
    if (!forceFresh && !this.lock.target && this.pickNow && this.pickNow === c.pick && c.freshStep >= 0 && this.previewStep % 3 !== 0 && Math.hypot(pvx - c.vx, pvz - c.vz) <= 1.0) {
      if (c.mark && !this.keptMarkValid(ctx, self, o, c.mark, COMBAT.throwAutoRange)) c.mark = null;
      if (c.T && !this.keptMarkValid(ctx, self, o, c.T, COMBAT.throwAutoRange)) c.T = this.pickNow;
      c.wasFresh = false;
      return c.T;
    }
    let T = this.pickNow;
    let mark: Actor | null = null;
    if (T && DEPTH.throwAuto) {
      this.snapshotBodies(ctx, self);
      for (let pass = 0; pass < 2; pass++) {
        const hit = this.previewContact(ctx, motor, T, w);
        if (hit === T) {
          mark = T;
          break;
        }
        if (!hit || pass === 1 || untargetableNow(hit) || hiddenPhantom(hit) || hitCrossesEdge(ctx, hit, self.id) || !isThrowEligible(ctx, self, o, ctx.input, hit, COMBAT.throwAutoRange)) break;
        T = hit;
      }
    }
    c.T = T;
    c.mark = mark;
    c.pick = this.pickNow;
    c.vx = pvx;
    c.vz = pvz;
    c.freshStep = this.previewStep;
    c.wasFresh = true;
    return T;
  }

  /**
   * T1.5 RULE 3 — THE RELEASE: re-sweep with FRESH body state at the pressed target: (a) the re-led vector, if its first
   * contact is the target; (b) else the vector committed at the press, if ITS first contact is the target; (c) else the
   * re-led vector anyway — the world changed after the press; what the projectile meets is physical truth (counted in
   * aimBrokenAtRelease). Never a retarget to another enemy.
   */
  private releaseDir(ctx: SimContext, self: PlayerActor, motor: MotorView, w: 'shuriken' | 'fire', target: Actor, releaseLed: Vec3 | null, committed: Vec3): Vec3 {
    // T1.5.1: the pressed target LOST at the release (vanished, dead, out of the world, or — the weapon's own rule —
    // out of sight): the shot keeps its fallback direction, and it is counted; it never picks a replacement
    if (!releaseLed) {
      this.aimBrokenAtRelease++;
      return committed;
    }
    PREVIEW_AT = NaN; // (fresh body state)
    this.snapshotBodies(ctx, self);
    if (this.previewContact(ctx, motor, target, w, releaseLed, true) === target) return releaseLed;
    if (this.previewContact(ctx, motor, target, w, committed, true) === target) return committed;
    this.aimBrokenAtRelease++;
    return releaseLed;
  }

  /** AUTO TARGET: the closest enemy `blow` can hit after its step, all round him; a running combo keeps its target. Two
   *  equally close: the stick decides, else the look. */
  private autoPick(ctx: SimContext, self: Actor, blow: Blow): Actor | null {
    const mv = ctx.input.move;
    const pref = Math.hypot(mv.x, mv.y) >= STROKES.dirDeflection - EPS ? yawOf(moveDirWorld(ctx.input)) : ctx.input.cameraYaw;
    return pickAutoTarget(ctx, self, blow, pref, this.comboKeep());
  }
  /** The target of the running combo: the picks keep him, and allow him more height (AUTO.heightNear). */
  private comboKeep(): Actor | null {
    const running = this.action?.kind === 'swipe' || (this.lastIndex !== null && this.sinceSwipe <= COMBAT.comboReset + EPS);
    return running ? this.comboTarget : null;
  }
  /** …and outside the cone round the look in which attacks have always turned to an enemy. */
  private wide(ctx: SimContext, motor: MotorView, t: Actor | null): boolean {
    return !!t && offYaw(motor.pos, t.pos, ctx.input.cameraYaw) > COMBAT.softHalfAngle + EPS;
  }
  /** A sword attack starts at `t`: remember him for the combo; a wide turn is played out in the start-up; and one at an
   *  enemy outside the picture or behind the look is told to the camera (`attackTurn`; never with a lock). */
  private aimed(ctx: SimContext, motor: MotorView, t: Actor | null): { turnFrom?: number } {
    this.comboTarget = t;
    if (!t || this.lockLive(ctx) || !AUTO.on) return {};
    // (behind him he may still be in the picture — between him and the camera: more than a quarter turn off the look counts)
    if (!inFrame(ctx.input, chestOf(t)) || offYaw(motor.pos, t.pos, ctx.input.cameraYaw) > Math.PI / 2) ctx.events.emit('attackTurn' as never, { targetId: t.id, pos: { ...t.pos } } as never);
    return this.wide(ctx, motor, t) && (motor.mode === 'ground' || motor.mode === 'air' || motor.mode === 'dodge') ? { turnFrom: motor.yaw } : {};
  }

  /** The soft target of an attack: the old cone under the rules of AUTO TARGET (mayTurnTo). AUTO off: the
   *  shared pickSoftTarget as it was — never an UNTARGETABLE one (a phased-out phantom) nor one across a battle's edge,
   *  and in a heart battle active enemies outrank those who stand by (as in pickConeTarget). */
  private softPick(ctx: SimContext, self: Actor, dir: Vec3, blow: Blow, range?: number): Actor | null {
    if (AUTO.on) return pickConeTarget(ctx, self, dir, blow, this.comboKeep(), range);
    const reach = range ?? COMBAT.softRange;
    if (!ctx.level.battles) return pickSoftTarget(targetables.of(ctx, self, reach), self, dir, range);
    return pickSoftTarget(activeTargetables.of(ctx, self, reach), self, dir, range) ?? pickSoftTarget(targetables.of(ctx, self, reach), self, dir, range);
  }
  /** A sight line of the cues: with AUTO on it shares the picks' memory of this step (the same answer, asked once). */
  private inSight(ctx: SimContext, from: Vec3, a: Actor, chest: Vec3): boolean {
    return AUTO.on ? sees(ctx, from, a, chest) : ctx.physics.lineOfSight(from, chest);
  }

  /** The lock target if it is alive and in the world. */
  private lockLive(ctx: SimContext): Actor | null {
    const lt = this.lock.target;
    // (an unseen lock target — a phantom mid-teleport is not alive() — stays the lock: aimed at its saved point)
    return lt && (lt.alive() || this.lockUnseen) && ctx.actors.includes(lt) ? lt : null;
  }

  /**
   * The lock as far as THROWS are concerned (review S3): the lock target while it has a clear throw line, or has lost it
   * for no more than LOCK_THROW_YIELD; after that the throw yields to the auto pick (the camera keeps the lock).
   */
  private throwLock(ctx: SimContext): Actor | null {
    const lt = this.lockLive(ctx);
    return lt && !this.lockUnseen && !bodyless(lt) && this.lockOccludedT <= LOCK_THROW_YIELD + EPS ? lt : null;
  }

  /**
   * Would a `weapon` thrown now at the locked `target` get to him (HudView.lockOutOfReach, and Fire's release)? Uses the
   * exact aim and velocity lead the throw would take if released now, tested against the target's moving body.
   * Predicts horizontal velocity only on purpose: a fall lasts a moment, and a mark that jumps to and fro for vertical
   * motion would be worse than letting a shuriken pass over a falling target.
   */
  private lockedTargetReachable(ctx: SimContext, motor: MotorView, target: Actor, weapon: 'shuriken' | 'fire', marginM = 0): boolean {
    const origin = motor.center();
    const sp = weapon === 'fire' ? ABILITY.fire.boltSpeed : COMBAT.shurikenSpeed;
    const goal = leadPoint(origin, target, sp);
    const dir = weapon === 'fire' ? norm3(sub3(goal, origin)) : lockedShurikenDir(origin, goal);
    const v = (target as { vel?: Vec3 }).vel;
    return flightReaches(ctx, origin, dir, weapon, target.bounds(), v?.x ?? 0, v?.z ?? 0, marginM);
  }

  /** One shared reach question for BOTH the HUD mark (`updateLockReach`) and Ink Fire's release (`handleCast`), with
   *  no line-of-sight gate: covers both visible and temporarily occluded/unseen locks. */
  private lockTargetOutOfReach(ctx: SimContext, weapon: 'shuriken' | 'fire', marginM = 0): boolean {
    const lt = this.lock.target;
    const motor = this.motorNow;
    if (!lt || !motor) return false;
    if (!this.lockUnseen || !this.lockSeen) return !this.lockedTargetReachable(ctx, motor, lt, weapon, marginM);
    // unseen: his body where it was last seen (lockSeen is its chest, 60 % up), and throwDir's straight line at it
    const seen = this.lockSeen;
    const b = lt.bounds();
    const rx = (b.max.x - b.min.x) / 2;
    const rz = (b.max.z - b.min.z) / 2;
    const h = b.max.y - b.min.y;
    const box = PV_REAL;
    box.min.x = seen.x - rx;
    box.min.y = seen.y - h * 0.6;
    box.min.z = seen.z - rz;
    box.max.x = seen.x + rx;
    box.max.y = seen.y + h * 0.4;
    box.max.z = seen.z + rz;
    const origin = motor.center();
    return !flightReaches(ctx, origin, norm3(sub3(seen, origin)), weapon, box, 0, 0, marginM);
  }

  /** Once per step (update / tickClocks): is the lock beyond the reach of the shuriken — while R charges, of Fire? */
  private updateLockReach(ctx: SimContext): void {
    const lt = this.lock.target;
    if (!lt || !this.motorNow) {
      this.lockOutOfReachNow = false;
      this.lockReachId = null;
      return;
    }
    const weapon = this.casting ? 'fire' : 'shuriken';
    const same = this.lockReachId === lt.id && this.lockReachWeapon === weapon;
    const margin = same && this.lockOutOfReachNow ? LOCK_REACH_MARGIN : 0;
    this.lockOutOfReachNow = this.lockTargetOutOfReach(ctx, weapon, margin);
    this.lockReachId = lt.id;
    this.lockReachWeapon = weapon;
  }

  private startSwipe(ctx: SimContext, self: PlayerActor, motor: MotorView, index: number, air: boolean, rhythm: SwipeRhythm = 'normal'): void {
    this.lastAttackAt = this.clock;
    const base: SwipeSpec = air ? COMBAT.airSwipe : COMBAT.swipes[index];
    const spec = shapeSwipe(base, index, air, rhythm);
    // a live lock owns the yaw (and sizes the lunge only within its range); else the riposte / soft target (B2)
    const { target, yaw } = this.swipeAim(ctx, self, motor, index, rhythm, spec.startup + spec.active);
    // the lunge covers the plain swipe's DISTANCE whatever the rhythm: a timed swipe (shorter start-up) steps faster, a
    // mashed one slower — playing in rhythm never reaches less far than mashing (the riposte has its own dash)
    const lungeScale = (base.startup + base.active) / (spec.startup + spec.active);
    const lungeTime = spec.startup + spec.active;
    this.chargeArmed = this.holding;
    // FOOTWORK (plan §11.8: "it feels like the player is crabwalking"): ONE decisive step or none. A target already
    // within strikeDistance + stepSkipGap (surface to surface): no step at all, planted from frame 0. Otherwise one
    // lunge that closes the gap to strike distance, at most swipeLungeMax[i]; with no target a short swipeStepFree[i].
    // The distance is the rule; the ease-out curve inside stepFrac gives the speed (a timed swipe: same distance, faster).
    const stepDist = air ? 0 : this.plannedStep(self, target, index, rhythm, lungeTime, lungeScale);
    const step = lungeTime > 0 ? stepDist / lungeTime : 0;
    const stepFrac = rhythm === 'riposte' ? DEPTH.stepFrac.riposte : DEPTH.stepFrac.swipe[index];
    this.action = {
      kind: 'swipe', spec, index, air, t: 0, first: true, yaw, ...this.aimed(ctx, motor, target), step, driving: !air && stepDist > 0, stepDist, stepT: stepFrac * lungeTime, loose: air, done: 0,
      target, struck: false, once: new HitOnce(), pogo: false, rhythm, startT: this.clock, connected: false, whiffed: false,
      baseTotal: swipeTotal(spec), activeDone: false,
    };
    this.last = { rhythm, whiffed: false, air, index };
    if (!air) {
      // B. the window for the NEXT combo step (none after the finisher), on the RHYTHM clock (real seconds): placed from
      // this swipe's real start by its nominal start-up + active, so a hit-stop freeze during the swing cannot move it —
      // a metronomic player is judged the same whether the blow connects or not
      this.prevActiveEnd = this.rclock + spec.startup + spec.active;
      this.window = DEPTH.rhythm && index < 2 ? { opens: this.prevActiveEnd + DEPTH.timedWindowStart / this.attackRate(), closes: this.prevActiveEnd + DEPTH.timedWindowEnd / this.attackRate(), announced: false } : null;
    }
    const dir = forwardFromYaw(yaw);
    const extra: SwipeEventExtra = { rhythm, timed: rhythm === 'timed', riposte: rhythm === 'riposte' };
    ctx.events.emit('swipe', {
      ownerId: self.id,
      pos: motor.center(),
      dir,
      planeNormal: swipePlaneNormal(dir, spec.tiltDeg),
      radius: spec.radius,
      arc: deg(spec.arcDeg),
      comboIndex: index,
      air,
      ...extra,
    } as never);
  }

  /** The step a ground swipe would take (m): see startSwipe — the same rule feeds the cutArrow cue's projection. */
  private plannedStep(self: PlayerActor, target: Actor | null, index: number, rhythm: SwipeRhythm, lungeTime: number, lungeScale: number): number {
    if (!DEPTH.footPlant) return (rhythm === 'riposte' ? DEPTH.riposteStep : COMBAT.swipes[index].step * lungeScale) * lungeTime;
    if (target) {
      const need = surfaceGap(self, target) - COMBAT.strikeDistance;
      const cap = rhythm === 'riposte' ? DEPTH.riposteStep * lungeTime : COMBAT.swipeLungeMax[index];
      return need <= COMBAT.stepSkipGap + EPS ? 0 : Math.min(need, cap);
    }
    return rhythm === 'riposte' ? DEPTH.riposteStep * lungeTime : COMBAT.swipeStepFree[index];
  }

  /**
   * SPRINT ATTACK: one front-loaded step of `travel` along the sprint's heading (strike distance kept from a soft target
   * on that heading), planted through a long recovery; the hit pushes along the heading. SLIDE ATTACK: the slide's
   * momentum carries the body for `carry` of start-up + active, then it brakes and plants; a low cut at the legs.
   * Neither chains into the combo, neither is ever timed; both pay the whiff costs.
   */
  private startSpecial(ctx: SimContext, self: PlayerActor, motor: MotorView, move: SpecialMove): void {
    this.lastAttackAt = this.clock;
    const S = move === 'sprint' ? COMBAT.sprintAttack : COMBAT.slideAttack;
    const halfHeight = move === 'sprint' ? COMBAT.sprintAttack.halfHeight : COMBAT.slideAttack.yMax / 2;
    const knockback = move === 'sprint' && Number.isFinite(DEPTH.sprintKnockback) ? DEPTH.sprintKnockback : S.knockback;
    const spec: SwipeSpec = { startup: S.startup, active: S.active, recovery: S.recovery, radius: S.radius, arcDeg: S.arcDeg, halfHeight, tiltDeg: 0, damage: S.damage, poise: S.poise, knockback, heavy: false };
    // the SPRINT attack: along the CAMERA bearing (or the lock, or at the closest enemy ahead of the run), whatever the
    // run's direction (specialOffBearing refuses far-off ones); the SLIDE attack strikes ALONG THE SLIDE (V2.2 B2): its travel direction, never the camera or a
    // lock — it hits what the body sweeps through (soft targeting assists inside softHalfAngle of that direction)
    const lt0 = this.lockLive(ctx);
    const slideYaw = Math.hypot(motor.vel.x, motor.vel.z) > 0.5 ? yawOf(motor.vel) : motor.yaw;
    // (AUTO TARGET: the sprint attack turns to the closest one beside the look, if he is ahead of the run)
    const side = move === 'sprint' && !lt0 ? this.autoPick(ctx, self, BLOW.sprint) : null;
    const beside = side && this.wide(ctx, motor, side) && offYaw(motor.pos, side.pos, yawOf(motor.vel)) <= (DEPTH.specialRefuseDeg * Math.PI) / 180 + EPS ? side : null;
    const yaw = move === 'slide' ? slideYaw : lt0 ? yawToward(motor.pos, this.lockAimPos(lt0)) : beside ? yawToward(motor.pos, beside.pos) : ctx.input.cameraYaw;
    const heading = forwardFromYaw(yaw);
    const lungeTime = spec.startup + spec.active;
    let target: Actor | null = null;
    let stepDist = 0;
    if (move === 'sprint') {
      // a target the lunge can actually bring into strike distance: out to travel + strike distance (+ body widths)
      target = beside ?? this.softPick(ctx, self, heading, BLOW.sprint, COMBAT.sprintAttack.travel + COMBAT.strikeDistance + 2 * BODY_SIZE.player.radius);
      stepDist = target ? Math.min(COMBAT.sprintAttack.travel, Math.max(0, surfaceGap(self, target) - COMBAT.strikeDistance)) : COMBAT.sprintAttack.travel;
    }
    this.chargeArmed = false;
    this.action = {
      kind: 'swipe', spec, index: 0, air: false, t: 0, first: true, yaw, ...(move === 'sprint' ? this.aimed(ctx, motor, target) : {}), step: lungeTime > 0 ? stepDist / lungeTime : 0, driving: stepDist > 0, stepDist, stepT: (move === 'sprint' ? DEPTH.stepFrac.sprint : 1) * lungeTime, loose: false, done: 0,
      target, struck: false, once: new HitOnce(), pogo: false, rhythm: 'normal', startT: this.clock, connected: false, whiffed: false,
      baseTotal: swipeTotal(spec), activeDone: false, move, carry: move === 'slide' ? { x: motor.vel.x, z: motor.vel.z } : undefined,
    };
    this.last = { rhythm: 'normal', whiffed: false, air: false, index: 0, move };
    this.prevActiveEnd = Infinity; // never timed, opens no window
    this.window = null;
    const extra: SwipeEventExtra & { kind: SpecialMove } = { rhythm: 'normal', timed: false, riposte: false, kind: move };
    ctx.events.emit('swipe', {
      ownerId: self.id,
      pos: move === 'slide' ? { x: motor.pos.x, y: motor.pos.y + halfHeight, z: motor.pos.z } : motor.center(),
      dir: heading,
      planeNormal: swipePlaneNormal(heading, 0),
      radius: spec.radius,
      arc: deg(spec.arcDeg),
      comboIndex: 0,
      air: false,
      ...extra,
    } as never);
  }

  /**
   * HEAVY / LAUNCHER (STROKES): a committed stroke on the swipe machinery — the footwork rule (no step in reach, one
   * lunge ≤ lungeMax, stepFree with no target), a live lock owns the yaw, planted through active + recovery, whiff costs;
   * never timed (no rhythm window). Hit kind 'heavy' / 'launcher', `heavy`, `pierce`; the launcher also `launch`.
   */
  private startStroke(ctx: SimContext, self: PlayerActor, motor: MotorView, kind: Stroke, startup: number): void {
    this.lastAttackAt = this.clock;
    const S = kind === 'heavy' ? STROKES.heavy : STROKES.launcher;
    const spec: SwipeSpec = { startup, active: S.active, recovery: S.recovery, radius: S.radius, arcDeg: S.arcDeg, halfHeight: S.halfHeight, tiltDeg: S.tiltDeg, damage: S.damage, poise: S.poise, knockback: S.knockback, heavy: true };
    const lungeTime = spec.startup + spec.active;
    const { target, yaw } = this.swipeAim(ctx, self, motor, 0, 'normal', lungeTime, BLOW[kind]);
    let stepDist: number = S.stepFree;
    if (target) {
      const need = surfaceGap(self, target) - COMBAT.strikeDistance;
      stepDist = need <= COMBAT.stepSkipGap + EPS ? 0 : Math.min(need, S.lungeMax);
    }
    this.chargeArmed = false;
    this.action = {
      kind: 'swipe', spec, index: kind === 'launcher' ? 2 : 0, air: false, t: 0, first: true, yaw, ...this.aimed(ctx, motor, target), step: lungeTime > 0 ? stepDist / lungeTime : 0, driving: stepDist > 0, stepDist, stepT: DEPTH.stepFrac.swipe[0] * lungeTime, loose: false, done: 0,
      target, struck: false, once: new HitOnce(), pogo: false, rhythm: 'normal', startT: this.clock, connected: false, whiffed: false,
      baseTotal: swipeTotal(spec), activeDone: false, move: kind,
    };
    this.last = { rhythm: 'normal', whiffed: false, air: false, index: kind === 'launcher' ? 2 : 0, move: kind };
    this.prevActiveEnd = Infinity; // never timed, opens no window
    this.window = null;
    const dir = forwardFromYaw(yaw);
    const extra: SwipeEventExtra & { style: Stroke } = { rhythm: 'normal', timed: false, riposte: false, style: kind };
    // the stroke's real plane (near-vertical): the heavy chops DOWN, the launcher sweeps UP (an even comboIndex sweeps
    // right-handed about planeNormal: a positive tilt rises, a negative one falls)
    const tilt = kind === 'heavy' ? -spec.tiltDeg : spec.tiltDeg;
    ctx.events.emit('swipe', { ownerId: self.id, pos: motor.center(), dir, planeNormal: swipePlaneNormal(dir, tilt), radius: spec.radius, arc: deg(spec.arcDeg), comboIndex: kind === 'launcher' ? 2 : 0, air: false, ...extra } as never);
  }

  /**
   * V2 DIRECTIONAL LIGHTS (STROKES): the stick (deflection ≥ dirDeflection) against the attack bearing — the lock, else
   * the soft target ahead of the camera, else the camera forward. (AUTO TARGET: the closest enemy beside or behind the
   * look gets the plain swipe instead, or the wide arc if the stick asks for it and it reaches him.) Forward = the THRUST (only as combo step 1, and only
   * when the target is beyond a plain swipe's reach or there is none); back = the RETREATING SLASH (off cooldown);
   * sideways = the WIDE ARC. Ground only; neutral stick → the plain combo (null).
   */
  private directionalOf(ctx: SimContext, self: PlayerActor, motor: MotorView, index: number): Directional | null {
    const mv = ctx.input.move;
    if (Math.hypot(mv.x, mv.y) < STROKES.dirDeflection - EPS) return null;
    const stick = moveDirWorld(ctx.input);
    const sl = Math.hypot(stick.x, stick.z);
    if (sl < 1e-6) return null;
    const camF = forwardFromYaw(ctx.input.cameraYaw);
    const lt = this.lockLive(ctx);
    const auto = lt ? null : this.autoPick(ctx, self, BLOW.light[Math.min(index, 2)]);
    // (the closest one stands beside or behind the look: the plain swipe turns to him, whatever the stick does — unless
    //  the stick asks for the WIDE ARC and that reaches him where he stands)
    const aside = this.wide(ctx, motor, auto);
    const arcHas = aside && offYaw(motor.pos, auto!.pos, ctx.input.cameraYaw) <= (STROKES.wideArc.arcDeg * Math.PI) / 360 && surfaceGap(self, auto!) + BODY_SIZE.player.radius <= STROKES.wideArc.radius;
    if (aside && !arcHas) return null;
    const soft = lt ? null : (auto ?? this.softPick(ctx, self, camF, BLOW.light[Math.min(index, 2)]));
    const t = lt ?? soft;
    // S1 (V2.1): the stick is classified against the CAMERA (the lock's bearing when locked); soft aim applies only
    // after the verb is chosen (the soft target only decides whether a forward press is a thrust)
    const bearing = lt ? yawToward(motor.pos, this.lockUnseen && this.lockSeen ? this.lockSeen : this.lockAimPos(lt)) : ctx.input.cameraYaw;
    const ang = Math.abs(Math.atan2(Math.sin(yawOf(stick) - bearing), Math.cos(yawOf(stick) - bearing))) * (180 / Math.PI);
    if (aside && (ang <= STROKES.dirForwardDeg + EPS || ang >= STROKES.dirBackDeg - EPS)) return null;
    if (ang <= STROKES.dirForwardDeg + EPS) {
      if (index !== 0) return null;
      const beyond = !t || surfaceGap(self, t) - COMBAT.strikeDistance > COMBAT.swipeLungeMax[0] + EPS;
      return beyond ? 'thrust' : null;
    }
    if (ang >= STROKES.dirBackDeg - EPS) return this.clock >= this.backReadyAt - EPS ? 'back' : null;
    return 'wide';
  }

  private startDirectional(ctx: SimContext, self: PlayerActor, motor: MotorView, move: Directional, index: number): void {
    this.lastAttackAt = this.clock;
    const T = STROKES.thrust;
    const B = STROKES.backSlash;
    const W = STROKES.wideArc;
    const S = move === 'thrust' ? T : move === 'back' ? B : W;
    const spec: SwipeSpec =
      move === 'thrust'
        ? { startup: T.startup, active: T.active, recovery: T.recovery, radius: T.reach, arcDeg: 10, halfHeight: T.halfHeight, tiltDeg: 0, damage: T.damage, poise: T.poise, knockback: T.knockback }
        : { startup: S.startup, active: S.active, recovery: S.recovery, radius: (S as typeof B).radius, arcDeg: (S as typeof B).arcDeg, halfHeight: S.halfHeight, tiltDeg: 0, damage: S.damage, poise: S.poise, knockback: S.knockback };
    const lungeTime = spec.startup + spec.active;
    const camF = forwardFromYaw(ctx.input.cameraYaw);
    const lt = this.lockLive(ctx);
    const target = move === 'thrust' ? (lt && !this.lockUnseen ? lt : this.softPick(ctx, self, camF, BLOW.thrust, T.reach + T.lungeMax + 2 * BODY_SIZE.player.radius)) : null;
    // (a thrust that found nobody ahead has nobody: anyone nearer was refused for the ground its lunge would cross)
    // (the wide arc is cut from the end of its sidestep: on a slope that decides whether it reaches one far above or below)
    const cut: Blow = move === 'wide' ? { ...BLOW.wide, along: forwardFromYaw(yawOf(moveDirWorld(ctx.input))) } : BLOW.back;
    const near = lt || target || move === 'thrust' ? null : (this.autoPick(ctx, self, cut) ?? this.softPick(ctx, self, camF, cut));
    const aimAt = lt ? this.lockAimPos(lt) : ((target ?? near)?.pos ?? null);
    this.comboTarget = target ?? near;
    const yaw = aimAt ? yawToward(motor.pos, aimAt) : ctx.input.cameraYaw;
    const stick = moveDirWorld(ctx.input);
    let stepDist = 0;
    let stepYaw: number | undefined;
    let stepFrom: number | undefined;
    let stepT = DEPTH.stepFrac.swipe[0] * lungeTime;
    if (move === 'thrust') {
      // the gap closer: one lunge to strike distance (≤ lungeMax), or the free step with nothing ahead
      stepDist = target ? Math.min(T.lungeMax, Math.max(0, surfaceGap(self, target) - COMBAT.strikeDistance)) : T.stepFree;
    } else if (move === 'back') {
      // the cut, then ONE hop straight back from the bearing over hopTime (a forced move: validated footing)
      stepDist = B.hop;
      stepYaw = yaw + Math.PI;
      stepFrom = lungeTime;
      stepT = B.hopTime;
      this.backReadyAt = this.clock + B.cooldown;
    } else {
      // the sidestep toward the stick
      stepDist = W.sidestep;
      stepYaw = yawOf(stick);
    }
    const comboIndex = move === 'wide' ? index : 0;
    this.chargeArmed = this.holding;
    this.action = {
      kind: 'swipe', spec, index: comboIndex, air: false, t: 0, first: true, yaw, step: lungeTime > 0 ? stepDist / lungeTime : 0, driving: stepDist > 0, stepDist, stepT, loose: false, done: 0,
      target, struck: false, once: new HitOnce(), pogo: false, rhythm: 'normal', startT: this.clock, connected: false, whiffed: false,
      baseTotal: swipeTotal(spec), activeDone: false, move, stepYaw, stepFrom,
    };
    this.last = { rhythm: 'normal', whiffed: false, air: false, index: comboIndex, move };
    this.prevActiveEnd = Infinity; // directional strokes are never timed
    this.window = null;
    const dir = forwardFromYaw(yaw);
    const style = move;
    ctx.events.emit('swipe', { ownerId: self.id, pos: motor.center(), dir, planeNormal: swipePlaneNormal(dir, 0), radius: spec.radius, arc: deg(spec.arcDeg), comboIndex, air: false, rhythm: 'normal', timed: false, riposte: false, style } as never);
  }

  /** The camera (or lock) bearing is more than DEPTH.specialRefuseDeg off the run's velocity: no sprint / slide
   *  attack — the press is a plain swipe along the camera instead. */
  private specialOffBearing(ctx: SimContext, self: Actor, motor: MotorView): boolean {
    const sp = Math.hypot(motor.vel.x, motor.vel.z);
    if (sp < 0.5) return false;
    const lt = this.lockLive(ctx);
    // (AUTO TARGET: with someone a plain swipe reaches beside or behind the look, HE is the bearing: ahead of the run the
    //  sprint attack goes at him, behind it the plain swipe turns to him)
    const near = lt ? null : this.autoPick(ctx, self, BLOW.light[0]);
    const b = lt ? yawToward(motor.pos, this.lockAimPos(lt)) : near && this.wide(ctx, motor, near) ? yawToward(motor.pos, near.pos) : ctx.input.cameraYaw;
    const off = Math.abs(Math.atan2(Math.sin(b - yawOf(motor.vel)), Math.cos(b - yawOf(motor.vel))));
    return off > (DEPTH.specialRefuseDeg * Math.PI) / 180 + EPS;
  }

  /** The riposte's target: the nearest living hostile within DEPTH.riposteRange in sight (the one just dodged, as a rule),
   *  whom the counter `blow` and its dash may turn to (mayTurnTo: never a hidden ambusher). One who stands by only
   *  if there is nobody else, as in the picks of AUTO TARGET. */
  private riposteTarget(ctx: SimContext, self: PlayerActor, blow: Blow): Actor | null {
    const o = chestOf(self), keep = this.comboKeep();
    let best: Actor | null = null, waiter: Actor | null = null;
    let bestD = DEPTH.riposteRange, waiterD = bestD;
    for (const a of ctx.actors) {
      if (a === self || !a.alive() || a.faction === self.faction || untargetableNow(a) || hitCrossesEdge(ctx, a, self.id)) continue;
      const waits = standsBy(ctx.physics, a);
      if (waits && best) continue;
      const c = chestOf(a);
      const d = Math.hypot(c.x - o.x, c.z - o.z);
      // (only inside the soft cone around the camera bearing: nothing behind / beside the camera is auto-faced)
      const off = Math.abs(Math.atan2(Math.sin(yawToward(o, c) - ctx.input.cameraYaw), Math.cos(yawToward(o, c) - ctx.input.cameraYaw)));
      if (off > COMBAT.softHalfAngle + EPS) continue;
      if (d <= (waits ? waiterD : bestD) && (AUTO.on ? mayTurnTo(ctx, self, a, blow, keep) : ctx.physics.lineOfSight(o, c))) {
        if (waits) {
          waiterD = d;
          waiter = a;
        } else {
          bestD = d;
          best = a;
        }
      }
    }
    return best ?? waiter;
  }

  private releaseTouchCharge(ctx: SimContext, self: PlayerActor, motor: MotorView, touch: { heavyKind: 'heavy' | 'launcher'; chain: boolean }, full: boolean): void {
    this.releaseYaw = ctx.input.cameraYaw;
    if (full) {
      this.startSpin(ctx, self, motor, 1);
    } else if (!(motor.grounded || motor.mode === 'swim')) {
      // Heavy / launcher are ground-only; if airborne after jumping during wind-up, drop if eligible else cancel cleanly
      if (this.dropReady(ctx, self, motor)) this.startDrop(ctx, self, motor);
      else this.action = null;
    } else {
      const H = STROKES.heavy;
      if (DEPTH.riposte && this.riposteOpen()) {
        this.ripostePending = false;
        this.riposteUsed = true;
        this.startStroke(ctx, self, motor, 'heavy', H.counterStartup);
      } else if (touch.heavyKind === 'launcher') {
        this.startStroke(ctx, self, motor, 'launcher', STROKES.launcher.startup);
      } else {
        this.startStroke(ctx, self, motor, 'heavy', touch.chain ? H.chainStartup : H.startup);
      }
    }
    this.chargeNow = 0;
    this.chargeStageNow = undefined;
  }

  /** Current Dragon's Breath level (1..3) during sword-charge wind-up, or null when unavailable / no charges / in water. */
  swirlFireLevel(motor?: MotorView): 1 | 2 | 3 | null {
    const a = this.action;
    if (a?.kind !== 'windup') return null;
    if (!this.ab.unlocked('fire') || this.ab.fireCharges < 1 - EPS) return null;
    const m = motor ?? this.motorNow;
    if (this.inWaterNow || (m && m.mode === 'swim')) return null;
    return this.fireLevel(a.fireHeld ?? 0);
  }

  /** HudView.fireCharge while holding a sword charge with Dragon's Breath ready (same levels & progress as held Fireball). */
  private swirlFireChargeView(): { level: 1 | 2 | 3; progress: number; holding: boolean } | null {
    const a = this.action;
    if (a?.kind !== 'windup') return null;
    const level = this.swirlFireLevel();
    if (!level) return null;
    const held = a.fireHeld ?? 0;
    const T = ABILITY.fire.levelTimes;
    const max = Math.max(1, Math.min(3, Math.floor(this.ab.fireCharges + EPS)));
    const from = level === 1 ? 0 : T[level - 2];
    const to = level === 3 ? Infinity : T[level - 1];
    const progress = level >= max ? 1 : clamp((held - from) / (to - from), 0, 1);
    return { level, progress, holding: true };
  }

  private startSpin(ctx: SimContext, self: PlayerActor, motor: MotorView, chargeOverride?: number): void {
    this.lastAttackAt = this.clock;
    const charge = chargeOverride ?? chargeFor(this.holdT);
    const lt = this.lock.target;
    const yaw = lt && (lt.alive() || this.lockUnseen) ? yawToward(motor.pos, this.lockAimPos(lt)) : (this.releaseYaw ?? ctx.input.cameraYaw);
    // Dragon's Breath secondary invocation: charged circle spends held-fireball charges and releases an expanding ground
    // fire ring beyond the blade (same standing-in-water rule as wind-up gathering).
    const level = this.swirlFireLevel(motor);
    let fireWave: SwirlFireWave | undefined;
    if (level) {
      let shadow = false;
      if (this.ab.stillLeft > 0) {
        this.ab.endStill();
        shadow = true;
      }
      this.ab.spendFire(level);
      const spec = SWIRL_FIRE[level - 1];
      fireWave = {
        pos: { x: motor.pos.x, y: motor.pos.y, z: motor.pos.z },
        level,
        radius: spec.radius,
        duration: spec.duration,
        damage: spec.damage,
        poise: spec.poise,
        knockback: spec.knockback,
        lift: spec.lift,
        shadow,
        t: 0,
        hit: new HitOnce(),
        pushed: new Set<number>(),
        burnAt: new Map<number, number>(),
      };
      this.swirlWaves.push(fireWave);
      ctx.events.emit('abilityUsed', { ownerId: self.id, id: 'fire', pos: motor.center(), dir: forwardFromYaw(yaw), level, circle: true } as never);
    }
    this.action = { kind: 'spin', t: 0, first: true, charge, yaw, once: new HitOnce(), ground0: motor.grounded, loose: false, done: 0, ...(fireWave ? { fireWave } : {}) };
    this.chargeArmed = false;
    ctx.events.emit('chargeRelease', {
      ownerId: self.id,
      pos: motor.center(),
      radius: spinFor(charge).radius,
      charge,
      ...(fireWave ? { fireLevel: fireWave.level, fireRadius: fireWave.radius, fireDuration: fireWave.duration, groundY: fireWave.pos.y } : {}),
    });
  }

  /** Emit `assassinate`, deliver the killing blow, then hold the ROOTED strike pose for COMBAT.assassinTime. */
  private assassinate(ctx: SimContext, self: PlayerActor, target: Actor, yaw: number, snapTo: Vec3 | null, lead = 0): void {
    this.lastAttackAt = this.clock;
    // (A10: the stealth heal's row depends on whether the victim had noticed him at the strike)
    const aw = (target as { awareness?: () => string }).awareness?.() ?? 'unaware';
    this.assassinAware.set(target.id, aw !== 'unaware');
    ctx.events.emit('assassinate', { attackerId: self.id, targetId: target.id, pos: boxCenter(target.bounds()), yaw });
    deliverHit(
      ctx,
      target,
      makeHit(self, target, { kind: 'assassination', damage: COMBAT.assassinDamage, knockback: COMBAT.assassinKnockback, heavy: true, poiseDamage: COMBAT.assassinPoise, lift: 0 }),
    );
    this.action = { kind: 'assassinate', t: 0, first: true, yaw, snapTo, lead };
  }

  // ------------------------------------------------------------------------------------------ swipe lunge
  /**
   * The swipe step is a short committed lunge, forced every step through startup + active (a one-shot velocity would be
   * eaten by the motor's ground deceleration within ~4 steps) — but only while grounded and never off a ledge:
   *  - the motor left the ground → stop forcing (momentum is the motor's again);
   *  - the ground LEDGE_PROBE ahead is more than LEDGE_DROP below the feet → stop and brake (never carries over an edge);
   *  - with a target, the speed is re-aimed every step from current positions (stepTowardTarget over the remaining time),
   *    and the lunge brakes dead at the end of the active frames instead of sliding on into it.
   * Returns the horizontal velocity to force this step, or null.
   */
  private swipeDrive(ctx: SimContext, self: PlayerActor, motor: MotorView): { x: number; z: number } | null {
    if (DEPTH.footPlant) return this.footwork(ctx, self, motor);
    const a = this.action;
    if (a?.kind !== 'swipe' || !a.driving) return null;
    const lungeEnd = a.spec.startup + a.spec.active;
    // never forced off the ground, and never in the water (whatever the motor reports as grounded there)
    if (!motor.grounded || motor.mode === 'swim') {
      a.driving = false;
      return null;
    }
    if (a.t >= lungeEnd - EPS) {
      a.driving = false;
      return a.target ? { x: 0, z: 0 } : null;
    }
    const f = forwardFromYaw(a.yaw);
    const ahead = ctx.physics.groundHeight(motor.pos.x + f.x * LEDGE_PROBE, motor.pos.z + f.z * LEDGE_PROBE, motor.pos.y + 0.5).y;
    if (motor.pos.y - ahead > LEDGE_DROP) {
      a.driving = false;
      return { x: 0, z: 0 };
    }
    let speed = a.step;
    const t = a.target;
    if (t) speed = !a.struck && t.alive() && ctx.actors.includes(t) ? stepTowardTarget(self, t, a.step, Math.max(lungeEnd - a.t, ctx.dt)) : 0;
    return { x: f.x * speed, z: f.z * speed };
  }

  /**
   * DEPTH.footPlant — the commanded horizontal velocity of the current action: a swipe's / spin's ONE front-loaded step
   * (ease-out, its whole distance inside stepT) and then zero (planted) until the action ends; while charging, the
   * player's own move input at the charge move speed, a run-in braked at chargeBrake. Only on the ground (never in the
   * air or in the water: no forcing at all there).
   */
  private footwork(ctx: SimContext, self: PlayerActor, motor: MotorView): { x: number; z: number } | null {
    const a = this.action;
    if (!a) return null;
    const onFoot = motor.grounded && motor.mode !== 'swim';
    if (a.kind === 'swipe') {
      if (a.loose) return null;
      if (!onFoot) {
        a.driving = false;
        a.loose = true; // once off the ground (or in the water) the swipe is never forced again
        // a ground step found AIRBORNE mid-step (it went over an edge anyway): its drive is zeroed at once (B1)
        return motor.mode !== 'swim' && a.stepDist > 0 ? { x: 0, z: 0 } : null;
      }
      if (a.move === 'slide' && a.carry) {
        // the slide's momentum carries the body (decaying to 0) for `carry` of start-up + active, then it plants
        const carryT = COMBAT.slideAttack.carry * (a.spec.startup + a.spec.active);
        if (a.t >= carryT - EPS) return { x: 0, z: 0 };
        const k = Math.max(0, 1 - (a.t + ctx.dt / 2) / carryT);
        const sp = Math.hypot(a.carry.x, a.carry.z) * k;
        if (sp <= 1e-6) return { x: 0, z: 0 };
        const dir = { x: a.carry.x / Math.hypot(a.carry.x, a.carry.z), y: 0, z: a.carry.z / Math.hypot(a.carry.x, a.carry.z) };
        const spd = Math.min(sp, this.supportedRun(ctx, motor, dir, sp * ctx.dt).slow ? SHALLOW_SPEED : sp);
        const sr = this.supportedRun(ctx, motor, dir, spd * ctx.dt);
        let run = Math.min(spd * ctx.dt, sr.run);
        if (sr.stop) a.carry = { x: 0, z: 0 }; // a ledge / water edge ahead: brake now
        // V2.2 B2: the carry never takes the body into a hazard zone — it ends at the last safe point
        // (only footing the carry can reach: the supported run)
        const safe = this.hazardFree(ctx, motor, dir, run);
        if (safe < run - 1e-6) {
          run = Math.max(0, safe);
          a.carry = { x: 0, z: 0 };
        }
        return { x: (dir.x * run) / ctx.dt, z: (dir.z * run) / ctx.dt };
      }
      if (!a.driving) return { x: 0, z: 0 };
      // (a step that starts later — the back slash's hop — waits planted)
      if (a.stepFrom !== undefined && a.t < a.stepFrom - EPS) return { x: 0, z: 0 };
      const f = forwardFromYaw(a.stepYaw ?? a.yaw);
      const t = a.stepYaw !== undefined ? null : a.target;
      const st = a.t - (a.stepFrom ?? 0);
      // S2 (V2.1): NO attack step ever enters a hazard zone (thrust, riposte, hop, sidestep, sprint, plain swipes)
      // (V2.3: only on footing the step can actually reach — the ledge sweep's supported run)
      if (this.hazardAhead(ctx, motor, f, Math.min(a.stepDist - a.done, this.supportedRun(ctx, motor, f, Math.max(0, a.stepDist - a.done)).run))) {
        a.driving = false;
        return { x: 0, z: 0 };
      }
      const r = this.stepDrive(ctx, motor, f, a.stepDist, a.stepT, st, a.done, a.stepFrom !== undefined ? a.stepT : a.spec.startup + a.spec.active, a.rhythm === 'riposte' || a.move === 'sprint' ? DEPTH.riposteCurveK : undefined, (v) =>
        t ? (!a.struck && t.alive() && ctx.actors.includes(t) ? stepTowardTarget(self, t, v, ctx.dt) : 0) : v,
      this.attackRate(),
      );
      if (a.struck || r.finished) a.driving = false;
      a.done += r.v * ctx.dt;
      return { x: f.x * r.v, z: f.z * r.v };
    }
    if (a.kind === 'spin') {
      if (motor.mode === 'swim') return null; // the spin works in the water but requests no drive there
      const s = COMBAT.spin;
      const T = DEPTH.stepFrac.spin * s.active;
      const f = forwardFromYaw(a.yaw);
      // a spin that started on the ground and is now airborne (it went over a lip anyway): no more forcing (B4)
      if (a.ground0 && !onFoot && !a.loose) {
        a.loose = true;
        return { x: 0, z: 0 }; // airborne mid-step: the drive zeroed at once (B1)
      }
      if (a.loose) return null;
      const dist = spinFor(a.charge).speed * s.active;
      if (a.done < dist - 1e-3 && a.t < s.active + STEP_CATCHUP - EPS) {
        if (!onFoot) {
          // an airborne spin (started in the air): its drive as planned, no support to sweep
          const v = stepVelocity(dist, T, a.t, ctx.dt * this.attackRate()) * this.attackRate();
          a.done += v * ctx.dt;
          return { x: f.x * v, z: f.z * v };
        }
        if (this.hazardAhead(ctx, motor, f, Math.min(dist - a.done, this.supportedRun(ctx, motor, f, Math.max(0, dist - a.done)).run))) {
          a.done = dist; // S2: the spin's drive never enters a hazard zone either
          return { x: 0, z: 0 };
        }
        const r = this.stepDrive(ctx, motor, f, dist, T, a.t, a.done, s.active, undefined, (v) => v, this.attackRate());
        a.done = r.finished ? dist : a.done + r.v * ctx.dt;
        return { x: f.x * r.v, z: f.z * r.v };
      }
      return onFoot ? { x: 0, z: 0 } : null;
    }
    if (a.kind === 'windup') {
      // the charge pose's SLOW STEP (user: "once charged … you should just step slower while holding the pose"): from
      // the first wind-up frame to the release, at any charge level, only the stick moves the body — any direction at
      // COMBAT.chargeMoveSpeed, reached / left at chargeStepAccel; faster entry speed (a run, a roll) brakes at
      // DEPTH.chargeBrake down to that step speed (to zero with the stick released). No pull toward a target.
      if (!onFoot) return null;
      const m = moveDirWorld(ctx.input);
      const ml = Math.min(1, Math.hypot(m.x, m.z));
      const step = COMBAT.chargeMoveSpeed;
      const want = ml > 1e-3 ? { x: (m.x / Math.hypot(m.x, m.z)) * step * ml, z: (m.z / Math.hypot(m.x, m.z)) * step * ml } : { x: 0, z: 0 };
      const dx = want.x - motor.vel.x;
      const dz = want.z - motor.vel.z;
      const gap = Math.hypot(dx, dz);
      const fast = Math.hypot(motor.vel.x, motor.vel.z) > step + 1e-6;
      const max = (fast ? DEPTH.chargeBrake : COMBAT.chargeStepAccel) * ctx.dt;
      if (gap <= max) return want;
      return { x: motor.vel.x + (dx / gap) * max, z: motor.vel.z + (dz / gap) * max };
    }
    return null;
  }

  /** THRUST: every hostile body on the line ahead — reach × halfWidth × halfHeight from the chest — in sight. */
  private thrustLine(ctx: SimContext, self: PlayerActor, a: SwipeAction, motor: MotorView): Actor[] {
    const T = STROKES.thrust;
    const o = motor.center();
    const f = forwardFromYaw(a.yaw);
    const out: Actor[] = [];
    for (const t of ctx.actors) {
      if (t === self || !t.alive() || !hostileTo(self.faction)(t)) continue;
      const b = t.bounds();
      const rx = (b.max.x - b.min.x) / 2;
      const c = { x: (b.min.x + b.max.x) / 2 - o.x, z: (b.min.z + b.max.z) / 2 - o.z };
      const along = c.x * f.x + c.z * f.z;
      const side = Math.abs(c.x * f.z - c.z * f.x);
      if (along < -rx || along > T.reach + rx || side > T.halfWidth + rx) continue;
      if (b.max.y < o.y - T.halfHeight || b.min.y > o.y + T.halfHeight) continue;
      if (!clearPath(ctx, o, b)) continue;
      out.push(t);
    }
    return out;
  }

  /**
   * B4 (V2.1): THE heavy / launcher transition — what a heavy press becomes now (timing aside): with nothing running,
   * the launcher when combo step 3 is pending; inside a ground LIGHT swipe (a wide arc counts), the launcher from step
   * 2, else the chained heavy; null while anything else runs. Dispatch and the HUD both use this.
   */
  private heavyPressBecomes(a: CombatAction | null): 'heavy' | 'launcher' | null {
    if (!a) return this.nextIndex() === 2 ? 'launcher' : 'heavy';
    if (a.kind === 'swipe' && !a.air && chainsAsLight(a.move)) return a.index === 1 ? 'launcher' : 'heavy';
    return null;
  }

  /** The launcher would launch someone: the stroke's own target choice, within its reach (lunge included), in sight,
   *  a light enemy standing on the ground (not armoured, down, rising or airborne). */
  private launchable(ctx: SimContext, self: PlayerActor, motor: MotorView): boolean {
    const L = STROKES.launcher;
    const lt = this.lockLive(ctx);
    const t = lt && !this.lockUnseen ? lt : (this.autoPick(ctx, self, BLOW.launcher) ?? this.softPick(ctx, self, this.wantDir(ctx), BLOW.launcher, L.radius + L.lungeMax + 2 * BODY_SIZE.player.radius));
    if (!t || isMajorEnemy(t) || t.view().ninjaClass === 'heavy') return false;
    // V2.2 S1: the RECEIVER decides (shared optional `launchable?()`: grounded, with a body, not immune, a light class);
    // absent = it cannot be launched at all (main's blades / archers / phantoms today) → no cue
    if ((t as EnemyActor).launchable?.() !== true) return false;
    if (surfaceGap(self, t) - COMBAT.strikeDistance > L.lungeMax + EPS && surfaceGap(self, t) > L.radius) return false;
    const g = ctx.physics.groundHeight(t.pos.x, t.pos.z, t.pos.y + 0.5).y;
    if (t.pos.y - g > 0.15) return false; // airborne
    // (unlocked, the pick has just seen him from the chest: the same point, not asked twice)
    return AUTO.on && !lt ? sees(ctx, chestOf(self), t) : ctx.physics.lineOfSight(motor.center(), chestOf(t));
  }

  /** A deepWater / killVolume zone within `dist` m along `f` from the feet (the hop's footing validation). */
  private hazardAhead(ctx: SimContext, motor: MotorView, f: Vec3, dist: number): boolean {
    return this.hazardFree(ctx, motor, f, dist) < dist - 1e-6;
  }

  /**
   * How far along `f` (up to `dist`) the body stays out of hazard zones (deepWater / killVolume): at each projected
   * position the SUPPORTED body box — standing on the ground / deck there, the body's own height (V2.2 S2: a safe deck
   * above a hazard is safe) — is tested, every ≤ 0.25 m. Returns the distance of the last safe sample.
   */
  private hazardFree(ctx: SimContext, motor: MotorView, f: Vec3, dist: number): number {
    const r = BODY_SIZE.player.radius;
    const h = BODY_SIZE.player.height;
    const n = Math.max(1, Math.ceil(dist / 0.25));
    let ok = 0;
    for (let k = 1; k <= n; k++) {
      const s = (dist * k) / n;
      const x = motor.pos.x + f.x * s;
      const z = motor.pos.z + f.z * s;
      const g = ctx.physics.groundHeight(x, z, motor.pos.y + 0.5).y;
      const b = { min: { x: x - r, y: g + 0.01, z: z - r }, max: { x: x + r, y: g + h, z: z + r } };
      // (`ahead`: a zone that only gives back whoever comes down behind a wall changes no fight inside it)
      if (ctx.physics.inZone(b, 'deepWater', true) || ctx.physics.inZone(b, 'killVolume')) return ok;
      ok = s;
    }
    return dist;
  }

  /**
   * One tick of a stepped move along `f`: the curve's displacement at t + dt minus what was already commanded (`done`;
   * a tick the support held back is made up afterwards, until `lungeEnd` + STEP_CATCHUP), capped by `cap` (target
   * braking), then by the support sweep. `finished`: the step is complete, stopped at a ledge / water edge, or out of
   * time — the body plants.
   */
  private stepDrive(
    ctx: SimContext,
    motor: MotorView,
    f: Vec3,
    dist: number,
    T: number,
    t: number,
    done: number,
    lungeEnd: number,
    k: number | undefined,
    cap: (v: number) => number,
    rate = 1,
  ): { v: number; finished: boolean } {
    const dt = ctx.dt;
    if (dt <= 0) return { v: 0, finished: false };
    const left = dist - done;
    if (left <= 1e-3 || t >= Math.max(T, lungeEnd) + STEP_CATCHUP - EPS) return { v: 0, finished: true };
    // (A9 Berserk: the action's clock runs `rate` × this step — the curve is read that far ahead, covered in one step)
    const want = Math.max(0, Math.min(left, stepDisplacement(dist, T, t + dt * rate, k) - done));
    let v = cap(want / dt);
    let sr = this.supportedRun(ctx, motor, f, v * dt);
    if (sr.slow && v > SHALLOW_SPEED) {
      v = SHALLOW_SPEED;
      sr = this.supportedRun(ctx, motor, f, v * dt);
    }
    if (sr.stop) return { v: Math.min(v, sr.run / dt), finished: true };
    v = Math.min(v, sr.run / dt);
    return { v, finished: false };
  }

  /**
   * How far (≤ `dist`) the feet may travel along `f` THIS tick, sampling the body's support FOOTPRINT (as the motor
   * stands on it: the highest ground under the centre and the four corners) from where it stands now along the whole
   * path plus LEDGE_PROBE, at intervals ≤ half the body radius:
   *  - a step down between consecutive samples larger than MOVE.snapDown (a roof lip, a real ledge), a total drop
   *    beyond what a walkable slope explains, or a water edge (a river surface over the ground while the body is not
   *    already in the water) STOPS the step LEDGE_PROBE short of it (`stop`: the body plants);
   *  - on a continuous slope the tick's travel is limited so the support under it drops no more than snapDown in one
   *    tick (the motor follows it down; the stepped move makes the distance up on the next ticks).
   */
  private supportedRun(ctx: SimContext, motor: MotorView, f: Vec3, dist: number): { run: number; stop: boolean; slow: boolean } {
    const ph = ctx.physics;
    // B2 (review of ecb1701): the motor may start a skim on ANY water — a stepped attack whose path (or the feet) touches
    // water while the body is not already skimming / swimming stays below MOVE.skimMinSpeed (deep water ends it below)
    const depthAt = (x: number, z: number) => ph.waterAt(x, z)?.depth ?? 0;
    const settled = !!motor.skimming || motor.mode === 'swim';
    let slow = !settled && depthAt(motor.pos.x, motor.pos.z) > 0;
    if (dist <= 0) return { run: 0, stop: false, slow };
    // the footprint, slightly inset (0.9 r, as the motor samples terrain): a corner exactly on a tread's edge must not
    // count as still supported (a point query includes the edge, the motor's box overlap does not)
    const r = BODY_SIZE.player.radius * 0.9;
    const fromY = motor.pos.y + 0.5;
    const foot = (x: number, z: number) =>
      Math.max(ph.groundHeight(x, z, fromY).y, ph.groundHeight(x - r, z - r, fromY).y, ph.groundHeight(x + r, z - r, fromY).y, ph.groundHeight(x - r, z + r, fromY).y, ph.groundHeight(x + r, z + r, fromY).y);
    const deepHere = settled || depthAt(motor.pos.x, motor.pos.z) > WATER_EDGE;
    const span = dist + LEDGE_PROBE;
    const stepLen = Math.min(r / 2, 0.15);
    const n = Math.max(1, Math.ceil(span / stepLen));
    // B1 (review of ecb1701): every drop is measured from the motor's CURRENT FEET — one legal riser (≤ snapDown) per
    // tick, and the next riser only once the motor has snapped the feet down onto the new tread
    const feet = motor.pos.y;
    // one tick's descent: across an EDGE (a kerb, a riser) the motor's own allowance — snapDown plus its standing
    // tolerance (a walkable 0.30 m kerb is one legal step); down a continuous SLOPE a margin under it (the motor follows
    // a slope sample by sample, and a full snapDown per tick launches it)
    const edgeDrop = MOVE.snapDown + 0.002;
    const slopeDrop = MOVE.snapDown * 0.8;
    // a change between consecutive samples larger than a walkable slope explains is an EDGE (never interpolated across)
    const edgeJump = stepLen * WALK_GRADE + 0.02;
    let prev = foot(motor.pos.x, motor.pos.z);
    let prevS = 0;
    let run = dist;
    // the inset footprint can already sit a riser below the feet the motor stands on (its full-radius support still
    // overlaps the tread behind): that drop is an edge already being crossed, not slope
    let edgeSum = Math.max(0, feet - prev);
    // the drop charged to the SLOPE budget so far (edges are charged separately: a sample that spans a riser and some
    // grade is refined, so the riser alone counts as the edge and the rest as slope)
    let slopeSum = 0;
    for (let kk = 1; kk <= n; kk++) {
      const sk = (span * kk) / n;
      const x = motor.pos.x + f.x * sk;
      const z = motor.pos.z + f.z * sk;
      const g = foot(x, z);
      const dep = depthAt(x, z);
      if (!settled && dep > 0) slow = true;
      let edge = 0;
      let slope = prev - g;
      if (prev - g > edgeJump) {
        // refine: bisect to the step itself (a 2 mm interval) — the discontinuity alone is the edge, the rest is grade
        let lo = prevS;
        let hi = sk;
        let gLo = prev;
        let gHi = g;
        while (hi - lo > 0.002) {
          const mid = (lo + hi) / 2;
          const gm = foot(motor.pos.x + f.x * mid, motor.pos.z + f.z * mid);
          if (gLo - gm >= gm - gHi) {
            hi = mid;
            gHi = gm;
          } else {
            lo = mid;
            gLo = gm;
          }
        }
        edge = Math.max(0, gLo - gHi);
        slope = prev - g - edge;
      }
      const ledge = edge > MOVE.snapDown + 0.002 || feet - g > LEDGE_DROP + sk * WALK_GRADE || (!deepHere && dep > WATER_EDGE);
      if (ledge) return { run: Math.max(0, Math.min(run, prevS - LEDGE_PROBE)), stop: true, slow };
      if (prevS < run) {
        if (edge > 0 && edgeSum + edge > edgeDrop) run = Math.min(run, prevS); // an edge too far down for this tick
        else {
          // the slope part alone within slopeDrop, and the WHOLE tick's descent (edges + slope: the motor snaps once)
          // within edgeDrop — a kerb then a grade: the riser this tick, the grade from the landing on the next
          const room = Math.min(slopeDrop - slopeSum, edgeDrop - edgeSum - edge - slopeSum);
          if (slope > room) run = Math.min(run, prevS + ((sk - prevS) * Math.max(0, room)) / Math.max(1e-6, slope));
        }
      }
      edgeSum += edge;
      slopeSum += slope;
      prev = g;
      prevS = sk;
    }
    return { run, stop: false, slow };
  }

  // ------------------------------------------------------------------------------------------ hits
  /** Deliver hits of the active frames; returns true when an air swipe should pogo this step. */
  private strike(ctx: SimContext, self: PlayerActor, motor: MotorView): boolean {
    const a = this.action;
    const hostile = hostileTo(self.faction);
    if (a?.kind === 'swipe' && inActive(a.t, a.spec)) {
      const w = this.wedgeOf(a, motor);
      let pogoHit = false;
      const victims = a.move === 'thrust' ? this.thrustLine(ctx, self, a, motor) : targetsInWedge(ctx, w, hostile);
      for (const t of victims) {
        // the leg cut only reaches bodies standing on the player's level (feet within a step height)
        if (a.move === 'slide' && Math.abs(t.pos.y - motor.pos.y) > MOVE.stepHeight + EPS) continue;
        if (!a.once.first(t.id)) continue;
        const heading = forwardFromYaw(a.yaw);
        const kind: HitKind = a.move === 'sprint' ? SPRINT_HIT : a.move === 'slide' ? SLIDE_HIT : a.move === 'heavy' ? HEAVY_HIT : a.move === 'launcher' ? LAUNCHER_HIT : 'swipe';
        // the sprint attack pushes along the player's HEADING (makeHit pushes from `from` toward the target)
        const from = a.move === 'sprint' ? { x: t.pos.x - heading.x, y: t.pos.y, z: t.pos.z - heading.z } : motor.pos;
        const res = this.deliver(
          ctx,
          t,
          {
            ...makeHit(self, t, { kind, damage: a.spec.damage, knockback: a.spec.knockback, heavy: !!a.spec.heavy, poiseDamage: a.spec.poise, from, ...(a.move === 'sprint' ? { lift: COMBAT.sprintAttack.lift } : {}) }),
            // the strokes pierce armour / guard; the launcher throws light enemies up (receivers do the launching)
            ...(isStroke(a.move) ? { pierce: true } : {}),
            ...(a.move === 'launcher' ? { launch: LAUNCH.vy } : {}),
            ...(kind === 'swipe' && a.backstabTargetId === t.id ? { backstab: true as const } : {}),
          },
        );
        if (res.applied && !(t as { noPogo?: boolean }).noPogo) pogoHit = true;
        if (res.applied) {
          a.connected = true;
          a.hitEnemy = true;
        }
        if ((res as { deflected?: boolean }).deflected) a.deflected = true;
        if (t === a.target) a.struck = true;
      }
      if (this.cutShurikens(ctx, self, w.center, (p, r) => boxInWedge({ min: addScaled3(p, { x: 1, y: 1, z: 1 }, -r), max: addScaled3(p, { x: 1, y: 1, z: 1 }, r) }, w))) a.connected = true;
      if (a.air && pogoHit && !a.pogo && motor.mode !== 'swim') {
        a.pogo = true;
        return true;
      }
      return false;
    }
    if (a?.kind === 'spin' && a.t < COMBAT.spin.active - EPS) {
      const sp = spinFor(a.charge);
      const c = motor.center();
      const band = { yMin: c.y - COMBAT.spin.halfHeight, yMax: c.y + COMBAT.spin.halfHeight };
      for (const t of targetsInSphere(ctx, c, sp.radius, hostile, band)) {
        if (!a.once.first(t.id)) continue;
        const fw = a.fireWave;
        const wt = fw ? ctx.physics.waterAt(t.pos.x, t.pos.z) : null;
        const fireWillPush = !!fw && !fw.pushed.has(t.id)
          && Math.abs(t.pos.y - fw.pos.y) <= SWIRL_FIRE_FLOOR_BAND
          && (!wt || wt.surfaceY <= t.pos.y + 0.05)
          && ctx.physics.lineOfSight({ x: fw.pos.x, y: fw.pos.y + 0.5, z: fw.pos.z }, { x: t.pos.x, y: t.pos.y + 0.5, z: t.pos.z });
        const kb = fireWillPush || (!!fw && fw.pushed.has(t.id)) ? 0 : COMBAT.spin.knockback;
        if (!fireWillPush && fw && kb > 0) fw.pushed.add(t.id);
        this.deliver(ctx, t, makeHit(self, t, { kind: 'spin', damage: sp.damage, knockback: kb, heavy: sp.heavy, poiseDamage: sp.poise, from: motor.pos }));
      }
      this.cutShurikens(ctx, self, c, (p, r) => p.y + r >= band.yMin && p.y - r <= band.yMax && Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z) <= sp.radius + r);
    }
    return false;
  }

  /** Advance active Dragon's Breath charged-swirl ground fire rings: linear 0 -> radius expansion over SWIRL_FIRE_EXPAND,
   *  followed by short lingering ground burn until wave.duration. Stops at walls, stays on the same floor band, never
   *  burns in water or hurts the player, and never double-pushes anyone already pushed by the spin blade. */
  private stepSwirlWaves(ctx: SimContext, self: PlayerActor): void {
    if (this.swirlWaves.length === 0) return;
    const hostile = hostileTo(self.faction);
    for (let i = this.swirlWaves.length - 1; i >= 0; i--) {
      const w = this.swirlWaves[i];
      w.t += ctx.dt;
      const frac = Math.min(1, w.t / SWIRL_FIRE_EXPAND);
      const rNow = w.radius * frac;
      const originSight = { x: w.pos.x, y: w.pos.y + 0.5, z: w.pos.z };
      const mul = w.shadow ? ABILITY.phase.strikeDamageMul : 1;
      for (const t of ctx.actors) {
        if (!hostile(t) || !t.alive() || hitCrossesEdge(ctx, t, self.id)) continue;
        if (Math.abs(t.pos.y - w.pos.y) > SWIRL_FIRE_FLOOR_BAND) continue;
        const wt = ctx.physics.waterAt(t.pos.x, t.pos.z);
        if (wt && wt.surfaceY > t.pos.y + 0.05) continue;
        const tb = t.bounds();
        const bodyR = Math.max(tb.max.x - tb.min.x, tb.max.z - tb.min.z) * 0.5;
        const dFlat = Math.hypot(t.pos.x - w.pos.x, t.pos.z - w.pos.z);
        if (dFlat > rNow + bodyR) continue;
        if (!ctx.physics.lineOfSight(originSight, { x: t.pos.x, y: t.pos.y + 0.5, z: t.pos.z })) continue;
        if (w.hit.first(t.id)) {
          const alreadyPushed = w.pushed.has(t.id);
          const kb = alreadyPushed ? 0 : Math.max(COMBAT.spin.knockback, w.knockback);
          const lift = alreadyPushed ? 0 : w.lift;
          if (!alreadyPushed) w.pushed.add(t.id);
          deliverHit(ctx, t, {
            ...makeHit(self, t, {
              kind: 'fire',
              damage: w.damage * mul,
              poiseDamage: w.poise,
              knockback: kb,
              from: w.pos,
              lift,
              heavy: w.shadow && ABILITY.phase.strikeHeavy,
            }),
            thrown: true,
            splash: true,
            level: w.level,
          } as HitInfo);
          w.burnAt.set(t.id, w.t);
        } else if (w.t > SWIRL_FIRE_EXPAND && w.t - (w.burnAt.get(t.id) ?? 0) >= SWIRL_FIRE_BURN_INTERVAL - EPS && Math.hypot((t as { vel?: Vec3 }).vel?.x ?? 0, (t as { vel?: Vec3 }).vel?.z ?? 0) < 1.5) {
          w.burnAt.set(t.id, w.t);
          deliverHit(ctx, t, {
            ...makeHit(self, t, { kind: 'fire', damage: SWIRL_FIRE_BURN_DAMAGE, poiseDamage: 0, knockback: 0, from: w.pos, lift: 0, heavy: false }),
            thrown: true,
            splash: true,
            level: w.level,
          } as HitInfo);
        }
      }
      if (w.t >= w.duration - EPS) this.swirlWaves.splice(i, 1);
    }
  }

  /** The swipe's hit wedge at the current chest position. */
  wedgeOf(a: SwipeAction, motor: MotorView): Wedge {
    // the slide attack's blade sweeps low: from the feet up to COMBAT.slideAttack.yMax
    const c = a.move === 'slide' ? { x: motor.pos.x, y: motor.pos.y + a.spec.halfHeight, z: motor.pos.z } : motor.center();
    // V2.3 B3: the slide cut's wedge FOLLOWS THE BODY — on every active frame along the motor's current yaw — V2.4:
    // CLAMPED to ± DEPTH.slideCutTurnMax of the body's yaw on the cut's FIRST active frame (crawl steering under a low
    // ceiling snaps the yaw to the stick; one cut must never sweep the whole ring)
    // V2.5: the clamp limits the cut's TOTAL span — every heading used so far fits ONE window of that width (once it
    // has swung the full width one way it cannot come back past the start)
    let yaw = a.yaw;
    if (a.move === 'slide') {
      if (a.cutYaw0 === undefined && inActive(a.t, a.spec)) {
        a.cutYaw0 = motor.yaw;
        a.cutLo = 0;
        a.cutHi = 0;
      }
      const y0 = a.cutYaw0 ?? motor.yaw;
      const lim = (DEPTH.slideCutTurnMax * Math.PI) / 180;
      const off = Math.atan2(Math.sin(motor.yaw - y0), Math.cos(motor.yaw - y0));
      const lo = a.cutLo ?? 0;
      const hi = a.cutHi ?? 0;
      const used = clamp(off, hi - lim, lo + lim);
      if (a.cutYaw0 !== undefined) {
        a.cutLo = Math.min(lo, used);
        a.cutHi = Math.max(hi, used);
      }
      yaw = y0 + used;
    }
    return facingWedge(c, yaw, a.spec.radius, a.spec.arcDeg, a.spec.halfHeight);
  }

  /**
   * Destroy live, flying enemy projectiles (shurikens AND arrows) the active volume touches this step, in sight of the
   * blade; emit `deflect` at each (no damage, no ricochet). SWEPT: the player acts before projectiles move, so the test
   * covers the path the projectile is about to fly this step ([pos, pos + vel·dt], sampled at ≤ its radius) — a fast
   * arrow (34 m/s, 0.57 m per step) cannot slip between two frames of a correctly timed swipe.
   */
  private cutShurikens(ctx: SimContext, self: PlayerActor, origin: Vec3, inside: (p: Vec3, r: number) => boolean): boolean {
    const list = this.deps.projectiles?.();
    if (!list) return false;
    let cut = false;
    for (const p of list) {
      if (!p.alive() || !isCuttable(p)) continue;
      const v = p.view();
      if (v.stuck || v.owner === self.faction) continue;
      // only the part of this step's flight it can actually reach: up to its first impact (a wall, the terrain, or the
      // body it would hit — the player's own included), never past it: the blade intercepts BEFORE the impact
      const f = p.flightPreview(ctx);
      if (!f || f.tMax <= 0) continue;
      const reach = Math.max(0, f.tMax - CUT_T_EPS);
      const len = Math.hypot(f.d.x, f.d.y, f.d.z) * reach;
      const n = Math.max(1, Math.ceil(len / Math.max(0.05, p.radius)));
      for (let i = 0; i <= n; i++) {
        const q = addScaled3(f.from, f.d, (reach * i) / n);
        if (!inside(q, p.radius) || !ctx.physics.lineOfSight(origin, q)) continue;
        p.cut();
        ctx.events.emit('deflect', { attackerId: self.id, targetId: p.id, pos: q });
        cut = true;
        break;
      }
    }
    return cut;
  }


  // ------------------------------------------------------------------------------------------ shurikens
  /** The throw direction: auto-targeted (lock → auto pick → straight along the aim, led) or, with DEPTH.throwAuto off,
   *  the old crosshair-biased throwDirection. */
  private throwDir(ctx: SimContext, self: PlayerActor, origin: Vec3, input: SimContext['input'], auto: Actor | null = this.autoAim.target): Vec3 {
    if (!DEPTH.throwAuto) return throwDirection(targetables.of(ctx, self, COMBAT.aimRange), self, origin, input, this.lock.target);
    // an unseen lock and no auto pick: along the frozen last-seen line
    if (this.lockUnseen && this.lockSeen && !(auto && auto.alive())) {
      const dx = this.lockSeen.x - origin.x;
      const dy = this.lockSeen.y - origin.y;
      const dz = this.lockSeen.z - origin.z;
      const l = Math.hypot(dx, dy, dz) || 1;
      return { x: dx / l, y: dy / l, z: dz / l };
    }
    // the lock's led chest, raised against the shuriken's drop beyond throwAutoRange
    const lt = this.throwLock(ctx);
    if (lt && lt.alive()) return lockedShurikenDir(origin, leadPoint(origin, lt, COMBAT.shurikenSpeed));
    const keep = this.autoAim.target;
    this.autoAim.target = auto;
    const d = this.autoAim.direction(ctx, origin, input, null);
    this.autoAim.target = keep;
    return d;
  }

  private handleThrow(ctx: SimContext, self: PlayerActor, motor: MotorView): void {
    const input = ctx.input;
    const busy = this.action?.kind === 'assassinate' || this.action?.kind === 'plunge';
    let th = this.throwing;
    if (th) {
      th.t += ctx.dt * this.attackRate();
      if (th.released && th.t >= COMBAT.throwAnimTime - EPS) th = this.throwing = null;
    }
    if (input.pressed.throw && !busy && (!th || th.released) && this.ammo > 0 && this.throwCd <= EPS && canThrowIn(motor.mode)) {
      // (T1.4: aimed BEFORE the shuriken is spent — the correction sees it ready)
      const aim = DEPTH.throwAuto && !this.throwLock(ctx) ? this.resolveAim(ctx, self, motor, 'shuriken', true) : this.autoAim.target;
      this.ammo--;
      attackBegan(ctx.events, self.id); // (he is under way from here on, even if a blow stops the throw: shared/arrival.ts)
      this.throwCd = COMBAT.throwCooldown;
      th = this.throwing = { t: 0, dir: this.throwDir(ctx, self, motor.center(), input, aim), released: false, target: aim };
      this.pressPredicted.shuriken = DEPTH.throwAuto && !this.throwLock(ctx) ? this.wAim.shuriken.mark : null;
      this.lastAttackAt = this.clock;
    }
    if (!th || th.released || th.t < COMBAT.throwStartup - EPS) return;
    const a = this.action;
    if (a?.kind === 'swipe' && inActive(a.t, a.spec)) return; // never during the sword's active frames
    if (!canThrowIn(motor.mode)) return;
    th.released = true;
    // A2 (c): a shot that LEAVES while phased ends the invisibility — and strikes from the shadows
    if (this.ab.stillLeft > 0) {
      this.ab.endStill();
      th.shadow = true;
    }
    const chest = motor.center();
    // aim taken at the press (what was under the crosshair then); a lock target is re-aimed from the current chest
    const lt = this.lock.target;
    // Only a still-bodied, present, unprotected auto pick is re-led. If a battle edge now protects the pressed auto
    // target, stop following it and throw straight where the player looks (never keeping the bent press line).
    const edgeBlocked = !!th.target && hitCrossesEdge(ctx, th.target, self.id);
    const auto = !edgeBlocked && th.target && th.target.alive() && ctx.actors.includes(th.target) && !bodyless(th.target) ? th.target : null;
    const lockOwns = !!lt && (this.lockUnseen || !!this.throwLock(ctx));
    let dir = lockOwns || auto || edgeBlocked ? this.throwDir(ctx, self, chest, input, auto) : th.dir;
    // T1.5 rule 3: an auto target is met by the re-led vector or the committed one, else counted; T1.5.1: a pressed
    // auto target lost at the release keeps the press's line (as before) and is counted too
    if (!lockOwns && th.target && !edgeBlocked && DEPTH.throwAuto) dir = this.releaseDir(ctx, self, motor, 'shuriken', th.target, auto ? dir : null, th.dir);
    th.dir = dir;
    throwShuriken(ctx, this.deps.shuriken, {
      ownerId: self.id,
      faction: self.faction,
      pos: chest, // from the chest: the first swept segment starts here, so nothing in front of the body is skipped
      vel: { x: dir.x * COMBAT.shurikenSpeed, y: dir.y * COMBAT.shurikenSpeed, z: dir.z * COMBAT.shurikenSpeed },
      damage: COMBAT.shurikenDamage * (th.shadow ? ABILITY.phase.strikeDamageMul : 1),
      hitKind: 'shuriken',
      poiseDamage: COMBAT.shurikenPoise,
      life: COMBAT.throwLife,
      drops: true, // (its end is seen: it falls and sticks in the ground)
      ...(th.shadow && ABILITY.phase.strikeHeavy ? { heavy: true } : {}),
    } as never);
  }

  // ------------------------------------------------------------------------------------------ V3 abilities
  /**
   * Ability presses (X Berserk · R Fire · F Phase), before the sword's dispatch. Each needs its unlock (the shrine
   * bell) and its own charge / cooldown; Fire and Phase never start inside another action (a running attack keeps
   * them for when it ends: they are not buffered — press again).
   */
  private useAbilities(ctx: SimContext, self: PlayerActor, motor: MotorView): void {
    const input = ctx.input;
    const pr = input.pressed as Record<string, boolean>;
    const dead = motor.mode === 'dead';
    if (dead) {
      this.deniedWhileDown(ctx); // (a press while dead: refused for its state)
      return;
    }
    // BERSERK (X): any time — it changes how hits land, not what the body does
    if (pr.ability1 && this.ab.berserkReady()) {
      this.ab.startBerserk();
      ctx.events.emit('abilityUsed', { ownerId: self.id, id: 'berserk', pos: { ...motor.pos }, dir: forwardFromYaw(motor.yaw) });
    } else if (pr.ability1 && this.ab.unlocked('berserk')) this.deny(ctx, 'berserk', this.ab.berserkLeft > 0 ? 'state' : 'cooldown');
    const idle = this.action === null && !this.casting;
    // A9 BUFFERS (real time): a press older than COMBAT.attackBuffer is dropped — DENIED then, with the last reason it
    // could not act (abilityDenied: one event per press; a buffered press that acts in time emits nothing)
    this.fireBuf = Math.max(0, this.fireBuf - this.realDtNow);
    this.phaseBuf = Math.max(0, this.phaseBuf - this.realDtNow);
    if (this.fireBuf <= 0 && this.fireBufWhy) {
      this.deny(ctx, 'fire', this.fireBufWhy);
      this.fireBufWhy = null;
    }
    if (this.phaseBuf <= 0 && this.phaseBufWhy) {
      this.deny(ctx, 'phase', this.phaseBufWhy);
      this.phaseBufWhy = null;
    }
    const fireLegal = idle && this.ab.fireReady() && canThrowIn(motor.mode);
    // a NEW press while an earlier one still waits in the buffer: the earlier press is denied now (one event per press)
    if (pr.ability2 && this.fireBufWhy && !fireLegal) {
      this.deny(ctx, 'fire', this.fireBufWhy);
      this.fireBufWhy = null;
    }
    if (pr.ability2 && !fireLegal && !this.casting && this.ab.unlocked('fire')) this.fireBuf = COMBAT.attackBuffer;
    if (pr.ability2 && !fireLegal && this.ab.unlocked('fire') && this.casting) this.deny(ctx, 'fire', 'state'); // (a cast already under way)
    if (this.fireBuf > 0 && !fireLegal) this.fireBufWhy = !this.ab.fireReady() ? 'cooldown' : 'state';
    // FIRE (R): a cast, upper body only (it never slows a run); the bolt leaves the hand at ABILITY.fire.startup.
    // A2: its target is picked AT THE PRESS with the throw's eligibility rules — the live lock in sight, else a fresh
    // auto pick (never the shuriken's cached one, whatever the shuriken ammo) — and led at the BOLT's speed
    if ((pr.ability2 || this.fireBuf > 0) && fireLegal) {
      // A9: nothing is spent at the press — the charges go on RELEASE (a dodge, a stagger or death cancels for free).
      // A BUFFERED press casts here: if R is still held the hold starts NOW (its charge time counts from this frame);
      // released already, it is a tap
      const buffered = !pr.ability2;
      this.fireBuf = 0;
      this.fireBufWhy = null; // RULE: an older buffered press is ANSWERED by a newer press's cast — no denied flick on a cast's tick
      const origin = motor.center();
      const target = this.fireTargetAt(ctx, self, origin, input);
      this.pressPredicted.fire = this.wAim.fire.mark;
      const holding = !buffered || !!(input.down as Record<string, boolean>).ability2;
      this.casting = { t: 0, dir: this.boltDir(ctx, origin, input, target), target, holding, held: 0, level: 1 };
      this.lastAttackAt = this.clock; // an attack: it ends a still Phase
    }
    // PHASE (F): with the stick → the 6 m step (free); standing still → invisibility (the whole charge). Pressed while
    // busy, it is buffered with the stick it was pressed with
    if (pr.ability3 && !idle && this.ab.unlocked('phase')) {
      if (this.phaseBufWhy) this.deny(ctx, 'phase', this.phaseBufWhy); // (the earlier buffered press: denied now)
      this.phaseBuf = COMBAT.attackBuffer;
      this.phaseBufMove = { x: input.move.x, y: input.move.y };
      this.phaseBufWhy = 'state'; // (busy: denied if the buffer runs out before it can act)
    }
    // (the still Phase running: a press does nothing — denied for its state)
    if (pr.ability3 && idle && this.ab.unlocked('phase') && this.ab.stillLeft > 0) this.deny(ctx, 'phase', 'state');
    if ((pr.ability3 || this.phaseBuf > 0) && idle && this.ab.unlocked('phase') && this.ab.stillLeft <= 0) {
      const mv = pr.ability3 ? input.move : this.phaseBufMove;
      this.phaseBuf = 0;
      this.phaseBufWhy = null; // RULE: an older buffered press is ANSWERED by this press's outcome — never denied on top of it
      if (Math.hypot(mv.x, mv.y) > ABILITY.phase.stickDeadzone) {
        // A9: the step is FREE; the motor enforces stepLockout (mirrored here so a press inside it sends nothing)
        if (!this.ab.stepReady() || !this.stepLockoutOver()) return this.deny(ctx, 'phase', 'cooldown');
        // in the air only while the motor reports air steps left (ABILITY.phase.airSteps per airborne period; absent = unknown)
        const airLeft = (motor as { airPhaseLeft?: number }).airPhaseLeft;
        if (!motor.grounded && airLeft !== undefined && airLeft <= 0) return this.deny(ctx, 'phase', 'cooldown');
        const w = moveDirWorld(mv === input.move ? input : { ...input, move: mv });
        const l = Math.hypot(w.x, w.z) || 1;
        const dir = { x: w.x / l, y: 0, z: w.z / l };
        // A3: the MOTOR owns every rule of the step (MotorDirective.phaseStep). Here combat only SENDS the direction and
        // remembers the attempt: nothing is spent or published (no charge, no i-frames, no blink, no events, HUD
        // unchanged) until afterMotor reads the motor's answer in this same step.
        const P = ABILITY.phase;
        // i-frames, if it commits: EXACTLY ABILITY.phase.iframes from this step — unless a protected window (a dodge's
        // i-frames, a previous step's) ended less than iframeGap ago or is running: then the step moves without them
        // (a roll whose i-frames have not started yet — dodgeIFrameStart — counts as protected: they are coming)
        const rolling = motor.mode === 'dodge' && motor.modeTime < MOVE.dodgeIFrameEnd + EPS;
        const gapOk = !motor.dodgeInvulnerable && !rolling && this.clock >= this.lastProtectedAt + P.iframeGap + FIXED_DT - EPS;
        this.phaseDir = { x: dir.x, z: dir.z };
        this.phasePending = { from: { ...motor.pos }, dir, gapOk, time: ctx.time };
      } else if (this.ab.stillReady()) {
        this.ab.startStill();
        ctx.events.emit('abilityUsed', { ownerId: self.id, id: 'phase', pos: { ...motor.pos }, dir: forwardFromYaw(motor.yaw) });
      } else this.deny(ctx, 'phase', 'cooldown'); // (the vanish's charge spent)
    }
  }

  /**
   * DENIED PRESSES (GameEvents.abilityDenied, the captain's contract): an UNLOCKED power's press that is refused emits
   * one `abilityDenied { ability, reason }` — nothing is spent and nothing else changes (the HUD flicks the icon). A
   * locked power's press emits `abilityLocked` instead (lockedPresses); a press that acts emits nothing.
   * THE MAPPING: Berserk — running already 'state', its cooldown 'cooldown', pressed while hurt / staggered / dead
   * 'state'. Fire — no charge or the gap between casts 'cooldown', a cast under way 'state', released at a locked enemy
   * in sight beyond the bolt's range 'state' (refused at the release: nothing spent), busy (a swing, a throw, a
   * dodge, a landing, a mode that cannot cast) until its 0.15 s buffer ran out 'state' (or 'cooldown' if it was the
   * charge it waited for), hurt / dead 'state'. Phase — the step's 0.5 s lockout, no step charge, no air step left
   * 'cooldown'; the vanish's charge spent 'cooldown'; the still Phase running 'state'; busy until its buffer ran out
   * 'state'; the MOTOR's refusal (`phaseBlock`): 'geometry' (or a step shortened under minDistance) 'geometry', 'state'
   * 'state', 'lockout' / 'airSteps' 'cooldown'; hurt / dead 'state'.
   */
  private deny(ctx: SimContext, ability: AbilityId, reason: DenyReason): void {
    ctx.events.emit('abilityDenied', { ability, reason });
  }
  /** Presses on a step where the body cannot act (hurt, staggered, dead): every UNLOCKED power pressed is denied 'state';
   *  a press buffered from before is dropped silently (it was denied or will be, once). */
  private deniedWhileDown(ctx: SimContext): void {
    if (this.deniedDownTime === ctx.time) return;
    this.deniedDownTime = ctx.time;
    const pr = ctx.input.pressed as Record<string, boolean>;
    for (let i = 0; i < LOCKED_KEYS.length; i++) {
      const [key, id] = LOCKED_KEYS[i];
      if (pr[key] && this.ab.unlocked(id)) this.deny(ctx, id, 'state');
    }
  }
  private deniedDownTime = NaN;

  /**
   * A3 — the shared afterMotor hook: the Player calls it in the SAME step, right after the motor consumed this step's
   * directive (`motor` is the view after the step: `snapResult` answers the phaseStep just sent). A Phase step COMMITS
   * here only on 'applied' with real displacement (≥ ABILITY.phase.minDistance): the half charge, the refill from now,
   * the blink, the 12 protected ticks from THIS step (added to this step's directive, which the Player keeps for the
   * hits that land later in the step) and the abilityUsed / teleport events with the real `to`. 'blocked', no answer
   * or too short: NOTHING changes — the previous step's protection, the refill and the charges are untouched.
   */
  afterMotor(ctx: SimContext, self: PlayerActor, motor: MotorView): void {
    const p = this.phasePending;
    this.phasePending = null;
    if (!p || p.time !== ctx.time) return;
    const moved = Math.hypot(motor.pos.x - p.from.x, motor.pos.z - p.from.z);
    if (motor.snapResult !== 'applied' || moved < ABILITY.phase.minDistance - 1e-6) {
      this.ab.refuseStep();
      // the MOTOR's reason (its public `phaseBlock`): geometry / state as such, its lockout or air steps as 'cooldown'
      const why = (motor as unknown as { phaseBlock?: string }).phaseBlock;
      // (no answer at all: the Player discarded the step — a hit inside its update — so the body's state refused it)
      this.deny(ctx, 'phase', why === 'geometry' || (motor.snapResult === 'applied') ? 'geometry' : why === 'lockout' || why === 'airSteps' ? 'cooldown' : 'state');
      return;
    }
    this.ab.spendStep();
    this.lastStepAt = this.clock;
    const d = this.lastDirective;
    if (d) d.vanish = true;
    if (p.gapOk) {
      const P = ABILITY.phase;
      this.stepIframesUntil = this.clock + P.iframes;
      this.lastProtectedAt = this.clock;
      this.dodgeBlockUntil = this.stepIframesUntil + P.iframeGap;
      if (d) d.invulnerable = true;
    }
    if (d) {
      if (this.throwPossible && DEPTH.throwAuto) this.autoAim.update(ctx, self, motor.center(), ctx.input, this.throwFilter(ctx, self));
      this.cues = this.affordances(ctx, self, motor, d);
    }
    const to = { ...motor.pos };
    ctx.events.emit('abilityUsed', { ownerId: self.id, id: 'phase', pos: p.from, dir: p.dir, to: { ...to } });
    ctx.events.emit('teleport', { actorId: self.id, phase: 'vanish', from: p.from, to: { ...to }, duration: ABILITY.phase.vanish });
    ctx.events.emit('teleport', { actorId: self.id, phase: 'appear', from: p.from, to: { ...to }, duration: ABILITY.phase.vanish });
  }

  /**
   * The shared tickClocks hook: the Player calls it on every step it does NOT call update (hurt, dead): the ability
   * clocks advance in sim time (once per step whoever calls: idempotent), and nothing is advertised meanwhile (the
   * presses of such a step are ignored, so the cues are cleared).
   */
  tickClocks(ctx: SimContext): void {
    this.advanceClocks(ctx);
    // the lock's validity in hitstun too: a target that turned untargetable is let go on this tick (no press is read)
    if (ctx.player && this.lock.releaseUntargetable(ctx, ctx.player)) {
      const lt = this.lock.target;
      this.lockUnseen = !!lt && hiddenButAlive(ctx, lt);
      this.lockSeen = lt ? chestOf(lt) : null;
    }
    if (ctx.player && isPlayerActor(ctx.player)) this.rewards(ctx, ctx.player);
    this.lockedPresses(ctx);
    this.deniedWhileDown(ctx);
    this.cues = [];
    this.throwTargetNow = null;
    this.updateLockReach(ctx);
  }
  /**
   * LOCKED POWERS (user: show powers not yet obtained "so someone doesnt try them and get confused"): a press of a power
   * the player has NOT unlocked emits `abilityLocked { id }` — once per press EDGE, in any state (also while dead,
   * swimming, hurt, mid-swing: this runs from `update` and from `tickClocks`, at most once per step). A refusal of an
   * UNLOCKED power (cooldown, charges, the gap between casts, its state) emits nothing.
   */
  private lockedPresses(ctx: SimContext): void {
    if (this.lockedTime === ctx.time) return;
    this.lockedTime = ctx.time;
    const pr = ctx.input.pressed as Record<string, boolean>;
    for (let i = 0; i < LOCKED_KEYS.length; i++) {
      const [key, id] = LOCKED_KEYS[i];
      if (pr[key] && !this.ab.unlocked(id)) ctx.events.emit('abilityLocked', { id });
    }
  }
  private lockedTime = NaN;
  /** Advance the ability clocks to the sim time of `ctx` (at most once per step). */
  /** Moving while invisible from Phase drains stillLeft at 2x when moving horizontally (> 0.5 m/s) under own input
   *  (sneaking included; standing, turning/looking, falling straight down, or being pushed without input stays 1x). */
  private advanceClocks(ctx: SimContext, motor?: MotorView): void {
    const dt = Number.isNaN(this.abilityTime) ? ctx.dt : Math.max(0, ctx.time - this.abilityTime);
    this.abilityTime = ctx.time;
    const movingByInput = !!motor && motor.mode !== 'hurt' && motor.mode !== 'dead'
      && Math.hypot(ctx.input.move.x, ctx.input.move.y) > 0.1
      && Math.hypot(motor.vel.x, motor.vel.z) > 0.5;
    if (dt > 0) this.ab.tick(dt, movingByInput ? 2 : 1);
  }

  /**
   * Who an ability shot from `origin` goes to: the live lock in sight, else the STICKY auto pick (shared pickThrowTarget
   * with the previous pick as the sticky candidate). ONE picker for the mark and the press (A4 ruling): whichever reads
   * it in a step gets the same target (a second read in the same step keeps the first's pick).
   */
  private fireTargetAt(ctx: SimContext, self: PlayerActor, origin: Vec3, view: SimContext['input']): Actor | null {
    const lt = this.lockLive(ctx);
    if (lt && !bodyless(lt) && ctx.physics.lineOfSight(origin, chestOf(lt), isStairGuard)) return lt;
    void origin;
    void view;
    return DEPTH.throwAuto ? this.resolveAim(ctx, self, this.motorNow!, 'fire', true) : null; // (T1.5: Fire's OWN resolved target)
  }

  /** The bolt's unit direction: led at ABILITY.fire.boltSpeed onto `target`, else straight along the aim. */
  private boltDir(ctx: SimContext, origin: Vec3, view: SimContext['input'], target: Actor | null): Vec3 {
    if (!target || !target.alive()) return throwAim(ctx, origin, view, null, null);
    const goal = leadPoint(origin, target, ABILITY.fire.boltSpeed);
    const dx = goal.x - origin.x;
    const dy = goal.y - origin.y;
    const dz = goal.z - origin.z;
    const l = Math.hypot(dx, dy, dz) || 1;
    return { x: dx / l, y: dy / l, z: dz / l };
  }

  /** FIRE: the cast's release — a fireball from the chest, at the press's target (led at the bolt's speed), bursting on
   *  contact; a release while phased ends the invisibility and bursts from the shadows. */
  private handleCast(ctx: SimContext, self: PlayerActor, motor: MotorView): void {
    const c = this.casting;
    if (!c) return;
    c.t += ctx.dt * this.attackRate(); // (Berserk: the start-up and the hold run ×2 — level 2 at 0.5 s, level 3 at 0.875 s)
    const F = ABILITY.fire;
    // A9 HOLD TO CHARGE: while R stays down the level climbs (levelTimes) up to the charges owned; the press step itself
    // counts as held (a tap releases on the step after it, or on the press step when no hold is reported)
    if (c.holding) {
      const down = !!(ctx.input.down as Record<string, boolean>).ability2;
      if (down) c.held = c.t;
      else c.holding = false;
      c.level = this.fireLevel(c.held);
    }
    if (c.holding || c.t < F.startup - EPS) return;
    this.casting = null;
    const lt = this.lockLive(ctx);
    // Same question as the mark (no line-of-sight gate): if the live lock is out of Fire's reach — even behind cover
    // before the lock drops — refuse the release without spending charges.
    const fireMargin = lt && this.lockReachId === lt.id && this.lockReachWeapon === 'fire' && this.lockOutOfReachNow ? LOCK_REACH_MARGIN : 0;
    if (lt && this.lockTargetOutOfReach(ctx, 'fire', fireMargin)) {
      this.deny(ctx, 'fire', 'state');
      return;
    }
    const lockInSight = !!lt && !bodyless(lt) && ctx.physics.lineOfSight(motor.center(), chestOf(lt), isStairGuard);
    if (this.ab.stillLeft > 0) {
      this.ab.endStill();
      c.shadow = true;
    }
    const level = Math.min(c.level, Math.max(1, Math.floor(this.ab.fireCharges + EPS))) as 1 | 2 | 3;
    const L = F.levels[level - 1];
    this.ab.spendFire(L.charges);
    // a TAP keeps the press's target and aim (A2 / A4: the marked enemy at the press is the one hit); a CHARGED release
    // aims where the mark is at the release (the hold may have turned the camera); and — one rule with the shuriken — a
    // LOCK that changed during the cast owns the release (the new lock, in sight)
    if (lockInSight && lt !== c.target) c.target = lt;
    else if (c.held >= F.levelTimes[0] - EPS) {
      const o = motor.center();
      c.target = this.fireTargetAt(ctx, self, o, ctx.input);
      c.dir = this.boltDir(ctx, o, ctx.input, c.target);
    }
    const chest = motor.center();
    const t0 = c.target;
    const edgeBlocked = !!t0 && hitCrossesEdge(ctx, t0, self.id);
    const seen = !edgeBlocked && !!t0 && t0.alive() && ctx.actors.includes(t0) && !bodyless(t0) && ctx.physics.lineOfSight(chest, chestOf(t0), isStairGuard);
    let dir = seen ? this.boltDir(ctx, chest, ctx.input, t0) : edgeBlocked ? this.boltDir(ctx, chest, ctx.input, null) : c.dir;
    // T1.5 rule 3: the pressed target is met by the re-led vector or the committed one, else counted (never the lock's)
    // (T1.5.1: a pressed target lost at the release — vanished, dead, or out of sight — keeps the press's line, counted)
    if (t0 && !edgeBlocked && t0 !== this.lockLive(ctx) && DEPTH.throwAuto) dir = this.releaseDir(ctx, self, motor, 'fire', t0, seen ? dir : null, c.dir);
    const spec = {
      ownerId: self.id,
      faction: self.faction,
      pos: chest,
      vel: { x: dir.x * F.boltSpeed, y: dir.y * F.boltSpeed, z: dir.z * F.boltSpeed },
      damage: F.damage,
      hitKind: 'fire' as HitKind,
      kind: 'fireBolt' as const,
      radius: F.boltRadius,
      gravity: 0,
      life: F.range / F.boltSpeed,
      // A9: the bolt carries its level (ProjectileView.level; projectileImpact level / radius / reach)
      level,
      burstRadius: L.burstRadius,
    };
    const shadow = !!c.shadow;
    const thrownFrom = { ...chest };
    const bolt: Shuriken = new Shuriken(ctx.nextId(), spec as never, (cx, at, contact) => this.fireBurst(cx, self, at, shadow, contact, bolt.passedIds(), level, bolt.id, thrownFrom));
    ctx.spawnProjectile(bolt);
    this.deps.track?.(bolt); // in the kit's projectile registry like every other projectile (cuts, clean-up)
    ctx.events.emit('throw', { ownerId: self.id, projectileId: bolt.id, pos: { ...chest }, vel: { ...spec.vel }, kind: 'fireBolt' });
    ctx.events.emit('abilityUsed', { ownerId: self.id, id: 'fire', pos: { ...chest }, dir, level } as never);
  }

  /** A9: the cast level for `held` seconds of holding R — 2 at levelTimes[0], 3 at levelTimes[1] — capped by charges. */
  private fireLevel(held: number): 1 | 2 | 3 {
    const T = ABILITY.fire.levelTimes;
    const byTime = held >= T[1] - EPS ? 3 : held >= T[0] - EPS ? 2 : 1;
    return Math.max(1, Math.min(byTime, Math.floor(this.ab.fireCharges + EPS))) as 1 | 2 | 3;
  }

  // ------------------------------------------------------------------------------------------ A10 the reward
  /** The game passes the best streak saved with a run (a resume): the HUD's best is never below it. */
  setStreakBest(n: number): void {
    this.streak.best = Math.max(this.streak.best, Math.floor(n));
  }

  /**
   * The world was taken back to the last save (a death or a reload; user rule): the enemies with these spawn ids live
   * again, so each one's next kill pays again — heal, ink spill, streak step, `playerKill`. Called by the game at the
   * rewind, with exactly the ids that came back. Everything kept about the life that ended goes with it: whether each was
   * aware when assassinated, the opening made on it, its knockdown's spent bonus and the `Finish` prompt on it. And every
   * hit still waiting to be counted, WHOEVER it was on: it would use up the new life's kill of one who came back, and
   * start the new life with a streak of 1 for one who did not.
   * WHEN: after the old actors are retired and before any replacement can take a hit.
   * ONLY at a death or a reload. Never on a reinforcement spawn, and never on a battle reset (the player left its ground,
   * its fallen stand again): that is not a rewind, and its edge would be a heal farm. Within one life of the world each
   * member pays once, however often its battle resets.
   */
  forgetKills(ids: Iterable<number>): void {
    const back = new Set(ids);
    for (const id of back) {
      this.killed.delete(id);
      this.assassinAware.delete(id);
      this.openedBy.delete(id);
      this.downedBonused.delete(id);
    }
    if (this.finishTarget && back.has(this.finishTarget.id)) this.finishTarget = null;
    if (this.approachPending && back.has(this.approachPending.target.id)) this.approachPending = null;
    if (this.backstabTarget && back.has(this.backstabTarget.id)) this.backstabTarget = null;
    this.hitQueue.length = 0; // (of everyone: also of one who stays dead or was a reinforcement; the new life starts as after a reload)
  }

  /** A10: may the current action's RECOVERY be cancelled into a finisher (a ground swipe-family move that hit an enemy,
   *  past its start-up and active frames)? */
  private recoveryCancelsToFinisher(): boolean {
    const a = this.action;
    if (!REWARD.finisher.cancelsRecovery || a?.kind !== 'swipe' || a.air) return false;
    return (a.connected || !!a.hitEnemy) && a.t >= a.spec.startup + a.spec.active - EPS;
  }

  /** A10: another living body stands on the line from `o` to `c` (the lunge's clear line). */
  private bodyBetween(ctx: SimContext, self: Actor, target: Actor, o: Vec3, c: Vec3): boolean {
    const lx = c.x - o.x;
    const lz = c.z - o.z;
    const l2 = lx * lx + lz * lz;
    if (l2 < 1e-9) return false;
    for (const b of ctx.actors) {
      if (b === self || b === target || !b.alive() || cheapBodyless(b)) continue;
      const bb = b.bounds();
      const bx = (bb.min.x + bb.max.x) / 2;
      const bz = (bb.min.z + bb.max.z) / 2;
      const t = ((bx - o.x) * lx + (bz - o.z) * lz) / l2;
      if (t <= 0 || t >= 1) continue;
      const px = o.x + lx * t - bx;
      const pz = o.z + lz * t - bz;
      const rad = Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z) / 2 + BODY_SIZE.player.radius;
      if (px * px + pz * pz < rad * rad) return true;
    }
    return false;
  }

  /** A10 OPENERS: is `a`'s current finishable state one HIS opener opened (its record live: inside the opener's window,
   *  and the target still finishable once the hit's own tick has passed)? Prunes a dead record. */
  private openerLive(a: Actor): boolean {
    const r = this.openedBy.get(a.id);
    if (!r) return false;
    if (this.clock > r.until + EPS || (this.clock > r.at + 1.5 * FIXED_DT && !finishable(a))) {
      this.openedBy.delete(a.id);
      return false;
    }
    return true;
  }

  /** The finishable enemy in front: within REWARD.finisher.range, inside the soft cone around the camera (or the live
   *  lock), in sight — the nearest. */
  private findFinishable(ctx: SimContext, self: PlayerActor, motor: MotorView): Actor | null {
    const o = motor.center();
    const tier3 = TIER3_PERK.on && this.streak.tier >= 3;
    const lt = this.lockLive(ctx);
    let best: Actor | null = null;
    let bestD: number = (REWARD.finisher as { lungeRange?: number }).lungeRange ?? REWARD.finisher.range;
    for (const a of ctx.actors) {
      if (a === self || beyond(o, a, bestD) || !a.alive() || a.faction === self.faction || cheapBodyless(a) || untargetableNow(a) || standsBy(ctx.physics, a) || hitCrossesEdge(ctx, a, self.id)) continue;
      const c = chestOf(a);
      const dist = Math.hypot(c.x - o.x, c.z - o.z); // (horizontal: a LAUNCHED target is executed out of the air …)
      if (dist > bestD + EPS) continue;
      if (a.pos.y - motor.pos.y > LAUNCHED_FINISH_RISE + EPS || motor.pos.y - a.pos.y > FINISH_BELOW + EPS) continue; // (… while its feet are ≤ 2.2 m above / ≤ 1 m below his)
      if (a !== lt) {
        const off = Math.abs(Math.atan2(Math.sin(yawToward(o, c) - ctx.input.cameraYaw), Math.cos(yawToward(o, c) - ctx.input.cameraYaw)));
        if (off > COMBAT.softHalfAngle + EPS) continue;
      }
      if (!this.openerLive(a) || !finishable(a, tier3) || !ctx.physics.lineOfSight(o, c) || this.bodyBetween(ctx, self, a, o, c)) continue;
      best = a;
      bestD = dist;
    }
    return best;
  }

  /**
   * A10 THE FINISHER: the execution — rooted, facing the target, REWARD.finisher.duration; it kills outright (a hit of
   * kind 'finisher', piercing, for the target's whole health). PROTECTED for REWARD.finisher.protect — only when the
   * last protected window of ANY kind (a dodge's, a Phase step's, a finisher's) ended at least ABILITY.phase.iframeGap
   * ago AND the last protected finisher began at least protectGap ago; otherwise it still kills, exposed. After its
   * protection the dodge waits out the same gap (one rule for all three).
   */
  private startFinisher(ctx: SimContext, self: PlayerActor, motor: MotorView, target: Actor): boolean {
    // THE LUNGE (lead's ruling): beyond REWARD.finisher.range the player closes to it in at most lungeTime — a straight
    // glide along the ground through the motor's collision; a path that is blocked, crosses a drop deeper than 1 m,
    // hostile fire or deep water / a kill volume refuses the finisher (the press is an ordinary attack)
    const F0 = REWARD.finisher as typeof REWARD.finisher & { lungeRange?: number; lungeTime?: number };
    const dx = target.pos.x - motor.pos.x;
    const dz = target.pos.z - motor.pos.z;
    const d = Math.hypot(dx, dz);
    let lunge: { f: Vec3; v: number; T: number } | null = null;
    if (d > F0.range + EPS) {
      const f = { x: dx / d, y: 0, z: dz / d };
      const L = d - F0.range;
      if (!this.lungePathClear(ctx, self, motor, f, L)) return false;
      const T = F0.lungeTime ?? 0.12;
      lunge = { f, v: L / T, T };
    }
    this.action = null;
    this.buffer = 0;
    this.chargeArmed = false;
    this.finishTarget = null;
    this.lastAttackAt = this.clock;
    const F = REWARD.finisher;
    const gapOk = !motor.dodgeInvulnerable && this.clock >= this.lastProtectedAt + ABILITY.phase.iframeGap + FIXED_DT - EPS && this.clock >= this.lastFinisherAt + F.protectGap - EPS;
    const yaw = yawToward(motor.pos, target.pos);
    // RECEIVERS VALIDATE (the lead, 19:50): a 'finisher' hit is lethal only if the target is finishable on this tick
    // by its own rule, or the hit carries the tier-3 marker and the target is wounded; otherwise it is an ORDINARY
    // LIGHT HIT with the hit's own damage — so the hit states a light's damage, poise and push, never a lethal number
    const L = COMBAT.swipes[0];
    const tier3Only = !finishable(target, false);
    const hit = { ...makeHit(self, target, { kind: 'finisher' as HitKind, damage: L.damage, poiseDamage: L.poise, knockback: L.knockback, heavy: false, lift: 0 }), ...(tier3Only ? { finisherTier3: true } : {}) } as HitInfo;
    const res = deliverHit(ctx, target, hit);
    if (res.executed) {
      // the receiver's ANSWER is an EXECUTION (HitResultEx.executed — never inferred from "the target died"): the
      // execution, its protection and the `finisher` event; the heal, the ×finisherMul spill and the streak follow
      // from the hit event (kind 'finisher'; a finisher the receiver did not execute is emitted as 'swipe' — an
      // ordinary kill if its damage happened to kill)
      if (gapOk) {
        this.lastFinisherAt = this.clock;
        this.stepIframesUntil = this.clock + F.protect;
        this.lastProtectedAt = this.clock;
        this.dodgeBlockUntil = this.stepIframesUntil + ABILITY.phase.iframeGap;
      }
      ctx.events.emit('finisher' as never, { attackerId: self.id, targetId: target.id, pos: boxCenter(target.bounds()) } as never);
      this.action = { kind: 'assassinate', t: 0, first: true, yaw, snapTo: null, lead: 0, finisher: true, ...(lunge ? { lunge } : {}) };
    } else {
      // not executed (the window closed this tick, or a receiver that does not take finishers): an ordinary light's
      // recovery, no protection, no event, no finisher reward
      this.action = { kind: 'assassinate', t: 0, first: true, yaw, snapTo: null, lead: 0, finisher: true, dur: L.recovery };
    }
    return true;
  }

  /** The finisher's LUNGE path (`dist` m along `f` from the feet): the body fits every 0.15 m (solids), the ground never
   *  drops more than 1 m below the feet nor rises past a step, no deep water / kill volume, no fire that burns him. */
  private lungePathClear(ctx: SimContext, self: PlayerActor, motor: MotorView, f: Vec3, dist: number): boolean {
    if (this.hazardFree(ctx, motor, f, dist) < dist - 1e-6) return false;
    const r = BODY_SIZE.player.radius;
    const h = BODY_SIZE.player.height;
    const fire = fireField(ctx.physics as Parameters<typeof fireField>[0]);
    const n = Math.max(1, Math.ceil(dist / 0.15));
    for (let k = 1; k <= n; k++) {
      const s = (dist * k) / n;
      const x = motor.pos.x + f.x * s;
      const z = motor.pos.z + f.z * s;
      const g = ctx.physics.groundHeight(x, z, motor.pos.y + 0.5).y;
      if (motor.pos.y - g > 1 + EPS || g - motor.pos.y > MOVE.stepHeight + EPS) return false;
      if (!ctx.physics.isFree({ min: { x: x - r, y: Math.max(g, motor.pos.y) + 0.05, z: z - r }, max: { x: x + r, y: Math.max(g, motor.pos.y) + h, z: z + r } })) return false;
      if (fire.burns(ctx, { x, y: g, z }, self.faction)) return false;
    }
    return true;
  }

  /** A10, once per combat look (update / tickClocks): damage taken ends the streak; then the player's hits since the
   *  last look — kills (streak, playerKill, ink spill, a finisher's heal) and sword hits on a bleeding boss. */
  private rewards(ctx: SimContext, self: PlayerActor): void {
    const hp = self.hp();
    const dead = !self.alive() || hp <= 0;
    if (!Number.isNaN(this.lastHp) && hp < this.lastHp - EPS) this.endStreak(ctx, dead ? 'death' : 'hit');
    else if (dead) this.endStreak(ctx, 'death');
    while (this.hitQueue.length) {
      const h = this.hitQueue.shift()!;
      const target = ctx.actors.find((a) => a.id === h.targetId) ?? null;
      // THE BLEEDING BOSS: a sword hit inside a break the player caused takes a bead (the boss decides) → 1 pip
      // (never at full health: the bead stays on the boss for later)
      if (!dead && target && SWORD_KINDS.has(h.kind) && self.hp() < self.maxHp() - EPS) {
        const take = (target as { takeInkBead?: () => boolean }).takeInkBead;
        if (typeof take === 'function' && take.call(target)) this.heal(ctx, self, REWARD.boss.heal, 'boss');
      }
      if (h.killed && !this.killed.has(h.targetId)) {
        this.killed.add(h.targetId);
        this.onKill(ctx, self, h, target);
      }
    }
    this.lastHp = self.hp();
  }

  private onKill(ctx: SimContext, self: PlayerActor, h: { targetId: number; kind: string; pos: Vec3 }, target: Actor | null): void {
    const how: KillHow = h.kind === 'finisher' ? 'finisher' : h.kind === 'assassination' ? 'assassination' : h.kind === 'shuriken' ? 'thrown' : h.kind === 'fire' ? 'fire' : 'hit';
    const fodder = isFodderKill(ctx, target, h.targetId);
    const before = this.streak.tier;
    const advanced = this.streak.add(fodder);
    const tier = this.streak.tier;
    // Score counts every kill — fodder included — as a whole kill (contract EnemySpawn.fodder).
    ctx.events.emit('playerKill' as never, { targetId: h.targetId, weight: REWARD.streak.weight[before], tier, streak: this.streak.count, how } as never);
    if (advanced) ctx.events.emit('streak' as never, { count: this.streak.count, tier } as never);
    // (an ORDINARY kill speeds Berserk only from streak tier REWARD.spill.berserkFromTier; a finisher always does)
    // (the Phase invisibility's spill is paid only by a kill that took an OPENING — a finisher or an assassination;
    // an ordinary kill adds REWARD.spill.phaseOrdinary, nothing; a fodder kill pays FODDER_KILL_SHARE = 0.25 of spill)
    const opening = how === 'finisher' || how === 'assassination';
    const S = REWARD.spill as typeof REWARD.spill & { phaseOrdinary?: number };
    const share = fodder ? FODDER_KILL_SHARE : 1;
    const g = inkSpill(this.ab, share * (how === 'finisher' ? S.finisherMul : 1) * REWARD.streak.spillMul[before], how === 'finisher' || before >= S.berserkFromTier, opening ? S.phase : (S.phaseOrdinary ?? S.phase));
    ctx.events.emit('inkSpill' as never, { pos: h.pos, tier: before, fire: g.fire, phase: g.phase, berserk: g.berserk } as never);
    if (how === 'finisher') this.heal(ctx, self, REWARD.streak.finisherHeal[before], 'finisher');
    // STEALTH KILLS HEAL (user: "healing over time should be very slow, as to encourage killing stealthily for
    // health"): an assassination that KILLS — an unaware victim by REWARD.stealth.heal, an aware one (only out of the
    // invisibility) by the finisher's row; the tier before this kill; an ordinary kill's spill (above)
    if (how === 'assassination' && STEALTH_HEAL.on) {
      const aware = this.assassinAware.get(h.targetId) ?? false;
      this.heal(ctx, self, (aware ? REWARD.streak.finisherHeal : REWARD.stealth.heal)[before], 'assassination');
    }
  }

  /** (bench) pips each heal source ASKED for and actually GOT (the difference would have overhealed). */
  readonly healStats = { finisher: { asked: 0, got: 0 }, boss: { asked: 0, got: 0 }, assassination: { asked: 0, got: 0 } };
  private heal(ctx: SimContext, self: PlayerActor, pips: number, source: 'finisher' | 'boss' | 'assassination'): void {
    const got = self.heal?.(pips) ?? 0;
    this.healStats[source].asked += pips;
    this.healStats[source].got += got;
    if (got > 0) ctx.events.emit('heal' as never, { amount: got, source } as never);
  }

  private endStreak(ctx: SimContext, reason: 'hit' | 'death'): void {
    if (this.streak.count <= 0) {
      this.streak.reset(); // clear partial fodder quarters without emitting a spurious streakEnd
      return;
    }
    ctx.events.emit('streakEnd' as never, { count: this.streak.count, reason } as never);
    this.streak.reset();
    ctx.events.emit('streak' as never, { count: 0, tier: 0 } as never);
  }

  /** A9: HudView.fireCharge — the level the release would cast, progress toward the NEXT level (1 at the top level
   *  the charges allow), and whether R is held. */
  fireChargeView(): { level: 1 | 2 | 3; progress: number; holding: boolean } {
    const c = this.casting;
    if (!c) return { level: 1, progress: 0, holding: false };
    const T = ABILITY.fire.levelTimes;
    const max = Math.max(1, Math.min(3, Math.floor(this.ab.fireCharges + EPS)));
    const level = c.level;
    const from = level === 1 ? 0 : T[level - 2];
    const to = level === 3 ? Infinity : T[level - 1];
    const progress = level >= max ? 1 : clamp((c.held - from) / (to - from), 0, 1);
    return { level, progress, holding: c.holding };
  }

  /** Would a fresh directional Phase press commit at once `steps` fixed steps from now, if nothing else is pressed? (The
   *  Player's forecast for CharacterView.crossingReady; the motor's own rules — air steps, geometry — are its to judge.) */
  phasePressIn(steps: number): boolean {
    return this.action === null && !this.casting && !this.throwing && this.ab.stepReady() && this.clock + (steps + 1) * FIXED_DT >= this.lastStepAt + ABILITY.phase.stepLockout - EPS;
  }

  /** A9: may a Phase step be sent now (the motor's stepLockout since the last committed step)? */
  private stepLockoutOver(): boolean {
    return this.clock >= this.lastStepAt + ABILITY.phase.stepLockout - EPS;
  }

  /** A9 BERSERK (user: "Berserk should also up your rate of attack by double" · "Also throws and Fire"): the rate EVERY
   *  timed part of an attack runs at this step — melee swings, the throw's wind-up and recovery, Fire's start-up, hold
   *  and cooldown between casts (ABILITY.berserk.attackRate while active). The input buffer, the ammo / charge refills,
   *  dodges and movement are not attacks: real time. Applied per step, so an attack that crosses Berserk's start or end
   *  changes pace there. */
  attackRate(): number {
    return this.ab.berserkLeft > 0 ? ABILITY.berserk.attackRate : 1;
  }

  /**
   * The fireball's burst: every hostile within burstRadius, in sight of the burst point, takes the fire hit (`thrown`)
   * and is pushed away; never the player; no burning ground. On a BODY contact the contacted body takes its hit first:
   * evaded → the bolt flies on ('evaded'); REFUSED (a receiver that rejects thrown hits) → the bolt is cut — one
   * `deflect`, no burst ('refused'); applied → the burst hits the others.
   */
  private fireBurst(ctx: SimContext, self: PlayerActor, at: Vec3, shadow: boolean, contact?: Actor, passed: ReadonlySet<number> = new Set(), level: 1 | 2 | 3 = 1, sourceId?: number, thrownFrom?: Vec3): 'ok' | 'evaded' | 'refused' {
    const F = { ...ABILITY.fire, ...ABILITY.fire.levels[level - 1] };
    const mul = shadow ? ABILITY.phase.strikeDamageMul : 1;
    // the bolt's DIRECT target takes `damage` / `poise`; everyone else in the burst the SPLASH values (`splash: true`)
    const hitOf = (t: Actor, direct: boolean): HitInfo =>
      ({
        ...makeHit(self, t, { kind: 'fire', damage: (direct ? F.damage : F.splashDamage) * mul, poiseDamage: direct ? F.poise : F.splashPoise, knockback: F.knockback, from: at, lift: F.lift, heavy: shadow && ABILITY.phase.strikeHeavy }),
        thrown: true,
        level, // A9: the cast's level on the direct hit AND the splash (receivers weigh a cast break with castBreakOf)
        ...(sourceId !== undefined ? { sourceId } : {}), // the bolt (its `throw` event's projectileId), on the direct hit AND every splash
        ...(thrownFrom ? { thrownFrom: { ...thrownFrom } } : {}), // where the bolt was let go (his chest then), as a shuriken's hit says it
        ...(direct ? {} : { splash: true }),
      }) as HitInfo;
    // (ordinary hit delivery: deliverHit is the sole `deflect` emitter, and Fire never takes the sword's downed bonus)
    if (contact) {
      const res = deliverHit(ctx, contact, hitOf(contact, true));
      if ((res as { evaded?: boolean }).evaded) return 'evaded';
      if (!res.applied) return 'refused';
    }
    for (const t of targetsInSphere(ctx, at, F.burstRadius, hostileTo(self.faction))) {
      // a body the bolt has PASSED (it dodged / evaded the bolt) takes nothing from its later splash
      if (t === contact || passed.has(t.id) || bodyless(t) || !clearPath(ctx, at, t.bounds())) continue;
      deliverHit(ctx, t, hitOf(t, false));
    }
    return 'ok';
  }

  /** The abilities' effects on this step's directive. */
  private abilityDirective(d: MotorDirective, motor: MotorView): MotorDirective {
    const out: MotorDirective = { ...d };
    if (this.ab.berserkLeft > 0) out.berserk = true;
    if (this.ab.stillLeft > 0) out.phased = true;
    if (this.ab.vanishLeft > 0) out.vanish = true;
    if (this.clock < this.stepIframesUntil - EPS) out.invulnerable = true;
    // A2: no dodge from the step's press until iframeGap after its i-frames (a press is kept and fires as it ends)
    if (this.clock < this.dodgeBlockUntil - EPS) {
      if (out.allowDodge !== false && this.ctxDodgePressed) this.dodgeQueued = true;
      out.allowDodge = false;
    }
    if (this.phaseDir) {
      out.phaseStep = this.phaseDir;
      out.allowDodge = false; // (one movement verb per step)
      this.phaseDir = null;
    }
    // the cast: an upper-body overlay (like the throw: it never slows a run)
    if (this.casting && !d.anim) {
      // A9: while R is held the cast shows the charge across the hold (CharacterView.charge 0–1 up to level 3's time)
      const c = this.casting;
      const charge = c.holding ? clamp(c.held / ABILITY.fire.levelTimes[1], 0, 1) : undefined;
      out.anim = { anim: 'cast' as AnimState, time: c.t, progress: c.holding ? charge! : clamp(c.t / ABILITY.fire.startup, 0, 1), aim: c.dir, ...(charge !== undefined ? { charge } : {}) };
      // holding: upper body only — the run is capped at holdSpeedMul × run speed, no sprint
      if (c.holding) out.maxSpeed = Math.min(out.maxSpeed ?? Infinity, ABILITY.fire.holdSpeedMul * MOVE.runSpeed);
    }
    void motor;
    return out;
  }
  /** This step's raw dodge press (abilityDirective has no ctx). */
  private ctxDodgePressed = false;

  /** Targets that took this knockdown's downed bonus (cleared once they are no longer down). */
  private downedBonused = new Set<number>();
  /**
   * THE OPENERS' downed bonus: the first sword / drop hit on a KNOCKED-DOWN enemy deals × DEPTH.downedBonus, once per
   * knockdown (an assassination never: it kills anyway).
   */
  private strikeHit(ctx: SimContext, t: Actor, hit: HitInfo) {
    if (DEPTH.downedBonus !== 1 && t.view().anim === KNOCKDOWN_ANIM && !this.downedBonused.has(t.id)) {
      hit.damage *= DEPTH.downedBonus;
      this.downedBonused.add(t.id);
    }
    return deliverHit(ctx, t, hit);
  }

  /**
   * Every sword / drop hit goes through here: the attack that ended a still Phase strikes from the shadows
   * (× ABILITY.phase.strikeDamageMul, heavy: it staggers light enemies) — ONCE, on its first strike (all its targets
   * that step); then the downed bonus.
   */
  private deliver(ctx: SimContext, t: Actor, hit: HitInfo) {
    const sh = this.shadow;
    if (sh?.action && this.action === sh.action && (sh.at === undefined || sh.at === this.clock)) {
      sh.at = this.clock;
      hit.damage *= ABILITY.phase.strikeDamageMul;
      if (ABILITY.phase.strikeHeavy) hit.heavy = true;
    }
    return this.strikeHit(ctx, t, hit);
  }

  /** The dodge / jump lock of a whiff or a missed drop is running. */
  private locked(): boolean {
    return this.clock < this.lockUntil - EPS;
  }

  /**
   * A swipe's anim override: monotonic progress; `plantAt` = the progress at which its forward step is complete (feet
   * planted; ground swipes with DEPTH.footPlant); `attackPhase` = start-up / active / recovery as it really runs (timed,
   * mashed, whiffed, riposte) — the proposed CharacterView.attackPhase, carried on the override under that name.
   */
  private swipeAnim(a: SwipeAction): AnimOverride {
    const anim: AnimOverride & { attackPhase: AttackPhase } = {
      anim: a.move === 'sprint' ? SPRINT_ANIM : a.move === 'slide' ? SLIDE_ANIM : a.move === 'heavy' ? HEAVY_ANIM : a.move === 'launcher' ? LAUNCHER_ANIM : a.move === 'thrust' ? 'lunge' : a.move === 'back' ? 'backSlash' : a.move === 'wide' ? 'wideSlash' : ((a.air ? 'airSwipe' : 'swipe') as AnimState),
      time: a.t,
      progress: swipeProgress(a),
      comboIndex: a.index,
      attackPhase: swipePhase(a),
    };
    if (a.move === 'slide') anim.plantAt = clamp((COMBAT.slideAttack.carry * (a.spec.startup + a.spec.active)) / a.baseTotal, 0, 1);
    else if (DEPTH.footPlant && !a.air) anim.plantAt = a.stepDist > 0 ? clamp(a.stepT / a.baseTotal, 0, 1) : 0; // 0: planted from frame 0
    return anim;
  }

  // ------------------------------------------------------------------------------------------ directive
  private directive(motor: MotorView, pogo: boolean): MotorDirective {
    const lt = this.lock.target;
    // LOCK-ON NO LONGER STRAFES (plan §11.8): the body faces the lock target only while an attack / charge / throw
    // runs and for lockFaceHold after it; otherwise no faceYaw — it faces where it runs, at full speed
    const fighting = this.action?.kind === 'swipe' || this.action?.kind === 'windup' || this.action?.kind === 'spin' || !!this.throwing;
    if (fighting) this.faceUntil = this.clock + COMBAT.lockFaceHold;
    const face = !!lt && (fighting || this.clock <= this.faceUntil + EPS);
    const lock: Partial<MotorDirective> = lt ? (face ? { faceYaw: yawToward(motor.pos, this.lockAimPos(lt)), targetId: lt.id } : { targetId: lt.id }) : { targetId: null };
    const a = this.action;
    if (!a) {
      const d: MotorDirective = { ...FREE, ...lock };
      if (this.throwing) d.anim = this.throwOverride();
      return d;
    }
    // user: "Remove the height gain from the spin and the air swipe, keep the float": in the air their low gravity holds
    // only while he falls
    const floats = motor.grounded || motor.vel.y <= 0;
    switch (a.kind) {
      case 'swipe': {
        const s = a.spec;
        const active = inActive(a.t, s);
        const recovering = a.t >= s.startup + s.active - EPS;
        const d: MotorDirective = {
          ...FREE,
          ...lock,
          moveScale: a.air ? 1 : COMBAT.swipeMoveScale,
          gravityScale: a.air && active && floats ? COMBAT.airSwipe.gravityScale : 1,
          allowTurn: false,
          // (the absolute whiff lock is applied to every directive in update()); a slide attack is committed through its
          // active frames
          // the sprint attack: no dodge at all (its recovery is planted: recoveryHit after a hit, the full recovery + whiff
          // costs after a miss); the slide attack: after its active frames; a heavy / launcher: only early in its start-up
          // (STROKES.heavy.dodgeCancelUntil), then it is committed
          allowDodge: isStroke(a.move) ? a.t < STROKES.heavy.dodgeCancelUntil - EPS : a.move === 'sprint' ? false : a.move !== 'slide' || recovering,
          // ground: the jump-cancel point; air: double jump in recovery; a special move: no jump-cancel
          // (a launcher that HIT: jump-cancel from its chain point, to follow the launched enemy up)
          allowJump: a.move === 'launcher' && a.connected ? a.t >= jumpCancelFrom(s) - EPS : a.move && !chainsAsLight(a.move) ? false : a.air ? recovering : a.t >= jumpCancelFrom(s) - EPS,
          allowParkour: recovering,
          anim: this.swipeAnim(a),
        };
        if (a.turnFrom === undefined) {
          if (a.first) d.snapYaw = a.yaw;
        } else if (a.t < s.startup - EPS) {
          // AUTO TARGET: a wide turn is played over the start-up (fast first), done on its last step, before the blade is live
          const u = clamp((a.t + FIXED_DT) / Math.max(s.startup - FIXED_DT, FIXED_DT), 0, 1);
          const by = Math.atan2(Math.sin(a.yaw - a.turnFrom), Math.cos(a.yaw - a.turnFrom));
          d.snapYaw = a.turnFrom + by * (1 - (1 - u) * (1 - u));
        } else if (a.t < s.startup + FIXED_DT * 1.5) d.snapYaw = a.yaw;
        if (this.drive) d.setVelXZ = this.drive;
        if (a.move && !isDirectional(a.move)) d.maxSpeed = MOVE.runSpeed; // a special move ends the sprint / slide
        if (active) d.noise = STEALTH.noiseAttack;
        if (pogo) d.setVelY = COMBAT.airSwipe.pogoVy;
        return d;
      }
      case 'windup':
        return {
          ...FREE,
          ...lock,
          // the slow step: one speed in any direction, facing the lock target, else where the camera looks (stepping
          // back or sideways never turns the body)
          faceYaw: lt ? yawToward(motor.pos, this.lockAimPos(lt)) : this.cameraYaw,
          moveScale: 1,
          // the step speed is a rule for the FEET: in the air (a charge held through a jump or a fall) air control is
          // the motor's own, so a falling player can still reach a ledge
          ...(motor.grounded ? { maxSpeed: COMBAT.chargeMoveSpeed } : {}),
          // deliberate climbing / wall runs from the ground stay blocked while charging, but a FALLING player may still
          // make an emergency ledge grab (the mode change then interrupts the charge: interrupt('parkour'))
          allowParkour: motor.mode === 'air' && motor.vel.y < 0,
          anim: { anim: 'chargeWindup', time: a.t, progress: this.chargeNow, charge: this.chargeNow, ...(this.swirlFireLevel(motor) ? { swirlFire: this.swirlFireLevel(motor)! } : {}) },
          ...(this.drive ? { setVelXZ: this.drive } : {}),
        };
      case 'spin': {
        const s = COMBAT.spin;
        const active = a.t < s.active - EPS;
        const canCancel = a.t - s.active >= s.cancelFrom - EPS;
        const d: MotorDirective = {
          ...FREE,
          targetId: lock.targetId,
          moveScale: 0, // committed: the drive is the step (footwork), the recovery planted
          gravityScale: active && floats ? s.gravityScale : 1,
          allowTurn: false,
          allowJump: canCancel,
          allowDodge: canCancel,
          allowParkour: false,
          anim: { anim: 'chargeSpin', time: a.t, progress: clamp(a.t / (s.active + s.recovery), 0, 1), charge: a.charge },
        };
        if (a.first) d.snapYaw = a.yaw;
        if (DEPTH.footPlant) {
          if (this.drive) d.setVelXZ = this.drive;
          if (active) d.noise = STEALTH.noiseAttack;
        } else if (active) {
          if (motor.mode !== 'swim') {
            // the spin's drive; not requested in the water (the spin itself works there as on the ground)
            const f = forwardFromYaw(a.yaw);
            const v = spinFor(a.charge).speed;
            d.setVelXZ = { x: f.x * v, z: f.z * v };
          }
          d.noise = STEALTH.noiseAttack;
        }
        return d;
      }
      case 'plunge': {
        const t = a.target;
        const head = t.bounds().max.y;
        const remain = Math.max(MIN_IMPACT_TIME, (motor.pos.y - head) / COMBAT.assassinPlungeSpeed);
        let vx = a.untracked ? 0 : (t.pos.x - motor.pos.x) / remain;
        let vz = a.untracked ? 0 : (t.pos.z - motor.pos.z) / remain;
        const sp = Math.hypot(vx, vz);
        if (sp > PLUNGE_MAX_XZ) {
          vx *= PLUNGE_MAX_XZ / sp;
          vz *= PLUNGE_MAX_XZ / sp;
        }
        const d: MotorDirective = {
          ...FREE,
          targetId: lock.targetId,
          moveScale: 0,
          allowJump: false,
          allowDodge: false,
          allowParkour: false,
          allowTurn: false,
          setVelXZ: { x: vx, z: vz },
          setVelY: -COMBAT.assassinPlungeSpeed,
          invulnerable: true,
          quiet: true, // assassinations are silent: no run noise stepping off a ledge, no landing noise
          anim: { anim: 'assassinate', time: a.t, progress: STRIKE_PROGRESS * Math.min(1, a.t / a.est) },
        };
        if (a.first) d.snapYaw = a.yaw;
        return d;
      }
      case 'drop':
        return this.dropDirective(motor, a, lock);
      case 'recoil':
        // the bounce: planted, a dodge out of it from its first tick (a recovery, not a stun)
        return {
          ...FREE,
          targetId: lock.targetId,
          moveScale: 0,
          allowTurn: false,
          allowJump: false,
          allowDodge: true,
          allowParkour: false,
          anim: { anim: 'recoil' as AnimState, time: a.t, progress: clamp(a.t / a.dur, 0, 1) },
        };
      case 'assassinate': {
        const d: MotorDirective = {
          ...ROOTED,
          targetId: lock.targetId,
          invulnerable: true,
          quiet: true,
          anim: { anim: 'assassinate', time: a.lead + a.t, progress: STRIKE_PROGRESS + (1 - STRIKE_PROGRESS) * clamp(a.t / COMBAT.assassinTime, 0, 1) },
        };
        if (a.finisher) {
          // A10: protected only inside combat's window (the last 0.15 s, or the whole of an unprotected finisher, exposed)
          d.invulnerable = this.clock < this.stepIframesUntil - EPS;
          d.quiet = false;
          d.anim = { anim: 'finisher' as AnimState, time: a.t, progress: clamp(a.t / REWARD.finisher.duration, 0, 1) };
          if (a.lunge) d.setVelXZ = a.t < a.lunge.T - EPS ? { x: a.lunge.f.x * a.lunge.v, z: a.lunge.f.z * a.lunge.v } : { x: 0, z: 0 };
        }
        if (a.first) {
          d.snapYaw = a.yaw;
          if (a.snapTo) d.snapTo = a.snapTo;
        }
        return d;
      }
    }
  }

  /** The drop's directive: committed (no steering / dodge / jump / parkour), a hang, the dive, the landing. */
  private dropDirective(motor: MotorView, a: DropAction, lock: Partial<MotorDirective>): MotorDirective {
    const committed: MotorDirective = { ...FREE, targetId: lock.targetId ?? null, moveScale: 0, allowTurn: false, allowJump: false, allowDodge: false, allowParkour: false };
    if (a.phase === 'hang') {
      const d: MotorDirective = { ...committed, setVelXZ: { x: 0, z: 0 }, setVelY: 0, gravityScale: 0, anim: { anim: DROP_ANIM, time: a.t, progress: 0 } };
      if (a.first) d.snapYaw = a.yaw; // from a wall / climb / ledge this also lets go
      return d;
    }
    if (a.phase === 'dive') {
      // D3: the landing point is the ring frozen at the commit; a target may only pull it ≤ DIVE_TRACK around it
      const t = a.target && a.target.alive() ? a.target : null;
      let goal: Vec3 = a.to;
      if (t) {
        const dx = t.pos.x - a.to.x;
        const dz = t.pos.z - a.to.z;
        const l = Math.hypot(dx, dz);
        const k = l > DIVE_TRACK ? DIVE_TRACK / l : 1;
        goal = { x: a.to.x + dx * k, y: a.to.y, z: a.to.z + dz * k };
      }
      const floorY = t ? t.bounds().max.y : a.to.y;
      const remain = Math.max(MIN_IMPACT_TIME, (motor.pos.y - floorY) / DROP.diveSpeed);
      let vx = (goal.x - motor.pos.x) / remain;
      let vz = (goal.z - motor.pos.z) / remain;
      const sp = Math.hypot(vx, vz);
      if (sp > DROP.diveSpeed) {
        vx *= DROP.diveSpeed / sp;
        vz *= DROP.diveSpeed / sp;
      }
      const total = Math.max(1e-3, (a.startY - floorY) / DROP.diveSpeed);
      return { ...committed, setVelXZ: { x: vx, z: vz }, setVelY: -DROP.diveSpeed, gravityScale: 0, anim: { anim: DROP_ANIM, time: a.t, progress: clamp(a.phaseT / total, 0, 1) } };
    }
    // landing
    const d: MotorDirective = {
      ...FREE,
      targetId: lock.targetId ?? null,
      moveScale: 0,
      allowTurn: false,
      allowJump: false, // the landing is a recovery; a buffered jump waits for it
      allowDodge: true, // a miss: the absolute lock (landMissLock) is applied in update()
      allowParkour: false,
      anim: { anim: DROP_LAND_ANIM, time: a.phaseT, progress: clamp(a.phaseT / a.land, 0, 1) },
    };
    if (a.first) {
      if (a.offBody) {
        const l = Math.hypot(a.offBody.x, a.offBody.z) || 1;
        d.setVelXZ = { x: (a.offBody.x / l) * 3, z: (a.offBody.z / l) * 3 }; // landed on a body: slide off beside it
      } else d.setVelXZ = { x: 0, z: 0 };
    }
    if (this.dropNoise) {
      d.noise = DROP.noise;
      this.dropNoise = false;
    }
    return d;
  }

  /**
   * Throw anim: progress over COMBAT.throwAnimTime from the press. `aim` is set for the WHOLE throw (CharacterView: the
   * throw direction while anim === 'throw'): the aim captured at the press, then the actual release direction — so the
   * renderer turns the body to the target from the wind-up instead of snapping at the release frame.
   */
  private throwOverride(): AnimOverride {
    const t = this.throwing!;
    return { anim: 'throw', time: t.t, progress: clamp(t.t / COMBAT.throwAnimTime, 0, 1), aim: { ...t.dir } };
  }

  // ------------------------------------------------------------------------------------------ test / debug views
  /** The current action kind (POC debug, tests). */
  phase(): CombatAction['kind'] | 'idle' {
    return this.action?.kind ?? 'idle';
  }
  /** Active hit volume for debug drawing: a swipe wedge or the spin sphere, else null. */
  activeVolume(motor: MotorView): { wedge: Wedge } | { sphere: { center: Vec3; radius: number; halfHeight: number } } | null {
    const a = this.action;
    if (a?.kind === 'swipe' && inActive(a.t, a.spec)) return { wedge: this.wedgeOf(a, motor) };
    if (a?.kind === 'spin' && a.t < COMBAT.spin.active - EPS) return { sphere: { center: motor.center(), radius: spinFor(a.charge).radius, halfHeight: COMBAT.spin.halfHeight } };
    return null;
  }
  /** Rhythm / riposte state for the POC debug bar: the combat clock, the open window, the last swipe, riposte time left. */
  rhythmDebug(): { clock: number; window: { opens: number; closes: number } | null; last: { rhythm: SwipeRhythm; whiffed: boolean; air: boolean; index: number; move?: SpecialMove } | null; riposteLeft: number } {
    return {
      clock: this.rclock, // the rhythm clock (real seconds): the window is on it
      window: this.window ? { opens: this.window.opens, closes: this.window.closes } : null,
      last: this.last,
      riposteLeft: this.riposteOpen() ? Math.max(0, DEPTH.riposteWindow - (this.clock - this.perfectAt)) : 0,
    };
  }
  /** Combo index of the running swipe, else the one the next press would start. */
  comboIndex(): number {
    const a = this.action;
    return a?.kind === 'swipe' ? a.index : this.nextIndex();
  }
}

export function createPlayerCombat(deps: PlayerCombatDeps): PlayerCombat {
  return new PlayerCombat(deps);
}
