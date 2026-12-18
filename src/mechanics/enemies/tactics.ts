// Squad tactics (v2.1, fight length): every behaviour is behind a switch so variants can be measured
// (measure.test.ts). Values derive from the shared tuning where the brief says so (COMBAT reach, NINJA timings).
import { BODY_SIZE } from '../../core/contract';
import { COMBAT, MOVE, NINJA } from '../shared/tuning';

const R = BODY_SIZE.ninja.radius;

/** Mutable on purpose (measurement variants flip the switches); game code never writes it. */
export const TACTICS = {
  /** 1. EXPOSURE: ringers wait outside the player's reach, angularly separated (one swipe wedge never catches two). */
  exposure: true,
  exposureMargin: 0.5, // m beyond COMBAT.softRange (+ body radius)
  ringMinSepDeg: 60, // min angle between squad members around the player; extra ringers go to an outer ring
  outerRingStep: 2, // m
  /** Candidate bearings for a ring repair, every this many degrees (S32 / S34). */
  ringBearingStepDeg: 5, // a repair moves a slot ≈ 0.4 m at the ring radius, not a jump
  /** A repair looks this far round from the slot's bearing (inner, then outer ring) before crossing the circle. */
  ringRepairArcDeg: 45,
  /** Two ring destinations (or a destination and an attacker) are never closer than this (S32). */
  slotMinDist: 0.7,
  /** 2. PINCER: the second melee token attacks from the opposite side, timed to the player's commitment. */
  pincer: true,
  pincerMinDeg: 120, // min angle (around the player) between the two melee attackers before the second may strike
  pincerHoldMargin: 0.2, // m: the pincer attacker waits this far beyond the first swipe's reach
  pincerMaxWait: 0.6, // s in position without seeing a commitment cue before it attacks anyway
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
  backstepDistSupported: 1.75, // ruling after the v2.1 review: focused continuation 21 → 54 %, swipe 3 still catches
  backstepSupportRadius: 8,
  /** A squad-mate within this height counts as support (not one on another floor). */
  backstepSupportDy: 2.5,
  /**
   * DEFENSIVE MOVES NEVER LEAVE THE CURRENT SURFACE (S27 / S35): back-step, throw-band retreat and ring moves never
   * lose more than this height relative to their take-off support (steer.ts `surfaceTravel`).
   */
  defensiveMaxDrop: MOVE.stepHeight + 0.15,
  backstepCooldown: 2,
  /** 4. TURTLING: no damage dealt and the player stays inside a small circle → throw cooldowns run twice as fast. */
  turtle: true,
  turtleRadius: 3,
  turtleTime: 3,
  turtleGap: 1, // s without seeing the player invalidates the anchor (restarts on reacquisition)
};

/** The player's reach with a sword from rest: the first swipe's step + wedge (COMBAT.softRange) plus a ninja's radius. */
export const playerReach = (): number => COMBAT.softRange + R;
/** Reach of a standing swipe (no step): the first swipe's wedge radius plus a ninja's radius. */
export const swipeReach = (): number => COMBAT.swipes[0].radius + R;
/** Ring radius: outside the player's reach (+ margin) with EXPOSURE, else NINJA.ringRadius. */
export const ringRadius = (): number => (TACTICS.exposure ? Math.max(NINJA.ringRadius, playerReach() + TACTICS.exposureMargin) : NINJA.ringRadius);
/** Farthest player distance (feet, x/z) from which a slash still connects: meleeRange + the lunge's travel. */
export const slashReach = (): number => NINJA.meleeRange + NINJA.slashLunge * NINJA.slashLungeTime;
