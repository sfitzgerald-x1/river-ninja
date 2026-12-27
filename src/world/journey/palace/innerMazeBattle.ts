// THE FORTRESS's INDOOR MAZE, STAGE 2: THE FIRST TWO ROOMS' FIGHTS (`innerMaze.ts` builds the rooms). Six reds in the guardroom, their backs to the
// door he comes in by or busy across the table; six white assassins in three pairs in the dark storerooms. Each room is one battle on its own floor
// (`Battle.room`), and its way out is barred until the last of its six has fallen. Stretched, unlifted coordinates, as everything of the palace:
// the valley's lift raises what stands in the level by then.
import type { BarredGate, Battle, EnemySpawn, Level, NinjaClass } from '../../../core/contract';
import { box3, type Box3 } from '../../../core/math';
import { STRETCH_OF } from '../../stretchRecord';
import { INNER_MAZE, INNER_MAZE_ON, type MazeDoor } from './innerMaze';
import { gateStands, PALACE_BY } from './kit';

/** the five rooms' groups; the last three rooms get their people later */
export const MAZE_GROUPS = { guard: 541, stores: 542, beams: 543, armoury: 544, knights: 545 } as const;

const FLOOR = INNER_MAZE.floor, D = INNER_MAZE.doors;
const N = 0, E = Math.PI / 2, S = Math.PI, W = -Math.PI / 2;

const post = (id: number, groupId: number, cls: NinjaClass, x: number, y: number, z: number, yaw: number): EnemySpawn => ({
  id, leg: 4, kind: 'ninja', class: cls, groupId, pos: { x, y, z }, yaw, ...(cls === 'phantom' ? { snowAssassin: true } : {}),
});

/** All five rooms' exact posts from the Mechanics Lead on shell `5a6c0a22e9c9` (unlifted coords, floor y 66; every post >= 5 m from its entry door). */
export const MAZE_POSTS: readonly EnemySpawn[] = [
  // ROOM 1 — THE GUARDROOM (group 541, 6 red ninjas: 2 at table's west end backs to door, 2 across table, 1 far east wall, 1 alcove sentry at slit)
  post(3500, MAZE_GROUPS.guard, 'blade', 45.2, FLOOR, 758.2, E),
  post(3501, MAZE_GROUPS.guard, 'blade', 45.2, FLOOR, 759.8, E),
  post(3502, MAZE_GROUPS.guard, 'blade', 48.0, FLOOR, 756.7, N),
  post(3503, MAZE_GROUPS.guard, 'blade', 51.0, FLOOR, 761.3, S),
  post(3504, MAZE_GROUPS.guard, 'blade', 51.0, FLOOR, 756.7, N),
  post(3505, MAZE_GROUPS.guard, 'blade', 48.0, FLOOR, 761.3, S),
  // ROOM 2 — THE DARK STOREROOMS (group 542, 6 white phantoms in 3 facing pairs across the L)
  post(3506, MAZE_GROUPS.stores, 'phantom', 38.5, FLOOR, 777.0, E),
  post(3507, MAZE_GROUPS.stores, 'phantom', 43.5, FLOOR, 777.0, W),
  post(3508, MAZE_GROUPS.stores, 'phantom', 49.0, FLOOR, 782.0, E),
  post(3509, MAZE_GROUPS.stores, 'phantom', 51.5, FLOOR, 782.0, W),
  post(3510, MAZE_GROUPS.stores, 'phantom', 56.0, FLOOR, 783.5, E),
  post(3511, MAZE_GROUPS.stores, 'phantom', 58.5, FLOOR, 780.5, W),
  // ROOM 3 — THE FOUR-TOWER HALL (group 543: 4 archers 3512..3515 on the 4 corner towers facing hall centre + 4 reds 3518..3520, 3529 on floor; 3516 & 3517 unused)
  post(3512, MAZE_GROUPS.beams, 'archer', -0.5, INNER_MAZE.towers.top, 754.5, Math.atan2(10.5, 9)),
  post(3513, MAZE_GROUPS.beams, 'archer', 20.5, INNER_MAZE.towers.top, 754.5, Math.atan2(-10.5, 9)),
  post(3514, MAZE_GROUPS.beams, 'archer', -0.5, INNER_MAZE.towers.top, 772.5, Math.atan2(10.5, -9)),
  post(3515, MAZE_GROUPS.beams, 'archer', 20.5, INNER_MAZE.towers.top, 769.0, Math.atan2(-10.5, -5.5)),
  post(3518, MAZE_GROUPS.beams, 'blade', 9.0, FLOOR, 762.2, E),
  post(3519, MAZE_GROUPS.beams, 'blade', 3.0, FLOOR, 770.0, E),
  post(3520, MAZE_GROUPS.beams, 'blade', 12.0, FLOOR, 755.5, N),
  post(3529, MAZE_GROUPS.beams, 'blade', 16.0, FLOOR, 763.0, N),
  // ROOM 4 — THE ARMOURY (group 544: 1 berserker + 5 bandits)
  post(3521, MAZE_GROUPS.armoury, 'berserker', -24.0, FLOOR, 762.0, W),
  post(3522, MAZE_GROUPS.armoury, 'bandit', -15.0, FLOOR, 755.2, S),
  post(3523, MAZE_GROUPS.armoury, 'bandit', -23.0, FLOOR, 755.2, S),
  post(3524, MAZE_GROUPS.armoury, 'bandit', -17.5, FLOOR, 765.0, N),
  post(3525, MAZE_GROUPS.armoury, 'bandit', -17.5, FLOOR, 768.0, S),
  post(3526, MAZE_GROUPS.armoury, 'bandit', -26.5, FLOOR, 766.5, W),
  // ROOM 5 — THE KNIGHTS' HALL (group 545: 2 blue knights)
  post(3527, MAZE_GROUPS.knights, 'heavy', -15.0, FLOOR, 778.0, E),
  post(3528, MAZE_GROUPS.knights, 'heavy', -7.0, FLOOR, 783.5, E),
];

/** One battle per room (`room: true`), covering each room's exact floor (and alcove / exit hall per Lead). */
export function mazeBattles(): Battle[] {
  const twoBlades = { far: [] as number[], sep: 0.5, blades: 2 as const };
  return [
    { groupId: MAZE_GROUPS.guard, room: true, gap: 0.5, lanes: { ...twoBlades }, ground: [box3(36, 65, 753, 61, 74, 770), box3(54, 65, 770, 61, 74, 777)] },
    { groupId: MAZE_GROUPS.stores, room: true, gap: 0.5, lanes: { ...twoBlades }, ground: [box3(36, 65, 771, 53, 73, 786), box3(53, 65, 778, 61, 73, 786)] },
    { groupId: MAZE_GROUPS.beams, room: true, gap: 0.5, lanes: { far: [3512, 3513, 3514, 3515] }, ground: [box3(-2, 65, 753, 22, 79, 774)] },
    { groupId: MAZE_GROUPS.armoury, room: true, gap: 0.5, lanes: { ...twoBlades }, ground: [box3(-28, 65, 753, -9, 74, 770)] },
    { groupId: MAZE_GROUPS.knights, room: true, gap: 0.5, ground: [box3(-28, 65, 771, -3, 75, 786), box3(-3, 65, 782, 34, 75, 787.8), box3(D.exit.x0, 65, D.exit.z1, D.exit.x1, 75, INNER_MAZE.fightTo)] },
  ];
}

/** A bar in a doorway: from jamb to jamb, from 0.2 m under the floor to the lintel, 0.5 m thick in the middle of the wall's metre. */
function barIn(d: MazeDoor): Box3 {
  const inX = d.way[1] === 'x' ? 0.25 : 0, inZ = d.way[1] === 'z' ? 0.25 : 0;
  return box3(d.x0 + inX, FLOOR - 0.2, d.z0 + inZ, d.x1 - inX, d.head, d.z1 - inZ);
}

/** The four new rooms' barred exits (brand-new IDs 31..34); Room 5's exit is Sanmon Gate 1 (retargeted to group 545 in `placeInnerMazeBattles`). */
export function mazeGates(): BarredGate[] {
  const low = FLOOR - 0.5;
  return [
    { id: 31, bar: [barIn(D.d1)], court: box3(36, low, 753, 61, 74, 777), groups: [MAZE_GROUPS.guard], courtName: 'the guardroom', look: 'doors' },
    { id: 32, bar: [barIn(D.d2)], court: box3(36, low, 771, 61, 73, 786), groups: [MAZE_GROUPS.stores], courtName: 'the dark storerooms', look: 'doors' },
    { id: 33, bar: [barIn(D.d3)], court: box3(-2, low, 753, 22, 79, 774), groups: [MAZE_GROUPS.beams], courtName: 'the tall beam hall', look: 'doors' },
    { id: 34, bar: [barIn(D.d4)], court: box3(-28, low, 753, -9, 74, 770), groups: [MAZE_GROUPS.armoury], courtName: 'the armoury', look: 'doors' },
  ];
}

/** The doors BEHIND him, 35..39 in the rooms' order: open until the alarm goes off in the room he is in, open again when it is won or he is out of it. */
export function mazeEntryGates(gates: readonly BarredGate[]): BarredGate[] {
  return MAZE_ENTRY_BARS.map(({ groupId, bar, inside }, i) => {
    const out = gates.find((g) => g.groups.length === 1 && g.groups[0] === groupId)!;
    return { id: 35 + i, bar: [structuredClone(bar)], court: structuredClone(out.court), groups: [groupId], look: 'doors' as const, shutsBehind: structuredClone(inside), shutsAtAlarm: true as const };
  });
}

/** THE DOOR BEHIND HIM (all 5 rooms): while `HeartBattles.roomAlarm(groupId)` is true AND he stands inside `inside` (1.5 m clear of frame), the entry doorway bars. */
export const MAZE_ENTRY_BARS: readonly { groupId: number; bar: Box3; inside: Box3 }[] = [
  { groupId: MAZE_GROUPS.guard, bar: barIn(D.guard), inside: box3(37.5, 65, 753, 61, 74, 777) },
  { groupId: MAZE_GROUPS.stores, bar: barIn(D.d1), inside: box3(36, 65, 772.5, 61, 73, 786) },
  { groupId: MAZE_GROUPS.beams, bar: barIn(D.arch), inside: box3(-2, 65, 753, 22, 79, 772.5) },
  { groupId: MAZE_GROUPS.armoury, bar: barIn(D.shrineOut), inside: box3(-28, 65, 753, -10.5, 74, 770) },
  { groupId: MAZE_GROUPS.knights, bar: barIn(D.d4), inside: box3(-28, 65, 772.5, 34, 75, 787.8) },
];

/** The rooms' people, battles and barred doors into the level, once. */
export function placeInnerMazeBattles(level: Level): void {
  if (!INNER_MAZE_ON.on || level.spawns.enemies.some((e) => e.groupId === MAZE_GROUPS.guard)) return;
  const gates = mazeGates().filter((g) => !gateStands(level, `way out of ${g.courtName}`, g.id, g.groups, g.bar[0]));
  const stretch = STRETCH_OF.get(level);
  for (const e of MAZE_POSTS) {
    level.spawns.enemies.push({ ...e, pos: { ...e.pos } });
    if (stretch) (stretch.replaced ??= []).push({ kind: 'enemy', id: e.id, by: PALACE_BY, added: true });
  }
  level.battles = [...(level.battles ?? []), ...mazeBattles()];
  (level.barredGates ??= []).push(...gates);
  // Retarget Sanmon Gate 1 to Room 5 (the 2 blue knights, group 545).
  const knightsCourt = box3(-28, FLOOR - 0.5, 771, 34, 75, 787.8);
  for (const g of level.barredGates) {
    if (g.id === 1) {
      g.groups = [MAZE_GROUPS.knights];
      g.court = structuredClone(knightsCourt);
      g.courtName = "the knights' hall";
    }
  }
  level.barredGates.push(...mazeEntryGates(level.barredGates).filter((g) => !gateStands(level, `way into room ${g.id - 34}`, g.id, g.groups, g.bar[0])));
}
