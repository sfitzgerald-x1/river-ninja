// Discrete jump kinematics matching the mechanics integration convention (tuning.ts MOVE):
// semi-implicit Euler at FIXED_DT — vel.y changes by gravity·dt first, then the body moves by vel·dt. +Y is UP.
// Owned by the mechanics lead.
import { FIXED_DT } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { MOVE } from './tuning';

/** Downward acceleration (m/s², positive number) for a body with vertical velocity `vy` (positive = rising). */
export function gravityFor(vy: number, jumpHeld: boolean): number {
  if (vy < 0) return MOVE.gravity * MOVE.fallGravityMul;
  return MOVE.gravity * (jumpHeld && Math.abs(vy) < MOVE.apexBand ? MOVE.apexGravityMul : 1);
}

/** One gravity step: returns the new vy (clamped to terminal velocity). Apply BEFORE moving by vy·dt. */
export function applyGravity(vy: number, dt: number, jumpHeld = false, scale = 1): number {
  return Math.max(-MOVE.maxFallSpeed, vy - gravityFor(vy, jumpHeld) * scale * dt);
}

/** Apex height (m) and air time back to launch height for a jump launched at `speed` m/s. */
export function jumpArc(speed: number, jumpHeld = true, dt = FIXED_DT): { apex: number; airTime: number } {
  let vy = speed;
  let y = 0;
  let apex = 0;
  let t = 0;
  for (let i = 0; i < 600; i++) {
    vy = applyGravity(vy, dt, jumpHeld);
    y += vy * dt;
    t += dt;
    if (y > apex) apex = y;
    if (y <= 0) break;
  }
  return { apex, airTime: t };
}

/**
 * SPAWN SAFETY: lift a feet position onto the walkable surface when it sits at or slightly inside it.
 * A body that starts below the terrain can fall through the world, and level data often says y = 0 on gently rolling
 * ground. Every actor calls this once on its first update, after respawns and after any teleport: if the highest
 * surface under the footprint (terrain at the centre and the four corners at `radius`, or a box top within `reach` m
 * above the feet) is above the feet, the feet move onto it (+1 cm). Feet in the air are left alone.
 * Mutates and returns `pos`.
 */
export function placeOnGround(physics: PhysicsWorld, pos: Vec3, radius = 0.9, reach = 1.5): Vec3 {
  let top = physics.groundHeight(pos.x, pos.z, pos.y + reach).y;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) top = Math.max(top, physics.terrainHeight(pos.x + sx * radius, pos.z + sz * radius));
  if (top > pos.y - 0.01) pos.y = top + 0.01;
  return pos;
}
