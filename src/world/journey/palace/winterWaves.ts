// WINTER's CROWD, THE SNOWBOUND BLADES, the level's side (the shape is the Mechanics Lead's): who comes in winter, from where and at whose fall. As for the other seasons (`gardenWaves.ts`), WHO MAY ATTACK, AND WHEN, is the
// runner's (mechanics/enemies/battle.ts), and bringing them in is the game's.
//
// SIX TIDES OF FOUR (the user, 25 Dec: "for all of the seasons, there should be recurring tides of ninja enemies"; the table is the Mechanics Lead's, garden-tides.md), three reds and a white or an archer in turn. THE FIRST HALF is the
// two blades' in the sand garden: four tides, one after the other. THE SECOND HALF is the wraith's on the frozen lake, once both blades have fallen: the wraith, three ghosts and two tides, and a ghost more as it has lost its first life.
import type { Battle, Level } from '../../../core/contract';
import type { Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { doorPlaces, doorTag } from './gardenDoors';
import { GARDEN_PLAN as P, type P2 } from './gardenPlan';
import type { CrowdHide } from './gardenWaves';
import { palaceLift } from './graph';

type Act = NonNullable<Battle['acts']>[number];
type Later = NonNullable<Act['later']>[number];

/** (the two blades and the wraith are `GARDEN_COMPANY`'s too: its keepers and its ghost) */
export const WINTER_IDS = {
  blades: [3080, 3115], wraith: 3118,
  /** the lake's ghosts: three with the wraith, the last as it has lost its first life */
  wisps: [3313, 3314, 3315], lastWisp: 3318,
  /** the lake's single whites, switched back on by count (Captain's lever: 0 -> 2 -> 4 -> 7) */
  lakeWhites: [3116, 3117, 3310, 3311, 3312, 3316, 3317],
} as const;
/** How many of the lake's single whites come back beside the wraith (0, 2, 4 or 7). */
export const LAKE_WHITES_BACK = 2;
/** THE SIX TIDES: each out of another hiding place than the one before; one after the other (`Battle.acts[].tides`), and from the fifth on (WINTER_HALF) only once both blades have fallen */
export const WINTER_TIDES: readonly { reds: readonly number[]; fourth: number; from: string }[] = [
  { reds: [3300, 3301, 3302], fourth: 3103, from: 'winter-door' }, { reds: [3319, 3320, 3321], fourth: 3349, from: 'winter-wall-1' },
  { reds: [3303, 3304, 3305], fourth: 3104, from: 'winter-wall-2' }, { reds: [3306, 3307, 3308], fourth: 3350, from: 'winter-door' },
  { reds: [3343, 3344, 3345], fourth: 3309, from: 'winter-wall-1' }, { reds: [3346, 3347, 3348], fourth: 3351, from: 'winter-wall-3' },
];
/** the first tide of the second half, from 0 */
const WINTER_HALF = 4;
/** by class, for `classOfGroups` (the blades and the wraith have their own lines there) */
export const WINTER_CLASS = {
  blade: WINTER_TIDES.flatMap((t) => t.reds),
  phantom: [3103, 3104, 3309, ...WINTER_IDS.lakeWhites.slice(0, LAKE_WHITES_BACK)],
  archer: [3349, 3350, 3351],
  wisp: [...WINTER_IDS.wisps, WINTER_IDS.lastWisp],
} as const;

/** THE GHOSTS' PLACES on the lake's shore: `at` the sign and he appear, the plan's `wispsRise`; `exit` he steps out to, clear of the bridge, the low stones and the cover rocks */
const SHORE: readonly { id: string; at: P2; exit: P2 }[] = ([[10.4, 866.4], [11.6, 869], [18.8, 871.6], [17.4, 876.6]] as const).map((exit, i) => ({ id: `winter-shore-${i + 1}`, at: P.wispsRise[i], exit }));
/** THE LAKE WHITES' PLACES on the ice, either side of the bridge (only added when LAKE_WHITES_BACK > 0) */
const ICE: readonly { id: string; at: P2; exit: P2 }[] = [{ id: 'winter-ice', at: [-3, 873], exit: [0, 873] }, { id: 'winter-ice-east', at: [8.5, 873], exit: [11.5, 873] }];
/** THE TIDES' WALL PLACES, built in `gardenGroups.ts` from `gardenDescents(level)` with `sign: 'wall'` (same shape as spring's): `apart = 1.3 m` fits four inside the plan's ±2.5 m clearance */
export const WINTER_WALLS: readonly { id: string; way: string; apart: number }[] = [
  { id: 'winter-wall-1', way: 'W1', apart: 1.3 }, { id: 'winter-wall-2', way: 'W2', apart: 1.3 }, { id: 'winter-wall-3', way: 'W3', apart: 1.3 },
];

/** `mains`: the wraith among them, or the act could end over it: with mains the runner lets the last two of the others run (GARDEN.stragglers). `tides`: the six (WINTER_TIDES). `later`: the wraith and the ghosts, nobody else.
 *  `swell`: three ghosts at a time, whatever the wraith's health; nobody else is counted */
export interface WinterCrowd { mains: number[]; tides: NonNullable<Act['tides']>; later: Later[]; swell: NonNullable<Act['swell']>; maxAlive: number; hides: CrowdHide[] }

/** Winter's crowd on the finished level, or null if the garden is not built. */
export function winterCrowd(level: Level): WinterCrowd | null {
  if (!level.solids.some((s) => s.tag === doorTag(4))) return null;
  const up = palaceLift(level), ph = new PhysicsWorld(level), floor = P.floor + up, I = WINTER_IDS, D = doorPlaces().find((q) => q.group === 4)!;
  const ground = ([x, z]: P2): Vec3 => ({ x, y: ph.groundHeight(x, z, floor + 1.2).y, z });
  const hides: CrowdHide[] = [
    { id: 'winter-door', at: { x: (D.inside.x0 + D.inside.x1) / 2, y: floor, z: D.mid }, exit: { x: D.face + 4, y: floor, z: D.mid }, maxAtOnce: 4, sign: 'door' },
    ...(LAKE_WHITES_BACK > 0 ? ICE.map(({ id, at, exit }): CrowdHide => ({ id, at: ground(at), exit: ground(exit), maxAtOnce: 1, sign: 'ice' })) : []),
    ...SHORE.map(({ id, at, exit }): CrowdHide => ({ id, at: ground(at), exit: ground(exit), maxAtOnce: 1, sign: 'ice' })),
  ];
  const blades: number[] = [...I.blades], shore = SHORE.map((h) => h.id), ice = ICE.map((h) => h.id), lakeWhites = I.lakeWhites.slice(0, LAKE_WHITES_BACK);
  const bothDown = { kind: 'allFallen' as const, ids: blades }, lifeLost = { kind: 'healthAt' as const, id: I.wraith, fraction: 0.7 };
  // (each ghost is a wave of its own, for each place on the shore holds one)
  const ghost = (id: number, when: Later['when'], after?: number): Later => ({ ids: [id], from: [...shore], ...(after === undefined ? {} : { after }), when }), breath = 3;
  return {
    mains: [...I.blades, I.wraith],
    // (`half` WITHOUT `after`: the fifth tide's own sign is 3 s, and so it comes out as the wraith rises)
    tides: { of: WINTER_TIDES.map((t) => [...t.reds, t.fourth]), from: WINTER_TIDES.map((t) => t.from), lastManSec: 3, half: { from: WINTER_HALF, allFallen: [...I.blades] }, halfFirst: { late: 'winter-wall-1' } },
    later: [
      // (THE BREATH is `after`; the wraith's own rise is its sign, the ghosts show theirs from then on)
      { ids: [I.wraith], after: breath, when: bothDown },
      ...lakeWhites.map((id): Later => ({ ids: [id], from: [...ice], after: breath, when: bothDown })),
      ...I.wisps.map((id) => ghost(id, bothDown, breath)),
      ghost(I.lastWisp, lifeLost),
    ],
    swell: { of: I.wraith, at: [2 / 3, 1 / 3], caps: [3, 3, 3], ids: [...lakeWhites, ...I.wisps, I.lastWisp] },
    maxAlive: 16, hides,
  };
}
