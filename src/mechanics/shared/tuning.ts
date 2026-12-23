// River Ninja (3D) — mechanics tuning tables. Owned by the mechanics lead (docs/mechanics/plan.md explains every number).
// Units: METERS, m/s, m/s², seconds, radians unless a name ends in `Deg` (contract.ts: +Y up, yaw 0 = +Z, pos = feet).
// HP: the player counts in pips (5), enemies in sword-damage points.
// ANIMATION SYNC: characters are animated with a real rig (public/models/clips.json). Timed states were sized so their
// clips play at ≤ ~2× speed where gameplay allows (plan §1.6). Every timed state reports CharacterView.animProgress 0..1
// so the renderer can scrub the clip by progress.
// Coders: read numbers from here, never hard-code a copy. Want a number changed? Tell the mechanics lead (one line + why);
// while iterating you may shadow a value locally, then report the value that felt right.
import { GRAVITY } from '../../core/contract';

/** Actor id of the player in every build (enemy actor ids = their EnemySpawn.id, runtime ids come from ctx.nextId() ≥ 10000). */
export const PLAYER_ID = 1;

export const MOVE = {
  // --- ground (velocity is steered toward moveDirWorld(input) · speed) ---
  sneakSpeed: 2.2,
  walkSpeed: 3.5, // analog stick < 0.5
  runSpeed: 8.5,
  /** DENSE GROWTH (shared/growth.ts: thick bamboo, choked trees): every gait's speed (m/s) inside it. No sprint: its keys give
   *  the run. Nothing he does there moves him along the ground faster than the run while it lasts (a roll, an air dash, a
   *  sword's drive); timings and protection are whole. The one exception, the Phase step: `phaseStep` m, once every
   *  `phaseEvery` s. */
  dense: { sneak: 2.0, walk: 2.6, run: 4.7, phaseStep: 3.3, phaseEvery: 4 },
  sprintSpeed: 12.5,
  /**
   * Sprint lasts only while its key is held: `sprint` (X) down, or `dodge` (Shift) held at least this long — the Shift
   * PRESS is the dodge roll at once, and the hold becomes sprint when the roll ends. No latch.
   */
  sprintHold: 0.2,
  sprintAccel: 18, // m/s² from run to sprint speed (≈ 0.22 s); only while the stick is within carveMaxDeg of the velocity
  sprintReleaseDecel: 30, // m/s² brake back to run speed after the key is released on the ground (≈ 0.13 s)
  // carve: from carveMinSpeedFrac × runSpeed up, a stick change of at most carveMaxDeg rotates the velocity toward the
  // stick at sprintCarveRate with the speed kept; a larger change brakes at groundAccel and turns ('skid')
  sprintCarveRate: 15, // rad/s
  carveMaxDeg: 120,
  carveMinSpeedFrac: 0.9,
  groundAccel: 60,
  groundDecel: 70,
  overspeedDecel: 10, // ground speed above the current cap (after a slide, wall run, wall jump, dodge) bleeds off at this rate instead of braking
  turnRate: 16, // rad/s the body yaw follows the velocity direction (dampAngle rate)
  sprintTurnRate: 9, // rad/s body-yaw steering where the velocity is not carved (water run)
  skidSpeed: 9, // reversing (> 120° input change) above this speed shows 'skid' ≤ 0.15 s
  stepHeight: 0.4, // passed to moveAndCollide
  snapDown: 0.3,
  // --- air ---
  airAccel: 22,
  airDecel: 4, // no input: momentum is mostly kept
  // INTEGRATION CONVENTION (every mechanics body): semi-implicit Euler at FIXED_DT — first vel.y changes by gravity·dt,
  // then moveAndCollide moves by vel·dt. kinematics.ts reproduces it; jump numbers are tuned for it and tests assert it.
  gravity: GRAVITY, // 32, rising
  fallGravityMul: 1.35,
  apexGravityMul: 0.6, // |vy| < apexBand while jump is held (hang time)
  apexBand: 1.6,
  maxFallSpeed: 38,
  jumpSpeed: 12.1, // apex ≈ 2.2 m (measured at 60 Hz, jump held)
  jumpCutMul: 0.45, // vy *= this when jump is released while rising
  doubleJumpSpeed: 10.4, // apex ≈ 1.6 m; one air jump per airtime
  coyoteTime: 0.1,
  jumpBuffer: 0.12,
  // --- walls (any vertical solid face ≥ wallMinHeight above the feet; steep terrain is NOT runnable) ---
  wallMinHeight: 1.5,
  wallSlideSpeed: 4, // max fall speed while pressing into a wall
  wallStick: 0.15, // s you stay attached after releasing toward-wall
  wallJumpAway: 7.5, // along the wall normal
  wallJumpUp: 11.5,
  wallJumpLock: 0.14, // s input toward the wall is ignored after a wall jump
  wallCoyote: 0.1,
  wallRunMinSpeed: 6, // horizontal speed needed at contact
  wallRunAlongMaxAngleDeg: 60, // velocity within this angle of the wall plane → run ALONG it; steeper → run UP it
  wallRunMinApproachDeg: 15, // grounded: the velocity must point at least this much INTO the wall (grazing a wall while running does not start a wall run)
  wallRunSpeed: 10.5, // minimum speed along the wall (faster entries are kept, capped at sprintSpeed)
  wallRunTime: 1.1, // s along a wall (≈ 11 m)
  wallRunGravityMul: 0.12,
  wallRunLift: 2.5, // vy is raised to at least this on entry
  wallRunUpSpeed: 9.5, // initial vertical speed running straight up a wall
  wallRunUpTime: 0.5, // s; height gained ≈ 3 m, then ledge grab or wall slide
  // WALL FRESHNESS: wall run, wall jump and the double-jump refill need a FRESH wall — any wall after ground / climb /
  // ledge hang, else one that differs from the last wall used this airtime (other solid, or other face of the same
  // solid). A stale wall can only be slid down. Alternating shaft walls stay fresh; one plain wall = one run + one jump.
  // --- climbing (Solid.climbable faces and 'climb' zones); W/S = up/down, A/D = left/right as seen facing the wall ---
  climbUpSpeed: 4.2,
  climbDownSpeed: 5.5,
  climbSideSpeed: 3.5,
  climbLeapSpeed: 10, // Space while climbing (no back input): lunge ≈ 1.5 m along the held direction (default up), re-grab
  climbLeapCooldown: 0.25,
  // --- ledges ---
  ledgeReachUp: 0.45, // ledge top may be this far above the body top…
  ledgeReachDown: 0.3, // …or this far below it
  ledgeRegrabDelay: 0.25,
  ledgeGrabMaxVy: 3, // no ledge grab while rising faster than this (a jump never stalls on a lip)
  ledgeHangMin: 0.1, // s a grab is held before held-forward turns it into a mantle (so the grab reads on screen)
  mantleExitSpeed: 5, // forward speed out of a mantle while forward is held
  mantleTime: 0.32,
  vaultMaxHeight: 1.25, // grounded, ≥ vaultMinSpeed into an obstacle up to this tall with room on top: auto-vault, speed kept
  vaultMinSpeed: 5,
  vaultTime: 0.3,
  // --- slide / crouch (sneak key: slow = crouch/sneak, fast = slide) ---
  slideMinSpeed: 6,
  slideBoost: 1.15,
  slideMaxSpeed: 15,
  slideFriction: 7,
  slideTime: 0.8,
  slideEndSpeed: 3.5, // also the crawl speed kept while a ceiling prevents standing
  slideJumpSpeed: 11, // long jump out of a slide (keeps horizontal speed)
  slideSteerRate: 2.5, // rad/s the slide direction can be steered
  // --- dodge (i-frames; there is no block). Fires on the dodge PRESS. ---
  dodgeTime: 0.45,
  dodgeSpeedStart: 12,
  dodgeSpeedEnd: 5, // ≈ 3.8 m travelled; direction = move input, or straight back when there is none
  dodgeIFrameStart: 0.03,
  dodgeIFrameEnd: 0.3,
  dodgeCancelFrom: 0.32, // a jump or an attack may cut the roll's tail from here (i-frames are over)
  dodgeCooldown: 0.6, // from dodge start
  airDashTime: 0.2,
  airDashSpeed: 16, // ≈ 3.2 m, horizontal along move input (or facing), gravity suspended; one per airtime, restored by dry ground, a finished mantle, a climb / ledge hang, or swimRecover s of calm swimming — never by wall runs, wall jumps or skim contact
  airDashIFrameStart: 0.02,
  airDashIFrameEnd: 0.17,
  airDashExitMul: 0.6,
  // --- water (physics.waterAt: depth = surface − riverbed) ---
  shallowDepth: 0.8, // below this: wade (waterSpeedMul) with splashes
  waterSpeedMul: 0.6,
  skimMinSpeed: 10.5, // horizontal speed at the surface to run on water (any depth)
  skimTime: 1.6,
  skimDecel: 1.5,
  swimSpeed: 3.5, // deeper water outside 'deepWater' zones
  waterJumpMul: 0.8,
  // ONE water-run budget (skimTime, counting skim + airtime) per departure from dry ground; skim contact restores
  // nothing; double jump / air dash come back from dry ground, a finished mantle, a climb / hang, or swimRecover s
  // of calm swimming below skimMinSpeed (one of each).
  skimSurfaceTol: 0.3, // a skim starts only with the feet within this of the surface (a submerged body swims up)
  skimFollowSlope: 0.2, // the skim follows the surface up to this slope; steeper drops go airborne (waterfalls)
  swimRecover: 0.5,
  swimFloat: 0.45, // feet this far below the surface while swimming
  swimReachDown: 1.2,
  swimAccel: 14,
  swimStroke: 0.6, // s between stroke splashes
  swimEnterDepth: 0.6,
  swimExitHysteresis: 0.1,
  waterNoiseMul: 2, // wading / swimming is loud, even when sneaking
  splashWade: 0.3,
  splashSkim: 1,
  splashStroke: 0.35,
  // --- safe ground for hazard returns (the return goes to the shoreline, within safeReturnRadius of the last dry pose) ---
  safeNormalY: 0.8, // terrain counts as safe support at or above this ground-normal y
  safeSlopeDrop: 0.5, // … with all five footprint samples within this height of each other
  hazardMarginXZ: 0.5, // the standing body keeps this far from hazard zones sideways
  hazardMarginY: 0.1, // … and this far above them
  safeReturnRadius: 3,
  // --- climbing starts only from the air (user rule): jump onto a climbable face; the ground never climbs ---
  climbMinAirTime: 0.15, // a fall (no jump) must have lasted this long before a climb may attach
  wallRunMinWidth: 1.2, // faces narrower than this (tree trunks, posts) cannot be wall-run
  // --- climbing under a lip ---
  overhangReach: 0.9, // ledge probe height when climbing directly under an overhang (tower roofs)
  // --- landing ---
  hardLandSpeed: 16, // impact above this: 'land' anim for landTime, no speed loss
  landTime: 0.12,
  // --- lock-on strafing ---
  strafeSpeed: 6.5, // run-speed cap while the directive carries faceYaw (not sprinting)
  faceTurnRate: 18,
} as const;

/**
 * Steep-slope slide (plan §2): a body resting on terrain steeper than core's MAX_WALK_SLOPE_DEG is not grounded — it
 * slides down the fall line (mode 'air', anim 'slide'), cannot jump off it and refreshes nothing.
 */
export const STEEP = {
  friction: 0.3, // × g·cos θ against the slide
  drag: 2.5, // 1/s: terminal surface speed = g·(sin θ − friction·cos θ) / drag ≈ 9.2 m/s at 60°, 10.7 at 70°
  steerAccel: 10, // m/s² sideways (across the fall line)
  sideMax: 3, // m/s sideways cap
  noiseSpeed: 3, // sliding faster than this makes run noise (unless the directive is quiet)
  followMaxVy: 18, // m/s: the downward speed may be extended this far to follow the next step's footprint support; more is a real drop
  followMargin: 0.1, // m/s
  graceTicks: 2, // missed contact frames the slide survives while still descending…
  graceGap: 0.25, // …with the support this close below the feet
  boxTol: 0.02, // m: a solid top this close to the feet counts as support even where core reports the terrain
} as const;

export const PLAYER = {
  maxHp: 5,
  /**
   * KILL-EARNED HEART PIPS (the user: "you start with 4 heart pips. When you kill 10 enemies you get another … up to 3
   * additional (7 in total) that encourages more combat"; he picked 10 / 25 / 60). A run starts at `start` pips; the max
   * rises by one (and the new pip is filled) when the run's UNIQUE kills reach each count in `kills`. INTENDED WIRING (no
   * consumer reads this yet): the game counts (one per spawn id; summoned / runtime actors never count) and publishes
   * `GameEvents.maxHealthUp`, and the player's max follows it; see shared/hearts.ts. On the journey a player who kills everything arrives with 13 kills at the King (15 with the two
   * ambushers the user added), 38 at the Empress, 49 at the Ronin, 66 at the Shogun.
   * `maxHp` above stays 5: it is the pip count every boss row was measured at and what benches mean by "full" until
   * each bench takes its pips as a parameter.
   */
  hearts: { start: 4, max: 7, kills: [10, 25, 60] },
  hitstun: 0.25, // s without control after a hit
  hitstunHeavy: 0.4, // …after a `heavy` hit (shogun strikes always stagger the player)
  hurtInvuln: 0.8, // s of invulnerability after a hit (from the hit)
  hazardDamage: 1, // killVolume / the kill plane: lose this many pips and return to the last safe ground (dead only at 0 HP). WATER NEVER HURTS (user rule): a 'deepWater' zone returns him with NO pip lost (see shared/player.ts)
  hitFlashTime: 0.18,
  regenDelay: 8, // s without damage before regen starts
  regenInterval: 4, // s per pip
  respawnDelay: 1.2,
  checkpointRadius: 3,
} as const;

const D = Math.PI / 180;

export const COMBAT = {
  // --- shadow swipe: starts on attack PRESS ---
  /**
   * Per combo step: startup, active, recovery (s); hit wedge = radius (m) from the chest, total `arcDeg`, ± halfHeight (m);
   * `tiltDeg` = visual tilt of the swipe plane (event planeNormal) — hit tests always use the horizontal wedge;
   * damage; poise = MechanicsHitInfo.poiseDamage (only shoguns have poise); knockback (m/s); step = forward speed set at
   * the start. The finisher is `heavy` (staggers ninjas). Even comboIndex sweeps right-handed about planeNormal, odd back.
   */
  swipes: [
    { startup: 0.06, active: 0.08, recovery: 0.16, radius: 2.1, arcDeg: 140, halfHeight: 1.0, tiltDeg: 20, damage: 10, poise: 8, knockback: 3, step: 9, heavy: false },
    { startup: 0.06, active: 0.08, recovery: 0.18, radius: 2.1, arcDeg: 140, halfHeight: 1.0, tiltDeg: -20, damage: 10, poise: 8, knockback: 3, step: 9, heavy: false },
    { startup: 0.12, active: 0.1, recovery: 0.28, radius: 2.5, arcDeg: 110, halfHeight: 1.3, tiltDeg: 75, damage: 14, poise: 16, knockback: 9, step: 8, heavy: true },
  ],
  /**
   * SPRINT ATTACK (a base move): attack while sprinting on the ground → a lunging slash that PUSHES the target back
   * along the player's heading. Committed: one front-loaded step (the carried sprint decays into it), then planted
   * through a long recovery; it ends the sprint, never chains into the combo and is never "timed". Not the Rush
   * ability (V): that is a 7 m dash THROUGH enemies with armour-piercing poise and a cooldown.
   */
  sprintAttack: {
    minSprint: 0.25, // s of continuous sprint (motor.sprinting, grounded, speed ≥ minSpeed) before attack is this move
    minSpeed: 10,
    startup: 0.1,
    active: 0.1,
    recovery: 0.42, // planted; + whiffRecoverExtra and the whiff dodge lock on a miss
    recoveryHit: 0.28, // planted recovery when the slash CONNECTED (a dodge may cancel from here on); a miss pays the full `recovery` + whiff costs. No dodge before the active frames end, hit or miss.
    travel: 2.8, // m covered from the press to the plant (strike distance kept from a soft / locked target)
    radius: 2.6,
    arcDeg: 100,
    halfHeight: 1.1,
    damage: 12,
    poise: 14,
    knockback: 4.5, // m/s along the player's HEADING (not radial): ≈ 0.8 m of push on a blade, so the target stays in reach of the linked light (was 9 / ≈ 1.8 m: the opener pushed its own follow-up out of range); heavies / bosses barely move
    lift: 0.15,
    heavy: false, // a flinch + the push; it does not stagger
  },
  /**
   * SLIDE ATTACK (a base move): attack during a slide → a low sweeping cut at the legs. Light enemies are KNOCKED
   * DOWN (KNOCKDOWN below); heavies buckle briefly; bosses take poise damage only. One per slide; it ends the slide.
   */
  slideAttack: {
    minSlideTime: 0.1, // s in the motor's slide mode (a real slide: sprint entry) and still ≥ minSpeed
    minSpeed: 7,
    startup: 0.06,
    active: 0.12,
    recovery: 0.45, // rising from the slide, planted; + the whiff costs on a miss
    carry: 0.4, // fraction of start-up + active during which the slide's momentum carries the body, then it brakes
    radius: 2.4,
    arcDeg: 200,
    yMax: 0.9, // m above the player's feet: the cut only reaches bodies whose feet are within stepHeight of his
    damage: 8,
    poise: 25,
    knockback: 2,
    heavy: false,
  },
  comboChainFrom: 0.16, // s into a swipe (= end of the first two swipes' active frames) from which a buffered press chains the next step, cancelling recovery
  comboReset: 0.45, // s after a swipe ends before the combo index returns to 0
  attackBuffer: 0.15,
  swipeMoveScale: 0.6, // ground control during a swipe (air control unchanged)
  airSwipe: { startup: 0.05, active: 0.09, recovery: 0.16, radius: 2.2, arcDeg: 200, halfHeight: 1.3, tiltDeg: 0, damage: 10, poise: 8, knockback: 4.5, gravityScale: 0.5, pogoVy: 6.5, perAirtime: 2 },
  // --- circular charge attack: keep attack held ---
  chargeHold: 0.3, // s held (from press) before chargeWindup begins — contract's CHARGE_HOLD
  chargeFull: 1.0, // s held for charge = 1
  chargeMoveSpeed: 1.0, // m/s (was 1.4: "a bit too fast … cartoonish"): the slow, deliberate step while holding the charge pose — from the first charge frame until release, at any charge level (≈ 30 % of walkSpeed: a weighty, deliberate step); stick-driven only, any direction, facing the camera / lock target
  chargeStepAccel: 30, // m/s²: reach / leave that step speed crisply (a step, not a drift); entering a charge at speed brakes at combat's chargeBrake
  spin: { active: 0.25, recovery: 0.3, cancelFrom: 0.12, radiusMin: 3.0, radiusMax: 3.8, halfHeight: 1.1, damageMin: 20, damageMax: 30 /* two light swings, three at full charge (user: "make it the damage of 2 attacks, and can charge to 3x"; was 22 … 40): its stagger is its worth */, poiseMin: 30, poiseMax: 55, knockback: 11, heavyFrom: 0.5, speedMin: 4.5, speedMax: 8, gravityScale: 0.2 },
  // --- soft targeting (no lock needed): swipes turn toward and step up to the CLOSEST enemy in reach, all round him (combat/autoTarget.ts); the two numbers below are the assist ahead of the look ---
  softRange: 3.6, // = how far the first swipe's step can actually reach from rest (a swipe never turns toward a target it cannot hit)
  softHalfAngle: 45 * D, // around the CAMERA's look at the press: the assist when nobody is in reach (user, later: "make your attacks auto lock on the closest enemy"; before: "attack in the direction you are looking/clicking"). A live lock still wins.
  /**
   * FOOTWORK (user: "the extra steps during combat are also a bit too much … crabwalking"): one decisive
   * displacement per attack, and none when it is not needed.
   *  - a swipe whose target is already within `stepSkipGap` of strike distance does NOT step (planted from frame 0);
   *  - otherwise ONE lunge closes the gap, at most `swipeLungeMax[i]` m; with no target it steps `swipeStepFree[i]` m;
   *  - no per-frame pull toward a target outside that step, in any action;
   *  - LOCK-ON does not make the body strafe: combat sends `faceYaw` only while an attack / charge / throw action
   *    runs and for `lockFaceHold` s after it; otherwise the body faces where it moves (the camera still frames the
   *    target, and every attack snaps to face it on its first frame).
   */
  stepSkipGap: 0.35, // m beyond strikeDistance inside which a swipe plants without stepping
  swipeLungeMax: [1.6, 1.2, 1.8], // m per combo step toward a soft / locked target
  swipeStepFree: [0.5, 0.4, 0.8], // m per combo step with no target (was ≈ 1.26 m for swipe 1)
  lockFaceHold: 0.35, // s after an attack action ends that the body still faces the lock target
  strikeDistance: 1.3, // the swipe step stops this far (surface to surface) from the soft / locked target
  // --- lock-on (Q / middle mouse toggles) ---
  lockRange: 40, // Q acquires within this 3D distance — covers the archers' 40 m band (ARCHER.maxRange)
  lockBreakRange: 46, // an acquired lock is kept out to here (hysteresis)
  lockMaxAngle: 30 * D, // candidate must be within this angle of the camera's view direction
  lockLoseSight: 2, // s without line of sight before the lock drops
  lockRetargetRange: 10, // when the locked target dies, jump to the best target within this range (else unlock)
  // --- shuriken (E): thrown from the chest toward the lock / auto-target, else the point under the screen centre ---
  shurikenMax: 5, // the hand a player has unless the game says otherwise: every bench and every recorded fight is fought with it
  shurikenStart: 3, // at the start of a run on a map that hides more (game/finds.ts); each find raises it by one, up to shurikenCeiling
  shurikenCeiling: 7, // with all four hidden finds
  shurikenRegen: 2.5, // s per shuriken while below max
  throwStartup: 0.1, // press → release of the shuriken
  throwCooldown: 0.3, // minimum time between throws
  throwAnimTime: 0.45, // length of the 'throw' anim override (upper body; never slows the run)
  shurikenSpeed: 38,
  shurikenGravity: 6, // after shurikenFlatTime
  shurikenFlatTime: 0.35,
  shurikenLife: 1.6,
  shurikenDamage: 8,
  shurikenPoise: 2,
  shurikenSneakMul: 2, // vs an unaware target
  shurikenStuckTime: 4,
  shurikenRadius: 0.18,
  aimRange: 60, // camera ray length for the aim point
  // AUTO-TARGET (user: "shuriken and fireball should auto lock on the enemy in your line of sight with some margin of
  // error, if no good candidate is found, it should then auto lock on the nearest valid enemy instead"): with no
  // lock-on, a throw / Fire bolt goes (1) to the valid hostile closest to the aim ray within the AIM cone, else (2) to
  // the NEAREST valid hostile ON SCREEN (in the camera's frame: throwAutoScreenDegX / Y; never someone behind the
  // camera). Valid = alive, visible from the chest, in range. ONE pick and ONE range for both weapons, so the HUD
  // mark is who E and R hit. Sticky inside a tier (throwAutoSwitch). See shared/targeting.ts pickThrowTarget.
  throwAimConeDeg: 9, // tier 1: half-angle around the aim ray (3D, from the camera)…
  throwAimMargin: 1.2, // …plus this many metres of margin at the target's distance (atan(margin / distance)): near enemies need no pixel aim
  throwAimMaxDeg: 25, // …capped here
  throwAimStickyDeg: 1.2, // tier 1 stickiness deadband: added to both angles before the throwAutoSwitch ratio, so two enemies a degree apart do not trade the pick every frame
  throwAutoScreenDegX: 50.9, // tier 2 "on screen" when the view does not say how it projects: the HUD projector's own horizontal bound (± 1.2 NDC) at a 60° vertical FOV and 16:9…
  throwAutoScreenDegY: 34.7, // …and its vertical bound. With `fovY` / `aspect` on the view the picker uses the real bounds (a 4:3 window is 42.7° wide, 21:9 is 58.3°)
  throwAutoRange: 24, // m — ONE range for the shuriken and Fire (was 20 for the shuriken and Fire's 26 m flight range for Fire: two picks meant the HUD mark could name one enemy while R hit another). The player's shuriken reaches about 40 m (throwLife), Fire bursts at 26 m, so a led target at 24 m is still reached
  throwLife: 1.05, // s the PLAYER's thrown shuriken can hit (63 ticks, 39.9 m straight-line): 40.25 m on level ground, 38.25 m from 15 m up (was shurikenLife's 1.6 s, about 61 m: past any answer). Then it drops and sticks in the ground. Enemies' shurikens (shurikenLife) and Fire (its range) are not touched by it
  throwAutoConeDeg: 65, // tier 2: half-angle around the camera heading (horizontal)
  throwAutoSwitch: 0.75, // a new candidate must score below this fraction of the current pick's score to replace it
  throwAutoUnawareDeg: 8, // an enemy that has not noticed the player is auto-targeted only within this angle of the crosshair: a throw aimed past a patrol flies where it is aimed (distraction), and the first stealth shot is deliberate
  throwLeadSpeedCap: 9, // m/s of the target's velocity that the throw leads (a sprinting target can out-run it)
  aimAssistAngle: 4 * D, // an enemy within this angle of the camera ray is aimed at directly (chest)
  // --- assassination (E, or attack, when the prompt shows) ---
  assassinBehindRange: 2.2, // horizontal distance between the two feet positions
  assassinBehindHalfAngle: 70 * D, // attacker inside this cone around the target's BACK direction
  assassinLevelTolerance: 1.0, // |Δy| of the feet for 'behind'
  assassinAboveRadius: 2.5, // horizontal distance for a plunge
  assassinAboveMin: 0.6, // attacker feet at least this far above the target's head…
  assassinAboveMax: 8, // …and at most this far
  assassinPlungeSpeed: 22,
  assassinPlungeMaxTime: 0.7,
  assassinTime: 0.6, // s, attacker ROOTED + invulnerable after the strike
  assassinDamage: 9999,
  assassinPoise: 55, // poise damage of the assassination hit (matters only for a shogun ambush follow-up)
  assassinKnockback: 1,
} as const;

/** Hit-stop + shake per hit kind (deliverHit emits them). scale/duration feed `timeScale`, trauma feeds `shake`. */
/**
 * DROP ATTACK (plan §10.4): attack while falling from height dives onto the ground below. The direct hit and the
 * shockwave grow with the height fallen DURING THE DIVE; a dive that hits nobody costs a long landing.
 */
export const DROP = {
  minHeight: 2.5, // m of air under the feet needed to start a dive…
  kickWindow: 0.45, // …or any height ≥ kickMinHeight within this long after a wall kick
  kickMinHeight: 1.5,
  launchRise: 2.0, // m: otherwise the airtime must have begun from a surface at least this far above the landing surface (a plain jump / double jump from the same level never dives)
  diveSpeed: 26, // m/s downward, reached at once (the dive is committed: no steering, no cancel)
  aimRadius: 4, // a hostile within this horizontal distance of the point below the player pulls the dive onto it…
  aimMaxAngleDeg: 55, // …if it lies within this angle of straight down
  startup: 0.08, // hang before the dive (the tell: 'dropAttack' starts, the landing ring appears)
  directRadius: 1.3, // the hit under the blade
  directDamageMin: 20, // at minHeight
  directDamageMax: 40, // at fullHeight and above
  directPoiseMin: 30,
  directPoiseMax: 60, // from fullHeight it breaks a heavy samurai's poise outright
  waveRadiusMin: 2.5,
  waveRadiusMax: 3.6,
  waveDamageMin: 6,
  waveDamageMax: 12, // light: flinches blades, knocks them back, never interrupts a committed strike
  waveKnockback: 7,
  fullHeight: 6.4, // m of fall (start − landing SURFACE) at which damage / poise / radius reach their max. Measured (4-squad, real kit): at 6.4 a true 4 m dive deals ≈ 27.7, so dive + one timed swipe kills a 40 HP blade; 5 made the skilled opener 1.3 s slower; 8 left roof-height dives short
  landHit: 0.25, // landing recovery after a dive that damaged someone (then swipe / dodge as usual)
  landMiss: 0.55, // after a dive that hit nobody: rooted, no dodge for landMissLock
  landMissLock: 0.2, // (0.3 left 7 escape frames beside a fresh blade wind-up; 0.2 leaves 13)
  landGraze: 0.4, // landing recovery when only the shockwave connected: no free combo step
  noise: 12, // m: a drop attack is loud
} as const;

export const FEEL = {
  swipe: { scale: 0.1, duration: 0.05, trauma: 0.15 },
  spin: { scale: 0.05, duration: 0.09, trauma: 0.35 },
  shuriken: { scale: 1, duration: 0, trauma: 0.05 },
  assassination: { scale: 0.15, duration: 0.18, trauma: 0.3 },
  finisher: { scale: 0.12, duration: 0.2, trauma: 0.4 }, // the ink execution on a finishable enemy (HitKind 'finisher' once the contract has it)
  enemySlash: { scale: 0.1, duration: 0.1, trauma: 0.35 },
  enemyShuriken: { scale: 0.3, duration: 0.06, trauma: 0.25 },
  enemyArrow: { scale: 0.3, duration: 0.07, trauma: 0.3 }, // an archer's arrow (HitKind 'enemyArrow' once the contract has it)
  drop: { scale: 0.08, duration: 0.12, trauma: 0.5 }, // the drop attack's direct hit
  // --- §11 abilities and bosses (HitKinds 'rush' / 'fire' / 'enemyRush' / 'enemyFire' once the contract has them) ---
  rush: { scale: 0.1, duration: 0.1, trauma: 0.45 }, // the player's Rush dash-strike
  fire: { scale: 0.6, duration: 0.03, trauma: 0.15 }, // ink fire: burst and burning ticks (light)
  enemyRush: { scale: 0.15, duration: 0.12, trauma: 0.7 }, // a boss's charge / rush connecting
  enemyFire: { scale: 0.5, duration: 0.05, trauma: 0.35 }, // a boss's fire on the player
  sprintSlash: { scale: 0.08, duration: 0.07, trauma: 0.3 }, // the base sprint attack (HitKind 'sprintSlash' once the contract has it)
  legSweep: { scale: 0.08, duration: 0.09, trauma: 0.3 }, // the slide attack's leg cut ('legSweep')
  heavy: { scale: 0.05, duration: 0.11, trauma: 0.45 }, // the HEAVY stroke (right click; HitKind 'heavy' once the contract has it)
  launcher: { scale: 0.06, duration: 0.1, trauma: 0.4 }, // light-light-heavy: the rising cut ('launcher')
  shogunHeavy: { scale: 0.05, duration: 0.14, trauma: 0.7 },
  hazard: { scale: 1, duration: 0, trauma: 0.3 },
  perfectDodge: { scale: 0.35, duration: 0.25, trauma: 0 },
} as const;

export const STEALTH = {
  // noise radius (m) the player emits; enemies inside it hear the player (no line of sight needed)
  noiseSneak: 0,
  noiseWalk: 3,
  noiseRun: 7,
  noiseSprint: 10,
  noiseLand: 8, // one step, landing impact > noiseLandSpeed
  noiseLandSpeed: 14,
  noiseAttack: 7,
  noiseImpact: 9, // shuriken hitting a solid: distraction at the impact point
  // vision
  shadowRangeMul: 0.55, // target inside a 'shadow' zone
  sneakDetectMul: 0.5, // detection meter fills at this rate vs a sneaking target
  hiddenRevealRange: 2.5, // a hidden player is still seen in the cone within this distance
  // 'thicket' zones (dense bamboo / undergrowth): the player inside one is hidden whether sneaking or not (perception.ts
  // concealment()); attacking, throwing or being hit inside it gives the position away for thicketRevealTime.
  thicketRevealTime: 1.5,
  noiseThicketSprint: 13, // sprinting through a thicket rustles: louder than an open sprint (noiseSprint)
  noiseThicketRun: 7, // running rustles like an open run; walking and sneaking stay as quiet as in the open
  // DENSE growth (shared/growth.ts denseDepth > 0; user: "slow walking movement too through thick bamboo, but you can use
  // stealth effectively in it"): how far off he is seen (in the viewer's cone, with a clear line) by his gait, and how far
  // a run or a roll is heard. Walking and sneaking keep noiseWalk / noiseSneak; an attack, a throw or a hit taken reveals
  // him for thicketRevealTime, as in a thicket.
  dense: { seenSneak: 2.5, seenWalk: 6, seenRun: 12, noiseRun: 12 },
} as const;

export const NINJA = {
  hp: 40, // a 3-hit combo (34) leaves a sliver and the finisher knocks the ninja away; a full-charge spin (30) leaves one light swing (10); five shurikens; assassinations always kill
  patrolSpeed: 2.2,
  investigateSpeed: 3.5,
  chaseSpeed: 7.5, // slower than the player's run (8.5): you can always disengage
  accel: 40,
  turnRate: 10,
  jumpSpeed: 11.5, // apex ≈ 1.97 m at 60 Hz: obstacles up to jumpArc(jumpSpeed, false).apex − 0.15 (≈ 1.8 m) are jumped, taller ones are walked around
  // vision cone (perception.ts VisionParams)
  visionRange: 16,
  visionRangeAlert: 24,
  visionHalfAngleDeg: 50, // horizontal, around yaw
  visionUpDeg: 30, // a target higher than this elevation angle is not seen (perches, rooftops)
  visionDownDeg: 60,
  eyeHeight: 1.55,
  detectTimeNear: 0.25, // s of clear sight to go alert at ≤ detectNearDist
  detectTimeFar: 1.0, // …at visionRange
  detectNearDist: 5,
  detectDrain: 0.4, // meter/s when not seen
  suspiciousAt: 0.35, // meter value that flips unaware → suspicious
  suspiciousTime: 3,
  shoutDelay: 0.5, // s between going alert and alerting the group (kill the spotter first = no alarm)
  groupAlertRange: 28,
  loseSightTime: 2.5, // alert → searching
  searchTime: 5, // searching → unaware (returns to post)
  meleeRange: 1.9, // starts a slash when the player is this close (surface to surface ≈ 1.2)
  slashTelegraph: 0.42,
  slashLunge: 9,
  slashLungeTime: 0.12,
  slashActive: 0.1,
  slashRadius: 2.0,
  slashArcDeg: 110,
  slashHalfHeight: 1.0,
  slashDamage: 1,
  slashKnockback: 7,
  slashRecover: 0.5,
  throwRangeMin: 8,
  throwRangeMax: 18,
  throwTelegraph: 0.45,
  throwCooldownMin: 2.2,
  throwCooldownMax: 3.4,
  shurikenSpeed: 22,
  shurikenGravity: 0, // enemy shurikens fly flat: they are aimed at the chest with no lead, so strafing or a dodge avoids them
  shurikenDamage: 1,
  throwRelease: 0.15, // length of the 'throw' release pose after the telegraph
  throwHoldMax: 2.5, // s a thrower keeps its token while it has no line of sight
  trackGrace: 0.6, // s an alert ninja keeps heading for the player's last OBSERVED position (it may extrapolate the last observed velocity) before the lose-sight timer starts; it never reads the live position of an unperceived player
  meleeRearm: 0.8, // s before a ninja that just attacked may take a melee token again (rotates attackers)
  hurtTime: 0.2,
  // after a light-hit flinch ends, light hits still damage but do not interrupt for this long (heavy hits always
  // stagger); a light hit during an active flinch does not restart it. Stops a combo from stun-locking a ninja.
  hurtImmunity: 0.5,
  staggerTime: 0.6, // heavy hits
  meleeTokens: 2, // max simultaneous melee attackers per group
  throwTokens: 1,
  ringRadius: 4.5, // waiting attackers hold a ring at least this far from the player, outside sword reach (enemies use max(this, COMBAT.softRange + body radius + margin))
  corpseTime: 3,
} as const;

// ---------------------------------------------------------------------------
// Ninja classes (EnemySpawn.class, plan §4 "Classes"). 'blade' = NINJA as is. A class table holds only what DIFFERS
// from NINJA plus what is new for the class; everything else (vision cone, detection, group alert…) is NINJA's.
// ---------------------------------------------------------------------------
/** Per-spawn variance, all classes: speeds × (1 ± speed), attack cooldowns × (1 ± aggression); see classVariance(). */
export const CLASS_VARIANCE = { speed: 0.08, aggression: 0.15 } as const;

/** 'archer': bow from range, keeps its distance, weak up close. Exists to punish running straight in. */
export const ARCHER = {
  hp: 28, // one star and two cuts (8 + 10 + 10), or the three-cut combo (34); three stars (24) do not kill it (was 20; docs/mechanics/star-guard.md)
  hurtImmunity: 0, // every light hit flinches an archer: get to it and it is yours
  visionRangeAlert: 44, // once ALERT (was 34 for a bow of 30): she sees a little past her reach. Unalerted she notices what she always did (NINJA.visionRange, watchRange)
  visionDownDeg: 70, // perches look down
  chaseSpeed: 6.5, // slower than the player's run (8.5): a runner catches it
  // --- positioning ---
  preferMin: 12, // shoots from inside [preferMin, preferMax]; closer → backs away, further → closes in
  preferMax: 26,
  maxRange: 40, // never draws beyond this. USER: "Reduce to 40 m and increase archer range equally" (the player's shuriken reaches 40 m too; was 30). She still walks in to her band [preferMin, preferMax]
  retreatWithin: 7, // a perceived player this close → break off and reposition (back into the band, or to another perch)
  perchHeight: 2, // standing this far above the player's feet it HOLDS its perch instead of retreating…
  perchBreak: 3.5, // …until the player is on its surface within this distance
  // --- the shot ('shoot' telegraph → arrow) ---
  drawTelegraph: 0.9, // notch + aim, visible the whole time; enemyTelegraph carries this duration
  aimLock: 0.25, // the aim is frozen this long before release: a sidestep, sprint-carve or dodge inside it avoids the arrow
  lead: 0.5, // fraction of the target's PERCEIVED velocity that is led: standing still is hit, steady strafing at run speed grazes, sprinting or changing direction is missed [REFERENCE ONLY since archer v1: the literal rule hit 0 % of moving targets; the archer uses leadSpeedCap / leadJitter]
  // 9 → 13 m/s (above the player's 12.5 m/s sprint): at 9 a sprinter was never hit (0 % at 15 / 25 / 30 m, the aim 2–3.5 m
  // behind him). Measured on flat ground, 40 arrows a cell: a straight sprint is now hit 55 / 33 / 30 %, a gentle 25 m curve
  // 50 / 25 / 23 %; a plain run (8.5 m/s) is unchanged at 68 / 48 / 43 %; a roll on the tell 0–5 %. Still close to immune, and
  // accepted: a zig-zag every 0.5 s (3 %), an 8 m curve, Phase steps. Jitter and aimLock stay: lowering either gives 78–100 %.
  leadSpeedCap: 13, // m/s: the perceived velocity is led up to this speed over aimLock + flight (a walk and a run are hit, a straight sprint is hit about one arrow in three); a climber's vertical speed is led too
  leadJitter: 0.15, // ± fraction of the lead distance per shot (seeded)
  // --- lookout: an unaware archer scans the routes its post watches (EnemySpawn.watch) ---
  watchRange: 32, // m: it sees a player on a watched route this far while unaware
  watchRadius: 6, // m (horizontal) around a watch point that counts as "on the route"
  // A lookout watches ONE direction (the level gives each guarded route its own archer). Measured on single-route posts:
  // 3 / 3.5 s left no sneak window (0 of 6; the wall-base sneak + climb takes 5.3–5.8 s); 6 / 12 shoots a careless
  // run-up ≈ 73 % and lets a sneak timed to the turn through (12 of 12 at 5.5 / 12). Only posts with `watch` scan.
  watchDwell: 12, // s facing its watched route
  postDwell: 6, // s facing its post yaw (looking away from the route): the sneak window
  distractDwell: 6, // s a POSTED lookout keeps looking at a distraction (a thrown shuriken's impact) without walking; measured: at 3.5 s the route is unwatched 3.6 s and a far-side throw opens 0 of 3 routes, at 6 s it is 6.1 s and 2 of 3. A second distraction restarts it once; then one full scan before the next.
  release: 0.2, // release pose after the telegraph
  cooldownMin: 2.2,
  cooldownMax: 3.2,
  shotSpacing: 0.8, // s between two arrows of the same squad arriving at the player
  arrowSpeed: 34,
  arrowFlatTime: 0.25, // then arrowGravity: ≈ 0.7 m drop at 20 m (the archer compensates)
  arrowGravity: 12,
  arrowLife: 1.6,
  arrowRadius: 0.12,
  arrowDamage: 1, // pip; dodgeable (i-frames) and cut by a sword swipe like a shuriken
  // --- cornered (cannot retreat, player within jabRange) ---
  jabRange: 1.6,
  jabTelegraph: 0.6, // 'slash' telegraph
  jabDamage: 1,
  jabRecover: 1.0,
} as const;

/** STRUCK BY A STAR, HE MOVES (docs/mechanics/star-guard.md, starGuard.ts): the rule for every enemy that is no boss, against the player's shuriken alone. */
export const STAR = {
  react: 0.25, // s after a star has struck him within which he begins to move
  guard: 3, // s from the last star that struck him or that he evaded: every further one that finds him free is evaded
  near: 4, // m: thrown from within this he answers in place, he does not leave the sword's reach
  step: 2, // m across the throw's line, at least, where he has the room
  afterSword: 0.5, // s after a hit of the player's sword in which a star still lands
  evade: 0.5, // s: the longest evasion
} as const;

/** 'phantom': vanishes in an ink swipe after spotting the player, re-appears out of view and leaps. Fragile. */
export const PHANTOM = {
  hp: 24,
  hurtImmunity: 0,
  firstVanishDelay: 0.6, // s after going alert before the first vanish
  vanishTime: 0.35, // teleport 'vanish' event duration; presence 1 → 0; hittable while presence ≥ hittablePresence
  unseenTime: 0.5, // fully gone (no body, no hits, no separation)
  // the appear point: on standable ground or a solid top, body volume free, not in a hazard, a clear line to the
  // player's chest, and OUT OF VIEW — outside ± appearViewHalfDeg of the player's camera yaw, or occluded from the
  // camera, or at least appearAboveMin above the player's feet (see perception.ts inPlayerView)
  appearDistMin: 4.5, // m from the player's perceived position
  appearDistMax: 7.5,
  appearViewHalfDeg: 60,
  appearAboveMin: 2,
  appearTell: 0.5, // ≥ 0.4: teleport 'appear' event (ink-swipe portal at `to`) lasts this long BEFORE the leap; presence 0 → 1 over it
  hittablePresence: 0.5,
  // the leap out of the portal ('leap' telegraph of appearTell + leapTime, started with the portal)
  leapTime: 0.3,
  leapSpeedMax: 24, // covers appearDistMax − strikeRadius in leapTime
  strikeRadius: 2.0,
  strikeArcDeg: 120,
  strikeHalfHeight: 1.2,
  strikeDamage: 1,
  strikeKnockback: 8,
  recover: 1.1, // on the ground, open: the punish window
  cooldown: 5, // before the next vanish; meanwhile it keeps to the squad's ring and does not melee
  fallback: 'blade' as const, // no valid appear point within cooldown + this many tries → fights as a blade until one exists
  maxTries: 3,
  /**
   * THE SNOW ASSASSIN (user, launch day: "can we make these assassins all white ninjas, as stronger variants of the
   * ninjas with the phase ability?"): a phantom spawned with `ambush` (the journey's leg-4 forest; CharacterView
   * .snowAssassin). STRONGER = TOUGHER AND MORE OFTEN, never harder-hitting or harder to read: its strike stays
   * `strikeDamage` (three assassins must never kill from full health before the player can act), and `appearTell`,
   * the leap, `recover` (the punish window), the 0.25 s strike spacing, the ambush leash and the found-first kill are
   * the plain phantom's. Measured on main's forest (boss coder, four bots, seeds 1–20, health {24, 36} × cooldown
   * {5, 3.5, 2.5}): at 36 / 2.5 the average bot loses 0.55 pips per walk (0.25 at 24 / 5), 0 deaths in every cell,
   * worst single ambush ≤ 2 pips, the sprinter unchanged; hits to kill go from 3 light / 3 shurikens to 4 / 5.
   */
  snow: {
    hp: 36,
    cooldown: 2.5,
  },
} as const;

/**
 * 'heavy': the blue-armoured samurai with a two-handed katana who guards fort fronts (plan §10.2). Slow, armoured,
 * poise-based like a small shogun: light hits never flinch it; it staggers only when its poise breaks. Every attack
 * costs 2 pips and is slow and readable. No blocking: armour and poise instead.
 */
export const HEAVY = {
  radius: 0.5, // body (BODY_SIZE has no entry for it: the heavy's bounds() uses these)
  height: 2.05,
  hp: 180,
  damageTaken: 0.6, // armour: a 3-hit combo deals 20, a full spin 18
  shurikenTaken: 0.3, // shurikens are chip damage only
  staggeredTaken: 1.5, // while poise-broken: × 1.5 on top of the armour (a combo deals 30.6, a full spin 27)
  poise: 60, // swipes 8 / 8 / 16, a full spin 55 (a spin after one combo breaks it), assassination 55
  poiseRegen: 10, // per s after poiseRegenDelay
  poiseRegenDelay: 2.5,
  staggerTime: 1.6, // poise break: open, hittable, cannot act
  walkSpeed: 3.2, // it never runs: disengage at will
  turnRate: 3.5, // rad/s — slow to turn: get behind it
  turnRateWindup: 1.2, // it barely tracks during a wind-up: sidestep the committed strike
  cleaveTurnRate: 0.5, // the narrow cleave tracks even less: a plain sidestep at run speed beats it
  /**
   * ESCORT mode — a heavy samurai whose squad has a living BOSS (the Dragon Empress's two guards; user: "Has 2 heavy
   * guards with the 2 hand katanas that fight with her"). Bodyguards, not a second and third boss: measured with two
   * full heavies a decent player won 3 of 20 (guards crowded him inside her burning ground). An escort
   *  - holds `holdMin`–`holdMax` m from the player while it has no melee token (never closer than `crowdMin` then),
   *    preferring the side between the player and the boss;
   *  - never walks into burning ground and walks out of it when lit under it (fire does not hurt it, but its body
   *    must not close the player's way out);
   *  - after its strike's recovery gives the token back and keeps off for `tokenRest` s;
   *  - keeps `fireClear` m from a player who stands in enemy fire (so he can always step out of it).
   * FOOTWORK ONLY: an escort is a FULL heavy (same HP, poise and 2-pip strikes — captain's ruling). Weaker escort
   * stats or a late second guard are measured fallbacks, not applied. A heavy with no boss in its squad (the
   * temple gate) behaves as before.
   */
  escort: { holdMin: 5, holdMax: 6.5, crowdMin: 3, tokenRest: 2.5, fireClear: 2 }, // tokenRest 1.5 → 2.5: measured with the Empress (20 seeds: skilled 55 % → 85–90 %); 3.5 and 5 were no better
  visionRange: 14,
  visionRangeAlert: 22,
  guardLeash: 14, // m from its post; beyond it walks back
  // --- attacks (each: telegraph kind, wind-up, active, recovery; all 2 pips) ---
  damage: 2,
  cleave: { telegraph: 0.8, active: 0.12, recover: 1.3, range: 3.4, halfWidth: 0.7, knockback: 6 }, // 'slam': overhead, a narrow line — sidestep; the longest punish window
  sweep: { telegraph: 0.7, active: 0.14, recover: 1.0, radius: 3.2, arcDeg: 170, halfHeight: 0.9, knockback: 9 }, // 'sweep': wide and waist-high — roll through it or jump it
  thrust: { telegraph: 0.6, active: 0.2, recover: 1.1, lunge: 5, reach: 1.2, halfWidth: 0.55, knockback: 8, minRange: 3.5, maxRange: 7 }, // 'thrust': a lunge down a line at a player who keeps away
  attackCooldown: 0.9, // s between the end of one recovery and the next wind-up
  // --- anti-spam: light hits taken inside spamWindow without a poise break → a shove ---
  spamHits: 3,
  spamWindow: 1.6,
  shove: { telegraph: 0.33, active: 0.1, recover: 0.5, radius: 2.0, arcDeg: 150, damage: 0, knockback: 12, stun: 0.35 }, // 'slash' tell; no damage, but it throws the player back and opens the next attack
  assassinable: true, // unaware, from behind while sneaking or by a plunge: dies like any ninja
} as const;

export const SHOGUN = {
  hp: 480,
  damageTakenMul: 0.35,
  shurikenTakenMul: 0.4,
  ambushDamageFrac: 0.3, // an assassination on an unengaged shogun deals this fraction of max HP, once
  knockbackTakenMul: 0.15,
  walkSpeed: 2.6,
  turnRate: 2.6, // rad/s while approaching (get behind him for a free window)
  windupTurnRate: 1.2, // rad/s tracking during a telegraph; yaw is locked while active
  poise: 140, // shoguns stagger ONLY when poise breaks; poise damage arrives as MechanicsHitInfo.poiseDamage
  poiseRegen: 12, // per s after poiseRegenDelay
  poiseRegenDelay: 2,
  staggerTime: 1.8,
  staggerDamageMul: 1.5,
  phase2At: 0.6,
  phase3At: 0.3,
  enrageTelegraphMul: 0.8,
  engageRange: 18,
  // dormant vision (canSee): he notices a player inside the courtyard within engageRange
  visionHalfAngleDeg: 70,
  visionUpDeg: 45,
  visionDownDeg: 60,
  eyeHeight: 2.5,
  stopDistance: 2.55, // he stops walking this close to the player (centre to centre)
  walkHalfAngleDeg: 60, // he only walks while the player is within this angle of his facing; otherwise he turns in place
  maxTargetHeight: 2, // he does not start ground attacks on a player whose feet are higher than this above his (anti-air answers that)
  ambushStagger: 1, // s staggered by the one-time ambush
  roarTime: 1,
  roarTrauma: 0.6,
  leashTime: 6, // s the player may be dead / outside the courtyard before he walks back
  /** Horizontal katana sweep: wedge in front, only `bandHeight` tall from his feet → jump over it or roll through. */
  sweep: {
    telegraph: 0.7, active: 0.16, recover: 0.9, radius: 4.4, arcDeg: 160, bandHeight: 1.1, damage: 1, knockback: 11, range: 3.8,
    // phase 2+: after a sweep's strike, with the player still in range and cone, he chains a mirrored second sweep.
    // chainTelegraph must stay ≥ jump airtime − active (≈ 0.53 s) so the second sweep can be jumped as well.
    chainChance: 0.5, chainTelegraph: 0.6,
  },
  /** Overhead slam: sphere `radius` centred `reach` m in front, then a ground shockwave ring expanding from that point. */
  slam: { telegraph: 0.9, active: 0.12, recover: 1.8, reach: 2.6, radius: 2.8, damage: 1, damageEnraged: 2 /* slam damage in phase 3, by the phase snapshotted at the telegraph */, knockback: 9, range: 3.4, halfAngleDeg: 60, trauma: 0.55, secondRingDelay: 0.4, waveSpeed: 12, waveRange: 9, waveBand: 0.7, waveThickness: 0.8, waveDamage: 1 },
  /** Lunge: dashes along his yaw; capsule of `radius` from his chest to `reach` m ahead. Hitting a wall stuns him. */
  // rangeMax ≈ dashSpeed × dashTime + reach (6.75 + 2.6): he only thrusts when the dash can actually arrive.
  thrust: { telegraph: 0.55, dashSpeed: 15, dashTime: 0.45, recover: 0.8, wallStun: 1.2, reach: 2.6, radius: 1.2, damage: 2, knockback: 13, rangeMin: 5, rangeMax: 9, halfAngleDeg: 20 },
  /** Anti-air slash (enemyTelegraph kind 'slash'): sphere above his head against a player overhead / on his shoulders. */
  upSlash: { telegraph: 0.4, active: 0.12, recover: 0.7, radius: 3.4, lift: 3.2, damage: 1, knockback: 10 },
} as const;

/**
 * Traversal envelope derived from MOVE (world design must stay inside the `safe*` values; tests in
 * src/mechanics/shared/shared.test.ts keep the measured ones honest against the discrete 60 Hz integration).
 */
export const REACH = {
  autoStep: 0.4, // walked up without jumping
  vault: 1.25, // vaulted at speed
  jumpHeight: 2.2, // single jump apex
  doubleJumpHeight: 3.8, // jump + double jump at the apex
  safeStep: 1.7, // design ledge height for a single jump (feet land on top)
  safeDoubleStep: 3.2,
  ledgeGrabStep: 3.6, // single jump + ledge grab (hands reach body top + 0.45)
  wallRunUpStep: 4.5, // run straight up a wall + ledge grab, no climbable face needed
  runGap: 5.6, // flat gap cleared by a run jump (8.5 m/s)
  sprintGap: 8.2,
  safeRunGap: 4.5,
  safeSprintGap: 7,
  safeDoubleGap: 11, // sprint + double jump
  safeWallRunGap: 8, // gap crossed running along a wall
  shaftMinWidth: 2, // wall-jump shaft inner width range
  shaftMaxWidth: 4.5,
  slideClearance: 1.15, // min tunnel height (CROUCH_HEIGHT = 1.05)
  standClearance: 1.9,
  walkSlopeDeg: 35, // design slopes at or below this (physics blocks above MAX_WALK_SLOPE_DEG = 50)
} as const;

// ---------------------------------------------------------------------------
// THE RUN (plan §11): abilities, fire, the bandit grunt and the four bosses. First numbers from the design; each
// module measures and proposes changes (bots: mash loses, "decent" and "skilled" targets in §11.4).
// ---------------------------------------------------------------------------

/**
 * The player's boss abilities (combat), as the USER specified them: "bandit king -> berserk (x) … invincible for 5
 * seconds with a 30 second cool down · Dragon empress -> fire attacks (r) … AoE and push back. Three charges, slower
 * refill than shuriken · Shadow Ronin -> warp (f) … warp in the direction you push, up to 2 warps with a small cool
 * down (10 seconds)" — then: "lets call warp -> phase" (see `phase`). Keys: ability1 = X, ability2 = R, ability3 = F.
 * AbilityId 'berserk' | 'fire' | 'phase'.
 */
export const ABILITY = {
  berserk: {
    duration: 5, // s INVINCIBLE: no damage, no hitstun, no knockback, no stagger, no burn ticks; hits on him "deflect"
    cooldown: 30, // s, counted from when the EFFECT ENDS (a 35 s cycle; also when death or a respawn cuts the effect short). Measured: counted from the press, a masher who survived to 30 s cast a second Berserk inside one gauntlet and every winning run had two. AbilityView.active shows the 5 s, cooldown the rest
    damageMul: 1, // no damage boost per hit
    attackRate: 2, // user: "Berserk should also up your rate of attack by double" · scope answered 17:27: "Also throws and Fire" — while Berserk is active every timed part of an ATTACK runs at this rate: melee swings (start-up, active, recovery, the heavy's charge time), the shuriken throw's wind-up and recovery, the Fire cast's start-up and cooldown between casts, and Fire's hold-to-charge times (level 2 at 0.5 s, level 3 at 0.875 s). Damage per hit unchanged; the input buffer stays in real seconds; shuriken and Fire charge REFILL rates, dodges and movement are not sped up
    hazardReturn: true, // deep water / kill plane still return him to safe ground — without costing a pip
  },
  fire: {
    charges: 3,
    recharge: 7, // s per charge, one at a time (shurikens: 2.5 s)
    startup: 0.15, // press → the fireball leaves the hand (anim 'cast'); upper body only, never slows the run
    cooldown: 0.5, // s between casts
    boltSpeed: 24, // m/s, flat like a shuriken's first stretch; auto-aimed exactly like a shuriken (pickThrowTarget, lead)
    boltRadius: 0.3,
    range: 26, // m: bursts on the first solid, hostile body or the ground — or in the air at this range
    burstRadius: 3.5, // m, needs a clear line from the burst point
    castBreakWeight: 2, // a DIRECT Fire hit counts as this many shurikens toward a casting boss's cast-break count (the Empress, the Shogun master); splash and burn ticks count 0
    damage: 18, // the DIRECT hit (HitKind 'fire', `thrown`); not `heavy`
    poise: 25,
    splashDamage: 18, // everyone else in the burst (`splash`). MEASURED on 45 carry-over gauntlets (SPAM + all three): 11 / 15 → 21 clears, 18 / 25 → 15 clears (the gate: ≤ one third). A weaker splash leaves half-dead blades standing round a masher; the full burst does not help him. Kept as its own key so the direct hit and the splash can differ later
    splashPoise: 25,
    knockback: 10, // m/s radially away from the burst point: the push-back
    lift: 0.25,
    selfSafe: true, // never hurts or pushes the player
    burn: 0, // s of burning ground left behind: none (area denial is the Empress's and the Shogun's)
    // HOLD TO CHARGE (user: "if you hold down the key, after a second it charges up - you can use up to 3 charges to
    // get a larger area of effect and damage"). Released before levelTimes[0] = a tap (level 1, the numbers above).
    // Held: level 2 at levelTimes[0], level 3 at levelTimes[1], never past the charges he owns; charges are spent on
    // RELEASE; a dodge, a stagger or death cancels the cast and spends nothing. While holding: upper body only,
    // movement capped at holdSpeedMul × run speed, no sprint. One bolt leaves on release (or `startup` after the
    // press, whichever is later).
    levelTimes: [1.0, 1.75], // s held → level 2, level 3
    holdSpeedMul: 0.55,
    levels: [
      { charges: 1, burstRadius: 3.5, damage: 18, splashDamage: 18, poise: 25, splashPoise: 25, castBreakWeight: 2, knockback: 10 },
      { charges: 2, burstRadius: 5.0, damage: 32, splashDamage: 26, poise: 45, splashPoise: 35, castBreakWeight: 3, knockback: 12 },
      { charges: 3, burstRadius: 6.5, damage: 48, splashDamage: 36, poise: 70, splashPoise: 50, castBreakWeight: 4, knockback: 14 }, // per charge less than three taps on one target (48 vs 54): it buys area, one big hit and poise; breaks a boss's cast alone
    ],
  },
  phase: {
    // USER (17:08 / 17:09): "you get unlimited phase forward and you can even use it mid air to move forward. If used
    // while stationairy, it makes you disappear for 15 seconds and you become undetectable. You break it if you
    // attack/assassinate from the invisible mode" · "the invisible mode from phase will be the only part that has
    // charge now" · (17:28) "lets limit to two phases in the air for each jump". So: the directional step is FREE — unlimited
    // on the ground, `airSteps` per airborne period; ONE charge, spent only by the invisibility (which ends on an
    // attack or on taking damage: "Attacking or taking damage ends it").
    recharge: 10, // s after the END of an invisibility the charge is full again (one cycle: up to 10 + 10 s)
    stickDeadzone: 0.3, // stick beyond this → directional phase; inside it → still phase
    // --- directional: an instant ink-swipe teleport, FREE ---
    stepCost: 0,
    stepLockout: 0.5, // s between two steps (my lever, not a user number): 6 m per 0.5 s = 12 m/s, just under sprint (12.5), so stepping is a dodge and a gap-crosser, not a faster way to run
    airSteps: 2, // user (17:28): "lets limit to two phases in the air for each jump" — at most this many steps per AIRBORNE PERIOD (not per jump press: a double jump adds none); refilled by whatever restores the air dash (dry ground, a finished mantle, a wall run / cling, a ledge grab, starting a swim). On the ground steps stay unlimited (the lockout applies). An air step carries him `distance` forward and KEEPS his vertical speed: it never adds height, never cancels a fall, never restores the double jump or the air dash
    distance: 6, // m in the stick direction (camera-relative)
    minDistance: 1.5, // shortened below this by geometry → refused (no charge spent)
    vanish: 0.1, // s gone (`presence` 0; `teleport` vanish / appear events)
    iframes: 0.2, // s invulnerable from the press: EXACTLY 12 ticks at 60 Hz
    iframeGap: 0.8, // s that must separate two protected windows (a step's, a dodge's) in either order: a step inside the gap moves WITHOUT i-frames; a dodge waits it out. Was 0.15 when a step cost half a charge; with free steps 0.15 would be 40 % invulnerability for a masher (my lever; the benches decide its final value)
    safeDrop: Infinity, // was 4 m of standable ground required below an end point: gone — an air step is free air movement (never into a solid, a body or a kill volume; the fire-safe end rule applies to the end and the landing column below it)
    keepSpeed: true,
    // never through solids or closed gates (clear chest line), never into a body, deep water or a kill volume
    // --- still: invisible and undetectable, the whole charge ---
    stillCost: 1,
    // USER (launch day, 17:08): "phase invisibility should only last 10 seconds, its a bit overpowered at 15s". Was 15
    // (his first number, quoted above). The recharge stays 10.
    invisible: 10, // s at most; ends on ANY attack (swipe, charge release, throw, fire, drop, sprint / slide attack,
    // assassination), on taking damage (area attacks and fire can still hit him) or on a hazard. Moving, jumping,
    // parkour, dodging and Berserk do NOT end it. While invisible: never seen, noise 0, untargetable, passes
    // through bodies; `presence` 0.25 (a ghost to the player's own eyes).
    strikeDamageMul: 1.5, // the attack that ends the invisibility ("from the shadows")
    strikeHeavy: true, // …and it staggers light enemies
    // Light enemies that cannot perceive a phased player can be ASSASSINATED from behind / above whatever their
    // awareness (shared isPhased + the receivers' canBeAssassinatedBy); majors never (isMajorEnemy).
    // BOSSES: a phased player is LOST, not GONE — the boss stays engaged (no reset, gate shut, no regen), strikes
    // its last known position once with an area attack, then holds the arena centre until he reappears.
  },
} as const;

/**
 * KILL REWARDS (user: "Ink spill + finishers (heal, faster ability recharge, streak)" · "partial pips sound confusing …
 * We should make this healing more worth the risk" · "I really like the kill streak idea" · regen: "Yes, no regen
 * during fights" + "we need something in boss fights to give health back" → "Add the bleeding-boss rule (2 heals per
 * fight)" · score: "streak kills count 1.5/2/3×, best streak shown" · the streak "Ends only when hit": "if I want to
 * bring a streak into a boss fight, this is a good reason to handle the fodder before the boss"). Whole pips only.
 */
export const REWARD = {
  // FINISHER: the attack button on a FINISHABLE enemy in front (isFinishable: fodder — blade, bandit, archer — while
  // staggered, knocked down or launched; a HEAVY after a guard break at or below heavyHpFrac; never a boss, never
  // anything that does not count as a kill). It kills outright. (An assassination heals by its own row: `stealth`.)
  finisher: {
    range: 2.2, // m, the soft-target cone in front (the execution's own strike distance)
    // A finisher is EARNED BY A DELIBERATE OPENER: the prompt and the press need a live record made when one of these
    // hits landed on the target (ticks at 60 Hz = the finishable window that opener leaves on a blade; the record ends
    // early when the target leaves its finishable state). A light hit never opens one, the light combo's third
    // included: measured (A10, 40 seeds) with it counted, press-buffered, a masher cleared 19 of 40 and spam 25
    // (limit 13); with openers only, 6 and 8.
    openers: { launcher: 65, legSweep: 66, heavy: 35 },
    // The press LUNGES to the target: valid within lungeRange (centre to centre, clear line), closing to `range` in at
    // most lungeTime, protected from the lunge's first tick. Measured on the real blade: the launcher leaves its target
    // 2.39 m away for the whole window, outside `range`, so without the lunge no launcher ever showed the prompt.
    lungeRange: 3.6,
    lungeTime: 0.12,
    duration: 0.6, // s: the execution (anim 'finisher')
    protect: 0.45, // s of protection from its start; the last 0.15 s are exposed
    protectGap: 1.5, // s that must separate two PROTECTED finishers: one inside the gap still kills, without protection
    cancelsRecovery: true, // the attack press on a finishable enemy in range cancels the RECOVERY of a move of his that hit (never its start-up or active frames): the sweep, the launcher or the heavy that opened the window flows into the execution
    heavyHpFrac: 0.5,
  },
  // INK SPILL: every kill by the player adds recharge to his abilities (seconds; × finisherMul for a finisher, × the
  // streak's spillMul). Berserk: never while it is active, and at most berserkCap seconds off any one cooldown (it
  // doubles attack rate: uncapped, kills made in Berserk would buy the next Berserk).
  // berserkFromTier: an ORDINARY kill speeds Berserk only at this streak tier or above (a finisher always does) —
  // measured (A10, 40 seeds): with every kill feeding it, a masher bought a second Berserk inside one gauntlet (1.55 per
  // run) and cleared 22–24 of 40; a masher spends no time at tier 2.
  // phaseOrdinary: what an ORDINARY kill adds to the Phase invisibility's recharge — nothing. `phase` is paid only by a
  // kill that took an opening: a finisher (× finisherMul) or an assassination. Measured (A10 on the real receivers, 40
  // seeds): with every kill feeding the invisibility a masher cleared 16 of 40 three-fight gauntlets against 5 with the
  // reward off; the ablation without Phase spill gave 11.
  spill: { fire: 2, phase: 2, phaseOrdinary: 0, berserk: 1.5, berserkCap: 12, berserkFromTier: 2, finisherMul: 2 },
  // STREAK: consecutive kills without TAKING DAMAGE (a hit turned away by Berserk is not damage). It ends only when he
  // is hit or dies — no timeout: it carries across a leg and into a boss fight. Index = tier 0…3.
  streak: {
    tiers: [3, 6, 10], // kills in hand for tier 1 / 2 / 3
    weight: [1, 1.5, 2, 3], // a kill's score weight, by the tier BEFORE that kill (GameEvents.playerKill.weight)
    spillMul: [1, 1.5, 2, 3],
    finisherHeal: [1, 1, 2, 2], // pips a finisher heals
    tier3FinishHpFrac: 0.5, // tier 3: any fodder at or below this health is finishable, staggered or not ("if testing shows mashers can't reach it")
  },
  // THE BLEEDING BOSS: each time a boss drops below a threshold he holds one more ink bead (CharacterView.inkBeads,
  // at most thresholds.length, kept until taken). A sword hit by the player inside a BREAK THE PLAYER CAUSED (a broken
  // cast, a poise break, a wall stun / teeter from a baited charge, a forced evade's exposed window) takes one: `heal`
  // pips. Hits in ordinary recoveries never do.
  boss: { thresholds: [2 / 3, 1 / 3], heal: 1 },
  // STEALTH KILLS HEAL (user, 19:45: "healing over time should be very slow, as to encourage killing stealthily for
  // health"). An ASSASSINATION THAT KILLS (from behind, a plunge from above, or out of the Phase invisibility) heals
  // whole pips and counts as a kill for the streak and the spill (an ordinary kill's spill, not a finisher's):
  //  - victim UNAWARE at the strike (awareness 'unaware'): `heal` by streak tier — one tier ahead of a finisher's row;
  //  - victim aware in any way (suspicious, searching, alert — only possible out of the invisibility): the FINISHER's
  //    row (streak.finisherHeal): a kill out of the shadows in a fight is worth a finisher, not more.
  // Never from a hit that does not kill (an ambush opener on a major heals nothing); majors stay immune to
  // assassination (isMajorEnemy). Once per life of that enemy: one that comes back at a death gives its heal again,
  // never a second kill toward score or hearts. No overheal.
  // A sneak-damage shuriken kill is an ordinary kill: no heal.
  stealth: { heal: [1, 2, 2, 2] },
  // HEARTS BY WAITING: OFF (the user, 2026-12-22: "No, only shrines, stealth kills, finishers and finds heal").
  // false = no heart ever comes back by time, in a fight or out of one, BOSS FIGHTS INCLUDED: this ends his earlier
  // "Let slow regeneration run during boss fights" too. `regenOnlyUnengaged`, `regenInBossFights` and `regen` below are
  // read only while this is true; they are kept so the old behaviour can still be measured against.
  regenByWaiting: false as boolean,
  // REGENERATION runs only while NO enemy is engaged with the player: none suspicious, searching, alert or fighting,
  // and no boss fight active (a boss that has LOST an invisible player is still engaged) — and it is VERY SLOW:
  // `regen.delay` s unhurt AND unengaged, then one pip per `regen.interval` s (was PLAYER.regenDelay 8 / regenInterval 4,
  // which the motor stops reading when the reward lands). From 1 pip to full: 15 + 4 × 60 = 255 s — health comes from
  // killing well, not from waiting.
  regenOnlyUnengaged: true,
  // …EXCEPT IN A BOSS FIGHT (user, on boss healing: "Let slow regeneration run during boss fights" — chosen over more
  // ink beads): while any boss is in its fight with him the same slow regeneration runs, escorts included
  // (shared `regenSuppressed`). Ordinary squad fights still stop it. The two ink beads per boss stay as built.
  regenInBossFights: true,
  regen: { delay: 15, interval: 60, engageRadius: 60 }, // engageRadius (m, in plan): an ordinary hostile that has noticed something counts as engaged only within this distance of the player — a squad alerted by a body 300 m away is not his fight (measured: it delayed his next pip by 75 s). Bosses count by their own fight state at any distance.
  // PLAIN CHECKPOINTS NEVER HEAL: they stay the hazard-return fallback and debug anchors. Full restores: each SHRINE the
  // first time he reaches it in a run (the game shell; once per shrine per run, kept through death and reload), a boss's
  // fall, and a resume after a death.
  checkpointHeals: false,
} as const;

/** Burning ground (shared/fire.ts). Fire never exists on water and never burns a body standing in water. */
export const FIRE = {
  height: 1.8, // m above the patch that still burns (jump over a thin line of it)
  below: 0.6, // m below the patch centre (slopes, steps)
  waterDepth: 0.05, // m of water that puts fire out / keeps a body safe
  graceFirst: 0.35, // s a body may stand in fire before the first tick (time to step out of a fresh patch)
  enemyTick: { damage: 1, interval: 1.0 }, // hostile fire on the player: 1 pip per second
  playerTick: { damage: 3, interval: 0.5 }, // the player's ink fire on enemies: 6 / s
  bossTakenMul: 0.5, // bosses and heavies take this fraction of burn ticks (they walk out of it anyway)
} as const;

/** The bandit grunt: NinjaClass 'bandit' (src/mechanics/bandit). A loud cleaver brawler; flinches on every hit. */
export const BANDIT = {
  hp: 50, // measured (real player + kit): at 30 an aimed masher killed each bandit in three swipes (≈ 0.35 s) before any tell could land
  flinchImmunity: 0.9, // s after a flinch ends: light hits damage it but do not flinch it or abort its wind-up (heavy hits, pushes and drops still do)
  commitFrac: 0.6, // past this fraction of the swing's tell a LIGHT hit no longer aborts it (view.telegraphCommitted from there)
  pushFlinch: 8, // m/s of knockback at or above which a hit always flinches
  spreadDeg: 100, // a mate within this arc of an attacking bandit flanks or waits before swinging
  holdDistance: 4.6, // m: where waiting bandits stand (outside sword reach)
  walkSpeed: 3.0,
  chaseSpeed: 7.0, // slower than a blade (8.5+): a runner out-paces them
  visionRange: 18,
  hearingMul: 0.8,
  swing: { telegraph: 0.55, active: 0.12, recover: 0.7, bladeReach: 1.6, arcDeg: 150, damage: 1, cooldown: 1.4 }, // bladeReach = the wedge's radius from the bandit's centre: the cleaver's measured tip (Characters: 1.485–1.605 m over the active frames); the target's body radius adds to it (≈ 1.95 m centre to centre on the player; 2.10 m on the box diagonal)
  maxWindups: 2, // per squad at once = the squad's melee tokens (NINJA.meleeTokens); their sloppiness is the long tell, wide swing and flinching, not a third attacker. Spaced by the squad's slash spacing (0.25 s)
  noShuriken: true,
  sitStandUp: 0.8,
  pursuitRunSpeed: 10.5, // the King's henchmen while HE is engaged and the player is beyond BANDIT_KING.pursuit.runBeyond: under the player's sprint (12.5), so a runner opens a gap at 2 m/s but cannot rest
} as const;

/** m of water over the floor that an enemy on foot still wades; deeper is no footing. THE one number: shared/water.ts hands it on as WADES, and a class
 *  that differs says so in its own tuning. */
export const ENEMY_WADE_DEPTH = 0.9;

/** THE BANDIT KING (boss 1; src/mechanics/bandit). Rash: short tells for his size, punishable recklessness. */
export const BANDIT_KING = {
  radius: 0.8,
  height: 2.6,
  bodyWeight: 8,
  hp: 380, // 420 → 380 with the contact changes below (K8b, 20 seeds, ascent camp: spam 0, panic 0, decent 16, skilled 19 at ≈ 95–103 s, deck camper never clean)
  damageTakenMul: 1.0, // in his openings (recoveries, release, wall stun, stagger); measured: at 0.8 a skilled fight ran 100–130 s
  guardedTakenMul: 0.5, // outside his openings: mashing into his guard pays half
  armourBreakPoise: 25, // poise only drops in his openings or from hits with at least this much poise damage: a masher never breaks him
  stunDamageMul: 1.5, // damage taken while WALL-STUNNED (a poise stagger is × 1)
  idleRelax: 1.2, // s without attacking after which the "not the same attack three times" rule gives way
  unreachableThrow: { after: 2.5, minRange: 3 }, // a player he cannot reach for this long draws the cleaver from this close
  walkMaxDrop: 1.6, // m: he never walks or charges off a drop deeper than this
  poise: 90,
  staggerTime: 1.6,
  walkSpeed: 3.4,
  turnRate: 3.2,
  charge: { telegraph: 0.7, speed: 17, maxDistance: 14, contactMargin: 0.1, damage: 2, wallStun: 1.6, recover: 0.8, minRange: 6, turnRate: 0.6 }, // contact = his BODY swept along his travel + contactMargin (hits at ≈ 1.15 m centre to centre)
  flurry: { telegraph: 0.5, gap: 0.42, swings: 3, range: 1.9, arcDeg: 140, damage: 1, recover: 0.9 }, // range 3.0 → 1.9: the blade's real reach on the Characters model; paid for by a planted step-in (≤ 1.2 m per swing), not by shorter tells
  chop: { telegraph: 0.8, radius: 3.0, damage: 2, recover: 1.0, minRange: 4, maxRange: 11 },
  cleaverThrow: { telegraph: 0.6, speed: 20, damage: 1, minRange: 9, cooldown: 5 },
  henchmen: { start: 3, waves: [0.66, 0.33], waveSizes: [1, 2], maxAlive: 4, holdInOpenings: true }, // holdInOpenings: while the King is in a stun, teeter, poise break or recovery no henchman STARTS a wind-up (one already winding up finishes): a punish window is a duel. Measured on the bench standard (plan §11.17), decent on 40 seeds: without 28 wins / 12 deaths, with 34 / 5 at 95 s; henchman pips in his openings 39 → 7; spam with henchmen still 0 of 20. Earlier note: // waveSizes per threshold (measured: one grunt at 66 % lifts a decent player from 12 to 16 wins in 20; spam still 0); `waveSize` is the old uniform value, removed once the King reads waveSizes
  enrageBelow: 0.33, // tells × enrageTellMul, two charges in a row
  enrageTellMul: 1.0, // enrage = two charges in a row at FULL-length tells. Measured on 40 fights per cohort (flurry gap 0.42 + this): spam 0, panic 0, decent 31, skilled 38 (≈ 75 s, 1–2 pips); at 0.85 / gap 0.35 decent won 10 of 20
  leash: 26, // REMOVED from his fight by the open-arena ruling (the pick that reads `pursuit` stops reading it; the key goes once that is on main)
  /**
   * USER RULING (arena 1): "the camp stays open, but if you leave, the King and his henchmen chase you (no reset); you
   * can't shake the fight". Once engaged he stays engaged until he is defeated or the player dies. Pursuit is on foot,
   * never by teleport; while engaged the group always knows where the player is (an invisible player: his last position).
   */
  pursuit: {
    runBeyond: 15, // m: within this his fight speeds; beyond it he and his henchmen run
    runSpeed: 9, // m/s (player sprint 12.5): a 40 m gap closes in ≈ 4.4 s once the player stops
    wadeDepth: ENEMY_WADE_DEPTH, // m of water he walks through (deeper = he cannot follow: `unreachable`)
    wadeMul: 0.6, // speed in water; a charge that meets water ends in its ordinary recovery, not a stun
    wallFace: 1.5, // m: a charge ending in a static solid or a terrain face at least this tall is his wall stun, anywhere
    teeterDrop: 2, // m: a charge ending at a drop at least this deep is his teeter, anywhere
    reachCheckEvery: 0.5, // s between route queries for "can he walk to the player"
  },
  /** While no walkable route reaches the player and he is beyond the leap: no cheese from where the King cannot go. */
  unreachable: {
    rangedImmune: true, // he takes no damage from the player's thrown weapons or Fire (cut / shrugged, with the deflect event)
    holdRange: 9, // m: he and his henchmen hold the nearest walkable ground within the cleaver's range and he throws on his normal cadence
  },
} as const;

/** THE DRAGON EMPRESS (boss 2; src/mechanics/empress). Mobility and area denial; two HEAVY guards. */
export const EMPRESS = {
  radius: 0.4,
  height: 1.8,
  // 300 → 330 with the heavy v2 guards (an escort no longer cleaves), measured on main 87faf1d over 120 seeded fights per value
  // (Berserk-only kit): the average player wins 76 of 120 at 300 and 69 at 330 (target 66–72: harder than the Bandit King's
  // 76 with his hall opened; within noise of the Ronin's 73), skilled 120 of 120, Berserk rush 95 of 120, spam 0 of 20; median average win ≈ 64 s. A screen on
  // seeds 1–40 gave 24 / 21 / 18 wins at 300 / 330 / 360, about 3 of 40 per 30 health. Her phase and bead thresholds are
  // fractions of her max, so this is the only number. (Earlier, with main's old guards on 20 seeds: 300 → decent 55 %,
  // skilled 85 % in 74 s; 330 → decent 40 %.)
  // 330 → 480 with the FAIRNESS build (the user's choice, (a)): a warned, jumpable ring and lane, a real opening after each
  // cast, and a bench bot that walks out of her fire (the old bot never did in her real court, so every row above was
  // taken against a player standing in fire). Measured at the centred front gate, 6 pips, the average bot, 120 seeded
  // fights: main at 330 → 87 of 120; the fairness build at 330 → 98; sized on seeds 1–40 at 390 / 450 / 510 → 28 / 24 / 22;
  // at 480 → 69 of 120 (her band 66–72), median win ≈ 85 s.
  hp: 480,
  damageTakenMul: 1,
  poise: 70,
  staggerTime: 1.5,
  runSpeed: 9,
  dash: { distance: 9, time: 0.3, cooldown: 2.2 },
  levitate: { height: 2.5, rise: 0.4, charge: 1.2, breakShurikens: 4, breakStun: 1.5, landRecover: 1.2 }, // 4 (was 3): at 3 a shuriken thrower broke every cast she started (8 / min)
  fan: { bolts: 5, spreadDeg: 60, speed: 18, damage: 1, patchRadius: 1.2 }, // 1.8 made a band ≈ 3.6 m deep: a sideways roll ended inside it (burn was the skilled bot's biggest loss); at 1.2 a roll clears it
  line: { length: 26, halfWidth: 1.4, telegraph: 0.5, damage: 1 }, // the tell is drawn on the ground before it lights
  ring: { outer: 8, closeTime: 1.6, thickness: 1.6, damage: 1 },
  burn: 4, // s every cast leaves burning ground
  maxBurnFrac: 0.35, // of the court floor at once (she holds a cast that would exceed it)
  castCooldown: 3.2,
  twoCut: { telegraph: 0.5, gap: 0.35, range: 2.4, arcDeg: 140, damage: 1, recover: 0.8 },
  guards: 2, // heavy samurai — the user's spec; they take TURNS (she holds one of the squad's two melee tokens while engaged) and none starts a wind-up while her fire is in the air
  fireTail: 1.5, // s after her last fire lands before a guard may start a wind-up. Measured (E7, 20 seeds, two full guards, hp 300): 1.0 → decent 55 %, skilled 95 % (95 % of wins losing ≤ 2 pips); 1.5 → decent 70 %, skilled 90 % (78 %), spam 0 in both
  // Promoted from the module's local table (E8–E11 rules; values as measured / reviewed there):
  air: { recastAt: 4.0, glideMax: 1.0, under: 3, dropDrift: 3, dropDriftSpeed: 12 }, // not landed 4.0 s after a descent began → hover over a SAFE column and cast from the air; a player within `under` m of her ground point gets the ring. A BROKEN cast drifts at most `dropDrift` m (exactly) to a safe column
  descent: { deadline: 2.5, commitRadius: 4, touchCheck: 0.5, glideClear: 2, bodyMargin: 0.1, landHold: 0.5 }, // a normal landing needs `glideClear` m from every living body; a broken-cast landing only radii + `bodyMargin`. Every touchdown is validated on its own step
  unreach: { answer: 2.5, reset: 20, reachEvery: 0.5 }, // the unreachable-player rule: answer with fire after 2.5 s, reset (latched) after 20 s; reachability refreshed every 0.5 s and at every commit
  move: { keepMin: 8, keepMax: 14, closeDash: 5, hopEvery: 10, hopMaxRise: 4.5, stuckDash: 1.0 }, // she keeps 8–14 m; dashes away inside 5 m; hops onto a pillar top (≤ 4.5 m) every ≈ 10 s
  timing: { releaseHoldMax: 0.8, fireLead: 0.6, castPose: 0.35, descend: 0.3 },
  leash: 26,
} as const;

/**
 * What the player's motor requires of a pose it will RETURN the player to after a hazard (kill volume, deep water, out
 * of bounds) — and therefore what `validateLevel` must require of every authored anchor (player spawn, checkpoint,
 * section start, shrine): a level whose anchors pass these can never reach the motor's lethal "no valid return pose".
 * The motor (src/mechanics/player `placedSafe`) is the source of truth; these are its numbers (movement M-RETURN 6).
 * An authored anchor is first moved to the ground under its centre.
 */
export const RETURN_POSE = {
  radius: 0.35, // the standing body, as an axis-aligned box
  height: 1.7,
  footprint: 0.9, // support is sampled at the centre and four corners at ± footprint × radius (± 0.315 m)
  killCutoffAbove: 2, // settled feet must be STRICTLY above level.bounds.min.y + this (so flat ground at y 0 needs bounds.min.y < −2)
  minBoundsBelowGround: 3, // validator rule: level.bounds.min.y at least this far below the level's lowest walkable ground
  supportReach: 0.3, // every footprint sample within this of the support top (a solid top or terrain)
  solidCentreTol: 0.05, // on a static solid: the centre within this of its top
  terrainNormalY: 0.8, // on terrain: the centre's normal y ≥ this (≈ 36.9°)
  terrainSampleDrop: 0.5, // … and every sample within this of the top
  maxLift: 0.4, // the footprint placement may raise the feet at most this above the ground under the centre (= the step height)
  hazardMarginXZ: 0.5, // the standing box inflated by this sideways …
  hazardMarginY: 0.1, // … and this below touches no kill volume or deep-water zone (so the centre is ≥ 0.85 m from a hazard sideways: an opening must be wider than 1.70 m)
  dryAbove: 0.02, // feet above any water surface by more than this
  settleTolY: 0.003, // one idle physics step moves the pose at most this vertically …
  settleTolXZ: 0.002, // … and this horizontally
  insideBounds: true, // the whole standing box inside level.bounds
  bodiesIgnored: true, // a living body standing on an authored anchor does not invalidate it
  unstandableTags: ['trunk', 'ward'], // NEVER support: a tree trunk's top (user: "trees are scenery you collide with at the base") and a boss ward's top. No placement path (teleport, respawn, resume, hazard or boundary-water return) may ground a body on one, the motor's `placedSafe` refuses them, and the validator refuses an authored anchor whose support is one (shared kinematics `isUnstandableTop`)
} as const;

/** THE HOLLOW RONIN (boss 3; src/mechanics/ronin). Hard to hit except right after a teleport; three phantoms. */
export const RONIN = {
  radius: 0.4,
  height: 1.85,
  hp: 620, // THE FINAL NUMBER (rework pick 1, real fight with three phantoms, 120 fights per value at iai 3 pips: 504 → 81 wins, 560 → 76, 620 → 73 with median wins 84–89 s, 680 → 70 but 102–109 s; health buys length more than difficulty). The Ronin's own ×1.4 multiplier is gone with it (his class reads this as is). History: measured at 300 (real player + kit, 20 seeds): skilled 51 s alone / 82 s with 3 phantoms, target 90–120 s → 360 (estimate: ≈ 98 s with phantoms; re-measure)
  poise: 60,
  staggerTime: 1.4,
  evade: { time: 0.3, distanceMin: 4.5, distanceMax: 8 }, // POISED: any hit that would land → he teleports away untouched
  exposed: 0.9, // s after ANY teleport of his (attack or evade) and during recoveries: cannot evade
  exposedDamageMul: 1.25,
  stepStrike: { tell: 0.5, range: 2.6, arcDeg: 120, damage: 2, recover: 1.0, cooldown: 3.0 },
  // damage 3 (was 2): his tell now DEFLECTS hits, so it cannot be interrupted and must be read; 3 is the ceiling on a 5-pip bar (4 put the
  // average row in band but one missed read would leave the player a touch from death). Smooth: each pip moves the average row by 4–5 of 40.
  iaiDash: { telegraph: 0.6, distance: 10, time: 0.18, halfWidth: 0.9, damage: 3, recover: 1.1, minRange: 5 },
  feint: { portals: 3, tell: 0.6, belowHpFrac: 0.6 }, // three portals, one real
  phantoms: 3,
  walkSpeed: 4.2,
  leash: 26,
} as const;

/** THE SHOGUN, redesigned (boss 4; src/mechanics/boss): a master of combat, not a brute. No adds. */
export const SHOGUN_MASTER = {
  radius: 0.45,
  height: 2.0,
  bodyWeight: 4,
  hp: 520,
  damageTakenMul: 1,
  poise: 120,
  staggerTime: 1.8,
  runSpeed: 8.5,
  phases: [0.66, 0.33], // HP fractions where phase 2 (adds fire) and phase 3 (adds shadow step) begin
  chain: { telegraph: 0.5, gaps: [0.35, 0.6], range: 2.6, arcDeg: 140, damage: 2, lastDamage: 2, recover: 0.9 }, // the third cut is delayed. damage 2 (was 1): measured with stand-in abilities, a decent player wins 14 of 20 instead of 19 of 20; skilled still 20 of 20
  counter: { lightHits: 2, within: 0.8, sidestep: 0.25, telegraph: 0.35, damage: 2, recover: 0.8 },
  rush: { telegraph: 0.6, distance: 10, time: 0.25, halfWidth: 1.0, damage: 2, recover: 0.9, minRange: 5 },
  fire: { levitate: 2.0, charge: 1.0, burn: 4, patchRadius: 2.2, bolts: 3, breakShurikens: 4, breakStun: 1.0, cooldown: 6 }, // breakShurikens 4 (was 3), the Empress's count; a direct Fire counts ABILITY.fire.castBreakWeight. breakStun 1.0 (was 1.5), MEASURED with the production abilities and an honest-reaction bench (20 fights): decent + all three 19 → 17 of 20, skilled + all three 18 of 20 in 117 s; damage dealt in break stuns 67.5 → 45.2 a fight
  step: { tell: 0.45, exposed: 0.7, everyNthCombo: 3, cooldown: 4 },
  leash: 30,
} as const;

/** Reaction to the slide attack's leg cut (HitKind 'legSweep'). Every enemy module implements its own row. */
export const KNOCKDOWN = {
  down: 0.7, // s on the ground (anim 'knockdown'): cannot act, attacks and tokens released; takes normal damage
  getUp: 0.4, // s rising (anim 'getUp'): still cannot act
  immunity: 3.0, // s after getting up during which another leg cut only flinches (no infinite lock)
  noExtend: true, // hits on a downed enemy never restart or extend the down time
  heavyBuckle: 0.6, // s: a heavy samurai NOT in a wind-up buckles to a knee (anim 'stagger'); in a wind-up it takes the poise damage only
  heavyImmunity: 3.0,
  // bosses: poise damage only (a stagger only when their poise breaks)
} as const;

/**
 * AMBUSH on a major enemy (bosses, heavy samurai) — they cannot be assassinated (perception.isMajorEnemy). The
 * RECEIVER applies it: the first player hit (any kind but a shuriken, which has its own sneak multiplier) that lands
 * on an UNAWARE major from behind (attacker within behindDeg of its back) or from above (a drop attack) is an ambush.
 */
export const AMBUSH = {
  damageMul: 2, // × the hit's damage (after the major's own damageTakenMul)
  behindDeg: 80,
  heavyPoiseBreak: true, // a heavy samurai is poise-broken by it (HEAVY.staggerTime at its stagger damage multiplier)
  bossPoiseMul: 2, // bosses: × the hit's poise damage instead (no free stagger)
} as const;

/**
 * THROWS FROM BEYOND SIGHT (shared/unseenThrow.ts): the HP the player's thrown hits, released farther away than an enemy's
 * ALERTED sight range, may take from him in all since he last SAW that player; what is over is turned aside (a ricochet).
 * Without it, eight throwing stands ~44 m from the Berserker's post in Sakura's maze killed him within a minute for no
 * hearts. The Berserker faces a far throw's release without pursuing it. 24 = three plain shurikens, or one doubled
 * ambush opener and one plain throw: the opener pays, a whole fight does not.
 */
export const UNSEEN_THROW = { cap: 24 } as const;

/**
 * A SECOND VERB AND DIRECTIONAL ATTACKS (plan §11.10; user: "keep investing in the current combat direction on
 * main" — the package: right click = HEAVY, directional attacks from the held stick, a counter after a perfect
 * dodge). No new left-hand keys. Combat (`src/mechanics/combat`) implements these; receivers read
 * `MechanicsHitInfo.pierce` / `.launch` (damage.ts). Everything here is measured by the bots before it is final:
 * a heavy-mash bot and a back-slash kiter must lose like the light-mash bot does.
 */
export const STROKES = {
  /**
   * HEAVY (action 'heavy' = right click): one committed brush stroke. Slow start-up that any hit on the player
   * interrupts (no armour), planted through a long recovery, never chains into itself. It PIERCES armour and guard
   * (HEAVY.damageTaken, a boss's guard multiplier), is a `heavy` hit (staggers light enemies, interrupts a COMMITTED
   * wind-up) and carries real poise. Whiff costs as for every swipe.
   */
  heavy: {
    startup: 0.28, // from neutral
    chainStartup: 0.2, // pressed during a light swipe's chain window (L → H)
    counterStartup: 0.08, // pressed inside the perfect-dodge riposte window: the dodge-counter's heavy form
    dodgeCancelUntil: 0.12, // s into the start-up during which a dodge still cancels it; after that it is committed
    active: 0.1,
    recovery: 0.42,
    radius: 2.7,
    arcDeg: 90,
    halfHeight: 1.3,
    tiltDeg: 80, // an overhead diagonal stroke (visual plane)
    damage: 22,
    poise: 40, // two break a heavy samurai (60); ≥ BANDIT_KING.armourBreakPoise
    knockback: 7,
    lungeMax: 1.6, // one front-loaded step toward a soft / locked target (footwork rule), then planted
    stepFree: 0.6,
  },
  /**
   * LAUNCHER: heavy pressed after TWO light swipes of one combo (L, L, H) replaces the light finisher: a rising cut.
   * Light enemies on the ground are LAUNCHED (LAUNCH below); a heavy samurai and bosses take the poise only
   * (8 + 8 + 45 = 61 ≥ HEAVY.poise: the full string breaks a fresh heavy samurai).
   */
  launcher: { startup: 0.16, active: 0.1, recovery: 0.36, radius: 2.5, arcDeg: 100, halfHeight: 1.6, tiltDeg: 85, damage: 8, /* measured at 14: L, L, launcher, jump-cancel, two air swipes = 56.5 vs 40 for the plain timed combo (+41 %); 8 → ≈ +26 % (target +20–30 %) */ poise: 45, knockback: 1.5, lungeMax: 1.2, stepFree: 0.5 },
  /**
   * LINK (H → L): only when the heavy HIT, a light press from `from` s into its recovery cancels the rest and starts
   * the light combo at step 2 (so H, L, L-finisher or H, L, H). A whiffed heavy has no link.
   */
  link: { from: 0.12 },
  // --- DIRECTIONAL LIGHT ATTACKS: the stick at the press, measured against the attack bearing (lock target → soft
  // target → camera forward), deflection ≥ dirDeflection, on the ground. Neutral stick = the plain combo. ---
  dirDeflection: 0.5,
  dirForwardDeg: 45, // within this of the bearing = forward
  dirBackDeg: 135, // beyond this = back; between the two = sideways
  /**
   * THRUST (forward + attack as combo step 1, when the target is out of plain reach or there is none): a lunging
   * line stab — the gap closer. It hits every body on the line; chains into light step 2.
   */
  thrust: { startup: 0.08, active: 0.1, recovery: 0.2, reach: 3.2, halfWidth: 0.5, halfHeight: 1.0, damage: 10, poise: 12, knockback: 4, lungeMax: 2.4, stepFree: 1.2 },
  /**
   * RETREATING SLASH (back + attack): a wide cut, then one hop back — it opens distance. No i-frames, no chain
   * (the combo resets), planted after the hop; on cooldown the press is a plain swipe. The hop is a forced move:
   * validated footing (no ledge > 1.5 m, no hazard), stops at solids.
   */
  backSlash: { startup: 0.06, active: 0.08, recovery: 0.22, radius: 2.2, arcDeg: 160, halfHeight: 1.0, damage: 8, poise: 6, knockback: 5, hop: 2.2, hopTime: 0.2, cooldown: 1.5 },
  /**
   * WIDE ARC (sideways + attack): a sweeping cut around the body with a short sidestep toward the stick — the
   * answer to a ring of enemies; weaker than a plain swipe on a single target. It counts as a combo step.
   */
  wideArc: { startup: 0.1, active: 0.12, recovery: 0.24, radius: 2.4, arcDeg: 220, halfHeight: 1.0, damage: 8, poise: 8, knockback: 4, sidestep: 0.8 },
} as const;

/**
 * LAUNCHED light enemies (blade, archer, phantom outside its leap): thrown up by a `launch` hit while grounded. A bandit,
 * the bandit lieutenant and a heavy take a `launch` hit as an ordinary heavy hit. In the air the launched cannot act and
 * release tokens / reservations (as for a knockdown); every further hit
 * juggles them a little less; they land into `getUp`. Launch and knockdown share one immunity clock
 * (KNOCKDOWN.immunity) — no infinite lock. Climbers and airborne bodies are knocked off / hit normally instead.
 */
export const LAUNCH = {
  vy: 11.5, // m/s up: apex ≈ 2.1 m, ≈ 0.72 s of air (at 9.5 only one follow-up hit landed before the body came down)
  juggleVy: 6, // the first air hit lifts by this …
  juggleFalloff: 0.6, // … each later one by × this
  juggleMax: 3, // air hits that still lift; later hits only damage
  landGetUp: 0.4, // s of 'getUp' on landing (then KNOCKDOWN.immunity runs)
} as const;
