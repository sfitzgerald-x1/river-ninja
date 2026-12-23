// THE BIGGER TEMPLE GARDEN, EVERY MEASURE: 141 m wide, the four seasons as four real gardens, a kind for every tree (the user, 2026-12-23: "the garden needs to be
// bigger to accomodate this effect. Every tree should be represented and there should be some real garden layouts along each section").
//
// A DRAFT BESIDE `gardenPlan.ts` UNTIL HE HAS SAID YES TO ITS MAP: only the new pieces read it, and nothing of it is in any level. Then its numbers take the
// other file's place. What is not here (terrace, pagoda, great lake, bridge, gate, shrines, ronin) is unchanged and read from `GARDEN_PLAN`.
// Heights are the ones the palace was BUILT at (floor 68). x grows to the EAST, on his left as he walks in; z grows toward the gate. Written by the map's own
// script, so that map and game cannot drift apart.
import type { P2, Rect } from './gardenPlan';

export type GardenKind =
  | 'summerWood' | 'summer' | 'cedar' | 'red' | 'gold' | 'den' | 'ginkgo' | 'cherry' | 'trail' | 'wall' | 'great' | 'weeping' | 'pine' | 'giantPine' | 'bare' | 'elder';
/** a tree: x, z, its kind */
export type GardenTreeAt = readonly [x: number, z: number, kind: GardenKind];

export const GARDEN_BIG = {
  /** the whole garden inside its outer walls. South of z 853 it ends at x -28 in the west: the audience hall stands there */
  bounds: { x0: -57, z0: 833, x1: 84, z1: 897 } as Rect,
  hallCorner: { x: -28, z: 853 },
  /** THE BATTLE's GROUND, with the berserker's avenue; round it runs the edge */
  ground: { x0: -26, z0: 833, x1: 64, z1: 897 } as Rect,
  avenue: { x0: 64, z0: 861.5, x1: 74, z1: 872.5 } as Rect,
  open: { x0: 18, z0: 855, x1: 58.5, z1: 885 } as Rect,
  /** THE EDGE, something he sees: a garden wall on the ground's west and east side and along both sides of the avenue, `high` over the floor, its tiled top sheds
   *  him. `gates`: the middles of its round gates, `gateWide` clear and `gateHigh` high */
  edge: { high: 2.2, thick: 0.4, gates: [[-26, 858.5], [-26, 888], [64, 852], [64, 880]] as readonly P2[], gateWide: 3.2, gateHigh: 2.6 },
  /** THE BERSERKER's GATEHOUSE at the end of the avenue, forward of the outer wall: `x` its face, `half` half the gate's width, `head` its lintel; behind it the
   *  yard where six wait. Over the gate a WALL WALK for two archers, open to the garden only. `stair`: the player's way up, along the avenue's south wall, rising
   *  to the east; beside it that wall is as high as the walk's parapet */
  gatehouse: {
    x: 74, z: 867, half: 3, head: 71.9, front: { z0: 859, z1: 875 }, yard: { x0: 75.8, z0: 860, x1: 84, z1: 874 } as Rect,
    walk: { top: 72.5, x1: 77.5, z0: 861.5, z1: 872.5, archers: [[75, 865], [75, 869.5]] as readonly P2[] },
    stair: { x0: 66.2, x1: 72.7, z0: 861.7, z1: 863.5 },
  },
  descents: [
    { name: 'A', at: [-17, 897] as P2, into: '-z' },
    { name: 'B', at: [14, 897] as P2, into: '-z' },
    { name: 'C', at: [27, 897] as P2, into: '-z' },
    { name: 'D', at: [40, 897] as P2, into: '-z' },
    { name: 'E', at: [11, 833] as P2, into: '+z' },
    { name: 'F', at: [-14, 833] as P2, into: '+z' },
    { name: 'G', at: [58, 833] as P2, into: '+z' },
  ] as const,
  /** spring's lake: open water he wades, a small wooden bridge over it (`from`, `to`: its middle line's ends on the banks) */
  shallow: { x: 55.6, z: 890.2, rx: 6, rz: 4, bed: 67.2, surface: 67.85 },
  littleBridge: { from: [49.2, 888.4] as P2, to: [62, 891.8] as P2, wide: 1.6, crown: 0.35 },
  /** summer's stream, from the palace's brook under the south wall into a basin and on; still water, at most 0.4 m deep, the basin 0.5. `crossing`: stepping stones, from bank to bank */
  stream: { line: [[78, 833.5], [76.5, 839], [73.5, 846.5], [70.5, 852.5], [72, 858]] as readonly P2[], wide: 1.6, surface: 67.85, bed: 67.45, basin: { x: 73.5, z: 846.5, rx: 4, rz: 2.8, bed: 67.35 }, crossing: { from: [68.6, 852.4] as P2, to: [72.6, 852.7] as P2, stones: 5 } },
  /** winter's raked gravel (an oval in this rect) and the stones set in it: fifteen in five groups */
  gravel: { x0: -53, z0: 861, x1: -32, z1: 890 } as Rect,
  setRocks: [[[-48.6, 867.5], [-46.9, 868.6], [-47.9, 869.6]], [[-37.4, 866.2], [-36, 867]], [[-49.2, 880.2], [-47.8, 881.4], [-49.6, 882]], [[-37.6, 883.2], [-36.2, 884], [-38, 884.8], [-36.8, 885.4]], [[-43, 874.6], [-41.6, 875.4], [-43.4, 876]]] as readonly (readonly P2[])[],
  /** the seasons' middles; they run into each other over `blend` m */
  seasons: { summer: [56, 843] as P2, autumn: [-8, 845] as P2, spring: [62, 889] as P2, winter: [-20, 882] as P2, blend: 10 },
  /** THE TREES, each with its kind; only the lowest `trunk` m are solid. `kindWide`: how wide a crown of that kind is here, in m */
  trunk: 2.2,
  trees: {
    summer: [[21.8, 838, 'summerWood'], [17.6, 839, 'cedar'], [21.9, 843.4, 'summerWood'], [44, 846.2, 'summer'], [46.4, 837.6, 'cedar'], [52, 841.4, 'summerWood'], [50.8, 835.8, 'summerWood'], [61.4, 845.4, 'summerWood'], [66.4, 835.8, 'cedar'], [71.4, 840.2, 'summer'], [76.6, 842.6, 'summerWood'], [76.9, 850.2, 'summerWood'], [82.4, 835, 'cedar'], [82.4, 852.6, 'summerWood'], [70.8, 857, 'summerWood'], [78.8, 858, 'cedar'], [66.4, 858.6, 'summer']] as readonly GardenTreeAt[],
    autumn: [[-23.2, 836.2, 'red'], [-23.6, 842, 'gold'], [-23.4, 848, 'red'], [-14.4, 846.4, 'gold'], [-22.8, 854, 'red'], [-8.4, 834.8, 'ginkgo'], [14.6, 834.8, 'gold'], [-2.2, 834.8, 'ginkgo'], [-13.2, 854, 'red'], [20.6, 853.4, 'red'], [-30, 860.6, 'gold'], [-35, 855, 'den'], [16.6, 848.6, 'red']] as readonly GardenTreeAt[],
    spring: [[34, 893.6, 'trail'], [44.6, 894.6, 'cherry'], [47.6, 889.4, 'weeping'], [52.8, 885.8, 'wall'], [62, 895.2, 'trail'], [66.6, 895.2, 'cherry'], [71.4, 889, 'wall'], [82.2, 895, 'cherry'], [82.6, 884.6, 'great'], [75.8, 888.6, 'wall'], [76.4, 878.2, 'trail'], [68.6, 876, 'cherry'], [82.4, 877.4, 'trail']] as readonly GardenTreeAt[],
    winter: [[9.2, 889.6, 'pine'], [-8.4, 885.8, 'bare'], [-23.8, 866.4, 'pine'], [-23.9, 879, 'bare'], [-23.8, 894.2, 'pine'], [20.4, 893.6, 'pine'], [-28.6, 866, 'giantPine'], [-28.8, 881.5, 'bare'], [-36, 895.4, 'pine'], [-49, 895.9, 'giantPine'], [-52.6, 884, 'elder'], [-52.4, 864.6, 'bare'], [-43.6, 854, 'pine'], [-50, 854.2, 'giantPine'], [-28.8, 874, 'pine'], [6.8, 894.6, 'bare']] as readonly GardenTreeAt[],
  },
  kindWide: { summerWood: 8.5, summer: 7.3, cedar: 9, red: 7.7, gold: 7.7, den: 11, ginkgo: 6, cherry: 7.2, trail: 6.4, wall: 7.2, great: 11, weeping: 9, pine: 6.4, giantPine: 8, bare: 6, elder: 10 } as Record<GardenKind, number>,
  /** the weeping cherry leans over the lake toward here */
  weepingLeans: [52.5, 890.2] as P2,
  rocks: [[22.5, 860.9], [32.5, 863], [43.5, 861], [26, 871], [37, 872.5], [48.5, 869.5], [30.5, 881], [41, 881.6], [51.5, 861.5], [50.6, 878]] as readonly P2[],
  lanterns: [[24, 838.8], [43.6, 843.4], [24.8, 848.6], [39.4, 848], [12.6, 861.4], [1.2, 862.1], [9, 862.6], [1.2, 885.6], [9.2, 884.9], [-3.6, 887], [18.6, 844.2], [6.6, 835.8], [1, 835.7], [-10, 836.8], [-18.6, 840.6], [-22.2, 845.6], [-16.6, 850.6], [-18.8, 855.9], [-23.2, 861], [-28.8, 855.9], [-29.4, 888], [48.2, 851.6], [61, 852.8], [65.6, 849.8], [59.6, 880.6], [66.4, 878.2], [64.9, 892.6], [78, 880.6]] as readonly P2[],
  sidePathWide: 2,
  sidePaths: [
    [[36, 849], [43, 850.4], [50, 848], [57, 849.5], [64, 852], [67.5, 852], [70.5, 852.5], [77, 853.5], [81, 847], [80.5, 838], [72, 836.5], [67.5, 842], [67.5, 852]], // summer
    [[56, 872], [60.5, 877], [64, 880], [68, 880.5], [72, 884.5], [79, 883], [81, 889], [75, 893.6], [68, 891.5], [68, 880.5]], // spring
    [[60.5, 877], [62.3, 883], [62.6, 890.5]], // shore
    [[46, 886.5], [33, 887.6], [21, 886], [18.5, 877], [17.5, 866], [14, 858.8]], // north
    [[27.5, 854], [20.5, 849], [15.4, 843], [12.6, 838.6], [3, 837.6], [-5, 838.2], [-13, 840.8], [-19, 845], [-19.5, 851], [-15.5, 856], [-19, 858.6], [-26, 858.5], [-32, 857.5]], // autumn
    [[8.5, 859.8], [0, 860.3], [-12, 860.9], [-19.8, 864.4], [-22.6, 873], [-19.8, 883.4], [-10, 889.6], [0, 891.5]], // winter
    [[-32, 857.5], [-44, 856.8], [-54.6, 859], [-55, 874], [-54.5, 892], [-43, 893.4], [-31, 891.2], [-26, 888], [-19.8, 883.4]], // west
  ] as readonly (readonly P2[])[],
  /** bamboo along the walls, only drawn */
  bamboo: {
    summer: [{ x0: 44, z0: 833.6, x1: 49.6, z1: 835 }, { x0: 77, z0: 834, x1: 83.4, z1: 835.4 }, { x0: 82, z0: 844.6, x1: 83.6, z1: 851 }, { x0: 65.2, z0: 843.6, x1: 66.4, z1: 848.4 }, { x0: 76.4, z0: 855.4, x1: 83.2, z1: 857.2 }] as readonly Rect[],
    autumn: [{ x0: -25.4, z0: 834, x1: -24.4, z1: 846 }, { x0: -6.4, z0: 833.6, x1: 3.4, z1: 834.6 }] as readonly Rect[],
    spring: [{ x0: 48, z0: 895, x1: 60, z1: 896.4 }, { x0: 82.2, z0: 879.4, x1: 83.6, z1: 893 }, { x0: 69, z0: 895.4, x1: 80, z1: 896.4 }] as readonly Rect[],
    winter: [{ x0: -24.8, z0: 868, x1: -23.9, z1: 877 }, { x0: -13, z0: 895, x1: -9.6, z1: 896.4 }, { x0: 9.6, z0: 895, x1: 11, z1: 896.4 }, { x0: 17, z0: 895.2, x1: 24, z1: 896.4 }, { x0: -56.6, z0: 870, x1: -55.8, z1: 880 }, { x0: -46, z0: 895.2, x1: -39, z1: 896.4 }, { x0: -34, z0: 895.2, x1: -27, z1: 896.4 }] as readonly Rect[],
  },
} as const;
