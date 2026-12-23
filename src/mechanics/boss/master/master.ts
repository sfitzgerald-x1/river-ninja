// THE SHOGUN, REDESIGNED (final boss of the run; plan §11.4 item 4; numbers: shared SHOGUN_MASTER). Black and gold, a
// master of combat — not a brute: human-sized, quick, and he has what the player has (rush, fire, the shadow step).
//
//   PHASE 1 (100–66 %) THE SWORD
//     CHAIN    tell 0.5 s ('slash') → three cuts 140° / 2.6 m (1, 1, 2 pips), the second 0.35 s after the first, the
//              THIRD DELAYED 0.6 s (it catches a panic roll); each cut has its own `enemyTelegraph` (its real lead time)
//              and a step; he re-aims between cuts by at most 60°; recover 0.9 s = the punish window.
//     COUNTER  two LIGHT sword hits on him within 0.8 s (outside a stagger / recovery / roar) → a 0.25 s sidestep with
//              i-frames to the player's flank → tell 0.35 s ('slash') → a cut (2 pips) → recover 0.8 s. A single timed
//              hit, a finisher, a spin, a drop attack, a shuriken or a hit in his recovery is never countered.
//     RUSH     from ≥ 5 m: tell 0.6 s ('rush', facing locked at 0.4 s) → 10 m in 0.25 s (half-width 1.0 m, 2 pips,
//              'enemyRush'); stops at solids, ledges and bodies, no stun; recover 0.9 s.
//   PHASE 2 (66–33 %) + FIRE: he levitates (≤ 2.0 m, under the ceiling), charges 1.0 s ('fire'), casts three fire bolts
//              (real projectiles through the kit's factory, view kind 'fireBolt', hit 'enemyFire', 1 pip; dodgeable,
//              cuttable) at the player's perceived position and lead; each leaves burning ground (2.2 m, 4 s; never
//              > 30 % of the floor, never on water, never cutting the last unburnt path between the two of them).
//              Three shuriken hits during one levitation, a drop attack or the player's Fire burst BREAK it: he falls,
//              stunned 1.5 s. Cooldown 6 s; a completed cast lands into a 1.0 s recovery.
//   PHASE 3 (33–0 %) + SHADOW STEP: after every third combo, or when the player is out of sight > 1.5 s or on a perch he
//              cannot reach: vanish 0.3 s → a portal behind / beside the player (blink rules of src/mechanics/ronin) →
//              tell 0.45 s ('leap') → one cut (2 pips) → EXPOSED 0.7 s (× 1.25, no counter). Cooldown 4 s. Rush →
//              chain and fire → step chain into each other.
//   ANTI-AIR   a diving player (feet > 1.2 m above him, ≤ 3 m away, falling): tell 0.4 s ('slash') → a rising cut, 1 pip.
//   PHASES     `bossPhase` at 66 % and 33 %, each with a 1.2 s ROAR (invulnerable; pushes a near player back ≈ 3 m, no
//              damage). Poise 120 (heavy hits only: finishers, spins, drops, bursts) → stagger 1.8 s, damage × 1.5.
//   ABILITIES  the player's BERSERK: he gives ground, circles and casts instead of feeding hits into invincibility.
//              FIRE: its burst pushes him and breaks a levitation; he sidesteps a visible bolt when free (≤ 1 per 4 s).
//              PHASE: a phased player is LOST, not gone — one rush at the last known position, then he holds the hall's
//              centre, turning; the shadow strike that ends it lands × 1.5 but never staggers him.
import { claimLiveId } from '../shared/liveIds';
import { BODY_SIZE } from '../../../core/contract';
import type { Actor, AnimState, CharacterView, EnemySpawn, Fort, GameEvents, HitInfo, Level, ProjectileLike, SimContext, Solid } from '../../../core/contract';
import { BOSS_NAMES, FIXED_DT } from '../../../core/contract';
import type { Box3, Vec3 } from '../../../core/math';
import { angleDiff, clamp, distXZ, forwardFromYaw, Rng, wrapAngle } from '../../../core/math';
import { bodyBox, type Body } from '../../../core/physics';
import { hazardAt, Steering } from '../../enemies';
import { isAmbushHit } from '../../heavy/ambush';
import { fireLeavesPath } from '../../shared/firepath';
import { blinkSpotOk, findPortal, gateSideOf, handoffGapFor, safePointNear, type Blinker } from '../../ronin/blink';
import { wardClearOf } from '../../phantom';
import { deliverHit, EVADED, Health, makeHit, NO_HIT, poiseOf, type HitResultEx, type MechanicsHitInfo, DELIBERATE_EVADES } from '../../shared/damage';
import { fortOf, throwShuriken, type AlertReason, type BossActor, type EnemyDeps, type ShurikenSpec } from '../../shared/enemy';
import { fireField, type FireSpec } from '../../shared/fire';
import { bodyInHazardAt, restoreStep, snapStep } from '../shared/stepguard';
import { armourMul, castBreakOf, isThrownHit } from '../../shared/damage';
import { ECHO, MasterEcho } from './echo';
import { facingWedge, HitOnce, hostileTo, swipePlaneNormal, targetsInCapsule, targetsInSphere, targetsInWedge, type Wedge } from '../../shared/hitbox';
import { applyGravity, placeOnGround, isUnstandableTop, offTrunkTop, onCapAt } from '../../shared/kinematics';
import { canSee, stealthOf } from '../../shared/perception';
import { applySeparation, passesThroughBodies } from '../../shared/separation';
import { yawToward } from '../../shared/targeting';
import { ABILITY, AMBUSH, COMBAT, EMPRESS, FIRE, MOVE, NINJA, SHOGUN_MASTER as M } from '../../shared/tuning';
import { emitGroundTellEnd, LIT_FLARE as LINE_LIT_FLARE, nextTellId } from '../groundTells';
import { DEPTH, swipeTiming, type SwipeEventExtra } from '../../combat/depth';
/** The player's swing as combat's `swipe` event publishes it (+ depth's extra: the riposte flag; sprint / slide: `kind`). */
type SwingSeen = GameEvents['swipe'] & Partial<SwipeEventExtra> & { kind?: string };
import { BoundsMemo } from '../shared/boundsmemo';
import { closePending, gateSolid, inDoorway } from '../shared/doorline';
import { planCovers, RunLedger, RUN_LEDGER_STATS } from '../shared/runledger';

/** SHOGUN-PRESENCE: ONE number scales everything that is HIM — body (collision, separation, bounds, every body-box check:
 *  walk home, blink, shadow-step landing, safe points), hurtbox, eye / chest (perception, auto-target, bolt spawn), sword
 *  reach and every attack volume, the stand-offs tied to his reach, his step height. NOT scaled: HP, damage, poise, every
 *  timing, fire patches / cover cap, the rush's travel, levitation height, walk-home / leash / court. The view publishes
 *  the scaled height and radius (the renderer scales the model from `height`). */
export const MASTER_SCALE = 1.25;
export const MR = M.radius * MASTER_SCALE;
export const MH = M.height * MASTER_SCALE;
const CHEST = MH * 0.62;
/** THE BLADE'S HEIGHT — main's, in absolute metres, NOT his scaled body: every ATTACK volume's vertical extent (the
 *  chain / counter / shadow-step wedges from his feet to this; the rush capsule and the strikes' line-of-sight origin at
 *  BLADE_CHEST). His body, hurtbox, chest / eye for perception and targeting are MH / CHEST (1.25×). Never tie these
 *  back to MH: a taller body does not make a taller cut (SIZE.1). */
export const BLADE_H = M.height;
const BLADE_CHEST = M.height * 0.62;
/** His sword's reach (every cut: chain, counter, shadow-step strike) and the rush's blade half-width, scaled with him. */
// (SHOGUN-PRESENCE, the Lead's ruling X2) only his BODY is 1.25×: height, radius, hurtbox, chest / eye, step height,
// separation and contact, footprint. EVERY distance of the fight — every cut's reach and every stand-off — is main's,
// centre to centre. (The bisection: this fight's dodge margin is ~0.1 m of blade reach from his centre; nothing may
// change it without the full bench.) His own travel still stops at body CONTACT (clipAtBody: the combined radii +
// 0.05 m, 0.9625 m now against main's 0.85 m) — he never shoves the player.
export const CHAIN_RANGE = M.chain.range;
/** (review of 72c708c) what stopped a dash-in's travel (`dashTravel`): nothing, a solid / riser, the player's body, a
 *  hazard (kill volume, deep water, fire), or a drop / no ground. */
export type DashStop = 'none' | 'solid' | 'body' | 'hazard' | 'drop';
/** P2: the pattern of his levitated cast (contract `CharacterView.castPattern`) */
export type CastPattern = 'bolts' | 'line' | 'fan';
/** A thrown fire's announced disc (`groundTell` 'fireDisc'): `a` its published centre, `end` where its bolt comes down
 *  (what `ignite` is given, so it finds the same ground), `due` the sim time it was announced for, `open` until it is lit
 *  or cancelled — once, whoever asks. */
interface FireDisc {
  tellId: number;
  a: Vec3;
  end: Vec3;
  due: number;
  open: boolean;
}
/** A bolt of his in the air. `spent`: its own flight ended it (a body, or its life) — a bolt gone without it was cut. */
interface FlyingBolt {
  p: ProjectileLike;
  last: Vec3;
  radius: number;
  disc: FireDisc | null;
  spent: boolean;
}
/** s a bolt flies on past its aim point before its life ends */
const BOLT_SPARE = 0.6;
/** m (XZ): a fire lit this near its announced centre is the announced one (`onlyAnnounced: false` only) */
const DISC_TOL = 0.35;
/** `s` seconds in whole steps, as the sim counts them (a hair under a step boundary is that boundary) */
const wholeSteps = (s: number): number => Math.ceil(s / FIXED_DT - 1e-6) * FIXED_DT;
/** his footprint's fire samples (as `footOk`): the centre and four points at his radius, as (dx, dz) pairs */
const FOOT_RING = [0, 0, MR, 0, -MR, 0, 0, MR, 0, -MR];
/** m: the longest step a chain cut takes into the player (the shortest is MASTER_AI.cutStep) */
const CUT_STEP_MAX = 1.6;
export const RUSH_HALF = M.rush.halfWidth;
/** The distance from which he rushes rather than closing into his chain: a stand-off tied to his reach (scaled); the
 *  rush's TRAVEL (M.rush.distance) is not. */
export const RUSH_MIN = M.rush.minRange;
/** His step height (stairs, kerbs, his clearance checks), scaled with him. */
const STEP = MOVE.stepHeight * MASTER_SCALE;
/** TIP INVARIANCE (the Lead's ruling): his reach grows by REACH_DELTA, and every stand-off tied to his reach moves by the
 *  same amount, ADDITIVELY — he fights from REACH_DELTA farther, so the blade's tip lands where it lands at 1.0× relative
 *  to the player and the player's answers (a roll back, a sidestep, stepping in) keep their windows. His stride per cut
 *  and every lunge / close-in speed stay unscaled. */
/** The stand-off delta: 0 under X2 (every stand-off is main's). Kept as the one place a future reach change would be
 *  added to every stand-off (and to the bots' bands, and the reach stop's contact term). */
export const REACH_DELTA = CHAIN_RANGE - M.chain.range;
/** (tip invariance) the nearest his blade's approach brings him to the player: the 1.0× body contact (his 1.0× radius +
 *  the player's + 5 cm) + the reach delta. */
const REACH_STOP = M.radius + BODY_SIZE.player.radius + 0.05 + REACH_DELTA;

/** Master timings not in the shared table (propose to the lead after measuring). */
export const MASTER_AI = {
  /** SHOGUN-PRESENCE B — FOOTWORK between attacks (tells and openings unchanged; none of these moves is an attack, and a
   *  hit lands during every one of them). REACT: a light swing STARTED with him at the edge of its reach (reach − 0.3 …
   *  reach + 0.8, the reach being the swing's radius + his body) → a side- or backstep, then a short recover (an
   *  opening); real-time cooldown, at most one per two swings. DASH: from `dash.from` (his reach band + the delta) a
   *  crouch tell, then a dash that ends at his chain range, into the chain's own tell. HOP: after a whiffed chain's full
   *  recover or a broken cast's full stun, a hop to a new angle round the player. */
  /** THE ENGAGE BEAT: engaging from `dormant` (the player entered his hall) he holds his ground and turns to face the
   *  player at his ordinary turn rate for this long — no attack, no stalk, no step — in place of the 0.6 s engage
   *  cooldown (`footwork` 'engage'). Hittable throughout; only a stagger cuts it short. Once per engagement from dormant
   *  (a re-engage from waiting / return after a leash keeps the 0.6 s). */
  engageBeat: 1.2,
  foot: {
    // react: answers only a light swing that by a CONSERVATIVE reading of the real hit test would NOT hit him (the Lead's
    // ruling on review of 7bee75e: the step never evades a hit that would have landed) — `near` m beyond the swing's longest
    // reach (its radius + his radius + the combo step's longest lunge, COMBAT.swipeLungeMax) at most; `margin` m and
    // `marginDeg` ° widen the hit test so it over-approximates the real one
    react: { near: 1.0, margin: 0.2, marginDeg: 8, dist: 2.4, time: 0.25, recover: 0.35, cooldown: 2.5, perSwings: 2 },
    dash: { tell: 0.25, time: 0.2, maxDist: 4, from: [4 + REACH_DELTA, 6 + REACH_DELTA] as const, cooldown: 4 },
    hop: { time: 0.3, dist: 2.5, height: 0.35, turnDeg: 60 },
  },
  scale: MASTER_SCALE, // (SHOGUN-PRESENCE) the one size constant — see MASTER_SCALE
  vision: { range: 30, halfAngleDeg: 85, upDeg: 60, downDeg: 60, eyeHeight: MH - 0.15 },
  feel: 3.0, // m: he feels a player this close even out of sight
  chainRange: 3.0 + REACH_DELTA, // m: starts the chain at or inside this (the cut reaches 2.6 from his chest + a step) (+ the reach delta)
  circleRange: [2.4 + REACH_DELTA, 6.0 + REACH_DELTA] as readonly number[], // B (i) STALK: from main's inner circling distance to 6 m (+ the reach delta) — he still spends time inside the counter's trigger distance
  circleSpeed: 4.2, // B (i) the stalk's pace (was 3.2)
  cutStep: 0.6, // m he steps with each cut (unscaled: tip invariance)
  cutStepTime: 0.12,
  cutKnockback: 5,
  reaimDeg: 60, // max re-aim between cuts
  windupTurnRate: 3.0, // rad/s while a tell tracks the player (M2: he pivots, never snaps)
  turnRate: 7.0, // rad/s walking / circling
  lookRateMul: 2.2, // head / shoulders turn this much faster than the feet (they lead the turn by ≈ 0.15 s)…
  lookMaxOff: 1.2, // …by at most this (rad)
  accelOmega: 19, // critically damped velocity follow: ≈ 0.25 s to run speed…
  decelOmega: 26, // …≈ 0.18 s to a stop
  weightShift: 0.15, // s 'planted' after stopping from a run
  plant: [0.12, 0.2] as readonly number[], // s feet still before a committed tell ends
  circleBreath: 1.8, // m the stalking radius drifts round the band's middle (B (i): the whole band; was 0.6)
  circleSpeedMin: 0.6, // × circleSpeed (to 1.0)
  dirChange: [1.5, 3] as readonly number[], // s between changes of circling direction // (B (i): direction flips every 1.5–3 s)
  hesitate: [0.2, 0.5] as readonly number[], // s still, on some of those changes…
  hesitateChance: 0.35,
  // M2.2 TEMPO: inside tempoRange he lets at most tempoMax s pass between the end of an exchange and the next commit
  // (Infinity = off); he commits to the chain from commitRange (the close-in during its tell covers the rest);
  // hesitations last ≤ hesitateMax, at most one per exchange when hesitateOnce
  tempoMax: 1.0 as number,
  // THE TWO STAGES (the user: "a two stage boss, where if you clear the first half of the health (which is beefier than the
  // other bosses) you crack his armor and he plays more fast and aggressive"). STAGE 1 (armoured): pools[0] HP, his kit
  // as built; from fireAt of that pool his fire (phase 2). THE BREAK when it reaches 0 (no damage carries over): every
  // attack, bolt and patch of his ends; a kneel (`stagger`, exposed) of breakKneel s in which hits land on stage 2's pool,
  // capped at kneelCapFrac of it; then his roar (untouchable); his first attack ≥ firstAttack s after it. STAGE 2
  // (cracked): pools[1] HP, poise poise2, the Bandit King's RAGE as his baseline (`rage`).
  // (the user's ruling, 2026-12-19: four braziers in the hall, stage 1 kept hard, stage 2 "down by 20") pools 340 / 420
  stages: { pools: [340, 420] as readonly number[], fireAt: 0.6, breakKneel: 2.5, kneelCapFrac: 0.15, firstAttack: 1.0, poise2: 90 },
  // STAGE 2, CRACKED (the bench's V14, the Mechanics Lead's pick): hits outside an OPENING (a recovery, a stagger / stun /
  // broken cast, an exposed window, the kneel) deal `outsideOpening` × (the armour is cracked, not gone); his tempo commits
  // the chain from as far as its first cut reaches (DASH_CHAIN_MAX) with a gap floor of `gapFloor` s after a recovery;
  // his shadow step every `stepEveryNth` combos — every `stepEveryNthLow` once his stage-2 pool is at or below `lowBelow`
  // of its max — every one a vanish with `echoes` phantom echoes (`echoesLow` below `lowBelow`; echo.ts). His reappear
  // point is chosen LATE (when his portal opens) and his own cut goes active `hisCutAfter` s after the last echo's: the
  // motor's roll-to-roll interval + 0.1 s, so a player who rolled the last echo can roll his cut too (the Lead's rule:
  // a string is a read only if every cut in it can be answered by a player who answered the one before).
  stage2: {
    outsideOpening: 0.5,
    gapFloor: 0.1,
    stepEveryNth: 2,
    stepEveryNthLow: 1,
    lowBelow: 0.5,
    echoes: 2,
    echoesLow: 3,
    hisCutAfter: MOVE.dodgeCooldown + 0.1,
    // his own cut that ENDS A STRING (after ≥ 1 echo, in stage 2) deals this many pips — the read failed twice costs
    // more; a plain step (no echoes) keeps the step's 2. Guards (stringcut.test): no hit of his above 3; a string takes
    // at most 4 (mercy covers the echoes' span, so one echo lands, then this cut); a player at full health survives it.
    stringCutDamage: 3,
    // (Sol's play of 370c956) the rage SHOWN: `CharacterView.enragedT` is a standing state in stage 2, not a countdown —
    // every renderer tests only > 0 — published from the first tick of the roar after the armour break, on every tick of
    // stage 2 while he lives (attacks, staggers, the vanish); never in stage 1 or the kneel. Absent again only at his
    // death and on a fight reset (VFX's "rage spent" burst)
    rageShown: 1,
  },
  // STAGE 2's RAGE (the Bandit King's, P1): every tell keeps its full length; the commit tempo shortens (tempoMax, his
  // gap to its floor); light hits build no counter; a rush is followed by a second (its own full tell) after
  // `secondRushPause`; a poise break staggers him `breakStagger` s, then the rage goes on.
  rage: { tempoMax: 0.3, secondRushPause: 0.25, breakStagger: 2.5 },
  tempoRange: 6,
  commitRange: 3.0 + REACH_DELTA, // (+ the reach delta)
  hesitateMax: 0.3,
  hesitateOnce: true as boolean,
  yieldPerChain: 0.3, // m he gives to a body pressing into him, per chain / contact (job 3.2 B2)
  yieldReset: 0.5, // s without contact before the budget is fresh
  tempoFeint: 0.25, // M2.2: share of tempo commits that open with a feint (the real chain follows it)
  plantCut1: 0.12 as number | null, // M2.2: a fixed plant before the chain's FIRST cut (null: the seeded plant range)
  cutAhead: 0, // M2.2 knob: cut 1 measured from the end of its own step up to this far — 0 (M2.3): with 0.8 the roll
  // window of cut 1 shrank 28 → 17 frames; the deeper close-in + the 0.12 s plant already catch a backing walker (20 / 20)
  feintEvery: 4, // s at least between feints (a half-step in that commits to nothing)
  feintTime: 0.36, // s in and back
  feintSpeed: 4.5,
  feintChancePerS: 0.5,
  // (M2.4: EVERY admitted feint queues a full chain — see startFeint)
  feintFollow: [0.3, 0.6] as readonly number[], // …this long after it starts
  behindDeg: 100, // M2.1: a player this far off his facing inside behindRange…
  behindRange: 3,
  behindFor: 0.4, // …for this long is answered (counter sidestep, or a spinning first cut)
  spinTurnRate: 12, // rad/s: the spinning first cut's tell (same tell length)
  whiffRange: 3.5 + REACH_DELTA, // (+ the reach delta: a stand-off) m: a player heavy / sprint attack started this close, in front, that misses him → the counter
  approachArc: 0.35, // lateral offset of an approach, × distance (≤ 2.5 m): approaches curve
  preStepChance: 0.15, // a side-step to change the line before a chain
  preStepTime: 0.28,
  preStepSpeed: 4.0,
  gap: [0.2, 0.5] as readonly number[], // s between exchanges (seeded)
  gapFloorAfterRecover: 0.3,
  unreachableAfter: 1.5, // s with no way to reach the player → he cuts projectiles out of the air (and casts from phase 2)
  unreachableReset: 20, // s unreachable → the encounter resets
  latchDwell: 0.5, // s the player must stand GROUNDED on reachable ground before the latch ends (job 3.8b)
  roarClear: 0.4, // m kept from the last safe point when the roar's push is shortened
  windupCloseTo: 1.2 + REACH_DELTA, // m: during the chain's tell he closes in to this… (+ the reach delta)
  windupCloseSpeed: M.runSpeed, // …at his full run (a backing player is caught; a roll still beats it)
  attackGap: 0.25, // (the floor of the seeded gap; see `gap`)
  rushCooldown: 2.5,
  rushRecoverChained: 0.3, // phase 3: a rush that lands near the player flows into the chain
  /**
   * THE RUSH ENDS IN A SLICE (the user: "any rush attacks hold the sword the correct way and end in a slice, rather than
   * just a rush with the point of the sword"; the Lead's ruling): NO blade while he runs; at his stop (a body, a solid,
   * or the full distance) he plants for `ticks` ticks and CUTS on tick `contactTick` (k from the stop: the first planted
   * tick is k = 1) — a wedge of `reach` m, `arcDeg` wide, at blade height. THE HIT = that wedge ∩ (the lane he was to
   * run — M.rush.distance + 0.7 m, radius RUSH_HALF — ∪ the same wedge at the stop predicted when the run starts: the
   * first solid along the line, else the full distance). Then `recover` s (today's 0.9 less the planted time, so the
   * window after contact stays ≈ 0.9 s).
   */
  // recover: his punishable time after the cut's contact is at least main's (contact → actionable 59 ticks at 3–12 m,
  // against 56–59 on main's point-first rush)
  rushCut: { reach: M.chain.range, arcDeg: 120, contactTick: 5, ticks: 12, recover: 0.85 },
  /** THE BLIND MASTER (the Lead's ruling on Phase invisibility — 10 s since the user's ruling of 2026-12-19, was 15 s;
   *  two rings still fit: measured on the moving row at 10 s, his first ring starts 1.1–3.25 s after the player goes
   *  invisible and his second 4.5–6.7 s after, in 20 of 20 seeds): after his first strike at the last known point
   *  he HUNTS — every `gap` s a target-free action: a FIRE RING (his own cast and tell; one bolt per floor point of
   *  `rings` round the last known point — 3 at 2.0 m and 7 at 5.0 m: one cast burns ≈ 91 % of the 7 m disk round it, two
   *  ≈ 99 % — rotated `ringRotDeg` per cast; `ringCooldown` s; under the cover cap and the safe-path rule like every
   *  patch of his) or, when a ring cannot be cast, a BLIND CHAIN (he walks `chainStep` m toward the centre of
   *  the nearest unburnt `sectorDeg` sector of the outer ring and cuts toward it). He never reads the player's pose while
   *  lost: his targets are functions of the last known point, his own position and his seeded rng. Any evidence (a hit
   *  on the player, a thrown hit leaving him) ends the invisibility anyway. */
  hunt: { gap: 1.0, rings: [{ r: 2.0, n: 3 }, { r: 5.0, n: 7 }] as const, ringRotDeg: 30, ringCooldown: 2.5, boltSpacing: 0.06, sectorDeg: 40, chainStep: 3, chainReach: 2.0, chainWalkMax: 4.5 },
  sidestepDist: 2.2, // (unscaled)
  boltDodgeCooldown: 4,
  boltSpeed: 17,
  boltRadius: 0.3,
  boltSpacing: 0.12, // s between the three bolts
  boltLead: 0.45, // s of the player's velocity added to the 2nd and 3rd bolts' aim
  boltSpread: 1.6, // m lateral offset of the 3rd bolt
  riseTime: 0.3,
  descendTime: 0.3,
  fireCoverageCap: 0.3,
  /** THE FIRE HE THROWS IS ANNOUNCED (the user: "a small warning flame means it will burn right there, no flame means
   *  safe"): every bolt of the three, the fan and the blind ring publishes the disc it will light (`groundTell`
   *  'fireDisc'). `announce` false: nothing is published (with `onlyAnnounced` his bolts then light nothing at all).
   *  `onlyAnnounced` (the Lead's ruling: "it burns only where it was announced; a cut bolt burns nothing"): a bolt that
   *  ends on a body still lights its announced disc, a cut one none. False: the fight before the ruling — a bolt lights
   *  the ground where it ended, announced or not; kept only to compare the two. */
  fireDiscs: { announce: true as boolean, onlyAnnounced: true as boolean },
  // P2 THE EMPRESS'S FIRE (the user's final boss: "all three"): his levitated cast takes her patterns in turn — `bolts`
  // (his own), her ground-drawn LINE and her five-bolt FAN (her numbers: shared EMPRESS.line / EMPRESS.fan) — and HER
  // break rule for all three (EMPRESS.levitate.breakStun stunned, then EMPRESS.levitate.landRecover exposed). In stage 2
  // his fire is RARE: the fan or the line only, one cast per `stage2Cooldown` s at most.
  cast: { patterns: ['bolts', 'line', 'fan'] as readonly CastPattern[], stage2: ['fan', 'line'] as readonly CastPattern[], stage2Cooldown: 18, lineRelease: 0.5, fanRelease: 0.2 },
  fireChanceClose: 0.35, // phase 2+: share of attack decisions that are a cast when fire is ready
  stunDamageMul: 1.5,
  antiAir: { telegraph: 0.4, radius: 1.8, lift: 2.6, damage: 1, recover: 0.6, minAbove: 1.2, maxDist: 3.0 + REACH_DELTA }, // (an attack volume: main's, absolute — SIZE.1)
  stepRadii: [1.7 + REACH_DELTA, 2.0 + REACH_DELTA, 2.3 + REACH_DELTA] as readonly number[], // (+ the reach delta)
  stepBands: [-1.0, -2.6] as readonly number[],
  stepVanish: 0.3,
  lostSightTime: 1.5,
  roarTime: 1.2,
  roarPush: 9, // m/s ≈ 3 m of push-back on the player's hurt deceleration
  roarRadius: 4.5,
  leashTime: 6,
  giveGround: 7, // m he keeps from a berserk player
  /** (M1, the Lead's ruling on Berserk at double rate) inside giveGround of a Berserk player he breaks off at this fraction
   *  of his run speed (was 0.55: a sprinting player stayed on him and the doubled rate traded freely into his neutral) */
  giveGroundSpeed: 1,
  /** the directions he tries, off straight away from the player (radians): the first that INCREASES his distance on
   *  valid footing (no solid, drop or fire — his own included) inside his court; none → cornered */
  giveGroundFan: [0, 0.5, -0.5, 1.0, -1.0, 1.4, -1.4] as readonly number[],
  /** (M1 review) CORNERED: he takes ONE clear tangent (the side with more room) and holds it ≥ cornerHold s, re-picking
   *  only after cornerBlock s blocked — no jitter between circling sides */
  cornerHold: 0.5,
  cornerBlock: 0.2,
  minHitSpacing: 0.25, // s: no two damaging hits on the player closer than this (any source)
  shadowStrikeWindow: 0.35, // s after the player stops being phased during which a hit is "the shadow strike"
  /** HURT ONLY IN HIS HALL (the Lead's rule): while his fort's gate is not yet solid, nothing the player does from OUTSIDE
   *  the door line takes health or poise from him — the hit is turned, and still engages him. (From the doorway he could
   *  be worn down by 250 of his 374 before the doors shut.) `cue`: what a turned hit looks like — 'sparks' as in his
   *  roar, 'guard' as on the heavy samurai's guard (the swing bounces); the numbers are the same. */
  hallOnly: { on: true as boolean, cue: 'sparks' as 'sparks' | 'guard' },
  hallThrowMemory: 5, // s a throw's origin is remembered (longer than anything the player throws can fly)
} as const;
/** (reviews of 72c708c and 24cee69) a dash-in hands over to the chain only from within this of the player — his first cut's
 *  reach (CHAIN_RANGE, 2.6 m) plus its longest stride (CUT_STEP_MAX, 1.6 m): 4.2 m, where cut 1 still lands — unless it
 *  stopped at the player's body. */
const DASH_CHAIN_MAX = CHAIN_RANGE + CUT_STEP_MAX;

type State =
  | 'dormant'
  | 'idle'
  | 'chainWindup'
  | 'chain'
  | 'counterStep'
  | 'counterWindup'
  | 'counterCut'
  | 'rushWindup'
  | 'rush'
  | 'levitate'
  | 'cast'
  | 'descend'
  | 'fall'
  | 'stun'
  | 'stepVanish'
  | 'stepTell'
  | 'antiAirWindup'
  | 'recover'
  | 'stagger'
  | 'roar'
  | 'dodge'
  | 'foot' // B: a footwork move (sidestep / backstep / dashTell / dashIn / hop)
  | 'footRecover' // B: the short recover after a reactive step (an opening)
  | 'return'
  | 'waiting'
  | 'limbo' // a step that went bad: bodyless and untouchable, ≤ 1 s looking for a free point (shared blink rules)
  | 'dead';
export type MasterAttack = 'chain' | 'rush' | 'fire' | 'step' | 'antiAir' | 'counter';

export interface MasterDebug {
  state: State;
  stateT: number;
  phase: 1 | 2 | 3;
  poise: number;
  attack: MasterAttack | null;
  exposed: boolean;
  counterHits: number;
  counterArmed: boolean;
  berserkAnswer: boolean;
  /** (M1) giving ground from a Berserk player and no direction increases his distance */
  cornered: boolean;
  lostPlayer: boolean;
  fireCoverage: number;
  firePatches: number;
  levitation: number;
  breakShurikens: number;
  portal: Vec3 | null;
  stepCandidates: { ground: number; spot: number; line: number };
  combos: number;
  cooldowns: { fire: number; rush: number; step: number };
  rushLine: { a: Vec3; b: Vec3 } | null;
  chainCut: number;
}

/**
 * THE BLEEDING SHOGUN — his ink beads: the user's "two ink beads per fight as built" — the Bandit King's contract: two
 * beads, one at 2/3 and one at 1/3 of his health, taken only in a BREAK THE PLAYER CAUSED, never at full health (the
 * user ruled the four earned beads out and slow regeneration in, for boss fights). The switches are kept: the four-bead
 * earned rule (B4u) was measured — decent 30/40, skilled 40/40, spam taking 0.00 beads a fight.
 *  - count: beads per fight.
 *  - minGap: s between two beads taken.
 *  - thresholds: false = all `count` beads available from the fight's start; true = one more each time his health drops
 *    below k / (count + 1).
 *  - earned: a bead is on offer in a BREAK THE PLAYER CAUSED (a broken cast's fall and stun, a poise stagger) AND in his
 *    recovery / exposed window after an attack of his that cost the player NO health (any drop in the player's health
 *    between that attack's start and the next marks it); false = the breaks only.
 *  - bank: 0 = on offer only inside that opening; > 0 = the earned bead stays on offer for this many s (one at a time).
 * Always: at most ONE bead per opening; never at full health (combat only asks while the player is hurt).
 */
export const MASTER_BEADS = { count: 2, minGap: 8, thresholds: true, earned: false, bank: 0 } as const;

/** Berserk as it is AT A HIT'S IMPACT: combat's own ability state (`hud().abilities`, Berserk's `active` seconds), not
 *  `view().berserk` — the player publishes the view only after combat's update, so for a sword hit resolved inside that
 *  update the view is one tick stale (false on the tick Berserk starts, true on the tick it ends). Falls back to the
 *  view for a player without a HUD. */
function berserkLive(p: Actor): boolean {
  const h = (p as unknown as { hud?(): { abilities?: { id: string; active?: number }[] } }).hud?.();
  if (h?.abilities) return (h.abilities.find((a) => a.id === 'berserk')?.active ?? 0) > 0;
  return (p.view() as { berserk?: boolean }).berserk === true;
}

/** Every state that STARTS something of his (an attack, a reaction, a movement): none is entered in the post-roar second.
 *  (Being hit — stagger, stun, fall, death — and the leash / limbo states are not starts.) */
/** (review of d89f8f5) how deep a body must stand in his footprint on his shown point to cancel the step (m) */
const STAND_ON_POINT = 0.15;
/** (review of c1a24fa) the tell re-check: the shown point's support within this of the shown elevation (m) */
const TELL_SUPPORT_TOL = 0.05;
export const LOCKED_STARTS: ReadonlySet<string> = new Set(['chainWindup', 'rushWindup', 'antiAirWindup', 'levitate', 'stepVanish', 'counterStep', 'counterWindup', 'dodge', 'foot']);
export class ShogunMaster implements BossActor {
  readonly id: number;
  readonly kind = 'shogun' as const;
  readonly faction = 'enemy' as const;
  readonly groupId: number;
  readonly major = true;
  readonly bodyWeight = M.bodyWeight;
  readonly health = new Health(MASTER_AI.stages.pools[0]); // (the stages) the CURRENT stage's pool
  pos: Vec3;
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw: number;
  poise: number = M.poise;

  private readonly rng: Rng;
  private readonly steer: Steering;
  private readonly post: Vec3;
  private readonly postYaw: number;
  private readonly fort: Fort | null;
  private gateClosed = false;
  private unlisten: (() => void)[] = [];
  private listening = false;

  private placed = false;
  private grounded = false;
  private wantYaw: number;
  private wish = { x: 0, z: 0 };
  /** off a trunk / ward top: the exit velocity he keeps (over his steering) until he lands on a footing (≤ 0.5 s) */
  private offTop = { x: 0, z: 0 };
  private offTopT = 0;
  private state: State = 'dormant';
  private stateT = 0;
  private engaged = false;
  private phase: 1 | 2 | 3 = 1;
  private roarsDue = 0;
  /** THE TWO STAGES: 1 armoured, 2 cracked (the rage is stage 2's baseline) */
  private stage: 1 | 2 = 1;
  /** (the rage shown) his roar after the armour break has begun: `enragedT` on every tick of stage 2 from then */
  private raging = false;
  /** (the spawn's `stage1HpMul`; the palace: the user's +10 % in his first half) his stage-1 pool as tuned for THIS spawn */
  private stage1Pool: number = MASTER_AI.stages.pools[0];
  /** (the stages) the spawn's `debugHp` ÷ the two pools' total (1 = as tuned) */
  private poolScale = 1;
  /** the armour break's kneel is running (hits capped on stage 2's pool), then its roar */
  private breaking = false;
  private kneelDealt = 0;
  private staggerFor: number = M.staggerTime;
  /** P1: 1 = the first rush of a rage pair is running; 2 = the second is due / running */
  private rushPair: 0 | 1 | 2 = 0;
  private presence = 1;
  private exposedT = 0;
  private ambushUsed = false;
  private defeatedSent = false;
  private deadTime = 0;
  private anim: AnimState = 'idle';
  private animTime = 0;

  // perception
  private seen = false;
  private lastKnown: Vec3 | null = null;
  private notSeenT = 0;
  private leashOut = 0;
  private lost = false;
  private lostRushDone = false;
  // B — footwork
  private foot: { kind: 'engage' | 'sidestep' | 'backstep' | 'dashTell' | 'dashIn' | 'hop'; from: Vec3; to: Vec3; dur: number; floorY: number; arc?: number; stoppedBy?: DashStop } | null = null;
  private reactCd = 0;
  private swingSeen: SwingSeen | null = null;
  private dashCd = 0;
  private swingsSinceStep: number = MASTER_AI.foot.react.perSwings;
  private hopDue = false;
  private bladeLanded = false;
  /** (B) the velocity his VIEW publishes during a glide move (footwork, counter sidestep, bolt dodge): the displacement
   *  actually applied this tick ÷ dt — never fed back into physics (his `vel` stays 0 there); null: publish `vel`. */
  private pubVel: Vec3 | null = null;
  // (the blind master) the hunt while the player is lost
  private huntNext = 0;
  private huntRingNext = 0;
  private huntRot = 0;
  private huntRings = 0;
  private huntAims: Vec3[] | null = null;
  private huntBurnt = new Set<number>();
  private huntWalk: { to: Vec3; heading: number } | null = null;
  private huntFor: Vec3 | null = null; // the last known point the current hunt is about
  private huntMissed: Vec3[] = []; // ring points his fire may not burn (a kick column): the blind chain's targets
  // (the blind master, review blocker 1) THE PLAYER AS HE KNOWS HIM. Every read of the player's position, velocity, yaw,
  // view or bounds that DECIDES anything goes through `seenPlayer(ctx)`: while he has LOST the player it returns a snapshot
  // frozen on the last tick he still had him (nothing extrapolated beyond what was already aimed), so a committed cast,
  // the shadow step, a chain's stride and `guardBolts` never read the hidden pose. Physical contact — hit delivery, body
  // clipping, a spot's overlap with the body — reads `bodyOf(ctx)`. A direct `ctx.player` is left only for identity and
  // liveness (and in `refreshLost` / `perceive`, the source); `hunt.test` pins that by source.
  private snap: { pos: Vec3; vel: Vec3; yaw: number; view: CharacterView; bounds: Box3 } | null = null;
  private ghost: { snap: object; of: Actor; a: Actor } | null = null;
  /** (test hook) reads through `seenPlayer`: the live player vs the frozen snapshot */
  readonly seenReads = { live: 0, frozen: 0 };
  /** (B-RESUME.2) the player's alive → dead transition, seen on his own update: only a DEATH ends in a blink home */
  private playerWasAlive = true;
  private deathHome = false;
  /** (B-RESUME.2 C) removed from the sim by the game (`retire`): nothing of this instance acts any more */
  retired = false;
  /** (B-RESUME.3) a second LIVE actor with an id already live in this sim: rejected before it registers anything — inert */
  inert = false;
  private idClaimed = false;
  /** every bolt he launched that may still be in the sim (a stuck one leaves `bolts` once it has lit its patch) */
  private launched: ProjectileLike[] = [];
  private phasedUntil = -Infinity; // a hit before this is the shadow strike (no poise)
  private berserk = false;
  private cornered = false;
  private cornerDir: number | null = null;
  private cornerHoldUntil = 0;
  private cornerBlocked = 0;
  /** (test hook) M1 switched off — main's give-ground (0.55 × run speed, straight away) and no wind-up abandon */
  static m1Off = false;
  private lastPlayerDamage = -Infinity;

  // attacks
  private attack: MasterAttack | null = null;
  private cooldown = 0.8;
  private rushCd = 0;
  private fireCd = 0;
  private stepCd = 0;
  private combos = 0;
  private stepDue = false;
  private hitOnce = new HitOnce();
  private recoverFor = 0;
  private cutIndex = 0;
  private cutYaw = 0;
  private cutAt = 0; // stateT of the next cut in the chain
  private stepping = 0; // s of cut-step left
  private stepDist: number = MASTER_AI.cutStep;
  private counterHits: number[] = [];
  private counterTo: Vec3 | null = null;
  private counterFrom: Vec3 | null = null;
  private rushYaw: number | null = null;
  private rushFrom: Vec3 | null = null;
  private rushLeft = 0;
  private rushStopped = false;
  private rushTravelled = 0;
  private rushChains = false;
  private floorY = 0;
  private lift = 0;
  private boltsLeft = 0;
  private boltT = 0;
  private bolts: FlyingBolt[] = [];
  /** (announced fire) the blind ring's discs, by place in the volley, published as its cast starts: null = its bolt lights
   *  nothing (never announced), or its bolt is thrown and carries the disc itself */
  private ringDiscs: (FireDisc | null)[] = [];
  /** (announced fire) discs whose bolt has ended early, on a body: their ground waits for the announced time */
  private waitingDiscs: { disc: FireDisc; radius: number }[] = [];
  /** P2: the current cast's pattern, and how many casts this fight (the cycle's index) */
  private castPattern: CastPattern = 'bolts';
  private casts = 0;
  /** P2: the line being drawn (its floor tell) — lit when the release ends */
  private castLine: { a: Vec3; b: Vec3 } | null = null;
  /** GROUND TELLS (the contract's announced lighting): the line tell published and not yet settled (lit or cancelled) —
   *  publishing only: no fight state reads it. Its id comes from the per-owner counter (groundTells.ts). */
  private lineTellPending = 0;
  private lineTellAt = 0;
  /** P2: the fan's / line's aim (yaw) and reach (m) as the release will use them — tracked through the charge, fixed at
   *  the release (the view's castAim / castReach) */
  private castAimYaw: number | null = null;
  private castReachM: number[] = [];
  private castAimFixed = false;
  private firePatches: number[] = [];
  /** P3: his phantom echoes (stage 2), the vanish's hold while they cut */
  private echoes: MasterEcho[] = [];
  private vanishHold = 0;
  private echoSeq = 0;
  /** (review of bc60809) nothing of his STARTS before this time — set to the roar's end + MASTER_AI.stages.firstAttack */
  private noStartUntil = -Infinity;
  /** (test seam) start states refused by the post-roar guard in setState — a starter that forgot to ask lands here */
  refusedStarts = 0;
  /** a vanish's echoes still wait on his own strike (any other way out of the step removes them) */
  private echoesPending = false;
  /** (the string) his reappear point is chosen when his portal opens — after the echoes' cuts — not when he vanishes */
  private lateAim = false;
  /** (the string) an echo of this vanish SWUNG: his own cut ends a string (MASTER_AI.stage2.stringCutDamage) */
  private stringCut = false;
  /** (test hook) false: his stage-2 shadow step is a plain step (no echoes) — the tests that measure the step itself */
  echoesOn = true;
  /** what his last delivery to the player did, and when (stage 2's earned window reads it) */
  private playerOutcome: { t: number; kind: 'landed' | 'dodged' | 'refused' } | null = null;
  private breakShurikens = 0;
  private portal: Vec3 | null = null;
  private vanishFrom: Vec3 | null = null;
  private stepTargetY = -Infinity;
  private stepRejects = { ground: 0, spot: 0, line: 0 };
  private boltDodgeReady = 0;
  private bestD = Infinity;
  private stuckSince = 0;
  private detour: Vec3 | null = null;
  private detourUntil = -Infinity;
  private detourSide = 1;
  private dodgeFrom: Vec3 | null = null;
  private dodgeTo: Vec3 | null = null;
  private lastValid: Vec3 | null = null;
  // M2 motion
  private acc = { x: 0, z: 0 };
  private lookYaw = 0;
  private turnDir: -1 | 0 | 1 = 0;
  private plantFor = 0.15;
  private planted = false;
  private weightShiftUntil = -Infinity;
  private feintUntil = -Infinity;
  private feintStart = -Infinity;
  private feintNext = 0;
  private hesitateUntil = -Infinity;
  private yieldUsed = 0; // m of ground given to a body pressing into him (this chain / this contact)
  private contactAt = -Infinity; // the last step the player was in (near) contact
  private exchangeEndedAt = -Infinity; // M2.2: the end of his last exchange (the tempo clock)
  private hesitated = false; // M2.2: a hesitation already spent in this exchange
  private spinCut = false; // the chain's tell turns fast (the answer to a player behind him)
  private feintFollowAt = -1; // a feint that MEANS something: the real chain at this time
  private behindT = 0; // s the player has stood behind him inside 3 m
  private whiffWatch = false; // a player heavy / sprint attack started in his face…
  private whiffHit = false; // …and whether it touched him
  private hitByPlayerAt = -Infinity; // the player's last hit that landed on him
  private preStepUntil = -Infinity;
  private preStepDir = { x: 0, z: 0 };
  private preStepped = false;
  private approachSide = 1;
  private noise = [0, 0, 0];
  private clock = 0;
  // (B4u) his ink beads: see MASTER_BEADS
  private beadsHeld: number = MASTER_BEADS.thresholds ? 0 : MASTER_BEADS.count;
  private beadsTaken = 0;
  private openingId = 0;
  private beadOpening = -1;
  private lastBeadAt = -Infinity;
  private bankedAt = -Infinity;
  private attackKind = '';
  private attackHitPlayer = false;
  private vaultFrom: Vec3 | null = null; // (vault) where his last steering vault took off
  private vaultBlockUntil = -Infinity; // (vault) no steering vault before this (one just failed to carry him over)
  private boltNotices: { pos: Vec3; vel: Vec3 }[] = [];
  /** (hallOnly) the player's throws in flight, by projectile id: was he inside when he let go, and when that was. HIS throws outlive
   *  this encounter (a leash-out cuts only the Shogun's own bolts), so a reset keeps them; each is forgotten once it hits, or by age. */
  private throwsFrom = new Map<number, { inside: boolean; at: number }>();
  private unreachableT = 0;
  private unreachable = false;
  /** (job 3.7b, plan §11.13) after his UNREACHABLE reset the same player cannot re-engage him by sight or a thrown hit;
   *  it ends when he is home and the player stands on ground he can reach, the player is beyond his leash, or a real
   *  MELEE hit of the player's lands. */
  private latched = false;
  private latchDwell = 0; // (job 3.8b) continuous time the player has stood GROUNDED on ground he can reach
  private latchCell = '';
  private latchCellOk = false;
  private latchCellAt = -Infinity; // (job 3.9b) when the cached reachability was computed
  private reachAt = -Infinity;
  private reachCache = true;
  private limboSince = -Infinity;
  private frame = 0;

  constructor(spawn: EnemySpawn, level: Level, private readonly deps: EnemyDeps) {
    this.id = spawn.id;
    this.groupId = spawn.groupId;
    this.pos = { ...spawn.pos };
    this.post = { ...spawn.pos };
    this.yaw = this.wantYaw = this.postYaw = spawn.yaw;
    this.fort = fortOf(level, spawn);
    this.rng = new Rng((Math.imul(spawn.id, 2246822519) ^ 0x5bd1) >>> 0);
    this.noise = [this.rng.range(0, 100), this.rng.range(0, 100), this.rng.range(0, 100)];
    this.lookYaw = spawn.yaw;
    this.steer = new Steering(this.rng.chance(0.5) ? 1 : -1);
    // (the stages; test builds' `?bosshp=N`) the spawn's debugHp is the TOTAL of his two pools, split in their proportion
    const dbg = spawn.debugHp;
    const mul = spawn.stage1HpMul;
    if (mul !== undefined && Number.isFinite(mul) && mul > 0) this.stage1Pool = Math.max(1, Math.round(MASTER_AI.stages.pools[0] * mul));
    if (dbg !== undefined && dbg > 0) this.poolScale = dbg / (this.stage1Pool + MASTER_AI.stages.pools[1]);
    this.health.max = this.health.hp = this.stagePool(1);
  }

  // ---------------------------------------------------------------- basics
  /** An immutable snapshot; the same object may be returned while the actor has not moved. */
  bounds(): Box3 {
    return this.boundsMemo.get(this.pos, MR, MH);
  }
  private readonly boundsMemo = new BoundsMemo();
  alive(): boolean {
    if (this.inert) return false;
    return this.state !== 'dead';
  }
  /** shared/separation BodyContact: no body from the vanish until the validated hand-off (and while in limbo). */
  get noBodyContact(): boolean {
    // (review of d89f8f5) from the tick his point is SHOWN (stepTell) bodies meet him there — a player walking at the
    // point slides off him (the heavier); he stays unhittable through the tell's first half (`bodyless`)
    return this.alive() && this.bodyless() && this.state !== 'stepTell';
  }
  private bodyless(): boolean {
    return this.state === 'stepVanish' || this.state === 'limbo' || (this.state === 'stepTell' && this.presence < 0.5);
  }
  hp(): number {
    return this.health.hp;
  }
  maxHp(): number {
    return this.health.max;
  }
  awareness() {
    // (the blind master) a lost player is not a gone one: he SEARCHES the whole time (still engaged — regeneration stays
    // paused, the shared anyEngaged rule)
    if (this.engaged && this.lost) return 'searching' as const;
    return this.engaged || this.state === 'waiting' ? ('alert' as const) : ('unaware' as const);
  }
  canBeAssassinatedBy(_attacker: Actor): boolean {
    return false; // a major: AMBUSH instead
  }
  bossInfo() {
    // (stage: the HUD's two bars — 1 from engagement, 2 from the breaking tick; maxHp() is then stage 2's pool)
    return { name: BOSS_NAMES.shogun, fortId: this.fort?.id ?? -1, engaged: this.engaged && this.alive(), phase: this.phase, boss: 'shogun' as const, stage: this.stage };
  }
  currentState(): State {
    return this.state;
  }
  exposed(): boolean {
    return this.alive() && this.exposedT > 0;
  }
  private fortId(): number {
    return this.fort?.id ?? -1;
  }
  private setState(s: State): void {
    if (s === 'roar' && this.stage === 2) this.raging = true; // (the rage shown) the roar after the break ignites it
    // (review of 54ddfd62) THE ONE GUARD every start of his passes: in the post-roar second no start state is entered,
    // whatever path asks for it (the starters below also ask `startsLocked()` first, so nothing is half-begun)
    if (s !== this.state && LOCKED_STARTS.has(s) && this.startsLocked()) {
      this.refusedStarts++;
      return;
    }
    if (s !== this.state) {
      // (B4u) an OPENING begins: a recovery, a break; a break the player caused — or the recovery after an attack of his
      // that cost the player no health — EARNS a bead (banked when MASTER_BEADS.bank > 0)
      if (s === 'recover' || s === 'stun' || s === 'stagger') {
        this.openingId++;
        if (MASTER_BEADS.bank > 0 && (s === 'stun' || s === 'stagger' || (MASTER_BEADS.earned && this.attackKind !== '' && !this.attackHitPlayer)) && this.clock - this.bankedAt > MASTER_BEADS.bank) this.bankedAt = this.clock;
      }
      // an ATTACK starts: its "did it cost the player health" flag resets
      if (s.endsWith('Windup') || s === 'levitate' || s === 'stepVanish' || s === 'counterStep') {
        this.attackHitPlayer = false;
        this.attackKind = s;
      }
    }
    // (review of bc60809) a vanish left any way but his own strike (limbo at a blocked portal, a cancel, a stagger, death,
    // a reset, the break): its echoes go at once
    if (this.echoesPending && s !== 'stepVanish' && s !== 'stepTell') this.clearEchoes();
    if (s !== 'foot') this.foot = null;
    if (s !== 'idle') {
      // a real action (a counter, a chain, a stagger…) ENDS a feint: no frame shows feint and a real tell together
      this.feintUntil = -Infinity;
      if (!s.startsWith('chain')) this.feintFollowAt = -1;
    }
    this.state = s;
    this.stateT = 0;
  }
  notice(ctx: SimContext, at: Vec3, reason: AlertReason): void {
    if (!this.claimId(ctx)) return;
    if (ctx.player && !ctx.player.alive()) return; // (B-RESUME.3) no alarm is taken while the player is dead (the death beat)
    if (!this.alive() || this.state === 'limbo') return;
    if (reason === 'hit' || reason === 'boss' || reason === 'group' || reason === 'sight') {
      this.lastKnown = { ...at };
      this.engage(ctx);
    }
  }

  debug(): MasterDebug {
    const fire = this.physicsFire;
    return {
      state: this.state,
      stateT: this.stateT,
      phase: this.phase,
      poise: this.poise,
      attack: this.attack,
      exposed: this.exposed(),
      counterHits: this.counterHits.length,
      counterArmed: this.counterAllowed(),
      berserkAnswer: this.berserk && this.engaged,
      cornered: this.cornered,
      lostPlayer: this.lost,
      fireCoverage: fire && this.lastCtx ? fire.coverage(this.arenaRect(), 'enemy') : 0,
      firePatches: this.firePatches.length,
      levitation: this.lift,
      breakShurikens: this.breakShurikens,
      portal: this.portal ? { ...this.portal } : null,
      stepCandidates: { ...this.stepRejects },
      combos: this.combos,
      cooldowns: { fire: this.fireCd, rush: this.rushCd, step: this.stepCd },
      rushLine: this.state === 'rushWindup' || this.state === 'rush' ? this.rushLineNow() : null,
      chainCut: this.state === 'chain' ? this.cutIndex : -1,
    };
  }
  private physicsFire: ReturnType<typeof fireField> | null = null;
  private lastCtx: SimContext | null = null;

  // ---------------------------------------------------------------- arena
  inArena(p: Vec3): boolean {
    if (this.fort) {
      const c = this.fort.courtyard;
      return p.x >= c.min.x && p.x <= c.max.x && p.z >= c.min.z && p.z <= c.max.z;
    }
    return distXZ(p, this.post) <= M.leash;
  }
  arenaRect(): { x0: number; z0: number; x1: number; z1: number } {
    if (this.fort) {
      const c = this.fort.courtyard;
      return { x0: c.min.x, z0: c.min.z, x1: c.max.x, z1: c.max.z };
    }
    return { x0: this.post.x - M.leash, z0: this.post.z - M.leash, x1: this.post.x + M.leash, z1: this.post.z + M.leash };
  }
  private arenaCentre(): Vec3 {
    const r = this.arenaRect();
    return { x: (r.x0 + r.x1) / 2, y: this.post.y, z: (r.z0 + r.z1) / 2 };
  }
  private blinker(sideRef?: Vec3): Blinker {
    const side = gateSideOf(this.fort, this.gateClosed, sideRef ?? this.pos);
    return {
      self: this,
      pos: this.pos,
      yaw: this.yaw,
      radius: MR,
      height: MH,
      chest: CHEST,
      // (review of d89f8f5) THE one spot filter of his blink, portal, late search, hand-off and echoes: in his arena and
      // ≥ a ward's metre from every boss ward (the phantoms' `wardClearOf`; no second copy)
      inArena: (p) => this.inArena(p) && wardClearOf(this.fort, p),
      sameSide: (p) => side === null || gateSideOf(this.fort, this.gateClosed, p) === side,
    };
  }
  /** (review of e6daea2) his shown point is still a valid spot: the portal filter on geometry alone (no bodies) */
  private tellPointValid(ctx: SimContext, p: Vec3): boolean {
    // (review of c1a24fa) fire is judged when the point is CHOSEN; once shown, fire of either side neither cancels nor
    // moves him (he burns in the player's): the shared spot check with `ignoreFire`
    if (!blinkSpotOk({ ...ctx, actors: [] } as SimContext, this.blinker(this.vanishFrom ?? this.pos), p, undefined, { ignoreFire: true })) return false;
    // the support under the shown point still at the shown elevation (± TELL_SUPPORT_TOL; blink's 0.15 m is the Ronin's)
    const g = ctx.physics.groundHeight(p.x, p.z, p.y + 0.2).y;
    return Number.isFinite(g) && Math.abs(g - p.y) <= TELL_SUPPORT_TOL;
  }
  spotOk(ctx: SimContext, p: Vec3, ignore?: Actor): boolean {
    return blinkSpotOk(ctx, this.blinker(), p, ignore);
  }
  /** The shared safe return (ronin/blink.ts): a free point near `from` (default: where he last stood physical). */
  private safePoint(ctx: SimContext, from?: Vec3): Vec3 | null {
    const a = from ?? this.lastValid ?? this.post;
    const known = this.destBody(ctx);
    return safePointNear(ctx, this.blinker(a), a, handoffGapFor(ctx, MR, known), known);
  }
  /** A step gone bad: cancelled; bodyless (limbo) until a safe point — at most 1 s, then the reset. */
  private enterLimbo(ctx: SimContext): void {
    if (this.portal) ctx.events.emit('teleportCancelled', { actorId: this.id, pos: { ...this.portal }, reason: 'blocked' });
    this.portal = null;
    this.attack = null;
    this.presence = 0;
    this.limboSince = ctx.time;
    this.setState('limbo');
    this.tryLeaveLimbo(ctx);
  }
  private tryLeaveLimbo(ctx: SimContext): void {
    const q = this.safePoint(ctx, this.engaged ? (this.vanishFrom ?? undefined) : this.post);
    if (q) {
      this.pos = q;
      this.vel = { x: 0, y: 0, z: 0 };
      this.presence = 1;
      if (this.engaged) this.endAction(MASTER_AI.attackGap);
      else this.setState('return');
      return;
    }
    if (this.engaged && ctx.time - this.limboSince >= 1.0 - 1e-9) this.disengage(ctx);
  }

  // ---------------------------------------------------------------- engagement
  private engage(ctx: SimContext): void {
    if (this.engaged || !this.alive() || this.state === 'limbo' || this.latched) return;
    this.engaged = true;
    this.deathHome = false;
    const fromDormant = this.state === 'dormant';
    if (this.state === 'dormant' || this.state === 'waiting' || this.state === 'return') this.setState('idle');
    this.cooldown = 0.6;
    if (fromDormant && this.state === 'idle') {
      // THE ENGAGE BEAT (in place of the 0.6 s): he turns to face the player and draws — no attack, stalk or step
      this.foot = { kind: 'engage', from: { ...this.pos }, to: { ...this.pos }, dur: MASTER_AI.engageBeat, floorY: this.pos.y };
      this.setState('foot');
      this.cooldown = 0;
    }
    this.leashOut = 0;
    ctx.events.emit('bossEngaged', { enemyId: this.id, fortId: this.fortId(), name: BOSS_NAMES.shogun, boss: 'shogun' });
  }

  /** Full reset: HP, phase, poise, his fire, any portal / attack. */
  private disengage(ctx: SimContext): void {
    this.settleLineTell(ctx, 'cancel'); // (announced tells) settled on the tick the fight ends for it
    this.settleDiscs(ctx);
    const midTeleport = this.bodyless();
    this.cancelAttack(ctx);
    this.engaged = false;
    this.latched = false; // (job 3.7b) only the UNREACHABLE reset latches him (trackReach sets it after this)
    this.stage = 1; // (the stages) a reset fight is a fresh fight: stage 1's pool, his armour whole
    this.raging = false;
    this.health.max = this.stagePool(1);
    this.health.hp = this.health.max;
    this.resetBeads(); // (B4u) a reset fight bleeds afresh
    this.phase = 1;
    this.roarsDue = 0;
    this.poise = this.maxPoise();
    this.combos = 0;
    this.stepDue = false;
    this.lost = false;
    this.lostRushDone = false;
    this.cancelBolts(ctx);
    this.quenchFire(ctx);
    this.resetEncounterState();
    // a body only at a validated free point; none → he waits bodyless (disengaged limbo) until one is free
    const here = { ...this.pos };
    const body = midTeleport || !this.footOk(ctx, here) || !this.spotOk(ctx, here) ? this.safePoint(ctx, this.post) ?? this.safePoint(ctx) : here;
    if (body) {
      this.pos = body;
      this.presence = 1;
      this.setState('return');
    } else {
      this.pos = { ...this.post };
      this.presence = 0;
      this.limboSince = ctx.time;
      this.setState('limbo');
    }
    ctx.events.emit('bossDisengaged', { enemyId: this.id, fortId: this.fortId() });
  }
  /** Every live bolt of his is CUT (it can neither damage nor ignite) and forgotten, its announced disc called off. */
  private cancelBolts(ctx: SimContext): void {
    this.settleDiscs(ctx);
    for (const b of this.bolts) (b.p as unknown as { cut?(): void }).cut?.();
    this.bolts = [];
    this.boltsLeft = 0;
  }
  /** Encounter state a reset clears: exposure, cooldowns, queued follow-ups, the counter's history, perception timers. */
  private resetEncounterState(): void {
    this.huntReset();
    this.huntAims = null; // (review blocker 3) a ring's aims never survive the encounter (death, leash, retire)
    this.exposedT = 0;
    this.cooldown = 0.6;
    this.rushCd = 0;
    this.fireCd = 0;
    this.stepCd = 0;
    this.rushChains = false;
    this.breaking = false; // (the stages) a reset fight is a fresh fight: stage 1, his armour whole
    this.casts = 0; // (P2) and his cast cycle starts again at his bolts
    this.noStartUntil = -Infinity;
    this.castLine = null;
    this.kneelDealt = 0;
    this.staggerFor = M.staggerTime;
    this.rushPair = 0;
    this.stepping = 0;
    this.counterHits = [];
    this.notSeenT = 0;
    this.leashOut = 0;
    this.phasedUntil = -Infinity;
    this.lastPlayerDamage = -Infinity;
    this.unreachable = false;
    this.unreachableT = 0;
    this.feintUntil = -Infinity;
    this.preStepUntil = -Infinity;
    this.hesitateUntil = -Infinity;
    this.spinCut = false;
    this.feintFollowAt = -1;
    this.behindT = 0;
    this.whiffWatch = false;
    this.whiffHit = false;
    this.breakShurikens = 0;
    this.boltNotices = [];
    this.boltDodgeReady = 0;
  }
  private quenchFire(ctx: SimContext): void {
    const fire = fireField(ctx.physics);
    for (const id of this.firePatches) fire.quench(ctx, id);
    this.firePatches = [];
  }

  // ---------------------------------------------------------------- hits
  /** Invulnerable now (the roar, the sidestep's i-frames, not physically present)? */
  private untouchable(): boolean {
    // no body, no hit: from the first fade frame of the step (and in limbo) until the validated hand-off
    return this.state === 'roar' || this.state === 'counterStep' || this.state === 'dodge' || this.bodyless() || this.presence < 0.5;
  }
  /** (review of bc60809) the post-roar lockout: for MASTER_AI.stages.firstAttack s after the armour break's roar nothing of
   *  his starts — an attack, his counter, a step, a cast, a dash, a reactive sidestep — whatever would trigger it */
  /** (the string) his stage-2 pool at or below MASTER_AI.stage2.lowBelow of its max: more echoes, a step every combo */
  private stage2Low(): boolean {
    return this.stage === 2 && this.health.hp <= MASTER_AI.stage2.lowBelow * this.health.max + 1e-9;
  }
  /** His shadow step comes after every Nth combo: stage 1 M.step.everyNthCombo; stage 2 stepEveryNth, stepEveryNthLow below half */
  private stepEveryNow(): number {
    if (this.stage !== 2) return M.step.everyNthCombo;
    return this.stage2Low() ? MASTER_AI.stage2.stepEveryNthLow : MASTER_AI.stage2.stepEveryNth;
  }
  private startsLocked(): boolean {
    return this.clock < this.noStartUntil - 1e-9;
  }
  private counterAllowed(): boolean {
    if (!this.engaged || this.phaseLocked() || this.startsLocked()) return false;
    return this.state === 'idle' || this.state === 'chainWindup' || this.state === 'rushWindup' || this.state === 'antiAirWindup';
  }
  /** States in which nothing reacts (stagger / stun / roar / recovery / exposed). */
  private phaseLocked(): boolean {
    return this.state === 'stagger' || this.state === 'stun' || this.state === 'roar' || this.state === 'recover' || this.exposed();
  }

  /** (hallOnly) Is this body inside his hall? THE GATE'S OWN TEST, copied from `GateController.playerInside`
   *  (src/core/gates.ts): the body's centre in the XZ footprint of `sealInside ?? courtyard`, edges included. One meaning
   *  of "inside": whoever the doors would shut in can always hurt him. */
  private insideHall(fort: Fort, body: Actor): boolean {
    const b = body.bounds();
    const x = (b.min.x + b.max.x) / 2;
    const z = (b.min.z + b.max.z) / 2;
    const c = fort.sealInside ?? fort.courtyard;
    return x >= c.min.x && x <= c.max.x && z >= c.min.z && z <= c.max.z;
  }
  /** (hallOnly) the player lets go of a shuriken or a Fire bolt: where he stands NOW is what its hit is judged by */
  private noteThrow(ctx: SimContext, e: GameEvents['throw']): void {
    if (!this.fort?.gate) return;
    const by = ctx.actors.find((a) => a.id === e.ownerId);
    if (by?.faction === 'player') this.throwsFrom.set(e.projectileId, { inside: this.insideHall(this.fort, by), at: this.clock });
  }
  /**
   * (hallOnly) Does this hit come from outside his hall while its doors are open? A thrown hit (a shuriken, a Fire bolt,
   * its burst: `sourceId` = the throw's `projectileId`) is judged where the player LET GO, every other hit where he
   * stands as it lands. A BURN TICK is judged where he stands too: neither the tick nor its `fireZone` event names the
   * throw that lit the patch, so there is no clean link (and the player's Fire lights no ground today). So is a throw
   * he has no record of (made before he listened, or before a reset).
   */
  private fromOutside(hit: HitInfo, ctx: SimContext): boolean {
    const id = (hit as MechanicsHitInfo).sourceId;
    const thrown = id !== undefined ? this.throwsFrom.get(id) : undefined;
    if (id !== undefined) this.throwsFrom.delete(id); // (a throw hits him once)
    const fort = this.fort;
    if (!MASTER_AI.hallOnly.on || !fort?.gate || this.gateClosed || gateSolid(ctx, fort)) return false;
    const by = ctx.actors.find((a) => a.id === hit.attackerId);
    if (by?.faction !== 'player') return false;
    return !(thrown ? thrown.inside : this.insideHall(fort, by));
  }
  /** A hit on him, landed or turned, starts the fight. */
  private engageByHit(hit: HitInfo, ctx: SimContext): void {
    if (this.engaged) return;
    this.lastKnown = ctx.actors.find((a) => a.id === hit.attackerId)?.pos ?? hit.pos;
    this.engage(ctx);
  }

  receiveHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    if (!this.claimId(ctx)) return NO_HIT;
    if (!this.alive()) return NO_HIT;
    // no body, no hit: EVADED (the projectile passes, no deflect, no impact)
    if (this.bodyless()) return EVADED;
    if (this.untouchable()) return { applied: false, damage: 0, killed: false }; // the roar / the sidestep: deflect
    // an UNREACHABLE player cannot farm him: projectiles are cut out of the air (shared delivery emits the deflect)
    if (this.unreachable && isThrownHit(hit)) return { applied: false, damage: 0, killed: false }; // shurikens AND the player's thrown Fire
    if (this.latched) {
      // (job 3.7b) latched: thrown hits and burn ticks are cut (no damage, no re-engagement); a real MELEE hit lands and
      // ends the latch
      if (isThrownHit(hit) || (hit.kind === 'fire' && poiseOf(hit) === 0)) return { applied: false, damage: 0, killed: false };
      this.latched = false;
    }
    // (hallOnly) after the refusals above, which stay as they are (a melee hit still ends the latch, as a landed one
    // does), and before the ambush is judged: a turned hit does not spend it
    if (this.fromOutside(hit, ctx)) {
      this.engageByHit(hit, ctx);
      return { applied: false, damage: 0, killed: false, ...(MASTER_AI.hallOnly.cue === 'guard' ? { deflected: true as const } : null) };
    }
    const levitating = this.state === 'levitate' || this.state === 'cast';
    const ambush = this.state === 'dormant' && !this.ambushUsed && isAmbushHit(ctx, this, hit);
    if (ambush) this.ambushUsed = true;
    // a major is never assassinated: such a hit is a sword finisher
    const asFinisher = hit.kind === 'assassination';
    const raw = asFinisher ? COMBAT.swipes[2].damage : hit.damage;
    const heavyish = asFinisher || hit.heavy || hit.kind === 'drop' || hit.kind === 'spin' || (hit.kind === 'fire' && poiseOf(hit) > 0);
    const open = this.state === 'stagger' || this.state === 'stun' ? (this.state === 'stun' ? MASTER_AI.stunDamageMul : M.staggerTime > 0 ? 1.5 : 1) : 1;
    // (stage 2) an OPENING: a recovery, a stagger / stun / broken cast, an exposed window, the kneel — full damage there;
    // elsewhere MASTER_AI.stage2.outsideOpening × (the cracked armour)
    // (the slice, the Lead's ruling) the rush's plant is an opening FROM ITS CUT's CONTACT TICK on — once his blade has
    // swung he is open, as main's rush was from its stop; the swing's wind-up (stop … stop + 4) stays armoured
    const plantOpen = this.state === 'rush' && this.rushCutK >= MASTER_AI.rushCut.contactTick;
    const inOpening = this.breaking || this.state === 'recover' || this.state === 'stagger' || this.state === 'stun' || this.state === 'fall' || this.exposed() || plantOpen;
    const cracked = this.stage === 2 && !inOpening ? MASTER_AI.stage2.outsideOpening : 1;
    const mul = (this.exposed() ? 1.25 : 1) * (ambush ? AMBUSH.damageMul : 1) * armourMul(hit, M.damageTakenMul) * open * cracked; // the heavy stroke / launcher pierce his armour
    // (the stages) the armour break's kneel: hits land on stage 2's pool, at most kneelCapFrac of it in all
    const amount = this.breaking && this.state === 'stagger' ? Math.min(raw * mul, Math.max(0, MASTER_AI.stages.kneelCapFrac * this.health.max - this.kneelDealt)) : raw * mul;
    const r = this.health.damage(amount);
    if (this.breaking) this.kneelDealt += r.damage;
    this.engageByHit(hit, ctx);
    // (job 3.7b) thrown Fire never displaces a boss: poise only, zero impulse
    if (r.killed && this.stage === 1) {
      // (the stages) stage 1's pool is empty: THE ARMOUR BREAK (nothing carries over; the fight goes on)
      this.armourBreak(ctx);
      return { applied: true, damage: r.damage, killed: false, staggered: true };
    }
    if (r.killed) {
      this.die(ctx);
      return { applied: true, damage: r.damage, killed: true };
    }
    this.updatePhase(ctx);
    // a levitation breaks on M.fire.breakShurikens (4) of the hits' OWN cast-break weights (the shared castBreakOf: a
    // shuriken 1, a DIRECT Fire 2 / 3 / 4 by its charge level, a splash or a burn tick 0 — the Empress's rule) — or at once
    // on a drop attack
    if (levitating) {
      this.breakShurikens += castBreakOf(hit); // (B-FIRE) the hit's own weight: a level-3 Fire alone breaks it
      if (this.breakShurikens >= M.fire.breakShurikens || hit.kind === 'drop') {
        this.breakCast(ctx);
        return { applied: true, damage: r.damage, killed: false, staggered: true };
      }
    }
    // the shadow strike (the hit that ends the player's phase) lands but never staggers him
    const shadowStrike = ctx.time <= this.phasedUntil;
    let staggered = false;
    if (heavyish && !shadowStrike && this.state !== 'stagger' && this.state !== 'stun') {
      this.poise -= (asFinisher ? COMBAT.swipes[2].poise : poiseOf(hit)) * (ambush ? AMBUSH.bossPoiseMul : 1);
      if (this.poise <= 0) {
        this.poise = 0;
        this.cancelAttack(ctx);
        // (stage 2) a poise break staggers him longer (the player's reward); the rage goes on after it
        this.staggerFor = this.stage === 2 ? MASTER_AI.rage.breakStagger : M.staggerTime;
        this.setState('stagger');
        staggered = true;
      }
    }
    if (hit.attackerId === ctx.player?.id) {
      this.hitByPlayerAt = ctx.time;
      if (this.whiffWatch) this.whiffHit = true;
    }
    // COUNTER: two light sword hits within the window → sidestep + cut
    const light = hit.kind === 'swipe' && !hit.heavy;
    if (light && !staggered) {
      // (both stages: two light hits draw his counter — in stage 2 too, the one answer to hitting him out of turn)
      this.counterHits = this.counterHits.filter((t) => ctx.time - t <= M.counter.within + 1e-9);
      this.counterHits.push(ctx.time);
      const pb = this.seenPlayer(ctx);
      const berserkNow = !!pb && berserkLive(pb); // the LIVE state at impact (it may have started this very tick)
      // (no counter into a Berserk: decided by the live state at impact alone — his perceived flag is a tick behind on the
      // tick it ends)
      // (stage 2 he holds his ground against a Berserk player: his counter stays live then too)
      if (this.counterHits.length >= M.counter.lightHits && this.counterAllowed() && (!berserkNow || this.stage === 2)) {
        this.counterHits = [];
        this.startCounter(ctx);
      }
    }
    return { applied: true, damage: r.damage, killed: false, staggered };
  }

  private die(ctx: SimContext): void {
    this.cancelAttack(ctx);
    this.cancelBolts(ctx); // nothing of his outlives the fight (no bolt can end a no-death run after bossDefeated)
    this.stepping = 0;
    this.rushChains = false;
    this.presence = 1;
    this.exposedT = 0;
    this.quenchFire(ctx);
    this.setState('dead');
    this.vel = { x: 0, y: this.vel.y, z: 0 };
    if (!this.defeatedSent) {
      this.defeatedSent = true;
      ctx.events.emit('bossDefeated', { enemyId: this.id, fortId: this.fortId(), boss: 'shogun' });
    }
    for (const u of this.unlisten) u();
    this.unlisten = [];
  }

  /** UNREACHABLE time counts on EVERY step of the fight (a committed attack does not pause it): unreachableAfter → he
   *  cuts projectiles and casts; unreachableReset → the encounter resets — deferred only while a committed action ends. */
  private trackReach(ctx: SimContext): void {
    const tp = this.seenPlayer(ctx)!.pos;
    if (ctx.time - this.reachAt >= 0.15) {
      this.reachAt = ctx.time;
      this.reachCache = this.reachable(ctx, tp);
    }
    if (this.reachCache) {
      this.unreachable = false;
      this.unreachableT = 0;
      return;
    }
    this.unreachableT += ctx.dt;
    if (this.unreachableT >= MASTER_AI.unreachableAfter) this.unreachable = true;
    const free = this.state === 'idle' || this.state === 'recover' || this.state === 'waiting' || this.state === 'return';
    if (this.unreachableT >= MASTER_AI.unreachableReset - 1e-9 && free) {
      this.disengage(ctx);
      this.latched = true; // (job 3.7b) the perched player cannot farm him after the reset
      // (job 3.9b) a fresh latch starts with no cached reachability
      this.latchCell = '';
      this.latchCellOk = false;
      this.latchCellAt = -Infinity;
      this.latchDwell = 0;
    }
  }
  /**
   * (job 3.7b / 3.8b) The latch's end conditions, checked EVERY step while latched and disengaged: the player beyond his
   * leash; or the player GROUNDED on ground he can reach for a continuous 0.5 s while he is home (an airborne player, or
   * a touchdown shorter than the dwell, never ends it). `reachable` is re-evaluated only when the player's 0.5 m cell
   * changes (cheap per step).
   */
  private checkLatch(ctx: SimContext): void {
    if (!this.latched || this.engaged) return;
    const p = this.seenPlayer(ctx);
    if (!p || !p.alive() || distXZ(p.pos, this.post) > M.leash) {
      this.latched = false;
      this.latchDwell = 0;
      return;
    }
    const home = this.state === 'waiting' || this.state === 'dormant';
    if (!home || this.bodyless() || !p.view().grounded) {
      this.latchDwell = 0;
      return;
    }
    // (job 3.9b) the cached result is re-run when the player's cell changes, and on a bounded timer — every 0.25 s for a
    // positive result during the dwell, every 0.5 s for a negative one (geometry / hazards can change under a still
    // player: the physics exposes no revision); the latch only clears after a FRESH check on that very step
    const cell = `${Math.round(p.pos.x * 2)},${Math.round(p.pos.y * 2)},${Math.round(p.pos.z * 2)}`;
    const age = ctx.time - this.latchCellAt;
    if (cell !== this.latchCell || age >= (this.latchCellOk ? 0.25 : 0.5) - 1e-9) {
      this.latchCell = cell;
      this.latchCellOk = this.reachable(ctx, p.pos);
      this.latchCellAt = ctx.time;
    }
    if (!this.latchCellOk) {
      this.latchDwell = 0;
      return;
    }
    this.latchDwell += ctx.dt;
    if (this.latchDwell >= MASTER_AI.latchDwell - 1e-9) {
      this.latchDwell = 0;
      if (this.reachable(ctx, p.pos)) this.latched = false;
      else {
        this.latchCellOk = false;
        this.latchCellAt = ctx.time;
      }
    }
  }
  private updatePhase(ctx: SimContext): void {
    // (the stages) phase 1 → 2 at fireAt of stage 1's pool (his fire); phase 3 = stage 2, from the armour break
    const f = this.health.hp / this.health.max;
    while (this.stage === 1 && this.phase === 1 && f <= MASTER_AI.stages.fireAt) {
      this.phase = 2;
      this.roarsDue++;
      // a SAFE transition: live bolts and queued releases are cancelled and his patches quenched (nothing of the old
      // phase hits the player during the roar)
      this.cancelBolts(ctx);
      this.quenchFire(ctx);
      if (this.state === 'levitate' || this.state === 'cast') this.setState('descend'); // the cast ends: no new release
      emitBossPhase(ctx, { enemyId: this.id, fortId: this.fortId(), phase: this.phase, boss: 'shogun' });
    }
  }

  // ---------------------------------------------------------------- per step
  /**
   * (B-RESUME.2 C) The game is about to REMOVE this living master (his unbeaten group re-spawned on a resume): his attack
   * is aborted, every live bolt of his CUT, every patch of his QUENCHED, his listeners dropped, and if he is engaged
   * `bossDisengaged` is emitted so the gate controller OPENS. After this nothing of the instance affects the sim. On a
   * dead (beaten) master: a no-op.
   */
  /** (B-RESUME.4) its ACTUAL death (a corpse) — not a bodyless moment: a corpse no longer owns its id */
  idDead(): boolean {
    return this.state === 'dead';
  }
  /** (B-RESUME.3) the id claim, made before ANY handler, squad join, engagement or hit of this instance */
  private claimId(ctx: SimContext): boolean {
    if (this.inert) return false;
    if (!this.idClaimed) {
      this.idClaimed = true;
      if (!claimLiveId(ctx, this, 'Shogun master')) return false;
    }
    return true;
  }

  retire(ctx: SimContext): void {
    if (this.retired) return;
    this.retired = true;
    if (this.inert) return; // an inert duplicate holds nothing — and must never release the original's claims
    if (this.alive()) {
      const wasEngaged = this.engaged;
      this.cancelAttack(ctx);
      this.cancelBolts(ctx);
      for (const b of this.launched) (b as unknown as { cut?(): void }).cut?.();
      this.launched = [];
      this.quenchFire(ctx);
      if (wasEngaged) {
        this.engaged = false;
        ctx.events.emit('bossDisengaged', { enemyId: this.id, fortId: this.fortId() });
      }
    }
    for (const u of this.unlisten) u();
    this.unlisten = [];
  }

  update(ctx: SimContext): void {
    if (this.retired) return;
    if (!this.claimId(ctx)) return;
    const dt = ctx.dt;
    this.lastCtx = ctx;
    this.clock = ctx.time;
    const tickFrom = { ...this.pos };
    const glideTick = this.glideState();
    {
      // (B-RESUME.2) a DEATH (not a living leash-out) sends him home in full — a walk home blocked short of his post then
      // ends in a blink; a death after he had already leashed out and stopped short re-runs the walk home
      const pAlive = !!ctx.player && ctx.player.alive();
      if (this.playerWasAlive && !pAlive && ctx.player && this.alive()) {
        this.deathHome = true;
        if (this.state === 'waiting' && distXZ(this.pos, this.post) > 1.0) this.setState('return');
      }
      this.playerWasAlive = pAlive;
    }
    if (!this.placed) {
      this.placed = true;
      placeOnGround(ctx.physics, this.pos, MR);
    }
    if (!this.listening && this.alive()) {
      this.listening = true;
      // (the listeners read the CURRENT clock, never the registering step's context)
      this.unlisten.push(
        ctx.events.on('playerDamaged', (e) => {
          if (e.amount <= 0) return;
          this.lastPlayerDamage = this.clock;
          this.attackHitPlayer = true; // (B4u) his current attack cost the player health: its recovery offers no bead
        }),
      );
      // (footwork) the player's swing as COMBAT publishes it on its first frame: real radius / arc / aim, its stroke
      // (style / kind) and the riposte flag — what the reactive step reads (handled on his own update)
      this.unlisten.push(ctx.events.on('swipe', (e) => e.ownerId === ctx.player?.id && (this.swingSeen = e as SwingSeen)));
      this.unlisten.push(ctx.events.on('throw', (e) => e.kind === 'fireBolt' && e.ownerId !== this.id && this.boltNotices.push({ pos: { ...e.pos }, vel: { ...e.vel } })));
      this.unlisten.push(ctx.events.on('throw', (e) => this.noteThrow(ctx, e)));
      // (announced tells) the player's death settles his pending line and discs ON ITS TICK, not on his next update
      this.unlisten.push(
        ctx.events.on('playerDied', () => {
          this.settleLineTell(ctx, 'cancel');
          this.settleDiscs(ctx);
        }),
      );
      if (this.fort) {
        const fortId = this.fort.id;
        this.unlisten.push(ctx.events.on('gate', (e) => e.fortId === fortId && (this.gateClosed = e.closed)));
      }
    }
    const fire = (this.physicsFire = fireField(ctx.physics));
    fire.update(ctx);
    this.health.tick(dt);
    this.steer.clearOutputs();
    this.steer.tick(dt);
    this.wish = { x: 0, z: 0 };
    this.stateT += dt;
    if (this.state !== 'dead') this.refreshLost(ctx); // (review blocker 2) visibility BEFORE his bolts land
    this.trackBolts(ctx);
    if (this.state === 'dead') {
      this.deadTime += dt;
      this.integrate(ctx);
      this.updateAnim(dt);
      return;
    }
    this.exposedT = Math.max(0, this.exposedT - dt);
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.rushCd = Math.max(0, this.rushCd - dt);
    this.reactCd = Math.max(0, this.reactCd - dt); // (B) real time
    this.dashCd = Math.max(0, this.dashCd - dt);
    {
      // (B) the player's swing STARTING — combat's `swipe` event on its first frame: what he sees, not a prediction
      const pl = this.seenPlayer(ctx);
      const sw = this.swingSeen;
      this.swingSeen = null;
      if (sw && pl && pl.alive() && this.engaged && !this.lost) this.onPlayerSwing(ctx, pl, sw);
    }
    this.fireCd = Math.max(0, this.fireCd - dt);
    this.stepCd = Math.max(0, this.stepCd - dt);
    this.frame++;
    if (this.frame % 6 === 0 && this.presence >= 1 && this.grounded && (this.state === 'idle' || this.state === 'recover' || this.state === 'return' || this.state === 'waiting') && this.spotOk(ctx, this.pos, this.bodyOf(ctx) ?? undefined)) this.lastValid = { ...this.pos };
    this.perceive(ctx);
    if (!this.berserk) {
      this.cornered = false;
      this.cornerDir = null;
    }
    // (M1) a Berserk player within giveGround: a melee WIND-UP he had started is abandoned (it could not hurt him: hits
    // on a Berserk player deflect) and he breaks off; an attack in its active frames runs out, and his fire cast — his
    // answer from range — goes on
    if (!ShogunMaster.m1Off && this.berserk && !this.lost && this.engaged && this.seenPlayer(ctx) && distXZ(this.pos, this.seenPlayer(ctx)!.pos) < MASTER_AI.giveGround && (this.state === 'chainWindup' || this.state === 'counterWindup' || this.state === 'rushWindup' || this.state === 'antiAirWindup')) {
      this.cancelAttack(ctx);
      this.setState('idle');
    }
    for (const [id, th] of this.throwsFrom) if (this.clock - th.at > MASTER_AI.hallThrowMemory) this.throwsFrom.delete(id);
    // bolt notices of this step (or the player's update just before it), with the current context
    if (this.boltNotices.length) {
      const ns = this.boltNotices;
      this.boltNotices = [];
      for (const n of ns) this.onPlayerBolt(ctx, n.pos, n.vel);
    }
    this.checkLatch(ctx);
    // the encounter's end is decided BEFORE any state runs: the player dead or gone, or outside the hall too long
    // (paused while he is phased: lost, not gone)
    if (this.engaged) {
      const p = this.seenPlayer(ctx);
      if (!p || !p.alive()) this.disengage(ctx);
      else if (!this.lost) {
        this.leashOut = this.inArena(p.pos) ? 0 : this.leashOut + dt;
        if (this.leashOut >= MASTER_AI.leashTime) this.disengage(ctx);
      }
    }
    if (this.engaged && !this.lost && ctx.player?.alive()) this.trackReach(ctx);
    this.run(ctx);
    // AFTER his own strikes of this step: a live bolt about to reach the player while the gate is shut (a cut just landed
    // this very step, or within minHitSpacing) fizzles — so a sword hit and a bolt never land on the same frame
    this.guardBolts(ctx);
    this.integrate(ctx);
    this.updateAnim(dt);
    // (B) a tick that BEGAN in a glide move publishes its resolved displacement ÷ dt (the move's last tick included)
    this.pubVel = glideTick && dt > 0 ? { x: (this.pos.x - tickFrom.x) / dt, y: (this.pos.y - tickFrom.y) / dt, z: (this.pos.z - tickFrom.z) / dt } : null;
  }
  /** A move that places him kinematically (eased glide) rather than through `vel`. */
  private glideState(): boolean {
    return this.state === 'counterStep' || this.state === 'dodge' || (this.state === 'foot' && !!this.foot && this.foot.kind !== 'dashTell' && this.foot.kind !== 'engage');
  }

  private perceive(ctx: SimContext): void {
    const p = ctx.player;
    this.seen = false;
    this.berserk = false;
    if (!p || !p.alive()) return;
    this.berserk = p.view().berserk === true;
    const st = stealthOf(p);
    // (`lost`, its snapshot and the found-again reset are refreshed first in the update: refreshLost)
    // (M1 review) he cannot see the rage of a player he has LOST: while lost the Berserk rule does nothing at all — no
    // retreat, no wind-up cancel (nothing of it reads the hidden player's position)
    if (this.lost) this.berserk = false;
    // (stage 2) cracked and raging he HOLDS HIS GROUND against a Berserk player: M1's retreat is stage 1's
    if (this.stage === 2) this.berserk = false;
    if (st.untargetable || st.phased) return;
    if (this.state === 'limbo') return; // no body: nothing engages him
    const s = canSee(ctx, this, p, MASTER_AI.vision);
    // engaged — or walking home / waiting at his post (no longer dormant) — he feels a player right next to him
    const feels = (this.engaged || this.state === 'return' || this.state === 'waiting') && distXZ(p.pos, this.pos) < MASTER_AI.feel;
    if (s.seen || feels) {
      this.seen = true;
      this.lastKnown = { ...p.pos };
      if (!this.engaged && this.inArena(p.pos) && this.state !== 'return') this.engage(ctx);
      else if (!this.engaged && this.inArena(p.pos)) this.engage(ctx);
    }
    this.notSeenT = this.seen ? 0 : this.notSeenT + ctx.dt;
  }

  private target(ctx: SimContext): Actor | null {
    const p = ctx.player;
    return p && p.alive() && !this.lost ? p : null;
  }
  /** THE accessor (see `snap`): the live player while he has him, the frozen snapshot while he has lost him. */
  private seenPlayer(ctx: SimContext | null | undefined): Actor | null {
    const p = ctx?.player ?? null;
    if (!p || !this.lost || !this.snap) {
      if (p) this.seenReads.live++;
      return p;
    }
    this.seenReads.frozen++;
    const sn = this.snap;
    if (!this.ghost || this.ghost.snap !== sn || this.ghost.of !== p) {
      const a = Object.create(p, {
        pos: { value: sn.pos },
        vel: { value: sn.vel },
        yaw: { value: sn.yaw },
        view: { value: () => sn.view },
        bounds: { value: () => sn.bounds },
      }) as Actor;
      this.ghost = { snap: sn, of: p, a };
    }
    return this.ghost.a;
  }
  /** The player's BODY: physical contact only (hit delivery, clipping, a spot's overlap) — never a decision. */
  private bodyOf(ctx: SimContext): Actor | null {
    return ctx.player ?? null;
  }
  /** (review 2 of the blind master) The player's body as an OBSTACLE TO PLAN AROUND — a destination, footing or clearance
   *  check (a portal hand-off, a safe point, a dodge's or glide's endpoint): null while he has LOST the player, so he plans
   *  as if the spot were empty and nothing he chooses depends on where the hidden body is. A phased player passes through
   *  bodies; if he arrives on the hidden player, nothing pushes either of them while the Phase lasts, and when it ends
   *  the player's own un-wedge (≤ 3 steps of separation, then his last clear pose) takes the player out — never the boss
   *  into the player (blind.test pins it). Hits and physical contact keep the true body (`bodyOf`). */
  private destBody(ctx: SimContext): Actor | null {
    return this.lost ? null : this.bodyOf(ctx);
  }
  /** (review blocker 2) the visibility refresh, FIRST in his update — before his bolts land, so a patch that lights on the
   *  tick the player reappears floods from the real pose. Also keeps the rolling snapshot (`snap`) while he has the player. */
  private refreshLost(ctx: SimContext): void {
    const p = ctx.player;
    if (!p || !p.alive()) return;
    const wasLost = this.lost;
    this.lost = this.engaged && !!stealthOf(p).phased;
    if (!this.lost) {
      const b = p.bounds();
      const pv = (p as unknown as { vel?: Vec3 }).vel ?? { x: 0, y: 0, z: 0 };
      this.snap = { pos: { ...p.pos }, vel: { x: pv.x, y: pv.y, z: pv.z }, yaw: (p as unknown as { yaw?: number }).yaw ?? 0, view: p.view(), bounds: { min: { ...b.min }, max: { ...b.max } } };
    }
    if (this.lost) this.phasedUntil = ctx.time + MASTER_AI.shadowStrikeWindow;
    if (wasLost && !this.lost) {
      this.lostRushDone = false;
      this.huntReset(); // (the blind master) found: the hunt is over
    }
  }

  private run(ctx: SimContext): void {
    const p = this.seenPlayer(ctx);
    const t = this.stateT;
    switch (this.state) {
      case 'dormant':
        this.wantYaw = this.postYaw;
        return;
      case 'waiting':
        if (this.lastKnown) this.wantYaw = yawToward(this.pos, this.lastKnown);
        return;
      case 'return':
        if (this.moveTo(ctx, this.post, M.runSpeed * 0.6, 0.4) !== 'moving') {
          // (B-RESUME) a walk home blocked short of his post — a pillar, a body — ends in a BLINK home (his own vanish /
          // appear, to a validated point by his post), never in waiting wherever he stood: the next approach meets him
          // at his post like the first
          if (this.deathHome && distXZ(this.pos, this.post) > 1.0) {
            const home = this.safePoint(ctx, this.post);
            if (home && distXZ(home, this.post) <= 2.0) {
              ctx.events.emit('teleport', { actorId: this.id, phase: 'vanish', from: { ...this.pos }, to: { ...home }, duration: 0 });
              ctx.events.emit('teleport', { actorId: this.id, phase: 'appear', from: { ...this.pos }, to: { ...home }, duration: 0 });
              this.pos = home;
              this.vel = { x: 0, y: 0, z: 0 };
            }
          }
          this.deathHome = false;
          this.wantYaw = this.postYaw;
          this.setState('waiting');
        }
        return;
      case 'roar':
        if (t >= MASTER_AI.roarTime - 1e-9) {
          // (the stages) after the armour break's roar his first attack waits at least `firstAttack`; its tell is full
          const gap = this.breaking ? Math.max(this.nextGap(false), MASTER_AI.stages.firstAttack) : this.nextGap(false);
          if (this.breaking) this.noStartUntil = this.clock + MASTER_AI.stages.firstAttack; // (review) NOTHING starts before it
          this.breaking = false;
          this.endAction(gap);
        }
        return;
      case 'stagger':
        if (t >= this.staggerFor - 1e-9) {
          this.poise = this.maxPoise();
          this.staggerFor = M.staggerTime;
          if (this.breaking) {
            // (the stages) the kneel ends in his roar (untouchable; the push skips drops, hazards and fire)
            this.exposedT = 0;
            this.startRoar(ctx);
            return;
          }
          this.endAction(this.nextGap(false));
        }
        return;
      case 'stun':
        // (P2) a broken cast — by HER rule (4 thrown hits, a Fire, a drop) — pays HIS own stun, M.fire.breakStun, in both
        // stages (the Lead's ruling: her 1.5 s + 1.2 s exposed landing was a bigger opening than his)
        if (t >= M.fire.breakStun - 1e-9) {
          if (this.startHop(ctx)) return; // (B) after the FULL stun: a reposition hop
          this.endAction(this.nextGap(false));
        }
        return;
      case 'foot': {
        const f = this.foot;
        if (!f) {
          this.endAction(0.1);
          return;
        }
        const k = clamp(t / f.dur, 0, 1);
        if (f.kind === 'dashIn') {
          // (review of 72c708c) the dash's travel this tick, resolved by ONE function in order along the step: the FIRST
          // thing met stops it — the player's body, a solid, a hazard, a drop
          const e = k * (2 - k);
          const r = this.dashTravel(ctx, this.pos, { x: f.from.x + (f.to.x - f.from.x) * e, y: this.pos.y, z: f.from.z + (f.to.z - f.from.z) * e });
          this.pubVel = { x: (r.moved.x - this.pos.x) / ctx.dt, y: 0, z: (r.moved.z - this.pos.z) / ctx.dt };
          this.pos.x = r.moved.x;
          this.pos.y = r.moved.y;
          this.pos.z = r.moved.z;
          this.vel.x = 0;
          this.vel.z = 0;
          if (r.stoppedBy !== 'none') {
            f.stoppedBy = r.stoppedBy;
            f.from = f.to = { ...this.pos };
            this.dashHandOver(ctx, f.stoppedBy);
            return;
          }
        } else if (f.kind !== 'dashTell' && f.kind !== 'engage' && !this.glideChecked(ctx, f.from, f.to, k)) f.from = f.to = { ...this.pos };
        if (f.kind === 'hop') this.pos.y = f.floorY + 4 * (f.arc ?? MASTER_AI.foot.hop.height) * k * (1 - k);
        const tg = this.target(ctx);
        if (tg) this.trackYaw(tg.pos);
        if (k >= 1) {
          if (f.kind === 'engage') {
            this.endAction(0); // (the beat replaces the engage cooldown)
            return;
          }
          if (f.kind === 'dashTell') {
            this.startDashIn(ctx);
            return;
          }
          if (f.kind === 'dashIn') {
            this.dashHandOver(ctx, f.stoppedBy ?? 'none'); // (it completed its travel)
            return;
          }
          if (f.kind === 'hop') {
            this.pos.y = f.floorY;
            this.endAction(0.2);
            return;
          }
          this.setState('footRecover');
        }
        return;
      }
      case 'footRecover':
        if (t >= MASTER_AI.foot.react.recover - 1e-9) this.endAction(0.15);
        return;
      case 'recover':
        // (the slice) WHETHER the pair's second rush follows is decided at MAIN's moment — its pause counted from the
        // stop (main recovered from the stop; the slice plants first) — so the plant never adds a second rush main would
        // not have thrown (it only moves its tell later)
        if (this.rushPair === 2 && this.pairGo === null && t >= MASTER_AI.rage.secondRushPause - MASTER_AI.rushCut.ticks * FIXED_DT - 1e-9) {
          const tg = this.target(ctx);
          this.pairGo = !!(tg && this.stage === 2 && !this.berserk && this.rushReaches(ctx, tg.pos, false));
        }
        if (t >= this.recoverFor - 1e-9) {
          if (this.rushPair === 2) {
            const tg = this.target(ctx);
            // (the slice) the pair's second rush only if main's decision — taken at main's moment, below — said so
            if (this.pairGo !== false && tg && this.stage === 2 && !this.berserk && this.rushReaches(ctx, tg.pos, false)) {
              this.startRush(ctx, tg.pos, true);
              return;
            }
            this.rushPair = 0;
          }
          if (this.rushChains && !this.berserk && this.target(ctx) && distXZ(this.pos, this.target(ctx)!.pos) <= MASTER_AI.chainRange + 0.4) {
            this.rushChains = false;
            this.startChain(ctx);
            return;
          }
          this.rushChains = false;
          if (this.hopDue) {
            this.hopDue = false;
            if (this.startHop(ctx)) return;
          }
          this.endAction(this.nextGap(true));
        }
        return;
      case 'dodge': {
        const k = clamp(t / M.counter.sidestep, 0, 1);
        if (!this.glideChecked(ctx, this.dodgeFrom!, this.dodgeTo!, k)) this.dodgeFrom = this.dodgeTo = { ...this.pos }; // stop at the last valid point
        if (k >= 1) this.endAction(0.2);
        return;
      }
      case 'chainWindup': {
        const tgt = this.target(ctx);
        if (tgt) {
          this.trackYaw(tgt.pos);
          // a master is not walked out of: he closes in during the tell (a roll still beats it; backing away does not)
          // — until he PLANTS before it ends (feet still for plantFor s)
          const d = distXZ(this.pos, tgt.pos);
          if (t < M.chain.telegraph - this.plantFor && d > MASTER_AI.windupCloseTo) {
            const k = MASTER_AI.windupCloseSpeed / d;
            this.wish = { x: (tgt.pos.x - this.pos.x) * k, z: (tgt.pos.z - this.pos.z) * k };
          }
        }
        if (t >= M.chain.telegraph - 1e-9) {
          this.setState('chain');
          this.cutIndex = 0;
          this.cutAt = 0;
          this.cutYaw = this.yaw;
          this.cut(ctx);
        }
        return;
      }
      case 'chain': {
        if (this.cutIndex < 2) {
          const next = this.cutAt + M.chain.gaps[this.cutIndex];
          const tgt = this.target(ctx);
          if (tgt) {
            // re-aim between cuts by at most reaimDeg from the last cut's heading
            const want = yawToward(this.pos, tgt.pos);
            const lim = (MASTER_AI.reaimDeg * Math.PI) / 180;
            this.wantYaw = wrapAngle(this.cutYaw + clamp(angleDiff(this.cutYaw, want), -lim, lim));
          }
          if (t >= next - 1e-9) {
            this.cutIndex++;
            this.cutAt = next;
            this.cut(ctx);
          }
        } else if (t >= this.cutAt + 0.12) {
          this.combos++;
          if (this.phase === 3 && this.combos % this.stepEveryNow() === 0) this.stepDue = true;
          this.hopDue = !this.bladeLanded; // (B) a WHIFFED chain: a reposition hop after its full recover
          this.startRecover(M.chain.recover);
        }
        return;
      }
      case 'counterStep': {
        const k = clamp(t / M.counter.sidestep, 0, 1);
        if (!this.glideChecked(ctx, this.counterFrom!, this.counterTo!, k)) this.counterFrom = this.counterTo = { ...this.pos };
        const tgt = this.target(ctx);
        if (tgt) this.wantYaw = yawToward(this.pos, tgt.pos);
        if (k >= 1) {
          this.setState('counterWindup');
          ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'slash', duration: M.counter.telegraph });
        }
        return;
      }
      case 'counterWindup': {
        const tgt = this.target(ctx);
        if (tgt) this.trackYaw(tgt.pos);
        if (t >= M.counter.telegraph - 1e-9) {
          this.setState('counterCut');
          this.strikeWedge(ctx, this.yaw, CHAIN_RANGE, M.chain.arcDeg, M.counter.damage, 0);
          this.startRecover(M.counter.recover);
        }
        return;
      }
      case 'rushWindup': {
        const tgt = this.target(ctx);
        if (t < 0.4 && tgt) this.trackYaw(tgt.pos);
        else if (t < 0.4 && this.lost && this.lastKnown) this.trackYaw(this.lastKnown); // (lost: the rush goes AT the last known point)
        else if (this.rushYaw === null) this.rushYaw = this.yaw;
        if (t >= M.rush.telegraph - 1e-9) {
          this.rushYaw ??= this.yaw;
          this.yaw = this.rushYaw;
          this.rushFrom = { ...this.pos };
          this.rushLeft = M.rush.time;
          this.rushTravelled = 0;
          this.rushStopped = false;
          this.hitOnce = new HitOnce();
          this.rushCutT = -1;
          this.rushLedger.clear();
          this.pairGo = null;
          this.rushPlan = this.planRush(ctx);
          this.setState('rush');
        }
        return;
      }
      case 'rush':
        if (this.rushLeft <= 1e-9 || this.rushStopped) {
          // THE SLICE: planted from the stop (k = 1 on the first planted tick), the cut on contactTick, then the end
          // (SIM time, not ticks: hit-stop and slow motion scale dt) — k = t / FIXED_DT, the cut when k crosses contactTick
          const RC = MASTER_AI.rushCut;
          const before = Math.max(0, this.rushCutT);
          this.rushCutT = this.rushCutT < 0 ? ctx.dt : this.rushCutT + ctx.dt;
          const tc = RC.contactTick * FIXED_DT - 1e-6;
          if (before < tc && this.rushCutT >= tc) this.rushCutStrike(ctx);
          if (this.rushCutT < RC.ticks * FIXED_DT - 1e-6) return;
          if (this.rushPair === 1 && this.stage === 2 && !this.berserk) {
            // (P1) the King's pair: a second rush after a short pause — its own full tell
            this.rushPair = 2;
            this.rushChains = false;
            this.startRecover(MASTER_AI.rage.secondRushPause);
            return;
          }
          this.rushPair = 0;
          this.rushChains = this.phase === 3;
          this.startRecover(this.rushChains ? MASTER_AI.rushRecoverChained : MASTER_AI.rushCut.recover);
        }
        return;
      case 'levitate': {
        const tgt = this.target(ctx);
        if (tgt) this.trackYaw(tgt.pos);
        else if (this.lastKnown) this.trackYaw(this.lastKnown);
        this.trackCastAim(ctx);
        this.pos.y = this.floorY + this.lift * clamp(t / MASTER_AI.riseTime, 0, 1);
        if (t >= M.fire.charge - 1e-9) {
          this.setState('cast');
          this.boltsLeft = this.huntAims?.length ?? M.fire.bolts; // (the blind master's ring: one bolt per floor point)
          this.boltT = 0;
        }
        return;
      }
      case 'cast': {
        this.pos.y = this.floorY + this.lift;
        this.trackCastAim(ctx);
        if (this.castPattern === 'line') {
          // P2 her LINE: drawn on the floor for EMPRESS.line.telegraph s (the groundTell), then it lights
          if (!this.castLine) this.startLine(ctx);
          // (review of bc60809) it lights EXACTLY EMPRESS.line.telegraph s after its tell — timed from the tell's own tick
          if (ctx.time - this.lineTellAt >= EMPRESS.line.telegraph - 1e-9) {
            if (this.castLine) this.lightLine(ctx, this.castLine);
            this.castLine = null;
            this.setState('descend');
          }
          return;
        }
        if (this.castPattern === 'fan') {
          // P2 her FAN: EMPRESS.fan.bolts across EMPRESS.fan.spreadDeg at once, each leaving a small patch
          if (t < 1e-9 || this.boltsLeft > 0) {
            this.castFan(ctx);
            this.boltsLeft = 0;
          }
          if (t >= MASTER_AI.cast.fanRelease - 1e-9) this.setState('descend');
          return;
        }
        this.boltT -= ctx.dt;
        if (this.boltsLeft > 0 && this.boltT <= 1e-9) {
          this.castBolt(ctx, (this.huntAims?.length ?? M.fire.bolts) - this.boltsLeft);
          this.boltsLeft--;
          this.boltT = this.huntAims ? MASTER_AI.hunt.boltSpacing : MASTER_AI.boltSpacing;
        }
        if (this.boltsLeft === 0 && this.boltT <= 1e-9) this.setState('descend');
        return;
      }
      case 'descend': {
        this.pos.y = this.floorY + this.lift * (1 - clamp(t / MASTER_AI.descendTime, 0, 1));
        if (t >= MASTER_AI.descendTime - 1e-9) {
          this.pos.y = this.floorY;
          this.lift = 0;
          this.huntAims = null;
          this.fireCd = this.stage === 2 ? MASTER_AI.cast.stage2Cooldown : M.fire.cooldown; // (P2) rare in stage 2
          // phase 3: fire → step
          if (this.phase === 3) this.stepDue = true;
          this.startRecover(this.phase === 3 ? 0.3 : 1.0);
        }
        return;
      }
      case 'fall':
        if (this.grounded) {
          this.lift = 0;
          this.setState('stun');
        }
        return;
      case 'limbo':
        this.presence = 0;
        this.tryLeaveLimbo(ctx);
        return;
      case 'stepVanish':
        this.presence = clamp(1 - t / MASTER_AI.stepVanish, 0, 1);
        if (t >= MASTER_AI.stepVanish + this.vanishHold - 1e-9) this.openPortal(ctx); // (P3) held while his echoes cut
        return;
      case 'stepTell': {
        const next = clamp(t / M.step.tell, 0, 1);
        // (review of d89f8f5) HE STANDS ON THE POINT THE TELL SHOWED, from the tick it is shown until his cut resolves: no
        // hand-off snap, no yield to a body (bodies slide off him — he is the heavier). The PHYSICAL hand-off (presence
        // reaching 0.5): a body standing on that point → the step is CANCELLED (nothing struck); he never strikes from a
        // point that was not shown for the full tell. (The Phase-reveal push of the player is the player's own, private.)
        if (this.portal) {
          // (review of e6daea2) he holds the shown point only while it is still a VALID SPOT — the same filter that
          // chose it, re-checked every tick of the tell (free of solids, supported, a ward's metre, no fire, his arena,
          // his side of a closed gate; geometry only — no body, the hidden player included): a solid rising through it,
          // its support retracting, a gate or ward closing across it → the step is CANCELLED (limbo, echoes gone,
          // nothing struck), never forced back onto the point
          if (!this.tellPointValid(ctx, this.portal)) {
            this.enterLimbo(ctx);
            return;
          }
          this.pos.x = this.portal.x;
          this.pos.z = this.portal.z;
        }
        if (this.presence < 0.5 && next >= 0.5) {
          // (a decision: the player he KNOWS — a hidden player is planned round as empty; on the reveal the player's own
          // reveal push takes the player out of him)
          const body = this.destBody(ctx);
          const pr = body ? ((body.view() as { radius?: number }).radius ?? BODY_SIZE.player.radius) : 0;
          // (a body pressing into him keeps a sliver of overlap until separation resolves it: standing ON the point is
          // an overlap of more than STAND_ON_POINT)
          if (body && distXZ(body.pos, this.pos) < MR + pr - STAND_ON_POINT && Math.abs(body.pos.y - this.pos.y) < MH) {
            this.enterLimbo(ctx);
            return;
          }
        }
        this.presence = next;
        const tgt = this.target(ctx);
        if (tgt) this.wantYaw = yawToward(this.pos, tgt.pos);
        if (t >= M.step.tell - 1e-9) {
          this.presence = 1;
          const top = Math.max(this.pos.y + BLADE_H, this.stepTargetY + 1.2);
          for (const e of this.echoes) e.dissolve(ctx); // (P3) his own strike goes active: the echoes dissolve
          this.echoes = [];
          this.echoesPending = false;
          this.vanishHold = 0;
          this.strikeWedge(ctx, this.yaw, CHAIN_RANGE, 120, this.stringCut ? MASTER_AI.stage2.stringCutDamage : 2, 0, top);
          this.stringCut = false;
          // (the Lead's rule B) the window opens on a DELIBERATE DODGE through his cut or on a MISS (it reached nobody);
          // not when it landed, and not when it was refused otherwise — mercy from an echo's hit just before it, grace,
          // Berserk, a finisher's or assassination's protection, spawn-in, or his own damage spacing
          const out = this.playerOutcome && this.playerOutcome.t === ctx.time ? this.playerOutcome.kind : 'miss';
          const earned = out === 'dodged' || out === 'miss';
          // (stage 2) the step's window is EARNED (a short recovery instead when it was not)
          if (this.stage === 2 && !earned) {
            this.startRecover(0.3);
          } else {
            this.exposedT = M.step.exposed;
            this.openingId++; // (B4u) the shadow step's exposed window is an opening
            this.startRecover(M.step.exposed);
          }
        }
        return;
      }
      case 'antiAirWindup': {
        const tgt = this.target(ctx);
        if (tgt) this.trackYaw(tgt.pos);
        if (t >= MASTER_AI.antiAir.telegraph - 1e-9) {
          const aa = MASTER_AI.antiAir;
          const c = { x: this.pos.x, y: this.pos.y + aa.lift, z: this.pos.z };
          ctx.events.emit('swipe', { ownerId: this.id, pos: c, dir: forwardFromYaw(this.yaw), planeNormal: swipePlaneNormal(forwardFromYaw(this.yaw), 90), radius: aa.radius, arc: Math.PI, comboIndex: 0, air: false });
          this.hitOnce = new HitOnce();
          for (const a of targetsInSphere(ctx, c, aa.radius, hostileTo(this.faction), { origin: { x: this.pos.x, y: this.pos.y + BLADE_CHEST, z: this.pos.z }, feetMin: this.pos.y + 1.0 })) this.deal(ctx, a, aa.damage, 'enemySlash', 6);
          this.startRecover(aa.recover);
        }
        return;
      }
      case 'idle':
        this.idle(ctx);
        return;
      case 'counterCut':
      case 'dead':
        return;
    }
    void p;
  }

  /** (the stages) a stage's pool (the spawn's `debugHp` scales both in proportion) */
  private stagePool(stage: 1 | 2): number {
    return (stage === 1 ? this.stage1Pool : MASTER_AI.stages.pools[1]) * this.poolScale;
  }
  /** (the stages) 1 armoured, 2 cracked (test hook) */
  stageNow(): 1 | 2 {
    return this.stage;
  }
  /** (the stages) his full poise: M.poise armoured, MASTER_AI.stages.poise2 cracked */
  private maxPoise(): number {
    return this.stage === 2 ? MASTER_AI.stages.poise2 : M.poise;
  }
  /** (the stages) THE ARMOUR BREAK, on the tick stage 1's pool reaches 0: everything of his ends (an attack in progress,
   *  his bolts, his burning patches); `armourCracked` from this tick; `bossPhase` 3 on this tick; stage 2's pool full;
   *  a kneel (`stagger`, exposed) of breakKneel s — hits capped at kneelCapFrac of the new pool — then his roar. */
  private armourBreak(ctx: SimContext): void {
    this.cancelAttack(ctx);
    // (review of bc60809) he kneels WHERE HE STOOD: an unfinished cut-step, his wish and his velocity end on this tick
    this.stepping = 0;
    this.wish = { x: 0, z: 0 };
    this.vel.x = 0;
    this.vel.z = 0;
    this.cancelBolts(ctx);
    this.quenchFire(ctx);
    this.stage = 2;
    this.phase = 3;
    this.roarsDue = 0;
    this.health.max = this.stagePool(2);
    this.health.hp = this.health.max;
    this.poise = this.maxPoise();
    this.breaking = true;
    this.kneelDealt = 0;
    this.lastPlayerDamage = ctx.time; // (nothing of his lands within the spacing of the break)
    this.staggerFor = MASTER_AI.stages.breakKneel;
    this.exposedT = MASTER_AI.stages.breakKneel;
    this.setState('stagger');
    // (the break happens inside receiveHit) the view is consistent ON this tick: `armourCracked`, the kneel's anim and
    // its progress 0 — not the previous anim until his next update
    this.anim = this.currentAnim();
    this.animTime = 0;
    emitBossPhase(ctx, { enemyId: this.id, fortId: this.fortId(), phase: 3, boss: 'shogun' });
  }
  /** The seeded gap between exchanges (a floor after his own recoveries): his rhythm varies; tells never shorten. */
  private nextGap(afterRecover: boolean): number {
    if (this.stage === 2) return MASTER_AI.stage2.gapFloor; // (stage 2) his gap floor: a raging tempo
    return this.rng.range(afterRecover ? MASTER_AI.gapFloorAfterRecover : MASTER_AI.gap[0], MASTER_AI.gap[1]);
  }
  private endAction(gap: number): void {
    this.exchangeEndedAt = this.clock;
    this.hesitated = false;
    this.preStepped = false;
    this.attack = null;
    this.cooldown = Math.max(this.cooldown, gap);
    this.setState('idle');
  }
  // ---------------------------------------------------------------- B: footwork
  /** Could this swing hit him where he stands? A CONSERVATIVE reading of the real hit test — it over-approximates it, so
   *  he never steps out of a swing that would have landed: from the swing's OWN numbers as combat publishes them (its
   *  radius and arc, its aim `dir`) — his body within the radius + the stroke's longest lunge + a margin, AND within the
   *  half-arc + the angle his body subtends + a margin around the aim. */
  private swingCouldHit(p: Actor, e: SwingSeen): boolean {
    const R = MASTER_AI.foot.react;
    const d = distXZ(this.pos, p.pos);
    if (d > e.radius + MR + this.swingLunge(e) + R.margin) return false;
    if (d < 1e-6) return true;
    const dl = Math.hypot(e.dir.x, e.dir.z) || 1;
    const off = Math.acos(clamp(((e.dir.x / dl) * (this.pos.x - p.pos.x) + (e.dir.z / dl) * (this.pos.z - p.pos.z)) / d, -1, 1));
    const body = Math.asin(Math.min(1, (MR + R.margin) / d));
    return off <= e.arc / 2 + body + (R.marginDeg * Math.PI) / 180; // (the event's `arc` is in radians)
  }
  /** The swing's longest lunge, from combat's own numbers: an ordinary combo light (step `comboIndex`) lunges at most
   *  COMBAT.swipeLungeMax[i] in every rhythm (shapeSwipe changes start-up and damage only); a RIPOSTE dashes at
   *  DEPTH.riposteStep over ITS start-up + active (swipeTiming) — he never answers one anyway. */
  private swingLunge(e: SwingSeen): number {
    const i = Math.min(2, Math.max(0, e.comboIndex));
    if (e.riposte) {
      const t = swipeTiming(COMBAT.swipes[i], 'riposte');
      return Math.max(COMBAT.swipeLungeMax[i], DEPTH.riposteStep * (t.startup + t.active));
    }
    return COMBAT.swipeLungeMax[i];
  }
  /** (test hook) the reactive step switched off — the grid test's OFF column */
  static reactOff = false;
  /** The player's light swing STARTED (view anim 'swipe', a new combo index): a reactive step ONLY when the swing could
   *  NOT hit him (`swingCouldHit` false: a whiff or a swing thrown out of reach that he reads and moves on) and it was
   *  thrown near him — never out of his own wind-ups, recoveries, stuns or casts (only from idle), one per two swings,
   *  a real-time cooldown; it ends in the 0.35 s recover where a follow-up lands. */
  private onPlayerSwing(ctx: SimContext, p: Actor, e: SwingSeen): void {
    // only an ORDINARY GROUND COMBO LIGHT: never a riposte (the perfect dodge's reward), an air swing, a directional
    // light, the heavy, the launcher, a sprint or slide attack (combat: every other stroke carries `style` / `kind`)
    if (e.riposte || e.air || e.style !== undefined || e.kind !== undefined) return;
    this.swingsSinceStep++;
    const R = MASTER_AI.foot.react;
    if (ShogunMaster.reactOff || this.state !== 'idle' || !this.grounded || this.reactCd > 0 || this.swingsSinceStep < R.perSwings || this.lost || this.startsLocked()) return;
    const d = distXZ(this.pos, p.pos);
    if (d > e.radius + MR + this.swingLunge(e) + R.near) return; // (thrown near him)
    if (this.swingCouldHit(p, e)) return; // NEVER evades a hit that would have landed
    const ax = this.pos.x - p.pos.x;
    const az = this.pos.z - p.pos.z;
    const l = Math.hypot(ax, az) || 1;
    const side = this.rng.chance(0.5) ? 1 : -1;
    const dirs: [typeof this.foot extends infer F ? (F extends { kind: infer K } ? K : never) : never, number, number][] = [
      ['sidestep', (-az / l) * side, (ax / l) * side],
      ['sidestep', (az / l) * side, (-ax / l) * side],
      ['backstep', ax / l, az / l],
    ];
    for (const [kind, dx, dz] of dirs) {
      const c = { x: this.pos.x + dx * R.dist, y: this.pos.y, z: this.pos.z + dz * R.dist };
      if (!this.glideOk(ctx, c)) continue;
      this.foot = { kind, from: { ...this.pos }, to: c, dur: R.time, floorY: this.pos.y };
      this.setState('foot');
      this.reactCd = R.cooldown;
      this.swingsSinceStep = 0;
      return;
    }
  }
  /** B (iii): the dash's crouch tell (he stands; `footwork` 'dashTell'), then `startDashIn`. */
  private startDashTell(ctx: SimContext, tp: Vec3): boolean {
    if (this.startsLocked()) return false;
    void tp;
    if (!this.grounded) return false;
    this.foot = { kind: 'dashTell', from: { ...this.pos }, to: { ...this.pos }, dur: MASTER_AI.foot.dash.tell, floorY: this.pos.y };
    this.setState('foot');
    this.dashCd = MASTER_AI.foot.dash.cooldown;
    void ctx;
    return true;
  }
  // (review of 24cee69) the dash resolver's scratch outputs: no allocation per sample
  private readonly dashG: { y: number; solid: Solid | null } = { y: 0, solid: null };
  private readonly dashBox = { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };
  private readonly dashQ = { x: 0, y: 0, z: 0 };
  /** the ground under the last footprint `dashFoot` accepted */
  private dashFootY = 0;
  /** (vault fix; review of 24cee69) WHY his footprint at (x, z), stepping from floor `floorY`, is refused — `footOk`'s checks,
   *  classified, against the CARRIED floor (so a flight of steps he can take one at a time is accepted one at a time): a solid
   *  above a step or ground rising more than a step → 'solid'; no ground, or ground dropping more than a step → 'drop'; a
   *  kill volume, deep water or fire → 'hazard'; valid → 'none' (the ground there in `dashFootY`). Bodies are not solids. */
  private dashFoot(ctx: SimContext, x: number, z: number, floorY: number): DashStop {
    const g = ctx.physics.groundHeight(x, z, floorY + STEP + 0.05, this.dashG);
    if (isUnstandableTop(g.solid)) return 'solid'; // (a tree trunk's or a boss ward's top: never a footing)
    if (!Number.isFinite(g.y)) return 'drop';
    if (onCapAt(ctx.physics, x, g.y, z, MR, MH)) return 'solid'; // (#470: the full footprint on a slideTop cap — the shared probe, not the centre sample)
    if (Math.abs(g.y - floorY) > STEP + 0.05) return g.y > floorY ? 'solid' : 'drop';
    const b = this.dashBox; // (as `bodyBox` at the ground there)
    b.min.x = x - MR;
    b.max.x = x + MR;
    b.min.z = z - MR;
    b.max.z = z + MR;
    b.min.y = g.y + STEP + 0.02;
    b.max.y = g.y + MH;
    if (!ctx.physics.isFree(b)) return 'solid';
    b.min.y = g.y;
    if (ctx.physics.inZone(b, 'killVolume') || ctx.physics.inZone(b, 'deepWater')) return 'hazard';
    const fire = fireField(ctx.physics);
    const q = this.dashQ;
    q.y = g.y;
    for (let k = 0; k < FOOT_RING.length; k += 2) {
      q.x = x + FOOT_RING[k];
      q.z = z + FOOT_RING[k + 1];
      if (fire.burns(ctx, q, 'enemy') || fire.burns(ctx, q, 'player')) return 'hazard';
    }
    this.dashFootY = g.y;
    return 'none';
  }
  /** (reviews of 72c708c and 24cee69) THE dash's travel from `from` toward `to`, by FIRST contact along it. The player's
   *  body is met at a planar distance solved exactly (his radius + the player's + 0.05 m, the distance `clipAtBody` keeps;
   *  no ground queries); the footprint is walked in ≤ 0.1 m substeps up to that point, the floor CARRIED from each accepted
   *  substep to the next; a refused substep is refined to where the refusal begins. Whichever comes FIRST stops the dash
   *  and names why: the body (he stops at contact), or a solid / hazard / drop (he stops just before it). The ONE answer
   *  for the preflight and for every glide step. */
  private dashTravel(ctx: SimContext, from: Vec3, to: Vec3): { moved: Vec3; stoppedBy: DashStop } {
    const p = this.bodyOf(ctx); // (physical: his body against the player's)
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const len = Math.hypot(dx, dz);
    let uBody = Infinity;
    if (p && p.alive() && !passesThroughBodies(p)) {
      const pb = p.bounds();
      if (!(pb.max.y < from.y || pb.min.y > from.y + MH)) {
        const gap = MR + (pb.max.x - pb.min.x) / 2 + 0.05;
        const fx = from.x - p.pos.x;
        const fz = from.z - p.pos.z;
        const c = fx * fx + fz * fz - gap * gap;
        if (c <= 0) return { moved: { ...from }, stoppedBy: 'body' }; // (already in contact)
        const a = dx * dx + dz * dz;
        const bq = 2 * (fx * dx + fz * dz);
        const disc = bq * bq - 4 * a * c;
        if (a > 1e-12 && disc >= 0) {
          const u0 = (-bq - Math.sqrt(disc)) / (2 * a); // (the first crossing of the gap circle)
          if (u0 >= 0 && u0 <= 1) uBody = Math.max(0, u0 - 1e-4 / Math.max(len, 1e-6));
        }
      }
    }
    const n = Math.max(1, Math.ceil(len / 0.1));
    let last = 0;
    let floorY = from.y;
    for (let i = 1; i <= n; i++) {
      const u = Math.min(i / n, uBody);
      let why = this.dashFoot(ctx, from.x + dx * u, from.z + dz * u, floorY);
      if (why !== 'none') {
        // the refusal begins somewhere in (last, u]: refine it (the last valid point stays `lo`)
        let lo = last;
        let hi = u;
        let loY = floorY;
        for (let it = 0; it < 12; it++) {
          const mid = (lo + hi) / 2;
          const w = this.dashFoot(ctx, from.x + dx * mid, from.z + dz * mid, floorY);
          if (w === 'none') {
            lo = mid;
            loY = this.dashFootY;
          } else {
            hi = mid;
            why = w;
          }
        }
        return { moved: { x: from.x + dx * lo, y: loY, z: from.z + dz * lo }, stoppedBy: why };
      }
      floorY = this.dashFootY;
      last = u;
      if (u === uBody) return { moved: { x: from.x + dx * u, y: floorY, z: from.z + dz * u }, stoppedBy: 'body' };
    }
    return { moved: { x: to.x, y: floorY, z: to.z }, stoppedBy: 'none' };
  }
  /** (review of 72c708c) The dash-in's HAND-OVER, from the dash's own answer only. Stopped at the player's body → the chain
   *  (its own, unchanged tell). Cut short by a SOLID → back to his approach, which walks round it, and no vault for 2 s.
   *  Otherwise (completed, or a hazard / drop) → the chain only from within DASH_CHAIN_MAX of the player (his first cut's
   *  reach and a stride), else back to his approach. A chain never starts from beyond that unless he stopped at the body. */
  private dashHandOver(ctx: SimContext, stoppedBy: DashStop): void {
    const tg = this.target(ctx);
    const d = tg ? distXZ(this.pos, tg.pos) : Infinity;
    this.lastDashHandOver = { stoppedBy, d, at: { ...this.pos } };
    if (stoppedBy === 'solid') {
      this.vaultBlockUntil = this.clock + 2;
      this.endAction(0.1);
      return;
    }
    if (stoppedBy !== 'body' && d > DASH_CHAIN_MAX) {
      this.endAction(0.1);
      return;
    }
    // (the invariant, dev / test builds; review of 24cee69: checked from GEOMETRY, not from the label the guard above
    // trusted) a dash-in's chain starts within reach, or with his body actually at the player's
    if (!import.meta.env?.PROD) {
      const p = this.bodyOf(ctx); // (physical: his body at the player's)
      const atBody = !!p && p.alive() && distXZ(this.pos, p.pos) <= MR + (p.bounds().max.x - p.bounds().min.x) / 2 + 0.05 + 0.02;
      if (!(d <= DASH_CHAIN_MAX + 1e-6 || atBody)) throw new Error(`dash-in hand-over (${stoppedBy}): chain from ${d.toFixed(2)} m`);
    }
    this.dashChains++;
    this.startChain(ctx);
  }
  /** (test hook) chains a dash-in handed over to */
  dashChains = 0;
  /** (test hook) the last dash-in hand-over: why it stopped, his distance to the player, where */
  lastDashHandOver: { stoppedBy: DashStop; d: number; at: Vec3 } | null = null;
  /** The dash itself: straight at the player, ending at his chain range (never through the player, never a push). */
  private startDashIn(ctx: SimContext): void {
    const tg = this.target(ctx);
    if (!tg) {
      this.endAction(0.1);
      return;
    }
    const d = distXZ(this.pos, tg.pos);
    const travel = clamp(d - (MASTER_AI.commitRange - 0.2), 0, MASTER_AI.foot.dash.maxDist);
    const ux = (tg.pos.x - this.pos.x) / (d || 1);
    const uz = (tg.pos.z - this.pos.z) / (d || 1);
    let to = { x: this.pos.x + ux * travel, y: this.pos.y, z: this.pos.z + uz * travel };
    // (review of 72c708c) the preflight is the dash's own travel, by the same function as every glide step
    const pre = this.dashTravel(ctx, this.pos, to);
    if (pre.stoppedBy === 'solid') {
      this.vaultBlockUntil = this.clock + 2; // (a solid in the way: no dash, no chain from out of range, no hop at it —
      this.endAction(0.1); //                  his approach walks round it)
      return;
    }
    if (pre.stoppedBy === 'hazard' || pre.stoppedBy === 'drop') to = pre.moved; // (the dash ends at the last valid point)
    this.foot = { kind: 'dashIn', from: { ...this.pos }, to, dur: MASTER_AI.foot.dash.time, floorY: this.pos.y };
    this.setState('foot');
  }
  /** B (iv): a reposition hop to a new angle round the player (after a FULL opening). False: no valid landing. */
  private startHop(ctx: SimContext): boolean {
    if (this.startsLocked()) return false;
    const tg = this.target(ctx);
    if (!tg || !this.grounded) return false;
    const H = MASTER_AI.foot.hop;
    const d = Math.max(MASTER_AI.commitRange, distXZ(this.pos, tg.pos));
    const a0 = yawToward(tg.pos, this.pos);
    const turn = (H.turnDeg * Math.PI) / 180;
    const first = this.rng.chance(0.5) ? 1 : -1;
    for (const s of [first, -first]) {
      const a = a0 + s * turn;
      let to = { x: tg.pos.x + Math.sin(a) * d, y: this.pos.y, z: tg.pos.z + Math.cos(a) * d };
      const dd = distXZ(this.pos, to);
      if (dd > H.dist) to = { x: this.pos.x + ((to.x - this.pos.x) / dd) * H.dist, y: this.pos.y, z: this.pos.z + ((to.z - this.pos.z) / dd) * H.dist };
      if (!this.glideOk(ctx, to)) continue;
      // (footwork fix 4) HEADROOM along the whole arc for his 2.5 m body: the full arc, else a lower one, else no hop here
      const arc = [H.height, H.height / 2].find((h) => this.hopFits(ctx, to, h));
      if (arc === undefined) continue;
      this.foot = { kind: 'hop', from: { ...this.pos }, to, dur: H.time, floorY: this.pos.y, arc };
      this.setState('foot');
      return true;
    }
    return false;
  }
  /** His body box free of solids at every sampled point of a hop's arc of height `h` (the glide's eased XZ, the arc's y). */
  private hopFits(ctx: SimContext, to: Vec3, h: number): boolean {
    for (let i = 1; i < 10; i++) {
      const k = i / 10;
      const e = k * (2 - k);
      const q = { x: this.pos.x + (to.x - this.pos.x) * e, y: this.pos.y + 4 * h * k * (1 - k), z: this.pos.z + (to.z - this.pos.z) * e };
      const box = bodyBox({ pos: q, radius: MR, height: MH });
      if (!ctx.physics.isFree({ min: { ...box.min, y: box.min.y + STEP + 0.02 }, max: box.max })) return false;
    }
    return true;
  }
  private startRecover(t: number): void {
    this.recoverFor = t;
    this.setState('recover');
  }
  private trackYaw(at: Vec3): void {
    this.wantYaw = yawToward(this.pos, at);
  }
  /** One eased glide substep, applied only if his footprint there is valid (false: he stays where he is). */
  private glideChecked(ctx: SimContext, from: Vec3, to: Vec3, k: number): boolean {
    const e = k * (2 - k);
    const next = { x: from.x + (to.x - from.x) * e, y: this.pos.y, z: from.z + (to.z - from.z) * e };
    if ((Math.abs(next.x - this.pos.x) > 1e-9 || Math.abs(next.z - this.pos.z) > 1e-9) && !this.footOk(ctx, next)) {
      this.vel.x = 0;
      this.vel.z = 0;
      return false;
    }
    this.glide(from, to, k);
    return true;
  }
  /** His FULL footprint at `p`: free of solids (above a step), supported, no hazard, no fire of either side. */
  private footOk(ctx: SimContext, p: Vec3): boolean {
    const g = ctx.physics.groundHeight(p.x, p.z, this.pos.y + STEP + 0.05);
    if (!Number.isFinite(g.y) || Math.abs(g.y - this.pos.y) > STEP + 0.05) return false;
    if (isUnstandableTop(g.solid)) return false; // (a tree trunk's or a boss ward's top: never a footing)
    if (onCapAt(ctx.physics, p.x, g.y, p.z, MR, MH)) return false; // (#470: the full footprint on a slideTop cap — the shared probe, not the centre sample)
    const box = bodyBox({ pos: { x: p.x, y: g.y, z: p.z }, radius: MR, height: MH });
    if (!ctx.physics.isFree({ min: { ...box.min, y: box.min.y + STEP + 0.02 }, max: box.max })) return false;
    if (ctx.physics.inZone(box, 'killVolume') || ctx.physics.inZone(box, 'deepWater')) return false;
    const fire = fireField(ctx.physics);
    for (const [dx, dz] of [[0, 0], [MR, 0], [-MR, 0], [0, MR], [0, -MR]]) {
      const q = { x: p.x + dx, y: g.y, z: p.z + dz };
      if (fire.burns(ctx, q, 'enemy') || fire.burns(ctx, q, 'player')) return false;
    }
    return true;
  }
  /** The whole straight route from here to `to` (0.2 m samples) keeps his footprint valid. */
  private routeOk(ctx: SimContext, to: Vec3): boolean {
    const d = distXZ(this.pos, to);
    const n = Math.max(1, Math.ceil(d / 0.2));
    for (let i = 1; i <= n; i++) {
      const k = i / n;
      if (!this.footOk(ctx, { x: this.pos.x + (to.x - this.pos.x) * k, y: this.pos.y, z: this.pos.z + (to.z - this.pos.z) * k })) return false;
    }
    return true;
  }
  private glide(from: Vec3, to: Vec3, k: number): void {
    const e = k * (2 - k); // ease out
    this.pos.x = from.x + (to.x - from.x) * e;
    this.pos.z = from.z + (to.z - from.z) * e;
    this.vel.x = 0;
    this.vel.z = 0;
  }

  // ---------------------------------------------------------------- deciding
  private idle(ctx: SimContext): void {
    const dt = ctx.dt;
    const p = this.seenPlayer(ctx);
    if (!this.engaged) {
      this.setState('waiting');
      return;
    }
    if (this.startsLocked()) {
      // (review of bc60809) the post-roar second: he stands and faces the player; nothing starts
      this.wish = { x: 0, z: 0 };
      if (p) this.wantYaw = yawToward(this.pos, p.pos);
      return;
    }
    if (!p || !p.alive()) return; // (the reset ran before dispatch)
    if (this.roarsDue > 0) {
      this.startRoar(ctx);
      return;
    }
    // LOST (phased): one rush at the last known position, then THE HUNT (the blind master) round that point
    if (this.lost) {
      if (!this.lostRushDone && this.lastKnown && this.cooldown <= 0) {
        this.lostRushDone = true;
        if (distXZ(this.pos, this.lastKnown) >= 2 && this.rushReaches(ctx, this.lastKnown, true)) {
          this.startRush(ctx, this.lastKnown);
          return;
        }
      }
      if (this.lostRushDone && this.lastKnown) {
        this.hunt(ctx, this.lastKnown);
        return;
      }
      const c = this.arenaCentre();
      if (distXZ(this.pos, c) > 0.8) this.moveTo(ctx, c, M.runSpeed * 0.5, 0.6);
      else this.wantYaw = this.yaw + 1.2 * dt;
      return;
    }
    const tp = p.pos;
    const d = distXZ(this.pos, tp);
    this.wantYaw = yawToward(this.pos, tp);
    // UNREACHABLE (tracked every step in trackReach): he holds, facing him, and cuts projectiles out of the air; from
    // phase 2 he casts
    if (this.unreachable) {
      if (this.phase >= 2 && this.fireCd <= 0 && this.cooldown <= 0 && this.grounded) this.startFire(ctx);
      return;
    }
    // BERSERK: he gives ground and circles; from phase 2 he casts — he feeds no hits into invincibility
    if (this.berserk) {
      if (d < MASTER_AI.giveGround) this.giveGround(ctx, tp);
      else this.circle(ctx, tp);
      if (this.phase >= 2 && this.fireCd <= 0 && this.cooldown <= 0 && this.grounded && this.seen) this.startFire(ctx);
      return;
    }
    // anti-air: a player diving at him
    const above = tp.y - this.pos.y;
    const falling = (p as unknown as { vel?: Vec3 }).vel ? (p as unknown as { vel: Vec3 }).vel.y < -0.5 : false;
    if (above > MASTER_AI.antiAir.minAbove && d <= MASTER_AI.antiAir.maxDist && falling && this.cooldown <= 0.2) {
      this.startAntiAir(ctx);
      return;
    }
    // unreachable on a perch / out of sight too long
    const perched = above > 2.0 && d < 7;
    if (this.cooldown <= 0 && this.grounded && (this.notSeenT > MASTER_AI.lostSightTime || (perched && this.phase === 3))) {
      if (this.phase === 3 && this.stepCd <= 0 && this.startStep(ctx, this.lastKnown ?? tp)) return;
      if (this.notSeenT > MASTER_AI.lostSightTime && this.lastKnown && this.rushCd <= 0 && this.rushReaches(ctx, this.lastKnown, true)) {
        this.startRush(ctx, this.lastKnown);
        return;
      }
    }
    // M2.1 — PRESSURE: the answers come before any footwork
    if (this.grounded && this.seen) {
      // (d) FIRST: a heavy / sprint attack started in his face is WATCHED (hit or whiff is told at its end — a whiff is
      // countered); the generic opening below must not pre-empt it
      {
        const f0 = forwardFromYaw(this.yaw);
        const pa0 = p.view().anim;
        const big0 = pa0 === 'heavyAttack' || pa0 === 'sprintAttack';
        if (big0 && !this.whiffWatch && d <= MASTER_AI.whiffRange && ((tp.x - this.pos.x) * f0.x + (tp.z - this.pos.z) * f0.z) / (d || 1) > 0.5) {
          this.whiffWatch = true;
          this.whiffHit = false;
        }
      }
      // (a) a real opening (the player recovering from a swing / throw / landing) is taken at once
      if (!this.whiffWatch && this.opening(p) && d <= MASTER_AI.chainRange + 0.6) {
        this.startChain(ctx);
        return;
      }
      // (b) a feint that means something: the real chain follows it
      if (this.feintFollowAt > 0 && ctx.time >= this.feintFollowAt) {
        this.feintFollowAt = -1;
        if (d <= MASTER_AI.chainRange + 0.6) {
          this.startChain(ctx);
          return;
        }
      }
      // (c) nobody sits behind him: a capped turn is not a free back door
      const f = forwardFromYaw(this.yaw);
      const behind = d < MASTER_AI.behindRange && ((tp.x - this.pos.x) * f.x + (tp.z - this.pos.z) * f.z) / (d || 1) < Math.cos((MASTER_AI.behindDeg * Math.PI) / 180);
      this.behindT = behind ? this.behindT + dt : 0;
      if (this.behindT >= MASTER_AI.behindFor) {
        this.behindT = 0;
        if (this.counterAllowed()) this.startCounter(ctx);
        else this.startChain(ctx, true);
        return;
      }
      // (d) a heavy / sprint attack in his face that MISSES him is countered
      const pa = p.view().anim;
      const big = pa === 'heavyAttack' || pa === 'sprintAttack';
      if (big && !this.whiffWatch) {
        const inFront = ((tp.x - this.pos.x) * f.x + (tp.z - this.pos.z) * f.z) / (d || 1) > 0.5;
        if (d <= MASTER_AI.whiffRange && inFront) {
          this.whiffWatch = true;
          this.whiffHit = false;
        }
      } else if (!big && this.whiffWatch) {
        this.whiffWatch = false;
        if (!this.whiffHit && this.counterAllowed()) {
          this.startCounter(ctx);
          return;
        }
      }
    }
    // TEMPO (M2.2): inside tempoRange, once tempoMax has passed since his last exchange ended and the gap is spent, the
    // footwork stops being a substitute for the commit: he goes in (a chain from commitRange, the rush from its range)
    if (
      d <= MASTER_AI.tempoRange &&
      this.cooldown <= 0 &&
      this.grounded &&
      this.seen &&
      this.clock - this.exchangeEndedAt >= (this.stage === 2 ? MASTER_AI.rage.tempoMax : MASTER_AI.tempoMax) &&
      !(this.phase === 3 && this.stepDue && this.stepCd <= 0) &&
      ctx.time >= this.feintUntil &&
      this.feintFollowAt < 0
    ) {
      this.preStepUntil = -Infinity;
      this.hesitateUntil = -Infinity;
      // some commits OPEN with a feint (always followed by the real chain): the feint still means something
      if (d <= MASTER_AI.commitRange + 0.6 && this.feintAdmissible(ctx, p) && this.rng.chance(MASTER_AI.tempoFeint)) {
        this.startFeint(ctx);
        return;
      }
      // (stage 2) his TEMPO commits the chain from as far as its first cut reaches (its stride + its reach,
      // DASH_CHAIN_MAX 4.2 m) — the tell at full length; he no longer walks the last metre in first
      if (d <= (this.stage === 2 ? DASH_CHAIN_MAX : MASTER_AI.commitRange)) {
        this.startChain(ctx);
        return;
      }
      if (d >= RUSH_MIN && this.rushCd <= 0 && this.rushReaches(ctx, tp, false)) {
        this.startRush(ctx, tp);
        return;
      }
      this.moveTo(ctx, tp, M.runSpeed, 0.05);
      this.wantYaw = yawToward(this.pos, tp);
      return;
    }
    // FOOTWORK (M2): a feint (half-step in, no tell), a pre-step (changing the line), a hesitation — else the movement
    if (ctx.time < this.feintUntil) {
      const half = ctx.time - this.feintStart < MASTER_AI.feintTime / 2;
      const k = (half ? 1 : -1) * MASTER_AI.feintSpeed / (d || 1);
      this.wish = { x: (tp.x - this.pos.x) * k, z: (tp.z - this.pos.z) * k };
      this.wantYaw = yawToward(this.pos, tp);
      return; // commits to nothing
    }
    if (ctx.time < this.preStepUntil) {
      this.wish = { x: this.preStepDir.x * MASTER_AI.preStepSpeed, z: this.preStepDir.z * MASTER_AI.preStepSpeed };
      this.wantYaw = yawToward(this.pos, tp);
      return;
    }
    const ready = this.cooldown <= 0 && this.grounded && this.seen;
    if (ctx.time < this.hesitateUntil && !ready && d > CHAIN_RANGE + 0.4 && !this.opening(p)) {
      this.wantYaw = yawToward(this.pos, tp);
      return; // a moment still, watching him
    }
    // approaches CURVE: he steers along a heading turned off the line to the player (more when far, none at sword range)
    // toward a point a few metres ahead — the distance checks above / below decide when he stops, not the steering
    // B (iii) DASH-IN: from his dash band a crouch tell and a dash that ends at his chain range — instead of walking in.
    // Like a walked-in commit, a dash-in commit OPENS with a feint at the same seeded roll (MASTER_AI.tempoFeint, 25 %):
    // a half-step in with no tell, the real chain queued after it (startFeint) — the dash then waits for the next commit
    // (M1 on the footwork) no NEW dash-in at a player he sees Berserk: he breaks off instead; a committed dash, step or
    // recovery is not cut short (only wind-ups are abandoned)
    if (ready && !this.berserk && this.dashCd <= 0 && d >= MASTER_AI.foot.dash.from[0] && d <= MASTER_AI.foot.dash.from[1]) {
      if (ctx.time >= this.feintUntil && this.feintFollowAt < 0 && this.feintAdmissible(ctx, p) && this.rng.chance(MASTER_AI.tempoFeint)) {
        this.startFeint(ctx);
        return;
      }
      if (this.startDashTell(ctx, tp)) return;
    }
    if (ready && d > MASTER_AI.commitRange - 0.2 && d < RUSH_MIN) this.moveTo(ctx, this.arcGoal(tp, d), M.runSpeed, 0.05);
    else if (d > MASTER_AI.circleRange[1] + 0.4) this.moveTo(ctx, this.arcGoal(tp, d), M.runSpeed, 0.05);
    else if (d < MASTER_AI.circleRange[0]) this.moveAway(ctx, tp, MASTER_AI.circleSpeed);
    else this.circle(ctx, tp);
    this.wantYaw = yawToward(this.pos, tp);
    // a FEINT now and then (never into a real opening: a player in his own recovery is cut, not feinted)
    if (!ready && d <= MASTER_AI.circleRange[1] + 0.6 && d >= MASTER_AI.circleRange[0] - 0.3 && this.feintAdmissible(ctx, p) && this.rng.chance(MASTER_AI.feintChancePerS * dt)) {
      this.startFeint(ctx);
      return;
    }
    if (this.cooldown > 0 || !this.grounded || !this.seen) return;
    // choose
    if (this.phase === 3 && this.stepDue && this.stepCd <= 0 && this.startStep(ctx, tp)) return;
    // from phase 2 he also casts from close in (the levitation takes him out of sword reach): fire is a real choice
    if (this.phase >= 2 && this.fireCd <= 0 && this.rng.chance(MASTER_AI.fireChanceClose)) {
      this.startFire(ctx);
      if (this.state === 'levitate') return;
    }
    if (d >= RUSH_MIN) {
      if (this.phase >= 2 && this.fireCd <= 0 && this.rng.chance(0.5)) {
        this.startFire(ctx);
        return;
      }
      if (this.rushCd <= 0 && this.rushReaches(ctx, tp, false)) {
        this.startRush(ctx, tp);
        return;
      }
      return;
    }
    if (d <= MASTER_AI.commitRange) {
      // sometimes a side-step first, to change the line (then the chain)
      if (!this.preStepped && !this.playerOpen(p) && this.rng.chance(MASTER_AI.preStepChance)) {
        this.preStepped = true;
        const s = this.rng.chance(0.5) ? 1 : -1;
        const l = d || 1;
        const dir = { x: (-(tp.z - this.pos.z) / l) * s, z: ((tp.x - this.pos.x) / l) * s };
        const q = { x: this.pos.x + dir.x * 1.2, y: this.pos.y, z: this.pos.z + dir.z * 1.2 };
        if (this.inArena(q) && this.stepOk(ctx, this.pos, q)) {
          this.preStepDir = dir;
          this.preStepUntil = ctx.time + MASTER_AI.preStepTime;
          return;
        }
      }
      this.startChain(ctx);
      return;
    }
    if (this.phase >= 2 && this.fireCd <= 0 && this.rng.chance(0.02)) this.startFire(ctx);
  }

  /** (M1) He breaks off from a Berserk player at full run speed: straight away, else the nearest direction of the fan
   *  that increases his distance on valid footing inside his court (never through fire, his own included). With none he is
   *  CORNERED: he takes one clear tangent (the side with more room) and holds it ≥ cornerHold s, re-picking only after
   *  cornerBlock s blocked; with no clear tangent either he circles. */
  private giveGround(ctx: SimContext, from: Vec3): void {
    if (ShogunMaster.m1Off) {
      this.moveAway(ctx, from, M.runSpeed * 0.55);
      return;
    }
    const run = M.runSpeed * MASTER_AI.giveGroundSpeed;
    const along = (a: number, len = 2) => ({ x: this.pos.x + Math.sin(a) * len, y: this.pos.y, z: this.pos.z + Math.cos(a) * len });
    const clear = (g: Vec3) => this.inArena(g) && this.footOk(ctx, g);
    const d0 = distXZ(this.pos, from);
    const away = Math.atan2(this.pos.x - from.x, this.pos.z - from.z);
    let escape: Vec3 | null = null;
    for (const off of MASTER_AI.giveGroundFan) {
      const g = along(away + off);
      if (distXZ(g, from) > d0 + 0.05 && clear(g)) {
        escape = g;
        break;
      }
    }
    if (this.cornerDir !== null) {
      // holding a tangent: keep it until the hold is out AND an escape exists; re-pick only when blocked cornerBlock s
      const g = along(this.cornerDir);
      if (clear(g)) {
        this.cornerBlocked = 0;
        if (this.clock < this.cornerHoldUntil || !escape) {
          this.cornered = true;
          this.moveTo(ctx, g, run, 0.3);
          return;
        }
        this.cornerDir = null;
      } else {
        this.cornerBlocked += ctx.dt;
        if (this.cornerBlocked < MASTER_AI.cornerBlock) {
          this.cornered = true;
          this.wish = { x: 0, z: 0 };
          return;
        }
        this.cornerDir = null;
      }
    }
    if (escape) {
      this.cornered = false;
      this.moveTo(ctx, escape, run, 0.3);
      return;
    }
    // cornered: on each side the most tangential clear heading (90°, 112°, 135°, 157° off straight away — in a true
    // corner the way out runs ALONG a wall), and of the two the one with more room (probed at 2 and 4 m)
    this.cornered = true;
    const room = (a: number) => (clear(along(a)) ? 1 + (clear(along(a, 4)) ? 1 : 0) : 0);
    const side = (sgn: number): number | null => {
      for (const k of [0, 1, 2, 3]) {
        const a = away + sgn * (Math.PI / 2 + (k * Math.PI) / 8);
        if (room(a) > 0) return a;
      }
      return null;
    };
    const l = side(1);
    const r = side(-1);
    const pick = l === null ? r : r === null ? l : room(l) >= room(r) ? l : r;
    if (pick === null) {
      this.circle(ctx, from);
      return;
    }
    this.cornerDir = pick;
    this.cornerHoldUntil = this.clock + MASTER_AI.cornerHold;
    this.cornerBlocked = 0;
    this.moveTo(ctx, along(pick), run, 0.3);
  }
  private moveAway(ctx: SimContext, from: Vec3, speed: number): void {
    const d = distXZ(this.pos, from) || 1;
    const goal = { x: this.pos.x + ((this.pos.x - from.x) / d) * 2, y: this.pos.y, z: this.pos.z + ((this.pos.z - from.z) / d) * 2 };
    if (this.inArena(goal)) this.moveTo(ctx, goal, speed, 0.3);
    else this.circle(ctx, from);
  }
  private circleSide = 1;
  private circleFlipAt = 0;
  /** A slow, smooth, seeded noise in [-1, 1] (two incommensurate sines). */
  private slow(k: number, t: number): number {
    const ph = this.noise[k];
    return 0.6 * Math.sin(t * 0.9 + ph) + 0.4 * Math.sin(t * 2.3 + ph * 1.7);
  }
  /** Circling with a breathing radius (± circleBreath around sword range), a varying pace (60–100 %), direction
   *  changes every 1.5–4 s (seeded) and, on some of them, a hesitation. */
  private circle(ctx: SimContext, around: Vec3): void {
    if (ctx.time >= this.circleFlipAt && distXZ(this.pos, around) > CHAIN_RANGE) {
      this.circleFlipAt = ctx.time + this.rng.range(MASTER_AI.dirChange[0], MASTER_AI.dirChange[1]);
      if (this.rng.chance(0.7)) this.circleSide = -this.circleSide;
      if (this.rng.chance(MASTER_AI.hesitateChance) && !(MASTER_AI.hesitateOnce && this.hesitated)) {
        this.hesitated = true;
        this.hesitateUntil = ctx.time + Math.min(MASTER_AI.hesitateMax, this.rng.range(MASTER_AI.hesitate[0], MASTER_AI.hesitate[1]));
      }
    }
    const t = ctx.time;
    const base = (MASTER_AI.circleRange[0] + MASTER_AI.circleRange[1]) / 2;
    const want = clamp(base + MASTER_AI.circleBreath * this.slow(0, t), MASTER_AI.circleRange[0] - 0.2, MASTER_AI.giveGround);
    const cur = distXZ(this.pos, around);
    const r = cur + clamp(want - cur, -0.6, 0.6); // small steps in and out
    const a = yawToward(around, this.pos) + this.circleSide * 0.45;
    const goal = { x: around.x + Math.sin(a) * r, y: this.pos.y, z: around.z + Math.cos(a) * r };
    const pace = MASTER_AI.circleSpeed * (MASTER_AI.circleSpeedMin + (1 - MASTER_AI.circleSpeedMin) * (0.5 + 0.5 * this.slow(1, t)));
    if (!this.inArena(goal) || this.moveTo(ctx, goal, pace, 0.2) === 'blocked') this.circleSide = -this.circleSide;
  }
  /** An approach that curves: a point 2.5 m ahead along the line to the player turned by up to ≈ 26° (more when far,
   *  none at sword range) — he sets an angle instead of a ruler-straight line. */
  private arcGoal(tp: Vec3, d: number): Vec3 {
    const turn = this.approachSide * clamp((d - 5) * MASTER_AI.approachArc * 0.25, 0, 0.45); // straight inside 5 m
    const a = yawToward(this.pos, tp) + turn;
    const k = Math.min(2.5, d);
    const g = { x: this.pos.x + Math.sin(a) * k, y: this.pos.y, z: this.pos.z + Math.cos(a) * k };
    return this.inArena(g) ? g : tp;
  }
  /** Is the player in a real opening of his own (attacking / recovering / hurt)? Then he cuts, never feints. */
  /** ONE admission rule for every feint (the footwork's and the tempo commit's): not before feintNext, never into a
   *  real opening or the player's own recovery, never while a heavy / sprint attack of his is being watched for a whiff
   *  (that is answered by the counter). */
  private feintAdmissible(ctx: SimContext, p: Actor): boolean {
    return ctx.time >= this.feintNext && !this.whiffWatch && !this.opening(p) && !this.playerOpen(p);
  }
  /** A feint: a half-step in with no tell — and a FULL CHAIN queued feintFollow s after it (every admitted feint). The
   *  follow-up is dropped only if the player has escaped chain range by then, or a real action interrupted him (a
   *  stagger, a counter, a roar…: setState clears the queue). */
  private startFeint(ctx: SimContext): void {
    this.feintStart = ctx.time;
    this.feintUntil = ctx.time + MASTER_AI.feintTime;
    this.feintFollowAt = ctx.time + this.rng.range(MASTER_AI.feintFollow[0], MASTER_AI.feintFollow[1]);
    this.feintNext = ctx.time + MASTER_AI.feintEvery + this.rng.range(0, 2);
  }
  /** A REAL opening: the player recovering from his own swing that MISSED him / a throw / a landing (not merely hurt;
   *  a player who is landing his swings on him is answered by the counter, not by a 0.5 s tell). */
  private opening(p: Actor): boolean {
    const a = p.view().anim;
    const swing = a === 'swipe' || a === 'airSwipe' || a === 'chargeSpin' || a === 'heavyAttack' || a === 'sprintAttack' || a === 'slideAttack' || a === 'launcher';
    if (swing && this.lastCtx && this.lastCtx.time - this.hitByPlayerAt < 0.45) return false;
    if (a === 'heavyAttack' || a === 'sprintAttack') return false; // watched by the whiff counter instead
    return a === 'swipe' || a === 'airSwipe' || a === 'chargeSpin' || a === 'throw' || a === 'dropLand' || a === 'land' || a === 'cast' || a === 'slideAttack' || a === 'launcher';
  }
  private playerOpen(p: Actor): boolean {
    const a = p.view().anim;
    return a === 'swipe' || a === 'airSwipe' || a === 'chargeSpin' || a === 'chargeWindup' || a === 'throw' || a === 'dropLand' || a === 'hurt' || a === 'assassinate' || a === 'cast';
  }
  /**
   * GEOMETRIC reachability with what he has in this phase: a free stand spot on his own floor within cut range of the
   * player (the chain / rush), or — from phase 3 — a shadow-step portal (incl. a rising cut below a perch).
   */
  private reachable(ctx: SimContext, tp: Vec3): boolean {
    const b = this.blinker();
    const rr = [1.6 + REACH_DELTA, 2.0 + REACH_DELTA, 2.4 + REACH_DELTA]; // (+ the reach delta, as his landings)
    const floor = findPortal(ctx, b, tp, false, { radii: rr, bands: [], passes: [{ radii: rr, below: -1.2, above: 0.4 }] }, undefined, this.destBody(ctx));
    if (floor && Math.abs(floor.y - this.pos.y) <= STEP + 0.6) return true;
    if (this.phase === 3 && findPortal(ctx, b, tp, false, { radii: MASTER_AI.stepRadii, bands: MASTER_AI.stepBands }, undefined, this.destBody(ctx)) !== null) return true;
    return false;
  }

  // ---------------------------------------------------------------- the chain
  private startChain(ctx: SimContext, spin = false): void {
    if (this.startsLocked()) return;
    this.spinCut = spin;
    this.yieldUsed = 0; // a new chain: a fresh yield budget
    this.feintUntil = -Infinity;
    this.feintFollowAt = -1;
    this.preStepUntil = -Infinity;
    this.hesitateUntil = -Infinity;
    this.plantFor = this.rng.range(MASTER_AI.plant[0], MASTER_AI.plant[1]);
    if (MASTER_AI.plantCut1 !== null) this.plantFor = MASTER_AI.plantCut1;
    this.attack = 'chain';
    this.bladeLanded = false;
    this.hitOnce = new HitOnce();
    this.setState('chainWindup');
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'slash', duration: M.chain.telegraph });
  }
  /** One cut of the chain: a step, the wedge; then the NEXT cut's telegraph with its real lead time. */
  private cut(ctx: SimContext): void {
    // no snap: the cut goes where his BODY faces now — between cuts it turned toward the (≤ reaimDeg) re-aim within its
    // capped turn rate; body and wedge share that heading
    this.cutYaw = this.wantYaw = this.yaw;
    this.stepping = MASTER_AI.cutStepTime;
    // the cut STEPS into the player: as far as he is beyond 2 m (0.6–1.6 m) — after the planted pause a backing player is
    // still reached (a roll still beats it: the tell is unchanged)
    const tg = this.seenPlayer(this.lastCtx);
    this.stepDist = tg ? clamp(distXZ(this.pos, tg.pos) - (2.0 + REACH_DELTA), MASTER_AI.cutStep, CUT_STEP_MAX) : MASTER_AI.cutStep; // (tip invariance: + the reach delta)
    const dmg = this.cutIndex === 2 ? M.chain.lastDamage : M.chain.damage;
    const ahead = this.cutIndex === 0 ? Math.min(this.stepDist, MASTER_AI.cutAhead) : 0;
    this.strikeWedge(ctx, this.yaw, CHAIN_RANGE, M.chain.arcDeg, dmg, this.cutIndex, undefined, ahead);
    if (this.cutIndex < 2) ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'slash', duration: M.chain.gaps[this.cutIndex] });
  }
  private strikeWedge(ctx: SimContext, yaw: number, range: number, arcDeg: number, damage: number, comboIndex: number, top?: number, ahead = 0): void {
    // `ahead`: the cut is measured from where its step ends (the step itself plays over the next frames)
    const fw = forwardFromYaw(yaw);
    const c = { x: this.pos.x + fw.x * ahead, y: this.pos.y + BLADE_CHEST, z: this.pos.z + fw.z * ahead };
    const w: Wedge = { ...facingWedge(c, yaw, range, arcDeg, 0), yMin: this.pos.y, yMax: top ?? this.pos.y + BLADE_H };
    ctx.events.emit('swipe', { ownerId: this.id, pos: { ...w.center }, dir: { ...w.dir }, planeNormal: swipePlaneNormal(w.dir, comboIndex === 1 ? -25 : 20), radius: w.radius, arc: w.arc, comboIndex, air: false });
    const once = new HitOnce();
    for (const a of targetsInWedge(ctx, w, hostileTo(this.faction))) if (once.first(a.id)) this.deal(ctx, a, damage, 'enemySlash', MASTER_AI.cutKnockback);
  }
  /** Deliver a hit, never two damaging hits on the player within minHitSpacing (any source, burn ticks included). */
  /** THE damage gate (sword, bolt; burn ticks feed it): nothing of his touches the player within minHitSpacing of
   *  the last damage the player took. */
  private gateOpen(ctx: SimContext): boolean {
    return ctx.time - this.lastPlayerDamage >= MASTER_AI.minHitSpacing - 1e-9;
  }
  /**
   * `o.conditional` (THE SLICE's run tick): main's delivery exactly — his spacing, its stamp, every receiver / encounter
   * gate — but a landing is WITHHELD (deliverHit's conditional hit); returns 'withheld' / 'refused' / 'applied'. A
   * withheld attempt stamps his spacing as main's landed hit did at that tick, but records no outcome (the cut does).
   * `o.continuation` (the cut of a withheld body): his own spacing does not refuse the cut for the stamp ITS OWN attempt
   * left (no other damage since): one hit, moved later.
   */
  private deal(ctx: SimContext, a: Actor, damage: number, kind: HitInfo['kind'], knock: number, o: { conditional?: boolean; continuation?: number } = {}): 'withheld' | 'refused' | 'applied' {
    const own = o.continuation !== undefined && this.lastPlayerDamage === o.continuation;
    if (a === ctx.player && !own && !this.gateOpen(ctx)) {
      this.playerOutcome = { t: ctx.time, kind: 'refused' }; // (held by his own spacing: it reached him — not a miss)
      return 'refused';
    }
    // the gate counts every damaging DELIVERY that reaches the player — before his mercy decides (a hit his mercy
    // refuses still closes the gate: spacing is enforced before mercy, not by it)
    if (a === ctx.player && damage > 0) {
      this.lastPlayerDamage = ctx.time;
      this.bladeLanded = true; // (B) this exchange's blade reached him (no reposition hop after it)
    }
    const hp0 = a.hp();
    const r = deliverHit(ctx, a, { ...makeHit(this, a, { kind, heavy: true, damage, knockback: knock }), ...(o.conditional ? { conditional: true as const } : null) });
    if (r.withheld) return 'withheld';
    if (a === ctx.player) {
      // (stage 2's earned window) what this delivery did to the player: it COST him health, he DODGED it deliberately
      // (a roll, an air dash, a Phase step: shared DELIBERATE_EVADES), or it was REFUSED otherwise (mercy, grace, Berserk,
      // a finisher's or an assassination's protection, spawn-in)
      const by = r.evadedBy;
      this.playerOutcome = { t: ctx.time, kind: a.hp() < hp0 ? 'landed' : by !== undefined && DELIBERATE_EVADES.includes(by) ? 'dodged' : 'refused' };
    }
    return r.applied ? 'applied' : 'refused';
  }
  /** A live bolt about to reach the player while the gate is shut fizzles (cut: no damage, no fire). */
  private guardBolts(ctx: SimContext): void {
    const p = this.seenPlayer(ctx);
    if (!p || !this.bolts.length || this.gateOpen(ctx)) return;
    const keep: typeof this.bolts = [];
    for (const b of this.bolts) {
      const v = b.p.view();
      const reach = MASTER_AI.boltSpeed * ctx.dt * 2 + MASTER_AI.boltRadius + 0.6;
      if (b.p.alive() && Math.hypot(v.pos.x - p.pos.x, v.pos.y - (p.pos.y + 1), v.pos.z - p.pos.z) <= reach) {
        (b.p as unknown as { cut?(): void }).cut?.();
        this.cancelDisc(ctx, b.disc); // (fizzled: no fire)
        continue;
      }
      keep.push(b);
    }
    this.bolts = keep;
  }

  // ---------------------------------------------------------------- the counter
  private startCounter(ctx: SimContext): void {
    if (this.startsLocked()) return;
    const p = this.seenPlayer(ctx);
    if (!p) return;
    this.cancelAttack(ctx);
    this.attack = 'counter';
    this.hitOnce = new HitOnce();
    // to the player's flank (the side he is already on first), never into geometry
    const ax = this.pos.x - p.pos.x;
    const az = this.pos.z - p.pos.z;
    const l = Math.hypot(ax, az) || 1;
    const side = { x: -az / l, z: ax / l };
    let to: Vec3 | null = null;
    for (const s of [1, -1]) {
      for (const r of [MASTER_AI.sidestepDist, MASTER_AI.sidestepDist * 0.6]) {
        // (tip invariance) 1.6 m from the player + the reach delta: his longer blade lands where it lands at 1.0×
        const c = { x: p.pos.x + (ax / l) * (1.6 + REACH_DELTA) + side.x * s * r, y: this.pos.y, z: p.pos.z + (az / l) * (1.6 + REACH_DELTA) + side.z * s * r };
        if (this.glideOk(ctx, c)) {
          to = c;
          break;
        }
      }
      if (to) break;
    }
    this.counterFrom = { ...this.pos };
    this.counterTo = to ?? { ...this.pos };
    this.setState('counterStep');
  }
  /** A short glide to `c`: standable for his body, clear line at knee and chest height, no hazard / fire, in the hall. */
  private glideOk(ctx: SimContext, c: Vec3): boolean {
    const g = ctx.physics.groundHeight(c.x, c.z, this.pos.y + STEP + 0.05);
    if (!Number.isFinite(g.y) || Math.abs(g.y - this.pos.y) > STEP) return false;
    const at = { x: c.x, y: g.y + 0.001, z: c.z };
    if (!this.spotOk(ctx, at, this.bodyOf(ctx) ?? undefined)) return false;
    const p = this.destBody(ctx); // (a destination: a glide never PLANS to end on his body — on the hidden one, as if empty)
    if (p && distXZ(at, p.pos) < MR + 0.5) return false;
    for (const h of [0.5, CHEST]) if (!ctx.physics.lineOfSight({ x: this.pos.x, y: this.pos.y + h, z: this.pos.z }, { x: at.x, y: at.y + h, z: at.z })) return false;
    if (!this.routeOk(ctx, at)) return false; // the ROUTE, not only the destination (his full supported footprint)
    c.y = at.y;
    return true;
  }
  /** He sidesteps a visible bolt of the player's Fire when he is free (at most once per boltDodgeCooldown). */
  private onPlayerBolt(ctx: SimContext, pos: Vec3, vel: Vec3): void {
    if (!this.engaged || this.state !== 'idle' || ctx.time < this.boltDodgeReady || this.startsLocked()) return; // (in the post-roar second a bolt simply lands)
    const v = Math.hypot(vel.x, vel.z);
    if (v < 1e-3) return;
    // is it coming at him? the closest approach of the bolt's line to him
    const rx = this.pos.x - pos.x;
    const rz = this.pos.z - pos.z;
    const along = (rx * vel.x + rz * vel.z) / v;
    if (along <= 0) return;
    const off = Math.abs(rx * vel.z - rz * vel.x) / v;
    if (off > ABILITY.fire.burstRadius) return;
    const side = { x: -vel.z / v, z: vel.x / v };
    for (const s of [Math.sign(rx * side.x + rz * side.z) || 1, -(Math.sign(rx * side.x + rz * side.z) || 1)]) {
      for (const r of [ABILITY.fire.burstRadius + 0.6, 2.5]) {
        const c = { x: this.pos.x + side.x * s * r, y: this.pos.y, z: this.pos.z + side.z * s * r };
        if (this.glideOk(ctx, c)) {
          this.boltDodgeReady = ctx.time + MASTER_AI.boltDodgeCooldown;
          this.dodgeFrom = { ...this.pos };
          this.dodgeTo = c;
          this.setState('dodge');
          return;
        }
      }
    }
  }

  // ---------------------------------------------------------------- the rush
  /** A rush path to `goal`: supported, no hazard, inside the hall, no wall before it has carried him to the target
   *  (`blind`: aimed at a remembered position — the line of sight is not required). */
  private rushReaches(ctx: SimContext, goal: Vec3, blind: boolean): boolean {
    const yaw = yawToward(this.pos, goal);
    const f = forwardFromYaw(yaw);
    const d = distXZ(this.pos, goal);
    if (d > M.rush.distance + RUSH_HALF) return false;
    // (the rush's ROUTE preflight, not a damage query: it looks along his own, scaled chest — SIZE.1 leaves it so)
    if (!blind && !ctx.physics.lineOfSight({ x: this.pos.x, y: this.pos.y + CHEST, z: this.pos.z }, { x: goal.x, y: goal.y + CHEST, z: goal.z })) return false;
    let at = { ...this.pos };
    for (let s = 0.25; s <= Math.min(d, M.rush.distance) - (blind ? 0 : 0.8) + 1e-9; s += 0.25) {
      const next = { x: this.pos.x + f.x * s, y: at.y, z: this.pos.z + f.z * s };
      if (!this.stepOk(ctx, at, next)) return false;
      if (!ctx.physics.isFree(bodyBox({ pos: { x: next.x, y: at.y + STEP + 0.02, z: next.z }, radius: MR, height: MH - STEP - 0.05 }))) return false;
      at = { x: next.x, y: ctx.physics.groundHeight(next.x, next.z, at.y + STEP + 0.05).y, z: next.z };
    }
    return true;
  }
  private stepOk(ctx: SimContext, from: Vec3, next: Vec3): boolean {
    const g = ctx.physics.groundHeight(next.x, next.z, from.y + STEP + 0.05);
    if (!Number.isFinite(g.y) || from.y - g.y > Math.max(STEP, MOVE.snapDown) + 0.05) return false;
    if (hazardAt(ctx.physics, { x: next.x, y: g.y, z: next.z })) return false;
    return this.inArena(next) || !this.inArena(from);
  }
  private startRush(ctx: SimContext, goal: Vec3, second = false): void {
    if (this.startsLocked()) return;
    this.rushPair = second ? 2 : this.stage === 2 ? 1 : 0; // (stage 2) a rush opens a pair
    this.approachSide = this.rng.chance(0.5) ? 1 : -1;
    this.attack = 'rush';
    this.rushYaw = null;
    this.rushCd = MASTER_AI.rushCooldown;
    this.wantYaw = yawToward(this.pos, goal);
    // the rush keeps its own profile: its tell starts from a standstill (no drift into the player during the tell — the
    // first contact stays where the tell said it would be)
    this.vel.x = 0;
    this.vel.z = 0;
    this.setState('rushWindup');
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'rush', duration: M.rush.telegraph });
  }
  private rushLineNow(): { a: Vec3; b: Vec3 } {
    const yaw = this.rushYaw ?? this.yaw;
    const f = forwardFromYaw(yaw);
    const a = this.state === 'rush' && this.rushFrom ? this.rushFrom : this.pos;
    return { a: { ...a }, b: { x: a.x + f.x * M.rush.distance, y: a.y, z: a.z + f.z * M.rush.distance } };
  }
  /** Seconds since the run stopped (−1 while running; one dt on the first planted tick). */
  private rushCutT = -1;
  /** k: the finisher's tick from the stop (−1 while running; 1 on the first planted tick at normal speed). */
  get rushCutK(): number {
    return this.rushCutT < 0 ? -1 : Math.floor(this.rushCutT / FIXED_DT + 1e-6);
  }
  private rushPlan: { lane: { a: Vec3; b: Vec3 }; stop: Vec3 } | null = null;
  /** THE SLICE's run record (rule B, final form). */
  private readonly rushLedger = new RunLedger();
  /** (the slice) the spacing stamp a withheld run-tick attempt left (its cut is that hit's continuation). */
  private rushWithheldStamp = -Infinity;
  /** (the slice) the pair's second rush, decided at main's moment (null: not yet). */
  private pairGo: boolean | null = null;
  /** THE SLICE's plan, made as the run starts: the lane he is to run and the stop predicted there (the first solid along
   *  the line at blade height, else the full distance). */
  private planRush(ctx: SimContext): { lane: { a: Vec3; b: Vec3 }; stop: Vec3 } {
    const f = forwardFromYaw(this.rushYaw ?? this.yaw);
    const c = { x: this.pos.x, y: this.pos.y + BLADE_CHEST, z: this.pos.z };
    const D = M.rush.distance;
    const hit = ctx.physics.raycast(c, { x: c.x + f.x * D, y: c.y, z: c.z + f.z * D });
    const run = hit ? Math.max(0, hit.t * D - (MR + 0.05)) : D;
    return {
      lane: { a: c, b: { x: c.x + f.x * (D + 0.7), y: c.y, z: c.z + f.z * (D + 0.7) } },
      stop: { x: this.pos.x + f.x * run, y: this.pos.y, z: this.pos.z + f.z * run },
    };
  }
  /** The finisher's wedge from `at` along the run's heading (blade height, his sword's reach). */
  rushCutWedge(at: Vec3 = this.pos): Wedge {
    const RC = MASTER_AI.rushCut;
    const c = { x: at.x, y: at.y + BLADE_CHEST, z: at.z };
    return { ...facingWedge(c, this.rushYaw ?? this.yaw, RC.reach, RC.arcDeg, 0), yMin: at.y, yMax: at.y + BLADE_H };
  }
  /** THE SLICE's cut: the wedge at his ACTUAL stop ∩ (the lane ∪ the wedge at the predicted stop). */
  private rushCutStrike(ctx: SimContext): void {
    const w = this.rushCutWedge();
    ctx.events.emit('swipe', { ownerId: this.id, pos: { ...w.center }, dir: { ...w.dir }, planeNormal: swipePlaneNormal(w.dir, 20), radius: w.radius, arc: w.arc, comboIndex: 0, air: false });
    const plan = this.rushPlan;
    const hostile = hostileTo(this.faction);
    const lane = new Set(plan ? targetsInCapsule(ctx, plan.lane.a, plan.lane.b, RUSH_HALF, hostile).map((t) => t.id) : []);
    const predicted = new Set(plan ? targetsInWedge(ctx, this.rushCutWedge(plan.stop), hostile).map((t) => t.id) : []);
    for (const t of targetsInWedge(ctx, w, hostile)) {
      if (!lane.has(t.id) && !predicted.has(t.id)) continue;
      // ONLY a body main's rush would have LANDED on during the run (withheld) — still in the cut at contact. Anyone else
      // (refused during the run, passed over / under, or never reached: one who walks in after the stop, when main's
      // blade was gone) is never cut: the slice never hits anyone main would not have hit
      if (!this.rushLedger.withheld.has(t.id) || this.rushLedger.spared(t.id)) continue;
      // an ordinary delivery through every gate again (refused there → lost); its own attempt's stamp is not a refusal
      this.deal(ctx, t, M.rush.damage, 'enemyRush', 9, { continuation: this.rushWithheldStamp });
    }
  }
  private rushStep(ctx: SimContext): void {
    const dt = ctx.dt;
    const h = Math.min(dt, this.rushLeft);
    this.rushLeft -= h;
    if (this.rushLeft <= 1e-9) this.rushLeft = 0;
    const f = forwardFromYaw(this.rushYaw!);
    const speed = M.rush.distance / M.rush.time;
    const want = Math.max(0, Math.min(speed * h, M.rush.distance - this.rushTravelled));
    const start = { ...this.pos };
    const n = Math.max(1, Math.ceil(want / 0.25 - 1e-9));
    const s = want / n;
    const p = this.bodyOf(ctx); // (physical)
    for (let i = 0; i < n && s > 1e-9; i++) {
      const next = { x: this.pos.x + f.x * s, y: this.pos.y, z: this.pos.z + f.z * s };
      if (!this.stepOk(ctx, this.pos, next)) {
        this.rushStopped = true;
        break;
      }
      // stops at a living body that does not pass through (a dodging player does)
      if (p && p.alive() && !passesThroughBodies(p) && distXZ(next, p.pos) < MR + 0.4 && p.pos.y < this.pos.y + MH && p.pos.y + 1.6 > this.pos.y) {
        this.rushStopped = true;
        break;
      }
      const before = { ...this.pos };
      const body: Body = { pos: this.pos, vel: { x: (f.x * s) / dt, y: 0, z: (f.z * s) / dt }, radius: MR, height: MH };
      const c = ctx.physics.moveAndCollide(body, dt, { wasGrounded: this.grounded, stepHeight: STEP, snapDown: MOVE.snapDown });
      this.grounded = c.grounded;
      const moved = distXZ(before, this.pos);
      this.rushTravelled += moved;
      if (c.walls.length || moved < s * 0.5) {
        this.rushStopped = true; // a pillar or a wall: he stops (no stun — he is no brute)
        break;
      }
    }
    if (this.rushTravelled >= M.rush.distance - 1e-6) this.rushLeft = 0;
    // THE SLICE (rule B, final form: boss/shared/runledger): MAIN's RUN WITH ONLY THE DAMAGE TAKEN OUT. Main's capsule
    // this tick (this step's start → 0.7 m ahead of him, RUSH_HALF, at blade height, the line from his chest), in main's
    // order with main's one hit per body: a body the receiver (or his own hit spacing) would REFUSE gets main's exact
    // delivery and is spared by the finisher; one main would have LANDED on is withheld for the cut. A body under the
    // capsule's plan footprint it never touches (a jump over the blade) is spared.
    const a = { x: start.x, y: start.y + BLADE_CHEST, z: start.z };
    const b = { x: this.pos.x + f.x * 0.7, y: this.pos.y + BLADE_CHEST, z: this.pos.z + f.z * 0.7 };
    const hostile = hostileTo(this.faction);
    for (const t of ctx.actors) if (t !== this && t.alive() && hostile(t) && planCovers(a, b, RUSH_HALF, t.bounds())) this.rushLedger.planned.add(t.id);
    for (const t of targetsInCapsule(ctx, a, b, RUSH_HALF, hostile, { origin: { x: this.pos.x, y: this.pos.y + BLADE_CHEST, z: this.pos.z } })) {
      this.rushLedger.touched.add(t.id);
      if (!this.hitOnce.first(t.id)) continue;
      // main's delivery, conditional: every gate as on main (his spacing, the receiver's refusals, any encounter gate on
      // the receiver), only a landing withheld
      const hp0 = t.hp();
      const out = this.deal(ctx, t, M.rush.damage, 'enemyRush', 9, { conditional: true });
      if (t.hp() < hp0 || out === 'applied') RUN_LEDGER_STATS.landedDuringRun++;
      if (out === 'withheld') {
        this.rushLedger.withheld.add(t.id);
        this.rushWithheldStamp = this.lastPlayerDamage;
      } else {
        RUN_LEDGER_STATS.refusedDuringRun++;
        this.rushLedger.refused.add(t.id);
      }
    }
    this.vel.x = 0;
    this.vel.z = 0;
  }

  // ---------------------------------------------------------------- fire
  /** (the blind master) forget the hunt: a new loss, a reset, a found player. */
  private huntReset(): void {
    // (a ring cast already under way keeps its floor points to the end: it never re-aims at a player found mid-cast)
    this.huntNext = 0;
    this.huntRingNext = 0;
    this.huntRings = 0;
    this.huntMissed = [];
    this.huntBurnt.clear();
    this.huntWalk = null;
    this.huntFor = null;
  }
  /** A ring point for the hunt at bearing `a`, radius `r` round `lk`: the first of it and its neighbours (±15° / ±30°,
   *  ±1 m) whose bolt line from his levitated chest is clear, that stands on floor and is not a pillar's kick column;
   *  null when none is. */
  private huntPoint(ctx: SimContext, lk: Vec3, a: number, r: number): Vec3 | null {
    const from = { x: this.pos.x, y: this.pos.y + M.fire.levitate + CHEST, z: this.pos.z };
    const rect = this.arenaRect();
    for (const [da, dr] of [[0, 0], [0.26, 0], [-0.26, 0], [0, -1], [0, 1], [0.52, 0], [-0.52, 0], [0.26, -1], [-0.26, -1]] as const) {
      const ang = a + da;
      const rr = Math.max(0.5, r + dr);
      const x = lk.x + Math.sin(ang) * rr;
      const z = lk.z + Math.cos(ang) * rr;
      if (x < rect.x0 + 0.5 || x > rect.x1 - 0.5 || z < rect.z0 + 0.5 || z > rect.z1 - 0.5) continue;
      const g = ctx.physics.groundHeight(x, z, lk.y + 1);
      if (!Number.isFinite(g.y) || Math.abs(g.y - lk.y) > 0.6) continue;
      const c = { x, y: g.y, z };
      const hit = ctx.physics.raycast(from, { x, y: g.y + 0.05, z });
      if (hit && hit.t < 0.97) continue;
      // (his patch rules — a kick column, the safe path — apply at ignition as for every patch of his: the safe path
      // floods from the player's position, which he must not read while he has lost him)
      return c;
    }
    return null;
  }
  /** THE HUNT round `lk` (MASTER_AI.hunt): fire rings and blind chains on a cadence — never the player's pose. */
  private hunt(ctx: SimContext, lk: Vec3): void {
    const H = MASTER_AI.hunt;
    const now = ctx.time;
    if (!this.huntFor || distXZ(this.huntFor, lk) > 0.5) {
      // a new hunt (a new loss, or a new last known point): fresh sectors, a seeded first bearing
      this.huntReset();
      this.huntFor = { ...lk };
      this.huntRot = this.rng.range(0, Math.PI * 2);
      this.huntNext = now;
    }
    if (this.huntWalk) {
      // the blind chain's approach: walk to the stand point, turn to the sector, cut
      const r = this.moveTo(ctx, this.huntWalk.to, M.runSpeed * 0.6, 0.3);
      if (r !== 'moving') {
        this.wantYaw = this.huntWalk.heading;
        if (Math.abs(angleDiff(this.yaw, this.huntWalk.heading)) < 0.2 && this.cooldown <= 0 && this.grounded) {
          this.huntWalk = null;
          this.startChain(ctx);
        }
      }
      return;
    }
    this.wantYaw = yawToward(this.pos, lk);
    if (now < this.huntNext - 1e-9 || this.cooldown > 0 || !this.grounded) return;
    this.huntNext = now + H.gap;
    const sector = (a: number) => {
      const n = Math.round(360 / H.sectorDeg);
      const k = Math.floor((((a * 180) / Math.PI) % 360 + 360) % 360 / H.sectorDeg);
      return Math.min(n - 1, k);
    };
    const outer = H.rings[H.rings.length - 1].r;
    const onRing = (a: number, r: number = outer) => ({ x: lk.x + Math.sin(a) * r, y: lk.y, z: lk.z + Math.cos(a) * r });
    // a FIRE RING when its cooldown allows: `ringBolts` floor points round the last known point, the radii in turn,
    // rotated per cast
    if (now >= this.huntRingNext - 1e-9) {
      const base = this.huntRot;
      const outerAngles: number[] = [];
      this.huntAims = [];
      for (const ring of H.rings)
        for (let k = 0; k < ring.n; k++) {
          const a = base + (k * 2 * Math.PI) / ring.n;
          // a point its bolt cannot reach, or whose patch his own rules would refuse (a pillar's kick column, the safe
          // path), is nudged to the nearest valid neighbour — else dropped
          const p = this.huntPoint(ctx, lk, a, ring.r);
          if (p) this.huntAims.push(p);
          else this.huntMissed.push({ x: lk.x + Math.sin(a) * ring.r, y: lk.y, z: lk.z + Math.cos(a) * ring.r });
          if (ring.r === outer) outerAngles.push(a);
        }
      this.huntRingNext = now + H.ringCooldown;
      this.startFire(ctx);
      if (this.state !== 'levitate') this.huntAims = null; // (no room to levitate: a blind chain this turn instead)
      else {
        this.huntRot += (H.ringRotDeg * Math.PI) / 180;
        this.huntRings++;
        for (const a of outerAngles) this.huntBurnt.add(sector(a));
        return;
      }
    }
    // a BLIND CHAIN at the nearest ground his fire could not burn (a pillar's kick column), walking into reach of it
    if (this.huntMissed.length) {
      let bi = 0;
      for (let k = 1; k < this.huntMissed.length; k++) if (distXZ(this.pos, this.huntMissed[k]) < distXZ(this.pos, this.huntMissed[bi])) bi = k;
      const c = this.huntMissed.splice(bi, 1)[0];
      const dc = distXZ(this.pos, c);
      const step = Math.min(H.chainWalkMax, Math.max(0, dc - H.chainReach));
      const to = dc > 1e-6 ? { x: this.pos.x + ((c.x - this.pos.x) / dc) * step, y: this.pos.y, z: this.pos.z + ((c.z - this.pos.z) / dc) * step } : { ...this.pos };
      this.huntWalk = { to, heading: yawToward(to, c) };
      return;
    }
    // else a BLIND CHAIN toward the nearest unburnt sector (seen from where he stands)
    const n = Math.round(360 / H.sectorDeg);
    if (this.huntBurnt.size >= n) this.huntBurnt.clear();
    const here = Math.atan2(this.pos.x - lk.x, this.pos.z - lk.z);
    let best = -1;
    let bestD = Infinity;
    for (let k = 0; k < n; k++) {
      if (this.huntBurnt.has(k)) continue;
      const a = ((k + 0.5) * H.sectorDeg * Math.PI) / 180;
      const dd = Math.abs(angleDiff(here, a));
      if (dd < bestD) {
        bestD = dd;
        best = k;
      }
    }
    const a = ((best + 0.5) * H.sectorDeg * Math.PI) / 180;
    this.huntBurnt.add(best);
    const c = onRing(a);
    const dc = distXZ(this.pos, c);
    const step = Math.min(H.chainStep, Math.max(0, dc - 1));
    const to = dc > 1e-6 ? { x: this.pos.x + ((c.x - this.pos.x) / dc) * step, y: this.pos.y, z: this.pos.z + ((c.z - this.pos.z) / dc) * step } : { ...this.pos };
    this.huntWalk = { to, heading: yawToward(to, c) };
  }
  private startFire(ctx: SimContext): void {
    if (this.startsLocked()) return;
    // the levitation height: up to fire.levitate, under the ceiling
    let lift = M.fire.levitate;
    while (lift > 0.4 && !ctx.physics.isFree(bodyBox({ pos: { x: this.pos.x, y: this.pos.y + lift, z: this.pos.z }, radius: MR, height: MH }))) lift -= 0.1;
    if (lift <= 0.4) return;
    this.attack = 'fire';
    this.lift = lift;
    this.floorY = this.pos.y;
    this.breakShurikens = 0;
    // P2 the pattern: stage 1 bolts → line → fan in turn; stage 2 the fan or the line (the blind master's ring is bolts)
    const cycle = this.stage === 2 ? MASTER_AI.cast.stage2 : MASTER_AI.cast.patterns;
    this.castPattern = this.huntAims ? 'bolts' : cycle[this.casts % cycle.length];
    this.casts++;
    this.castLine = null;
    this.castAimYaw = null;
    this.castAimFixed = false;
    this.settleRing(ctx); // (a disc left unsettled never outlives the next cast)
    this.ringDiscs = [];
    this.vel = { x: 0, y: 0, z: 0 };
    this.setState('levitate');
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'fire', duration: M.fire.charge });
    if (this.huntAims) this.announceRing(ctx, this.huntAims); // (its points are fixed from this tick)
  }
  private breakCast(ctx: SimContext): void {
    this.settleLineTell(ctx, 'cancel'); // (P2) a line still being drawn never lights
    this.settleRing(ctx); // (bolts already thrown fly on, with their discs)
    this.attack = null;
    this.huntAims = null;
    this.boltsLeft = 0;
    this.castLine = null; // (P2) a line still being drawn never lights
    this.fireCd = this.stage === 2 ? MASTER_AI.cast.stage2Cooldown : M.fire.cooldown;
    this.vel = { x: this.vel.x, y: 0, z: this.vel.z };
    this.grounded = false;
    this.setState('fall');
  }
  private castBolt(ctx: SimContext, k: number): void {
    const p = this.seenPlayer(ctx);
    const from = { x: this.pos.x, y: this.pos.y + CHEST, z: this.pos.z };
    // (the blind master) a fire ring: the bolt goes to its floor point — no target, no lead, no spread
    if (this.huntAims && this.huntAims[k]) {
      // it takes over the disc published as the cast started (undefined: a ring that never announced — now, as any bolt)
      const told: FireDisc | null | undefined = this.ringDiscs[k];
      if (told) this.ringDiscs[k] = null;
      this.launchBolt(ctx, from, this.ringAim(ctx, this.huntAims[k]), MASTER_AI.boltSpeed, M.fire.patchRadius, 1, told);
      return;
    }
    const aim0 = this.target(ctx)?.pos ?? this.lastKnown;
    if (!aim0) return;
    const pv = (p as unknown as { vel?: Vec3 })?.vel ?? { x: 0, y: 0, z: 0 };
    const lead = k === 0 ? 0 : MASTER_AI.boltLead;
    let aim = { x: aim0.x + pv.x * lead, y: aim0.y + 0.4, z: aim0.z + pv.z * lead };
    if (k === 2) {
      const yaw = yawToward(from, aim) + Math.PI / 2;
      const s = this.rng.chance(0.5) ? 1 : -1;
      aim = { x: aim.x + Math.sin(yaw) * MASTER_AI.boltSpread * s, y: aim.y, z: aim.z + Math.cos(yaw) * MASTER_AI.boltSpread * s };
    }
    this.launchBolt(ctx, from, aim);
  }
  /** Where a ring bolt is aimed: just over the floor at its point. */
  private ringAim(ctx: SimContext, p: Vec3): Vec3 {
    const g = ctx.physics.groundHeight(p.x, p.z, this.floorY + 1);
    const fy = Number.isFinite(g.y) ? g.y : this.floorY;
    return { x: p.x, y: fy + 0.05, z: p.z };
  }
  /** `told`: the disc already published for this bolt (null: none, and none will be); absent, it is announced here. */
  private launchBolt(ctx: SimContext, from: Vec3, aim: Vec3, speed: number = MASTER_AI.boltSpeed, patch: number = M.fire.patchRadius, damage = 1, told?: FireDisc | null): void {
    const dx = aim.x - from.x;
    const dy = aim.y - from.y;
    const dz = aim.z - from.z;
    const l = Math.hypot(dx, dy, dz) || 1;
    const v = speed;
    const spec: ShurikenSpec = {
      kind: 'fireBolt',
      radius: MASTER_AI.boltRadius,
      ownerId: this.id,
      faction: this.faction,
      pos: from,
      vel: { x: (dx / l) * v, y: (dy / l) * v, z: (dz / l) * v },
      damage,
      hitKind: 'enemyFire',
      gravity: 0,
      flatTime: 10,
      life: l / v + BOLT_SPARE,
    };
    const proj = throwShuriken(ctx, (c2, s2) => this.gateBolt(this.deps.shuriken(c2, s2)), spec);
    const disc = told !== undefined ? told : this.announceDisc(ctx, from, aim, speed, patch, 0);
    this.bolts.push({ p: proj, last: { ...from }, radius: patch, disc, spent: false });
    this.launched = this.launched.filter((b) => b.alive());
    this.launched.push(proj);
  }
  /**
   * B-1: a bolt's hit on the player goes through HIS gate at the actual contact (as the Bandit King's cleaver): the
   * contact is RECORDED (the gate stamped) before the hit is delivered — a hit the player's mercy then refuses still
   * closes it; a WITHHELD bolt (the gate shut) passes as evaded and fizzles at once, without igniting.
   */
  private gateBolt(p: ProjectileLike): ProjectileLike {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;
    let wrapped: ProjectileLike;
    // a bolt that dies in its OWN update hit a body or ran out of life; the player's blade cuts it between updates
    const fly = (ctx: SimContext): void => {
      const live = p.alive();
      p.update(ctx);
      if (!live || p.alive()) return;
      const b = self.bolts.find((x) => x.p === wrapped);
      if (b) b.spent = true;
    };
    const update = (ctx: SimContext): void => {
      const player = self.bodyOf(ctx); // (physical: the gate on a bolt's hit)
      if (!player) return fly(ctx);
      const gated = new Proxy(player, {
        get(t, k) {
          if (k === 'receiveHit')
            return (hit: HitInfo, c: SimContext) => {
              if (!self.gateOpen(c)) {
                (p as unknown as { cut?(): void }).cut?.();
                for (const b of self.bolts) if (b.p === wrapped) self.cancelDisc(c, b.disc);
                self.bolts = self.bolts.filter((b) => b.p !== wrapped); // fizzled: no patch
                return { applied: false, evaded: true, killed: false, damage: 0 };
              }
              self.lastPlayerDamage = c.time; // stamped BEFORE the delivery (mercy may still refuse it)
              return t.receiveHit(hit, c);
            };
          const v = Reflect.get(t, k, t);
          return typeof v === 'function' ? v.bind(t) : v;
        },
      });
      fly({ ...ctx, player: gated, actors: ctx.actors.map((a) => (a === player ? gated : a)) });
    };
    wrapped = new Proxy(p, {
      get(t, k) {
        if (k === 'update') return update;
        const v = Reflect.get(t, k, t);
        return typeof v === 'function' ? v.bind(t) : v;
      },
    });
    return wrapped;
  }
  /** Each bolt lights the ground where it ends (stuck, hit, or expired). */
  private trackBolts(ctx: SimContext): void {
    if (this.waitingDiscs.length) {
      const due = this.waitingDiscs.filter((q) => ctx.time >= q.disc.due - 1e-9);
      this.waitingDiscs = this.waitingDiscs.filter((q) => !due.includes(q));
      for (const q of due) {
        this.ignite(ctx, q.disc.end, q.radius, q.disc);
        this.cancelDisc(ctx, q.disc); // (refused; nothing if it lit)
      }
    }
    if (!this.bolts.length) return;
    const keep: typeof this.bolts = [];
    for (const b of this.bolts) {
      const v = b.p.view();
      const ended = !b.p.alive() || v.stuck;
      if (!ended) {
        b.last = { ...v.pos };
        keep.push(b);
        continue;
      }
      this.landBolt(ctx, b, v.stuck ? v.pos : b.last, v.stuck || b.spent);
    }
    this.bolts = keep;
  }
  /** A bolt has ended at `at`: its fire lights, and its announced disc is settled on this tick. `flown`: it was not cut. */
  private landBolt(ctx: SimContext, b: FlyingBolt, at: Vec3, flown: boolean): void {
    const disc = b.disc && b.disc.open ? b.disc : null;
    if (MASTER_AI.fireDiscs.onlyAnnounced) {
      // (the Lead's ruling) at the announced point or nowhere, wherever a body stopped the bolt; a cut one burns nothing
      if (disc && flown && ctx.time < disc.due - 1e-9) {
        this.waitingDiscs.push({ disc, radius: b.radius }); // (it hit him on its way: never lit before the warning says so)
        return;
      }
      if (disc && flown) this.ignite(ctx, disc.end, b.radius, disc);
      this.cancelDisc(ctx, disc); // (cut, or refused as it landed; nothing if it lit)
      return;
    }
    const there = disc && distXZ(at, disc.a) <= DISC_TOL ? disc : null;
    if (!there) this.cancelDisc(ctx, disc); // (it ended elsewhere: its fire there is unannounced)
    this.ignite(ctx, at, b.radius, there);
    this.cancelDisc(ctx, there);
  }
  /** The floor a fire at `at` would burn on: null with no ground, or none within 2.5 m under it. */
  private fireFloor(ctx: SimContext, at: Vec3): Vec3 | null {
    const g = ctx.physics.groundHeight(at.x, at.z, at.y + 0.5);
    if (!Number.isFinite(g.y) || at.y - g.y > 2.5) return null;
    return { x: at.x, y: g.y, z: at.z };
  }
  /** Water puts fire out (the test of shared/fire.ts, which lights nothing there). */
  private onWater(ctx: SimContext, c: Vec3): boolean {
    const w = ctx.physics.waterAt(c.x, c.z);
    return !!w && w.depth > FIRE.waterDepth;
  }
  /** Where a bolt from `from` through `aim` ends if no body stops it — its first solid or the floor on the straight
   *  flight, else where its life runs out — and the seconds until `trackBolts` finds it there. */
  private boltEnd(ctx: SimContext, from: Vec3, aim: Vec3, speed: number): { end: Vec3; time: number } {
    const dx = aim.x - from.x;
    const dy = aim.y - from.y;
    const dz = aim.z - from.z;
    const l = Math.hypot(dx, dy, dz) || 1;
    const on = (m: number): Vec3 => ({ x: from.x + (dx / l) * m, y: from.y + (dy / l) * m, z: from.z + (dz / l) * m });
    const life = l / speed + BOLT_SPARE;
    const range = life * speed;
    const hit = ctx.physics.raycast(from, on(range));
    if (hit) return { end: { ...hit.point }, time: wholeSteps((range * hit.t) / speed) };
    // (spent in the air: its fire falls from where it was last seen alive, a step before its end)
    const time = wholeSteps(life);
    return { end: on(Math.max(0, time - FIXED_DT) * speed), time };
  }
  /** Announces the disc a bolt thrown `wait` s from now will light. Null, and nothing published, where `ignite` would
   *  refuse it for good: no floor, water, a kick column. (The cap and the way out are judged only as it lands.) */
  private announceDisc(ctx: SimContext, from: Vec3, aim: Vec3, speed: number, radius: number, wait: number): FireDisc | null {
    if (!MASTER_AI.fireDiscs.announce) return null;
    const { end, time } = this.boltEnd(ctx, from, aim, speed);
    const a = this.fireFloor(ctx, end);
    if (!a || this.onWater(ctx, a) || this.nearKickColumn(ctx, a, radius)) return null;
    const due = wait + time;
    const tellId = nextTellId(ctx, this.id);
    ctx.events.emit('groundTell', { ownerId: this.id, kind: 'fireDisc', a: { ...a }, radius, duration: due, dangerStart: due, startTime: ctx.time, tellId, litEvent: true });
    return { tellId, a, end, due: ctx.time + due, open: true };
  }
  /** The blind ring: every disc as its cast starts, each due after the rest of the charge, the step that opens the
   *  volley, its bolt's place in it and its flight from the hover height. */
  private announceRing(ctx: SimContext, aims: readonly Vec3[]): void {
    const from = { x: this.pos.x, y: this.floorY + this.lift + CHEST, z: this.pos.z };
    const first = wholeSteps(M.fire.charge - this.stateT) + FIXED_DT;
    const gap = wholeSteps(MASTER_AI.hunt.boltSpacing);
    this.ringDiscs = aims.map((p, k) => this.announceDisc(ctx, from, this.ringAim(ctx, p), MASTER_AI.boltSpeed, M.fire.patchRadius, first + k * gap));
  }
  /** An announced disc that will not burn: `groundTellCancel`, once, never after it lit. */
  private cancelDisc(ctx: SimContext, disc: FireDisc | null): void {
    if (!disc || !disc.open) return;
    disc.open = false;
    ctx.events.emit('groundTellCancel', { ownerId: this.id, tellId: disc.tellId });
  }
  /** The ring's discs whose bolts are not thrown yet: called off with the cast. */
  private settleRing(ctx: SimContext): void {
    for (const d of this.ringDiscs) this.cancelDisc(ctx, d);
  }
  /** Every disc still pending, thrown or not: the fight, the phase or the player is over. */
  private settleDiscs(ctx: SimContext): void {
    for (const b of this.bolts) this.cancelDisc(ctx, b.disc);
    for (const q of this.waitingDiscs) this.cancelDisc(ctx, q.disc);
    this.waitingDiscs = [];
    this.settleRing(ctx);
  }
  /** Burning ground at `at` — unless it would burn more than the cap, lands on water, or cuts the last unburnt path.
   *  `disc`: its announcement — lit just before its `fireZone`, ended just after; left open when the fire is refused. */
  private ignite(ctx: SimContext, at: Vec3, radius: number = M.fire.patchRadius, disc: FireDisc | null = null): void {
    if (!this.alive() || !this.engaged) return;
    const c = this.fireFloor(ctx, at);
    if (!c) return;
    const fire = fireField(ctx.physics);
    const r = this.arenaRect();
    const area = (r.x1 - r.x0) * (r.z1 - r.z0);
    const patch = Math.PI * radius * radius;
    if (fire.coverage(r, 'enemy') + patch / area > MASTER_AI.fireCoverageCap) return;
    if (this.nearKickColumn(ctx, c, radius) || !this.pathSurvives(ctx, c, radius)) return;
    // `admit`: the shared gate at the moment a tick is DELIVERED (shared FireSpec.admit; a held tick is retried next step)
    const spec: FireSpec = {
      ownerId: this.id,
      faction: 'enemy',
      pos: c,
      radius,
      duration: M.fire.burn,
      hitKind: 'enemyFire',
      wallBlocks: true, // (review of 54ddfd62) his fire never hurts through a wall — pulse or patch
      admit: (cx, victim) => {
        if (victim !== cx.player) return true;
        if (!this.gateOpen(cx)) return false;
        this.lastPlayerDamage = cx.time; // the tick is delivered now: it closes the gate
        return true;
      },
    };
    // (no lit without a fire: water, the one refusal left to the fire field, is asked first)
    const lit = disc && disc.open && !this.onWater(ctx, c) ? disc : null;
    if (lit) {
      lit.open = false;
      ctx.events.emit('groundTellLit', { ownerId: this.id, tellId: lit.tellId });
    }
    const id = fire.ignite(ctx, spec);
    if (lit) emitGroundTellEnd(ctx, this.id, lit.tellId);
    if (id !== null) this.firePatches.push(id);
    // forget expired patches
    const live = new Set(fire.views().map((v) => (v as { id: number }).id));
    this.firePatches = this.firePatches.filter((x) => live.has(x));
  }
  /**
   * Would a new patch at `c` leave a non-burning walkable path (1 m grid, 4-connected) between the player and him?
   * The player's own cell neighbourhood (the patch he may already stand in) counts as passable.
   */
  pathSurvives(ctx: SimContext, c: Vec3 | null, radius: number = M.fire.patchRadius): boolean {
    const p = this.seenPlayer(ctx);
    if (!p) return true;
    // (the blind master, the Lead's ruling A) while he has LOST the player the flood starts from the LAST KNOWN point —
    // his knowledge: he never reads the invisible player's pose, in either direction. Once the player is visible again
    // every new patch (also a bolt still in flight, checked as it lands) floods from the real pose, as before.
    const from = this.lost && this.lastKnown ? this.lastKnown : p.pos;
    return fireLeavesPath(ctx, from, this.pos, { rect: this.arenaRect(), candidate: c ? { pos: c, radius } : null });
  }
  /** The kick approaches stay unburnt: no patch reaching within 0.5 m of a tall, narrow column (a pillar to wall-kick). */
  private nearKickColumn(ctx: SimContext, c: Vec3, radius: number = M.fire.patchRadius): boolean {
    for (const sd of ctx.level.solids) {
      const b = sd.box;
      const w = b.max.x - b.min.x;
      const dpt = b.max.z - b.min.z;
      if (w > 2.5 || dpt > 2.5 || b.max.y - b.min.y < 3) continue;
      const dx = Math.max(b.min.x - c.x, 0, c.x - b.max.x);
      const dz = Math.max(b.min.z - c.z, 0, c.z - b.max.z);
      if (Math.hypot(dx, dz) < radius + 0.5) return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- P2: the Empress's patterns
  /** Her FAN: EMPRESS.fan.bolts bolts across EMPRESS.fan.spreadDeg, centred on the player he sees, all at once. */
  private castFan(ctx: SimContext): void {
    const aim0 = this.target(ctx)?.pos ?? this.lastKnown;
    if (!aim0) return;
    const from = { x: this.pos.x, y: this.pos.y + CHEST, z: this.pos.z };
    const F = EMPRESS.fan;
    const yaw0 = yawToward(from, aim0);
    const d = Math.max(2, distXZ(from, aim0));
    // (castAim / castReach) the volley's centre line and where its bolts meet the floor — fixed from this tick
    this.castAimYaw = yaw0;
    this.castReachM = this.fanReaches(ctx, from, yaw0, d, aim0.y + 0.4);
    this.castAimFixed = true;
    for (let i = 0; i < F.bolts; i++) {
      const yaw = yaw0 + (((i / (F.bolts - 1)) - 0.5) * F.spreadDeg * Math.PI) / 180;
      const aim = { x: from.x + Math.sin(yaw) * d, y: aim0.y + 0.4, z: from.z + Math.cos(yaw) * d };
      this.launchBolt(ctx, from, aim, F.speed, F.patchRadius, F.damage);
    }
  }
  /** Her LINE: from the floor under him along his facing, EMPRESS.line.length m clipped to the first wall; drawn on the
   *  floor (`groundTell` fireLine) for EMPRESS.line.telegraph s before it lights. */
  private startLine(ctx: SimContext): void {
    const L = EMPRESS.line;
    const fw = forwardFromYaw(this.yaw);
    const a = { x: this.pos.x, y: this.floorY, z: this.pos.z };
    let b = { x: a.x + fw.x * L.length, y: a.y, z: a.z + fw.z * L.length };
    const hit = ctx.physics.raycast({ x: a.x, y: a.y + 0.5, z: a.z }, { x: b.x, y: b.y + 0.5, z: b.z });
    if (hit) b = { x: a.x + (b.x - a.x) * hit.t, y: a.y, z: a.z + (b.z - a.z) * hit.t };
    this.castLine = { a, b };
    this.castAimYaw = this.yaw; // (castAim / castReach) the line runs along his facing, to the first wall — fixed now
    this.castReachM = [distXZ(a, b)];
    this.castAimFixed = true;
    this.lineTellAt = ctx.time;
    // (announced lighting) a warning of L.telegraph s that cannot hurt, then a short LIT flare drawn inside `duration`;
    // it lights only on `groundTellLit` (emitted on the light tick before its damage) and ends on `groundTellEnd`
    this.settleLineTell(ctx, 'cancel'); // (a tell left unsettled never outlives the next)
    const tellId = nextTellId(ctx, this.id);
    this.lineTellPending = tellId;
    ctx.events.emit('groundTell', { ownerId: this.id, kind: 'fireLine', a: { ...a }, b: { ...b }, halfWidth: L.halfWidth, duration: L.telegraph + LINE_LIT_FLARE, dangerStart: L.telegraph, startTime: ctx.time, tellId, litEvent: true });
  }
  /** The line LIGHTS: EMPRESS.line.damage to the player within its half-width on the ground (a jump of FIRE.height
   *  clears it), and burning ground along it (each disc through the cap and the way-out check). */
  private lightLine(ctx: SimContext, ln: { a: Vec3; b: Vec3 }): void {
    const L = EMPRESS.line;
    const tellId = this.lineTellPending;
    this.lineTellPending = 0;
    if (tellId) ctx.events.emit('groundTellLit', { ownerId: this.id, tellId }); // (before any damage from it)
    const p = this.bodyOf(ctx); // (physical: the lit line against the player's body)
    const abx = ln.b.x - ln.a.x;
    const abz = ln.b.z - ln.a.z;
    const len2 = abx * abx + abz * abz || 1;
    if (p && p.alive()) {
      // (review of bc60809) the SAME clipped segment the tell published — no end cap past it — and a clear line from the
      // segment to the body
      const u = ((p.pos.x - ln.a.x) * abx + (p.pos.z - ln.a.z) * abz) / len2;
      const q = { x: ln.a.x + abx * u, z: ln.a.z + abz * u };
      const g = ctx.physics.groundHeight(p.pos.x, p.pos.z, p.pos.y + 0.5);
      const onGround = !Number.isFinite(g.y) || p.pos.y - g.y <= FIRE.height;
      const inside = u >= 0 && u <= 1 && Math.hypot(p.pos.x - q.x, p.pos.z - q.z) <= L.halfWidth;
      const clear = inside && ctx.physics.lineOfSight({ x: q.x, y: ln.a.y + 0.5, z: q.z }, { x: p.pos.x, y: p.pos.y + 0.5, z: p.pos.z });
      if (inside && clear && onGround) this.deal(ctx, p, L.damage, 'enemyFire', 0);
    }
    // (review of 54ddfd62) every patch's centre on the drawn segment, at least its radius back from its (clipped) end
    const len = Math.sqrt(len2);
    const r = Math.min(L.halfWidth, len);
    const span = Math.max(0, len - r);
    const n = Math.max(1, Math.ceil(span / (L.halfWidth * 1.8)));
    for (let i = 0; i <= n; i++) {
      const u = (span * i) / n / len;
      this.ignite(ctx, { x: ln.a.x + abx * u, y: ln.a.y + 0.1, z: ln.a.z + abz * u }, r);
    }
    // (#460) its one hurting tick is over: the lit line is drawn through this frame, then dropped
    if (tellId) emitGroundTellEnd(ctx, this.id, tellId);
  }
  /** A published line tell not yet lit is CANCELLED (its attack called off before its light: a broken cast, a hit, his
   *  death or retirement, a reset): `groundTellCancel`, once, never after `groundTellLit`. */
  private settleLineTell(ctx: SimContext, how: 'cancel'): void {
    void how;
    if (!this.lineTellPending) return;
    ctx.events.emit('groundTellCancel', { ownerId: this.id, tellId: this.lineTellPending });
    this.lineTellPending = 0;
  }
  /** (castAim / castReach) while a fan or line is charging: what its release would use NOW (the fan: from his chest at the
   *  player he sees, its reach where the bolts meet the floor; the line: along his facing, clipped to the first wall) */
  private trackCastAim(ctx: SimContext): void {
    if (this.castAimFixed || this.castPattern === 'bolts') return;
    if (this.castPattern === 'line') {
      const L = EMPRESS.line;
      const fw = forwardFromYaw(this.yaw);
      const a = { x: this.pos.x, y: this.floorY, z: this.pos.z };
      const b = { x: a.x + fw.x * L.length, y: a.y, z: a.z + fw.z * L.length };
      const hit = ctx.physics.raycast({ x: a.x, y: a.y + 0.5, z: a.z }, { x: b.x, y: b.y + 0.5, z: b.z });
      this.castAimYaw = this.yaw;
      this.castReachM = [hit ? L.length * hit.t : L.length];
      return;
    }
    const aim0 = this.target(ctx)?.pos ?? this.lastKnown;
    if (!aim0) return;
    const from = { x: this.pos.x, y: this.pos.y + CHEST, z: this.pos.z };
    this.castAimYaw = yawToward(from, aim0);
    this.castReachM = this.fanReaches(ctx, from, this.castAimYaw, Math.max(2, distXZ(from, aim0)), aim0.y + 0.4);
  }
  /** (castReach, per bolt — #284) each fan bolt's horizontal reach, LEFT TO RIGHT from his point of view along the aim
   *  (+spread/2 … −spread/2 about it): the straight path from his chest to where it meets the floor (or its range),
   *  clipped to its first solid. */
  private fanReaches(ctx: SimContext, from: Vec3, yaw0: number, d: number, aimY: number): number[] {
    const F = EMPRESS.fan;
    const r = this.fanReach(from, d, aimY);
    const endY = from.y - ((from.y - aimY) * r) / d; // (the floor where it comes down; higher where it runs out of range)
    const out: number[] = [];
    for (let i = F.bolts - 1; i >= 0; i--) {
      const yaw = yaw0 + (((i / (F.bolts - 1)) - 0.5) * F.spreadDeg * Math.PI) / 180;
      const end = { x: from.x + Math.sin(yaw) * r, y: endY, z: from.z + Math.cos(yaw) * r };
      const hit = ctx.physics.raycast(from, end);
      out.push(hit ? r * hit.t : r);
    }
    return out;
  }
  /** A fan bolt flies straight (no gravity) from `from` through its aim point `d` m out at height `aimY`: the horizontal
   *  metres to where that line meets his floor — or, if it never comes down, its range (its life × its speed). */
  private fanReach(from: Vec3, d: number, aimY: number): number {
    const F = EMPRESS.fan;
    const h0 = from.y - this.floorY;
    const ha = aimY - this.floorY;
    const l = Math.hypot(d, from.y - aimY);
    const range = ((l / F.speed + 0.6) * F.speed * d) / l; // (the bolt's life: l / v + 0.6 s, horizontally)
    return h0 > ha + 1e-6 ? Math.min((d * h0) / (h0 - ha), range) : range;
  }
  /** P2 the view's cast fields (contract `castPattern` / `castPhase` / `castT`): absent when not casting. */
  private castView(): { castPattern: CastPattern; castPhase: 'rise' | 'charge' | 'release' | 'land'; castT: number } | null {
    const t = this.stateT;
    if (this.state === 'levitate') {
      return t < MASTER_AI.riseTime
        ? { castPattern: this.castPattern, castPhase: 'rise', castT: clamp(t / MASTER_AI.riseTime, 0, 1) }
        : { castPattern: this.castPattern, castPhase: 'charge', castT: clamp((t - MASTER_AI.riseTime) / Math.max(M.fire.charge - MASTER_AI.riseTime, 1e-6), 0, 1) };
    }
    if (this.state === 'cast') {
      const dur = this.castPattern === 'line' ? MASTER_AI.cast.lineRelease : this.castPattern === 'fan' ? MASTER_AI.cast.fanRelease : M.fire.bolts * MASTER_AI.boltSpacing;
      return { castPattern: this.castPattern, castPhase: 'release', castT: clamp(t / dur, 0, 1) };
    }
    if (this.state === 'descend') return { castPattern: this.castPattern, castPhase: 'land', castT: clamp(t / MASTER_AI.descendTime, 0, 1) };
    return null;
  }

  // ---------------------------------------------------------------- the shadow step
  private startStep(ctx: SimContext, target: Vec3): boolean {
    if (this.startsLocked()) return false;
    // (the PORTAL selection is not a damage query: it judges his own scaled body / chest — SIZE.1 leaves it so; the
    // strike from the portal is a BLADE_H / BLADE_CHEST wedge)
    const portal = findPortal(ctx, this.blinker(), target, true, { radii: MASTER_AI.stepRadii, bands: MASTER_AI.stepBands }, this.stepRejects, this.destBody(ctx));
    if (!portal) return false;
    this.attack = 'step';
    this.stepDue = false;
    this.stepCd = M.step.cooldown;
    this.portal = portal;
    this.stepTargetY = target.y;
    this.vanishFrom = { ...this.pos };
    this.vanishHold = 0;
    this.lateAim = false; // (a plain step keeps the point it vanished toward; only a string re-chooses it)
    this.stringCut = false;
    // P3 (stage 2) every shadow step is the Ronin's VANISH WITH PHANTOMS — never while his fire is out, never at a
    // Berserk player (his own answer to the rage wins), never without two valid spots (then a plain step)
    if (this.stage === 2 && !this.lost && this.echoesOn) {
      const pl = this.seenPlayer(ctx);
      if (!this.liveFire(ctx) && !this.bolts.length && !this.waitingDiscs.length && pl && !berserkLive(pl)) this.spawnEchoes(ctx, target, portal, pl);
    }
    this.setState('stepVanish');
    ctx.events.emit('teleport', { actorId: this.id, phase: 'vanish', from: { ...this.pos }, to: { ...portal }, duration: MASTER_AI.stepVanish + this.vanishHold });
    return true;
  }
  /** (review of bc60809) his burning patches still alight (an expired patch's id no longer counts) */
  private liveFire(ctx: SimContext): number {
    if (!this.firePatches.length) return 0;
    const live = new Set(fireField(ctx.physics).views().map((v) => (v as { id: number }).id));
    this.firePatches = this.firePatches.filter((x) => live.has(x));
    return this.firePatches.length;
  }
  /** P3: two echoes at two valid phantom spots round the player (support, clearance, no hazard or fire, his arena, his
   *  side of a closed gate, ≥ 1 m from a boss ward — the phantoms' own `wardClearOf` rule), ≥ 45° apart and ≥ 0.9 m from
   *  his portal. (Review of bc60809, the Lead's R4) WHERE THE PLAYER IS LOOKING: only spots within ±100° of the line from
   *  the player to his REAPPEAR POINT (a player's camera is on him — the lock-on keeps it there), so the echoes' tells
   *  start on screen; the input's camera yaw only orders the valid candidates (a tie-break). No two valid spots there →
   *  no echoes: a plain step (never an echo from behind the player). The second rises ECHO.stagger s after the first; he holds his
   *  vanish so the three cuts are ≥ ECHO.stagger apart, his last. */
  private spawnEchoes(ctx: SimContext, target: Vec3, portal: Vec3, pl: Actor): void {
    const th0 = Math.atan2(portal.x - target.x, portal.z - target.z);
    const r = Math.min(distXZ(portal, target), ECHO.reach - 0.2);
    const b = { ...this.blinker(), radius: ECHO.radius, height: ECHO.height, chest: ECHO.height * 0.62 };
    // (the door line) while his own close is pending, no echo rises in his gate box (his ward strips already keep 1 m)
    const door = closePending(ctx, this.fort, this.engaged) ? this.fort : null;
    const ok = (q: Vec3) => {
      const g = ctx.physics.groundHeight(q.x, q.z, target.y + 1.5);
      if (!Number.isFinite(g.y) || Math.abs(g.y - target.y) > 1.2) return null;
      const at = { x: q.x, y: g.y, z: q.z };
      if (distXZ(at, portal) < 0.9) return null;
      if (!blinkSpotOk(ctx, b, at, pl)) return null; // (the ward metre: the blinker's inArena — wardClearOf)
      if (door && inDoorway(door, at, ECHO.radius)) return null;
      return at;
    };
    // (review of 54ddfd62) the camera only ORDERS, never decides: every valid spot within ±100° of the line, then every
    // valid PAIR (≥ 45° apart); if any exists, echoes rise — the pair closest to the line (the sum of both angles off
    // it), then the camera (the sum of both angles off its forward), then the candidate order
    const cam = ctx.input.cameraYaw;
    const valid: { d: number; at: Vec3; k: number }[] = [];
    ECHO.frontDegs.forEach((d, k) => {
      const th = th0 + (d * Math.PI) / 180;
      const at = ok({ x: target.x + Math.sin(th) * r, y: target.y, z: target.z + Math.cos(th) * r });
      if (at) valid.push({ d, at, k });
    });
    const offCam = (d: number) => Math.abs(wrapAngle(th0 + (d * Math.PI) / 180 - cam));
    // (the string) `echoes` of them — `echoesLow` once his stage-2 pool is low — every pair ≥ 45° apart; all such sets
    // ranked as one: the sum of their angles off the line, then off the camera, then the candidate order
    // (review of d89f8f5) the LARGEST valid set wins: `echoesLow` (low pool) else fewer, down to a pair; else a plain step
    type Spot = (typeof valid)[number];
    let best: { set: Spot[]; line: number; cam: number; idx: number } | null = null;
    let n = this.stage2Low() ? MASTER_AI.stage2.echoesLow : MASTER_AI.stage2.echoes;
    const choose = (from: number, set: Spot[]): void => {
      if (set.length === n) {
        const c = { set, line: set.reduce((a, v) => a + Math.abs(v.d), 0), cam: set.reduce((a, v) => a + offCam(v.d), 0), idx: set.reduce((a, v) => a * 100 + v.k, 0) };
        if (!best || c.line < best.line - 1e-9 || (Math.abs(c.line - best.line) <= 1e-9 && (c.cam < best.cam - 1e-9 || (Math.abs(c.cam - best.cam) <= 1e-9 && c.idx < best.idx)))) best = c;
        return;
      }
      for (let x = from; x < valid.length; x++) if (set.every((v) => Math.abs(v.d - valid[x].d) >= 45)) choose(x + 1, [...set, valid[x]]);
    };
    for (; n >= 2 && !best; n--) choose(0, []);
    const spots = best ? (best as { set: Spot[] }).set.map((v) => v.at) : null;
    if (!spots) return;
    spots.forEach((at, k) => {
      const e = new MasterEcho(9_000_000 + this.id * 1000 + (this.echoSeq++ % 1000), this, at, target, k * ECHO.stagger, pl.id);
      this.echoes.push(e);
      ctx.spawnActor(e);
    });
    this.echoesPending = true;
    // the last echo's cut goes active (k − 1) staggers + appear + tell after the vanish starts (+ a tick: a spawned echo
    // joins on the next step); his portal opens — and his reappear point is chosen — so that his own cut, after his full
    // M.step.tell, goes active `hisCutAfter` s after it
    const lastEcho = (spots.length - 1) * ECHO.stagger + ECHO.appear + ECHO.tell + FIXED_DT;
    this.vanishHold = Math.max(0, lastEcho + Math.max(0, MASTER_AI.stage2.hisCutAfter - M.step.tell) - MASTER_AI.stepVanish);
    this.lateAim = true;
  }
  /** P3: an echo's cut lands — HIS damage gate (the squad spacing), half his cut, the echo the attacker. */
  echoCut(ctx: SimContext, e: MasterEcho): void {
    // (review of 6517199) this vanish IS a string the player had to read: an echo's cut went active (hit or miss) — his
    // own cut then deals MASTER_AI.stage2.stringCutDamage; every echo dissolved before swinging → an ordinary 2
    this.stringCut = true;
    const c = { x: e.pos.x, y: e.pos.y + ECHO.height * 0.62, z: e.pos.z };
    const w: Wedge = { ...facingWedge(c, e.yaw, ECHO.reach, ECHO.arcDeg, 0), yMin: e.pos.y, yMax: e.pos.y + BLADE_H };
    ctx.events.emit('swipe', { ownerId: e.id, pos: { ...w.center }, dir: { ...w.dir }, planeNormal: swipePlaneNormal(w.dir, 20), radius: w.radius, arc: w.arc, comboIndex: 0, air: false });
    for (const a of targetsInWedge(ctx, w, hostileTo(this.faction))) {
      if (a === ctx.player) {
        if (!this.gateOpen(ctx)) continue;
        this.lastPlayerDamage = ctx.time;
      }
      deliverHit(ctx, a, makeHit(e, a, { kind: 'enemySlash', heavy: true, damage: ECHO.damage, knockback: MASTER_AI.cutKnockback }));
    }
  }
  /** P3: every echo removed at once */
  private clearEchoes(): void {
    for (const e of this.echoes) e.remove();
    this.echoes = [];
    this.echoesPending = false;
  }
  private openPortal(ctx: SimContext): void {
    if (this.lateAim) {
      // (the string) his reappear point is chosen NOW, against where the player is after the echoes' cuts
      this.lateAim = false;
      const pl = this.seenPlayer(ctx);
      if (pl) {
        const np = findPortal(ctx, this.blinker(), pl.pos, true, { radii: MASTER_AI.stepRadii, bands: MASTER_AI.stepBands }, this.stepRejects, this.destBody(ctx));
        if (np) {
          this.portal = np;
          this.stepTargetY = pl.pos.y;
        }
      }
    }
    const portal = this.portal!;
    if (!blinkSpotOk(ctx, this.blinker(this.vanishFrom ?? this.pos), portal, this.bodyOf(ctx) ?? undefined)) {
      this.enterLimbo(ctx);
      return;
    }
    this.pos = { ...portal };
    this.vel = { x: 0, y: 0, z: 0 };
    this.presence = 0;
    const p = this.seenPlayer(ctx);
    if (p) this.yaw = this.wantYaw = yawToward(this.pos, p.pos);
    ctx.events.emit('teleport', { actorId: this.id, phase: 'appear', from: { ...this.vanishFrom! }, to: { ...portal }, duration: M.step.tell });
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...portal }, kind: 'leap', duration: M.step.tell });
    this.setState('stepTell');
  }

  // ---------------------------------------------------------------- anti-air, roar
  private startAntiAir(ctx: SimContext): void {
    if (this.startsLocked()) return;
    this.attack = 'antiAir';
    this.setState('antiAirWindup');
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'slash', duration: MASTER_AI.antiAir.telegraph });
  }
  private startRoar(ctx: SimContext): void {
    this.roarsDue--;
    this.attack = null;
    this.setState('roar');
    ctx.events.emit('shake', { trauma: 0.6 });
    const p = this.bodyOf(ctx); // (physical)
    if (p && p.alive() && distXZ(p.pos, this.pos) <= MASTER_AI.roarRadius) {
      const d = distXZ(p.pos, this.pos) || 1;
      const dir = { x: (p.pos.x - this.pos.x) / d, z: (p.pos.z - this.pos.z) / d };
      // the push is SAFE: shortened to the last supported, hazard-free, unburnt point along its path (≈ 3 m nominal)
      const nominal = (MASTER_AI.roarPush * MASTER_AI.roarPush) / (2 * 13.5); // m on the player's hurt deceleration
      let safe = 0;
      for (let s = 0.25; s <= nominal + 1e-9; s += 0.25) {
        const q = { x: p.pos.x + dir.x * s, y: p.pos.y, z: p.pos.z + dir.z * s };
        // (the PLAYER's footing: main's step height, not his enlarged one)
        const g = ctx.physics.groundHeight(q.x, q.z, p.pos.y + MOVE.stepHeight + 0.05);
        if (!Number.isFinite(g.y) || p.pos.y - g.y > MOVE.stepHeight + 0.05 || hazardAt(ctx.physics, { x: q.x, y: g.y, z: q.z })) break;
        if (fireField(ctx.physics).burns(ctx, { x: q.x, y: g.y, z: q.z }, 'player')) break;
        if (!ctx.physics.isFree(bodyBox({ pos: { x: q.x, y: g.y + 0.1, z: q.z }, radius: 0.35, height: 1.6 }))) break;
        safe = s;
      }
      safe = Math.max(0, safe - (safe < nominal ? MASTER_AI.roarClear : 0));
      if (safe > 0.05) {
        const speed = Math.sqrt(2 * 13.5 * safe);
        const hit = makeHit(this, p, { kind: 'enemySlash', heavy: false, damage: 0, knockback: 0 });
        hit.knockback = { x: dir.x * speed, y: 0, z: dir.z * speed };
        deliverHit(ctx, p, hit);
      }
    }
  }

  // ---------------------------------------------------------------- cancel
  private cancelAttack(ctx: SimContext): void {
    this.settleLineTell(ctx, 'cancel'); // (a line still in its warning never lights)
    this.settleRing(ctx); // (nor a ring not thrown yet; bolts in the air fly on)
    this.clearEchoes(); // (P3) nothing of a cancelled vanish stays
    this.vanishHold = 0;
    if (this.state === 'stepVanish' || (this.state === 'stepTell' && this.presence < 1)) {
      ctx.events.emit('teleportCancelled', { actorId: this.id, pos: { ...(this.portal ?? this.pos) }, reason: 'hit' });
      if (this.state === 'stepVanish' && this.vanishFrom) this.pos = this.safePoint(ctx, this.vanishFrom) ?? { ...this.vanishFrom };
    }
    if (this.state === 'levitate' || this.state === 'cast' || this.state === 'descend') {
      this.pos.y = this.floorY;
      this.lift = 0;
    }
    this.attack = null;
    this.portal = null;
    this.presence = 1;
    this.rushLeft = 0;
    this.boltsLeft = 0;
    this.huntAims = null; // (review blocker 3) a cancelled ring cast drops its aims: only a cast that finishes keeps them
  }

  // ---------------------------------------------------------------- body
  private moveTo(ctx: SimContext, goal: Vec3, speed: number, arrive: number) {
    // BLOCKED-PROGRESS DETOUR: wanting to close in but no nearer for 0.6 s (a brazier, a pillar corner) → a point 2 m to
    // the side (alternating) for 0.8 s
    const d = distXZ(this.pos, goal);
    if (ctx.time < this.detourUntil && this.detour) goal = this.detour;
    else if (d > arrive + 0.3) {
      if (d < this.bestD - 0.25) {
        this.bestD = d;
        this.stuckSince = ctx.time;
      } else if (ctx.time - this.stuckSince > 0.6) {
        this.detourSide = -this.detourSide;
        const ax = goal.x - this.pos.x;
        const az = goal.z - this.pos.z;
        const l = Math.hypot(ax, az) || 1;
        for (const s of [this.detourSide, -this.detourSide]) {
          const c = { x: this.pos.x + (-az / l) * 2 * s + (ax / l) * 0.6, y: this.pos.y, z: this.pos.z + (ax / l) * 2 * s + (az / l) * 0.6 };
          if (this.inArena(c) && ctx.physics.isFree(bodyBox({ pos: { x: c.x, y: c.y + 0.3, z: c.z }, radius: MR, height: MH - 0.35 }))) {
            this.detour = c;
            this.detourUntil = ctx.time + 0.8;
            goal = c;
            break;
          }
        }
        this.bestD = Infinity;
        this.stuckSince = ctx.time;
      }
    } else {
      this.bestD = Infinity;
      this.stuckSince = ctx.time;
    }
    const r = this.steer.seek(ctx.physics, { pos: this.pos, vel: this.vel, grounded: this.grounded }, goal, speed, arrive, ctx.dt);
    this.wish = { ...this.steer.wish };
    if (this.steer.moveYaw !== null) this.wantYaw = this.steer.moveYaw; // he faces where he walks (idle re-aims at the player)
    return r;
  }

  /**
   * His own travel (the chain's close-in, the cut steps, footwork) stops at the player's BODY: never closer than the
   * combined radii + 0.05 m centre to centre — so shared separation never has to push the player (no shove). A player
   * passing through bodies (a dodge's i-frames) is not a wall. Tells and wedge ranges are unchanged.
   */
  private clipAtBody(ctx: SimContext): void {
    if (ctx.time - this.contactAt > MASTER_AI.yieldReset) this.yieldUsed = 0; // a new contact: a fresh budget
    const p = this.bodyOf(ctx); // (physical)
    if (!p || !p.alive() || passesThroughBodies(p)) return;
    const pb = p.bounds();
    if (pb.max.y < this.pos.y || pb.min.y > this.pos.y + MH) return;
    const pr = (pb.max.x - pb.min.x) / 2;
    const minGap = MR + pr + 0.05;
    const dx = p.pos.x - this.pos.x;
    const dz = p.pos.z - this.pos.z;
    const d = Math.hypot(dx, dz) || 1e-6;
    const ux = dx / d;
    const uz = dz / d;
    const toward = this.vel.x * ux + this.vel.z * uz; // m/s toward the player
    // the player closing on him this step (walking into him) uses up the room too: he gives that little ground rather
    // than be run into (a master is not shoved, and does not shove)
    const pv = (p as unknown as { vel?: Vec3 }).vel;
    const closing = pv ? Math.max(0, -(pv.x * ux + pv.z * uz)) : 0;
    if (d < minGap + 0.15) this.contactAt = ctx.time;
    let allowed = (d - minGap) / ctx.dt - closing; // may be negative: then he steps back
    if (allowed < 0) {
      // the back-off is CAPPED (yieldPerChain per chain / contact) and only onto safe footing inside his arena; when he
      // cannot give ground he holds it and the player's separation resolves the contact
      const back = Math.min(-allowed * ctx.dt, Math.max(0, MASTER_AI.yieldPerChain - this.yieldUsed));
      const to = { x: this.pos.x - ux * back, y: this.pos.y, z: this.pos.z - uz * back };
      if (back <= 1e-6 || !this.inArena(to) || !this.footOk(ctx, to)) allowed = 0;
      else {
        allowed = -back / ctx.dt;
        this.yieldUsed += back;
      }
    }
    // planted (feet still for the tell's last frames) he never steps IN — only the back-off a walking player forces
    if (this.planted && allowed >= 0) {
      if (toward > 0) {
        this.vel.x -= ux * toward;
        this.vel.z -= uz * toward;
      }
      return;
    }
    if (toward <= allowed) return;
    const cut = toward - allowed;
    this.vel.x -= ux * cut;
    this.vel.z -= uz * cut;
  }
  private integrate(ctx: SimContext): void {
    const dt = ctx.dt;
    const nonPhysical = this.bodyless(); // no collision / separation of his own while he has no body
    const kinematicY = this.state === 'levitate' || this.state === 'cast' || this.state === 'descend' || (this.state === 'foot' && this.foot?.kind === 'hop');
    if (this.state === 'rush' && this.rushLeft > 0 && !this.rushStopped) this.rushStep(ctx);
    if (!nonPhysical && this.state !== 'rush' && this.state !== 'dead') {
      const free = this.state === 'idle' || this.state === 'return' || this.state === 'chainWindup';
      let wx = free ? this.wish.x : 0;
      let wz = free ? this.wish.z : 0;
      if (this.stepping > 0) {
        const f = forwardFromYaw(this.yaw);
        const sp = this.stepDist / MASTER_AI.cutStepTime;
        wx = f.x * sp;
        wz = f.z * sp;
        this.stepping -= dt;
        this.vel.x = wx;
        this.vel.z = wz;
      }
      // the PLANTED pause: the last plantFor s of a committed tell, feet still (velocity 0)
      const tell = this.state === 'chainWindup' ? M.chain.telegraph : this.state === 'counterWindup' ? M.counter.telegraph : this.state === 'antiAirWindup' ? MASTER_AI.antiAir.telegraph : this.state === 'rushWindup' ? M.rush.telegraph : 0;
      this.planted = tell > 0 && this.stateT >= tell - this.plantFor - 1e-9;
      if (this.planted) {
        wx = 0;
        wz = 0;
      }
      if (this.stepping > 0 || this.planted) {
        // the cut-step's own profile / feet planted
        if (this.planted) {
          this.vel.x = 0;
          this.vel.z = 0;
        }
        this.acc = { x: 0, z: 0 };
      } else {
        // a critically damped follow of the wished velocity: curves in (≈ 0.25 s to run) and out (≈ 0.18 s to stop)
        const stopping = Math.hypot(wx, wz) < Math.hypot(this.vel.x, this.vel.z) - 0.05;
        const w = stopping ? MASTER_AI.decelOmega : MASTER_AI.accelOmega;
        const before = Math.hypot(this.vel.x, this.vel.z);
        this.acc.x += (w * w * (wx - this.vel.x) - 2 * w * this.acc.x) * dt;
        this.acc.z += (w * w * (wz - this.vel.z) - 2 * w * this.acc.z) * dt;
        this.vel.x += this.acc.x * dt;
        this.vel.z += this.acc.z * dt;
        if (Math.hypot(wx, wz) < 0.05 && Math.hypot(this.vel.x, this.vel.z) < 0.05) {
          this.vel.x = 0;
          this.vel.z = 0;
          this.acc = { x: 0, z: 0 };
        }
        // a short weight shift into a stop from a run
        if (stopping && before > 3 && Math.hypot(wx, wz) < 0.1) this.weightShiftUntil = ctx.time + MASTER_AI.weightShift;
      }
      // (tip invariance) during his blade's approach — the chain's wind-up close-in and its cut steps, the counter — he
      // never closes nearer the player than the 1.0× body contact + the reach delta: at 1.0× those approaches end in body
      // contact, so the bigger swordsman stops REACH_DELTA farther and his tip lands where the 1.0× tip lands
      if (REACH_DELTA > 0 && (this.state === 'chainWindup' || this.state === 'chain' || this.state === 'counterWindup')) {
        const tg = this.target(ctx);
        if (tg) {
          const dx = tg.pos.x - this.pos.x;
          const dz = tg.pos.z - this.pos.z;
          const d = Math.hypot(dx, dz) || 1;
          const toward = (this.vel.x * dx + this.vel.z * dz) / d;
          if (toward > 0 && d - toward * dt <= REACH_STOP) {
            const keep = Math.max(0, (d - REACH_STOP) / dt);
            const cut = toward - keep;
            this.vel.x -= (dx / d) * cut;
            this.vel.z -= (dz / d) * cut;
            if (this.stepping > 0 && keep <= 1e-6) this.stepping = 0;
          }
        }
      }
      // he VAULTS a low solid only on the move: wishing to travel and already moving (> 1 m/s) — a steering jump while he
      // holds his ground (wish ≈ 0, e.g. pinned at a brazier's corner with the player beyond it) hopped him in place, over
      // and over, and an airborne master never commits (the abilities v2 tree, decent seed 0, 54–60 s)
      // (on the footwork) a vault that did NOT carry him over — he landed within 0.6 m of his take-off (a 1 m brazier
      // under the hall's beams: his 2.5 m body stalls in the air) — is not tried again for 2 s: the blocked-progress
      // detour walks him round instead of hopping at it over and over
      if (this.vaultFrom && this.grounded) {
        if (distXZ(this.pos, this.vaultFrom) < 0.6) this.vaultBlockUntil = this.clock + 2;
        this.vaultFrom = null;
      }
      if (free && this.steer.jump && this.grounded && this.clock >= this.vaultBlockUntil && Math.hypot(wx, wz) > 1 && Math.hypot(this.vel.x, this.vel.z) > 1) {
        this.vel.y = NINJA.jumpSpeed; // vaults low solids
        this.grounded = false;
        this.vaultFrom = { ...this.pos };
      }
      if (this.state !== 'counterStep' && this.state !== 'dodge' && this.state !== 'foot' && this.state !== 'stepTell') {
        // (stepTell: he stands on the shown point — no yield) B2 (job 3.2): a body pressing into him may move him only within his YIELD budget and only onto safe footing
        // inside his arena, judged from the LAST SAFE pose (this one); otherwise the push is undone — he is the heavier
        // body and the player's own separation resolves the contact (the player slides off him)
        const sepFrom = { ...this.pos };
        applySeparation(ctx, this, { pos: this.pos, vel: this.vel, radius: MR, height: MH }, this.grounded);
        const moved = distXZ(sepFrom, this.pos);
        if (moved > 1e-9) {
          if (this.yieldUsed + moved > MASTER_AI.yieldPerChain + 1e-9 || !this.inArena(this.pos) || !this.footOk(ctx, this.pos)) {
            this.pos.x = sepFrom.x;
            this.pos.y = sepFrom.y;
            this.pos.z = sepFrom.z;
          } else this.yieldUsed += moved;
        }
      }
      if (this.vel.x !== 0 || this.vel.z !== 0) {
        const next = { x: this.pos.x + this.vel.x * dt, y: this.pos.y, z: this.pos.z + this.vel.z * dt };
        if (!this.stepOk(ctx, this.pos, next) || (free && fireField(ctx.physics).burns(ctx, next, 'enemy') && !fireField(ctx.physics).burns(ctx, this.pos, 'enemy'))) {
          this.vel.x = 0;
          this.vel.z = 0;
        }
      }
    }
    if (this.state === 'dead') {
      this.vel.x *= 0.8;
      this.vel.z *= 0.8;
    }
    const locked = this.state === 'rush' || this.state === 'dead' || this.state === 'stagger' || this.state === 'stun' || this.state === 'fall' || (this.state === 'rushWindup' && this.stateT >= 0.4);
    const yawBefore = this.yaw;
    const rate =
      this.spinCut && this.state === 'chainWindup'
        ? MASTER_AI.spinTurnRate
        : this.state.endsWith('Windup') || this.state === 'levitate'
          ? MASTER_AI.windupTurnRate
          : MASTER_AI.turnRate;
    if (!locked) {
      const d = angleDiff(this.yaw, this.wantYaw);
      this.yaw = wrapAngle(this.yaw + clamp(d, -rate * dt, rate * dt));
    }
    // where he LOOKS leads where his feet point (head / shoulders turn faster, within lookMaxOff of the body)
    const lr = rate * MASTER_AI.lookRateMul * dt;
    this.lookYaw = wrapAngle(this.lookYaw + clamp(angleDiff(this.lookYaw, locked ? this.yaw : this.wantYaw), -lr, lr));
    const off = angleDiff(this.yaw, this.lookYaw);
    if (Math.abs(off) > MASTER_AI.lookMaxOff) this.lookYaw = wrapAngle(this.yaw + Math.sign(off) * MASTER_AI.lookMaxOff);
    // pivoting in place: actor-relative turn direction (+1 = toward his own right)
    const yawRate = angleDiff(yawBefore, this.yaw) / dt;
    this.turnDir = Math.hypot(this.vel.x, this.vel.z) < 0.4 && Math.abs(yawRate) > 1.0 ? (yawRate > 0 ? -1 : 1) : 0;
    if (nonPhysical || kinematicY) {
      if (kinematicY) {
        // levitating: no gravity; a body pushing him still moves him horizontally (separation), never up through a ceiling
        this.vel.y = 0;
        this.grounded = false;
      }
      return;
    }
    this.vel.y = applyGravity(this.vel.y, dt);
    if (this.state !== 'rush' && !nonPhysical) this.clipAtBody(ctx);
    if (this.offTopT > 0) {
      // sliding off a trunk / ward top: the shared exit velocity wins over his own steering until he lands on a footing
      this.offTopT -= dt;
      this.vel.x = this.offTop.x;
      this.vel.z = this.offTop.z;
    }
    const body: Body = { pos: this.pos, vel: this.state === 'rush' ? { x: 0, y: this.vel.y, z: 0 } : this.vel, radius: MR, height: MH };
    const before = { ...this.pos };
    const snap = snapStep(this.pos, this.vel, this.grounded);
    const wasOk = this.grounded && this.footOk(ctx, before) && !bodyInHazardAt(ctx, before, MR, MH);
    if (this.state === 'stepTell' && this.portal) {
      // (review of d89f8f5) he stands ON the shown point through the tell: no horizontal motion of his own
      this.vel.x = 0;
      this.vel.z = 0;
    }
    const c = ctx.physics.moveAndCollide(body, dt, { wasGrounded: this.grounded, stepHeight: STEP, snapDown: MOVE.snapDown });
    if (this.state === 'stepTell' && this.portal) {
      this.pos.x = this.portal.x;
      this.pos.z = this.portal.z;
    }
    // a tree trunk's or a boss ward's top is never a standing place: off it at once (shared rule)
    if ((c.capStop || (c.grounded && isUnstandableTop(c.groundSolid))) && offTrunkTop(c, body, ctx, { yaw: this.yaw, home: this.post })) {
      this.offTop = { x: this.vel.x, z: this.vel.z };
      this.offTopT = 0.5;
    } else if (c.grounded) this.offTopT = 0;
    this.grounded = c.grounded;
    // footwork (walks, step-ups, side-steps, curved approaches, feint half-steps): the collision-RESOLVED pose — judged at
    // its RESOLVED height — never enters a hazard or fire it was not already in; a rejected grounded step puts the whole
    // pose back (x, y, z, vertical velocity, grounded) — shared rule with the heavy (boss/shared/stepguard.ts)
    if (wasOk && (before.x !== this.pos.x || before.y !== this.pos.y || before.z !== this.pos.z) && (bodyInHazardAt(ctx, this.pos, MR, MH) || !this.footOk(ctx, this.pos))) {
      this.grounded = restoreStep(this.pos, this.vel, snap);
    }
    this.steer.observeWalls(c.walls);
  }

  // ---------------------------------------------------------------- view
  private progress(): number {
    const t = this.stateT;
    switch (this.state) {
      case 'chainWindup':
        return clamp(t / M.chain.telegraph, 0, 1);
      case 'chain': {
        const seg = this.cutIndex < 2 ? M.chain.gaps[this.cutIndex] : 0.12;
        return clamp((t - this.cutAt) / seg, 0, 1);
      }
      case 'counterStep':
      case 'dodge':
        return clamp(t / M.counter.sidestep, 0, 1);
      case 'counterWindup':
        return clamp(t / M.counter.telegraph, 0, 1);
      case 'rushWindup':
        return clamp(t / M.rush.telegraph, 0, 1);
      case 'rush':
        // the finisher: k / ticks from the stop (contact at contactTick / ticks); the run: its own time
        if (this.rushCutT >= 0) return clamp(this.rushCutT / (MASTER_AI.rushCut.ticks * FIXED_DT), 0, 1);
        return clamp(1 - this.rushLeft / M.rush.time, 0, 1);
      case 'levitate':
        return clamp(t / M.fire.charge, 0, 1);
      case 'cast':
        return clamp((M.fire.bolts - this.boltsLeft) / M.fire.bolts, 0, 1);
      case 'descend':
        return clamp(t / MASTER_AI.descendTime, 0, 1);
      case 'stun':
        return clamp(t / M.fire.breakStun, 0, 1);
      case 'stepVanish':
        return clamp(t / MASTER_AI.stepVanish, 0, 1);
      case 'stepTell':
        return clamp(t / M.step.tell, 0, 1);
      case 'antiAirWindup':
        return clamp(t / MASTER_AI.antiAir.telegraph, 0, 1);
      case 'recover':
        return clamp(t / Math.max(this.recoverFor, 1e-6), 0, 1);
      case 'stagger':
        return clamp(t / Math.max(this.staggerFor, 1e-6), 0, 1); // (the stages) the stagger actually running: 1.8 s, or 2.5 s (the kneel / a stage-2 break)
      case 'roar':
        return clamp(t / MASTER_AI.roarTime, 0, 1);
      case 'dead':
        return clamp(this.deadTime / 1.2, 0, 1);
      default:
        return 0;
    }
  }
  private currentAnim(): AnimState {
    switch (this.state) {
      case 'dead':
        return 'dead';
      case 'chainWindup':
      case 'counterWindup':
      case 'rushWindup':
      case 'antiAirWindup':
        return 'windup';
      case 'chain':
        return 'attack';
      case 'counterStep':
      case 'dodge':
        return 'dodge';
      case 'foot':
        return this.foot?.kind === 'dashTell' || this.foot?.kind === 'engage' ? 'idle' : this.foot?.kind === 'dashIn' ? 'run' : 'dodge';
      case 'footRecover':
        return 'idle';
      case 'rush':
        // the finisher publishes the existing cut animation (Characters' choice): 'sweep'
        return this.rushCutT >= 0 ? 'sweep' : 'rush';
      case 'levitate':
      case 'descend':
        return 'levitate';
      case 'cast':
        return 'cast';
      case 'fall':
        return 'fall';
      case 'stun':
      case 'stagger':
        return 'stagger';
      case 'stepVanish':
      case 'stepTell':
        return 'shadowStep';
      case 'recover':
        return this.stateT < 0.12 && this.attack !== 'rush' && this.attack !== 'fire' ? 'attack' : 'recover';
      case 'roar':
        return 'alerted';
      default:
        if (!this.grounded) return 'fall';
        return Math.hypot(this.vel.x, this.vel.z) > 5 ? 'run' : Math.hypot(this.vel.x, this.vel.z) > 0.3 ? 'walk' : 'idle';
    }
  }
  private updateAnim(dt: number): void {
    const a = this.currentAnim();
    if (a !== this.anim) {
      this.anim = a;
      this.animTime = 0;
    } else this.animTime += dt;
  }

  // ---------------------------------------------------------------- ink beads (B4u)
  private resetBeads(): void {
    this.beadsHeld = MASTER_BEADS.thresholds ? 0 : MASTER_BEADS.count;
    this.beadsTaken = 0;
    this.beadOpening = -1;
    this.lastBeadAt = -Infinity;
    this.bankedAt = -Infinity;
    this.attackKind = '';
    this.attackHitPlayer = false;
  }
  private syncBeads(): void {
    if (!MASTER_BEADS.thresholds) return;
    // (the stages) one bead per stage, at half of that stage's pool (stage 1's is held through the break)
    const frac = this.health.max > 0 ? this.health.hp / this.health.max : 1;
    const held = (this.stage === 2 ? 1 : 0) + (frac < 0.5 - 1e-9 ? 1 : 0);
    this.beadsHeld = Math.max(this.beadsHeld, held);
  }
  /** Ink beads still to bleed this fight (the view publishes it). */
  inkBeads(): number {
    this.syncBeads();
    return Math.max(0, this.beadsHeld - this.beadsTaken);
  }
  /** Is a bead on offer now — the access rule (a break the player caused; MASTER_BEADS.earned: his recovery / exposed
   *  window after an attack that cost the player no health), one per opening, MASTER_BEADS.minGap s apart. */
  private beadOffered(): boolean {
    if (!this.alive() || this.inkBeads() <= 0 || this.clock - this.lastBeadAt < MASTER_BEADS.minGap - 1e-9) return false;
    if (MASTER_BEADS.bank > 0) return this.clock - this.bankedAt <= MASTER_BEADS.bank;
    if (this.openingId === this.beadOpening) return false;
    if (this.state === 'stun' || this.state === 'stagger') return true;
    return MASTER_BEADS.earned && (this.state === 'recover' || this.exposedT > 0) && this.attackKind !== '' && !this.attackHitPlayer;
  }
  /** The player's sword hit landed on him: take one bead? True when one is on offer (`beadOffered`); combat heals the
   *  player when it returns true, and asks only while the player is hurt. */
  takeInkBead(): boolean {
    if (!this.beadOffered()) return false;
    this.beadsTaken++;
    this.beadOpening = this.openingId;
    this.lastBeadAt = this.clock;
    this.bankedAt = -Infinity;
    return true;
  }

  view(): CharacterView {
    const tele: CharacterView['telegraph'] | undefined =
      this.state === 'chainWindup' || this.state === 'counterWindup' || this.state === 'antiAirWindup' || (this.state === 'chain' && this.cutIndex < 2)
        ? 'slash'
        : this.state === 'rushWindup'
          ? 'rush'
          : this.state === 'levitate'
            ? 'fire'
            : this.state === 'stepTell'
              ? 'leap'
              : undefined;
    return {
      id: this.id,
      kind: 'shogun',
      boss: 'shogun',
      pos: { ...this.pos },
      vel: this.pubVel ? { ...this.pubVel } : { ...this.vel },
      yaw: this.yaw,
      anim: this.anim,
      animTime: this.animTime,
      animProgress: this.progress(),
      comboIndex: this.state === 'chain' ? this.cutIndex : 0,
      charge: 0,
      grounded: this.grounded,
      wallNormal: null,
      climbDir: null,
      footwork: this.state === 'foot' && this.foot ? this.foot.kind : undefined,
      footworkT: this.state === 'foot' && this.foot ? clamp(this.stateT / Math.max(this.foot.dur, 1e-6), 0, 1) : undefined,
      height: MH,
      radius: MR, // (#240) his scaled body radius — differs from BODY_SIZE.shogun (the legacy Shogun's)
      inkBeads: this.inkBeads(), // (B4u) beads still to bleed this fight
      hp: this.health.hp,
      maxHp: this.health.max,
      invulnerable: this.untouchable(),
      hitFlash: this.health.flash01,
      awareness: this.awareness(),
      hidden: false,
      aim: null,
      targetId: this.engaged && this.alive() && !this.lost ? 1 : null,
      ...(this.presence < 1 ? { presence: this.presence } : {}),
      ...(tele ? { telegraph: tele, telegraphCommitted: true } : {}),
      exposed: this.exposed(),
      ...(this.stage === 2 ? { armourCracked: true } : {}), // (the stages; contract `armourCracked`, #264)
      ...(this.raging && this.alive() ? { enragedT: MASTER_AI.stage2.rageShown } : {}), // (the rage shown: a standing state)
      // (the string's 3-pip cut) true on every tick of his tell when an echo of this vanish SWUNG — final from the tell's
      // first tick (every echo cut precedes it); a plain step and a string whose echoes all dissolved stay false
      ...(this.state === 'stepTell' && this.stringCut ? { heavyCut: true } : {}), // (contract #320 `CharacterView.heavyCut`)
      ...(this.castView() ?? {}), // (P2; contract #258 `castPattern` / `castPhase` / `castT`)
      // (P2; #284) where the fan / line WILL go: the aim the code uses and its reach per bolt
      ...(this.castAimYaw !== null && this.castView() && this.castPattern !== 'bolts' ? { castAim: this.castAimYaw, castReach: [...this.castReachM] } : {}),
      ...(this.exposed() && this.exposedT > 0 ? { exposedLeft: this.exposedT } : {}), // the shadow step's exposed window (M.step.exposed)
      ...this.motionHints(),
    };
  }
  /** The view hints: lookYaw (world radians), turnDir (actor-relative: −1 left / +1 right), feint, stance. */
  private motionHints(): Pick<CharacterView, 'lookYaw' | 'turnDir' | 'feint' | 'stance'> {
    const h: Pick<CharacterView, 'lookYaw' | 'turnDir' | 'feint' | 'stance'> = {};
    if (!this.alive()) return h;
    if (Math.abs(angleDiff(this.yaw, this.lookYaw)) > 0.02) h.lookYaw = this.lookYaw;
    // (footwork fix 3) the pivot hint only while the speed he PUBLISHES (a glide's resolved velocity, else his own) is
    // ≤ 0.4 m/s: Characters pivots his feet on it
    const pv = this.pubVel ?? this.vel;
    if (this.turnDir !== 0 && Math.hypot(pv.x, pv.z) <= 0.4) h.turnDir = this.turnDir;
    if (this.state === 'idle' && this.lastCtx && this.lastCtx.time < this.feintUntil) h.feint = true; // the ACTIVE motion only
    const plantedNow = this.planted || (this.lastCtx !== null && this.lastCtx.time < this.weightShiftUntil);
    if (plantedNow) h.stance = 'planted';
    else if (this.engaged && this.state === 'idle') h.stance = 'guard';
    return h;
  }

  corpseExpired(): boolean {
    return false;
  }

  // ---------------------------------------------------------------- test / POC hooks
  /** Start `kind` at the player now (returns whether it started). */
  debugStartAttack(kind: MasterAttack, ctx: SimContext): boolean {
    const p = this.seenPlayer(ctx);
    if (!p || !this.alive()) return false;
    if (this.startsLocked()) return false; // (review of 3b76db4) refused in the post-roar second: never a false 'started'
    this.lastKnown = { ...p.pos };
    this.engage(ctx);
    this.cancelAttack(ctx);
    this.setState('idle');
    this.cooldown = 0;
    switch (kind) {
      case 'chain':
        this.startChain(ctx);
        return true;
      case 'rush':
        this.startRush(ctx, p.pos);
        return true;
      case 'fire':
        this.startFire(ctx);
        return this.state === 'levitate';
      case 'step':
        return this.startStep(ctx, p.pos);
      case 'antiAir':
        this.startAntiAir(ctx);
        return true;
      case 'counter':
        this.startCounter(ctx);
        return true;
    }
  }
  /** Force a phase (HP set to its threshold; the roar plays). */
  debugSetPhase(ctx: SimContext, phase: 2 | 3): void {
    this.engage(ctx);
    if (phase === 3) {
      if (this.stage === 1) this.armourBreak(ctx); // (the stages) phase 3 is stage 2: through the break beat
      return;
    }
    this.health.hp = Math.min(this.health.hp, MASTER_AI.stages.fireAt * this.health.max);
    this.updatePhase(ctx);
  }
}

function emitBossPhase(ctx: SimContext, e: GameEvents['bossPhase']): void {
  ctx.events.emit('bossPhase', e);
}

export const makeShogunMaster = (spawn: EnemySpawn, level: Level, deps: EnemyDeps): ShogunMaster => new ShogunMaster(spawn, level, deps);
export const isShogunMaster = (a: Actor): a is ShogunMaster => a instanceof ShogunMaster;
