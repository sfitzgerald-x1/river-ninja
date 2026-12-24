// THE BERSERKER's numbers (ninja class 'berserker'). The mechanics lead set them on 2026-12-22 from
// measured fights (measure.test.ts). The chop costs 1 heart, not the King's 2: at 2 the pair killed a 5-heart player 3 to 7
// times in 80 at every health from 190 to 230. One set of numbers for every berserker in the game.
// Units: metres, seconds, m/s, hearts for damage to the player.
// He teaches the Bandit King: the same three close questions (rush, leaping chop, cleaver combo) with the same tell kinds,
// each a little smaller, and every one ends in an opening. Compare BANDIT_KING in shared/tuning.ts.

import { ENEMY_WADE_DEPTH } from '../shared/tuning';

export const BERSERKER = {
  radius: 0.42,
  height: 1.9,
  bodyWeight: 2, // a bandit or the player gives way to him more than he does to them
  // SET BY THE USER, 2026-12-22, after fighting him at 230: "Give him 200 health and then ship it." (230 was the lead's: the
  // highest at which the pair still beat a 5-heart player at most 1 time in 50.) Bandit 50, blade 40, King 380
  hp: 200,
  /** Never assassinated (shared isMajorEnemy); an unaware one takes the shared AMBUSH instead. The lead decides. */
  major: true,
  walkSpeed: 3.2,
  chaseSpeed: 7.8, // blade 7.5, the player's run 8.5: he can be outrun
  ringSpeed: 4.2, // m/s while he waits his turn
  turnRate: 10,
  visionRange: 18,
  hearingMul: 0.9,
  rush: { telegraph: 0.65, speed: 15, maxDistance: 10, contactMargin: 0.1, damage: 1, recover: 1.4, wallStun: 1.5, minRange: 4.5, maxRange: 11, turnRate: 0.6, lock: 0, knockback: 11, mustReach: true },
  chop: { telegraph: 0.75, flight: 0.55, radius: 2.2, damage: 1, recover: 1.2, minRange: 3.2, maxRange: 8, apex: 1.9, band: 0.9, knockback: 9 },
  combo: { telegraph: 0.5, active: 0.1, gap: 0.42, swings: 2, range: 1.7, arcDeg: 140, damage: 1, recover: 0.9, start: 2.8, stepIn: 1.1, stepSpeed: 5.5, stand: 1.35, knockback: 7 },
  // rush.mustReach (the lead): he never STARTS a rush whose lane, as he decides, ends before it reaches the player (a bank, a
  // lip); one he has started runs to its lane's end, so a player can still bait it and get behind the drop.
  // rush.turnRate and rush.lock are the KING'S: he turns onto the player for his whole wind-up and fixes his line only as he
  // starts to run (lock 0). The lead: "a lesson that is wrong for its exam is worse than a slightly harder lesson". (lock =
  // s before the run at which the line would be fixed: measured at 0.3 for the user's choice, not chosen.)
  /** Damage taken OUTSIDE his openings (the King's is 0.5). 1 = none taken off: measured, not needed at 230 health. */
  guardedTakenMul: 1,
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
  /** true: never the same move twice running (rush, combo, chop, back to the rush); false: never three times.
   *  The lead: yes; it is what makes him run through his whole lesson. */
  neverTwice: true,
  /** After two attacks without a rush, at a player in his face, he springs back this far (m) to rush him; 0 = never.
   *  The lead and the captain: yes; without it he rushed once a fight. */
  springBack: 6,
  springEvery: 8, // s between two of them, so it reads as his habit and not as running away
  springRushMin: 2, // m: the rush he sprang back for starts even at a player who has closed in this near (else rush.minRange)
  springWait: 2, // s the rush after it waits for him to be on the player's screen; then he comes on without it (in a battle he comes on at once)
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
  /** HIS ENTRANCE into a battle (`enter`), poise + flight + settle = 2.4 s; none of it hurts anybody. */
  entrance: {
    poise: 0.35,
    flight: 0.85,
    settle: 1.2, // from the landing to the fight
    land: 0.4, // of it in the landing pose; then he stands
    apexes: [1.9, 1.2, 2.8, 0.6], // m above the higher end: the first that is clear of solids
    shake: 0.25, // (the chop's is 0.4)
    room: 0.15, // m of air between him and a body: with less he lands elsewhere ...
    beside: 0.25, // ... this far from it
  },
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
  feel: 4, // m: in a fight he always knows a player this close (the King's), unless that player is phased
  respawnJump: 6,
  bodySightRange: 12,
  bodyFoundRange: 2,
  patrolPause: 1.5,
  /** m a chosen step may go down: more than the steerer can jump up (1.82 m), so he can always walk off what he jumped on. */
  maxDrop: 1.9,
  pushDrop: 1.5, // m: a knockback never carries him off a deeper drop
  rushDrop: 0.8, // m: a deeper drop ahead ends the rush at the lip
  rushWall: 1.2, // m: a face at least this tall stuns him; a lower one just ends the run
  wade: ENEMY_WADE_DEPTH, // m: deeper water is no footing
  pushFriction: 20,
  aimDeg: 30, // he opens a tell only when facing within this of his target
  sameLevel: 1.0, // m of height within which the combo and the rush are any use (the combo upward: comboMargin)
  comboMargin: 0.1, // m below the top of his body: up to there the combo goes for a player overhead (the blow itself reaches the whole height)
  comboTurn: 3,
  chopTurn: 5,
  stuckAfter: 0.8, // s without getting nearer before he plans a route or leaps down
  progress: 0.4, // m that counts as getting nearer
  routeFor: 3, // s he follows a planned route once he needed one
  hopFlight: 0.5,
  hopApex: 0.8,
  hopRecover: 0.15,
  /** THE WAY ON FOOT to a player overhead (`wayTo`, `followWay`). */
  climb: {
    again: 2, // s from an answer to the next question, while the player stays out of his leap
    soon: 0.3, // s ... once the player has moved to another place
    moved: 3, // m that count as another place (or 1 m of height)
    stands: 0.25, // m over the floor: higher, the player is in the air and nothing is asked about him
    low: 0.6, // m over the terrain: up to here he is on the ground, not on a deck
    plain: 10, // m: up to here, on one floor, he looks whether he can simply walk to the player ...
    look: 0.1, // ... every so many s
    noHop: 1.6, // s without headway toward a player below him before he asks for the stair down
    join: 15, // m of a new way's beginning on which he may get onto it
    off: 2.5, // m from it at which he is no longer on it
    fallen: 1.5, // m under or over it: likewise
    near: 0.9, // m from a point of it, and ...
    level: 0.5, // ... m of height, at which it is passed; ...
    exact: 0.4, // ... on a stair or a deck this near, or beside it and beyond
    ahead: 0.45, // m he looks ahead on it
    jump: 0.4, // s without headway before he hops at what holds him
    stuck: 1.2, // s without headway before he asks again
    giveUp: 3, // s ... before he takes it for none
    /** A player who hangs with air under his feet: the floor he hangs from is looked for in rings round him. */
    hang: {
      rings: [0.6, 1.0, 1.4], // m from him, the nearest first
      ways: 12, // directions in each
      low: 0.3, // m over his feet: the lowest floor that counts ...
      high: 2.2, // ... and the highest (his hands are about 1.5 to 1.8 m up)
      still: 0.1, // m he may move ...
      keep: 0.25, // ... and s for which an answer stands
    },
  },
  /** THE PLAYER'S BERSERK (shared/berserkRespect.ts has the rule's own numbers: how fast he may give ground, how far off he keeps). */
  respect: {
    cool: 0.5, // s after it ends before he opens a warning again
    drift: 35, // degrees off straight away at which he gives ground, so he circles as he goes
    ring: 6.5, // m: from here out, wary, he only circles (at ringSpeed)
    lookAhead: 2.5, // m of ground he tries in each direction
    rethink: 0.1, // s he keeps a direction that stays open
    slack: 0.5, // m beyond the distance he keeps at which he stands still
    leapMin: 3,
    leapMax: 10, // m (the lead's ruling): how far the `away` leap may go, so that from beside a wall he still gets 9 m off; his chop's leap keeps its 8 m
    leapLeast: 6, // m from the player: the least his FIRST leap settles for where the full distance is not to be had
    leapCorner: 5, // m from the player: the least any leap settles for where no spot in the player's view will do (out of a corner, past him)
    leapGain: 2, // m farther off than he stands: the least such a leap must win him
    leapBetter: 1.5, // m farther off than a short spot in the player's view: what one out of it must win him (or the full distance)
    leapWithin: 5.5, // m: a player who comes this near is leapt away from again
    leapAgain: 1.75, // s on the ground between two leaps
    leapOn: 0.25, // s on the ground after a leap that fell short of the full distance
    leapRetry: 0.1, // s between two searches that found no spot
    clearOfPlayer: 0.9, // m: a leap or a step past the player keeps this far from him (their bodies touch at less)
    cornered: 2, // m: with less open ground than this straight behind him he gives way along the edge
    flank: 115, // degrees off straight away that he may then turn
    roomAhead: 5, // m of ground he then tries in each direction: the most open one draws him
    lostFlank: 135, // degrees off straight away that he may turn to get back into the player's view ...
    lostClear: 2.5, // m: ... if that way keeps this far from the player (a sword's reach)
    lostAfter: 0.25, // s out of the player's view before getting back into it comes first (the rule allows 1)
    posts: 24, // m: he comes no nearer to another group's posts
  },
  footstep: 0.28,
  chopLit: 0.15,
} as const;
