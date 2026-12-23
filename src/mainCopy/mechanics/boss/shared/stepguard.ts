// One rule for a rejected GROUNDED step (the Shogun master and the heavy samurai): when the collision-resolved pose of
// a walking step (a step-up included) is unsafe, the WHOLE pose goes back together — x, y, z, the vertical velocity and
// the grounded state — and the box is judged at the RESOLVED height, not at the ground under the new x / z. Airborne
// falls are not rolled back by this (they keep their own handling).
import type { Vec3 } from '../../../core/math';
import type { SimContext } from '../../../core/contract';
import { bodyBox } from '../../../core/physics';

export interface StepSnap {
  pos: Vec3;
  velY: number;
  grounded: boolean;
}
export const snapStep = (pos: Vec3, vel: Vec3, grounded: boolean): StepSnap => ({ pos: { ...pos }, velY: vel.y, grounded });

/** Is a body of this size, standing at `pos` (its RESOLVED feet), in a kill volume or deep water? */
export function bodyInHazardAt(ctx: SimContext, pos: Vec3, radius: number, height: number): boolean {
  const box = bodyBox({ pos, radius, height });
  return ctx.physics.inZone(box, 'killVolume') || ctx.physics.inZone(box, 'deepWater');
}

/** Put the whole pose back (position, vertical velocity, grounded); horizontal velocity is zeroed. Returns the grounded
 *  state to assign (the caller owns its field). */
export function restoreStep(pos: Vec3, vel: Vec3, snap: StepSnap): boolean {
  pos.x = snap.pos.x;
  pos.y = snap.pos.y;
  pos.z = snap.pos.z;
  vel.x = 0;
  vel.z = 0;
  vel.y = snap.velY;
  return snap.grounded;
}
