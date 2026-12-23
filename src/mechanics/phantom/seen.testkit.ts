// CAN HE SEE THIS NINJA NOW? (test-only: the "no drawn marks" rows.) One copy of the sight test, for the forest runner
// (huntforest.bench.test.ts, P_SEE) and the combat coder's fighter (combat/fighter.ts): is a point of the ninja inside the
// game camera's frame, with a clear line from the camera? The CALLER says what clear means (`clear`): the level's solids and
// terrain; in the forest the canes as drawn, too. It says nothing of light, contrast, size on screen, or where he is
// looking inside the frame: an upper bound on what a player notices. Pure: no three, no render import.
import type { Vec3 } from '../../core/math';

/** The camera on this step: `forward` a unit vector; `yaw` its orbit yaw; `fov` its vertical field of view in DEGREES
 *  (the camera rig's own; the same shape as the combat coder's `EyeView`). */
export interface SightEye {
  pos: Vec3;
  forward: Vec3;
  yaw: number;
  fov: number;
  aspect: number;
}
export interface SightNow {
  enemy: { pos: Vec3; presence: number };
  eye: SightEye;
  clear(p: Vec3): boolean;
}
/** the points of a body he may see (m over its feet): the feet, the hip, the chest, the head */
export const BODY_POINTS = [0.1, 0.9, 1.3, 1.65] as const;
/** the middle of the arrival's puff (m over the arrival point) */
export const PUFF_UP = 1;

/** Is `q` inside the picture (in front of the camera, within its field of view)? */
export function inFrame(eye: SightEye, q: Vec3): boolean {
  const f = eye.forward, rx = -Math.cos(eye.yaw), rz = Math.sin(eye.yaw); // (its right; its up = right × forward)
  const ux = -rz * f.y, uy = rz * f.x - rx * f.z, uz = rx * f.y;
  const x = q.x - eye.pos.x, y = q.y - eye.pos.y, z = q.z - eye.pos.z;
  const depth = x * f.x + y * f.y + z * f.z, tanY = Math.tan((eye.fov * Math.PI) / 360);
  return depth > 0.1 && Math.abs(x * rx + z * rz) <= depth * tanY * eye.aspect && Math.abs(x * ux + y * uy + z * uz) <= depth * tanY;
}
/** Does he see any point of its BODY on this step (one still inside its portal, presence 0, has none)? */
export function sees(s: SightNow): boolean {
  if (!(s.enemy.presence > 0)) return false;
  const p = s.enemy.pos;
  return BODY_POINTS.some((up) => {
    const q = { x: p.x, y: p.y + up, z: p.z };
    return inFrame(s.eye, q) && s.clear(q);
  });
}
/** Does he see the PUFF at the arrival point (drawn while it winds up: the caller says when)? */
export function seesPuff(s: Pick<SightNow, 'eye' | 'clear'>, arrival: Vec3): boolean {
  const q = { x: arrival.x, y: arrival.y + PUFF_UP, z: arrival.z };
  return inFrame(s.eye, q) && s.clear(q);
}
