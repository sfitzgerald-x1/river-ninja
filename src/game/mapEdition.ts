// The map's edition (user, on updates to a live map: "Ask them: start fresh or continue, with 'start fresh' highlighted").
// Owned by the captain.
//
// RAISE IT BY HAND, only when an update is big (a maze, a new valley, the palace): add one entry to the END of
// MAP_EDITIONS, with the next number. Small fixes never add one. A player whose run in progress was saved on an older
// edition is asked once, before play, whether to start fresh or continue (updateCard.ts).
//
// With a new entry:
//   news     the card's one line on what is new.
//   changed  the enemies that are new, moved or replaced: whole groups (EnemySpawn.groupId) and / or id ranges. For a run
//            that continues they all stand again, whatever its save says is dead. Its score stays, and killing one of them
//            again adds nothing. A beaten boss stays beaten, with his whole group.
//   roster   record this edition's enemies: `MAP_ROSTER=1 npx vitest run src/game/mapRoster.test.ts` writes
//            mapRosters/edition<N>.json. That test then fails if a later map gives an old id to another enemy.
import type { BossId, Level } from '../core/contract';
import { resumePointsOf, standsFor } from './resume';
import type { RunSave } from './runSave';

export interface MapEdition {
  readonly edition: number;
  readonly news: string;
  readonly changed: {
    readonly groups?: readonly number[];
    /** Spawn ids, both ends included. */
    readonly ids?: readonly (readonly [number, number])[];
  };
}

/** The journey's editions, oldest first. A save without an edition is from the first. */
export const MAP_EDITIONS: readonly MapEdition[] = [
  { edition: 1, news: '', changed: {} },
  {
    edition: 2,
    news: "The Shogun's fortress is now a whole palace, with locked courtyards to fight through.",
    // the palace's garrison, and the old forecourt's squad (264) it replaced
    changed: { groups: [264, 500, 501, 502, 503, 504, 505, 506, 507, 508, 509, 510, 511, 512, 513, 514, 516, 517, 518, 519, 520, 521, 522] },
  },
];

/** The editions of the level a page loads: only the journey has any beyond the first. */
export const editionsOf = (level: string): readonly MapEdition[] => (level === 'journey' ? MAP_EDITIONS : MAP_EDITIONS.slice(0, 1));

export const currentEdition = (editions: readonly MapEdition[]): number => editions[editions.length - 1].edition;

/** The editions a saved run has not seen, oldest first (empty: nothing to ask). */
export function unseenEditions(save: Pick<RunSave, 'edition'> | null, editions: readonly MapEdition[]): MapEdition[] {
  if (!save) return [];
  const on = save.edition ?? editions[0].edition;
  return editions.filter((e) => e.edition > on);
}

/** What the saved run needs to know of today's level. */
export interface RouteFacts {
  /** Can a player be put down at this shrine (a safe standing place at it or beside it)? */
  standable(shrineId: number): boolean;
  /** Is this shrine beyond the arena of a boss that is not in `beaten`? */
  pastBoss(shrineId: number, beaten: readonly { fortId: number; boss?: BossId }[]): boolean;
}

/**
 * A run saved on an older edition, carried onto today's map ("Continue"): clock, score, deaths, powers and beaten bosses
 * as they were. In the parts that changed no enemy stays dead; a dead id that no enemy has today is forgotten too, so an
 * id used again later can never remove the wrong one. `counted` is kept whole: no kill counts twice.
 * The resume point stays his shrine, where it stands today; if it is gone, has no safe place to stand or is past a boss
 * he has not beaten (a retired one: the one that stands for it, Level.retiredShrines), it is the latest of the shrines he reached that has none of these faults, or the run's start.
 */
export function carryOver(save: RunSave, unseen: readonly MapEdition[], level: Pick<Level, 'spawns' | 'checkpoints' | 'retiredShrines'>, route: RouteFacts): RunSave {
  if (!unseen.length) return save;
  const group = new Map(level.spawns.enemies.map((e) => [e.id, e.groupId]));
  const changed = (id: number): boolean =>
    unseen.some(({ changed: c }) => c.groups?.includes(group.get(id)!) || c.ids?.some(([a, b]) => id >= a && id <= b));
  const own = standsFor(level, save.shrine); // (his shrine may have been retired: the table says which one stands for it)
  const points = resumePointsOf(level);
  const shrines = [...new Set([...save.shrines, ...(own === null ? [] : [own])])].filter((id) => points.some((c) => c.id === id));
  const good = (id: number) => shrines.includes(id) && route.standable(id) && !route.pastBoss(id, save.beaten);
  const latestFirst = [...new Set([...(own === null ? [] : [own]), ...[...shrines].reverse()])];
  const shrine = save.shrine === null ? null : (latestFirst.find(good) ?? null);
  return {
    ...save,
    edition: unseen[unseen.length - 1].edition,
    killed: save.killed.filter((id) => group.has(id) && !changed(id)),
    shrine,
    // a shrine he must reach again is announced again
    shrines: shrines.filter((id) => !route.pastBoss(id, save.beaten)),
    pose: shrine === save.shrine ? save.pose : null,
  };
}
