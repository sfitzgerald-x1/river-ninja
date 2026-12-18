// Discrete jump kinematics matching the mechanics integration convention (tuning.ts MOVE):
// semi-implicit Euler at FIXED_DT — vel += g·dt first, then pos += vel·dt. Owned by the mechanics lead.
import { FIXED_DT } from '../../core/contract';
import { MOVE } from './tuning';

/** Gravity (px/s²) for a body with vertical velocity `vy` (negative = rising). */
export function gravityFor(vy: number, jumpHeld: boolean): number {
  if (vy > 0) return MOVE.gravity * MOVE.fallGravityMul;
  return MOVE.gravity * (jumpHeld && Math.abs(vy) < MOVE.apexBand ? MOVE.apexGravityMul : 1);
}

/** One gravity step: returns the new vy (clamped to terminal velocity). Apply BEFORE moving by vy·dt. */
export function applyGravity(vy: number, dt: number, jumpHeld: boolean, scale = 1): number {
  return Math.min(MOVE.maxFallSpeed, vy + gravityFor(vy, jumpHeld) * scale * dt);
}

/** Apex height (px, positive up) and air time back to launch height for a jump launched at `speed` px/s. */
export function jumpArc(speed: number, jumpHeld = true, dt = FIXED_DT): { apex: number; airTime: number } {
  let vy = -speed;
  let y = 0;
  let apex = 0;
  let t = 0;
  for (let i = 0; i < 600; i++) {
    vy = applyGravity(vy, dt, jumpHeld);
    y += vy * dt;
    t += dt;
    if (-y > apex) apex = -y;
    if (y >= 0) break;
  }
  return { apex, airTime: t };
}
