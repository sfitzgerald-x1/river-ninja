// STEERING EXPERIMENT (standalone, never merged into the game unless the user decides).
// User: "try a system where the mouse doesnt control the camera so it just chases you on wasd, this would also mean
// that turning on a/d is a bit more of a steering, rather than a hard 90 degree turn."
//
// SteeringController turns raw WASD into what the REAL player motor expects: a camera-relative move vector plus the
// `cameraYaw` it is relative to. In steering modes we keep our own `heading` (the way the ninja wants to run), feed the
// motor move = (0, throttle) with cameraYaw = heading, and A/D rotate the heading at a speed-dependent turn rate — so
// the motor's normal carve/accel rules produce a smooth arc instead of a 90° strafe.
//   - W runs along the heading; S is a quick 180° pivot (and keeps running the new way while held).
//   - A/D alone (standing still) turn on the spot (via a faceYaw hint the combat wrapper hands the motor).
//   - Shift + A/D with no throttle rolls sideways (a side-step dodge), Shift + W rolls forward.
//   - Wall modes (climb / ledge hang / wall slide / mantle) take the raw stick relative to the wall, so W = up and
//     A/D = shimmy, exactly as on main. A wall run keeps its run direction; A/D steers you off the wall.
//   - Lock-on: A/D circle-strafe around the target, W/S close in / back off (camera-relative to the target line).
import type { InputState } from '../core/contract';
import { angleDiff, approach, clamp, lerp, wrapAngle, yawOf, type Vec3 } from '../core/math';
import type { MotorMode } from '../mechanics/shared/player';
import { MOVE } from '../mechanics/shared/tuning';

export const STEER = {
  /** Turn rate (rad/s) at or below walk speed, and at sprint speed; linear in between. */
  turnRateSlow: 4.4,
  turnRateFast: 2.0,
  /** Turning on the spot (no throttle, nearly stopped). The motor's faceTurnRate makes the body follow. */
  turnRateIdle: 3.2,
  /** Multiplier while airborne (jumps, air dash) and sliding. */
  airMul: 0.75,
  slideMul: 0.6,
  /** Seconds for A/D to ramp to full turn rate (smooth onset = no yaw jerk); release is quicker. */
  rampOn: 0.14,
  rampOff: 0.07,
  /** Wall run: how far (rad) A/D may lean the run direction off the wall before the motor lets go. */
  wallLeanMax: 1.2,
  /** A jump in position larger than this (m) in one step = a teleport / respawn: re-sync the heading. */
  teleportDist: 3,
};

/** Modes where WASD steers a heading (everything else is a wall/scripted mode with its own input meaning). */
const STEER_MODES: ReadonlySet<MotorMode> = new Set<MotorMode>(['ground', 'air', 'slide', 'dodge', 'airDash', 'swim']);
const LOCK_MODES: ReadonlySet<MotorMode> = new Set<MotorMode>(['ground', 'air', 'dodge', 'airDash', 'swim']);

/** What the controller reads from the motor each step (end of the previous step). */
export interface SteerSubject {
  mode: MotorMode;
  pos: Vec3;
  vel: Vec3;
  yaw: number;
  wallNormal: Vec3 | null;
  sprinting: boolean;
  /** Feet of the lock-on target, or null when not locked. */
  lockTarget: Vec3 | null;
}

/** Extra directive fields for the motor this step (merged by steerCombat when combat sets nothing itself). */
export interface SteerHint {
  faceYaw?: number;
}

export type SteerState = 'steer' | 'wall' | 'wallRun' | 'lock';

export class SteeringController {
  /** The direction the ninja wants to run (yaw, radians). */
  heading: number;
  /** -1..1 smoothed A/D (+1 = D = turn right). */
  steerIn = 0;
  state: SteerState = 'steer';
  hint: SteerHint = {};
  /** Seconds since the last S pivot (Infinity = none yet). */
  sincePivot = Infinity;
  private wallLean = 0;
  private lastPos: Vec3 | null = null;
  private lastMode: MotorMode | null = null;
  private backWas = false;

  constructor(yaw: number) {
    this.heading = yaw;
  }

  /** Re-align the heading with the body (teleport, respawn, leaving a wall). */
  resync(s: Pick<SteerSubject, 'vel' | 'yaw'>): void {
    const sp = Math.hypot(s.vel.x, s.vel.z);
    this.heading = sp > 1.5 ? yawOf(s.vel) : s.yaw;
    this.steerIn = 0;
    this.wallLean = 0;
  }

  /** Turn rate (rad/s) for a horizontal speed (m/s). */
  static turnRate(speed: number): number {
    const f = clamp((speed - MOVE.walkSpeed) / (MOVE.sprintSpeed - MOVE.walkSpeed), 0, 1);
    return lerp(STEER.turnRateSlow, STEER.turnRateFast, f);
  }

  /**
   * One fixed step: returns the InputState the motor/combat should see (move + cameraYaw replaced; every action edge
   * and the real camera fields passed through) and sets `hint` for the combat wrapper.
   */
  update(raw: InputState, s: SteerSubject, dt: number): InputState {
    const out: InputState = { ...raw, move: { x: 0, y: 0 } };
    this.hint = {};
    this.sincePivot += dt;
    const speed = Math.hypot(s.vel.x, s.vel.z);
    // keyboard, pad stick and touch joystick all arrive in raw.move (x = right, y = forward)
    const fwd = raw.move.y > 0.3 ? 1 : 0;
    const back = raw.move.y < -0.5 ? 1 : 0;
    const steerRaw = Math.abs(raw.move.x) < 0.15 ? 0 : clamp(raw.move.x, -1, 1);
    const backEdge = back === 1 && !this.backWas;
    this.backWas = back === 1;
    const rate = steerRaw === 0 || Math.sign(steerRaw) !== Math.sign(this.steerIn) || Math.abs(steerRaw) < Math.abs(this.steerIn) ? STEER.rampOff : STEER.rampOn;
    this.steerIn = approach(this.steerIn, steerRaw, dt / rate);

    // teleport / respawn, or coming off a wall / out of hitstun: the heading follows the body
    const jumped = this.lastPos && Math.hypot(s.pos.x - this.lastPos.x, s.pos.y - this.lastPos.y, s.pos.z - this.lastPos.z) > STEER.teleportDist;
    const fromOther = this.lastMode !== null && !STEER_MODES.has(this.lastMode) && STEER_MODES.has(s.mode);
    if (jumped || fromOther) this.resync(s);
    this.lastPos = { ...s.pos };
    this.lastMode = s.mode;

    // ---- lock-on: circle-strafe around the target ------------------------------------------------------------
    if (s.lockTarget && LOCK_MODES.has(s.mode)) {
      this.state = 'lock';
      const toT = yawOf({ x: s.lockTarget.x - s.pos.x, y: 0, z: s.lockTarget.z - s.pos.z });
      const m = { x: steerRaw, y: fwd - back };
      const l = Math.hypot(m.x, m.y);
      out.move = l > 1 ? { x: m.x / l, y: m.y / l } : m;
      out.cameraYaw = toT;
      if (!s.sprinting) this.hint.faceYaw = toT; // face the target while strafing (sprint breaks into a run)
      this.heading = s.yaw;
      return out;
    }

    // ---- wall modes: raw stick relative to the wall ---------------------------------------------------------
    if (s.mode === 'wallRun') {
      this.state = 'wallRun';
      // lean off the wall with A/D (the motor detaches once the wish points ≥ 30° away from the wall line)
      if (steerRaw !== 0) this.wallLean = clamp(this.wallLean - this.steerIn * SteeringController.turnRate(speed) * dt, -STEER.wallLeanMax, STEER.wallLeanMax);
      else this.wallLean = approach(this.wallLean, 0, 4 * dt);
      this.heading = wrapAngle(s.yaw + this.wallLean);
      out.move = { x: 0, y: 1 };
      out.cameraYaw = this.heading;
      return out;
    }
    if (!STEER_MODES.has(s.mode)) {
      this.state = 'wall';
      const n = s.wallNormal;
      const face = n ? yawOf({ x: -n.x, y: 0, z: -n.z }) : s.yaw;
      const m = { x: steerRaw, y: fwd - back };
      const l = Math.hypot(m.x, m.y);
      out.move = l > 1 ? { x: m.x / l, y: m.y / l } : m;
      out.cameraYaw = face;
      this.heading = face;
      this.wallLean = 0;
      return out;
    }

    // ---- steering --------------------------------------------------------------------------------------------
    this.state = 'steer';
    this.wallLean = 0;
    if (backEdge && !fwd) {
      // quick 180° pivot: the motor skids and reverses (carve rules), the camera swings round behind
      this.heading = wrapAngle(this.heading + Math.PI);
      this.sincePivot = 0;
    }
    const throttle = fwd || back ? 1 : 0;
    let w = SteeringController.turnRate(speed);
    if (!throttle && speed < 1.5) w = STEER.turnRateIdle;
    if (s.mode === 'air' || s.mode === 'airDash') w *= STEER.airMul;
    else if (s.mode === 'slide') w *= STEER.slideMul;
    this.heading = wrapAngle(this.heading - this.steerIn * w * dt); // D (+1) turns right = yaw decreasing
    out.move = { x: 0, y: throttle };
    out.cameraYaw = this.heading;
    // Shift + A/D: a side-step roll (relative to the heading); with W, a forward-diagonal roll
    if (raw.pressed.dodge && steerRaw !== 0) {
      const m = { x: steerRaw, y: throttle };
      const l = Math.hypot(m.x, m.y);
      out.move = { x: m.x / l, y: m.y / l };
    }
    // standing (or nearly): turn the body on the spot toward the heading
    if (!throttle && speed < 1.5 && Math.abs(angleDiff(s.yaw, this.heading)) > 0.01) this.hint.faceYaw = this.heading;
    return out;
  }
}
