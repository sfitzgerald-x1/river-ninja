// THE WAYSTATION VILLAGE, built (waystationVillageOn.ts): three more houses, a low fence with openings for the road, the square's props
// (waystationSquare.ts), the fire moved to the middle of the square, the resting blade turned to it, and the ground cleared.
//
// LAST OF ALL, on the finished level, never inside `journeyLeg3`: solids added there would take the numbers of everything built after them,
// and a tree taken out there would change what the later woods plant round it. Here every id has been given. Nothing that stays gets another
// number or box: the new pieces count down from -2500, and what is cleared leaves its number unused.
import type { Level } from '../../core/contract';
import { yawOf } from '../../core/math';
import { clearRemovesDecor, clearRemovesZone } from './apply';
import { Parts } from './kit';
import { feet, fence } from './leg2';
import type { LegStructures } from './types';
import { addWaystationSquareProps } from './waystationSquare';
import { inWaystationVillage, WAYSTATION_VILLAGE, WAYSTATION_VILLAGE_ON } from './waystationVillageOn';

export const WAYSTATION_BUILD = {
  /** the first new solid's id, and the first new decor item's (each kind has its own numbers); they count down. The pond's bridge ends at
   *  -2499 (pondCrossing.ts: 120 pieces, 20 from -2300 and 100 from -2400), so an id that is taken is an error */
  firstId: -2500,
  /** the new houses' `Solid.group`s: this one and the next two */
  group: 2500,
  /** m: the fence, over the highest ground under it */
  fence: 1.1,
  /** [x0, z0, x1, z1]: open for the road in the south and the north-east, and where cottage C stands in the north */
  fences: [
    [23.5, 364.0, 23.7, 399.5],
    [23.5, 399.3, 44.6, 399.5],
    [54.4, 399.3, 56.4, 399.5],
    [64.6, 364.0, 64.8, 389.0],
    [23.5, 364.0, 43.2, 364.2],
    [50.0, 364.0, 64.8, 364.2],
  ] as [number, number, number, number][],
  fire: { x: 48.5, z: 384.5 },
  /** K2's resting blade (leg3.ts) */
  seated: { id: 2103, x: 45.5, z: 392.3 },
} as const;

/** zones that stay: the kitchen garden's grass, and the far bank's slow ground, whose boxes reach in under the western houses (farBank.ts) */
const KEEP_ZONES: ReadonlySet<string> = new Set(['garden', 'far-bank']);

/** the three new houses: the woods-store opens on the road, cottage C on the fire, the west shed on the storehouse */
export function addWaystationHouses(P: Parts): void {
  P.house('woods-store', 'storehouse', 60.2, 381.0, 6, 5, 3.4, '-x');
  P.house('cottage C', 'farm-thatch', 49.5, 396.8, 6.6, 3.2, 3.65, '-z');
  P.house('west shed', 'storehouse', 28.0, 384.5, 5, 4.4, 3.4, '+x');
}

/** Builds the village on the finished level; `legs`: its structure records (leg 3's loses the decor that is cleared). */
export function addWaystationVillage(level: Level, legs: readonly LegStructures[]): void {
  if (!WAYSTATION_VILLAGE_ON.on) return;
  const B = WAYSTATION_BUILD;
  const V = WAYSTATION_VILLAGE;
  const P = new Parts(level.terrain, 3, B.group);
  const th = (x: number, z: number) => P.hf.height(x, z);

  // THE GROUND: no trunk, tree, shrub or stone in it (the old fire's seat stones go too), but the kitchen garden's tall grass
  P.clear(V.x0, V.z0, V.x1, V.z1, { trees: true, undergrowth: true, zones: true });
  const clears = [...P.out.clear];
  level.solids = level.solids.filter(({ tag, box: { min, max } }) => tag !== 'trunk' || !inWaystationVillage((min.x + max.x) / 2, (min.z + max.z) / 2));
  const gone = new Set<object>(level.decor.filter((d) => d.tag !== 'tall' && clearRemovesDecor(clears, d)).map((d) => d.pos));
  level.decor = level.decor.filter((d) => !gone.has(d.pos));
  level.zones = level.zones.filter((z) => KEEP_ZONES.has(z.tag ?? '') || !clearRemovesZone(clears, z));
  // (a structure's position objects ARE the level's, as in lesson.ts)
  const leg3 = legs.find((s) => s.leg === 3);
  if (leg3) leg3.decor = leg3.decor.filter((d) => !gone.has(d.pos));

  // THE FIRE and the blade who rests by it: the same two records, in their new places
  const fires = level.decor.filter((d) => d.kind === 'campfire' && inWaystationVillage(d.pos.x, d.pos.z));
  if (fires.length !== 1) throw new Error(`the waystation village: ${fires.length} campfires on its ground, not 1`);
  Object.assign(fires[0].pos, feet(th, B.fire.x, B.fire.z));
  // (absent where an arena before it is not built: ascent/journey.ts)
  const seated = level.spawns.enemies.find((e) => e.id === B.seated.id);
  if (seated) {
    seated.pos = feet(th, B.seated.x, B.seated.z);
    seated.yaw = yawOf({ x: B.fire.x - B.seated.x, y: 0, z: B.fire.z - B.seated.z });
  }

  // WHAT IS NEW
  addWaystationHouses(P);
  for (const [x0, z0, x1, z1] of B.fences) fence(P, x0, z0, x1, z1, B.fence);
  addWaystationSquareProps(P, th);

  const numbered = <Q extends object>(kind: string, list: readonly Q[], there: readonly { id: number }[]): (Q & { id: number; leg: number })[] => {
    const taken = new Set(there.map((q) => q.id));
    return list.map((q, i) => {
      const id = B.firstId - i;
      if (taken.has(id)) throw new Error(`the waystation village: ${kind} id ${id} is taken`);
      return { ...q, id, leg: 3 };
    });
  };
  const solids = numbered('solid', P.out.solids.map(({ key: _key, ...s }) => s), level.solids);
  // (beside the waystation's well and not at the end: the palace's coping stays the level's last solid, as for the pond's slabs)
  const well = level.solids.findIndex((s) => s.tag === 'well' && s.leg === 3);
  if (well < 0) throw new Error('the waystation village: the well is not in the level');
  level.solids.splice(well + 1, 0, ...solids);
  level.decor.push(...numbered('decor', P.out.decor, level.decor));
}
