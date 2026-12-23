// THE TEMPLE GARDEN, EVERY MEASURE (the user, 2026-12-23: "a proper japanese botanical garden", and "an epic fight location"; the map the Mechanics Lead
// has accepted). It replaces the temple's court on the same switch, `TEMPLE_COURT_ON`. Heights are the ones the palace was BUILT at (floor 68): the new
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

  /** THE LAKE: open water, 1.5 to 2 m deep in the middle (`deep`: that part of each radius), the bank a slope he walks out on everywhere */
  lake: { x: -3, z: 873, rx: 17.5, rz: 9.6, deep: 0.68, bed: 66.3, surface: 67.8 },
  /** the shallow pond near the way in: waded everywhere, 0.6 to 0.75 m (an enemy refuses more than 0.9) */
  shallow: { x: 50.5, z: 845, rx: 7.5, rz: 4.6, bed: 67.2, surface: 67.85 },
  /** the red arched bridge over the lake, the ronin's: along z, `crown` over the floor in its middle */
  bridge: { x0: 3, x1: 7, z0: 862, z1: 884.5, crown: 1.6 },

  /** THE OPEN GROUND: nothing taller than his knee but the cover rocks; exactly 15 m from the entrance shrine */
  open: { x0: 19, z0: 854.5, x1: 59, z1: 885 } as Rect,
  /** where the sorceress fights once she is down */
  duel: { x0: 11.5, z0: 852.5, x1: 27.5, z1: 865.5 } as Rect,

  /** WHERE THE WAVES COME DOWN: the point on the wall's garden face; `into`: the way they face. `descentClear` m to either side and `descentDeep` m into the garden stay empty */
  descents: [
    { name: 'A', at: [61.5, 857] as P2, into: '-x' }, { name: 'B', at: [61.5, 877] as P2, into: '-x' }, { name: 'C', at: [61.5, 889] as P2, into: '-x' },
    { name: 'D', at: [20, 897] as P2, into: '-z' }, { name: 'E', at: [35, 897] as P2, into: '-z' }, { name: 'F', at: [50, 897] as P2, into: '-z' },
  ] as const,
  descentClear: 2.5,
  descentDeep: 8,
  /** the berserker's gate in the east wall: 5 m wide, a closed recess behind its doors */
  berserkerGate: { x: 61.5, z: 867, half: 2.5, head: 72.5 },

  shrines: { entrance: [35.3, 839.5] as P2, behindTheGate: [0, 913] as P2 },

  // ------------------------------------------------------------------ MAY STILL MOVE
  /** the main path's middle line, from gate 3 over the bridge to the gate; 3 m wide */
  path: [[32, 837], [33, 843], [30, 849], [23, 854.5], [15, 857.5], [8.5, 859.5], [5, 862], [5, 884.5], [3.5, 888.5], [0, 891.5], [0, 895]] as readonly P2[],
  pathWide: 3,
  sidePathWide: 2,
  sidePaths: [
    [[31, 848], [38, 849.5], [45, 851], [56, 853]],
    [[15, 857.5], [18.5, 866], [19, 877], [12, 887.5], [3.5, 888.5]],
    [[9, 859.8], [0, 860], [-12, 859.5], [-22, 862], [-24, 873], [-20, 885.5], [-8, 890], [0, 891.5]],
    [[-12, 859.5], [-14, 850], [-11, 840], [2, 838], [14, 841], [23, 846], [30, 849]],
  ] as readonly (readonly P2[])[],
  /** COVER from the tower's fire: 2.3 m high, about 3 by 2 m, their tops shed him */
  rocks: [[22, 859], [32.5, 862], [43.5, 860], [26, 870], [37, 872], [48, 870.5], [31, 881], [42, 882.5], [55, 861.5], [53.5, 881.2]] as readonly P2[],
  /** low stones at the water, under his knee */
  stones: [[-20, 870], [-9, 884.5], [12, 865], [44, 848.5], [56.5, 848.5]] as readonly P2[],
  /** no tree he could climb stands nearer than this to a wall */
  treesFromWalls: 12,
  cherries: [[-13.8, 859.8], [-13.6, 846.2], [-10.5, 884.8], [16.8, 883.6], [18, 877.5], [18.3, 870.3], [13.2, 845.2], [36.5, 850.9], [41.3, 847.5], [48.8, 851.2], [27.5, 885], [45.5, 885]] as readonly P2[],
  pines: [[-15.8, 853], [12.8, 884.6], [41.5, 851.2]] as readonly P2[],
  lanterns: [[35.4, 844.6], [27, 848.7], [19, 858.6], [12.5, 861.3], [1.6, 861.7], [8.8, 862.2], [2, 885.6], [8.2, 885.6], [-3.5, 890.5], [29.6, 839.2]] as readonly P2[],
  /** bamboo, only drawn, no solids: groves along the walls with gaps between them; none within a descent's or a gate's clear ground */
  bamboo: [
    { x0: -27.3, z0: 834, x1: -23.5, z1: 858 }, { x0: -27.3, z0: 862, x1: -24.8, z1: 878 }, { x0: -27.3, z0: 881, x1: -23, z1: 896.4 }, { x0: -21, z0: 893.5, x1: -12, z1: 896.4 },
    { x0: 39, z0: 833.8, x1: 60.3, z1: 838 }, { x0: 58, z0: 839, x1: 60.8, z1: 851 }, { x0: -20, z0: 833.6, x1: 24, z1: 835.6 }, // (the north wall's foot, between its descents)
    { x0: 10.5, z0: 893.5, x1: 16.5, z1: 896.4 }, { x0: 24.5, z0: 893.8, x1: 30.5, z1: 896.4 }, { x0: 39.5, z0: 893.8, x1: 45.5, z1: 896.4 }, { x0: 54.5, z0: 893.4, x1: 60.8, z1: 896.4 },
    // (the east wall's, between its descents and the berserker's gate)
    { x0: 58.3, z0: 860.2, x1: 60.8, z1: 863.8 }, { x0: 58.3, z0: 870.2, x1: 60.8, z1: 873.8 }, { x0: 58.3, z0: 880.2, x1: 60.8, z1: 885.8 },
  ] as readonly Rect[],
} as const;
