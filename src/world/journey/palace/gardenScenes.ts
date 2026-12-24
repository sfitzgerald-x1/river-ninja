// WHAT THE GARDEN's SCENES HAVE IN COMMON, the measures of their stairs, rails, piers and catchable edges (`SCENE_PARTS`: spring's walk in `gardenWalk.ts`, summer's tower in `gardenTower.ts`, the doors),
// and nothing else: it builds nothing itself.
//
// THE CAMERA stands 6.5 m behind him: no rail is higher than 0.7 m.
import type { Site } from './templeCourt';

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

/** Builds nothing since the two blocks beside the pagoda's balcony are gone (24 Dec: no way up there from outside). It stays until `render/world/summerRuin.test.ts` no longer calls it. */
export function gardenScenes(_: Site): void {}
