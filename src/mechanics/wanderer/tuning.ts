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
    // NO MARK ON THE GROUND (the user): the sword is the warning. Fixed at the flash; longer from there than the lane gave (0.25)
    tell: 0.9,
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
  /** THE SIGN OF EVERY ATTACK, on each step from its beginning until the blade has passed the player: he himself can be read, or the arrow stands at
   *  the picture's edge, or the mark at his place. Nothing is held or taken back because of the view. */
  view: {
    // covered in the picture straight after he himself could be read: so many s without the mark (a trunk that crosses the camera)
    blink: 0.1,
    // the arrow at the edge is certain only while at most this many OTHER enemies can have one: the HUD paints four at most (MAX_MARKS,
    // render/vfx/offscreen.ts; its eight slots are then never full either)
    marks: 3,
    // LOOKING AWAY IS NO SHELTER (the lead's cure): s the player has not had him wholly in view before he may begin the draw (never the
    // cut) all the same, warned of by that arrow, or by the mark at his place if he is hidden inside the picture. Without it one who backs away at a walk with the camera turned is never
    // touched (20 fights of 90 s); with it he dies 20 of 20 at 0.5, 1, 1.5 and 2 s: the longest, so that a glance away costs nothing
    unseen: 2,
    // WHERE HE CAN BE READ in a tell: points of him, m [ahead, to his right, up] from his feet by his yaw, `t` s into it; between two times
    // straight from one to the other. `body`: the crown of the hat and the chest (he crouches: in the draw his chest is at 0.75 m, planted
    // at 0.39). `sword`: the draw's hilt, middle and end of the scabbard, along which the light runs and where it flashes; the cut has no
    // light, its sign is the wind-up itself, so the hilt in his fists alone. (Not the tip: it swings 1.1 m out to his left.) Measured on
    // Characters' rig after IK (sword 2026-12-22, body 2026-12-23 @ 682eb8a5): a changed pose needs new numbers. `planted`: BRACED, his guard
    // up behind it; its sword by his two fists.
    pose: {
      open: {
        draw: {
          body: [
            { t: 0.1, at: [[0.08, 0.06, 1.79], [-0.04, 0.01, 1.12]] },
            { t: 0.3, at: [[0.38, 0, 1.58], [0.11, -0.04, 0.96]] },
            { t: 0.5, at: [[0.59, -0.13, 1.31], [0.22, -0.14, 0.75]] },
          ],
          sword: [
            { t: 0.1, at: [[0.17, -0.12, 0.95], [-0.19, -0.39, 0.9], [-0.55, -0.66, 0.85]] },
            { t: 0.5, at: [[0.36, -0.31, 0.52], [-0.02, -0.64, 0.75], [-0.4, -0.97, 0.99]] },
          ],
        },
        cut: {
          body: [{ t: 0.05, at: [[0.08, 0.06, 1.79], [-0.04, 0.01, 1.12]] }, { t: 0.3, at: [[0.13, 0.05, 1.76], [-0.02, 0.02, 1.09]] }],
          sword: [
            { t: 0.05, at: [[0.36, 0.44, 0.9]] },
            { t: 0.15, at: [[0.46, 0.08, 0.97]] },
            { t: 0.3, at: [[0.37, -0.32, 1.1]] },
          ],
        },
      },
      planted: {
        draw: {
          body: [
            { t: 0.1, at: [[0.26, 0.06, 1.55], [0.03, 0, 0.92]] },
            { t: 0.3, at: [[0.52, -0.05, 1.23], [0.16, -0.08, 0.67]] },
            { t: 0.5, at: [[0.69, -0.17, 0.87], [0.24, -0.17, 0.39]] },
          ],
          sword: [
            { t: 0.1, at: [[0.37, -0.11, 0.8], [0.32, -0.22, 0.76]] },
            { t: 0.3, at: [[0.42, -0.23, 0.48], [0.36, -0.34, 0.44]] },
            { t: 0.5, at: [[0.46, -0.25, 0.13], [0.4, -0.36, 0.09]] },
          ],
        },
        cut: {
          body: [{ t: 0.05, at: [[0.25, 0.06, 1.56], [0.03, 0.01, 0.93]] }, { t: 0.3, at: [[0.21, 0.05, 1.64], [0.02, 0.02, 0.99]] }],
          sword: [{ t: 0.05, at: [[0.49, 0.05, 0.87]] }, { t: 0.15, at: [[0.45, -0.05, 0.92]] }, { t: 0.3, at: [[0.38, -0.16, 1]] }],
        },
      },
    },
  },
  /** AN EXCHANGE ENDS WITH A LEAP BACK, guard up, to his draw's distance: when an opening has run its time or he has taken
   *  `blows` in it, a heavy or a spin counting for `heavyBlows` (a guard break's own blow not counted). Once, then he must
   *  attack before the next. Boxed in, he guards. */
  leap: { blows: 2, heavyBlows: 2, toGap: 6.5, maxDist: 5.5, minDist: 1.5, time: 0.45, height: 0.7, within: 5, thenMin: 0, thenMax: 0.15 },
  /** THE GUARD: up only between attacks while he is fighting; a light swing or a shuriken from the front is stopped. */
  guard: {
    arcDeg: 60, // half-angle about his facing
    stopsFire: false, // a direct Fire hit BREAKS his guard (the exchange's one break). True: a raised guard stops it from the front, burst
    // included, like a shuriken. The lead decides on the measured Fire routes (measure.test.ts, the keeper's rows)
    jolt: 0.2, // s of the block pose
    parry: 0.24, // s the turning-aside is shown (CharacterView.parry); no gameplay
    sideDeg: 18, // struck from farther round than this: that side; head-on: left, right, high in turn
    parryRow: 3, // s without a parry: the turn starts again
    answerCount: 2, // blocks …
    answerWithin: 1.2, // … inside this many s make him answer with the cut (which drops the guard)
    breakTime: 1.2, // s staggered by a guard breaker
    // ONE PUNISH AN EXCHANGE (the lead's rule): after any opening in which he was struck he is BRACED until an attack of his is
    // DODGED, or this long (one that lands starts it again). A breaker from the front then does the heavy samurai's quarter,
    // and he skids back and holds. Shorter than afterHit + the shortest wait: his front is always breakable for a while
    // before he attacks again, so a player who is hit by everything still has one honest way in
    bracedMax: 4, // (the clock runs out on the tick after 4 s: 4.017 s at 60 Hz, reviewed and left)
    bracedMul: 0.25,
    skid: { dist: 1.6, time: 0.25 },
    turnRate: 4, // rad/s within `near` m of the player: slow enough to get round
    near: 5,
  },
  turnRate: 10,
  /** IN A BATTLE nobody stands before the player for good: s after which one who cannot begin does something else (notForGood) */
  first: { still: 3, clear: 5, calm: 0.5 }, // … or leaps: m from the player he lands at least, s of quiet after it (the lead)
  /** LIGHT FEET (the user: "move around a bit more nimbly rather than staying put"): between attacks, on guard and facing the
   *  player, he circles, changes direction, slips half a step in or out, hops back. Slower than any player's run: he can be
   *  cornered, and none of it lengthens or shortens an opening. */
  foot: {
    speed: 3.6, // m/s round the player
    braced: 0.75, // of it while braced
    ringMin: 3.8, // m he likes to keep …
    ringMax: 5.8,
    // THE WALK IS FLUID (the user: "the way he walks is a bit of a crab walk"): long paths, and every change of them is walked as a
    // curve at full pace, never a snap from left to right
    circleMin: 1.4, // s before he changes what he does
    circleMax: 2.6,
    turnBack: 0.3, // chance that the next circle goes the other way
    bend: 3.5, // rad/s his path turns at most (200° a second)
    slip: { chance: 0.35, time: 0.6 }, // circling closer or wider for a moment
    hop: { within: 6.2, back: 4.4, chance: 0.5, speed: 5.2, up: 3.4, cooldown: 2.2 }, // light: back or slantwise from a player nearer than `back`, else aside; the 5.5 m leap is `leap`
    look: 0.7, // m ahead: ground, room and growth
  },
  /** THE CHASE (the user: "he should be able to chase you with a sprint if you try to run away"): the lead's numbers. The player has
   *  been leaving for flee.after s and is more than `from` m off. He stays at his heels, `behind` m, and is
   *  on him the moment he slows down or turns (the captain). Where his ground has the room (he gains 4 m a second on a player who
   *  runs: some 50 m of it) he CUTS HIM OFF: he passes `side` m beside him, brakes `ahead` m in front of him and gives his full
   *  sign there. One who sprints is only kept up with. */
  chase: {
    on: true as boolean, // (false in the rows that show the duel does not change)
    speed: 12.5, // the player's own sprint, never faster
    from: 7,
    side: 2.6, // m beside the player as he passes (never nearer than 1.5)
    ahead: 9, // m in front of him where he brakes: the runner comes on while he does
    behind: 4, // m he keeps behind one he cannot overtake
    outrun: 10.5, // m/s: a player leaving faster than this is not overtaken
    brake: 0.3, // s
    unseen: 0.6, // s without seeing the player and the sprint is over …
    near: 8, // … except this close beside him
    worth: 5, // m of his ground still ahead, or he does not set off
    // HIS GROUND: never farther from his post, nor nearer to a post of another living group. There he stops, faces the player for
    // `edge` s, and walks home; a player beyond it is one he cannot answer (as on a shrine's ground)
    limit: 30,
    others: 16,
    edge: 1.5,
    home: 5, // m/s back to his post; while he still sees the player he goes backwards, his eyes on him:
    homeWatching: 3.6,
  },
  /** A TRUNK KEPT BETWEEN THEM: a player who strikes him from behind cover and gives him no line for an attack. Only while he is alert and
   *  fights alone (no shared turn), the player is within draw.maxRange, a blow of the player's has landed on him since his last attack began,
   *  and that is `after` s ago. The next attack he begins ends it. */
  trunk: {
    after: 4,
    // with something solid between them he keeps this far from the player and works round it (0: off). Above 3, the reach of the
    // player's walking noise, he holds on to where the player is by himself (`keepClear`)
    clear: 3.5 as number,
  },
  /** THE PLAYER IS BERSERK (the user: "he should back off and parry while I'm berserk"): he starts nothing, turns every blow from the
   *  front and the sides aside, heavy ones and Fire too, and gives ground, but keeps to his ground. What still hurts him: an
   *  opening he was already in, a blow from behind, and ONE heavy when he has no free step left. The lead's cap: in one Berserk
   *  at most 40 of his health at worst, 25 at the median. */
  fury: {
    arcDeg: 110, // half-angle his parries cover
    turnRate: 12,
    speed: 6, // m/s back and aside (the player runs 8.5: he can be caught)
    keep: 4.5, // m he wants between them
    ground: 5.5, // m: he stays this close to where the Berserk found him
    look: 0.9,
    hop: { within: 3, speed: 6.5, cooldown: 0.9 },
    leap: { within: 2.3, cooldown: 1.5, beyond: 3 }, // the big leap: away, or past the player when he is boxed in
    pinned: 0.3, // s without a free step before he leaps past the player
    seen: 1.5, // s out of sight for which he still believes in it
    backMin: 0.5, // s after it ends before his next warning …
    backMax: 0.9,
  },
  /** THE PLAYER IS BERSERK, THE SHARED RULE (shared/berserkRespect.ts: its half of his health, 5 m/s, 9 m and 1 s are read there). It takes the
   *  place of `fury` once 'wanderer' is on that list. WARY: he backs off, begins nothing, and guards as ever: light blows from the front
   *  glance off, heavy ones, blows from behind and those in an opening land. AWAY: he leaps out of reach, and again when the player is near. */
  respect: {
    ring: 6, // m: wary, this far off he only circles
    look: 0.9, // m ahead: ground, room and growth
    near: 5, // m: away, the player this close again and he is off once more
    step: 6, // m/s on his feet between two leaps
    minRun: 2, // m of a leap away; its time is leap.time
    maxRun: 8,
    again: 0.1, // s on his feet between two
    retry: 0.25, // s until he looks again, having found no way
    least: 5.5, // m from the player he lands at least …
    gain: 1.5, // … and so much farther than he was
    pass: 1, // m beside the player, when the way out is past him
    show: 0.35, // s out of the player's picture, and he comes back into it (a leap takes 0.45: under BERSERK_RESPECT.unseen in all)
    others: 24, // m: never so near to a post of another living group
    after: 0.5, // s from the end of Berserk to his next warning, at least
  },
  /** s he searches after losing the player before he stands down (reds: 5). ITS PURPOSE (the lead's ruling): he does not stand
   *  down while a Phase that began in his sight could still be running, so waiting it out behind him never makes him
   *  assassinable: NINJA.trackGrace + loseSightTime + this > ABILITY.phase.invisible (3.1 + 8 > 10). A test reads both. */
  searchTime: 8,
  /** NO ANSWER: a player he can neither reach nor throw at (a shrine's ground, a perch beside it) for `after` s, and he takes
   *  cover: out of sight of that place, else `range` m from it (past Fire's 26). He keeps away for `memory` s unless he finds
   *  the player somewhere he can fight him. */
  cover: { after: 1, range: 28, memory: 90 },
  /** WHAT HE CANNOT SEE CANNOT BREAK HIS GUARD (the lead's rule): a blow or a throw begun while the player was PHASED hurts him,
   *  from any side, but never staggers him nor counts as the exchange's guard break; he leaps clear facing it, braced.
   *  rung 1: at the strike's full damage. rung 2 (only if rung 1 fails the lead's row): once BRACED he meets such a strike like a
   *  blade seen at the last instant: deflected from the front and the sides, at most `backDamage` from behind (`behindDeg`). */
  unseen: { rung: 1 as 1 | 2, behindDeg: 120, backDamage: 15 },
  /** SHURIKEN: at a player who is leaving (at most `perEscape`), or one who stands where he cannot get to. */
  flee: {
    speedFrac: 0.8, // of the run speed allowed where the player is, away from him …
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
  /** HE STANDS BY while another enemy (not a ronin) fights the player within `mates` m of him: guard up, near–far m off, clear
   *  of growth and of his mates' paths (`pathClear` m), starting nothing. `breath` s after the last of them his first attack
   *  may come. No free target: he answers two blocked cuts, he answers a blow that hurt him with one attack, and he steps out
   *  of the line of a Fire bolt, which his guard cannot stop. */
  standBy: { near: 8, far: 11, mates: 18, breath: 2, pathClear: 1.5, dodge: { react: 0.08, dist: 1.8, time: 0.22, within: 1.1, cooldown: 0.6 } },
  decideMin: 0.9, // he waits on guard: the player must read him, not outpace him
  decideMax: 1.7,
  /** s more he waits after a blow of his LANDED (his answers to blocks too): the player gets up and has time to think. */
  afterHit: 4.2, // (measured, 60 fights: a masher loses 4 of 6 hearts at the median, lives past 20 s in 60 of 60, never kills him in 30 s)
  /** TWO RONIN: one attack at a time. */
  pair: { within: 30, gap: 0.4, ringMin: 5, ringMax: 6.5, behindDeg: 60 },
} as const;

/** Behaviour values that are not balance. */
export const WANDERER_AI = {
  // THE STEP ASIDE as a battle with an `opening` wakes him (the Mourners): to the middle of his own largest box, if that is `from` m from his
  // post or more; round the player at `clear` m (or at the distance he began at, if that was less: one member within 6 m), not round
  // behind him for `behind` s; for `most` s at the most, and 1 s more for the start back, if it is needed
  aside: { from: 3, clear: 6.3, behind: 3, most: 4 },
  // THE KEEPER'S ENTRANCE (`enter`): he walks `walkMin`-`walkMax` s, at walkSpeed where the way's length allows it, then draws for `draw` s: 2 to 3 s
  // in all. `clear`: m of air he leaves between his body and the player's
  entrance: { walkMin: 1.2, walkMax: 2.2, draw: 0.8, clear: 0.4 },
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
  ghostFor: 0.8, // s: Phase ends as a swing begins; the blade it began lands within this
} as const;

/** His health and the slash's price (the lead, on 60 fights a row): one value for every ronin in the game. Mutable only so that
 *  the bench and the test page can compare rows; read at spawn and at the cut. */
export const WANDERER_ROW: { hp: number; drawDamage: number } = { hp: 110, drawDamage: 1 };
