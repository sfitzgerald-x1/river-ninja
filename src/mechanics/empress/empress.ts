// THE DRAGON EMPRESS (boss 2 of the run; plan §11.4 item 2; numbers in shared EMPRESS / FIRE). Mobility and area denial:
// she runs and DASHES to keep 8–14 m from the player, HOPS onto the court's crimson pillars, and LEVITATES to charge a fire
// cast — a FAN of five bolts, a LINE wall of fire (ground tell first), or a RING that closes on the player — every cast
// leaving burning ground (shared fireField). Two HEAVY samurai of her groupId fight beside her (createHeavy, unchanged);
// every hit on the player goes through the squad's slash spacing.
//
//   dormant ─the player seen in her court / hit / notice→ engaged (bossEngaged, every engagement)
//   engaged loop: move (keep the band; dash 9 m / 0.3 s; hop onto a pillar) → RISE (levitate.height over rise s,
//     telegraph 'fire' of rise + charge) → CHARGE → CAST (one pattern; two back to back in phase 2) → DESCEND → RECOVER
//     (landRecover s on the ground: the punish window) → cooldown castCooldown
//   close in while she stands: TWO-CUT ('slash' tell 0.5 s, two cuts 0.3 s apart) → recover → dash away
//   breaks: 3 shuriken hits in one levitation, a drop-attack hit, or the player's fire burst → she drops, breakStun s,
//     × 1.5 damage. Poise 0 → staggerTime s (× 1.5). Light hits flinch her only on the ground outside casts / strikes.
//   leash: the player > EMPRESS.leash from her post (or dead / respawned) → full reset (fire cleared, healed,
//     bossDisengaged) → walks home → dormant. hp 0 → dead (bossDefeated, fire cleared), corpse.
//   a PHASED player is lost, not gone: still engaged, ONE ring on his last known position, then she hovers low at the
//     court centre until she perceives him again.
import type { Actor, AnimState, Awareness, CharacterView, EnemySpawn, FireZoneView, HitInfo, Level, ProjectileView, SimContext } from '../../core/contract';
import { BOSS_NAMES, FIXED_DT } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { boxContains, clamp, dampAngle, dist3, distXZ, forwardFromYaw, Rng, wrapAngle, yawOf } from '../../core/math';
import { bodyBox, type Body } from '../../core/physics';
import { flightPath, solveShot, type ArrowParams } from './ballistics';
import { hazardAt, Squad, squadFor, Steering, type SquadMember } from '../enemies';
import { clearContact as clearSquadContact, contactAllowed, noteContact } from '../bandit/common';
import { fireReachFrom, type FirePathOptions } from '../shared/firepath';
import { deliverHit, Health, isThrownHit, makeHit, NO_HIT, poiseOf, type HitResultEx, type MechanicsHitInfo } from '../shared/damage';
import { fortOf, isEnemyActor, throwShuriken, type AlertReason, type BossActor, type EnemyDeps } from '../shared/enemy';
import { fireField, type FireField } from '../shared/fire';
import { facingWedge, HitOnce, hostileTo, swipePlaneNormal, targetsInWedge, type Wedge } from '../shared/hitbox';
import { applyGravity, arriveOnCap, isUnstandableTop, offTrunkTop, onCap, placeOnGround, type TopExitMemo } from '../shared/kinematics';
import { dropNumbers, DROP_HIT_KIND } from '../combat/drop';
import { canSee, stealthOf } from '../shared/perception';
import { HUNT_DRAGON, HuntDragon, twoWaysOut, type HuntDragonView } from '../shared/huntDragon';
import { chestOf, yawToward } from '../shared/targeting';
import { ABILITY, AMBUSH, DROP, EMPRESS, FIRE, MOVE, NINJA, REWARD } from '../shared/tuning';

export const R = EMPRESS.radius;
export const H = EMPRESS.height;

// ---------------------------------------------------------------- HER FAIRNESS RULES: STATED LIMITS (#440, after Sol's third read)
// The rules are R1–R3, E7–E14 and SOL #440 (below and at their code). What they do NOT promise, stated:
//  (1) THE OPENING IS HERS ALONE (the lead's ruling, #440 @ efb57bf0). Class 1 of the stop rule reads: no damage from the
//      Empress's OWN sources (her counter, meteor, fan, lane, ring, patches and burns) reaches the player while one of her
//      openings is active — `openingActive(t)` gates exactly those. Her guards are separate enemies: a guard's hit during her
//      opening is NOT a class-1 fault provided (i) it has the guard's own full tell, (ii) it keeps the encounter's contact
//      spacing against her attacks and the other guard (her hit gate), and (iii) nothing of HERS lands inside the opening.
//      Guards are NOT gated on `openingActive` (that would raise her win rate — her guards cause about 30 of 106 deaths
//      over 240 fights — and change the fight the user chose 480 for). Pinned both ways in opening.table.test.
//  (2) A source of hers refused inside an opening is HELD, not dropped: a patch or the meteor's burn that comes due inside it
//      ticks on the first step after it ends, and a lit ring band or lane that still holds his feet then can hurt him then
//      (each was warned at its published shape).
//  (3) The opening starts when the attack has resolved AND her feet are on the floor (measured), so a cast that leaves her
//      airborne longer opens later; it always lasts TUNE.punishWindow (1.4 s) once open.
//  (4) The shared fire field (shared/fire.ts) is still ticked by whichever owner updates first in a step. Her side gives the
//      same damage in either order: her burn admission opens an opening due that step, and his respawn quenches her patches
//      at the respawn itself. Other owners' fire is theirs.
//  (5) PROJECTILES (her fan's bolts; the stop rule's class 2): a projectile's warning is its WIND-UP before the release
//      (the cast cue's full duration: phase 1 rise 0.4 + charge 1.2 s, an air recast 1.2 s; phase 2 rise 0.4 + charge 1.6 s,
//      an air recast 1.6 s, the back-to-back second 0.4 s; each + one step to the staged commit) plus its VISIBLE FLIGHT.
//      A projectile hit is under-warned only if its wind-up was shortened, the bolt was absent from the projectile views on
//      any tick of its flight, or it travelled faster than its published speed (EMPRESS.fan.speed, 18 m/s horizontally;
//      its published gravity adds only its fall). The release cue's
//      duration is the flight time to a target standing still: a player closing on a bolt meets it sooner (fan.test).
/** R3: the player's poses that are NOT an attack (moving, traversing, a dodge, hurt, down, Berserk's flourish): every other
 *  pose of his counts as attacking for her window's counter (by family: a new attack pose counts by default). */
const NOT_ATTACKING: ReadonlySet<string> = new Set(['idle', 'walk', 'run', 'sprint', 'skid', 'jump', 'doubleJump', 'fall', 'land', 'crouch', 'sit', 'standUp', 'sneak', 'slide', 'wallRun', 'wallRunUp', 'wallSlide', 'wallJump', 'wallCling', 'climb', 'ledgeHang', 'mantle', 'shimmy', 'vault', 'waterSkim', 'swim', 'dodge', 'airDash', 'hurt', 'stagger', 'dead', 'knockdown', 'getUp', 'berserk', 'suspicious', 'alerted', 'launched', 'assassinated', 'finished']);
/** SOL #440 (2) — ONE RULE FOR EVERY AREA OF HERS: a body is hurt only when its FEET CENTRE is inside the shape she
 *  PUBLISHED (its warning). The lane and the ring's band hurt a feet centre up to 0.3 m past the flame's own half-width
 *  (a body's reach), so that is what they publish: the drawn warning covers every feet position the lit shape can hurt. */
const FEET_REACH = 0.3;
const LINE_HURT = EMPRESS.line.halfWidth + FEET_REACH;
/** SOL #440 (fourth read; the lead's ruling): the two-cut's PUBLISHED radius stays her blade's reach (range + 0.4 = 2.8 m),
 *  and a feet centre inside it is hurt — exactly the wedge the swipe event publishes (before: body-box overlap reached a feet
 *  centre ≈ 0.35 m past it). Not widened: a wider cut is a harder boss. */
const CUT_REACH = EMPRESS.twoCut.range + 0.4;
/** A body's FEET CENTRE inside the wedge (XZ: within its radius and its arc; the height band is the body box's test). */
function feetInWedge(a: Actor, w: Wedge): boolean {
  const b = a.bounds();
  const x = (b.min.x + b.max.x) / 2, z = (b.min.z + b.max.z) / 2;
  const dx = x - w.center.x, dz = z - w.center.z;
  const d = Math.hypot(dx, dz);
  if (d > w.radius + 1e-9) return false;
  if (d < 1e-9) return true;
  let ang = Math.atan2(dx, dz) - Math.atan2(w.dir.x, w.dir.z);
  ang = Math.atan2(Math.sin(ang), Math.cos(ang));
  return Math.abs(ang) <= w.arc / 2 + 1e-9;
}
const RING_HURT = EMPRESS.ring.thickness / 2 + FEET_REACH;
/** SOL #440 (2): the last tell id issued per owner id, per simulation (keyed by its physics world): a successor with the
 *  same id (a resume's replacement) continues the sequence, so no (ownerId, tellId) is ever settled twice. */
const TELL_IDS = new WeakMap<object, Map<number, number>>();
/** Empress timings / geometry not in the shared table. */
export const EMPRESS_AI = {
  dashSub: 0.2, // m sub-steps of a dash (each checked)
  hopRange: 9, // m: a pillar top within this horizontal distance can be hopped onto
  hopTime: 0.55,
  hopArc: 1.6, // m above the straight line at mid-hop
  pillarStay: 6, // s at most on one pillar before she moves on
  flinch: 0.2,
  flinchImmunity: 0.5, // s after a flinch ends during which light hits do not flinch again
  lineSpacing: 1.3, // m between the discs of a fire line
  ringCentrePatch: 1.8, // m: the burning patch a ring leaves where it closed
  bolt: { gravity: 9, flatTime: 0, life: 2.5, radius: 0.25 },
  pathCell: 1, // m cells of the always-a-path check
  lostHover: 0.8, // m she hovers at the court centre while the player is phased
  guardBlock: 1.4, // m round each guard that the always-a-path grid treats as blocked
  guardBetween: 2.5, // m: a living guard this close to the player → her dash point line counts as "a guard between them"
  fireTail: EMPRESS.fireTail as number, // s after her last fire has landed / lit she keeps the second token (shared: 1.5)
  sprintPushMul: 0.15, // a sprint-attack push barely moves her
  cutCooldown: 2.0,
  meleeDashDelay: 0.1,
  vision: { range: 40, halfAngleDeg: 180, upDeg: 80, downDeg: 80, eyeHeight: 1.6 }, // engaged: she tracks the whole court
  /** Engaged: within this many metres (XZ, and within senseDy in height) she knows where he is without line of sight —
   *  never while he is phased / untargetable or stealth-hidden. */
  senseR: 6,
  senseDy: 3,
  /** Once acquired, the sense LATCHES: she keeps it until she sees him, he is phased / untargetable / hidden, he is
   *  beyond senseKeepR across, or her fight ends (the reviewer: dropping it at 6.01 m mid-walk reversed her route). */
  senseKeepR: 10,
  /** The sensed walk: less than senseProgress m closer in senseStallT s → she goes round the other way (one flip, then
   *  holds that side until she sees him). */
  senseProgress: 0.5,
  senseStallT: 1.5,
  senseSideR: 3.5,
  /** Sensed unseen this long, her ring answers him at his sensed position whenever her cast is ready. */
  senseRingAfter: 1.0,
  /** THE IDLE ANSWER: she has started nothing for `after` s while she sees him within `range` m and no cast, dash or hop
   *  is open to her (cornered, he under her cast minimum) → she goes at him and cuts (her two-cut, its normal tell) */
  stall: { after: 1.5, range: 6, seenGrace: 0.5 },
  wake: { range: 22, halfAngleDeg: 60, upDeg: 40, downDeg: 60, eyeHeight: 1.6 }, // dormant: a sentry's cone
  poiseRegenDelay: 3,
  poiseRegen: 12,
  slashSpacing: 0.25,
  cutHalfHeight: 1.0,
  cutKnockback: 6,
  /** EMPRESS-FAIR R2 (LOW FIRE): her ring band, line and burning ground hurt a body only while its FEET are within this
   *  of the TERRAIN under them (a held jump, apex ≈ 2.2 m, clears it; a tap jump ≈ 0.45 m does not). Her fire walls and the
   *  meteor's impact stay full height. Published as `hurtHeight` on her tells and her patches. (The 1.8 m rule is gone.) */
  hurtHeight: 0.6,
  /** R1: the ring's WINDUP — the last this-many seconds of her charge: its band at the starting radius is published as a
   *  warning (it cannot hurt) and its centre is fixed; it lights and closes at the release. `dangerStart` on its tell. */
  ringWindup: 0.7,
  /** R1c: her burning ground does nothing for this long to a body standing in it (the shared FIRE.graceFirst is 0.35). */
  patchGrace: 0.5,
  /** R3: THE PUNISH WINDOW. From the moment each attack RESOLVES (the ring fully closed; the line lit; the fan's bolts all
   *  landed) she is on the ground, still and reachable for TUNE.punishWindow s: no dash, hop, levitation or walking. Her
   *  two-cut may still answer a player standing within its reach in front of her who is NOT attacking, after cutAfter ×
   *  the window. */
  punish: { cutAfter: 0.5, frontDeg: 70, attackGrace: 0.25 },
  respawnJump: 6,
  leashTime: 1.0, // s: LEASH-ENGAGE (the lead's L3) — he outside her fight area this long, continuously, and her leash lets go
  firePathCell: 0.5, // m cells of the fire-path admission (validated edges, player-wide: firepath.ts)
  landClear: 0.2, // m kept between her body and another's when she lands
  committedWait: 1.0, // s: E12 a body under her COMMITTED landing column is waited on this long, then she re-plans
  cutCommit: 0.6, // fraction of a cut's tell after which it is committed (stops tracking)
  castCommit: 0.25, // s before the release a cast is committed (telegraphCommitted)
} as const;

/**
 * The tunable numbers she reads (defaults = shared EMPRESS). Tests / the fairness bench may override them to measure a
 * tuning proposal (`Object.assign(TUNE, …)` then `resetTune()`); game code never writes it.
 */
export const TUNE = {
  hp: EMPRESS.hp as number,
  damageTakenMul: EMPRESS.damageTakenMul as number,
  breakShurikens: EMPRESS.levitate.breakShurikens as number,
  breakStun: EMPRESS.levitate.breakStun as number,
  landRecover: EMPRESS.levitate.landRecover as number,
  castCooldown: EMPRESS.castCooldown as number,
  openMul: 1.5, // damage × while staggered / a broken cast
  fanPatch: EMPRESS.fan.patchRadius as number,
  /** EMPRESS-FAIR R3: seconds of her punish window after each attack resolves. 1.4 (measured, melee.test, a correct dodge
   *  then a sprint, 20 casts per pattern): 12 m 60 / 60 landed, 14 m 52 / 60 (line 12 / 20), 10 m 59 / 60; at 0 (no window)
   *  3 / 240; at 1.2 the line falls to 14 / 20 at 12 m; 1.6 gave 60 / 59 of 60. Her keep band 8–14 m unchanged. */
  punishWindow: 1.4,
  /** R4 (a): her cast cooldown left when a punish window ends is at most this (bench lever; Infinity = unchanged) */
  afterWindowCd: Infinity as number,
  /** R4 (b): in phase one, the chance a cast is a LINE then a RING back to back (both tells honest: the ring's windup starts
   *  in her cast pose after the line, as the line lights). Bench lever; 0 = off. */
  seqChance: 0 as number,
};
const TUNE0 = { ...TUNE };

/**
 * THE METEOR (the user: "if you stand on a platform in her shrine, she just stays low to the ground and spams the fire
 * dragon attack … she should have a meteor attack that can target the tops of platforms if the player is camping there").
 * Her answer to a player on a raised top inside her walls: the top he stands on is marked (a `groundTell` 'meteor':
 * its footprint, the dragon's dive point) and struck `warn` s later; standing there takes the hit, a knock off the top
 * toward her court's centre, and the top burns. Never on the floor; one mark at a time.
 */
export const METEOR = {
  camp: 2.5, // s on a top (a timer that fills on any top and drains on the floor at the same rate) before her first meteor
  warn: 1.0, // s from the mark to the impact (her cast pose held the same second)
  every: 3.0, // s after an impact before the next while he stays up
  minRise: 0.5, // m above her court's floor: a top
  long: 6, // m: a top longer than this along an axis (a wall top) is marked only along a stretch round him, not whole
  chase: MOVE.sprintSpeed * 1.0 + 0.5, // m each way along a long top: what he covers at a sprint in the warning, plus his body
  blastUp: 2.0, // m above the top the blast reaches
  damage: EMPRESS.fan.damage as number, // pips (her fire bolt's)
  knock: 7, // m/s, the horizontal shove off the top toward her court's centre, plus knockPerM per metre he stands from the top's edge that way
  knockPerM: 4, // (from a plinth's middle, 1.25 m in: 12 m/s; from a 0.5 m wall top: 8 m/s) — he clears the top and lands ≈ 2.5–4 m beyond its edge
  knockMax: 14,
  lift: 0.3, // a RATIO of the knock (makeHit's `lift`: vertical = knock × lift, 2.4–3.6 m/s): a small hop, apex ≤ 0.2 m over the top (gravity 32)
  walls: 2.0, // m: a top counts inside her walls this far outside her courtyard (the band to her walls; her wall tops)
  burn: 3.0, // s the struck footprint burns (exactly the marked box: a pip a second after `burnGrace`)
  burnGrace: 0.5, // s on the burning footprint before its first tick
};
export const resetTune = (): void => void Object.assign(TUNE, TUNE0);

/** THE HUNTING DRAGON (shared/huntDragon.ts), her cast against a player who stands his ground. OFF until the user has seen it. */
export const DRAGON = {
  on: false,
  every: 20, // s between the ends of one and the start of the next, at least
  otherFire: 3, // s since any other fire of hers was in the air or closing
  burntFrac: 1 / 3, // of the floor within `burntR` m of him: more burning ground than this, no dragon
  burntR: 20,
  guardClear: 2, // m round a living guard's body that count as blocked floor for his ways out
  ways: 12, // m of clear floor each of his two ways out must have (measured in dragonDistance.test.ts)
};

export type Pattern = 'fan' | 'line' | 'ring';
type Act = 'dormant' | 'move' | 'dash' | 'hop' | 'rise' | 'charge' | 'cast' | 'dragon' | 'descend' | 'recover' | 'cutTell' | 'cutRecover' | 'stagger' | 'flinch' | 'drop' | 'home' | 'hover' | 'dead';

/** A fire LINE: tell (ground) until `lightAt`, then it lights (1 pip to anyone on it at that instant) and leaves discs. */
export interface LineEffect {
  kind: 'line';
  tellId?: number;
  a: Vec3;
  b: Vec3;
  start: number;
  lightAt: number;
  lit: boolean;
  /** The point it was cast through (P): at ignition it is re-clipped from here against the solids as they are THEN. */
  origin?: Vec3;
}
/** A fire RING closing from EMPRESS.ring.outer to its centre over closeTime. */
export interface RingEffect {
  kind: 'ring';
  /** its groundTell's id (EMPRESS-FAIR: a warning that will not light is cancelled by it) */
  tellId?: number;
  /** R1: published in its windup, not yet lit (it cannot hurt; `start` is when it lights) */
  pending?: boolean;
  /** (a meter) cast at a player she sensed unseen (the sense latch's ring) */
  sensed?: boolean;
  centre: Vec3;
  start: number;
  hitIds: Set<number>;
  done: boolean;
  /** E13: the reach published at its release (groundTell.reach): its damage never exceeds that footprint. */
  reach: number[];
}
export type Effect = LineEffect | RingEffect;

export interface EmpressDebug {
  act: Act;
  actT: number;
  engaged: boolean;
  phase: 1 | 2;
  poise: number;
  cast: Pattern[];
  lastChoice: { wanted: Pattern; chosen: Pattern | null; reason: string } | null;
  shurikenHits: number;
  effects: { kind: 'line'; a: Vec3; b: Vec3; tell: boolean; lit: boolean } | { kind: 'ring'; centre: Vec3; radius: number }[] | unknown;
  coverage: number;
  /** The last always-a-path grid: cells (x0, z0, size, cols, rows) and per cell 0 free / 1 burning / 2 solid / 3 reached. */
  grid: { x0: number; z0: number; size: number; cols: number; rows: number; cells: Uint8Array } | null;
  perceived: Vec3 | null;
  onPillar: boolean;
  levitation: number;
  reservations: number[];
}

const deg = (d: number) => (d * Math.PI) / 180;
const BOLT: ArrowParams = { speed: EMPRESS.fan.speed, gravity: EMPRESS_AI.bolt.gravity, flatTime: EMPRESS_AI.bolt.flatTime, life: EMPRESS_AI.bolt.life };


// ---------------------------------------------------------------- EMP-RETIRE: ONE admission hook on the player
// Every Empress gates her encounter's hits on the player through ONE hook installed on the player object (never a chain
// of wrappers): it consults the CURRENT Empresses registered on it. retire() / death unregister her; when none is left
// the player's own receiveHit is restored exactly (the same function object, or the prototype method again).
type ReceiveHit = (hit: HitInfo, c: SimContext) => HitResultEx;
const GATE = Symbol.for('river-ninja.empressGate');
interface GateHook {
  hadOwn: boolean;
  original: ReceiveHit;
  hook: ReceiveHit;
  members: Set<EmpressActor>;
}
type Gated = { receiveHit: ReceiveHit; [GATE]?: GateHook };
function attachGate(player: object, e: EmpressActor): void {
  const p = player as Gated;
  let g = p[GATE];
  if (!g) {
    const hadOwn = Object.prototype.hasOwnProperty.call(p, 'receiveHit');
    const original = p.receiveHit;
    const inner: ReceiveHit = (hit, c) => original.call(p, hit, c);
    const members = new Set<EmpressActor>();
    const hook: ReceiveHit = (hit, c) => {
      for (const m of members) {
        const r = m.gateHit(hit, c, inner);
        if (r) return r;
      }
      return inner(hit, c);
    };
    g = { hadOwn, original, hook, members };
    p[GATE] = g;
    p.receiveHit = hook;
  }
  g.members.add(e);
}
function detachGate(player: object, e: EmpressActor): void {
  const p = player as Gated;
  const g = p[GATE];
  if (!g) return;
  g.members.delete(e);
  // restore only if nothing was wrapped over the hook since (a later wrapper keeps the empty hook: it passes through)
  if (g.members.size === 0 && p.receiveHit === g.hook) {
    if (g.hadOwn) p.receiveHit = g.original;
    else delete (p as { receiveHit?: ReceiveHit }).receiveHit;
    delete p[GATE];
  }
}
/** The Empress registered per sim (physics world) and spawn id: the safety net against a removal that skipped retire(). */
const REGISTRY = new WeakMap<object, Map<number, EmpressActor>>();

export class EmpressActor implements BossActor {
  readonly id: number;
  readonly kind = 'shogun' as const;
  readonly faction = 'enemy' as const;
  readonly groupId: number;
  /** A major enemy: never assassinated (perception.isMajorEnemy); the first unaware hit is an AMBUSH. */
  readonly major = true;
  readonly health = new Health(TUNE.hp);
  pos: Vec3;
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw: number;

  private readonly rng: Rng;
  private readonly steer = new Steering(1);
  private readonly post: Vec3;
  private readonly postYaw: number;
  private readonly fortId: number;
  /** Her court (fort courtyard, else ±17 × ±15 m round her post). */
  readonly court: Box3;
  readonly courtRect: { x0: number; z0: number; x1: number; z1: number };
  /**
   * LEASH-ENGAGE (the lead's rule: her engage rule and her leash agree): the area where the player counts as IN her fight —
   * her fort's `sealInside` (where the gate controller seals him in) when it has one, else her courtyard. She engages on
   * sight / a guard's shout only a player inside it; her leash lets go once he is more than FIGHT_MARGIN outside it, and
   * then (the outside latch) she does not re-engage on sight or a shout, and refuses his thrown hits, until he is back in.
   */
  private readonly fightBox: Box3;
  /** The latch was set by her leash (he left the fight area), not by the unreachable rule. */
  private outsideLatch = false;
  /** LEASH-ENGAGE: her leash timer — seconds he has been outside her fight area (see the leash for when it goes down). */
  private outsideT = 0;
  /** LEASH-ENGAGE: her fort has a gate (a fort without one keeps the plain rule: the timer clears inside). */
  private readonly hasGate: boolean;
  /** METEOR: the top under the player this step (inside her walls, ≥ minRise over her floor), or null. */
  private perchTop: { box: Box3; top: number } | null = null;
  /** METEOR: her fort's `sealInside`, if it has one. */
  private readonly fortSeal: Box3 | null;
  /** METEOR: the camp timer (fills on a top, drains on the floor at the same rate). */
  private campT = 0;
  /** METEOR: the pending strike (the mark is drawn from its cast to `impactAt`). */
  private meteor: { box: Box3; hurt: Box3; a: Vec3; impactAt: number; tellId?: number } | null = null;
  /** EMPRESS-FAIR: her tells' ids (unique for the run) and the warnings still live (tellId → the time its danger starts) */
  private tellSeq = 0;
  private readonly liveTells = new Map<number, number>();
  /** (groundTellEnd) the tells that were lit: only these may end */
  private readonly litTells = new Set<number>();
  /** (tests) every settlement, in order */
  readonly tellLog: { id: number; how: 'lit' | 'cancel' | 'lit twice' }[] = [];
  private nextMeteorAt = -Infinity;
  /** METEOR: the struck footprint while it burns, and each body's time on it. */
  private burningTop: { box: Box3; until: number; tellId?: number } | null = null;
  private readonly burnOn = new Map<number, { next: number }>();

  private act: Act = 'dormant';
  private actT = 0;
  private engaged = false;
  private grounded = false;
  private supportY = 0;
  private wantYaw: number;
  private wish = { x: 0, z: 0 };
  private poise: number = EMPRESS.poise;
  private poiseIdle = Infinity;
  private flinchImmune = 0;
  private dashCd = 0;
  private castCd = 1.2;
  private cutCd = 0;
  private dashFrom: Vec3 | null = null;
  private dashTo: Vec3 | null = null;
  private hopFrom: Vec3 | null = null;
  private hopTo: Vec3 | null = null;
  private pillarSince = 0;
  private onPillar = false;
  private baseY = 0;
  private levH = 0;
  private castQueue: Pattern[] = [];
  /** (the view) the pattern she released last and its aim: published through her release pose (castPhase 'release') */
  private shownCast: { pat: Pattern; aim: number } | null = null;
  private nextPattern = 0;
  private castsDone = 0;
  private shurikenHits = 0;
  private cutsLeft = 0;
  private cutOnce = new HitOnce();
  private ambushUsed = false;
  private lastChoice: EmpressDebug['lastChoice'] = null;
  private lastGrid: EmpressDebug['grid'] = null;
  private dashAfterCut = false;
  /** R1: her own melee token while engaged (the heavies' wind-ups are gated on the squad's 2 melee tokens → they take turns). */
  private holdsToken = false;
  /** R2: the second token, held through her fire (release − 0.6 s … last fire landed / lit + 0.5 s): no heavy starts a wind-up. */
  private secondHeld = false;
  private secondMember: SquadMember | null = null;
  private fireBusyUntil = -Infinity;
  /** R4: time since the last pillar hop (a hop about every hopEvery s). */
  private sinceHop = 0;
  /** Bolts in flight — the ACTUAL kit projectiles (defeat / reset cut them out of the air). */
  private readonly boltProj = new Map<number, { alive(): boolean; cut?: () => void }>();
  /** Her own burning patches (ids from ignite): a reset / defeat quenches these, never the shared registry. */
  private readonly myPatches = new Set<number>();
  /** Her guards' posts (from the level's spawns of her group): a reset puts them back. */
  private readonly guardPosts = new Map<number, { pos: Vec3; yaw: number }>();
  /** E6 B2: the encounter's admission gate on the player (one per player object). */
  /** EMP-RETIRE: the player her gate is attached to; retired = removed from the sim (nothing of hers runs again). */
  private gatePlayer: object | null = null;
  private retired = false;
  private contactSeq = 0;
  /** Every delivery from her encounter that reached the gate (tests): time, attacker, kind, admitted, applied. */
  readonly deliveries: { t: number; attackerId: number; kind: string; admitted: boolean; applied: boolean; withheld?: boolean }[] = [];
  /** B7: the last bossPhase emitted (0 = none this engagement). */
  private phaseSent: 0 | 1 | 2 = 0;
  /** THE HUNTING DRAGON while it lives (always null with DRAGON.on false), and when the last one ended. */
  private dragon: HuntDragon | null = null;
  private dragonEndedAt = -Infinity;
  /** True only while the dragon's own update runs: a hit of hers then is the dragon's. */
  private dragonStrikes = false;
  /** Her casts by pattern when this fight began: the dragon takes the place of the one she has repeated most since. */
  private castsBefore: Record<Pattern, number> = { fan: 0, line: 0, ring: 0 };
  /** B4: the release decided this step, committed at the start of the next update (after this step's hits resolve). */
  /** The staged release and the sim tick (ctx.time) on which it was DECIDED (E9: the break cutoff is that tick). */
  private pendingRelease: { pat: Pattern; P: Vec3; at: number; ring?: RingEffect; lightAt?: number } | null = null;
  /** R1: the windup has been looked for in this charge (once per charge) */
  private windupLooked = false;
  /** R3: the attack being waited on (it resolves at `at`, or for a fan when its bolts are all down) and the open window */
  private resolve: { at: number; fan: boolean } | null = null;
  private windowFrom = -Infinity;
  private windowUntil = -Infinity;
  private windowOpen = false;
  /** E9: his death silences her until the encounter restarts (no new fire, damage or cue of hers). */
  private silenced = false;
  /** E7: the release made this step (its bolts / effects), undone by a breaking hit or his death on the same step. */
  /** E8: a poise break after the release was committed — the cast stands; she descends and staggers on landing. */
  private staggerOnLanding = false;
  /** B4: a broken cast's stun runs from her landing. */
  private dropLandedAt: number | null = null;
  /** B6: can she reach him at all (walkable route, fire ignored)? */
  private unreachT = 0;
  private reachCheckAt = -Infinity;
  private reachable = true;
  private unreachHitTaken = false;
  /** B5: the descent's landing (slid aside when a body stands under her) and how long she has held over a body. */
  private landHoldT = 0;
  /** SHOULD (c): a committed drop attack whose dive column passes through her raised body: it strikes her then. */
  private dropStrike: { at: number; ownerId: number; from: Vec3; to: Vec3 } | null = null;

  // perception
  private seen = false;
  private perceived: Vec3 | null = null;
  private lastKnown: Vec3 | null = null;
  private lostRingDone = false;
  private prevPlayerPos: Vec3 | null = null;
  private respawned = false;
  private unlisten: (() => void)[] = [];
  private playerId: number | null = null;

  // effects + fire
  readonly effects: Effect[] = [];
  private fire: FireField | null = null;
  private readonly bolts = new Set<number>();
  private squad: Squad | null = null;
  private readonly proxies = new Map<number, SquadMember>();
  private proxySeq = 0;
  private readonly lands = new Map<string, { from: number; to: number; ids: [number, number] }>();

  // death
  private dead = false;
  private deadTime = 0;
  private anim: AnimState = 'idle';
  private animTime = 0;
  /** Counters for tests / bots. */
  readonly stats = { tellsDelivered: 0, tellsCancelled: 0, tellsDouble: 0, sensedTicks: 0, lostStillMax: 0, idleMax: 0, idleAnswers: 0, senseRings: 0, senseRingHits: 0, meteors: 0, meteorHits: 0, casts: { fan: 0, line: 0, ring: 0 } as Record<Pattern, number>, breaks: 0, staggers: 0, dashes: 0, hops: 0, held: 0, engagements: 0, resets: 0, releaseHeld: 0, releaseCancelled: 0, fineReach: 0, deflected: 0, unreachResets: 0, refusedIgnitions: 0, depenetrations: 0, glides: 0, touchdownsRefused: 0, airCasts: 0, airStuns: 0, dragons: 0, dragonEnds: {} as Partial<Record<string, number>>, dragonRefused: {} as Record<string, number> };

  constructor(
    spawn: EnemySpawn,
    level: Level,
    private readonly deps: EnemyDeps,
  ) {
    this.id = spawn.id;
    this.groupId = spawn.groupId;
    // TEST BUILDS ONLY (`?bosshp=N`, a practice run): EnemySpawn.debugHp is her starting AND max health; everything that
    // is a share of her health (phase two at half, the bead thresholds, a reset's refill) follows the max
    if (typeof spawn.debugHp === 'number' && spawn.debugHp > 0) {
      this.health.max = spawn.debugHp;
      this.health.hp = spawn.debugHp;
    }
    this.pos = { ...spawn.pos };
    this.post = { ...spawn.pos };
    this.yaw = this.wantYaw = this.postYaw = spawn.yaw;
    const fort = fortOf(level, spawn);
    this.fortId = fort?.id ?? spawn.fortId ?? -1;
    const p = spawn.pos;
    this.court = fort ? fort.courtyard : { min: { x: p.x - 17, y: p.y - 2, z: p.z - 15 }, max: { x: p.x + 17, y: p.y + 14, z: p.z + 15 } };
    this.courtRect = { x0: this.court.min.x, z0: this.court.min.z, x1: this.court.max.x, z1: this.court.max.z };
    this.fightBox = fort?.sealInside ?? this.court;
    this.hasGate = !!fort?.gate;
    this.fortSeal = fort?.sealInside ?? null;
    this.rng = new Rng((Math.imul(spawn.id, 2246822519) ^ 0x6e3) >>> 0);
    for (const e of level.spawns.enemies) if (e.id !== spawn.id && e.groupId === spawn.groupId) this.guardPosts.set(e.id, { pos: { ...e.pos }, yaw: e.yaw });
  }

  // ---------------------------------------------------------------- Actor / BossActor
  /**
   * E7.1: memoised (allocation only) — the last box and the inputs it was built from; unchanged → the same FROZEN object,
   * changed (she moves, her hover changes y) → a new frozen box. Never mutated in place.
   */
  bounds(): Box3 {
    const p = this.pos;
    const m = this.boundsMemo;
    if (m && m.x === p.x && m.y === p.y && m.z === p.z) return m.box;
    const b = bodyBox({ pos: p, radius: R, height: H });
    const box = Object.freeze({ min: Object.freeze({ ...b.min }), max: Object.freeze({ ...b.max }) }) as Box3;
    this.boundsMemo = { x: p.x, y: p.y, z: p.z, box };
    return box;
  }
  private boundsMemo: { x: number; y: number; z: number; box: Box3 } | null = null;
  alive(): boolean {
    return !this.dead && !this.retired;
  }
  /** EMP-BEAD: a boss is never finishable (combat's finisher prompt reads this). */
  finishable(): boolean {
    return false;
  }
  /**
   * EMP-BEAD — THE BLEEDING BOSS (REWARD.boss, the Bandit King's contract): each time her health first falls below a
   * threshold (2/3, 1/3) she holds one more ink bead, kept until taken; a reset fight (or a fresh group) starts with none.
   */
  private beadsEarned = 0;
  private beadsTaken = 0;
  private syncBeads(): void {
    const frac = this.health.max > 0 ? this.health.hp / this.health.max : 1;
    let n = 0;
    for (const t of REWARD.boss.thresholds) if (frac < t - 1e-9) n++;
    this.beadsEarned = Math.max(this.beadsEarned, n);
  }
  /** Ink beads she holds now (CharacterView.inkBeads). */
  inkBeads(): number {
    return Math.max(0, this.beadsEarned - this.beadsTaken);
  }
  /** Is she inside a BREAK THE PLAYER CAUSED? Her broken cast — act 'drop': the fall, the stun on the ground and the air
   *  stun it owes — and her poise-break stagger (act 'stagger') — both reached only through his hits. Never a plain recovery (landing, two-cut), a
   *  flinch, nor any levitation, dash or cast of her own. */
  private inPlayerBreak(): boolean {
    return this.act === 'drop' || this.act === 'stagger';
  }
  /**
   * The player's sword hit landed: take one bead? True ONLY while she is alive, holds a bead and is inside a break the
   * player caused (inPlayerBreak). Consumes one bead on the spot and emits nothing (combat heals REWARD.boss.heal pips
   * and emits the heal).
   */
  takeInkBead(): boolean {
    if (!this.alive() || this.inkBeads() <= 0 || !this.inPlayerBreak()) return false;
    this.beadsTaken++;
    return true;
  }
  hp(): number {
    return this.health.hp;
  }
  maxHp(): number {
    return this.health.max;
  }
  awareness(): Awareness {
    return this.engaged ? 'alert' : 'unaware';
  }
  /** A boss: never assassinated (an unaware first hit is an AMBUSH instead). */
  canBeAssassinatedBy(_attacker: Actor): boolean {
    return false;
  }
  bossInfo(): { name: string; fortId: number; engaged: boolean; phase: 1 | 2 | 3; boss: 'dragonEmpress' } {
    return { name: BOSS_NAMES.dragonEmpress, fortId: this.fortId, engaged: this.engaged && !this.dead, phase: this.phase(), boss: 'dragonEmpress' };
  }
  private phase(): 1 | 2 {
    return this.health.hp <= this.health.max * 0.5 ? 2 : 1;
  }
  notice(ctx: SimContext, at: Vec3, reason: AlertReason): void {
    if (this.retired) return;
    this.adopt(ctx);
    if (this.dead || this.latched !== null) return;
    if (reason === 'noise' || reason === 'body') {
      if (!this.engaged) this.wantYaw = yawToward(this.pos, at);
      return;
    }
    // LEASH-ENGAGE: a sight / a guard's shout / any word but a hit engages her only for a player inside her fight area
    // (else the shout of a guard that sees him outside re-engaged her every 0.5 s against her leash); a hit engages as before
    if (!this.engaged && reason !== 'hit') {
      const P = ctx.player;
      if (!P || !P.alive() || !this.inFight(P.pos, 0)) return;
    }
    this.lastKnown = { ...at };
    if (!this.engaged) this.engage(ctx);
  }

  /** LEASH-ENGAGE: is `p` inside her fight area, grown by `margin` m on each side (plan only)? */
  private inFight(p: { x: number; z: number }, margin: number): boolean {
    const b = this.fightBox;
    return p.x >= b.min.x - margin && p.x <= b.max.x + margin && p.z >= b.min.z - margin && p.z <= b.max.z + margin;
  }

  debug(): EmpressDebug {
    return {
      act: this.act,
      actT: this.actT,
      engaged: this.engaged,
      phase: this.phase(),
      poise: this.poise,
      cast: [...this.castQueue],
      lastChoice: this.lastChoice,
      shurikenHits: this.shurikenHits,
      effects: this.effects.map((e) => (e.kind === 'line' ? { kind: 'line', a: { ...e.a }, b: { ...e.b }, tell: !e.lit, lit: e.lit } : { kind: 'ring', centre: { ...e.centre }, radius: this.ringRadius(e, this.lastTime) })),
      coverage: this.fire ? this.fire.coverage(this.courtRect, 'enemy') : 0,
      grid: this.lastGrid,
      perceived: this.perceived ? { ...this.perceived } : null,
      onPillar: this.onPillar,
      levitation: this.levH,
      reservations: [...this.lands.values()].map((l) => l.to),
    };
  }
  private lastTime = 0;
  private liveCtx: SimContext | null = null;

  // ---------------------------------------------------------------- engagement
  private engage(ctx: SimContext): void {
    if (this.engaged || this.dead) return;
    this.engaged = true;
    this.outsideT = 0;
    this.silenced = false;
    this.stats.engagements++;
    this.castsBefore = { ...this.stats.casts };
    this.takeToken();
    this.lostRingDone = false;
    this.castCd = 1.2;
    this.setAct('move');
    ctx.events.emit('bossEngaged', { enemyId: this.id, fortId: this.fortId, name: BOSS_NAMES.dragonEmpress, boss: 'dragonEmpress' });
    // B7: phase 1 on every engagement (2 if she is already below the threshold), then 2 once at the live crossing
    this.phaseSent = 0;
    this.sendPhase(ctx);
    this.unreachT = 0;
    this.reachable = true;
    this.unreachHitTaken = false;
    this.reachCheckAt = -Infinity;
    // her guards join the fight
    for (const a of ctx.actors) if (a !== this && a.alive() && isEnemyActor(a) && a.groupId === this.groupId) a.notice(ctx, this.lastKnown ?? this.pos, 'boss');
  }

  /** B7: emit bossPhase when her phase is not the one last sent (engage: 1; the live 50 % crossing: 2, once). */
  private sendPhase(ctx: SimContext): void {
    const ph = this.phase();
    if (this.phaseSent === ph || (this.phaseSent === 2 && ph === 1)) return;
    this.phaseSent = ph;
    ctx.events.emit('bossPhase', { enemyId: this.id, fortId: this.fortId, phase: ph, boss: 'dragonEmpress' });
  }

  /**
   * Full reset (leash / player death / unreachable for unreachReset s): her live bolts are cut out of the air, her own
   * effects and patches end, she is healed, and the ENCOUNTER is restored — her living guards stand down, healed, on
   * their posts. She walks home (or stays there if she already is).
   */
  private resetFight(ctx: SimContext): void {
    if (!this.engaged) return;
    this.engaged = false;
    this.stats.resets++;
    this.dropSense(); // (the reviewer: teardown does not rely on her next perception pass)
    this.dropTokens();
    this.standDownGuards(ctx, true);
    this.clearAll(ctx);
    this.clearContact(ctx);
    this.health.reset();
    this.beadsEarned = 0; // EMP-BEAD: a reset fight bleeds afresh
    this.beadsTaken = 0;
    this.poise = EMPRESS.poise;
    this.castQueue = [];
    this.pendingRelease = null;
    this.staggerOnLanding = false;
    this.stunOnLanding = false;
    this.airStun = false;
    this.dropDrift = null;
    this.shurikenHits = 0;
    this.lastKnown = null;
    this.perceived = null;
    this.dropStrike = null;
    this.phaseSent = 0;
    // a levitating / airborne body comes down where it is (no cast is released)
    if (this.levH > 0) {
      this.levH = 0;
      this.pos.y = this.baseY;
    }
    this.setAct('home');
    ctx.events.emit('bossDisengaged', { enemyId: this.id, fortId: this.fortId });
  }

  /** Her living guards (same groupId) stop at once — no strike of theirs lands from now on — and (restore) are healed on their posts. */
  private standDownGuards(ctx: SimContext, restore: boolean): void {
    for (const a of ctx.actors) {
      if (a === this || !a.alive() || !isEnemyActor(a) || a.groupId !== this.groupId) continue;
      const g = a as unknown as { standDown?: (c: SimContext, o: { restore: boolean }) => void };
      this.squad?.releaseMelee(a.id);
      this.squad?.cancelSlash(a.id);
      // the heavy's stand-down hook (main #98): any wind-up / strike cancelled at once, token released, stood down; on a
      // restore healed at once, then it WALKS home (no enemy is snapped across the floor)
      if (typeof g.standDown === 'function') g.standDown(ctx, { restore });
    }
  }

  /** Her bolts cut out of the air, her pending lines / rings dropped, HER patches quenched (never another owner's fire). */
  private clearAll(ctx: SimContext): void {
    this.endDragon(ctx);
    // EMPRESS-FAIR: her reset, death, his death, a disengage: every warning still live will not reach its danger
    for (const id of [...this.liveTells.keys()]) this.cancelTell(ctx, id);
    // ... and every LIT ring still closing stops hurting now: its end
    for (const e of this.effects) if (e.kind === 'ring' && !e.pending) this.endRing(ctx, e);
    this.effects.length = 0;
    this.resolve = null; // R3: no window survives a reset / her death / his death
    this.windowUntil = -Infinity;
    this.windowOpen = false;
    this.meteor = null;
    this.campT = 0;
    this.perchTop = null;
    if (this.burningTop) this.endTell(ctx, this.burningTop.tellId);
    this.burningTop = null;
    this.burnOn.clear();
    for (const k of [...this.lands.keys()]) this.unland(k);
    for (const p of this.boltProj.values()) if (p.alive()) p.cut?.();
    this.boltProj.clear();
    this.bolts.clear();
    if (this.fire) for (const id of [...this.myPatches]) this.fire.quench(ctx, id);
    this.myPatches.clear();
  }

  /**
   * Light one of her patches (tracked: hers to quench). E7: a patch never reaches past a solid — its radius shrinks to the
   * nearest solid round its centre (16 directions, knee to chest height), so no burning ground lies behind a wall.
   */
  /** (a meter: which of her patterns lit each patch — tests / bench) */
  readonly patchSrc = new Map<number, string>();
  private ignite(ctx: SimContext, pos: Vec3, radius: number, src = 'patch'): number | null {
    if (this.silenced) return null;
    // NO PATCH ON RAISED STONE (the user: a flame means it burns here; the Lead: light none). Low fire is measured from the
    // TERRAIN (fire.ts hurtHeight), so on a top higher than that over the ground it could burn nobody.
    if (pos.y - ctx.physics.terrainHeight(pos.x, pos.z) > EMPRESS_AI.hurtHeight + 1e-6) return null;
    let r = radius;
    for (let k = 0; k < 16 && r > 0.3; k++) {
      const f = forwardFromYaw((k * Math.PI) / 8);
      for (let d = 0.1; d < r; d += 0.1) {
        const q = { x: pos.x + f.x * d, z: pos.z + f.z * d };
        if (!ctx.physics.isFree({ min: { x: q.x - 0.05, y: pos.y + 0.25, z: q.z - 0.05 }, max: { x: q.x + 0.05, y: pos.y + 1.2, z: q.z + 0.05 } })) {
          r = Math.max(0.3, d - 0.05);
          break;
        }
      }
    }
    const id = this.fire!.ignite(ctx, { ownerId: this.id, faction: 'enemy', pos, radius: r, duration: EMPRESS.burn, hitKind: 'enemyFire', admit: this.admitBurn, grace: EMPRESS_AI.patchGrace, hurtHeight: EMPRESS_AI.hurtHeight });
    if (id !== null) {
      this.myPatches.add(id);
      this.patchSrc.set(id, src);
    }
    return id;
  }

  // ---------------------------------------------------------------- E6 B2: ONE admission gate for every hit of her encounter
  /** Is this attacker part of her encounter (her, her patches, her bolts, or a guard of her group)? */
  private ownsAttack(ctx: SimContext, attackerId: number): boolean {
    if (attackerId === this.id) return true;
    if (this.guardPosts.has(attackerId)) return true;
    const a = ctx.actors.find((x) => x.id === attackerId);
    return !!a && a !== this && isEnemyActor(a) && a.groupId === this.groupId;
  }
  /**
   * Wrap the player's receiveHit ONCE: every hit of her encounter (bolt, line, ring, burn tick, cut, guard strike) is
   * checked against the squad's contact record (bandit/common: CONTACT_SPACING 0.25 s) and STAMPED before the player's own
   * receiveHit runs — so a hit the player then refuses (mercy frames, Berserk) still closes the gate. A withheld hit is
   * delivered as evaded (a bolt flies on through him, as through a dodge). After her defeat nothing of hers lands (her
   * guards are stood down by their own hook before bossDefeated).
   */
  private installGate(ctx: SimContext): void {
    const p = ctx.player;
    if (!p || this.gatePlayer === p || this.retired || this.dead) return;
    if (this.gatePlayer) detachGate(this.gatePlayer, this);
    this.gatePlayer = p;
    attachGate(p, this);
  }
  /** The gate for ONE hit on the player: null when the hit is not of her encounter (the hook asks the next Empress). */
  gateHit(hit: HitInfo, c: SimContext, inner: ReceiveHit): HitResultEx | null {
    if (this.retired || !this.ownsAttack(c, hit.attackerId)) return null;
    const refused = (): HitResultEx => ({ applied: false, evaded: true, killed: false, damage: 0 });
    const mine = hit.attackerId === this.id;
    if (mine && this.dead) {
      this.deliveries.push({ t: c.time, attackerId: hit.attackerId, kind: hit.kind, admitted: false, applied: false });
      return refused();
    }
    const sq = this.squad ?? squadFor(c.physics, this.groupId);
    // her deliveries are each their own strike (five bolts of one fan never share the gate); a guard's are its own
    // (her dragon is ONE strike however often it asks: what he rolled through must not hold back the same dragon's hit)
    const by = mine ? (this.dragonStrikes ? this.dragonBy() : -(1_000_000 + ++this.contactSeq)) : hit.attackerId;
    // the stamp is owned by the striking ACTOR OBJECT and read against the CURRENT sim: a stamp whose owner was removed or
    // retired (a replaced group) has expired, a living guard's spacing stands (bandit/common, K-RESUME)
    const owner: object = mine ? this : (c.actors.find((a) => a.id === hit.attackerId && a !== this) ?? this);
    if (!contactAllowed(sq, by, c.time, c)) {
      this.deliveries.push({ t: c.time, attackerId: hit.attackerId, kind: hit.kind, admitted: false, applied: false });
      return refused();
    }
    noteContact(sq, by, c.time, owner);
    const r = inner(hit, c);
    // (a guard's CONDITIONAL attempt — the sword form's run, admitted and stamped as main, the player's landing withheld — is
    // logged as such: its cut, 5 ticks later, is the delivery)
    this.deliveries.push({ t: c.time, attackerId: hit.attackerId, kind: hit.kind, admitted: true, applied: r.applied, ...(r.withheld ? { withheld: true } : null) });
    return r;
  }
  private detachGate(): void {
    if (this.gatePlayer) detachGate(this.gatePlayer, this);
    this.gatePlayer = null;
  }

  /**
   * EMP-RETIRE (contract Actor.retire?): called by the game just before it REMOVES her from the sim (a resume re-spawns
   * an unbeaten boss's whole group). She leaves nothing behind: every event handler unsubscribed, her gate removed from
   * the player (his own receiveHit restored when no Empress is left), her guards' hit filters cleared, every claim
   * released (her melee token and the stand-in second token, her landing reservations), her bolts cut, every lane / ring
   * dropped and every patch of hers quenched AT ONCE, a staged release cancelled; engaged → `bossDisengaged` (the gate
   * opens). Safe twice; on a defeated Empress it only makes sure nothing is attached.
   */
  retire(ctx: SimContext): void {
    this.teardown(ctx, true);
  }
  /** retire's body; `announce` false: a fallback purge whose successor already owns the gate state (no stale disengage). */
  private teardown(ctx: SimContext, announce: boolean): void {
    if (this.retired) return;
    const wasEngaged = this.engaged && !this.dead;
    this.retired = true;
    this.dropSense();
    this.adopted = true; // a retired instance never adopts (nor registers) later
    for (const u of this.unlisten) u();
    this.unlisten = [];
    this.detachGate();
    const reg = REGISTRY.get(ctx.physics);
    if (reg?.get(this.id) === this) reg.delete(this.id);
    // EMP-RETIRE.1 (a): every guard she ever filtered is cleared — living or not, in the sim or not
    this.latched = null;
    this.syncGuardFilters(ctx);
    if (this.dead) return;
    this.dropTokens();
    this.squad?.release(this.id);
    this.squad?.cancelSlash(this.id);
    this.clearAll(ctx);
    this.clearContact(ctx);
    this.pendingRelease = null;
    this.castQueue = [];
    this.silenced = true;
    this.engaged = false;
    if (wasEngaged && announce) ctx.events.emit('bossDisengaged', { enemyId: this.id, fortId: this.fortId });
  }
  /**
   * EMP-RETIRE.1 (B1): adopt this sim's registry slot for her spawn id — ONE idempotent step run at the START of every
   * path by which she can act or engage (update, receiveHit, notice), whichever comes first. A LIVE same-id Empress still
   * in the sim is a duplicate (rejected); a predecessor removed without retire() is torn down now, and announces its
   * disengagement only if she is not engaged at this moment (if she is, the gate state is hers).
   */
  private adopt(ctx: SimContext): void {
    if (this.adopted) return;
    this.adopted = true;
    let reg = REGISTRY.get(ctx.physics);
    if (!reg) REGISTRY.set(ctx.physics, (reg = new Map()));
    const prev = reg.get(this.id);
    if (prev && prev !== this) {
      if (prev.alive() && ctx.actors.includes(prev)) {
        this.adopted = false;
        throw new Error(`Dragon Empress ${this.id}: a live Empress with the same id is still in the sim`);
      }
      prev.teardown(ctx, !this.engaged); // the CURRENT sim context (a removed guard is not in its actors), not the old instance's
    }
    if (!this.dead) reg.set(this.id, this);
  }
  private idleStillT = 0;
  private lastPlayerAttackT = -Infinity;
  private lastSeenT = -Infinity;
  private adopted = false;
  /**
   * EMP-RETIRE.1 (B2), owner-aware since K-RESUME: her OWN contact stamp is cleared (bandit/common clearContact — only if
   * she made it); a removed / retired guard's stamp expires by itself (contactAllowed reads the current ctx.actors), and a
   * still-living guard's spacing stands.
   */
  private clearContact(ctx: SimContext): void {
    if (this.squad) clearSquadContact(this.squad, this);
    void ctx;
  }
  /** (tests) has she been retired? */
  isRetired(): boolean {
    return this.retired;
  }
  /** Would the gate admit a hit of hers now (no stamp)? */
  private gateOpen(ctx: SimContext, by = -1): boolean {
    const sq = this.squad;
    return !sq || contactAllowed(sq, by, ctx.time, ctx);
  }

  // ---------------------------------------------------------------- hits
  receiveHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    if (this.dead || this.retired) return NO_HIT;
    this.adopt(ctx);
    const p = ctx.player;
    // E7 / E8: latched against him: anything of his that is not a BLADE — a shuriken, his Fire bolt or its burst, a burn
    // tick of his fire — is burned / refused (no damage, no engage); only a blade hit ends the latch
    if (this.latched !== null && !this.engaged && p && hit.attackerId === p.id) {
      // LEASH-ENGAGE: the outside latch is not ended by a blade from outside her fight area (the reviewer's note): refused too
      if (!isBladeHit(hit) || (this.outsideLatch && !this.inFight(p.pos, 0))) {
        this.stats.deflected++;
        return NO_HIT;
      }
      this.latched = null;
      this.outsideLatch = false;
      this.syncGuardFilters(ctx);
    }
    // B6: a player she cannot reach does not kill her for free — after his first shuriken while unreachable she BURNS
    // his thrown shurikens out of the air (deflect: no damage)
    if (isThrownHit(hit) && this.engaged && this.unreachT >= EMPRESS.unreach.answer && p && hit.attackerId === p.id) {
      if (this.unreachHitTaken) {
        this.stats.deflected++;
        return NO_HIT; // deliverHit emits 'deflect'; the kit's shuriken ends on her
      }
      this.unreachHitTaken = true;
    }
    // AMBUSH: the first player hit (not a shuriken) on her while unaware, from behind or from above (a drop attack)
    let mul = 1;
    let poiseMul = 1;
    if (!this.engaged && !this.ambushUsed && hit.kind !== 'shuriken' && p && hit.attackerId === p.id) {
      const f = forwardFromYaw(this.yaw);
      const dx = p.pos.x - this.pos.x;
      const dz = p.pos.z - this.pos.z;
      const l = Math.hypot(dx, dz) || 1;
      const behind = -(dx * f.x + dz * f.z) / l >= Math.cos(deg(AMBUSH.behindDeg));
      if (behind || hit.kind === 'drop') {
        this.ambushUsed = true;
        mul = AMBUSH.damageMul;
        poiseMul = AMBUSH.bossPoiseMul;
      }
    }
    const open = this.act === 'stagger' || this.act === 'drop' ? TUNE.openMul : 1; // a poise break or a broken cast opens her up
    const legSweep = (hit.kind as string) === 'legSweep';
    const r = this.health.damage(hit.damage * TUNE.damageTakenMul * mul * open);
    this.syncBeads();
    if (p && hit.attackerId === p.id) this.lastKnown = { ...p.pos };
    if (!this.engaged) this.engage(ctx);
    if (r.killed) {
      this.die(ctx);
      return { applied: true, damage: r.damage, killed: true };
    }
    this.poiseIdle = 0;
    // a levitation is BROKEN by 4 of HIS hits (a shuriken counts 1; a DIRECT hit of his thrown Fire counts
    // ABILITY.fire.castBreakWeight (2) — its burst's
    // splash and any burn tick count none) or a drop attack of his — while she rises or charges, which includes the step
    // on which her release is DECIDED (E8: the release is STAGED — nothing of it exists until it is committed at the start
    // of her next update; from that commit step on, the cast HAS HAPPENED and hits are ordinary hits)
    const his = !!p && hit.attackerId === p.id;
    if (this.breakable(ctx) && his) {
      const m = hit as MechanicsHitInfo;
      if (hit.kind === 'shuriken') this.shurikenHits++;
      else if (hit.kind === 'fire' && isThrownHit(hit) && m.splash !== true) this.shurikenHits += ABILITY.fire.castBreakWeight;
      if (this.shurikenHits >= TUNE.breakShurikens || (hit.kind === 'drop' && hit.heavy)) {
        this.breakCast(ctx);
        return { applied: true, damage: r.damage, killed: false, staggered: true };
      }
    }
    // poise (knockdown rules: a boss takes poise only)
    if (this.act !== 'stagger' && this.act !== 'drop' && !this.staggerOnLanding) {
      this.poise -= poiseOf(hit) * poiseMul * (legSweep ? 1 : 1);
      if (this.poise <= 0) {
        this.poise = 0;
        this.stats.staggers++;
        if (this.breakable(ctx)) {
          // E8: a poise break during a levitation IS a broken cast (same path: 'fall', then the stun from her landing)
          this.breakCast(ctx);
        } else if (this.act === 'cast' || this.act === 'descend' || (this.act === 'charge' && this.pendingRelease)) {
          // the release was committed: the cast stands (no rollback) — no second pattern; she descends, then staggers
          this.castQueue = [];
          this.staggerOnLanding = true;
        } else if (!this.grounded || this.levH > 0.05) {
          this.breakCast(ctx, false); // in the air otherwise (the lost-player hover): she drops, the stun from her landing
        } else {
          if (this.act === 'dragon') this.endDragon(ctx); // (staggered in its coil: it goes with her cast)
          this.abortStrike();
          this.setAct('stagger');
          this.vel.x = this.vel.z = 0;
        }
        return { applied: true, damage: r.damage, killed: false, staggered: true };
      }
    }
    // knockback: a sprint-attack push barely moves her; others a little, on the ground only
    if (this.grounded && !this.levitating()) {
      const k = (hit.kind as string) === 'sprintSlash' ? EMPRESS_AI.sprintPushMul : 0.3;
      this.vel.x += hit.knockback.x * k;
      this.vel.z += hit.knockback.z * k;
    }
    // light hits flinch her only on the ground and outside casts / strikes
    const light = !hit.heavy && hit.kind !== 'fire' && hit.kind !== 'shuriken';
    if (light && this.flinchImmune <= 0 && this.grounded && (this.act === 'move' || this.act === 'recover' || this.act === 'cutRecover')) {
      this.setAct('flinch');
    }
    return { applied: true, damage: r.damage, killed: false };
  }

  private die(ctx: SimContext): void {
    this.dead = true;
    this.engaged = false;
    this.dropSense();
    this.dropTokens();
    // BEFORE the victory event: her guards stop (no strike of theirs lands on or after this frame), her bolts are cut,
    // her pending fire is dropped and her patches quenched
    this.standDownGuards(ctx, false);
    this.clearAll(ctx);
    this.pendingRelease = null;
    this.castQueue = [];
    this.setAct('dead');
    this.vel = { x: 0, y: 0, z: 0 };
    ctx.events.emit('bossDefeated', { enemyId: this.id, fortId: this.fortId, boss: 'dragonEmpress' });
    for (const u of this.unlisten) u();
    this.unlisten = [];
    // EMP-RETIRE (2): nothing of hers outlives her — the gate on the player goes (his receiveHit restored), her guards'
    // filters are cleared, and her registry entry is dropped
    this.detachGate();
    this.latched = null;
    this.syncGuardFilters(ctx);
    const reg = REGISTRY.get(ctx.physics);
    if (reg?.get(this.id) === this) reg.delete(this.id);
  }

  /**
   * (c) THE DROP ROUTE: a player's drop attack is committed at dropStart (a straight dive from → to at DROP.diveSpeed after
   * DROP.startup). The combat kit only strikes at the landing, under her hover; so when the dive's path passes through
   * her RAISED body (within her radius + 0.5 m of her axis, between her feet and her head) she is struck when the dive
   * gets there — a direct drop hit (heavy): it breaks the cast. "Through her body" = within DROP.directRadius (the kit's
   * own direct-hit radius) of her axis, between her feet and her head: a walk-off from a 4.2 m deck beside her works.
   */
  private onDropStart(ctx: SimContext, e: { ownerId: number; from: Vec3; to: Vec3; duration: number }): void {
    if (this.dead || !this.levitating() || !ctx.player || e.ownerId !== ctx.player.id) return;
    const n = 24;
    for (let i = 0; i <= n; i++) {
      const f = i / n;
      const q = { x: e.from.x + (e.to.x - e.from.x) * f, y: e.from.y + (e.to.y - e.from.y) * f, z: e.from.z + (e.to.z - e.from.z) * f };
      if (distXZ(q, this.pos) > DROP.directRadius || q.y < this.pos.y - 0.2 || q.y > this.pos.y + H + 0.2) continue;
      const at = ctx.time + DROP.startup + Math.max(0, e.from.y - q.y) / DROP.diveSpeed;
      this.dropStrike = { at, ownerId: e.ownerId, from: { ...e.from }, to: { ...e.to } };
      return;
    }
  }
  private checkDropStrike(ctx: SimContext): void {
    const d = this.dropStrike;
    if (!d || ctx.time + 1e-9 < d.at) return;
    this.dropStrike = null;
    const p = ctx.player;
    if (this.dead || !this.levitating() || !p || p.id !== d.ownerId || !p.alive()) return;
    const n = dropNumbers(d.from.y - d.to.y);
    deliverHit(ctx, this, makeHit(p, this, { kind: DROP_HIT_KIND, damage: n.directDamage, knockback: 0, heavy: true, poiseDamage: n.directPoise, from: { ...p.pos } }));
  }

  /** E9: would this update reset the encounter (checked before a staged release is committed)? */
  /** SOL #440 (3): a reset due THIS step — his death, his respawn (or a jump), the leash's time running out — resolves
   *  FIRST, before her effects' damage pass, so nothing of a fight that is ending hurts on its last tick (its tells are
   *  cancelled, never delivered). The later perception / leash passes then find her disengaged. */
  private resolveDueResets(ctx: SimContext): void {
    if (!this.engaged || this.dead) return;
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    if (!p) {
      this.resetFight(ctx);
      return;
    }
    if (this.respawned || (!!this.prevPlayerPos && dist3(this.prevPlayerPos, p.pos) > EMPRESS_AI.respawnJump)) {
      this.respawned = false;
      this.prevPlayerPos = { ...p.pos };
      this.resetFight(ctx);
      return;
    }
    if (!this.inFight(p.pos, 0) && this.outsideT + ctx.dt > EMPRESS_AI.leashTime + 1e-9) {
      this.outsideT = 0;
      this.resetFight(ctx);
      this.latched = p.id;
      this.outsideLatch = true;
    }
  }
  private resetDue(ctx: SimContext): boolean {
    if (!this.engaged || this.silenced) return true;
    const p = ctx.player;
    if (!p || !p.alive()) return true;
    if (this.respawned || (!!this.prevPlayerPos && dist3(this.prevPlayerPos, p.pos) > EMPRESS_AI.respawnJump)) return true;
    // LEASH-ENGAGE: nothing of hers is released at a player outside her fight area (her leash is about to let go of him)
    if (!this.inFight(p.pos, 0)) return true;
    // E10: the AUTHORITATIVE unreachable reset — the reachability refresh due this step is run now (not a cached guess),
    // then exactly trackReach's rule
    if (ctx.time >= this.reachCheckAt) this.refreshReach(ctx, p);
    return !this.reachable && this.unreachT + ctx.dt >= EMPRESS.unreach.reset - 1e-9;
  }
  /** EMP-RETIRE (4): his death / a resume: the unreachable latch ends and her guards' filters are cleared (a fresh approach). */
  private standDownLatch(ctx: SimContext): void {
    this.latched = null;
    this.dropSense();
    this.syncGuardFilters(ctx);
    this.clearContact(ctx); // EMP-RETIRE.1 (B2): nothing of the old encounter spaces his first hit after the resume
  }
  private silence(ctx: SimContext): void {
    if (this.dead) return;
    this.silenced = true;
    if (!this.dragonStrikes) this.endDragon(ctx); // (its own hit killed him: it bursts on him, and dragonStep ends it on this step as 'hit')
    // EMPRESS-FAIR: his death — every warning of hers still live will not reach its danger
    for (const id of [...this.liveTells.keys()]) this.cancelTell(ctx, id);
    this.meteor = null; // its mark was cancelled: the strike is called off (no impact, no second settlement)
    this.pendingRelease = null;
    this.castQueue = [];
    this.effects.length = 0;
    for (const p of this.boltProj.values()) if (p.alive()) p.cut?.();
    this.boltProj.clear();
    this.bolts.clear();
  }

  /**
   * E8 / E9: can a hit still break her cast? Rising or charging up to and INCLUDING the sim tick on which her release is
   * decided. The cutoff is a tick boundary, never "has her update run yet": on any later tick the release is already
   * decided — a hit that arrives before her update on the next tick is an ordinary hit, and the release is still
   * published at that update.
   */
  private breakable(ctx: SimContext): boolean {
    if (this.act !== 'rise' && this.act !== 'charge') return false;
    const pr = this.pendingRelease;
    // EMPRESS-FAIR R1: a ring staged at its windup's start stays breakable through its windup (up to the tick before it
    // lights): its warning was drawn, nothing lights
    if (pr?.lightAt !== undefined) return ctx.time < pr.lightAt - 1e-9;
    return !pr || ctx.time <= pr.at + 1e-9;
  }

  private levitating(): boolean {
    return this.act === 'rise' || this.act === 'charge' || this.act === 'cast';
  }

  private breakCast(ctx: SimContext, isCast = true): void {
    if (this.act === 'dragon') this.endDragon(ctx); // (her poise broke in its coil while a knock had her off the floor)
    if (isCast) this.stats.breaks++;
    // EMPRESS-FAIR: a break in a ring's windup: its warning is cancelled now (strictly before it would have lit)
    const warned = this.pendingRelease?.ring;
    if (warned) {
      this.dropEffect(warned);
      this.cancelTell(ctx, warned.tellId);
    }
    this.dropDrift = null;
    this.airStun = false;
    this.staggerOnLanding = false;
    this.castQueue = [];
    this.pendingRelease = null;
    this.staggerOnLanding = false;
    this.dropLandedAt = null;
    this.dropStrike = null;
    this.unland('cast');
    this.shurikenHits = 0;
    this.castCd = TUNE.castCooldown;
    this.setAct('drop');
    this.vel = { x: 0, y: 0, z: 0 };
    this.grounded = this.levH <= 0.05 && !arriveOnCap(ctx.physics, this.pos.x, this.pos.y, this.pos.z, R, H); // in the air (her hover height): she falls under gravity (#470 gate B: never grounded on a slideTop cap)
    void ctx;
  }

  private abortStrike(): void {
    if (this.act === 'cutTell') this.unland('cut1'), this.unland('cut2');
    if (this.levitating()) {
      this.castQueue = [];
      this.pendingRelease = null;
      this.unland('cast');
    }
  }

  // ---------------------------------------------------------------- update
  update(ctx: SimContext): void {
    if (this.retired) return;
    const dt = ctx.dt;
    this.lastTime = ctx.time;
    this.adopt(ctx);
    if (!this.fire) {
      this.fire = fireField(ctx.physics);
      placeOnGround(ctx.physics, this.pos, R);
      this.supportY = this.pos.y;
      this.squad = squadFor(ctx.physics, this.groupId);
      if (!this.dead) this.unlisten.push(
        ctx.events.on('playerRespawn', () => {
          this.respawned = true;
          const c = this.liveCtx ?? ctx;
          // SOL #440 (third read, 2): her fight ends AT the respawn — its fire quenched now, not on her next update (the shared
          // fire field may tick before her: another owner ticks it)
          // (only her fire is disarmed here — the rest of her reset runs on her own update, before any damage of hers that step)
          if (this.fire) {
            for (const id of [...this.myPatches]) this.fire.quench(c, id);
            this.myPatches.clear();
          }
          if (this.burningTop) this.endTell(c, this.burningTop.tellId);
          this.burningTop = null;
          this.burnOn.clear();
          this.endDragon(c);
          this.standDownLatch(c);
        }),
        ctx.events.on('projectileImpact', (e) => {
          this.boltProj.delete(e.projectileId);
          if (!this.bolts.delete(e.projectileId)) return;
          this.boltLanded(this.liveCtx ?? ctx, e.pos);
        }),
        ctx.events.on('fireZoneEnd', (e) => void this.myPatches.delete(e.id)),
        // E9: his death (synchronously, whatever the actor order): her live bolts are cut, her staged release dropped, and
        // nothing new of hers — ignition, damage, cue — is published until the encounter restarts
        ctx.events.on('playerDied', () => {
          this.silence(this.liveCtx ?? ctx);
          this.standDownLatch(this.liveCtx ?? ctx);
        }),
        // (c) a committed drop attack: its dive column through her RAISED body strikes her when the dive gets there
        ctx.events.on('dropStart', (e) => this.onDropStart(this.liveCtx ?? ctx, e)),
      );
    }
    this.liveCtx = ctx;
    this.phys = ctx.physics;
    this.installGate(ctx);
    // E8 / E9: the release DECIDED last tick is COMMITTED now, before anything else of hers moves — unless a reset is due
    // this step (leash, his death / respawn, the unreachable reset): resets resolve FIRST and cancel it unpublished
    this.resolveDueResets(ctx);
    if (this.pendingRelease && this.resetDue(ctx)) this.pendingRelease = null;
    if (this.pendingRelease) this.commitRelease(ctx);
    this.squad!.join(this);
    this.updateWindow(ctx); // SOL #440 (third read, 1): an opening due this step is open BEFORE her fire ticks (a patch whose grace ends on its first tick is held)
    this.fire.update(ctx);
    if (this.engaged && !this.dead) this.takeToken();
    this.updateSecondToken(ctx);
    this.health.tick(dt);
    this.actT += dt;
    this.dashCd = Math.max(0, this.dashCd - dt);
    this.cutCd = Math.max(0, this.cutCd - dt);
    this.flinchImmune = Math.max(0, this.flinchImmune - dt);
    for (const [k, l] of this.lands) if (l.to < ctx.time) this.unland(k);
    this.updateEffects(ctx);
    if (this.dragon) this.dragonStep(ctx);
    this.updateWindow(ctx);
    if (this.engaged && !this.dead) this.sendPhase(ctx);
    this.checkDropStrike(ctx);
    if (this.dead) {
      this.deadTime += dt;
      this.integrate(ctx, false);
      this.updateAnim(dt);
      return;
    }
    if (!['rise', 'charge', 'cast', 'descend', 'drop', 'stagger', 'cutTell'].includes(this.act)) this.castCd = Math.max(0, this.castCd - dt);
    this.poiseIdle += dt;
    if (this.poiseIdle >= EMPRESS_AI.poiseRegenDelay && this.act !== 'stagger') this.poise = Math.min(EMPRESS.poise, this.poise + EMPRESS_AI.poiseRegen * dt);
    this.perceive(ctx);
    this.perchStep(ctx);
    this.trackReach(ctx);
    this.syncGuardFilters(ctx);
    this.meteorStep(ctx);
    this.steer.clearOutputs();
    this.steer.tick(dt);
    this.wish = { x: 0, z: 0 };
    let kinematic = false;
    switch (this.act) {
      case 'dormant':
        this.wantYaw = this.postYaw;
        break;
      case 'home': {
        const r = this.moveTo(ctx, this.post, EMPRESS.runSpeed * 0.5, 0.4);
        if (r !== 'moving') {
          this.setAct('dormant');
          this.wantYaw = this.postYaw;
        }
        break;
      }
      case 'move':
        // METEOR: her cast pose held for the mark's second (she stands, facing the struck top)
        if (this.meteor && ctx.time < this.meteor.impactAt) {
          this.wantYaw = yawToward(this.pos, this.meteor.a);
          break;
        }
        this.behave(ctx);
        // a levitation starts rising on the step it is decided (the view's vel.y > 0 from its first frame)
        if ((this.act as Act) === 'rise') {
          this.actT = ctx.dt;
          kinematic = true;
          this.castStep(ctx);
        }
        break;
      case 'hover':
        kinematic = this.hover(ctx);
        break;
      case 'dash':
        kinematic = true;
        this.dashStep(ctx);
        break;
      case 'hop':
        kinematic = true;
        this.hopStep(ctx);
        break;
      case 'rise':
      case 'charge':
      case 'cast':
        kinematic = true;
        this.castStep(ctx);
        break;
      case 'descend':
        kinematic = true;
        this.descendStep(ctx);
        break;
      case 'dragon':
        // it coils at her; she stands and faces him until it flies
        if (this.perceived) this.wantYaw = yawToward(this.pos, this.perceived);
        if (this.actT >= HUNT_DRAGON.coil - 1e-9) {
          this.unland('cast'); // its place in the landing book kept others off its arrival; in flight it would hold back its own hit
          this.setAct('move');
        }
        break;
      case 'recover':
        if (this.perceived) this.wantYaw = yawToward(this.pos, this.perceived);
        if (this.actT >= TUNE.landRecover - 1e-9) this.setAct('move');
        break;
      case 'cutTell':
        this.cutStep(ctx);
        break;
      case 'cutRecover':
        if (this.actT >= EMPRESS.twoCut.recover - 1e-9) {
          this.setAct('move');
          this.dashAfterCut = true;
        }
        break;
      case 'stagger':
        if (this.actT >= EMPRESS.staggerTime - 1e-9) {
          this.poise = EMPRESS.poise;
          this.setAct('move');
        }
        break;
      case 'drop':
        // a broken cast: she falls (gravity); the breakStun s stun runs from her LANDING (the grounded punish window)
        this.levH = 0;
        // E11: the broken-cast fall — a destination chosen at the break (dropColumnOk within dropDrift), a swept drift
        // toward it, a swept vertical fall, and the touchdown validated on the step she would touch down; a failed check
        // (lit after the drift began, a wall stopped the drift, a body under her, water) → the normal recovery: back to her
        // hover, a normal descent, and the stun from THAT landing
        if (this.airStun) {
          // E12: the stun served hovering at 1 m above the ground under her (eased there), then a normal descent
          kinematic = true;
          const g = ctx.physics.groundHeight(this.pos.x, this.pos.z, this.pos.y + 0.05).y;
          const want = g + 1.0;
          const ny = this.pos.y + clamp(want - this.pos.y, -6 * ctx.dt, 6 * ctx.dt);
          const next = { x: this.pos.x, y: ny, z: this.pos.z };
          if (ctx.physics.isFree(this.standBox(next)) && !this.selfBlocked(ctx, next)) this.pos.y = ny;
          this.vel = { x: 0, y: 0, z: 0 };
          this.baseY = g;
          this.levH = this.pos.y - g;
          if (this.dropLandedAt !== null && ctx.time - this.dropLandedAt >= TUNE.breakStun - 1e-9) {
            this.airStun = false;
            this.dropLandedAt = null;
            this.poise = EMPRESS.poise;
            this.setAct('descend');
          }
          break;
        }
        if (!this.grounded) {
          kinematic = true;
          this.dropFall(ctx);
          break;
        }
        if (this.dropLandedAt === null) this.dropLandedAt = ctx.time;
        if (this.dropLandedAt !== null && ctx.time - this.dropLandedAt >= TUNE.breakStun - 1e-9) {
          this.dropLandedAt = null;
          this.poise = EMPRESS.poise;
          this.setAct('move');
        }
        break;
      case 'flinch':
        if (this.actT >= EMPRESS_AI.flinch - 1e-9) {
          this.flinchImmune = EMPRESS_AI.flinchImmunity;
          this.setAct('move');
        }
        break;
      case 'dead':
        break;
    }
    this.integrate(ctx, kinematic);
    this.depenetrate(ctx);
    this.updateAnim(dt);
  }

  /**
   * B5 safety net: a solid that APPEARS over her (a dynamic solid added on her landing, a gate closing on her) never
   * leaves her inside it — she is put at the nearest free pose (sideways first, then up), her action ended if it was a
   * kinematic one.
   */
  private depenetrate(ctx: SimContext): void {
    if (ctx.physics.isFree(this.standBox(this.pos))) return;
    for (let d = 0.1; d <= 2.5 + 1e-6; d += 0.1)
      for (let k = 0; k < 17; k++) {
        const q =
          k === 16
            ? { x: this.pos.x, y: this.pos.y + d, z: this.pos.z }
            : { x: this.pos.x + forwardFromYaw((k * Math.PI) / 8).x * d, y: this.pos.y, z: this.pos.z + forwardFromYaw((k * Math.PI) / 8).z * d };
        if (!ctx.physics.isFree(this.standBox(q))) continue;
        this.pos = q;
        this.vel = { x: 0, y: Math.min(0, this.vel.y), z: 0 };
        this.stats.depenetrations++;
        if (this.act === 'hop' || this.act === 'dash') {
          this.grounded = false;
          this.setAct('move');
        }
        return;
      }
  }

  /** Her body standing (or hovering) with its feet at `p`, for free-space checks: from a step's clearance above the
   *  feet (a sloped bank under her is not "inside geometry") to just above her head. */
  private standBox(p: Vec3): Box3 {
    const c = 0.25;
    return bodyBox({ pos: { x: p.x, y: p.y + c, z: p.z }, radius: R, height: H - c + 0.01 });
  }

  private setAct(a: Act): void {
    this.act = a;
    this.actT = 0;
    if (a === 'charge') this.windupLooked = false;
    if (a !== 'charge' && a !== 'cast') this.airCasting = false;
    if (a === 'descend') {
      this.descT = 0;
      this.descAge = 0;
      this.descY0 = this.pos.y;
      this.landHoldT = 0;
      this.glideTo = null;
      this.glideRetries = 0;
      this.touchRetries = 0;
      this.finalChecked = false;
      this.committed = false;
      this.col = null;
      this.airGlide = false;
      this.bodyWaitT = 0;
    }
  }
  /** E12: time spent waiting on a body under a COMMITTED column (re-plans after committedWait s). */
  private bodyWaitT = 0;
  /** E12: when the broken cast's stun became owed (the recovery's bound runs from it). */
  private stunOwedAt = 0;
  private airStun = false;
  /** E9 (b): past airRecastAt she glides toward her post at hover height and re-casts from the air. */
  private airGlide = false;
  private airGlideT = 0;
  private descT = 0;
  /** E8: time since the descent began (the 2.5 s deadline), the vertical leg's start height, its landing column. */
  private descAge = 0;
  private descY0 = 0;
  private col: Vec3 | null = null;
  /** E7 / E8: the column she glides to at her hover height (null: not gliding), and the retries used. */
  private glideTo: Vec3 | null = null;
  private glideRetries = 0;
  private touchRetries = 0;
  private finalChecked = false;
  /** E8 (d): past the deadline she has COMMITTED to a column — she waits above a body there, never re-plans. */
  private committed = false;

  /** Is her body free of solids and of other bodies (kept landClear apart) with its feet at `p`? */
  private bodyFree(ctx: SimContext, p: Vec3, clear: number): boolean {
    if (!ctx.physics.isFree(this.standBox(p))) return false;
    for (const a of ctx.actors) {
      if (a === this || !a.alive()) continue;
      const b = a.bounds();
      if (p.y + H <= b.min.y || p.y >= b.max.y) continue;
      // bodies are boxes: her box (kept `clear` apart) against its box
      if (p.x - R - clear < b.max.x && p.x + R + clear > b.min.x && p.z - R - clear < b.max.z && p.z + R + clear > b.min.z) return false;
    }
    return true;
  }
  /** A landing for her feet: supported, dry, unburnt, inside her court, clear of solids and bodies (≥ her radius + theirs + landClear). */
  private landingOk(ctx: SimContext, p: Vec3): boolean {
    if (!this.insideCourt(p, R + 0.2) || this.wet(ctx, p) || hazardAt(ctx.physics, p)) return false;
    if (onCap(ctx.physics, p, R, H)) return false; // (#470: the full footprint on a slideTop cap — the shared probe, not the centre sample)
    if (this.fire!.burns(ctx, p, 'player') && !this.fire!.burns(ctx, { ...this.pos, y: this.baseY }, 'player')) return false;
    return this.bodyFree(ctx, p, EMPRESS_AI.landClear);
  }
  /** E8 (b) the TOUCHDOWN check: dry, unburnt, in her court, free, and ≥ glideClear m from every living body. */
  private touchOk(ctx: SimContext, p: Vec3): boolean {
    if (!this.insideCourt(p, R + 0.2) || this.wet(ctx, p) || hazardAt(ctx.physics, p) || this.fire!.burns(ctx, p, 'player')) return false;
    if (!ctx.physics.isFree(this.standBox(p))) return false;
    if (onCap(ctx.physics, p, R, H)) return false; // (#470: the full footprint on a slideTop cap — the shared probe, not the centre sample)
    for (const a of ctx.actors) if (a !== this && a.alive() && distXZ(a.pos, p) < EMPRESS.descent.glideClear) return false;
    return true;
  }

  /** E8 (a): the separation of two boxes (> 0 apart; < 0 overlapping, by its shallowest axis). */
  private static gap(a: Box3, b: Box3): number {
    const dx = Math.max(a.min.x - b.max.x, b.min.x - a.max.x);
    const dy = Math.max(a.min.y - b.max.y, b.min.y - a.max.y);
    const dz = Math.max(a.min.z - b.max.z, b.min.z - a.max.z);
    return Math.max(dx, dy, dz);
  }
  /**
   * E8 (a) HER OWN MOTION NEVER MOVES HER INTO A LIVING BODY: a step from her position to `next` is refused when it would
   * bring her within contact + 0.1 m of a body AND closer than she is now (a body moving into her is separation's business).
   */
  private selfBlocked(ctx: SimContext, next: Vec3): boolean {
    const now = bodyBox({ pos: this.pos, radius: R, height: H });
    const nb = bodyBox({ pos: next, radius: R, height: H });
    for (const a of ctx.actors) {
      if (a === this || !a.alive()) continue;
      const b = a.bounds();
      const gn = EmpressActor.gap(nb, b);
      if (gn < EMPRESS.descent.bodyMargin && gn < EmpressActor.gap(now, b) - 1e-9) return true;
    }
    return false;
  }

  /**
   * E8 (c) the column under her: the highest top below her feet. A STANDABLE top inside her court (a slab, a pillar) is
   * ground — she lands on it; a top outside her court, or one her body does not fit on, is null (blocked).
   */
  private columnBelow(ctx: SimContext, x: number, z: number, fromY: number): Vec3 | null {
    const g = ctx.physics.groundHeight(x, z, fromY + 0.05);
    const c = { x, y: g.y, z };
    if (!this.insideCourt(c, R + 0.2) || !ctx.physics.isFree(this.standBox(c))) return null;
    return c;
  }

  /**
   * B5 / E7 / E8: the descent (ease-in over EMPRESS.timing.descend) is SWEPT — her own step never enters or closes on a living
   * body (it stops at contact + bodyMargin), never a solid. A body in her way holds the vertical leg ≤ landHold s in total;
   * then — or at once when the column below her is not a valid landing — she GLIDES at her hover height (swept, at her
   * dash speed; 'levitate', an ordinary target) to the column farthest from every living body (≥ glideClear m), and comes
   * down there; one retry if it is taken on arrival, then her post. (b) In the last touchCheck m she re-validates the
   * column (≥ glideClear m from bodies, dry, unburnt, in court) and rises to re-plan once if it fails. (d) descentDeadline s
   * after the descent began she COMMITS to the best column found then and comes down there, waiting above a body.
   */
  private descendStep(ctx: SimContext): void {
    this.descAge += ctx.dt;
    // E12 / E13: the recovery with the stun owed is bounded — THE DEADLINE STARTS THE STUN: 2 × descent.deadline after it
    // became owed, not yet down, she serves it in the air where she is (eased to 1 m above the ground under her — or, over
    // a body, held at contact + bodyMargin above it), then descends normally; a blocked route can never defer it
    if (this.stunOnLanding && ctx.time - this.stunOwedAt >= 2 * EMPRESS.descent.deadline - 1e-9) {
      this.startAirStun(ctx);
      return;
    }
    if (!this.airGlide && !this.stunOnLanding && this.descAge >= EMPRESS.air.recastAt - 1e-9) {
      this.airGlide = true;
      this.airGlideT = 0;
      this.col = null;
      this.glideTo = this.safeAirColumn(ctx); // null: she is over a safe column already — she casts from here
    }
    if (this.airGlide) {
      this.airGlideT += ctx.dt;
      if (this.glideTo && this.airGlideT < EMPRESS.air.glideMax - 1e-9) {
        const before = { ...this.pos };
        this.glideStep(ctx, true);
        if (this.glideTo && distXZ(before, this.pos) > 1e-6) return;
      }
      this.airCast(ctx);
      return;
    }
    if (!this.committed && this.descAge >= EMPRESS.descent.deadline - 1e-9) this.commitColumn(ctx);
    if (this.glideTo) {
      this.glideStep(ctx);
      return;
    }
    if (!this.col) {
      const c = this.columnBelow(ctx, this.pos.x, this.pos.z, this.pos.y);
      if (!this.committed && (!c || !this.landingOk(ctx, c) || !this.columnClear(ctx, c, this.pos.y))) {
        if (this.glideRetries <= 1) {
          this.startGlide(ctx);
          if (this.glideTo) this.glideStep(ctx);
        }
        this.holdStill();
        return;
      }
      if (!c) {
        this.commitColumn(ctx);
        this.holdStill();
        return;
      }
      this.col = c;
      this.descY0 = this.pos.y;
      this.descT = 0;
    }
    const col = this.col;
    const t = clamp((this.descT + ctx.dt) / EMPRESS.timing.descend, 0, 1);
    const next = { x: this.pos.x, y: col.y + (this.descY0 - col.y) * (1 - t * t), z: this.pos.z };
    if (!ctx.physics.isFree(this.standBox(next)) || !this.columnClear(ctx, col, this.pos.y)) {
      // a solid appeared in her column: re-plan
      this.col = null;
      if (this.committed) this.commitColumn(ctx);
      this.holdStill();
      return;
    }
    if (this.selfBlocked(ctx, next)) {
      // a body in her way: she waits at contact + margin (≤ landHold s), then glides away; committed: she waits
      this.holdStill();
      if (!this.committed) {
        this.landHoldT += ctx.dt;
        if (this.landHoldT >= EMPRESS.descent.landHold - 1e-9) {
          this.col = null;
          this.startGlide(ctx);
        }
      } else {
        // E12: a committed column held by a body is waited on at most committedWait s, then she re-plans (normal rules)
        this.bodyWaitT += ctx.dt;
        if (this.bodyWaitT >= EMPRESS_AI.committedWait - 1e-9) {
          this.bodyWaitT = 0;
          this.committed = false;
          this.col = null;
          this.startGlide(ctx);
        }
      }
      return;
    }
    // (b) the touchdown re-validation in the last touchCheck m
    if (!this.finalChecked && next.y - col.y <= EMPRESS.descent.touchCheck + 1e-9) {
      this.finalChecked = true;
      if (!this.committed && this.touchRetries < 1 && !this.touchOk(ctx, col)) {
        this.touchRetries++;
        this.col = null;
        this.startGlide(ctx); // the glide rises back to her hover height first, then moves
        if (this.glideTo) {
          this.glideStep(ctx);
          return;
        }
      }
    }
    // E9 (a): the column is validated ON THE STEP SHE WOULD TOUCH DOWN, on every attempt (after a retry, after the
    // deadline): ≥ glideClear m from every living body, dry, unburnt, in her court, standable — else she rises back to her
    // hover height and re-plans (she never accepts a known-bad floor)
    if (t >= 1 - 1e-9 && !this.touchOk(ctx, col)) {
      this.stats.touchdownsRefused++;
      this.col = null;
      this.finalChecked = false;
      this.startGlide(ctx);
      if (!this.glideTo) this.glideTo = { x: this.pos.x, y: col.y, z: this.pos.z }; // up again where she is
      this.glideRetries = Math.max(this.glideRetries, 1);
      this.glideStep(ctx);
      return;
    }
    this.descT += ctx.dt;
    this.baseY = col.y;
    this.levH = next.y - col.y;
    this.vel = { x: 0, y: (next.y - this.pos.y) / ctx.dt, z: 0 };
    this.pos = next;
    if (t >= 1 - 1e-9) {
      this.levH = 0;
      this.pos = { ...col };
      this.vel = { x: 0, y: 0, z: 0 };
      this.supportY = this.baseY;
      this.grounded = true;
      this.col = null;
      ctx.events.emit('land', { id: this.id, pos: { ...this.pos }, impact: (this.descY0 - col.y) * 2 / EMPRESS.timing.descend });
      if (this.stunOnLanding) {
        // E10: a broken cast that fell into deep water recovered to hover; the stun starts at this landing
        this.stunOnLanding = false;
            this.setAct('drop');
        this.dropLandedAt = ctx.time + ctx.dt; // as a direct broken-cast landing: 91 grounded frames
      } else if (this.staggerOnLanding) {
        this.staggerOnLanding = false;
        this.setAct('stagger'); // E8: her poise broke after the release — the stagger follows the cast
      } else this.setAct('recover');
    }
  }
  private holdStill(): void {
    this.vel = { x: 0, y: 0, z: 0 };
  }

  /**
   * E10 (3a): the fallback's hover destination — a column she could stand on (touchOk: dry, unburnt, in her court,
   * standable, ≥ glideClear m from bodies), the nearest one along the way toward her post, else the nearest anywhere in
   * her court, reachable at hover height. Null when she is over one already (she stays).
   */
  private safeAirColumn(ctx: SimContext): Vec3 | null {
    const y = this.pos.y;
    const here = this.columnBelow(ctx, this.pos.x, this.pos.z, y);
    if (here && this.touchOk(ctx, here)) return null;
    const ok = (x: number, z: number): Vec3 | null => {
      const c = this.columnBelow(ctx, x, z, y);
      return c && this.touchOk(ctx, c) && this.columnClear(ctx, c, y) && this.pathClear(ctx, c, y) ? c : null;
    };
    const d = distXZ(this.pos, this.post);
    for (let s = 0.5; s <= d + 1e-6; s += 0.5) {
      const f = s / Math.max(d, 1e-6);
      const c = ok(this.pos.x + (this.post.x - this.pos.x) * f, this.pos.z + (this.post.z - this.pos.z) * f);
      if (c) return c;
    }
    let best: Vec3 | null = null;
    let bd = Infinity;
    const r = this.courtRect;
    for (let x = r.x0 + 0.5; x < r.x1; x += 1)
      for (let z = r.z0 + 0.5; z < r.z1; z += 1) {
        const dd = Math.hypot(x - this.pos.x, z - this.pos.z);
        if (dd >= bd) continue;
        const c = ok(x, z);
        if (c) {
          bd = dd;
          best = c;
        }
      }
    return best;
  }

  /**
   * E11 (a): a column she may come down on after a broken cast: standable inside her court, free of solids, dry, unburnt,
   * and not under a living body (clear of it by the two radii + 0.1 m — beside the player is allowed: his reward).
   */
  private dropColumnOk(ctx: SimContext, x: number, z: number, fromY: number): Vec3 | null {
    const c = this.columnBelow(ctx, x, z, fromY);
    if (!c || this.wet(ctx, c) || hazardAt(ctx.physics, c) || this.fire!.burns(ctx, c, 'player')) return null;
    if (onCap(ctx.physics, c, R, H)) return null; // (#470: the full footprint on a slideTop cap — the shared probe, not the centre sample)
    for (const a of ctx.actors) {
      if (a === this || !a.alive()) continue;
      const b = a.bounds();
      const ar = Math.max(b.max.x - b.min.x, b.max.z - b.min.z) / 2;
      if (Math.hypot(a.pos.x - x, a.pos.z - z) < R + ar + EMPRESS.descent.bodyMargin) return null;
    }
    return c;
  }
  /** E11 (a)+(b): the destination at the break — here if it qualifies, else the nearest qualifying column ≤ dropDrift m. */
  private pickDropDest(ctx: SimContext): { x: number; z: number } {
    if (this.dropColumnOk(ctx, this.pos.x, this.pos.z, this.pos.y)) return { x: this.pos.x, z: this.pos.z };
    for (let r = 0.25; r <= EMPRESS.air.dropDrift + 1e-6; r += 0.25)
      for (let k = 0; k < 16; k++) {
        const f = forwardFromYaw((k * Math.PI) / 8);
        const x = this.pos.x + f.x * r;
        const z = this.pos.z + f.z * r;
        const c = this.dropColumnOk(ctx, x, z, this.pos.y);
        if (c && this.pathClear(ctx, c, this.pos.y)) return { x, z };
      }
    return { x: this.pos.x, z: this.pos.z }; // none: straight down (the touchdown check decides)
  }
  /** E11: one step of the broken-cast fall (kinematic): drift toward the destination, fall under gravity, both swept. */
  private dropFall(ctx: SimContext): void {
    if (this.dropDrift === null) this.dropDrift = this.pickDropDest(ctx);
    const t = this.dropDrift;
    const d = Math.hypot(t.x - this.pos.x, t.z - this.pos.z);
    const st = Math.min(d, EMPRESS.air.dropDriftSpeed * ctx.dt);
    let vx = 0;
    let vz = 0;
    if (st > 1e-6) {
      const next = { x: this.pos.x + ((t.x - this.pos.x) / d) * st, y: this.pos.y, z: this.pos.z + ((t.z - this.pos.z) / d) * st };
      if (ctx.physics.isFree(this.standBox(next)) && !this.selfBlocked(ctx, next)) {
        vx = (next.x - this.pos.x) / ctx.dt;
        vz = (next.z - this.pos.z) / ctx.dt;
        this.pos.x = next.x;
        this.pos.z = next.z;
      } else this.dropDrift = { x: this.pos.x, z: this.pos.z }; // stopped by a wall / a body: no more drift
    }
    this.vel.y = applyGravity(this.vel.y, ctx.dt);
    const ground = ctx.physics.groundHeight(this.pos.x, this.pos.z, this.pos.y + 0.05).y;
    const ny = Math.max(ground, this.pos.y + this.vel.y * ctx.dt);
    const down = { x: this.pos.x, y: ny, z: this.pos.z };
    // E12: the FULL body is swept against solids for the vertical step (a panel clipping her side); first contact → a
    // failed touchdown (the recovery), never depenetration
    if (!ctx.physics.isFree(bodyBox({ pos: { x: down.x, y: down.y + 0.01, z: down.z }, radius: R, height: H - 0.01 }))) {
      this.stats.touchdownsRefused++;
      this.dropRecover(ctx, ground);
      return;
    }
    const blocked = this.selfBlocked(ctx, down);
    if (!blocked && ny > ground + 1e-6) {
      this.vel = { x: vx, y: this.vel.y, z: vz };
      this.pos.y = ny;
      return;
    }
    // the touchdown step (or a body below her): validated on the pose she would take
    const ok = !blocked && this.dropColumnOk(ctx, this.pos.x, this.pos.z, this.pos.y);
    if (ok) {
      this.pos.y = ok.y;
      this.vel = { x: 0, y: 0, z: 0 };
      this.baseY = this.supportY = ok.y;
      this.grounded = true;
      this.dropDrift = null;
      this.dropLandedAt = ctx.time + ctx.dt; // the stun's clock runs from the first grounded step (breakStun = 91 frames grounded)
      ctx.events.emit('land', { id: this.id, pos: { ...this.pos }, impact: 0 });
      return;
    }
    this.stats.touchdownsRefused++;
    this.dropRecover(ctx, ground);
  }
  /** E12 / E13: the stun served in the air where she is — a 'stagger' hover eased to 1 m (hittable by a standing swipe). */
  private startAirStun(ctx: SimContext): void {
    this.stunOnLanding = false;
    this.airStun = true;
    this.glideTo = null;
    this.col = null;
    this.setAct('drop');
    this.grounded = false;
    this.dropLandedAt = ctx.time + ctx.dt;
    this.stats.airStuns++;
  }

  /** E11 (d): the broken cast cannot come down here — back to her hover, a normal descent elsewhere; the stun is owed. */
  private dropRecover(ctx: SimContext, ground: number): void {
    if (!this.stunOnLanding) this.stunOwedAt = ctx.time;
    this.stunOnLanding = true;
    this.dropDrift = null;
    this.baseY = Math.min(ground, this.pos.y);
    this.levH = this.pos.y - this.baseY;
    this.levTarget = EMPRESS.levitate.height;
    this.vel = { x: 0, y: 0, z: 0 };
    this.grounded = false;
    this.setAct('descend');
    this.col = null;
    this.startGlide(ctx);
    if (!this.glideTo) this.glideTo = { x: this.pos.x, y: this.baseY, z: this.pos.z }; // up again where she is
  }
  private dropDrift: { x: number; z: number } | null = null;
  private stunOnLanding = false;

  /** E10 (4): an air cast's aim at the decision step — his position as he stands (null: not an air cast / no player). */
  private airAim(ctx: SimContext): { P: Vec3; under: boolean } | null {
    const p = ctx.player;
    if (!this.airCasting || !p || !p.alive()) return null;
    const under = distXZ(p.pos, this.pos) <= EMPRESS.air.under;
    if (under || this.seen || this.insideCourt(p.pos, 0)) return { P: { ...p.pos }, under };
    return null;
  }
  private airCasting = false;

  /** E9 (b): a new cast from the air — an ordinary charge with its full tell, the pattern by her usual rules. */
  private airCast(ctx: SimContext): void {
    this.airGlide = false;
    this.glideTo = null;
    this.descAge = 0;
    const pl = ctx.player && ctx.player.alive() ? ctx.player : null;
    const underNow = !!pl && distXZ(pl.pos, this.pos) <= EMPRESS.air.under;
    const P = underNow ? { ...pl!.pos } : (this.perceived ?? this.lastKnown ?? this.pos);
    const n = this.phase() === 2 ? 2 : 1;
    const patterns: Pattern[] = [];
    for (let i = 0; i < n; i++) patterns.push(underNow ? 'ring' : this.unreachT >= EMPRESS.unreach.answer ? 'fan' : this.pickPattern());
    const first = this.silenced || !this.engaged ? null : this.choose(ctx, patterns[0], P);
    const charge = this.phase() === 2 ? 1.6 : EMPRESS.levitate.charge;
    const landAt = ctx.time + charge + FIXED_DT + (first ? this.landDelay(first, P) : 0);
    if (!first || !this.mayLand('cast', landAt - 0.05, landAt + 0.05)) {
      this.setAct('descend'); // nothing to cast now: another descent (and, failing that, another try in airRecastAt s)
      return;
    }
    this.land('cast', landAt - 0.05, landAt + 0.05);
    this.castQueue = [first, ...patterns.slice(1)];
    this.castTarget = { ...P };
    this.shurikenHits = 0;
    const g = this.columnBelow(ctx, this.pos.x, this.pos.z, this.pos.y);
    this.baseY = g ? g.y : Math.min(this.baseY, this.pos.y);
    this.levH = this.pos.y - this.baseY;
    this.levTarget = this.levH;
    this.charge = charge;
    this.recast = true;
    this.holdCue = false;
    this.stats.airCasts++;
    this.airCasting = true;
    this.setAct('charge');
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { x: this.pos.x, y: this.baseY, z: this.pos.z }, kind: 'fire', duration: charge + FIXED_DT });
  }

  /** (d) the deadline: the best column within commitRadius m (dry, unburnt, in court, reachable) by body clearance. */
  private commitColumn(ctx: SimContext): void {
    this.committed = true;
    this.glideTo = null;
    this.col = null;
    let best: Vec3 | null = null;
    let bestScore = -Infinity;
    const consider = (x: number, z: number, r: number) => {
      const c = this.columnBelow(ctx, x, z, this.pos.y);
      if (!c || this.wet(ctx, c) || hazardAt(ctx.physics, c) || this.fire!.burns(ctx, c, 'player') || !this.columnClear(ctx, c, this.pos.y)) return;
      if (r > 0 && !this.pathClear(ctx, c, this.pos.y)) return;
      let near = Infinity;
      for (const a of ctx.actors) if (a !== this && a.alive()) near = Math.min(near, distXZ(a.pos, c));
      const score = Math.min(near, 6) - r * 0.05;
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    };
    consider(this.pos.x, this.pos.z, 0);
    for (let r = 1; r <= EMPRESS.descent.commitRadius + 1e-6; r += 1)
      for (let k = 0; k < 16; k++) {
        const f = forwardFromYaw((k * Math.PI) / 8);
        consider(this.pos.x + f.x * r, this.pos.z + f.z * r, r);
      }
    const b = best as Vec3 | null;
    if (!b) return; // nothing better: the current column (columnBelow next step), swept
    if (distXZ(b, this.pos) < 1e-6) {
      this.col = b;
      this.descY0 = this.pos.y;
      this.descT = 0;
    } else this.glideTo = b;
  }

  /** Is the vertical column from height `fromY` down to the landing `p` free of solids for her body? */
  private columnClear(ctx: SimContext, p: Vec3, fromY: number): boolean {
    for (let y = fromY; y >= p.y - 1e-6; y -= 0.25) if (!ctx.physics.isFree(this.standBox({ x: p.x, y, z: p.z }))) return false;
    return ctx.physics.isFree(this.standBox(p));
  }
  /** Her straight way at height `atY` to above `q`: free of solids. */
  private pathClear(ctx: SimContext, q: Vec3, atY: number): boolean {
    const d = distXZ(this.pos, q);
    for (let s = 0.25; s < d; s += 0.25) {
      const m = { x: this.pos.x + ((q.x - this.pos.x) * s) / d, y: atY, z: this.pos.z + ((q.z - this.pos.z) * s) / d };
      if (!ctx.physics.isFree(this.standBox(m))) return false;
    }
    return true;
  }

  /** A landing column for the glide: valid, ≥ glideClear m from every living body, its column and the way there free at her height. */
  private glideTargetOk(ctx: SimContext, q: Vec3, hoverY: number): boolean {
    if (!this.touchOk(ctx, q) || !this.landingOk(ctx, q) || !this.columnClear(ctx, q, hoverY)) return false;
    return this.pathClear(ctx, q, hoverY);
  }
  private startGlide(ctx: SimContext): void {
    const hoverY = Math.max(this.pos.y, this.baseY + this.levTarget);
    // ring samples round her (2 … 8 m): the valid column FARTHEST from every living body (a body chasing her landing must
    // not reach it before she is down), the nearer one on a tie
    let best: Vec3 | null = null;
    let bestScore = -Infinity;
    for (let r = 2; r <= 8 + 1e-6; r += 1)
      for (let k = 0; k < 16; k++) {
        const f = forwardFromYaw((k * Math.PI) / 8);
        const q = this.columnBelow(ctx, this.pos.x + f.x * r, this.pos.z + f.z * r, hoverY);
        if (!q || !this.glideTargetOk(ctx, q, hoverY)) continue;
        let near = Infinity;
        for (const a of ctx.actors) if (a !== this && a.alive()) near = Math.min(near, distXZ(a.pos, q));
        const score = Math.min(near, 6) - r * 0.05;
        if (score > bestScore) {
          bestScore = score;
          best = q;
        }
      }
    if (!best && this.glideTargetOk(ctx, this.post, hoverY)) best = { ...this.post };
    if (!best) {
      // E9: nothing near (deep water all round her, say): the nearest valid column anywhere in her court (2 m grid)
      let bd = Infinity;
      const c = this.courtRect;
      for (let x = c.x0 + 1; x < c.x1; x += 2)
        for (let z = c.z0 + 1; z < c.z1; z += 2) {
          const d = Math.hypot(x - this.pos.x, z - this.pos.z);
          if (d >= bd) continue;
          const q = this.columnBelow(ctx, x, z, hoverY);
          if (q && this.glideTargetOk(ctx, q, hoverY)) {
            bd = d;
            best = q;
          }
        }
    }
    this.glideTo = best;
    this.col = null;
    if (best) this.stats.glides++;
  }
  /** The glide: up to her hover height, then across at it, at her dash speed, swept every step; then the descent there. */
  private glideStep(ctx: SimContext, air = false): void {
    const to = this.glideTo!;
    const speed = EMPRESS.dash.distance / EMPRESS.dash.time;
    const hoverY = Math.max(this.baseY + this.levTarget, Math.min(this.pos.y, this.baseY + this.levTarget));
    if (this.pos.y < hoverY - 1e-6) {
      // up first (she passes over whoever stands under her, never through him)
      const up = { x: this.pos.x, y: Math.min(hoverY, this.pos.y + speed * ctx.dt), z: this.pos.z };
      if (ctx.physics.isFree(this.standBox(up)) && !this.selfBlocked(ctx, up)) {
        this.vel = { x: 0, y: (up.y - this.pos.y) / ctx.dt, z: 0 };
        this.pos = up;
        this.levH = this.pos.y - this.baseY;
        return;
      }
      // a ceiling or a body above: glide across where she is
    }
    const d = distXZ(this.pos, to);
    const st = Math.min(d, speed * ctx.dt);
    const next = { x: this.pos.x + ((to.x - this.pos.x) / (d || 1)) * st, y: this.pos.y, z: this.pos.z + ((to.z - this.pos.z) / (d || 1)) * st };
    if (!ctx.physics.isFree(this.standBox(next)) || this.selfBlocked(ctx, next) || (air && !this.insideCourt(next, R))) {
      this.holdStill();
      if (this.committed || air) return; // committed: she waits at contact + margin; the air glide: she casts from here
      // something moved into the way: re-plan (one retry, then her post)
      this.glideTo = null;
      if (this.glideRetries < 1) {
        this.glideRetries++;
        this.startGlide(ctx);
      } else if (this.glideTargetOk(ctx, this.post, this.pos.y)) this.glideTo = { ...this.post };
      return;
    }
    this.vel = { x: (next.x - this.pos.x) / ctx.dt, y: 0, z: (next.z - this.pos.z) / ctx.dt };
    this.pos = next;
    this.levH = Math.max(0, this.pos.y - this.baseY);
    if (d - st < 1e-6) {
      this.glideTo = null;
      if (air) return;
      this.col = null; // the column is taken again (columnBelow) on the next step: arrival is re-validated there
      this.finalChecked = false;
      if (!this.committed && !(this.landingOk(ctx, to) && this.columnClear(ctx, to, this.pos.y))) {
        // taken on arrival → one retry, then her post
        if (this.glideRetries < 1) {
          this.glideRetries++;
          this.startGlide(ctx);
        } else if (this.glideTargetOk(ctx, this.post, this.pos.y)) this.glideTo = { ...this.post };
        else this.glideRetries = 2; // nothing: hold until the deadline commits a column
      }
    }
  }


  // ---------------------------------------------------------------- perception / leash
  private perceive(ctx: SimContext): void {
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    this.playerId = p ? p.id : null;
    this.seen = false;
    if (!p) {
      this.perceived = null;
      if (this.engaged) this.resetFight(ctx); // the player died: a full reset
      return;
    }
    const jumped = !!this.prevPlayerPos && dist3(this.prevPlayerPos, p.pos) > EMPRESS_AI.respawnJump;
    this.prevPlayerPos = { ...p.pos };
    if (this.respawned || jumped) {
      this.respawned = false;
      if (this.engaged) {
        this.resetFight(ctx);
        return;
      }
    }
    const s = canSee(ctx, this, p, this.engaged ? EMPRESS_AI.vision : EMPRESS_AI.wake);
    this.seen = s.seen;
    if (s.seen) {
      this.perceived = { ...p.pos };
      this.lastKnown = { ...p.pos };
      this.lostRingDone = false;
      this.dropSense();
    } else if (this.senses(ctx, p)) {
      // engaged, she KNOWS where he is within senseR without line of sight (the plinth stall: he stood still behind a
      // plinth 4.8 m from her and she waited at his last known point for good): her ordinary loop then takes over
      this.perceived = { ...p.pos };
      this.lastKnown = { ...p.pos };
      this.stats.sensedTicks++;
    } else this.perceived = null;
    if (!this.engaged) {
      if (this.latched !== null) {
        if (this.outsideLatch) {
          // LEASH-ENGAGE: the outside latch ends once he is back inside her fight area (or another player)
          if (p.id !== this.latched || this.inFight(p.pos, 0)) {
            this.latched = null;
            this.outsideLatch = false;
            this.syncGuardFilters(ctx);
          }
        } else if (p.id !== this.latched || distXZ(p.pos, this.post) > EMPRESS.leash) this.latched = null;
        else if (this.act === 'dormant' && ctx.time >= this.latchCheckAt) {
          // restored at her post: the latch ends once he stands on ground she can reach
          this.latchCheckAt = ctx.time + EMPRESS.unreach.reachEvery;
          const c = this.courtRect;
          const rect = { x0: Math.min(c.x0, p.pos.x - 2), z0: Math.min(c.z0, p.pos.z - 2), x1: Math.max(c.x1, p.pos.x + 2), z1: Math.max(c.z1, p.pos.z + 2) };
          if (this.canReach(ctx, p.pos, this.pos, rect)) this.latched = null;
        }
        if (this.latched !== null) return;
      }
      if (s.seen && boxContains(this.fightBox, p.pos) && (this.act === 'dormant' || this.act === 'home')) {
        this.lastKnown = { ...p.pos };
        this.engage(ctx);
      }
      return;
    }
    // LEASH-ENGAGE: the leash is her fight area — exactly (no margin) — and TIME, not a radius round her post (that circle
    // reached past her walls: a player outside them kept her engaged with her walls down). Outside it for more than
    // leashTime continuously, he has left the fight: she resets ONCE and latches him out (no re-engage on sight or a shout,
    // his hits on her refused) until he is back in. Her guards get no latch (the lead's L4): stood down by her reset, and
    // ordinary heavies to him after that, as on main
    // THE TIMER (the Ronin's final rule, after the reviewer's doorway-lip dance): it FILLS while he is outside "in"; it goes
    // DOWN only once her gate is shut; inside "in" with her gate still open it HOLDS — so before the seal every fraction of
    // a second outside counts and none is paid back (a 0.5 s out / 0.5 s in dance across her door line reaches leashTime
    // after two cycles). A fort with no gate: the timer clears inside, as before
    if (this.inFight(p.pos, 0)) {
      if (!this.hasGate) this.outsideT = 0;
      else if (ctx.physics.dynamicSolids().some((d) => d.tag === 'gate' && d.group === this.fortId)) this.outsideT = Math.max(0, this.outsideT - ctx.dt);
    } else {
      this.outsideT += ctx.dt;
      if (this.outsideT > EMPRESS_AI.leashTime + 1e-9) {
        this.outsideT = 0;
        this.resetFight(ctx);
        this.latched = p.id;
        this.outsideLatch = true;
      }
    }
  }

  /**
   * B6: can the player and she reach each other on foot at all (a supported, player-wide walkable route — fire ignored;
   * deep water and kill volumes block; a perch above a step's height is not reached)? Checked every reachEvery s.
   * Unreachable for unreachAnswer s → she answers at range (fan, any distance in its reach; the path rule has no route to
   * keep) and burns his shurikens out of the air after the first; for unreachReset s → she disengages and resets.
   */
  private refreshReach(ctx: SimContext, p: Actor): void {
    this.reachCheckAt = ctx.time + EMPRESS.unreach.reachEvery;
    const c = this.courtRect;
    const rect = { x0: Math.min(c.x0, p.pos.x - 2), z0: Math.min(c.z0, p.pos.z - 2), x1: Math.max(c.x1, p.pos.x + 2), z1: Math.max(c.z1, p.pos.z + 2) };
    const from = { x: this.pos.x, y: this.levH > 0 ? this.baseY : this.onPillar ? this.post.y : this.pos.y, z: this.pos.z };
    this.reachable = this.canReach(ctx, p.pos, this.onPillar ? this.reachPoint(ctx, p.pos) : from, rect);
  }
  private trackReach(ctx: SimContext): void {
    const p = ctx.player;
    if (!this.engaged || this.dead || !p || !p.alive()) {
      this.unreachT = 0;
      return;
    }
    // METEOR: a player on a top the meteor can strike is answered by the meteor, not by the unreachable rule (no fan-only
    // answer, no burning of his shurikens, no reset); anywhere else (deep water, outside her walls) the rule stands
    if (this.perchTop) {
      this.unreachT = 0;
      this.unreachHitTaken = false;
      return;
    }
    if (ctx.time >= this.reachCheckAt) this.refreshReach(ctx, p);
    if (this.reachable) {
      this.unreachT = 0;
      this.unreachHitTaken = false;
      return;
    }
    this.unreachT += ctx.dt;
    if (this.unreachT >= EMPRESS.unreach.reset) {
      this.stats.unreachResets++;
      // E7: LATCHED — the same unreachable player cannot re-engage her by sight or a thrown hit until her court is
      // restored and he stands where she can reach, or he leaves the leash, or he hits her with a blade
      this.latched = p.id;
      this.outsideLatch = false;
      this.resetFight(ctx);
    }
  }

  /**
   * E7: walkable reachability between `a` and `b` (fire ignored): a coarse 1 m search, and only when it fails the fine
   * 0.25 m one confirms (a narrow doorway the coarse grid misses never counts as a barrier).
   */
  private canReach(ctx: SimContext, a: Vec3, b: Vec3, rect: { x0: number; z0: number; x1: number; z1: number }): boolean {
    if (fireReachFrom(ctx, a, { rect, cell: 1, ignoreFire: true }).reaches(b)) return true;
    this.stats.fineReach++;
    return fireReachFrom(ctx, a, { rect, cell: 0.25, ignoreFire: true }).reaches(b);
  }
  private latched: number | null = null;
  private latchCheckAt = -Infinity;
  private filtersOn = false;
  /**
   * E8 (4): while she is latched her living guards refuse the latched player's THROWN hits (heavy `setHitFilter`:
   * refused = not applied, no alert, one deflect) — he cannot chip her escort from where nobody can reach him. The latch
   * itself means he is somewhere she cannot reach (it ends once he can be reached), which may be INSIDE her court's
   * rectangle (across deep water), so no court test is added. Installed every step while latched (a restore clears a guard's filter), cleared
   * once when the latch ends.
   */
  private syncGuardFilters(ctx: SimContext): void {
    const want = this.latched !== null && !this.outsideLatch && !this.dead; // (L4: no guard refusal for the outside latch)
    if (!want && !this.filtersOn) return;
    const latched = this.latched;
    const filter = want
      ? (hit: HitInfo, c: SimContext): boolean => {
          const p = c.player;
          return !!p && hit.attackerId === latched && p.id === latched && isThrownHit(hit);
        }
      : null;
    type Filterable = { setHitFilter?: (fn: ((hit: HitInfo, c: SimContext) => boolean) | null) => void };
    if (want) {
      for (const a of ctx.actors) {
        if (a === this || !a.alive() || !isEnemyActor(a) || a.groupId !== this.groupId) continue;
        const g = a as unknown as Filterable;
        if (typeof g.setHitFilter === 'function') {
          g.setHitFilter(filter);
          this.filterRecipients.add(g);
        }
      }
    } else {
      // EMP-RETIRE.1 (a): clear exactly the guards she filtered — living or not, still in the sim or not
      for (const g of this.filterRecipients) g.setHitFilter?.(null);
      this.filterRecipients.clear();
    }
    this.filtersOn = want;
  }
  private readonly filterRecipients = new Set<{ setHitFilter?: (fn: ((hit: HitInfo, c: SimContext) => boolean) | null) => void }>();
  /** E7 (tests): is she latched against an unreachable player? */
  isLatched(): boolean {
    return this.latched !== null;
  }
  /** B6 (tests / debug): seconds he has been unreachable. */
  unreachable(): number {
    return this.unreachT;
  }

  /** Engaged, she senses him within senseR without line of sight — not while he is phased, untargetable or hidden. */
  private senses(ctx: SimContext, p: Actor): boolean {
    if (!this.engaged || this.playerPhased(ctx) || stealthOf(p).hidden || Math.abs(p.pos.y - this.pos.y) >= EMPRESS_AI.senseDy) {
      this.dropSense();
      return false;
    }
    const d = distXZ(p.pos, this.pos);
    if (this.sensing ? d > EMPRESS_AI.senseKeepR : d > EMPRESS_AI.senseR) {
      this.dropSense();
      return false;
    }
    if (!this.sensing) {
      this.sensing = true;
      this.senseWalk = { side: 0, flipped: false, from: d, at: ctx.time, since: ctx.time };
    }
    return true;
  }
  /** The latched sense and its walk (see senses / behave). */
  private sensing = false;
  /** (a meter) the cast being started is the sense latch's ring */
  private sensedCast = false;
  private senseWalk: { side: number; flipped: boolean; from: number; at: number; since: number } | null = null;
  private dropSense(): void {
    this.sensing = false;
    this.senseWalk = null;
  }

  /** R3: the player is attacking (a swipe, a charge, a throw): her window's two-cut does not answer him then. */
  /**
   * R3: is the player ATTACKING — any of his attack states, by FAMILY, not a list of names: every pose that is not
   * moving, traversing, defending (a dodge), hurt or down counts (every swing and its recovery, the charge's hold and
   * release, the heavy, the wide slash, a throw, a cast, a dive, a finisher…), so a new attack counts by default; plus a
   * grace of attackGrace s after the last such tick (a combo's gap is not him stopping). Her window's counter answers only
   * a player who has STOPPED attacking.
   */
  private playerAttacking(ctx: SimContext): boolean {
    return ctx.time - this.lastPlayerAttackT <= EMPRESS_AI.punish.attackGrace + 1e-9;
  }
  /** (every step) note the player's attack state from his view */
  private notePlayerAttack(ctx: SimContext): void {
    const v = (ctx.player as unknown as { view?: () => { anim?: string } } | null)?.view?.();
    if (v?.anim && !NOT_ATTACKING.has(v.anim)) this.lastPlayerAttackT = ctx.time;
  }

  /** R3: open the window once the waited-on attack has resolved. */
  private updateWindow(ctx: SimContext): void {
    const r = this.resolve;
    if (!r) return;
    const done = r.fan ? this.bolts.size === 0 || ctx.time >= r.at : ctx.time >= r.at - 1e-9;
    if (!done) return;
    // ... AND her feet on the floor (the reviewer: after a line she is still descending as it resolves, and her `grounded`
    // flag reads true in the descent): 1.4 s of her STANDING ON THE FLOOR, measured, not the flag — her feet within a tick's
    // fall of the ground under her, not descending
    if (!this.feetOnFloor(ctx)) return;
    this.resolve = null;
    this.windowFrom = ctx.time;
    this.windowUntil = ctx.time + TUNE.punishWindow;
    this.windowOpen = true;
  }

  /** Her feet on the floor, measured: within a tick's fall (≤ 5 cm) of the ground under her, and not descending / levitating. */
  private feetOnFloor(ctx: SimContext): boolean {
    if (this.act === 'descend' || this.act === 'rise' || this.act === 'charge' || this.act === 'hover' || this.levH > 0) return false;
    const g = ctx.physics.groundHeight(this.pos.x, this.pos.z, this.pos.y + 0.1).y;
    return this.pos.y - g <= 0.05 + 1e-6;
  }

  /** The player is phased (published stealth: untargetable / phased): lost, not gone. */
  private playerPhased(ctx: SimContext): boolean {
    const p = ctx.player;
    if (!p) return false;
    const st = stealthOf(p) as { phased?: boolean; untargetable?: boolean };
    return st.phased === true || st.untargetable === true;
  }

  // ---------------------------------------------------------------- the engaged loop
  private lostStillT = 0;
  private behave(ctx: SimContext): void {
    this.notePlayerAttack(ctx);
    // (a meter: the longest she stands still, engaged, not knowing where he is — the stall the sense rule answers within 6 m)
    if (!this.perceived && Math.hypot(this.vel.x, this.vel.z) < 0.2) {
      this.lostStillT += ctx.dt;
      if (this.lostStillT > this.stats.lostStillMax) this.stats.lostStillMax = this.lostStillT;
    } else this.lostStillT = 0;
    // R3: her punish window — still and reachable; only her two-cut, after cutAfter of it, at a player in reach in front of
    // her who is not attacking
    if (this.windowOpen && ctx.time >= this.windowUntil - 1e-9) {
      // R4 (a): her window over, her next pattern comes sooner
      this.windowOpen = false;
      this.castCd = Math.min(this.castCd, TUNE.afterWindowCd);
    }
    if (ctx.time < this.windowUntil - 1e-9) {
      this.holdStill();
      const P = this.perceived;
      if (P) {
        this.wantYaw = yawToward(this.pos, P);
        const d = distXZ(this.pos, P);
        // SOL #440 (1): her counter's FIRST CUT lands no earlier than the opening's end (its tell starts that much before):
        // nothing of hers lands damage inside an opening
        const late = ctx.time >= Math.max(this.windowFrom + (this.windowUntil - this.windowFrom) * EMPRESS_AI.punish.cutAfter, this.windowUntil - EMPRESS.twoCut.telegraph) - 1e-9;
        const front = Math.abs(wrapAngle(yawToward(this.pos, P) - this.yaw)) <= (EMPRESS_AI.punish.frontDeg * Math.PI) / 180;
        if (late && front && this.grounded && d <= EMPRESS.twoCut.range && this.cutCd <= 0 && Math.abs(P.y - this.pos.y) < 1.2 && !this.playerAttacking(ctx)) this.startCut(ctx);
      }
      return;
    }
    if (this.dragon) return this.keepAway(ctx);
    if (!this.perceived) {
      // lost (phased / out of sight): ONE ring on his last known position, then hold the court centre, hovering low
      if (this.lastKnown && !this.lostRingDone) {
        if (this.castCd <= 0 && this.grounded && this.startCast(ctx, ['ring'], this.lastKnown)) {
          this.lostRingDone = true;
          return;
        }
        if (this.playerPhased(ctx)) {
          this.wantYaw = yawToward(this.pos, this.lastKnown); // waits for her cast to come round, facing the spot
          return;
        }
      }
      if (this.playerPhased(ctx)) {
        this.setAct('hover');
        return;
      }
      // merely out of sight (behind a pillar, over the wall): she goes to look, staying in her court
      if (this.lastKnown) {
        const g = { x: clamp(this.lastKnown.x, this.court.min.x + 1, this.court.max.x - 1), y: this.pos.y, z: clamp(this.lastKnown.z, this.court.min.z + 1, this.court.max.z - 1) };
        this.moveTo(ctx, g, EMPRESS.runSpeed * 0.6, 1.5);
      }
      return;
    }
    const P = this.perceived;
    const d = distXZ(this.pos, P);
    this.wantYaw = yawToward(this.pos, P);
    // (a meter) her longest stretch STANDING STILL in her move state while she sees him: started nothing (not in a punish window)
    // seen within the last half second: pinned in a corner her sight of him flickers (a wall's edge between eye and chest)
    if (this.seen) this.lastSeenT = ctx.time;
    const seenLately = this.seen || ctx.time - this.lastSeenT < EMPRESS_AI.stall.seenGrace;
    // (the idle meter: time she stays in her move state with him (lately) seen within stall.range m — the stand-off;
    // walking her band between casts (8–14 m out) is not idle, and neither speed nor position tells: pinned she jitters)
    if (seenLately && this.act === 'move' && d <= EMPRESS_AI.stall.range) {
      this.idleStillT += ctx.dt;
      if (this.idleStillT > this.stats.idleMax) this.stats.idleMax = this.idleStillT;
    } else this.idleStillT = 0;
    // THE IDLE ANSWER: stall.after s in her move state with him (lately) seen within stall.range m — in that time no cast
    // was open (he is under her minimum), no dash got her out (inside closeDash she tries one every step) and no hop —
    // she goes at him (her ordinary walk) and cuts at her two-cut's reach, its normal tell; never a cast under her minimum.
    // (A player she has not seen for seenGrace — behind a plinth — is the sense walk's, below, not this.)
    if (seenLately && this.act === 'move' && this.actT >= EMPRESS_AI.stall.after && d <= EMPRESS_AI.stall.range && this.grounded && Math.abs(P.y - this.pos.y) < 1.2) {
      if (d <= EMPRESS.twoCut.range - 0.2) {
        if (this.cutCd <= 0 && this.startCut(ctx)) {
          this.stats.idleAnswers++;
          return;
        }
      } else {
        this.moveTo(ctx, { x: P.x, y: this.pos.y, z: P.z }, EMPRESS.runSpeed * 0.6, EMPRESS.twoCut.range - 0.4, false);
        return;
      }
    }
    // SENSED, NOT SEEN (within senseR behind a solid): she comes round to him — no dash out to a band from which the same
    // solid would hide him again (a dash out, a walk in, a dash out: the loop the sense rule alone produced); once she
    // sees him her ordinary loop takes over
    if (!this.seen) {
      // ONE target: his sensed position (lastKnown follows the sense, so the two never disagree). Stuck — less than
      // senseProgress m closer in senseStallT s — she goes round the other way: a waypoint senseSideR m to one side of him,
      // across the line from her; one flip, then she holds that side until she sees him
      const sw = this.senseWalk;
      // a player who keeps a plinth between them (circling it) is not led round unanswered: once she has sensed him unseen
      // for senseRingAfter s, her ring goes on his sensed position whenever her cast is ready (her lost ring's answer, kept
      // up while she knows where he is)
      if (sw && ctx.time - sw.since >= EMPRESS_AI.senseRingAfter && this.castCd <= 0 && this.grounded && this.startCast(ctx, ['ring'], { x: P.x, y: P.y, z: P.z })) {
        this.sensedCast = true;
        return;
      }
      let goal = { x: P.x, y: this.pos.y, z: P.z };
      if (sw) {
        if (ctx.time - sw.at >= EMPRESS_AI.senseStallT) {
          if (sw.from - d < EMPRESS_AI.senseProgress && !sw.flipped) {
            if (sw.side === 0) sw.side = 1;
            else {
              sw.side = -sw.side;
              sw.flipped = true;
            }
          }
          sw.from = d;
          sw.at = ctx.time;
        }
        if (sw.side !== 0) {
          const ux = (this.pos.x - P.x) / (d || 1);
          const uz = (this.pos.z - P.z) / (d || 1);
          const w = { x: P.x - uz * sw.side * EMPRESS_AI.senseSideR, y: this.pos.y, z: P.z + ux * sw.side * EMPRESS_AI.senseSideR };
          if (distXZ(this.pos, w) > 1) goal = w;
        }
      }
      this.moveTo(ctx, goal, EMPRESS.runSpeed * 0.6, 1.5);
      return;
    }
    // R4: he closes within closeDash and her dash is ready → she dashes to her band first (her landing recovery is not
    // 'move': no dash out of it); only when he is on her before the dash is back does she cut
    if (this.grounded && d < EMPRESS.move.closeDash && this.dashCd <= 0 && this.tryDash(ctx, P, true)) return;
    // close in on her while she stands: the two-cut, then a dash away
    if (this.grounded && d <= EMPRESS.twoCut.range && this.cutCd <= 0 && Math.abs(P.y - this.pos.y) < 1.2) {
      if (this.startCut(ctx)) return;
    }
    if (this.dashAfterCut && this.dashCd <= 0) {
      this.dashAfterCut = false;
      if (this.tryDash(ctx, P, true)) return;
    }
    // on a pillar: leave when he stands on it with her (or she has stayed long enough and is not casting)
    if (this.onPillar) {
      this.pillarSince += ctx.dt;
      if ((Math.abs(P.y - this.pos.y) < 1 && d < 3.5) || this.pillarSince > EMPRESS_AI.pillarStay) {
        if (this.hopDown(ctx, P)) return;
      }
    }
    // cast when ready, in the band
    const answering = this.unreachT >= EMPRESS.unreach.answer;
    const fanReach = EMPRESS.fan.speed * EMPRESS_AI.bolt.life * 0.8;
    if (!this.perchTop && this.castCd <= 0 && this.grounded && (answering ? d <= fanReach : d >= EMPRESS.move.keepMin - 1 && d <= EMPRESS.move.keepMax + 6)) {
      const n = this.phase() === 2 ? 2 : 1;
      const patterns: Pattern[] = [];
      // an unreachable player is answered with the fan (it has the range; a line / ring needs him in her court)
      for (let i = 0; i < n; i++) patterns.push(answering ? 'fan' : this.pickPattern());
      if (n === 1 && !answering && TUNE.seqChance > 0 && this.rng.next() < TUNE.seqChance) patterns.splice(0, 1, 'line', 'ring');
      if (DRAGON.on && !answering && this.tryDragon(ctx, patterns[0], P)) return;
      if (this.startCast(ctx, patterns, P)) return;
    }
    if (answering) return; // she holds her ground and answers at range (no walking at a barrier)
    // keep the band (R4): he closes within closeDash → a dash to the best band point (a guard between them if one lives);
    // cornered (no dash) or every hopEvery s → a pillar hop
    this.sinceHop += ctx.dt;
    if (this.grounded && d < EMPRESS.move.closeDash && this.dashCd <= 0) {
      if (this.tryDash(ctx, P, true)) return;
      if (!this.onPillar && this.tryHop(ctx, P)) return;
    }
    if (this.grounded && !this.onPillar && this.dashCd <= 0 && this.sinceHop >= EMPRESS.move.hopEvery && this.tryHop(ctx, P)) return;
    if (this.onPillar) return;
    if (d < EMPRESS.move.keepMin || d > EMPRESS.move.keepMax) {
      const goal = this.bandPoint(ctx, P);
      if (goal) this.moveTo(ctx, goal, EMPRESS.runSpeed, 0.5, false);
      // pinned (a wall behind her, the water she will not wade at her side): no progress toward her band for
      // stuckDash s → she dashes out (a dash may skim the channel) or hops
      if (distXZ(this.pos, this.stuckFrom) > 0.4) {
        this.stuckFrom = { ...this.pos };
        this.stuckT = 0;
      } else this.stuckT += ctx.dt;
      if (this.stuckT >= EMPRESS.move.stuckDash && this.grounded && this.dashCd <= 0) {
        this.stuckT = 0;
        if (this.tryDash(ctx, P, true) || (!this.onPillar && this.tryHop(ctx, P))) return;
      }
    } else this.stuckT = 0;
    this.wantYaw = yawToward(this.pos, P);
  }

  /** A walkable point in her band from the player (toward where she stands), inside the court. */
  private bandPoint(ctx: SimContext, P: Vec3): Vec3 | null {
    const mid = (EMPRESS.move.keepMin + EMPRESS.move.keepMax) / 2;
    const base = yawOf({ x: this.pos.x - P.x, y: 0, z: this.pos.z - P.z });
    for (const off of [0, 30, -30, 60, -60, 90, -90, 120, -120, 180]) {
      const f = forwardFromYaw(base + deg(off));
      const g = { x: P.x + f.x * mid, y: 0, z: P.z + f.z * mid };
      if (!this.insideCourt(g, 1)) continue;
      g.y = ctx.physics.groundHeight(g.x, g.z, this.pos.y + 1).y;
      if (Math.abs(g.y - this.pos.y) > 1 || this.wet(ctx, g)) continue;
      return g;
    }
    return null;
  }

  // ---------------------------------------------------------------- the meteor
  /** METEOR: the static top he stands on (grounded on it), ≥ minRise over her floor, inside her walls; else null. */
  /** SOL #440 (2): the meteor's hurt test — `a`'s FEET CENTRE strictly inside `box` in plan (the published, grown mark),
   *  its feet at the top's height (± tolerance). */
  private feetIn(a: Actor, box: Box3, top: number, below: number, above: number): boolean {
    const b = a.bounds();
    const x = (b.min.x + b.max.x) / 2, z = (b.min.z + b.max.z) / 2;
    if (x <= box.min.x || x >= box.max.x || z <= box.min.z || z >= box.max.z) return false;
    return b.min.y >= top - below && b.min.y <= top + above;
  }
  /** METEOR: the static top he stands on — any part of his footprint resting on it — ≥ minRise over her floor, inside her
   *  walls; else null. (The mark, the blast and the burn use the same footprint test.) */
  private playerTop(ctx: SimContext): { box: Box3; top: number } | null {
    const p = ctx.player;
    if (!p || !p.alive() || !this.engaged) return null;
    const floorY = this.court.min.y + 0.5;
    const feetY = p.bounds().min.y;
    if (feetY - floorY < METEOR.minRise) return null;
    // inside her walls: her fort's sealInside if set, else her courtyard, grown by the band to her walls (2 m)
    const fb = this.fortSeal ?? this.court;
    if (p.pos.x < fb.min.x - METEOR.walls || p.pos.x > fb.max.x + METEOR.walls || p.pos.z < fb.min.z - METEOR.walls || p.pos.z > fb.max.z + METEOR.walls) return null;
    const pb = p.bounds();
    let best: { box: Box3; top: number } | null = null;
    let bestArea = 0;
    for (const s of ctx.level.solids) {
      const b = s.box;
      if (Math.abs(b.max.y - feetY) > 0.12) continue;
      const ox = Math.min(b.max.x, pb.max.x) - Math.max(b.min.x, pb.min.x);
      const oz = Math.min(b.max.z, pb.max.z) - Math.max(b.min.z, pb.min.z);
      if (ox <= 0 || oz <= 0) continue;
      if (ox * oz > bestArea) {
        bestArea = ox * oz;
        best = { box: b, top: b.max.y };
      }
    }
    return best;
  }
  private perchStep(ctx: SimContext): void {
    this.perchTop = this.engaged && !this.dead ? this.playerTop(ctx) : null;
    if (this.perchTop) this.campT += ctx.dt;
    else if (this.campT > 0) this.campT = Math.max(0, this.campT - ctx.dt);
  }
  private meteorStep(ctx: SimContext): void {
    if (this.meteor && ctx.time >= this.meteor.impactAt - 1e-9) this.meteorImpact(ctx);
    this.burnStep(ctx);
    const P = ctx.player;
    if (!this.perchTop || this.meteor || !P || !this.engaged || this.dead) return;
    if (this.dragon) return; // (one fire at a time: his camp timer runs on)
    if (this.campT < METEOR.camp - 1e-9 || ctx.time < this.nextMeteorAt - 1e-9) return;
    if (this.act !== 'move' || !this.grounded || this.levH > 0) return;
    if (ctx.time < this.windowUntil - 1e-9) return; // SOL #440 (third read, 1): no meteor is cast inside an opening (it would land in it)
    // the mark: the top's footprint (clipped to a square round him on a long top) at its surface
    const b = this.perchTop.box;
    const y = this.perchTop.top;
    // the WHOLE top; on a long top (a wall top) a stretch along it he cannot sprint out of in the warning
    const lx = b.max.x - b.min.x > METEOR.long;
    const lz = b.max.z - b.min.z > METEOR.long;
    const box: Box3 = {
      min: { x: lx ? Math.max(b.min.x, P.pos.x - METEOR.chase) : b.min.x, y, z: lz ? Math.max(b.min.z, P.pos.z - METEOR.chase) : b.min.z },
      max: { x: lx ? Math.min(b.max.x, P.pos.x + METEOR.chase) : b.max.x, y, z: lz ? Math.min(b.max.z, P.pos.z + METEOR.chase) : b.max.z },
    };
    const a = { x: (box.min.x + box.max.x) / 2, y, z: (box.min.z + box.max.z) / 2 };
    const tellId = this.newTell(ctx, METEOR.warn);
    // SOL #440 (2): the published mark IS the feet-centre hurt footprint — the top grown by his body's half-width (a body
    // overlapping the top in plan has its feet centre inside the grown box, exactly; the blast and the burn test the feet
    // centre against it)
    const hb = P.bounds();
    const hx = (hb.max.x - hb.min.x) / 2, hz = (hb.max.z - hb.min.z) / 2;
    const hurt: Box3 = { min: { x: box.min.x - hx, y, z: box.min.z - hz }, max: { x: box.max.x + hx, y, z: box.max.z + hz } };
    this.meteor = { box, hurt, a, impactAt: ctx.time + METEOR.warn, tellId };
    this.stats.meteors++;
    ctx.events.emit('groundTell', { ownerId: this.id, kind: 'meteor', a: { ...a }, box: { min: { ...hurt.min }, max: { ...hurt.max } }, from: { x: this.pos.x, y: this.pos.y + 6, z: this.pos.z }, duration: METEOR.warn, startTime: ctx.time, burnFor: METEOR.burn, dangerStart: METEOR.warn, hurtHeight: EMPRESS_AI.hurtHeight, tellId, litEvent: true }); // (EMPRESS-FAIR: its impact is its danger start and is full height (2 m over the top, its own rule); `hurtHeight` is the BURN's: low fire on the struck top's surface)
  }
  private meteorImpact(ctx: SimContext): void {
    const m = this.meteor!;
    this.meteor = null;
    this.litTell(ctx, m.tellId);
    this.nextMeteorAt = ctx.time + METEOR.every;
    const c = { x: (this.court.min.x + this.court.max.x) / 2, z: (this.court.min.z + this.court.max.z) / 2 };
    for (const a of [...ctx.actors]) {
      if (a.faction === 'enemy' || !a.alive()) continue;
      if (!this.feetIn(a, m.hurt, m.a.y, 0.2, METEOR.blastUp)) continue;
      const bb = a.bounds();
      const feet = { x: (bb.min.x + bb.max.x) / 2, y: bb.min.y, z: (bb.min.z + bb.max.z) / 2 };
      // knocked off toward her court's centre: the blow comes from the far side
      const dx = c.x - feet.x;
      const dz = c.z - feet.z;
      const l = Math.hypot(dx, dz) || 1;
      const from = { x: feet.x - (dx / l) * 1.0, y: feet.y, z: feet.z - (dz / l) * 1.0 };
      // the shove grows with how far he stands from the top's edge that way (a ray from his feet to the box's boundary)
      const ux = dx / l;
      const uz = dz / l;
      const tx = ux > 1e-9 ? (m.box.max.x - feet.x) / ux : ux < -1e-9 ? (m.box.min.x - feet.x) / ux : Infinity;
      const tz = uz > 1e-9 ? (m.box.max.z - feet.z) / uz : uz < -1e-9 ? (m.box.min.z - feet.z) / uz : Infinity;
      const toEdge = Math.max(0, Math.min(tx, tz));
      const knock = Math.min(METEOR.knockMax, METEOR.knock + METEOR.knockPerM * toEdge);
      if (a === ctx.player && this.openingActive(ctx.time)) continue; // (SOL #440, third read: openingActive gates every damage source of hers)
      const r = deliverHit(ctx, a, makeHit(this, a, { kind: 'enemyFire', damage: METEOR.damage, knockback: knock, lift: METEOR.lift, from, pos: { ...feet } }));
      if (r.applied) this.stats.meteorHits++;
    }
    // the struck footprint burns — exactly the marked box at its height, nothing else (not a disc: a disc reached a second
    // ledge beside it); her own ticks, not a fire-field patch
    this.burningTop = { box: m.hurt, until: ctx.time + METEOR.burn, tellId: m.tellId };
    // SOL #440 (1): the meteor resolves at its impact: her opening follows (once her feet are on the floor), as after every cast
    // — opened HERE, on the impact step, before her behaviour can choose another action this step (Sol's re-read: she began
    // rising on the impact tick and the opening came 1.90 s later)
    this.resolve = { at: ctx.time, fan: false };
    this.updateWindow(ctx);
    this.burnOn.clear();
  }
  private burnStep(ctx: SimContext): void {
    const bt = this.burningTop;
    if (!bt) return;
    if (ctx.time >= bt.until - 1e-9) {
      this.endTell(ctx, bt.tellId); // (already ended on the step before, when that step knew it was the last)
      this.burningTop = null;
      this.burnOn.clear();
      return;
    }
    for (const a of [...ctx.actors]) {
      if (a.faction === 'enemy' || !a.alive()) continue;
      // (her own zone, bound to the struck box's footprint and its top's plane: feet within hurtHeight of that top — a jump
      // on it clears it; the floor beside or under it is never burned)
      if (!this.feetIn(a, bt.box, bt.box.max.y, 0.12, EMPRESS_AI.hurtHeight)) {
        this.burnOn.delete(a.id);
        continue;
      }
      let st = this.burnOn.get(a.id);
      if (!st) this.burnOn.set(a.id, (st = { next: ctx.time + METEOR.burnGrace }));
      if (ctx.time < st.next - 1e-9) continue;
      if (!this.admitBurn(ctx, a)) continue; // her one admission rule (no two hits on him within 0.25 s): retried next step
      st.next = ctx.time + 1.0;
      const bb = a.bounds();
      deliverHit(ctx, a, makeHit(this, a, { kind: 'enemyFire', damage: 1, knockback: 0, pos: { x: (bb.min.x + bb.max.x) / 2, y: bb.min.y, z: (bb.min.z + bb.max.z) / 2 } }));
    }
    // the next step (at ctx.time + ctx.dt: the sim advances by this step's own dt) expires it: THIS was its last possible
    // tick — its end now, after this step's damage check
    // (and it is RETIRED on this step, after its damage checks: the next step would only expire it, with no check)
    if (this.burningTop === bt && ctx.time + ctx.dt >= bt.until - 1e-9) {
      this.endTell(ctx, bt.tellId);
      this.burningTop = null;
      this.burnOn.clear();
    }
  }
  /** METEOR (tests / bench): the pending mark, the camp timer. */
  meteorState(): { box: Box3; impactAt: number } | null {
    return this.meteor ? { box: this.meteor.box, impactAt: this.meteor.impactAt } : null;
  }
  campTime(): number {
    return this.campT;
  }

  private insideCourt(p: { x: number; z: number }, margin: number): boolean {
    return p.x >= this.court.min.x + margin && p.x <= this.court.max.x - margin && p.z >= this.court.min.z + margin && p.z <= this.court.max.z - margin;
  }

  private moveTo(ctx: SimContext, goal: Vec3, speed: number, arrive: number, face = true) {
    const r = this.steer.seek(ctx.physics, { pos: this.pos, vel: this.vel, grounded: this.grounded }, goal, speed, arrive, ctx.dt);
    this.wish = { x: this.steer.wish.x, z: this.steer.wish.z };
    // never into her own fire or a hazard (step-by-step check)
    const nx = this.pos.x + this.wish.x * ctx.dt * 3;
    const nz = this.pos.z + this.wish.z * ctx.dt * 3;
    if (this.fire!.burns(ctx, { x: nx, y: this.pos.y, z: nz }, 'player') && !this.fire!.burns(ctx, this.pos, 'player')) this.wish = { x: 0, z: 0 };
    if (face && this.steer.moveYaw !== null) this.wantYaw = this.steer.moveYaw;
    return r;
  }

  // ---------------------------------------------------------------- dash (kinematic, sub-stepped, validated)
  /** Is a body free / supported / safe with its feet at `p` (`from` = where it stands now)? */
  private footSafe(ctx: SimContext, p: Vec3, fromY: number): boolean {
    const phys = ctx.physics;
    const g = phys.groundHeight(p.x, p.z, fromY + MOVE.stepHeight + 0.05);
    if (fromY - g.y > 0.6 || g.y - fromY > MOVE.stepHeight) return false; // ledge-safe: no drop, no climb
    const feet = { x: p.x, y: g.y, z: p.z };
    if (!phys.isFree(this.standBox({ x: p.x, y: g.y, z: p.z }))) return false;
    if (onCap(phys, feet, R, H)) return false; // (#470: the full footprint on a slideTop cap — the shared probe, not the centre sample)
    if (hazardAt(phys, feet)) return false;
    // never INTO her own fire (standing in it already — after a cast at a player beside her — she may dash out through it)
    if (this.fire!.burns(ctx, feet, 'player') && !this.fire!.burns(ctx, this.pos, 'player')) return false;
    if (!this.insideCourt(p, R + 0.2)) return false;
    // no bodies
    for (const a of ctx.actors) {
      if (a === this || !a.alive()) continue;
      const b = a.bounds();
      if (p.x + R > b.min.x && p.x - R < b.max.x && p.z + R > b.min.z && p.z - R < b.max.z && g.y + H > b.min.y && g.y < b.max.y) return false;
    }
    return true;
  }

  /** The farthest safe point ≤ distance along `dir` (sub-steps), or null if < 3 m. */
  private dashReach(ctx: SimContext, dir: Vec3, distance: number): Vec3 | null {
    let ok: Vec3 | null = null;
    let y = this.pos.y;
    for (let s = EMPRESS_AI.dashSub; s <= distance + 1e-6; s += EMPRESS_AI.dashSub) {
      const p = { x: this.pos.x + dir.x * s, y, z: this.pos.z + dir.z * s };
      if (!this.footSafe(ctx, p, y)) break;
      y = ctx.physics.groundHeight(p.x, p.z, y + MOVE.stepHeight + 0.05).y;
      if (!this.wet(ctx, { x: p.x, y, z: p.z })) ok = { x: p.x, y, z: p.z }; // she may skim water, never end in it
    }
    return ok && distXZ(ok, this.pos) >= 3 ? ok : null;
  }

  private tryDash(ctx: SimContext, P: Vec3, away: boolean): boolean {
    const base = away ? yawOf({ x: this.pos.x - P.x, y: 0, z: this.pos.z - P.z }) : yawToward(this.pos, P);
    let best: Vec3 | null = null;
    let bestScore = -Infinity;
    const guards = ctx.actors.filter((a) => a !== this && a.alive() && isEnemyActor(a) && a.groupId === this.groupId);
    for (let k = 0; k < 16; k++) {
      const off = k * 22.5 > 180 ? k * 22.5 - 360 : k * 22.5;
      const dir = forwardFromYaw(base + deg(off));
      const to = this.dashReach(ctx, dir, EMPRESS.dash.distance);
      if (!to) continue;
      const d = distXZ(to, P);
      // a guard roughly between the player and her new spot
      const between = guards.some((g) => {
        const dx = to.x - P.x;
        const dz = to.z - P.z;
        const l2 = dx * dx + dz * dz || 1;
        const t = ((g.pos.x - P.x) * dx + (g.pos.z - P.z) * dz) / l2;
        return t > 0.15 && t < 0.9 && segDistXZ(P, to, g.pos) < EMPRESS_AI.guardBetween;
      });
      const inBand = d >= EMPRESS.move.keepMin && d <= EMPRESS.move.keepMax;
      const score = -Math.abs(d - (EMPRESS.move.keepMin + EMPRESS.move.keepMax) / 2) + (inBand ? 2 : 0) + (between ? 3 : 0) - Math.abs(off) * 0.004;
      if (score > bestScore) {
        bestScore = score;
        best = to;
      }
    }
    if (!best) return false;
    this.dashFrom = { ...this.pos };
    this.dashTo = best;
    this.dashCd = EMPRESS.dash.cooldown;
    this.stats.dashes++;
    this.setAct('dash');
    return true;
  }

  private dashStep(ctx: SimContext): void {
    const t = clamp(this.actT / EMPRESS.dash.time, 0, 1);
    const from = this.dashFrom!;
    const to = this.dashTo!;
    const next = { x: from.x + (to.x - from.x) * t, y: 0, z: from.z + (to.z - from.z) * t };
    next.y = ctx.physics.groundHeight(next.x, next.z, this.pos.y + MOVE.stepHeight + 0.05).y;
    // re-validated every step: a body stepping into the path stops the dash there
    if (!this.footSafe(ctx, next, this.pos.y)) {
      this.setAct('move');
      return;
    }
    this.vel = { x: (next.x - this.pos.x) / ctx.dt, y: 0, z: (next.z - this.pos.z) / ctx.dt };
    this.pos = next;
    this.supportY = next.y;
    this.wantYaw = yawOf({ x: to.x - from.x, y: 0, z: to.z - from.z });
    if (t >= 1 - 1e-9) {
      this.vel = { x: 0, y: 0, z: 0 };
      this.setAct('move');
    }
  }

  // ---------------------------------------------------------------- pillar hops
  private pillars(ctx: SimContext): Box3[] {
    return ctx.level.solids.filter((s) => s.tag === 'crimson-pillar').map((s) => s.box);
  }

  private tryHop(ctx: SimContext, P: Vec3): boolean {
    let best: Vec3 | null = null;
    let bestScore = -Infinity;
    for (const b of this.pillars(ctx)) {
      const top = { x: (b.min.x + b.max.x) / 2, y: b.max.y, z: (b.min.z + b.max.z) / 2 };
      // optional: only tops ≤ hopMaxRise above her with room to stand (the arena's 8 m kick-pair pillars never qualify)
      if (top.y - this.pos.y > EMPRESS.move.hopMaxRise || b.max.x - b.min.x < 1.0 || b.max.z - b.min.z < 1.0) continue;
      const d = distXZ(top, this.pos);
      if (d > EMPRESS_AI.hopRange || d < 1.5) continue;
      const dp = distXZ(top, P);
      if (dp < 4 || dp > EMPRESS.move.keepMax + 4) continue; // away from him (a pillar top is out of his sword reach anyway)
      if (!ctx.physics.isFree(bodyBox({ pos: { ...top, y: top.y + 0.05 }, radius: R, height: H - 0.1 }))) continue;
      if (onCap(ctx.physics, top, R, H)) continue; // (#470: the full footprint on a slideTop cap — the shared probe, not the centre sample)
      const score = -d * 0.3 - Math.abs(dp - (EMPRESS.move.keepMin + EMPRESS.move.keepMax) / 2) * 0.5;
      if (score > bestScore) {
        bestScore = score;
        best = top;
      }
    }
    if (!best) return false;
    return this.startHop(best);
  }

  private hopDown(ctx: SimContext, P: Vec3): boolean {
    const base = yawOf({ x: this.pos.x - P.x, y: 0, z: this.pos.z - P.z });
    for (const off of [0, 45, -45, 90, -90, 135, -135, 180]) {
      const f = forwardFromYaw(base + deg(off));
      for (const r of [4, 3, 2]) {
        const g = { x: this.pos.x + f.x * r, y: 0, z: this.pos.z + f.z * r };
        if (!this.insideCourt(g, 1)) continue;
        g.y = ctx.physics.groundHeight(g.x, g.z, this.pos.y - 0.5).y;
        if (this.pos.y - g.y < 1) continue;
        if (hazardAt(ctx.physics, g) || this.wet(ctx, g) || this.fire!.burns(ctx, g, 'player')) continue;
        if (!ctx.physics.isFree(this.standBox(g))) continue;
        if (onCap(ctx.physics, g, R, H)) continue; // (#470: the full footprint on a slideTop cap — the shared probe, not the centre sample)
        return this.startHop(g);
      }
    }
    return false;
  }

  private startHop(to: Vec3): boolean {
    this.hopFrom = { ...this.pos };
    this.hopTo = { ...to };
    this.dashCd = EMPRESS.dash.cooldown;
    this.stats.hops++;
    this.sinceHop = 0;
    this.setAct('hop');
    this.emitJump = true;
    return true;
  }
  private emitJump = false;

  private hopStep(ctx: SimContext): void {
    if (this.emitJump) {
      this.emitJump = false;
      ctx.events.emit('jump', { id: this.id, pos: { ...this.pos }, kind: 'ground' });
    }
    const t = clamp(this.actT / EMPRESS_AI.hopTime, 0, 1);
    const a = this.hopFrom!;
    const b = this.hopTo!;
    const next = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t + EMPRESS_AI.hopArc * 4 * t * (1 - t), z: a.z + (b.z - a.z) * t };
    // B5: every step — the next pose AND the landing (against the solids and bodies as they are NOW: a dynamic solid or a
    // body arriving there) — else she falls from where she is
    if (!this.bodyFree(ctx, next, 0) || !this.bodyFree(ctx, b, 0)) {
      this.setAct('move');
      this.grounded = false;
      this.vel = { x: 0, y: 0, z: 0 };
      return;
    }
    this.vel = { x: (next.x - this.pos.x) / ctx.dt, y: (next.y - this.pos.y) / ctx.dt, z: (next.z - this.pos.z) / ctx.dt };
    this.pos = next;
    if (t >= 1 - 1e-9) {
      this.pos = { ...b };
      this.vel = { x: 0, y: 0, z: 0 };
      if (arriveOnCap(ctx.physics, b.x, b.y, b.z, R, H)) {
        // (#470 gate B) the hop's landing is on a slideTop cap (moved under it after take-off): handed off — not grounded,
        // no `land`, not on a pillar; she falls from here and her NOTREE shed (the shared exit, home if boxed in) takes her
        this.grounded = false;
        this.setAct('move');
        return;
      }
      this.supportY = b.y;
      this.grounded = true;
      this.onPillar = b.y > ctx.physics.terrainHeight(b.x, b.z) + 1;
      this.pillarSince = 0;
      ctx.events.emit('land', { id: this.id, pos: { ...this.pos }, impact: 4 });
      this.setAct('move');
    }
  }

  // ---------------------------------------------------------------- casts
  /** Tests / POC: always want this pattern (it still falls back to the fan when refused). */
  force: Pattern | null = null;

  private pickPattern(): Pattern {
    if (this.force) return this.force;
    const order: Pattern[] = ['fan', 'line', 'ring'];
    const p = order[(this.nextPattern + (this.rng.chance(0.35) ? 1 : 0)) % 3];
    this.nextPattern = (order.indexOf(p) + 1) % 3;
    return p;
  }

  /** The burning discs a pattern would add (for the cap and the path rule), around the player's position. */
  private patternDiscs(pattern: Pattern, P: Vec3): { pos: Vec3; r: number }[] {
    if (pattern === 'fan') {
      const out: { pos: Vec3; r: number }[] = [];
      const base = yawToward(this.pos, P);
      const d = distXZ(this.pos, P);
      for (let i = 0; i < EMPRESS.fan.bolts; i++) {
        const y = base + deg(-EMPRESS.fan.spreadDeg / 2 + (EMPRESS.fan.spreadDeg * i) / (EMPRESS.fan.bolts - 1));
        const f = forwardFromYaw(y);
        out.push({ pos: { x: this.pos.x + f.x * (d + 1.5), y: P.y, z: this.pos.z + f.z * (d + 1.5) }, r: TUNE.fanPatch });
      }
      return out;
    }
    if (pattern === 'line') {
      const { a, b } = this.lineThrough(P);
      const out: { pos: Vec3; r: number }[] = [];
      if (distXZ(a, b) < 0.05) return [{ pos: { ...P }, r: EMPRESS.line.halfWidth }];
      const len = distXZ(a, b);
      const n = Math.max(1, Math.ceil(len / EMPRESS_AI.lineSpacing));
      for (let i = 0; i <= n; i++) out.push({ pos: { x: a.x + ((b.x - a.x) * i) / n, y: P.y, z: a.z + ((b.z - a.z) * i) / n }, r: EMPRESS.line.halfWidth });
      return out;
    }
    return [{ pos: { ...P }, r: EMPRESS_AI.ringCentrePatch }];
  }

  /** The line wall through P, perpendicular to her → P, clipped to the court AND at the first solid either side (B3: a
   *  wall or a partition stops it — it never burns or hits through one). */
  private lineThrough(P: Vec3, ctx?: SimContext): { a: Vec3; b: Vec3 } {
    const toP = yawOf({ x: P.x - this.pos.x, y: 0, z: P.z - this.pos.z });
    const side = forwardFromYaw(toP + Math.PI / 2);
    const half = EMPRESS.line.length / 2;
    const phys = ctx?.physics ?? this.phys;
    const clip = (sgn: number) => {
      let last = { x: P.x, y: P.y, z: P.z };
      for (let k = 0.1; k <= half + 1e-6; k += 0.1) {
        const q = { x: P.x + side.x * k * sgn, y: P.y, z: P.z + side.z * k * sgn };
        if (!this.insideCourt(q, 0.2)) break;
        if (phys && !phys.isFree({ min: { x: q.x - 0.05, y: P.y + 0.25, z: q.z - 0.05 }, max: { x: q.x + 0.05, y: P.y + 1.2, z: q.z + 0.05 } })) {
          // back off the wall by the line's half-width so its fire stays on this side
          const back = Math.max(0, k - EMPRESS.line.halfWidth);
          last = { x: P.x + side.x * back * sgn, y: P.y, z: P.z + side.z * back * sgn };
          break;
        }
        last = q;
      }
      return last;
    };
    return { a: clip(-1), b: clip(1) };
  }
  private phys: SimContext['physics'] | null = null;

  /** Coverage (fraction of the court floor) if `extra` discs were added to the burning patches. */
  private coverageWith(ctx: SimContext, extra: { pos: Vec3; r: number }[]): number {
    const zones = this.fire!.views().filter((z) => z.faction === 'enemy');
    const R0 = this.courtRect;
    let n = 0;
    let hit = 0;
    for (let x = R0.x0 + 0.5; x < R0.x1; x += 1)
      for (let z = R0.z0 + 0.5; z < R0.z1; z += 1) {
        n++;
        const w = ctx.physics.waterAt(x, z);
        if (w && w.depth > FIRE.waterDepth) continue;
        if (zones.some((p) => Math.hypot(x - p.pos.x, z - p.pos.z) <= p.radius) || extra.some((p) => Math.hypot(x - p.pos.x, z - p.pos.z) <= p.r)) hit++;
      }
    return n ? hit / n : 0;
  }

  /** Where she is reached on foot: under her while she levitates; on a pillar, its foot on P's side. */
  private reachPoint(ctx: SimContext, P: Vec3): Vec3 {
    const y = this.levH > 0 ? this.baseY : this.pos.y;
    if (!this.onPillar) return { x: this.pos.x, y, z: this.pos.z };
    const l = distXZ(P, this.pos) || 1;
    const dir = { x: (P.x - this.pos.x) / l, z: (P.z - this.pos.z) / l };
    for (let d = 0.6; d <= 4; d += 0.2) {
      const q = { x: this.pos.x + dir.x * d, y: 0, z: this.pos.z + dir.z * d };
      q.y = ctx.physics.groundHeight(q.x, q.z, y - 0.5).y;
      if (y - q.y > 1 && ctx.physics.isFree(bodyBox({ pos: { ...q, y: q.y + 0.05 }, radius: 0.35, height: 1.6 }))) return q;
    }
    return { x: this.pos.x, y, z: this.pos.z };
  }

  /** B3: the discs that may light at all — centre inside her court, on dry ground (water never burns), over no hazard. */
  private placeable(ctx: SimContext, discs: { pos: Vec3; r: number }[], keepWet = false): { pos: Vec3; r: number }[] {
    return discs.filter((d) => {
      if (!boxContains(this.court, { x: d.pos.x, y: clamp(d.pos.y, this.court.min.y, this.court.max.y), z: d.pos.z })) return false;
      if (!keepWet && this.wet(ctx, d.pos)) return false;
      const foot = { min: { x: d.pos.x - 0.3, y: d.pos.y - 0.2, z: d.pos.z - 0.3 }, max: { x: d.pos.x + 0.3, y: d.pos.y + 1.6, z: d.pos.z + 0.3 } };
      return !ctx.physics.inZone(foot, 'killVolume') && !ctx.physics.inZone(foot, 'deepWater');
    });
  }

  /** Points just outside new + existing fire round P (8 directions, inside the court, on free ground). */
  private escapePoints(ctx: SimContext, P: Vec3, inFire: (q: Vec3) => boolean): Vec3[] {
    const out: Vec3[] = [];
    for (let k = 0; k < 8; k++) {
      const f = forwardFromYaw((k * Math.PI) / 4);
      for (let d = 0.25; d <= 8; d += 0.25) {
        const q = { x: P.x + f.x * d, y: 0, z: P.z + f.z * d };
        if (!this.insideCourt(q, 0.4)) break;
        q.y = ctx.physics.groundHeight(q.x, q.z, P.y + 0.6).y;
        if (!ctx.physics.isFree(bodyBox({ pos: { ...q, y: q.y + 0.3 }, radius: 0.35, height: 1.3 }))) break;
        if (!inFire(q)) {
          out.push({ x: q.x + f.x * 0.3, y: q.y, z: q.z + f.z * 0.3 });
          break;
        }
      }
    }
    return out;
  }

  /**
   * B3 ADMISSION of new fire (`discs`, already placeable) with the player at P: under the burn cap, and a player-wide,
   * supported, unburnt route (firepath.ts: validated edges, solids / hazards / water-as-hazard block) from where the
   * player can stand to where she is reached. P standing in the new or existing fire → the escape points round him:
   * `strict` (deciding a cast) needs EVERY side he may step to connected; at the moment of ignition (`strict` false) one
   * side is enough (he stands where he stands). An unreachable player (B6) has no route to keep open: cap only.
   */
  private admitFire(ctx: SimContext, discs: { pos: Vec3; r: number }[], P: Vec3, strict: boolean): boolean {
    if (!discs.length) return false;
    if (this.coverageWith(ctx, discs) > EMPRESS.maxBurnFrac) return false;
    if (this.unreachT >= EMPRESS.unreach.answer) return true;
    return this.routeOut(ctx, discs, P, strict);
  }

  /**
   * The route rule (shared firepath: validated player-wide edges; solids, drops, hazards, other fire and the new discs
   * block; fire already under his feet may be walked out of): from the player at P to where she is reached, inside her
   * COURT (nothing outside it counts). P inside the NEW fire → from the escape points round him (strict: every side he
   * may step to; else one).
   */
  private routeOut(ctx: SimContext, discs: { pos: Vec3; r: number }[], P: Vec3, strict: boolean): boolean {
    const o: FirePathOptions = { rect: this.courtRect, cell: EMPRESS_AI.firePathCell, candidates: discs.map((d) => ({ pos: d.pos, radius: d.r })) };
    const inNew = (q: Vec3) => discs.some((d) => Math.hypot(q.x - d.pos.x, q.z - d.pos.z) <= d.r + 0.35);
    const inFire = (q: Vec3) => inNew(q) || this.fire!.burns(ctx, q, 'player');
    // where she is reached: under / beside her — or, when that spot itself burns (her bolts landed round them both, or
    // she stands in her own patch), the edge of that fire next to her
    const at = this.reachPoint(ctx, P);
    const goals = inFire(at) ? this.escapePoints(ctx, at, inFire) : [at];
    if (!goals.length) return false;
    // he is not in the new fire: one flood from where he stands (his own burning ground may be walked out of)
    if (!inNew(P)) {
      const flood = fireReachFrom(ctx, P, o);
      return goals.some((g) => flood.reaches(g));
    }
    // he stands in it: ONE flood from where she is reached answers every side he may step to (the escape points are
    // outside all fire by construction, so the start-patch rule is not needed at their end)
    const outs = this.escapePoints(ctx, P, inFire);
    if (!outs.length) return false;
    const flood = fireReachFrom(ctx, goals[0], o);
    return strict ? outs.every((q) => flood.reaches(q)) : outs.some((q) => flood.reaches(q));
  }

  /** Tests: is there a route for the player at P to her with `extra` discs burning too (the ignition-time rule)? */
  pathExists(ctx: SimContext, extra: { pos: Vec3; r: number }[], P: Vec3): boolean {
    return this.routeOut(ctx, extra, P, false);
  }

  /** Can this pattern be cast now: P in her court (line / ring), placeable, under the burn cap, every way out kept? */
  private choose(ctx: SimContext, wanted: Pattern, P: Vec3): Pattern | null {
    const order: Pattern[] = wanted === 'fan' ? ['fan'] : [wanted, 'fan'];
    for (const p of order) {
      if (p !== 'fan' && !this.insideCourt(P, 0)) {
        this.lastChoice = { wanted, chosen: null, reason: `${p}: target outside her court` };
        continue;
      }
      const placed = this.placeable(ctx, this.patternDiscs(p, P), true);
      if (p !== 'fan' && !placed.length) {
        this.lastChoice = { wanted, chosen: null, reason: `${p}: nowhere to burn` };
        continue;
      }
      // water never burns: the wet discs of a line / ring are cast (harmless there), only the dry ones are admitted
      const discs = placed.filter((d) => !this.wet(ctx, d.pos));
      if (this.coverageWith(ctx, discs) > EMPRESS.maxBurnFrac) {
        this.lastChoice = { wanted, chosen: null, reason: `${p}: burn cap` };
        continue;
      }
      // the fan's patches are admitted one by one where they land (B3); a line / ring is decided whole, strictly
      if (p !== 'fan' && discs.length && !this.admitFire(ctx, discs, P, true)) {
        this.lastChoice = { wanted, chosen: null, reason: `${p}: would cut the path` };
        continue;
      }
      this.lastChoice = { wanted, chosen: p, reason: p === wanted ? 'ok' : `fallback (${wanted} refused)` };
      return p;
    }
    return null;
  }

  private castTarget: Vec3 | null = null;
  private stuckFrom: Vec3 = { x: 0, y: 0, z: 0 };
  private stuckT = 0;

  /** Start a levitation that casts `patterns` (back to back) at `P`. False (and a short hold) if nothing may be cast. */
  private startCast(ctx: SimContext, patterns: Pattern[], P: Vec3): boolean {
    this.sensedCast = false;
    const first = this.choose(ctx, patterns[0], P);
    if (!first) {
      this.stats.held++;
      this.castCd = 0.5;
      return false;
    }
    // the squad's slash spacing: reserve where the first pattern lands
    const charge = this.phase() === 2 ? 1.6 : EMPRESS.levitate.charge;
    const landAt = ctx.time + EMPRESS.levitate.rise + charge + this.landDelay(first, P);
    if (!this.mayLand('cast', landAt - 0.05, landAt + 0.05)) {
      this.castCd = 0.3;
      return false;
    }
    this.land('cast', landAt - 0.05, landAt + 0.05);
    this.castQueue = [first, ...patterns.slice(1)];
    this.castTarget = { ...P };
    this.shurikenHits = 0;
    this.baseY = this.pos.y;
    // B5: the rise is SWEPT — the highest hover reachable without her body touching a solid on the way up (a slab
    // between her and the full height caps the hover under it; a ceiling likewise)
    let h = 0;
    for (let y = 0.05; y <= EMPRESS.levitate.height + 1e-6; y += 0.05) {
      if (!ctx.physics.isFree(this.standBox({ x: this.pos.x, y: this.baseY + y, z: this.pos.z }))) break;
      h = y;
    }
    this.levTarget = h;
    this.charge = charge;
    this.recast = false;
    this.riseDone = false;
    this.holdCue = false;
    this.setAct('rise');
    // the rise starts this step; the release is committed one step after the charge completes (B4): rise + charge
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'fire', duration: EMPRESS.levitate.rise + charge });
    return true;
  }
  private levTarget = 0;
  /** Phase two: the levitation's second pattern is charging (its `charge` restarts from 0). */
  private recast = false;
  /** E7: a hold of this charge has been announced (enemyTelegraph re-sent). */
  private holdCue = false;
  private riseDone = false;
  /** The hover height she descends from (the descent's ease starts there). */
  private charge = 0;

  private landDelay(p: Pattern, P: Vec3): number {
    if (p === 'fan') return distXZ(this.pos, P) / EMPRESS.fan.speed;
    if (p === 'line') return EMPRESS.line.telegraph;
    return EMPRESS.ring.closeTime * (1 - 0.8 / EMPRESS.ring.outer);
  }

  private castStep(ctx: SimContext): void {
    const lev = EMPRESS.levitate;
    // the frame the rise completes is still a RISING frame (vel.y > 0); the hold starts on the next (its clock as if it
    // had begun at the completion, so the release timing is unchanged)
    if (this.act === 'rise' && this.riseDone) {
      this.riseDone = false;
      this.setAct('charge');
      this.actT = ctx.dt;
    }
    if (this.act === 'rise') {
      const t = clamp(this.actT / lev.rise, 0, 1);
      const want = this.levTarget * (1 - (1 - t) * (1 - t));
      // swept per step: a body / solid moved over her stops the rise where she is (she hovers lower)
      if (this.bodyFree(ctx, { x: this.pos.x, y: this.baseY + want, z: this.pos.z }, 0)) this.levH = want;
      else this.levTarget = this.levH;
      if (t >= 1 - 1e-9) this.riseDone = true;
    } else if (this.act === 'charge') {
      // she tracks him while he is in her court (a player outside it is not a target for her line / ring)
      if (this.castTarget && this.perceived && this.insideCourt(this.perceived, 0)) this.castTarget = { ...this.perceived };
      if (this.castTarget) this.wantYaw = yawToward(this.pos, this.castTarget);
      // the release is DECIDED on the step before it is due and COMMITTED at the start of the next update (B4): a hit
      // that arrives during this step — a fourth shuriken on the release frame — breaks the cast before any fire leaves
      // R1: THE RING's WINDUP — the last ringWindup s of her charge. Looked for once: if the pattern she would release now is
      // her ring (and nothing blocks a release), its centre is fixed, its band published as a warning, and it lights at
      // the end of the windup. Otherwise the decision waits for the charge's end as before (a ring decided there still
      // gets its full windup from then).
      if (!this.pendingRelease && !this.windupLooked && this.actT >= this.charge - EMPRESS_AI.ringWindup - 1e-9) {
        this.windupLooked = true;
        if (this.secondHeld && !this.guardStriking(ctx) && this.castQueue.length) {
          const aim = this.airAim(ctx);
          const pat0 = this.castQueue[0];
          const at = aim ? aim.P : { ...(this.castTarget ?? this.pos) };
          const pat = aim ? (aim.under ? (this.choose(ctx, 'ring', aim.P) ?? 'fan') : (this.choose(ctx, pat0, aim.P) ?? 'fan')) : pat0;
          if (pat === 'ring') {
            this.castQueue.shift();
            this.warnRing(ctx, at);
          }
        }
      }
      if (!this.pendingRelease && this.actT >= this.charge - 1e-9) {
        // R2: never release while a guard's strike is about to land, or without the second token — keep charging, ≤ +0.8 s
        const late = this.actT - this.charge;
        const blocked = !this.secondHeld || this.guardStriking(ctx);
        const cue = (duration: number) => ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { x: this.pos.x, y: this.baseY, z: this.pos.z }, kind: 'fire', duration });
        // E7: the cue follows the guard lock — a hold re-announces the latest release, a release after a hold says
        // "next step", a cancel ends it (duration 0)
        if (blocked && !this.holdCue && late < EMPRESS.timing.releaseHoldMax - 1e-9) {
          this.holdCue = true;
          cue(EMPRESS.timing.releaseHoldMax - late);
        }
        if (blocked && late >= EMPRESS.timing.releaseHoldMax - 1e-9) {
          cue(0);
          // (b) the hold timed out without the lock: the cast is CANCELLED (no fire without the second token)
          this.stats.releaseCancelled++;
          this.castQueue = [];
          this.unland('cast');
          this.castCd = 1.0;
          this.setAct('descend');
          this.descendStep(ctx);
          return;
        } else if (!blocked) {
          if (late > 1e-9) {
            this.stats.releaseHeld++;
            if (this.holdCue) cue(FIXED_DT);
          }
          let pat = this.castQueue.shift()!;
          let at = { ...(this.castTarget ?? this.pos) };
          // E10: an AIR cast picks its pattern and aim from where he stands at the decision step — within airUnder m of
          // her ground point (she cannot see straight down) the RING centred on him
          const aim = this.airAim(ctx);
          if (aim) {
            at = aim.P;
            pat = aim.under ? (this.choose(ctx, 'ring', aim.P) ?? 'fan') : (this.choose(ctx, pat, aim.P) ?? 'fan');
          }
          if (pat === 'ring') this.warnRing(ctx, at); // R1: a ring decided here gets its full windup from now
          else this.pendingRelease = { pat, P: at, at: ctx.time };
        }
      }
    } else if (this.act === 'cast') {
      if (this.actT >= EMPRESS.timing.castPose - 1e-9) {
        if (this.castQueue.length) {
          // phase 2: the second pattern back to back (choose again against the new fire)
          const aim = this.airAim(ctx);
          const P = aim?.P ?? this.perceived ?? this.castTarget ?? this.pos;
          const next = aim?.under ? (this.choose(ctx, 'ring', P) ?? this.choose(ctx, 'fan', P)) : this.choose(ctx, this.castQueue[0], P);
          if (next) {
            this.castQueue[0] = next;
            const at = ctx.time + 0.4 + this.landDelay(next, P);
            if (this.mayLand('cast', at - 0.05, at + 0.05)) {
              this.land('cast', at - 0.05, at + 0.05);
              this.charge = 0.4;
              this.recast = true;
              this.holdCue = false;
              this.setAct('charge');
              // E7: phase two's second charge has its own charge-start cue (the ground point, as every cast cue)
              // E9: its duration is the real time to the staged commit (decided after `charge`, published one tick later)
              ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { x: this.pos.x, y: this.baseY, z: this.pos.z }, kind: 'fire', duration: this.charge + FIXED_DT });
              return;
            }
          }
          this.castQueue = [];
        }
        this.castCd = TUNE.castCooldown;
        this.castsDone++;
        this.setAct('descend');
        this.descendStep(ctx); // the descent's first frame already moves down (the view's vel.y < 0)
        return;
      }
    }
    // the view's vel.y is truthful (the renderer tells rise / hold apart by its sign): > 0 rising, 0 holding
    const y0 = this.pos.y;
    this.pos.y = this.baseY + this.levH;
    this.vel = { x: 0, y: (this.pos.y - y0) / ctx.dt, z: 0 };
  }

  /** B4: the release decided last step goes out now — unless the cast was broken / cancelled in between. */
  private commitRelease(ctx: SimContext): void {
    const pr = this.pendingRelease;
    if (pr?.lightAt !== undefined && ctx.time + 1e-9 < pr.lightAt && this.act === 'charge') {
      // R1: still in its windup. On its LAST tick before it lights it is admitted again (B3): refused, it is cancelled
      // now — strictly before its danger — and never lights
      if (pr.ring && ctx.time + ctx.dt + 1e-9 >= pr.lightAt && this.choose(ctx, 'ring', pr.P) !== 'ring') {
        this.pendingRelease = null;
        this.dropEffect(pr.ring);
        this.cancelTell(ctx, pr.ring.tellId);
        this.stats.refusedIgnitions++;
        this.setAct('descend');
      }
      return;
    }
    this.pendingRelease = null;
    if (!pr || this.act !== 'charge' || this.dead || !this.engaged || this.silenced) return;
    if (!ctx.player || !ctx.player.alive()) return; // he died this step: no release (the reset follows)
    // METEOR: a cast begun while he was on the floor is not released at him once he stands on a top she can mark (it would
    // have become her fan, the answer the meteor replaces): she comes down, and the meteor answers him. The commit runs
    // before this step's perception, so the top is read NOW (the reviewer: on the exact tick he arrives the prior step's
    // perch state still said "floor")
    if (this.perchTop || this.playerTop(ctx)) {
      this.setAct('descend');
      return;
    }
    let pat = pr.pat;
    // B3: a line / ring is admitted again at its release against the fire and the player as they are now. R1: a WARNED
    // ring is not turned into a fan at the last moment (its band has been on the ground for the windup): refused, it
    // simply does not light
    if (pr.ring) {
      // (admitted on its last windup tick; at the light it goes out as warned)
    } else if (pat !== 'fan' && this.choose(ctx, pat, pr.P) !== pat) pat = 'fan';
    const at = ctx.time + this.landDelay(pat, pr.P);
    if (this.mayLand('cast', at - 0.05, at + 0.05)) this.land('cast', at - 0.05, at + 0.05);
    this.release(ctx, pat, pr.P, pr.ring);
    this.setAct('cast');
  }

  private release(ctx: SimContext, pat: Pattern, P: Vec3, ring0?: RingEffect): void {
    this.stats.casts[pat]++;
    this.shownCast = { pat, aim: yawOf({ x: P.x - this.pos.x, y: 0, z: P.z - this.pos.z }) };
    // R3: the window opens when THIS attack resolves (a phase-two second pattern replaces the first's)
    this.resolve = pat === 'ring' ? { at: ctx.time + EMPRESS.ring.closeTime, fan: false } : pat === 'line' ? { at: ctx.time + EMPRESS.line.telegraph, fan: false } : { at: ctx.time + 2.5, fan: true };
    P = this.groundAt(ctx, P); // R1b: on the ground under him
    if (pat === 'fan') {
      const contact = this.castFan(ctx, P);
      // (a) / E7 the danger of a fan is its bolts' arrival: a second tell, at the target, lasting until the SWEPT contact.
      // `duration` is the FLIGHT TIME TO A TARGET STANDING STILL where he stood at the release: a target moving toward the
      // bolts meets them sooner (his own movement — the bolts fly at their published speed, drawn every tick). It is NOT a
      // safe time (the stop rule's class 2 for projectiles: the warning is the wind-up before the release + the visible flight).
      ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...P }, kind: 'fire', duration: contact });
    } else if (pat === 'line') {
      const lt = this.lineThrough(P, ctx);
      const a = lt.a;
      // the drawn lane ends where the fire does: b clipped back to the first wall along a → b (the ignition's test)
      const b = this.clipFrom(ctx, a, lt.b);
      const line: LineEffect = { kind: 'line', a, b, start: ctx.time, lightAt: ctx.time + EMPRESS.line.telegraph, lit: false, origin: { ...P } };
      this.effects.push(line);
      line.tellId = this.groundTell(ctx, { kind: 'fireLine', a: { ...a }, b: { ...b }, halfWidth: LINE_HURT, duration: EMPRESS.line.telegraph, dangerStart: EMPRESS.line.telegraph, hurtHeight: EMPRESS_AI.hurtHeight });
      ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { x: (a.x + b.x) / 2, y: P.y, z: (a.z + b.z) / 2 }, kind: 'fire', duration: EMPRESS.line.telegraph });
    } else {
      // R1: the ring was published in its windup (warnRing); it lights now: the band at the starting radius may hurt from
      // this tick and closes over closeTime
      const ring = ring0 ?? this.makeRing(ctx, P, ctx.time);
      if (!ring0) this.effects.push(ring);
      ring.pending = false;
      ring.start = ctx.time;
      this.litTell(ctx, ring.tellId);
      if (this.sensedCast) this.stats.senseRings++;
      const reach = EMPRESS.ring.thickness / 2 + 0.3;
      ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...ring.centre }, kind: 'fire', duration: Math.max(0, EMPRESS.ring.closeTime * (1 - reach / EMPRESS.ring.outer)) });
    }
  }

  /** The ground point under `P` (EMPRESS-FAIR R1b: every shape of hers lives on the ground, never at his feet mid-jump). */
  private groundAt(ctx: SimContext, P: Vec3): Vec3 {
    return { x: P.x, y: ctx.physics.groundHeight(P.x, P.z, P.y + 0.05).y, z: P.z };
  }

  /** A ring effect centred on the ground under P that lights at `lightAt` (its published footprint from that centre). */
  private makeRing(ctx: SimContext, P: Vec3, lightAt: number): RingEffect {
    const c = this.groundAt(ctx, P);
    return { kind: 'ring', centre: c, start: lightAt, hitIds: new Set(), done: false, reach: this.ringReach(ctx, c), sensed: this.sensedCast };
  }

  /**
   * R1: THE RING's WINDUP. Its centre is fixed now (the ground under P), its band at the starting radius is published as a
   * WARNING — the same `fireRing` tell, `dangerStart` = the windup, `duration` = windup + closing, `hurtHeight` — and it
   * lights at the end of the windup (the staged release waits for it).
   */
  private warnRing(ctx: SimContext, P: Vec3): void {
    const W = EMPRESS_AI.ringWindup;
    const ring = this.makeRing(ctx, P, ctx.time + W);
    ring.pending = true;
    this.effects.push(ring);
    this.pendingRelease = { pat: 'ring', P: { ...ring.centre }, at: ctx.time, ring, lightAt: ctx.time + W };
    ring.tellId = this.groundTell(ctx, { kind: 'fireRing', a: { ...ring.centre }, radius: EMPRESS.ring.outer, halfWidth: RING_HURT, duration: W + EMPRESS.ring.closeTime, reach: ring.reach, dangerStart: W, hurtHeight: EMPRESS_AI.hurtHeight });
  }

  private dropEffect(e: Effect): void {
    const k = this.effects.indexOf(e);
    if (k >= 0) this.effects.splice(k, 1);
  }

  /** A LIT ring's end (VFX: its paint ends on the step it can no longer hurt — never on a renderer clock): `groundTellEnd`,
   *  once per lit ring (never for a cancelled one: a warning that never lit is settled by groundTellCancel). The event is
   *  the captain's contract line (pending): emitted through a cast until it lands. */
  private readonly endedTells = new Set<number>();
  private endRing(ctx: SimContext, e: RingEffect): void {
    this.endTell(ctx, e.tellId);
  }
  /** `groundTellEnd` (contract): once per LIT announced tell, on the step after which it deals no more damage — her ring
   *  (the step it closes and is dropped), her line (its ignition step: it hurts only then; its discs are fire-field zones of
   *  their own), the meteor (the step its burn's last tick is possible) and any of them cleared by her reset, death or his
   *  respawn. Never for a cancelled tell (never lit), never twice. */
  private endTell(ctx: SimContext, tellId: number | undefined): void {
    if (tellId === undefined || this.endedTells.has(tellId) || !this.litTells.has(tellId)) return;
    this.endedTells.add(tellId);
    ctx.events.emit('groundTellEnd', { ownerId: this.id, tellId });
  }

  /** The fan. Returns E7's SWEPT contact time: when the centre bolt first touches a body STANDING STILL at P (a body moving
   *  toward the bolts is met sooner: the flight time to a still target, not a safe time). */
  private castFan(ctx: SimContext, P: Vec3): number {
    const p = ctx.player;
    const chest = p && p.alive() && this.seen ? chestOf(p) : { x: P.x, y: P.y + 1.0, z: P.z };
    const origin = { x: this.pos.x, y: this.pos.y + 1.3, z: this.pos.z };
    const shot = solveShot(origin, chest, BOLT);
    const base = yawOf({ x: shot.dir.x, y: 0, z: shot.dir.z });
    const ch = Math.hypot(shot.dir.x, shot.dir.z);
    // contact: the bolt's sphere reaches his body's side (radius + bolt radius short of his axis); bolts spawned on the
    // release step already fly that step (projectiles update after the actors)
    const pb = p ? p.bounds() : null;
    const pr = pb ? (pb.max.x - pb.min.x) / 2 : 0.35;
    const hs = Math.max(1e-6, BOLT.speed * ch);
    const reach = Math.max(0, distXZ(origin, chest) - pr - EMPRESS_AI.bolt.radius);
    const contact = Math.max(0, Math.ceil(reach / hs / FIXED_DT - 1e-9) - 1) * FIXED_DT;
    for (let i = 0; i < EMPRESS.fan.bolts; i++) {
      const y = base + deg(-EMPRESS.fan.spreadDeg / 2 + (EMPRESS.fan.spreadDeg * i) / (EMPRESS.fan.bolts - 1));
      const f = forwardFromYaw(y);
      const vel = { x: f.x * ch * BOLT.speed, y: shot.dir.y * BOLT.speed, z: f.z * ch * BOLT.speed };
      const proj = throwShuriken(ctx, this.deps.shuriken, {
        kind: 'fireBolt',
        radius: EMPRESS_AI.bolt.radius,
        ownerId: this.id,
        faction: 'enemy',
        pos: { ...origin },
        vel,
        damage: EMPRESS.fan.damage,
        hitKind: 'enemyFire',
        gravity: BOLT.gravity,
        flatTime: BOLT.flatTime,
        life: BOLT.life,
      });
      this.bolts.add(proj.id);
      this.boltProj.set(proj.id, proj);
    }
    return contact;
  }

  /** A bolt's patch where it landed — admitted again there (B3): in her court, placeable, and a way out kept. */
  private boltLanded(ctx: SimContext, at: Vec3): void {
    if (this.dead || !this.engaged || this.silenced) return;
    const g = ctx.physics.groundHeight(at.x, at.z, at.y + 0.5);
    const disc = this.placeable(ctx, [{ pos: { x: at.x, y: g.y, z: at.z }, r: TUNE.fanPatch }]);
    const P = ctx.player && ctx.player.alive() ? ctx.player.pos : null;
    if (!disc.length || (P && !this.admitFire(ctx, disc, P, false))) {
      this.stats.refusedIgnitions++;
      return;
    }
    this.ignite(ctx, disc[0].pos, disc[0].r, 'fan');
  }

  ringRadius(e: RingEffect, now: number): number {
    // (in its windup it sits at its starting radius)
    return Math.max(0, Math.min(EMPRESS.ring.outer, EMPRESS.ring.outer * (1 - (now - e.start) / EMPRESS.ring.closeTime)));
  }

  /** Lines light at their time; rings close and burn whoever they touch (once). Independent of what she does. */
  /**
   * E10: every damage pass runs over a SNAPSHOT and stops the moment a delivery silences her (his death empties her
   * effects synchronously): it never touches the cleared list or another target afterwards.
   */
  private updateEffects(ctx: SimContext): void {
    const drop = (e: Effect) => {
      const k = this.effects.indexOf(e);
      if (k >= 0) this.effects.splice(k, 1);
    };
    for (const e of [...this.effects].reverse()) {
      if (this.silenced || !this.effects.includes(e)) return;
      if (e.kind === 'line') {
        if (!e.lit && ctx.time + 1e-9 >= e.lightAt) {
          e.lit = true;
          drop(e);
          // settled by what happened: admitted → delivered (marked AT ADMISSION inside lightLine, before any damage it
          // causes: a lethal line's synchronous playerDied → silence finds it settled); refused at ignition (a wall closed,
          // saturated fire, no way out for him) → cancelled on this tick
          if (!this.lightLine(ctx, e)) this.cancelTell(ctx, e.tellId);
        }
        continue;
      }
      // R1: a ring in its windup is a warning: it cannot hurt, and it is dropped if its staged release went away (a broken
      // or cancelled cast, a reset)
      if (e.pending) {
        if (this.pendingRelease?.ring !== e) {
          drop(e);
          this.cancelTell(ctx, e.tellId); // a broken / cancelled cast: its warning will not light
        }
        continue;
      }
      const r = this.ringRadius(e, ctx.time);
      for (const a of [...ctx.actors]) {
        if (a.faction === 'enemy' || !a.alive() || e.hitIds.has(a.id)) continue;
        const b = a.bounds();
        const feet = { x: (b.min.x + b.max.x) / 2, y: b.min.y, z: (b.min.z + b.max.z) / 2 };
        if (this.wet(ctx, feet) || !this.lowFire(ctx, feet, e.centre.y)) continue; // R2: low fire, on the ground
        const d = Math.hypot(feet.x - e.centre.x, feet.z - e.centre.z);
        // E7: the closing flame reaches him only unobstructed — a sight line at chest height from its centre (cover shelters)
        const clear = () => ctx.physics.lineOfSight({ x: e.centre.x, y: e.centre.y + 1.0, z: e.centre.z }, { x: feet.x, y: feet.y + 1.0, z: feet.z });
        // E13 / E14: the flame reaches him only inside the footprint it PUBLISHED at its release (the contract's rule: between
        // rays i and i + 1, the smaller of the two samples) — HIS distance as well as the flame's centre line, so the band's
        // thickness never carries it past the published edge — AND with a live sight line (cover closed since shelters;
        // cover opened since never widens a live tell)
        const lim = this.reachAt(e, feet) + 1e-6;
        if (Math.abs(d - r) <= RING_HURT && r <= lim && d <= lim && !(a === ctx.player && this.openingActive(ctx.time)) && clear()) { // SOL #440 (2): feet centre in the published band; (SOL #440, third read: openingActive gates every damage source of hers)
          e.hitIds.add(a.id);
          const rr = deliverHit(ctx, a, makeHit({ id: this.id, pos: e.centre }, a, { kind: 'enemyFire', damage: EMPRESS.ring.damage, knockback: 2, from: e.centre }));
          if (e.sensed && rr.applied) this.stats.senseRingHits++;
          if (this.silenced) return;
        }
      }
      // it ignites at its centre exactly startTime + closeTime (groundTell), admitted again then (B3)
      if (ctx.time + 1e-9 >= e.start + EMPRESS.ring.closeTime) {
        drop(e);
        this.endRing(ctx, e); // (after this step's damage check: the step its paint may end on)
        const disc = this.placeable(ctx, [{ pos: { ...e.centre }, r: EMPRESS_AI.ringCentrePatch }]);
        const P = ctx.player && ctx.player.alive() ? ctx.player.pos : null;
        if (disc.length && (!P || this.admitFire(ctx, disc, P, false))) this.ignite(ctx, disc[0].pos, disc[0].r, 'ring');
        else this.stats.refusedIgnitions++;
      }
    }
  }


  /**
   * R2: LOW FIRE. A body's feet are hurt only within hurtHeight of the ground under them (sampled at the feet: the terrain,
   * or a low rise of her floor), and only where that ground lies within the fire's own slab (its base − FIRE.below …
   * + FIRE.height: a top above that — a plinth's deck — is not the floor the fire is on).
   */
  private lowFire(ctx: SimContext, feet: Vec3, baseY: number): boolean {
    // (the TERRAIN under the feet — her floor and its low rises — never a box top: a body on a crate or a deck over her fire
    // is not on the surface the fire lies on; the shared fire field's rule for a patch on the ground)
    const g = ctx.physics.terrainHeight(feet.x, feet.z);
    return feet.y - g <= EMPRESS_AI.hurtHeight + 1e-6 && g >= baseY - FIRE.below && g <= baseY + FIRE.height;
  }

  private wet(ctx: SimContext, p: Vec3): boolean {
    const w = ctx.physics.waterAt(p.x, p.z);
    if (w && w.depth > FIRE.waterDepth) return true;
    // E10: deep-water zones too (a zone the level adds at run time)
    return ctx.physics.inZone({ min: { x: p.x - 0.1, y: p.y - 0.1, z: p.z - 0.1 }, max: { x: p.x + 0.1, y: p.y + 0.1, z: p.z + 0.1 } }, 'deepWater');
  }

  /** E7: from `o` toward `end`, the part before the first CURRENT solid (backed off by the line's half-width). */
  private clipFrom(ctx: SimContext, o: Vec3, end: Vec3): Vec3 {
    const len = distXZ(o, end);
    if (len < 1e-6) return { ...o };
    const dx = (end.x - o.x) / len;
    const dz = (end.z - o.z) / len;
    let last = { ...o };
    for (let k = 0.1; k <= len + 1e-6; k += 0.1) {
      const q = { x: o.x + dx * k, y: o.y, z: o.z + dz * k };
      if (!ctx.physics.isFree({ min: { x: q.x - 0.05, y: o.y + 0.25, z: q.z - 0.05 }, max: { x: q.x + 0.05, y: o.y + 1.2, z: q.z + 0.05 } })) {
        const back = Math.max(0, k - EMPRESS.line.halfWidth);
        return { x: o.x + dx * back, y: o.y, z: o.z + dz * back };
      }
      last = q;
    }
    return last;
  }

  private lightLine(ctx: SimContext, e: LineEffect): boolean {
    // E7: re-clipped at ignition from where it was cast through, against the solids as they are NOW (a wall that closed
    // after the tell shelters whoever stands behind it: no hit, no patch beyond it)
    if (e.origin) {
      if (!ctx.physics.isFree({ min: { x: e.origin.x - 0.05, y: e.origin.y + 0.25, z: e.origin.z - 0.05 }, max: { x: e.origin.x + 0.05, y: e.origin.y + 1.2, z: e.origin.z + 0.05 } })) {
        this.stats.refusedIgnitions++;
        return false;
      }
      e.a = this.clipFrom(ctx, e.origin, e.a);
      e.b = this.clipFrom(ctx, e.origin, e.b);
    }
    // admitted again at ignition (B3): the discs that may burn, and the player's way out as he stands now; refused → it
    // fizzles (no flame, no hit)
    const len0 = distXZ(e.a, e.b);
    const n0 = Math.max(1, Math.ceil(len0 / EMPRESS_AI.lineSpacing));
    const discs0: { pos: Vec3; r: number }[] = [];
    for (let i = 0; i <= n0; i++) {
      const x = e.a.x + ((e.b.x - e.a.x) * i) / n0;
      const z = e.a.z + ((e.b.z - e.a.z) * i) / n0;
      discs0.push({ pos: { x, y: ctx.physics.groundHeight(x, z, e.a.y + 1).y, z }, r: EMPRESS.line.halfWidth });
    }
    const discs = this.placeable(ctx, discs0);
    const P = ctx.player && ctx.player.alive() ? ctx.player.pos : null;
    if (!discs.length || (P && !this.admitFire(ctx, discs, P, false))) {
      this.stats.refusedIgnitions++;
      return false;
    }
    // ADMITTED: delivered now, before any damage it causes (a re-entrant silence / reset / death finds it settled)
    this.litTell(ctx, e.tellId);
    // 1 pip to anyone on it at this instant (not in water, not jumping over it); E10: a snapshot, and nothing more of it
    // once a delivery silences her (his death)
    for (const a of [...ctx.actors]) {
      if (a.faction === 'enemy' || !a.alive()) continue;
      const b = a.bounds();
      const feet = { x: (b.min.x + b.max.x) / 2, y: b.min.y, z: (b.min.z + b.max.z) / 2 };
      if (this.wet(ctx, feet) || !this.lowFire(ctx, feet, e.a.y)) continue; // R2: low fire, on the ground
      if (segDistXZ(e.a, e.b, feet) > LINE_HURT) continue; // SOL #440 (2): his feet centre inside exactly the published lane
      // E8: the damaging footprint is occluded — a clear chest-height sight line from the NEAREST point of the (clipped)
      // centreline to him (a wall along the line's flank shelters whoever stands behind it)
      const n = segNearestXZ(e.a, e.b, feet);
      const from = { x: n.x, y: ctx.physics.groundHeight(n.x, n.z, e.a.y + 1).y + 1.0, z: n.z };
      if (!ctx.physics.lineOfSight(from, { x: feet.x, y: feet.y + 1.0, z: feet.z })) continue;
      if (a === ctx.player && this.openingActive(ctx.time)) continue; // (SOL #440, third read: openingActive gates every damage source of hers)
      deliverHit(ctx, a, makeHit({ id: this.id, pos: feet }, a, { kind: 'enemyFire', damage: EMPRESS.line.damage, knockback: 2, from: { x: feet.x + 0.01, y: feet.y, z: feet.z } }));
      if (this.silenced) {
        this.endTell(ctx, e.tellId); // (lit and over: a delivery silenced her mid-way)
        return true;
      }
    }
    for (const d of discs) this.ignite(ctx, d.pos, d.r, 'line');
    this.endTell(ctx, e.tellId); // a line hurts only on its ignition step: its end is that step (its discs are fire zones of their own)
    return true;
  }

  // ---------------------------------------------------------------- the hunting dragon (DRAGON.on)
  /** The pattern she has cast most often in this fight; a tie goes to the fan. */
  private favourite(): Pattern {
    const n = (p: Pattern) => this.stats.casts[p] - this.castsBefore[p];
    const most = Math.max(n('fan'), n('line'), n('ring'));
    const top = (['fan', 'line', 'ring'] as const).filter((p) => n(p) === most);
    return top.length === 1 ? top[0] : 'fan';
  }

  /** Floor that counts as a way out for him: in her court, clear of every living guard of hers, not burning (nor lit to burn). */
  private dragonFloor(ctx: SimContext): (p: Vec3) => boolean {
    const guards = ctx.actors
      .filter((a) => a !== this && a.alive() && isEnemyActor(a) && a.groupId === this.groupId)
      .map((a) => {
        const b = a.bounds();
        return { pos: a.pos, clear: (b.max.x - b.min.x) / 2 + DRAGON.guardClear };
      });
    return (p) => this.insideCourt(p, 0) && guards.every((g) => distXZ(g.pos, p) >= g.clear) && !this.fire!.burns(ctx, p, 'player');
  }

  /** The rule that forbids a dragon born at `at` in place of a cast that begins with `first`, or null. Changes nothing. */
  private dragonRefusal(ctx: SimContext, first: Pattern, P: Vec3, at: Vec3, landAt: number): string | null {
    if (this.phase() !== 2) return 'phase';
    if (this.onPillar) return 'pillar';
    if (first !== this.favourite()) return 'pattern';
    if (ctx.time < this.dragonEndedAt + DRAGON.every - 1e-9) return 'every';
    if (distXZ(this.pos, P) < HUNT_DRAGON.minBirth || distXZ(at, P) < HUNT_DRAGON.minBirth) return 'near';
    // (born in a wall or over a ledge it would burst at once)
    if (Math.abs(at.y - this.pos.y) > MOVE.stepHeight || !ctx.physics.isFree(this.standBox(at))) return 'birth';
    // (the turn is held for fireTail after the last step any fire of hers was in the air, closing or announced)
    const quietAt = this.fireBusyUntil - EMPRESS_AI.fireTail + DRAGON.otherFire;
    if (this.fireActive() || this.resolve || this.meteor || this.burningTop || ctx.time < quietAt - 1e-9) return 'fire';
    // R2: never beside a guard's strike under way (its coil is fixed: it cannot wait for one, as her other casts do)
    if (!this.holdsToken || this.guardStriking(ctx) || this.guardBlow(ctx)) return 'guard';
    const c = this.courtRect;
    const r = DRAGON.burntR;
    const near = { x0: Math.max(c.x0, P.x - r), z0: Math.max(c.z0, P.z - r), x1: Math.min(c.x1, P.x + r), z1: Math.min(c.z1, P.z + r) };
    if (this.fire!.coverage(near, 'enemy') > DRAGON.burntFrac) return 'burnt';
    if (!twoWaysOut(ctx, P, this.pos, { need: DRAGON.ways, inside: this.dragonFloor(ctx) })) return 'ways';
    if (!this.mayLand('cast', landAt - 0.05, landAt + 0.05)) return 'book';
    return null;
  }

  /** A guard's blow is landing now: past its wind-up a heavy shows the blow itself and no telegraph, which guardStriking (her other casts, left as they
   *  were fought) does not count. */
  private guardBlow(ctx: SimContext): boolean {
    return ctx.actors.some((a) => a !== this && a.alive() && isEnemyActor(a) && a.groupId === this.groupId && ['slam', 'sweep', 'thrust', 'shove'].includes(a.view().anim));
  }

  /** Cast it in place of the whole cast she has picked, if every rule allows it. */
  private tryDragon(ctx: SimContext, first: Pattern, P: Vec3): boolean {
    const yaw = yawToward(this.pos, P);
    const f = forwardFromYaw(yaw);
    const at = { x: this.pos.x + f.x, y: 0, z: this.pos.z + f.z };
    at.y = ctx.physics.groundHeight(at.x, at.z, this.pos.y + MOVE.stepHeight).y;
    const landAt = ctx.time + HUNT_DRAGON.coil + distXZ(at, P) / HUNT_DRAGON.speed;
    const no = this.dragonRefusal(ctx, first, P, at, landAt);
    if (no) {
      this.stats.dragonRefused[no] = (this.stats.dragonRefused[no] ?? 0) + 1;
      return false;
    }
    this.land('cast', landAt - 0.05, landAt + 0.05);
    this.dragon = new HuntDragon({ ownerId: this.id, at, yaw, mayHurt: (c, victim) => victim !== c.player || this.mayBurn(c, this.dragonBy()) });
    this.stats.dragons++;
    this.idleStillT = 0;
    this.holdStill();
    this.setAct('dragon');
    this.updateSecondToken(ctx); // the turn is hers from this step: a guard that updates after her begins nothing
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'fire', duration: HUNT_DRAGON.coil });
    this.dragon.update(ctx); // (its clock starts with her coil; dragonStep has passed on this step)
    return true;
  }

  /** Who strikes, in the squad's contact record: one name for the whole life of one dragon. */
  private dragonBy(): number {
    return -(900_000_000 + this.stats.dragons);
  }

  /** Its one update per step. Once it is gone of itself her opening follows, as after every attack of hers. */
  private dragonStep(ctx: SimContext): void {
    const d = this.dragon!;
    this.dragonStrikes = true;
    try {
      d.update(ctx);
    } finally {
      this.dragonStrikes = false;
    }
    if (this.dragon !== d || d.alive()) return; // (taken back while it struck: she was retired in the middle of it)
    this.endDragon(ctx);
    if (this.silenced) return; // (it killed him: no opening follows)
    if (this.act === 'dash') {
      this.holdStill(); // (she stands in her opening from its first step)
      this.setAct('move');
    }
    this.resolve = { at: ctx.time, fan: false };
  }

  /** The ONE place it is taken back, at any moment and however it ended. Safe to repeat. */
  private endDragon(ctx: SimContext): void {
    if (!this.dragon) return;
    this.dragon.end(); // (one that ended by itself keeps its own ending)
    const by = this.dragon.endedBy() ?? 'owner';
    const pos = this.dragon.head();
    this.dragon = null;
    this.stats.dragonEnds[by] = (this.stats.dragonEnds[by] ?? 0) + 1;
    this.dragonEndedAt = ctx.time;
    this.castCd = TUNE.castCooldown;
    this.unland('cast');
    if (this.act === 'dragon') this.setAct('move');
    ctx.events.emit('huntDragonEnd', { ownerId: this.id, pos, by });
  }

  /** While it hunts she only keeps her distance: her band walk and her dashes away; no cast, no cut, no hop. */
  private keepAway(ctx: SimContext): void {
    this.idleStillT = 0; // (her fire is out: not idle)
    const P = this.perceived;
    if (!P) {
      if (this.lastKnown) this.wantYaw = yawToward(this.pos, this.lastKnown);
      return;
    }
    const d = distXZ(this.pos, P);
    this.wantYaw = yawToward(this.pos, P);
    if (this.grounded && d < EMPRESS.move.closeDash && this.dashCd <= 0 && this.tryDash(ctx, P, true)) return;
    if (this.onPillar || (d >= EMPRESS.move.keepMin && d <= EMPRESS.move.keepMax)) {
      this.stuckT = 0;
      return;
    }
    const goal = this.bandPoint(ctx, P);
    if (goal) this.moveTo(ctx, goal, EMPRESS.runSpeed, 0.5, false);
    // pinned: she dashes out, as in her band walk
    if (distXZ(this.pos, this.stuckFrom) > 0.4) {
      this.stuckFrom = { ...this.pos };
      this.stuckT = 0;
    } else this.stuckT += ctx.dt;
    if (this.stuckT >= EMPRESS.move.stuckDash && this.grounded && this.dashCd <= 0) {
      this.stuckT = 0;
      this.tryDash(ctx, P, true);
    }
  }

  // ---------------------------------------------------------------- melee: the two-cut
  private startCut(ctx: SimContext): boolean {
    const t1 = ctx.time + EMPRESS.twoCut.telegraph;
    const t2 = t1 + this.cutGap();
    if (!this.mayLand('cut1', t1 - FIXED_DT, t1) || !this.mayLand('cut2', t2 - FIXED_DT, t2)) return false;
    this.land('cut1', t1 - FIXED_DT, t1);
    this.land('cut2', t2 - FIXED_DT, t2);
    this.cutsLeft = 2;
    this.cutCd = EMPRESS_AI.cutCooldown;
    this.setAct('cutTell');
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'slash', duration: EMPRESS.twoCut.telegraph });
    return true;
  }

  /** (a) the second cut follows EMPRESS.twoCut.gap (0.35 s, ≥ 21 frames) after the first, its own tell in between. */
  private cutGap(): number {
    return EMPRESS.twoCut.gap;
  }
  private cutStep(ctx: SimContext): void {
    const due = this.cutsLeft === 2 ? EMPRESS.twoCut.telegraph : EMPRESS.twoCut.telegraph + this.cutGap();
    if (this.actT < due - 1e-9) {
      if (this.perceived && this.cutsLeft === 2 && this.actT < EMPRESS.twoCut.telegraph * EMPRESS_AI.cutCommit) this.wantYaw = yawToward(this.pos, this.perceived);
      return;
    }
    this.cutOnce = new HitOnce();
    const w = this.cutWedge();
    ctx.events.emit('swipe', { ownerId: this.id, pos: { ...w.center }, dir: { ...w.dir }, planeNormal: swipePlaneNormal(w.dir, this.cutsLeft === 2 ? 20 : -20), radius: w.radius, arc: w.arc, comboIndex: 2 - this.cutsLeft, air: false });
    // SOL #440 (fourth read, class 2): THE CUT HURTS EXACTLY THE WEDGE IT PUBLISHES — a body whose FEET CENTRE is inside it
    // (the one rule of every area of hers; the published 2.8 m kept, so she reaches ≈ 0.35 m less than body-box overlap
    // did); the body box still has to reach the cut's height band.
    for (const t of targetsInWedge(ctx, w, hostileTo('enemy')).filter((a) => feetInWedge(a, w))) {
      if (!this.cutOnce.first(t.id)) continue;
      if (t === ctx.player && this.openingActive(ctx.time)) continue; // (SOL #440, third read: openingActive gates every damage source of hers)
      deliverHit(ctx, t, makeHit(this, t, { kind: 'enemySlash', damage: EMPRESS.twoCut.damage, knockback: EMPRESS_AI.cutKnockback }));
      if (this.silenced) {
        // E10: the cut killed him — nothing more of this strike (no second cut, no cue)
        this.unland('cut1');
        this.unland('cut2');
        this.cutsLeft = 0;
        this.setAct('cutRecover');
        return;
      }
    }
    this.unland(this.cutsLeft === 2 ? 'cut1' : 'cut2');
    // (a) cut 2 has its own tell: from cut 1 to cut 2
    if (this.cutsLeft === 2) ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'slash', duration: this.cutGap() });
    this.cutsLeft--;
    if (this.cutsLeft <= 0) this.setAct('cutRecover');
  }

  private cutWedge(): Wedge {
    const c = { x: this.pos.x, y: this.pos.y + H * 0.6, z: this.pos.z };
    return { ...facingWedge(c, this.yaw, CUT_REACH, EMPRESS.twoCut.arcDeg, 0), yMin: c.y - EMPRESS_AI.cutHalfHeight, yMax: c.y + EMPRESS_AI.cutHalfHeight };
  }

  // ---------------------------------------------------------------- lost: hover at the court centre
  private hover(ctx: SimContext): boolean {
    if (this.perceived || !this.playerPhased(ctx)) {
      // he is back: she comes down (the swept descent: never onto a body)
      if (this.levH > 0) {
        this.setAct('descend');
        this.descendStep(ctx);
        return true;
      }
      this.setAct('move');
      return false;
    }
    // she rises low where she is, then GLIDES (hovering: water, not ground, under her is fine) to the court centre —
    // every step's body swept against solids and bodies
    if (this.levH <= 0) this.baseY = this.pos.y;
    const up = Math.min(EMPRESS_AI.lostHover, this.levH + ctx.dt * 2);
    if (this.bodyFree(ctx, { x: this.pos.x, y: this.baseY + up, z: this.pos.z }, 0)) this.levH = up;
    const c = { x: (this.court.min.x + this.court.max.x) / 2, y: this.post.y, z: (this.court.min.z + this.court.max.z) / 2 };
    const d = distXZ(this.pos, c);
    this.vel = { x: 0, y: 0, z: 0 };
    if (this.levH >= EMPRESS_AI.lostHover - 1e-6 && d > 0.3) {
      const sp = Math.min(d, EMPRESS.runSpeed * 0.5 * ctx.dt);
      const nx = this.pos.x + ((c.x - this.pos.x) / d) * sp;
      const nz = this.pos.z + ((c.z - this.pos.z) / d) * sp;
      const g = ctx.physics.groundHeight(nx, nz, this.baseY + 1).y;
      const base = Math.abs(g - this.baseY) <= MOVE.stepHeight ? g : this.baseY;
      if (this.bodyFree(ctx, { x: nx, y: base + this.levH, z: nz }, 0)) {
        this.vel = { x: (nx - this.pos.x) / ctx.dt, y: 0, z: (nz - this.pos.z) / ctx.dt };
        this.pos.x = nx;
        this.pos.z = nz;
        this.baseY = base;
      }
      this.wantYaw = yawToward(this.pos, c);
    } else this.wantYaw += ctx.dt * 0.8;
    this.pos.y = this.baseY + this.levH;
    return true;
  }

  // ---------------------------------------------------------------- R1 / R2: the guards take turns, fire and steel never together
  /** Her own melee token while engaged: the heavies gate every wind-up on the squad's NINJA.meleeTokens (2) → one at a time. */
  private takeToken(): void {
    if (!this.squad) return;
    this.holdsToken = this.squad.requestMelee(this.id);
  }
  private dropTokens(): void {
    this.squad?.releaseMelee(this.id);
    this.holdsToken = false;
    if (this.secondMember) this.squad?.releaseMelee(this.secondMember.id);
    this.secondHeld = false;
  }
  /** Is her fire still in the air / about to land (bolts in flight, a line tell, a closing ring, a queued pattern)? */
  private fireActive(): boolean {
    for (const [id, pr] of this.boltProj) if (!pr.alive()) (this.boltProj.delete(id), this.bolts.delete(id));
    return this.bolts.size > 0 || this.effects.length > 0 || (this.levitating() && this.castQueue.length > 0 && this.act !== 'rise') || this.dragon !== null;
  }
  /** Time left before she releases (charging), else Infinity. */
  private toRelease(): number {
    return this.act === 'charge' ? Math.max(0, this.charge - this.actT) : this.act === 'rise' ? EMPRESS.levitate.rise - this.actT + this.charge : Infinity;
  }
  private updateSecondToken(ctx: SimContext): void {
    if (!this.squad) return;
    if (!this.secondMember) {
      const self = this;
      this.secondMember = { id: 3_000_000 + this.id, get pos() { return self.pos; }, alive: () => self.secondHeld && !self.dead };
      this.squad.join(this.secondMember);
    }
    if (this.fireActive()) this.fireBusyUntil = ctx.time + EMPRESS_AI.fireTail;
    const want = this.engaged && !this.dead && (ctx.time < this.fireBusyUntil || this.toRelease() <= EMPRESS.timing.fireLead);
    if (want && !this.secondHeld) {
      this.secondHeld = true; // alive() must be true while it asks (the squad prunes dead members' tokens)
      this.secondHeld = this.squad.requestMelee(this.secondMember.id);
      if (!this.secondHeld) {
        // a guard holding the token WITHOUT a wind-up under way (an escort walking in) gives it up for her fire; a wind-up
        // already begun keeps it (her release then waits, R2)
        for (const a of ctx.actors) {
          if (a === this || !a.alive() || !isEnemyActor(a) || a.groupId !== this.groupId || !this.squad.melee.has(a.id)) continue;
          const v = a.view();
          if (v.anim === 'windup' || v.anim === 'attack' || !!v.telegraph) continue;
          this.squad.releaseMelee(a.id);
        }
        this.secondHeld = true;
        this.secondHeld = this.squad.requestMelee(this.secondMember.id);
      }
    } else if (!want && this.secondHeld) {
      this.squad.releaseMelee(this.secondMember.id);
      this.secondHeld = false;
    }
  }
  /** A guard of hers is winding up / striking now (its strike may land within fireLead). */
  private guardStriking(ctx: SimContext): boolean {
    for (const a of ctx.actors) {
      if (a === this || !a.alive() || !isEnemyActor(a) || a.groupId !== this.groupId) continue;
      const v = a.view();
      if (v.anim === 'windup' || v.anim === 'attack' || !!v.telegraph) return true;
    }
    return false;
  }
  /**
   * Her burning ground's admission gate (FireSpec.admit): a burn tick on the player is held (retried next step) while a
   * squad landing — a guard's strike, her own cast or cut — is reserved within the squad's slash spacing of now, so no two
   * hits on him land within 0.25 s across steel, bolt and burn.
   */
  // SOL #440 (1): no burn of hers — a fire patch or the meteor's burn — hurts him inside her opening (held back; the patch
  // may tick him after it, by its own rules)
  /** SOL #440 (third read): THE ONE PREDICATE — her opening is active at `t`. Every damage source of hers reads it (her
   *  counter's cuts, the meteor's impact and burn, the lane, the ring's band, her patches): nothing of hers damages him
   *  on any tick it is true; a grace or burn clock that comes due inside it is HELD (retried) until it ends. */
  private openingActive(t: number): boolean {
    return t >= this.windowFrom - 1e-9 && t < this.windowUntil - 1e-9;
  }
  private readonly admitBurn = (ctx: SimContext, victim: Actor): boolean => {
    if (victim !== ctx.player) return true;
    // the shared fire field may be ticked by another owner BEFORE her update this step: an opening due this step is opened
    // here too (the same pre-move state her own update reads, so either order gives the same answer)
    this.updateWindow(ctx);
    return this.mayBurn(ctx);
  };
  /** admitBurn's question without its step: PURE, so the dragon may ask it on every step he is inside its shape. (Her window
   *  is up to date when it asks, and no attack of hers is waiting to resolve while it lives.) */
  private mayBurn(ctx: SimContext, by = -1): boolean {
    return !this.openingActive(ctx.time) && (!this.squad || this.squad.canSlash(4_000_000 + this.id, ctx.time)) && this.gateOpen(ctx, by);
  }

  /** Tokens (tests / debug). */
  tokens(): { own: boolean; second: boolean } {
    return { own: this.holdsToken, second: this.secondHeld };
  }

  /** R6: the line / ring ground tell for VFX (GameEvents.groundTell lands with the captain's contract PR; one typed helper). */
  /**
   * groundTell.reach (VFX): the CLEAR reach from the ring's centre along RING_RAYS rays (ray i toward (cos 2πi/N, sin 2πi/N)
   * in XZ), with the SAME line-of-sight test its damage uses (chest height from the centre to the target's chest height
   * over the ground there), each capped at the ring's radius — sampled once, at the release. A binary search per ray.
   */
  ringReach(ctx: SimContext, c: Vec3): number[] {
    const R0: number = EMPRESS.ring.outer;
    const from = { x: c.x, y: c.y + 1.0, z: c.z };
    const clear = (dx: number, dz: number, d: number) => {
      const x = c.x + dx * d;
      const z = c.z + dz * d;
      return ctx.physics.lineOfSight(from, { x, y: ctx.physics.groundHeight(x, z, c.y + 1).y + 1.0, z });
    };
    const out: number[] = [];
    for (let i = 0; i < RING_RAYS; i++) {
      const t = (2 * Math.PI * i) / RING_RAYS;
      const dx = Math.cos(t);
      const dz = Math.sin(t);
      if (clear(dx, dz, R0)) {
        out.push(R0);
        continue;
      }
      let lo = 0;
      let hi = R0;
      for (let k = 0; k < 10; k++) {
        const mid = (lo + hi) / 2;
        if (clear(dx, dz, mid)) lo = mid;
        else hi = mid;
      }
      out.push(lo);
    }
    return out;
  }

  /** E13: a ring's published reach toward `p` — between rays i and i + 1 the smaller of the two samples (the contract's rule). */
  private reachAt(e: RingEffect, p: Vec3): number {
    const N = e.reach.length;
    if (!N) return EMPRESS.ring.outer;
    let th = Math.atan2(p.z - e.centre.z, p.x - e.centre.x);
    if (th < 0) th += 2 * Math.PI;
    const f = (th * N) / (2 * Math.PI);
    const i = Math.floor(f) % N;
    if (Math.abs(f - Math.round(f)) < 1e-9) return e.reach[Math.round(f) % N]; // exactly on a ray
    return Math.min(e.reach[i], e.reach[(i + 1) % N]);
  }

  private groundTell(ctx: SimContext, e: { kind: 'fireLine' | 'fireRing'; a: Vec3; b?: Vec3; radius?: number; halfWidth?: number; duration: number; reach?: number[]; dangerStart?: number; hurtHeight?: number }): number {
    // startTime: when it was cast (sim clock), so VFX draws a contracting ring at its true radius between renders
    const tellId = this.newTell(ctx, e.dangerStart ?? 0);
    ctx.events.emit('groundTell', { ownerId: this.id, ...e, startTime: ctx.time, tellId, litEvent: true });
    return tellId;
  }
  /** A new tell id, its warning live until its danger starts. */
  private newTell(ctx: SimContext, dangerStart: number): number {
    ++this.tellSeq; // (this actor's own count, for its audit)
    // SOL #440 (2): ids never repeat for an OWNER ID within a simulation — a resume replaces her with the same id
    let m = TELL_IDS.get(ctx.physics);
    if (!m) TELL_IDS.set(ctx.physics, (m = new Map()));
    const id = (m.get(this.id) ?? 0) + 1;
    m.set(this.id, id);
    this.liveTells.set(id, ctx.time + dangerStart);
    return id;
  }
  /**
   * EMPRESS-FAIR: EVERY published tell is SETTLED EXACTLY ONCE, by its state, never by the clock: `litTell` — its danger
   * was DELIVERED (called from the one place each shape actually lights, AFTER its admission) — or `cancelTell`
   * (`groundTellCancel`: every other way a tell stops existing — a break, a refusal at release or at ignition, her reset,
   * death or disengage, his death, a called-off meteor). A cancel on (or after) the ignition tick is legal when nothing
   * was delivered (the contract, #409). A second settlement of the same tell is a fault, counted (stats.tellsDouble).
   */
  private litTell(ctx: SimContext, id: number | undefined): void {
    if (id === undefined) return;
    if (!this.liveTells.delete(id)) {
      this.stats.tellsDouble++;
      this.tellLog.push({ id, how: 'lit twice' });
      return;
    }
    this.stats.tellsDelivered++;
    this.litTells.add(id);
    this.tellLog.push({ id, how: 'lit' });
    // SOL #440 (3): the renderer lights it on THIS event (published with litEvent), never on its clock
    ctx.events.emit('groundTellLit', { ownerId: this.id, tellId: id });
  }
  private cancelTell(ctx: SimContext, id: number | undefined): void {
    if (id === undefined) return;
    if (!this.liveTells.delete(id)) return; // already settled (a clear-all after a cancel): nothing to say twice
    this.stats.tellsCancelled++;
    this.tellLog.push({ id, how: 'cancel' });
    ctx.events.emit('groundTellCancel', { ownerId: this.id, tellId: id });
  }
  /** (tests / bench) her tells published, delivered, cancelled, still live; settled twice */
  tellBook(): { published: number; delivered: number; cancelled: number; live: number; double: number } {
    return { published: this.tellSeq, delivered: this.stats.tellsDelivered, cancelled: this.stats.tellsCancelled, live: this.liveTells.size, double: this.stats.tellsDouble };
  }

  // ---------------------------------------------------------------- squad slash spacing (every landing reserved)
  private proxy(): SquadMember {
    const id = 2_000_000 + this.id * 64 + (this.proxySeq++ % 64);
    let m = this.proxies.get(id);
    if (!m) {
      const self = this;
      m = { id, get pos() { return self.pos; }, alive: () => false };
      this.proxies.set(id, m);
    }
    this.squad!.join(m);
    return m;
  }
  private mayLand(key: string, from: number, to: number): boolean {
    const sq = this.squad!;
    const old = this.lands.get(key);
    if (old) for (const id of old.ids) sq.cancelSlash(id);
    let ok = sq.canSlash(this.id, from) && sq.canSlash(this.id, to);
    for (const [k, l] of this.lands) if (k !== key && Math.max(0, l.from - to, from - l.to) < EMPRESS_AI.slashSpacing && !k.startsWith('cut')) ok = false;
    if (old) {
      sq.reserveSlash(old.ids[0], old.from);
      sq.reserveSlash(old.ids[1], old.to);
    }
    return ok;
  }
  private land(key: string, from: number, to: number): void {
    this.unland(key);
    const ids: [number, number] = [this.proxy().id, this.proxy().id];
    this.squad!.reserveSlash(ids[0], from);
    this.squad!.reserveSlash(ids[1], to);
    this.lands.set(key, { from, to, ids });
  }
  private unland(key: string): void {
    const l = this.lands.get(key);
    if (!l) return;
    for (const id of l.ids) this.squad?.cancelSlash(id);
    this.lands.delete(key);
  }

  // ---------------------------------------------------------------- body
  /** NOTREE: her committed exit off an un-standable top (the shared exit memo, #305): a chosen bearing is kept 0.25 s. */
  private readonly topMemo: TopExitMemo = { yaw: 0, until: -Infinity };
  /** NOTREE: sliding off an un-standable (trunk / ward) top since offTrunkTop last acted; cleared on real ground. */
  private topExit = false;
  private integrate(ctx: SimContext, kinematic: boolean): void {
    const dt = ctx.dt;
    if (!this.dead && this.act !== 'flinch' && this.act !== 'stagger' && this.act !== 'drop') this.yaw = wrapAngle(dampAngle(this.yaw, this.wantYaw, 8, dt));
    if (kinematic) return;
    const rooted = this.act !== 'move' && this.act !== 'home' && this.act !== 'hover';
    const want = rooted ? { x: 0, z: 0 } : this.wish;
    const rate = (this.grounded ? 40 : 20) * dt;
    const dx = want.x - this.vel.x;
    const dz = want.z - this.vel.z;
    const l = Math.hypot(dx, dz);
    // NOTREE: sliding off a trunk / ward top (offTrunkTop set the exit's velocity): her own will and her ledge guard
    // wait until she has real ground under her again
    if (this.topExit) {
      // (nothing: the exit's velocity carries her off)
    } else if (l <= rate) {
      this.vel.x = want.x;
      this.vel.z = want.z;
    } else {
      this.vel.x += (dx / l) * rate;
      this.vel.z += (dz / l) * rate;
    }
    // ledge-safe and fire-safe on foot too: a step that would drop > 0.6 m (off a pillar) or into a hazard is refused
    if (!this.dead && !this.topExit && (this.vel.x || this.vel.z)) {
      const nx = this.pos.x + this.vel.x * dt;
      const nz = this.pos.z + this.vel.z * dt;
      const g = ctx.physics.groundHeight(nx, nz, this.supportY + MOVE.stepHeight + 0.05).y;
      // B5: she never walks into water (wet footing) — the channel is the player's refuge
      const intoWater = this.act !== 'home' && this.wet(ctx, { x: nx, y: g, z: nz }) && !this.wet(ctx, this.pos);
      if (this.supportY - g > 0.6 || hazardAt(ctx.physics, { x: nx, y: g, z: nz }) || intoWater) {
        this.vel.x = 0;
        this.vel.z = 0;
      }
    }
    this.vel.y = applyGravity(this.vel.y, dt);
    const body: Body = { pos: this.pos, vel: this.vel, radius: R, height: H };
    const c = ctx.physics.moveAndCollide(body, dt, { wasGrounded: this.grounded, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
    this.grounded = c.grounded;
    // NOTREE: a tree trunk's (or a ward's) TOP is not support for any body (the shared rule): if she comes to rest on
    // one — a knock, a fall from her hover — she is not grounded there and slides off by a clear exit with safe footing
    // (no wall, hazard or deep drop); her own pillars are ordinary ground. (Options built only on such a top.)
    if ((c.capStop || (c.grounded && isUnstandableTop(c.groundSolid))) && offTrunkTop(c, body, ctx, { yaw: this.yaw, memo: this.topMemo, home: this.post })) {
      this.grounded = false;
      this.topExit = true;
    } else if (this.grounded) this.topExit = false;
    if (this.grounded) {
      this.supportY = this.pos.y;
      this.onPillar = this.pos.y > ctx.physics.terrainHeight(this.pos.x, this.pos.z) + 1;
      if (this.levH > 0 && this.act !== 'hover') this.levH = 0;
    }
    this.steer.observeWalls(c.walls);
  }

  // ---------------------------------------------------------------- view
  private progress(): number {
    switch (this.act) {
      case 'rise':
        return clamp(this.actT / EMPRESS.levitate.rise, 0, 1);
      case 'charge':
        return clamp(this.actT / Math.max(0.01, this.charge), 0, 1);
      case 'cast':
        return clamp(this.actT / EMPRESS.timing.castPose, 0, 1);
      case 'dragon':
        return clamp(this.actT / HUNT_DRAGON.coil, 0, 1);
      case 'dash':
        return clamp(this.actT / EMPRESS.dash.time, 0, 1);
      case 'hop':
        return clamp(this.actT / EMPRESS_AI.hopTime, 0, 1);
      case 'recover':
        return clamp(this.actT / TUNE.landRecover, 0, 1);
      case 'cutTell':
        return clamp(this.actT / EMPRESS.twoCut.telegraph, 0, 1);
      case 'cutRecover':
        return clamp(this.actT / EMPRESS.twoCut.recover, 0, 1);
      case 'stagger':
        return clamp(this.actT / EMPRESS.staggerTime, 0, 1);
      case 'drop':
        return this.dropLandedAt === null ? 0 : clamp((this.lastTime - this.dropLandedAt) / TUNE.breakStun, 0, 1);
      case 'dead':
        return clamp(this.deadTime / NINJA.corpseTime, 0, 1);
      default:
        return 0;
    }
  }

  private currentAnim(): AnimState {
    if (this.act === 'move' && this.meteor && this.lastTime < this.meteor.impactAt) return 'cast';
    switch (this.act) {
      case 'dead':
        return 'dead';
      case 'rise':
      case 'charge':
      case 'hover':
        return 'levitate';
      case 'cast':
      case 'dragon':
        return 'cast';
      case 'descend':
        return 'levitate'; // the NORMAL descent is controlled flight ('fall' is only the broken cast's drop)
      case 'recover':
      case 'cutRecover':
        return 'recover';
      case 'cutTell':
        return this.actT < EMPRESS.twoCut.telegraph ? 'windup' : 'attack';
      case 'dash':
        return 'dodge';
      case 'hop':
        return 'jump';
      case 'stagger':
        return 'stagger';
      case 'drop':
        return this.grounded || this.airStun ? 'stagger' : 'fall'; // a broken cast: falling under gravity, then the stun on the ground (E12: or in the air)
      case 'flinch':
        return 'hurt';
      default: {
        if (!this.grounded) return this.vel.y > 0 ? 'jump' : 'fall';
        const sp = Math.hypot(this.vel.x, this.vel.z);
        return sp > 5 ? 'run' : sp > 0.4 ? 'walk' : 'idle';
      }
    }
  }

  /**
   * E6.1 — CharacterView.charge for her cast: rises from 0 over the rise + hold of the levitation and reaches 1 at the
   * release (held at 1 while R2 holds the release); a phase-two recast restarts it from 0 over its own short charge; 0 in
   * every other state (the descent included).
   */
  private castCharge(): number {
    const rise = EMPRESS.levitate.rise;
    if (this.act === 'rise') return clamp(this.actT / (rise + this.charge), 0, 1);
    if (this.act === 'charge') {
      if (this.pendingRelease || this.actT >= this.charge - 1e-9) return 1;
      return this.recast ? clamp(this.actT / Math.max(0.01, this.charge), 0, 1) : clamp((rise + this.actT) / (rise + this.charge), 0, 1);
    }
    return 0;
  }

  private updateAnim(dt: number): void {
    const a = this.currentAnim();
    if (a !== this.anim) {
      this.anim = a;
      this.animTime = 0;
    } else this.animTime += dt;
  }

  view(): CharacterView {
    // EMP-BEAD (CharacterView.inkBeads / finishable: contract additions pending, typed through a cast until they land)
    // (huntDragon: the key is there only while one lives)
    const huntDragon: HuntDragonView | null = this.dragon ? this.dragon.view() : null;
    return Object.assign(this.baseView(), { inkBeads: this.inkBeads(), finishable: false }, huntDragon ? { huntDragon } : null);
  }
  /** CharacterView.castPattern / castPhase / castT / castAim (the contract's cast fields; VFX's fan target marker reads them):
   *  her planned pattern through the rise and the charge (the staged pattern once decided), the released one through her
   *  release pose. A ring is not one of the contract's patterns ('bolts' | 'line' | 'fan'): none is published for it. */
  private castView(): Pick<CharacterView, 'castPattern' | 'castPhase' | 'castT' | 'castAim'> {
    const pub = (p: Pattern | undefined): 'line' | 'fan' | undefined => (p === 'fan' || p === 'line' ? p : undefined);
    if (this.act === 'rise' || this.act === 'charge') {
      const pat = pub(this.pendingRelease?.pat ?? this.castQueue[0]);
      if (!pat) return {};
      const dur = this.act === 'rise' ? EMPRESS.levitate.rise : Math.max(FIXED_DT, this.charge);
      const at = this.pendingRelease?.P ?? this.castTarget ?? this.perceived;
      return { castPattern: pat, castPhase: this.act, castT: clamp(this.actT / dur, 0, 1), ...(at ? { castAim: yawOf({ x: at.x - this.pos.x, y: 0, z: at.z - this.pos.z }) } : {}) };
    }
    if (this.act === 'cast' && this.shownCast) {
      const pat = pub(this.shownCast.pat);
      if (!pat) return {};
      return { castPattern: pat, castPhase: 'release', castT: clamp(this.actT / EMPRESS.timing.castPose, 0, 1), castAim: this.shownCast.aim };
    }
    return {};
  }
  private baseView(): CharacterView {
    const cutT = this.act === 'cutTell' ? (this.cutsLeft === 2 ? this.actT : this.actT - EMPRESS.twoCut.telegraph) : 0;
    const cutDur = this.cutsLeft === 2 ? EMPRESS.twoCut.telegraph : this.cutGap();
    const telegraph = this.act === 'rise' || this.act === 'charge' || this.act === 'dragon' ? ('fire' as const) : this.act === 'cutTell' && cutT < cutDur ? ('slash' as const) : undefined;
    // (a) committed: a cut past its commit point (it stops tracking); a cast in its last castCommit s before the release
    const committed =
      (this.act === 'cutTell' && cutT >= cutDur * EMPRESS_AI.cutCommit) || (this.act === 'charge' && (!!this.pendingRelease || this.actT >= this.charge - EMPRESS_AI.castCommit));
    return {
      id: this.id,
      kind: 'shogun',
      boss: 'dragonEmpress',
      pos: { ...this.pos },
      vel: { ...this.vel },
      yaw: this.yaw,
      anim: this.anim,
      animTime: this.animTime,
      animProgress: this.progress(),
      comboIndex: this.act === 'cutTell' ? 2 - this.cutsLeft : 0,
      charge: this.castCharge(),
      grounded: this.grounded && !this.levitating() && this.act !== 'descend' && this.act !== 'hover',
      wallNormal: null,
      climbDir: null,
      height: H,
      hp: this.health.hp,
      maxHp: this.health.max,
      invulnerable: false,
      hitFlash: this.health.flash01,
      awareness: this.awareness(),
      hidden: false,
      aim: null,
      targetId: this.engaged ? this.playerId : null,
      ...(telegraph ? { telegraph } : {}),
      ...(telegraph && committed ? { telegraphCommitted: true } : {}),
      ...this.castView(),
      // her opening holds every fire of hers back (openingActive): how long until it can hurt again, for VFX's embers
      ...(this.openingActive(this.lastTime) ? { fireHeldFor: this.windowUntil - this.lastTime } : {}),
    };
  }

  /** Burning patches + live effects for a renderer (POC); the game reads fireField(physics).views() directly. */
  fireViews(): FireZoneView[] {
    return this.fire ? this.fire.views() : [];
  }
  /** Bolts in flight (tests). */
  boltIds(): number[] {
    return [...this.bolts];
  }
}

/**
 * E9: a hit of his SWORD (the only thing that ends her latch): the swipe, the circular charge, the heavy stroke and its
 * launcher, the sprint slash, the slide's leg cut, a drop attack, an assassination, the rush — never a thrown hit, his
 * Fire or its burn, a hazard, or anything an enemy deals.
 */
const BLADE_KINDS: ReadonlySet<HitInfo['kind']> = new Set<HitInfo['kind']>(['swipe', 'spin', 'heavy', 'launcher', 'sprintSlash', 'legSweep', 'drop', 'assassination', 'rush']);
const isBladeHit = (hit: HitInfo): boolean => BLADE_KINDS.has(hit.kind) && !isThrownHit(hit);

/** groundTell.reach rays for a ring (the contract's minimum is 4). */
const RING_RAYS = 96;

function segNearestXZ(a: Vec3, b: Vec3, p: Vec3): { x: number; z: number } {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 1e-9 ? clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / l2, 0, 1) : 0;
  return { x: a.x + dx * t, z: a.z + dz * t };
}
function segDistXZ(a: Vec3, b: Vec3, p: Vec3): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 1e-9 ? clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / l2, 0, 1) : 0;
  return Math.hypot(a.x + dx * t - p.x, a.z + dz * t - p.z);
}

/** EnemyFactory for the Dragon Empress (spawn kind 'shogun', boss 'dragonEmpress'). */
export const createDragonEmpress = (spawn: EnemySpawn, level: Level, deps: EnemyDeps): EmpressActor => new EmpressActor(spawn, level, deps);
export const isEmpress = (a: Actor): a is EmpressActor => a instanceof EmpressActor;

void flightPath;
void ({} as ProjectileView);
