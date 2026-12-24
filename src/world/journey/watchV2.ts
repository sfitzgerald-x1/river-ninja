// THE WATCH, second version (watchV2On.ts, off by default), step 1: a bare tower of stone and wood on the flat meadow east of the river, below
// the falls' cliff. A round shaft, a stair round its outside with six lookout bays, an open gallery on top and a solid roof he can stand on.
// Solids only.
//
// THE BARE STONE IS NOT CLIMBED: the shaft's drums and the closed flank of the first flight are sheer. Outside he goes up by EDGES: on each of the
// four sides stone bands lead from the meadow to the foothold under the next lookout, over its cover, across its floor and on up the shaft, then
// over the gallery's rim and the roof's eaves (`watchV2Climbs`). No two holds are more than BAND_STEP apart.
//
// ROUND FLOORS HAVE SQUARE FOOTINGS. The motor counts a cylinder's top as floor only inside the square of the same area (half-side 0.886 r:
// `standable`, mechanics/player/motor.ts). On a wide one that leaves out the rim to the north, east, south and west, and a mantle onto it is
// called off. So each wide round floor has a few boxes hidden inside it, 5 cm under its top: nobody sees or touches them, the motor counts them.
//
// THE STAIR IS OF ROUND STEPS (solids are upright boxes and cylinders only): discs as wide as the stair, each a little higher and further on.
//
// THE FIFTH FLIGHT HAS FALLEN (`broken`, between the lookouts 4 and 5): not one whole step is left between the two landings, over 10 m along the
// stair's line. Missing steps alone do not stop him (a sprinting double jump carries further than that, and up to the next floor), so the shell
// of the round turret the flight wound through still stands in the middle of the gap: sheer, and round, so no wall run, no kick and no climb takes
// hold of it. The way on is outside, by edges (`watchV2BrokenClimb`): two footholds beside lookout 4, the turret's open top, the ledge under the
// gallery's rim, and down to lookout 5.
//
// EACH LOOKOUT HAS A ROOF on two slim posts, 3.5 m over its floor: open to shoot from between the cover and the roof. The stair has posts along its
// outer edge and corbels under it. (No handrail between the posts: an upright box along a curve would stand in the stair, and the ids are short.)
//
// THE WATER: a sluice of rock and timber before the falls, a flume from it to the top of the wheel (`WATCH_V2_WHEEL`, which the renderer turns: only
// its axle and its frame are solid). None of it is climbed; the sluice's tops shed him.
//
// Built last of all, on the finished level, with ids of its own from -4000 down: no other solid gets another number or box. What grew on its
// ground goes; those ids stay unused.
import type { Level, Solid } from '../../core/contract';
import { box3, type Box3, type Vec3 } from '../../core/math';
import type { PostStretchJob } from '../ascent/journey';
import { clearRemovesDecor } from './apply';
import { WATCH_V2_ON } from './watchV2On';

export const WATCH_V2_TAGS = {
  shaft: 'watch-shaft',
  stair: 'watch-stair',
  landing: 'watch-landing',
  bay: 'watch-bay',
  cover: 'watch-bay-cover',
  bracket: 'watch-bracket',
  beam: 'watch-beam',
  gallery: 'watch-gallery',
  parapet: 'watch-parapet',
  well: 'watch-well',
  post: 'watch-post',
  roof: 'watch-roof',
  footing: 'watch-footing',
  band: 'watch-band',
  ledge: 'watch-ledge',
  bayRoof: 'watch-bay-roof',
  rail: 'watch-rail',
  axle: 'watch-axle',
  frame: 'watch-wheel-frame',
  flume: 'watch-flume',
  sluice: 'watch-sluice',
  turret: 'watch-turret',
  broken: 'watch-broken',
} as const;

/** m: the most one hold of an outside climb stands above the last. A plain jump grabs an edge up to 4.35 m (MOTOR_REACH.jump.ledgeGrab) */
export const BAND_STEP = 3.0;

/** The water wheel, for the renderer: it turns in the plane x = center.x, `paddleWidth` along the axle. No solid of its own */
export const WATCH_V2_WHEEL = { center: { x: 88.5, y: 55.2, z: 514.0 }, r: 5.8, paddleWidth: 1.8 } as const;

/** m, world heights */
export const WATCH_V2 = {
  x: 108,
  z: 514,
  leg: 3,
  group: 3500,
  /** its ids: from the first down to the last */
  firstId: -4000,
  lastId: -4499,
  ground: 50.6,
  /** the feet of the shaft and of the closed first flight: under the lowest ground there */
  foot: 49.9,
  /** the shaft's drums from the ground up: radius and top. Each ledge is 0.5 m, room for his feet: he climbs a drum, stands, climbs the next.
   *  (2 cm under a landing's top, so that no two tops share a plane; the last one ends at the gallery's underside) */
  drums: [
    { r: 9, top: 54.98 },
    { r: 8.5, top: 63.98 },
    { r: 8, top: 72.98 },
    { r: 7.5, top: 77.15 },
  ],
  /** `disc`: a step's radius; `off`: the stair's middle line, from the drum's face outward; `first`: degrees the first flight winds */
  stair: { disc: 1.55, off: 1.5, rise: 0.25, thick: 0.45, first: 62 },
  /** the six landings, one every quarter turn: west, south, east, north, west, south (the falls' cliff stands to y 65 in the north, so the
   *  north has the fourth one, above it). `r1`: the landing's outer edge; the last lies clear outside the gallery's rim */
  landings: [
    { y: 55, r1: 12 },
    { y: 59.5, r1: 11.5 },
    { y: 64, r1: 11.5 },
    { y: 68.5, r1: 11 },
    { y: 73, r1: 11 },
    { y: 77, r1: 13.5 },
  ],
  /** `half`: half a landing's length along the stair; the last landing's inner edge, and the stair's middle line there */
  landing: { half: 2, thick: 0.35, lastIn: 9.6, lastMid: 12 },
  /** a lookout: `deep` m out from its landing, low cover on its three open sides */
  bay: { deep: 2.2, cover: 0.9, wall: 0.3 },
  /** a lookout's roof: its underside `head` m over the floor, `over` m out past the lip and the sides; its posts, `post` square, stand on the cover.
   *  `strut`: the block under each bracket, `inset` m in from the landing's edge */
  bayRoof: { head: 3.5, thick: 0.25, over: 0.15, post: 0.2, strut: { inset: 0.6, long: 0.6, deep: 0.5 } },
  /** the stair's outer posts (`n` a flight, their middles `at` m out from the steps' middles) and the corbels under it (`n` a flight) */
  rail: { n: 5, at: 1.42, side: 0.16, height: 0.95, under: 0.3 },
  corbel: { n: 3, at: 0.3, side: 0.7, deep: 0.4 },
  /** the fallen flight (`flight`: its number from 0). `u` out from the axis and `v` along the stair's way are lookout 4's.
   *  `stub`: how far the two broken treads stand out from the landings' ends.
   *  `turret`: its middle and radius (it reaches into the shaft: no way through behind it). Its top is over the highest plain edge he can take from
   *  lookout 4's floor (75.2) or from its cover (76.1), and under the beams of the gallery (76.75).
   *  `holds`: the two footholds; the second one is let into the turret */
  broken: {
    flight: 4,
    stub: 0.3,
    turret: { u: 7.07, v: 8.43, r: 3.6, foot: 67.6, top: 76.4 },
    holds: [
      { u0: 6.75, u1: 10.4, v0: 2.3, v1: 4.2, top: 71.1 },
      { u0: 8.4, u1: 10.9, v0: 4.2, v1: 6.2, top: 73.75 },
    ],
  },
  gallery: { r: 10, y: 77.6, thick: 0.45 },
  /** posts of the rim, `side` square, their middles on `r`; none within `gap` m of the middle of the way in from the stair.
   *  `flat`: up to here from a side's middle the rim is as good as straight, one long piece */
  parapet: { r: 9.7, side: 0.4, height: 0.55, gap: 1.9, flat: 1.39 },
  well: { r: 1.5, height: 0.8 },
  posts: { n: 8, at: 6.5, r: 0.3 },
  /** swept: wide low courses at the eaves, narrow ones at the top. `first`: the eave's own height, an edge to catch; each further course is a step he
   *  walks up (0.39 m: at 0.4 rounding would decide). `r`: the lowest of the `radii` */
  roof: { r: 8.2, eaves: 81.2, first: 0.51, peak: 86, radii: [8.2, 7.2, 6.25, 5.4, 4.6, 3.9, 3.25, 2.65, 2.1, 1.65, 1.3, 1] },
  /** the shaft's bands, by turns left and right of a side's middle: `deep` m out from the drum, `wide` along it, their middles `mid` m aside */
  band: { deep: 1.2, wide: 1.5, mid: 1.1, thick: 0.3 },
  /** the foothold under a lookout: a ledge from the shaft out past the lip by `out` m, `half` its width, its top `under` m less than BAND_STEP
   *  below the lookout's floor; at its end `treads` steps, `tread` m each, up to a place BAND_STEP below the top of the cover */
  ledge: { half: 0.6, out: 1.8, under: 0.1, treads: 3, tread: 0.4 },
  /** the ledge under the gallery, out past its rim: on the side where the stair comes up to a landing, beside the beam in the middle */
  rim: { y: 75.3, v0: -2.35, v1: -0.95, out: 11.6 },
  /** the block on the gallery's rim that he takes the eaves from (none in the south, where the way in is) */
  block: { u0: 9.3, u1: 10.15, half: 0.65, top: 78.9 },
  /** the wheel's axle and its two trestles, all on the river's side of it: the west climb's foothold lies on the other (he jumps from x 92.45, so the
   *  axle ends before it). `bents`: the trestles' middles; `foot`: under the lowest ground there and under the flume's legs */
  wheel: { axle: { x0: 85.8, x1: 91.2, half: 0.25 }, bents: [86.3, 90.7], post: 0.4, spread: 0.6, foot: 48.0 },
  /** the flume's water line from the sluice down to the wheel's top; the trough reaches `under` m below it and `rim` m above. `legs`: its trestles */
  flume: { from: { x: 86, y: 62.5, z: 530 }, to: { x: 88.5, y: 61.2, z: 514 }, parts: 8, wide: 1.2, under: 0.12, rim: 0.3, legs: [521, 526.5], leg: 0.24 },
  /** the sluice, x 78 … 88, z 530 … 536, from under the river's bed up: over the reach of a jump from the flume. Every top sheds him, so each is at most
   *  1.5 m across (`SLIDE_TOP_MAX_WIDTH`, world/slideTop.ts) and has a lower one or open air beside it.
   *  `rock`: x0, x1, top of each upright; `arch`: z0, z1 of the pieces over the mouth; `gate`: closed boards; `bars`: the timbers across them */
  sluice: {
    z0: 530, z1: 536, foot: 47,
    rock: [[78, 79.5, 67.4], [79.5, 81, 68.2], [81, 82.4, 69], [87, 88, 70]],
    mouth: { x0: 82.4, x1: 87 },
    arch: { y0: 66, y1: 69, z: [[530.5, 532], [532, 533.5]] },
    gate: { z0: 531, z1: 531.8, boards: 3 },
    bars: { z0: 530.7, high: 0.5, y: [59, 64.6] },
  },
} as const;

export interface WatchPiece { box: Box3; material: Solid['material']; tag: string; climbable: boolean; shape?: 'cylinder'; slideTop?: true }
type XZ = { x: number; z: number };
/** One hold of an outside climb: its `top`, `from` where he goes for it and `on` where he then stands. `walk`: no jump, he walks there.
 *  `pieces`: what is built for it (none: a cover, a parapet, a floor or an eave that is there anyway) */
export interface WatchHold { top: number; from: XZ; on: XZ; walk?: true; pieces: WatchPiece[] }

const W = WATCH_V2;
const T = WATCH_V2_TAGS;
const r3 = (v: number): number => Math.round(v * 1000) / 1000;
const RAD = Math.PI / 180;
/** `a`: radians from the north, by the west (the way the stair climbs); `r`: m from the tower's axis */
const at = (a: number, r: number): XZ => ({ x: W.x - Math.sin(a) * r, z: W.z + Math.cos(a) * r });
const round = (x: number, z: number, r: number, y0: number, y1: number): Box3 => box3(r3(x - r), r3(y0), r3(z - r), r3(x + r), r3(y1), r3(z + r));
/** a place on side `k` (a landing's number: 1 west, 2 south, 3 east, 4 north ...): `u` out from the axis, `v` along the stair's way */
const spot = (k: number, u: number, v: number): XZ => {
  const [ox, oz] = [[0, 1], [-1, 0], [0, -1], [1, 0]][k % 4];
  // (the stair's way there: a quarter turn on from the outward direction)
  return { x: W.x + ox * u - oz * v, z: W.z + oz * u + ox * v };
};
const sideBox = (k: number, u0: number, u1: number, v0: number, v1: number, y0: number, y1: number): Box3 => {
  const a = spot(k, u0, v0), b = spot(k, u1, v1);
  return box3(r3(Math.min(a.x, b.x)), r3(y0), r3(Math.min(a.z, b.z)), r3(Math.max(a.x, b.x)), r3(y1), r3(Math.max(a.z, b.z)));
};
const drumAt = (y: number): number => (W.drums.find((d) => y < d.top - 0.1) ?? W.drums[W.drums.length - 1]).r;

/** The stair's flights, the fallen one (`WATCH_V2.broken.flight`) as it once stood: flight `k` ends on landing `k + 1`.
 *  `steps`: the discs' middles, `y` their tops. `line`: the middle line, for a walker */
export function watchV2Flights(): { steps: Vec3[]; line: Vec3[] }[] {
  const { stair: S, landing: L } = W;
  return W.landings.map((to, k) => {
    const y0 = k ? W.landings[k - 1].y : W.ground;
    const last = k === W.landings.length - 1;
    const near = drumAt(y0) + S.off, far = last ? L.lastMid : near;
    const a1 = (k + 1) * (Math.PI / 2) - Math.asin(L.half / far);
    const a0 = k ? k * (Math.PI / 2) + Math.asin(L.half / near) : a1 - S.first * RAD;
    // (the last flight swings out from under the gallery in its first half, while there is headroom)
    const mid = (t: number): number => { const q = Math.min(1, t / 0.52); return near + (far - near) * q * q * (3 - 2 * q); };
    const n = 400;
    const pts = Array.from({ length: n + 1 }, (_, i) => at(a0 + ((a1 - a0) * i) / n, mid(i / n)));
    const arc = [0];
    for (let i = 1; i <= n; i++) arc.push(arc[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
    const along = (s: number): { x: number; z: number } => {
      // (at the very end rounding may put `s` a hair past the last one)
      const next = arc.findIndex((q) => q >= s), i = next < 0 ? n : Math.max(1, next), f = (s - arc[i - 1]) / (arc[i] - arc[i - 1]);
      return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * f, z: pts[i - 1].z + (pts[i].z - pts[i - 1].z) * f };
    };
    const length = arc[n], rises = Math.round((to.y - y0) / S.rise);
    // step 0 lies level with the landing behind it and fills the corners the first round step leaves; step 1's edge is that landing's end
    const first = S.disc, pace = (length - 0.2 - first) / (rises - 2);
    const steps = Array.from({ length: rises }, (_, j): Vec3 => ({ ...along(j ? first + (j - 1) * pace : 0.6), y: y0 + ((to.y - y0) * j) / rises }));
    const line = Array.from({ length: 13 }, (_, i): Vec3 => ({ ...along((length * i) / 12), y: y0 + ((to.y - y0) * i) / 12 }));
    return { steps, line };
  });
}

/** The climbs up its outside, one on each side (1 west, 2 south, 3 east, 4 north), hold by hold from the meadow. The west, the east and the north
 *  one go over the gallery's rim and on to the roof; the south one ends at the last lookout, whose landing is the way in to the gallery. */
export function watchV2Climbs(): { side: number; holds: WatchHold[] }[] {
  const { band: D, ledge: E, rim: M, block: K, bay: B, gallery: G } = W;
  return [1, 2, 3, 4].map((side) => {
    const holds: WatchHold[] = [];
    let floor: number = W.ground;
    const piece = (tag: string, material: Solid['material'], u0: number, u1: number, v0: number, v1: number, y0: number, y1: number): WatchPiece =>
      ({ box: sideBox(side, u0, u1, v0, v1, y0, y1), material, tag, climbable: true });
    /** into the round drum behind it, over `v` m to either side */
    const wall = (y: number, v: number): number => Math.sqrt(drumAt(y) ** 2 - v ** 2) - 0.05;
    /** beside the shaft at the height `y` */
    const near = (y: number, v: number): XZ => spot(side, drumAt(y) + 0.5, v);
    /** the bands from `floor` up to a hold at `top`, evenly; the last one is on the side the stair leaves by, under nothing. Gives how high
     *  the last of them is (`floor`: none is needed) */
    const bands = (top: number): number => {
      const n = Math.ceil((top - floor) / BAND_STEP - 1e-6);
      let last = floor;
      for (let j = 1; j < n; j++) {
        const y = r3(floor + ((top - floor) * j) / n), s = (n - 1 - j) % 2 ? -1 : 1;
        const v = s * D.mid, h = D.wide / 2;
        holds.push({ top: y, from: near(last, j > 1 ? -s * 0.45 : -s * 0.1), on: near(y, v), pieces: [piece(T.band, 'stone', wall(y, D.mid + h), drumAt(y) + D.deep, v - h, v + h, y - D.thick, y)] });
        last = y;
      }
      return last;
    };

    W.landings.forEach(({ y, r1 }, i) => {
      if ((i + 1) % 4 !== side % 4) return;
      const lip = r1 + B.deep, low = r3(y - BAND_STEP + E.under), high = r3(y + B.cover - BAND_STEP + 0.25);
      const last = bands(low);
      // (the lowest one stands on the ground, down to its foot: the room under it would only catch somebody)
      const foot = (top: number): number => (i ? top - D.thick : W.foot);
      const inner = lip + 0.35;
      holds.push({ top: low, from: near(last, D.mid), on: near(low, 0), pieces: [piece(T.ledge, 'stone', wall(low, E.half), inner, -E.half, E.half, foot(low), low)] });
      const topX = inner + (E.treads - 0.5) * E.tread;
      holds.push({
        top: high, walk: true, from: near(low, 0), on: spot(side, topX, 0),
        pieces: Array.from({ length: E.treads }, (_, t) => {
          const end = t === E.treads - 1;
          const up = low + ((high - low) * (t + 1)) / E.treads;
          return piece(T.ledge, 'stone', inner + t * E.tread, end ? lip + E.out : inner + (t + 1) * E.tread, -E.half, E.half, i ? low - D.thick : W.foot, up);
        }),
      });
      holds.push({ top: r3(y + B.cover), from: spot(side, topX, 0), on: spot(side, lip - B.wall / 2, 0), pieces: [] });
      holds.push({ top: y, walk: true, from: spot(side, lip - B.wall / 2, 0), on: spot(side, r1 - 1, 0), pieces: [] });
      floor = y;
    });

    if (side === W.landings.length % 4) {
      holds.push({ top: G.y, walk: true, from: spot(side, W.landings[W.landings.length - 1].r1 - 1, 0), on: spot(side, 9.15, 0), pieces: [] });
      return { side, holds };
    }
    const last = bands(M.y), v = (M.v0 + M.v1) / 2;
    holds.push({ top: M.y, from: near(last, last > floor ? 0.45 : -0.45), on: near(M.y, v), pieces: [piece(T.ledge, 'wood', wall(M.y, -M.v0), M.out, M.v0, M.v1, M.y - D.thick, M.y)] });
    holds.push({ top: r3(G.y + W.parapet.height), from: spot(side, G.r + 0.55, v), on: spot(side, Math.sqrt(W.parapet.r ** 2 - v ** 2), v), pieces: [] });
    holds.push({ top: G.y, walk: true, from: spot(side, Math.sqrt(W.parapet.r ** 2 - v ** 2), v), on: spot(side, K.u0 - 0.9, v), pieces: [] });
    holds.push({ top: K.top, from: spot(side, K.u0 - 0.5, 0), on: spot(side, (K.u0 + K.u1) / 2, 0), pieces: [piece(T.band, 'wood', K.u0, K.u1, -K.half, K.half, G.y, K.top)] });
    holds.push({ top: r3(W.roof.eaves + W.roof.first), from: spot(side, K.u0 + 0.25, 0), on: spot(side, W.roof.r - 0.4, 0), pieces: [] });
    return { side, holds };
  });
}

/** m along the stair's middle line between the two broken treads, with nothing to stand on */
export function watchV2Gap(): number {
  const { broken: X, landing: L, stair: S } = W, r = drumAt(W.landings[X.flight - 1].y) + S.off;
  return r * (Math.PI / 2 - 2 * Math.asin((L.half + X.stub) / r));
}

/** The way round the fallen flight, hold by hold from lookout 4's floor to lookout 5's. The last two go down: a jump from the turret's top over to
 *  the ledge under the gallery's rim (the west climb's: there he may also go on up to the gallery), and from its inner side to the floor. */
export function watchV2BrokenClimb(): WatchHold[] {
  const { broken: { flight: k, turret: Q, holds: [a, b] }, band: D, rim: M } = W;
  const box = (h: { u0: number; u1: number; v0: number; v1: number; top: number }): WatchPiece =>
    ({ box: sideBox(k, h.u0, h.u1, h.v0, h.v1, h.top - D.thick, h.top), material: 'stone', tag: T.ledge, climbable: true });
  const v = (M.v0 + M.v1) / 2;
  return [
    { top: a.top, from: spot(k, 9.5, 1.5), on: spot(k, 9.7, 3.1), pieces: [box(a)] },
    { top: b.top, from: spot(k, 9.9, 3.7), on: spot(k, 10.1, 5), pieces: [box(b)] },
    { top: Q.top, from: spot(k, 10.3, 5.4), on: spot(k, 9.15, 6.5), pieces: [] },
    { top: M.y, from: spot(k, 4.45, 10.55), on: spot(k + 1, 10.55, v), pieces: [] },
    { top: W.landings[k].y, walk: true, from: spot(k + 1, 10.55, v), on: spot(k + 1, 10, 0), pieces: [] },
  ];
}

/** Its pieces in the order of their ids, on no particular level: all its heights are its own */
export function watchV2Pieces(): WatchPiece[] {
  const out: WatchPiece[] = [];
  const add = (box: Box3, material: Solid['material'], tag: string, shape?: 'cylinder', climbable = true): void => void out.push({ box, material, tag, climbable, ...(shape ? { shape } : {}) });
  /** a round floor's hidden footing (top of the file): the four rims the motor's square leaves out. In the bare shaft it is as sheer as the drum */
  const footing = (r: number, top: number, material: Solid['material']): void => {
    for (const deg of [10, 24, 66, 80]) {
      const [hx, hz] = [(r - 0.03) * Math.cos(deg * RAD), (r - 0.03) * Math.sin(deg * RAD)];
      add(box3(r3(W.x - hx), r3(top - 0.25), r3(W.z - hz), r3(W.x + hx), r3(top - 0.05), r3(W.z + hz)), material, T.footing, undefined, material !== 'stone');
    }
  };

  W.drums.forEach((d, i) => {
    add(round(W.x, W.z, d.r, i ? W.drums[i - 1].top : W.foot, d.top), 'stone', T.shaft, 'cylinder', false);
    if (i < W.drums.length - 1) footing(d.r, d.top, 'stone');
  });

  const { stair: S, landing: L, bay: B } = W;
  watchV2Flights().forEach(({ steps }, k) => {
    if (k === W.broken.flight) return;
    steps.forEach((p, j) => {
      // (the first flight is closed down to the ground: the room under it would only catch somebody. Its step 0 would be the meadow itself)
      if (k || j) add(round(p.x, p.z, S.disc, k ? p.y - S.thick : W.foot, p.y), 'stone', T.stair, 'cylinder', k > 0);
    });
  });
  W.landings.forEach(({ y, r1 }, i) => {
    const k = i + 1, last = k === W.landings.length;
    // (into the thinner drum above it, whose face is round)
    const wall = Math.sqrt(drumAt(y) ** 2 - L.half ** 2) - 0.05;
    const r2 = r1 + B.deep;
    add(sideBox(k, last ? L.lastIn : wall, r1, -L.half, L.half, y - L.thick, y), 'stone', T.landing);
    add(sideBox(k, r1, r2, -L.half, L.half, y - L.thick, y), 'wood', T.bay);
    add(sideBox(k, r2 - B.wall, r2, -L.half, L.half, y, y + B.cover), 'wood', T.cover);
    for (const s of [-1, 1]) {
      add(sideBox(k, r1, r2 - B.wall, s > 0 ? L.half - B.wall : -L.half, s > 0 ? L.half : -L.half + B.wall, y, y + B.cover), 'wood', T.cover);
      add(sideBox(k, wall, r2 - 0.3, s * 1.3 - 0.15, s * 1.3 + 0.15, y - L.thick - 0.35, y - L.thick), 'wood', T.bracket);
    }
  });

  const G = W.gallery, under = G.y - G.thick;
  // the beams that carry it: four straight, four slanting ones of blocks from corner to corner
  for (let k = 0; k < 4; k++) add(sideBox(k, 7.4, 9.9, -0.2, 0.2, under - 0.4, under), 'wood', T.beam);
  for (let k = 0; k < 4; k++) for (const r of [7.6, 8.23, 8.86, 9.49]) {
    const p = at((k + 0.5) * (Math.PI / 2), r);
    add(box3(r3(p.x - 0.25), r3(under - 0.4), r3(p.z - 0.25), r3(p.x + 0.25), r3(under), r3(p.z + 0.25)), 'wood', T.beam);
  }
  add(round(W.x, W.z, G.r, under, G.y), 'wood', T.gallery, 'cylinder');
  footing(G.r, G.y, 'wood');
  // the way in from the last landing, 0.6 m higher: one step between
  add(sideBox(W.landings.length, 9.85, 10.7, -1.6, 1.6, W.landings[W.landings.length - 1].y, (W.landings[W.landings.length - 1].y + G.y) / 2), 'stone', T.landing);

  const Q = W.parapet, way = W.landings.length * (Math.PI / 2);
  for (let k = 0; k < 4; k++) if (k !== W.landings.length % 4) add(sideBox(k, Q.r - Q.side / 2 - 0.1, Q.r + Q.side / 2, -Q.flat, Q.flat, G.y, G.y + Q.height), 'wood', T.parapet);
  // (square to the axes, so nearer together where the rim runs straight along one)
  for (let a = 0; a < 2 * Math.PI - 0.02; a += (Q.side * 0.95) / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))) / Q.r) {
    if (Math.cos(a - way) > 0 && Math.abs(Math.sin(a - way)) * Q.r < Q.gap) continue;
    if (Math.min(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))) * Q.r < Q.flat) continue;
    const p = at(a, Q.r);
    add(box3(r3(p.x - Q.side / 2), G.y, r3(p.z - Q.side / 2), r3(p.x + Q.side / 2), r3(G.y + Q.height), r3(p.z + Q.side / 2)), 'wood', T.parapet);
  }

  // THE HEART'S WELL's place, a closed lid for now
  add(round(W.x, W.z, W.well.r, G.y, G.y + W.well.height), 'stone', T.well, 'cylinder');
  const R = W.roof;
  for (let i = 0; i < W.posts.n; i++) {
    const p = at(((i + 0.5) * 2 * Math.PI) / W.posts.n, W.posts.at);
    add(round(p.x, p.z, W.posts.r, G.y, R.eaves), 'wood', T.post, 'cylinder');
  }
  const course = (R.peak - R.eaves - R.first) / (R.radii.length - 1);
  R.radii.forEach((r, i) => {
    const top = R.eaves + R.first + i * course;
    add(round(W.x, W.z, r, i ? top - course : R.eaves, top), 'roof', T.roof, 'cylinder');
    if (r > 5) footing(r, top, 'roof');
  });
  for (const { holds } of watchV2Climbs()) for (const h of holds) out.push(...h.pieces);
  out.push(...brokenFlight(), ...lookoutRoofs(), ...stairRail(), ...waterworks());
  return out;
}

/** What is left of the fallen flight: a jagged tread at either end, the end of a beam hanging under the upper one, the turret's shell; and the
 *  footholds of the way round it */
function brokenFlight(): WatchPiece[] {
  const { broken: { flight: k, stub, turret: Q }, landing: L, stair: S } = W;
  const y0 = W.landings[k - 1].y, y1 = W.landings[k].y, h = L.half, c = spot(k, Q.u, Q.v);
  const left = (box: Box3, material: Solid['material']): WatchPiece => ({ box, material, tag: T.broken, climbable: false });
  return [
    left(sideBox(k, 8.2, 10.1, h, h + stub, y0 - S.thick, y0), 'stone'),
    left(sideBox(k + 1, 8, 9.3, -h - stub, -h, y1 - S.thick, y1), 'stone'),
    left(sideBox(k + 1, 9.6, 9.9, -h - stub, -h, y1 - 1.6, y1 - L.thick), 'wood'),
    { box: round(c.x, c.z, Q.r, Q.foot, Q.top), material: 'stone', tag: T.turret, climbable: false, shape: 'cylinder' },
    ...watchV2BrokenClimb().flatMap((q) => q.pieces),
  ];
}

/** The lookouts' roofs, their posts and the struts under the brackets */
function lookoutRoofs(): WatchPiece[] {
  const { bay: B, bayRoof: O, landing: L } = W, { strut: U } = O;
  return W.landings.flatMap(({ y, r1 }, i): WatchPiece[] => {
    const k = i + 1, lip = r1 + B.deep, y0 = y + O.head;
    // (the fifth roof is level with the ledge under the gallery's rim: room for him to stand on that and jump)
    const inner = i < W.landings.length - 1 && y0 > W.rim.y ? r1 + 0.35 : r1;
    const side = L.half + O.over, p = lip - 0.05, v = L.half - 0.05;
    const beam = y - L.thick - 0.35;
    return [
      { box: sideBox(k, inner, lip + O.over, -side, side, y0, y0 + O.thick), material: 'roof', tag: T.bayRoof, climbable: false },
      ...[-1, 1].flatMap((s): WatchPiece[] => [
        { box: sideBox(k, p - O.post, p, s * v, s * (v - O.post), y + B.cover, y0), material: 'wood', tag: T.post, climbable: false },
        { box: sideBox(k, r1 - U.inset - U.long, r1 - U.inset, s * 1.3 - 0.15, s * 1.3 + 0.15, beam - U.deep, beam), material: 'wood', tag: T.bracket, climbable: false },
      ]),
    ];
  });
}

/** The posts along the stair's outer edge and the corbels that carry it (none under the first flight, which is closed down to the ground,
 *  and neither at the fallen one) */
function stairRail(): WatchPiece[] {
  const { rail: Q, corbel: C, stair: S } = W;
  const block = (p: Vec3, r: number, side: number, y0: number, y1: number, tag: string): WatchPiece => {
    const d = Math.hypot(p.x - W.x, p.z - W.z), x = W.x + ((p.x - W.x) * r) / d, z = W.z + ((p.z - W.z) * r) / d;
    return { box: box3(r3(x - side / 2), r3(y0), r3(z - side / 2), r3(x + side / 2), r3(y1), r3(z + side / 2)), material: 'wood', tag, climbable: false };
  };
  return watchV2Flights().flatMap(({ steps }, k) => {
    if (k === W.broken.flight) return [];
    const some = (n: number): Vec3[] => Array.from({ length: n }, (_, j) => steps[Math.floor(((j + 0.5) * steps.length) / n)]);
    const posts = some(Q.n).map((p) => block(p, Math.hypot(p.x - W.x, p.z - W.z) + Q.at, Q.side, k ? p.y - S.thick - Q.under : W.foot, p.y + Q.height, T.rail));
    const corbels = k ? some(C.n).map((p) => block(p, drumAt(p.y - S.thick - C.deep) + C.at, C.side, p.y - S.thick - C.deep, p.y - S.thick, T.bracket)) : [];
    return [...posts, ...corbels];
  });
}

/** The wheel's axle and frame, the flume and the sluice */
function waterworks(): WatchPiece[] {
  const { wheel: A, flume: F, sluice: U } = W, { center: c } = WATCH_V2_WHEEL;
  const out: WatchPiece[] = [];
  const add = (material: Solid['material'], tag: string, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, slideTop = false): void =>
    void out.push({ box: box3(r3(x0), r3(y0), r3(z0), r3(x1), r3(y1), r3(z1)), material, tag, climbable: false, ...(slideTop ? { slideTop: true as const } : {}) });

  const h = A.axle.half, q = A.post / 2;
  add('wood', T.axle, A.axle.x0, A.axle.x1, c.y - h, c.y + h, c.z - h, c.z + h);
  for (const x of A.bents) {
    for (const s of [-1, 1]) add('wood', T.frame, x - q, x + q, A.foot, c.y + 0.6, c.z + s * A.spread - q, c.z + s * A.spread + q);
    // (the beam the axle turns on)
    add('wood', T.frame, x - q, x + q, c.y - h - 0.4, c.y - h, c.z - A.spread + q, c.z + A.spread - q);
  }

  // (upright boxes only: each part a little lower and further east than the one before)
  const line = (z: number): { x: number; y: number } => { const t = (F.from.z - z) / (F.from.z - F.to.z); return { x: F.from.x + (F.to.x - F.from.x) * t, y: F.from.y + (F.to.y - F.from.y) * t }; };
  const trough = (x: number, y: number, z0: number, z1: number): void => add('wood', T.flume, x - F.wide / 2, x + F.wide / 2, y - F.under, y + F.rim, z0, z1);
  trough(F.from.x, F.from.y, F.from.z, U.gate.z0);
  const long = (F.from.z - F.to.z) / F.parts;
  for (let i = 0; i < F.parts; i++) {
    const z1 = F.from.z - i * long, { x } = line(z1 - long / 2);
    trough(x, line(z1 - long).y, z1 - long, z1);
  }
  for (const z of F.legs) {
    const { x } = line(z), y = Math.min(...out.filter((p) => p.tag === T.flume && p.box.max.y > F.to.y && p.box.min.z < z + F.leg / 2 && p.box.max.z > z - F.leg / 2).map((p) => p.box.min.y));
    for (const s of [-0.4, 0.4]) add('wood', T.flume, x + s - F.leg / 2, x + s + F.leg / 2, A.foot, y, z - F.leg / 2, z + F.leg / 2);
  }

  const M = U.mouth;
  for (const [x0, x1, top] of U.rock) add('rock', T.sluice, x0, x1, U.foot, top, U.z0, U.z1, true);
  for (const [z0, z1] of U.arch.z) add('rock', T.sluice, M.x0, M.x1, U.arch.y0, U.arch.y1, z0, z1, true);
  const board = (M.x1 - M.x0) / U.gate.boards;
  for (let i = 0; i < U.gate.boards; i++) add('wood', T.sluice, M.x0 + i * board, M.x0 + (i + 1) * board, U.foot, U.arch.y0, U.gate.z0, U.gate.z1, true);
  for (const y of U.bars.y) add('wood', T.sluice, M.x0, M.x1, y, y + U.bars.high, U.bars.z0, U.gate.z0, true);
  return out;
}

export const watchV2AfterStretch: PostStretchJob = (level, _parts, stretch) => {
  // (its place is one of the stretched valley: without the stretch there is no such meadow)
  if (!WATCH_V2_ON.on || !stretch) return;
  const BY = 'the watch';
  const replaced = (stretch.replaced ??= []);

  // ITS GROUND: no tree, no shrub and no loose stone under it or against it
  const d = 15.5;
  const box = box3(W.x - d, -1e4, W.z - d, W.x + d, 1e4, W.z + d);
  const inside = (x: number, z: number): boolean => x >= box.min.x && x <= box.max.x && z >= box.min.z && z <= box.max.z;
  const clear = [{ box, trees: true, undergrowth: true, zones: false }];
  const trunk = ({ tag, box: { min, max } }: Solid): boolean => tag === 'trunk' && inside((min.x + max.x) / 2, (min.z + max.z) / 2);
  const plant = (q: Level['decor'][number]): boolean => clearRemovesDecor(clear, q);
  replaced.push(...level.solids.filter(trunk).map((s) => ({ kind: 'solid' as const, id: s.id, by: BY, removed: true })), ...level.decor.filter(plant).map((q) => ({ kind: 'decor' as const, id: q.id, by: BY, removed: true })));
  level.solids = level.solids.filter((s) => !trunk(s));
  level.decor = level.decor.filter((q) => !plant(q));

  const taken = new Set(level.solids.map((s) => s.id));
  if (level.solids.some((s) => s.group === W.group)) throw new Error(`the watch: solid group ${W.group} is taken`);
  const solids = watchV2Pieces().map((p, i): Solid => ({ id: W.firstId - i, leg: W.leg, group: W.group, ...p }));
  for (const s of solids) if (s.id < W.lastId || taken.has(s.id)) throw new Error(`the watch: solid id ${s.id} is taken or past its last`);
  // (before the level's last solid, which stays the last)
  level.solids.splice(Math.max(0, level.solids.length - 1), 0, ...solids);
  replaced.push(...solids.map((s) => ({ kind: 'solid' as const, id: s.id, by: BY, added: true })));
};
