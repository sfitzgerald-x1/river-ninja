// THE MAPLE HALL (the user, 27 Dec: "the enemies should make use of the new space in the autumn section. Figure out an interesting structure we could put there to hold archers and a wave of ninjas"): a house of
// two storeys in autumn's far west, its long front toward the lawn. Below, behind a terrace, one closed room with paper screens; above, an open gallery for two archers. Numbers only, in the garden plan's
// coordinates (floor 68): the builder (`mapleHall.ts`), the battle and the drawing all read them here.
//
// EVERY WAY IN IT IS WIDE AND GENTLE ENOUGH FOR THE REDS' PLANNER WHEREVER IT STANDS ON THEIR GRID: they look at the ground every 1.5 m, so each passage leaves a body 1.5 m of free width, and over 2.12 m, a
// square's diagonal, the stair rises less than the 1.6 m they allow between two points (`AUTUMN_PAGODA_X` says what happens otherwise).
export const MAPLE_HALL = {
  x0: -48, z0: 829, x1: -40, z1: 843,
  /** the hiding place in its room (`Battle.hides`) */
  hide: 'autumn-hall',
  /** the gallery's floor over the garden's, and how thick it is: he gets up to its edge from the terrace with a leap and a catch */
  deck: 3.4, slab: 0.4,
  /** its boards, one flat floor over room and terrace, so much over the lawn */
  boards: 0.08,
  wall: 0.3,
  /** the screens' outer face; before it, under the gallery, the terrace */
  front: -42,
  /** THE TWO SCREENS THAT SLIDE, outward before the two that stand: from z0 to z1, meeting in the middle */
  screens: { z0: 832.65, z1: 839.35, thick: 0.2, tag: 'garden-hall-door' },
  /** along the back wall, up toward +z; `divider`: the painted wall between it and the room, on which the gallery's floor lies */
  stair: { x0: -47.7, x1: -45.3, z0: 832, z1: 838, steps: 12, divider: 0.15 },
  /** open work round the gallery, over which every arrow and blade goes; not between `gap`, where he comes up */
  rail: { thick: 0.15, high: 0.9, gap: [834, 838] as readonly [number, number] },
  /** the inner two beside the open screens, not before them */
  post: { thick: 0.25, z: [829.15, 831.22, 840.53, 842.6] as readonly number[] },
  /** pitched to both sides of x -44, nobody stands on it: courses of `wide`, each `up` higher; the ridge's own is `ridge` wide (the gates artist's numbers: 2.17 m from the eaves' top to the ridge's). `under`: the eaves over the gallery's floor. `tip`: its four corners turn up, the last `long` m of the lowest courses, to `top` over the eaves */
  /** where the Lady of the Leaves goes at half her health, between its two archers */
  lady: [-41.3, 836] as readonly [number, number],
  roof: { under: 2.9, over: 0.6, first: 0.62, up: 0.68, wide: 1.34, ridge: 1.16, courses: 3, tip: { long: 0.7, top: 1.05 } },
} as const;
