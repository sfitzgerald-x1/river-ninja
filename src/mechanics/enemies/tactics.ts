// Squad tactics (v2.1, fight length): every behaviour is behind a switch so variants can be measured
// (measure.test.ts). Values derive from the shared tuning where the brief says so (COMBAT reach, NINJA timings).
import { BODY_SIZE } from '../../core/contract';
import { COMBAT, MOVE, NINJA, STAR } from '../shared/tuning';

const R = BODY_SIZE.ninja.radius;

/** Mutable on purpose (measurement variants flip the switches); game code never writes it. */
export const TACTICS = {
  /**
   * SPRINT ATTACK reaction ('sprintSlash'): the hit's horizontal knockback becomes a PUSH of |knockback| × pushPerSpeed
   * metres (9 m/s → 1.8 m) over pushTime, decelerating to rest; it collides with solids and stops at an edge into a
   * hazard or a drop deeper than pushMaxDrop (no free ring-outs). A light hit otherwise (flinch / committed rules).
   */
  pushPerSpeed: 0.2,
  pushTime: 0.3,
  pushMaxDrop: 1.5,
  /** 1. EXPOSURE: ringers wait outside the player's reach, angularly separated (one swipe wedge never catches two). */
  exposure: true,
  exposureMargin: 0.5, // m beyond COMBAT.softRange (+ body radius)
  ringMinSepDeg: 60, // min angle between squad members around the player; extra ringers go to an outer ring
  outerRingStep: 2, // m
  /** Candidate bearings for a ring repair, every this many degrees (S32 / S34). */
  ringBearingStepDeg: 5, // a repair moves a slot ≈ 0.4 m at the ring radius, not a jump
  /** A repair looks this far round from the slot's bearing (inner, then outer ring) before crossing the circle. */
  ringRepairArcDeg: 45,
  /** S36: a member whose full repair search found no legal slot holds its footing this long before searching again. */
  ringFailCache: 0.25,
  /** S36: at most this many full repair searches per assignment pass (the others hold until a later pass). */
  ringRepairBudget: 2,
  ringCheckBudget: 3000, // candidate CHECKS per squad per step (≈ one full search); members past it hold this step
  /** Two ring destinations (or a destination and an attacker) are never closer than this (S32). */
  slotMinDist: 0.7,
  /** 2. PINCER: the second melee token attacks from the opposite side, timed to the player's commitment. */
  pincer: true,
  pincerMinDeg: 120, // min angle (around the player) between the two melee attackers before the second may strike
  pincerHoldMargin: 0.2, // m: the pincer attacker waits this far beyond the first swipe's reach
  pincerMaxWait: 0.6, // s in position without seeing a commitment cue before it attacks anyway
  /** S37: with no flank point on the attacker's surface it holds this long, then gives the secondary token back. */
  pincerNoSpotWait: 1.5,
  /** The lead attacker starts its telegraph from the edge of its slash reach (lunge in) instead of NINJA.meleeRange. */
  longWindup: true,
  /** Fairness: no two slashes from different squad members land within this many seconds. */
  slashSpacing: 0.25,
  /** 3. BACK-STEP: a combo target that survives a light melee hit hops back instead of standing in swipes 2 and 3. */
  backstep: true,
  backstepTime: 0.3,
  /** Hop length with no living squad-mate within backstepSupportRadius: short, so the full combo still lands. */
  backstepDistIsolated: 1.25,
  /** With a squad-mate near: the ninja hops out of swipe 2, the finisher's step still catches it. */
  backstepDistSupported: 1.75, // ruling after the v2.1 review (exactly 1.75 m: focused continuation 46.3 %; swipe 3 still catches)
  backstepSupportRadius: 8,
  /** A squad-mate within this height counts as support (not one on another floor). */
  backstepSupportDy: 2.5,
  /**
   * DEFENSIVE MOVES NEVER LEAVE THE CURRENT SURFACE (S27 / S35): back-step, throw-band retreat and ring moves never
   * lose more than this height relative to their take-off support (steer.ts `surfaceTravel`).
   */
  defensiveMaxDrop: MOVE.stepHeight + 0.15,
  backstepCooldown: 2,
  /**
   * 5. COMMITTED STRIKES (plan §10.3): past `commitFrac` of NINJA.slashTelegraph a slash wind-up is committed — LIGHT
   * hits deal damage but no longer interrupt it (no flinch, no back-step) and the strike comes out; heavy hits (timed
   * finisher, charge spin, riposte) and assassinations still interrupt. Renderers: anim 'windup' with telegraph 'slash'
   * and animProgress ≥ commitFrac is the committed (unstoppable) part.
   */
  committed: true,
  commitFrac: 0.25, // measured (plan §10.3 bots): 0.25 vs 0.5 — win rates unchanged for good / decent (pips lost 1 vs 0 and 2 vs 1), mashers lose more
  /**
   * 6. PUNISH RECOVERY: a melee-token holder within its slash reach that SEES the player in a swipe's / air swipe's
   * recovery (animTime past that step's startup + active) or a charge spin's recovery starts its wind-up at once
   * (subject to slashSpacing and the telegraph rule).
   */
  punishRecovery: true,
  /** 7. ATTACK ROTATION: seconds before a ninja that just attacked may take a melee token again (NINJA.meleeRearm). */
  meleeRearm: 0.5, // measured: 0.5 (vs NINJA.meleeRearm 0.8) with committed + punish — proposed for NINJA
  /** S39: a cornered thrower never starts or releases a throw closer than this (it gives the token back instead). */
  cornerThrowMin: 2,
  /** 4. TURTLING: no damage dealt and the player stays inside a small circle → throw cooldowns run twice as fast. */
  turtle: true,
  turtleRadius: 3,
  turtleTime: 3,
  turtleGap: 1, // s without seeing the player invalidates the anchor (restarts on reacquisition)
  /**
   * 8. STRUCK BY A STAR (docs/mechanics/star-guard.md; the rule's own numbers are STAR's): he rolls out of the throw's line, or parries where he
   * stands. Read only after a shuriken of the player's has struck him.
   */
  starRollTime: 0.42, // s (STAR.evade at most)
  starParryTime: 0.35, // s
  starRollAcross: STAR.step + 0.1, // m across the throw's line that a roll aims at
  starRollMax: 2.6, // m: the longest slanting roll
  starRollMin: 0.6, // m: a shorter way, even behind cover, is no roll
  /** What he may do once a volley's evasions are over (STAR.evade s in all, then stars only spark off him). 'waits': he closes in, and begins an attack only
   *  starHold s after the last star. 'through': he strikes at once; one more star lands in that attack without breaking it off, the rest spark. 'waits' is
   *  the Lead's word for the user's first try (a4d07c42); which of the two stays is the user's. */
  starChain: 'waits' as 'waits' | 'through',
  starHold: 0.4, // s
  starGoesOn: 0.2, // s: a roll with this much left answers the next star too
  starBearingDeg: 15, // between the directions tried
  starSample: 0.15, // m between the places judged for box, edge and water
  starWade: 0.9, // m of water he may stand in
  starOffLine: 0.15, // m pushed off the line that was judged: the rest of the way is dropped
};

/** The player's reach with a sword from rest: the first swipe's step + wedge (COMBAT.softRange) plus a ninja's radius. */
export const playerReach = (): number => COMBAT.softRange + R;
/** Reach of a standing swipe (no step): the first swipe's wedge radius plus a ninja's radius. */
export const swipeReach = (): number => COMBAT.swipes[0].radius + R;
/** Ring radius: outside the player's reach (+ margin) with EXPOSURE, else NINJA.ringRadius. */
export const ringRadius = (): number => (TACTICS.exposure ? Math.max(NINJA.ringRadius, playerReach() + TACTICS.exposureMargin) : NINJA.ringRadius);
/** Farthest player distance (feet, x/z) from which a slash still connects: meleeRange + the lunge's travel. */
export const slashReach = (): number => NINJA.meleeRange + NINJA.slashLunge * NINJA.slashLungeTime;
