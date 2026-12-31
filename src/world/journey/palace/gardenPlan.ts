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

/** HOW FAR ALONG THE SOUTH WALL THE PAGODA STANDS, its middle's x, and the one number to turn: its walls, balcony, archers, the Lady's place up there and her entrance's camera, its lanterns, the path to its door, the maple behind it and
 *  the ghosts' ground all go with it. Reckoned for -10 (52 m from the seal, 10.5 m clear round the lawn's middle) and for -4 (its archers nearer to him).
 *  NOT EVERY NUMBER WILL DO: the reds' planner looks at the ground every 1.5 m, and which risers of the inner stairs it catches hangs on where they stand on that grid. At -10 and -4 it found no
 *  way up or down, and two reds stayed in the upper room for good; at -10.5, -9.5 and -4.5 it does (autumnWider.test.ts asks) */
export const AUTUMN_PAGODA_X = -10.5;

export const GARDEN_PLAN = {
  floor: 68,
  /** the whole garden inside its outer walls, but for what autumn has won in the south-west: x -57 to 28.5 from z 823.5 on (`autumnWider.ts`). The other walls and the drawing go by these bounds */
  bounds: { x0: -57, z0: 833, x1: 112, z1: 897 } as Rect,
  /** the corner of the audience hall, which stood south-west of it: open now, but the drawn seasons' line and the beds are still reckoned from it (`render/world`) */
  hallCorner: { x: -28, z: 853 },
  /** THE BATTLE's GROUND, with the berserker's avenue; round it runs the edge */
  ground: { x0: -26, z0: 833, x1: 64, z1: 897 } as Rect,
  avenue: { x0: 64, z0: 861.5, x1: 74, z1: 872.5 } as Rect,
  /** gate 3's passage (x 30 … 34) opens here, at the floor's height: he comes in without a step */
  wayIn: [32, 837] as P2,
  /** the temple's gate, unchanged, on the axis x 0 */
  gate: { x0: -5, x1: 5, z: 895 },

  /** the pagoda's middle, against autumn's south wall (the user: "does it make sense to move the pagoda back if we have more space for autumn?"): the balcony reaches 9.4 m to either side of it and 8 m before and behind, which leaves 3 m to the wall */
  pagoda: [AUTUMN_PAGODA_X, 834.5] as P2,

  /** THE GREAT LAKE, FROZEN: its ice is plain ground (no water anywhere, nobody falls through, everybody may fight on it), `ice` high; the banks slope down to it
   *  so that he walks in and out everywhere. Under the bridge's crown there are 2.4 m */
  lake: { x: -3, z: 873, rx: 17.5, rz: 9.6, ice: 66.9 },
  /** the spring corner's small lake: open water, waded everywhere, 0.6 to 0.75 m (an enemy refuses more than 0.9) */
  shallow: { x: 55.6, z: 890.2, rx: 6, rz: 4, bed: 67.2, surface: 67.85 },
  /** summer's stream, from the palace's brook under the south wall into a basin and on; still water, at most 0.4 m deep, the basin 0.5. `crossing`: stepping stones, from bank to bank */
  stream: { line: [[78, 833.5], [76.5, 839], [73.5, 846.5], [70.5, 852.5], [72, 858]] as readonly P2[], wide: 3.6, surface: 67.85, bed: 67.45, basin: { x: 73.5, z: 846.5, rx: 4, rz: 2.8, bed: 67.35 }, crossing: { from: [67.5, 852.3] as P2, to: [73.5, 852.8] as P2, stones: 7 } },
  /** winter's raked gravel (an oval in this rect) and the stones set in it: fifteen in five groups */
  gravel: { x0: -50, z0: 859.5, x1: -26, z1: 888.5 } as Rect,
  setRocks: [[[-45.8, 865.9], [-44.1, 867], [-45.1, 868]], [[-34.1, 865.2], [-32.7, 866]], [[-45.7, 879.6], [-44.3, 880.8], [-46.1, 881.4]], [[-34.2, 881.6], [-32.8, 882.4], [-34.6, 883.2], [-33.4, 883.8]], [[-39.3, 874.3], [-37.9, 875.1], [-39.7, 875.7]]] as readonly (readonly P2[])[],
  /** THE WAY IN, from slightly above (the user, 24 Dec: the old terrace "can go, its not useful and looks strange"): in the lane, right before gate 3, a few steps `up`; through
   *  its passage and out onto a landing (`floor`) as high as they lead; from there broad steps `down` into the garden. No rail anywhere: he may leap off its sides.
   *  The landing is 7 m deep, so that the camera behind him is out of the passage when he stands at its edge.
   *  Nothing of it stands south of z 828 (the palace owner's condition). Outside every fight's ground. `view`: where the first look is taken from */
  terrace: { top: 69.5, up: { x0: 30, z0: 828, x1: 34, z1: 831.5 }, passage: { x0: 30, z0: 831.5, x1: 34, z1: 836.5 }, floor: { x0: 26, z0: 836.5, x1: 38, z1: 843.5 }, down: { x0: 26, z0: 843.5, x1: 38, z1: 851 }, steps: 6, view: [32, 843] as P2,
    /** THE ENTRANCE SHRINE's QUIET ON THE LANDING: not its westernmost 2 m, so that the fight's ground beside it, which keeps `off` m from the quiet (its 4 m strip may not reach in: a place
     *  two steps from the fight where nobody may touch him and the shrine heals him; the Mechanics Lead), still holds the descent A2. East of the shrine it reaches half a metre past the landing's edge: 2 m on every side of where he kneels */
    quiet: { x0: 28, z0: 836.5, x1: 38.5, z1: 843.5 } as Rect, off: 4.1 },
  /** THE FOUR SEASONS, each round its corner's point; they run into each other over about ten metres, nowhere in a straight line */
  seasons: { summer: [66, 843] as P2, autumn: [-6, 845] as P2, spring: [72, 888] as P2, winter: [-28, 880] as P2, blend: 10 },
  /** the red arched bridge over the lake, the ronin's: along z, `crown` over the floor in its middle */
  bridge: { x0: 3, x1: 7, z0: 862, z1: 884.5, crown: 1.6 },

  /** THE OPEN GROUND: nothing taller than his knee but the cover rocks */
  open: { x0: 16, z0: 855, x1: 47, z1: 885 } as Rect,
  /** where the sorceress fights once she is down: the open lawn before the pagoda, 10.5 m clear round (9, 849.5), where she lands */
  duel: { x0: 1, z0: 845, x1: 17, z1: 859 } as Rect,

  /** AUTUMN's BOW STAND: a platform of stone on the far edge of the lawn, by the lake, for two of the pagoda's four archers (the user: "make sure the archers have good line of sight"; the captain's bar: from everywhere he fights at least two of the
   *  four have a clear shot). MEASURED over the lawn and 3,007 places of twelve fights: from the balcony alone two of them saw him at 82 % of those, for the seal and what lies beyond is out of their 40 m; with two here at 94 %, and on the lawn
   *  everywhere. `high`: PLAYED, twelve fights each: at 1.2 and 2.2 m both were cut down in nearly every fight, mostly in its first twenty seconds, at 3 m in one or two of twelve. He gets up there from every side with a leap and a catch. Its long side runs toward the
   *  lake, so that seen from the lawn and the seal the two stand beside each other: turned the other way, one stood in the other's line for two thirds of the time a friend was in the way */
  bowStand: { x0: -3.4, z0: 853.4, x1: -0.8, z1: 858.4, high: 3 },

  /** THE MARK in the garden's middle: nothing wakes until his feet are on it (the user: "Once you enter the center of the garden the first enemy group should appear") */
  mark: { x0: 24, z0: 859, x1: 38, z1: 873 } as Rect,
  /** THE SEAL, a round stone flush with the lawn where the four seasons meet (the user: "In the center of the garden there should be a seal", "make the seal round"): `up` over the floor, nothing stands on it */
  seal: { at: [31, 866] as P2, r: 7, up: 0.03 },
  /** THE SEAL's WAYS (the user: "the paths that emanate from it look off, they dont intersect with the seal naturally"): four, one on the axis of each quarter, and the way in from the south, all dead straight toward the
   *  middle for `straight` m or more. A stone `border` so wide runs round the whole ring; within `long` m of it each way opens like a fan to `wide` times its width, its last stones cut to the curve. `ways`: which way each leaves */
  sealWays: { straight: 3, border: 0.6, fan: { long: 2.4, wide: 1.8 }, ways: [[0, -1], [Math.SQRT1_2, Math.SQRT1_2], [Math.SQRT1_2, -Math.SQRT1_2], [-Math.SQRT1_2, -Math.SQRT1_2], [-Math.SQRT1_2, Math.SQRT1_2]] as readonly P2[] },
  /** THE BERSERKER's LANE from his door to the seal, on the ground, under the raised walk: no trunk, no post, no stone nearer to it than `half` (the Mechanics Lead: he runs it in about 10 s) */
  lane: { line: [[106, 879.5], [84, 876], [66, 873], [50, 870.3], [38, 868]] as readonly P2[], half: 2.1 },
  /** THE GROUND OF EACH GROUP's FIGHT: the garden's middle, 32 by 32 m round the seal, and its own quarter. THE EDGE LIES WHERE THE SEASON CHANGES UNDER HIS FEET (the Mechanics Lead): along the river between
   *  spring and summer, along x 31 north and south of the seal, and slantwise from the seal to the audience hall's corner. Held against the drawn field by `gardenGrounds.test.ts` (render/world) */
  grounds: {
    1: [{ x0: 15, z0: 853, x1: 47, z1: 885 }, { x0: 47, z0: 862, x1: 112, z1: 885 }, { x0: 31, z0: 885, x1: 112, z1: 897 }], // spring
    2: [{ x0: 15, z0: 853, x1: 47, z1: 885 }, { x0: 31, z0: 833, x1: 112, z1: 853 }, { x0: 47, z0: 853, x1: 112, z1: 866.5 }], // summer (over the river's arm to its far bank: the small bridge is one season's whole, with the bank it ends on; the Mechanics Lead, 25 Dec)
    3: [{ x0: 15, z0: 853, x1: 47, z1: 885 }, { x0: -28, z0: 833, x1: 31, z1: 853 }, { x0: -28, z0: 853, x1: 15, z1: 857 }, { x0: -22, z0: 857, x1: 15, z1: 859 }, { x0: -10.7, z0: 859, x1: 15, z1: 861 }, { x0: 0.9, z0: 861, x1: 15, z1: 863 }, { x0: -37, z0: 853, x1: -28, z1: 855.5 },
      // (the old hall with the strip west of it, and the old lane, out to its gate; beside the way in it keeps `terrace.off` from the shrine's quiet)
      { x0: -57, z0: 823.5, x1: -28, z1: 853 }, { x0: -28, z0: 823.5, x1: 28.5, z1: 832.4 }, { x0: -28, z0: 832.4, x1: 23.9, z1: 833 }], // autumn
    4: [{ x0: 15, z0: 853, x1: 47, z1: 885 }, { x0: -57, z0: 864, x1: 15, z1: 885 }, { x0: -57, z0: 885, x1: 31, z1: 897 }, { x0: -57, z0: 862, x1: 6.7, z1: 864 }, { x0: -57, z0: 860, x1: -4.9, z1: 862 }, { x0: -57, z0: 858, x1: -16.4, z1: 860 }, { x0: -57, z0: 856, x1: -28, z1: 858 }, { x0: -57, z0: 853, x1: -39, z1: 856 }], // winter
  } as Record<1 | 2 | 3 | 4, readonly Rect[]>,

  /** WHERE THE WAVES COME DOWN: the point on the wall's garden face; `into`: the way they face. `descentClear` m to either side and `descentDeep` m into the garden stay empty */
  descents: [
    { name: 'F1', group: 1, at: [70, 897] as P2, into: '-z' },
    { name: 'F2', group: 1, at: [85, 897] as P2, into: '-z' },
    { name: 'S1', group: 2, at: [64.5, 833] as P2, into: '+z' },
    { name: 'S2', group: 2, at: [70.5, 833] as P2, into: '+z' },
    { name: 'A1', group: 3, at: [4, 823.5] as P2, into: '+z' },
    { name: 'A2', group: 3, at: [22.6, 823.5] as P2, into: '+z' }, // (both on the drill yard's north wall, either side of autumn's gate)
    { name: 'W1', group: 4, at: [-17, 897] as P2, into: '-z' },
    { name: 'W2', group: 4, at: [-57, 881.6] as P2, into: '+x' },
    { name: 'W3', group: 4, at: [16, 897] as P2, into: '-z' }, // (onto the lake's north-east shore)
  ] as const,
  descentClear: 2.5,
  descentDeep: 8,
  /** THE BERSERKER's GATE, spring's, flush in the outer wall at the garden's far east end, looking west: `x` its face, which is the wall's, `z` its middle, `half` half the clear opening, `head` its height;
   *  `back`: where its room ends, `yard`: the room behind the leaves; `front`: this much of the ground before it stays free. `walk`: HIS NICHE over the opening, `top` its floor, from z0 to z1, `high` and as far back as
   *  `x1`, open toward the garden and closed on every other side; `stand`: here he stands in it, near its sill, so that his head clears the lintel as he leaps; `lands`: where he comes down */
  berserkerGate: {
    x: 112, z: 880, half: 3, head: 71.9, front: { z0: 875.5, z1: 884.5 }, back: 118, yard: { x0: 112.3, z0: 877, x1: 118, z1: 883 } as Rect,
    walk: { top: 73, x1: 114, z0: 877.5, z1: 882.5, high: 3, stand: [112.6, 880] as P2, archers: [[112.8, 878.2], [112.8, 881.8]] as readonly P2[] },
    lands: [99.5, 880] as P2,
    /** nothing any more (the drawing still asks where it began) */
    stair: { x0: 112, x1: 112, z0: 880, z1: 880 },
  },
  /** piers on the outer walls in the east and in the west, full height, their tops shedding: no plain run longer than 8 m is left toward the inner wall. Each begins
   *  at its z */
  buttresses: { deep: 0.5, wide: 1, east: [841, 849, 857, 865, 873, 889] as readonly number[], west: [861, 885, 893] as readonly number[] },
  /** WINTER's LOW WALL between the lake and the sand garden, along `x` from `z0` to `z1`, `high` over the floor, its tiled top sheds him. `gates`: the middle of its round gate, `gateWide` clear and
   *  `gateHigh` high. `runs`: where he may run along it: nowhere */
  edge: { x: -24.6, z0: 859.8, z1: 886.2, high: 2.2, thick: 0.4, gates: [[-24.6, 873]] as readonly P2[], gateWide: 3.2, gateHigh: 2.6, runs: [] as readonly EdgeRun[] },
  /** the ronin on the ice, where the bridge doesn't hide him from the terrace */
  ronin: [-8, 869.2] as P2,
  /** act 3's sorcerer warps in here: in view from the open ground's middle, 22 m from it */
  sorcererPost: [27.5, 888] as P2,
  /** act 4's wisps rise here, at the lake's edge, at least 5 m from one another and in view from the duel's ground */
  wispsRise: [[8.9, 864.6], [13.2, 867.2], [16.4, 872], [15, 877.4]] as readonly P2[],

  /** THE GATES OF SUMMER, AUTUMN AND WINTER (spring's is `berserkerGate`): `at` the middle of the face, `half` half the clear opening and `high` its height. ALL FOUR LIE FLUSH IN THE GARDEN's OUTER WALL
   *  (the user: "make sure all spawn gates are flush with walls"), with a closed room behind, whose own walls, back and ceiling are `shell` thick. (`wide` and `deep`: how much
   *  the planting keeps free round each) */
  doors: {
    half: 3, high: 3.9, wide: 9, deep: 4.5, shell: 1,
    /** `leaf`: from the gate's face to the shut leaves' front, less than nothing: behind the face. `room`: how far the room reaches behind the face, `back` and `side`: how thick the wall behind it and those beside it are, if not `shell`. SUMMER is a cave with
     *  a stone door at its end, AUTUMN a passage with a double door at its end, WINTER a round stone that rolls aside. What stops him is always something he sees.
     *  AUTUMN's lies in the drill yard's north wall, its room in a closed mass of stone that cuts the yard's rampart in two (`autumnWider.ts`, built with the yard).
     *  `forward`: THE WALL STEPS FORWARD to the gate's face from x0 to x1, in its full height, one solid mass but for the gate (the user must not see a house in front of a wall again). No gate has it now but autumn's old one (`NARROW_AUTUMN`) */
    places: [
      { group: 2, at: [54, 833], into: '+z', leaf: -4.1, room: 6.5 },
      { group: 3, at: [15.5, 823.5], into: '+z', leaf: -1.3, room: 4.4, back: 0.6, side: 0.5 },
      { group: 4, at: [-57, 873], into: '+x', leaf: 0.9, room: 6 },
    ] as readonly { group: 2 | 3 | 4; at: P2; into: '+z' | '+x'; leaf: number; room: number; back?: number; side?: number; forward?: { x0: number; x1: number } }[],
    /** THE EDGES HE CATCHES beside the gates, one on either side: where each begins along the wall. Clear of leaves, trunks and the stone's whole way: winter's southern one lies against the pier behind the place
     *  where the stone comes to rest. Only winter has them still */
    ledges: { 1: [], 2: [], 3: [], 4: [] } as Record<1 | 2 | 3 | 4, readonly number[]>, // (winter's went last, 25 Dec: on one of them nobody pressed him for 4.25 s. Autumn's went too: from both of them he leapt onto the pagoda's balcony, flown 24 Dec. Spring's and summer's have none, the Mechanics Lead, 24 Dec: a place he can reach is a place to fight or it is not there. On spring's nobody pressed him, on summer's not the knight once he was alone)
    /** s from the start until a door's way is free: until then its leaves stay where they are and nobody walks through them */
    opens: { 1: 0.85, 2: 1.25, 3: 1, 4: 2.4 } as Record<1 | 2 | 3 | 4, number>,
    /** WINTER's STONE rolls aside along the wall's face, from its gate's middle to z `to`: `r` its radius, `thick`, its `axle` over the floor (what lies below the floor runs in a channel that is only drawn), `gap` behind it.
     *  `mouth`: the radius of the round opening on the same axle, cut through the wall itself up to its crown; the room behind is as wide and as high as it */
    stone: { r: 3.5, thick: 0.85, axle: 1.95, to: 866, gap: 0.05, mouth: 3.25 },
    /** SPRING's GATE, bound by cherry roots: a round trunk on either side of it, close before the wall, `r` thick, `high` over the floor */
    trunks: { at: [[110.9, 874.3], [110.9, 885.7]] as readonly P2[], r: 0.8, high: 4.5 },
  },
  /** SPRING's RAISED PATH among the cherry crowns, a zigzag of level planks, a closed loop: `top` its floor, `thick` its planks. Neighbours share 3 m or more, so that
   *  everybody gets round. `door`: nothing joins it there any more. HOW NEAR IT MAY COME TO THE TEMPLE's WALL IS FLOWN, not reckoned */
  walk: {
    top: 72.5, thick: 0.35, rail: { high: 0.7, thick: 0.2 },
    decks: [{ x0: 73.9, z0: 875, x1: 77.9, z1: 888 }, { x0: 64, z0: 884, x1: 73.9, z1: 888 }, { x0: 54, z0: 885, x1: 64, z1: 889 }, { x0: 50, z0: 875, x1: 54, z1: 889 }, { x0: 54, z0: 874, x1: 64, z1: 878 }, { x0: 64, z0: 875, x1: 73.9, z1: 879 }] as readonly Rect[],
    stairs: [{ name: "the raised path's west stair", rect: { x0: 42.2, z0: 879, x1: 50, z1: 882 }, rises: '+x' }, { name: "the raised path's garden stair", rect: { x0: 77.9, z0: 880, x1: 85.7, z1: 883 }, rises: '-x' }] as readonly { name: string; rect: Rect; rises: '+x' | '-x' }[],
    door: { x0: 73.9, z0: 875, x1: 73.9, z1: 875 } as Rect,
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

  /** SPRING's WALK IN TWO STAGES, side by side, none over another: `mid` and `high` are their floors. Two lower arms run deep into the garden, the high stage lies between them, its middle piece a platform round
   *  the great cherry, which grows through `hole`. Neighbours share 3 m or more. A flight from the ground is solid under it; one from stage to stage is open below, the lane runs there */
  tiers: {
    mid: 71.6, high: 74.6, thick: 0.35, rail: { high: 0.7, thick: 0.2 }, hole: { x0: 69.3, z0: 877.5, x1: 71.3, z1: 879.5 } as Rect,
    decks: [
      { on: 'mid', rect: { x0: 46, z0: 867, x1: 50, z1: 888 } },
      { on: 'mid', rect: { x0: 50, z0: 867, x1: 62, z1: 871 } }, { on: 'mid', rect: { x0: 62, z0: 868, x1: 74.7, z1: 872 } }, { on: 'mid', rect: { x0: 74.7, z0: 867, x1: 84, z1: 871 } },
      { on: 'mid', rect: { x0: 50, z0: 884, x1: 62, z1: 888 } }, { on: 'mid', rect: { x0: 62, z0: 885, x1: 74, z1: 889 } }, { on: 'mid', rect: { x0: 74, z0: 884, x1: 84, z1: 888 } },
      { on: 'mid', rect: { x0: 74.7, z0: 871, x1: 78.7, z1: 875 } },
      { on: 'high', rect: { x0: 55.3, z0: 875, x1: 66, z1: 879 } }, { on: 'high', rect: { x0: 66, z0: 874.5, x1: 74.7, z1: 882.5 } }, { on: 'high', rect: { x0: 74.7, z0: 875, x1: 87, z1: 879 } }, { on: 'high', rect: { x0: 84, z0: 871, x1: 87, z1: 875 } },
    ] as readonly { on: 'mid' | 'high'; rect: Rect }[],
    stairs: [
      { name: "the walk's stair from the seal", rect: { x0: 39.7, z0: 876, x1: 46, z1: 879 }, rises: '+x', to: 'mid' },
      { name: "the south arm's stair to the plaza", rect: { x0: 84, z0: 867.5, x1: 90.3, z1: 870.5 }, rises: '-x', to: 'mid' },
      { name: "the north arm's stair to the plaza", rect: { x0: 84, z0: 884.5, x1: 90.3, z1: 887.5 }, rises: '-x', to: 'mid' },
      { name: 'the near steps to the high stage', rect: { x0: 50, z0: 875.5, x1: 55.3, z1: 878.5 }, rises: '+x', to: 'high' },
      { name: 'the far steps to the high stage', rect: { x0: 78.7, z0: 871, x1: 84, z1: 875 }, rises: '+x', to: 'high' },
    ] as readonly { name: string; rect: Rect; rises: '+x' | '-x'; to: 'mid' | 'high' }[],
  },
  /** SUMMER's TOWER (the user: "the circular cobblestone guard tower I had imagined", "Thicker and heavier", "you can make it scalable in platforms, this way the top can be a large battle space"; "the stairs around the
   *  outside of the summer tower arent great"): three round platforms of fieldstone, one on the other, each a cylinder, shifted by 1.375 m, so that both terraces are 2.75 m deep toward the seal and the river and run out to
   *  nothing at the back, which stays bare. NO STAIR AND NO ARM: he and they leap, a chain of equal steps of 3.5 m. `at` and `ring`: the foot. How near the outer walls it may stand is flown, not reckoned */
  tower: { at: [90, 845.5] as P2, ring: 9,
    platforms: [{ at: [90, 845.5], r: 9, top: 71.5 }, { at: [91.35, 845.74], r: 7.625, top: 75 }, { at: [92.24, 844.69], r: 6.25, top: 78.5 }] as readonly { at: P2; r: number; top: number }[],
    /** a foothold under the rim of every platform, on its deep side, strong stones: whoever finds the leap too high steps there. 1.2 m deep before the face (flown, 24 Dec: at 0.8 m he missed 2 or 3 of 12, right up against it), and 2.5 m wide along it: at 1.2 m whoever came at a sprint and a little off line ran past its side. They keep clear of the archers' posts and of the knight's take-offs. ITS TOP IS 1.3 m OVER THE FLOOR BELOW,
     *  no higher: the knight strikes 1.4 m over his feet, so whoever stays on it can be fought there (the Mechanics Lead; at 1.75 m, half the step, nothing of his landed and it was a place to rest). The rest of the step, 2.2 m, is a jump and a catch */
    footholds: [] as readonly { rect: Rect; top: number }[], hold: 0.35,
    /** OPTION B — COLLAPSED IVY-OVERGROWN FLANKS (user pick on Astra's B.png, sculptural rockfall): 6 main landings (W1–W3, N1–N3 at 69.75/73.25/76.75) flanked by 18 overlapping stepped side-blocks & boulders (one +0.90 m first-step stone per landing, wide ~6.5 m rubble spill at foot, every block >= 0.65 m clear of all knight leaps, guard landings, and archers at its tier height). */
    collapsed: [
      // West flank — tier 0 (68.0 -> 69.75 -> 71.5), 6.5 m wide spilled rubble base; W1d shoulder pulled forward on +z, 0.66 m south of L0.from (80.76, 849.81)
      { id: 'W1',  parent: 'W1', flank: 'west',  tier: 0, kind: 'landing', rect: { x0: 79.1, z0: 844.6, x1: 81.6, z1: 848.6 }, base: 68.0, top: 69.75, turn: 0 },
      { id: 'W1a', parent: 'W1', flank: 'west',  tier: 0, kind: 'rubble',  rect: { x0: 78.0, z0: 845.0, x1: 79.5, z1: 847.6 }, base: 68.0, top: 68.90, turn: 0.28 },
      { id: 'W1b', parent: 'W1', flank: 'west',  tier: 0, kind: 'rubble',  rect: { x0: 79.0, z0: 843.2, x1: 81.5, z1: 844.9 }, base: 68.0, top: 69.25, turn: -0.42 },
      { id: 'W1c', parent: 'W1', flank: 'west',  tier: 0, kind: 'rubble',  rect: { x0: 78.2, z0: 842.6, x1: 80.0, z1: 844.4 }, base: 68.0, top: 68.65, turn: 0.54, shape: 'cylinder' },
      { id: 'W1d', parent: 'W1', flank: 'west',  tier: 0, kind: 'rubble',  rect: { x0: 78.8, z0: 848.2, x1: 81.9, z1: 849.15 }, base: 68.0, top: 70.35, turn: 0.34 },
      // West flank — tier 1 (71.5 -> 73.25 -> 75.0), shifted south to z 843.1..846.3 (>= 0.8 m clear of A1 (83, 842.25), guard (82.47, 847.1), and L0.to (83.02, 848.75))
      { id: 'W2',  parent: 'W2', flank: 'west',  tier: 1, kind: 'landing', rect: { x0: 82.4, z0: 843.1, x1: 84.4, z1: 846.3 }, base: 71.5, top: 73.25, turn: 0 },
      { id: 'W2a', parent: 'W2', flank: 'west',  tier: 1, kind: 'rubble',  rect: { x0: 81.5, z0: 843.8, x1: 82.7, z1: 846.1 }, base: 71.5, top: 72.40, turn: -0.26 },
      { id: 'W2b', parent: 'W2', flank: 'west',  tier: 1, kind: 'rubble',  rect: { x0: 83.7, z0: 842.1, x1: 85.1, z1: 843.5 }, base: 71.5, top: 73.75, turn: -0.48 },
      { id: 'W2c', parent: 'W2', flank: 'west',  tier: 1, kind: 'rubble',  rect: { x0: 83.5, z0: 845.8, x1: 84.8, z1: 846.45 }, base: 71.5, top: 72.80, turn: 0.36 },
      // West flank — tier 2 (75.0 -> 76.75 -> 78.5): >= 0.65 m east of archer1.entry (85.20, 842.85) & A2 (84.75, 844.6), 3.5 m south of guard (85.57, 848.31), and 0.96 m exposed depth at z=841.6..842.6 for winter reds
      { id: 'W3',  parent: 'W3', flank: 'west',  tier: 2, kind: 'landing', rect: { x0: 85.85, z0: 841.6, x1: 87.8, z1: 844.6 }, base: 75.0, top: 76.75, turn: 0 },
      { id: 'W3a', parent: 'W3', flank: 'west',  tier: 2, kind: 'rubble',  rect: { x0: 85.85, z0: 841.8, x1: 86.4, z1: 844.4 }, base: 75.0, top: 75.90, turn: 0.31 },
      { id: 'W3b', parent: 'W3', flank: 'west',  tier: 2, kind: 'rubble',  rect: { x0: 86.0, z0: 844.5, x1: 87.4, z1: 845.5 }, base: 75.0, top: 77.25, turn: -0.38 },
      // North flank — tier 0 (68.0 -> 69.75 -> 71.5), 6.7 m wide spilled rubble base
      { id: 'N1',  parent: 'N1', flank: 'north', tier: 0, kind: 'landing', rect: { x0: 89.2, z0: 853.8, x1: 93.2, z1: 856.3 }, base: 68.0, top: 69.75, turn: Math.PI / 2 },
      { id: 'N1a', parent: 'N1', flank: 'north', tier: 0, kind: 'rubble',  rect: { x0: 89.8, z0: 855.9, x1: 92.8, z1: 857.3 }, base: 68.0, top: 68.90, turn: 1.31 },
      { id: 'N1b', parent: 'N1', flank: 'north', tier: 0, kind: 'rubble',  rect: { x0: 87.8, z0: 853.6, x1: 89.6, z1: 855.9 }, base: 68.0, top: 69.30, turn: 1.98 },
      { id: 'N1c', parent: 'N1', flank: 'north', tier: 0, kind: 'rubble',  rect: { x0: 87.4, z0: 855.2, x1: 89.1, z1: 856.9 }, base: 68.0, top: 68.65, turn: 1.15, shape: 'cylinder' },
      { id: 'N1d', parent: 'N1', flank: 'north', tier: 0, kind: 'rubble',  rect: { x0: 92.8, z0: 853.5, x1: 94.1, z1: 855.4 }, base: 68.0, top: 70.35, turn: 1.86 },
      // North flank — tier 1 (71.5 -> 73.25 -> 75.0), >= 0.75 m east of L1.from (84.59, 851.41); z1 at 852.9 gives 0.8–1.0 m exposed depth for winter reds + clean L1 approach rim
      { id: 'N2',  parent: 'N2', flank: 'north', tier: 1, kind: 'landing', rect: { x0: 85.6, z0: 851.0, x1: 89.0, z1: 852.9 }, base: 71.5, top: 73.25, turn: Math.PI / 2 },
      { id: 'N2a', parent: 'N2', flank: 'north', tier: 1, kind: 'rubble',  rect: { x0: 86.0, z0: 852.5, x1: 88.6, z1: 853.3 }, base: 71.5, top: 72.40, turn: 1.84 },
      { id: 'N2b', parent: 'N2', flank: 'north', tier: 1, kind: 'rubble',  rect: { x0: 88.7, z0: 851.6, x1: 90.3, z1: 853.1 }, base: 71.5, top: 72.85, turn: 1.24 },
      { id: 'N2c', parent: 'N2', flank: 'north', tier: 1, kind: 'rubble',  rect: { x0: 85.3, z0: 850.5, x1: 86.2, z1: 852.0 }, base: 71.5, top: 73.70, turn: 2.02 },
      // North flank — tier 2 (75.0 -> 76.75 -> 78.5), >= 0.6 m clear of L2.from (88.57, 851.06), A3 (93.1, 852.2), and archer2.entry (91.54, 852.55)
      { id: 'N3',  parent: 'N3', flank: 'north', tier: 2, kind: 'landing', rect: { x0: 89.4, z0: 850.3, x1: 92.4, z1: 851.8 }, base: 75.0, top: 76.75, turn: Math.PI / 2 },
      { id: 'N3a', parent: 'N3', flank: 'north', tier: 2, kind: 'rubble',  rect: { x0: 89.4, z0: 851.5, x1: 91.8, z1: 851.8 }, base: 75.0, top: 75.90, turn: 1.34 },
      { id: 'N3b', parent: 'N3', flank: 'north', tier: 2, kind: 'rubble',  rect: { x0: 89.2, z0: 849.4, x1: 90.3, z1: 850.6 }, base: 75.0, top: 77.25, turn: 1.92 },
    ] as readonly { id: string; parent: string; flank: 'west' | 'north'; tier: 0 | 1 | 2; kind: 'landing' | 'rubble'; rect: Rect; base: number; top: number; turn: number; shape?: 'cylinder' }[],
    /** the top's low broken battlement, at its outermost rim, so that 12 m of floor stay clear: `thick`, it sheds him. Keeps NW corner (122..162) and SW ivy parapet (228..262) while leaving West & North climbs clear */
    battlement: { high: 0.7, thick: 0.17, walls: [[122, 162], [228, 262], [274, 312], [326, 380]] as readonly (readonly [number, number])[] },
    /** the great tree in the breach: only this trunk is solid, from the foot's floor to 2.1 m over the open top, a column to go round (24 Dec: a quarter of a metre under the rim it was a step, and a red ran on the spot there for 11 s); it sheds him. Its roots lie outside the clear floor; branches and leaves are drawn */
    trunk: { at: [97.23, 849.68] as P2, r: 0.9, top: 80.6 },
    /** its drawn crown, leaf by leaf (measured on the drawing, 25 Dec): the sorcerer neither hovers nor casts with his head in it, or nobody could see him (`Battle.canopies`) */
    crown: { rect: { x0: 91.7, z0: 844.3, x1: 103.2, z1: 855.4 }, from: 84.2, to: 87.2 },
    /** its three archers (the Mechanics Lead): one on the lower terrace, two on the middle one, none on the top */
    archers: [{ at: [83, 842.25], top: 71.5 }, { at: [84.75, 844.6], top: 75 }, { at: [93.1, 852.2], top: 75 }] as readonly { at: P2; top: number }[],
    /** THE KNIGHT's THREE LEAPS, up and down, in the entrance and in the fight, and no others (the Mechanics Lead): `from`, the lower place, and `to`, the one a platform higher, 1.3 m in from the rim. `reds`: where his
     *  men land beside him in the entrance */
    leaps: [
      { from: [80.76, 849.81], to: [83.02, 848.75], reds: [[82.47, 847.1], [83.93, 850.24]] },
      { from: [84.59, 851.41], to: [86.5, 849.81], reds: [[87.81, 850.98], [85.57, 848.31]] },
      { from: [88.57, 851.06], to: [89.77, 848.98], reds: [[91.38, 849.56], [88.45, 847.87]] },
    ] as readonly { from: P2; to: P2; reds: readonly P2[] }[],
    /** THE CAMERA IN SUMMER's ENTRANCE (the user: "show the doors open and them climbing the tower in the cutscene"), as built, `until` in s: first the guardian's door, then without a cut the knight's climb from the foot to
     *  the top. WHAT IT LOOKS AT LIES IN FRONT OF THE WALLS, where he is, never in the stone: the game draws a camera toward that point past everything between, and would put it into the tower. The last `back` s bring it behind the player again, looking at the tower: he knows where to go */
    climb: { seconds: 3, back: 0.5, shots: [
      { until: 0.8, camPos: [[52.9, 70.9, 845.6], [53.3, 70.6, 843.4]], lookAt: [[54, 70.2, 834], [54, 70.2, 834]] },
      { until: 2.5, camPos: [[73.5, 70.6, 854.5], [74.5, 73.5, 856], [76, 77.5, 857]], lookAt: [[81, 69.6, 850], [84.3, 73.6, 851.6], [88.8, 79.8, 850.2]] },
    ] as readonly { until: number; camPos: readonly (readonly [number, number, number])[]; lookAt: readonly (readonly [number, number, number])[] }[] },
  },
  /** THE BORDER BETWEEN SPRING AND SUMMER: the river's second arm, from a mossy `cascade` at the east wall to a `pool` near the seal, shallow like the `stream`, which flows into it. A small arched `bridge` along z, `crown`
   *  over the floor in its middle, and stepping stones at two `crossings` */
  border: {
    line: [[110, 862], [100, 863.4], [88, 861], [78, 863], [68, 861.2], [57, 863], [46, 862]] as readonly P2[], wide: 3.6, surface: 67.85, bed: 67.45,
    pool: { x: 46, z: 862, rx: 4, rz: 3, bed: 67.35 }, cascade: { x0: 108.6, z0: 859.5, x1: 112, z1: 864.5, high: 3 },
    bridge: { x0: 78.5, x1: 81.5, z0: 858.6, z1: 866.4, crown: 0.9 },
    /** a fallen mossy trunk, a second way across: its top `up` over the floor, `wide` across */
    trunk: { from: [93, 865.4] as P2, to: [91, 857.8] as P2, wide: 1, up: 0.25 },
    crossings: [{ from: [56, 865.8], to: [56, 860.2], stones: 5 }, { from: [98, 865.9], to: [98, 860.1], stones: 5 }] as readonly { from: P2; to: P2; stones: number }[],
  },

  /** winter's wraith rises here: round the lake and the sand, 8 m or more apart, one of them always before him. (For a wraith without places of its own: both of today's have them, `wraithGraves`.) Points only: nothing is built
   *  or drawn there */
  graves: [[-23, 866.5], [-22.5, 880], [-12, 888], [11, 886], [16.5, 872], [-31, 890]] as readonly P2[],
  /** ... and each of winter's two out of its own, so that they never share one; the first is its post: `sand` for the one that comes as the first blade falls, west of the low wall, `lake` for the frozen lake's.
   *  (Two that are closer than the rest: [-49, 878] lies 5 m from a tide's wall place, [-31, 890] 2 m from a lantern) */
  wraithGraves: { sand: [[-40, 880], [-50, 867], [-38, 867], [-49, 878], [-31, 890]], lake: [[-23, 866.5], [-22.5, 880], [-12, 888], [11, 886], [16.5, 872]] } as { readonly sand: readonly P2[]; readonly lake: readonly P2[] },

  /** THE OPENING SCENE (the user, 24 Dec: "you should see the shogun meditating on the seal, when you enter fully a cut scene starts where he looks up to see you then teleports to the gate, it shuts, and he walks up the
   *  stairs, then the spring gate opens with the enemies"). `trigger`: both feet in it, on the garden's floor before the steps; whoever looks in from above is not. `shots`: as `GameEvents.bossEntrance.shots`, heights
   *  AS BUILT. 1 his face (eyes 1.15 m over the stone), 2 over his shoulder to the ninja, 3 he sinks into the seal, 4 he stands before the temple's gate, 5 it shuts and he climbs over it. FROM THE SEAL NOBODY SEES THE STAIRS
   *  (the wall is 10.7 m high): the fifth stands right before the gate */
  opening: {
    trigger: { x0: 21, z0: 854, x1: 41, z1: 859, up: 0.5 }, // (3 m from the steps' foot: he has control again where he stood, and right at the foot the first blow threw him onto the steps, out of the fight: "Return to the fight". As wide as shot 2 shows him, 5 m either side of the steps. Its middle is the practice start)
    // (no `lookAt` may lie in or behind a solid: the camera is moved up to whatever stands between it and the point it looks at)
    shots: [
      { until: 2, camPos: [[31, 69.18, 863.8], [31, 69.18, 864.4]], lookAt: [[31, 69.22, 866], [31, 69.26, 866]], fov: 51 },
      { until: 3, camPos: [[31.9, 69.68, 867.8]], lookAt: [[31, 69.1, 853.5]], fov: 50 },
      { until: 3.6, camPos: [[32.2, 69.5, 862]], lookAt: [[31, 68.8, 866]], fov: 50 },
      { until: 4.2, camPos: [[0, 70.2, 884.8]], lookAt: [[0, 69.5, 891]], fov: 50 },
      { until: 6.7, camPos: [[0, 69.6, 883], [0, 69.6, 885]], lookAt: [[0, 70.7, 894.4], [0, 74, 894.4]], fov: 42 },
    ] as readonly { until: number; camPos: readonly [number, number, number][]; lookAt: readonly [number, number, number][]; fov?: number }[],
    /** ... and then spring's gate bursts open, where no battle's own entrance shows it: `opens`, s into this shot. Afterwards he looks at that gate */
    gate: { group: 1, until: 2, opens: 0.35, camPos: [[96, 70.4, 878.4], [98.5, 70.4, 879.2]] as readonly [number, number, number][], lookAt: [[111.4, 70.6, 880]] as readonly [number, number, number][], fov: 50 },
  },
  shrines: { entrance: [36.4, 841.2] as P2, behindTheGate: [0, 913] as P2 },

  // ------------------------------------------------------------------ MAY STILL MOVE
  /** the main path's middle line, from gate 3 over the bridge to the gate; 3 m wide */
  path: [[32, 836.5], [32, 840], [32, 844.5], [31, 851], [31, 855], [31, 859], [30.15, 861.05], [28.1, 861.9], [26.05, 861.05], [23.93, 858.93], [20.5, 857.7], [16, 858.9], [8.5, 859.8], [5, 862], [5, 884.5], [3.5, 888.5], [0, 891.5], [0, 895]] as readonly P2[],
  pathWide: 3,
  sidePathWide: 2,
  sidePaths: [
    [[49.5, 847.5], [54.5, 848.6], [61, 850.5], [67.5, 852.3], [70.5, 852.5], [79, 855.6], [88, 856.9], [94, 856.6]], // summer: over the stream and past the tower
    [[35.95, 870.95], [38.07, 873.07], [42.4, 872.4], [46, 870.6], [50, 870.3], [66, 873], [84, 876], [98, 878.6], [105, 879.6]], // spring: straight out of the seal, then the lane under the walk to its door
    [[35.95, 870.95], [38.07, 873.07], [39, 875.4], [39.2, 877.5]], // to the walk's stair
    [[35.95, 861.05], [38.07, 858.93], [43, 854], [48, 849], [52.5, 844.5], [54, 842]], // summer: dead straight from the seal to its door
    [[80, 875.2], [80, 866.4]], [[80, 858.6], [79, 855.6]], // from the lane over the small bridge
    [[98, 878.6], [98, 865.9]], [[98, 860.1], [94, 856.6]], // from the plaza over the far stepping stones
    [[26.05, 870.95], [23.93, 873.07], [21.4, 876], [20.2, 880.5], [17.6, 885.6], [17, 889], [14, 890.1], [10, 892], [5, 892.6], [0, 893]], // winter: straight out of the seal, then north along the lake to the temple's gate
    [[26.05, 861.05], [23.93, 858.93], [21.81, 856.81], [17, 853.4], [10, 848], [AUTUMN_PAGODA_X + 14, 841], [AUTUMN_PAGODA_X + 10, 837.2]], // autumn: straight out of the seal, then over the lawn to the pagoda's door
    [[8.5, 859.8], [0, 860.3], [-12, 860.9], [-19.8, 864.4], [-22.6, 873], [-19.8, 883.4], [-10, 889.6], [0, 891.5]], // winter
    [[-44, 856.8], [-51.4, 859.5], [-51.6, 873], [-51, 887], [-43, 893.4], [-31, 891.6], [-25, 888], [-19.8, 883.4]], // west
    [[-22.6, 873], [-27, 873]], // through winter's round gate
    [[17, 853.4], [15.7, 846], [15.5, 824]], // autumn: to its gate
    [[10, 848], [0, 848.4], [-12, 849], [-22, 848.2], [-30, 848], [-36, 850], [-42, 851.5], [-44, 856.8]], // autumn: past the pagoda and round the maple hall into winter
  ] as readonly (readonly P2[])[],
  /** which of them is stepping stones in moss, flush with the ground, with no paving drawn between them: summer's outer way (its number in `sidePaths`) */
  steppingPaths: [0] as readonly number[],
  /** COVER from the tower's fire: 2.3 m high, about 3 by 2 m, their tops shed him */
  rocks: [[19.5, 868.5], [26.5, 878.2], [36, 878], [35.6, 884], [38.8, 853.4], [26.4, 854.8], [48.2, 857]] as readonly P2[],
  /** low stones at the water, under his knee */
  stones: [[-19.2, 868.4], [-8, 884.8], [14.5, 866.6]] as readonly P2[],
  /** THE TREES, each with its kind: groves in every corner, a belt along every wall, single ones by water and path. No blossom in winter. In the battle's ground
   *  trunks stand 3.7 m apart or more: every enemy gets through. ONLY THE LOWEST `trunk` M OF A TREE ARE SOLID, a column whose top sheds him, as a lantern's does:
   *  so no tree helps him up a wall. `kindWide`: how wide a crown of that kind is here, in m */
  trunk: 2.2,
  trees: {
    summer: [[59.8, 840.4, 'summer'], [61.6, 844.4, 'summer'], [61.2, 835.8, 'summer'], [47.2, 837.6, 'summer'], [64.8, 842, 'summer'], [44.4, 840.4, 'cedar'], [43.8, 835.6, 'summerWood'], [40.4, 840.4, 'summer'], [42, 844, 'summer'], [73.6, 836.8, 'summer'], [82.4, 835.2, 'summerWood'], [97.8, 835, 'summerWood'], [101.6, 835.8, 'summerWood'], [39.6, 835.8, 'summerWood'], [101.6, 840, 'cedar'], [105.8, 836.6, 'summerWood'], [105.8, 841.6, 'summerWood'], [109.6, 839, 'summer'], [109.6, 843.2, 'summer'], [106, 846.2, 'summerWood'], [110, 847.6, 'summer'], [109.4, 835.2, 'cedar'], [106.2, 850.6, 'summerWood'], [102.4, 849, 'cedar'], [110, 851.4, 'cedar'], [103, 852.8, 'summer'], [108.6, 855.2, 'summerWood'], [105, 856.4, 'summerWood'], [108.6, 859, 'summer'], [100.8, 856.4, 'summer'], [102.8, 859.6, 'summerWood'], [102.8, 844, 'summer'], [97, 856.6, 'summerWood'], [94, 859, 'summer'], [68.6, 841.6, 'summer']],
    // (26, as before the quarter was widened, and two more. Two stand by the seal's way, in the Shogun's opening shot, and two on the shore, which hide a tide; the rest line the walls and make the wood in the west: the lawn before the pagoda stays open)
    autumn: [[19.2, 841.6, 'gold'], [22.6, 851.6, 'red'], [10.9, 862.6, 'red'], [14.8, 863.2, 'gold'], [-35, 855, 'den'], [-26.4, 851, 'red'], [-26.2, 845.1, 'red'], [-23.6, 842, 'gold'], [-54.7, 826.5, 'red'], [-54.5, 832.6, 'red'], [-54.8, 838.4, 'red'], [-54.6, 844.5, 'gold'], [-54.7, 850.4, 'red'], [-49, 826, 'ginkgo'], [-43.5, 826.3, 'ginkgo'], [-38, 825.9, 'ginkgo'], [-32.5, 826.2, 'gold'], [-26.8, 826, 'gold'], [7.6, 826.2, 'ginkgo'], [AUTUMN_PAGODA_X - 12.5, 826, 'gold'], [25.4, 826.4, 'red'], [25.6, 832.2, 'red'], [-50.8, 846.5, 'red'], [-42.6, 845.2, 'red'], [-37.5, 847.5, 'red'], [-33.5, 828.5, 'red'],
      // (two more in front, the user: "Add a couple more trees in the front": on the lawn's far edge and before the south wall between the pagoda and the gate. A third by the terrace's steps closed the view into a row of crowns again)
      [-7.6, 857.2, 'gold'], [8.6, 831.8, 'red']],
    spring: [[88, 865.6, 'cherry'], [57.6, 881.4, 'cherry'], [63.6, 881.2, 'trail'], [34, 893.6, 'trail'], [44.6, 894.6, 'cherry'], [47.6, 889.4, 'weeping'], [62, 895.2, 'trail'], [66.6, 895.2, 'cherry'], [82.2, 895, 'cherry'], [50.1, 894.3, 'wall'], [36, 890.2, 'trail'], [43.6, 890.1, 'wall'], [89.8, 894.8, 'wall'], [95, 894.8, 'cherry'], [101, 895.3, 'cherry'], [106.6, 895.3, 'trail'], [110.3, 871.3, 'trail'], [110.3, 888.2, 'trail'], [109.9, 892.1, 'cherry'], [106.5, 868.3, 'trail'], [99.7, 871.5, 'trail'], [95.2, 867.4, 'wall'], [91, 872.6, 'wall'], [103.5, 888.2, 'trail'], [96.6, 888.9, 'trail'], [93.5, 872.1, 'wall'], [50.5, 872.9, 'cherry'], [79.5, 881.5, 'cherry'], [85.5, 881.7, 'trail'], [66.2, 864.9, 'trail'], [59.8, 864.8, 'cherry'], [77.6, 893.1, 'wall'], [73.4, 892.9, 'wall'], [88.9, 890, 'cherry'], [38.9, 894.5, 'wall'], [92.2, 891.7, 'trail'], [58, 895, 'wall'], [75.6, 889, 'cherry'], [62.4, 889.9, 'wall'], [81, 890.7, 'cherry'], [109.9, 865.8, 'trail'], [103.5, 892.3, 'cherry'], [66, 891.1, 'cherry'], [99.6, 891.2, 'trail'], [103.4, 870.5, 'cherry'], [70.3, 878.5, 'great']],
    winter: [[-30, 860.6, 'giantPine'], [-30.6, 855.3, 'pine'], [30.9, 890.7, 'pine'], [30.6, 895.1, 'pine'], [9.2, 889.6, 'pine'], [-28.2, 885.2, 'pine'], [-23.8, 894.2, 'pine'], [20.4, 893.6, 'pine'], [-54, 890.5, 'elder'], [-26.6, 881.5, 'bare'], [-43.6, 854.5, 'pine'], [-50, 854.5, 'giantPine'], [-9.3, 892.3, 'pine'], [19.8, 888.9, 'bare'], [-13.4, 890.8, 'pine'], [-22.4, 890.2, 'pine'], [-12.1, 894.9, 'pine'], [-54.9, 895.3, 'pine'], [-29.4, 894.8, 'pine'], [-55.2, 855.7, 'pine'], [-49.8, 891.2, 'pine'], [14.2, 887.8, 'bare'], [-13.7, 884.9, 'pine'], [-39.1, 890.6, 'pine'], [14.4, 883.8, 'bare'], [-10.1, 886.7, 'pine'], [10.5, 883.5, 'bare'], [7.5, 886.2, 'bare'], [-18.5, 887.7, 'pine'], [23.6, 891, 'pine'], [27, 893.7, 'bare'], [-46.5, 859.7, 'bare'], [-53.8, 885, 'giantPine'], [11.2, 894.2, 'bare'], [-48.2, 886.2, 'pine'], [-45.4, 894.7, 'pine'], [-38.8, 896, 'pine'], [13, 892.5, 'pine'], [-41.4, 859, 'bare'], [-44.1, 889.9, 'pine'], [-50.2, 895, 'giantPine'], [-18.9, 867.3, 'pine'], [-34.9, 895, 'bare'], [-54.8, 859.7, 'giantPine'], [-34.7, 890.1, 'pine'], [-31.6, 887.6, 'pine'], [26.6, 888.5, 'pine']],
  },
  kindWide: { summerWood: 8.5, summer: 7.3, cedar: 9, red: 7.7, gold: 7.7, den: 11, ginkgo: 6, cherry: 7.2, trail: 6.4, wall: 7.2, great: 11, weeping: 9, pine: 6.4, giantPine: 8, bare: 6, elder: 10 } as Record<GardenKind, number>,
  /** the weeping cherry leans over the lake toward here */
  weepingLeans: [52.5, 890.2] as P2,
  lanterns: [[23.9, 849], [39.4, 848], [12.6, 861.4], [1.2, 862.1], [9, 862.6], [1.2, 885.6], [9.2, 884.9], [-3.6, 887], [21.2, 847.4], [AUTUMN_PAGODA_X + 12, 834.4], [AUTUMN_PAGODA_X + 10.8, 841.6], [-22.2, 845.6], [-16.6, 850.6], [-18.8, 855.9], [-22.4, 861.4], [-28.8, 855.9], [-29.4, 888], [48.2, 851.6], [59.6, 880.6], [64.9, 892.6]] as readonly P2[],
  /** SUMMER's BAMBOO, thin over the whole quarter (the user: "Summer needs more bamboo spread out thinner, rather than clusters"): each place with one, two or three canes, at uneven distances, none on the line from the
   *  seal to the tower. Only drawn, no solids */
  thinBamboo: [[99.9, 835.6, 1], [45.3, 847.1, 2], [108.7, 842, 2], [42.3, 851.6, 2], [105.1, 854.8, 1], [108.8, 837.5, 1], [109.3, 853.7, 2], [102.8, 837.1, 3], [46.8, 853.3, 2], [101, 859.7, 1], [101.1, 846.1, 2], [99.7, 851.2, 2], [40.9, 849.4, 1], [38.9, 860.9, 2], [78.1, 858.5, 1], [106.6, 843.4, 2], [61.6, 846.3, 2], [40.8, 837.8, 2], [84.2, 836, 2], [91.9, 835, 2], [110, 857.5, 3], [89.7, 835.1, 2], [46.3, 835.1, 1], [100.2, 840.2, 2], [40.8, 853.6, 1], [74.6, 859.2, 1], [46.5, 842.9, 1], [67.1, 844.4, 3], [105.4, 847.7, 2], [73.8, 835, 1], [99.3, 854.2, 2], [95.9, 835, 3], [51, 849.9, 2], [104.6, 839.2, 1], [104.5, 852.8, 2], [96.7, 837.4, 1], [110.1, 845.2, 1], [80.3, 835.6, 2], [43, 848.7, 1], [109.9, 840.3, 1], [105.6, 834.9, 1], [103.7, 846.3, 2], [61.6, 842.5, 1], [107.5, 835.8, 2], [49.6, 852, 2], [93.8, 835.5, 2], [101.2, 842.7, 1], [97.9, 852.9, 1], [42.3, 845.3, 3], [107.2, 855.2, 2], [102.9, 855.3, 1], [104.6, 860.3, 1], [63.7, 844.4, 2], [41.4, 835.1, 1], [43.9, 842.2, 1], [110.5, 850, 1], [90.4, 858.6, 1], [106.6, 838.2, 1], [85.4, 858.3, 3], [79.8, 839.9, 2], [81.7, 859.8, 2], [45.9, 845.2, 3], [53.6, 850.6, 2], [66.4, 846.4, 2], [39, 849.7, 2], [68.9, 843.1, 1], [67.8, 858.7, 1], [98.8, 838.3, 1], [96.9, 854.6, 1], [86.5, 835.2, 1], [76.1, 857.6, 3], [108.3, 852, 1], [100, 848.8, 2], [39.3, 844.1, 1], [47, 839.9, 3], [56.3, 847.3, 2], [58.9, 837.3, 1], [39, 846.8, 1], [49, 845.7, 2], [48.4, 835, 1], [63.9, 847.4, 1], [59, 842.8, 3], [61.4, 839.3, 3], [45.1, 836.7, 2], [101.3, 838.3, 1], [106.7, 858.9, 1], [39.1, 839.1, 2], [39, 855.5, 2], [99.3, 857.6, 2], [43.5, 855.9, 1], [103.9, 842.6, 1]] as readonly (readonly [number, number, number])[],
} as const;
