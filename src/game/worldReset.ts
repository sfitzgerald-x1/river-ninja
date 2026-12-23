// The user: "When you die, all enemies that were killed since the previous shrine should reset." A death takes the world back to
// how it stood at the last SAVE POINT: a shrine reached for the first time, or a mini-boss's exit (Checkpoint.bossExit); before
// the first, the start of the run. A reload builds the level from the same snapshot, so the two lead to the same world.
//   goes back   every enemy (the survivors too: at their posts, unhurt), barred gates opened since, ink caches used since
//   stays       what was dead, open or spent when the point was reached; beaten bosses and their courts; heart battles won and
//               their wells (battles.ts: saved in their own step); abilities, the clock, deaths, kills and hearts (a second kill of
//               the same enemy adds nothing: RunTracker.counted)
import type { EnemySpawn, GameEvents } from '../core/contract';
import { retireGroups, type RetiringActor } from './resume';
import { NO_BATTLES, persistableKilled, standing, type FortGroup, type HeldBattles, type RunSave } from './runSave';

/** What a save point keeps of the world. The save's own fields are written from it (RunSave.killed / opened / spent). */
export interface WorldPoint {
  /** Spawn ids dead at the point, ascending (`persistableKilled`: never the escort of an unbeaten boss, nor a member of a battle not won). */
  killed: readonly number[];
  /** Lifted barred gates, ascending. */
  opened: readonly number[];
  /** Spent pickups, ascending. */
  spent: readonly number[];
}

/** The world as it is now, for a save point just reached. Dead is who fell in this life or an earlier one (`known`: the kills, a
 *  gate's fallen keepers), or lies there with no HP left, however he died. Runtime actors (ids from 10000) are nobody's spawn. */
export function takeWorldPoint(
  actors: readonly { id: number; faction: string; hp(): number }[],
  known: Iterable<number>,
  groups: readonly FortGroup[],
  beaten: ReadonlySet<number>,
  opened: readonly number[],
  spent: Iterable<number>,
  battles: HeldBattles = NO_BATTLES,
): WorldPoint {
  const dead = new Set(known);
  for (const a of actors) if (a.faction === 'enemy' && a.id < 10_000 && !(a.hp() > 0)) dead.add(a.id);
  return { killed: persistableKilled(dead, groups, beaten, battles), opened: [...opened], spent: [...spent].sort((a, b) => a - b) };
}

/** The world as a save has it. An older one, written between two points, counts as its last point: nothing it had returns. One from
 *  before a battle was in the map may name its members as dead: they stand again, so the next save must not name them either. */
export const pointOf = (s: Pick<RunSave, 'killed' | 'spent' | 'opened'> | null, battles: HeldBattles = NO_BATTLES): WorldPoint => ({
  killed: s ? (battles.groups.size ? persistableKilled(s.killed, [], new Set(), battles) : s.killed) : [],
  opened: s?.opened ?? [],
  spent: s?.spent ?? [],
});

/**
 * The step in which he comes back. If a save point was reached in this very step (a boss fell as the death's beat ended), the
 * world he left finishes the step first: a gate whose lift is due now lifts, then the point is taken, then the world goes back to
 * it. So he finds what a reload of that point finds.
 */
export function comeBack(o: { due: boolean; gates(): void; point(): void; rewind(): void }): void {
  if (o.due) {
    o.gates();
    o.point();
  }
  o.rewind();
}

export interface ResetHost<A> {
  actors: A[];
  events: { emit<K extends keyof GameEvents>(type: K, payload: GameEvents[K]): void };
}
export interface ResetHooks {
  /** Forget what outlives the enemies: their squads, the hunt, the shots in the air. */
  forget(): void;
  /** Bar the gates that were shut at the point; the ids that shut (BarredGates.reset). */
  shut(opened: readonly number[]): number[];
  /** Put back the pickups spent since; their ids (Pickups.reset). */
  refill(spent: readonly number[]): number[];
  /** Spawn these exactly as at a load. */
  spawn(spawns: EnemySpawn[]): void;
  /** Everyone is in: a gate whose court is empty at the point opens, as at a load (BarredGates.restore). */
  settle(): void;
}

/**
 * Take the world back to `point`, in one call and so with no sim step in between: every enemy retires and leaves, whatever
 * outlives them is forgotten, gates and pickups go back, `worldReset`, then the point's enemies come in under their old ids.
 * The caller then puts the player at the point (validated against the bars that are down again). Returns the ids that came in.
 */
export function resetWorld<C, A extends RetiringActor<C>>(
  host: ResetHost<A>,
  point: WorldPoint,
  spawns: readonly EnemySpawn[],
  groups: readonly FortGroup[],
  beaten: ReadonlySet<number>,
  engaged: readonly { fortId: number; enemyId: number }[],
  ctx: C,
  hooks: ResetHooks,
  battles: HeldBattles = NO_BATTLES,
): number[] {
  const before = new Set(host.actors.filter((a) => a.faction === 'enemy').map((a) => a.id));
  // (no squad release per id: all squads are forgotten below)
  retireGroups(host.actors, before, new Set(), engaged, ctx, { release: () => undefined, emitDisengage: (e) => host.events.emit('bossDisengaged', e) });
  host.actors = host.actors.filter((a) => !before.has(a.id));
  hooks.forget();
  const shut = hooks.shut(point.opened);
  const refilled = hooks.refill(point.spent);
  host.events.emit('worldReset', { shut, refilled });
  const back = standing(spawns, groups, beaten, point.killed, battles).map((s) => ({ ...s, pos: { ...s.pos } }));
  hooks.spawn(back);
  hooks.settle();
  return back.map((s) => s.id);
}
