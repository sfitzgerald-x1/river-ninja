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
//   - Wall modes (climb / ledge hang / wall slide / mantle) take the raw stick exactly as on main (W = up, A/D = shimmy).
//     A wall run keeps its run direction; A/D steers you off the wall.
//   - Lock-on: A/D circle-strafe around the target, W/S close in / back off (relative to the target line).
// OUTPUT CONTRACT: `cameraYaw` (and every camera field) stays TRUTHFUL — the real camera — so combat ("attack where you
// look", the Mechanics Lead's rule), perception and aiming all see the real view. The steered direction is expressed as
// a camera-relative `move`, so the motor's moveDirWorld(move, cameraYaw) yields exactly the steered world direction.
// `rawMove` keeps the player's own camera-relative stick for combat (directional attacks read it in the camera frame).
import type { InputState } from '../core/contract';
import { angleDiff, approach, clamp, forwardFromYaw, lerp, rightFromYaw, wrapAngle, yawOf, type Vec2, type Vec3 } from '../core/math';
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

/** Re-express a move given in a frame (x = right, y = forward of yaw `frame`) in the camera's frame (yaw `cam`). */
export function moveInCameraFrame(m: Vec2, frame: number, cam: number): Vec2 {
  if (!m.x && !m.y) return { x: 0, y: 0 };
  const f = forwardFromYaw(frame);
  const r = rightFromYaw(frame);
  const w = { x: f.x * m.y + r.x * m.x, z: f.z * m.y + r.z * m.x };
  const cf = forwardFromYaw(cam);
  const cr = rightFromYaw(cam);
  return { x: w.x * cr.x + w.z * cr.z, y: w.x * cf.x + w.z * cf.z };
}

export class SteeringController {
  /** The direction the ninja wants to run (yaw, radians). */
  heading: number;
  /** -1..1 smoothed A/D (+1 = D = turn right). */
  steerIn = 0;
  state: SteerState = 'steer';
  hint: SteerHint = {};
  /** Seconds since the last S pivot (Infinity = none yet). */
  sincePivot = Infinity;
  /** The player's own stick this step (camera-relative, length ≤ 1): what combat reads. */
  rawMove: Vec2 = { x: 0, y: 0 };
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
    const cam = raw.cameraYaw;
    const rl = Math.hypot(raw.move.x, raw.move.y);
    this.rawMove = rl > 1 ? { x: raw.move.x / rl, y: raw.move.y / rl } : { ...raw.move };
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
      out.move = moveInCameraFrame(l > 1 ? { x: m.x / l, y: m.y / l } : m, toT, cam);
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
      out.move = moveInCameraFrame({ x: 0, y: 1 }, this.heading, cam);
      return out;
    }
    if (!STEER_MODES.has(s.mode)) {
      this.state = 'wall';
      const n = s.wallNormal;
      const face = n ? yawOf({ x: -n.x, y: 0, z: -n.z }) : s.yaw;
      out.move = { ...this.rawMove }; // exactly main's wall controls (the motor reads the raw stick on walls)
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
    let local: Vec2 = { x: 0, y: throttle };
    // Shift + A/D: a side-step roll (relative to the heading); with W, a forward-diagonal roll
    if (raw.pressed.dodge && steerRaw !== 0) {
      const m = { x: steerRaw, y: throttle };
      const l = Math.hypot(m.x, m.y);
      local = { x: m.x / l, y: m.y / l };
    }
    out.move = moveInCameraFrame(local, this.heading, cam);
    // standing (or nearly): turn the body on the spot toward the heading
    if (!throttle && speed < 1.5 && Math.abs(angleDiff(s.yaw, this.heading)) > 0.01) this.hint.faceYaw = this.heading;
    return out;
  }
}
