// THE TEMPLE GARDEN, EVERY MEASURE (the user, 2026-12-23: "a proper japanese botanical garden", "an epic fight location", and "all seasons are in one corner
// respectively"). It replaces the temple's court on the same switch, `TEMPLE_COURT_ON`. Heights are the ones the palace was BUILT at (floor 68): the new
// valley lifts the finished level by `palaceLift(level)`. x grows to the EAST, on his left as he walks in; z grows toward the gate.
//
// Numbers and lists only, nothing imported: World Terrain's ground, the walls, the pagoda, the building blocks and the drawing all read them here, and a
// thing moves by its own line. MAY STILL MOVE after the user has seen the paintings: paths, plants, rocks, lanterns and the ponds' banks.
export type Rect = { x0: number; z0: number; x1: number; z1: number };
export type P2 = readonly [x: number, z: number];

export const GARDEN_PLAN = {
  floor: 68,
  /** the ground inside its walls. (The old court: x -28 … 42, z 836.5 … 897.) The east wall's face is the palace's old wall's, x 61.5 (`GARDEN.east`) */
  bounds: { x0: -28, z0: 833, x1: 61.5, z1: 897 },
  /** gate 3's passage (x 30 … 34) opens here, at the floor's height: he comes in without a step */
  wayIn: [32, 837] as P2,
  /** the temple's gate, unchanged, on the axis x 0 */
  gate: { x0: -5, x1: 5, z: 895 },

  /** the pagoda's middle, free on every side: balcony x -9.4 … 9.4, z 842 … 858. 39 m from the inner wall, and that is the least */
  pagoda: [0, 850] as P2,

  /** THE GREAT LAKE, FROZEN: its ice is plain ground (no water anywhere, nobody falls through, everybody may fight on it), `ice` high; the banks slope down to it
   *  so that he walks in and out everywhere. Under the bridge's crown there are 2.4 m */
  lake: { x: -3, z: 873, rx: 17.5, rz: 9.6, ice: 66.9 },
  /** the spring corner's small lake: open water, waded everywhere, 0.6 to 0.75 m (an enemy refuses more than 0.9) */
  shallow: { x: 53.2, z: 890, rx: 6.6, rz: 4.5, bed: 67.2, surface: 67.85 },
  /** THE TERRACE he comes in over, a place to look: from gate 3 straight up `up`, then `floor` high (NOT DEEP: with the chase camera behind him a deep one hides the garden), then broad steps down into the garden. Outside the battle's
   *  ground, whose edge runs along its foot. `view`: where the first look is taken from, 28 degrees to the right of north */
  terrace: { top: 70.4, up: { x0: 28, z0: 836.5, x1: 36, z1: 840 }, floor: { x0: 25, z0: 840, x1: 42, z1: 844.5 }, down: { x0: 26, z0: 844.5, x1: 38, z1: 848.5 }, steps: 8, view: [35, 843.4] as P2 },
  /** THE FOUR SEASONS, each round its corner's point; they run into each other over about ten metres, nowhere in a straight line */
  seasons: { summer: [44, 843] as P2, autumn: [-10, 847] as P2, spring: [53, 888] as P2, winter: [-4, 885] as P2, blend: 10 },
  /** the red arched bridge over the lake, the ronin's: along z, `crown` over the floor in its middle */
  bridge: { x0: 3, x1: 7, z0: 862, z1: 884.5, crown: 1.6 },

  /** THE OPEN GROUND: nothing taller than his knee but the cover rocks */
  open: { x0: 18, z0: 855, x1: 58.5, z1: 885 } as Rect,
  /** where the sorceress fights once she is down */
  duel: { x0: 11.5, z0: 852.5, x1: 27.5, z1: 865.5 } as Rect,

  /** WHERE THE WAVES COME DOWN: the point on the wall's garden face; `into`: the way they face. `descentClear` m to either side and `descentDeep` m into the garden stay empty */
  descents: [
    { name: 'A', at: [61.5, 849] as P2, into: '-x' }, { name: 'B', at: [61.5, 875.5] as P2, into: '-x' }, { name: 'C', at: [61.5, 881.5] as P2, into: '-x' },
    { name: 'D', at: [16.5, 897] as P2, into: '-z' }, { name: 'E', at: [28.5, 897] as P2, into: '-z' }, { name: 'F', at: [40.5, 897] as P2, into: '-z' },
  ] as const,
  descentClear: 2.5,
  descentDeep: 8,
  /** THE BERSERKER's GATE in the east wall: he comes out of it with six behind him (the Mechanics Lead). `half`: half its width; `yard`: the closed room behind the
   *  doors where they wait. Over it a WALL WALK for two archers, set back into the wall like an alcove: open to the garden only, the wall's own stone at its back and
   *  at both ends, so that nobody runs from it straight along the wall toward the inner wall. `stair`: the player's way up, along the wall's face from the
   *  south to a landing beside the walk */
  berserkerGate: {
    x: 61.5, z: 867, half: 3, head: 71.9, yard: { x1: 73, z0: 862, z1: 872 },
    walk: { top: 72.5, x1: 65, z0: 862, z1: 872, archers: [[62.6, 865], [62.6, 869.5]] as readonly P2[] },
    stair: { x0: 59.3, z0: 855.5, z1: 862, landing: 864 },
  },
  /** buttresses on the east wall's face north of that gate, full height, their tops shedding: no plain run longer than 8 m is left toward the inner wall */
  buttresses: { deep: 0.5, wide: 1, z: [878.5, 885, 891] as readonly number[] },
  /** the ronin on the ice, where the bridge doesn't hide him from the terrace */
  ronin: [-8, 868] as P2,
  /** act 3's sorcerer warps in here: in view from the open ground's middle, 22 m from it */
  sorcererPost: [27.5, 888] as P2,
  /** act 4's wisps rise here, at the lake's edge, at least 5 m from one another and in view from the duel's ground */
  wispsRise: [[8.9, 864.6], [13.2, 867.2], [16.4, 872], [15, 877.4]] as readonly P2[],

  shrines: { entrance: [39.2, 842] as P2, behindTheGate: [0, 913] as P2 },

  // ------------------------------------------------------------------ MAY STILL MOVE
  /** the main path's middle line, from gate 3 over the bridge to the gate; 3 m wide */
  path: [[32, 836.5], [32, 840], [32, 844.5], [31.5, 848.5], [27.5, 854], [21, 857.2], [14, 858.8], [8.5, 859.8], [5, 862], [5, 884.5], [3.5, 888.5], [0, 891.5], [0, 895]] as readonly P2[],
  pathWide: 3,
  sidePathWide: 2,
  sidePaths: [
    [[36, 849], [43, 851.5], [50.5, 852], [56, 850.5]],
    [[14, 858.8], [18, 866.5], [18.5, 877], [20, 885.5], [33, 887.5], [42.5, 886], [48.5, 884.2]],
    [[8.5, 859.8], [0, 860.2], [-12, 860], [-21.5, 863], [-23.6, 873], [-20, 885.6], [-8, 889.4], [0, 891.5]],
    [[-12, 860], [-13, 850], [-11, 840], [2, 839.4], [14, 842.5], [20, 848.5], [27.5, 854]],
  ] as readonly (readonly P2[])[],
  /** COVER from the tower's fire: 2.3 m high, about 3 by 2 m, their tops shed him */
  rocks: [[22.5, 860.5], [32.5, 863], [43.5, 861], [26, 871], [37, 872.5], [48.5, 869.5], [30.5, 881.5], [41, 882], [51, 861.5], [50.8, 877.8]] as readonly P2[],
  /** low stones at the water, under his knee */
  stones: [[-22.5, 868.5], [-8, 884.8], [14.5, 866.6], [45.6, 888.4], [51, 885]] as readonly P2[],
  /** THE TREES, by season: summer full and green, autumn red and golden maples, spring cherries in blossom without snow, winter pines (first, third, ...) and cherries
   *  under snow in turn. ONLY THE LOWEST `trunk` M OF A TREE ARE SOLID, a column whose top sheds him, as a lantern's does: so no tree helps him up a wall, and they
   *  may stand anywhere but in a descent's clear ground, on a path or on the open ground */
  trunk: 2.2,
  trees: {
    summer: [[21.5, 837.6], [17.2, 842.6], [46.4, 837.4], [47.2, 844.4], [53.5, 838], [57.6, 843.2], [40.8, 847.6], [22.6, 842.6]] as readonly P2[],
    autumn: [[-22, 837.4], [-25, 845], [-21.5, 851.8], [-12.5, 837.2], [-2.5, 836.6], [7.5, 837], [-14.6, 846.4], [-14.8, 857.4], [-24.4, 859], [13.4, 846.4]] as readonly P2[],
    spring: [[44.4, 888.6], [46, 894.8], [59.3, 886.2], [60, 895], [34.6, 893.2], [45.4, 887]] as readonly P2[],
    winter: [[12.8, 885.2], [-10.8, 885.6], [-18.5, 889.4], [-24.6, 882.4], [-25.6, 870], [10.9, 893.2], [22.4, 893.6], [-23.4, 893.8]] as readonly P2[],
  },
  lanterns: [[24.6, 840.4], [43.6, 846], [25.4, 848], [38.6, 848], [19, 861], [1.6, 861.7], [8.8, 862.2], [1.6, 885.2], [8.8, 885.2], [-4.2, 888.4], [47.2, 887.4], [12.2, 848.8]] as readonly P2[],
  /** bamboo, only drawn, no solids, in its season's dress; none within a descent's or a gate's clear ground */
  bamboo: {
    summer: [{ x0: 43, z0: 833.6, x1: 60.8, z1: 835.6 }, { x0: 58.9, z0: 836.2, x1: 60.9, z1: 841.5 }, { x0: 10, z0: 833.6, x1: 27, z1: 835.4 }, { x0: 55.2, z0: 844.6, x1: 60.6, z1: 846 }] as readonly Rect[],
    autumn: [{ x0: -27.4, z0: 834, x1: -25.6, z1: 843 }, { x0: -27.4, z0: 847, x1: -25.8, z1: 857 }] as readonly Rect[],
    spring: [{ x0: 36, z0: 893.8, x1: 37.8, z1: 896.4 }, { x0: 56.6, z0: 872.3, x1: 60.8, z1: 872.8 }] as readonly Rect[],
    winter: [{ x0: -27.4, z0: 862, x1: -25.8, z1: 868 }, { x0: -27.4, z0: 873, x1: -25.8, z1: 880 }, { x0: -21, z0: 894, x1: -10.5, z1: 896.4 }, { x0: 10.5, z0: 894.8, x1: 13.6, z1: 896.4 }, { x0: 23.2, z0: 895, x1: 25.6, z1: 896.4 }] as readonly Rect[],
  },
} as const;
