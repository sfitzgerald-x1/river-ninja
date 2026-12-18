// STEERING EXPERIMENT: an auto-follow chase camera with NO mouse control (modelled on core/camera.ts, pure math).
// Mario 64 / Jak / Tsushima pad auto-follow with a racing-game feel:
//   - yaw is a critically-damped spring (+ partial feed-forward of the subject's turn rate) toward the body heading:
//     it lags a little through a turn and recentres behind the player once the turn ends; capped angular speed;
//   - pitch auto-tilts with the terrain ahead (look up hills, down slopes) and per mode (climb looks up the wall);
//   - focus point is spring-followed (tight in x/z, soft in y so jumps don't bob the view);
//   - distance and FOV open up with speed;
//   - collision: fat probe (5 rays) pulls in on walls/terrain (snap in, ease out), ignoring thin trunks/canes; side
//     whiskers swing the yaw away from a wall that would force a close pull-in;
//   - wall run: sits off the wall's open side; climb / hang: faces the wall, pitched up; lock-on: frames player + target;
//   - optional free-look offset (hold a key + mouse) that springs back on release.
// MODES (stage 1.5, user: "keep this movement and keep the mouse for looking"):
//   'chase'  — stage 1: no mouse camera; always auto-follows (hold-to-look offset springs back).
//   'hybrid' — the mouse orbits the camera directly (yaw + pitch, no smoothing, no spring-back while looking). When the
//              mouse has been idle CHASE.lookIdleRecentre s and the player is moving, the chase follow above eases the
//              camera back behind; `snapBehind()` (Z, and every S pivot) swings it behind quickly; lock-on keeps its
//              framing and the mouse nudges it (offset that eases back once the mouse is idle).
import type { CameraRig } from '../core/camera';
import type { Solid } from '../core/contract';
import { angleDiff, clamp, damp, dirFromYawPitch, forwardFromYaw, lerp, smoothstep, wrapAngle, yawOf, type Vec3 } from '../core/math';
import type { PhysicsWorld } from '../core/physics';
import type { MotorMode } from '../mechanics/shared/player';
import { MOVE } from '../mechanics/shared/tuning';

export const CHASE = {
  shoulderHeight: 1.45,
  distIdle: 5.4,
  distSprint: 6.6,
  distClimb: 6.8,
  fovIdle: 60,
  fovSprint: 67,
  pitchBase: -0.2,
  /** Yaw follow rate (1/s: the camera closes this fraction of the yaw error per second) at rest → at sprint speed. */
  yawWIdle: 2.0,
  yawWSprint: 3.6,
  /** Fraction of the subject's own turn rate fed forward (1 = no steady-state lag; lower = the camera trails the turn). */
  yawFeedForward: 0.5,
  /** Max camera yaw speed (rad/s), approached softly (tanh), and max yaw acceleration (rad/s²): no whip, no bang. */
  maxYawRate: 3.0,
  maxYawAcc: 9,
  yawAccK: 10,
  pitchW: 3.2,
  maxPitchRate: 1.6,
  /** Terrain auto-pitch: fraction of the ground slope ahead added to the pitch. */
  slopePitch: 0.55,
  focusWXZ: 11,
  focusWYGround: 7,
  focusWYAir: 2.6,
  /** Velocity feed-forward of the focus springs: x/z (a little trailing at speed reads as speed), y on ground / walls
   *  (climbs and wall run-ups tracked without lag), y in the air (jumps barely bob the view). */
  focusFFXZ: 0.8,
  focusFFYGround: 1,
  focusFFYAir: 0.35,
  /** Backstop only: the soft vertical follow never trails the body by more than this (m). */
  focusMaxLagY: 2.5,
  /** Collision probe radius (m) and wall clearance. */
  probeRadius: 0.32,
  wallPad: 0.25,
  /** Pull-in floor for the soft (glided) distance, and the absolute floor of the hard no-penetration clamp. */
  minDistSoft: 0.9,
  minDistHard: 0.3,
  hardPad: 0.12,
  /** Wall slide: fully on when |view · wall normal| ≤ slideCosMin, off from slideCosMax; eye kept slidePad off the face. */
  slideCosMin: 0.35,
  slideCosMax: 0.7,
  slidePad: 0.55,
  slideK: 10,
  /** Ease-out rate when an occluder clears; pull-in speed (m/s) — fast, but a glide, not a teleport. */
  distOutK: 3,
  pullInK: 18,
  pullInMinSpeed: 6,
  /** Occlusion → tilt: when the eye line is blocked, try looking down over the obstacle by up to this much (rad). */
  tiltMax: 0.6,
  /** Side whiskers: yaw bias (rad) toward the clearer side when the centre is blocked close in. */
  whiskerYaw: 0.5,
  whiskerBias: 0.45,
  lockFrame: 0.32,
  lockDeadZone: 0.3,
  lockDistPerM: 0.32,
  lockDistMax: 11,
  /** Free-look spring-back rate. */
  lookReturnK: 5,
  // --- hybrid (mouse-look) mode ---
  /** Radians per mouse pixel — the same as main's ThirdPersonCamera, so the look speed matches the base game. */
  mouseSensitivity: 0.0026,
  minPitch: -1.2,
  maxPitch: 0.75,
  /** Mouse idle this long (s) before the camera may recentre behind a moving player (main: 0.7 s). */
  lookIdleRecentre: 0.7,
  /** Recentring is gentler than the stage-1 chase follow (× yaw rate). */
  recentreMul: 0.8,
  /** Recentring pitch eases toward the auto pitch at this fraction of pitchW. */
  recentrePitchMul: 0.5,
  /** Snap behind (Z / S pivot): yaw rate (1/s), max speed (rad/s), max acceleration (rad/s²), min / max duration (s). */
  snapW: 9,
  snapMaxRate: 9,
  snapMaxAcc: 70,
  snapMinTime: 0.3,
  snapMaxTime: 1.2,
  /** Lock-on mouse nudge limits (rad). */
  lockNudgeYaw: 0.9,
  lockNudgePitch: 0.45,
};

export interface ChaseSubject {
  feet: Vec3;
  vel: Vec3;
  /** Body yaw. */
  yaw: number;
  mode: MotorMode;
  grounded: boolean;
  wallNormal: Vec3 | null;
  height: number;
  sprinting: boolean;
  /** Chest of the lock-on target, or null. */
  lockTarget: Vec3 | null;
}

/** Thin vertical colliders (tree trunks, bamboo canes, posts — small in BOTH x and z): the camera may look past them
 *  instead of popping in. A long fallen log or a beam is not thin. */
export function thinSolid(s: Solid | null): boolean {
  if (!s) return false;
  const sx = s.box.max.x - s.box.min.x;
  const sz = s.box.max.z - s.box.min.z;
  return s.shape === 'cylinder' || Math.max(sx, sz) < 1.0;
}

/** First blocking hit along a→b (skipping through thin solids) with its normal, or null. */
export function probeHit(physics: PhysicsWorld, a: Vec3, b: Vec3): { t: number; normal: Vec3; point: Vec3 } | null {
  const d = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  const len = Math.hypot(d.x, d.y, d.z) || 1;
  let t0 = 0;
  for (let k = 0; k < 5; k++) {
    const from = { x: a.x + d.x * t0, y: a.y + d.y * t0, z: a.z + d.z * t0 };
    const hit = physics.raycast(from, b);
    if (!hit) return null;
    const t = t0 + (1 - t0) * hit.t;
    if (!thinSolid(hit.solid)) return { t, normal: hit.normal, point: hit.point };
    t0 = Math.min(1, t + 1.2 / len);
    if (t0 >= 1) return null;
  }
  return null;
}

/** First blocking hit fraction (0..1) along a→b, skipping through thin solids. 1 = clear. */
export function probeRay(physics: PhysicsWorld, a: Vec3, b: Vec3, skipThin = true): number {
  const d = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  const len = Math.hypot(d.x, d.y, d.z) || 1;
  let t0 = 0;
  for (let k = 0; k < 5; k++) {
    const from = { x: a.x + d.x * t0, y: a.y + d.y * t0, z: a.z + d.z * t0 };
    const hit = physics.raycast(from, b);
    if (!hit) return 1;
    const t = t0 + (1 - t0) * hit.t;
    if (!skipThin || !thinSolid(hit.solid)) return t;
    t0 = Math.min(1, t + 1.2 / len); // step through the trunk
    if (t0 >= 1) return 1;
  }
  return 1;
}

export type ChaseMode = 'chase' | 'hybrid';
const ATTACHED_MODES: ReadonlySet<MotorMode> = new Set<MotorMode>(['climb', 'ledgeHang', 'wallSlide', 'mantle', 'wallRun']);

export class ChaseCamera implements CameraRig {
  /** 'chase' = stage 1 (no mouse camera); 'hybrid' = mouse-look + steering (stage 1.5). */
  mode: ChaseMode;
  yaw = 0;
  pitch = CHASE.pitchBase;
  distance = CHASE.distIdle;
  fov = CHASE.fovIdle;
  position: Vec3 = { x: 0, y: 3, z: -6 };
  target: Vec3 = { x: 0, y: 1.4, z: 0 };
  shake: Vec3 = { x: 0, y: 0, z: 0 };
  /** Free-look offsets (radians), driven by `look()` while the look key is held, spring back otherwise. */
  lookYaw = 0;
  lookPitch = 0;
  lookHeld = false;
  /** Chase-mode free-look sensitivity (rad/px, hold-to-look). Hybrid uses CHASE.mouseSensitivity via `sensitivity`. */
  freeLookSensitivity = 0.004;
  sensitivity = CHASE.mouseSensitivity;
  /** Seconds since the mouse last moved the camera (hybrid). */
  lookIdle = Infinity;
  /** True while the camera is steering itself (chase follow / recentre / snap / lock framing) this frame. */
  auto = true;
  private snapT = 0;
  private snapAge = 0;
  private locked = false;
  // spring state
  private yawVel = 0;
  private pitchVel = 0;
  private focus: Vec3 | null = null;
  private focusVel: Vec3 = { x: 0, y: 0, z: 0 };
  private curDist = CHASE.distIdle;
  private prevWantYaw: number | null = null;
  private wantYawRate = 0;
  /** Last desired yaw/pitch (debug overlay). */
  wantYaw = 0;
  wantPitch = CHASE.pitchBase;
  /** 0..1 how pulled-in the camera is this frame (debug). */
  pulled = 0;
  /** Extra downward pitch (≤ 0) found to see over an occluder; springs back once clear. */
  tilt = 0;
  private lateral = 0;
  private slideOff = { x: 0, z: 0 };
  /** Speed / mode distance, smoothed (separately from the occlusion pull-in). */
  private baseDist = CHASE.distIdle;

  constructor(mode: ChaseMode = 'chase') {
    this.mode = mode;
  }

  /**
   * Mouse deltas (pixels). Chase: only while the look key is held (offset, springs back). Hybrid: orbits the camera
   * directly and at once — any recentre / snap in progress stops; locked on, it nudges the framing instead.
   */
  look(dx: number, dy: number): void {
    if (!dx && !dy) return;
    if (this.mode === 'chase') {
      if (!this.lookHeld) return;
      this.lookYaw = clamp(this.lookYaw - dx * this.freeLookSensitivity, -2.6, 2.6);
      this.lookPitch = clamp(this.lookPitch - dy * this.freeLookSensitivity, -0.8, 0.7);
      return;
    }
    this.lookIdle = 0;
    this.snapT = 0;
    if (this.locked) {
      this.lookYaw = clamp(this.lookYaw - dx * this.sensitivity, -CHASE.lockNudgeYaw, CHASE.lockNudgeYaw);
      this.lookPitch = clamp(this.lookPitch - dy * this.sensitivity, -CHASE.lockNudgePitch, CHASE.lockNudgePitch);
      return;
    }
    this.yaw = wrapAngle(this.yaw - dx * this.sensitivity);
    this.pitch = clamp(this.pitch - dy * this.sensitivity, CHASE.minPitch, CHASE.maxPitch);
    this.yawVel = 0;
    this.pitchVel = 0;
  }

  /** Swing the camera behind the player quickly (hybrid: Z / S pivot). The mouse cancels it. */
  snapBehind(): void {
    if (this.mode !== 'hybrid') return;
    this.snapT = CHASE.snapMaxTime;
    this.snapAge = 0;
  }

  /** Snap behind the subject (spawn / teleport). */
  snap(s: ChaseSubject, physics: PhysicsWorld | null): void {
    this.yaw = s.yaw;
    this.yawVel = 0;
    this.pitch = CHASE.pitchBase;
    this.pitchVel = 0;
    this.focus = null;
    this.tilt = 0;
    this.focusVel = { x: 0, y: 0, z: 0 };
    this.curDist = CHASE.distIdle;
    this.baseDist = CHASE.distIdle;
    this.prevWantYaw = null;
    this.wantYawRate = 0;
    this.lookYaw = 0;
    this.lookPitch = 0;
    this.snapT = 0;
    this.update(s, 0, physics);
  }

  update(s: ChaseSubject, dt: number, physics: PhysicsWorld | null): void {
    // integrate the springs in ≤ 1/120 s substeps (frame-rate independent, stable)
    const n = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / n;
    this.lookIdle += dt;
    const locked = !!s.lockTarget;
    if (this.mode === 'hybrid' && this.locked && !locked) {
      // lock released: keep looking where the nudged framing was
      this.yaw = wrapAngle(this.yaw + this.lookYaw);
      this.pitch = clamp(this.pitch + this.lookPitch, CHASE.minPitch, CHASE.maxPitch);
      this.lookYaw = 0;
      this.lookPitch = 0;
    }
    this.locked = locked;
    const goal = this.goal(s, physics, dt);
    if (this.mode === 'chase') this.auto = true;
    else {
      const idle = this.lookIdle >= CHASE.lookIdleRecentre;
      const moving = Math.hypot(s.vel.x, s.vel.y, s.vel.z) > 1.5 || ATTACHED_MODES.has(s.mode);
      if (this.snapT > 0) {
        this.snapT -= dt;
        this.snapAge += dt;
        if (this.snapAge >= CHASE.snapMinTime && Math.abs(angleDiff(this.yaw, goal.yaw)) < 0.05) this.snapT = 0;
      }
      this.auto = locked || this.snapT > 0 || (idle && moving);
      if (!locked && this.snapT <= 0) {
        goal.yawW *= CHASE.recentreMul;
        goal.pitchW = CHASE.pitchW * CHASE.recentrePitchMul;
      }
    }
    for (let i = 0; i < n; i++) this.integrate(goal, h);
    if (dt === 0) {
      this.yaw = goal.yaw;
      this.pitch = goal.pitch;
      this.focus = { ...goal.focus };
    }
    this.place(goal, s, physics, dt);
  }

  private goal(s: ChaseSubject, physics: PhysicsWorld | null, dt: number) {
    const speed = Math.hypot(s.vel.x, s.vel.z);
    const sp01 = clamp(speed / MOVE.sprintSpeed, 0, 1);
    const sprint01 = smoothstep(MOVE.runSpeed, MOVE.sprintSpeed, speed);
    const chest = { x: s.feet.x, y: s.feet.y + Math.min(CHASE.shoulderHeight, s.height * 0.85), z: s.feet.z };
    let wantYaw = s.yaw;
    let yawW = lerp(CHASE.yawWIdle, CHASE.yawWSprint, sp01);
    let wantPitch = CHASE.pitchBase;
    let dist = lerp(CHASE.distIdle, CHASE.distSprint, sp01);
    let fov = lerp(CHASE.fovIdle, CHASE.fovSprint, sprint01);
    let focus = chest;
    let lateral = 0; // sideways focus offset (m, + = camera-right)
    let whiskers = false;
    const m = s.mode;
    if (s.lockTarget) {
      // frame both: look along player → target, focus between them, back off with separation
      const to = { x: s.lockTarget.x - chest.x, y: s.lockTarget.y - chest.y, z: s.lockTarget.z - chest.z };
      const sep = Math.hypot(to.x, to.z);
      // framing dead zone: only turn as far as needed to keep the target within ±lockDeadZone of the view line, so
      // circle-strafing close in doesn't whip the camera round (and a target right on top of you doesn't flip it)
      const toYaw = sep > 0.5 ? yawOf(to) : this.yaw;
      const dz = sep < 3 ? CHASE.lockDeadZone * 1.6 : CHASE.lockDeadZone;
      const e = angleDiff(this.yaw, toYaw);
      wantYaw = Math.abs(e) <= dz ? this.yaw : wrapAngle(toYaw - Math.sign(e) * dz);
      yawW = 4;
      focus = { x: chest.x + to.x * CHASE.lockFrame, y: chest.y + to.y * CHASE.lockFrame, z: chest.z + to.z * CHASE.lockFrame };
      dist = clamp(CHASE.distIdle + sep * CHASE.lockDistPerM, CHASE.distIdle, CHASE.lockDistMax);
      wantPitch = CHASE.pitchBase - 0.06 - clamp(Math.atan2(to.y, Math.max(sep, 1)) * -0.5, -0.3, 0.3);
      fov = CHASE.fovIdle + 2;
    } else if (m === 'climb' || m === 'ledgeHang' || m === 'wallSlide' || m === 'mantle') {
      const nrm = s.wallNormal;
      if (nrm) wantYaw = yawOf({ x: -nrm.x, y: 0, z: -nrm.z });
      yawW = 3;
      wantPitch = m === 'climb' ? 0.12 : m === 'wallSlide' ? -0.05 : -0.08;
      dist = CHASE.distClimb;
      focus = { ...chest, y: chest.y + (m === 'climb' ? 0.6 : 0.2) };
    } else if (m === 'wallRun') {
      // run direction, biased so the camera sits off the wall's open side
      const nrm = s.wallNormal;
      wantYaw = s.yaw;
      if (nrm) {
        const right = { x: -Math.cos(s.yaw), z: Math.sin(s.yaw) };
        const side = Math.sign(right.x * nrm.x + right.z * nrm.z); // +1: the open side is camera-right
        wantYaw = wrapAngle(s.yaw + side * 0.22); // swing out toward the open side (look back across the wall)
        lateral = -side * 0.4;
      }
      yawW = 4.5;
      wantPitch = -0.1;
    } else {
      whiskers = true;
      // moving: chase the body heading; standing: recentre behind the body more gently
      if (speed < 1) yawW = CHASE.yawWIdle * 0.8;
      if (!s.grounded) yawW *= 0.7;
      // terrain auto-pitch: average rise of the ground ahead along the heading
      if (physics) {
        const f = forwardFromYaw(s.yaw);
        const g0 = physics.groundHeight(s.feet.x, s.feet.z, s.feet.y + 1.5).y;
        let rise = 0;
        let wsum = 0;
        for (const d of [3, 6, 10]) {
          const gy = physics.groundHeight(s.feet.x + f.x * d, s.feet.z + f.z * d, s.feet.y + 3).y;
          rise += Math.atan2(clamp(gy - g0, -d, d), d);
          wsum += 1;
        }
        wantPitch += CHASE.slopePitch * (rise / wsum);
      }
      // falling: tilt down to see the landing
      if (!s.grounded && s.vel.y < -8) wantPitch -= clamp((-s.vel.y - 8) * 0.025, 0, 0.4);
    }
    // turn-rate feed-forward (smoothed, clamped so mode changes don't kick the camera)
    if (this.prevWantYaw !== null && dt > 0) {
      const r = clamp(angleDiff(this.prevWantYaw, wantYaw) / dt, -4, 4);
      this.wantYawRate = damp(this.wantYawRate, r, 12, dt);
    }
    this.prevWantYaw = wantYaw;
    // side whiskers: swing away from a wall that would force a close pull-in
    let yawBias = 0;
    if (whiskers && physics) {
      const probe = (yaw: number) => {
        const dir = dirFromYawPitch(yaw, this.pitch);
        return probeRay(physics, focus, { x: focus.x - dir.x * dist, y: focus.y - dir.y * dist, z: focus.z - dir.z * dist });
      };
      const c = probe(this.yaw);
      if (c < 0.6) {
        const l = probe(this.yaw + CHASE.whiskerYaw);
        const r = probe(this.yaw - CHASE.whiskerYaw);
        if (Math.abs(l - r) > 0.15) yawBias = (l > r ? 1 : -1) * CHASE.whiskerBias * (1 - c / 0.6);
      }
    }
    // occlusion → tilt: if the eye line is blocked, look down over the obstacle (ledges, cliff lips, low walls)
    if (physics && dt > 0) {
      const at = (p: number) => {
        const dir = dirFromYawPitch(this.yaw, p);
        return probeRay(physics, focus, { x: focus.x - dir.x * dist, y: focus.y - dir.y * dist, z: focus.z - dir.z * dist });
      };
      const base = clamp(wantPitch, -0.9, 0.45);
      let want = 0;
      if (at(base + this.tilt) < 0.75 || this.tilt < 0) {
        want = 0;
        if (at(base) < 0.75) {
          want = -CHASE.tiltMax;
          for (const k of [0.33, 0.66, 1]) {
            if (at(base - CHASE.tiltMax * k) >= 0.9) {
              want = -CHASE.tiltMax * k;
              break;
            }
          }
          if (at(base - CHASE.tiltMax) < 0.5) want = 0; // tilting doesn't help (a wall, not a lip): pull in instead
        }
      }
      this.tilt = damp(this.tilt, want, want < this.tilt ? 6 : 1.5, dt);
    }
    this.wantYaw = wrapAngle(wantYaw + yawBias);
    this.wantPitch = clamp(wantPitch, -0.9, 0.45);
    this.baseDist = dt === 0 ? dist : damp(this.baseDist, dist, 2.2, dt);
    dist = this.baseDist;
    this.distance = dist;
    const air = !(s.grounded || m !== 'air');
    const fvel = s.lockTarget ? { x: 0, y: 0, z: 0 } : { x: s.vel.x * CHASE.focusFFXZ, y: s.vel.y * (air ? CHASE.focusFFYAir : CHASE.focusFFYGround), z: s.vel.z * CHASE.focusFFXZ };
    return { yaw: this.wantYaw, yawW, pitchW: CHASE.pitchW, pitch: this.wantPitch, focus, chest, fvel, lateral, dist, fov, grounded: !air, speed };
  }

  private integrate(g: ReturnType<ChaseCamera['goal']>, h: number): void {
    // yaw: critically damped spring with partial feed-forward of the target's turn rate
    // yaw: wanted angular velocity = feed-forward of the subject's turn + first-order approach, softly saturated;
    // the actual velocity chases it with bounded acceleration (smooth onset and stop: low angular jerk)
    // not auto (hybrid, the player owns the camera): the velocity eases to 0 — never a jump, never a drift
    const err = angleDiff(this.yaw, g.yaw);
    const snap = this.snapT > 0;
    const vm = snap ? CHASE.snapMaxRate : CHASE.maxYawRate;
    const am = snap ? CHASE.snapMaxAcc : CHASE.maxYawAcc;
    const w = snap ? CHASE.snapW : g.yawW;
    const vStar = this.auto ? vm * Math.tanh((this.wantYawRate * CHASE.yawFeedForward + w * err) / vm) : 0;
    const acc = clamp((vStar - this.yawVel) * (snap ? 25 : CHASE.yawAccK), -am, am);
    this.yawVel += acc * h;
    this.yaw = wrapAngle(this.yaw + this.yawVel * h);
    const pw = snap ? CHASE.pitchW : g.pitchW;
    const pitchGoal = this.auto ? g.pitch + this.tilt : this.pitch;
    this.pitchVel += (pw * pw * (pitchGoal - this.pitch) - 2 * pw * this.pitchVel) * h;
    this.pitchVel = clamp(this.pitchVel, -CHASE.maxPitchRate, CHASE.maxPitchRate);
    this.pitch += this.pitchVel * h;
    // focus: springs (tight x/z, soft y in the air)
    if (!this.focus) this.focus = { ...g.focus };
    const f = this.focus;
    const v = this.focusVel;
    const wxz = CHASE.focusWXZ;
    const wy = g.grounded ? CHASE.focusWYGround : CHASE.focusWYAir;
    v.x += (wxz * wxz * (g.focus.x - f.x) + 2 * wxz * (g.fvel.x - v.x)) * h;
    v.z += (wxz * wxz * (g.focus.z - f.z) + 2 * wxz * (g.fvel.z - v.z)) * h;
    v.y += (wy * wy * (g.focus.y - f.y) + 2 * wy * (g.fvel.y - v.y)) * h;
    f.x += v.x * h;
    f.y += v.y * h;
    f.z += v.z * h;
    if (Math.abs(f.y - g.focus.y) > CHASE.focusMaxLagY) f.y = g.focus.y + Math.sign(f.y - g.focus.y) * CHASE.focusMaxLagY;
    // free look (chase) / lock nudge (hybrid) springs back once released / idle
    if (this.mode === 'chase' ? !this.lookHeld : this.lookIdle >= CHASE.lookIdleRecentre) {
      this.lookYaw = damp(this.lookYaw, 0, CHASE.lookReturnK, h);
      this.lookPitch = damp(this.lookPitch, 0, CHASE.lookReturnK, h);
    }
    this.fov = damp(this.fov, g.fov, 4, h);
  }

  private place(g: ReturnType<ChaseCamera['goal']>, _s: ChaseSubject, physics: PhysicsWorld | null, dt: number): void {
    const f = this.focus!;
    const yaw = this.yaw + this.lookYaw;
    const pitch = clamp(this.pitch + this.lookPitch, CHASE.minPitch, CHASE.maxPitch);
    let dir = dirFromYawPitch(yaw, pitch);
    const rx = -Math.cos(yaw);
    const rz = Math.sin(yaw);
    this.lateral = dt === 0 ? g.lateral : damp(this.lateral, g.lateral, 4, dt);
    const tgt = { x: f.x + rx * this.lateral, y: f.y, z: f.z + rz * this.lateral };
    let dist = g.dist;
    let want = dist;
    let hard = Infinity;
    if (physics) {
      // WALL SLIDE: looking (nearly) along a wall the player is beside, the straight-back eye would sit in the wall.
      // Push the eye out to the wall's open side instead of pulling it into the player's head; blended in by how grazing
      // the angle is, so it is continuous as the view turns.
      const ideal0 = { x: tgt.x - dir.x * dist, y: tgt.y - dir.y * dist, z: tgt.z - dir.z * dist };
      const hit = probeHit(physics, tgt, ideal0);
      const slideWant = { x: 0, z: 0 };
      if (hit && Math.abs(hit.normal.y) < 0.3) {
        const n = hit.normal;
        const graze = Math.abs(dir.x * n.x + dir.y * n.y + dir.z * n.z);
        const k = smoothstep(CHASE.slideCosMax, CHASE.slideCosMin, graze);
        const depth = (ideal0.x - hit.point.x) * n.x + (ideal0.y - hit.point.y) * n.y + (ideal0.z - hit.point.z) * n.z;
        const push = Math.max(0, CHASE.slidePad - depth) * k;
        slideWant.x = n.x * push;
        slideWant.z = n.z * push;
      }
      // the offset itself is smoothed (the hard clamp below still keeps the eye out of the wall meanwhile)
      const so = this.slideOff;
      so.x = dt === 0 ? slideWant.x : damp(so.x, slideWant.x, CHASE.slideK, dt);
      so.z = dt === 0 ? slideWant.z : damp(so.z, slideWant.z, CHASE.slideK, dt);
      if (Math.abs(so.x) + Math.abs(so.z) > 1e-4) {
        const e = { x: ideal0.x + so.x, y: ideal0.y, z: ideal0.z + so.z };
        const d = { x: tgt.x - e.x, y: tgt.y - e.y, z: tgt.z - e.z };
        dist = Math.hypot(d.x, d.y, d.z) || dist;
        dir = { x: d.x / dist, y: d.y / dist, z: d.z / dist };
      }
      // fat probe: centre + 4 offsets (right/left/up/down) — the closest real occluder wins
      const ux = { x: rx * CHASE.probeRadius, y: 0, z: rz * CHASE.probeRadius };
      const offs = [{ x: 0, y: 0, z: 0 }, ux, { x: -ux.x, y: 0, z: -ux.z }, { x: 0, y: CHASE.probeRadius, z: 0 }, { x: 0, y: -CHASE.probeRadius * 0.5, z: 0 }];
      let t = 1;
      for (const o of offs) {
        const a = { x: tgt.x + o.x * 0.3, y: tgt.y + o.y * 0.3, z: tgt.z + o.z * 0.3 };
        const b = { x: tgt.x - dir.x * dist + o.x, y: tgt.y - dir.y * dist + o.y, z: tgt.z - dir.z * dist + o.z };
        t = Math.min(t, probeRay(physics, a, b));
      }
      // and from the body itself (the focus trails it in the air): the player must never be behind a wall
      const ideal = { x: tgt.x - dir.x * dist, y: tgt.y - dir.y * dist, z: tgt.z - dir.z * dist };
      const tc = Math.min(probeRay(physics, tgt, ideal), probeRay(physics, g.chest, ideal));
      t = Math.min(t, tc);
      if (t < 1) want = Math.max(CHASE.minDistSoft, t * dist - CHASE.wallPad);
      // HARD limit (centre lines only): however fast the view swings, the eye never enters a wall
      if (tc < 1) hard = Math.max(CHASE.minDistHard, tc * dist - CHASE.hardPad);
    }
    // pull in fast (a short glide), ease back out — but never past the hard limit
    if (dt === 0) this.curDist = want;
    else if (want < this.curDist) this.curDist = Math.max(want, this.curDist - Math.max(CHASE.pullInMinSpeed, (this.curDist - want) * CHASE.pullInK) * dt);
    else this.curDist = damp(this.curDist, want, CHASE.distOutK, dt);
    this.curDist = Math.min(this.curDist, hard);
    const cd = Math.min(this.curDist, dist);
    this.pulled = 1 - cd / g.dist;
    this.target = tgt;
    const p = { x: tgt.x - dir.x * cd, y: tgt.y - dir.y * cd, z: tgt.z - dir.z * cd };
    if (physics) {
      const gy = physics.terrain.height(p.x, p.z);
      if (p.y < gy + 0.45) p.y = gy + 0.45; // never under the terrain
    }
    this.position = p;
  }


  forward(): Vec3 {
    const dx = this.target.x - this.position.x;
    const dy = this.target.y - this.position.y;
    const dz = this.target.z - this.position.z;
    const l = Math.hypot(dx, dy, dz) || 1;
    return { x: dx / l, y: dy / l, z: dz / l };
  }
}
