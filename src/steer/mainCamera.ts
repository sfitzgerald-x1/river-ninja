// The MAIN GAME's camera, unchanged: core ThirdPersonCamera + the follow rule of src/game/main.ts (followYaw), copied
// verbatim in behaviour so the steer harness / POC / metrics run the exact camera the game ships (pointer captured).
// Only the clock differs: idle time is counted from the caller's dt (sim time in tests) instead of performance.now().
import { ThirdPersonCamera } from '../core/camera';
import { angleDiff, yawOf } from '../core/math';
import type { PhysicsWorld } from '../core/physics';
import type { ChaseSubject } from './chaseCamera';

export class MainFollowCamera extends ThirdPersonCamera {
  /** Seconds since the last mouse look. */
  lookIdle = Infinity;
  /** Pointer captured (main: input.locked() || touch.active): the follow waits for 0.7 s of mouse idle, weight 1.6. */
  captured = true;
  paused = false;

  override look(dx: number, dy: number): void {
    if (dx || dy) this.lookIdle = 0;
    super.look(dx, dy);
  }

  /** main.ts followYaw(), with `vel` = the player's velocity. */
  followYaw(vel: { x: number; z: number }): { yaw: number; weight: number } | null {
    if (this.paused) return null;
    const speed = Math.hypot(vel.x, vel.z);
    if (speed < 2) return null;
    const heading = yawOf({ x: vel.x, y: 0, z: vel.z });
    if (Math.abs(angleDiff(this.yaw, heading)) > 1.3) return null; // strafing / running at the camera
    if (this.captured && this.lookIdle < 0.7) return null; // the player is steering the camera right now
    const w = (this.captured ? 1.6 : 3.2) * Math.min(1, speed / 8);
    return { yaw: heading, weight: w };
  }

  update(s: ChaseSubject, dt: number, physics: PhysicsWorld | null): void {
    this.lookIdle += dt;
    this.follow(s.feet, dt, physics, { autoYaw: this.followYaw(s.vel) });
  }
}
