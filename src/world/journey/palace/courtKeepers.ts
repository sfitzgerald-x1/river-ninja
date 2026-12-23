// THE PEOPLE OF THE TEMPLE's COURT, ITS GATE AND ITS TWO SHRINES: lists only, no solids. `garrison.ts`, `gates.ts`, `graph.ts` and `shrines.ts` read them through
// templeCourt.ts. This file imports nothing of templeCourt.ts (that one passes these lists on), so its places are written out here.
import type { BarredGate } from '../../../core/contract';
import { box3, yawOf } from '../../../core/math';
import type { GarrisonPost } from './garrison';

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** The court's space: up to 77.3, so that whoever stands on the archers' stand (72.8) is inside it. */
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

/** THE COURT's EIGHT (ids 3080 … 3087 and groups 530 … 532 are used nowhere else in `src`). */
export const COURT_POSTS: readonly GarrisonPost[] = [
  // 530 — the ronin, on the pond
  post(3080, 530, 'wanderer', 12, 67.7, 867),
  // 531 — the berserker before the barracks' door, a red either side
  post(3081, 531, 'berserker', -13, 68, 872),
  post(3082, 531, 'blade', -9, 68, 866),
  post(3083, 531, 'blade', -10, 68, 878),
  // 532 — the stand: the SORCERESS's STAND-IN (her class is not on main yet: an archer holds her place) and three archers
  post(3084, 532, 'archer', -12.9, 72.8, 848.8, true),
  post(3085, 532, 'archer', -10.8, 72.8, 852.7, true),
  post(3086, 532, 'archer', -14.4, 72.8, 853.4, true),
  post(3087, 532, 'archer', -19, 72.8, 853.4, true),
];

/** The resume point in the covered way, past the head of its stair, facing west along it to the platform. Its number is the GARDEN GATE shrine's (`shrines.ts`): it takes
 *  that one's place. */
export const ENTRANCE_SHRINE = { id: 23, x: 17, y: 73, z: 838.6, yaw: r3(yawOf({ x: -1, y: 0, z: 0 })) };

/** THE FORECOURT SHRINE's place with the court built (its number stays): on the landing at the great stair's head, before the screens' opening. Nobody walks past it. */
export const COURT_HEAD_SHRINE = { id: 25, x: 0, y: 78, z: 913 };
