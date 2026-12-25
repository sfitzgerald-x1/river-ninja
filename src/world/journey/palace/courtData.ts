// Data-only exports shared by world drawing (gardenSeasons.ts) and the palace court builder (templeCourt.ts),
// so render/world never pulls the level builder into the startup bundle (guarded by src/game/levelImports.test.ts).
import type { Decor, Level } from '../../../core/contract';

/** THE DRAWN RECORDS THAT MOVE, as main has them (`LEG4.lake.sakura`, `LEG4.pagoda` and the garden's lanterns in leg4.ts, which cannot be imported here:
 *  it imports the palace), where they stand on main. Of the garden's six lanterns this is the one beside the pagoda. */
export const MAINS: Record<'cherry' | 'pagoda' | 'lantern', Omit<Decor, 'id' | 'leg'>> = {
  cherry: { kind: 'blossom', pos: { x: -7, y: 69, z: 877.3 }, yaw: 0.6, scale: 1.35, seed: 11, tag: 'snow-sakura' },
  pagoda: { kind: 'pagoda', pos: { x: -17, y: 68, z: 848.5 }, yaw: 0, scale: 1.6, seed: 55034, tag: 'landmark' },
  lantern: { kind: 'stoneLantern', pos: { x: -7, y: 68, z: 850 }, yaw: 0, scale: 1, seed: 91317, tag: 'garden' },
};

/** Is the court built in this level? By the gatehouse's own tag. */
export const courtStands = (level: Level): boolean => level.solids.some((s) => s.tag === 'temple-gatehouse');

/** Built height of the palace wall-walk deck (`LADDER.deck` in `kit.ts`). */
export const PALACE_WALK_DECK = 70.5;

/** How far the level stands over the heights the palace was built at: 0 without the new valley and during the build. Read from what is built (every
 *  wall-walk's deck is built at `PALACE_WALK_DECK`, the landing before gate 11's door lower: so the highest of them), not from the lift's own record: a
 *  copied level has lost that record, and every height would be the old one without anybody noticing. */
export function palaceLift(level: Level): number {
  let top = -Infinity;
  for (const s of level.solids) if (s.tag === 'walk-deck') top = Math.max(top, s.box.max.y);
  return top > -Infinity ? Math.round((top - PALACE_WALK_DECK) * 1000) / 1000 : 0;
}

/** EVERY MEASURE of the pagoda that is not main's own. Its middle is `GARDEN_PLAN.pagoda`; every x and z here is counted FROM THAT MIDDLE (`pagodaAt` gives them in
 *  the level), so that it moves by that one line. The heights of its floors and the outer faces of its rooms are read from main's pieces. */
export const PAGODA = {
  /** THE STOREY ON THE SECOND ROOF stops him this far before its drawn wall: so little of that roof is left to him that the slide-off always finds the edge
   *  (World Construction, on the lowest roof when it still shed: 0 of 10,584 put back, against 64 of 11,858). The storey on the balcony needs none */
  collar: 0.34,
  /** how thick the walls of both rooms are */
  wall: 0.3,
  balcony: { x0: -9.4, z0: -8, x1: 9.4, z1: 8 },
  /** nothing else stands this near to the balcony's outline: he fights and runs all the way round it */
  free: 3,
  /** THE WAY UP: door and stair lie in one line, from `z0` to the upper room's north wall, so that the camera behind him follows without a turn */
  stair: { x0: -3.3, x1: 3.5, z0: 1.4, steps: 17 },
  door: { head: 71.4, /** ITS TWO SHUT LEAVES, the only solids with this tag, flush with the wall's outer face and as thick as it: shut in the level as it is built, and shut in spring, summer and winter
   *  (the captain, 24 Dec: nobody of those seasons follows him in, and the battle began again while he stood in there). Whoever opens the door for autumn takes them out, and puts them back when the player is out */ tag: 'pagoda-door' },
  upperDoor: { z0: -3.6, z1: -1, head: 75.765 },
  /** along the stairwell's south edge, over the stair only: from the stair's foot to the east wall he may drop or jump through */
  wellRail: { high: 0.9, thick: 0.15 },
  /** LOW: the archers shoot over it (their bow is at 1.35; at 0.95 it cost them a tenth of the way), and the camera looks over it from his shoulder, 1.5 m over
   *  his feet: with the handrail at 1.5 to 1.65 the lens jumped to his back wherever he stood beside it */
  rail: { thick: 0.2, sill: 0.3, hand: [0.6, 0.7] as [number, number] },
  /** THE SHUTTERS ROUND THE BALCONY (the captain, 24 Dec: from outside he got up there, and its height alone is no hindrance), the only solids with this tag: one on each side close outside the railing, from the underside of
   *  its floor up to the height of the eave, and A LID of four boards from their tops in under main's eave, which ends 1.9 m short of the balcony's edge. So shut they leave no sill, and their top lies 9.4 m over the garden, where
   *  nobody gets to. They go all together with the door, and then the balcony is open to the sky over its railing as before; the Sorceress waits behind them */
  shutter: { tag: 'pagoda-shutter', thick: 0.2, under: 0.2 },
} as const;

export const ARROW_WALK = {
  lane: { x0: -40, x1: 40, z0: 823.5, z1: 828 },
  w3: { x0: -30, x1: 28, z0: 828, z1: 831.5, westFlight: 3.3, eastFlight: { x: 16, z1: 830 } },
  gardenWall: { z0: 831.5, z1: 833, x0: -62, spineFrom: 24, x1: 61.5 },
  g3: { x0: 28, x1: 36, z0: 831.5, z1: 836.5, passage: [30, 34] as [number, number], head: 72.5 },
  ends: { west: [-41, -40] as [number, number], east: [40, 41] as [number, number] },
};
