// River Ninja — mechanics tuning tables. Owned by the mechanics lead (docs/mechanics/plan.md explains every number).
// Units: world px, px/s, px/s², seconds (contract.ts). HP: the player counts in pips (5), enemies in sword-damage points.
// Coders: read numbers from here, never hard-code a copy. Want a number changed? Tell the mechanics lead (one line + why);
// while iterating locally you may shadow a value in your own module, then report the value that felt right.

/** Actor id of the player in every build (enemy actor ids = their EnemySpawn.id, runtime ids come from ctx.nextId() ≥ 10000). */
export const PLAYER_ID = 1;

export const MOVE = {
  // --- ground ---
  sneakSpeed: 110,
  walkSpeed: 150, // analog stick < 0.5
  runSpeed: 360,
  sprintSpeed: 540, // momentum: reached after running continuously (no sprint button)
  sprintDelay: 0.45, // s of uninterrupted running (≥ 0.9·runSpeed) before the sprint ramp starts
  sprintRamp: 0.5, // s to ramp runSpeed → sprintSpeed
  sprintGrace: 0.25, // s of airtime/wall contact/slide that does NOT drop the sprint momentum
  groundAccel: 3000,
  groundDecel: 3600,
  turnAccel: 5400, // reversing direction on the ground
  skidSpeed: 300, // reversing above this speed shows 'skid' (≤ 0.12 s)
  // --- air ---
  airAccel: 2000,
  airDecel: 700, // no input: momentum is mostly kept
  // INTEGRATION CONVENTION (every mechanics body): semi-implicit Euler at FIXED_DT — first vel += g·dt, then move by vel·dt.
  // The jump numbers below are tuned for that discrete integration (kinematics.ts jumpArc() reproduces it; tests assert it).
  gravity: 2300, // rising
  fallGravityMul: 1.5, // falling (snappy descent)
  apexGravityMul: 0.6, // |vy| < apexBand while jump is held (hang time)
  apexBand: 90,
  maxFallSpeed: 1100,
  jumpSpeed: 850, // apex 151 px in 0.37 s at 60 Hz (jump held)
  jumpCutMul: 0.45, // vy *= this when jump is released while rising (min hop ≈ 40 px)
  doubleJumpSpeed: 760, // apex 120 px at 60 Hz; one air jump per airtime
  coyoteTime: 0.1,
  jumpBuffer: 0.12,
  // --- walls ---
  wallSlideSpeed: 160, // max fall speed while pressing into a wall
  wallStick: 0.15, // s you stay attached after releasing toward-wall (makes wall jumps easy)
  wallJumpVx: 460,
  wallJumpVy: 780,
  wallJumpLock: 0.14, // s horizontal input toward the wall is ignored after a wall jump
  wallCoyote: 0.1,
  wallRunEntrySpeed: 300, // |vx| needed at contact (or hold up) to convert into a vertical wall run
  wallRunSpeed: 620, // initial upward speed
  wallRunTime: 0.45, // s; height gained ≈ 190 px; once per wall until grounded / wall-jumped
  // --- climbing (Solid.climbable faces and 'climb' zones) ---
  climbUpSpeed: 230,
  climbDownSpeed: 320,
  climbSideSpeed: 180, // 'climb' zones only
  climbLeapSpeed: 700, // jump + up while climbing: lunge up the wall and re-grab
  climbLeapCooldown: 0.25,
  // --- ledges ---
  ledgeReachUp: 18, // ledge top may be up to this far above the body top…
  ledgeReachDown: 8, // …or this far below it
  ledgeRegrabDelay: 0.2,
  mantleTime: 0.18,
  vaultMaxHeight: 64, // grounded run into an obstacle this low at ≥ vaultMinSpeed: auto-vault, speed kept
  vaultMinSpeed: 250,
  vaultTime: 0.16,
  // --- slide / crouch ---
  slideMinSpeed: 260, // down while grounded at ≥ this speed
  slideBoost: 1.1,
  slideMaxSpeed: 640,
  slideFriction: 500,
  slideTime: 0.55,
  slideEndSpeed: 160, // also the crawl speed kept while a ceiling prevents standing
  slideJumpVy: 760, // long jump out of a slide (keeps vx)
  // --- dodge (i-frames; there is no block) ---
  dodgeTime: 0.32,
  dodgeSpeedStart: 640,
  dodgeSpeedEnd: 380, // ≈ 165 px travelled
  dodgeIFrameStart: 0.03,
  dodgeIFrameEnd: 0.24,
  dodgeCooldown: 0.45, // from dodge start
  airDashTime: 0.18,
  airDashSpeed: 760, // ≈ 137 px, 8 directions, gravity suspended; one per airtime
  airDashIFrameStart: 0.02,
  airDashIFrameEnd: 0.16,
  airDashExitMul: 0.6,
  // --- water ---
  waterSkipMinSpeed: 430, // |vx| at the surface to run on water
  waterSkipTime: 1.2,
  waterSkipDecel: 60,
  waterSpeedMul: 0.55,
  waterGravityMul: 0.35,
  waterJumpMul: 0.8,
  // --- landing ---
  hardLandSpeed: 900, // impact above this: 'land' anim for landTime, no speed loss
  landTime: 0.08,
} as const;

export const PLAYER = {
  maxHp: 5,
  hitstun: 0.25, // s without control after a hit
  hitstunHeavy: 0.4, // …after a `heavy` hit (shogun strikes always stagger the player)
  hazardDamage: 1, // deepWater / killPlane: lose this many pips and return to the last safe ground (dead only at 0 HP)
  hurtInvuln: 0.8, // s of invulnerability after a hit (from the hit)
  hitFlashTime: 0.18,
  regenDelay: 8, // s without damage before regen starts
  regenInterval: 4, // s per pip
  respawnDelay: 1.2,
  checkpointRadius: 70,
} as const;

export const COMBAT = {
  // --- shadow swipe: starts on attack PRESS ---
  /**
   * Per combo step: startup, active, recovery (s); radius (px); damage; poise = MechanicsHitInfo.poiseDamage (only shoguns
   * have poise); knockback (px/s); step = forward speed set at start. The finisher is `heavy` (staggers ninjas).
   */
  swipes: [
    { startup: 0.05, active: 0.07, recovery: 0.13, radius: 62, arcFrom: -75, arcTo: 60, damage: 10, poise: 8, knockback: 240, step: 180, heavy: false },
    { startup: 0.05, active: 0.07, recovery: 0.13, radius: 62, arcFrom: 60, arcTo: -75, damage: 10, poise: 8, knockback: 240, step: 180, heavy: false },
    { startup: 0.08, active: 0.08, recovery: 0.22, radius: 74, arcFrom: -110, arcTo: 80, damage: 14, poise: 16, knockback: 420, step: 300, heavy: true },
  ],
  comboChainFrom: 0.1, // s into a swipe from which a buffered press chains the next step (cancels recovery)
  comboReset: 0.45, // s after a swipe ends before the combo index returns to 0
  attackBuffer: 0.15,
  swipeMoveScale: 0.6, // ground control during a swipe (air control unchanged)
  airSwipe: { startup: 0.04, active: 0.08, recovery: 0.14, radius: 64, arcFrom: -100, arcTo: 100, damage: 10, poise: 8, knockback: 220, gravityScale: 0.5, pogoVy: 260 },
  // --- circular charge attack: keep attack held ---
  chargeHold: 0.3, // s held (from press) before chargeWindup begins — contract's CHARGE_HOLD_S
  chargeFull: 1.0, // s held for charge = 1
  chargeMoveScale: 0.45,
  spin: { active: 0.22, recovery: 0.25, cancelFrom: 0.1, radiusMin: 96, radiusMax: 120, damageMin: 22, damageMax: 40, poiseMin: 30, poiseMax: 55, knockback: 520, heavyFrom: 0.5, speedMin: 200, speedMax: 400, gravityScale: 0.2 },
  // --- shuriken ---
  shurikenMax: 5,
  shurikenRegen: 2.5, // s per shuriken while below max
  throwStartup: 0.06,
  throwCooldown: 0.22,
  shurikenSpeed: 1100,
  shurikenGravity: 300, // after shurikenFlatTime
  shurikenFlatTime: 0.25,
  shurikenLife: 1.6,
  shurikenDamage: 8,
  shurikenPoise: 2,
  shurikenSneakMul: 2, // vs an unaware target
  shurikenStuckTime: 4,
  shurikenRadius: 6,
  // --- assassination ---
  assassinBehindRange: 60, // px between the attacker's feet centre and the target's near body edge; attacker SNEAKING behind the target, bodies overlap vertically
  assassinAboveX: 44, // px horizontal for a drop assassination
  assassinAboveMin: 16, // attacker feet at least this far above the target's head…
  assassinAboveMax: 170, // …and at most this far
  assassinTime: 0.4, // s, attacker rooted (ROOTED directive) + invulnerable
  assassinDamage: 9999,
} as const;

/** Hit-stop + shake per hit kind (deliverHit emits them). scale/duration feed `timeScale`, trauma feeds `shake`. */
export const FEEL = {
  swipe: { scale: 0.1, duration: 0.05, trauma: 0.15 },
  spin: { scale: 0.05, duration: 0.09, trauma: 0.35 },
  shuriken: { scale: 1, duration: 0, trauma: 0.05 },
  assassination: { scale: 0.15, duration: 0.18, trauma: 0.3 },
  enemySlash: { scale: 0.1, duration: 0.1, trauma: 0.35 },
  enemyShuriken: { scale: 0.3, duration: 0.06, trauma: 0.25 },
  shogunHeavy: { scale: 0.05, duration: 0.14, trauma: 0.7 },
  hazard: { scale: 1, duration: 0, trauma: 0.3 },
  perfectDodge: { scale: 0.35, duration: 0.25, trauma: 0 },
} as const;

export const STEALTH = {
  // noise radius (px) the player emits; enemies inside it hear the player (no line of sight needed)
  noiseSneak: 0,
  noiseWalk: 110,
  noiseRun: 200,
  noiseSprint: 280,
  noiseLand: 240, // one step, landing impact > noiseLandSpeed
  noiseLandSpeed: 700,
  noiseAttack: 180,
  noiseImpact: 220, // shuriken hitting a solid: distraction at the impact point
  // vision
  shadowRangeMul: 0.55, // target inside a 'shadow' zone
  sneakDetectMul: 0.5, // detection meter fills at this rate vs a sneaking target
  hiddenRevealRange: 48, // a hidden player is still seen in front within this distance
} as const;

export const NINJA = {
  hp: 30,
  patrolSpeed: 90,
  investigateSpeed: 150,
  chaseSpeed: 300, // slower than the player's run: you can always disengage
  accel: 2200,
  jumpSpeed: 760,
  visionRange: 420,
  visionRangeAlert: 620,
  visionHalfAngle: 38, // degrees, around facing
  eyeHeight: 38,
  detectTimeNear: 0.25, // s of clear sight to go alert at ≤ detectNearDist
  detectTimeFar: 0.9, // …at visionRange
  detectNearDist: 150,
  detectDrain: 0.4, // meter/s when not seen
  suspiciousAt: 0.35, // meter value that flips unaware → suspicious
  suspiciousTime: 3,
  shoutDelay: 0.5, // s between going alert and alerting the group (kill the spotter first = no alarm)
  groupAlertRange: 700,
  loseSightTime: 2.5, // alert → searching
  searchTime: 5, // searching → unaware (returns to post)
  meleeRange: 54,
  slashTelegraph: 0.42,
  slashLunge: 260,
  slashLungeTime: 0.12,
  slashActive: 0.1,
  slashRadius: 58,
  slashDamage: 1,
  slashKnockback: 320,
  slashRecover: 0.5,
  throwRangeMin: 260,
  throwRangeMax: 460,
  throwTelegraph: 0.45,
  throwCooldownMin: 2.2,
  throwCooldownMax: 3.4,
  shurikenSpeed: 620,
  shurikenDamage: 1,
  hurtTime: 0.3,
  staggerTime: 0.6, // heavy hits
  meleeTokens: 2, // max simultaneous melee attackers per group
  throwTokens: 1,
  flankOffset: 140,
  corpseTime: 3,
} as const;

export const SHOGUN = {
  hp: 320,
  damageTakenMul: 0.5,
  shurikenTakenMul: 0.25,
  ambushDamageFrac: 0.3, // an assassination on an unengaged shogun deals this fraction of max HP, once
  knockbackTakenMul: 0.15,
  walkSpeed: 70,
  turnTime: 0.5, // s to turn around
  poise: 100, // shoguns stagger ONLY when poise breaks; poise damage arrives as MechanicsHitInfo.poiseDamage (COMBAT: swipe 8, finisher 16, spin 30..55, shuriken 2)
  poiseRegen: 12, // per s after poiseRegenDelay
  poiseRegenDelay: 2,
  staggerTime: 1.8,
  staggerDamageMul: 1.5,
  phase2At: 0.6,
  phase3At: 0.3,
  enrageTelegraphMul: 0.8,
  sweep: { telegraph: 0.7, active: 0.16, recover: 0.9, w: 170, h: 70, damage: 2, knockback: 620, range: 150 },
  slam: { telegraph: 0.9, active: 0.12, recover: 1.3, w: 130, h: 200, damage: 3, knockback: 520, range: 120, waveSpeed: 420, waveRange: 260, waveH: 28, waveDamage: 1 },
  thrust: { telegraph: 0.55, dashSpeed: 520, dashTime: 0.45, recover: 0.8, wallStun: 1.2, w: 90, h: 60, damage: 2, knockback: 700, rangeMin: 160, rangeMax: 420 },
  upSlash: { /* enemyTelegraph kind 'slash' */ telegraph: 0.4, active: 0.12, recover: 0.7, radius: 140, damage: 2, knockback: 560 },
  engageRange: 420,
} as const;

/**
 * Traversal envelope derived from MOVE (world design must stay inside the `safe*` values; tests in
 * src/mechanics/shared/shared.test.ts keep them honest against the discrete 60 Hz integration).
 */
export const REACH = {
  jumpHeight: 150, // single jump apex (151 measured)
  doubleJumpHeight: 265, // jump + double jump at the apex (271 measured)
  safeStep: 120, // design step height for a single jump
  safeDoubleStep: 220,
  runGap: 235, // flat gap cleared by a run jump (360 px/s; 252 measured)
  sprintGap: 350, // (378 measured)
  safeRunGap: 200,
  safeSprintGap: 300,
  safeDoubleGap: 480, // sprint + double jump
  wallRunGain: 190, // height gained by a vertical wall run on any wall
  shaftMinWidth: 100, // wall-jump shaft inner width range
  shaftMaxWidth: 240,
  slideClearance: 34, // min tunnel height (CROUCH_HEIGHT = 30)
  standClearance: 50,
} as const;
