// SUMMER's TOWER, its bare form in stone and wood: a round core, a stair round three of its sides, three stages, an open top, three roofs and the great tree's trunk.
// The artists draw over it by the tags. Every place and height comes from `GARDEN_PLAN.tower` and is read when the garden is built, never while the modules load:
// change a stage's height there, and the number of steps, the beams and the climbing stones follow.
//
// In here u and v are metres from the tower's middle, u to the east, v to the north (toward the temple).
//
// NO POST GOES DOWN TO THE GROUND: whatever is open below hangs on beams out of the round wall. Only the first flight is solid: beside the round trunk nothing else stands on the ground (the Captain, after the approved painting).
//
// NOWHERE MORE THAN TWO FLOORS (the ground is one): the enemies' planner knows no third. That decides three shapes:
//  - the top is square in the north and in the south-east, but in the south-west, where flights 2 and 3 are open below, no part of it reaches past the round wall;
//  - in the north-west corner, where the top's corner is over it, the strip of flight 2 inside the core's square is solid to the ground. The 3 m way under the flight stays open;
//  - the stones on the core stand over flight 1, which is solid, and those in the west stand outside the stair.
import { box3 } from '../../../core/math';
import type { Solid } from '../../../core/contract';
import { GARDEN_PLAN, type Rect } from './gardenPlan';
import { SCENE_PARTS } from './gardenScenes';
import { r3, type Site } from './templeCourt';

export const TOWER_PARTS = {
  core: 'summer-tower', floor: 'summer-tower-floor', stair: 'summer-tower-stair', rail: 'summer-tower-rail', post: 'summer-tower-post', roof: 'summer-tower-roof', tree: 'summer-tower-tree', bracket: 'summer-tower-bracket',
  /** a post's thickness. Posts and rails of the stair and the stages stand just OUTSIDE the edge: the stair is 3 m wide and has nothing to give away */
  postWide: 0.25,
  /** a slot this narrow holds nobody: between two stones, and between the trunk and the floor beside it */
  slot: 0.4,
  /** the roof's upper course begins this far inside the edge */
  inset: 1,
  /** a tread's inner end goes at most this deep into the round wall */
  bite: 0.15,
  /** the top's south-west edge lies in steps inside the circle, at most this far from it */
  rim: 0.3,
  /** A BEAM out of the wall: as wide as high. It ends `short` of the edge it carries, about `every` m comes the next one, and it leaves `air` over whoever walks under it */
  beam: { thick: 0.3, short: 0.2, every: 2.4, air: 2.3 },
  /** the beam that ends in a climbing plank */
  holdWide: 0.35,
  /** a foundation goes this far under the lowest ground */
  sink: 0.6,
} as const;

type Axis = 'x' | 'z';
const EPS = 1e-6;

// ---------------------------------------------------------------------------------------------- the measures
/** how far out the ROUND WALL lies, `m` to the side of its middle */
const wallAt = (m: number) => Math.sqrt(Math.max(0, GARDEN_PLAN.tower.core ** 2 - m * m));
/** Along a side, a box that ends where the wall lies at its far corner goes into it with its near one. It goes in `deep` when the squares of the two distances differ by this */
const squares = (deep: number) => GARDEN_PLAN.tower.core ** 2 - (GARDEN_PLAN.tower.core - deep) ** 2;
/** where a beam between `lo` and `hi` along a side comes out of the stone: out of the round wall, or in the north-west out of the solid strip before it */
const rootAt = (along: Axis, out: 1 | -1, lo: number, hi: number) => (along === 'z' && out < 0 && hi > EPS ? GARDEN_PLAN.tower.core : wallAt(Math.max(Math.abs(lo), Math.abs(hi))));

/** one row of the top's south-west edge: from v0 to v1, its floor `half` wide to the west. `rail`: where the rail's outer face stands */
interface TopRow { v0: number; v1: number; half: number; rail: number }
/** THE TOP's ROWS south of the middle, northernmost first. The floor stays inside the circle, for a floor past it would be a third one over the flights. The rail stands outside the floor's corners, on the core's
 *  own rim, so that nobody finds a ledge behind it; but the last one stands on the floor: farther out it would hang less than 2 m over the third flight's treads */
function topRows(): TopRow[] {
  const C = GARDEN_PLAN.tower.core, n = Math.ceil(C ** 2 / squares(TOWER_PARTS.rim) - EPS), v = (j: number) => C * Math.sqrt(j / n);
  return Array.from({ length: n }, (_, j) => ({ v0: -v(j + 1), v1: -v(j), half: wallAt(v(j + 1)), rail: wallAt(v(j === n - 1 ? n : j)) }));
}

/** one tread: along its flight from `a` to `b` (a < b), its floor's height */
export interface Tread { a: number; b: number; top: number }
/** a flight: it runs along `along` toward `dir`, on the side `out` of the core, from `foot` to `top` */
export interface TowerFlight { name: string; along: Axis; dir: 1 | -1; out: 1 | -1; foot: number; top: number; treads: Tread[] }
/** THE THREE FLIGHTS, each between two corners, as long as the core is wide */
export function towerFlights(): TowerFlight[] {
  const T = GARDEN_PLAN.tower, C = T.core, heights = [GARDEN_PLAN.floor, ...T.stages];
  const ways: [string, Axis, 1 | -1, 1 | -1][] = [["the tower's first flight", 'x', -1, 1], ["the tower's second flight", 'z', -1, -1], ["the tower's third flight", 'x', 1, -1]];
  return ways.map(([name, along, dir, out], i) => {
    const foot = heights[i], top = heights[i + 1], n = Math.ceil((top - foot) / SCENE_PARTS.riser - EPS), run = (2 * C) / n;
    const treads = Array.from({ length: n }, (_, k): Tread => {
      const p = r3(dir * (-C + run * k)), q = r3(dir * (-C + run * (k + 1)));
      return { a: Math.min(p, q), b: Math.max(p, q), top: k === n - 1 ? top : r3(foot + ((top - foot) * (k + 1)) / n) };
    });
    return { name, along, dir, out, foot, top, treads };
  });
}

/** a part of a tread that goes in to `inner` */
interface Piece { a: number; b: number; inner: number; top: number }
/** THE TREADS, CUT WHERE THEIR INNER END CHANGES. Each goes in to the round wall, but no farther than the diagonal, where the next side begins. The diagonal is a line of steps: a flight ends on its
 *  own treads' lines, and the next one fills up to exactly those. So the two never overlap and leave nothing open, also where one has more steps than the other. */
function piecesOf(flights: readonly TowerFlight[], i: number): Piece[] {
  const { core: C } = GARDEN_PLAN.tower, F = flights[i], before = i ? flights[i - 1].treads.flatMap((t) => [Math.abs(t.a), Math.abs(t.b)]) : [], lines = [0, ...before].flatMap((v) => [v, -v]), out: Piece[] = [];
  for (const t of F.treads) {
    const cuts = [t.a, ...lines.filter((v) => v > t.a + EPS && v < t.b - EPS), t.b].sort((p, q) => p - q), parts: Piece[] = [];
    for (let k = 0; k + 1 < cuts.length; k++) {
      const a = cuts[k], b = cuts[k + 1], side = a + b < 0 ? -1 : 1, first = side * F.dir < 0, near = Math.min(Math.abs(a), Math.abs(b)), far = Math.max(Math.abs(a), Math.abs(b));
      if (b - a < EPS) continue;
      // (over the third flight's upper half lies the top itself: farther in nobody could stand upright)
      const diagonal = i === 2 && !first ? C : first && i > 0 ? Math.min(C, ...before.filter((v) => v >= far - EPS)) : t.a < 0 && t.b > 0 ? 0 : Math.min(Math.abs(t.a), Math.abs(t.b));
      // (as many parts as keep each one's near corner within `bite`, evenly by the squares; where the diagonal decides, one will do)
      const last = Math.min(far, wallAt(diagonal)), n = Math.max(1, Math.ceil((last ** 2 - near ** 2) / squares(TOWER_PARTS.bite) - EPS)), at = (j: number) => (j === 0 ? near : j === n ? far : Math.sqrt(near ** 2 + ((last ** 2 - near ** 2) * j) / n));
      for (let j = 0; j < n; j++) parts.push({ a: Math.min(side * at(j), side * at(j + 1)), b: Math.max(side * at(j), side * at(j + 1)), inner: Math.max(wallAt(at(j + 1)), diagonal), top: t.top });
    }
    for (const p of parts.sort((q, r) => q.a - r.a)) {
      const was = out[out.length - 1];
      // (the second flight is solid inside the square north of the middle and open south of it: that line stays)
      if (was && was.top === p.top && Math.abs(was.inner - p.inner) < EPS && Math.abs(was.b - p.a) < EPS && (i !== 1 || Math.abs(p.a) > EPS)) was.b = p.b;
      else out.push(p);
    }
  }
  return out;
}

/** a rect given along and across a side: `along` from a to b, outward from the middle from `from` to `to` */
function sideRect(along: Axis, out: 1 | -1, a: number, b: number, from: number, to: number): Rect {
  const [cx, cz] = GARDEN_PLAN.tower.at, p = Math.min(out * from, out * to), q = Math.max(out * from, out * to);
  return along === 'x' ? { x0: r3(cx + a), x1: r3(cx + b), z0: r3(cz + p), z1: r3(cz + q) } : { x0: r3(cx + p), x1: r3(cx + q), z0: r3(cz + a), z1: r3(cz + b) };
}

/** THE TOP's EASTERN PART ends here (v): stage 3 and the core's square meet only in a corner, so the floor goes on north from the stage to the trunk, as a way of 3 m onto the top */
export function topEast(): number {
  const { trunk, at } = GARDEN_PLAN.tower;
  return r3(trunk.at[1] - at[1] - trunk.r - TOWER_PARTS.slot);
}

/** the middle of the second gap in the west rail, which begins with a bar at the north-west corner */
const westGap = () => GARDEN_PLAN.tower.ring - 2 * SCENE_PARTS.bar - 1.5 * SCENE_PARTS.gap;

/** `beam`: what the stone is the end of, from the wall to its back. None where it juts out of solid stone */
export interface TowerClimb { name: string; from: number; stones: { box: Rect; top: number; beam?: Rect }[]; to: number }
/** THE CLIMBING PLACES, stones side by side, each a step beside the one before it, the last under a gap in the rail:
 *  in the west from the ground onto the second flight, a few steps under stage 2 (before the stage itself runs the stream); in the north from the first
 *  flight, beside stage 1, up the core to the top. */
export function towerClimbs(low: (r: Rect) => number): TowerClimb[] {
  const T = GARDEN_PLAN.tower, E = SCENE_PARTS.edge, [one, two] = towerFlights(), foot = GARDEN_PLAN.floor, wide = E.wide / 2, shift = E.wide + TOWER_PARTS.slot;
  const highest = (F: TowerFlight, at: number) => Math.max(...F.treads.filter((t) => t.a < at + wide - EPS && t.b > at - wide + EPS).map((t) => t.top));
  const place = (name: string, along: Axis, out: 1 | -1, face: number, last: number, toward: 1 | -1, to: number, start: (first: number) => number): TowerClimb => {
    const beam = (m: number): Rect | undefined => {
      const lo = m - TOWER_PARTS.holdWide / 2, hi = m + TOWER_PARTS.holdWide / 2, root = rootAt(along, out, lo, hi);
      return face - root > TOWER_PARTS.bite ? sideRect(along, out, lo, hi, root, face) : undefined;
    };
    // (as few stones as reach it: how high he starts can hang on where the first one stands)
    for (let n = 1; ; n++) {
      const first = last + toward * shift * (n - 1), from = start(first), low1 = from + E.up;
      if ((to - low1) / n > E.up + EPS && n < 9) continue;
      const stones = Array.from({ length: n }, (_, i) => {
        const m = first - toward * shift * i;
        return { top: r3(low1 + ((to - low1) * i) / n), box: sideRect(along, out, m - wide, m + wide, face, face + E.deep), beam: beam(m) };
      });
      return { name, from: r3(from), stones, to };
    }
  };
  // (from the lowest ground under the stone itself, beside which he jumps. In the west the stream's bank slopes on down before it: measured from there, the beam would hang too low over the way under the flight)
  const ground = (along: Axis, out: 1 | -1) => (at: number) => Math.min(foot, low(sideRect(along, out, at - wide, at + wide, T.ring, T.ring + E.deep)));
  const west = westGap();
  return [
    place('from the ground to the second flight', 'z', -1, T.ring, west, 1, highest(two, west), ground('z', -1)),
    place('from the first flight to the top', 'x', 1, T.core, 0, -1, T.stages[2], (at) => highest(one, at)),
  ];
}

// ---------------------------------------------------------------------------------------------- the rails
/** a stretch of a rail along an edge `at`, from `from` to `to`, as it is walked; `into`: the side of the edge the bar stands on; `y`: the floor beside it; `under`: as in `railing`, for this stretch alone */
interface Strip { along: Axis; at: number; into: 1 | -1; from: number; to: number; y: number; under?: number }
/** Bars of 3.5 m and gaps of 1.5 m between them along a whole path, round its corners and up its steps; the first bar is `first` long. `under`: how far a bar reaches down past the floor beside which it hangs */
function railing(S: Site, path: readonly Strip[], first: number, under: number, posts: readonly Rect[]): void {
  const { rail: R, at: [cx, cz] } = GARDEN_PLAN.tower, { bar, gap } = SCENE_PARTS, long = path.reduce((n, p) => n + Math.abs(p.to - p.from), 0), bars: [number, number][] = [[0, first]];
  for (let s = first + gap; s < long; s += bar + gap) bars.push([s, s + bar]);
  let s = 0;
  for (const p of path) {
    const foot = r3(p.y - (p.under ?? under)), d = Math.sign(p.to - p.from), n = Math.abs(p.to - p.from), [w0, w1] = p.into > 0 ? [p.at, p.at + R.thick] : [p.at - R.thick, p.at];
    for (const [b0, b1] of bars) {
      const s0 = Math.max(b0, s), s1 = Math.min(b1, s + n);
      if (s1 - s0 < EPS) continue;
      const u = [p.from + d * (s0 - s), p.from + d * (s1 - s)].sort((a, b) => a - b), c = p.along === 'x' ? cx : cz, w = p.along === 'x' ? cz : cx;
      let parts: [number, number][] = [[c + u[0], c + u[1]]];
      for (const q of posts) {
        const [q0, q1, r0, r1] = p.along === 'x' ? [q.x0, q.x1, q.z0, q.z1] : [q.z0, q.z1, q.x0, q.x1];
        if (r0 > w + w1 - EPS || r1 < w + w0 + EPS) continue;
        parts = parts.flatMap(([a, b]): [number, number][] => (q0 > b - EPS || q1 < a + EPS ? [[a, b]] : [[a, q0], [q1, b]]));
      }
      // (what is shorter than it is thick is no bar)
      for (const [a, b] of parts) if (b - a > R.thick / 2)
        S.b.solid(p.along === 'x' ? box3(r3(a), foot, r3(w + w0), r3(b), r3(p.y + R.high), r3(w + w1)) : box3(r3(w + w0), foot, r3(a), r3(w + w1), r3(p.y + R.high), r3(b)), 'wood', TOWER_PARTS.rail, { slideTop: true });
    }
    s += n;
  }
}

// ---------------------------------------------------------------------------------------------- the build
export function gardenTower(S: Site): void {
  const { b } = S, T = GARDEN_PLAN.tower, K = TOWER_PARTS, { core: C, ring: R, thick, at: [cx, cz] } = T, [s1, s2, s3] = T.stages, rows = topRows(), flights = towerFlights(), W = K.postWide;
  b.clearAround(cx - R, cz - R, cx + R, cz + R, 1, 1);
  const at = (u0: number, v0: number, u1: number, v1: number): Rect => ({ x0: r3(cx + u0), z0: r3(cz + v0), x1: r3(cx + u1), z1: r3(cz + v1) });
  const base = (q: Rect) => r3(b.low(q.x0, q.z0, q.x1, q.z1) - K.sink);
  const put = (q: Rect, y0: number, y1: number, material: Solid['material'], tag: string, extra: Partial<Solid> = {}) => b.solid(box3(q.x0, r3(y0), q.z0, q.x1, r3(y1), q.z1), material, tag, extra);
  const column = (q: Rect, top: number, material: Solid['material'], tag: string) => put(q, base(q), top, material, tag);

  // THE CORE, one round solid to under the top
  const round = at(-C, -C, C, C);
  put(round, base(round), s3 - thick, 'stone', K.core, { shape: 'cylinder' });

  // THE TOP: square in the north, in rows in the south-west, and one piece with stage 3
  const east = topEast();
  put(at(-C, 0, C, C), s3 - thick, s3, 'wood', K.floor);
  for (const w of rows) put(at(-w.half, w.v0, C, w.v1), s3 - thick, s3, 'wood', K.floor);
  put(at(C, -R, R, east), s3 - thick, s3, 'wood', K.floor);
  put(at(-R, C, -C, R), s1 - thick, s1, 'wood', K.floor);
  put(at(-R, -R, -C, -C), s2 - thick, s2, 'wood', K.floor);

  // THE STAIR
  flights.forEach((F, i) => {
    const steps: Solid[] = [], side = (p: { a: number; b: number }, inner: number, outer: number) => sideRect(F.along, F.out, p.a, p.b, inner, outer);
    // (under the top's corner the second flight's way is open below, the strip inside the square is not: the way is one slab a tread, only the strip follows the wall)
    const strip = (p: { b: number }) => i === 1 && p.b > EPS;
    for (const t of F.treads) if (strip(t)) steps.push(put(side({ a: Math.max(0, t.a), b: t.b }, C, R), t.top - thick, t.top, 'stone', K.stair));
    for (const p of piecesOf(flights, i)) {
      if (i === 0) steps.push(column(side(p, p.inner, R), p.top, 'stone', K.stair));
      else if (!strip(p)) steps.push(put(side(p, p.inner, R), p.top - thick, p.top, 'stone', K.stair));
      else if (p.inner < C - EPS) steps.push(column(side(p, p.inner, C), p.top, 'stone', K.stair));
    }
    S.stairs.push({ name: F.name, foot: F.foot, top: F.top, steps });
  });

  // THE BEAMS UNDER WHAT IS OPEN BELOW, out of the round wall to just before the outer edge
  const B = K.beam, end = R - B.short, beam = (q: Rect, top: number) => put(q, top - B.thick, top, 'wood', K.bracket);
  for (const F of flights.slice(1)) {
    // (each begins `inTread` from its tread's lower end: from the tread two steps lower, at whose height it hangs, it then keeps a whole metre, and no gap is left that wedges him)
    const run = (2 * C) / F.treads.length, inTread = 1.01 - run;
    for (const m of [-B.every, 0, B.every]) {
      const t = F.treads[Math.floor((C + m - B.thick / 2 - inTread) / run)], lo = F.dir > 0 ? t.a + inTread : t.b - inTread - B.thick, top = t.top - thick;
      if (top - B.thick - GARDEN_PLAN.floor >= B.air) beam(sideRect(F.along, F.out, lo, lo + B.thick, rootAt(F.along, F.out, lo, lo + B.thick), end), top);
    }
  }
  // (a stage lies in a corner, where nothing straight out of a round wall comes. So one beam leaves the wall beside the corner, and those under the stage go out from it.
  //  Stage 2: a beam west along its inner edge, under the third flight; along the second flight it would cross that one's treads)
  const H = B.thick / 2, cross = [C + K.slot + H, R - (R - C) / 4], inner = C - B.short, one = s1 - thick, two = s2 - thick, three = s3 - thick;
  // (stage 1: straight out of the first flight's stone, which ends beside it)
  for (const v of cross) beam(at(-end, v - H, -C, v + H), one);
  beam(at(-(cross[0] - H), -(inner + B.thick), -Math.sqrt((C - K.bite) ** 2 - inner ** 2), -inner), two);
  beam(at(-(cross[1] - H), -(inner + B.thick), -(cross[0] + H), -inner), two);
  for (const u of cross) beam(at(-(u + H), -end, -(u - H), -inner), two);
  // (stage 3: two beams east under its way, and from the southern one two on under the stage)
  const way = (east - C) / 2;
  for (const v1 of [east, way + H]) beam(at(rootAt('z', 1, v1 - B.thick, v1), v1 - B.thick, end, v1), three);
  for (const u of cross) beam(at(u - H, -end, u + H, way - H), three);

  // THE CLIMBING STONES: wooden planks in the west, stones on the core; whatever doesn't touch the wall is the end of a beam
  const climbs = towerClimbs((q) => b.low(q.x0, q.z0, q.x1, q.z1));
  climbs.forEach(({ stones }, i) => stones.forEach(({ box: q, top, beam: arm }) => {
    put(q, top - SCENE_PARTS.edge.thick, top, i === 0 ? 'wood' : 'stone', SCENE_PARTS.edge.tag);
    if (arm) put(arm, top - SCENE_PARTS.edge.thick, top, 'wood', K.bracket);
  }));

  // THE ROOFS: solid, no part of them sheds him. The two over the stages hang on the core on their inner side (drawn): a post there would stand in the way from flight to flight
  const G = T.roof, posts: Rect[] = [];
  const post = (q: Rect, y1: number, y0: number) => { posts.push(q); put(q, y0, y1, 'wood', K.post); };
  for (const { on, rect: q } of T.roofs) {
    const floor = T.stages[on], eaves = floor + G.eaves, I = K.inset;
    put(q, floor + G.under, eaves, 'roof', K.roof);
    put({ x0: q.x0 + I, z0: q.z0 + I, x1: q.x1 - I, z1: q.z1 - I }, eaves, eaves + G.rise, 'roof', K.roof);
    if (on === 2) {
      for (const x of [q.x0, r3(q.x1 - W)]) for (const z of [q.z0, r3(q.z1 - W)]) post({ x0: x, z0: z, x1: r3(x + W), z1: r3(z + W) }, floor + G.under, floor);
      continue;
    }
    // (outside the edge, from the stage floor's underside to the eaves: at the outer corner, and where each outer side ends)
    const north = on === 0, [z0, z1] = north ? [q.z0, q.z1] : [q.z1 - W, q.z0 + W];
    post({ x0: r3(q.x0 - W), z0: r3(z1 - W), x1: q.x0, z1: r3(z1) }, eaves, floor - thick);
    post({ x0: r3(q.x0 - W), z0: r3(z0), x1: q.x0, z1: r3(z0 + W) }, eaves, floor - thick);
    post({ x0: r3(q.x1 - W), z0: north ? q.z1 : r3(q.z0 - W), x1: q.x1, z1: north ? r3(q.z1 + W) : q.z0 }, eaves, floor - thick);
  }

  // THE RAILS. Round the stair and the stages outside the edge, on the top inside it: under its edge others walk the stair
  const up = (F: TowerFlight, at0: number, into: 1 | -1): Strip[] => F.treads.map((t) => ({ along: F.along, at: at0, into, from: F.dir > 0 ? t.a : t.b, to: F.dir > 0 ? t.b : t.a, y: t.top }));
  const back = (path: Strip[]): Strip[] => path.map((p) => ({ ...p, from: p.to, to: p.from })).reverse();
  const { bar, gap } = SCENE_PARTS, t = T.rail.thick, half = C - gap / 2;
  railing(S, [{ along: 'x', at: R, into: 1, from: -R, to: -C, y: s1 }, ...back(up(flights[0], R, 1))], 0, thick, posts); // (it begins with a gap; in the next one he catches the flight's edge from the ground)
  railing(S, [{ along: 'z', at: -R, into: -1, from: R, to: C, y: s1 }, ...up(flights[1], -R, -1), { along: 'z', at: -R, into: -1, from: -C, to: -R, y: s2 }], bar, thick, posts);
  railing(S, [{ along: 'x', at: -R, into: -1, from: -R, to: -C, y: s2 }, ...up(flights[2], -R, -1), { along: 'x', at: -R, into: -1, from: C, to: R, y: s3 }], bar, thick, posts);
  railing(S, [{ along: 'z', at: R, into: 1, from: -R, to: east, y: s3 }], bar, thick, posts);
  railing(S, [{ along: 'x', at: east, into: 1, from: R, to: C, y: s3 }], bar, thick, posts);
  railing(S, [{ along: 'x', at: C, into: -1, from: -C, to: C, y: s3 }], half, 0, posts);
  railing(S, [{ along: 'z', at: C, into: -1, from: C - t, to: east, y: s3 }], Math.max(0, C - t - (T.trunk.at[1] - cz + gap / 2)), 0, posts); // (its gap lies before the trunk)
  // (west and south-west, along the round edge, and on along the third flight until that is three steps under the top)
  const open = flights[2].treads.filter((q) => s3 - q.top > 3 * SCENE_PARTS.riser + EPS), until = open.length ? open[open.length - 1].b : -C, rim: Strip[] = [{ along: 'z', at: -C, into: 1, from: C - t, to: 0, y: s3 }];
  let edge = -C;
  rows.forEach((w, j) => {
    // (beside the floor's corners the rail goes down to the core's rim; not in the first row, where with the floor's edge north of it it would leave a gap of 0.75 m)
    const under = j > 0 && j < rows.length - 1 ? thick : 0;
    // (the row before it ends here: across to where this one begins)
    if (-w.rail - (edge + t) > EPS) rim.push({ along: 'x', at: w.v1, into: 1, from: edge + t, to: -w.rail, y: s3, under });
    rim.push({ along: 'z', at: -w.rail, into: 1, from: w.v1, to: w.v0, y: s3, under });
    edge = -w.rail;
  });
  if (until > edge + t) rim.push({ along: 'x', at: -C, into: 1, from: edge + t, to: until, y: s3 });
  railing(S, rim, half - t, 0, posts);

  // THE GREAT TREE's TRUNK
  const { at: [tx, tz], r, top } = T.trunk, q: Rect = { x0: r3(tx - r), z0: r3(tz - r), x1: r3(tx + r), z1: r3(tz + r) };
  put(q, base(q), top, 'wood', K.tree, { shape: 'cylinder' });
}
