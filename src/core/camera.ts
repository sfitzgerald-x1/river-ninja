// Third-person orbit camera (pure math — no three.js). Owned by the captain.
// The game copies `position` / `target` / `fov` into a THREE.PerspectiveCamera each frame (core/three.ts `applyCamera`).
import type { Solid } from './contract';
import { clamp, damp, dampAngle, dirFromYawPitch, type Vec3 } from './math';
import type { PhysicsWorld } from './physics';

export interface CameraRig {
  /** Orbit yaw: the camera LOOKS along forwardFromYaw(yaw) (it sits behind the target). */
  yaw: number;
  /** Look pitch, radians (negative = looking down). */
  pitch: number;
  distance: number;
  fov: number;
  /** Unshaken eye position / look-at point: gameplay (Input aim, lock-on) reads these. */
  position: Vec3;
  target: Vec3;
  /** Optional render-only offset (camera shake), added in Stage.applyCamera — never fed back into aiming. */
  shake?: Vec3;
}

export interface FollowOptions {
  /** Height of the look-at point above the feet (m). */
  shoulderHeight?: number;
  /** Sideways over-the-shoulder offset (m, + = right). */
  shoulderOffset?: number;
  /** Positional smoothing rate. */
  k?: number;
  /** Auto-rotate yaw toward the target's velocity when the player hasn't moved the mouse recently. */
  autoYaw?: { yaw: number; weight: number } | null;
  /** Solids the camera looks past instead of pulling in on them. Only for a renderer that melts them (see `cameraPasses`);
   *  left out, everything stops it. Pass one function that lives as long as the camera: it runs in every frame. */
  passes?: (s: Solid) => boolean;
}

/** Widest tree trunk (m, across) the camera looks past. */
export const SLIM_TRUNK_M = 2;

/**
 * May the camera pass this solid where the renderer melts trees (`FollowOptions.passes`)? Slim tree trunks only: in a
 * dense wood one always stands between the lens and the player, and stopping at it jams the lens at his back. The renderer melts the trunks in that line
 * (src/render/world/foliageFade.ts). Everything else, a bole over 2 m across included, still stops the camera.
 */
export function cameraPasses(s: Solid): boolean {
  if (s.tag !== 'trunk' || s.material !== 'wood') return false;
  const { min, max } = s.box;
  return max.x - min.x <= SLIM_TRUNK_M && max.z - min.z <= SLIM_TRUNK_M;
}

export class ThirdPersonCamera implements CameraRig {
  yaw = 0;
  pitch = -0.25;
  distance = 6.5;
  fov = 60;
  position: Vec3 = { x: 0, y: 3, z: -6 };
  target: Vec3 = { x: 0, y: 1.4, z: 0 };
  minPitch = -1.2;
  maxPitch = 0.75;
  minDistance = 1.2;
  maxDistance = 12;
  /** Render-only offset (shake), meters — applied by Stage.applyCamera, not baked into position/target. */
  shake: Vec3 = { x: 0, y: 0, z: 0 };
  /** Mouse sensitivity (radians per CSS pixel). */
  sensitivity = 0.0026;
  private smoothedTarget: Vec3 | null = null;
  private currentDist = 6.5;

  /** Apply look deltas (mouse pixels or stick * dt * speed). */
  look(dx: number, dy: number): void {
    this.yaw -= dx * this.sensitivity;
    this.pitch = clamp(this.pitch - dy * this.sensitivity, this.minPitch, this.maxPitch);
  }

  zoom(delta: number): void {
    this.distance = clamp(this.distance * Math.exp(delta * 0.001), this.minDistance, this.maxDistance);
  }

  /** Follow a feet position; pulls in when terrain or a solid blocks the line to the target (`opts.passes` lets some through). */
  follow(feet: Vec3, dt: number, physics: PhysicsWorld | null, opts: FollowOptions = {}): void {
    const sh = opts.shoulderHeight ?? 1.5;
    const k = opts.k ?? 14;
    const want = { x: feet.x, y: feet.y + sh, z: feet.z };
    if (!this.smoothedTarget) this.smoothedTarget = { ...want };
    const st = this.smoothedTarget;
    st.x = damp(st.x, want.x, k, dt);
    st.y = damp(st.y, want.y, k * 0.6, dt);
    st.z = damp(st.z, want.z, k, dt);
    if (opts.autoYaw) this.yaw = dampAngle(this.yaw, opts.autoYaw.yaw, opts.autoYaw.weight, dt);
    const fwd = dirFromYawPitch(this.yaw, this.pitch);
    const off = opts.shoulderOffset ?? 0.45;
    // right vector for yaw: (-cos, 0, sin)
    const rx = -Math.cos(this.yaw) * off;
    const rz = Math.sin(this.yaw) * off;
    const target = { x: st.x + rx, y: st.y, z: st.z + rz };
    let dist = this.distance;
    if (physics) {
      const ideal = { x: target.x - fwd.x * dist, y: target.y - fwd.y * dist, z: target.z - fwd.z * dist };
      const hit = physics.raycast(target, ideal, opts.passes);
      if (hit) dist = Math.max(this.minDistance * 0.5, hit.t * dist - 0.3);
    }
    // pull in fast, ease out slow
    this.currentDist = dist < this.currentDist ? dist : damp(this.currentDist, dist, 4, dt);
    this.target = { x: target.x, y: target.y, z: target.z };
    this.position = {
      x: target.x - fwd.x * this.currentDist,
      y: target.y - fwd.y * this.currentDist,
      z: target.z - fwd.z * this.currentDist,
    };
  }

  /** Snap (no smoothing) — use on spawn / respawn. */
  snap(feet: Vec3, yaw: number): void {
    this.yaw = yaw;
    this.smoothedTarget = null;
    this.currentDist = this.distance;
    this.follow(feet, 1, null);
  }

  /** The rig's unobstructed eye position at its full `distance` (what `follow` raycasts toward from `target` before
   *  pulling in): `target − lookDir × distance`. Written into `out`. */
  idealEye(out: Vec3): Vec3 {
    const cp = Math.cos(this.pitch);
    const fx = Math.sin(this.yaw) * cp;
    const fy = Math.sin(this.pitch);
    const fz = Math.cos(this.yaw) * cp;
    out.x = this.target.x - fx * this.distance;
    out.y = this.target.y - fy * this.distance;
    out.z = this.target.z - fz * this.distance;
    return out;
  }

  /** Unit view direction. */
  forward(): Vec3 {
    const dx = this.target.x - this.position.x;
    const dy = this.target.y - this.position.y;
    const dz = this.target.z - this.position.z;
    const l = Math.hypot(dx, dy, dz) || 1;
    return { x: dx / l, y: dy / l, z: dz / l };
  }
}

/** Free-fly camera for viewer POCs (world art). */
export class FlyCamera implements CameraRig {
  yaw = 0;
  pitch = -0.2;
  distance = 0;
  fov = 60;
  position: Vec3 = { x: 0, y: 10, z: -20 };
  target: Vec3 = { x: 0, y: 10, z: -19 };
  sensitivity = 0.0026;
  speed = 18;
  look(dx: number, dy: number): void {
    this.yaw -= dx * this.sensitivity;
    this.pitch = clamp(this.pitch - dy * this.sensitivity, -1.5, 1.5);
  }
  /** move: x strafe right, y forward, up: vertical. */
  fly(move: { x: number; y: number }, up: number, dt: number, fast = false): void {
    const f = dirFromYawPitch(this.yaw, this.pitch);
    const rx = -Math.cos(this.yaw);
    const rz = Math.sin(this.yaw);
    const s = this.speed * (fast ? 4 : 1) * dt;
    this.position.x += (f.x * move.y + rx * move.x) * s;
    this.position.y += (f.y * move.y + up) * s;
    this.position.z += (f.z * move.y + rz * move.x) * s;
    this.target = { x: this.position.x + f.x, y: this.position.y + f.y, z: this.position.z + f.z };
  }
}
