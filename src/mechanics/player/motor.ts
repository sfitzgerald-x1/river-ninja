// Movement & parkour motor (3D): the kinematic controller of the player. It alone owns pos / vel / yaw and every
// locomotion state (docs/mechanics/plan.md §2). Combat steers it only through the per-step MotorDirective.
//
// Integration convention (shared/kinematics.ts): semi-implicit Euler at FIXED_DT — gravity into vel.y first, then
// physics.moveAndCollide moves the body by vel·dt.
//
// Mode overview (MotorMode → finer internal flags):
//   ground  — run / sprint (latched) / walk / sneak / crouch; vault + wall-run + climb entries on wall contact
//   air     — jump, double jump, wall jump, coyote, buffer, apex hang, jump cut
//   slide   — slide, long jump out, crawl (`crawling`) under low ceilings
//   dodge / airDash — i-frame windows
//   wallRun — along the wall (`runUp` false) or straight up it (`runUp` true)
//   wallSlide, climb (`climbZone` for 'climb' volumes), ledgeHang, mantle (`vaulting` for vaults)
//   hurt / dead
import type { AnimState, GameEvents, InputState, SimContext, Solid, SurfaceKind } from '../../core/contract';
import { BODY_SIZE, CROUCH_HEIGHT, moveDirWorld } from '../../core/contract';
import type { Box3, Vec2, Vec3 } from '../../core/math';
import { boxContainsXZ, clamp, dampAngle, forwardFromYaw, lerp, rightFromYaw, yawOf } from '../../core/math';
import { bodyBox, type Contacts, type WallContact } from '../../core/physics';
import { applyGravity, placeOnGround } from '../shared/kinematics';
import { FREE, type MotorDirective, type MotorMode, type MotorView } from '../shared/player';
import { MOVE, PLAYER } from '../shared/tuning';

export const BODY_R = BODY_SIZE.player.radius;
export const STAND_HEIGHT = BODY_SIZE.player.height;
const EPS = 1e-6;
const DEG = Math.PI / 180;

/**
 * Feel constants not (yet) in shared/tuning.ts — shadowed locally while iterating and reported to the mechanics lead.
 */
export const LOCAL = {
  /** m/s² — ground speed above the current cap (after a slide boost, wall run, wall jump) bleeds at this rate while moving on. */
  overspeedBleed: 10,
  /** Ledges are grabbed from the air only when vy ≤ this (near the apex or falling), so a rising jump never stalls on a lip. */
  ledgeGrabMaxRise: 3,
  /** s a hang lasts before holding W converts it into a mantle (a readable grab rather than a 1-frame pop). */
  ledgeMinHang: 0.1,
  /** m/s forward along the wall-top after a mantle while W is held (mantle → run). */
  mantleExitSpeed: 5,
  /** m/s pushed into the wall while wall-running / sliding / climbing so the contact never flickers. */
  wallPress: 1,
  /** s of a climb leap (speed decays from climbLeapSpeed to climbUpSpeed: ≈ 1.4 m). */
  climbLeapTime: 0.2,
  /** Body top sits this far below the ledge top while hanging. */
  hangDrop: 0.1,
  /** Input (or velocity) counts as "toward the wall" above this dot product with −normal. */
  towardDot: 0.3,
  /** Ground entry into a wall run along needs at least this angle into the wall (grazing a wall while running does nothing). */
  wallRunGroundMinAngleDeg: 15,
  /** Slide steering rate (rad/s) toward the move input. */
  slideTurnRate: 2.5,
  skidTime: 0.15,
  /** Footstep intervals (s): plan §1.5. */
  footWalk: 0.32,
  footRun: 0.24,
  footSprint: 0.17,
  /** × jumpSpeed upward pop when climbing out of the top of a 'climb' zone. */
  climbZoneTopPop: 0.55,
  /** Landing events below this impact speed are not emitted (stairs, snap-down). */
  minLandImpact: 2,
} as const;

type JumpKind = GameEvents['jump']['kind'];

export interface Ledge {
  top: number;
  /** Wall normal (horizontal unit, pointing out of the wall toward the body). */
  normal: Vec3;
  /** Feet position on top of the ledge after the mantle. */
  dest: Vec3;
  /** Body height that fits at `dest` (standing, or crouched under a low roof). */
  destH: number;
  solid: Solid;
}

export interface MotorStepResult {
  /** A ground dodge or an air dash started this step (the Player resets the directive and interrupts combat). */
  dodgeStarted: boolean;
  /** Landing speed (m/s) if the motor landed this step, else 0. */
  landImpact: number;
  modeChanged: boolean;
}

/** This step's control input (mutable: a wall jump removes the input toward the wall). */
interface Ctl {
  input: InputState;
  d: MotorDirective;
  /** World move direction (length 0..1), after the wall-jump input lock. */
  wish: Vec3;
  wishMag: number;
  /** Raw stick (x = right, y = forward) for climbing / hanging (W/S/A/D as seen facing the wall). */
  stick: Vec2;
}

const dotXZ = (a: Vec3, b: Vec3): number => a.x * b.x + a.z * b.z;
const lenXZ = (a: Vec3): number => Math.hypot(a.x, a.z);
const unitXZ = (a: Vec3): Vec3 => {
  const l = Math.hypot(a.x, a.z);
  return l > 1e-9 ? { x: a.x / l, y: 0, z: a.z / l } : { x: 0, y: 0, z: 0 };
};

/** Move the horizontal velocity toward (tx, tz) by at most `step`. */
function steerXZ(vel: Vec3, tx: number, tz: number, step: number): void {
  const dx = tx - vel.x;
  const dz = tz - vel.z;
  const l = Math.hypot(dx, dz);
  if (l <= step || l < 1e-9) {
    vel.x = tx;
    vel.z = tz;
  } else {
    vel.x += (dx / l) * step;
    vel.z += (dz / l) * step;
  }
}

export class Motor implements MotorView {
  pos: Vec3;
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw: number;
  mode: MotorMode = 'air';
  modeTime = 0;
  grounded = false;
  wallNormal: Vec3 | null = null;
  height: number = STAND_HEIGHT;
  sneaking = false;
  sprinting = false;
  dodgeInvulnerable = false;
  crouched = false;
  /** Sim seconds this motor has run (anim timing). */
  time = 0;

  // --- jumping ---
  private jumpPending = false;
  private sincePress = Infinity;
  /** Seconds since the body left the ground without jumping (coyote). */
  airTime = 0;
  private canCoyote = false;
  airJumpAvailable = true;
  airDashAvailable = true;
  private jumpCutArmed = false;
  lastJump: JumpKind | null = null;
  // --- sprint ---
  sprintLatched = false;
  private sprintLowT = 0;
  // --- walls ---
  private wallCoyoteT = Infinity;
  private lastWallN: Vec3 = { x: 0, y: 0, z: -1 };
  private attachN: Vec3 = { x: 0, y: 0, z: -1 };
  private stickT = 0;
  lockT = 0;
  private lockN: Vec3 = { x: 0, y: 0, z: 0 };
  private wallRunUsed = new Set<number>();
  runUp = false;
  private runDir: Vec3 = { x: 0, y: 0, z: 1 };
  private runSpeed = 0;
  // --- climb / ledge / mantle / vault ---
  climbZone = false;
  climbDir: Vec2 | null = null;
  private leapT = 0;
  private leapDir: Vec2 = { x: 0, y: 1 };
  private climbLeapCd = 0;
  private ledgeRegrabT = 0;
  private ledge: Ledge | null = null;
  vaulting = false;
  private mantleFrom: Vec3 = { x: 0, y: 0, z: 0 };
  private mantleTo: Vec3 = { x: 0, y: 0, z: 0 };
  private mantleH: number = STAND_HEIGHT;
  private mantleDur: number = MOVE.mantleTime;
  private mantleArc = 0;
  private mantleExit: Vec3 = { x: 0, y: 0, z: 0 };
  // --- slide / dodge ---
  private slideT = 0;
  private slideYaw = 0;
  crawling = false;
  private sneakPressT = Infinity;
  dodgeCd = 0;
  private dashDir: Vec3 = { x: 0, y: 0, z: 1 };
  /** Increments with every dodge / air dash (the Player emits perfectDodge once per serial). */
  dodgeSerial = 0;
  private hurtFor: number = PLAYER.hitstun;
  // --- feedback ---
  private landT = 0;
  private skidT = 0;
  private footT = 0;
  groundSolid: Solid | null = null;
  /** Last position with feet on solid, dry, well-supported ground: hazard return point. */
  lastSafe: Vec3;
  anim: AnimState = 'fall';
  private animStart = 0;
  animTime = 0;
  /** Horizontal velocity before this step's collision (what a wall cancelled is added back). */
  private vPre: Vec3 = { x: 0, y: 0, z: 0 };
  private walls: WallContact[] = [];
  private lastImpactY = 0;
  private placed = false;

  private ctx!: SimContext;
  private res: MotorStepResult = { dodgeStarted: false, landImpact: 0, modeChanged: false };

  constructor(
    readonly id: number,
    spawn: Vec3,
    yaw = 0,
  ) {
    this.pos = { ...spawn };
    this.lastSafe = { ...spawn };
    this.yaw = yaw;
  }

  // ------------------------------------------------------------------ MotorView + debug readouts
  center(): Vec3 {
    return { x: this.pos.x, y: this.pos.y + this.height * 0.6, z: this.pos.z };
  }
  bounds(h = this.height, pos: Vec3 = this.pos): Box3 {
    return bodyBox({ pos, radius: BODY_R, height: h });
  }
  /** Jump-buffer seconds left (debug HUD). */
  bufferLeft(): number {
    return this.jumpPending ? Math.max(0, MOVE.jumpBuffer - this.sincePress) : 0;
  }
  /** Coyote seconds left (debug HUD). */
  coyoteLeft(): number {
    return this.mode === 'air' && this.canCoyote ? Math.max(0, MOVE.coyoteTime - this.airTime) : 0;
  }
  speedXZ(): number {
    return lenXZ(this.vel);
  }
  animProgress(): number {
    switch (this.mode) {
      case 'dodge':
        return clamp(this.modeTime / MOVE.dodgeTime, 0, 1);
      case 'airDash':
        return clamp(this.modeTime / MOVE.airDashTime, 0, 1);
      case 'mantle':
        return clamp(this.modeTime / this.mantleDur, 0, 1);
      case 'wallRun':
        return this.runUp ? clamp(this.modeTime / MOVE.wallRunUpTime, 0, 1) : 0; // wallRunUp is timed; along loops
      case 'hurt':
        return clamp(this.modeTime / this.hurtFor, 0, 1);
      default:
        return this.anim === 'land' ? clamp(1 - this.landT / MOVE.landTime, 0, 1) : 0;
    }
  }

  // ------------------------------------------------------------------ external commands (Player)
  /** Teleport and clear every state (respawn / hazard return / POC teleport). Lifts the feet onto the ground. */
  reset(pos: Vec3, physics: SimContext['physics'] | null, yaw = this.yaw): void {
    this.pos.x = pos.x;
    this.pos.y = pos.y;
    this.pos.z = pos.z;
    if (physics) placeOnGround(physics, this.pos, BODY_R);
    this.vel.x = this.vel.y = this.vel.z = 0;
    this.yaw = yaw;
    this.height = STAND_HEIGHT;
    this.crouched = false;
    this.grounded = false;
    this.wallNormal = null;
    this.walls = [];
    this.groundSolid = null;
    this.sneaking = false;
    this.sprinting = false;
    this.sprintLatched = false;
    this.sprintLowT = 0;
    this.dodgeInvulnerable = false;
    this.dodgeCd = 0;
    this.jumpPending = false;
    this.sincePress = Infinity;
    this.canCoyote = false;
    this.jumpCutArmed = false;
    this.airJumpAvailable = true;
    this.airDashAvailable = true;
    this.lastJump = null;
    this.wallCoyoteT = Infinity;
    this.lockT = 0;
    this.wallRunUsed.clear();
    this.leapT = 0;
    this.climbLeapCd = 0;
    this.ledgeRegrabT = 0;
    this.ledge = null;
    this.climbDir = null;
    this.crawling = false;
    this.vaulting = false;
    this.sneakPressT = Infinity;
    this.landT = 0;
    this.skidT = 0;
    this.lastSafe = { ...this.pos };
    this.mode = 'air';
    this.modeTime = 0;
  }

  /** Enter hitstun with a knockback impulse (`heavy` → PLAYER.hitstunHeavy). */
  hurt(knockback: Vec3, heavy: boolean): void {
    this.vel.x = knockback.x;
    this.vel.y = knockback.y;
    this.vel.z = knockback.z;
    this.hurtFor = heavy ? PLAYER.hitstunHeavy : PLAYER.hitstun;
    this.dodgeInvulnerable = false;
    this.jumpPending = false;
    this.jumpCutArmed = false;
    this.sprintLatched = false;
    this.sprinting = false;
    this.sneaking = false;
    this.crawling = false;
    this.vaulting = false;
    this.climbDir = null;
    this.wallNormal = null;
    if (knockback.y > 0) this.grounded = false;
    this.mode = 'hurt';
    this.modeTime = 0;
    this.updateAnim(); // the view reflects the hit right away (before the next step)
  }

  die(knockback: Vec3 = { x: 0, y: 0, z: 0 }): void {
    this.hurt(knockback, true);
    this.mode = 'dead';
    this.updateAnim();
  }

  // ------------------------------------------------------------------ step
  step(ctx: SimContext, input: InputState, d: MotorDirective = FREE): MotorStepResult {
    this.ctx = ctx;
    const dt = ctx.dt;
    const prevMode = this.mode;
    this.res = { dodgeStarted: false, landImpact: 0, modeChanged: false };
    if (!this.placed) {
      this.placed = true;
      placeOnGround(ctx.physics, this.pos, BODY_R);
    }
    this.time += dt;
    this.modeTime += dt;
    this.dodgeCd = Math.max(0, this.dodgeCd - dt);
    this.lockT = Math.max(0, this.lockT - dt);
    this.ledgeRegrabT = Math.max(0, this.ledgeRegrabT - dt);
    this.climbLeapCd = Math.max(0, this.climbLeapCd - dt);
    this.landT = Math.max(0, this.landT - dt);
    this.skidT = Math.max(0, this.skidT - dt);
    this.sincePress += dt;
    this.sneakPressT += dt;
    const live = this.mode !== 'dead' && this.mode !== 'hurt';
    if (live && input.pressed.jump) {
      this.jumpPending = true;
      this.sincePress = 0;
    }
    if (this.sincePress > MOVE.jumpBuffer + EPS) this.jumpPending = false;
    if (live && input.pressed.sneak) this.sneakPressT = 0;

    // directive one-shots
    if (d.snapYaw !== undefined) this.yaw = d.snapYaw;
    if (d.snapTo) {
      const to = { x: d.snapTo.x, y: d.snapTo.y + 0.02, z: d.snapTo.z };
      if (ctx.physics.isFree(this.bounds(this.height, to))) {
        this.pos.x = to.x;
        this.pos.y = to.y;
        this.pos.z = to.z;
      }
    }
    if (d.setVelXZ) {
      this.vel.x = d.setVelXZ.x;
      this.vel.z = d.setVelXZ.z;
    }
    if (d.setVelY !== undefined) this.vel.y = d.setVelY;

    let wish = live ? moveDirWorld(input) : { x: 0, y: 0, z: 0 };
    if (this.lockT > 0) {
      const into = -dotXZ(wish, this.lockN);
      if (into > 0) wish = { x: wish.x + this.lockN.x * into, y: 0, z: wish.z + this.lockN.z * into };
    }
    const k: Ctl = { input, d, wish, wishMag: lenXZ(wish), stick: live ? { ...input.move } : { x: 0, y: 0 } };
    this.updateSprintLatch(k);
    this.sneaking = false;
    this.dodgeInvulnerable = false;
    if (this.mode !== 'climb') this.climbDir = null;

    switch (this.mode) {
      case 'ground':
        this.groundStep(k);
        break;
      case 'slide':
        this.slideStep(k);
        break;
      case 'dodge':
        this.dodgeStep(k);
        break;
      case 'airDash':
        this.airDashStep(k);
        break;
      case 'wallRun':
        this.wallRunStep(k);
        break;
      case 'wallSlide':
        this.wallSlideStep(k);
        break;
      case 'climb':
        this.climbStep(k);
        break;
      case 'ledgeHang':
        this.ledgeHangStep(k);
        break;
      case 'mantle':
        this.mantleStep(k);
        break;
      case 'hurt':
      case 'dead':
        this.hurtStep(k);
        break;
      default: // 'air' (+ 'swim', not entered in v1)
        this.airStep(k);
    }

    const wallMode = this.mode === 'wallRun' || this.mode === 'wallSlide' || this.mode === 'ledgeHang' || (this.mode === 'climb' && !this.climbZone);
    this.wallNormal = wallMode ? { ...this.attachN } : null;
    this.sprinting = this.sprintLatched && !this.crouched && (this.mode === 'ground' || this.mode === 'air' || this.mode === 'slide' || this.mode === 'wallRun');
    this.res.modeChanged = this.mode !== prevMode;
    this.updateAnim();
    return this.res;
  }

  // ------------------------------------------------------------------ sprint latch
  private updateSprintLatch(k: Ctl): void {
    const { input } = k;
    const trigger = input.down.sprint || input.held.dodge >= MOVE.sprintHold - EPS;
    const m = this.mode;
    if (m === 'hurt' || m === 'dead' || (input.down.sneak && m === 'ground')) {
      this.sprintLatched = false;
      return;
    }
    const runCapable = m === 'ground' || m === 'air' || m === 'slide' || m === 'wallRun' || m === 'dodge' || m === 'airDash' || m === 'mantle';
    if (trigger && k.wishMag > 0.1 && runCapable) this.sprintLatched = true;
    if (!this.sprintLatched) return;
    // the latch holds while the stick stays pushed; brief dips (and wall / climb time) get MOVE.sprintGrace
    const low = (!trigger && k.wishMag <= MOVE.sprintLatchInput) || !runCapable;
    this.sprintLowT = low ? this.sprintLowT + this.ctx.dt : 0;
    if (this.sprintLowT > MOVE.sprintGrace + EPS) this.sprintLatched = false;
  }

  // ------------------------------------------------------------------ modes
  private groundStep(k: Ctl): void {
    const { input, d } = k;
    if (this.jumpPending && d.allowJump && this.tryStand()) {
      this.jump(MOVE.jumpSpeed, 'ground', true);
      return this.airMove(k);
    }
    if (input.pressed.dodge && d.allowDodge && this.dodgeCd <= 0) {
      this.startDodge(k);
      return this.dodgeStep(k);
    }
    if (d.allowParkour && this.sneakPressT <= MOVE.jumpBuffer + EPS && input.down.sneak && this.speedXZ() >= MOVE.slideMinSpeed) {
      this.startSlide();
      return this.slideStep(k);
    }
    this.sneaking = input.down.sneak;
    if (this.sneaking) this.crouch();
    else if (this.crouched) this.tryStand();
    this.groundRun(k);
    this.vel.y = applyGravity(this.vel.y, this.ctx.dt, false, d.gravityScale);
    const c = this.move(true);
    if (!this.grounded) {
      this.leaveGround();
      if (d.allowParkour) this.airParkour(k);
      return;
    }
    if (d.allowParkour && !this.crouched && this.groundParkour(k)) return;
    this.groundTick(c);
  }

  private airStep(k: Ctl): void {
    const { input, d } = k;
    const dt = this.ctx.dt;
    this.airTime += dt;
    this.wallCoyoteT += dt;
    if (this.jumpPending && d.allowJump) {
      const wall = d.allowParkour ? this.solidWalls()[0] : undefined;
      if (this.canCoyote && this.airTime <= MOVE.coyoteTime + EPS && this.tryStand()) this.jump(MOVE.jumpSpeed, 'ground', true);
      else if (wall) this.wallJump(wall.normal, k);
      else if (d.allowParkour && this.wallCoyoteT <= MOVE.wallCoyote + EPS) this.wallJump(this.lastWallN, k);
      else if (this.airJumpAvailable) {
        this.airJumpAvailable = false;
        this.jump(MOVE.doubleJumpSpeed, 'double', true);
      }
    }
    if (input.pressed.dodge && d.allowDodge && this.airDashAvailable && this.dodgeCd <= 0) {
      this.startAirDash(k, null);
      return this.airDashStep(k);
    }
    this.airMove(k);
  }

  /** Air physics + the air → ground / wall / ledge / climb transitions. */
  private airMove(k: Ctl): void {
    const { input, d } = k;
    if (this.jumpCutArmed) {
      if (this.vel.y <= 0) this.jumpCutArmed = false;
      else if (!input.down.jump) {
        this.vel.y *= MOVE.jumpCutMul;
        this.jumpCutArmed = false;
      }
    }
    this.airControl(k);
    if (this.crouched) this.tryStand();
    this.vel.y = applyGravity(this.vel.y, this.ctx.dt, input.down.jump, d.gravityScale);
    this.move(false);
    if (this.grounded) {
      this.land();
      if (d.allowParkour && input.down.sneak && this.sneakPressT <= MOVE.jumpBuffer + EPS && this.speedXZ() >= MOVE.slideMinSpeed) this.startSlide();
      else this.setMode('ground');
      return;
    }
    if (d.allowParkour) this.airParkour(k);
  }

  private slideStep(k: Ctl): void {
    const { input, d } = k;
    const dt = this.ctx.dt;
    if (this.jumpPending && d.allowJump && this.tryStand()) {
      this.crawling = false;
      this.jump(MOVE.slideJumpSpeed, 'ground', true); // long jump: horizontal speed kept
      return this.airMove(k);
    }
    if (input.pressed.dodge && d.allowDodge && this.dodgeCd <= 0) {
      this.crawling = false;
      this.startDodge(k);
      return this.dodgeStep(k);
    }
    let speed = this.speedXZ();
    if (!this.crawling) {
      this.slideT += dt;
      if (k.wishMag > 0.1) this.slideYaw = dampAngle(this.slideYaw, yawOf(k.wish), LOCAL.slideTurnRate, dt);
      speed = Math.max(0, speed - MOVE.slideFriction * dt);
      if (this.slideT >= MOVE.slideTime - EPS || speed <= MOVE.slideEndSpeed) {
        if (this.canStand()) return this.endSlide(k);
        this.crawling = true;
      }
    }
    if (this.crawling) {
      if (k.wishMag > 0.1) this.slideYaw = yawOf(k.wish);
      speed = MOVE.slideEndSpeed;
      if (this.canStand()) return this.endSlide(k);
    }
    const dir = forwardFromYaw(this.slideYaw);
    this.vel.x = dir.x * speed;
    this.vel.z = dir.z * speed;
    this.yaw = this.slideYaw;
    this.vel.y = applyGravity(this.vel.y, dt, false, d.gravityScale);
    const c = this.move(true);
    if (!this.grounded) {
      this.crawling = false;
      this.leaveGround();
      return;
    }
    if (!this.crawling && this.speedXZ() < 0.5 && this.canStand()) return this.endSlide(k); // slid into a wall
    this.groundTick(c);
  }

  private endSlide(k: Ctl): void {
    this.crawling = false;
    this.setMode('ground');
    if (!k.input.down.sneak) this.tryStand();
    this.groundRun(k);
    this.vel.y = applyGravity(this.vel.y, this.ctx.dt, false, k.d.gravityScale);
    const c = this.move(true);
    if (!this.grounded) this.leaveGround();
    else this.groundTick(c);
  }

  private dodgeStep(k: Ctl): void {
    const t = this.modeTime;
    if (t >= MOVE.dodgeTime - EPS) {
      if (!k.input.down.sneak) this.tryStand();
      if (this.grounded) {
        this.setMode('ground');
        return this.groundStep(k);
      }
      this.setMode('air');
      this.canCoyote = false;
      return this.airMove(k);
    }
    this.dodgeInvulnerable = t >= MOVE.dodgeIFrameStart - EPS && t <= MOVE.dodgeIFrameEnd + EPS;
    if (t >= MOVE.dodgeCancelFrom - EPS) {
      if (this.jumpPending && k.d.allowJump && this.grounded && this.tryStand()) {
        this.jump(MOVE.jumpSpeed, 'ground', true); // roll → jump keeps the roll speed
        return this.airMove(k);
      }
      if (k.d.anim) {
        // a combat action cuts the roll's tail
        this.tryStand();
        this.setMode(this.grounded ? 'ground' : 'air');
        return this.grounded ? this.groundStep(k) : this.airMove(k);
      }
    }
    const sp = lerp(MOVE.dodgeSpeedStart, MOVE.dodgeSpeedEnd, clamp(t / MOVE.dodgeTime, 0, 1));
    this.vel.x = this.dashDir.x * sp;
    this.vel.z = this.dashDir.z * sp;
    this.vel.y = applyGravity(this.vel.y, this.ctx.dt, false, k.d.gravityScale);
    const was = this.grounded;
    this.move(was);
    if (this.grounded && !was) this.land();
  }

  private airDashStep(k: Ctl): void {
    const t = this.modeTime;
    if (t >= MOVE.airDashTime - EPS) {
      this.vel.x *= MOVE.airDashExitMul;
      this.vel.z *= MOVE.airDashExitMul;
      this.setMode('air');
      this.canCoyote = false;
      return this.airMove(k);
    }
    this.dodgeInvulnerable = t >= MOVE.airDashIFrameStart - EPS && t <= MOVE.airDashIFrameEnd + EPS;
    this.vel.x = this.dashDir.x * MOVE.airDashSpeed;
    this.vel.z = this.dashDir.z * MOVE.airDashSpeed;
    this.vel.y = 0;
    this.move(false);
    if (this.grounded) {
      this.land();
      this.setMode('ground'); // dash into the floor keeps the speed
    }
  }

  private wallRunStep(k: Ctl): void {
    const { input, d } = k;
    const dt = this.ctx.dt;
    const n = this.attachN;
    const t = this.modeTime;
    if (this.jumpPending && d.allowJump) {
      this.wallJump(n, k);
      return this.airMove(k);
    }
    if (input.pressed.dodge && d.allowDodge && this.airDashAvailable && this.dodgeCd <= 0) {
      this.leaveWall(n);
      this.startAirDash(k, n);
      return this.airDashStep(k);
    }
    if (!d.allowParkour || dotXZ(k.wish, n) > 0.5) {
      this.leaveWall(n);
      return this.airMove(k);
    }
    if (this.runUp) {
      if (t >= MOVE.wallRunUpTime - EPS) return this.endRunUp(k);
      const f = t / MOVE.wallRunUpTime;
      this.vel.y = MOVE.wallRunUpSpeed * (1 - f * f);
      this.vel.x = -n.x * LOCAL.wallPress;
      this.vel.z = -n.z * LOCAL.wallPress;
    } else {
      if (t >= MOVE.wallRunTime - EPS) {
        this.leaveWall(n);
        return this.airMove(k);
      }
      this.vel.y = applyGravity(this.vel.y, dt, false, MOVE.wallRunGravityMul);
      this.vel.x = this.runDir.x * this.runSpeed - n.x * LOCAL.wallPress;
      this.vel.z = this.runDir.z * this.runSpeed - n.z * LOCAL.wallPress;
      this.yaw = yawOf(this.runDir);
    }
    const movingUp = this.vel.y > 0;
    this.move(false);
    if (this.grounded) {
      this.land();
      this.setMode('ground');
      return;
    }
    if (this.runUp || movingUp) {
      const L = this.ledgeAhead(n);
      if (L) return this.enterHang(L, k);
    }
    if (!this.touching(n)) {
      if (this.runUp) return this.endRunUp(k);
      return this.leaveWall(n);
    }
    this.wallCoyoteT = 0;
    this.lastWallN = n;
  }

  /** End of a run straight up a wall: climb if climbable, else wall slide when pressing in, else fall away. */
  private endRunUp(k: Ctl): void {
    const n = this.attachN;
    if (this.climbableFace(n)) {
      this.enterClimb(n);
      return this.climbStep(k);
    }
    if (this.touching(n) && dotXZ(k.wish, n) < -LOCAL.towardDot) {
      this.enterWallSlide(n);
      return this.wallSlideStep(k);
    }
    this.leaveWall(n);
    return this.airMove(k);
  }

  private wallSlideStep(k: Ctl): void {
    const { input, d } = k;
    const n = this.attachN;
    if (this.jumpPending && d.allowJump) {
      this.wallJump(n, k);
      return this.airMove(k);
    }
    if (input.pressed.dodge && d.allowDodge && this.airDashAvailable && this.dodgeCd <= 0) {
      this.leaveWall(n);
      this.startAirDash(k, n);
      return this.airDashStep(k);
    }
    if (!d.allowParkour || input.pressed.sneak) {
      this.ledgeRegrabT = MOVE.ledgeRegrabDelay;
      this.leaveWall(n);
      return this.airMove(k);
    }
    const toward = -dotXZ(k.wish, n) >= LOCAL.towardDot;
    if (toward && this.climbableFace(n)) {
      this.enterClimb(n);
      return this.climbStep(k);
    }
    if (toward) this.stickT = MOVE.wallStick;
    else {
      this.stickT -= this.ctx.dt;
      if (this.stickT <= 0) {
        this.leaveWall(n);
        return this.airMove(k);
      }
    }
    this.vel.y = Math.max(-MOVE.wallSlideSpeed, applyGravity(this.vel.y, this.ctx.dt, false, d.gravityScale));
    this.vel.x = -n.x * LOCAL.wallPress;
    this.vel.z = -n.z * LOCAL.wallPress;
    this.move(false);
    if (this.grounded) {
      this.land();
      this.setMode('ground');
      return;
    }
    if (this.ledgeRegrabT <= 0 && toward) {
      const L = this.ledgeAhead(n);
      if (L) return this.enterHang(L, k);
    }
    if (!this.touching(n)) return this.leaveWall(n);
    this.wallCoyoteT = 0;
    this.lastWallN = n;
  }

  private climbStep(k: Ctl): void {
    const { input, d } = k;
    const dt = this.ctx.dt;
    const n = this.attachN;
    const st = k.stick;
    this.climbDir = { x: clamp(st.x, -1, 1), y: clamp(st.y, -1, 1) };
    if (input.pressed.dodge && d.allowDodge && this.airDashAvailable && this.dodgeCd <= 0) {
      this.leaveWall(n);
      this.startAirDash(k, this.climbZone ? null : n);
      return this.airDashStep(k);
    }
    if (!d.allowParkour || input.pressed.sneak) {
      this.ledgeRegrabT = MOVE.ledgeRegrabDelay;
      this.leaveWall(n);
      return this.airMove(k);
    }
    if (this.climbZone) return this.climbZoneStep(k);
    if (this.jumpPending && d.allowJump) {
      if (st.y < -0.5) {
        this.wallJump(n, k); // S + Space: jump away
        return this.airMove(k);
      }
      if (this.climbLeapCd <= 0) {
        this.jumpPending = false;
        const l = Math.hypot(st.x, st.y);
        this.leapDir = l > 0.3 ? { x: st.x / l, y: st.y / l } : { x: 0, y: 1 };
        this.leapT = LOCAL.climbLeapTime;
        this.climbLeapCd = MOVE.climbLeapCooldown;
        this.emitJump('wall');
      }
    }
    this.sprintLowT = Math.max(this.sprintLowT, 0); // (latch decays through updateSprintLatch: climb is not run-capable)
    const facingYaw = yawOf({ x: -n.x, y: 0, z: -n.z });
    this.yaw = facingYaw;
    const right = rightFromYaw(facingYaw);
    let side: number;
    let up: number;
    const leaping = this.leapT > 0;
    if (leaping) {
      const sp = lerp(MOVE.climbUpSpeed, MOVE.climbLeapSpeed, this.leapT / LOCAL.climbLeapTime);
      side = this.leapDir.x * sp;
      up = this.leapDir.y * sp;
      this.leapT = Math.max(0, this.leapT - dt);
    } else {
      side = st.x * MOVE.climbSideSpeed;
      up = st.y > 0 ? st.y * MOVE.climbUpSpeed : st.y * MOVE.climbDownSpeed;
    }
    this.vel.x = right.x * side - n.x * LOCAL.wallPress;
    this.vel.z = right.z * side - n.z * LOCAL.wallPress;
    this.vel.y = up;
    const before = { ...this.pos };
    this.move(false);
    this.vel.x = right.x * side;
    this.vel.z = right.z * side;
    if (this.grounded && up < 0) {
      this.setMode('ground');
      return;
    }
    if (up > 0) {
      const L = this.ledgeAhead(n);
      if (L) {
        if (leaping) return this.enterHang(L, k); // a leap ends in a hang …
        return this.enterMantle(L, k, false); // … plain climbing tops out on its own
      }
    }
    if (!this.climbableFace(n)) {
      if (Math.abs(side) > 0.01 && Math.abs(up) < 0.01) {
        // sideways off the edge of the climbable face: stay on it
        this.pos.x = before.x;
        this.pos.z = before.z;
        this.vel.x = this.vel.z = 0;
        return;
      }
      if (this.touching(n)) {
        this.enterWallSlide(n);
        return;
      }
      return this.leaveWall(n);
    }
    this.wallCoyoteT = 0;
    this.lastWallN = n;
  }

  /** 'climb' zones (vines / nets, no solid): W/S up/down, A/D sideways relative to the camera. */
  private climbZoneStep(k: Ctl): void {
    const { d } = k;
    const st = k.stick;
    if (this.jumpPending && d.allowJump) {
      this.vel.x = k.wish.x * MOVE.runSpeed;
      this.vel.z = k.wish.z * MOVE.runSpeed;
      this.jump(MOVE.jumpSpeed, 'ground', true);
      return this.airMove(k);
    }
    const right = rightFromYaw(k.input.cameraYaw);
    const side = st.x * MOVE.climbSideSpeed;
    this.vel.x = right.x * side;
    this.vel.z = right.z * side;
    this.vel.y = st.y > 0 ? st.y * MOVE.climbUpSpeed : st.y * MOVE.climbDownSpeed;
    this.move(false);
    if (!this.inClimbZone()) {
      if (this.vel.y > 0) this.vel.y = MOVE.jumpSpeed * LOCAL.climbZoneTopPop;
      this.canCoyote = false;
      this.setMode('air');
      return;
    }
    if (this.grounded && st.y < 0) this.setMode('ground');
  }

  private ledgeHangStep(k: Ctl): void {
    const { input, d } = k;
    const L = this.ledge!;
    const n = L.normal;
    this.vel.x = this.vel.y = this.vel.z = 0;
    this.grounded = false;
    this.yaw = yawOf({ x: -n.x, y: 0, z: -n.z });
    if (this.jumpPending && d.allowJump) {
      if (k.stick.y < -0.5) {
        this.ledgeRegrabT = MOVE.ledgeRegrabDelay;
        this.wallJump(n, k, 'ledge'); // S + Space: jump away
        return this.airMove(k);
      }
      this.jumpPending = false;
      return this.enterMantle(L, k, false);
    }
    if (!d.allowParkour || input.pressed.sneak) {
      this.ledgeRegrabT = MOVE.ledgeRegrabDelay;
      this.canCoyote = false;
      this.setMode('air');
      return this.airMove(k);
    }
    if (this.modeTime >= LOCAL.ledgeMinHang - EPS && k.stick.y > 0.5) this.enterMantle(L, k, false);
  }

  private mantleStep(k: Ctl): void {
    const T = this.mantleDur;
    const t = clamp(this.modeTime / T, 0, 1);
    const f = this.mantleFrom;
    const to = this.mantleTo;
    if (t >= 1 - EPS) {
      this.pos.x = to.x;
      this.pos.y = to.y;
      this.pos.z = to.z;
      this.height = this.mantleH;
      this.crouched = this.mantleH < STAND_HEIGHT;
      const keep = this.vaulting || k.stick.y > 0.5 || k.wishMag > 0.5;
      this.vel.x = keep ? this.mantleExit.x : 0;
      this.vel.z = keep ? this.mantleExit.z : 0;
      this.vel.y = 0;
      this.grounded = true;
      this.vaulting = false;
      this.setMode('ground');
      return;
    }
    if (this.vaulting) {
      // straight over at speed with a small hop that clears the top
      this.pos.x = lerp(f.x, to.x, t);
      this.pos.z = lerp(f.z, to.z, t);
      this.pos.y = lerp(f.y, to.y, t) + this.mantleArc * Math.sin(Math.PI * t);
    } else {
      const upT = 1 - (1 - Math.min(1, t * 1.5)) ** 2; // rise first …
      const overT = t * t; // … then roll over the lip
      this.pos.x = lerp(f.x, to.x, overT);
      this.pos.z = lerp(f.z, to.z, overT);
      this.pos.y = lerp(f.y, to.y, upT);
    }
    this.vel.x = (to.x - f.x) / T;
    this.vel.y = (to.y - f.y) / T;
    this.vel.z = (to.z - f.z) / T;
    this.grounded = false;
  }

  private hurtStep(k: Ctl): void {
    const dt = this.ctx.dt;
    if (this.mode === 'hurt' && this.modeTime >= this.hurtFor - EPS) {
      if (this.grounded) {
        this.setMode('ground');
        return this.groundStep(k);
      }
      this.setMode('air');
      this.canCoyote = false;
      return this.airStep(k);
    }
    steerXZ(this.vel, 0, 0, (this.grounded ? MOVE.groundDecel : MOVE.airDecel) * dt);
    this.tryStand();
    this.vel.y = applyGravity(this.vel.y, dt, false, 1);
    const was = this.grounded;
    this.move(was && this.vel.y <= 0);
    if (this.grounded && !was) this.land();
  }

  // ------------------------------------------------------------------ wall / ledge / vault entries
  /** Walls touched this step that are solid boxes (steep terrain is neither runnable nor climbable). */
  private solidWalls(): (WallContact & { solid: Solid })[] {
    return this.walls.filter((w): w is WallContact & { solid: Solid } => w.solid !== null);
  }

  private touching(n: Vec3): boolean {
    return this.walls.some((w) => w.solid !== null && w.normal.x * n.x + w.normal.z * n.z > 0.9);
  }

  /** Grounded wall contact: vault low obstacles, run up / along tall faces, grab climbable ones. */
  private groundParkour(k: Ctl): boolean {
    const vin = this.vPre;
    const speed = lenXZ(vin);
    for (const w of this.solidWalls()) {
      const n = w.normal;
      const into = -dotXZ(vin, n);
      const toward = -dotXZ(k.wish, n);
      if (toward < LOCAL.towardDot && into < 0.5) continue;
      const faceH = this.faceTop(n) - this.pos.y;
      if (speed >= MOVE.vaultMinSpeed && faceH <= MOVE.vaultMaxHeight && faceH > MOVE.stepHeight && this.tryVault(n, speed, k)) return true;
      if (faceH >= MOVE.wallMinHeight && speed >= MOVE.wallRunMinSpeed && into > 0.5 && !this.wallRunUsed.has(w.solid.id)) {
        const angle = Math.atan2(into, Math.sqrt(Math.max(0, speed * speed - into * into))) / DEG;
        if (angle >= LOCAL.wallRunGroundMinAngleDeg) {
          this.startWallRun(n, w.solid, vin, k);
          return true;
        }
      }
      if (w.solid.climbable && toward >= 0.5 && faceH > MOVE.vaultMaxHeight && this.climbableFace(n)) {
        this.enterClimb(n);
        return true;
      }
    }
    return false;
  }

  /** Airborne wall contact: ledge grab, wall run (along / up), climb, wall slide; climb zones. */
  private airParkour(k: Ctl): void {
    const vin = this.vPre;
    const speed = lenXZ(vin);
    for (const w of this.solidWalls()) {
      const n = w.normal;
      const into = -dotXZ(vin, n);
      const toward = -dotXZ(k.wish, n);
      if (toward < LOCAL.towardDot && into < 0.5) continue;
      if (this.ledgeRegrabT <= 0 && this.vel.y <= LOCAL.ledgeGrabMaxRise) {
        const L = this.ledgeAhead(n);
        if (L) return this.enterHang(L, k);
      }
      const faceH = this.faceTop(n) - this.pos.y;
      if (faceH >= MOVE.wallMinHeight && speed >= MOVE.wallRunMinSpeed && !this.wallRunUsed.has(w.solid.id)) {
        this.startWallRun(n, w.solid, vin, k);
        return;
      }
      if (w.solid.climbable && (toward >= LOCAL.towardDot || into > 2) && this.climbableFace(n)) return this.enterClimb(n);
      if (this.vel.y < 0 && toward >= LOCAL.towardDot) return this.enterWallSlide(n);
    }
    if (k.stick.y > 0.5 && this.inClimbZone()) this.enterClimbZone();
  }

  private startWallRun(n: Vec3, solid: Solid, vin: Vec3, k: Ctl): void {
    const speed = lenXZ(vin);
    const into = Math.max(0, -dotXZ(vin, n));
    const tan = { x: vin.x + n.x * into, y: 0, z: vin.z + n.z * into };
    const tanSp = lenXZ(tan);
    const angle = Math.atan2(into, tanSp) / DEG;
    this.wallRunUsed.add(solid.id);
    this.attachN = { ...n };
    this.restoreAir();
    this.canCoyote = false;
    this.grounded = false;
    this.runUp = angle > MOVE.wallRunAlongMaxAngleDeg;
    if (this.runUp) {
      this.yaw = yawOf({ x: -n.x, y: 0, z: -n.z });
      this.vel.x = this.vel.z = 0;
      this.vel.y = MOVE.wallRunUpSpeed;
    } else {
      this.runDir = unitXZ(tan);
      this.runSpeed = clamp(Math.max(speed, MOVE.wallRunSpeed), 0, Math.max(MOVE.sprintSpeed, MOVE.wallRunSpeed));
      this.vel.y = Math.max(this.vel.y, MOVE.wallRunLift);
      this.yaw = yawOf(this.runDir);
    }
    this.setMode('wallRun');
    this.emitWallContact(n);
    void k;
  }

  private enterWallSlide(n: Vec3): void {
    this.attachN = { ...n };
    this.stickT = MOVE.wallStick;
    this.jumpCutArmed = false;
    this.yaw = yawOf({ x: -n.x, y: 0, z: -n.z });
    if (this.vel.y < -MOVE.wallSlideSpeed) this.vel.y = -MOVE.wallSlideSpeed;
    this.setMode('wallSlide');
    this.emitWallContact(n);
  }

  private enterClimb(n: Vec3): void {
    this.attachN = { ...n };
    this.climbZone = false;
    this.leapT = 0;
    this.vel.x = this.vel.y = this.vel.z = 0;
    this.grounded = false;
    this.tryStand();
    this.restoreAir();
    this.yaw = yawOf({ x: -n.x, y: 0, z: -n.z });
    this.setMode('climb');
    this.emitWallContact(n);
  }

  private enterClimbZone(): void {
    this.climbZone = true;
    this.vel.x = this.vel.y = this.vel.z = 0;
    this.restoreAir();
    this.setMode('climb');
  }

  private enterHang(L: Ledge, k: Ctl): void {
    this.restoreAir();
    this.attachN = { ...L.normal };
    this.ledge = L;
    this.yaw = yawOf({ x: -L.normal.x, y: 0, z: -L.normal.z });
    let hang: Vec3 | null = { x: this.pos.x, y: L.top - LOCAL.hangDrop - STAND_HEIGHT, z: this.pos.z };
    if (!this.ctx.physics.isFree(this.bounds(STAND_HEIGHT, hang))) {
      // under an overhang: hang where we are
      hang = this.ctx.physics.isFree(this.bounds(STAND_HEIGHT)) ? { ...this.pos } : null;
    }
    if (!hang) return this.enterMantle(L, k, false); // no room to hang: straight over
    this.pos.y = hang.y;
    this.height = STAND_HEIGHT;
    this.crouched = false;
    this.vel.x = this.vel.y = this.vel.z = 0;
    this.grounded = false;
    if (this.mode !== 'wallRun' && this.mode !== 'climb' && this.mode !== 'wallSlide') this.emitWallContact(L.normal);
    this.setMode('ledgeHang');
  }

  private enterMantle(L: Ledge, k: Ctl, vault: boolean, exitSpeed: number = LOCAL.mantleExitSpeed): void {
    this.restoreAir();
    this.attachN = { ...L.normal };
    this.mantleFrom = { ...this.pos };
    this.mantleTo = { ...L.dest };
    this.mantleH = L.destH;
    this.vaulting = vault;
    this.mantleDur = vault ? MOVE.vaultTime : MOVE.mantleTime;
    this.mantleArc = vault ? Math.max(0, L.top + 0.05 - Math.max(this.mantleFrom.y, this.mantleTo.y)) : 0;
    const fwd = { x: -L.normal.x, y: 0, z: -L.normal.z };
    this.mantleExit = { x: fwd.x * exitSpeed, y: 0, z: fwd.z * exitSpeed };
    this.yaw = yawOf(fwd);
    this.vel.x = this.vel.y = this.vel.z = 0;
    this.grounded = false;
    this.setMode('mantle');
    this.mantleStep(k);
  }

  /**
   * Vault: grounded at speed into an obstacle ≤ vaultMaxHeight. Lands beyond it when it is thin and the far side is
   * free, else on top of it. Horizontal speed is kept.
   */
  private tryVault(n: Vec3, speed: number, k: Ctl): boolean {
    const ph = this.ctx.physics;
    const fwd = { x: -n.x, y: 0, z: -n.z };
    const top = this.faceTop(n);
    const solidsAhead = ph.querySolids(this.aheadBox(n, 0.05, this.pos.y + 0.05, top - 0.01));
    if (!solidsAhead.length) return false;
    // depth of the obstacle along fwd (union of the solids touching the face)
    const ax = Math.abs(fwd.x) > 0.5 ? 'x' : 'z';
    const s = ax === 'x' ? fwd.x : fwd.z;
    const face = this.pos[ax] + s * BODY_R;
    let far = face;
    for (const o of ph.querySolids(this.aheadBox(n, 2, this.pos.y + 0.05, top - 0.01))) {
      if (o.box.max.y > top + 0.01) return false; // something taller behind: not a vault
      far = s > 0 ? Math.max(far, o.box.max[ax]) : Math.min(far, o.box.min[ax]);
    }
    const depth = Math.abs(far - face);
    const cands: Vec3[] = [];
    if (depth <= 1.6) {
      const beyond = { ...this.pos };
      beyond[ax] = far + s * (BODY_R + 0.05);
      beyond.y = ph.groundHeight(beyond.x, beyond.z, top + 0.05).y;
      placeOnGround(ph, beyond, BODY_R, 0.5);
      if (beyond.y >= this.pos.y - 1.5) cands.push(beyond);
    }
    const onTop = { ...this.pos, y: top + 0.01 };
    onTop[ax] = face + s * (BODY_R + 0.05);
    cands.push(onTop);
    for (const dest of cands) {
      if (!ph.isFree(this.bounds(STAND_HEIGHT, dest))) continue;
      // the path over the top must be free for the body (crouched) at the top height
      const over = { x: (this.pos.x + dest.x) / 2, y: top + 0.02, z: (this.pos.z + dest.z) / 2 };
      if (!ph.isFree(this.bounds(CROUCH_HEIGHT, over))) continue;
      const exit = Math.max(speed, MOVE.vaultMinSpeed);
      const L: Ledge = { top, normal: { ...n }, dest, destH: STAND_HEIGHT, solid: solidsAhead[0] };
      this.enterMantle(L, k, true, exit);
      return true;
    }
    return false;
  }

  /** Thin box just in front of the body face toward −n (depth `d`), between y0 and y1. */
  private aheadBox(n: Vec3, d: number, y0: number, y1: number): Box3 {
    const b = this.bounds();
    const box: Box3 = { min: { x: b.min.x, y: y0, z: b.min.z }, max: { x: b.max.x, y: y1, z: b.max.z } };
    if (n.x < -0.5) {
      box.min.x = b.max.x;
      box.max.x = b.max.x + d;
    } else if (n.x > 0.5) {
      box.max.x = b.min.x;
      box.min.x = b.min.x - d;
    } else if (n.z < -0.5) {
      box.min.z = b.max.z;
      box.max.z = b.max.z + d;
    } else {
      box.max.z = b.min.z;
      box.min.z = b.min.z - d;
    }
    // shrink sideways a little so a neighbouring face does not count
    if (Math.abs(n.x) > 0.5) {
      box.min.z += 0.05;
      box.max.z -= 0.05;
    } else {
      box.min.x += 0.05;
      box.max.x -= 0.05;
    }
    return box;
  }

  /** Top of the contiguous stack of solids in front of the body face (from the feet up). */
  private faceTop(n: Vec3): number {
    const ph = this.ctx.physics;
    let top = this.pos.y;
    let lo = this.pos.y + 0.05;
    for (let i = 0; i < 12; i++) {
      let best = -Infinity;
      for (const o of ph.querySolids(this.aheadBox(n, 0.06, lo, lo + 0.06))) best = Math.max(best, o.box.max.y);
      if (best <= top + 1e-4) break;
      top = best;
      lo = top - 0.01;
    }
    return top;
  }

  /** Is there a climbable solid face in front of the body (toward −n) over most of its height? */
  private climbableFace(n: Vec3): boolean {
    const b = this.bounds();
    return this.ctx.physics.querySolids(this.aheadBox(n, 0.08, b.min.y + 0.2, b.max.y - 0.1)).some((o) => o.climbable);
  }

  private inClimbZone(): boolean {
    return this.ctx.physics.inZone(this.bounds(), 'climb');
  }

  /**
   * A grabbable ledge on the wall with normal n: a solid whose top is within ledgeReachUp above / ledgeReachDown below
   * the body top, in front of the body (or over it: an overhang), with a free body-sized box on top of it.
   */
  ledgeAhead(n: Vec3): Ledge | null {
    const ph = this.ctx.physics;
    const b = this.bounds();
    const top = b.max.y;
    const fwd = { x: -n.x, y: 0, z: -n.z };
    const probe: Box3 = {
      min: { x: Math.min(b.min.x, b.min.x + fwd.x * 0.45), y: top - MOVE.ledgeReachDown, z: Math.min(b.min.z, b.min.z + fwd.z * 0.45) },
      max: { x: Math.max(b.max.x, b.max.x + fwd.x * 0.45), y: top + MOVE.ledgeReachUp, z: Math.max(b.max.z, b.max.z + fwd.z * 0.45) },
    };
    const cands = ph.querySolids(probe).filter((o) => o.box.max.y >= top - MOVE.ledgeReachDown - EPS && o.box.max.y <= top + MOVE.ledgeReachUp + EPS);
    cands.sort((a, c) => c.box.max.y - a.box.max.y);
    for (const o of cands) {
      const T = o.box.max.y;
      for (const dd of [2 * BODY_R + 0.05, BODY_R + 0.05, 0.05, 0]) {
        const cx = this.pos.x + fwd.x * dd;
        const cz = this.pos.z + fwd.z * dd;
        if (!boxContainsXZ(o.box, cx, cz)) continue;
        for (const h of [STAND_HEIGHT, CROUCH_HEIGHT]) {
          const dest = { x: cx, y: T + 0.01, z: cz };
          if (ph.isFree(this.bounds(h, dest))) return { top: T, normal: { ...n }, dest, destH: h, solid: o };
        }
      }
    }
    return null;
  }

  // ------------------------------------------------------------------ transitions
  private setMode(m: MotorMode): void {
    if (this.mode !== m) {
      this.mode = m;
      this.modeTime = 0;
    }
  }

  private emitJump(kind: JumpKind): void {
    this.lastJump = kind;
    this.ctx.events.emit('jump', { id: this.id, pos: { ...this.pos }, kind });
  }

  private emitWallContact(n: Vec3): void {
    const p = { x: this.pos.x - n.x * BODY_R, y: this.pos.y + this.height * 0.6, z: this.pos.z - n.z * BODY_R };
    this.ctx.events.emit('wallContact', { id: this.id, pos: p, normal: { ...n } });
  }

  private jump(speed: number, kind: JumpKind, cut: boolean): void {
    this.vel.y = speed;
    this.jumpPending = false;
    this.canCoyote = false;
    this.jumpCutArmed = cut;
    this.grounded = false;
    this.crawling = false;
    this.setMode('air');
    this.emitJump(kind);
  }

  private wallJump(n: Vec3, k: Ctl, kind: JumpKind = 'wall'): void {
    const vn = dotXZ(this.vel, n);
    // tangential speed kept (wall runs carry into the jump); normal speed replaced by the push-off
    this.vel.x = this.vel.x - n.x * vn + n.x * MOVE.wallJumpAway;
    this.vel.z = this.vel.z - n.z * vn + n.z * MOVE.wallJumpAway;
    this.vel.y = MOVE.wallJumpUp;
    this.lockT = MOVE.wallJumpLock;
    this.lockN = { ...n };
    const into = -dotXZ(k.wish, n);
    if (into > 0) {
      k.wish = { x: k.wish.x + n.x * into, y: 0, z: k.wish.z + n.z * into };
      k.wishMag = lenXZ(k.wish);
    }
    this.yaw = yawOf(this.vel);
    this.restoreAir();
    this.wallRunUsed.clear();
    this.wallCoyoteT = Infinity;
    this.jumpPending = false;
    this.canCoyote = false;
    this.jumpCutArmed = false;
    this.leapT = 0;
    this.grounded = false;
    this.setMode('air');
    this.emitJump(kind);
  }

  private leaveGround(): void {
    this.setMode('air');
    this.canCoyote = true;
    this.airTime = 0;
    this.crawling = false;
    this.tryStand();
  }

  private leaveWall(n: Vec3): void {
    this.wallCoyoteT = 0;
    this.lastWallN = { ...n };
    this.canCoyote = false;
    this.leapT = 0;
    this.setMode('air');
  }

  private restoreAir(): void {
    this.airJumpAvailable = true;
    this.airDashAvailable = true;
    this.jumpCutArmed = false;
    this.lastJump = null;
  }

  private land(): void {
    const impact = Math.max(0, this.lastImpactY);
    if (impact >= LOCAL.minLandImpact) this.ctx.events.emit('land', { id: this.id, pos: { ...this.pos }, impact });
    this.res.landImpact = impact;
    this.restoreAir();
    this.canCoyote = false;
    this.wallRunUsed.clear();
    this.leapT = 0;
    this.footT = 0;
    if (impact > MOVE.hardLandSpeed) this.landT = MOVE.landTime;
  }

  private startSlide(): void {
    const v = unitXZ(this.vel);
    this.slideYaw = lenXZ(v) > 0 ? yawOf(v) : this.yaw;
    const sp = this.speedXZ();
    const boosted = Math.max(sp, Math.min(MOVE.slideMaxSpeed, sp * MOVE.slideBoost));
    const dir = forwardFromYaw(this.slideYaw);
    this.vel.x = dir.x * boosted;
    this.vel.z = dir.z * boosted;
    this.slideT = 0;
    this.crawling = false;
    this.sneakPressT = Infinity;
    this.crouch();
    this.setMode('slide');
  }

  private startDodge(k: Ctl): void {
    const fwd = forwardFromYaw(this.yaw);
    this.dashDir = k.wishMag > 0.1 ? unitXZ(k.wish) : { x: -fwd.x, y: 0, z: -fwd.z }; // no input: back-step
    if (k.wishMag > 0.1) this.yaw = yawOf(this.dashDir);
    this.dodgeCd = MOVE.dodgeCooldown;
    this.dodgeSerial++;
    this.crawling = false;
    this.crouch();
    this.setMode('dodge');
    this.res.dodgeStarted = true;
    this.ctx.events.emit('dodge', { id: this.id, pos: { ...this.pos }, dir: { ...this.dashDir }, air: false });
  }

  /** Air dash: horizontal along the move input, else away from `wallN` (when on a wall), else facing. */
  private startAirDash(k: Ctl, wallN: Vec3 | null): void {
    this.dashDir = k.wishMag > 0.1 ? unitXZ(k.wish) : wallN ? { x: wallN.x, y: 0, z: wallN.z } : forwardFromYaw(this.yaw);
    this.yaw = yawOf(this.dashDir);
    this.airDashAvailable = false;
    this.dodgeCd = MOVE.dodgeCooldown;
    this.dodgeSerial++;
    this.jumpCutArmed = false;
    this.leapT = 0;
    this.grounded = false;
    this.setMode('airDash');
    this.res.dodgeStarted = true;
    this.ctx.events.emit('dodge', { id: this.id, pos: { ...this.pos }, dir: { ...this.dashDir }, air: true });
  }

  // ------------------------------------------------------------------ helpers
  private groundRun(k: Ctl): void {
    const { d } = k;
    const dt = this.ctx.dt;
    const strafing = d.faceYaw !== undefined && !this.sprintLatched;
    let top: number = this.crouched ? MOVE.sneakSpeed : this.sprintLatched ? MOVE.sprintSpeed : strafing ? MOVE.strafeSpeed : k.wishMag < 0.5 ? MOVE.walkSpeed : MOVE.runSpeed;
    if (d.maxSpeed !== undefined) top = Math.min(top, d.maxSpeed);
    const turnLock = d.snapYaw !== undefined || d.setVelXZ !== undefined;
    if (strafing) this.yaw = dampAngle(this.yaw, d.faceYaw!, MOVE.faceTurnRate, dt);
    if (d.setVelXZ) return;
    const moving = k.wishMag > 0.01 && d.moveScale > 0;
    if (!moving) {
      steerXZ(this.vel, 0, 0, MOVE.groundDecel * dt);
      return;
    }
    const dir = unitXZ(k.wish);
    const mag = Math.min(1, k.wishMag) * d.moveScale;
    const sp = this.speedXZ();
    const along = dotXZ(this.vel, dir);
    if (sp > MOVE.skidSpeed && along < -0.5 * sp) this.skidT = LOCAL.skidTime;
    let target = top * mag;
    // momentum: speed above the cap (slide, wall run, wall jump) bleeds slowly instead of being braked
    if (along > target) target = Math.max(target, Math.min(along, sp - LOCAL.overspeedBleed * dt));
    steerXZ(this.vel, dir.x * target, dir.z * target, MOVE.groundAccel * dt);
    if (!strafing && d.allowTurn && !turnLock && this.speedXZ() > 0.5) {
      this.yaw = dampAngle(this.yaw, yawOf(this.vel), this.sprintLatched ? MOVE.sprintTurnRate : MOVE.turnRate, dt);
    }
  }

  private airControl(k: Ctl): void {
    const { d } = k;
    const dt = this.ctx.dt;
    const strafing = d.faceYaw !== undefined && !this.sprintLatched;
    if (strafing) this.yaw = dampAngle(this.yaw, d.faceYaw!, MOVE.faceTurnRate, dt);
    if (d.setVelXZ) return;
    const moving = k.wishMag > 0.01 && d.moveScale > 0;
    if (!moving) {
      steerXZ(this.vel, 0, 0, MOVE.airDecel * dt);
      return;
    }
    let top: number = this.sprintLatched ? MOVE.sprintSpeed : strafing ? MOVE.strafeSpeed : MOVE.runSpeed;
    if (d.maxSpeed !== undefined) top = Math.min(top, d.maxSpeed);
    const dir = unitXZ(k.wish);
    const along = dotXZ(this.vel, dir);
    const target = Math.max(top * Math.min(1, k.wishMag) * d.moveScale, along); // never brakes momentum along the input
    steerXZ(this.vel, dir.x * target, dir.z * target, MOVE.airAccel * dt);
    if (!strafing && d.allowTurn && d.snapYaw === undefined && this.speedXZ() > 0.5) this.yaw = dampAngle(this.yaw, yawOf(this.vel), MOVE.turnRate, dt);
  }

  private move(wasGrounded: boolean): Contacts {
    this.vPre = { ...this.vel };
    const c = this.ctx.physics.moveAndCollide({ pos: this.pos, vel: this.vel, radius: BODY_R, height: this.height }, this.ctx.dt, {
      wasGrounded,
      stepHeight: MOVE.stepHeight,
      snapDown: MOVE.snapDown,
    });
    // what a wall cancelled is added back to the pre-collision velocity (impact holds the cancelled components)
    this.vPre.x = this.vel.x + c.impact.x;
    this.vPre.z = this.vel.z + c.impact.z;
    this.lastImpactY = c.impact.y < 0 ? -c.impact.y : 0;
    this.grounded = c.grounded;
    this.groundSolid = c.grounded ? c.groundSolid : null;
    this.walls = c.walls;
    return c;
  }

  /** Footsteps + last safe ground, once per grounded step. */
  private groundTick(c: Contacts): void {
    const ph = this.ctx.physics;
    const sp = this.speedXZ();
    const b = this.bounds();
    const water = ph.waterAt(this.pos.x, this.pos.z);
    if (sp > 0.5) {
      this.footT -= this.ctx.dt;
      if (this.footT <= 0) {
        const sprint = sp > MOVE.runSpeed + 1;
        const run = sp > MOVE.walkSpeed + 0.5 && !this.crouched;
        const surface: SurfaceKind = water && water.surfaceY >= this.pos.y - 0.05 ? 'water' : ph.inZone(b, 'grass') ? 'grass' : (c.groundSolid?.material ?? 'terrain');
        this.ctx.events.emit('footstep', { id: this.id, pos: { ...this.pos }, run, surface });
        this.footT += !run ? LOCAL.footWalk : sprint ? LOCAL.footSprint : LOCAL.footRun;
      }
    } else this.footT = 0;
    if (this.mode === 'ground' && (!water || water.surfaceY < this.pos.y) && !ph.inZone(b, 'deepWater')) {
      let ok = true;
      for (const sx of [-1, 1])
        for (const sz of [-1, 1]) {
          const g = ph.groundHeight(this.pos.x + sx * BODY_R, this.pos.z + sz * BODY_R, this.pos.y + 0.1).y;
          if (g < this.pos.y - 0.3) ok = false;
        }
      if (ok) this.lastSafe = { ...this.pos };
    }
  }

  canStand(): boolean {
    return this.height >= STAND_HEIGHT || this.ctx.physics.isFree(this.bounds(STAND_HEIGHT, { x: this.pos.x, y: this.pos.y + 0.005, z: this.pos.z }));
  }

  /** Stand up if there is headroom (feet-anchored). */
  private tryStand(): boolean {
    if (!this.canStand()) return false;
    this.height = STAND_HEIGHT;
    this.crouched = false;
    return true;
  }

  private crouch(): void {
    this.height = CROUCH_HEIGHT;
    this.crouched = true;
  }

  private updateAnim(): void {
    const a = this.computeAnim();
    if (a !== this.anim) {
      this.anim = a;
      this.animStart = this.time;
    }
    this.animTime = this.time - this.animStart;
  }

  private computeAnim(): AnimState {
    const sp = this.speedXZ();
    switch (this.mode) {
      case 'ground':
        if (this.landT > 0) return 'land';
        if (this.skidT > 0) return 'skid';
        if (this.crouched) return sp > 0.3 ? 'sneak' : 'crouch';
        if (sp < 0.3) return 'idle';
        if (sp <= MOVE.walkSpeed + 0.5) return 'walk';
        if (sp > MOVE.runSpeed + 1 || (this.sprintLatched && sp > MOVE.runSpeed * 0.95)) return 'sprint';
        return 'run';
      case 'air':
        if (this.vel.y > 0) return this.lastJump === 'wall' || this.lastJump === 'ledge' ? 'wallJump' : this.lastJump === 'double' ? 'doubleJump' : 'jump';
        return 'fall';
      case 'wallRun':
        return this.runUp ? 'wallRunUp' : 'wallRun';
      case 'mantle':
        return this.vaulting ? 'vault' : 'mantle';
      case 'slide':
        return this.crawling ? 'sneak' : 'slide';
      default:
        return this.mode; // dodge, airDash, wallSlide, climb, ledgeHang, swim, hurt, dead
    }
  }
}
