// THE SUMMER WOOD (leg 2; the user: "I want the tree density thicker here too, to force you along the road to face the enemies",
// then "this whole region should really be a summer forrest maze with bandit and ninja camps"). The right bank from the red gate's
// landing to the arched bridge: green trees from the river to the hill, slow undergrowth between them, and the road winding through.
//
// ONE RECIPE with the far bank's autumn wood (farBank.ts, the same trees, gaps and slow ground), in green: a tree every 2.4 m or
// more, 1.6 m bark to bark, trunks nobody stands on or climbs; ferns beside the road, so the way ahead reads; dense growth
// (`Zone.dense`) everywhere off the road. The road is TOWN_ROAD (summerRoad.ts); the wood keeps off it.
import { BODY_SIZE, type Level } from '../../core/contract';
import { box3, Rng, type Box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { NINJA } from '../../mechanics/shared/tuning';
import { TRUNK_COLUMN_HEIGHT, trunkBaseRadius } from '../trunks';
import { Parts } from './kit';
import { feet } from './leg2';
import { FALLS_HILL_ON } from '../fallsHill';
import { RING_GROUND_ON } from '../ringGround';
import { keepersOn, SUMMER_KEEPERS, SUMMER_WOOD_ON, TOWN_FIGHTS } from './summerFights';
import { TOWN_ROAD } from './summerRoad';
import { SUMMER_TOWN_ON } from './summerTown';
import type { JourneyCtx, LegStructures } from './types';

/** Off: the right bank as it is (the village's own switch is SUMMER_TOWN_ON; the wood needs the village) */
export { SUMMER_WOOD_ON };

/** THE FOUR SWITCHES TOGETHER: the village, its two grounds (it throws without them) and the wood, which alone may stay off beside the
 *  village (`wood`). Returns what puts all four back as they were before this call. */
export function summerSwitches(on: boolean, wood = on): () => void {
  const four = [SUMMER_TOWN_ON, RING_GROUND_ON, FALLS_HILL_ON, SUMMER_WOOD_ON];
  const were = four.map((s) => s.on);
  SUMMER_TOWN_ON.on = RING_GROUND_ON.on = FALLS_HILL_ON.on = on;
  SUMMER_WOOD_ON.on = on && wood;
  return () => four.forEach((s, k) => { s.on = were[k]; });
}

/** THE LEFT PATH (the user, 2026-12-22: "summer maze needs to have a split path that goes across the river, so you can choose either
 *  route, but it will converge back with the main route"): off the road at the red gate, over a footbridge, through a wood of its own on
 *  the far bank, and back by stepping stones up the river under the town's wall, to the road at (-48.6, 98). */
export const LEFT_PATH: readonly (readonly [number, number])[] = [
  [-29.3, -9], [-28.4, -9], [-27.4, -9], [-26.5, -9], [-25.5, -9], [-24.6, -9], [-24, -8.9], [-23.5, -8.8], [-22.9, -8.6], [-22.5, -8.2],
  [-22.1, -7.8], [-21.7, -7.3], [-21.5, -6.8], [-21.4, -6.3], [-21.3, -5.7], [-21.3, -4.7], [-21.3, -3.7], [-21.3, -2.7], [-21.3, -1.7],
  [-21.3, -0.7], [-21.3, 0.3], [-21.2, 0.9], [-21, 1.5], [-20.7, 2], [-20.3, 2.4], [-19.8, 2.7], [-19.2, 2.9], [-18.6, 3], [-17.6, 3], [-16.6, 3],
  [-15.6, 3], [-14.6, 3], [-13.6, 3], [-12.6, 3], [-11.6, 3], [-10.6, 3], [-9.6, 3], [-8.6, 3], [-7.6, 3], [-6.6, 3], [-5.6, 3], [-4.6, 3],
  [-3.6, 3], [-2.6, 3], [-1.6, 3], [-0.6, 3], [0.4, 3], [1, 3.1], [1.6, 3.2], [2.2, 3.6], [2.7, 4], [3.1, 4.5], [3.4, 5], [3.5, 5.6], [3.7, 6.6],
  [3.9, 7.6], [4, 8.5], [4.2, 9.5], [4.3, 10.5], [4.5, 11.4], [4.6, 12.4], [4.8, 13.4], [4.9, 14.3], [5.1, 15.3], [5.2, 16.3], [5.4, 17.2],
  [5.5, 18.2], [5.7, 19.2], [5.8, 20.1], [5.6, 21.1], [5.4, 22.1], [5.1, 23.1], [4.8, 24], [4.5, 24.9], [4.1, 25.9], [3.6, 26.8], [3.2, 27.6],
  [2.7, 28.5], [2.3, 29.4], [1.9, 30.4], [1.6, 31.3], [1.3, 32.3], [1.3, 33.2], [1.3, 34.2], [1.4, 35.2], [1.5, 36.2], [1.7, 37.2], [1.8, 38.2],
  [2, 39.2], [2.4, 40.1], [2.8, 41], [3.4, 41.9], [3.9, 42.7], [4.5, 43.5], [5.1, 44.3], [5.6, 45.1], [6.2, 46], [6.6, 46.9], [7, 47.8], [7.2, 48.8],
  [7.3, 49.8], [7.5, 50.8], [7.6, 51.8], [7.6, 52.8], [7.6, 53.8], [7.4, 54.7], [7, 55.7], [6.5, 56.5], [6, 57.3], [5.3, 58.1], [4.7, 58.9],
  [4, 59.6], [3.4, 60.4], [2.7, 61.1], [1.9, 61.7], [1.1, 62.3], [0.2, 62.8], [-0.7, 63.2], [-1.6, 63.6], [-2.5, 64], [-3.4, 64.4], [-4.3, 64.8],
  [-5.3, 65.2], [-6.2, 65.7], [-7.1, 66.1], [-8, 66.5], [-8.9, 66.9], [-9.8, 67.4], [-10.7, 67.8], [-11.6, 68.3], [-12.4, 68.7], [-13.3, 69.2],
  [-14.2, 69.6], [-15.1, 70], [-16, 70.5], [-16.9, 70.9], [-17.9, 71.3], [-18.8, 71.6], [-19.7, 72], [-20.6, 72.4], [-21.6, 72.8], [-22.5, 73.2],
  [-23.4, 73.5], [-24.3, 74], [-25.2, 74.4], [-26.1, 74.9], [-26.9, 75.5], [-27.7, 76.1], [-28.4, 76.8], [-29.2, 77.4], [-29.9, 78.1], [-30.7, 78.7],
  [-31.4, 79.4], [-32, 80.2], [-32.6, 81], [-33, 81.9], [-33.3, 82.9], [-33.6, 83.8], [-33.8, 84.8], [-34.1, 85.8], [-34.3, 86.7], [-34.6, 87.7],
  [-34.9, 88.6], [-35.2, 89.6], [-35.5, 90.5], [-35.9, 91.5], [-36.2, 92.4], [-36.7, 93.3], [-37.1, 94.2], [-37.7, 95], [-38.4, 95.7], [-39.1, 96.4],
  [-39.9, 97], [-40.8, 97.6], [-41.7, 98], [-42.6, 98.2], [-43.6, 98.3], [-44.6, 98.3], [-45.6, 98.2], [-46.6, 98.2], [-47.6, 98.1], [-48.6, 98],
];

export const SUMMER_WOOD = {
  z0: -12,
  z1: 136,
  /** the hill's foot: [z, x], the wood grows from here ... */
  hill: [[-12, -58], [8, -56], [14, -52], [30, -54], [46, -59], [60, -59.5], [72, -63.5], [84, -65.5], [96, -67.5], [108, -67.5], [120, -69.5], [132, -71.5], [136, -71.5]],
  /** ... to this far from the water (the slow growth goes on 3 m over it: without that, the shore was a free way past every camp) */
  bank: 0.6,
  /** the far bank's wood: from its shore to the foot of the hill [z, x], south of the town's wall, on ground no higher than `top` */
  far: { z1: 81.5, top: 28, hill: [[-12, 27], [0, 28], [10, 24], [20, 20], [30, 19], [40, 20], [46, 24], [52, 30], [58, 34], [64, 42], [70, 50], [76, 54], [82, 56]] },
  /** THE MEADOW south of it, left of the footbridge [x0, z0, x1, z1]: planted like the rest (the user: "as many trees"). Its own seed:
   *  switching it off moves no other tree; its slow ground is `dense` */
  meadow: { on: true as boolean, box: [1, -42, 28, -12], dense: [[1, -42, 28, -24], [1, -26, 28, -11]] },
  /** BY THE FALLS' POOL (the user, 2026-12-23: "extend the summer trees into this region"): the wood goes on over the meadow west and south
   *  of it, up to the rock and the pool. Thrown last, from a seed of its own: no other tree moves. Open: the bank, the trail, the way
   *  from its end to the pool, and the line on which the road at the red gate sees the falls. No slow ground: nothing lies behind it */
  pool: { on: true as boolean, box: [-86, -25, -38, 4], top: 25, bank: 3, trail: 2.4, open: [[[-66, -20], [-84, -28], 3.5], [[-31, -16], [-88, -29], 2.2]] },
  /** THE GREEN TERRACE east of the pond, south of the meadow (the user, 2026-12-23: "fill this region out more with a mix of sakura and summer
   *  trees"), up to the drop. Its mound [x, z, radius], the sight of it from
   *  the pond (`view`: from, to, half its width) and the pond's bank stay open */
  terrace: { box: [3, -58, 49, -42], top: 25, bank: 3, mound: [12, -60, 5], view: [[-4, -50], [13, -60], 5.5] },
  /** THE MEADOW BY THE FALLS is summer wood (the user: "extend the summer trees into this region"): `pool` is its share of cherries, one here and there.
   *  THE TERRACE is a mix (the user, 2026-12-23: "fill this region out more with a mix of sakura and summer trees"): the share of cherries grows from
   *  `from` beside the wood to `to` at `over` metres from it. They stand `space` from every other tree: room for a full crown */
  mix: { pool: 0.12, from: 0.15, to: 0.8, over: 22, terrace: 12, space: 3.15, scale: [0.88, 1.25], slope: 30 },
  /** ... and THE FALLS SEEN FROM THE TOP OF THE POND STAIRS, over the camp: nothing grows between the eye and the sheet's two edges (`pad` m beside them) */
  sheet: { eye: [-38, -62], edges: [[-90, -38.5], [-90, -21.5]], pad: 2.5 },
  /** THE CHERRIES ROUND THE FISHERMAN'S HUT at the pond camp (the user, 2026-12-23: "add more dense sakura trees around this structure -
   *  dont block the camp for the ninjas"), after the sakura maze's own recipe. `open` [x0, z0, x1, z1]: the two men's fighting ground, the
   *  hut and its eaves, the bank before the camp, and the men's way out to the road */
  grove: {
    on: true as boolean, box: [-87, -70, -48, -41], top: 25,
    open: [[-75.2, -62, -58, -44], [-79, -58.5, -70, -46.5], [-74, -47, -54, -38], [-59, -56, -47, -50]],
    fire: [-66.5, -52.5], space: 3.15, clear: 1.7, water: 1.6, front: 4, scale: [0.88, 1.25], under: 1.5,
  },
  /** its dead end, with a find: one more shuriken for the rest of the run (the user, 2026-12-22); the pickup lies at its last point */
  find: [[5, 59], [16, 63], [28, 66], [38, 71]],
  /** the find's id (`Find.id`), FIXED FOR GOOD: the save keeps it; never counted, never changed, never given to another find
   *  (701 spring, 702 summer, 703 autumn, 704 winter: the game shell) */
  findId: 702,
  /** what stands by it, so that a man who comes up the trail knows the spot is meant: an old garden pagoda of five tiers, wished for `back` m past
   *  the find and `side` m to the left of it, so that the blade and its glint stand against the dark growth. No lantern: those are the village's lamps and the shrines that save. `scale`: 1.67 m to its tip, less than a man */
  findMark: { back: 1.4, side: 1.3, scale: 0.085 },
  /** the stone it lies on: half its width, and its top over the ground (he steps up 0.4 m) */
  findStone: { half: 0.4, h: 0.35 },
  /** THE FOOTBRIDGE (the user: "make sure the bridge aligns with both sides of the path and looks stylish"): along z 3, the path dead
   *  straight on its line past both ends, its deck as wide as the path and flush with the ground at x[0] and x[1]; a low arch walked on
   *  treads. Railings and posts stand outside the deck and are slide-off. Its drawing reads the solids (`fork-bridge-*`) */
  bridge: { x: [-16.5, -2], z: 3, width: 3.2, crown: 0.6, tread: 0.5, thick: 0.35, rail: { off: 0.1, thick: 0.2, h: 0.9 }, post: { side: 0.3, h: 1.5 } },
  /** the stones up the river: radius, spacing, height over the water */
  stones: { r: 0.75, every: 1.95, over: 0.25, z0: 70 }, // (45 cm of water between two: less than his footing, he sprints across)
  /** a lantern at the mouth of each path */
  lamps: [[-32.6, -5.6], [-25.2, -12]],
  /** clearings [x, z, radius]: the three camps, the River shrine, the way from the split to the footbridge, the path beside the archer's log pile, the find */
  clear: [[-41.5, 11.5, 5.5], [-44, 54, 5.5], [-60, 131.5, 5], [-57.4, 99.3, 4], [-24.5, -4, 4], [6.8, 40, 4.2], [38, 71, 3]],
  /** A FIRE IS A CAMP (the user, 2026-12-23: "this fire is way too close to the tree, there should be a small campsite here if there is going to be a fire"):
   *  round every fire of the maze no trunk nearer than `trunk` m, no bush, and no slow growth within `slow`; and by its tag it is drawn with what its men need
   *  (a log, blankets, a pot; `camp-ninja`: cloth on poles, a weapon rack). `yaw`: toward the road, that side stays open */
  camp: { trunk: 4.2, slow: 3.5 },
  /** ... and where the three reds sleep, behind their fire: no bush or fern under the cloth, before it or at the weapon rack (`leaves`: a bush's own width).
   *  Trees stay: the cloth hangs between them */
  sleep: { z: [122.3, 127.5], leaves: 0.9, x: [-69.8, -64] }, // (x last: game/levelPack.ts, `cols`)
  /** THE CAMPS on the road's long lanes, one fight each, out of each other's sight: bandits, bandits, and three reds before the bridge.
   *  Groups 210, 211, 212 (`late` in leg4.ts); an id is never used again */
  camps: [
    { key: 'wood camp 1', of: 'bandit', fire: [-37.4, 8.4], open: -90, tag: 'camp-bandit', who: [[2043, -34.8, 8.9], [2044, -37, 11.1], [2045, -44.4, 14.4]] }, // (two by their fire, the third over the road watches it)
    { key: 'wood camp 2', of: 'bandit', fire: [-44.3, 50.3], open: 0, tag: 'camp-bandit', who: [[2040, -47, 51], [2041, -41.6, 50.6], [2042, -44, 57.4]] },
    { key: 'bridge guard', of: 'blade', fire: [-64.3, 128], open: 90, tag: 'camp-ninja', who: [[2046, -63.5, 131], [2047, -62.7, 134], [2048, -55, 132.8]] },
  ],
  /** from the split he sees the footbridge: no trunk in this wedge of the near bank [from, bearings in degrees from +z toward +x], low growth only */
  sight: { from: [-29.3, -9], a0: 42, a1: 72, x1: -14 },
  /** THE LEFT PATH's FOUR, the quiet side (the Mechanics Lead, 2026-12-22: "a player who sneaks gets assassinations; one who runs gets
   *  found"): each a group of his own (213 to 216), taken one at a time. A switch of their own */
  quiet: {
    on: true as boolean,
    /** BESIDE the path, on its east side, 2.6 to 3.6 m off it: on the way north he walks ahead of a player from the bridge, his back to
     *  him. He stops three times on the way: he walks as fast as a sneaker (2.2 m/s), so only his stops let one catch up; back
     *  he goes without a stop. `open`: the strip he walks in, no growth and no trunk [x0, z0, x1, z1]. `box`: his own ground (`guardBox`),
     *  his round and the path beside it; he follows nobody north, to the archer */
    first: { id: 2050, round: [[9, 17.2], [8.6, 19.45], [8.2, 21.7], [7.8, 23.95], [7.4, 26.2]], open: [6.6, 15.9, 10.4, 27.5], box: [1.5, 14.5, 11, 27] },
    /** on a low lookout, a log pile between her and the path to come up behind [x0, z0, x1, z1, height]; so far from the river that the
     *  right path is out of her bow's reach and of her sight once alarmed. `watch`: the path south and north of the pile, so far apart
     *  that while she looks at one end the other is out of her eyes' corner: he slips round the pile then.
     *  `screen`: a second pile, between her and the first sentry's ground. It stands by HIS ground: her eyes are 3.55 m up, over a 2.6 m
     *  pile near her she would see all of it. 2.6 m at least, higher where the ground makes her look over it. `lean`: how far from the
     *  middle of her stand she may be for that.
     *  `strip` [x0, z0, x1, z1]: SLOW GROWTH FOR THE QUIET PLAYER. North of the long pile the path lies open to her, and from the west her stand is in
     *  the second sentry's sight. So he leaves the path behind the long pile, where she cannot see him, goes round its west end, along to
     *  the short pile and on to the SOUTH side of her stand, which hides him from the sentry; up from there at its south-east corner, the one side
     *  she never looks to. Crouching in it he is seen from 2.5 m, running he is slow, and heard from 12 m. The boxes overlap, so that no seam is
     *  bare; each keeps 1.2 m off the path and out of both sentries' boxes, and ends at the foot of her stand: it hides no enemy */
    /** `box` (`guardBox`): off her stand she keeps to the ground round it. A player who never struck her drove her 100 m to the village's bridge, 3 of 10, and
     *  launched beside him there she would lift him to 3.15 m under the wall's top (the Movement Audit and the Mechanics Lead, 2026-12-23). It ends short of
     *  both sentries' boxes, and where the ground round the white one's circle begins (its radius and 13 m): there she may not draw at the player, and driven
     *  into it she stood cornered for up to 56 s without a shot (the Mechanics Lead: z 45, not 50) */
    archer: { id: 2051, box: [-1, 29.5, 16, 45], at: [11.4, 40.6], stand: { half: 1.1, h: 2, lean: 0.7, air: 2 }, cover: [7.5, 38.7, 8.3, 41.3, 2.6], screen: [4.6, 28.6, 11, 29.4, 2.6], watch: [[1.3, 32.3], [4.3, 43.3]],
      strip: [[4.7, 27.5, 8, 29.6], [4.45, 27.9, 6, 29.6], [4.05, 28.6, 7.4, 33.4], [5, 32.6, 8.4, 36.4], [6.9, 34.9, 11.6, 38.7], [9.2, 36.6, 13.2, 39.5]] },
    /** on the path, stopping on the way north as the first does. He turns 5 m short of the white one's trigger: who takes him, or fights
     *  him there, does not wake the next. `box`: up to where the path turns to the river, far short of the stones */
    second: { id: 2052, round: [[8.6, 54], [7.57, 55.5], [6.53, 57], [5.5, 58.5]], box: [2.5, 50.5, 11.5, 60] },
    /** hidden off the last bend; he rises as the player passes `at`, so that his first strike falls well before the stones.
     *  No `ambush.leash`: the contract keeps that for a walled court (its box must lie inside one). He has the ordinary leash, 18 m
     *  from `trigger` */
    white: { id: 2053, at: [-10, 71.6], trigger: [1.5, 62], radius: 4 },
  },
  /** THE GATE KEEPERS, one switch (`keepers.on`), and the cache's own (`keepers.cache`): their numbers stand in summerFights.ts */
  keepers: SUMMER_KEEPERS,
  /** the open bank before the bridge */
  view: { x0: -63, x1: -46, z0: 121 },
  /** the way to the falls camp, off the first bend: open ground, a narrower path */
  falls: [[-34, 1], [-46, -3], [-58, -10], [-66, -20], [-67.6, -23.2]], // (almost to the water: from there he must see where it begins)
  /** THE REED BEDS [z0, z1] across the river, from the wood to the town's wall: without them, wading up the middle passed every camp */
  reeds: { beds: [[101, 108], [111, 120]], cell: 1.1 },
  /** the slow shallows, shown (World Art 2): waist-high tufts, staggered from the bank out to where the slow growth ends, the water in
   *  sight between them, no gap wide enough to look like a safe lane */
  fringe: { out: 3.4, cell: 1.25, scale: [0.65, 0.95] },
  tree: { space: 2.4, gap: 1.6, road: 2.8, water: 1.6, slope: 45, scale: [1.25, 1.65] },
  under: { cell: 1.5, road: 2.2, low: 4.6 },
  /** the quiet player's strip (`quiet.archer.strip`), drawn: bushes a metre high, `cell` m apart, `road` m off the path's middle, `off` m off the piles and
   *  her stand, and two more (`at`) in the narrow turn round the long pile's west end, where chance might leave a gap; no trunk stands nearer to it than `trunk` */
  strip: { cell: 0.9, road: 1.4, off: 0.1, at: [[4.3, 28.7], [4.3, 29.7]], trunk: 0.4, scale: [1, 1.35] },
  /** a slow box's top over the highest ground under it, and over any rock in it */
  top: { ground: 8, rock: 4.4 },
} as const;

/** THE SLOW BOXES [x0, z0, x1, z1], overlapping on purpose (the growth's depth counts inside each box alone). Chosen greedily over a
 *  1 m grid of the wood: every cell stands 2.5 m deep in one of them, or as deep as the wood is there; then the 45 that added least taken
 *  out again (leg 2 may have 160 zones): 28 of 9,041 m² at the edges are no longer slow. */
export const SUMMER_WOOD_DENSE: readonly (readonly [number, number, number, number])[] = [
  [12, -13, 28, 60], [-62, 22, -31, 48], [-10, 70, 33, 83], [-73, 73, -50, 96], [-7, -13, 36, 0], [-21, 75, 63, 83], [-10, 26, -1, 61],
  [-54, 102, -41, 121], [8, -13, 28, 35], [-61, -2, -48, 50], [-49, 60, -26, 69], [-2, 66, 22, 83], [-8, 6, 1, 27], [-48, -13, -32, -6],
  [-13, 42, 1, 60], [22, 50, 37, 63], [-74, 78, -66, 136], [-19, -13, -10, 0], [42, 67, 56, 83], [-71, 67, -57, 99], [-73, 77, -45, 91],
  [10, 43, 31, 59], [-41, 59, -30, 75], [-20, 6, -14, 36], [-62, 23, -28, 40], [-62, 18, -39, 48], [-32, 2, -23, 17], [-38, 56, -24, 64],
  [-16, 50, -6, 63], [33, 58, 44, 67], [-61, -3, -50, 53], [-6, 68, 29, 83], [-51, 101, -39, 115], [6, -13, 34, 8], [-14, 45, 3, 57],
  [-22, 6, -12, 23], [-14, 72, 35, 83], [-8, 9, 2, 25], [2, 64, 14, 83], [-44, -13, -33, -4], [-78, 119, -63, 127], [-39, 57, -33, 78],
  [-40, 21, -34, 50], [-62, 25, -26, 34], [-53, 60, -25, 66], [-29, 5, -20, 18], [-18, 55, -10, 65], [-73, 74, -48, 94], [-78, 114, -65, 130],
  [-73, 72, -52, 97], [-74, 78, -44, 89], [-56, 103, -39, 112], [-24, 76, 63, 83], [18, 53, 40, 62], [-23, 38, -17, 47], [-32, 54, -23, 62],
  [-62, 22, -30, 46], [-69, 60, -59, 100], [-15, 49, 5, 55], [-21, 32, -15, 42], [0, 65, 18, 83], [-4, 67, 26, 83], [7, -13, 32, 14],
  [-65, 0, -42, 5], [-53, -13, -32, -9], [-19, 74, 37, 83], [-25, 44, -19, 52], [-35, 4, -22, 16], [29, 54, 41, 65], [-12, 37, -3, 62],
  [4, 63, 12, 83], [-72, 70, -55, 98], [-76, 90, -62, 103], [-20, 59, -14, 67], [-8, 16, 3, 23], [-61, 13, -47, 49], [-26, 6, -11, 19],
  [-41, -13, -34, -3], [-52, 59, -47, 67], [1, -13, 36, 1], [41, 63, 50, 70], [-9, 20, 0, 29], [-26, 47, -20, 54], [-31, 1, -24, 17],
  [-61, -6, -55, 56], [-8, 69, 31, 83], [-62, 20, -36, 48], [-62, 24, -27, 37], [-24, 41, -18, 49], [-38, 56, -35, 81], [-27, 78, 64, 83],
  [-15, 47, 4, 56], [-40, 58, -31, 76], [15, 56, 42, 61], [26, 53, 40, 64], [-35, 55, -27, 71], [-70, 64, -58, 99], [-64, -1, -47, 10],
  [-12, 71, 34, 83], [39, 74, 62, 83], [-36, 5, -20, 10], [-63, 26, -25, 31], [-17, 73, 35, 83], [-41, 21, -33, 49], [-51, -13, -32, -8],
  [-74, 79, -43, 84], [7, 24, 28, 35], [-13, 44, 2, 59], [-19, 57, -12, 66], [-21, 6, -12, 25], [-51, 60, -26, 68], [-21, 62, -16, 68],
  [-17, 52, -8, 64], [-22, 36, -16, 44], [-63, 26, -57, 59], [-46, 101, -42, 126], [39, 59, 45, 68], [-68, 44, -61, 102], [-61, -8, -58, 63],
  [11, 41, 30, 59], [-65, 0, -43, 6], [-61, -4, -51, 53], [41, 72, 61, 83], [-73, 75, -47, 93], [-47, 60, -27, 70], [-24, 6, -11, 20],
  [5, 29, 28, 35], [11, -13, 28, 39], [-78, 118, -64, 128], [-27, 50, -21, 57], [-61, -7, -56, 57], [42, 65, 53, 83], [-80, 133, -65, 136],
  [-42, 60, -29, 74], [-23, 66, -18, 69], [-67, 41, -54, 55], [-72, 69, -64, 105], [-30, 53, -22, 59], [-66, 38, -60, 101], [-75, 84, -49, 95],
  [-66, 38, -52, 54], [-65, -1, -46, 8], [5, -13, 36, 3], [-61, 16, -45, 48], [-58, 105, -39, 111], [-44, 60, -28, 72], [9, -13, 28, 36],
  [-11, 31, -6, 63], [-54, 102, -40, 119], [-20, 6, -13, 31],
];

type XZ = readonly [number, number];
type Rect = readonly [number, number, number, number];
/** ... AND WITH THE KEEPERS ON: every box that reached into the find's oval, its trail or the knight's ring is gone, and these stand round them instead,
 *  chosen the same way over what those had held. North of z 79.5 they run unbroken into the town's wall over the oval's whole length: it
 *  keeps a man in the air off the wall. As many come as go (leg 2 may have 160 zones). */
export const SUMMER_KEEPERS_DENSE: readonly Rect[] = [
  ...SUMMER_WOOD_DENSE.filter(([x0, z0, x1, z1]) => {
    const clears = (x: number, z: number, r: number) => Math.hypot(Math.max(x0 - x, x - x1, 0), Math.max(z0 - z, z - z1, 0)) >= r;
    const K = SUMMER_KEEPERS;
    // (and off the find's trail, which lies elsewhere with the keepers on: 1.7 m from its middle, asked every 0.2 m)
    const trail = K.find.slice(1).every(([bx, bz], k) => {
      const [ax, az] = K.find[k];
      const n = Math.floor(Math.hypot(bx - ax, bz - az) / 0.2) + 1;
      return Array.from({ length: n + 1 }, (_, q) => clears(ax + ((bx - ax) * q) / n, az + ((bz - az) * q) / n, 1.7)).every(Boolean);
    });
    return trail && clears(K.knight.at[0], K.knight.at[1], K.knight.clear) && (z0 >= 79.5 || K.oval.every(([x, z, r]) => clears(x, z, r)));
  }),
  [-10, 70, 24.5, 83], [-24, 76, 30.5, 83], [0, 65, 16, 83], [52.5, 72, 61, 83], [34, 79.5, 54, 84], [12.5, 50, 37, 60], [-17, 73, 27.5, 83], [-26.5, 78, 41.5, 83],
  [-6, 68, 21.5, 83], [52, 75.5, 63, 83], [4, 63, 11.5, 83], [33, 63, 50, 67], [23.5, 56, 42, 62.5], [52.5, 67, 56, 83], [-12, 71, 25.5, 83], [-19, 74, 28.5, 83],
  [-4, 67, 17.5, 83], [-24, 77, 35, 83], [2, 64, 14, 83], [50.5, 78, 64, 83], [-8, 69, 23.5, 83], [33, 59, 45, 67], [-14, 72, 26.5, 83], [49, 65, 53, 68], [-21, 75, 29, 83],
];

/** THE CLEARINGS WITH THE KEEPERS ON: the find's old one and the River shrine's grow over; the oval and the knight's ring are open. (0.5 m
 *  more than their size: these are measured to a tree's middle, and no bark stands inside) */
const KEEPERS_CLEAR: readonly (readonly [number, number, number])[] = [
  ...SUMMER_WOOD.clear.filter(([x, z]) => !isAt([x, z], TOWN_FIGHTS.shrines.outside.at) && !isAt([x, z], SUMMER_WOOD.find[SUMMER_WOOD.find.length - 1])),
  ...SUMMER_KEEPERS.oval.map(([x, z, r]) => [x, z, r + 0.5] as const),
  [SUMMER_KEEPERS.knight.at[0], SUMMER_KEEPERS.knight.at[1], SUMMER_KEEPERS.knight.clear + 0.5],
];
function isAt(a: XZ, b: XZ): boolean { return a[0] === b[0] && a[1] === b[1]; }
/** the find's trail, the clearings [x, z, radius] and the slow boxes as this build has them */
export const findTrail = (): readonly XZ[] => (keepersOn() ? SUMMER_KEEPERS.find : SUMMER_WOOD.find);
export const clearings = (): readonly (readonly [number, number, number])[] => (keepersOn() ? KEEPERS_CLEAR : SUMMER_WOOD.clear);

/** a slow box less `hole`: what is left on its four sides, each as long as it can be (they overlap: the depth counts inside each alone) */
const around = ([x0, z0, x1, z1]: Rect, [hx0, hz0, hx1, hz1]: Rect): Rect[] =>
  x0 >= hx1 || x1 <= hx0 || z0 >= hz1 || z1 <= hz0
    ? [[x0, z0, x1, z1]]
    : ([[x0, z0, hx0, z1], [hx1, z0, x1, z1], [x0, z0, x1, hz0], [x0, hz1, x1, z1]] as Rect[]).filter(([a, b, c, d]) => c - a > 0.01 && d - b > 0.01);
/** where the line a → b leaves the rectangle, as a share of its length; null: it passes it by */
const leaves = (a: { x: number; z: number }, b: { x: number; z: number }, [x0, z0, x1, z1]: Rect): number | null => {
  let [t0, t1] = [0, 1];
  for (const [p, d, lo, hi] of [[a.x, b.x - a.x, x0, x1], [a.z, b.z - a.z, z0, z1]]) {
    if (Math.abs(d) < 1e-9) {
      if (p < lo || p > hi) return null;
      continue;
    }
    t0 = Math.max(t0, Math.min((lo - p) / d, (hi - p) / d));
    t1 = Math.min(t1, Math.max((lo - p) / d, (hi - p) / d));
  }
  return t0 < t1 ? t1 : null;
};
const segD = (x: number, z: number, p: readonly XZ[]) => {
  let d = Infinity;
  for (let i = 1; i < p.length; i++) {
    const [ax, az] = p[i - 1];
    const [ex, ez] = [p[i][0] - ax, p[i][1] - az];
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
    d = Math.min(d, Math.hypot(ax + ex * t - x, az + ez * t - z));
  }
  return d;
};
const r3 = (v: number) => Math.round(v * 1000) / 1000;
/** the road outside the wall */
const OUTSIDE = TOWN_ROAD.slice(0, TOWN_ROAD.findIndex(([x, z]) => x > -37.9 && z > 130) + 1);

export function woodAt(x: number, z: number): boolean {
  const W = SUMMER_WOOD;
  if (z < W.z0 || z > W.z1) return false;
  let k = 1;
  while (k < W.hill.length - 1 && W.hill[k][0] < z) k++;
  const [a, b] = [W.hill[k - 1], W.hill[k]];
  if (x < a[1] + ((b[1] - a[1]) * (z - a[0])) / (b[0] - a[0])) return false;
  if (x > W.view.x0 && x < W.view.x1 && z > W.view.z0) return false;
  if (segD(x, z, W.falls) < 2) return false;
  return !clearings().some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r);
}

/** the far bank's wood on the plan (its shore and its ground are the planting's to check) */
export function farWoodAt(x: number, z: number): boolean {
  const W = SUMMER_WOOD;
  if (z < W.z0 || z > W.far.z1) return false;
  const H = W.far.hill;
  let k = 1;
  while (k < H.length - 1 && H[k][0] < z) k++;
  const [a, b] = [H[k - 1], H[k]];
  if (x > a[1] + ((b[1] - a[1]) * (z - a[0])) / (b[0] - a[0])) return false;
  if (segD(x, z, findTrail()) < 1.8) return false;
  return !clearings().some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r);
}

/** The wood and its camps, a late structure of its own (after the village: `town` is what that has built). */
export function journeySummerWood(ctx: JourneyCtx, town: LegStructures): LegStructures {
  const W = SUMMER_WOOD;
  const K = SUMMER_KEEPERS;
  const keepers = keepersOn();
  const FIND = findTrail();
  const P = new Parts(ctx.terrain, 2, 0);
  const th = (x: number, z: number) => P.hf.height(x, z);
  const phys = new PhysicsWorld({ name: 'summer-wood', terrain: ctx.terrain, solids: [], zones: [], rivers: [...ctx.ground.rivers] } as unknown as Level);
  // (the right bank: the river's wet side is the wood's end)
  const river = ctx.ground.rivers.flatMap((r) => (r.widths[0] >= 8 ? r.points.map((p, k) => [p.x, p.y, r.widths[k] / 2] as const) : [])).filter(([x, z]) => x > -75 && x < 10 && z > -20 && z < 170).sort((a, b) => a[1] - b[1]);
  const across = (z: number, side: 1 | -1) => {
    let i = 1;
    while (i < river.length - 1 && river[i][1] < z) i++;
    const [a, b] = [river[i - 1], river[i]];
    const t = Math.max(0, Math.min(1, (z - a[1]) / (b[1] - a[1] || 1)));
    return a[0] + side * a[2] + (b[0] + side * b[2] - a[0] - side * a[2]) * t;
  };
  const shore = (z: number) => across(z, -1);
  const farShore = (z: number) => across(z, 1);
  const near = (x: number, z: number) => woodAt(x, z) && x < shore(z) - W.bank;
  const far = (x: number, z: number) => farWoodAt(x, z) && x > farShore(z) + W.bank && th(x, z) < W.far.top;
  const M = W.meadow;
  const meadow = (x: number, z: number) => M.on && x > M.box[0] && z > M.box[1] && x < M.box[2] && z < M.box[3] && th(x, z) < W.far.top;
  const wet = (x: number, z: number, m: number) => [[0, 0], [m, 0], [-m, 0], [0, m], [0, -m]].some(([dx, dz]) => !!phys.waterAt(x + dx, z + dz));
  const off = (x: number, z: number) => Math.min(segD(x, z, OUTSIDE), segD(x, z, LEFT_PATH));
  const inside = (x: number, z: number, [x0, z0, x1, z1]: Rect) => x > x0 && x < x1 && z > z0 && z < z1;
  const sheet = (x: number, z: number) => {
    const { eye: [ex, ez], edges: [a, b], pad } = W.sheet;
    const side = ([px, pz]: XZ) => (px - ex) * (z - ez) - (pz - ez) * (x - ex);
    return side(a) * side(b) < 0 || segD(x, z, [W.sheet.eye, a]) < pad || segD(x, z, [W.sheet.eye, b]) < pad;
  };
  const pool = (x: number, z: number) => W.pool.on && inside(x, z, W.pool.box) && !near(x, z) && th(x, z) < W.pool.top && segD(x, z, W.falls) > W.pool.trail
    && W.pool.open.every(([a, b, r]) => segD(x, z, [a, b]) > r) && !clearings().some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r) && !wet(x, z, W.pool.bank) && !sheet(x, z);
  const terrace = (x: number, z: number) => W.pool.on && inside(x, z, W.terrace.box) && !meadow(x, z) && th(x, z) < W.terrace.top
    && Math.hypot(x - W.terrace.mound[0], z - W.terrace.mound[1]) > W.terrace.mound[2] && segD(x, z, [W.terrace.view[0], W.terrace.view[1]]) > W.terrace.view[2] && !wet(x, z, W.terrace.bank);
  const grove = (x: number, z: number) => W.grove.on && inside(x, z, W.grove.box) && th(x, z) < W.grove.top && !W.grove.open.some((o) => inside(x, z, o)) && !sheet(x, z);
  const grows = (x: number, z: number) => near(x, z) || far(x, z) || meadow(x, z) || pool(x, z) || terrace(x, z);
  const hides = (x: number, z: number) => {
    const a = (Math.atan2(x - W.sight.from[0], z - W.sight.from[1]) * 180) / Math.PI;
    return a > W.sight.a0 && a < W.sight.a1 && x < W.sight.x1;
  };
  const slope = (x: number, z: number) => (Math.atan(Math.hypot(th(x + 1, z) - th(x - 1, z), th(x, z + 1) - th(x, z - 1)) / 2) * 180) / Math.PI;
  const solids = [...ctx.ground.solids, ...town.solids].filter((s) => s.box.max.x > -95 && s.box.min.x < 62 && s.box.max.z > -80 && s.box.min.z < 150);

  /** room for a whole crown (the woods artist: no tree squeezed against rock): within `reach` nothing stands 2 m over the trunk's foot, ground or solid */
  const roomy = (x: number, z: number, reach: number) => {
    const y = th(x, z) + 2;
    for (const k of [0.5, 1]) for (let a = 0; a < 16; a++) if (th(x + Math.sin((a * Math.PI) / 8) * reach * k, z + Math.cos((a * Math.PI) / 8) * reach * k) > y) return false;
    return !solids.some((s) => s.tag !== 'trunk' && s.box.max.y > y && s.box.min.y < y + 6 && Math.max(s.box.min.x - x, x - s.box.max.x, s.box.min.z - z, z - s.box.max.z) < reach);
  };
  const reachOf = (pink: boolean, scale: number) => (pink ? 4.2 : 4.8) * scale + 0.7;

  // (the left path's four, when they are on: the first sentry's strip and the archer's second pile stand free. A tree there is left out
  //  AFTER it has taken its place among the others, so no other tree moves)
  const bare: { box: Rect; gap: number }[] = [];
  if (W.quiet.on) {
    const [x0, z0, x1, z1] = W.quiet.archer.screen;
    bare.push({ box: W.quiet.first.open, gap: 0 }, { box: [x0, z0, x1, z1], gap: W.tree.gap });
    for (const { box: [a, b, c, d] } of bare) P.clear(a, b, c, d, { trees: true, undergrowth: true, zones: false, rocks: true });
    // (no trunk through the archer's stand and no bough across it: `air` metres of open ground round it, so that he sees her up there)
    const { at: [ax, az], stand: { half, air } } = W.quiet.archer;
    bare.push({ box: [ax - half, az - half, ax + half, az + half], gap: air });
    P.clear(ax - half - 0.5, az - half - 0.5, ax + half + 0.5, az + half + 0.5, { trees: true, undergrowth: true, zones: false, rocks: true });
    // (and none in the quiet player's strip: he must get through. Its bushes are planted below, on their own)
    for (const [a, b, c, d] of W.quiet.archer.strip) {
      bare.push({ box: [a, b, c, d], gap: W.strip.trunk });
      P.clear(a - 0.8, b - 0.8, c + 0.8, d + 0.8, { trees: true, undergrowth: false, zones: false, rocks: true });
    }
  }
  // (the ink cache where the two paths meet lies in the open, and so does its place when it is switched off: the cache alone comes and goes)
  if (keepers) {
    const { at: [cx, cz], clear: c } = K.cacheAt;
    bare.push({ box: [cx - c, cz - c, cx + c, cz + c], gap: 0 });
    P.clear(cx - c, cz - c, cx + c, cz + c, { trees: true, undergrowth: true, zones: false, rocks: true });
    // (and none in the timber stacks on the three reds' bank)
    const st = K.reds.stacks;
    bare.push({ box: [st.x[0], st.z[0], st.x[1], st.z[st.z.length - 1]], gap: W.tree.gap });
    P.clear(st.x[0] - 0.6, st.z[0] - 0.6, st.x[1] + 0.6, st.z[st.z.length - 1] + 0.6, { trees: true, undergrowth: true, zones: false, rocks: true });
    // (and no tree against the sorcerer's log pile)
    const [px0, pz0, px1, pz1] = K.pile;
    bare.push({ box: [px0, pz0, px1, pz1], gap: W.tree.gap });
    P.clear(px0 - 0.6, pz0 - 0.6, px1 + 0.6, pz1 + 0.6, { trees: true, undergrowth: true, zones: false, rocks: true });
  }
  const bed = { x0: W.sleep.x[0] - W.sleep.leaves, x1: W.sleep.x[1] + W.sleep.leaves, z0: W.sleep.z[0] - W.sleep.leaves, z1: W.sleep.z[1] + W.sleep.leaves };
  P.clear(bed.x0, bed.z0, bed.x1, bed.z1, { trees: false, undergrowth: true, zones: false });
  // (round every fire: see `camp`)
  for (const { fire: [cx, cz] } of W.camps) {
    const c = W.camp.trunk;
    bare.push({ box: [cx, cz, cx, cz], gap: c });
    P.clear(cx - c, cz - c, cx + c, cz + c, { trees: true, undergrowth: true, zones: false, rocks: true });
  }
  const isBare = (x: number, z: number, r: number) => bare.some(({ box: [a, b, c, d], gap }) => Math.max(a - x, x - c, b - z, z - d) < gap + r);

  // ---- the trees: thrown over the plan alone, in an order drawn from the seed; then each is kept or dropped on its own ground
  const throws: { x: number; z: number; k: number; seed: number; b: number }[] = [];
  for (const [salt, x0, x1, z0, z1, here] of [[0x50a3e, -73, -10, W.z0, W.z1, near], [0x71c5b, -34, 58, W.z0, W.far.z1, far], [0x3d2f7, M.box[0], M.box[2], M.box[1], M.box[3], meadow], [0x5e9d1, W.pool.box[0], W.pool.box[2], W.pool.box[1], W.pool.box[3], pool], [0x1f7a3, W.terrace.box[0], W.terrace.box[2], W.terrace.box[1], W.terrace.box[3], terrace]] as const) {
   const rng = new Rng((Math.imul(ctx.seed, 73856093) ^ salt) >>> 0 || 1);
   const from = throws.length;
   for (let z: number = z0; z < z1; z += 0.9)
    for (let x = x0; x < x1; x += 0.9) {
      const t = { x: r3(x + rng.range(0, 0.9)), z: r3(z + rng.range(0, 0.9)), k: rng.next(), seed: rng.int(1, 1 << 30), b: rng.next() };
      if (here(t.x, t.z) && off(t.x, t.z) > W.tree.road && !hides(t.x, t.z)) throws.push(t);
    }
   throws.splice(from, Infinity, ...throws.slice(from).sort((p, q) => p.k - q.k));
  }
  const kept: [number, number, number][] = [];
  const maple = (x: number, z: number, r: number, scale: number, seed: number, yaw: number) => {
    const y = th(x, z);
    P.decor('maple', x, z, { y, scale, seed, yaw, tag: 'summer summer-wood' }); // (a list of words: World Art draws `summer-wood` with its two light crowns)
    trunk(x, y, z, r);
  };
  const trunk = (x: number, y: number, z: number, r: number) => {
    Object.assign(P.solid(box3(x - r, y - 0.6, z - r, x + r, y + TRUNK_COLUMN_HEIGHT, z + r), 'wood', { tag: 'trunk', shape: 'cylinder' }), { climbable: false, slideTop: true });
  };
  for (const t of throws) {
    const { x, z } = t;
    const scale = r3(W.tree.scale[0] + (W.tree.scale[1] - W.tree.scale[0]) * t.b);
    let seed = t.seed; // (two of World Art's six maples: fewer kinds, fewer draws)
    while (((Math.imul(seed ^ (seed >>> 16), 0x45d9f3b) >>> 0) >>> 7) % 6 >= 2) seed++;
    // (by the pool: maples, and a cherry here and there; on the terrace the share of cherries grows away from the wood)
    const [byPool, onTerrace] = [pool(x, z), terrace(x, z)];
    const share = byPool ? W.mix.pool : onTerrace ? W.mix.from + (W.mix.to - W.mix.from) * Math.min(1, (M.box[1] - z) / W.mix.terrace) : 0;
    const pink = ((t.seed >>> 9) % 1000) / 1000 < share;
    const pk = r3(W.mix.scale[0] + (W.mix.scale[1] - W.mix.scale[0]) * t.b);
    const r = pink ? r3(0.382 * (0.9 + 0.13 * pk) + 0.023 * (t.seed % 3)) : (trunkBaseRadius('maple', scale, seed) as number);
    if (kept.some((q) => Math.hypot(q[0] - x, q[1] - z) < Math.max(byPool || onTerrace ? W.mix.space : W.tree.space, q[2] + r + W.tree.gap + 0.05))) continue;
    kept.push([x, z, r]);
    if (isBare(x, z, r)) continue;
    if (slope(x, z) > (byPool || onTerrace ? W.mix.slope : W.tree.slope) || wet(x, z, W.tree.water)) continue;
    if ((byPool || onTerrace) && !roomy(x, z, reachOf(pink, pink ? pk : scale))) continue;
    if (solids.some((s) => Math.max(s.box.min.x - x, x - s.box.max.x, s.box.min.z - z, z - s.box.max.z) < W.tree.gap + r)) continue;
    const y = th(x, z);
    if (!pink) { maple(x, z, r, scale, seed, r3(t.b * Math.PI * 2)); continue; }
    P.decor('blossom', x, z, { y, scale: pk, seed: t.seed, yaw: r3(t.k * Math.PI * 2), tag: 'sakura-trail' });
    trunk(x, y, z, r);
  }
  // THE SORCERER's LOG PILE: as high as it takes to hide a man's head anywhere within 14 m of the knight from the eyes of one at the post
  if (keepers) {
    const [ex, ez] = K.sorcerer.at;
    const eye = { x: ex, y: th(ex, ez) + NINJA.eyeHeight, z: ez };
    const [x0, z0, x1, z1, low] = K.pile;
    const under = P.range(x0, z0, x1, z1);
    let top = under.max + low;
    for (let i = -14; i <= 14; i++)
      for (let j = -14; j <= 14; j++) {
        const [px, pz] = [K.knight.at[0] + i, K.knight.at[1] + j];
        if (Math.hypot(i, j) > 14 || slope(px, pz) > 50) continue;
        const head = { x: px, y: th(px, pz) + BODY_SIZE.player.height, z: pz };
        const t = leaves(eye, head, [x0, z0, x1, z1]);
        if (t !== null) top = Math.max(top, eye.y + (head.y - eye.y) * t + 0.1);
      }
    P.solid(box3(x0, under.min - 0.4, z0, x1, top, z1), 'wood', { tag: 'log-pile', key: 'find-log-pile' }).slideTop = true;
  }

  // ---- the undergrowth (drawn only): bushes and ferns; beside the road ferns alone, so the way ahead reads
  // (none on the straight line from the trail's mouth to the find, 1.3 m off the trail at its last bend: the glint is seen from the path)
  const glint: readonly XZ[] = [FIND[0], FIND[FIND.length - 1]];
  const C = W.under.cell;
  for (let j = Math.floor(W.terrace.box[1] / C); j * C < W.z1; j++)
    for (let i = Math.floor(W.pool.box[0] / C); i * C < 58; i++) {
      const q = new Rng((Math.imul(ctx.seed, 73856093) ^ Math.imul(i * 7 + 7919, 19349663) ^ Math.imul(j, 83492791)) >>> 0 || 1);
      const x = r3((i + q.next()) * C);
      const z = r3((j + q.next()) * C);
      const d = off(x, z);
      if (!grows(x, z) || d < W.under.road || segD(x, z, glint) < 1.1 || slope(x, z) > 45 || wet(x, z, 0.5) || isBare(x, z, 0)) continue;
      if (solids.some((s) => x > s.box.min.x - 0.4 && x < s.box.max.x + 0.4 && z > s.box.min.z - 0.4 && z < s.box.max.z + 0.4)) continue;
      if (x > bed.x0 && x < bed.x1 && z > bed.z0 && z < bed.z1) continue;
      const k = d < W.under.low ? 1 : q.next();
      P.decor('grass', x, z, { yaw: r3(q.range(0, Math.PI * 2)), scale: r3(k < 0.5 ? q.range(0.8, 1.25) : q.range(0.7, 1.1)), tag: k < 0.5 ? 'bush' : 'fern' });
    }

  // ---- the quiet player's strip, drawn as what it is: thick growth. The loop above plants nothing there: the clearing beside the short pile (`clear`),
  // the open ground round her stand and the strip's own ground without trunks (`bare`) all keep it out. So it has bushes of its own, closer together
  if (W.quiet.on) {
    const { strip, screen, cover, at: [ax, az], stand: { half } } = W.quiet.archer;
    const S = W.strip;
    const solid: Rect[] = [[screen[0], screen[1], screen[2], screen[3]], [cover[0], cover[1], cover[2], cover[3]], [ax - half, az - half, ax + half, az + half]];
    const [x0, z0, x1, z1] = [Math.min(...strip.map((b) => b[0])), Math.min(...strip.map((b) => b[1])), Math.max(...strip.map((b) => b[2])), Math.max(...strip.map((b) => b[3]))];
    for (const [x, z] of S.at) P.decor('grass', x, z, { scale: S.scale[0], tag: 'bush' });
    for (let j = Math.floor(z0 / S.cell); j * S.cell < z1; j++)
      for (let i = Math.floor(x0 / S.cell); i * S.cell < x1; i++) {
        const q = new Rng((Math.imul(ctx.seed, 73856093) ^ Math.imul(i * 7 + 611953, 19349663) ^ Math.imul(j, 83492791)) >>> 0 || 1);
        const x = r3((i + q.next()) * S.cell);
        const z = r3((j + q.next()) * S.cell);
        if (!strip.some((b) => inside(x, z, b)) || off(x, z) < S.road || solid.some(([a, b, c, d]) => inside(x, z, [a - S.off, b - S.off, c + S.off, d + S.off]))) continue;
        P.decor('grass', x, z, { yaw: r3(q.range(0, Math.PI * 2)), scale: r3(q.range(S.scale[0], S.scale[1])), tag: 'bush' });
      }
  }

  // ---- the cherries round the fisherman's hut: full crowns to the ground's edge, turned to the fire; shrubs and ferns under them
  if (W.grove.on) {
    const { box: [x0, z0, x1, z1], space, clear, water, front, fire, scale, under, open } = W.grove;
    const rng = new Rng((Math.imul(ctx.seed, 73856093) ^ 0x2c8b5) >>> 0 || 1);
    const spots = (step: number) => {
      const out: [number, number, number][] = [];
      for (let z = z0; z < z1; z += step) for (let x = x0; x < x1; x += step) out.push([r3(x + rng.range(0, step)), r3(z + rng.range(0, step)), rng.next()]);
      return out.sort((a, b) => a[2] - b[2]);
    };
    const free = (x: number, z: number, gap: number) => !solids.some((s) => Math.max(s.box.min.x - x, x - s.box.max.x, s.box.min.z - z, z - s.box.max.z) < gap);
    const cherries: XZ[] = [];
    for (const [x, z] of spots(0.8)) {
      if (!grove(x, z) || slope(x, z) > W.mix.slope || wet(x, z, water) || cherries.some(([a, b]) => Math.hypot(a - x, b - z) < space)) continue;
      const first = open.some(([a, b, c, d]) => Math.max(a - x, x - c, b - z, z - d) < front); // (the fuller tree in the first row, the cheaper one behind)
      const k = r3(rng.range(scale[0], scale[1]));
      const seed = rng.int(1, 1 << 30);
      const r = r3((first ? 0.382 : 0.48) * (0.9 + 0.13 * k) + 0.023 * (seed % 3)); // (World Art 2's trunk under a full cherry, as in sakuraMaze.ts)
      if (!free(x, z, clear + r) || !roomy(x, z, reachOf(true, k))) continue;
      cherries.push([x, z]);
      const y = th(x, z);
      P.decor('blossom', x, z, { y, scale: k, seed, yaw: r3(Math.atan2(fire[0] - x, fire[1] - z)), tag: first ? 'sakura-trail' : 'sakura-wall' });
      Object.assign(P.solid(box3(x - r, y - 0.6, z - r, x + r, y + TRUNK_COLUMN_HEIGHT, z + r), 'wood', { tag: 'trunk', shape: 'cylinder' }), { climbable: false, slideTop: true });
    }
    for (const [x, z] of spots(under)) {
      if (!grove(x, z) || slope(x, z) > 45 || wet(x, z, 0.5) || !free(x, z, 0.4)) continue;
      const shrub = rng.chance(0.55);
      P.decor('grass', x, z, { scale: r3(shrub ? rng.range(1.5, 2.5) : rng.range(0.9, 1.4)), seed: rng.int(1, 1 << 30), yaw: r3(rng.range(0, Math.PI * 2)), tag: shrub ? 'shrub' : 'fern' });
    }
  }

  // ---- the reed beds, and the path to the falls
  const beds = W.reeds.beds.map(([z0, z1]) => {
    const [a, b] = [Math.min(shore(z0), shore(z1)) - 0.5, Math.max(...river.filter(([, z]) => z > z0 - 6 && z < z1 + 6).map(([x, , half]) => x + half)) + 1];
    for (let j = 0; z0 + j * W.reeds.cell < z1; j++)
      for (let i = 0; a + i * W.reeds.cell < b; i++) {
        const q = new Rng((Math.imul(ctx.seed, 73856093) ^ Math.imul(i * 7 + 104729, 19349663) ^ Math.imul(j + Math.round(z0), 83492791)) >>> 0 || 1);
        const [x, z] = [r3(a + (i + q.next()) * W.reeds.cell), r3(z0 + (j + q.next()) * W.reeds.cell)];
        if (phys.waterAt(x, z)) P.decor('reeds', x, z, { yaw: r3(q.range(0, Math.PI * 2)), scale: r3(q.range(1.4, 2)), tag: 'summer-reeds' });
      }
    return [Math.floor(a), z0, Math.ceil(b), z1] as const;
  });
  const Q = W.fringe;
  for (const side of [-1, 1] as const)
    for (let j = 0; W.z0 + j * Q.cell < (side < 0 ? W.view.z0 : W.far.z1); j++)
      for (let i = 0; i * Q.cell < Q.out; i++) {
        const q = new Rng((Math.imul(ctx.seed, 73856093) ^ Math.imul(i * 7 + (side < 0 ? 15485863 : 32452843), 19349663) ^ Math.imul(j, 83492791)) >>> 0 || 1);
        const z = r3(W.z0 + (j + q.next()) * Q.cell);
        const into = (i + (j % 2 ? 0.5 : 0) + q.range(0, 0.6)) * Q.cell;
        const x = r3(across(z, side) - side * into);
        const free = clearings().some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r + 0.7) || off(x, z) < 2.6; // (as the slow boxes keep off)
        if (free || into > Q.out || !phys.waterAt(x, z) || beds.some(([, z0, , z1]) => z > z0 && z < z1)) continue;
        P.decor('reeds', x, z, { yaw: r3(q.range(0, Math.PI * 2)), scale: r3(q.range(Q.scale[0], Q.scale[1])), tag: 'summer-reeds' });
      }
  P.out.paths.push({ id: 'falls-trail', points: W.falls.map(([x, z]) => ({ x, y: r3(th(x, z)), z })), width: 2.4, surface: 'earth' });

  // ---- the left path: drawn, its footbridge, its stones up the river, a lantern at the mouth of each way
  const L = LEFT_PATH.map(([x, z]) => ({ x, y: r3(th(x, z)), z }));
  const G = W.bridge;
  const [h0, h1] = [th(G.x[0], G.z), th(G.x[1], G.z)];
  const arch = (x: number) => {
    const u = (x - G.x[0]) / (G.x[1] - G.x[0]);
    return h0 + (h1 - h0) * u + G.crown * Math.sin(Math.PI * u);
  };
  const [d0, d1] = [G.z - G.width / 2, G.z + G.width / 2];
  P.clear(-23, -6.5, -14.5, 1.5, { trees: true, undergrowth: false, zones: false }); // (an older trunk in the sight line too)
  P.clear(G.x[0] - 2.5, d0 - 1.6, G.x[1] + 2.5, d1 + 1.6, { trees: true, undergrowth: true, zones: true, rocks: true });
  const n = Math.round((G.x[1] - G.x[0]) / G.tread);
  for (let k = 0; k < n; k++) {
    const xa = G.x[0] + k * G.tread;
    const t = r3(arch(G.x[0] + ((G.x[1] - G.x[0]) * k) / (n - 1))); // (the first and the last lie exactly level with the ground)
    P.solid(box3(xa, t - G.thick, d0, xa + G.tread, t, d1), 'wood', { tag: 'fork-bridge-deck', key: `fork-bridge-tread-${k}` });
  }
  for (const [i, z] of [d0 - G.rail.off, d1 + G.rail.off].entries()) {
    const [r, q] = [G.rail.thick / 2, G.post.side / 2];
    for (let xa: number = G.x[0], k = 0; xa < G.x[1] - 1e-6; xa += G.tread * 2, k++) {
      const xb = Math.min(xa + G.tread * 2, G.x[1]);
      P.solid(box3(xa, Math.min(arch(xa), arch(xb)) - G.thick, z - r, xb, Math.max(arch(xa), arch(xb)) + G.rail.h, z + r), 'wood', { tag: 'fork-bridge-rail', key: `fork-bridge-rail-${i}-${k}` }).slideTop = true;
    }
    // (outside the deck: a post never narrows the way)
    const zo = i ? d1 + q : d0 - q;
    for (const [j, x] of G.x.entries()) P.solid(box3(x - q, arch(x) - 0.5, zo - q, x + q, arch(x) + G.post.h, zo + q), 'wood', { tag: 'fork-bridge-post', key: `fork-bridge-post-${i}-${j}` }).slideTop = true;
  }
  const boxes: Box3[] = [];
  let since: number = W.stones.every;
  for (let k = 1; k < LEFT_PATH.length; k++) {
    const [[ax, az], [bx, bz]] = [LEFT_PATH[k - 1], LEFT_PATH[k]];
    const len = Math.hypot(bx - ax, bz - az);
    for (let t = 0; t < len; t += 0.05) {
      since += 0.05;
      const [x, z] = [ax + ((bx - ax) * t) / len, az + ((bz - az) * t) / len];
      const w = z > W.stones.z0 ? phys.waterAt(x, z) : null;
      if (!w || since < W.stones.every) continue;
      since = 0;
      const [r, q] = [W.stones.r, P.range(x - W.stones.r, z - W.stones.r, x + W.stones.r, z + W.stones.r)];
      boxes.push(P.solid(box3(x - r, q.min - 0.4, z - r, x + r, w.surfaceY + W.stones.over, z + r), 'rock', { tag: 'stepping-stone', shape: 'cylinder', key: `fork-stone-${boxes.length}` }).box);
    }
  }
  P.out.checks.stones.push({ name: 'the stones under the town wall', boxes });
  P.out.paths.push({ id: 'left-path', points: L, width: 3.2, surface: 'earth' });
  // (the meadow's own small ferns and grass go from both new trails, as from every road: 1.3 m either side of the middle)
  for (const [x, z] of [...LEFT_PATH, ...FIND.slice(1).flatMap(([bx, bz], k): XZ[] => {
    const [ax, az] = FIND[k];
    const n = Math.ceil(Math.hypot(bx - ax, bz - az));
    return Array.from({ length: n + 1 }, (_, i): XZ => [ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n]);
  })]) P.clear(x - 1.3, z - 1.3, x + 1.3, z + 1.3, { trees: false, undergrowth: true, zones: false });
  P.out.paths.push({ id: 'left-find', points: FIND.map(([x, z]) => ({ x, y: r3(th(x, z)), z })), width: 2, surface: 'earth' });
  for (const [x, z] of W.lamps) P.decor('stoneLantern', x, z, { tag: 'village-lamp' });
  // THE FIND's PLACE: it lies at the trail's last point, the old pagoda behind it, turned to whoever comes, among three low stones, all
  // drawn only. Under it a flat stone, a solid of its own: it stays when he has taken the find (the game drops the find from the level at a
  // reload), and he walks over it: nothing to stand on, no slot
  const [bx, bz]: XZ = FIND[FIND.length - 2];
  const [fx, fz]: XZ = FIND[FIND.length - 1];
  const toFind = Math.atan2(fx - bx, fz - bz);
  const { half, h: rise } = W.findStone;
  const top = r3(th(fx, fz) + rise);
  P.solid(box3(fx - half, P.range(fx - half, fz - half, fx + half, fz + half).min - 0.4, fz - half, fx + half, top, fz + half), 'rock', { tag: 'find-stone', key: 'summer-find-stone' });
  P.out.finds = [{ id: W.findId, kind: 'shuriken', pos: { x: fx, y: top, z: fz } }];
  const [ux, uz] = [Math.sin(toFind), Math.cos(toFind)]; // (ahead; to his left: (uz, -ux), as in `rightFromYaw`)
  const low = keepers ? [[r3(fx + 1.8), r3(fz + 0.9), 0.8], [r3(fx + 0.6), r3(fz + 2), 0.6], [r3(fx - 1.6), r3(fz + 1.6), 0.5]] : [[39.8, 71.9, 0.8], [38.6, 73, 0.6], [36.4, 72.6, 0.5]];
  // THE PAGODA's PLACE (the user, 2026-12-23: "move this forward a hair so its not clipping into the valley side"): as near to `findMark` as the ground lets its
  // whole foot stand level: beside the find or behind it, never before it, off the trail and off the low stones
  let [mx, mz, worth] = [fx + ux * W.findMark.back + uz * W.findMark.side, fz + uz * W.findMark.back - ux * W.findMark.side, Infinity];
  const wish = [mx, mz];
  for (let back = 0.1; back <= 2; back += 0.1) for (let side = -2.2; side <= 2.2; side += 0.1) {
    const [x, z] = [fx + ux * back + uz * side, fz + uz * back - ux * side];
    if (Math.hypot(back, side) < 1.2 || segD(x, z, FIND) < 1.2 || low.some(([a, b]) => Math.hypot(a - x, b - z) < 0.9)) continue;
    const g = P.range(x - 0.45, z - 0.45, x + 0.45, z + 0.45);
    const cost = Math.max(0, g.max - g.min - 0.05) * 20 + Math.hypot(x - wish[0], z - wish[1]);
    if (cost < worth) [mx, mz, worth] = [r3(x), r3(z), cost];
  }
  const foot = P.range(mx - 0.35, mz - 0.35, mx + 0.35, mz + 0.35);
  // (its lowest step, 9 cm high, shows all round; its base reaches 8 cm under it, so no corner hangs)
  P.decor('pagoda', mx, mz, { y: r3(Math.min(foot.max, foot.min + 0.07)), yaw: toFind + Math.PI, scale: W.findMark.scale, tag: 'garden-pagoda' });
  for (const [x, z, k] of low) P.decor('rock', x, z, { scale: k });
  // (the older trees, shrubs and boulders of the ground go from the clearing, and from nowhere else: boxes that fill its circle)
  const rings: readonly (readonly [number, number, number])[] = keepers ? [...K.oval, [K.knight.at[0], K.knight.at[1], K.knight.clear]] : [W.clear.find(([x, z]) => x === fx && z === fz)!];
  for (const [rx, rz, open] of rings) for (let k = 1; k < 18; k++) {
    const [a, b] = [open * Math.cos((k * Math.PI) / 36), open * Math.sin((k * Math.PI) / 36)];
    P.clear(rx - a, rz - b, rx + a, rz + b, { trees: true, undergrowth: true, zones: false, rocks: true });
  }

  // ---- the dead end round the find (`deadEnd`): from the find outward, each tree where every rule lets it stand; a seed of its own, so no other tree moves
  if (keepers) {
    const D = K.deadEnd;
    const [x0, z0, x1, z1] = D.box;
    // (the lines on which the blade is seen: from every half metre of the trail's second half)
    const eyes: XZ[] = [];
    for (let k = 1; k < FIND.length; k++) {
      const [[ax, az], [ex, ez]] = [FIND[k - 1], FIND[k]];
      const n = Math.ceil(Math.hypot(ex - ax, ez - az) / 0.5);
      for (let i = 0; i < n; i++) if (ax + ((ex - ax) * i) / n > 19) eyes.push([ax + ((ex - ax) * i) / n, az + ((ez - az) * i) / n]);
    }
    const blade: XZ = [fx, fz];
    const inTheWay = (x: number, z: number, m: number) => eyes.some((e) => segD(x, z, [e, blade]) < m);
    const beside = (x: number, z: number, m: number, all: readonly { box: { min: { x: number; z: number }; max: { x: number; z: number } } }[]) => all.some(({ box: b }) => Math.hypot(Math.max(b.min.x - x, x - b.max.x, 0), Math.max(b.min.z - z, z - b.max.z, 0)) < m);
    const walls = solids.filter((s) => /^town-/.test(s.tag ?? ''));
    const rng = new Rng((Math.imul(ctx.seed, 73856093) ^ 0x3b9d5) >>> 0 || 1);
    const tries: { x: number; z: number; k: number; seed: number; d: number }[] = [];
    for (let z = z0; z < z1; z += 0.6) for (let x = x0; x < x1; x += 0.6) {
      const t = { x: r3(x + rng.range(0, 0.6)), z: r3(z + rng.range(0, 0.6)), k: rng.next(), seed: rng.int(1, 1 << 30), d: 0 };
      tries.push({ ...t, d: Math.hypot(t.x - fx, t.z - fz) });
    }
    for (const { x, z, k, seed: first, d } of tries.sort((a, b) => a.d - b.d)) {
      let seed = first;
      while (((Math.imul(seed ^ (seed >>> 16), 0x45d9f3b) >>> 0) >>> 7) % 6 >= 2) seed++;
      const scale = r3(D.scale[0] + (D.scale[1] - D.scale[0]) * k);
      const r = trunkBaseRadius('maple', scale, seed) as number;
      if (d < D.ring + r || segD(x, z, FIND) < D.trail + r || inTheWay(x, z, D.sight + r) || Math.hypot(x - mx, z - mz) < D.pagoda + r) continue;
      if (slope(x, z) > D.slope || wet(x, z, W.tree.water) || beside(x, z, D.wall + r, walls) || beside(x, z, W.tree.gap + r, solids)) continue;
      if (P.out.solids.some(({ box: b, tag }) => (tag === 'trunk'
        ? Math.hypot((b.min.x + b.max.x) / 2 - x, (b.min.z + b.max.z) / 2 - z) < Math.max(D.space, (b.max.x - b.min.x) / 2 + r + W.tree.gap + 0.05)
        : beside(x, z, W.tree.gap + r, [{ box: b }])))) continue;
      maple(x, z, r, scale, seed, r3(k * Math.PI * 2));
    }
    const U = D.under;
    const stand = P.out.solids.filter((s) => s.box.max.x > x0 - 1 && s.box.min.x < x1 + 1 && s.box.max.z > z0 - 1 && s.box.min.z < z1 + 1);
    for (let z = z0; z < z1; z += U.cell) for (let x = x0; x < x1; x += U.cell) {
      const [px, pz, k, turn, size] = [r3(x + rng.range(0, U.cell)), r3(z + rng.range(0, U.cell)), rng.next(), rng.next(), rng.next()];
      // (where the clearing was, and behind the find on to the foot of the rock, where bare ground showed between the last trees; elsewhere the wood has its own)
      if (px < fx + 3 && !K.oval.some(([a, b, c]) => Math.hypot(px - a, pz - b) < c + 0.6)) continue;
      const t = segD(px, pz, FIND);
      if (t < U.trail || Math.hypot(px - fx, pz - fz) < U.find || Math.hypot(px - mx, pz - mz) < U.pagoda || inTheWay(px, pz, U.sight) || slope(px, pz) > 50 || beside(px, pz, 0.35, stand)) continue;
      const bush = t > U.low && k < 0.65;
      const [lo, hi] = bush ? U.bush : U.fern;
      P.decor('grass', px, pz, { yaw: r3(turn * Math.PI * 2), scale: r3(lo + (hi - lo) * size), tag: bush ? 'bush' : 'fern' });
    }
  }

  // ---- the slow ground
  const rocks = solids.filter((s) => s.material === 'rock' && s.tag !== 'stepping-stone');
  // (3.5 m clear of the River shrine, as every shrine, while it stands there: a box that comes nearer ends there, on the side that leaves the most of it)
  const [sx, sz] = TOWN_FIGHTS.shrines.outside.at;
  const area = ([x0, z0, x1, z1]: Rect) => Math.max(0, x1 - x0) * Math.max(0, z1 - z0);
  const slow = [...(keepers ? SUMMER_KEEPERS_DENSE : SUMMER_WOOD_DENSE), ...(M.on ? M.dense : []), ...beds].map(([x0, z0, x1, z1]): Rect => {
    if (keepers || z0 >= sz + 3.5 || z1 <= sz - 3.5 || x0 >= sx + 3.5 || x1 <= sx - 3.5) return [x0, z0, x1, z1];
    return ([[sx + 3.5, z0, x1, z1], [x0, z0, sx - 3.5, z1], [x0, sz + 3.5, x1, z1], [x0, z0, x1, sz - 3.5]] as Rect[]).reduce((a, b) => (area(b) > area(a) ? b : a));
  });
  // (no slow ground in a camp: a box that reaches into one is cut round it)
  const c = W.camp.slow;
  const cut = W.camps.reduce<Rect[]>((bs, { fire: [cx, cz] }) => bs.flatMap((b) => around(b, [cx - c, cz - c, cx + c, cz + c])), slow);
  for (const [x0, z0, x1, z1] of W.quiet.on ? [...cut.flatMap((b) => around(b, W.quiet.first.open)), ...W.quiet.archer.strip] : cut) {
    // (over the whole metres round it: a piece cut round a fire has edges between them, and its highest corner lay between two samples)
    const g = P.range(Math.floor(x0), Math.floor(z0), Math.ceil(x1), Math.ceil(z1));
    const top = rocks.reduce((m, s) => (s.box.max.x > x0 - 1 && s.box.min.x < x1 + 1 && s.box.max.z > z0 - 1 && s.box.min.z < z1 + 1 ? Math.max(m, s.box.max.y + W.top.rock) : m), g.max + W.top.ground);
    P.out.zones.push({ kind: 'thicket', box: box3(x0, r3(g.min - 1), z0, x1, r3(top), z1), tag: 'summer-wood', dense: true });
  }

  // ---- the timber stacks on the bank of the three reds before the gate: he slides off their tops
  if (keepers) {
    const { x: [x0, x1], z, h } = K.reds.stacks;
    for (let k = 1; k < z.length; k++) {
      const g = P.range(x0, z[k - 1], x1, z[k]);
      P.solid(box3(x0, g.min - 0.4, z[k - 1], x1, g.max + h[k - 1], z[k]), 'wood', { tag: 'log-pile', key: `bank-log-pile-${k}` }).slideTop = true;
    }
  }

  // ---- the camps: a fire, and everyone facing it but the last, who watches the road he comes by
  // (with the keepers on the LIEUTENANT stands in 2041's place, under his own number: 2041 is RETIRED for good, no other enemy ever gets it)
  for (const c of W.camps) {
    const [fx, fz] = c.fire;
    P.decor('campfire', fx, fz, { scale: 0.9, yaw: r3((c.open * Math.PI) / 180), tag: c.tag });
    const [bx0, bz0, bx1, bz1] = K.reds.box;
    const own = P.range(bx0, bz0, bx1, bz1); // (the rule reads x and z alone)
    const boxed = keepers && c.key === K.reds.camp ? { guardBox: box3(bx0, r3(own.min - 1), bz0, bx1, r3(own.max + 4), bz1) } : {};
    P.out.squads.push({
      key: c.key,
      members: c.who.map((man, k) => {
        const he = keepers && man[0] === K.lieutenant.takesThePlaceOf ? K.lieutenant : null;
        const moved = keepers ? K.reds.posts[man[0]] : undefined;
        const [id, x, z] = he ? ([he.id, he.at[0], he.at[1]] as const) : moved ? ([man[0], ...moved] as const) : man;
        return { id, kind: 'ninja' as const, class: he ? ('lieutenant' as const) : c.of, pos: feet(th, x, z), yaw: k < 2 ? Math.atan2(fx - x, fz - z) : Math.PI, ...structuredClone(boxed), ...(keepers && c.of === 'bandit' ? { letGo: { ...K.lieutenant.letGo } } : {}) };
      }),
    });
  }

  // ---- the left path's four
  if (W.quiet.on) {
    const Q4 = W.quiet;
    const walk = (q: { id: number; round: readonly XZ[]; box: Rect }) => {
      const r = q.round.map(([x, z]) => feet(th, x, z));
      const [x0, z0, x1, z1] = q.box;
      const h = P.range(x0, z0, x1, z1); // (the rule reads x and z alone)
      return { id: q.id, kind: 'ninja' as const, class: 'blade' as const, pos: { ...r[0] }, yaw: Math.atan2(r[1].x - r[0].x, r[1].z - r[0].z), patrol: r, guardBox: box3(x0, r3(h.min - 1), z0, x1, r3(h.max + 4), z1) };
    };
    const [ax, az] = Q4.archer.at;
    const s = Q4.archer.stand;
    const g = P.range(ax - s.half, az - s.half, ax + s.half, az + s.half);
    const [ox0, oz0, ox1, oz1] = Q4.archer.box;
    const own = P.range(ox0, oz0, ox1, oz1); // (the rule reads x and z alone)
    P.solid(box3(ax - s.half, g.min - 0.4, az - s.half, ax + s.half, g.max + s.h, az + s.half), 'wood', { tag: 'lookout-deck', key: 'fork-lookout' });
    const [cx0, cz0, cx1, cz1, tall] = Q4.archer.cover;
    const c = P.range(cx0, cz0, cx1, cz1);
    P.solid(box3(cx0, c.min - 0.4, cz0, cx1, c.max + tall, cz1), 'wood', { tag: 'log-pile', key: 'fork-log-pile' }).slideTop = true;
    // the second pile: as high as it takes to hide a man's head on the first sentry's round, and on the path in his box, from her eyes
    const [sx0, sz0, sx1, sz1, low] = Q4.archer.screen;
    const under = P.range(sx0, sz0, sx1, sz1);
    const [bx0, bz0, bx1, bz1] = Q4.first.box;
    const heads = [
      ...Q4.first.round.slice(1).flatMap(([x, z], k) => [0, 0.25, 0.5, 0.75, 1].map((t) => [Q4.first.round[k][0] + (x - Q4.first.round[k][0]) * t, Q4.first.round[k][1] + (z - Q4.first.round[k][1]) * t])),
      ...LEFT_PATH.filter(([x, z]) => x >= bx0 && x <= bx1 && z >= bz0 && z <= bz1),
    ].map(([x, z]) => ({ x, y: th(x, z) + BODY_SIZE.ninja.height, z }));
    let top = under.max + low;
    for (const [i, j] of [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const eye = { x: ax + i * s.lean, y: g.max + s.h + NINJA.eyeHeight, z: az + j * s.lean };
      for (const h of heads) {
        const t = leaves(eye, h, [sx0, sz0, sx1, sz1]);
        if (t !== null) top = Math.max(top, eye.y + (h.y - eye.y) * t + 0.1);
      }
    }
    P.solid(box3(sx0, under.min - 0.4, sz0, sx1, top, sz1), 'wood', { tag: 'log-pile', key: 'fork-log-pile-south' }).slideTop = true;
    const [wx, wz] = Q4.white.at;
    const [tx, tz] = Q4.white.trigger;
    P.out.squads.push({ key: 'left path, first sentry', members: [walk(Q4.first)] });
    P.out.squads.push({ key: 'left path, archer', members: [{ id: Q4.archer.id, kind: 'ninja', class: 'archer', pos: { x: ax, y: r3(g.max + s.h), z: az }, yaw: -Math.PI / 2, watch: Q4.archer.watch.map(([x, z]) => feet(th, x, z)), guardBox: box3(ox0, r3(own.min - 1), oz0, ox1, r3(own.max + 6), oz1) }] });
    P.out.squads.push({ key: 'left path, second sentry', members: [walk(Q4.second)] });
    P.out.squads.push({ key: 'left path, white', members: [{ id: Q4.white.id, kind: 'ninja', class: 'phantom', pos: feet(th, wx, wz), yaw: Math.atan2(tx - wx, tz - wz), ambush: { at: feet(th, tx, tz), radius: Q4.white.radius } }] });
  }

  // ---- the gate keepers' own: the blue knight on the find's trail, and the ink cache
  if (keepers) {
    // (the four's groups 213 to 216 stay theirs while they are off: he is always 217)
    if (!W.quiet.on) P.out.omittedSquads = ['first sentry', 'archer', 'second sentry', 'white'].map((who) => ({ at: P.out.squads.length, size: 1, key: `left path, ${who}` }));
    const [x, z] = K.knight.at;
    P.out.squads.push({ key: 'blue knight', members: [{ id: K.knight.id, kind: 'ninja', class: 'heavy', pos: feet(th, x, z), yaw: Math.atan2(K.knight.faces[0] - x, K.knight.faces[1] - z) }] });
    // (the sorcerer's place in the find's clearing stays empty: `K.sorcerer` has his id, post and facing. Whoever puts him there does it right after the
    // knight, so that his group is 218)
    if (K.cache) P.out.pickups = [...(P.out.pickups ?? []), { id: K.cacheAt.id, pos: feet(th, K.cacheAt.at[0], K.cacheAt.at[1]) }];
  }
  return P.out;
}
