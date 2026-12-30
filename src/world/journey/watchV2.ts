// THE WATCH, second version (watchV2On.ts, on by default), step 1: a bare tower of stone and wood on the flat meadow east of the river, below
// the falls' cliff. A round shaft, a stair round its outside with six lookout bays, an open gallery on top and a solid roof he can stand on.
// Solids only.
//
// THE BARE STONE IS NOT CLIMBED: the shaft's drums and the closed flank of the first flight are sheer. Outside there are just TWO ways up
// (`watchV2Routes`), each a few parts of the building and each under open sky: the BROKEN BEAMS of the fallen flight, wound from lookout 1 up to
// the break; and the CORNICE over lookout 4, from its floor to the gallery's rim and the roof's eaves. No two holds are more than BAND_STEP apart.
// A plain jump lifts his head 3.9 m over the floor he leaves: so much is free over every take-off, and no hold hangs over the one before it.
//
// ROUND FLOORS HAVE SQUARE FOOTINGS. The motor counts a cylinder's top as floor only inside the square of the same area (half-side 0.886 r:
// `standable`, mechanics/player/motor.ts). On a wide one that leaves out the rim to the north, east, south and west, and a mantle onto it is
// called off. So each wide round floor has a few boxes hidden inside it, 5 cm under its top: nobody sees or touches them, the motor counts them.
//
// THE STAIR IS OF ROUND STEPS (solids are upright boxes and cylinders only): discs as wide as the stair, each a little higher and further on.
//
// THE FIFTH FLIGHT HAS FALLEN (`broken`, between the lookouts 4 and 5). What is left is its inner course (`watchV2Walk`): 0.9 m of stone along the
// shaft, climbing in low broken steps, nothing over it below the gallery. It ends against a window's sill as high as lookout 5's floor: one jump up,
// and he walks on to the landing. THE LANDINGS STAND A QUARTER TURN APART, so that is all the arc there is: any longer, the walk would run in under
// lookout 5 and the sixth flight. Nothing bars the gap: a sprinting double jump may well carry somebody over it.
//
// EACH LOOKOUT HAS A ROOF on two slim posts, 3.5 m over its floor: open to shoot from between the cover and the roof. The stair has posts along its
// outer edge and corbels under it, and along that edge A GUARD (the user, 29 Dec: "its really easy to fall off going up the stairs, which isnt necessary"):
// thin stakes, one every half metre (one long upright box along a curve would stand in the stair). It holds a body and lets sight and arrows through; whoever
// wants to go over it jumps. The walk round the break has none, nor have the two ways up the outside.
//
// THE WATER falls free: nothing of the Watch stands before the fall. The wheel (`WATCH_V2_WHEEL`, which the renderer turns: only its axle and its
// frame are solid) is undershot, driven by the river under it. BEHIND the fall a sheer wet rock face (`cliff`) closes the way over the lip into
// leg 4. The curtain hangs from the lip's row, z 538, down to z 536 (`Level.falls`), so the face stands just north of that row: any further
// south it would stand before the water and hide it.
//
// Built last of all, on the finished level, with ids of its own from -4000 down (the guard's from -5300): no other solid gets another number or box. What grew on its
// ground goes; those ids stay unused.
import type { Level, Solid } from '../../core/contract';
import { box3, type Box3, type Vec3 } from '../../core/math';
import type { PostStretchJob } from '../ascent/journey';
import { clearRemovesDecor } from './apply';
import { WATCH_V2_ON, WATCH_V2_WHEEL } from './watchV2On';
export { WATCH_V2_WHEEL };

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
  guard: 'watch-guard',
  axle: 'watch-axle',
  frame: 'watch-wheel-frame',
  cliff: 'watch-cliff',
  broken: 'watch-broken',
  breakWalk: 'watch-break-walk',
  breakSill: 'watch-break-sill',
  breakRubble: 'watch-break-rubble',
  breakRail: 'watch-break-rail',
} as const;

/** m: the most one hold of an outside climb stands above the last. A plain jump grabs an edge up to 4.35 m (MOTOR_REACH.jump.ledgeGrab) */
export const BAND_STEP = 3.25;

/** m, world heights */
export const WATCH_V2 = {
  x: 108,
  z: 514,
  leg: 3,
  group: 3500,
  /** its ids: from the first down to the last */
  firstId: -4000,
  lastId: -4499,
  /** the guard's and the strips' (the tower's first five hundred were not enough) */
  guardFirstId: -5300,
  guardLastId: -5599,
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
    { y: 77, r1: 14.2 },
  ],
  /** `half`: half a landing's length along the stair; the last landing's inner edge, and the stair's middle line there */
  landing: { half: 2, thick: 0.35, lastIn: 10.3, lastMid: 12.7 },
  /** a lookout: `deep` m out from its landing, low cover on its three open sides */
  bay: { deep: 2.2, cover: 0.9, wall: 0.3 },
  /** a strip buried in a lookout's cover, from its inner face to `in1` m behind it and `under` its top (up to the very top it would shed whoever stands on the cover). The player's motor looks 5 cm ahead for what he is about to vault and leaves it
   *  if anything there forbids it: nobody swings himself over the cover by running against it, and a jump still goes over. Nobody touches the strip, sees it or loses room to it; the
   *  cover itself stays one to stand on and to hold on to, from outside too */
  core: { in0: 0, in1: 0.045, under: 0.005 },
  /** a lookout's roof: its underside `head` m over the floor, `over` m out past the lip and the sides; its posts, `post` square, stand on the cover.
   *  `strut`: the block under each bracket, `inset` m in from the landing's edge */
  bayRoof: { head: 3.5, thick: 0.25, over: 0.15, post: 0.2, strut: { inset: 0.6, long: 0.6, deep: 0.5 } },
  /** the stair's outer posts (`n` a flight, their middles `at` m out from the steps' middles) and the corbels under it (`n` a flight) */
  /** `at`: just behind the guard's stakes, which can't be vaulted, or whoever runs at a post swings himself over both; `lowAt` for the treads under `low`, where there's hardly a drop and the
   *  ronin steps off to the side */
  rail: { n: 5, at: 1.58, lowAt: 1.42, low: 53, side: 0.16, height: 0.95, under: 0.3 },
  /** the guard: stakes `thick` square, their middles `at` m from the steps' middles (at the treads' very edge: no rim is left outside for his feet, and whoever comes down on their
   *  tops slides inward), one every `pace` m at most (a body is 0.7 wide), `height` over the tread he stands on there, `under` that tread; `beside`: how far inside them the middle of a
   *  body is that leans on them. `low`: none where the stair is less than this over the meadow; `clear`: none on the inner side where the gap to the shaft is narrower; `innerTo`: nor over this tread */
  guard: { at: 1.52, thick: 0.08, height: 0.95, under: 0.6, pace: 0.5, beside: 0.42, low: 1.2, clear: 0.4, innerTo: 76.5 },
  corbel: { n: 3, at: 0.3, side: 0.7, deep: 0.4 },
  /** the fallen flight (`flight`: its number from 0). `u` out from the axis and `v` along the stair's way are lookout 4's (north and west).
   *  `stub`: how far the two broken treads stand out from the landings' ends.
   *  `walk`: the course along the shaft, of `n` round steps: their middles on `r`, from `a0` to `a1` degrees past the north, each `disc` in radius, their
   *  tops evenly from `y0` to `y1`. The shaft is 8 m there, so 0.95 m of them stand free. `line`: where he walks, his body clear of the shaft
   *  `sill`: the window's sill the walk ends against, solid down past the walk: he comes up against its face, never in under it
   *  `rubble`, `rail`: on lookout 4's floor at the break, on the outer side (his left), out of the way to the walk. Heights over the floor */
  broken: {
    flight: 4,
    stub: 0.3,
    walk: { n: 14, r: 8.3, disc: 0.65, a0: 19, a1: 61.6, y0: 68.65, y1: 70.6, thick: 0.3, line: 8.55 },
    sill: { u0: 2.3, u1: 3.6, v0: 6.9, v1: 9.2, foot: 70.2, top: 73 },
    rubble: [
      { u0: 10.1, u1: 10.95, v0: 0.85, v1: 1.3, y0: 0, y1: 0.25 },
      { u0: 10.2, u1: 10.95, v0: 1.3, v1: 1.85, y0: 0, y1: 0.5 },
      { u0: 10.55, u1: 10.95, v0: 1.45, v1: 1.85, y0: 0.5, y1: 0.72 },
    ],
    rail: [
      { u0: 10.75, u1: 10.9, v0: 1.86, v1: 1.98, y0: 0, y1: 0.95 },
      { u0: 10.2, u1: 10.75, v0: 1.88, v1: 1.96, y0: 0.62, y1: 0.74 },
    ],
  },
  /** the broken beams, from lookout 1's floor up to the walk: `u` north and `v` west of the axis. Each has its root in the shaft; the first four
   *  carried the old flight, the last one is level with the walk's fourth step and he goes from it on to the walk. 1.15 m wide: under the motor's
   *  `perchSize`, so he comes up standing and does not run off the far side */
  beams: {
    thick: 0.5,
    at: [
      { u0: 2.75, u1: 3.9, v0: 7.5, v1: 11, top: 57.82 },
      { u0: 4.5, u1: 5.65, v0: 6.4, v1: 10.6, top: 60.65 },
      { u0: 6.25, u1: 7.4, v0: 5.6, v1: 9.6, top: 63.47 },
      { u0: 4.7, u1: 9.2, v0: 6.4, v1: 7.55, top: 66.3 },
      { u0: 5.8, u1: 9.5, v0: 4.3, v1: 5.45, top: 69.12 },
    ],
  },
  /** the cornice over lookout 4, a third of the way each from its floor to the parapet's top: a window's sill on the shaft over the landing, and
   *  beside it a beam out past the gallery's rim */
  cornice: {
    sill: { half: 0.65, out: 8.95, top: 71.72, thick: 0.25 },
    beam: { v0: -2.225, v1: -1.075, out: 12.3, top: 74.93, thick: 0.6 },
  },
  gallery: { r: 10.7, y: 77.6, thick: 0.45 },
  /** posts of the rim, `side` square, their middles on `r`; none within `gap` m of the middle of the way in from the stair.
   *  `flat`: up to here from a side's middle the rim is as good as straight, one long piece */
  parapet: { r: 10.4, side: 0.4, height: 0.55, gap: 1.9, flat: 1.39 },
  parapetHold: 2.9,
  well: { r: 1.5, height: 0.8 },
  /** the roof's round posts: at most 0.4 m thick (the Lead), so that they hide little of the fight between them */
  posts: { n: 8, at: 6.5, r: 0.2 },
  /** swept: wide low courses at the eaves, narrow ones at the top. `first`: the eave's own height, an edge to catch; each further course is a step he
   *  walks up (0.39 m: at 0.4 rounding would decide). `r`: the lowest of the `radii` */
  roof: { r: 8.2, eaves: 81.2, first: 0.51, peak: 86, radii: [8.2, 7.2, 6.25, 5.4, 4.6, 3.9, 3.25, 2.65, 2.1, 1.65, 1.3, 1] },
  /** the block on the gallery's rim that he takes the eaves from, in the north */
  block: { u0: 10.0, u1: 10.85, half: 0.65, top: 78.9 },
  /** the wheel's axle and its two trestles, all on the river's side of it.
   *  `bents`: the trestles' middles; `foot`: under the lowest ground there */
  wheel: { axle: { x0: 85.8, x1: 91.2, half: 0.25 }, bents: [86.3, 90.7], post: 0.4, spread: 0.6, foot: 48.0 },
  /** the rock face behind the fall, one smooth piece from under the basin's floor (`foot`) to the crags' height. `z0`: its face, 0.3 m behind the
   *  lip's row (z 538): no room to stand on the lip before it. Its top sheds him, so it is at most 1.5 m deep (`SLIDE_TOP_MAX_WIDTH`, world/slideTop.ts) */
  cliff: { x0: 68, x1: 98, z0: 538.3, z1: 539.8, foot: 47, top: 95.5 },
} as const;

export interface WatchPiece { box: Box3; material: Solid['material']; tag: string; climbable: boolean; shape?: 'cylinder'; slideTop?: true; openRail?: true }
type XZ = { x: number; z: number };
/** One hold of a climb: its `top`, `from` where he goes for it and `on` where he then stands. `walk`: no jump, he walks there.
 *  `pieces`: what is built for it (none: a parapet, a floor or an eave that is there anyway) */
export interface WatchHold { top: number; from: XZ; on: XZ; walk?: true; pieces: WatchPiece[] }
/** An outside way up: from the floor of lookout `from`, hold by hold */
export interface WatchRoute { name: 'beams' | 'cornice'; from: number; holds: WatchHold[] }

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

/** The side the fallen flight starts on: lookout 4's, the north */
const NORTH = 4;

/** The two ways up its outside (top of the file). The beams end at the walk round the break; the cornice goes over the gallery's rim on to the roof */
export function watchV2Routes(): WatchRoute[] {
  const { beams: A, cornice: C, block: K, gallery: G } = W;
  const piece = (tag: string, material: Solid['material'], u0: number, u1: number, v0: number, v1: number, y0: number, y1: number): WatchPiece =>
    ({ box: sideBox(NORTH, u0, u1, v0, v1, y0, y1), material, tag, climbable: false });
  const n = (u: number, v: number): XZ => spot(NORTH, u, v);

  // where he jumps from and where he then stands, `[u, v]`: always beside the next beam, never under it, and clear of the walk over the upper ones
  const ways: [from: [number, number], on: [number, number]][] = [
    [[1.4, 10.3], [3.3, 10.3]],
    [[3.2, 9.8], [5.05, 9.8]],
    [[5.05, 9.2], [6.85, 9]],
    [[6.85, 8.6], [7, 6.95]],
    [[8.5, 6.95], [8.6, 4.87]],
  ];
  const beams = A.at.map((b, i): WatchHold => ({
    top: b.top, from: n(...ways[i][0]), on: n(...ways[i][1]),
    pieces: [piece(T.ledge, 'wood', b.u0, b.u1, b.v0, b.v1, b.top - A.thick, b.top)],
  }));

  const { sill: S, beam: M } = C, v = (M.v0 + M.v1) / 2;
  /** into the round drum behind it, over `v` m to either side */
  const wall = (y: number, v: number): number => Math.sqrt(drumAt(y) ** 2 - v ** 2) - 0.05;
  const rim = n(Math.sqrt(W.parapet.r ** 2 - v ** 2), v);
  const cornice: WatchHold[] = [
    { top: S.top, from: n(10.1, 0), on: n(8.6, 0), pieces: [piece(T.band, 'stone', wall(S.top, S.half), S.out, -S.half, S.half, S.top - S.thick, S.top)] },
    { top: M.top, from: n(8.6, 0.1), on: n(8.6, v), pieces: [piece(T.ledge, 'wood', wall(M.top, -M.v0), M.out, M.v0, M.v1, M.top - M.thick, M.top)] },
    { top: r3(G.y + W.parapet.height), from: n(G.r + 0.55, v), on: rim, pieces: [] },
    { top: G.y, walk: true, from: rim, on: n(K.u0 - 0.9, v), pieces: [] },
    { top: K.top, from: n(K.u0 - 0.5, 0), on: n((K.u0 + K.u1) / 2, 0), pieces: [piece(T.band, 'wood', K.u0, K.u1, -K.half, K.half, G.y, K.top)] },
    { top: 82.101, from: n(K.u0 + 0.25, 0), on: n(W.roof.r - 1.2, 0), pieces: [] },
  ];
  return [{ name: 'beams', from: 1, holds: beams }, { name: 'cornice', from: NORTH, holds: cornice }];
}

/** m along the stair's middle line between the two broken treads: of the flight's own steps none is left (the walk runs further in, along the shaft) */
export function watchV2Gap(): number {
  const { broken: X, landing: L, stair: S } = W, r = drumAt(W.landings[X.flight - 1].y) + S.off;
  return r * (Math.PI / 2 - 2 * Math.asin((L.half + X.stub) / r));
}

/** The walk round the break. `steps`: the round steps' middles, `y` their tops. `line`: his way, from lookout 4's floor to the sill's foot */
export function watchV2Walk(): { steps: Vec3[]; line: XZ[] } {
  const { walk: Q } = W.broken;
  const steps = Array.from({ length: Q.n }, (_, j): Vec3 => {
    const f = j / (Q.n - 1);
    return { ...at((Q.a0 + (Q.a1 - Q.a0) * f) * RAD, Q.r), y: r3(Q.y0 + (Q.y1 - Q.y0) * f) };
  });
  const line = [spot(NORTH, 8.9, 1.4), ...Array.from({ length: 9 }, (_, i) => at((18 + (i * 43) / 8) * RAD, Q.line))];
  return { steps, line };
}

/** From the walk's end up to lookout 5: the one jump, on to the sill, and level from there to the landing's floor */
export function watchV2BreakHolds(): WatchHold[] {
  const { sill: S } = W.broken, on = spot(NORTH, 2.95, 7.9);
  return [
    { top: S.top, from: spot(NORTH, 4.15, 7.6), on, pieces: [{ box: sideBox(NORTH, S.u0, S.u1, S.v0, S.v1, S.foot, S.top), material: 'stone', tag: T.breakSill, climbable: false }] },
    { top: W.landings[W.broken.flight].y, walk: true, from: on, on: spot(NORTH + 1, 9.4, -0.8), pieces: [] },
  ];
}

/** Its pieces in the order of their ids, on no particular level: all its heights are its own */
export function watchV2Pieces(): WatchPiece[] {
  const out: WatchPiece[] = [];
  const add = (box: Box3, material: Solid['material'], tag: string, shape?: 'cylinder', climbable = false): void => void out.push({ box, material, tag, climbable, ...(shape ? { shape } : {}) });
  /** a round floor's hidden footing (top of the file): the four rims the motor's square leaves out. In the bare shaft it is as sheer as the drum */
  const footing = (r: number, top: number, material: Solid['material']): void => {
    for (const deg of [10, 24, 66, 80]) {
      const [hx, hz] = [(r - 0.03) * Math.cos(deg * RAD), (r - 0.03) * Math.sin(deg * RAD)];
      add(box3(r3(W.x - hx), r3(top - 0.25), r3(W.z - hz), r3(W.x + hx), r3(top - 0.05), r3(W.z + hz)), material, T.footing, undefined, false);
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
      if (k || j) add(round(p.x, p.z, S.disc, k ? p.y - S.thick : W.foot, p.y), 'stone', T.stair, 'cylinder', false);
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
  add(sideBox(W.landings.length, G.r - 0.15, G.r + 0.7, -1.6, 1.6, W.landings[W.landings.length - 1].y, (W.landings[W.landings.length - 1].y + G.y) / 2), 'stone', T.landing);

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
  for (const { holds } of watchV2Routes()) for (const h of holds) out.push(...h.pieces);
  out.push(...brokenFlight(), ...lookoutRoofs(), ...stairRail(), ...waterworks());
  // (last, so that every older piece keeps its id)
  out.push(...stairGuard(), ...coverCores());
  for (const p of out) if (p.tag === T.parapet && !byCornice(p.box)) p.slideTop = true;
  out.push(...parapetCores(out));
  return out;
}

/** What is left of the fallen flight: a jagged tread at either end, the end of a beam hanging under the upper one, the walk along the shaft with its
 *  sill; and on lookout 4's floor the rubble and the torn rail */
function brokenFlight(): WatchPiece[] {
  const { broken: { flight: k, stub, walk: Q, rubble, rail }, landing: L, stair: S } = W;
  const y0 = W.landings[k - 1].y, y1 = W.landings[k].y, h = L.half;
  const left = (box: Box3, material: Solid['material'], tag: string = T.broken): WatchPiece => ({ box, material, tag, climbable: false });
  type Lump = { u0: number; u1: number; v0: number; v1: number; y0: number; y1: number };
  const lump = (q: Lump): Box3 => sideBox(k, q.u0, q.u1, q.v0, q.v1, y0 + q.y0, y0 + q.y1);
  return [
    left(sideBox(k, 8.2, 10.1, h, h + stub, y0 - S.thick, y0), 'stone'),
    left(sideBox(k + 1, 8, 9.3, -h - stub, -h, y1 - S.thick, y1), 'stone'),
    left(sideBox(k + 1, 9.6, 9.9, -h - stub, -h, y1 - 1.6, y1 - L.thick), 'wood'),
    ...watchV2Walk().steps.map((p): WatchPiece => ({ box: round(p.x, p.z, Q.disc, p.y - Q.thick, p.y), material: 'stone', tag: T.breakWalk, climbable: false, shape: 'cylinder' })),
    ...watchV2BreakHolds().flatMap((q) => q.pieces),
    ...rubble.map((q) => left(lump(q), 'stone', T.breakRubble)),
    ...rail.map((q) => left(lump(q), 'wood', T.breakRail)),
  ];
}

/** The lookouts' roofs, their posts and the struts under the brackets */
function lookoutRoofs(): WatchPiece[] {
  const { bay: B, bayRoof: O, landing: L } = W, { strut: U } = O;
  return W.landings.flatMap(({ y, r1 }, i): WatchPiece[] => {
    const k = i + 1, lip = r1 + B.deep, y0 = y + O.head;
    const side = L.half + O.over, p = lip - 0.05, v = L.half - 0.05;
    const beam = y - L.thick - 0.35;
    return [
      { box: sideBox(k, r1, lip + O.over, -side, side, y0, y0 + O.thick), material: 'roof', tag: T.bayRoof, climbable: false },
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
    const posts = some(Q.n).map((p) => block(p, Math.hypot(p.x - W.x, p.z - W.z) + (p.y < Q.low ? Q.lowAt : Q.at), Q.side, k ? p.y - S.thick - Q.under : W.foot, p.y + Q.height, T.rail));
    const corbels = k ? some(C.n).map((p) => block(p, drumAt(p.y - S.thick - C.deep) + C.at, C.side, p.y - S.thick - C.deep, p.y - S.thick, T.bracket)) : [];
    return [...posts, ...corbels];
  });
}

/** THE GUARD along the edges of the standing flights he can step off: the outer one, and the last flight's inner one, which swings clear of the shaft; and across the strip of a landing's
 *  end that the flight above it leaves open (it winds round a thinner drum, so it is narrower outside), and the last landing's far end. `openRail`: sight, arrows and his shurikens pass; `slideTop`: no hold and no vault,
 *  or he would swing himself over it by running against it. */
function stairGuard(): WatchPiece[] {
  const { guard: Q, stair: S, landing: L } = W;
  const piece = (box: Box3): WatchPiece => ({ box, material: 'wood', tag: T.guard, climbable: false, openRail: true, slideTop: true });
  /** stakes along one edge of the treads `way`, square to the stair, `side` 1 outward, -1 inward; as high as the highest of `steps` a body leaning on them stands on */
  const row = (way: readonly Vec3[], steps: readonly Vec3[], side: 1 | -1): WatchPiece[] => {
    const line = way.map((p, i): XZ & { n: XZ } => {
      const a = way[Math.max(0, i - 1)], b = way[Math.min(way.length - 1, i + 1)], d = Math.hypot(b.x - a.x, b.z - a.z), q = { x: (b.z - a.z) / d, z: (a.x - b.x) / d };
      const by = (q.x * (p.x - W.x) + q.z * (p.z - W.z) < 0 ? -1 : 1) * side, n = { x: q.x * by, z: q.z * by };
      return { x: p.x + n.x * Q.at, z: p.z + n.z * Q.at, n };
    });
    const arc = [0];
    for (let i = 1; i < line.length; i++) arc.push(arc[i - 1] + Math.hypot(line[i].x - line[i - 1].x, line[i].z - line[i - 1].z));
    const length = arc[arc.length - 1], count = Math.ceil(length / Q.pace), h = Q.thick / 2;
    return Array.from({ length: count }, (_, k): WatchPiece => {
      const s = ((k + 0.5) * length) / count, i = Math.max(1, arc.findIndex((q) => q >= s)), f = (s - arc[i - 1]) / (arc[i] - arc[i - 1]), a = line[i - 1], b = line[i];
      const x = a.x + (b.x - a.x) * f, z = a.z + (b.z - a.z) * f, he = { x: x - (a.n.x + (b.n.x - a.n.x) * f) * Q.beside, z: z - (a.n.z + (b.n.z - a.n.z) * f) * Q.beside };
      const floor = Math.max(...steps.filter((q) => Math.hypot(q.x - he.x, q.z - he.z) <= S.disc).map((q) => q.y));
      return piece(box3(r3(x - h), r3(floor < W.landings[0].y ? W.foot : floor - Q.under), r3(z - h), r3(x + h), r3(floor + Q.height), r3(z + h)));
    });
  };
  return watchV2Flights().flatMap(({ steps, line }, k) => {
    if (k === W.broken.flight) return [];
    // (the first flight's from where it is `low` over the meadow: below that a step to the side is a way down, for the ronin as well)
    const end = line[line.length - 1], out = row([...(k ? [line[0], ...steps] : steps.filter((p) => p.y >= W.ground + Q.low)), end], steps, 1);
    // the inner side from where a body fits between the treads and the shaft, up to the tread at `innerTo` (stakes beyond it shut the gallery's own people in up there); from the step before it:
    // along the shaft's ledge he would come in behind the first stake
    const open = steps.findIndex((p) => Math.hypot(p.x - W.x, p.z - W.z) - S.disc - drumAt(p.y) > Q.clear), inner = open < 0 ? [] : row(steps.slice(Math.max(0, open - 1)).filter((p) => p.y <= Q.innerTo), steps, -1);
    if (!k) return out;
    const { y, r1 } = W.landings[k - 1], edge = Math.hypot(steps[0].x - W.x, steps[0].z - W.z) + S.disc;
    // (the last landing's far end, where no flight goes on: he would run straight over it)
    const last = W.landings.length, top = W.landings[last - 1], n = Math.ceil((top.r1 - L.lastIn) / Q.pace);
    const far = k + 1 < last ? [] : Array.from({ length: n }, (_, i): WatchPiece => {
      const u = L.lastIn + ((i + 0.5) * (top.r1 - L.lastIn)) / n;
      return piece(sideBox(last, u - Q.thick / 2, u + Q.thick / 2, L.half - Q.thick, L.half, top.y, top.y + Q.height));
    });
    return [...(r1 - edge > 0.1 ? [piece(sideBox(k, edge - 0.05, r1, L.half - Q.thick, L.half, y, y + Q.height))] : []), ...out, ...inner, ...far];
  });
}

/** The strips in the lookouts' covers, and in the two ends toward the landing (the captain, 30 Dec: whoever ran out on to a lookout went over its cover and 15 m down, without a jump) */
function coverCores(): WatchPiece[] {
  const { bay: B, core: C, landing: L } = W;
  return W.landings.flatMap(({ y, r1 }, i): WatchPiece[] => {
    const k = i + 1, lip = r1 + B.deep - B.wall, v = L.half - B.wall;
    const strip = (u0: number, u1: number, v0: number, v1: number): WatchPiece => core(sideBox(k, u0, u1, v0, v1, y, y + B.cover - C.under));
    return [strip(lip + C.in0, lip + C.in1, -v, v), ...[-1, 1].flatMap((s) => [
      strip(r1 + C.in0, lip, s > 0 ? v + C.in0 : -v - C.in1, s > 0 ? v + C.in1 : -v - C.in0),
      strip(r1 + C.in0, r1 + C.in1, s > 0 ? v + C.in1 : -L.half + C.in0, s > 0 ? L.half - C.in0 : -v - C.in1),
    ])];
  });
}
/** (`openRail` like the guard, whose tag it carries: whoever aims through that looks through this as well) */
const core = (box: Box3): WatchPiece => ({ box, material: 'wood', tag: T.guard, climbable: false, openRail: true, slideTop: true });

/** Where the cornice comes in over the gallery's parapet, `parapetHold` m to either side of the north: there it is held on to and stood on */
const byCornice = ({ min, max }: Box3): boolean => min.z > W.z && Math.abs((min.x + max.x) / 2 - W.x) <= W.parapetHold;

/** THE GALLERY's PARAPET is not vaulted either (116 of 126 who ran against it went 25 m down). Its blocks shed whoever comes down on them (`slideTop`, mostly inward); where the cornice comes
 *  in they stay as they were, with a strip in their inner face or corner. */
function parapetCores(all: readonly WatchPiece[]): WatchPiece[] {
  const { core: C, parapet: Q, gallery: G } = W;
  return all.filter((p) => p.tag === T.parapet && byCornice(p.box)).map(({ box: { min, max } }): WatchPiece => {
    const long = max.x - min.x > Q.side + 0.1, west = (min.x + max.x) / 2 < W.x;
    const [x0, x1] = long ? [min.x, max.x] : west ? [max.x - C.in1, max.x - C.in0] : [min.x + C.in0, min.x + C.in1];
    return core(box3(r3(x0), G.y, r3(min.z + C.in0), r3(x1), r3(max.y - C.under), r3(min.z + C.in1)));
  });
}

/** The wheel's axle and frame, and the rock face behind the fall */
function waterworks(): WatchPiece[] {
  const { wheel: A, cliff: C } = W, { center: c } = WATCH_V2_WHEEL;
  const out: WatchPiece[] = [];
  const add = (material: Solid['material'], tag: string, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): void =>
    void out.push({ box: box3(r3(x0), r3(y0), r3(z0), r3(x1), r3(y1), r3(z1)), material, tag, climbable: false });

  const h = A.axle.half, q = A.post / 2;
  add('wood', T.axle, A.axle.x0, A.axle.x1, c.y - h, c.y + h, c.z - h, c.z + h);
  for (const x of A.bents) {
    for (const s of [-1, 1]) add('wood', T.frame, x - q, x + q, A.foot, c.y + 0.6, c.z + s * A.spread - q, c.z + s * A.spread + q);
    // (the beam the axle turns on)
    add('wood', T.frame, x - q, x + q, c.y - h - 0.4, c.y - h, c.z - A.spread + q, c.z + A.spread - q);
  }

  out.push({ box: box3(C.x0, C.foot, C.z0, C.x1, C.top, C.z1), material: 'stone', tag: T.cliff, climbable: false, slideTop: true });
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
  const all = watchV2Pieces(), guard = all.filter((p) => p.tag === T.guard), rest = all.filter((p) => p.tag !== T.guard);
  const solids = [...rest.map((p, i): Solid => ({ id: W.firstId - i, leg: W.leg, group: W.group, ...p })), ...guard.map((p, i): Solid => ({ id: W.guardFirstId - i, leg: W.leg, group: W.group, ...p }))];
  for (const s of solids) if (s.id < (s.tag === T.guard ? W.guardLastId : W.lastId) || taken.has(s.id)) throw new Error(`the watch: solid id ${s.id} is taken or past its last`);
  // (before the level's last solid, which stays the last)
  level.solids.splice(Math.max(0, level.solids.length - 1), 0, ...solids);
  replaced.push(...solids.map((s) => ({ kind: 'solid' as const, id: s.id, by: BY, added: true })));
};
