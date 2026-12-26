// The player seam (3D): how the Player actor composes MOTOR (movement) + COMBAT (weapons, lock-on) + HEALTH.
// Owned by the mechanics lead. Movement implements `PlayerActor` + `MotorView`; combat implements
// `PlayerCombatModule`; neither imports the other — the POC page / game wires them:
//
//     const kit = createCombatKit();                                   // src/mechanics/combat
//     const player = createPlayer({ spawn, yaw, combat: kit.combat }); // src/mechanics/player
//
// PER-STEP ORDER inside PlayerActor.update(ctx) (reference implementation: testing/stubs.ts StubPlayer):
//   1. health / regen / respawn timers
//   2. directive = combat.update(ctx, self, motor)   — combat reads ctx.input + last step's motor state, runs its attack
//      and lock-on state machines, delivers hits, spawns shurikens, emits events, and RETURNS a MotorDirective
//   3. motor step with that directive                — the motor owns pos / vel / yaw and every locomotion state
//   4. view() = motor anim, overridden by directive.anim when combat supplies one; targetId = directive.targetId
// Combat never writes pos / vel / yaw directly; it only asks through the directive. The motor never reads attack input.
//
// STALE STATE: the Player keeps the last directive only for view()/receiveHit of the SAME step. While the motor is
// 'hurt' or 'dead', right after a respawn, and from the step a dodge starts, the directive in force is FREE (no combat
// anim, invulnerability or noise). Death clears stealth outputs (hidden false, noise 0); respawn resets every motor
// flag (i-frames, cooldowns, crouch height, contacts, sprint latch).
// HAZARDS: a 'killVolume' (and the kill plane under the level) costs PLAYER.hazardDamage pips and returns the player
// to the last safe ground (dead only at 0 HP) — not an instant kill.
// WATER NEVER HURTS THE PLAYER (user rule, "can we fix it such that you cant take damage in water"): shallow water is
// waded, deep water is swum, and a 'deepWater' ZONE is BOUNDARY water — the current returns him to the last safe
// ground with no pip lost, no `playerDamaged` and no hurt reaction; if no return pose is found he keeps swimming
// (never damage, never death). Levels place 'deepWater' zones only where a boundary needs one (a fall's lip and
// plunge, rapids at the level's edge), never on a crossing, a river mouth, a pond the player uses, or an arena floor.
// Fire does not burn in water deeper than FIRE.waterDepth; hits from enemies land in water as anywhere else.
// CONTROLS (user rule): every action is on the left hand or a mouse button. Mechanics read only logical actions from
// ctx.input (core/input.ts owns the bindings): dodge = Shift PRESS / gamepad B (Shift still held ≥ MOVE.sprintHold →
// sprint), sneak / slide = C or Ctrl, attack = LMB (assassinate when the prompt shows), heavy = RMB / gamepad RB,
// throw = E, lock = Q / MMB, abilities = X (Berserk) / R (Fire) / F (Phase). `interact` is gamepad-only and unused.
import type { AbilityId, AbilityView, Actor, AnimState, ControlCue, GameEvents, HudView, ProjectileLike, SimContext } from '../../core/contract';
import type { EventBus } from '../../core/events';
import type { Vec3 } from '../../core/math';
import type { ShurikenFactory } from './enemy';
import type { PlayerCamera, StealthProfile } from './perception';
import { COMBAT, MOVE } from './tuning';

/** Coarse locomotion mode of the motor — what combat needs to know. The motor may have finer internal states. */
export type MotorMode =
  | 'ground' // idle / walk / run / sprint / skid / land / crouch / sneak / waterSkim
  | 'air' // jump / double jump / fall / wall jump
  | 'slide'
  | 'dodge' // ground roll (i-frames)
  | 'airDash' // (i-frames)
  | 'wallSlide'
  | 'wallRun' // along or straight up a wall
  | 'climb'
  | 'ledgeHang'
  | 'mantle' // includes vault
  | 'swim'
  | 'hurt' // hitstun
  | 'dead';

/** Read-only motor state for combat, AI helpers and tests. Values are those at the end of the previous step. */
export interface MotorView {
  /** Optional: seconds since the last wall kick of this airtime (Infinity / absent when none) — combat's drop attack. */
  readonly sinceWallKick?: number;
  /** Optional: metres of air under the feet (to terrain / solids), 0 when grounded. */
  readonly airHeight?: number;
  /**
   * Optional: the direction the motor is PROPELLING toward this step, from the keys / stick held now — a world-space
   * unit vector on the ground plane, zero when no direction is held. Combat's directional lights read it at the press.
   */
  readonly moveIntent?: { x: number; z: number };
  /**
   * Optional: what became of the last step's `snapTo` or `phaseStep` — 'applied' (the body moved; a phase step may
   * have been shortened) or 'blocked' (nothing moved); absent when neither was asked. Combat refunds a blocked PHASE step.
   */
  readonly snapResult?: 'applied' | 'blocked';
  readonly pos: Vec3; // feet
  readonly vel: Vec3;
  /** Body facing yaw. */
  readonly yaw: number;
  readonly mode: MotorMode;
  /** Seconds in the current mode. */
  readonly modeTime: number;
  readonly grounded: boolean;
  /** Normal of the wall being run on / climbed / slid on / hung from, else null. */
  readonly wallNormal: Vec3 | null;
  /** Current body height (CROUCH_HEIGHT while crouched / sliding / rolling). */
  readonly height: number;
  readonly sneaking: boolean;
  readonly sprinting: boolean;
  /** Dodge / air-dash i-frames are active. */
  readonly dodgeInvulnerable: boolean;
  /** Optional: the feet rest on a non-walkable (steep) slope this step — the body is about to slide (combat ends a dive on it). */
  readonly steepContact?: boolean;
  /** Running on the water surface (mode stays 'ground'). Optional: motors without water never set it. */
  readonly skimming?: boolean;
  /**
   * A jump press is buffered and will STILL be valid through the upcoming motor step (the motor projects its buffer
   * by the current dt: a press that expires during the next step reports false) — it fires as soon as the directive
   * allows a jump (MOVE.jumpBuffer). Combat must treat it like a jump press when deciding a jump-cancel, or the motor
   * jumps while the swipe keeps running. Optional: motors without an input buffer never set it.
   */
  readonly jumpBuffered?: boolean;
  /** Chest point: origin of melee wedges, thrown shurikens and line-of-sight checks. */
  center(): Vec3;
}

/** Modes in which an attack may be in progress. */
export const canAttackIn = (m: MotorMode): boolean => m === 'ground' || m === 'air' || m === 'swim';
/**
 * May a NEW attack (swipe, assassination) start right now? True in the attack modes, and also in the tail of a dodge
 * roll (from MOVE.dodgeCancelFrom, after the i-frames): combat starts the action, and the motor — seeing a directive
 * with `anim` during that tail — ends the roll on the same step (it does NOT call interrupt('dodge'/'parkour') for it).
 * The air dash cannot be attack-cancelled.
 */
export const canStartAttack = (motor: Pick<MotorView, 'mode' | 'modeTime'>): boolean =>
  canAttackIn(motor.mode) || (motor.mode === 'dodge' && motor.modeTime >= MOVE.dodgeCancelFrom - 1e-9);
/**
 * May a SPRINT ATTACK start (COMBAT.sprintAttack)? Grounded, sprinting at speed. Combat also requires the sprint to
 * have lasted `minSprint` (it tracks that itself from `sprinting`).
 */
export const canSprintAttack = (motor: Pick<MotorView, 'mode' | 'grounded' | 'sprinting' | 'vel'>): boolean =>
  motor.mode === 'ground' && motor.grounded && motor.sprinting && Math.hypot(motor.vel.x, motor.vel.z) >= COMBAT.sprintAttack.minSpeed;
/**
 * May a SLIDE ATTACK start (COMBAT.slideAttack)? Only out of a real slide that is still moving. The motor — seeing a
 * directive with `anim.anim === 'slideAttack'` while in its slide mode — ends the slide on the same step and hands
 * the body to combat (as for a swipe started in a dodge's tail); it does not call interrupt('parkour') for it.
 */
export const canSlideAttack = (motor: Pick<MotorView, 'mode' | 'modeTime' | 'vel'>): boolean =>
  motor.mode === 'slide' && motor.modeTime >= COMBAT.slideAttack.minSlideTime - 1e-9 && Math.hypot(motor.vel.x, motor.vel.z) >= COMBAT.slideAttack.minSpeed;
/** Modes in which a shuriken may be thrown: ground, air, slide, wall run and swim — not while both hands are busy
 *  (climbing, hanging from a ledge, sliding down a wall, mantling) or during a dodge / air dash / hurt / death. */
export const canThrowIn = (m: MotorMode): boolean =>
  m !== 'dodge' && m !== 'airDash' && m !== 'mantle' && m !== 'hurt' && m !== 'dead' && m !== 'climb' && m !== 'ledgeHang' && m !== 'wallSlide';

/** Animation override supplied by combat while an action plays. */
export interface AnimOverride {
  anim: AnimState; // 'swipe' | 'airSwipe' | 'chargeWindup' | 'chargeSpin' | 'throw' | 'assassinate'
  /** Seconds since the action began. */
  time: number;
  /** 0..1 progress through the action. */
  progress: number;
  comboIndex?: number;
  charge?: number;
  /** the Fire charges his charged circle will spend (`CharacterView.swirlFire`) */
  swirlFire?: 1 | 2 | 3;
  aim?: Vec3 | null;
  /**
   * `progress` at which this attack's forward step is complete and the feet are planted (it varies with rhythm and
   * whiffs). The Player copies it into CharacterView.plantAt for the character renderer. Absent = no step.
   */
  plantAt?: number;
}

/**
 * What combat asks of the motor for ONE step. Stateless: combat rebuilds it every step from its own state,
 * so an interrupted action can never leave the motor locked. `FREE` = no constraints.
 */
export interface MotorDirective {
  /** Horizontal input authority 0..1 (0 = no input acceleration; momentum still decays by normal friction — see ROOTED). */
  moveScale: number;
  /** Gravity multiplier (air swipe / spin hang). */
  gravityScale: number;
  /** May the motor start these this step? A dodge that starts always cancels the current combat action. */
  allowJump: boolean;
  allowDodge: boolean;
  /** May movement input turn the body? */
  allowTurn: boolean;
  /** May the motor enter wall-run / climb / ledge-grab / vault / slide? */
  allowParkour: boolean;
  /** Caps horizontal speed from input (no sprint while charging), m/s. */
  maxSpeed?: number;
  /**
   * LOCK-ON STRAFE: while set, the motor turns the body toward this yaw (MOVE.faceTurnRate) instead of the movement
   * direction and moves in any direction at MOVE.strafeSpeed. Sprinting, sliding and every parkour mode ignore it
   * (the body follows the motion again), so locking on never slows traversal.
   */
  faceYaw?: number;
  /**
   * One-shot: set the body yaw immediately (swipe start toward the soft/locked target, assassination). The SLIDE
   * ignores it: a slide attack strikes along the slide (the body keeps facing its direction of travel).
   */
  snapYaw?: number;
  /** One-shot: replace horizontal velocity before moving (swipe step, spin drive, plunge steering; ROOTED sends 0,0). */
  setVelXZ?: { x: number; z: number };
  /** One-shot: replace vertical velocity before moving (pogo, plunge). */
  setVelY?: number;
  /**
   * One-shot: teleport feet here if the body fits (the ASSASSINATION snap; short and scripted). Applies in ground, air,
   * slide, dodge and swim; it ENDS climb, hang and wall run into 'air' (no ledge re-grab for MOVE.ledgeRegrabDelay);
   * velocity is kept. The motor REFUSES ('blocked', nothing moves) a target the body does not fit, one that is more than
   * COMBAT.assassinLevelTolerance (1.0 m: a victim standing a step higher) ABOVE the current feet — a snap never
   * grants real height — or one more than 4.5 m away on the ground plane. The PHASE step does NOT use this: see `phaseStep`.
   */
  snapTo?: Vec3;
  /**
   * One-shot: the PHASE step — a unit direction on the ground plane (world space). The MOTOR owns every rule, from
   * ABILITY.phase, so no caller can ask for an invalid pose:
   *  - travel is HORIZONTAL, at most `distance`; the whole body is SWEPT along it — the first solid (a closed gate, a
   *    5 cm panel, a kill volume's face) ends it at the last free point; living bodies are passed through but the END
   *    is never inside one (shortened to contact − 0.1 m);
   *  - it never grants height: from the ground the path may follow WALKABLE ground up or down (≤ MAX_WALK_SLOPE_DEG,
   *    steps ≤ MOVE.stepHeight) and a rise it could not walk ends it like a wall; from the air the feet keep their
   *    height (it is not a landing: no double-jump, dash, kick-count or lift-budget refresh);
   *  - the end needs standable, hazard-free ground within `safeDrop` below it (else shortened to the last point that
   *    has it); never ends in deep water or a kill volume;
   *  - shortened below `minDistance` → nothing moves.
   * Result in `MotorView.snapResult`: 'applied' (moved; possibly shortened — read `pos`) or 'blocked' (nothing moved;
   * combat refunds the half charge). From climb / hang / wall run it ends in 'air' as `snapTo` does.
   */
  phaseStep?: { x: number; z: number };
  /** One-shot: start a dodge this step exactly as if the dodge key had just been pressed (combat's late-lock dodge buffer). Subject to `allowDodge`. */
  dodgeNow?: boolean;
  /** Combat-granted invulnerability this step (assassination, warp i-frames, BERSERK: also no hitstun / knockback — the Player skips its hurt reaction entirely while set). */
  invulnerable?: boolean;
  /**
   * BERSERK is active this step: the Player refuses every hit (no damage, hitstun, knockback or stagger: receiveHit
   * returns not-applied, so the attacker's hit "deflects"), ignores burn ticks, pays no pip for a hazard return, and
   * publishes CharacterView.berserk. Implies `invulnerable`.
   */
  berserk?: boolean;
  /**
   * PHASE (still) is active this step: the Player publishes StealthProfile { hidden, untargetable, phased: true,
   * noiseRadius 0 } (so it also passes through bodies), CharacterView.presence 0.25 and CharacterView.phased. Damage
   * can still land (area attacks, fire): combat ends the phase on the Player's interrupt('hurt').
   */
  phased?: boolean;
  /**
   * VANISH this step (the PHASE step's 0.1 s blink): the Player publishes CharacterView.presence 0 and
   * StealthProfile.untargetable (no body contact), without the still Phase's other rules.
   */
  vanish?: boolean;
  /** Extra noise radius this step (sword swing), merged into StealthProfile.noiseRadius by the Player. */
  noise?: number;
  /**
   * SILENT action (assassinations): while set, the motor suppresses its OWN noise — movement, landing, slide, wall
   * run, splashes count as noise radius 0 — so StealthProfile.noiseRadius is only `noise` (normally absent → 0).
   * Events (footstep / land / splash) are still emitted for VFX. Combat sets it for the whole assassinate action.
   */
  quiet?: boolean;
  /** Lock-on target (or null) → CharacterView.targetId. */
  targetId?: number | null;
  anim?: AnimOverride;
}

export const FREE: Readonly<MotorDirective> = Object.freeze({
  moveScale: 1,
  gravityScale: 1,
  allowJump: true,
  allowDodge: true,
  allowTurn: true,
  allowParkour: true,
});

/**
 * Fully rooted: no input authority AND horizontal velocity forced to 0 every step, no jump / dodge / turn /
 * parkour; gravity still applies. `moveScale: 0` alone only removes input (momentum keeps sliding under friction),
 * so actions that must stand still — the ASSASSINATION strike — return `{ ...ROOTED, invulnerable: true, anim }` on
 * every step of the action.
 */
export const ROOTED: Readonly<MotorDirective> = Object.freeze({
  moveScale: 0,
  gravityScale: 1,
  allowJump: false,
  allowDodge: false,
  allowTurn: false,
  allowParkour: false,
  setVelXZ: Object.freeze({ x: 0, z: 0 }),
});

/** HUD numbers owned by combat. */
export interface CombatHud {
  shuriken: number;
  shurikenMax: number;
  charge: number;
  /** e.g. 'Assassinate' while a target is available, else null. */
  prompt: string | null;
  /** Chest position of the lock-on target (HUD reticle), else null. */
  lockOn: Vec3 | null;
  /** The lock-on target is beyond the reach of a thrown shuriken (HudView.lockOutOfReach); absent otherwise. */
  lockOutOfReach?: boolean;
  /** Combat's control cues this step: attack, charge, throw, lockOn, switchTarget, assassinate, plunge, cutArrow, dodge. */
  affordances?: ControlCue[];
  /**
   * Chest of the enemy a throw would go to RIGHT NOW (the lock-on target, else the auto-target), or null — only while
   * a throw is possible (ammo, cooldown, mode). The HUD marks it (HudView.throwTarget).
   */
  throwTarget?: Vec3 | null;
  /** Fire's own target when Fire is ready and it differs from throwTarget (HudView.fireTarget); absent otherwise. */
  fireTarget?: Vec3 | null;
  /** The boss abilities, always all three in ABILITY_ORDER (HudView.abilities); absent = no ability system. */
  abilities?: AbilityView[];
  /** The kill streak: count, tier, and run best (HudView.streak); absent = no reward system. */
  streak?: HudView['streak'];
  /** Dragon's Breath charge state while R is held (HudView.fireCharge); absent when not holding. */
  fireCharge?: HudView['fireCharge'];
  /** Touch single-button hold stage while `chargeAttack` wind-up runs (HudView.chargeStage); absent otherwise. */
  chargeStage?: HudView['chargeStage'];
}

/** 'hazard': the Player was returned to safe ground by a hazard (deep water, kill volume) — it ends a still Phase. */
export type InterruptReason = 'hurt' | 'dead' | 'respawn' | 'dodge' | 'parkour' | 'hazard';

/** Implemented by src/mechanics/combat. Plugged into the Player actor. */
export interface PlayerCombatModule {
  /** Step 2 of the per-step order. Uses ctx.input (the player's input). */
  update(ctx: SimContext, self: PlayerActor, motor: MotorView): MotorDirective;
  /**
   * The Player calls this when something outside combat ends the current action: a hit ('hurt'), death,
   * respawn, a dodge starting, or the motor entering a mode where canAttackIn() is false ('parkour').
   * The lock-on survives 'hurt' / 'dodge' / 'parkour' and is dropped on 'dead' / 'respawn'.
   */
  interrupt(reason: InterruptReason): void;
  hud(): CombatHud;
  /**
   * Optional: advance ability clocks (cooldowns, recharges, active time) on a step where the Player does NOT call
   * `update` (hurt, knocked down, dead-beat): timers never pause, and the HUD stays truthful. The Player calls it
   * exactly once on each such step; `update` advances the clocks itself on the others.
   */
  tickClocks?(ctx: SimContext): void;
  /**
   * Optional: called by the Player in the SAME step, right after the motor has consumed this step's directive and
   * before any later actor updates. `motor` is the motor's view AFTER its step (so `snapResult` answers the
   * `phaseStep` / `snapTo` just sent). Combat commits a move's cost and effects HERE — the charge, the blink,
   * i-frames and events of a Phase step only on 'applied' with real displacement; a 'blocked' step changes nothing.
   * Nothing an ability grants may be published before the motor has answered.
   */
  afterMotor?(ctx: SimContext, self: PlayerActor, motor: MotorView): void;
  /** Optional (THE RUN, plan §11): unlock a boss ability (idempotent). */
  grantAbility?(id: AbilityId): void;
  /** Optional: lock every ability again and clear their cooldowns (a new run). */
  clearAbilities?(): void;
  /** Optional: the unlocked abilities, in ABILITY_ORDER. */
  abilities?(): readonly AbilityId[];
  /** Optional: refill shurikens and clear ability cooldowns (the shrine bell). */
  refill?(): void;
}

/**
 * One per Sim. `createCombatKit()` in src/mechanics/combat returns it: the player's combat module and the shuriken
 * factory share a registry of live projectiles (the access path for cutting enemy shurikens out of the air).
 */
export interface CombatKit {
  combat: PlayerCombatModule;
  shuriken: ShurikenFactory;
  /** Live projectiles created by `shuriken` (pruned by the kit as they die). */
  projectiles(): readonly ProjectileLike[];
}

/** Null object for pages without combat (movement POC, world POC). */
export const noCombat = (): PlayerCombatModule => ({
  update: () => FREE,
  interrupt: () => {},
  hud: () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null }),
});

/** Everything except the boss bar of HudView. */
export interface PlayerHud extends CombatHud {
  hp: number;
  maxHp: number;
  hidden: boolean;
  dead: boolean;
  /**
   * What the player can do RIGHT NOW, for the HUD's control cues (HudView.affordances). The Player merges the motor's
   * cues (movement, parkour, water) with the combat module's `CombatHud.affordances` (attack, lock, assassinate…).
   */
  affordances?: ControlCue[];
}

/** The player as other mechanics see it (enemies, boss, HUD assembly). Implemented by src/mechanics/player. */
export interface PlayerActor extends Actor {
  readonly motor: MotorView;
  /** Stealth state for enemy perception (see perception.ts). */
  stealth(): StealthProfile;
  hud(): PlayerHud;
  /** Teleport, restore HP, clear states; emits `playerRespawn`. Also resets the hazard-return anchors (below), with the
   *  `checkpoint` given. */
  respawn(pos: Vec3, ctx: SimContext, checkpoint?: Vec3): void;
  /**
   * Move every hazard-return anchor (shore, last safe ground, checkpoint / respawn point) to the nearest valid return
   * pose to the player's current position (RETURN_POSE; within MOVE.safeReturnRadius, on his own side of every wall
   * and gate). When none validates they still leave wherever he was before: the shore and the last safe ground become this
   * placement, and the checkpoint the `checkpoint` given (the game shell's last shrine; WITHOUT one it is the level's
   * spawn, the start of the journey, so a caller that knows a shrine passes it). It also clears the current plain checkpoint (the next one reached takes over and emits its id once, also
   * if it is the one held before). No event, heal, velocity or health change; idempotent. `respawn` already does this. The game shell calls
   * it after placing the player at a resume pose, so a hazard soon afterwards returns him there and not to the last
   * plain checkpoint of his previous life.
   */
  resetHazardReturnAnchors(checkpoint?: Vec3): void;
  /** Where a death would put him, asked anew each time (the game shell's resume pose; null before the first shrine). */
  deathPoint?: (() => Readonly<Vec3> | null) | null;
  /** THE LAST RESORT: his body has been in a solid for 5 s in all and the net has found no place for him: the game puts him back as a death does
   *  (its own way back), unhurt and with no death counted. */
  readonly stuckInStone?: boolean;
  /** After that way back, which fills his hearts: no more than he had. */
  keepHearts?(hp: number): void;
  /** Optional: the third-person camera of the last input (InputState.cameraPos / cameraYaw), for perception.inPlayerView(). */
  camera?(): PlayerCamera | null;
  /**
   * Optional: subscribe to game events (`playerSpawn`) NOW. The game calls it right after `sim.add(player)`, so a
   * spawn event emitted before the first fixed step is not lost; idempotent per bus.
   */
  bindEvents?(events: EventBus<GameEvents>): void;
  /**
   * Optional (THE RUN): the shrine bell. The GAME calls these when the player rings a bell and emits
   * `abilityUnlocked` itself: `grantAbility` forwards to the combat module; `restore` sets HP to full and calls
   * combat's `refill`; `clearAbilities` starts a new run (the game calls it with the run reset).
   */
  grantAbility?(id: AbilityId): void;
  clearAbilities?(): void;
  restore?(ctx: SimContext): void;
  /**
   * Optional (ink caches, plan §11.11): heal a LIVING player by up to `pips`, never above the maximum. Returns the
   * pips actually healed (0 at full HP or when dead), so the game spends the pickup and emits `pickup` only when
   * the return value is > 0. No event is emitted by the player.
   */
  heal?(pips: number): number;
}

export const isPlayerActor = (a: Actor | null | undefined): a is PlayerActor =>
  !!a && a.faction === 'player' && typeof (a as Partial<PlayerActor>).stealth === 'function';

/** Constructor options every Player implementation accepts (`createPlayer(opts)` in src/mechanics/player). */
export interface PlayerOptions {
  spawn: Vec3;
  /** Initial body yaw (Level.spawns.playerYaw). */
  yaw?: number;
  /** Defaults to noCombat(). */
  combat?: PlayerCombatModule;
  /** Defaults to PLAYER_ID. */
  id?: number;
}
