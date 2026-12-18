// Squad tactics (v2.1, fight length): every behaviour is behind a switch so variants can be measured
// (measure.test.ts). Values derive from the shared tuning where the brief says so (COMBAT reach, NINJA timings).
import { BODY_SIZE } from '../../core/contract';
import { COMBAT, NINJA } from '../shared/tuning';

const R = BODY_SIZE.ninja.radius;

/** Mutable on purpose (measurement variants flip the switches); game code never writes it. */
export const TACTICS = {
  /** 1. EXPOSURE: ringers wait outside the player's reach, angularly separated (one swipe wedge never catches two). */
  exposure: true,
  exposureMargin: 0.5, // m beyond COMBAT.softRange (+ body radius)
  ringMinSepDeg: 60, // min angle between squad members around the player; extra ringers go to an outer ring
  outerRingStep: 2, // m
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
  backstepDist: 3,
  backstepCooldown: 2, // s (measured: 4 s → median clear 6.3 s, 2 s → 7.9 s vs the good-play bot)
  /** 4. TURTLING: no damage dealt and the player stays inside a small circle → throw cooldowns run twice as fast. */
  turtle: true,
  turtleRadius: 3,
  turtleTime: 3,
};

/** The player's reach with a sword from rest: the first swipe's step + wedge (COMBAT.softRange) plus a ninja's radius. */
export const playerReach = (): number => COMBAT.softRange + R;
/** Reach of a standing swipe (no step): the first swipe's wedge radius plus a ninja's radius. */
export const swipeReach = (): number => COMBAT.swipes[0].radius + R;
/** Ring radius: outside the player's reach (+ margin) with EXPOSURE, else NINJA.ringRadius. */
export const ringRadius = (): number => (TACTICS.exposure ? Math.max(NINJA.ringRadius, playerReach() + TACTICS.exposureMargin) : NINJA.ringRadius);
/** Farthest player distance (feet, x/z) from which a slash still connects: meleeRange + the lunge's travel. */
export const slashReach = (): number => NINJA.meleeRange + NINJA.slashLunge * NINJA.slashLungeTime;
