// WHAT THE GARDEN's SCENES HAVE IN COMMON, the measures of their stairs, rails, piers and catchable edges (`SCENE_PARTS`: spring's walk in `gardenWalk.ts`, summer's tower in `gardenTower.ts`, the doors),
// and the pagoda's two stepping stones. Every place comes from `gardenPlan.ts` and is read when the garden is built, never while the modules load.
//
// Part of `buildTempleCourt`, called from there; the two files import each other, so nothing of templeCourt.ts may be read here while the module loads.
//
// THE CAMERA stands 6.5 m behind him: no rail is higher than 0.7 m.
import { box3 } from '../../../core/math';
import { GARDEN_PLAN } from './gardenPlan';
import { r3, type Site } from './templeCourt';

export const SCENE_PARTS = {
  path: { deck: 'cherry-walk', rail: 'cherry-walk-rail', pier: 'cherry-walk-pier' },
  /** a rail's bars and the gaps to leap from between them */
  bar: 3.5, gap: 1.5,
  /** a step of every stair here is 0.25 m high and 0.41 to 0.43 m deep: the blue knight and the bandits follow him up and down them */
  riser: 0.25,
  /** a pier under a gap in the rail. Its face is no way up (the user: "you shouldnt be able to climb a sheer wall with no edges"): the EDGE on its outer side is */
  pier: { wide: 1.4, deep: 0.8 },
  /** AN EDGE HE JUMPS TO AND CATCHES (`level-rules.md`, 1): 0.8 m deep and 1.2 m wide or more, never more than 3 m over the one before it. `up`: the first one's top over the floor; under it everybody
   *  walks through upright (the blue knight is 2.05 m tall) */
  edge: { tag: 'garden-ledge', deep: 0.8, wide: 1.2, thick: 0.3, up: 2.7, most: 3 },
} as const;

// ---------------------------------------------------------------------------------------------- autumn
/** THE PAGODA's STEPPING STONES: two blocks beside its balcony, from the ground onto them, from them over its railing (`GARDEN_PLAN.pagodaSteps`). */
function pagodaSteps(S: Site): void {
  const { b } = S, { high, at } = GARDEN_PLAN.pagodaSteps;
  for (const q of at) {
    b.clearAround(q.x0, q.z0, q.x1, q.z1, 0.5, 0.5);
    b.solid(box3(q.x0, r3(b.low(q.x0, q.z0, q.x1, q.z1) - 0.6), q.z0, q.x1, r3(GARDEN_PLAN.floor + high), q.z1), 'stone', SCENE_PARTS.edge.tag);
  }
}

// ---------------------------------------------------------------------------------------------- the build
export function gardenScenes(S: Site): void {
  pagodaSteps(S);
}
