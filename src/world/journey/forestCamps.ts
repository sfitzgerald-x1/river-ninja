// WHO ELSE STANDS IN THE BAMBOO MAZE besides its hunters: three camps, two lone blue warriors and three lone ronin, below the cliff.
// Placed as the last step of the hunters' forest (`forestHunt.ts`), on its finished ground. Switches: `forestCampsOn.ts`.
// None has a patrol or an ambush: the hunt knows them by that and pauses while one of them fights the player (`HUNT_PAUSE`).
import type { EnemySpawn, Level } from '../../core/contract';
import { box3, yawOf } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import type { StretchRecord } from '../stretch';
import { FOREST_CAMPS } from './forestCampsOn';

const BY = 'the camps in the bamboo maze';

export interface ForestCampPost {
  /** his own for good, as a saved run knows him: never changed, swapped or given again */
  id: number;
  group: number;
  /** the group's name, for the tests' lines */
  watch: string;
  class: 'blade' | 'heavy' | 'wanderer';
  x: number;
  z: number;
  /** the point he faces (x, z) */
  to: readonly [number, number];
  /** a ronin's own ground */
  ground?: { x0: number; x1: number; z0: number; z1: number };
  /** placed only with `roninOnShortWay` */
  shortWay?: true;
}

// THE RONIN's GROUNDS: without one a ronin may go 30 m from his post. That would take ronin 1 and 3 into the 24 m round the Hollow
// Ronin's exit (22, 563), where the player comes back, and ronin 2 to camp 2.
export const FOREST_CAMP_LIST: readonly ForestCampPost[] = [
  { id: 2440, group: 460, watch: 'camp 1', class: 'blade', x: -24, z: 598, to: [-25, 584] },
  { id: 2441, group: 460, watch: 'camp 1', class: 'blade', x: -18, z: 594, to: [-14, 609] },
  { id: 2442, group: 461, watch: 'camp 2', class: 'blade', x: 28, z: 640.5, to: [9, 641] },
  { id: 2443, group: 461, watch: 'camp 2', class: 'blade', x: 25, z: 643.5, to: [25, 630] },
  { id: 2444, group: 461, watch: 'camp 2', class: 'blade', x: 28, z: 636.5, to: [42, 641] },
  { id: 2445, group: 462, watch: 'camp 3', class: 'heavy', x: 95, z: 612.5, to: [90, 628] },
  { id: 2446, group: 462, watch: 'camp 3', class: 'blade', x: 97, z: 612, to: [92, 625] },
  { id: 2447, group: 463, watch: 'blue 1', class: 'heavy', x: -8, z: 577, to: [10, 576] },
  // (at the first bridge)
  { id: 2448, group: 464, watch: 'blue 2', class: 'heavy', x: 66, z: 630, to: [56, 642] },
  // (the side trail; the long way; the short way)
  { id: 2449, group: 465, watch: 'ronin 1', class: 'wanderer', x: 7, z: 593.3, to: [-3, 597], ground: { x0: 1, x1: 20, z0: 590.5, z1: 612 } },
  { id: 2450, group: 466, watch: 'ronin 2', class: 'wanderer', x: -12.8, z: 645.3, to: [-20, 645], ground: { x0: -22, x1: 8, z0: 634, z1: 657 } },
  { id: 2451, group: 467, watch: 'ronin 3', class: 'wanderer', x: 59.9, z: 583.1, to: [58, 576], ground: { x0: 47, x1: 73, z0: 566, z1: 604 }, shortWay: true },
];
/** the grounds' height: the rule ignores y, the boxes hold the maze's floor */
const GROUND_Y = [50, 80] as const;

/** who was placed, per level (for the tests); none on a level built with the switch off */
export const FOREST_CAMPS_OF = new WeakMap<Level, { id: number; group: number; watch: string }[]>();

export function placeForestCamps(level: Level, stretch: StretchRecord): void {
  if (!FOREST_CAMPS.on) return;
  // (the whole list, placed or not: its numbers belong to nobody else. Before anything is pushed)
  for (const p of FOREST_CAMP_LIST)
    for (const e of level.spawns.enemies) {
      const who = `enemy ${e.id} (${e.class ?? e.boss ?? e.kind}, group ${e.groupId}) at (${e.pos.x}, ${e.pos.z})`;
      if (e.id === p.id) throw new Error(`${BY}: id ${p.id} of ${p.watch} is taken by ${who}`);
      if (e.groupId === p.group) throw new Error(`${BY}: group ${p.group} of ${p.watch} is taken by ${who}`);
    }
  const hf = new Heightfield(level.terrain);
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const placed = FOREST_CAMP_LIST.filter((p) => !p.shortWay || FOREST_CAMPS.roninOnShortWay);
  for (const p of placed) {
    const spawn: EnemySpawn = {
      leg: 4,
      id: p.id,
      kind: 'ninja',
      class: p.class,
      pos: { x: r3(p.x), y: r3(hf.height(p.x, p.z)), z: r3(p.z) },
      yaw: r3(yawOf({ x: p.to[0] - p.x, y: 0, z: p.to[1] - p.z })),
      groupId: p.group,
    };
    if (p.ground) spawn.ground = [box3(p.ground.x0, GROUND_Y[0], p.ground.z0, p.ground.x1, GROUND_Y[1], p.ground.z1)];
    level.spawns.enemies.push(spawn);
    (stretch.replaced ??= []).push({ kind: 'enemy', id: p.id, by: BY, added: true });
  }
  FOREST_CAMPS_OF.set(level, placed.map(({ id, group, watch }) => ({ id, group, watch })));
}
