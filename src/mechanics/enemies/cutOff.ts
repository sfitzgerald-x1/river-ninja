// WHO CUTS HIM OFF WHERE (garden-battle.md, 0.3): actor id → the stair head, bridge or foot of a climb he takes and holds in the player's view. Written by the battle's runner alone
// (battle.ts), read by each class. A file of its own: ninja.ts cannot import battle.ts, which imports the archer and so, through ./index, ninja.ts again.
import type { Vec3 } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';

const CUT_OFF = new WeakMap<PhysicsWorld, Map<number, Vec3>>();
/** The point he is to hold now; null: none, he fights as ever. The same object for as long as he is to hold it. */
export function cutOffFor(world: PhysicsWorld, id: number): Vec3 | null {
  return CUT_OFF.get(world)?.get(id) ?? null;
}
export function setCutOff(world: PhysicsWorld, id: number, at: Vec3 | null): void {
  let s = CUT_OFF.get(world);
  if (!at) return void s?.delete(id);
  if (!s) CUT_OFF.set(world, (s = new Map()));
  s.set(id, at);
}
