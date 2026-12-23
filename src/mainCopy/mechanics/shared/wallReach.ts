// The motor's MEASURED wall-run reach, for level design and containment. Owned by the mechanics lead; the data is the
// movement coder's measurement (rn/movement 81484cb, src/mechanics/player/wallReachTable.ts — keep the two identical:
// a player-side test re-measures it). Levels size every wall-run section from WALL_RUN_DESIGN and prove every hard line
// against WALL_RUN_CONTAINMENT; nothing here changes behaviour.
//
// The run: an ALONG-run lasts MOVE.wallRunTime (1.1 s) at ≥ MOVE.wallRunSpeed (10.5 m/s, a sprint entry keeps 12.5);
// feet rise ≈ 0.8 m then settle: +0.25 m start → end. A GROUND entry (sprinting / running into the face at 20–60°)
// starts at the feet's height (0); a JUMP entry (a sprint jump ≈ 1.2 m before the face, 10–55°) starts ≈ 1.2 m up.
export const WALL_RUN_MEASURED = {
  run: {
    /** metres along the face, feet change start → end, seconds; feet above the approach ground at the run's end */
    sprint: { length: { max: 13.75, comfortable: 13.75 }, rise: 0.25, time: 1.1, endFeet: 0.25 },
    run: { length: { max: 11.55, comfortable: 11.55 }, rise: 0.25, time: 1.1, endFeet: 0.25 },
    jump: { length: { max: 13.75, comfortable: 13.75 }, rise: 0.25, time: 1.1, endFeet: 1.41 },
  },
  /** approach angle to the face plane (deg) that starts an along-run; steeper = a run UP / cling */
  entryAngleDeg: { ground: { min: 20, max: 60 }, jump: { min: 10, max: 55 } },
  /** the face: width ≥ MOVE.wallRunMinWidth (1.2) along the run; its top this far above the approach ground for ≥ 2 m
   *  of run; the shortest face giving ≥ 0.25 s of run */
  face: { minTopGround: 2.5, minTopJump: 3.65, minWidth: 1.2, minLength: 3.73 },
  /** THE GORGE: approach deck edge → far deck edge along a face that spans the gap (it starts ≥ 2 m before the near
   *  edge and runs past the far one), by entry; 'run' = the wall run alone; 'full' = + double jump + air dash after it.
   *  same: the far deck level with the near one; down2: 2 m lower */
  gorge: {
    run: {
      same: { jump: { max: 17.12, comfortable: 16.5 }, sprint: { max: 16.11, comfortable: 15.5 }, run: { max: 13.38, comfortable: 13.0 } },
      down2: { jump: { max: 18.38, comfortable: 17.5 }, sprint: { max: 17.54, comfortable: 17.0 }, run: { max: 14.6, comfortable: 14.0 } },
    },
    full: {
      same: { jump: { max: 29.25, comfortable: 28.5 }, sprint: { max: 28.2, comfortable: 27.5 }, run: { max: 24.84, comfortable: 24.25 } },
      down2: { jump: { max: 30.51, comfortable: 29.75 }, sprint: { max: 29.88, comfortable: 29.0 }, run: { max: 26.15, comfortable: 25.0 } },
    },
  },
  /** KICK AWAY (Space mid-run, 0.45 s in; jump entry): the farthest deck edge, measured straight out from the face, with
   *  its top level with the feet at the kick / 2 m / 4 m lower; 'kick' alone, 'full' = + double jump (34 ticks after
   *  leaving the face) + air dash (58 / 70 ticks) */
  kickAway: {
    kick: { same: { max: 6.38, comfortable: 6.25 }, down2: { max: 7.43, comfortable: 7.0 }, down4: { max: 8.37, comfortable: 8.0 } },
    full: { same: { max: 14.4, comfortable: 14.0 }, down2: { max: 16.23, comfortable: 15.75 }, down4: { max: 17.89, comfortable: 17.5 } },
  },
  /** JUMP OFF ALONG (run off the face's END): the longest gap from the face's end to a deck 1 m higher / level / 2 m
   *  lower than the feet there; 'run' = nothing more, 'full' = + double jump (6 ticks after) + air dash (42); a deck
   *  2 m higher is never reached */
  jumpOff: {
    run: { up1: { max: 3.99, comfortable: 3.75 }, same: { max: 5.05, comfortable: 4.75 }, down2: { max: 6.48, comfortable: 6.25 } },
    full: { up1: { max: 15.29, comfortable: 14.75 }, same: { max: 16.53, comfortable: 16.0 }, down2: { max: 18.01, comfortable: 17.5 } },
  },
  /** WALL → OPPOSITE WALL (run, kick across at 45°, run on the other face): the widest slot that chains (100 % of the
   *  jittered tries at ≤ 6.0, never at 6.5), the widest that still CLIMBS, the feet change per exchange by width, the
   *  most runs in one airtime (1 + MOVE kick limit 4), and the highest feet (the lift cap: ≤ airtime base + 4.5) */
  slot: {
    maxWidth: 6.0,
    climbMaxWidth: 5.0,
    risePerExchange: { '2': 1.35, '3': 0.55, '4': 0.4, '5': 0.4, '5.5': -0.8, '6': -4.1 },
    maxRuns: 5,
    maxFeet: 4.45,
  },
  /** shapes: corners end a run (outside: he drops into the air at the corner; inside: the run stops at the cross face,
   *  a wall slide); a 0.3 m SILL along the face at 1–2 m does not (13.75 → 12.45 m); a 0.3 m PILASTER stops it like an
   *  inside corner; faces built from tilted COURSES or curved plan SEGMENTS do not carry a run reliably (see the
   *  rules) — build the collider straight and vertical */
  shapes: { outsideCorner: 'ends', insideCorner: 'stops', sill: 12.45, pilaster: 'stops', tilted: 'unreliable', curved: 'stops at the first joint' },
  /** runnable today: any BOX solid of any material / tag (plaster, stone, rock, cliff, fort-wall; a climbable face only
   *  ALONG) — not tag 'trunk', shape 'cylinder', vine strands, faces < 1.2 m wide (posts, palisade stakes); TERRAIN
   *  faces are NEVER runnable (use embedded slabs) */
  runnable: { box: true, climbable: 'along only', trunk: false, cylinder: false, narrowPost: false, terrain: false },
} as const;

/**
 * SAFE DESIGN NUMBERS (Movement's judgement from the table and its jitter rates, not a measurement):
 * REQUIRED (a decent player makes it every time — 30 / 30 jittered tries, no double jump, no dash):
 *   gorge ≤ 10 m when he may arrive at run speed; ≤ 12 m when the section gives a straight sprint run-up of ≥ 3 m
 *   (MOTOR_REACH.air.runUpToFullSprint 2.94) at 20–45° to the face; far deck level or lower.
 *   kick away to a deck ≤ 5.5 m out (level), ≤ 6.5 m (2 m lower); jump off the end to a deck ≤ 4 m (level).
 *   slot (wall ↔ wall): 2.5–4 m wide, at most 3 exchanges.
 * OPTIONAL (clean timing — ≈ 80 % of jittered tries at these, 100 % a little shorter):
 *   gorge ≤ 15 m on the run alone (jump / sprint entry), ≤ 24 m with the double jump and air dash.
 *   kick away + double jump + dash ≤ 13 m (level); jump off + double jump + dash ≤ 15 m (level).
 *   slot up to 5.5 m wide (it no longer climbs past 5 m: each exchange loses height).
 * FACE RULES: a straight, vertical, box collider (curves and tilts in the art only), ≥ 1.2 m wide, its top ≥ 3.7 m
 *   above the approach (≥ 2.5 m for a ground entry), starting ≥ 2 m before the near edge and running ≥ 2 m past the
 *   far one, no pilasters / returns / inside corners on the run line (sills are fine), no terrain faces.
 */
export const WALL_RUN_DESIGN = {
  required: {
    gorgeRunSpeed: 10, gorgeSprint: 12, kickAwaySame: 5.5, kickAwayDown2: 6.5, jumpOffSame: 4, slot: { min: 2.5, max: 4, exchanges: 3 },
    /**
     * THE SLOT GORGE — the one geometry that makes wall running NECESSARY (movement's measurement, `slotReach`, rn/movement
     * 89cb790): two parallel vertical faces `width` apart over a pit `pit` m long, crossed by a wall run, a kick across,
     * a second run, a kick back and a third run (`exchanges` kicks). Without a chained run nobody crosses it: the jump kit
     * alone reaches 24.98 m in a slot and one wall + the full kit 29.67 m; the chain alone (no double jump, no dash) is
     * comfortable to 45.25 m at the worst width with the far deck 1 m higher. So a pit of 32–43 m is ≥ 2 m beyond every
     * crossing without a chain and ≥ 2 m inside the comfortable chain. The kick window is 10–17 ticks. The far deck is
     * level or up to `farDeckRise.max` higher (lower far decks were not measured). Each exchange lifts the feet ≈ 2.24 m
     * (never above WALL_RUN_CONTAINMENT.liftCap over the entry deck): the faces' tops must stand above that + his height.
     * A miss falls into the pit: give it DRY ground with a walk back (or a void with the hazard return) — NOT water (a
     * sprint off the deck would start a water run and skim part of the way). A single gap, a ceiling over a gap, or a
     * climb slot never REQUIRES a wall run (the jump kit crosses 16.8–24.4 m; wall moves add no height).
     */
    slotGorge: { width: { min: 2.6, max: 4.0 }, pit: { min: 32, max: 43 }, exchanges: 2, farDeckRise: { min: 0, max: 1 } },
  },
  optional: { gorgeRunOnly: 15, gorgeFull: 24, kickAwayFull: 13, jumpOffFull: 15, slotMax: 5.5 },
  face: { minWidth: 1.2, minTopAboveApproach: 3.7, minTopGroundEntry: 2.5, leadIn: 2, runOut: 2, sprintRunUp: 3, approachDeg: { min: 20, max: 45 } },
} as const;

/**
 * CONTAINMENT with wall runs (movement's measurement and rule):
 *  - VERTICAL: a wall run adds no height budget — no wall move lifts the feet more than `liftCap` above the airtime's
 *    starting ground and no plain edge above that ground + `topMantle` can be grabbed (the 7.5 m budget search already
 *    includes wall runs and kicks). The risk is a wall's TOP: if he can mantle onto it, it is new ground. So a hard line
 *    of top T is safe only if every standable surface S within reach — including the top of any runnable or mantleable
 *    wall — has T − S ≥ `lineClearance`.
 *  - HORIZONTAL: a runnable face ALONG a gap is a bridge: with the double jump and air dash after the run a crossing
 *    reaches `bridgeSame` (far side level) / `bridgeDown2` (2 m lower) — beyond MOTOR_REACH.air. A reach model must
 *    treat a runnable face parallel to a gap as a bridge of wallBridgeReach(drop), and a level must keep runnable faces
 *    away from hard lines unless the line holds by height.
 */
export const WALL_RUN_CONTAINMENT = {
  liftCap: 4.5, topMantle: 6.65, lineClearance: 7.0, bridgeSame: 29.25, bridgeDown2: 30.51,
  /**
   * A SLOT (two runnable faces 2.6–4 m apart) is a bridge as long as its chain: the longest measured crossing by chained
   * runs alone after 1 / 2 / 3 kicks and with no limit (the chain ends after five runs), and what the double jump and
   * air dash add after the last run (`kitAfter`; not measured after an unlimited chain). Height is unchanged (liftCap).
   * A level must keep a slot's far end out of reach of every hard line — treat it as a launch point `liftCap` above its
   * entry deck with the full air kit — or count the slot in its containment closure.
   */
  slotChain: { exchange1: 35.34, exchange2: 53.06, exchange3: 69.73, unlimited: 86.3, kitAfter: 10.6 },
} as const;

/**
 * The longest crossing (m, near deck edge → far deck edge) a runnable face spanning a gap allows, for the far side
 * `drop` metres LOWER than the near one (negative = higher). Conservative for containment: the measured maxima, the
 * level value for any far side up to 4 m higher (not measured: over-admits), a linear gain beyond 2 m of drop.
 */
export function wallBridgeReach(drop: number): number {
  const c = WALL_RUN_CONTAINMENT;
  if (drop <= 0) return drop >= -4 ? c.bridgeSame : 0;
  return c.bridgeSame + ((c.bridgeDown2 - c.bridgeSame) / 2) * drop;
}
