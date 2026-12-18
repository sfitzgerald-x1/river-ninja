// The player's weapons (3D): shadow-swipe combo, air swipe, circular charge spin, shurikens, assassinations and the
// lock-on — one PlayerCombatModule plugged into the Player actor (shared/player.ts, plan §1.1 and §3). Owned by combat.
//
// Combat never writes the player's pos / vel / yaw. Each step update() reads ctx.input + the MotorView (previous step's
// motor state), advances its machines, delivers hits (deliverHit only), spawns shurikens (throwShuriken only), emits
// events and RETURNS a fresh MotorDirective: one-shots (snapYaw, setVelXZ, setVelY, snapTo) appear only on the step
// that needs them, so an interrupted action can never leave the motor locked.
//
// ACTION MACHINE (one at a time)                          OVERLAYS (independent)
//   null ─attack / interact, assassination target→ assassinate ('behind': strike + ROOTED)      lock-on (Q / MMB)
//                                                  plunge ('above') → strike → assassinate        shuriken throw (R / RMB)
//   null ─attack (buffered)→ swipe[i] ─buffered press from the chain point→ swipe[i+1]           ammo regen
//   swipe ─finished while the press is still held ≥ chargeHold→ windup ─release→ spin → null
//   any ─interrupt(hurt | dead | dodge | parkour | respawn)→ null (charge lost)
import type { Actor, AnimState, ProjectileLike, SimContext } from '../../core/contract';
import { BODY_SIZE, moveDirWorld } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { addScaled3, boxCenter, clamp, distXZ, forwardFromYaw, lerp, yawOf } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { throwShuriken, type ShurikenFactory } from '../shared/enemy';
import { boxInWedge, clearPath, deg, facingWedge, HitOnce, hostileTo, swipePlaneNormal, targetsInSphere, targetsInWedge, type Wedge } from '../shared/hitbox';
import { assassinationSnap, findAssassinationTarget, isUnawareForAssassination, type AssassinationTarget } from '../shared/perception';
import { canAttackIn, canStartAttack, canThrowIn, FREE, ROOTED, type AnimOverride, type CombatHud, type InterruptReason, type MotorDirective, type MotorMode, type MotorView, type PlayerActor, type PlayerCombatModule } from '../shared/player';
import { chestOf, pickSoftTarget, stepTowardTarget, throwDirection, yawToward } from '../shared/targeting';
import { COMBAT, MOVE, STEALTH } from '../shared/tuning';
import { LockOn } from './lockOn';
import { isCuttable } from './shuriken';

/** Float slack for frame-counted windows (n · FIXED_DT vs. a tuning value). */
const EPS = 1e-6;
/** A plunge strikes when the feet are this close above the target's head (or the motor lands). */
const PLUNGE_STRIKE_GAP = 0.3;
/** Plunge steering speed cap (m/s). */
const PLUNGE_MAX_XZ = 14;
/** A plunge that lands this far above the target's head (stuck on a ledge) is abandoned instead of striking. */
const PLUNGE_ABORT_GAP = 1.0;
/**
 * Assassination anim: the strike lands at exactly this progress in both variants (plan §1.6) — a plunge's fall is
 * 0 → STRIKE_PROGRESS, a behind-kill starts there; then STRIKE_PROGRESS → 1 over COMBAT.assassinTime.
 */
export const STRIKE_PROGRESS = 0.3;
/** Modes the body is attached to a wall in: a plunge may start from them (the motor lets go on the snapYaw). */
const ATTACHED_MODES: readonly MotorMode[] = ['climb', 'ledgeHang', 'wallSlide', 'wallRun'];
/** A plunge whose feet end up this far below the target's feet has missed it. */
const PLUNGE_BELOW = 0.5;
/** Lower bound on the plunge's time-to-impact estimate (one 60 Hz step). */
const MIN_IMPACT_TIME = 1 / 60;
/** Ledge guard of the swipe lunge: probe the ground this far ahead of the feet… */
const LEDGE_PROBE = 0.6;
/** …and stop forcing the lunge when it is more than this far below them. */
const LEDGE_DROP = 1.0;

type SwipeSpec = {
  startup: number;
  active: number;
  recovery: number;
  radius: number;
  arcDeg: number;
  halfHeight: number;
  tiltDeg: number;
  damage: number;
  poise: number;
  knockback: number;
  heavy?: boolean;
};

interface SwipeAction {
  kind: 'swipe';
  spec: SwipeSpec;
  index: number;
  air: boolean;
  t: number;
  first: boolean;
  yaw: number;
  /** Full lunge speed of this combo step (ground swipes; 0 for air swipes). */
  step: number;
  /** The lunge is still being forced (ground swipes, until the end of the active frames, a ledge or leaving the ground). */
  driving: boolean;
  /** The soft / locked target chosen at the start: the lunge re-aims its speed at it every step and stops dead at it. */
  target: Actor | null;
  /** The blade has struck its target: the lunge stops (never chase a body the hit knocked back). */
  struck: boolean;
  once: HitOnce;
  pogo: boolean;
}
interface WindupAction {
  kind: 'windup';
  t: number;
  first: boolean;
}
interface SpinAction {
  kind: 'spin';
  t: number;
  first: boolean;
  charge: number;
  yaw: number;
  once: HitOnce;
}
interface PlungeAction {
  kind: 'plunge';
  t: number;
  first: boolean;
  target: Actor;
  yaw: number;
  /** The motor has left the ground since the plunge began (stepping off a ledge takes a few steps). */
  airborne: boolean;
  /** Estimated fall time to the target's head (anim progress 0 → STRIKE_PROGRESS over it, clamped until contact). */
  est: number;
}
interface AssassinAction {
  kind: 'assassinate';
  t: number;
  first: boolean;
  yaw: number;
  snapTo: Vec3 | null;
  /** Seconds the plunge before this strike took (0 for 'behind'); reported in animTime. */
  lead: number;
}
/** Every action records whether it started in the cancellable tail of a dodge roll (see canStartAttack). */
type CombatAction = (SwipeAction | WindupAction | SpinAction | PlungeAction | AssassinAction) & { inRoll?: boolean };

export interface PlayerCombatDeps {
  shuriken: ShurikenFactory;
  /** Live projectiles the kit's factory created (enables cutting enemy shurikens with the sword). */
  projectiles?: () => readonly ProjectileLike[];
  /** Drop dead projectiles from that registry; called once at the start of every combat update. */
  prune?: () => void;
}

const swipeTotal = (s: SwipeSpec) => s.startup + s.active + s.recovery;
/** A ground swipe may be cancelled by a jump from the combo chain point (never inside its active frames). */
/** The cut sweep stops this fraction of a step short of the projectile's first impact (never at / past the surface). */
const CUT_T_EPS = 1e-4;
const jumpCancelFrom = (s: SwipeSpec) => Math.max(COMBAT.comboChainFrom, s.startup + s.active);
const inActive = (t: number, s: { startup: number; active: number }) => t >= s.startup - EPS && t < s.startup + s.active - EPS;

/** Charge 0..1 for a press held `holdT` seconds: 0 at COMBAT.chargeHold, 1 at COMBAT.chargeFull. */
export const chargeFor = (holdT: number): number => {
  const c = (holdT - COMBAT.chargeHold) / (COMBAT.chargeFull - COMBAT.chargeHold);
  return c <= EPS ? 0 : c >= 1 - EPS ? 1 : c; // snap only the exact boundaries (n · FIXED_DT float residue)
};

/** Spin numbers for a charge value. */
export function spinFor(charge: number) {
  const s = COMBAT.spin;
  return {
    radius: lerp(s.radiusMin, s.radiusMax, charge),
    damage: lerp(s.damageMin, s.damageMax, charge),
    poise: lerp(s.poiseMin, s.poiseMax, charge),
    speed: lerp(s.speedMin, s.speedMax, charge),
    heavy: charge >= s.heavyFrom - EPS,
  };
}

export class PlayerCombat implements PlayerCombatModule {
  private action: CombatAction | null = null;
  readonly lock = new LockOn();
  // attack press / hold tracking (own clock — works for scripted input and the real Input alike)
  private holding = false;
  private holdT = 0;
  private chargeArmed = false;
  private buffer = 0;
  /** The attack buffer survives the one step deferred by a jump-cancel (it must not expire before start() sees it). */
  private carryAttack = false;
  // combo
  private lastIndex: number | null = null;
  private sinceSwipe = Infinity;
  /**
   * Seconds since the last jump press made during a swipe — our own copy of the motor's jump buffer (MOVE.jumpBuffer),
   * used only while the motor does not publish `MotorView.jumpBuffered`.
   */
  private jumpPressT = Infinity;
  private airSwipes = 0;
  // shurikens
  private ammo: number = COMBAT.shurikenMax;
  private regenT = 0;
  private throwCd = 0;
  /**
   * The current throw, from its press: released (spawned) at COMBAT.throwStartup, its upper-body anim override lasts
   * COMBAT.throwAnimTime. `dir` = the aim captured at the press (camera ray); `released` once the shuriken left the hand.
   */
  private throwing: { t: number; dir: Vec3; released: boolean } | null = null;
  // assassination prompt
  private assassin: AssassinationTarget | null = null;
  private chargeNow = 0;
  /** The swipe lunge velocity forced this step (see swipeDrive), else null. */
  private drive: { x: number; z: number } | null = null;
  /** The attack press that started the current hold was released THIS step (its time is already in holdT). */
  private releasedNow = false;

  constructor(private deps: PlayerCombatDeps) {}

  // ------------------------------------------------------------------------------------------ PlayerCombatModule
  hud(): CombatHud {
    return {
      shuriken: this.ammo,
      shurikenMax: COMBAT.shurikenMax,
      charge: this.chargeNow,
      prompt: this.assassin && this.action === null ? 'Assassinate' : null,
      lockOn: this.lock.target ? chestOf(this.lock.target) : null,
    };
  }

  interrupt(reason: InterruptReason): void {
    this.action = null;
    this.chargeNow = 0;
    this.chargeArmed = false;
    this.holding = false;
    this.buffer = 0;
    this.carryAttack = false;
    this.lastIndex = null;
    this.assassin = null;
    this.drive = null;
    if (this.throwing && !this.throwing.released) this.ammo = Math.min(COMBAT.shurikenMax, this.ammo + 1); // never left the hand
    this.throwing = null;
    if (reason === 'dead' || reason === 'respawn') {
      this.lock.drop();
      this.airSwipes = 0;
      if (reason === 'respawn') {
        this.ammo = COMBAT.shurikenMax;
        this.regenT = 0;
      }
    }
  }

  update(ctx: SimContext, self: PlayerActor, motor: MotorView): MotorDirective {
    const input = ctx.input;
    const dt = ctx.dt;
    this.deps.prune?.();
    // ---- timers
    if (this.ammo < COMBAT.shurikenMax) {
      this.regenT += dt;
      if (this.regenT >= COMBAT.shurikenRegen - EPS) {
        this.ammo++;
        this.regenT = 0;
      }
    } else this.regenT = 0;
    this.throwCd = Math.max(0, this.throwCd - dt);
    if (this.carryAttack) this.carryAttack = false;
    else this.buffer = Math.max(0, this.buffer - dt);
    if (this.action?.kind !== 'swipe') this.sinceSwipe += dt;
    this.jumpPressT += dt;
    if (input.pressed.jump && this.action?.kind === 'swipe') this.jumpPressT = 0;
    if (motor.grounded) this.airSwipes = 0;
    // ---- attack hold clock: holdT = time from the press step to THIS step, the release step included
    this.releasedNow = false;
    if (input.pressed.attack) {
      this.holding = true;
      this.holdT = 0;
      this.buffer = COMBAT.attackBuffer;
    } else if (this.holding) {
      this.holdT += dt;
      if (!input.down.attack) {
        this.holding = false;
        this.releasedNow = true;
      }
    }

    this.lock.update(ctx, self);
    const a = this.action;
    if (a) {
      a.t += dt;
      a.first = false;
    }
    // an action in progress dies when the motor leaves the modes that can attack (the real Player also interrupts)
    // (an action started in the cancellable tail of a dodge roll keeps running while the motor still reports 'dodge':
    // the real motor ends the roll when it sees the action's anim; the StubPlayer just lets the roll run out)
    const keeps = (k: CombatAction) => k.kind === 'plunge' || k.kind === 'assassinate' || canAttackIn(motor.mode) || (motor.mode === 'dodge' && k.inRoll);
    // an air swipe that reaches the water ends there (no late hit, no pogo off the surface)
    const splashed = this.action?.kind === 'swipe' && this.action.air && motor.mode === 'swim';
    if (this.action && (splashed || motor.mode === 'hurt' || motor.mode === 'dead' || !keeps(this.action))) {
      this.action = null;
      this.chargeArmed = false;
    }
    // a jump-cancel hands this step to the motor's jump: no new action may start on it (a queued attack keeps its
    // buffer and becomes an air swipe next step) — otherwise a pending attack would eat the jump and loop ground swipes
    const jumpCancelled = this.advance(ctx, self, motor);
    // ONE predicate for the prompt and for its activation: idle, a mode that can attack, a valid opening
    // (not on a jump-cancel step: the jump keeps priority and E is not replayed afterwards)
    this.assassin = !jumpCancelled && this.action === null ? this.opening(ctx, self, motor) : null;
    const before = this.action;
    if (!jumpCancelled) this.start(ctx, self, motor);
    else if (this.buffer > EPS) this.carryAttack = true;
    if (this.action && this.action !== before) this.action.inRoll = motor.mode === 'dodge';
    if (!this.holding && this.action?.kind !== 'windup') this.chargeArmed = false;
    this.chargeNow = this.action?.kind === 'windup' ? chargeFor(this.holdT) : 0;
    const pogo = this.strike(ctx, self, motor);
    this.drive = this.swipeDrive(ctx, self, motor); // after the strike: contact brakes the lunge on the same tick
    this.handleThrow(ctx, self, motor);
    return this.directive(motor, pogo);
  }

  /**
   * A jump the motor will perform as soon as the directive allows it: pressed this step, or still in the motor's
   * jump buffer. The motor's own `jumpBuffered` wins when it publishes one — specified as still valid through the
   * UPCOMING motor step (the motor projects its buffer by the current dt); until then we mirror its buffer with the
   * same constant, which matches the motor at the expiry boundary.
   */
  private jumpWanted(ctx: SimContext, motor: MotorView): boolean {
    if (ctx.input.pressed.jump) return true;
    const published = motor.jumpBuffered;
    if (published !== undefined) return published;
    return this.jumpPressT <= MOVE.jumpBuffer + EPS;
  }

  // ------------------------------------------------------------------------------------------ transitions
  /** Advance / finish the running action; true exactly when a ground swipe was jump-cancelled on this step. */
  private advance(ctx: SimContext, self: PlayerActor, motor: MotorView): boolean {
    const a = this.action;
    if (!a) return false;
    switch (a.kind) {
      case 'swipe':
        if (a.t >= swipeTotal(a.spec) - EPS) {
          if (!a.air) {
            this.lastIndex = a.index;
            this.sinceSwipe = 0;
          }
          this.action = null;
        } else if (!a.air && motor.grounded && this.jumpWanted(ctx, motor) && a.t >= jumpCancelFrom(a.spec) - EPS) {
          // jump-cancel (like the dodge): from the chain point a jump — pressed now or still buffered by the motor —
          // ends a ground swipe on the step the motor jumps; the combo index survives
          this.lastIndex = a.index;
          this.sinceSwipe = 0;
          this.action = null;
          return true;
        }
        return false;
      case 'windup':
        if (!this.holding) this.startSpin(ctx, self, motor);
        return false;
      case 'spin': {
        const s = COMBAT.spin;
        const rec = a.t - s.active;
        if (a.t >= s.active + s.recovery - EPS) this.action = null;
        else if (rec >= s.cancelFrom - EPS && ctx.input.pressed.jump && motor.grounded) this.action = null; // jump-cancel
        return false;
      }
      case 'plunge': {
        const t = a.target;
        if (!t.alive() || !ctx.actors.includes(t) || a.t >= COMBAT.assassinPlungeMaxTime - EPS) {
          this.action = null; // gone / dead / too long: abort (no event, no hit, invulnerability ends this step)
          return false;
        }
        const gap = motor.pos.y - t.bounds().max.y;
        if (motor.pos.y < t.pos.y - PLUNGE_BELOW) {
          this.action = null; // fell past it (or it was lifted away): no strike from below
          return false;
        }
        if (!motor.grounded) a.airborne = true;
        if (gap <= PLUNGE_STRIKE_GAP || (motor.grounded && a.airborne)) {
          // the strike needs contact: close horizontally, nothing in between, the target still unaware
          const contact =
            gap <= PLUNGE_ABORT_GAP &&
            distXZ(motor.pos, t.pos) <= COMBAT.assassinAboveRadius &&
            clearPath(ctx, motor.center(), t.bounds()) &&
            isUnawareForAssassination(t.awareness());
          if (contact) this.assassinate(ctx, self, t, yawToward(motor.pos, t.pos), null, a.t);
          else this.action = null;
        }
        return false;
      }
      case 'assassinate':
        if (a.t >= COMBAT.assassinTime - EPS) this.action = null;
        return false;
    }
  }

  /**
   * The assassination opening the prompt advertises (and a press would take): any opening when an attack may start;
   * from a wall (climb / hang / wall slide / wall run) only a plunge ('above') — E lets go and plunges.
   */
  private opening(ctx: SimContext, self: PlayerActor, motor: MotorView): AssassinationTarget | null {
    if (motor.mode === 'swim') return null; // no assassination from the water (a plunge needs footing above the target)
    if (canStartAttack(motor)) return findAssassinationTarget(ctx, self);
    if (!ATTACHED_MODES.includes(motor.mode)) return null;
    const o = findAssassinationTarget(ctx, self);
    return o?.kind === 'above' ? o : null;
  }

  /** Start a new action from presses / holds. */
  private start(ctx: SimContext, self: PlayerActor, motor: MotorView): void {
    const input = ctx.input;
    const a = this.action;
    // assassination replaces the swipe when the prompt shows (this.assassin is only set where it may start)
    if (!a && this.assassin && (input.pressed.interact || input.pressed.attack)) {
      const { target, kind } = this.assassin;
      this.buffer = 0;
      this.chargeArmed = false;
      // an assassination cancels a throw still in the hand: no shuriken leaves during the silent kill, ammo refunded
      if (this.throwing && !this.throwing.released) {
        this.ammo = Math.min(COMBAT.shurikenMax, this.ammo + 1);
        this.throwing = null;
      }
      if (kind === 'behind') {
        const snap = assassinationSnap(target, BODY_SIZE.player.radius);
        this.assassinate(ctx, self, target, snap.yaw, snap.pos);
      } else {
        const est = clamp((motor.pos.y - target.bounds().max.y) / COMBAT.assassinPlungeSpeed, MIN_IMPACT_TIME, COMBAT.assassinPlungeMaxTime);
        this.action = { kind: 'plunge', t: 0, first: true, target, yaw: yawToward(motor.pos, target.pos), airborne: !motor.grounded, est };
      }
      this.assassin = null;
      return;
    }
    if (!canStartAttack(motor)) return;
    // charge: the swipe finished and the press that started it is still held (or was released on this very step
    // having reached the threshold: windup + release in one step)
    if (!a && this.chargeArmed && (this.holding || this.releasedNow) && this.holdT >= COMBAT.chargeHold - EPS) {
      this.action = { kind: 'windup', t: 0, first: true };
      ctx.events.emit('chargeStart', { ownerId: self.id, pos: motor.center() });
      if (this.releasedNow) this.startSpin(ctx, self, motor);
      return;
    }
    if (this.buffer <= 0) return;
    if (!a) {
      this.buffer = 0;
      // SWIM RULE: in the water an attack is the ground chain (no air-swipe budget, no pogo); the lunge is never forced
      // there (swipeDrive stops forcing whenever the motor is not grounded), the motor caps drives at swim speed anyway
      if (motor.grounded || motor.mode === 'swim') this.startSwipe(ctx, self, motor, this.nextIndex(), false);
      else if (this.airSwipes < COMBAT.airSwipe.perAirtime) {
        this.startSwipe(ctx, self, motor, this.airSwipes, true);
        this.airSwipes++;
      }
      return;
    }
    // buffered chain into the next combo step (cancels recovery; never cuts the active frames short)
    if (a.kind === 'swipe' && !a.air && a.index < 2 && a.t >= Math.max(COMBAT.comboChainFrom, a.spec.startup + a.spec.active) - EPS && (motor.grounded || motor.mode === 'swim')) {
      this.buffer = 0;
      this.startSwipe(ctx, self, motor, a.index + 1, false);
    }
  }

  private nextIndex(): number {
    if (this.lastIndex === null || this.lastIndex >= 2 || this.sinceSwipe > COMBAT.comboReset + EPS) return 0;
    return this.lastIndex + 1;
  }

  /** Horizontal direction the player wants to attack in: move input if held, else the camera's forward. */
  private wantDir(ctx: SimContext): Vec3 {
    const m = moveDirWorld(ctx.input);
    const l = Math.hypot(m.x, m.z);
    return l > 0.1 ? { x: m.x / l, y: 0, z: m.z / l } : forwardFromYaw(ctx.input.cameraYaw);
  }

  /** Soft targeting: the lock target if it is in reach, else the best enemy around the wanted direction. */
  private meleeTarget(ctx: SimContext, self: PlayerActor, want: Vec3): Actor | null {
    const lt = this.lock.target;
    if (lt && lt.alive()) {
      const c = chestOf(lt);
      const o = chestOf(self);
      if (Math.hypot(c.x - o.x, c.z - o.z) <= COMBAT.softRange) return lt;
    }
    return pickSoftTarget(ctx, self, want);
  }

  private startSwipe(ctx: SimContext, self: PlayerActor, motor: MotorView, index: number, air: boolean): void {
    const spec: SwipeSpec = air ? COMBAT.airSwipe : COMBAT.swipes[index];
    const want = this.wantDir(ctx);
    const target = this.meleeTarget(ctx, self, want);
    const yaw = target ? yawToward(motor.pos, target.pos) : yawOf(want);
    const step = air ? 0 : COMBAT.swipes[index].step;
    this.chargeArmed = this.holding;
    this.action = { kind: 'swipe', spec, index, air, t: 0, first: true, yaw, step, driving: !air, target, struck: false, once: new HitOnce(), pogo: false };
    const dir = forwardFromYaw(yaw);
    ctx.events.emit('swipe', {
      ownerId: self.id,
      pos: motor.center(),
      dir,
      planeNormal: swipePlaneNormal(dir, spec.tiltDeg),
      radius: spec.radius,
      arc: deg(spec.arcDeg),
      comboIndex: index,
      air,
    });
  }

  private startSpin(ctx: SimContext, self: PlayerActor, motor: MotorView): void {
    const charge = chargeFor(this.holdT);
    const lt = this.lock.target;
    const yaw = lt && lt.alive() ? yawToward(motor.pos, lt.pos) : motor.yaw;
    this.action = { kind: 'spin', t: 0, first: true, charge, yaw, once: new HitOnce() };
    this.chargeArmed = false;
    ctx.events.emit('chargeRelease', { ownerId: self.id, pos: motor.center(), radius: spinFor(charge).radius, charge });
  }

  /** Emit `assassinate`, deliver the killing blow, then hold the ROOTED strike pose for COMBAT.assassinTime. */
  private assassinate(ctx: SimContext, self: PlayerActor, target: Actor, yaw: number, snapTo: Vec3 | null, lead = 0): void {
    ctx.events.emit('assassinate', { attackerId: self.id, targetId: target.id, pos: boxCenter(target.bounds()), yaw });
    deliverHit(
      ctx,
      target,
      makeHit(self, target, { kind: 'assassination', damage: COMBAT.assassinDamage, knockback: COMBAT.assassinKnockback, heavy: true, poiseDamage: COMBAT.assassinPoise, lift: 0 }),
    );
    this.action = { kind: 'assassinate', t: 0, first: true, yaw, snapTo, lead };
  }

  // ------------------------------------------------------------------------------------------ swipe lunge
  /**
   * The swipe step is a short committed lunge, forced every step through startup + active (a one-shot velocity would be
   * eaten by the motor's ground deceleration within ~4 steps) — but only while grounded and never off a ledge:
   *  - the motor left the ground → stop forcing (momentum is the motor's again);
   *  - the ground LEDGE_PROBE ahead is more than LEDGE_DROP below the feet → stop and brake (never carries over an edge);
   *  - with a target, the speed is re-aimed every step from current positions (stepTowardTarget over the remaining time),
   *    and the lunge brakes dead at the end of the active frames instead of sliding on into it.
   * Returns the horizontal velocity to force this step, or null.
   */
  private swipeDrive(ctx: SimContext, self: PlayerActor, motor: MotorView): { x: number; z: number } | null {
    const a = this.action;
    if (a?.kind !== 'swipe' || !a.driving) return null;
    const lungeEnd = a.spec.startup + a.spec.active;
    // never forced off the ground, and never in the water (whatever the motor reports as grounded there)
    if (!motor.grounded || motor.mode === 'swim') {
      a.driving = false;
      return null;
    }
    if (a.t >= lungeEnd - EPS) {
      a.driving = false;
      return a.target ? { x: 0, z: 0 } : null;
    }
    const f = forwardFromYaw(a.yaw);
    const ahead = ctx.physics.groundHeight(motor.pos.x + f.x * LEDGE_PROBE, motor.pos.z + f.z * LEDGE_PROBE, motor.pos.y + 0.5).y;
    if (motor.pos.y - ahead > LEDGE_DROP) {
      a.driving = false;
      return { x: 0, z: 0 };
    }
    let speed = a.step;
    const t = a.target;
    if (t) speed = !a.struck && t.alive() && ctx.actors.includes(t) ? stepTowardTarget(self, t, a.step, Math.max(lungeEnd - a.t, ctx.dt)) : 0;
    return { x: f.x * speed, z: f.z * speed };
  }

  // ------------------------------------------------------------------------------------------ hits
  /** Deliver hits of the active frames; returns true when an air swipe should pogo this step. */
  private strike(ctx: SimContext, self: PlayerActor, motor: MotorView): boolean {
    const a = this.action;
    const hostile = hostileTo(self.faction);
    if (a?.kind === 'swipe' && inActive(a.t, a.spec)) {
      const w = this.wedgeOf(a, motor);
      let landed = false;
      for (const t of targetsInWedge(ctx, w, hostile)) {
        if (!a.once.first(t.id)) continue;
        const res = deliverHit(
          ctx,
          t,
          makeHit(self, t, { kind: 'swipe', damage: a.spec.damage, knockback: a.spec.knockback, heavy: !!a.spec.heavy, poiseDamage: a.spec.poise, from: motor.pos }),
        );
        landed = landed || res.applied;
        if (t === a.target) a.struck = true;
      }
      this.cutShurikens(ctx, self, w.center, (p, r) => boxInWedge({ min: addScaled3(p, { x: 1, y: 1, z: 1 }, -r), max: addScaled3(p, { x: 1, y: 1, z: 1 }, r) }, w));
      if (a.air && landed && !a.pogo && motor.mode !== 'swim') {
        a.pogo = true;
        return true;
      }
      return false;
    }
    if (a?.kind === 'spin' && a.t < COMBAT.spin.active - EPS) {
      const sp = spinFor(a.charge);
      const c = motor.center();
      const band = { yMin: c.y - COMBAT.spin.halfHeight, yMax: c.y + COMBAT.spin.halfHeight };
      for (const t of targetsInSphere(ctx, c, sp.radius, hostile, band)) {
        if (!a.once.first(t.id)) continue;
        deliverHit(ctx, t, makeHit(self, t, { kind: 'spin', damage: sp.damage, knockback: COMBAT.spin.knockback, heavy: sp.heavy, poiseDamage: sp.poise, from: motor.pos }));
      }
      this.cutShurikens(ctx, self, c, (p, r) => p.y + r >= band.yMin && p.y - r <= band.yMax && Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z) <= sp.radius + r);
    }
    return false;
  }

  /** The swipe's hit wedge at the current chest position. */
  wedgeOf(a: SwipeAction, motor: MotorView): Wedge {
    return facingWedge(motor.center(), a.yaw, a.spec.radius, a.spec.arcDeg, a.spec.halfHeight);
  }

  /**
   * Destroy live, flying enemy projectiles (shurikens AND arrows) the active volume touches this step, in sight of the
   * blade; emit `deflect` at each (no damage, no ricochet). SWEPT: the player acts before projectiles move, so the test
   * covers the path the projectile is about to fly this step ([pos, pos + vel·dt], sampled at ≤ its radius) — a fast
   * arrow (34 m/s, 0.57 m per step) cannot slip between two frames of a correctly timed swipe.
   */
  private cutShurikens(ctx: SimContext, self: PlayerActor, origin: Vec3, inside: (p: Vec3, r: number) => boolean): void {
    const list = this.deps.projectiles?.();
    if (!list) return;
    for (const p of list) {
      if (!p.alive() || !isCuttable(p)) continue;
      const v = p.view();
      if (v.stuck || v.owner === self.faction) continue;
      // only the part of this step's flight it can actually reach: up to its first impact (a wall, the terrain, or the
      // body it would hit — the player's own included), never past it: the blade intercepts BEFORE the impact
      const f = p.flightPreview(ctx);
      if (!f || f.tMax <= 0) continue;
      const reach = Math.max(0, f.tMax - CUT_T_EPS);
      const len = Math.hypot(f.d.x, f.d.y, f.d.z) * reach;
      const n = Math.max(1, Math.ceil(len / Math.max(0.05, p.radius)));
      for (let i = 0; i <= n; i++) {
        const q = addScaled3(f.from, f.d, (reach * i) / n);
        if (!inside(q, p.radius) || !ctx.physics.lineOfSight(origin, q)) continue;
        p.cut();
        ctx.events.emit('deflect', { attackerId: self.id, targetId: p.id, pos: q });
        break;
      }
    }
  }


  // ------------------------------------------------------------------------------------------ shurikens
  private handleThrow(ctx: SimContext, self: PlayerActor, motor: MotorView): void {
    const input = ctx.input;
    const busy = this.action?.kind === 'assassinate' || this.action?.kind === 'plunge';
    let th = this.throwing;
    if (th) {
      th.t += ctx.dt;
      if (th.released && th.t >= COMBAT.throwAnimTime - EPS) th = this.throwing = null;
    }
    if (input.pressed.throw && !busy && (!th || th.released) && this.ammo > 0 && this.throwCd <= EPS && canThrowIn(motor.mode)) {
      this.ammo--;
      this.throwCd = COMBAT.throwCooldown;
      th = this.throwing = { t: 0, dir: throwDirection(ctx, self, motor.center(), input, this.lock.target), released: false };
    }
    if (!th || th.released || th.t < COMBAT.throwStartup - EPS) return;
    const a = this.action;
    if (a?.kind === 'swipe' && inActive(a.t, a.spec)) return; // never during the sword's active frames
    if (!canThrowIn(motor.mode)) return;
    th.released = true;
    const chest = motor.center();
    // aim taken at the press (what was under the crosshair then); a lock target is re-aimed from the current chest
    const lt = this.lock.target;
    const dir = lt && lt.alive() ? throwDirection(ctx, self, chest, input, lt) : th.dir;
    th.dir = dir;
    throwShuriken(ctx, this.deps.shuriken, {
      ownerId: self.id,
      faction: self.faction,
      pos: chest, // from the chest: the first swept segment starts here, so nothing in front of the body is skipped
      vel: { x: dir.x * COMBAT.shurikenSpeed, y: dir.y * COMBAT.shurikenSpeed, z: dir.z * COMBAT.shurikenSpeed },
      damage: COMBAT.shurikenDamage,
      hitKind: 'shuriken',
      poiseDamage: COMBAT.shurikenPoise,
    });
  }

  // ------------------------------------------------------------------------------------------ directive
  private directive(motor: MotorView, pogo: boolean): MotorDirective {
    const lt = this.lock.target;
    const lock: Partial<MotorDirective> = lt ? { faceYaw: yawToward(motor.pos, lt.pos), targetId: lt.id } : { targetId: null };
    const a = this.action;
    if (!a) {
      const d: MotorDirective = { ...FREE, ...lock };
      if (this.throwing) d.anim = this.throwOverride();
      return d;
    }
    switch (a.kind) {
      case 'swipe': {
        const s = a.spec;
        const active = inActive(a.t, s);
        const recovering = a.t >= s.startup + s.active - EPS;
        const d: MotorDirective = {
          ...FREE,
          ...lock,
          moveScale: a.air ? 1 : COMBAT.swipeMoveScale,
          gravityScale: a.air && active ? COMBAT.airSwipe.gravityScale : 1,
          allowTurn: false,
          allowDodge: true,
          allowJump: a.air ? recovering : a.t >= jumpCancelFrom(s) - EPS, // ground: the jump-cancel point; air: double jump in recovery
          allowParkour: recovering,
          anim: { anim: (a.air ? 'airSwipe' : 'swipe') as AnimState, time: a.t, progress: clamp(a.t / swipeTotal(s), 0, 1), comboIndex: a.index },
        };
        if (a.first) d.snapYaw = a.yaw;
        if (this.drive) d.setVelXZ = this.drive;
        if (active) d.noise = STEALTH.noiseAttack;
        if (pogo) d.setVelY = COMBAT.airSwipe.pogoVy;
        return d;
      }
      case 'windup':
        return {
          ...FREE,
          ...lock,
          moveScale: COMBAT.chargeMoveScale,
          maxSpeed: MOVE.runSpeed,
          // deliberate climbing / wall runs from the ground stay blocked while charging, but a FALLING player may still
          // make an emergency ledge grab (the mode change then interrupts the charge: interrupt('parkour'))
          allowParkour: motor.mode === 'air' && motor.vel.y < 0,
          anim: { anim: 'chargeWindup', time: a.t, progress: this.chargeNow, charge: this.chargeNow },
        };
      case 'spin': {
        const s = COMBAT.spin;
        const active = a.t < s.active - EPS;
        const canCancel = a.t - s.active >= s.cancelFrom - EPS;
        const d: MotorDirective = {
          ...FREE,
          targetId: lock.targetId,
          moveScale: active ? 0 : COMBAT.chargeMoveScale,
          gravityScale: active ? s.gravityScale : 1,
          allowTurn: false,
          allowJump: canCancel,
          allowDodge: canCancel,
          allowParkour: false,
          anim: { anim: 'chargeSpin', time: a.t, progress: clamp(a.t / (s.active + s.recovery), 0, 1), charge: a.charge },
        };
        if (a.first) d.snapYaw = a.yaw;
        if (active) {
          if (motor.mode !== 'swim') {
            // the spin's drive; not requested in the water (the spin itself works there as on the ground)
            const f = forwardFromYaw(a.yaw);
            const v = spinFor(a.charge).speed;
            d.setVelXZ = { x: f.x * v, z: f.z * v };
          }
          d.noise = STEALTH.noiseAttack;
        }
        return d;
      }
      case 'plunge': {
        const t = a.target;
        const head = t.bounds().max.y;
        const remain = Math.max(MIN_IMPACT_TIME, (motor.pos.y - head) / COMBAT.assassinPlungeSpeed);
        let vx = (t.pos.x - motor.pos.x) / remain;
        let vz = (t.pos.z - motor.pos.z) / remain;
        const sp = Math.hypot(vx, vz);
        if (sp > PLUNGE_MAX_XZ) {
          vx *= PLUNGE_MAX_XZ / sp;
          vz *= PLUNGE_MAX_XZ / sp;
        }
        const d: MotorDirective = {
          ...FREE,
          targetId: lock.targetId,
          moveScale: 0,
          allowJump: false,
          allowDodge: false,
          allowParkour: false,
          allowTurn: false,
          setVelXZ: { x: vx, z: vz },
          setVelY: -COMBAT.assassinPlungeSpeed,
          invulnerable: true,
          quiet: true, // assassinations are silent: no run noise stepping off a ledge, no landing noise
          anim: { anim: 'assassinate', time: a.t, progress: STRIKE_PROGRESS * Math.min(1, a.t / a.est) },
        };
        if (a.first) d.snapYaw = a.yaw;
        return d;
      }
      case 'assassinate': {
        const d: MotorDirective = {
          ...ROOTED,
          targetId: lock.targetId,
          invulnerable: true,
          quiet: true,
          anim: { anim: 'assassinate', time: a.lead + a.t, progress: STRIKE_PROGRESS + (1 - STRIKE_PROGRESS) * clamp(a.t / COMBAT.assassinTime, 0, 1) },
        };
        if (a.first) {
          d.snapYaw = a.yaw;
          if (a.snapTo) d.snapTo = a.snapTo;
        }
        return d;
      }
    }
  }

  /**
   * Throw anim: progress over COMBAT.throwAnimTime from the press. `aim` is set for the WHOLE throw (CharacterView: the
   * throw direction while anim === 'throw'): the aim captured at the press, then the actual release direction — so the
   * renderer turns the body to the target from the wind-up instead of snapping at the release frame.
   */
  private throwOverride(): AnimOverride {
    const t = this.throwing!;
    return { anim: 'throw', time: t.t, progress: clamp(t.t / COMBAT.throwAnimTime, 0, 1), aim: { ...t.dir } };
  }

  // ------------------------------------------------------------------------------------------ test / debug views
  /** The current action kind (POC debug, tests). */
  phase(): CombatAction['kind'] | 'idle' {
    return this.action?.kind ?? 'idle';
  }
  /** Active hit volume for debug drawing: a swipe wedge or the spin sphere, else null. */
  activeVolume(motor: MotorView): { wedge: Wedge } | { sphere: { center: Vec3; radius: number; halfHeight: number } } | null {
    const a = this.action;
    if (a?.kind === 'swipe' && inActive(a.t, a.spec)) return { wedge: this.wedgeOf(a, motor) };
    if (a?.kind === 'spin' && a.t < COMBAT.spin.active - EPS) return { sphere: { center: motor.center(), radius: spinFor(a.charge).radius, halfHeight: COMBAT.spin.halfHeight } };
    return null;
  }
  /** Combo index of the running swipe, else the one the next press would start. */
  comboIndex(): number {
    const a = this.action;
    return a?.kind === 'swipe' ? a.index : this.nextIndex();
  }
}

export function createPlayerCombat(deps: PlayerCombatDeps): PlayerCombat {
  return new PlayerCombat(deps);
}
