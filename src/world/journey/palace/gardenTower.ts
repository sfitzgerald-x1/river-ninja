// SUMMER's TOWER, its bare form in stone and wood: a round core, a stair round three of its sides, three stages, an open top, three roofs and the great tree's trunk.
// The artists draw over it by the tags. Every place and height comes from `GARDEN_PLAN.tower` and is read when the garden is built, never while the modules load:
// change a stage's height there, and the number of steps, the posts and the climbing stones follow.
//
// In here u and v are metres from the tower's middle, u to the east, v to the north (toward the temple).
//
// NOWHERE MORE THAN TWO FLOORS (the ground is one): the enemies' planner knows no third. That decides three shapes:
//  - the top is square in the north and in the south-east, but round in the south-west, where flights 2 and 3 are open below;
//  - in the north-west corner, where the top's corner is over it, the strip of flight 2 inside the core's square is solid to the ground. The 3 m way under the flight stays open;
//  - the stones on the core stand over flight 1, which is solid, and those in the west stand outside the stair.
import { box3 } from '../../../core/math';
import type { Solid } from '../../../core/contract';
import { GARDEN_PLAN, type Rect } from './gardenPlan';
import { SCENE_PARTS } from './gardenScenes';
import { r3, type Site } from './templeCourt';

export const TOWER_PARTS = {
  core: 'summer-tower', floor: 'summer-tower-floor', stair: 'summer-tower-stair', rail: 'summer-tower-rail', post: 'summer-tower-post', roof: 'summer-tower-roof', tree: 'summer-tower-tree',
  /** a post's thickness. Posts and rails of the stair and the stages stand just OUTSIDE the edge: the stair is 3 m wide and has nothing to give away */
  postWide: 0.25,
  /** a slot this narrow holds nobody: between two stones, and between the trunk and the floor beside it */
  slot: 0.4,
  /** the roof's upper course begins this far inside the edge */
  inset: 1,
  /** a foundation goes this far under the lowest ground */
  sink: 0.6,
} as const;

type Axis = 'x' | 'z';
const EPS = 1e-6;

// ---------------------------------------------------------------------------------------------- the measures
/** one row of the round wall: from v0 to v1, `half` wide to either side */
export interface CoreRow { v0: number; v1: number; half: number }
/** THE ROUND WALL, a box for every metre along z, as `ruinWall` has it */
export function towerWall(): CoreRow[] {
  const R = GARDEN_PLAN.tower.core, out: CoreRow[] = [];
  for (let m = -(R - 0.5); m <= R - 0.5 + EPS; m++) out.push({ v0: r3(m - 0.5), v1: r3(m + 0.5), half: r3(Math.sqrt(R * R - m * m)) });
  return out;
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
  const { core: C } = GARDEN_PLAN.tower, F = flights[i], rows = towerWall(), before = i ? flights[i - 1].treads.flatMap((t) => [Math.abs(t.a), Math.abs(t.b)]) : [];
  const wall = (m: number) => (F.along === 'x' ? Math.max(0, ...rows.filter((r) => r.half > m).map((r) => r.v1)) : rows.find((r) => m > r.v0 && m < r.v1)?.half ?? 0);
  const lines = [0, ...before, ...rows.flatMap((r) => (F.along === 'x' ? [r.half] : [Math.abs(r.v0), Math.abs(r.v1)]))].flatMap((v) => [v, -v]);
  const out: Piece[] = [];
  for (const t of F.treads) {
    const cuts = [t.a, ...lines.filter((v) => v > t.a + EPS && v < t.b - EPS), t.b].sort((p, q) => p - q);
    for (let k = 0; k + 1 < cuts.length; k++) {
      const a = cuts[k], b = cuts[k + 1];
      if (b - a < EPS) continue;
      const m = (a + b) / 2, first = m * F.dir < 0, far = Math.max(Math.abs(a), Math.abs(b));
      const diagonal = first && i > 0 ? Math.min(C, ...before.filter((v) => v >= far - EPS)) : t.a < 0 && t.b > 0 ? 0 : Math.min(Math.abs(t.a), Math.abs(t.b));
      // (beside the third flight's upper half lies the top itself)
      const inner = i === 2 && !first ? C : Math.min(C, Math.max(wall(Math.abs(m)), diagonal)), last = out[out.length - 1];
      if (last && last.top === t.top && last.inner === inner && Math.abs(last.b - a) < EPS) last.b = b;
      else out.push({ a, b, inner, top: t.top });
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

export interface TowerClimb { name: string; from: number; stones: { box: Rect; top: number }[]; to: number }
/** THE CLIMBING PLACES, stones side by side, each a step beside the one before it, the last under a gap in the rail:
 *  in the north from the ground to stage 1; in the west from the ground onto the second flight, a few steps under stage 2 (before the stage itself runs the stream); in the north from the first
 *  flight, beside stage 1, up the core to the top. */
export function towerClimbs(low: (r: Rect) => number): TowerClimb[] {
  const T = GARDEN_PLAN.tower, E = SCENE_PARTS.edge, [one, two] = towerFlights(), foot = GARDEN_PLAN.floor, wide = E.wide / 2, shift = E.wide + TOWER_PARTS.slot;
  const highest = (F: TowerFlight, at: number) => Math.max(...F.treads.filter((t) => t.a < at + wide - EPS && t.b > at - wide + EPS).map((t) => t.top));
  const place = (name: string, along: Axis, out: 1 | -1, face: number, last: number, toward: 1 | -1, to: number, start: (first: number) => number): TowerClimb => {
    // (as few stones as reach it: how high he starts can hang on where the first one stands)
    for (let n = 1; ; n++) {
      const first = last + toward * shift * (n - 1), from = start(first), low1 = from + E.up;
      if ((to - low1) / n > E.up + EPS && n < 9) continue;
      const stones = Array.from({ length: n }, (_, i) => ({ top: r3(low1 + ((to - low1) * i) / n), box: sideRect(along, out, first - toward * shift * i - wide, first - toward * shift * i + wide, face, face + E.deep) }));
      return { name, from: r3(from), stones, to };
    }
  };
  // (from the ground he stands on before the stone, should a bank slope away there)
  const ground = (along: Axis, out: 1 | -1) => (at: number) => Math.min(foot, low(sideRect(along, out, at - wide, at + wide, T.ring + E.deep, T.ring + E.deep + 0.8)));
  const west = westGap();
  return [
    place('from the ground to stage 1', 'x', 1, T.ring, -T.ring + SCENE_PARTS.gap / 2, 1, T.stages[0], ground('x', 1)),
    place('from the ground to the second flight', 'z', -1, T.ring, west, 1, highest(two, west), ground('z', -1)),
    place('from the first flight to the top', 'x', 1, T.core, 0, -1, T.stages[2], (at) => highest(one, at)),
  ];
}

// ---------------------------------------------------------------------------------------------- the rails
/** a stretch of a rail along an edge `at`, from `from` to `to`, as it is walked; `into`: the side of the edge the bar stands on; `y`: the floor beside it */
interface Strip { along: Axis; at: number; into: 1 | -1; from: number; to: number; y: number }
/** Bars of 3.5 m and gaps of 1.5 m between them along a whole path, round its corners and up its steps; the first bar is `first` long. `under`: how far a bar reaches down past the floor beside which it hangs */
function railing(S: Site, path: readonly Strip[], first: number, under: number, posts: readonly Rect[]): void {
  const { rail: R, at: [cx, cz] } = GARDEN_PLAN.tower, { bar, gap } = SCENE_PARTS, long = path.reduce((n, p) => n + Math.abs(p.to - p.from), 0), bars: [number, number][] = [[0, first]];
  for (let s = first + gap; s < long; s += bar + gap) bars.push([s, s + bar]);
  let s = 0;
  for (const p of path) {
    const d = Math.sign(p.to - p.from), n = Math.abs(p.to - p.from), [w0, w1] = p.into > 0 ? [p.at, p.at + R.thick] : [p.at - R.thick, p.at];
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
        S.b.solid(p.along === 'x' ? box3(r3(a), r3(p.y - under), r3(w + w0), r3(b), r3(p.y + R.high), r3(w + w1)) : box3(r3(w + w0), r3(p.y - under), r3(a), r3(w + w1), r3(p.y + R.high), r3(b)), 'wood', TOWER_PARTS.rail, { slideTop: true });
    }
    s += n;
  }
}

// ---------------------------------------------------------------------------------------------- the build
export function gardenTower(S: Site): void {
  const { b } = S, T = GARDEN_PLAN.tower, K = TOWER_PARTS, { core: C, ring: R, thick, at: [cx, cz] } = T, [s1, s2, s3] = T.stages, rows = towerWall(), flights = towerFlights(), W = K.postWide;
  b.clearAround(cx - R, cz - R, cx + R, cz + R, 1, 1);
  const at = (u0: number, v0: number, u1: number, v1: number): Rect => ({ x0: r3(cx + u0), z0: r3(cz + v0), x1: r3(cx + u1), z1: r3(cz + v1) });
  const base = (q: Rect) => r3(b.low(q.x0, q.z0, q.x1, q.z1) - K.sink);
  const put = (q: Rect, y0: number, y1: number, material: Solid['material'], tag: string, extra: Partial<Solid> = {}) => b.solid(box3(q.x0, r3(y0), q.z0, q.x1, r3(y1), q.z1), material, tag, extra);
  const column = (q: Rect, top: number, material: Solid['material'], tag: string) => put(q, base(q), top, material, tag);

  for (const w of rows) column(at(-w.half, w.v0, w.half, w.v1), s3 - thick, 'stone', K.core);

  // THE TOP: square from the middle row north, round in the south-west, and one piece with stage 3
  const square = rows.filter((w) => w.v1 > EPS), south = rows.filter((w) => w.v1 <= EPS), from = square[0].v0, east = topEast();
  put(at(-C, from, C, C), s3 - thick, s3, 'wood', K.floor);
  for (const w of south) put(at(-w.half, w.v0, C, w.v1), s3 - thick, s3, 'wood', K.floor);
  put(at(C, -R, R, east), s3 - thick, s3, 'wood', K.floor);
  column(at(-R, C, -C, R), s1, 'stone', K.floor);
  put(at(-R, -R, -C, -C), s2 - thick, s2, 'wood', K.floor);

  // THE STAIR
  flights.forEach((F, i) => {
    const steps: Solid[] = [], side = (p: Piece, inner: number, outer: number) => sideRect(F.along, F.out, p.a, p.b, inner, outer);
    for (const p of piecesOf(flights, i)) {
      if (i === 0) steps.push(column(side(p, p.inner, R), p.top, 'stone', K.stair));
      else if (i === 1 && p.b > from + EPS && p.inner < C - EPS) {
        // (under the top's corner: the way itself is open below, the strip inside the square is not)
        steps.push(put(side(p, C, R), p.top - thick, p.top, 'stone', K.stair), column(side(p, p.inner, C), p.top, 'stone', K.stair));
      } else steps.push(put(side(p, p.inner, R), p.top - thick, p.top, 'stone', K.stair));
    }
    S.stairs.push({ name: F.name, foot: F.foot, top: F.top, steps });
  });

  // THE CLIMBING STONES
  const climbs = towerClimbs((q) => b.low(q.x0, q.z0, q.x1, q.z1));
  for (const { stones } of climbs) for (const { box: q, top } of stones) put(q, top - SCENE_PARTS.edge.thick, top, 'stone', SCENE_PARTS.edge.tag);

  // THE ROOFS: solid, no part of them sheds him. The two over the stages hang on the core on their inner side (drawn): a post there would stand in the way from flight to flight
  const G = T.roof, posts: Rect[] = [];
  const post = (q: Rect, y1: number, y0 = base(q)) => { posts.push(q); put(q, y0, y1, 'wood', K.post); };
  for (const { on, rect: q } of T.roofs) {
    const floor = T.stages[on], eaves = floor + G.eaves, I = K.inset;
    put(q, floor + G.under, eaves, 'roof', K.roof);
    put({ x0: q.x0 + I, z0: q.z0 + I, x1: q.x1 - I, z1: q.z1 - I }, eaves, eaves + G.rise, 'roof', K.roof);
    if (on === 2) {
      for (const x of [q.x0, r3(q.x1 - W)]) for (const z of [q.z0, r3(q.z1 - W)]) post({ x0: x, z0: z, x1: r3(x + W), z1: r3(z + W) }, floor + G.under, floor);
      continue;
    }
    // (outside the edge, from the ground to the eaves: at the outer corner, and where each outer side ends)
    const north = on === 0, [z0, z1] = north ? [q.z0, q.z1] : [q.z1 - W, q.z0 + W];
    post({ x0: r3(q.x0 - W), z0: r3(z1 - W), x1: q.x0, z1: r3(z1) }, eaves);
    post({ x0: r3(q.x0 - W), z0: r3(z0), x1: q.x0, z1: r3(z0 + W) }, eaves);
    post({ x0: r3(q.x1 - W), z0: north ? q.z1 : r3(q.z0 - W), x1: q.x1, z1: north ? r3(q.z1 + W) : q.z0 }, eaves);
  }

  // THE POSTS UNDER THE OUTER EDGE, up to the rail that hangs on it
  const tall = [...posts], beside = r3(climbs[1].stones[0].box.z1 - cz), lowest = (F: TowerFlight, a: number, z: number) => Math.min(...F.treads.filter((t) => t.a < z - EPS && t.b > a + EPS).map((t) => t.top)) - thick;
  post(at(-R - W, beside, -R, beside + W), lowest(flights[1], beside, beside + W)); // (against the lower climbing stone: no slot between them)
  // (and one under every other stone out there, for the flight is open behind it: no stone hangs in the air)
  for (const { box: q, top } of climbs[1].stones.slice(1)) { const m = (q.z0 + q.z1) / 2; post({ x0: r3(q.x1 - W), z0: r3(m - W / 2), x1: q.x1, z1: r3(m + W / 2) }, r3(top - SCENE_PARTS.edge.thick)); }
  post(at(-W / 2, -R - W, W / 2, -R), lowest(flights[2], -W / 2, W / 2));
  post(at(C, -R - W, C + W, -R), s3 - thick);
  post(at(R, -R, R + W, -R + W), s3 - thick);
  post(at(R, east - W, R + W, east), s3 - thick);

  // THE RAILS. Round the stair and the stages outside the edge, on the top inside it: under its edge others walk the stair
  const up = (F: TowerFlight, at0: number, into: 1 | -1): Strip[] => F.treads.map((t) => ({ along: F.along, at: at0, into, from: F.dir > 0 ? t.a : t.b, to: F.dir > 0 ? t.b : t.a, y: t.top }));
  const back = (path: Strip[]): Strip[] => path.map((p) => ({ ...p, from: p.to, to: p.from })).reverse();
  const { bar, gap } = SCENE_PARTS, t = T.rail.thick, half = C - gap / 2;
  railing(S, [{ along: 'x', at: R, into: 1, from: -R, to: -C, y: s1 }, ...back(up(flights[0], R, 1))], 0, thick, tall); // (it begins with the gap over the climbing stone)
  railing(S, [{ along: 'z', at: -R, into: -1, from: R, to: C, y: s1 }, ...up(flights[1], -R, -1), { along: 'z', at: -R, into: -1, from: -C, to: -R, y: s2 }], bar, thick, tall);
  railing(S, [{ along: 'x', at: -R, into: -1, from: -R, to: -C, y: s2 }, ...up(flights[2], -R, -1), { along: 'x', at: -R, into: -1, from: C, to: R, y: s3 }], bar, thick, tall);
  railing(S, [{ along: 'z', at: R, into: 1, from: -R, to: east, y: s3 }], bar, thick, tall);
  railing(S, [{ along: 'x', at: east, into: 1, from: R, to: C, y: s3 }], bar, thick, tall);
  railing(S, [{ along: 'x', at: C, into: -1, from: -C, to: C, y: s3 }], half, 0, tall);
  railing(S, [{ along: 'z', at: C, into: -1, from: C - t, to: east, y: s3 }], half - t, 0, tall); // (its gap lies before the trunk)
  // (west and south-west, along the round edge, and on along the third flight until that is three steps under the top)
  const open = flights[2].treads.filter((q) => s3 - q.top > 3 * SCENE_PARTS.riser + EPS), until = open.length ? open[open.length - 1].b : -C, rim: Strip[] = [{ along: 'z', at: -C, into: 1, from: C - t, to: from, y: s3 }];
  let edge = -C;
  for (const w of [...south].reverse()) {
    // (the row before it ends here: across to where this one begins)
    if (-w.half - (edge + t) > EPS) rim.push({ along: 'x', at: w.v1, into: 1, from: edge + t, to: -w.half, y: s3 });
    rim.push({ along: 'z', at: -w.half, into: 1, from: w.v1, to: w.v0, y: s3 });
    edge = -w.half;
  }
  if (until > edge + t) rim.push({ along: 'x', at: -C, into: 1, from: edge + t, to: until, y: s3 });
  railing(S, rim, half - t, 0, tall);

  // THE GREAT TREE's TRUNK
  const { at: [tx, tz], r, top } = T.trunk, q: Rect = { x0: r3(tx - r), z0: r3(tz - r), x1: r3(tx + r), z1: r3(tz + r) };
  put(q, base(q), top, 'wood', K.tree, { shape: 'cylinder' });
}
