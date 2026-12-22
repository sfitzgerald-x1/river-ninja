// THE RONIN's numbers (ninja class 'wanderer'; not the Hollow Ronin, src/mechanics/ronin), ruled by the mechanics lead. Units: metres, seconds, m/s, hearts for damage to the player.
// A lone duelist: a draw slash from a distance, a guard that stops light blows from the front, a shuriken for a runner.

export const WANDERER = {
  radius: 0.4,
  height: 1.85,
  walkSpeed: 2.4,
  chaseSpeed: 7.5, // the blade's; the player runs 8.5
  guardSpeed: 2.8, // closing in or holding with the guard up
  visionRange: 18,
  hearingMul: 1,
  /** DRAW SLASH. He turns with the player until `lockAt`, then his line is fixed. He passes on the player's side: the blade
   *  is on his right, so his body runs `bodyOffset` m left of the line through the player. */
  draw: {
    tell: 0.75,
    lockAt: 0.5,
    speed: 26,
    minRange: 5,
    maxRange: 10,
    past: 3, // m he slides beyond where the player stood
    minPast: 1, // m of clear ground beyond the player without which he does not start
    bodyOffset: 0.45,
    halfWidth: 0.85, // of the steel, about the line through the player (the player's own body adds to it)
    lead: 0.65, // m the blade reaches ahead of his centre
    knockback: 6,
    recover: 1.2, // his back is turned and the guard is down
  },
  // range: the blade tip as Characters measured it (1.522 m ahead at 0.28 of the swing); in the lunge it reaches 1.49 m to
  // his right, past the hurt lane's 1.30 m, so nothing is hurt beyond the steel
  cut: { tell: 0.5, active: 0.1, recover: 0.7, start: 2.4, stand: 1.4, stepIn: 0.8, stepSpeed: 4, range: 1.52, arcDeg: 120, damage: 1, knockback: 7 },
  /** After a cut he steps back to win the distance for a draw. */
  backstep: { dist: 3.5, time: 0.4, cooldown: 4, minDist: 1.5 },
  /** THE GUARD: up only between attacks while he is fighting; a light swing or a shuriken from the front is stopped. */
  guard: {
    arcDeg: 60, // half-angle about his facing
    jolt: 0.2, // s of the block pose
    answerCount: 2, // blocks …
    answerWithin: 1.2, // … inside this many s make him answer with the cut (which drops the guard)
    breakTime: 1.2, // s staggered by a guard breaker
    breakImmunity: 2, // s after a stagger in which another breaker lands in full but does not stagger him again
    turnRate: 4, // rad/s near the player: slow enough to get round
  },
  turnRate: 10,
  /** SHURIKEN: at a player who is leaving (at most `perEscape`), or one who stands where he cannot get to. */
  flee: {
    speedFrac: 0.8, // of the run speed allowed where the player is, away from him …
    denseRun: 4.7, // m/s: a run in dense growth
    after: 0.6, // … for this long
    minRange: 9,
    maxRange: 20,
    perEscape: 2,
    endWithin: 7, // m: this close again, the escape is over
    perchAfter: 2, // s the player has stood out of reach
    clearOf: 5, // m: never while another fighting enemy is this close to the player
    shrineClear: 15, // m: never at a player this close to a resume shrine
    tell: 0.5,
    release: 0.15,
    speedOf: 22,
    damage: 1,
    cooldown: 3,
  },
  commitFrac: 0.6, // a heavy blow stops the cut's tell only in its first part (the draw's: until the line is fixed)
  flinchTime: 0.2,
  flinchImmunity: 0.9,
  finishHpFrac: 0.5, // finishable while staggered or down at or below this health
  decideMin: 0.5,
  decideMax: 0.9,
  /** TWO RONIN: one attack at a time. */
  pair: { within: 30, gap: 0.4, ringMin: 5, ringMax: 6.5, behindDeg: 60 },
} as const;

/** Behaviour values that are not balance. */
export const WANDERER_AI = {
  alertFlourish: 0.4,
  suspiciousPause: 0.6,
  lookSweep: 1.1,
  lookSweepDeg: 60,
  visionRangeAlert: 26,
  visionHalfAngleDeg: 50,
  visionUpDeg: 30,
  alertUpDeg: 60,
  eyeHeight: 1.65,
  lowHeight: 1.2,
  hitRevealRange: 4,
  respawnJump: 6,
  bodySightRange: 12,
  bodyFoundRange: 2,
  patrolPause: 1.5,
  maxDrop: 1.9, // more than the steerer jumps up (1.82 m): he can always walk off what he jumped on
  pushDrop: 1.5,
  laneDrop: 0.6, // m: a deeper drop ends the lane at the lip
  wade: 0.9,
  pushFriction: 20,
  aimDeg: 12,
  sameLevel: 1.2,
  laneStep: 0.25,
  shrineClear: 3, // m: he starts no attack at a player this close to a resume shrine
  stuckAfter: 0.8,
  progress: 0.4,
  routeFor: 3,
  perchMove: 1, // m the player may shift and still count as standing there
  standOff: { near: 7, far: 9 }, // m he keeps from under a perch he cannot get up to
  footstep: 0.28,
} as const;

/** The two numbers the lead's four measured rows decide (health 70 / 90, the slash at 1 / 2 hearts): one value for every
 *  ronin in the game. Mutable so that the bench and the test page can switch rows; read at spawn and at the cut. */
export const WANDERER_ROW: { hp: number; drawDamage: number } = { hp: 70, drawDamage: 1 };
