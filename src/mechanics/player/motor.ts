// Movement & parkour motor: the kinematic controller of the player. It alone owns pos / vel and every
// locomotion state (docs/mechanics/plan.md §2). Combat steers it only through the per-step MotorDirective.
//
// Integration: gravity is applied half before and half after the collision move (velocity Verlet), so jump
// heights match the closed-form numbers in tuning.ts instead of losing ~v·dt/2 to semi-implicit Euler.
import type { AnimState, Facing, GameEvents, InputState, SimContext, Solid } from '../../core/contract';
import { BODY_SIZE, CROUCH_HEIGHT } from '../../core/contract';
import type { AABB, Vec2 } from '../../core/math';
import { approach, clamp, lerp } from '../../core/math';
import { bodyBounds, type Contacts } from '../../core/physics';
import { FREE, type MotorDirective, type MotorMode, type MotorView } from '../shared/player';
import { MOVE, PLAYER } from '../shared/tuning';

export const STAND_HEIGHT = BODY_SIZE.player.h;
export const BODY_W = BODY_SIZE.player.w;
const EPS = 1e-6;

/**
 * Feel constants that are not (yet) in shared/tuning.ts. Shadowed locally while iterating; reported to the
 * mechanics lead so they can move into MOVE.
 */
export const LOCAL = {
  /** px/s² — ground speed above the current cap (after a slide boost / wall jump) bleeds at this rate while input is held. */
  overspeedBleed: 900,
  /** Ledges are grabbed only when vy ≥ −this (near the apex or falling) so a rising jump never stalls on a corner. */
  ledgeGrabMaxRise: 120,
  /** s a hang lasts before holding toward/up converts it into a mantle (a readable grab instead of a 1-frame pop). */
  ledgeMinHang: 0.08,
  /** px/s forward after a mantle while holding toward the ledge (mantle → run). */
  mantleExitSpeed: 220,
  /** s one-way platforms are ignored after down+jump. */
  dropThroughTime: 0.2,
  skidTime: 0.12,
  /** px/s pushed into the wall while wall-sliding / climbing so the contact probe never flickers. */
  wallPress: 30,
  /** × jumpSpeed upward pop when climbing out of the top of a 'climb' zone. */
  climbZoneTopPop: 0.55,
  /** Body top sits this far below the ledge top while hanging. */
  hangDrop: 4,
  /** Footstep intervals (s): plan §1.4. */
  footWalk: 0.28,
  footRun: 0.2,
  footSprint: 0.15,
} as const;

type JumpKind = GameEvents['jump']['kind'];

export interface Ledge {
  top: number;
  edgeX: number;
  side: -1 | 1;
  /** Feet position on top of the ledge after the mantle. */
  dest: Vec2;
  /** Body height that fits at `dest` (standing, or crouched under a low roof). */
  destH: number;
}

export interface MotorStepResult {
  /** A ground dodge or an air dash started this step (the Player interrupts combat with 'dodge'). */
  dodgeStarted: boolean;
  /** Landing speed (px/s) if the motor landed this step, else 0. */
  landImpact: number;
  modeChanged: boolean;
}

/** Working copy of this step's control input (mutable: a wall jump clears input toward the wall). */
interface Ctl {
  /** Horizontal axis after the wall-jump input lock. */
  ax: number;
  /** ax × directive.moveScale: input authority used for acceleration. */
  axe: number;
  ay: number;
  input: InputState;
  d: MotorDirective;
}

const sgn = (v: number): -1 | 0 | 1 => (v > 0 ? 1 : v < 0 ? -1 : 0);

export class Motor implements MotorView {
  pos: Vec2;
  vel: Vec2 = { x: 0, y: 0 };
  facing: Facing = 1;
  mode: MotorMode = 'air';
  modeTime = 0;
  grounded = false;
  /** Physical wall contact this step (-1 left, 1 right). See `viewWallSide` for the renderer's value. */
  wallSide: -1 | 0 | 1 = 0;
  height: number = STAND_HEIGHT;
  sneaking = false;
  dodgeInvulnerable = false;
  crouched = false;
  /** Sim seconds this motor has run (for anim timing). */
  time = 0;

  // --- jumping ---
  private jumpPending = false;
  private sincePress = Infinity;
  /** Seconds since the motor left the ground without jumping (coyote). */
  airTime = 0;
  private canCoyote = false;
  airJumpAvailable = true;
  airDashAvailable = true;
  private jumpCutArmed = false;
  lastJump: JumpKind | null = null;
  // --- sprint momentum ---
  sprintTime = 0;
  private sprintBreak = 0;
  // --- walls ---
  private wallCoyoteT = Infinity;
  private lastWallSide: -1 | 1 = 1;
  private airWallSide: -1 | 0 | 1 = 0;
  /** Side of the wall currently slid / climbed / hung from. */
  private attachSide: -1 | 1 = 1;
  private stickT = 0;
  lockT = 0;
  private lockDir = 0;
  // --- climb / ledge / mantle ---
  climbZone = false;
  private climbLeapCd = 0;
  private leaping = false;
  private ledgeRegrabT = 0;
  private ledge: Ledge | null = null;
  private mantleFrom: Vec2 = { x: 0, y: 0 };
  private mantleTo: Vec2 = { x: 0, y: 0 };
  private mantleH: number = STAND_HEIGHT;
  private mantleExitVx = 0;
  private impactSpeed = 0;
  private impactAt = -Infinity;
  // --- slide / dodge ---
  private slideT = 0;
  crawling = false;
  private slideArmed = false;
  dodgeCd = 0;
  private dashDir: Vec2 = { x: 1, y: 0 };
  /** Increments with every dodge / air dash (the Player emits perfectDodge once per serial). */
  dodgeSerial = 0;
  private dropT = 0;
  // --- feedback ---
  private landT = 0;
  private skidT = 0;
  private footT = 0;
  groundSolid: Solid | null = null;
  /** Last position with both feet on solid (non-one-way, dry) ground: hazard return point. */
  lastSafe: Vec2;
  anim: AnimState = 'fall';
  private animStart = 0;
  animTime = 0;

  private ctx!: SimContext;
  private res: MotorStepResult = { dodgeStarted: false, landImpact: 0, modeChanged: false };

  constructor(
    readonly id: number,
    spawn: Vec2,
  ) {
    this.pos = { ...spawn };
    this.lastSafe = { ...spawn };
  }

  // ------------------------------------------------------------------ MotorView
  center(): Vec2 {
    return { x: this.pos.x, y: this.pos.y - this.height * 0.55 };
  }
  bounds(h = this.height, pos = this.pos): AABB {
    return bodyBounds({ pos, w: BODY_W, h });
  }
  /** 0..1 of the sprint ramp (runSpeed → sprintSpeed cap). */
  sprintLevel(): number {
    return clamp((this.sprintTime - MOVE.sprintDelay) / MOVE.sprintRamp, 0, 1);
  }
  sprintCap(): number {
    return lerp(MOVE.runSpeed, MOVE.sprintSpeed, this.sprintLevel());
  }
  /** Jump-buffer seconds left (0 = none) — debug HUD. */
  bufferLeft(): number {
    return this.jumpPending ? Math.max(0, MOVE.jumpBuffer - this.sincePress) : 0;
  }
  /** Coyote seconds left (0 = none) — debug HUD. */
  coyoteLeft(): number {
    return this.mode === 'air' && this.canCoyote ? Math.max(0, MOVE.coyoteTime - this.airTime) : 0;
  }
  /** CharacterView.wallSide: only while attached to a wall. */
  viewWallSide(): -1 | 0 | 1 {
    return this.mode === 'wallSlide' || this.mode === 'ledgeHang' || this.mode === 'wallRun' || (this.mode === 'climb' && !this.climbZone) ? this.attachSide : 0;
  }
  animProgress(): number {
    switch (this.mode) {
      case 'dodge':
        return clamp(this.modeTime / MOVE.dodgeTime, 0, 1);
      case 'airDash':
        return clamp(this.modeTime / MOVE.airDashTime, 0, 1);
      case 'mantle':
        return clamp(this.modeTime / MOVE.mantleTime, 0, 1);
      case 'slide':
        return this.crawling ? 0 : clamp(this.slideT / MOVE.slideTime, 0, 1);
      case 'hurt':
        return clamp(this.modeTime / PLAYER.hitstun, 0, 1);
      default:
        return this.anim === 'land' ? clamp(1 - this.landT / MOVE.landTime, 0, 1) : 0;
    }
  }

  // ------------------------------------------------------------------ external commands (Player)
  /** Teleport and clear every state (respawn / hazard return). */
  reset(pos: Vec2): void {
    this.pos = { ...pos };
    this.vel = { x: 0, y: 0 };
    this.height = STAND_HEIGHT;
    this.crouched = false;
    this.grounded = false;
    this.wallSide = 0;
    this.airWallSide = 0;
    this.sneaking = false;
    this.dodgeInvulnerable = false;
    this.jumpPending = false;
    this.canCoyote = false;
    this.jumpCutArmed = false;
    this.airJumpAvailable = true;
    this.airDashAvailable = true;
    this.lastJump = null;
    this.sprintTime = 0;
    this.sprintBreak = 0;
    this.wallCoyoteT = Infinity;
    this.lockT = 0;
    this.leaping = false;
    this.crawling = false;
    this.slideArmed = false;
    this.dropT = 0;
    this.landT = 0;
    this.skidT = 0;
    this.ledge = null;
    this.lastSafe = { ...pos };
    this.setMode('air');
  }

  /** Enter hitstun with a knockback impulse. */
  hurt(knockback: Vec2): void {
    this.vel = { ...knockback };
    this.dodgeInvulnerable = false;
    this.jumpPending = false;
    this.jumpCutArmed = false;
    this.leaping = false;
    this.crawling = false;
    this.sprintTime = 0;
    if (knockback.y < 0) this.grounded = false;
    this.setMode('hurt');
  }

  die(knockback: Vec2 = { x: 0, y: 0 }): void {
    this.hurt(knockback);
    this.setMode('dead');
  }

  // ------------------------------------------------------------------ step
  step(ctx: SimContext, input: InputState, d: MotorDirective = FREE): MotorStepResult {
    this.ctx = ctx;
    const dt = ctx.dt;
    const prevMode = this.mode;
    this.res = { dodgeStarted: false, landImpact: 0, modeChanged: false };
    this.time += dt;
    this.modeTime += dt;
    this.dodgeCd = Math.max(0, this.dodgeCd - dt);
    this.lockT = Math.max(0, this.lockT - dt);
    this.ledgeRegrabT = Math.max(0, this.ledgeRegrabT - dt);
    this.climbLeapCd = Math.max(0, this.climbLeapCd - dt);
    this.landT = Math.max(0, this.landT - dt);
    this.skidT = Math.max(0, this.skidT - dt);
    this.dropT = Math.max(0, this.dropT - dt);
    this.sincePress += dt;
    const live = this.mode !== 'dead' && this.mode !== 'hurt';
    if (live && input.pressed.jump) {
      this.jumpPending = true;
      this.sincePress = 0;
    }
    if (this.sincePress > MOVE.jumpBuffer + EPS) this.jumpPending = false;
    if (input.pressed.down) this.slideArmed = true;
    if (!input.down.down) this.slideArmed = false;

    // directive one-shots
    if (d.face) this.facing = d.face;
    if (d.snapTo && !ctx.physics.blocked(this.bounds(this.height - 1, d.snapTo))) {
      this.pos.x = d.snapTo.x;
      this.pos.y = d.snapTo.y;
    }
    if (d.setVelX !== undefined) this.vel.x = d.setVelX;
    if (d.setVelY !== undefined) this.vel.y = d.setVelY;

    let ax = live ? input.axis.x : 0;
    if (this.lockT > 0 && sgn(ax) === this.lockDir) ax = 0;
    const k: Ctl = { ax, axe: ax * d.moveScale, ay: live ? input.axis.y : 0, input, d };
    this.sneaking = false;
    this.dodgeInvulnerable = false;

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
      default: // 'air' (+ v2 modes wallRun / swim not entered yet)
        this.airStep(k);
    }

    this.res.modeChanged = this.mode !== prevMode;
    this.updateAnim();
    return this.res;
  }

  // ------------------------------------------------------------------ modes
  private groundStep(k: Ctl): void {
    const { input, d } = k;
    if (this.jumpPending && d.allowJump) {
      if (input.down.down && this.groundSolid?.oneWay) {
        this.dropThrough();
        return this.airMove(k);
      }
      if (this.tryStand()) {
        this.jump(MOVE.jumpSpeed, 'ground', true);
        return this.airMove(k);
      }
    }
    if (input.pressed.dodge && d.allowDodge && this.dodgeCd <= 0) {
      this.startDodge(k);
      return this.dodgeStep(k);
    }
    if (d.allowParkour) {
      if (k.ay < 0 && this.tryEnterClimb(k)) return this.climbStep(k);
      if (this.slideArmed && Math.abs(this.vel.x) >= MOVE.slideMinSpeed) {
        this.startSlide();
        return this.slideStep(k);
      }
    }
    this.sneaking = input.down.sneak;
    if (input.down.sneak || input.down.down) this.crouch();
    else if (this.crouched) this.tryStand();
    this.groundRun(k);
    const c = this.integrate(k, 1);
    this.contacts(c);
    if (!this.grounded) {
      this.leaveGround();
      return;
    }
    this.groundTick();
  }

  private airStep(k: Ctl): void {
    const { input, d } = k;
    const dt = this.ctx.dt;
    this.airTime += dt;
    this.wallCoyoteT += dt;
    if (this.jumpPending && d.allowJump) {
      if (this.canCoyote && this.airTime <= MOVE.coyoteTime + EPS && this.tryStand()) this.jump(MOVE.jumpSpeed, 'ground', true);
      else if (d.allowParkour && this.wallSide !== 0) this.wallJump(this.wallSide, k);
      else if (d.allowParkour && this.wallCoyoteT <= MOVE.wallCoyote + EPS) this.wallJump(this.lastWallSide, k);
      else if (this.airJumpAvailable) {
        this.airJumpAvailable = false;
        this.jump(MOVE.doubleJumpSpeed, 'double', true);
      }
    }
    if (input.pressed.dodge && d.allowDodge && this.airDashAvailable && this.dodgeCd <= 0) {
      this.startAirDash(k, this.facing);
      return this.airDashStep(k);
    }
    this.airMove(k);
  }

  /** Air physics + the air → ground / wall / ledge / climb transitions. */
  private airMove(k: Ctl): void {
    if (this.jumpCutArmed) {
      if (this.vel.y >= 0) this.jumpCutArmed = false;
      else if (!k.input.down.jump) {
        this.vel.y *= MOVE.jumpCutMul;
        this.jumpCutArmed = false;
      }
    }
    this.airControl(k);
    this.sprintTrack(k, 'air');
    if (this.crouched) this.tryStand();
    const c = this.integrate(k, this.airGravity(k));
    this.contacts(c);
    if (this.grounded) {
      this.land();
      if (k.d.allowParkour && this.slideArmed && Math.abs(this.vel.x) >= MOVE.slideMinSpeed) this.startSlide();
      else this.setMode('ground');
      return;
    }
    if (!k.d.allowParkour) return;
    const s = this.wallSide;
    if (s !== 0) {
      const toward = sgn(k.ax) === s;
      const up = k.ay < 0;
      if ((toward || up) && this.ledgeRegrabT <= 0 && this.vel.y >= -LOCAL.ledgeGrabMaxRise) {
        const L = this.findLedge(s);
        if (L) return this.enterHang(L, k);
      }
      if ((toward || up) && this.climbableAt(s)) return this.enterClimb(s);
      if (toward && this.vel.y > 0) return this.enterWallSlide(s);
    }
    if (k.ay < 0 && this.inClimbZone()) this.enterClimbZone();
  }

  private slideStep(k: Ctl): void {
    const { input, d } = k;
    const dt = this.ctx.dt;
    if (this.jumpPending && d.allowJump) {
      if (input.down.down && this.groundSolid?.oneWay) {
        this.dropThrough();
        return this.airMove(k);
      }
      if (this.tryStand()) {
        this.jump(MOVE.slideJumpVy, 'ground', true); // long jump: vx kept
        return this.airMove(k);
      }
    }
    if (input.pressed.dodge && d.allowDodge && this.dodgeCd <= 0) {
      this.startDodge(k);
      return this.dodgeStep(k);
    }
    if (!this.crawling) {
      this.slideT += dt;
      this.vel.x = approach(this.vel.x, 0, MOVE.slideFriction * dt);
      if (this.slideT >= MOVE.slideTime - EPS || Math.abs(this.vel.x) <= MOVE.slideEndSpeed) {
        if (!this.canStand()) this.crawling = true;
        else return this.endSlide(k);
      }
    }
    if (this.crawling) {
      const dir = k.ax !== 0 ? sgn(k.ax) : sgn(this.vel.x) || this.facing;
      this.facing = dir as Facing;
      this.vel.x = dir * MOVE.slideEndSpeed;
      if (this.canStand()) return this.endSlide(k);
    }
    const c = this.integrate(k, 1);
    this.contacts(c);
    if (!this.grounded) {
      this.leaveGround();
      return;
    }
    if (!this.crawling && this.vel.x === 0 && this.canStand()) this.setMode('ground'); // slid into a wall
    this.groundTick();
  }

  private endSlide(k: Ctl): void {
    this.crawling = false;
    this.setMode('ground');
    if (!k.input.down.down && !k.input.down.sneak) this.tryStand();
    this.groundRun(k);
    const c = this.integrate(k, 1);
    this.contacts(c);
    if (!this.grounded) this.leaveGround();
    else this.groundTick();
  }

  private dodgeStep(k: Ctl): void {
    const t = this.modeTime;
    if (t >= MOVE.dodgeTime - EPS) {
      if (!k.input.down.down && !k.input.down.sneak) this.tryStand();
      if (this.grounded) {
        this.setMode('ground');
        return this.groundStep(k);
      }
      this.setMode('air');
      return this.airMove(k);
    }
    this.dodgeInvulnerable = t >= MOVE.dodgeIFrameStart - EPS && t <= MOVE.dodgeIFrameEnd + EPS;
    if (this.jumpPending && k.d.allowJump && this.grounded && t > MOVE.dodgeIFrameEnd && this.tryStand()) {
      this.jump(MOVE.jumpSpeed, 'ground', true); // roll → jump keeps the roll speed
      return this.airMove(k);
    }
    this.vel.x = this.dashDir.x * lerp(MOVE.dodgeSpeedStart, MOVE.dodgeSpeedEnd, clamp(t / MOVE.dodgeTime, 0, 1));
    const c = this.integrate(k, this.vel.y > 0 ? MOVE.fallGravityMul : 1);
    const was = this.grounded;
    this.contacts(c);
    if (this.grounded && !was) this.land();
  }

  private airDashStep(k: Ctl): void {
    const t = this.modeTime;
    if (t >= MOVE.airDashTime - EPS) {
      this.vel.x *= MOVE.airDashExitMul;
      this.vel.y *= MOVE.airDashExitMul;
      this.setMode('air');
      return this.airMove(k);
    }
    this.dodgeInvulnerable = t >= MOVE.airDashIFrameStart - EPS && t <= MOVE.airDashIFrameEnd + EPS;
    this.vel.x = this.dashDir.x * MOVE.airDashSpeed;
    this.vel.y = this.dashDir.y * MOVE.airDashSpeed;
    const c = this.integrate(k, 0);
    this.contacts(c);
    if (this.grounded) {
      this.land();
      this.vel.y = 0;
      this.setMode('ground'); // dash into the floor keeps vx (wave-dash)
    }
  }

  private wallSlideStep(k: Ctl): void {
    const { input, d } = k;
    const s = this.attachSide;
    if (this.jumpPending && d.allowJump) {
      this.wallJump(s, k);
      return this.airMove(k);
    }
    if (input.pressed.dodge && d.allowDodge && this.airDashAvailable && this.dodgeCd <= 0) {
      this.startAirDash(k, -s as Facing);
      return this.airDashStep(k);
    }
    if (!d.allowParkour) {
      this.leaveWall(s);
      return this.airMove(k);
    }
    if ((sgn(k.ax) === s || k.ay < 0) && this.climbableAt(s)) {
      this.enterClimb(s);
      return this.climbStep(k);
    }
    if (sgn(k.ax) === s) this.stickT = MOVE.wallStick;
    else {
      this.stickT -= this.ctx.dt;
      if (this.stickT <= 0) {
        this.leaveWall(s);
        return this.airMove(k);
      }
    }
    this.sprintTrack(k, 'break');
    this.vel.x = s * LOCAL.wallPress;
    const c = this.integrate(k, MOVE.fallGravityMul, MOVE.wallSlideSpeed);
    this.contacts(c);
    if (this.grounded) {
      this.land();
      this.setMode('ground');
      return;
    }
    if (this.wallSide !== s) return this.leaveWall(s);
    this.wallCoyoteT = 0;
    this.lastWallSide = s;
  }

  private climbStep(k: Ctl): void {
    const { input, d } = k;
    const dt = this.ctx.dt;
    if (input.pressed.dodge && d.allowDodge && this.airDashAvailable && this.dodgeCd <= 0) {
      if (!this.climbZone) this.leaveWall(this.attachSide);
      this.startAirDash(k, this.climbZone ? this.facing : (-this.attachSide as Facing));
      return this.airDashStep(k);
    }
    if (this.climbZone) return this.climbZoneStep(k);
    const s = this.attachSide;
    if (this.jumpPending && d.allowJump) {
      if (k.ay < 0) {
        if (this.climbLeapCd <= 0) {
          // climb leap: lunge up the face and re-grab
          this.jumpPending = false;
          this.vel.y = -MOVE.climbLeapSpeed;
          this.leaping = true;
          this.climbLeapCd = MOVE.climbLeapCooldown;
          this.emitJump('wall');
        }
      } else if (input.down.down) {
        this.jumpPending = false;
        this.ledgeRegrabT = MOVE.ledgeRegrabDelay;
        this.leaveWall(s);
        return this.airMove(k);
      } else {
        this.wallJump(s, k);
        return this.airMove(k);
      }
    }
    if (!d.allowParkour) {
      this.leaveWall(s);
      return this.airMove(k);
    }
    if (sgn(k.ax) === -s && k.ay >= 0) {
      this.stickT -= dt;
      if (this.stickT <= 0) {
        this.leaveWall(s);
        return this.airMove(k);
      }
    } else this.stickT = MOVE.wallStick;
    this.sprintTrack(k, 'reset');
    if (this.leaping) {
      this.vel.y = approach(this.vel.y, -MOVE.climbUpSpeed, MOVE.gravity * dt);
      if (this.vel.y >= -MOVE.climbUpSpeed) this.leaping = false;
    } else this.vel.y = k.ay < 0 ? -MOVE.climbUpSpeed * -k.ay : k.ay > 0 ? MOVE.climbDownSpeed * k.ay : 0;
    const movingUp = this.vel.y < 0;
    this.vel.x = s * LOCAL.wallPress;
    const c = this.integrate(k, 0);
    this.vel.x = 0;
    this.contacts(c);
    if (this.grounded && k.ay > 0) {
      this.setMode('ground');
      return;
    }
    if (movingUp) {
      const L = this.findLedge(s);
      if (L) return this.enterMantle(L, k); // reaching the top mantles automatically
    }
    if (!this.climbableAt(s)) {
      if (this.wallSide === s && !this.grounded) return this.enterWallSlide(s);
      return this.leaveWall(s);
    }
    this.wallCoyoteT = 0;
    this.lastWallSide = s;
  }

  private climbZoneStep(k: Ctl): void {
    const { d } = k;
    if (this.jumpPending && d.allowJump) {
      this.vel.x = k.axe * MOVE.runSpeed;
      this.jump(MOVE.jumpSpeed, 'ground', true);
      return this.airMove(k);
    }
    if (!d.allowParkour) {
      this.setMode('air');
      return this.airMove(k);
    }
    if (k.ax !== 0 && d.allowTurn) this.facing = sgn(k.ax) as Facing;
    this.vel.x = k.axe * MOVE.climbSideSpeed;
    this.vel.y = k.ay < 0 ? MOVE.climbUpSpeed * k.ay : k.ay > 0 ? MOVE.climbDownSpeed * k.ay : 0;
    const c = this.integrate(k, 0);
    this.contacts(c);
    if (!this.inClimbZone()) {
      if (this.vel.y < 0) this.vel.y = -MOVE.jumpSpeed * LOCAL.climbZoneTopPop;
      this.canCoyote = false;
      this.setMode('air');
      return;
    }
    if (this.grounded && k.ay > 0) this.setMode('ground');
  }

  private ledgeHangStep(k: Ctl): void {
    const L = this.ledge!;
    const s = L.side;
    this.vel.x = 0;
    this.vel.y = 0;
    this.grounded = false;
    this.wallSide = s;
    if (this.jumpPending && k.d.allowJump) {
      if (sgn(k.ax) === -s) {
        this.ledgeRegrabT = MOVE.ledgeRegrabDelay;
        this.wallJump(s, k, 'ledge');
        return this.airMove(k);
      }
      this.jumpPending = false;
      return this.enterMantle(L, k);
    }
    if (!k.d.allowParkour || k.ay > 0) {
      this.ledgeRegrabT = MOVE.ledgeRegrabDelay;
      this.canCoyote = false;
      this.setMode('air');
      return this.airMove(k);
    }
    if (this.modeTime >= LOCAL.ledgeMinHang - EPS && (sgn(k.ax) === s || k.ay < 0)) this.enterMantle(L, k);
  }

  private mantleStep(k: Ctl): void {
    const T = MOVE.mantleTime;
    const t = clamp(this.modeTime / T, 0, 1);
    const f = this.mantleFrom;
    const to = this.mantleTo;
    if (t >= 1 - EPS) {
      this.pos.x = to.x;
      this.pos.y = to.y;
      this.height = this.mantleH;
      this.crouched = this.mantleH < STAND_HEIGHT;
      const toward = sgn(k.ax) === this.attachSide;
      this.vel.x = toward ? this.mantleExitVx : 0;
      this.vel.y = 0;
      this.grounded = true;
      this.wallSide = 0;
      this.setMode('ground');
      return;
    }
    const up = 1 - (1 - Math.min(1, t * 1.5)) ** 2; // rise first…
    const over = t * t; // …then roll over the lip
    this.pos.x = lerp(f.x, to.x, over);
    this.pos.y = lerp(f.y, to.y, up);
    this.vel.x = (to.x - f.x) / T;
    this.vel.y = (to.y - f.y) / T;
    this.grounded = false;
  }

  private hurtStep(k: Ctl): void {
    const dt = this.ctx.dt;
    if (this.mode === 'hurt' && this.modeTime >= PLAYER.hitstun - EPS) {
      if (this.grounded) {
        this.setMode('ground');
        return this.groundStep(k);
      }
      this.setMode('air');
      return this.airStep(k);
    }
    this.vel.x = approach(this.vel.x, 0, (this.grounded ? MOVE.groundDecel : MOVE.airDecel) * dt);
    this.tryStand();
    const c = this.integrate(k, this.vel.y > 0 ? MOVE.fallGravityMul : 1);
    const was = this.grounded;
    this.contacts(c);
    if (this.grounded && !was) this.land();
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

  private jump(speed: number, kind: JumpKind, cut: boolean): void {
    this.vel.y = -speed;
    this.jumpPending = false;
    this.canCoyote = false;
    this.jumpCutArmed = cut;
    this.grounded = false;
    this.slideArmed = false;
    this.crawling = false;
    this.setMode('air');
    this.emitJump(kind);
  }

  private wallJump(s: -1 | 1, k: Ctl, kind: JumpKind = 'wall'): void {
    this.vel.x = -s * MOVE.wallJumpVx;
    this.vel.y = -MOVE.wallJumpVy;
    this.lockT = MOVE.wallJumpLock;
    this.lockDir = s;
    this.facing = -s as Facing;
    if (sgn(k.ax) === s) {
      k.ax = 0;
      k.axe = 0;
    }
    this.airJumpAvailable = true;
    this.airDashAvailable = true;
    this.wallCoyoteT = Infinity;
    this.jumpPending = false;
    this.canCoyote = false;
    this.jumpCutArmed = false;
    this.leaping = false;
    this.grounded = false;
    this.setMode('air');
    this.emitJump(kind);
  }

  private dropThrough(): void {
    this.jumpPending = false;
    this.dropT = LOCAL.dropThroughTime;
    this.canCoyote = false;
    this.grounded = false;
    this.vel.y = Math.max(this.vel.y, 60);
    this.setMode('air');
  }

  private leaveGround(): void {
    this.setMode('air');
    this.canCoyote = true;
    this.airTime = 0;
    this.crawling = false;
    this.tryStand();
  }

  private leaveWall(s: -1 | 1): void {
    this.wallCoyoteT = 0;
    this.lastWallSide = s;
    this.canCoyote = false;
    this.leaping = false;
    this.setMode('air');
  }

  private land(): void {
    const impact = Math.max(0, this.lastImpact);
    this.ctx.events.emit('land', { id: this.id, pos: { ...this.pos }, impact });
    this.res.landImpact = Math.max(impact, 1);
    this.airJumpAvailable = true;
    this.airDashAvailable = true;
    this.canCoyote = false;
    this.jumpCutArmed = false;
    this.lastJump = null;
    this.leaping = false;
    this.footT = 0;
    if (impact > MOVE.hardLandSpeed) this.landT = MOVE.landTime;
  }

  private startSlide(): void {
    const dir = (sgn(this.vel.x) || this.facing) as Facing;
    this.facing = dir;
    const sp = Math.abs(this.vel.x);
    this.vel.x = dir * Math.max(sp, Math.min(MOVE.slideMaxSpeed, sp * MOVE.slideBoost));
    this.slideT = 0;
    this.crawling = false;
    this.slideArmed = false;
    this.crouch();
    this.setMode('slide');
  }

  private startDodge(k: Ctl): void {
    const dir = (k.ax !== 0 ? sgn(k.ax) : this.facing) as Facing;
    this.dashDir = { x: dir, y: 0 };
    this.facing = dir;
    this.dodgeCd = MOVE.dodgeCooldown;
    this.dodgeSerial++;
    this.slideArmed = false;
    this.crawling = false;
    this.crouch();
    this.setMode('dodge');
    this.res.dodgeStarted = true;
    this.ctx.events.emit('dodge', { id: this.id, pos: { ...this.pos }, dir: { ...this.dashDir }, air: false });
  }

  private startAirDash(k: Ctl, fallback: Facing): void {
    let dx = sgn(k.input.axis.x);
    const dy = sgn(k.input.axis.y);
    if (dx === 0 && dy === 0) dx = fallback;
    const l = Math.hypot(dx, dy);
    this.dashDir = { x: dx / l, y: dy / l };
    if (dx !== 0) this.facing = dx as Facing;
    this.airDashAvailable = false;
    this.dodgeCd = MOVE.dodgeCooldown;
    this.dodgeSerial++;
    this.jumpCutArmed = false;
    this.leaping = false;
    this.grounded = false;
    this.setMode('airDash');
    this.res.dodgeStarted = true;
    this.ctx.events.emit('dodge', { id: this.id, pos: { ...this.pos }, dir: { ...this.dashDir }, air: true });
  }

  private enterWallSlide(s: -1 | 1): void {
    this.attachSide = s;
    this.facing = s;
    this.stickT = MOVE.wallStick;
    this.jumpCutArmed = false;
    this.setMode('wallSlide');
    if (this.vel.y > MOVE.wallSlideSpeed) this.vel.y = MOVE.wallSlideSpeed;
  }

  private restoreAir(): void {
    this.airJumpAvailable = true;
    this.airDashAvailable = true;
    this.jumpCutArmed = false;
    this.lastJump = null;
  }

  private enterClimb(s: -1 | 1): void {
    this.attachSide = s;
    this.facing = s;
    this.climbZone = false;
    this.stickT = MOVE.wallStick;
    this.leaping = false;
    this.vel.x = 0;
    this.vel.y = 0;
    this.tryStand();
    this.restoreAir();
    this.setMode('climb');
  }

  private enterClimbZone(): void {
    this.climbZone = true;
    this.vel.x = 0;
    this.vel.y = 0;
    this.restoreAir();
    this.setMode('climb');
  }

  /** From the ground: up held against a climbable face, or inside a climb zone. */
  private tryEnterClimb(k: Ctl): boolean {
    const sides: (-1 | 1)[] = k.ax !== 0 ? [sgn(k.ax) as -1 | 1] : [this.facing, -this.facing as Facing];
    for (const s of sides)
      if (this.climbableAt(s)) {
        this.enterClimb(s);
        return true;
      }
    if (this.inClimbZone()) {
      this.enterClimbZone();
      return true;
    }
    return false;
  }

  private enterHang(L: Ledge, k: Ctl): void {
    this.restoreAir();
    this.attachSide = L.side;
    this.facing = L.side;
    this.ledge = L;
    const hang = { x: L.edgeX - L.side * (BODY_W / 2 + 0.02), y: L.top + LOCAL.hangDrop + STAND_HEIGHT };
    if (this.ctx.physics.blocked(this.bounds(STAND_HEIGHT, hang))) return this.enterMantle(L, k); // no room to hang: straight over
    if (this.impactSpeed > 0 && this.time - this.impactAt > 0.3) this.impactSpeed = 0;
    this.pos.x = hang.x;
    this.pos.y = hang.y;
    this.height = STAND_HEIGHT;
    this.crouched = false;
    this.vel.x = 0;
    this.vel.y = 0;
    this.setMode('ledgeHang');
  }

  private enterMantle(L: Ledge, k: Ctl): void {
    this.restoreAir();
    this.attachSide = L.side;
    this.facing = L.side;
    this.mantleFrom = { ...this.pos };
    this.mantleTo = { ...L.dest };
    this.mantleH = L.destH;
    const carried = this.time - this.impactAt < 0.3 ? this.impactSpeed : 0;
    this.mantleExitVx = L.side * Math.max(LOCAL.mantleExitSpeed, carried);
    this.vel.x = 0;
    this.vel.y = 0;
    this.leaping = false;
    this.setMode('mantle');
    this.mantleStep(k);
  }

  // ------------------------------------------------------------------ helpers
  private groundRun(k: Ctl): void {
    const { d } = k;
    const dt = this.ctx.dt;
    this.sprintTrack(k, 'ground');
    if (d.setVelX !== undefined) return;
    let cap = this.crouched ? MOVE.sneakSpeed : Math.abs(k.ax) < 0.5 ? MOVE.walkSpeed : this.sprintCap();
    if (d.maxSpeed !== undefined) cap = Math.min(cap, d.maxSpeed);
    const dir = sgn(k.axe);
    if (dir !== 0) {
      if (d.allowTurn) this.facing = dir;
      const target = dir * cap * Math.min(1, d.moveScale);
      if (this.vel.x * dir < 0) {
        if (Math.abs(this.vel.x) > MOVE.skidSpeed) this.skidT = LOCAL.skidTime;
        this.vel.x = approach(this.vel.x, target, MOVE.turnAccel * dt);
      } else if (Math.abs(this.vel.x) <= Math.abs(target)) this.vel.x = approach(this.vel.x, target, MOVE.groundAccel * dt);
      else this.vel.x = approach(this.vel.x, target, LOCAL.overspeedBleed * dt);
    } else this.vel.x = approach(this.vel.x, 0, MOVE.groundDecel * dt);
  }

  private airControl(k: Ctl): void {
    const { d } = k;
    if (d.setVelX !== undefined) return;
    const dt = this.ctx.dt;
    const dir = sgn(k.axe);
    if (dir !== 0) {
      if (d.allowTurn) this.facing = dir;
      let cap = this.sprintCap();
      if (d.maxSpeed !== undefined) cap = Math.min(cap, d.maxSpeed);
      const target = dir * cap * Math.min(1, Math.abs(k.axe));
      if (this.vel.x * dir < Math.abs(target)) this.vel.x = approach(this.vel.x, target, MOVE.airAccel * dt); // never brakes momentum
    } else this.vel.x = approach(this.vel.x, 0, MOVE.airDecel * dt);
  }

  private airGravity(k: Ctl): number {
    let m = this.vel.y > 0 ? MOVE.fallGravityMul : 1;
    if (k.input.down.jump && Math.abs(this.vel.y) < MOVE.apexBand) m = MOVE.apexGravityMul;
    return m * k.d.gravityScale;
  }

  /** Sprint momentum: builds while running on the ground, is kept through air / slides, breaks after sprintGrace. */
  private sprintTrack(k: Ctl, where: 'ground' | 'air' | 'break' | 'reset'): void {
    const dt = this.ctx.dt;
    const sp = Math.abs(this.vel.x);
    const holding = k.axe !== 0 && sgn(k.axe) === sgn(this.vel.x) && sp >= 0.9 * MOVE.runSpeed;
    if (where === 'reset') {
      this.sprintTime = 0;
      return;
    }
    if (where === 'ground' && holding && !this.crouched) {
      this.sprintTime = Math.min(MOVE.sprintDelay + MOVE.sprintRamp, this.sprintTime + dt);
      this.sprintBreak = 0;
      return;
    }
    if (where === 'air' && holding) return;
    this.sprintBreak += dt;
    if (this.sprintBreak > MOVE.sprintGrace + EPS) this.sprintTime = 0;
  }

  /** Gravity half-step, collide, gravity half-step. Returns the contacts. */
  private lastImpact = 0;
  private integrate(k: Ctl, gMul: number, maxFall: number = MOVE.maxFallSpeed): Contacts {
    const dt = this.ctx.dt;
    const g = MOVE.gravity * gMul * (gMul === 0 ? 0 : 1);
    this.vel.y = Math.min(maxFall, this.vel.y + (g * dt) / 2);
    const vyBefore = this.vel.y;
    const c = this.ctx.physics.moveAndCollide({ pos: this.pos, vel: this.vel, w: BODY_W, h: this.height, dropThrough: this.dropT > 0 }, dt);
    if (g !== 0) this.vel.y = Math.min(maxFall, this.vel.y + (g * dt) / 2);
    this.lastImpact = c.impactY > 0 ? c.impactY : c.ground ? vyBefore : 0;
    if (c.impactX !== 0) {
      this.impactSpeed = Math.abs(c.impactX);
      this.impactAt = this.time;
    }
    void k;
    return c;
  }

  private contacts(c: Contacts): void {
    this.grounded = !!c.ground && this.vel.y >= 0;
    this.groundSolid = this.grounded ? c.ground : null;
    this.wallSide = c.wallLeft ? -1 : c.wallRight ? 1 : 0;
    if (!this.grounded && this.wallSide !== 0 && this.wallSide !== this.airWallSide) {
      this.ctx.events.emit('wallContact', { id: this.id, pos: { ...this.pos }, side: this.wallSide });
    }
    this.airWallSide = this.grounded ? 0 : this.wallSide;
    if (!this.grounded && this.wallSide !== 0 && this.mode === 'air') {
      this.wallCoyoteT = 0;
      this.lastWallSide = this.wallSide;
    }
  }

  /** Footsteps + last safe ground, once per grounded step. */
  private groundTick(): void {
    const ph = this.ctx.physics;
    const sp = Math.abs(this.vel.x);
    if (sp > 20) {
      this.footT -= this.ctx.dt;
      if (this.footT <= 0) {
        const sprint = sp > MOVE.runSpeed + 40 || (this.sprintLevel() > 0.5 && sp > MOVE.runSpeed * 0.95);
        const run = sp > MOVE.walkSpeed + 30;
        const surface = ph.inZone(this.bounds(), 'water') ? 'water' : (this.groundSolid?.material ?? 'earth');
        this.ctx.events.emit('footstep', { id: this.id, pos: { ...this.pos }, run: run && !this.crouched, surface });
        this.footT += this.crouched || !run ? LOCAL.footWalk : sprint ? LOCAL.footSprint : LOCAL.footRun;
      }
    } else this.footT = 0;
    const g = this.groundSolid;
    if (g && !g.oneWay) {
      const b = this.bounds();
      const left = ph.blocked({ x: b.x, y: this.pos.y + 0.5, w: 1, h: 2 });
      const right = ph.blocked({ x: b.x + b.w - 1, y: this.pos.y + 0.5, w: 1, h: 2 });
      if (left && right && !ph.inZone(b, 'water') && !ph.inZone(b, 'deepWater')) this.lastSafe = { ...this.pos };
    }
  }

  canStand(): boolean {
    return this.height >= STAND_HEIGHT || !this.ctx.physics.blocked(this.bounds(STAND_HEIGHT));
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

  private climbableAt(s: -1 | 1): boolean {
    const b = this.bounds();
    const probe: AABB = { x: s > 0 ? b.x + b.w : b.x - 1, y: b.y + 2, w: 1, h: b.h - 4 };
    return this.ctx.physics.querySolids(probe).some((o) => o.climbable && !o.oneWay);
  }

  private inClimbZone(): boolean {
    return this.ctx.physics.inZone(this.bounds(), 'climb');
  }

  /**
   * A grabbable top corner on side `s`: a non-one-way solid whose top is within ledgeReachUp above /
   * ledgeReachDown below the body top, whose face is against the body, with free space above the corner
   * and a body-sized free box on top (standing, else crouched).
   */
  findLedge(s: -1 | 1): Ledge | null {
    const ph = this.ctx.physics;
    const b = this.bounds();
    const px = s > 0 ? b.x + b.w + 0.5 : b.x - 0.5;
    const col: AABB = { x: px - 0.25, y: b.y - MOVE.ledgeReachUp, w: 0.5, h: MOVE.ledgeReachUp + MOVE.ledgeReachDown };
    let best: Ledge | null = null;
    for (const o of ph.querySolids(col)) {
      if (o.oneWay) continue;
      const top = o.rect.y;
      if (top < b.y - MOVE.ledgeReachUp - EPS || top > b.y + MOVE.ledgeReachDown + EPS) continue;
      const edgeX = s > 0 ? o.rect.x : o.rect.x + o.rect.w;
      if (Math.abs(edgeX - (s > 0 ? b.x + b.w : b.x)) > 2) continue;
      if (ph.blocked({ x: px - 0.25, y: top - 6, w: 0.5, h: 5.9 })) continue; // another solid sits on the corner
      if (best && best.top <= top) continue;
      for (const h of [STAND_HEIGHT, CROUCH_HEIGHT]) {
        const dest = { x: edgeX + s * (BODY_W / 2 + 1), y: top - 0.02 };
        if (!ph.blocked(this.bounds(h, dest))) {
          best = { top, edgeX, side: s, dest, destH: h };
          break;
        }
      }
    }
    return best;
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
    const sp = Math.abs(this.vel.x);
    switch (this.mode) {
      case 'ground':
        if (this.landT > 0) return 'land';
        if (this.skidT > 0) return 'skid';
        if (this.crouched) return sp > 10 ? 'sneak' : 'crouch';
        if (sp < 10) return 'idle';
        if (sp <= MOVE.walkSpeed + 30) return 'walk';
        if (sp > MOVE.runSpeed + 40 || (this.sprintLevel() > 0.5 && sp > MOVE.runSpeed * 0.95)) return 'sprint';
        return 'run';
      case 'air':
        if (this.vel.y < 0) return this.lastJump === 'wall' || this.lastJump === 'ledge' ? 'wallJump' : this.lastJump === 'double' ? 'doubleJump' : 'jump';
        return 'fall';
      case 'slide':
        return this.crawling ? 'sneak' : 'slide';
      case 'swim':
        return 'fall';
      default:
        return this.mode; // dodge, airDash, wallSlide, wallRun, climb, ledgeHang, mantle, hurt, dead
    }
  }
}
