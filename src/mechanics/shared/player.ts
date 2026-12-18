// The player seam: how the Player actor composes MOTOR (movement) + COMBAT (weapons) + HEALTH.
// Owned by the mechanics lead. Movement implements `PlayerActor` + `MotorView`; combat implements
// `PlayerCombatModule`; neither imports the other — the POC page / game wires them:
//
//     const player = createPlayer({ spawn, combat: createPlayerCombat() });   // player/ + combat/
//
// PER-STEP ORDER inside PlayerActor.update(ctx) (reference implementation: testing/stubs.ts StubPlayer):
//   1. health/regen/respawn timers
//   2. directive = combat.update(ctx, self, motor)   — combat reads input + last step's motor state, runs its
//      attack state machine, delivers hits, spawns shurikens, emits events, and RETURNS a MotorDirective
//   3. motor step with that directive                — the motor owns pos/vel and every locomotion state
//   4. view() = motor anim, overridden by directive.anim when combat supplies one
// Combat never writes pos/vel directly; it only asks through the directive. The motor never reads attack input.
//
// STALE STATE: the Player keeps the last directive only for view()/receiveHit of the SAME step. When the motor is in
// 'hurt' or 'dead', or right after respawn, combat.update is not called and the directive is FREE (no anim override,
// no combat invulnerability, no combat noise). Death clears stealth outputs (hidden false, noise 0); respawn resets
// every motor flag (dodge i-frames, cooldowns, crouch height, contacts).
// HAZARDS: 'deepWater' and 'killPlane' cost PLAYER.hazardDamage pips and return the player to the last safe ground
// (dead only at 0 HP) — they are not an instant kill.
import type { Actor, AnimState, Facing, SimContext } from '../../core/contract';
import type { Vec2 } from '../../core/math';
import type { StealthProfile } from './perception';

/** Coarse locomotion mode of the motor — what combat needs to know. The motor may have finer internal states. */
export type MotorMode =
  | 'ground' // idle / walk / run / sprint / skid / land / crouch / sneak
  | 'air' // jump / double jump / fall / wall jump
  | 'slide'
  | 'dodge' // ground roll (i-frames)
  | 'airDash' // (i-frames)
  | 'wallSlide'
  | 'wallRun'
  | 'climb'
  | 'ledgeHang'
  | 'mantle' // includes vault
  | 'swim' // wading / swimming in water (water-skip counts as 'ground')
  | 'hurt' // hitstun
  | 'dead';

/** Read-only motor state for combat, AI helpers and tests. Values are those at the end of the previous step. */
export interface MotorView {
  readonly pos: Vec2; // feet center
  readonly vel: Vec2;
  readonly facing: Facing;
  readonly mode: MotorMode;
  /** Seconds in the current mode. */
  readonly modeTime: number;
  readonly grounded: boolean;
  readonly wallSide: -1 | 0 | 1;
  /** Current body height (CROUCH_HEIGHT while crouched / sliding / rolling). */
  readonly height: number;
  readonly sneaking: boolean;
  /** Dodge / air-dash i-frames are active. */
  readonly dodgeInvulnerable: boolean;
  /** Torso centre: origin of melee arcs and thrown shurikens. */
  center(): Vec2;
}

/** Modes in which a new attack / throw may START. (Slide, wall-slide and climb allow throws only — see canThrowIn.) */
export const canAttackIn = (m: MotorMode): boolean => m === 'ground' || m === 'air' || m === 'swim';
export const canThrowIn = (m: MotorMode): boolean =>
  m === 'ground' || m === 'air' || m === 'swim' || m === 'slide' || m === 'wallSlide' || m === 'climb' || m === 'ledgeHang';

/** Animation override supplied by combat while an action plays. */
export interface AnimOverride {
  anim: AnimState; // 'swipe' | 'airSwipe' | 'chargeWindup' | 'chargeSpin' | 'throw' | 'assassinate'
  /** Seconds since the action began. */
  time: number;
  /** 0..1 progress through the action. */
  progress: number;
  comboIndex?: number;
  charge?: number;
  aim?: Vec2 | null;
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
  /** May input flip facing? */
  allowTurn: boolean;
  /** May the motor enter wall-run / climb / ledge-grab / slide? */
  allowParkour: boolean;
  /** Caps |vx| from input (sprint is not allowed while charging), px/s. */
  maxSpeed?: number;
  /** One-shot: set facing before moving. */
  face?: Facing;
  /** One-shot: replace horizontal / vertical velocity before moving (swipe step, spin drive, pogo). */
  setVelX?: number;
  setVelY?: number;
  /** One-shot: teleport feet here if the body fits (assassination snap). Motor ignores it when blocked. */
  snapTo?: Vec2;
  /** Combat-granted invulnerability this step (assassination). */
  invulnerable?: boolean;
  /** Extra noise radius this step (sword swing), merged into StealthProfile.noiseRadius by the Player. */
  noise?: number;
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
 * so actions that must stand still — the ASSASSINATION — return `{ ...ROOTED, invulnerable: true, anim }` on every
 * step of the action. Assassination vertical rule: 'behind' adds the one-shot `snapTo` + `face` on its first step;
 * 'above' adds the one-shot `setVelY: 900` on its first step and then falls under normal gravity onto the target.
 */
export const ROOTED: Readonly<MotorDirective> = Object.freeze({
  moveScale: 0,
  gravityScale: 1,
  allowJump: false,
  allowDodge: false,
  allowTurn: false,
  allowParkour: false,
  setVelX: 0,
});

/** HUD numbers owned by combat. */
export interface CombatHud {
  shuriken: number;
  shurikenMax: number;
  charge: number;
  /** e.g. 'Assassinate' while a target is available, else null. */
  prompt: string | null;
}

export type InterruptReason = 'hurt' | 'dead' | 'respawn' | 'dodge' | 'parkour';

/** Implemented by src/mechanics/combat (createPlayerCombat). Plugged into the Player actor. */
export interface PlayerCombatModule {
  /** Step 2 of the per-step order. Uses ctx.input (the player's input). */
  update(ctx: SimContext, self: PlayerActor, motor: MotorView): MotorDirective;
  /**
   * The Player calls this when something outside combat ends the current action: a hit ('hurt'), death,
   * respawn, a dodge starting, or the motor entering a mode where canAttackIn() is false ('parkour').
   */
  interrupt(reason: InterruptReason): void;
  hud(): CombatHud;
}

/** Null object for pages without combat (movement POC, world POC). */
export const noCombat = (): PlayerCombatModule => ({
  update: () => FREE,
  interrupt: () => {},
  hud: () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null }),
});

/** Everything except the boss bar of HudView. */
export interface PlayerHud extends CombatHud {
  hp: number;
  maxHp: number;
  hidden: boolean;
  dead: boolean;
}

/** The player as other mechanics see it (enemies, boss, HUD assembly). Implemented by src/mechanics/player. */
export interface PlayerActor extends Actor {
  readonly motor: MotorView;
  /** Stealth state for enemy perception (see perception.ts). */
  stealth(): StealthProfile;
  hud(): PlayerHud;
  /** Teleport, restore HP, clear states; emits `playerRespawn`. */
  respawn(pos: Vec2, ctx: SimContext): void;
}

export const isPlayerActor = (a: Actor | null | undefined): a is PlayerActor =>
  !!a && a.faction === 'player' && typeof (a as Partial<PlayerActor>).stealth === 'function';

/** Constructor options every Player implementation accepts (`createPlayer(opts)` in src/mechanics/player). */
export interface PlayerOptions {
  spawn: Vec2;
  /** Defaults to noCombat(). */
  combat?: PlayerCombatModule;
  /** Defaults to PLAYER_ID. */
  id?: number;
}
