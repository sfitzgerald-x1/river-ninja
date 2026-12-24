// THE WATCH (leg 3's late structure): the round stone watchtower in the river basin behind the red footbridge, its heart well by the water, the
// autumn wood before it, the snow pines behind it, and the battle for the well.
//
// A stair winds up outside to a low floor (the way in is on its landing) and on to the top. Both floors are open on one side only, toward the
// river and the way he comes; everywhere else stands a closed wall. The stair goes once round the tower: its last treads hang free above its
// first ones, and he walks in under them.
// THE BASIN IS NO DEAD END AND NO WAY ON: a trail leads in from the footbridge and another back to it along the east meadow. Nothing here may
// lead up the west cliff, to Gate 9 or the Hollow Ronin's seal (watchBasin.test.ts measures it with the player's own reach).
//
// ROUND IT, THE BANKS: trees on the west bank too, under the cliff, and on the east hillside ledges with a perch, from where whoever comes along the east rim
// looks down on the tower before the battle knows of him (`WATCH.west`, `WATCH.rock`).
//
// HEADING a (degrees) round the tower's middle C, in the tower's OWN frame: the tower stands turned by `turn`, so a looks along a + turn in the
// world (0 = +z, +90 = +x). `turn` is a whole quarter: bodies and boxes lie along the map's axes, so every width measured on the unturned tower
// holds. The stair climbs toward SMALLER headings: +95 down to −268 (= +92). Heights are over Y, the terrain at C.
import type { Battle, Decor, EnemySpawn, Level, NinjaClass, Solid } from '../../core/contract';
import { box3, Rng, yawOf } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Heightfield } from '../../core/terrain';
import type { PostStretchJob } from '../ascent/journey';
import { TRUNK_COLUMN_HEIGHT, trunkBaseRadius } from '../trunks';
import { along } from './empressWoods';
import { farBankTrail } from './farBank';
import { heartWell } from './heartWell';
import { Parts } from './kit';
import { feet } from './leg2';
import { evenly, smoothWay } from './smoothWay';
import type { JourneyCtx, LegStructures, SolidSpec } from './types';

type XZ = readonly [number, number];
interface Rect { readonly x0: number; readonly z0: number; readonly x1: number; readonly z1: number }
export { WATCH_ON } from './watchOn';

export const WATCH = {
  c: { x: 103, z: 456 },
  /** the open side (−92 … −8) looks from the river (west) round to the south, where he comes in; the high flight climbs on the east side */
  turn: -90,
  /** how far a solid that stands on the ground reaches under the lowest ground beneath it */
  sink: 0.8,
  /** the two floors: one radius; `low` is the body's own top, `top` a slab `slab` thick (a stone lintel over the lower storey's
   *  opening). All that stands above the top floor is measured from it: `top` alone makes the tower lower or higher */
  floor: { r: 4.6, low: 4.0, top: 8.0, slab: 1.05 },
  /** THE CLOSED WALL: round pieces this far apart at most, for all headings from `from` to `to` (268 = −92), to `over` over the top floor */
  wall: { r: 0.35, at: 4.4, every: 0.6, from: -8, to: 268, over: 2.2 },
  /** where the stair arrives, the wall's pieces end under the top floor. (Three pieces, +99.3 to +114.7: two alone would leave 1.05 m
   *  between the pieces beside them, three leave 1.6 m) */
  arrival: { from: 94, to: 116 },
  /** THE BROKEN STUMP: what the wall's pieces from `from` to `to` rise over the wall's top, one number each, in their order
   *  (+122.3 to +206.7). The highest stands 4.5 over the floor; 4.2 and more behind the lamp at 134 */
  stump: { from: 120, to: 210, rise: [1.2, 2.0, 2.1, 1.7, 2.3, 2.0, 2.25, 1.7, 2.0, 1.3, 0.7, 0] },
  /** the low floor's open side: parapets [from, to]. Nothing from −50 to −20: the way in from the landing */
  parapet: { top: 5.1, runs: [[-84.4, -54.8], [-13, -13]] as XZ[] },
  pillar: { r: 0.2, at: [-72, -52] },
  /** the top floor's open side: pieces to `over`, those numbered in `gaps` (from −92 on) only to `gap`, over the floor both. Never lower: 0.4 m over the floor
   *  is a step he always takes. Two low ones leave 1.05 m, every 1.75 m */
  battlement: { every: 0.6, over: 1.1, gap: 0.7, gaps: [2, 3, 5, 6, 8, 9] },
  /** THE WALL-WALK behind the battlements, along the whole open side, `h` over the floor. One level: the archer needs one surface of at least
   *  2 × 1.5 m, and anything more than 0.2 m higher or lower is another surface to him. Round pieces that overlap, out to under the
   *  battlements (whose joints lie at 4.2 m) and in to 2.51 m at most, so 1.5 m deep everywhere; 6.5 m of the level floor are left.
   *  `end`: one smaller piece `by` degrees beyond the last at either end, in the corner at the closed wall. Its front is in line with the last
   *  piece's: the walk ends square before the wall, with no slot between them.
   *  Plain footing, no `slideTop` (that would shed the archer too): what keeps the player in is the sill, 0.45 m over the walk: he steps up 0.4 m */
  walk: { r: 0.88, at: 3.37, every: 0.45, from: -88, to: -12, h: 0.25, end: { r: 0.45, at: 3.95, by: 8.6 } },
  /** THE STAIR, radius 4.6 to 7.0: two flights and the landing between them. Each tread is two round pieces, wide enough to meet
   *  each other and the treads beside them: no hole between the two walls */
  stair: {
    r: 0.75,
    at: [5.25, 6.35],
    one: { n: 25, from: 95, to: -30 },
    two: { n: 34, from: -90, to: -268 },
    /** THE FREE PART: treads and outer wall beyond this heading reach only `by` m below their own top; the end wall as low as the last tread.
     *  (The last pieces that stand on the ground end at −226.4 = +133.6) */
    hang: { from: -222, by: 1.2 },
    /** the landing's pieces, out to 7.95 m, under the thin wall. The first stands at −39.2, not nearer: its edge would lie before the last
     *  tread's, a step of 0.52 m. The last still meets the first tread of flight two. At most 1.3 m apart: from 1.45 m on there are holes
     *  along the thin wall */
    landing: { r: 1.75, at: 6.2, every: 1.3, from: -39.2, to: -84.5 },
  },
  /** the outer wall of both flights, its inner face at 7.0 m: one piece for every two treads, `over` the higher of them (the first flight's
   *  last tread, the 25th, has one of its own); its end on top: `end.n` thinner pieces across the stair at `end.a`, from radius `end.r0` to
   *  `end.r1`, free above the stair's foot */
  rail: { r: 0.74, at: 7.74, over: 1, end: { a: 89, r: 0.3, r0: 5.02, r1: 7.3, n: 5, over: 2.2 } },
  /** THE LANDING's OUTER WALL, a thin battlement for the lower archer: pieces to `top` over the landing, those numbered in `gaps` only to
   *  `gap`. Openings of 1.02 m at −50, −62 and −74 */
  landingWall: { r: 0.35, at: 8.1, every: 0.6, from: -35.6, to: -84.4, top: 1.1, gap: 0.7, gaps: [3, 4, 6, 7, 9, 10] },
  /** THE PIER BESIDE THE LOWER ARCHER, `over` the landing, on the stair's side of the opening at −62. While he looks out over the meadow it
   *  hides the first flight from his bow; once he turns to the player he sees its treads 17 to 25 (the Mechanics Lead's yes, 2026-12-23). Its
   *  inner side is at 6.88 m: 2.13 m clear past it. 3 cm clear of the archer's square */
  cheek: { a: -55.6, at: 7.18, r: 0.3, over: 1.65 },
  /** WHERE THE TWO ARCHERS STAND: heading, his middle's distance from C, the floor (`watchPost` gives the height). The upper one on the walk.
   *  A body's footprint is a square of 0.7 m along the map's axes: further out its corner meets the round wall */
  posts: { upper: { a: -50, r: 3.55, floor: 'top' }, lower: { a: -62, r: 7.28, floor: 'low' } },
  /** on the outer wall's middle line, `over` the stair beside them */
  pier: { r: 0.3, at: 7.74, over: 2, a: [-30, -90, -148, -205] },
  /** hanging lamps [heading, height of the bulb's middle over the top floor]: under that floor, and on the stump's inner face */
  lamps: { at: 3.9, hung: [[-78, -1.45], [-50, -1.45], [-22, -1.45], [134, 3.7]] as XZ[] },
  /** THE HEART WELL, on the river's side of the tower's foot. NOT at (95.5, 466) as drawn: 7.5 m from C it would stand inside the stair, whose
   *  outer wall reaches 8.48 m. So 8.2 m along the same bank, toward the way he comes: 1.4 m free between the two (`HEART_WELL.gap`), dry,
   *  and seen from the entry. `yaw`: its open side to the entry trail's end */
  well: { at: [97.0, 446.2] as XZ, yaw: 2.49 },
  /** THE TRAILS, smoothed (`smoothWay`). `entry`: from the footbridge's east end to the fight's edge; `loop`: from behind the tower along the
   *  east meadow back to the bridge (bowed out to x 113.2 beside the stair's outer wall, which reaches x 111.5) */
  trails: {
    entry: { width: 2.6, line: [[90.4, 416.5], [99, 428], [103, 438]] as XZ[] },
    loop: { width: 1.8, line: [[103, 476], [112, 466], [113.2, 456], [113, 438], [104, 424], [90.4, 416.5]] as XZ[] },
    /** half a clear box's side round each point of all three; no trunk of ours nearer than `plant` (the maples: `woods.maple.trail`) */
    trees: 3, under: 1.8, rocks: 2.6, plant: 3.2,
    /** the far bank's slow ground keeps this far off a trail's edge */
    slow: 0.5,
  },
  /** THE TRODDEN PATH ON TO THE STAIR's FOOT, behind the tower: round its east side, on level ground. `ring`: from heading to heading, at most
   *  `turn` degrees a step (a longer one cuts the corner toward the wall); `foot`: [heading, r] in to the stair, the end just before the first
   *  tread. From −222 to −245 it swings wide of the last piece of the outer wall that stands on the ground (at −220.9, out to 8.48 m).
   *  `radius`: the turn `smoothWay` eases it to. Its own 5.5 m is more than there is room for: it would draw the path through that wall */
  way: {
    width: 1.5,
    ring: { r: 9.65, from: -105, to: -205, turn: 15 },
    foot: [[-222, 9.4], [-232, 9.3], [-245, 7.8], [-258, 5.8]] as XZ[],
    radius: 2.75,
  },
  /** stone lanterns [x, z]: a pair where the wood opens on the meadow, one at the stair's foot, and one beside the heart well, on its river side: drawn only,
   *  off the well's open side, seen from the river (`wellView`) */
  lanterns: [[98.9, 433], [103.9, 432], [109.7, 464], [95.3, 445]] as XZ[],
  /** THE FIGHT's CIRCLE round C: no tree, no undergrowth, no rock. `box`: what is cleared, a little more, so that no boulder leans in */
  circle: { r: 20, box: { x0: 88, z0: 433, x1: 120, z1: 479 } as Rect },
  /** seen from the footbridge he finds the tower: no tree within `half` m of the line from its end to C */
  view: { from: [90.4, 416.5] as XZ, half: 3 },
  /** and from the river, before the footbridge, the heart well: no maple within `woods.maple.view` m of this line either */
  wellView: { from: [86, 422] as XZ },
  /** THE TWO WOODS. Spots are thrown on a grid of `cell` m, each from numbers of its own, and kept or dropped on their own ground.
   *  `space`: middle to middle, at the box's south edge and at its north: the pines stand ever further apart toward
   *  the waterfall. Below: bark to bark and to any solid (a body and a margin), to the water, to a line that contains him; the steepest ground */
  woods: {
    /** THE AUTUMN WOOD, gold and red, close together: the tower rises out of it. South of the meadow, on the shore, and up the strip between the east trail and
     *  the rock (`east`: a trunk's bark at least that far east; the fight's circle ends at x 116). `trail`, `view`: m from bark to a trail's line (the far bank's too) and to the two
     *  views. `ways`: the way up to the east rock and the one back from it, kept open `way` m to either side.
     *  `gap`: `woods.gap` for the maples, the least that lets two bodies pass (`HEART_WELL.gap`): trunks 2.0 to 2.4 m apart.
     *  `anew`: here the far bank's trees, 4 m and more apart, give way to it (its slow ground stays) */
    maple: {
      box: { x0: 91, z0: 416, x1: 118, z1: 452 } as Rect, cell: 0.5, space: [2, 2] as XZ, scale: [1.2, 1.65] as XZ,
      gap: 1.4, trail: 2.3, view: 1.8, east: 116.2, way: 1.5,
      anew: { x0: 98, z0: 416, x1: 118, z1: 436 } as Rect,
      ways: [[[108.7, 431.3], [112, 434.6], [116.4, 434.9], [119.5, 435], [122, 436.4]], [[120.8, 430.5], [118.8, 429], [112.5, 433]]] as XZ[][],
    },
    pine: { box: { x0: 92, z0: 476, x1: 118, z1: 504 } as Rect, cell: 0.9, space: [3, 8] as XZ, scale: [1.1, 1.5] as XZ },
    gap: 1.65, water: 1.6, rim: 3, slope: 35,
    /** ferns, bushes and red scrub under the maples: one to a cell, `off` m from a trail's line */
    under: { cell: 1.5, off: 1.9 },
  },
  /** THE BANKS' OWN IDS (solids and plants alike, each list for itself), -3300 … -3499, clear of every other piece's below 0 (the last before them: the switchback's, … -3249): laid after
   *  all that is numbered, so nothing built after the tower gets another number. The rocks count down from `rocks`, the west bank's trees from `trees` (a tree and
   *  its trunk share one), its undergrowth from `under`; none goes below `last` */
  ids: { rocks: -3300, trees: -3320, under: -3380, last: -3499 },
  /** THE EAST ROCK: ledges on the meadow's east hillside, a fast way back south over the meadow and, in their middle, THE PERCH. Each is one box from its west
   *  face at `x0` back into the hill, as far as the hill stands higher than its top: no trench behind it to fall into. [z0, z1, top over Y].
   *  `way`: south to north, from the hillside (it stands a step under the first ledge at x 122, where he hops on) to the perch in hops of 1.5 m (one jump rises 2.2), then down
   *  behind it. Their west faces lie in one plane, 4 m and more long each: a wall run from the second ledge on (the first is too low). `south`: a rock of its own, 2 m
   *  over the first ledge; the gap between them, 4.4 m, is the way up from the meadow and one jump on the way back. It begins north of the far bank's thick growth (z 427).
   *  THE PERCH juts out to `perch.x0`, 0.6 m OUTSIDE the battle's ground (x 116): over its edge even his middle stays out, so no member of the battle can see or
   *  hear him there, and he can hurt none until he leaps in. The tower is closed on this side: he leaps over the wall south of the stump (10 m off, 0.7 m
   *  higher), or down on to the stair's last flight. No `slideTop`: all of it is footing */
  rock: {
    x0: 120, tag: 'runnable',
    way: [[438, 442, 3.5], [442, 446, 5], [446, 450, 6.5], [450, 454, 8], [458, 463, 7.4], [463, 468, 5.2]] as (readonly [number, number, number])[],
    south: [427.4, 433.6, 5.5] as readonly [number, number, number],
    perch: { x0: 116.6, at: [454, 458, 9.5] as readonly [number, number, number], stand: [118, 456] as XZ },
    /** the hill stands this much over a ledge's top at its back; looked for no further than `deep` m from `x0` */
    back: 0.2, deep: 10,
  },
  /** THE WEST BANK, the narrow strip under the west cliff: maples at the south, then ever more pines from `pines[0]` to `pines[1]`, further and further apart toward the
   *  waterfall (`space`, as in the woods). A trunk is 1.8 m high, sheds whoever lands on it and has 12 m of cliff over it: no way up.
   *  `low`: only on ground at most this much over Y: the box reaches over the cliff's edge, and nothing of ours grows up there.
   *  `corner`: nothing where the cliff begins; there the low ground reaches behind it. `landing`: nothing where the stepping stones come ashore. `view`:
   *  from anywhere on the footbridge he sees the tower. `slope` is measured over 1 m: the strip is 3 m wide and the cliff's foot stands beside it */
  west: {
    box: { x0: 75.5, z0: 422, x1: 83, z1: 496 } as Rect, cell: 0.8, space: [2.6, 6.5] as XZ, pines: [446, 468] as XZ,
    scale: { maple: [1.05, 1.4] as XZ, pine: [1, 1.35] as XZ },
    water: 0.7, slope: 35, path: 2.2, low: 0.6,
    corner: { x0: 75, z0: 431.5, x1: 79.7, z1: 436.5 } as Rect,
    landing: { at: [80.2, 457.4] as XZ, r: 3 },
    view: { from: [[74.2, 416.5], [90.4, 416.5]] as XZ[], half: 3 },
    under: { cell: 1.7, water: 0.3 },
  },
} as const;

/** THE BATTLE FOR THE WELL (the Mechanics Lead, 2026-12-23). The ids and the group are FIXED: a save names its dead by id and the battle by its
 *  group. Never count them up or derive them */
export const WATCH_FIGHT = {
  group: 242,
  /** on the tower: the two archers, at `WATCH.posts`. `watch`: what they look over, on the battle's ground */
  archers: [{ id: 2130, post: 'upper' }, { id: 2131, post: 'lower' }] as { id: number; post: 'upper' | 'lower' }[],
  watch: [[103, 440], [97, 441.5]] as XZ[],
  /** on the meadow: the sorcerer behind the tower, the ronin by the stair's foot, the two reds before it. All look to the entry */
  ground: [
    { id: 2132, class: 'sorcerer', at: [113, 451] },
    { id: 2133, class: 'wanderer', at: [113, 460] },
    { id: 2134, class: 'blade', at: [99, 444.5] },
    { id: 2135, class: 'blade', at: [109, 444.5] },
  ] as { id: number; class: NinjaClass; at: XZ }[],
  /** where he steps onto the ground */
  entry: [103, 436] as XZ,
  /** s between one attack's end and the next warning; at most two on foot within 6 m by their own steps; 1.5 s of quiet, then for 5 s one near him */
  gap: 0.4,
  pressing: { max: 2, within: 6 },
  opening: { quiet: 1.5, alone: 5 },
  /** one box, all of it east of the river and > 25 m from Fort 3's phantoms (129 at 79,481): the sorcerer never warps over the water */
  box: { x0: 96, z0: 436, x1: 116, z1: 462 } as Rect,
  under: 5,
  over: 30,
  /** this step's name in the stretch's record of what was changed after it */
  by: 'the Watch (leg 3)',
} as const;

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const RAD = Math.PI / 180;

/** the numbers thrown for one cell of a planting grid, the cell's own */
const cellRng = (seed: number, pass: number, i: number, j: number) => new Rng((Math.imul(seed, 73856093) ^ Math.imul(i * 7 + pass * 7919, 19349663) ^ Math.imul(j, 83492791)) >>> 0 || 1);
/** the first seed from `seed` on that draws one of two maples of World Art's (fewer kinds, fewer draws), as on the far bank */
const mapleSeed = (seed: number): number => {
  while (((Math.imul(seed ^ (seed >>> 16), 0x45d9f3b) >>> 0) >>> 7) % 6 >= 2) seed++;
  return seed;
};
/** m from a point to a solid's box, squarely (negative: inside) */
const offBox = ({ box: b }: { box: SolidSpec['box'] }, x: number, z: number) => Math.max(b.min.x - x, x - b.max.x, b.min.z - z, z - b.max.z);

/** the point at heading `a` (degrees, the tower's own), `r` m from C */
export const watchAt = (a: number, r: number): XZ => [WATCH.c.x + r * Math.sin((a + WATCH.turn) * RAD), WATCH.c.z + r * Math.cos((a + WATCH.turn) * RAD)];

/** headings from `from` to `to`, both kept, evenly spaced so that pieces at radius `r` stand at most `every` m apart */
export function watchRing(from: number, to: number, r: number, every: number): number[] {
  const n = Math.ceil(Math.abs(to - from) / ((2 * Math.asin(every / 2 / r)) / RAD) - 1e-9);
  return n ? Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n) : [from];
}

/** an archer's post: heading, distance from C, and his feet's height over Y */
export function watchPost(who: keyof typeof WATCH.posts): { a: number; r: number; y: number } {
  const { a, r, floor } = WATCH.posts[who];
  return { a, r, y: floor === 'top' ? WATCH.floor.top + WATCH.walk.h : WATCH.floor.low };
}

/** every tread from the ground up, the landing left out: its middle heading and its top over Y */
export function watchTreads(): { a: number; top: number }[] {
  const { one, two } = WATCH.stair;
  const { low, top } = WATCH.floor;
  const flight = (f: { n: number; from: number; to: number }, y0: number, y1: number) =>
    Array.from({ length: f.n }, (_, i) => ({ a: f.from + ((f.to - f.from) * (i + 0.5)) / f.n, top: y0 + ((y1 - y0) * (i + 1)) / f.n }));
  return [...flight(one, 0, low), ...flight(two, low, top)];
}

/** the stair's height over Y at heading `a` (+95 to −268); between two treads, the upper one's */
export function watchStairTop(a: number): number {
  const { one, two } = WATCH.stair;
  const { low, top } = WATCH.floor;
  const tread = (f: { n: number; from: number; to: number }) => Math.min(f.n, Math.floor(((f.from - a) * f.n) / (f.from - f.to) + 1e-9) + 1) / f.n;
  if (a > one.to) return low * tread(one);
  return a >= two.from ? low : low + (top - low) * tread(two);
}

/** the three trails as they are drawn */
export function watchTrails(): { id: string; width: number; line: [number, number][] }[] {
  const { trails: T, way: V } = WATCH;
  const turns = Math.ceil(Math.abs(V.ring.to - V.ring.from) / V.ring.turn);
  const round = Array.from({ length: turns + 1 }, (_, i) => watchAt(V.ring.from + ((V.ring.to - V.ring.from) * i) / turns, V.ring.r));
  return [
    { id: 'watch-entry-trail', width: T.entry.width, line: smoothWay(T.entry.line) },
    { id: 'watch-stair-path', width: V.width, line: smoothWay([T.entry.line[T.entry.line.length - 1], ...round, ...V.foot.map(([a, r]) => watchAt(a, r))], { radius: V.radius }) },
    { id: 'watch-loop-trail', width: T.loop.width, line: smoothWay(T.loop.line) },
  ];
}

/** `late`: the solids of the late structures built before this one, which `ctx.ground` does not hold yet: the woods keep clear of them */
export function journeyWatchTower(ctx: JourneyCtx, late: readonly SolidSpec[] = []): LegStructures {
  const W = WATCH;
  const P = new Parts(ctx.terrain, 3, 0);
  const th = (x: number, z: number) => P.hf.height(x, z);
  const Y = th(W.c.x, W.c.z);
  /** a round piece, its top `top` over Y; from `from` over Y, or (null) from under the ground */
  const piece = (tag: string, [x, z]: readonly [number, number], r: number, from: number | null, top: number, slide = false) => {
    // (never upside down, wherever the ground stands over a low tread)
    const y0 = from === null ? Math.min(P.range(x - r, z - r, x + r, z + r).min - W.sink, Y + top - 0.3) : Y + from;
    Object.assign(P.solid(box3(x - r, y0, z - r, x + r, Y + top, z + r), 'stone', { tag, shape: 'cylinder' }), { climbable: false, ...(slide ? { slideTop: true } : {}) });
  };
  // ------------------------------------------------------------------------------------------------ the two floors
  const F = W.floor;
  piece('watch-body', [W.c.x, W.c.z], F.r, null, F.low);
  piece('watch-floor', [W.c.x, W.c.z], F.r, F.top - F.slab, F.top);
  // ------------------------------------------------------------------------------------------------ the closed wall and the stump
  const B = W.wall;
  let broken = 0;
  for (const a of watchRing(B.from, B.to, B.at, B.every)) {
    const p = watchAt(a, B.at);
    if (a > W.stump.from - 1e-6 && a < W.stump.to + 1e-6) piece('watch-stump', p, B.r, F.low, F.top + B.over + (W.stump.rise[broken++] ?? 0), true);
    else piece('watch-wall', p, B.r, F.low, a > W.arrival.from && a < W.arrival.to ? F.top - F.slab : F.top + B.over, true);
  }
  // ------------------------------------------------------------------------------------------------ the open side
  for (const [from, to] of W.parapet.runs) for (const a of watchRing(from, to, B.at, B.every)) piece('watch-parapet', watchAt(a, B.at), B.r, F.low, W.parapet.top, true);
  for (const a of W.pillar.at) piece('watch-pillar', watchAt(a, B.at), W.pillar.r, F.low, F.top - F.slab);
  const M = W.battlement;
  const gaps: readonly number[] = M.gaps;
  // (its two ends are the closed wall's own pieces)
  watchRing(B.to - 360, B.from, B.at, M.every).forEach((a, k, all) => {
    if (k > 0 && k < all.length - 1) piece('watch-parapet', watchAt(a, B.at), B.r, F.top, F.top + (gaps.includes(k) ? M.gap : M.over), true);
  });
  const WW = W.walk;
  const walk = (a: number, at: number, r: number) => piece('watch-walk', watchAt(a, at), r, F.top, F.top + WW.h);
  for (const a of watchRing(WW.from, WW.to, WW.at, WW.every)) walk(a, WW.at, WW.r);
  for (const a of [WW.from - WW.end.by, WW.to + WW.end.by]) walk(a, WW.end.at, WW.end.r);
  // ------------------------------------------------------------------------------------------------ the stair
  const S = W.stair;
  const treads = watchTreads();
  /** where a piece of the stair at heading `a` begins: under the ground, or in the free part a little below its own top */
  const foot = (a: number, top: number) => (a < S.hang.from ? top - S.hang.by : null);
  for (const t of treads) for (const r of S.at) piece('watch-step', watchAt(t.a, r), S.r, foot(t.a, t.top), t.top);
  for (const a of watchRing(S.landing.from, S.landing.to, S.landing.at, S.landing.every)) piece('watch-step', watchAt(a, S.landing.at), S.landing.r, null, F.low);
  const R = W.rail;
  for (const flight of [treads.slice(0, S.one.n), treads.slice(S.one.n)])
    for (let i = 0; i < flight.length; i += 2) {
      const [t, next] = [flight[i], flight[Math.min(i + 1, flight.length - 1)]];
      const a = (t.a + next.a) / 2;
      piece('watch-rail', watchAt(a, R.at), R.r, foot(a, next.top + R.over), next.top + R.over, true);
    }
  const E = R.end;
  // (as low as the last tread beside it, and no lower: under it lies the stair's foot)
  for (let i = 0; i < E.n; i++) piece('watch-rail', watchAt(E.a, E.r0 + ((E.r1 - E.r0) * i) / (E.n - 1)), E.r, F.top - S.hang.by, F.top + E.over, true);
  for (const a of W.pier.a) piece('watch-pier', watchAt(a, W.pier.at), W.pier.r, null, watchStairTop(a) + W.pier.over, true);
  piece('watch-pier', watchAt(W.cheek.a, W.cheek.at), W.cheek.r, null, F.low + W.cheek.over, true);
  const L = W.landingWall;
  const openings: readonly number[] = L.gaps;
  watchRing(L.from, L.to, L.at, L.every).forEach((a, k) => piece('watch-landing-wall', watchAt(a, L.at), L.r, null, F.low + (openings.includes(k) ? L.gap : L.top), true));
  // ------------------------------------------------------------------------------------------------ the lamps, the lanterns, the well
  for (const [a, y] of W.lamps.hung) {
    const [x, z] = watchAt(a, W.lamps.at);
    // (the tag draws the hanging lamp and lights it; without it World Art stands the lantern on a post)
    P.decor('lantern', x, z, { y: Y + F.top + y, yaw: (a + W.turn) * RAD, tag: 'village-lamp' });
  }
  for (const [x, z] of W.lanterns) P.decor('stoneLantern', x, z);
  heartWell(P, W.well.at, W.well.yaw);
  // ------------------------------------------------------------------------------------------------ the trails
  const T = W.trails;
  const clear = (x: number, z: number, r: number, what: Parameters<Parts['clear']>[4]) => P.clear(x - r, z - r, x + r, z + r, { trees: false, undergrowth: false, zones: false, ...what });
  const trails = watchTrails();
  for (const { id, width, line } of trails) {
    P.out.paths.push({ id, points: line.map(([x, z]) => ({ x: r3(x), y: r3(th(x, z)), z: r3(z) })), width, surface: 'earth' });
    for (const [x, z] of line) {
      clear(x, z, T.trees, { trees: true });
      clear(x, z, T.under, { undergrowth: true });
      clear(x, z, T.rocks, { rocks: true });
    }
  }
  // ------------------------------------------------------------------------------------------------ the open ground and the view
  const O = W.circle.box;
  P.clear(O.x0, O.z0, O.x1, O.z1, { trees: true, undergrowth: true, zones: true, rocks: true, outcrops: true });
  // (clear low scrub and boulders in front of the heart well (97.0, 446.2) so its lock and the left window read clearly from the river: gates artist, 2026-12-24)
  P.clear(90, 434, 99, 446, { trees: false, undergrowth: true, zones: false, rocks: true, outcrops: true });
  const N = W.woods.maple.anew;
  P.clear(N.x0, N.z0, N.x1, N.z1, { trees: true, undergrowth: false, zones: false });
  const sight: readonly XZ[] = [W.view.from, [W.c.x, W.c.z]];
  const wellSight: readonly XZ[] = [W.wellView.from, W.well.at];
  for (const [x, z] of evenly(sight, 2)) clear(x, z, W.view.half, { trees: true });
  // ------------------------------------------------------------------------------------------------ the two woods
  const G = W.woods;
  const phys = new PhysicsWorld({ terrain: ctx.terrain, solids: [], zones: [], rivers: [...ctx.ground.rivers] } as unknown as Level);
  const wet = (x: number, z: number, m: number) => [[0, 0], [m, 0], [-m, 0], [0, m], [0, -m]].some(([dx, dz]) => !!phys.waterAt(x + dx, z + dz));
  const slope = (x: number, z: number) => Math.atan(Math.hypot(th(x + 1, z) - th(x - 1, z), th(x, z + 1) - th(x, z - 1)) / 2) / RAD;
  const { containD, grid: g } = ctx.info;
  const vertex = (v: number, n: number) => Math.max(0, Math.min(n - 1, Math.round(v / g.cellSize)));
  const contain = (x: number, z: number) => containD[vertex(z - g.originZ, g.rows) * g.cols + vertex(x - g.originX, g.cols)];
  const felled = ({ tag, box: b }: { tag?: string; box: SolidSpec['box'] }) => {
    const [x, z] = [(b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2];
    return tag === 'trunk' && x >= N.x0 && x <= N.x1 && z >= N.z0 && z <= N.z1;
  };
  const solids = [...ctx.ground.solids, ...late].filter((s) => !felled(s));
  const near = (q: Rect) => solids.filter(({ box: b }) => b.max.x > q.x0 - 4 && b.min.x < q.x1 + 4 && b.max.z > q.z0 - 4 && b.min.z < q.z1 + 4);
  const round = (x: number, z: number) => Math.hypot(x - W.c.x, z - W.c.z) > W.circle.r + 0.5;
  /** may anything of ours grow here, `trail` m off the trails? */
  const open = (x: number, z: number, trail: number, outside = round(x, z)) => outside && trails.every((t) => along(t.line, x, z) >= trail) && slope(x, z) <= G.slope;
  const spot = (pass: number, i: number, j: number) => cellRng(ctx.seed, pass, i, j);
  const far = farBankTrail();
  const offFar = (x: number, z: number) => Math.min(...far.map((l) => along(l, x, z)));
  const wood = (kind: 'maple' | 'pine', pass: number) => {
    const K = G[kind], B0 = K.box, others = near(B0), gap = kind === 'maple' ? G.maple.gap : G.gap;
    const throws: { x: number; z: number; k: number; seed: number; a: number; yaw: number }[] = [];
    for (let j = 0; j * K.cell < B0.z1 - B0.z0; j++)
      for (let i = 0; i * K.cell < B0.x1 - B0.x0; i++) {
        const q = spot(pass, i, j);
        const t = { x: r3(B0.x0 + (i + q.next()) * K.cell), z: r3(B0.z0 + (j + q.next()) * K.cell), k: q.next(), seed: q.int(1, 1 << 30), a: q.next(), yaw: r3(q.range(0, Math.PI * 2)) };
        if (t.x <= B0.x1 && t.z <= B0.z1) throws.push(t);
      }
    throws.sort((p, q) => p.k - q.k);
    const space = (z: number) => K.space[0] + ((K.space[1] - K.space[0]) * (z - B0.z0)) / (B0.z1 - B0.z0);
    const stand: [number, number, number][] = [];
    for (const { x, z, a, yaw, seed: first } of throws) {
      const scale = r3(K.scale[0] + (K.scale[1] - K.scale[0]) * a);
      // (the tag alone picks World Art's two pines)
      const seed = kind === 'maple' ? mapleSeed(first) : first;
      const r = trunkBaseRadius(kind, scale, seed) as number;
      if (kind === 'maple') {
        const A = G.maple, Q = WATCH_FIGHT.box;
        // (no trunk on the battle's ground, whose corner reaches out of the circle)
        if (x + r > Q.x0 - 0.2 && x - r < Q.x1 + 0.2 && z + r > Q.z0 - 0.2 && z - r < Q.z1 + 0.2) continue;
        if (!open(x, z, A.trail + r, round(x, z) || x - r > A.east) || offFar(x, z) < A.trail + r || [sight, wellSight].some((l) => along(l, x, z) < A.view + r) || A.ways.some((l) => along(l, x, z) < A.way + r)) continue;
      } else if (!open(x, z, T.plant + r) || along(sight, x, z) < W.view.half + r) continue;
      if (wet(x, z, G.water) || contain(x, z) < G.rim + r) continue;
      if (stand.some(([p, q, o]) => Math.hypot(p - x, q - z) < Math.max((space(q) + space(z)) / 2, o + r + gap))) continue;
      if (others.some((s) => offBox(s, x, z) < gap + r)) continue;
      stand.push([x, z, r]);
      const y = th(x, z);
      P.decor(kind, x, z, { y, scale, seed, yaw, tag: 'gates-wood' });
      // (its column's top is inside the drawn tree: never a place to stand or a hold — contract, `Solid.slideTop`)
      Object.assign(P.solid(box3(x - r, y - 0.6, z - r, x + r, y + TRUNK_COLUMN_HEIGHT, z + r), 'wood', { tag: 'trunk', shape: 'cylinder' }), { climbable: false, slideTop: true });
    }
  };
  wood('maple', 1);
  wood('pine', 2);
  // (the undergrowth, drawn only; under the pines lies bare snow)
  const U = G.maple.box, cell = G.under.cell;
  const stones = near(U).filter((s) => s.tag !== 'trunk');
  for (let j = 0; j * cell < U.z1 - U.z0; j++)
    for (let i = 0; i * cell < U.x1 - U.x0; i++) {
      const q = spot(3, i, j);
      const [x, z] = [r3(U.x0 + (i + q.next()) * cell), r3(U.z0 + (j + q.next()) * cell)];
      const [k, size, yaw] = [q.next(), q.next(), r3(q.range(0, Math.PI * 2))];
      if (x > U.x1 || z > U.z1 || !open(x, z, G.under.off) || offFar(x, z) < G.under.off || wet(x, z, 0.5) || stones.some((s) => offBox(s, x, z) < 0.4)) continue;
      // (in the view to the tower only ferns)
      const low = along(sight, x, z) < W.view.half;
      if (!low && k < 0.3) P.decor('maple', x, z, { yaw, scale: r3(0.5 + 0.3 * size), tag: 'shrub' });
      else if (!low && k < 0.55) P.decor('grass', x, z, { yaw, scale: r3(0.8 + 0.45 * size), tag: 'bush' });
      else P.decor('grass', x, z, { yaw, scale: r3(0.7 + 0.4 * size), tag: 'fern' });
    }
  return P.out;
}

/** THE FAR BANK's SLOW GROUND GIVES WAY TO THE TRAILS (farBank.ts lays its last boxes across the footbridge's east end, where nothing went on):
 *  a box that lies on one is cut back on the side that costs it least, or goes where under 2 m would be left. No zone gets another id */
export const watchTrailsAfterStretch: PostStretchJob = (level, _parts, stretch) => {
  const points = watchTrails().flatMap(({ width, line }) => line.map(([x, z]) => ({ x, z, m: width / 2 + WATCH.trails.slow })));
  level.zones = level.zones.flatMap((zone) => {
    if (zone.tag !== 'far-bank') return [zone];
    const { min, max } = zone.box;
    const on = points.filter((p) => p.x > min.x - p.m && p.x < max.x + p.m && p.z > min.z - p.m && p.z < max.z + p.m);
    if (!on.length) return [zone];
    const whole: Rect = { x0: min.x, z0: min.z, x1: max.x, z1: max.z };
    const cuts: Rect[] = [
      { ...whole, x0: Math.max(...on.map((p) => p.x + p.m)) },
      { ...whole, x1: Math.min(...on.map((p) => p.x - p.m)) },
      { ...whole, z0: Math.max(...on.map((p) => p.z + p.m)) },
      { ...whole, z1: Math.min(...on.map((p) => p.z - p.m)) },
    ];
    const left = cuts.filter((b) => b.x1 - b.x0 >= 2 && b.z1 - b.z0 >= 2);
    if (stretch) (stretch.replaced ??= []).push({ kind: 'zone', id: zone.id, by: WATCH_FIGHT.by, ...(left.length ? {} : { removed: true }) });
    if (!left.length) return [];
    const area = (b: Rect) => (b.x1 - b.x0) * (b.z1 - b.z0);
    const b = left.reduce((p, q) => (area(q) > area(p) ? q : p));
    // (a box of its own: the far bank's record keeps the one it was built with)
    return [{ ...zone, box: box3(r3(b.x0), min.y, r3(b.z0), r3(b.x1), max.y, r3(b.z1)) }];
  });
};

/** THE EAST ROCK's boxes (`WATCH.rock`) on this ground, south to north: the south rock, the ledges up, the perch, the ledges behind it */
export function watchRocks(hf: Heightfield): { name: 'south' | 'ledge' | 'perch'; box: Solid['box'] }[] {
  const K = WATCH.rock;
  const Y = hf.height(WATCH.c.x, WATCH.c.z);
  const rock = (name: 'south' | 'ledge' | 'perch', [z0, z1, over]: readonly [number, number, number], x0: number = K.x0) => {
    const top = Y + over;
    const zs = Array.from({ length: Math.ceil((z1 - z0) * 2) + 1 }, (_, i) => Math.min(z0 + i / 2, z1));
    const lowest = (x: number) => Math.min(...zs.map((z) => hf.height(x, z)));
    let x1 = K.x0 + 2;
    while (lowest(x1) < top + K.back) if ((x1 += 0.25) > K.x0 + K.deep) throw new Error(`the Watch: no hill behind its rock at z ${z0}`);
    let foot = Infinity;
    for (let x = x0; x <= x1; x += 0.25) foot = Math.min(foot, lowest(x));
    return { name, box: box3(x0, r3(foot - WATCH.sink), z0, x1, r3(top), z1) };
  };
  return [rock('south', K.south), ...K.way.map((w) => rock('ledge', w)), rock('perch', K.perch.at, K.perch.x0)].sort((a, b) => a.box.min.z - b.box.min.z);
}

/** THE TWO BANKS: the east rock and the west bank's trees, on the finished level, with ids of their own (`WATCH.ids`). They lie beside the tower in the list, not
 *  at its end (the palace's coping must stay the level's last solid: pondCrossing.ts) */
const watchBanks: PostStretchJob = (level, parts, stretch) => {
  const { ids: ID, rock: K, west: G } = WATCH;
  const hf = new Heightfield(level.terrain);
  const taken = { solid: new Set(level.solids.map((q) => q.id)), decor: new Set(level.decor.map((q) => q.id)) };
  const own = (kind: 'solid' | 'decor', id: number, above: number) => {
    if (id <= above || taken[kind].has(id)) throw new Error(`the Watch: ${kind} id ${id} is ${taken[kind].has(id) ? 'taken' : 'outside its own'}`);
    taken[kind].add(id);
    if (stretch) (stretch.replaced ??= []).push({ kind, id, by: WATCH_FIGHT.by, added: true });
    return id;
  };
  const rocks = watchRocks(hf);
  // (what the planting left where a rock now stands goes: a tree inside it. On the ground the game ships there is none)
  const buried = (x: number, z: number) => rocks.some(({ box: b }) => x > b.min.x - 0.3 && x < b.max.x + 0.3 && z > b.min.z - 0.3 && z < b.max.z + 0.3 && hf.height(x, z) < b.max.y);
  const gone = (kind: 'solid' | 'decor', id: number) => void (stretch && (stretch.replaced ??= []).push({ kind, id, by: WATCH_FIGHT.by, removed: true }));
  level.solids = level.solids.filter((q) => q.tag !== 'trunk' || !buried((q.box.min.x + q.box.max.x) / 2, (q.box.min.z + q.box.max.z) / 2) || gone('solid', q.id));
  level.decor = level.decor.filter((d) => !buried(d.pos.x, d.pos.z) || gone('decor', d.id));
  const solids: Solid[] = rocks.map(({ box }, i) => ({ id: own('solid', ID.rocks - i, ID.trees), leg: 3, box, material: 'rock', tag: K.tag, climbable: false }));

  // ------------------------------------------------------------------------------------------------ the west bank
  const B = G.box, seed = parts.ctx.seed, high = hf.height(WATCH.c.x, WATCH.c.z) + G.low;
  const phys = new PhysicsWorld(level);
  const wet = (x: number, z: number, m: number) => [[0, 0], [m, 0], [-m, 0], [0, m], [0, -m]].some(([dx, dz]) => !!phys.waterAt(x + dx, z + dz));
  const slope = (x: number, z: number) => Math.atan(Math.hypot(hf.height(x + 0.5, z) - hf.height(x - 0.5, z), hf.height(x, z + 0.5) - hf.height(x, z - 0.5))) / RAD;
  const others = level.solids.filter(({ box: b }) => b.max.x > B.x0 - 4 && b.min.x < B.x1 + 4 && b.max.z > B.z0 - 4 && b.min.z < B.z1 + 4);
  const paths = (level.paths ?? []).map((p) => p.points.map((q): XZ => [q.x, q.z]));
  const sights = evenly(G.view.from, 2).map((from): XZ[] => [from, [WATCH.c.x, WATCH.c.z]]);
  const inside = (q: Rect, x: number, z: number) => x > q.x0 && x < q.x1 && z > q.z0 && z < q.z1;
  const seen = (x: number, z: number, r: number) => sights.some((line) => along(line, x, z) < G.view.half + r);
  const cells = function* (cell: number, pass: number) {
    for (let j = 0; j * cell < B.z1 - B.z0; j++) for (let i = 0; i * cell < B.x1 - B.x0; i++) {
      const q = cellRng(seed, pass, i, j);
      const [x, z] = [r3(B.x0 + (i + q.next()) * cell), r3(B.z0 + (j + q.next()) * cell)];
      if (x <= B.x1 && z <= B.z1 && hf.height(x, z) <= high && slope(x, z) <= G.slope && !inside(G.corner, x, z) && Math.hypot(x - G.landing.at[0], z - G.landing.at[1]) > G.landing.r) yield { x, z, q };
    }
  };
  const trunks: Solid[] = [];
  const decor: Decor[] = [];
  const plant = (id: number, above: number, kind: 'maple' | 'pine' | 'grass', x: number, z: number, o: { yaw: number; scale: number; seed: number; tag: string }) =>
    decor.push({ id: own('decor', id, above), leg: 3, kind, pos: { x, y: r3(hf.height(x, z)), z }, ...o });
  const throws = [...cells(G.cell, 4)].map(({ x, z, q }) => ({ x, z, k: q.next(), kind: q.next(), size: q.next(), yaw: r3(q.range(0, Math.PI * 2)), seed: q.int(1, 1 << 30) })).sort((p, q) => p.k - q.k);
  const space = (z: number) => G.space[0] + ((G.space[1] - G.space[0]) * (z - B.z0)) / (B.z1 - B.z0);
  const stand: [number, number, number][] = [];
  for (const { x, z, kind: share, size, yaw, seed: first } of throws) {
    const kind = share < (z - G.pines[0]) / (G.pines[1] - G.pines[0]) ? 'pine' : 'maple';
    const [s0, s1] = G.scale[kind];
    const scale = r3(s0 + (s1 - s0) * size), treeSeed = kind === 'maple' ? mapleSeed(first) : first;
    const r = trunkBaseRadius(kind, scale, treeSeed) as number;
    if (wet(x, z, G.water) || seen(x, z, r) || paths.some((line) => along(line, x, z) < G.path + r)) continue;
    if (stand.some(([p, q, o]) => Math.hypot(p - x, q - z) < Math.max((space(q) + space(z)) / 2, o + r + WATCH.woods.gap))) continue;
    if (others.some((s) => offBox(s, x, z) < WATCH.woods.gap + r)) continue;
    stand.push([x, z, r]);
    const id = ID.trees - trunks.length, y = r3(hf.height(x, z));
    plant(id, ID.under, kind, x, z, { yaw, scale, seed: treeSeed, tag: 'gates-wood' });
    const box = box3(r3(x - r), r3(y - 0.6), r3(z - r), r3(x + r), r3(y + TRUNK_COLUMN_HEIGHT), r3(z + r));
    trunks.push({ id: own('solid', id, ID.under), leg: 3, box, material: 'wood', tag: 'trunk', shape: 'cylinder', climbable: false, slideTop: true });
  }
  // (under the maples only, as in the woods: under the pines lies bare snow)
  let under: number = ID.under;
  for (const { x, z, q } of cells(G.under.cell, 5)) {
    const [k, size, yaw, treeSeed] = [q.next(), q.next(), r3(q.range(0, Math.PI * 2)), q.int(1, 1 << 30)];
    if (z > (G.pines[0] + G.pines[1]) / 2 || wet(x, z, G.under.water) || paths.some((line) => along(line, x, z) < G.path)) continue;
    if ([...others, ...trunks].some((s) => offBox(s, x, z) < 0.3)) continue;
    // (in the view to the tower only ferns)
    const look = seen(x, z, 0) || k >= 0.55 ? 'fern' : k < 0.3 ? 'shrub' : 'bush';
    const scale = look === 'shrub' ? 0.5 + 0.3 * size : look === 'bush' ? 0.8 + 0.45 * size : 0.7 + 0.4 * size;
    plant(under--, ID.last - 1, look === 'shrub' ? 'maple' : 'grass', x, z, { yaw, scale: r3(scale), seed: treeSeed, tag: look });
  }
  const at = level.solids.findIndex((q) => q.tag === 'watch-body');
  level.solids.splice(at, 0, ...solids, ...trunks);
  level.decor.push(...decor);
};

/** THE BATTLE: its six and its entry, on the finished level. A post-stretch job: ids given explicitly stay as they are, and nobody counts on
 *  from them. The basin lies south of every cut of the stretch. Everything it adds is made new for this level */
export const watchBattleAfterStretch: PostStretchJob = (level, parts, stretch) => {
  watchBanks(level, parts, stretch);
  const F = WATCH_FIGHT;
  const body = level.solids.find((s) => s.tag === 'watch-body');
  if (!body) throw new Error('the Watch: its battle without its tower');
  const Y = body.box.max.y - WATCH.floor.low;
  const hf = new Heightfield(level.terrain);
  const on = ([x, z]: XZ) => feet((a, b) => hf.height(a, b), x, z);
  const add = (e: Omit<EnemySpawn, 'leg' | 'kind' | 'groupId'>) => {
    level.spawns.enemies.push({ ...e, leg: 3, kind: 'ninja', groupId: F.group });
    if (stretch) (stretch.replaced ??= []).push({ kind: 'enemy', id: e.id, by: F.by, added: true });
  };
  for (const { id, post } of F.archers) {
    const { a, r, y } = watchPost(post);
    const [x, z] = watchAt(a, r);
    add({ id, class: 'archer', pos: { x: r3(x), y: r3(Y + y), z: r3(z) }, yaw: yawOf({ x: x - WATCH.c.x, y: 0, z: z - WATCH.c.z }), watch: F.watch.map(on) });
  }
  for (const { id, class: kind, at } of F.ground) add({ id, class: kind, pos: on(at), yaw: yawOf({ x: F.entry[0] - at[0], y: 0, z: F.entry[1] - at[1] }) });

  const well = on(WATCH.well.at);
  const battle: Battle = {
    groupId: F.group,
    gap: F.gap,
    pressing: { ...F.pressing },
    opening: { ...F.opening },
    ground: [box3(F.box.x0, r3(well.y - F.under), F.box.z0, F.box.x1, r3(well.y + F.over), F.box.z1)],
    well,
  };
  level.battles = [...(level.battles ?? []), battle];
};
