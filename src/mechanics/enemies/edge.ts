// THE EDGE OF AN UNWON BATTLE'S GROUND, for a body of any class (shared/battle.ts closedGround says where it runs). Called once per step,
// after whatever moved the body (a walk, a knockback, a launch, a shove). A leaf: it imports nothing of any class.
import type { SimContext } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { bodyBox } from '../../core/physics';

/** The body stops at the edge as at a wall, a member inside, anyone else outside, and slides along it where it can. `from`: where it was
 *  before the step (a copy). One that is on the wrong side all the same is not moved: it walks back by itself. True if it was stopped
 *  (what a lunge under way does then is the caller's). `closed` undefined: no battles, false at once. */
export function keepOnSide(
  ctx: SimContext,
  closed: ((from: Vec3, x: number, z: number) => boolean) | undefined,
  from: Vec3,
  body: { pos: Vec3; vel: Vec3 },
  radius: number,
  height: number,
): boolean {
  const shut = closed;
  if (!shut?.(from, body.pos.x, body.pos.z)) return false;
  const { pos, vel } = body;
  const free = (q: Vec3) => !shut(from, q.x, q.z) && ctx.physics.isFree(bodyBox({ pos: { x: q.x, y: q.y + 0.02, z: q.z }, radius, height }));
  const at = [{ ...pos, z: from.z }, { ...pos, x: from.x }, { ...from, y: pos.y }, from].find(free);
  if (!at) return false;
  if (at.x !== pos.x) vel.x = 0;
  if (at.z !== pos.z) vel.z = 0;
  pos.x = at.x;
  pos.y = at.y;
  pos.z = at.z;
  return true;
}
