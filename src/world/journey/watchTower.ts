// THE WATCH (leg 3's late structure): the round stone watchtower on the meadow by the gates' river. Step 1: the ground, the tower and the
// paths to it. No enemies yet.
//
// A stair winds up outside to a low floor (the way in is on its landing) and on to the top. Both floors are open on one side only,
// toward the meadow and the river; everywhere else a closed wall hides the Empress's den, which he must not see from here.
// The stair goes once round the tower: its last treads hang free above its first ones, and he walks in under them.
// The left path of the fork (gatesFork.ts) crosses the river further up than before, so the meadow is no way through to it, and the far
// bank's trail (farBank.ts) starts beyond the meadow. Those two files read the numbers here.
//
// HEADING a (degrees) round the tower's middle C: x = C.x + r sin a, z = C.z + r cos a. 0 = upstream (+z), +90 = the hillside (+x),
// −90 = the river. The stair climbs toward SMALLER headings: +95 down to −268 (= +92). Heights are over Y, the terrain at C.
import type { Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Parts } from './kit';
import { evenly, smoothWay } from './smoothWay';
import type { JourneyCtx, LegStructures } from './types';

type XZ = [number, number];
// (its switch, and whether it is built at all: watchOn.ts)
export { WATCH_ON, watchBuilt } from './watchOn';

/** the meadow's upstream edge */
export const FIELD_Z1 = 304;

export const WATCH = {
  c: { x: 97, z: 273 },
  /** how far a solid that stands on the ground reaches under the lowest ground beneath it */
  sink: 0.8,
  /** the two floors: one radius; `low` is the body's own top, `top` a slab `slab` thick (a stone lintel over the lower storey's opening) */
  floor: { r: 4.6, low: 6.5, top: 15.3, slab: 1.05 },
  /** THE CLOSED WALL: round pieces this far apart at most, for all headings from `from` to `to` (268 = −92), to `top` */
  wall: { r: 0.35, at: 4.4, every: 0.6, from: -8, to: 268, top: 17.5 },
  /** where the stair arrives, the wall's pieces end under the top floor. (Three pieces, +99.3 to +114.7: two alone would leave 1.05 m
   *  between the pieces beside them, three leave 1.6 m) */
  arrival: { from: 94, to: 116 },
  /** THE BROKEN STUMP: what the wall's pieces from `from` to `to` rise over the wall's top, one number each, in their order
   *  (+122.3 to +206.7). The highest stands at 19.8; 19.5 and more behind the lamp at 134 */
  stump: { from: 120, to: 210, rise: [1.2, 2.0, 2.1, 1.7, 2.3, 2.0, 2.25, 1.7, 2.0, 1.3, 0.7, 0] },
  /** the low floor's open side: parapets [from, to]. Nothing from −50 to −20: the way in from the landing */
  parapet: { top: 7.6, runs: [[-84.4, -54.8], [-13, -13]] as XZ[] },
  pillar: { r: 0.2, at: [-72, -52] },
  /** the top floor's open side: pieces to `top`, those numbered in `gaps` (from −92 on) only to `gap`. Never lower: 0.4 m over the floor
   *  is a step he always takes. Two low ones leave 1.05 m, every 1.75 m */
  battlement: { every: 0.6, top: 16.4, gap: 16.0, gaps: [2, 3, 5, 6, 8, 9] },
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
  rail: { r: 0.74, at: 7.74, over: 1, end: { a: 89, r: 0.3, r0: 5.02, r1: 7.3, n: 5, top: 17.5 } },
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
  /** THE CLIFF FENCE's LINE, 1.3 m inside the cliff's edge; behind the tower only 0.4 m (the edge lies at z 262.0), so that 2 m are left
   *  between it and the stair's outer wall for the path to the stair (the captain) (farBank.ts plants nothing near it) */
  fence: [[68, 275], [69.5, 274.5], [71, 272.8], [72.5, 268.8], [74, 266.8], [75.5, 265.3], [77, 264.8], [83, 264.6], [84.5, 262.4], [101, 262.4]] as XZ[],
  /** THE FENCE's BOXES along that line, from west to east: middle lines [x, z, x, z], along x or z. The openings between them are under 0.6 m
   *  (a body is 0.7 m wide). Where the line turns they stand up to 1.7 m on the meadow's side of it */
  fenceRuns: [
    [68, 274.6, 71.5, 274.6], [71.9, 274.3, 71.9, 269], [72.3, 268.6, 73.8, 268.6], [74.2, 268.3, 74.2, 265.9], [74.6, 265.4, 76.1, 265.4],
    [75.9, 264.7, 83.7, 264.7], [84.1, 264.4, 84.1, 262.8], [84.3, 262.4, 101, 262.4],
  ] as [number, number, number, number][],
  /** a box's thickness; its top `h` over the highest ground under it and within `beside` m on the meadow's side (+x and +z). One with more
   *  than `step` m between its lowest and highest ground is split, those over `long` m first, while there are fewer than `most` */
  stake: { thick: 0.24, h: 0.9, beside: 1, step: 0.4, long: 6, most: 10, offRail: 0.8, bare: 2 },
  /** hanging lamps [heading, height of the bulb's middle]: under the top floor, and on the stump's inner face */
  lamps: { at: 3.9, hung: [[-78, 13.85], [-50, 13.85], [-22, 13.85], [134, 19.0]] as XZ[] },
  /** the side path from the crossing to the meadow, and its lanterns in pairs at these z */
  side: { width: 2.6, line: [[76.5, 314], [78, 308], [78, FIELD_Z1]] as XZ[], lanterns: [311, 305], off: 2, trees: 2.2, under: 1.6 },
  /** THE TRODDEN PATH TO THE STAIR's FOOT, which one does not see from the meadow, and its two stone lanterns. It goes round by the river's
   *  side, between the tower and the cliff fence: that ground is level; on the +x side a steep spur of the hill comes down to the wall.
   *  `meadow`: its first points; `ring`: round the tower from heading to heading, at most `turn` degrees a step (a longer one cuts the
   *  corner toward the wall); `foot`: [heading, r] in to the stair, the end just before the first tread. From −222 to −245 it swings wide of
   *  the last piece of the outer wall that stands on the ground (at −220.9, out to 8.48 m).
   *  `radius`: the turn `smoothWay` eases it to. Its own 5.5 m is more than there is room for: it would draw the path through that wall */
  way: {
    width: 1.5,
    meadow: [[80, 300], [82, 290], [84.5, 282]] as XZ[],
    ring: { r: 9.65, from: -75, to: -205, turn: 15 },
    foot: [[-222, 9.4], [-232, 9.3], [-245, 7.8], [-258, 5.8]] as XZ[],
    radius: 2.75,
    /** at the bend [x, z]; at the foot, on the outer side */
    bend: [85.6, 271.5] as XZ,
    lamp: { a: 130, r: 10.5 },
  },
  /** the meadow, and the tower's foot: no tree, no undergrowth */
  field: { x0: 68, z0: 266, x1: 98, z1: FIELD_Z1 },
  foot: { x0: 88, z0: 263, x1: 107, z1: 283 },
  /** seen from here he finds the tower: no tree within `half` m of the line from here to C. (The second starts 2 m along its line from the
   *  left path's point (44, 295): from there it would take one of the red shrubs at the fork's mouth, at (42.35, 298.59)) */
  views: [{ from: [76, 314.8] as XZ, half: 3.5 }, { from: [45.85, 294.23] as XZ, half: 4 }],
  // ---------------------------------------------------------------- the left path (gatesFork.ts) and the far bank (farBank.ts)
  left: [[20.6, 285], [27, 288.9], [34, 292.2], [44, 295], [52, 302], [58, 310], [63, 314.8], [76, 314.8], [81, 319]] as XZ[],
  /** its crossing: four old stepping stones stand there (the terrain's), between `x0` and `x1`; no two stones' centres over `most` apart */
  stones: { z: 314.8, x0: 58, x1: 84, off: 1.2, most: 1.6 },
  /** the far bank's trail starts at its point nearest to this one, the left path's end */
  trailFrom: [81, 319] as XZ,
  /** the reed beds [middle z, half]. None below z 304.5: reeds are a wall to the sorcerer, who fights over the water beside the meadow.
   *  None within `offPath` m of the crossing, and only low ones within `low` m of it: the camera stands 6.5 m behind him, and looks over
   *  them to the tower. (They must be seen there: they are why the water beside the path slows him) */
  reeds: { beds: [[308.5, 4], [327.5, 10.5], [369, 7], [388, 7]] as XZ[], offPath: 2.1, low: 9, lowScale: [0.4, 0.55] as XZ },
} as const;

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const RAD = Math.PI / 180;

/** the point at heading `a` (degrees), `r` m from C */
export const watchAt = (a: number, r: number): XZ => [WATCH.c.x + r * Math.sin(a * RAD), WATCH.c.z + r * Math.cos(a * RAD)];

/** headings from `from` to `to`, both kept, evenly spaced so that pieces at radius `r` stand at most `every` m apart */
export function watchRing(from: number, to: number, r: number, every: number): number[] {
  const n = Math.ceil(Math.abs(to - from) / ((2 * Math.asin(every / 2 / r)) / RAD) - 1e-9);
  return n ? Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n) : [from];
}

/** the middles of a battlement's gaps: its low pieces stand in pairs */
const middles = (ring: readonly number[], low: readonly number[]) => low.flatMap((k, i) => (i % 2 ? [] : [(ring[k] + ring[low[i + 1]]) / 2]));
/** the headings of the top floor's gaps, and of the openings in the landing's wall */
export const watchGaps = (): number[] => middles(watchRing(WATCH.wall.to - 360, WATCH.wall.from, WATCH.wall.at, WATCH.battlement.every), WATCH.battlement.gaps);
export const watchLandingGaps = (): number[] => middles(watchRing(WATCH.landingWall.from, WATCH.landingWall.to, WATCH.landingWall.at, WATCH.landingWall.every), WATCH.landingWall.gaps);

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

export function journeyWatchTower(ctx: JourneyCtx): LegStructures {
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
    if (a > W.stump.from - 1e-6 && a < W.stump.to + 1e-6) piece('watch-stump', p, B.r, F.low, B.top + (W.stump.rise[broken++] ?? 0), true);
    else piece('watch-wall', p, B.r, F.low, a > W.arrival.from && a < W.arrival.to ? F.top - F.slab : B.top, true);
  }
  // ------------------------------------------------------------------------------------------------ the open side
  for (const [from, to] of W.parapet.runs) for (const a of watchRing(from, to, B.at, B.every)) piece('watch-parapet', watchAt(a, B.at), B.r, F.low, W.parapet.top, true);
  for (const a of W.pillar.at) piece('watch-pillar', watchAt(a, B.at), W.pillar.r, F.low, F.top - F.slab);
  const M = W.battlement;
  const gaps: readonly number[] = M.gaps;
  // (its two ends are the closed wall's own pieces)
  watchRing(B.to - 360, B.from, B.at, M.every).forEach((a, k, all) => {
    if (k > 0 && k < all.length - 1) piece('watch-parapet', watchAt(a, B.at), B.r, F.top, gaps.includes(k) ? M.gap : M.top, true);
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
  for (let i = 0; i < E.n; i++) piece('watch-rail', watchAt(E.a, E.r0 + ((E.r1 - E.r0) * i) / (E.n - 1)), E.r, F.top - S.hang.by, E.top, true);
  for (const a of W.pier.a) piece('watch-pier', watchAt(a, W.pier.at), W.pier.r, null, watchStairTop(a) + W.pier.over, true);
  piece('watch-pier', watchAt(W.cheek.a, W.cheek.at), W.cheek.r, null, F.low + W.cheek.over, true);
  const L = W.landingWall;
  const openings: readonly number[] = L.gaps;
  watchRing(L.from, L.to, L.at, L.every).forEach((a, k) => piece('watch-landing-wall', watchAt(a, L.at), L.r, null, F.low + (openings.includes(k) ? L.gap : L.top), true));
  // ------------------------------------------------------------------------------------------------ the cliff fence
  const K = W.stake;
  type Rect = [x0: number, z0: number, x1: number, z1: number];
  /** the lowest and highest ground under a box, `more` m beyond it on the meadow's side included */
  const under = ([x0, z0, x1, z1]: Rect, more = 0) => {
    const g = { min: Infinity, max: -Infinity };
    const nx = Math.ceil((x1 + more - x0) / 0.1);
    const nz = Math.ceil((z1 + more - z0) / 0.1);
    for (let i = 0; i <= nx; i++)
      for (let k = 0; k <= nz; k++) {
        const h = th(x0 + ((x1 + more - x0) * i) / nx, z0 + ((z1 + more - z0) * k) / nz);
        g.min = Math.min(g.min, h);
        g.max = Math.max(g.max, h);
      }
    return g;
  };
  const spread = (b: Rect) => { const g = under(b); return g.max - g.min; };
  const long = (b: Rect) => Math.max(b[2] - b[0], b[3] - b[1]);
  /** the box in two, both in the fence's direction (east, or toward the cliff), cut where the worse half is best; no half under 0.5 m */
  const halves = (b: Rect): [Rect, Rect] => {
    const L = long(b);
    const n = Math.max(1, Math.floor((L - 1) / 0.25));
    const cuts = Array.from({ length: n + 1 }, (_, i): [Rect, Rect] => {
      const u = 0.5 + ((L - 1) * i) / n;
      return b[2] - b[0] > b[3] - b[1] ? [[b[0], b[1], b[0] + u, b[3]], [b[0] + u, b[1], b[2], b[3]]] : [[b[0], b[1] + u, b[2], b[3]], [b[0], b[1], b[2], b[1] + u]];
    });
    const worse = (c: [Rect, Rect]) => Math.max(spread(c[0]), spread(c[1]));
    return cuts.reduce((m, c) => (worse(c) < worse(m) ? c : m));
  };
  const half = K.thick / 2;
  const fence = W.fenceRuns.map(([ax, az, bx, bz]) => {
    const alongX = az === bz;
    const box: Rect = alongX ? [Math.min(ax, bx), az - half, Math.max(ax, bx), az + half] : [ax - half, Math.min(az, bz), ax + half, Math.max(az, bz)];
    return { box, first: long(box) > K.long };
  });
  while (fence.length < K.most) {
    const uneven = fence.filter((q) => long(q.box) > 1 && spread(q.box) > K.step);
    if (!uneven.length) break;
    const straight = uneven.filter((q) => q.first);
    const worst = (straight.length ? straight : uneven).reduce((m, q) => (spread(q.box) > spread(m.box) ? q : m));
    fence.splice(fence.indexOf(worst), 1, ...halves(worst.box).map((box) => ({ box, first: worst.first })));
  }
  for (const { box: b } of fence) {
    const [x0, z0, x1, z1] = b;
    Object.assign(P.solid(box3(x0, under(b).min - W.sink, z0, x1, under(b, K.beside).max + K.h, z1), 'stone', { tag: 'watch-fence' }), { climbable: false, slideTop: true });
    P.clear(x0 - K.bare, z0 - K.bare, x1 + K.bare, z1 + K.bare, { trees: true, undergrowth: false, zones: false });
  }
  // ------------------------------------------------------------------------------------------------ the lamps
  for (const [a, y] of W.lamps.hung) {
    const [x, z] = watchAt(a, W.lamps.at);
    // (the tag draws the hanging lamp and lights it; without it World Art stands the lantern on a post)
    P.decor('lantern', x, z, { y: Y + y, yaw: a * RAD, tag: 'village-lamp' });
  }
  // ------------------------------------------------------------------------------------------------ the side path
  const D = W.side;
  const phys = new PhysicsWorld({ terrain: ctx.terrain, solids: [], zones: [], rivers: [...ctx.ground.rivers] } as unknown as Level);
  const side = smoothWay(D.line);
  P.out.paths.push({ id: 'watch-side-path', points: side.map(([x, z]) => ({ x: r3(x), y: r3(th(x, z)), z: r3(z) })), width: D.width, surface: 'earth' });
  for (const [x, z] of side) {
    P.clear(x - D.trees, z - D.trees, x + D.trees, z + D.trees, { trees: true, undergrowth: false, zones: false });
    P.clear(x - D.under, z - D.under, x + D.under, z + D.under, { trees: false, undergrowth: true, zones: false });
  }
  for (const z of D.lanterns) {
    const [x] = side.reduce((b, q) => (Math.abs(q[1] - z) < Math.abs(b[1] - z) ? q : b));
    // (none in the water, as at the fork)
    for (const s of [-1, 1]) if (!phys.waterAt(x + s * D.off, z)) P.decor('stoneLantern', x + s * D.off, z);
  }
  // ------------------------------------------------------------------------------------------------ the path to the stair
  // (on the ground all the way, under the stair's free part too. It never leaves the meadow's and the foot's clears: it needs none of its own)
  const V = W.way;
  const turns = Math.ceil(Math.abs(V.ring.to - V.ring.from) / V.ring.turn);
  const round = Array.from({ length: turns + 1 }, (_, i) => watchAt(V.ring.from + ((V.ring.to - V.ring.from) * i) / turns, V.ring.r));
  const way = smoothWay([...V.meadow, ...round, ...V.foot.map(([a, r]) => watchAt(a, r))], { radius: V.radius });
  P.out.paths.push({ id: 'watch-stair-path', points: way.map(([x, z]) => ({ x: r3(x), y: r3(th(x, z)), z: r3(z) })), width: V.width, surface: 'earth' });
  for (const [x, z] of [V.bend, watchAt(V.lamp.a, V.lamp.r)]) P.decor('stoneLantern', x, z);
  // ------------------------------------------------------------------------------------------------ the clears
  // (never a zone: a clear drops a slow zone whole, however little of it lies inside)
  for (const b of [W.field, W.foot]) P.clear(b.x0, b.z0, b.x1, b.z1, { trees: true, undergrowth: true, zones: false });
  for (const v of W.views)
    for (const [x, z] of evenly([v.from, [W.c.x, W.c.z]], 2)) P.clear(x - v.half, z - v.half, x + v.half, z + v.half, { trees: true, undergrowth: false, zones: false });
  return P.out;
}

/** THE FAR BANK's DENSE BOXES with the Watch (in place of `FAR_BANK_DENSE`; the same rules): the meadow, the tower's foot, the water
 *  beside the meadow, the left path, the side path and the trail stay clear. (Six have a side or a corner cut by 0.2 to 0.7 m:
 *  0.7 m clear of the stair's outer wall) */
export const WATCH_DENSE: readonly (readonly [number, number, number, number])[] = [
  [-44, 317, 4, 377], [-44, 290, 8, 334], [100, 285, 126, 345], [-40, 352, 20, 389], [110, 375, 126, 427], [96, 305, 126, 355],
  [106.2, 264, 126, 324], [46, 317, 64, 340], [75, 351, 89, 376], [85, 305, 126, 327], [87, 398, 105, 414], [66, 320, 80, 338],
  [73, 381, 90, 395], [40, 309, 55, 327], [62, 362, 104, 369], [110, 304, 126, 364], [-44, 345, 13, 389], [-44, 303, 13, 326],
  [94, 373, 116, 381], [89, 420, 126, 427], [-44, 288, 5, 337], [95, 390, 107, 409], [39, 302, 49, 322], [50, 315, 61, 346],
  [36, 284, 51, 291], [75, 329, 84, 341], [120, 360, 126, 420], [85, 382, 91, 409], [80, 305, 126, 316], [69, 362, 89, 376],
  [75, 359, 103, 369], [65, 383, 72, 394], [11, 352, 20, 395], [65, 305, 75, 312], [90, 305, 126, 333], [73, 348, 84, 357],
  [57, 356, 64, 365], [105, 371, 115, 384], [63, 372, 68, 386], [42, 314, 60, 332], [82, 351, 88, 395], [100, 281.7, 126, 341],
  [66, 317, 76, 338], [45, 286, 53, 294], [75, 354, 92, 371], [66, 387, 91, 395], [117, 310, 126, 370], [-44, 302, 11, 331],
  [91, 398, 102, 416], [-44, 304, 14, 323], [-44, 341, 8, 389], [106, 416, 126, 427], [49, 317, 64, 344], [65, 326, 82, 338],
  [39, 298, 45, 322], [62, 362, 92, 371], [108, 369, 114, 387], [64, 380, 71, 390], [99, 388, 106, 412], [107, 299, 126, 359],
  [-44, 348, 16, 389], [39, 306, 53, 322], [51, 312, 58, 347], [102, 372, 116, 383], [83, 305, 126, 321], [35, 283, 45, 288],
  [8, 352, 20, 392], [75, 357, 95, 370], [92, 374, 117, 380], [44, 317, 64, 336], [12, 351, 19, 396], [99, 419, 126, 427],
  [74, 351, 90, 361], [75, 328, 83, 342], [75, 347, 84, 376], [114, 306, 126, 366], [101, 296, 126, 356], [39, 286, 53, 292],
  [63, 377, 70, 386], [88, 305, 126, 330], [104.4, 278.5, 126, 338], [109, 410, 126, 427], [75, 361, 105, 368], [73, 383, 92, 391],
  [66, 387, 74, 396], [48, 286, 53, 296], [58, 354, 63, 365], [45, 334, 84, 338], [95, 389, 106, 412], [86, 398, 105, 413],
  [84, 305, 126, 325], [-44, 339, 6, 389], [39, 304, 51, 322], [-44, 301, 10, 332], [89, 398, 104, 415], [84, 382, 91, 399],
  [100, 375, 126, 383], [-44, 343, 10, 389], [41, 313, 59, 330], [109, 303, 126, 363], [39, 300, 47, 322], [38, 296, 42, 300],
  [105.7, 264, 126, 269.8], [64, 305, 75, 311], [63, 362, 67, 386], [88, 419, 92, 424], [48, 317, 64, 343], [66, 323, 81, 338],
  [49, 317, 63, 345], [75, 353, 91, 372], [103, 418, 126, 427], [82, 378, 89, 395], [-44, 302, 12, 328], [107, 370, 114, 386],
  [81, 351, 88, 379], [43, 316, 62, 334], [43, 285, 52, 293], [75, 358, 98, 369], [68, 362, 89, 374], [108, 413, 126, 427],
  [-44, 289, 6, 336], [109, 368, 113, 389], [100, 387, 105, 414], [62, 362, 106, 367], [74, 339, 78, 343], [93, 398, 98, 417],
  [80, 346, 84, 377], [56, 361, 65, 365], [39, 311, 57, 322], [118, 311, 126, 371], [115, 307, 126, 367], [66, 319, 78, 338],
  [12, 349, 17, 396], [9, 352, 20, 393], [105.7, 276.2, 126, 336], [63, 375, 69, 386], [6, 352, 20, 390], [89, 305, 126, 332],
  [105, 297, 126, 357], [86, 305, 126, 328], [-44, 346, 14, 389], [-44, 300, 9, 333], [102.5, 280.4, 126, 340], [108, 301, 126, 361],
  [81, 305, 126, 317],
  // (behind the waystation, as before)
  [9, 348, 24.5, 394], [9, 358, 29.5, 395], [9, 362.5, 34, 376], [9, 372.5, 36.5, 384], [9, 375, 35, 391.5],
];
