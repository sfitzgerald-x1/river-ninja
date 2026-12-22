// A HEART BATTLE IS ONE FIGHT ON ONE GROUND (the Mechanics Lead's rulings, 2026-12-22). `Level.battles` names a group whose members
// share one turn (turn.ts) and, with a `ground`, fight on it alone. NOTHING CROSSES THE EDGE OF AN UNWON BATTLE'S GROUND, in either
// direction, for its members and for everyone else alike: no sight, no hearing, no pursuit, no hit of the player's. (What was in the
// air or already warned of still lands.) Won, it is ordinary ground again. 10 s outside in one attempt: enemies/battle.ts.
// Everything here is about the PLAYER and one enemy; in a level without battles the first check returns.
import type { Actor, Battle, Level, SimContext } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';

/** The battle of this group, if the level has one. */
export function battleOf(level: Level, groupId: number | undefined): Battle | undefined {
  return level.battles && groupId !== undefined ? level.battles.find((b) => b.groupId === groupId) : undefined;
}
/** On this ground, seen from above (height ignored: a tower on it is on it), edges inside. */
export function onGround(ground: readonly Box3[], x: number, z: number): boolean {
  for (const b of ground) if (x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z) return true;
  return false;
}

const WON = new WeakMap<PhysicsWorld, Set<number>>();
/** (the runner's: enemies/battle.ts) */
export function setBattleWon(world: PhysicsWorld, groupId: number, won: boolean): void {
  let s = WON.get(world);
  if (!s) WON.set(world, (s = new Set()));
  if (won) s.add(groupId);
  else s.delete(groupId);
}
const ASLEEP = new WeakMap<PhysicsWorld, Set<number>>();
/** A BOSS'S FIGHT OUTRANKS IT (the runner's: enemies/battle.ts): asleep, its ground is ordinary ground, and nothing of the player's
 *  reaches a member nor does a member notice him. */
export function setBattleAsleep(world: PhysicsWorld, groupId: number, asleep: boolean): void {
  let s = ASLEEP.get(world);
  if (!s) ASLEEP.set(world, (s = new Set()));
  if (asleep) s.add(groupId);
  else s.delete(groupId);
}
const groupOf = (enemy: object): number | undefined => (enemy as { groupId?: number }).groupId;

/** Is x/z on the wrong side of an unwon battle's edge for this enemy: a member off his ground, anyone else on it? */
export function wrongSide(world: PhysicsWorld, enemy: object, x: number, z: number): boolean {
  const all = world.level.battles;
  if (!all) return false;
  const g = groupOf(enemy), won = WON.get(world), asleep = ASLEEP.get(world);
  for (const b of all) if (b.ground && !won?.has(b.groupId) && !asleep?.has(b.groupId) && onGround(b.ground, x, z) !== (b.groupId === g)) return true;
  return false;
}
/** Does such an edge lie between this enemy and the player, or does its battle sleep? The one question for SEEING, HEARING and springing on him. */
export function edgeBetween(ctx: SimContext, enemy: object, him: { id: number; pos: Vec3 } | null): boolean {
  return !!ctx.level.battles && !!him && him.id === ctx.player?.id && (!!ASLEEP.get(ctx.physics)?.has(groupOf(enemy)!) || wrongSide(ctx.physics, enemy, him.pos.x, him.pos.z));
}
/** A hit of the player's across it: where he stands as it LANDS counts, for a blade, a shuriken in the air and ground he left burning alike. */
export const hitCrossesEdge = (ctx: SimContext, target: Actor, attackerId: number): boolean =>
  !!ctx.level.battles && attackerId === ctx.player?.id && target.faction === 'enemy' && edgeBetween(ctx, target, ctx.player);
/** For Steering.closed: a step that would take this enemy over to the wrong side (one that is there may walk back). Undefined: no battles. */
export function closedGround(world: PhysicsWorld, enemy: object): ((from: Vec3, x: number, z: number) => boolean) | undefined {
  return world.level.battles && ((from, x, z) => wrongSide(world, enemy, x, z) && !wrongSide(world, enemy, from.x, from.z));
}
