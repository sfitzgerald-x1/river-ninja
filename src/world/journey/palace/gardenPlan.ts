// THE TEMPLE GARDEN, EVERY MEASURE (the user, 2026-12-23: "a proper japanese botanical garden", "an epic fight location", and "all seasons are in one corner
// respectively", then bigger, "every tree should be represented", "denser trees"). It replaces the temple's court on the same switch, `TEMPLE_COURT_ON`. Heights are the ones the palace was BUILT at (floor 68): the new
// valley lifts the finished level by `palaceLift(level)`. x grows to the EAST, on his left as he walks in; z grows toward the gate.
//
// Numbers and lists only, nothing imported: World Terrain's ground, the walls, the pagoda, the building blocks and the drawing all read them here, and a
// thing moves by its own line. MAY STILL MOVE after the user has seen the paintings: paths, plants, rocks, lanterns and the ponds' banks.
export type Rect = { x0: number; z0: number; x1: number; z1: number };
export type P2 = readonly [x: number, z: number];

export type GardenKind =
  | 'summerWood' | 'summer' | 'cedar' | 'red' | 'gold' | 'den' | 'ginkgo' | 'cherry' | 'trail' | 'wall' | 'great' | 'weeping' | 'pine' | 'giantPine' | 'bare' | 'elder';
/** a tree: x, z, its kind */
export type GardenTreeAt = readonly [x: number, z: number, kind: GardenKind];

/** a stretch of the edge wall he may run along */
export interface EdgeRun { along: 'x' | 'z'; line: number; from: number; to: number; side: '+x' | '-x' | '+z' | '-z' }

export const GARDEN_PLAN = {
  floor: 68,
  /** the whole garden inside its outer walls. South of z 853 it ends at x -28 in the west: the audience hall stands there */
  bounds: { x0: -57, z0: 833, x1: 112, z1: 897 } as Rect,
  hallCorner: { x: -28, z: 853 },
  /** THE BATTLE's GROUND, with the berserker's avenue; round it runs the edge */
  ground: { x0: -26, z0: 833, x1: 64, z1: 897 } as Rect,
  avenue: { x0: 64, z0: 861.5, x1: 74, z1: 872.5 } as Rect,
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
  shallow: { x: 55.6, z: 890.2, rx: 6, rz: 4, bed: 67.2, surface: 67.85 },
  littleBridge: { from: [49.2, 888.4] as P2, to: [62, 891.8] as P2, wide: 1.6, crown: 0.1 },
  /** summer's stream, from the palace's brook under the south wall into a basin and on; still water, at most 0.4 m deep, the basin 0.5. `crossing`: stepping stones, from bank to bank */
  stream: { line: [[78, 833.5], [76.5, 839], [73.5, 846.5], [70.5, 852.5], [72, 858]] as readonly P2[], wide: 3.6, surface: 67.85, bed: 67.45, basin: { x: 73.5, z: 846.5, rx: 4, rz: 2.8, bed: 67.35 }, crossing: { from: [67.5, 852.3] as P2, to: [73.5, 852.8] as P2, stones: 7 } },
  /** winter's raked gravel (an oval in this rect) and the stones set in it: fifteen in five groups */
  gravel: { x0: -50, z0: 859.5, x1: -26, z1: 888.5 } as Rect,
  setRocks: [[[-45.8, 865.9], [-44.1, 867], [-45.1, 868]], [[-34.1, 865.2], [-32.7, 866]], [[-45.7, 879.6], [-44.3, 880.8], [-46.1, 881.4]], [[-34.2, 881.6], [-32.8, 882.4], [-34.6, 883.2], [-33.4, 883.8]], [[-39.3, 874.3], [-37.9, 875.1], [-39.7, 875.7]]] as readonly (readonly P2[])[],
  /** THE WAY IN, from slightly above (the user, 24 Dec: the old terrace "can go, its not useful and looks strange"): in the lane, right before gate 3, a few steps `up`; through
   *  its passage and out onto a landing (`floor`) as high as they lead; from there broad steps `down` into the garden. No rail anywhere: he may leap off its sides.
   *  The landing is 7 m deep, so that the camera behind him is out of the passage when he stands at its edge.
   *  Nothing of it stands south of z 828 (the palace owner's condition). Outside every fight's ground. `view`: where the first look is taken from */
  terrace: { top: 69.5, up: { x0: 30, z0: 828, x1: 34, z1: 831.5 }, passage: { x0: 30, z0: 831.5, x1: 34, z1: 836.5 }, floor: { x0: 26, z0: 836.5, x1: 38, z1: 843.5 }, down: { x0: 26, z0: 843.5, x1: 38, z1: 851 }, steps: 6, view: [32, 843] as P2 },
  /** THE FOUR SEASONS, each round its corner's point; they run into each other over about ten metres, nowhere in a straight line */
  seasons: { summer: [66, 843] as P2, autumn: [-6, 845] as P2, spring: [72, 888] as P2, winter: [-28, 880] as P2, blend: 10 },
  /** the red arched bridge over the lake, the ronin's: along z, `crown` over the floor in its middle */
  bridge: { x0: 3, x1: 7, z0: 862, z1: 884.5, crown: 1.6 },

  /** THE OPEN GROUND: nothing taller than his knee but the cover rocks */
  open: { x0: 16, z0: 855, x1: 47, z1: 885 } as Rect,
  /** where the sorceress fights once she is down */
  duel: { x0: 11.5, z0: 852.5, x1: 27.5, z1: 865.5 } as Rect,

  /** THE MARK in the garden's middle: nothing wakes until his feet are on it (the user: "Once you enter the center of the garden the first enemy group should appear") */
  mark: { x0: 24, z0: 861, x1: 38, z1: 875 } as Rect,
  /** THE GROUND OF EACH GROUP's FIGHT: the garden's middle and its own quarter. THE EDGE LIES WHERE THE SEASON CHANGES UNDER HIS FEET (the Mechanics Lead): read off the drawn field, in boxes
   *  4 m deep, and held against it by `gardenGrounds.test.ts` (render/world). Spring's has the berserker's gatehouse with it, autumn's 4 m more at its second descent */
  grounds: {
    1: [{ x0: 15, z0: 853, x1: 47, z1: 865 }, { x0: 64, z0: 857, x1: 86, z1: 865 }, { x0: 15, z0: 865, x1: 112, z1: 885 }, { x0: 25, z0: 885, x1: 112, z1: 897 }], // spring
    2: [{ x0: 20, z0: 833, x1: 112, z1: 849 }, { x0: 24, z0: 849, x1: 112, z1: 853 }, { x0: 15, z0: 853, x1: 112, z1: 861 }, { x0: 15, z0: 861, x1: 66, z1: 865 }, { x0: 81, z0: 861, x1: 112, z1: 865 }, { x0: 15, z0: 865, x1: 58, z1: 869 }, { x0: 87, z0: 865, x1: 112, z1: 869 }, { x0: 15, z0: 869, x1: 47, z1: 885 }], // summer
    3: [{ x0: -27, z0: 833, x1: 20, z1: 849 }, { x0: -27, z0: 849, x1: 24, z1: 853 }, { x0: -39, z0: 853, x1: 47, z1: 857 }, { x0: -33, z0: 857, x1: 47, z1: 861 }, { x0: -29, z0: 861, x1: -17, z1: 865 }, { x0: 5, z0: 861, x1: 47, z1: 865 }, { x0: 15, z0: 865, x1: 47, z1: 885 }, { x0: 20, z0: 833, x1: 24, z1: 849 }], // autumn
    4: [{ x0: -57, z0: 853, x1: -38, z1: 857 }, { x0: 15, z0: 853, x1: 47, z1: 861 }, { x0: -57, z0: 857, x1: -32, z1: 861 }, { x0: -57, z0: 861, x1: -29, z1: 865 }, { x0: -24, z0: 861, x1: 47, z1: 865 }, { x0: -57, z0: 865, x1: 47, z1: 885 }, { x0: -57, z0: 885, x1: 25, z1: 897 }], // winter
  } as Record<1 | 2 | 3 | 4, readonly Rect[]>,

  /** WHERE THE WAVES COME DOWN: the point on the wall's garden face; `into`: the way they face. `descentClear` m to either side and `descentDeep` m into the garden stay empty */
  descents: [
    { name: 'S1', group: 2, at: [50.5, 833] as P2, into: '+z' },
    { name: 'S2', group: 2, at: [55.5, 833] as P2, into: '+z' },
    { name: 'A1', group: 3, at: [4, 833] as P2, into: '+z' },
    { name: 'A2', group: 3, at: [21.3, 833] as P2, into: '+z' },
    { name: 'W1', group: 4, at: [-17, 897] as P2, into: '-z' },
    { name: 'W2', group: 4, at: [-57, 881.6] as P2, into: '+x' },
  ] as const,
  descentClear: 2.5,
  descentDeep: 8,
  /** THE BERSERKER's GATEHOUSE at the end of the avenue, standing free, the garden goes on behind it: `x` its face, `half` half the gate's width, `head` its lintel, `back` the outer face of its back wall; behind the gate the
   *  yard where six wait. Over the gate a WALL WALK for two archers, open to the garden only. `stair`: the player's way up, along the avenue's south wall, rising
   *  to the east; beside it that wall is as high as the walk's parapet */
  berserkerGate: {
    x: 74, z: 867, half: 3, head: 71.9, front: { z0: 859, z1: 875 }, back: 85.6, yard: { x0: 75.8, z0: 860, x1: 84, z1: 874 } as Rect,
    walk: { top: 72.5, x1: 77.5, z0: 861.5, z1: 872.5, archers: [[75, 865], [75, 869.5]] as readonly P2[] },
    stair: { x0: 66.2, x1: 72.7, z0: 861.7, z1: 863.5 },
  },
  /** piers on the outer walls in the east and in the west, full height, their tops shedding: no plain run longer than 8 m is left toward the inner wall. Each begins
   *  at its z */
  buttresses: { deep: 0.5, wide: 1, east: [841, 849, 857, 865, 873, 881, 889] as readonly number[], west: [861, 885, 893] as readonly number[] },
  /** THE EDGE, something he sees: a garden wall on the ground's west and east side and along both sides of the avenue, `high` over the floor, its tiled top sheds
   *  him. `gates`: the middles of its round gates, `gateWide` clear and `gateHigh` high */
  edge: { high: 2.2, thick: 0.4, gates: [] as readonly P2[], gateWide: 3.2, gateHigh: 2.6,
    /** WHERE HE MAY RUN ALONG IT, on the battle's side alone (`side`: that face): `line` the wall's middle, `from` … `to` along it. Everywhere else it is closed, its
     *  outer face too. The last two run toward the temple's wall: from a run and a kick along them, beside a launched archer, 4.2 m are left under that wall's top (the
     *  Movement Audit, 24 Dec; the Mechanics Lead asks for 3.6) */
    runs: [] as readonly EdgeRun[] },
  /** the ronin on the ice, where the bridge doesn't hide him from the terrace */
  ronin: [-8, 869.2] as P2,
  /** act 3's sorcerer warps in here: in view from the open ground's middle, 22 m from it */
  sorcererPost: [27.5, 888] as P2,
  /** act 4's wisps rise here, at the lake's edge, at least 5 m from one another and in view from the duel's ground */
  wispsRise: [[8.9, 864.6], [13.2, 867.2], [16.4, 872], [15, 877.4]] as readonly P2[],

  /** THE DOORS OF SUMMER, AUTUMN AND WINTER (spring's is the berserker's gatehouse): `at` the middle of the face, `half` half the clear opening and `high` its height, the house `wide`
   *  along the outer wall and `deep` into the garden */
  doors: { half: 3, high: 3.9, wide: 9, deep: 4.5, places: [{ group: 2, at: [43.5, 837.5], into: '+z' }, { group: 3, at: [14, 837.5], into: '+z' }, { group: 4, at: [-52.5, 873], into: '+x' }] as readonly { group: 2 | 3 | 4; at: P2; into: '+z' | '+x' }[] },
  /** two blocks flush with the edge of the pagoda's balcony, for in a gap of 0.6 m he was held (its floor is 4.77 m up): west of it and at its south-east corner */
  pagodaSteps: { high: 2.6, at: [{ x0: -10.6, z0: 853, x1: -9.4, z1: 854.4 }, { x0: 9.4, z0: 843.4, x1: 10.6, z1: 844.8 }] as readonly Rect[] },
  /** SPRING's RAISED PATH among the cherry crowns, a zigzag of level planks, a closed loop: `top` its floor, `thick` its planks. Neighbours share 3 m or more, so that
   *  everybody gets round. `door`: where it joins the walk over the berserker's gate, at the same height. HOW NEAR IT MAY COME TO THE TEMPLE's WALL IS FLOWN, not reckoned */
  walk: {
    top: 72.5, thick: 0.35, rail: { high: 0.7, thick: 0.2 },
    decks: [{ x0: 73.9, z0: 875, x1: 77.9, z1: 888 }, { x0: 64, z0: 884, x1: 73.9, z1: 888 }, { x0: 54, z0: 885, x1: 64, z1: 889 }, { x0: 50, z0: 875, x1: 54, z1: 889 }, { x0: 54, z0: 874, x1: 64, z1: 878 }, { x0: 64, z0: 875, x1: 73.9, z1: 879 }] as readonly Rect[],
    stairs: [{ name: "the raised path's west stair", rect: { x0: 42.2, z0: 879, x1: 50, z1: 882 }, rises: '+x' }, { name: "the raised path's garden stair", rect: { x0: 77.9, z0: 880, x1: 85.7, z1: 883 }, rises: '-x' }] as readonly { name: string; rect: Rect; rises: '+x' | '-x' }[],
    door: { x0: 74.25, z0: 872.5, x1: 77.5, z1: 875 } as Rect,
  },
  /** SUMMER's RUINED TOWER, round: `r` its outer half width, `breach` its open side toward the garden's middle, in degrees (0 east, 90 north). `floor`: the upper one, over the
   *  half east of `x0`. `high`: the wall's highest place (degrees), falling to `low` over `fall` degrees; `ragged`: what is broken off or left over, box by box */
  ruin: {
    at: [59, 846.5] as P2, r: 8.5, wall: 1.1, breach: [100, 232] as readonly [number, number],
    floor: { x0: 60, top: 72.5, thick: 0.4 }, high: { top: 8.2, low: 5.2, at: 315, fall: 125 }, ragged: [0.25, -0.3, 0.1, -0.15, 0.3, -0.25, 0] as readonly number[],
    stair: { x0: 54.7, z0: 840, x1: 62.2, z1: 843 } as Rect, rubble: { x0: 60, z0: 855, x1: 63, z1: 862.6 } as Rect,
    /** the sides on which broken stones lead up its outside, and the block that has fallen before the upper floor's edge */
    climbs: [0, 270] as readonly (0 | 270)[], fallen: { x0: 57.8, z0: 850.6, x1: 59.4, z1: 852, high: 2 },
  },

  /** winter's wraith rises here: round the lake and the sand, 8 m or more apart, one of them always before him */
  graves: [[-23, 866.5], [-22.5, 880], [-12, 888], [11, 886], [16.5, 872], [-31, 890]] as readonly P2[],

  shrines: { entrance: [36.4, 841.2] as P2, behindTheGate: [0, 913] as P2 },

  // ------------------------------------------------------------------ MAY STILL MOVE
  /** the main path's middle line, from gate 3 over the bridge to the gate; 3 m wide */
  path: [[32, 836.5], [32, 840], [32, 844.5], [31.5, 848.5], [27.5, 854], [21, 857.2], [14, 858.8], [8.5, 859.8], [5, 862], [5, 884.5], [3.5, 888.5], [0, 891.5], [0, 895]] as readonly P2[],
  pathWide: 3,
  sidePathWide: 2,
  sidePaths: [
    [[68, 858.6], [67.5, 852.3], [70.5, 852.5], [79, 854.5], [90, 855.5], [100, 858], [105.5, 850], [103, 840.5], [93, 838.8], [84, 843.5], [78.5, 841.6]], // summer
    [[87, 881.5], [95, 881.5], [104.5, 878], [107, 887], [100, 892.2], [89, 889.4], [79, 892.4], [70, 891.4]], // spring
    [[104.5, 878], [101.5, 868], [100, 858]], // east
    [[41, 880.5], [41.5, 884], [46, 886.5]], // to the raised walk's stair
    [[46, 886.5], [33, 887.6], [21, 886], [18.5, 877], [17.5, 866], [14, 858.8]], // north
    [[27.5, 854], [20.5, 849], [15.4, 843], [12.6, 838.6], [3, 837.6], [-5, 838.2], [-13, 840.8], [-19, 845], [-19.5, 851], [-15.5, 856], [-19, 858.6], [-26, 858.5], [-32, 857.5]], // autumn
    [[8.5, 859.8], [0, 860.3], [-12, 860.9], [-19.8, 864.4], [-22.6, 873], [-19.8, 883.4], [-10, 889.6], [0, 891.5]], // winter
    [[-32, 857.5], [-44, 856.8], [-51.4, 859.5], [-51.6, 873], [-51, 887], [-43, 893.4], [-31, 891.6], [-25, 888], [-19.8, 883.4]], // west
    [[36, 849], [43, 849.6], [50.6, 848.6]], // into the ruin
  ] as readonly (readonly P2[])[],
  /** which of them is stepping stones in moss, flush with the ground, with no paving drawn between them: summer's outer way (its number in `sidePaths`) */
  steppingPaths: [0] as readonly number[],
  /** COVER from the tower's fire: 2.3 m high, about 3 by 2 m, their tops shed him */
  rocks: [[22.5, 860.9], [32.5, 863], [43.5, 861], [26, 871], [37, 872.5], [48.5, 869.5], [30.5, 881], [51.5, 861.5]] as readonly P2[],
  /** low stones at the water, under his knee */
  stones: [[-19.2, 868.4], [-8, 884.8], [14.5, 866.6]] as readonly P2[],
  /** THE TREES, each with its kind: groves in every corner, a belt along every wall, single ones by water and path. No blossom in winter. In the battle's ground
   *  trunks stand 3.7 m apart or more: every enemy gets through. ONLY THE LOWEST `trunk` M OF A TREE ARE SOLID, a column whose top sheds him, as a lantern's does:
   *  so no tree helps him up a wall. `kindWide`: how wide a crown of that kind is here, in m */
  trunk: 2.2,
  trees: {
    summer: [[21.9, 843.4, 'summerWood'], [66.4, 835.8, 'cedar'], [76.9, 850.2, 'summerWood'], [82.4, 835, 'cedar'], [78.8, 857.3, 'cedar'], [65.4, 858.2, 'summer'], [90.3, 834.6, 'summerWood'], [101.6, 834.9, 'summerWood'], [109.9, 834.9, 'cedar'], [110.2, 845.3, 'summerWood'], [109.9, 855.7, 'summerWood'], [109.9, 860.9, 'summerWood'], [106.5, 840.3, 'cedar'], [91.9, 842.7, 'summerWood'], [98.1, 842.2, 'summerWood'], [88.9, 859.3, 'summerWood'], [100.7, 847.3, 'summerWood'], [97.8, 863, 'summerWood'], [84, 849.3, 'summerWood'], [88, 866.3, 'summerWood'], [94.7, 849.5, 'summerWood'], [89.6, 848.6, 'summerWood'], [91.3, 853.5, 'summerWood'], [98.3, 854.5, 'summerWood'], [70.6, 843.1, 'cedar'], [87, 839.2, 'summerWood'], [94.3, 859.3, 'summerWood']] as readonly GardenTreeAt[],
    autumn: [[-12.4, 835.4, 'red'], [-23.2, 836.2, 'red'], [-23.6, 842, 'gold'], [-23.4, 848, 'red'], [-14.4, 846.4, 'gold'], [-22.8, 854, 'red'], [-8.4, 834.8, 'ginkgo'], [-2.2, 834.8, 'ginkgo'], [-30, 860.6, 'gold'], [-35, 855, 'den'], [-19.2, 836.2, 'ginkgo'], [-20.2, 842.6, 'gold'], [-17.2, 849.1, 'gold'], [-30.6, 855.3, 'ginkgo'], [-26.1, 838.3, 'ginkgo'], [-26.2, 845.1, 'red'], [-26.4, 851, 'red']] as readonly GardenTreeAt[],
    spring: [[57.6, 881.4, 'cherry'], [63.6, 881.2, 'trail'], [69.4, 881.6, 'cherry'], [48, 884.2, 'trail'], [34, 893.6, 'trail'], [44.6, 894.6, 'cherry'], [47.6, 889.4, 'weeping'], [62, 895.2, 'trail'], [66.6, 895.2, 'cherry'], [71.4, 889, 'wall'], [82.2, 895, 'cherry'], [82.2, 884.6, 'great'], [82.4, 877.4, 'trail'], [50.1, 894.3, 'wall'], [36, 890.2, 'trail'], [30.9, 890.7, 'trail'], [109.3, 881.7, 'wall'], [43.6, 890.1, 'wall'], [30.6, 895.1, 'trail'], [75.3, 895.4, 'trail'], [89.8, 894.8, 'wall'], [95, 894.8, 'cherry'], [101, 895.3, 'cherry'], [106.6, 895.3, 'trail'], [110.3, 871.3, 'trail'], [109.7, 876.5, 'trail'], [110.1, 886.9, 'trail'], [109.9, 892.1, 'cherry'], [106.5, 868.3, 'trail'], [106.3, 873.9, 'trail'], [93.1, 867.4, 'wall'], [96, 875.8, 'trail'], [98.8, 885.1, 'trail'], [90.2, 877, 'wall'], [102.5, 882.1, 'trail'], [89, 872.6, 'wall'], [97.8, 871.1, 'wall'], [90.5, 885.4, 'wall'], [103.4, 888.1, 'trail'], [96.6, 888.9, 'trail'], [101, 876.3, 'trail'], [66.5, 889.3, 'trail'], [93.5, 872.1, 'wall']] as readonly GardenTreeAt[],
    winter: [[9.2, 889.6, 'pine'], [-24, 884.2, 'pine'], [-23.8, 894.2, 'pine'], [20.4, 893.6, 'pine'], [-36, 895.4, 'pine'], [-54, 890.5, 'elder'], [-55.3, 864, 'bare'], [-43.6, 854.5, 'pine'], [-50, 854.5, 'giantPine'], [-9.3, 892.3, 'pine'], [19.8, 888.9, 'bare'], [-13.4, 890.8, 'pine'], [-22.4, 890.2, 'pine'], [-12.1, 894.9, 'pine'], [-54.9, 895.3, 'pine'], [-40, 895.5, 'pine'], [-29.4, 894.8, 'pine'], [-55.2, 855.7, 'pine'], [-49.8, 891.2, 'pine'], [-32.1, 887.6, 'pine'], [14.2, 887.8, 'bare'], [-13.7, 884.9, 'pine'], [-39.1, 890.6, 'pine'], [14.4, 883.8, 'bare'], [-10.1, 886.7, 'pine'], [10.3, 883.8, 'bare'], [7.5, 886.2, 'bare'], [-18.5, 887.7, 'pine'], [23.6, 891, 'pine']] as readonly GardenTreeAt[],
  },
  kindWide: { summerWood: 8.5, summer: 7.3, cedar: 9, red: 7.7, gold: 7.7, den: 11, ginkgo: 6, cherry: 7.2, trail: 6.4, wall: 7.2, great: 11, weeping: 9, pine: 6.4, giantPine: 8, bare: 6, elder: 10 } as Record<GardenKind, number>,
  /** the weeping cherry leans over the lake toward here */
  weepingLeans: [52.5, 890.2] as P2,
  lanterns: [[23.9, 849], [39.4, 848], [12.6, 861.4], [1.2, 862.1], [9, 862.6], [1.2, 885.6], [9.2, 884.9], [-3.6, 887], [18.6, 844.2], [-10, 836.8], [-18.6, 840.6], [-22.2, 845.6], [-16.6, 850.6], [-18.8, 855.9], [-23.2, 861], [-28.8, 855.9], [-29.4, 888], [48.2, 851.6], [59.6, 880.6], [64.9, 892.6]] as readonly P2[],
  /** bamboo, only drawn, no solids, in its season's dress; none within a descent's or a gate's clear ground */
  bamboo: {
    // (never at a wall: the user, 24 Dec, "remove some of the weird folliage cover from the walls")
    summer: [{ x0: 76.4, z0: 855.4, x1: 83.2, z1: 857.2 }, { x0: 79.4, z0: 845.6, x1: 81.4, z1: 852.2 }, { x0: 94.5, z0: 837, x1: 100.5, z1: 838.6 }] as readonly Rect[],
    autumn: [] as readonly Rect[],
    spring: [] as readonly Rect[],
    winter: [] as readonly Rect[],
  },
} as const;
