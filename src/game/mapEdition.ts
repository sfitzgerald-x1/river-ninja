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
//   TOGETHER the entry, its recorded roster and the switch that puts it into the built map reach main in ONE merge. An entry alone
//            asks players about a map that is not there; a map alone leaves the dead of older saves lying in its new parts.
//            mapRoster.test.ts compares the newest roster with the map as built, both ways.
import type { Level } from '../core/contract';
import { box3, boxContains, type Box3 } from '../core/math';
import { earned, reachedToday, resumeAt, resumePointsOf, type RouteFacts } from './resume';
import type { RunSave } from './runSave';

export interface MapEdition {
  readonly edition: number;
  readonly news: string;
  readonly changed: {
    readonly groups?: readonly number[];
    /** Spawn ids, both ends included. */
    readonly ids?: readonly (readonly [number, number])[];
    /** 3D areas (height included) rebuilt by this edition: a save from an older edition whose exact `pose` lies inside one of these boxes clears `pose` so the player wakes at their shrine as it stands today. Absent = keep `pose` when the shrine id did not change. */
    readonly rebuilt?: readonly Box3[];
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
  {
    edition: 3,
    news: 'The autumn woods across the river have grown thick, and more ninjas wait at the thousand gates.',
    changed: { groups: [234, 236, 237, 238] },
  },
  {
    edition: 4,
    news: 'The forest before the fortress is now a snowy valley, and four guardians hold its gate.',
    // the four gatekeepers (270), and the old forest's squads that are gone; the palace only stands 12 m higher and keeps its dead
    // (a run saved at one of the palace's shrines goes on there, past their gate: see `carryOver`)
    changed: { groups: [260, 261, 262, 263, 270, 301, 302] },
  },
  {
    edition: 5,
    news: 'The sakura wood is a maze now, with three gatekeepers before its gate. A run saved at the Fort shrine goes on at its entrance.',
    // the lieutenant's camp, the camp on the loop, the berserker, the watchtower's camp, the white in the hidden clearing; and the heavy in the yard, a keeper now
    changed: { groups: [340, 341, 342, 343, 344], ids: [[112, 112]] },
  },
  {
    edition: 6,
    news: 'The glade beneath the great red maple beside the Empress’s castle is open, guarded by three keepers round a heart well.',
    // the den's three keepers (271) and the two trail scouts (272, 273)
    changed: { groups: [271, 272, 273] },
  },
  {
    edition: 7,
    news: "The palace's audience hall now stands before the Arrow Walk, with a new door from the drill yard.",
    // heavy 3020 moved 10.8 m to face the new door; red 3021 only turned in place
    changed: { ids: [[3020, 3020]] },
  },
  {
    edition: 8,
    news: 'A clearing with a camp fire and a great cherry lies open in the wood behind the Bandit King’s fort, where three guard a heart well.',
    // the campfire's three: the berserker and two whites
    changed: { groups: [345] },
  },
  {
    edition: 9,
    news: 'The summer wood is now a maze full of camps, and the village beyond it has a wall around it.',
    // the ford's ambush (201) and the bend's two (203), both gone; the village squad (202); the rice camp (205), the berserker (206),
    // the maze's camps and gatekeepers (210-212, 217), and the left path's four (213-216)
    changed: { groups: [201, 202, 203, 205, 206, 210, 211, 212, 213, 214, 215, 216, 217] },
  },
  {
    edition: 10,
    news: 'A snowy graveyard lies open off the bamboo valley, where five mourners and a three-life wraith guard a heart well.',
    // the Mourners' graveyard: knight 7712, white assassin 7713, ronin 7714, sorcerer 7715, and 3-life wraith 7716
    changed: { groups: [7701] },
  },
  {
    edition: 11,
    news: 'A tall stone watchtower now rises in the autumn river basin below the waterfall, guarded by a ninja camp, six lookout pairs, a ronin and a sorcerer around a heart well.',
    // the Watch (fourth wellspring): camp reds 2140-2143, 6 bay archers 2144-2149 & reds 2150-2155, top-deck ronin 2156 & sorcerer 2157 (group 245)
    changed: { groups: [245], ids: [[2140, 2157]] },
  },
  {
    edition: 12,
    news: "You can climb the houses by the walled village's entrance and exit now.",
    // summer walled village squads (202 village squad, 205 rice camp, 206 berserker) refreshed with the climbable roofs
    changed: { groups: [202, 205, 206] },
  },
  {
    edition: 13,
    news: 'The temple court is now the garden of the four seasons, guarded by four seasonal keepers and their waves.',
    // old court groups replaced by the four-seasons garden (530) and the reshaped forecourt reds (3033, 3034)
    changed: {
      groups: [505, 506, 507, 509, 510, 511, 512, 516, 517, 519, 522, 530],
      ids: [[3033, 3034]],
      rebuilt: [box3(-70, 58, 822, 124, 110, 922)],
    },
  },
  {
    edition: 14,
    news: "The small door by the brook in the palace's drill yard is walled up now.",
    // the brook door (gate 12) and the two reds behind it (3048, 3049) are gone, on the user's word
    // (no `rebuilt` area: a stored pose only counts right by its shrine, and none stands near that door)
    changed: { groups: [520] },
  },
  {
    edition: 15,
    news: 'A sorceress guards the open meadow before the autumn watchtower now, and must fall to open the well on top.',
    // the Watch's battle 245: she (2158) joins it; the camp's four reds (2140-2143) and the sorcerer on top (2157) are gone
    changed: { ids: [[2140, 2143], [2157, 2158]] },
  },
  {
    edition: 16,
    news: 'Two blue knights now guard the top of the autumn watchtower alongside the ronin.',
    changed: { ids: [[2159, 2160]] },
  },
  {
    edition: 17,
    news: 'White ninjas hunt in the snowy bamboo maze now.',
    // the hunters' forest: 38 new ones (2400-2437), asleep at their posts until the player comes close
    changed: { ids: [[2400, 2437]] },
  },
  {
    edition: 18,
    news: "The drill yard behind the palace's first gate is full: four leaders with eight men each, and all of them come at the first alarm.",
    // the yard's five of before (3004-3008) stand in new places among 31 new ones (3400-3430); the whites' group 502 is gone, all are 501
    changed: { groups: [501, 502] },
  },
  {
    edition: 19,
    news: 'The drill yard is calmer: 23 men in groups far apart, and its archers practise on targets.',
    // 13 of the yard's 36 are gone (3007, 3008, 3405-3415: four archers, the ronin, the eight whites); the 23 who stay stand in new places
    changed: { groups: [501] },
  },
  {
    edition: 20,
    news: 'The way from the fortress gate to the drill yard leads through five rooms now, and each must be won.',
    // the rooms' 28 (3500-3515, 3518-3529, groups 541-545); the outer court's guards before the sanmon are gone
    changed: { groups: [500, 518, 541, 542, 543, 544, 545] },
  },
  {
    edition: 21,
    news: 'One straight tunnel leads from the drill yard to the garden now.',
    // gone: the hall and the lane behind the yard with their seven (3009-3013, 3020, 3021) and gates 3, 5 and 13; the yard's gate 2 stands opposite its entrance.
    // Whoever was saved in there comes to at his shrine
    changed: { groups: [503, 504, 508, 521], rebuilt: [box3(-42, 70, 818, 36, 110, 833), box3(-42, 70, 833, -27, 110, 854)] },
  },
  {
    edition: 22,
    news: "Autumn in the temple's garden is more than twice as wide, and there is a breath between its waves.",
    // the Lady (3084) and her archers (3085-3087) went with the pagoda, one of them onto the platform by the lake; the old hall and lane are garden now
    changed: { ids: [[3084, 3087]], rebuilt: [box3(-58, 70, 818, 29, 110, 854)] },
  },  {
    edition: 23,
    news: 'A sorceress guards the stables before the fortress now.',
    // she took the sorcerer's place among the four who hold the main gate (gate 20). Whoever is past the gate stays past it
    changed: { ids: [[2251, 2251]] },
  },
  {
    edition: 24,
    news: 'A blue knight guards the shuriken in the hidden winter cave now.',
    // he is new (2438); whoever has the shuriken (find 704) keeps it
    changed: { ids: [[2438, 2438]] },
  },
  {
    edition: 25,
    news: "A wraith guards the mausoleum in the Hollow Ronin's graveyard now.",
    // it is new (4010), with its three lives, on the terrace before the door
    changed: { ids: [[4010, 4010]] },
  },
  {
    edition: 26,
    news: 'At the funeral in the snow, a wraith rises from the fresh grave now.',
    // it (7716) opens the mourners' battle from its new place; all of them stand again, for the scene begins with all of them
    changed: { groups: [7701] },
  },
];

/** The editions of the level a page loads: only the journey has any beyond the first. */
export const editionsOf = (level: string): readonly MapEdition[] => (level === 'journey' ? MAP_EDITIONS : MAP_EDITIONS.slice(0, 1));

export const currentEdition = (editions: readonly MapEdition[]): number => editions[editions.length - 1].edition;

/** The edition a save is written with: today's, but never lower than the one it came with. An older page left open may save a run
 *  that has been on a newer map since: it would be asked a second time, and all of that edition's enemies would stand again. */
export const editionToSave = (saved: Pick<RunSave, 'edition'> | null, editions: readonly MapEdition[]): number =>
  Math.max(saved?.edition ?? 0, currentEdition(editions));

/** The editions a saved run has not seen, oldest first (empty: nothing to ask). */
export function unseenEditions(save: Pick<RunSave, 'edition'> | null, editions: readonly MapEdition[]): MapEdition[] {
  if (!save) return [];
  const on = save.edition ?? editions[0].edition;
  return editions.filter((e) => e.edition > on);
}

/**
 * A run saved on an older edition, carried onto today's map ("Continue"): clock, score, deaths, powers and beaten bosses
 * as they were. In the parts that changed no enemy stays dead; a dead id that no enemy has today is forgotten too, so an
 * id used again later can never remove the wrong one. `counted` is kept whole: no kill counts twice.
 * The resume point is chosen as at every load (`resumeAt`): his shrine where it stands today, or what stands for a retired one;
 * where that has no safe place to stand or is past a boss he has not beaten, the latest he reached that has neither fault.
 * Nothing else puts a run back. A gate that came with a newer edition is no boss: whoever was past it on the old map stays past it,
 * and it stays shut behind him with its keepers alive (the captain, 2026-12-23, for gate 20 and its four; mapEditionValley.test.ts).
 */
export function carryOver(save: RunSave, unseen: readonly MapEdition[], level: Pick<Level, 'spawns' | 'checkpoints' | 'retiredShrines'>, route: RouteFacts): RunSave {
  if (!unseen.length) return save;
  const group = new Map(level.spawns.enemies.map((e) => [e.id, e.groupId]));
  const changed = (id: number): boolean =>
    unseen.some(({ changed: c }) => c.groups?.includes(group.get(id)!) || c.ids?.some(([a, b]) => id >= a && id <= b));
  const shrine = resumeAt(level, save, route);
  const points = resumePointsOf(level);
  const shrines = [...new Set([...reachedToday(level, save.shrines), ...points.filter((c) => c.bossExit !== undefined && earned(c, save.beaten)).map((c) => c.id), ...(shrine === null ? [] : [shrine])])].filter((id) => points.some((c) => c.id === id));
  return {
    ...save,
    edition: unseen[unseen.length - 1].edition,
    killed: save.killed.filter((id) => group.has(id) && !changed(id)),
    shrine,
    // a shrine he must reach again is announced again
    shrines: shrines.filter((id) => !route.pastBoss(id, save.beaten)),
    pose:
      shrine === save.shrine && save.pose && !unseen.some(({ changed: c }) => c.rebuilt?.some((b) => boxContains(b, save.pose!)))
        ? save.pose
        : null,
  };
}
