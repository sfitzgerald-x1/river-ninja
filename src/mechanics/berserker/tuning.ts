// THE BERSERKER's numbers (ninja class 'berserker'). The lead accepted them on 2026-12-22, except
// `hp` and `chop.damage`, which the duel's measured rows decide (80 or 110; 1 or 2 hearts). Units: metres, seconds, m/s, hearts for damage to the player.
// He teaches the Bandit King: the same three close questions (rush, leaping chop, cleaver combo) with the same tell kinds,
// each a little smaller, and every one ends in an opening. Compare BANDIT_KING in shared/tuning.ts.

export const BERSERKER = {
  radius: 0.42,
  height: 1.9,
  bodyWeight: 2, // a bandit or the player gives way to him more than he does to them
  hp: 110, // bandit 50, blade 40, King 380
  /** Never assassinated (shared isMajorEnemy); an unaware one takes the shared AMBUSH instead. The lead decides. */
  major: true,
  walkSpeed: 3.2,
  chaseSpeed: 7.8, // blade 7.5, the player's run 8.5: he can be outrun
  ringSpeed: 4.2, // m/s while he waits his turn
  turnRate: 10,
  visionRange: 18,
  hearingMul: 0.9,
  rush: { telegraph: 0.65, speed: 15, maxDistance: 10, contactMargin: 0.1, damage: 1, recover: 1.1, wallStun: 1.5, minRange: 4.5, maxRange: 11, turnRate: 0.8, knockback: 11 },
  chop: { telegraph: 0.75, flight: 0.55, radius: 2.2, damage: 2, recover: 1.2, minRange: 3.2, maxRange: 8, apex: 1.9, band: 0.9, knockback: 9 },
  combo: { telegraph: 0.5, active: 0.1, gap: 0.42, swings: 2, range: 1.7, arcDeg: 140, damage: 1, recover: 0.9, start: 2.8, stepIn: 1.1, stepSpeed: 5.5, stand: 1.35, knockback: 7 },
  /** Damage taken in a wall stun (the King's stunDamageMul). */
  stunDamageMul: 1.5,
  /** A HEAVY hit stops a tell only within this first fraction of it; a light hit never does. */
  commitFrac: 0.6,
  flinchTime: 0.2,
  flinchImmunity: 0.9,
  staggerTime: 0.6,
  pushFlinch: 8, // m/s of knockback that always moves him between attacks
  /** The finisher executes him only while staggered, stunned or down, at or below this fraction of his health. */
  finishHpFrac: 0.5,
  decideMin: 0.3,
  decideMax: 0.6,
  /** Leaves a block, or reaches a target above him: the highest he leaps, and the deepest he leaps down. */
  leapMaxRise: 2.5,
  leapMaxDrop: 6,
  /** THE PAIR: one attack at a time. */
  pair: {
    within: 30, // m: berserkers this close to each other take turns, whatever their groups
    gap: 0.4, // s after the other's last strike ends before this one may open a tell
    ringMin: 5,
    ringMax: 6.5,
    behindDeg: 60, // the waiting one keeps out of this half-angle straight behind the player, seen from the attacker
  },
  sitStandUp: 0.8,
  /** m round a resume shrine's point: he starts no attack at a player standing there. */
  shrine: 3,
  /** A player he cannot reach (too high, no way, a shrine): after `after` s he goes where that player cannot see him; the
   *  next time within `memory` s, after `again` s. With no cover near he backs off to `backOff` m. */
  cover: { after: 3, again: 0.5, memory: 15, reach: 14, backOff: 18, stay: 4 },
} as const;

/** Behaviour values that are not balance. */
export const BERSERKER_AI = {
  alertFlourish: 0.4,
  suspiciousPause: 0.6,
  lookSweep: 1.1,
  lookSweepDeg: 60,
  visionRangeAlert: 26,
  visionHalfAngleDeg: 50,
  sitHalfAngleDeg: 40,
  sitVisionMul: 0.6,
  sitHearingMul: 0.7,
  sitStandAfter: 1.0,
  visionUpDeg: 30,
  alertUpDeg: 50,
  eyeHeight: 1.7,
  seatedHeight: 1.25,
  hitRevealRange: 4,
  respawnJump: 6,
  bodySightRange: 12,
  bodyFoundRange: 2,
  patrolPause: 1.5,
  /** m a chosen step may go down: more than the steerer can jump up (1.82 m), so he can always walk off what he jumped on. */
  maxDrop: 1.9,
  pushDrop: 1.5, // m: a knockback never carries him off a deeper drop
  rushDrop: 0.8, // m: a deeper drop ahead ends the rush at the lip
  rushWall: 1.2, // m: a face at least this tall stuns him; a lower one just ends the run
  wade: 0.9, // m: deeper water is no footing
  pushFriction: 20,
  aimDeg: 30, // he opens a tell only when facing within this of his target
  sameLevel: 1.0, // m of height within which the combo and the rush are any use
  comboTurn: 3,
  chopTurn: 5,
  stuckAfter: 0.8, // s without getting nearer before he plans a route or leaps down
  progress: 0.4, // m that counts as getting nearer
  routeFor: 3, // s he follows a planned route once he needed one
  hopFlight: 0.5,
  hopApex: 0.8,
  hopRecover: 0.15,
  footstep: 0.28,
  chopLit: 0.15,
} as const;
