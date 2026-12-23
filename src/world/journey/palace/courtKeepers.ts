// THE PEOPLE OF THE TEMPLE's COURT, ITS GATE AND ITS TWO SHRINES: lists only, no solids. `garrison.ts`, `gates.ts`, `graph.ts` and `shrines.ts` read them through
// templeCourt.ts. This file imports nothing of templeCourt.ts (that one passes these lists on), so its places are written out here.
import type { BarredGate } from '../../../core/contract';
import { box3, yawOf, type Box3 } from '../../../core/math';
import type { GarrisonPost } from './garrison';

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** The court's space: up to 77.3, so that whoever is on the pagoda's balcony (72.765) is inside it, the sorceress a metre over it too. */
export const COURT_SPACE = { x0: -28, z0: 842, x1: 42, z1: 895, y0: 67.2, y1: 77.3 };

/** THE COURT's GATE, for `placeGates` later. Number 4 is still the drawbridge's (`PALACE_GATES`, G5): that record goes when this one comes, or
 *  `gateStands` throws. */
export const COURT_GATE: BarredGate = {
  id: 4,
  look: 'portcullis',
  bar: [box3(-5, 68, 895.2, 5, 76.5, 895.7)],
  court: box3(COURT_SPACE.x0, COURT_SPACE.y0, COURT_SPACE.z0, COURT_SPACE.x1, COURT_SPACE.y1, COURT_SPACE.z1),
  groups: [530, 531, 532],
  // (THE THREE KEEPERS by name: the ronin, the berserker, the Sorceress; their people need not fall)
  keepers: true,
  only: [3080, 3081, 3084],
};

/** they face the foot of the entrance stair, where he comes in (the brief gives no facings) */
const FOOT = { x: 0, z: 849 };
const facing = (x: number, z: number) => r3(yawOf({ x: FOOT.x - x, y: 0, z: FOOT.z - z }));
const post = (id: number, group: number, cls: GarrisonPost['class'], x: number, y: number, z: number, walk?: true): GarrisonPost => ({ id, space: 'K5', group, class: cls, at: [x, y, z], yaw: facing(x, z), ...(walk ? { walk } : {}) });

/** THE SORCERESS's CLASS: the Mechanics Lead's stand-in until the class `sorceress` is on main. Then this one word changes. */
const SORCERESS: GarrisonPost['class'] = 'archer'; // WALK-THROUGH ONLY (never merge): held still, a sorcerer takes one blow and no second, and the gate would never open
/** the floor of the pagoda's balcony, where she and her archers stand */
const BALCONY = 72.765;

/** THE COURT's EIGHT (ids 3080 … 3087 and groups 530 … 532 are used nowhere else in `src`): three keepers in three places, so that he moves through the
 *  whole court. */
export const COURT_POSTS: readonly GarrisonPost[] = [
  // 530 — the ronin, alone on the pond's ice
  post(3080, 530, 'wanderer', -11, 67.7, 874),
  // 531 — the berserker in the yard before the barracks, a red either side
  post(3081, 531, 'berserker', 25, 68, 867),
  post(3082, 531, 'blade', 20, 68, 863),
  post(3083, 531, 'blade', 30, 68, 863),
  // 532 — the sorceress on the balcony's north-east corner, over the way, and her three archers
  post(3084, 532, SORCERESS, -7.8, BALCONY, 857, true),
  post(3085, 532, 'archer', -7.8, BALCONY, 852.3, true),
  post(3086, 532, 'archer', -12.5, BALCONY, 857.3, true),
  post(3087, 532, 'archer', -16, BALCONY, 857.3, true),
];

/** THE POND's ICE as the ronin's ground: ten strips of 2 m along x, each only as wide as the circle at its narrower edge, so that no corner lies off the ice */
const ICE = { x: -15.5, z: 871.5, r: 12, z0: 861.5, strips: 10, deep: 2 };
const iceStrips = (): Box3[] =>
  Array.from({ length: ICE.strips }, (_, k) => {
    const z0 = ICE.z0 + k * ICE.deep, z1 = z0 + ICE.deep, off = Math.max(Math.abs(z0 - ICE.z), Math.abs(z1 - ICE.z)), half = Math.sqrt(ICE.r * ICE.r - off * off);
    return box3(r3(ICE.x - half), 67.2, z0, r3(ICE.x + half), 71.5, z1);
  });

/** One company of the court: its keeper, everyone in it (the keeper first), and the ground they fight him on. */
export interface CourtCompany { keeper: number; ids: number[]; ground: Box3[] }
/** THE THREE GROUNDS, one to a company, apart from each other, so that he can fight one without the next. NOTHING READS THIS YET: it is the list for a battle
 *  with three companies, which is not on main, in the form the enemies coder asked for. The level has no battle here until then. */
export const COURT_GROUNDS: readonly CourtCompany[] = [
  { keeper: 3080, ids: [3080], ground: iceStrips() },
  { keeper: 3081, ids: [3081, 3082, 3083], ground: [box3(15.5, 67.5, 857.5, 41, 71.5, 876)] },
  {
    keeper: 3084,
    ids: [3084, 3085, 3086, 3087],
    ground: [
      box3(-25.9, 67.5, 842, -7.1, 77.3, 858), // the pagoda, inside and out
      box3(-7.1, 67.5, 849, 13.5, 71.5, 860), // the floor before it
      box3(-2.5, 67.5, 860, 13.5, 71.5, 866.5), // her duel's northern part
      box3(-0.5, 67.5, 866.5, 13.5, 71.5, 894), // the way to the gate
    ],
  },
];

/** Here the sorceress fights once she has come down: 15 m from the entrance shrine, clear of the ice and of the berserker's yard. Read by nothing yet. */
export const SORCERESS_DUEL: Box3 = box3(-2.5, 67.5, 853.5, 13.5, 71.5, 866.5);
/** THE DOORSTEP THAT CALLS HER DOWN (the Mechanics Lead, 2026-12-23): he comes into the pagoda over it. If a sprinter by the stair still meets her on the
 *  balcony, it gets deeper; her two seconds stay. So it reaches 5 m out from the door: from the door itself
 *  he is up there in 1.63 s at the soonest, and she needs two. FROM HER DUEL SHE LOOKS THROUGH THE OPEN DOOR UP THE STAIR: no wall helps there, only her rule that she
 *  casts at nobody inside the pagoda. Read by nothing yet. */
export const SORCERESS_CALLED: Box3 = box3(-10.6, 68, 851.4, -5.6, 71, 853.94);
/** Where on the balcony her archers may stand (the middle of their feet): its north side, and its east side north of the upper door. From its south side
 *  they would see the entrance shrine. Read by nothing yet. */
export const ARCHERS_KEEP_TO: readonly Box3[] = [
  box3(-25.5, 72.5, 854.6, -7.5, 77.3, 857.6),
  box3(-10.9, 72.5, 851, -7.5, 77.3, 857.6),
];

/** The resume point in the covered way, past the head of its stair, facing west along it to the platform. Its number is the GARDEN GATE shrine's (`shrines.ts`): it takes
 *  that one's place. */
export const ENTRANCE_SHRINE = { id: 23, x: 17, y: 73, z: 838.6, yaw: r3(yawOf({ x: -1, y: 0, z: 0 })) };

/** THE FORECOURT SHRINE's place with the court built (its number stays): on the landing at the great stair's head, before the screens' opening. Nobody walks past it. */
export const COURT_HEAD_SHRINE = { id: 25, x: 0, y: 78, z: 913 };
