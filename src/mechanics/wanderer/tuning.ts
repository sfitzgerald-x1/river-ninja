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
    minRange: 3.5, // never from the close cut's range: two moves at two distances
    maxRange: 10,
    past: 3, // m he slides beyond where the player stood
    minPast: 1, // m of clear ground beyond the player without which he does not start
    bodyOffset: 0.45,
    halfWidth: 0.85, // of the steel, about the line through the player (the player's own body adds to it)
    lead: 0.65, // m the blade reaches ahead of his centre
    knockback: 6,
    recover: 1.2, // DODGED: his back is turned and the guard is down
    recoverHit: 0.5, // it LANDED: he is ready again before the player is
  },
  // range: the blade tip as Characters measured it (1.522 m ahead at 0.28 of the swing); in the lunge it reaches 1.49 m to
  // his right, past the hurt lane's 1.30 m, so nothing is hurt beyond the steel
  cut: { tell: 0.5, active: 0.1, recover: 0.7, recoverHit: 0.3, start: 2.4, stand: 1.4, stepIn: 0.8, stepSpeed: 4, range: 1.52, arcDeg: 120, damage: 1, knockback: 7 },
  /** AN EXCHANGE ENDS WITH A LEAP BACK, guard up, to his draw's distance: when an opening has run its time or he has taken
   *  `blows` in it, a heavy or a spin counting for `heavyBlows` (a guard break's own blow not counted). Once, then he must
   *  attack before the next. Boxed in, he guards. */
  leap: { blows: 2, heavyBlows: 2, toGap: 6.5, maxDist: 5.5, minDist: 1.5, time: 0.45, height: 0.7, within: 5, thenMin: 0, thenMax: 0.15 },
  /** THE GUARD: up only between attacks while he is fighting; a light swing or a shuriken from the front is stopped. */
  guard: {
    arcDeg: 60, // half-angle about his facing
    jolt: 0.2, // s of the block pose
    answerCount: 2, // blocks …
    answerWithin: 1.2, // … inside this many s make him answer with the cut (which drops the guard)
    breakTime: 1.2, // s staggered by a guard breaker
    // ONE PUNISH AN EXCHANGE (the lead's rule): after any opening in which he was struck he is BRACED until he has made his
    // next attack, or this long. A
    // breaker from the front then does the heavy samurai's quarter, and he skids back and holds.
    bracedMax: 4,
    bracedMul: 0.25,
    skid: { dist: 1.6, time: 0.25 },
    turnRate: 4, // rad/s within `near` m of the player: slow enough to get round
    near: 5,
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
  /** …while a fighting enemy is within `mates` m of the player (a red throws from 8 to 18 m). */
  standOffAt: { near: 8, far: 11, mates: 18 },
  decideMin: 0.9, // he waits on guard: the player must read him, not outpace him
  decideMax: 1.7,
  /** s more he waits after a blow of his LANDED (his answers to blocks too): the player gets up and has time to think. */
  afterHit: 4.2, // (measured, 60 fights: a masher loses 4 of 6 hearts at the median, lives past 20 s in 60 of 60, never kills him in 30 s)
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
  standOff: { near: 7, far: 13 }, // m he keeps from under a perch he cannot get up to (as far as he needs to see over its edge)
  footstep: 0.28,
} as const;

/** The two numbers the lead's four measured rows decide (health 70 / 90, the slash at 1 / 2 hearts): one value for every
 *  ronin in the game. Mutable so that the bench and the test page can switch rows; read at spawn and at the cut. */
export const WANDERER_ROW: { hp: number; drawDamage: number } = { hp: 70, drawDamage: 1 };

/** Being measured. staysBraced: only a DODGED attack of his ends the brace; one that landed renews it. standsBy: while another
 *  enemy is fighting the player within 8 m of him, he keeps to his guard `standOffAt` m away and starts nothing of his own (he
 *  still answers two blocked cuts). */
export const WANDERER_TRY = { staysBraced: true, standsBy: true };
