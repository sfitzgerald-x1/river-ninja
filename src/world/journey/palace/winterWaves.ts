// WINTER's CROWD, THE SNOWBOUND BLADES, the level's side (the shape is the Mechanics Lead's): who comes in winter, from where and at whose fall. As for the other seasons (`gardenWaves.ts`), WHO MAY ATTACK, AND WHEN, is the
// runner's (mechanics/enemies/battle.ts), and bringing them in is the game's.
//
// THE FIRST HALF is the two blades' in the sand garden: six reds, two whites, and once, as the first blade falls, three reds and a white. THE SECOND HALF is the wraith's on the frozen lake, 3 s after the second blade has fallen:
// five whites and three wisps, three of them up at a time, and as the wraith has lost its first life two whites and a wisp more.
import type { Battle, Level } from '../../../core/contract';
import { box3, type Vec3 } from '../../../core/math';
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
  /** the first six out of the door (two threes, 2 s apart), the next three down the walls as three of them fall; the two whites of the sand, one after the other */
  door: [3300, 3301, 3302], door2: [3319, 3320, 3321], wall: [3303, 3304, 3305], sand: [3103, 3104],
  /** the first restore */
  back: { reds: [3306, 3307, 3308], white: 3309 },
  lake: { whites: [3116, 3117, 3310, 3311, 3312], wisps: [3313, 3314, 3315] },
  /** the second restore */
  last: { whites: [3316, 3317], wisp: 3318 },
} as const;
/** by class, for `classOfGroups` (the blades and the wraith have their own lines there) */
export const WINTER_CLASS = {
  blade: [...WINTER_IDS.door, ...WINTER_IDS.door2, ...WINTER_IDS.wall, ...WINTER_IDS.back.reds],
  phantom: [...WINTER_IDS.sand, WINTER_IDS.back.white, ...WINTER_IDS.lake.whites, ...WINTER_IDS.last.whites],
  wisp: [...WINTER_IDS.lake.wisps, WINTER_IDS.last.wisp],
} as const;

/** THE HIDING PLACES IN THE OPEN: `at` the sign and he appear, `exit` he steps out to. The sand's lie between the set rocks; the ice's on either side of the bridge, clear of it; the shore's are the plan's `wispsRise`, their exits
 *  clear of the bridge, the low stones and the cover rocks */
const OPEN_HIDES: readonly { id: string; at: P2; exit: P2; sign: 'sand' | 'ice' }[] = [
  { id: 'winter-sand', at: [-42, 873], exit: [-39.6, 871], sign: 'sand' }, { id: 'winter-sand-east', at: [-35, 868], exit: [-32, 868.6], sign: 'sand' },
  { id: 'winter-ice', at: [-3, 873], exit: [0, 873], sign: 'ice' }, { id: 'winter-ice-east', at: [8.5, 873], exit: [11.5, 873], sign: 'ice' },
  ...([[10.4, 866.4], [11.6, 869], [18.8, 871.6], [17.4, 876.6]] as const).map((exit, i) => ({ id: `winter-shore-${i + 1}`, at: P.wispsRise[i], exit, sign: 'ice' as const })),
];
const named = (part: string): string[] => OPEN_HIDES.filter((h) => h.id.startsWith(part)).map((h) => h.id);

/** `mains`: the wraith among them, or the act could end over it: with mains the runner lets the last two of the others run (GARDEN.stragglers). `swell`: the lake's three at a time, whites and wisps together, whatever the wraith's
 *  health; nobody else is counted. `whitesUp`: as many, so that nobody who has come out stands idle; in the first half the waves themselves see to it that the sand's two come one after the other */
export interface WinterCrowd { mains: number[]; later: Later[]; swell: NonNullable<Act['swell']>; whitesUp: number; maxAlive: number; hides: CrowdHide[] }

/** Winter's crowd on the finished level, or null if the garden is not built. */
export function winterCrowd(level: Level): WinterCrowd | null {
  if (!level.solids.some((s) => s.tag === doorTag(4))) return null;
  const up = palaceLift(level), ph = new PhysicsWorld(level), floor = P.floor + up, I = WINTER_IDS, D = doorPlaces().find((q) => q.group === 4)!, B = P.bounds;
  const ground = ([x, z]: P2): Vec3 => ({ x, y: ph.groundHeight(x, z, floor + 1.2).y, z });
  const hides: CrowdHide[] = [
    { id: 'winter-door', at: { x: (D.inside.x0 + D.inside.x1) / 2, y: floor, z: D.mid }, exit: { x: D.face + 4, y: floor, z: D.mid }, maxAtOnce: 3, sign: 'door' },
    ...OPEN_HIDES.map(({ id, at, exit, sign }): CrowdHide => ({ id, at: ground(at), exit: ground(exit), maxAtOnce: 1, sign })),
  ];
  const blades: number[] = [...I.blades], sand = named('winter-sand'), ice = named('winter-ice'), shore = named('winter-shore');
  // AT ONCE, BUT NOT WITH THE ENTRANCE: a company comes in while the camera is still on the two blades; a later wave is looked at only when time runs again. `anywaySec` 0: they wait for nothing (the runner reads it, the contract has
  // not got it yet), so the box is never asked
  const start = { kind: 'engagedOn' as const, id: I.blades[0], box: box3(B.x0, floor - 2, B.z0, B.x1, floor + 15, B.z1), anywaySec: 0 };
  const bladeDown = { kind: 'fallenCount' as const, ids: blades, count: 1 }, bothDown = { kind: 'allFallen' as const, ids: blades }, lifeLost = { kind: 'healthAt' as const, id: I.wraith, fraction: 0.7 };
  // (EACH WHITE AND EACH WISP IS A WAVE OF ITS OWN: in an act that counts its fallen a group comes whole or not at all, and the one in front holds up all behind it. White and wisp in turn, the lake's five and three)
  const one = (id: number, from: string[], when: Later['when'], after?: number): Later => ({ ids: [id], from: [...from], ...(after === undefined ? {} : { after }), when });
  const [w1, w2, w3, w4, w5] = I.lake.whites, [g1, g2, g3] = I.lake.wisps, wisps: readonly number[] = WINTER_CLASS.wisp, breath = 3;
  return {
    mains: [...I.blades, I.wraith],
    later: [
      { ids: [...I.door], from: ['winter-door'], when: start },
      { ids: [...I.door2], from: ['winter-door'], after: 2, when: start },
      one(I.sand[0], sand, start),
      one(I.sand[1], sand, { kind: 'allFallen', ids: [I.sand[0]] }),
      // (without a hiding place: reds who have no way of their own come down the season's walls, W1 and W2)
      { ids: [...I.wall], when: { kind: 'fallenCount', ids: [...I.door, ...I.door2], count: 3 } },
      { ids: [...I.back.reds], from: ['winter-door'], when: bladeDown },
      one(I.back.white, sand, bladeDown),
      // (THE BREATH is `after`; the wraith's own rise is its sign, the others show theirs from then on)
      { ids: [I.wraith], after: breath, when: bothDown },
      ...[w1, g1, w2, w3, g2, w4, g3, w5].map((id) => one(id, wisps.includes(id) ? shore : ice, bothDown, breath)),
      ...[I.last.whites[0], I.last.wisp, I.last.whites[1]].map((id) => one(id, wisps.includes(id) ? shore : ice, lifeLost)),
    ],
    swell: { of: I.wraith, at: [2 / 3, 1 / 3], caps: [3, 3, 3], ids: [...I.lake.whites, ...I.lake.wisps, ...I.last.whites, I.last.wisp] },
    whitesUp: 3, maxAlive: 16, hides,
  };
}
