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
// Built last of all, on the finished level, with ids of its own from -3500 down: no other solid gets another number or box. What grew on its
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
} as const;

/** m: the most one hold of an outside climb stands above the last. A plain jump grabs an edge up to 4.35 m (MOTOR_REACH.jump.ledgeGrab) */
export const BAND_STEP = 3.0;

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
  gallery: { r: 10, y: 77.6, thick: 0.45 },
  /** posts of the rim, `side` square, their middles on `r`; none within `gap` m of the middle of the way in from the stair */
  parapet: { r: 9.7, side: 0.4, height: 0.55, gap: 1.9 },
  well: { r: 1.5, height: 0.8 },
  posts: { n: 8, at: 6.5, r: 0.3 },
  /** stepped, each course a walkable step */
  roof: { r: 8.2, eaves: 81.2, peak: 84, courses: 8, shrink: 1 },
  /** the shaft's bands, by turns left and right of a side's middle: `deep` m out from the drum, `wide` along it, their middles `mid` m aside */
  band: { deep: 1.2, wide: 1.5, mid: 1.1, thick: 0.3 },
  /** the foothold under a lookout: a ledge from the shaft out past the lip by `out` m, `half` its width, its top `under` m less than BAND_STEP
   *  below the lookout's floor; at its end `treads` steps, `tread` m each, up to a place BAND_STEP below the top of the cover */
  ledge: { half: 0.6, out: 1.8, under: 0.1, treads: 3, tread: 0.4 },
  /** the ledge under the gallery, out past its rim: on the side where the stair comes up to a landing, beside the beam in the middle */
  rim: { y: 75.3, v0: -2.35, v1: -0.95, out: 11.6 },
  /** the block on the gallery's rim that he takes the eaves from (none in the south, where the way in is) */
  block: { u0: 9.3, u1: 10.15, half: 0.65, top: 78.9 },
} as const;

export interface WatchPiece { box: Box3; material: Solid['material']; tag: string; climbable: boolean; shape?: 'cylinder' }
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

/** The stair's flights: flight `k` ends on landing `k + 1`. `steps`: the discs' middles, `y` their tops. `line`: the middle line, for a walker */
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
    holds.push({ top: r3(W.roof.eaves + (W.roof.peak - W.roof.eaves) / W.roof.courses), from: spot(side, K.u0 + 0.25, 0), on: spot(side, W.roof.r - 0.4, 0), pieces: [] });
    return { side, holds };
  });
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
  // (square to the axes, so nearer together where the rim runs straight along one)
  for (let a = 0; a < 2 * Math.PI - 0.02; a += (Q.side * 0.95) / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))) / Q.r) {
    if (Math.cos(a - way) > 0 && Math.abs(Math.sin(a - way)) * Q.r < Q.gap) continue;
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
  const course = (R.peak - R.eaves) / R.courses;
  for (let i = 0; i < R.courses; i++) {
    const r = R.r - i * R.shrink, top = R.eaves + (i + 1) * course;
    add(round(W.x, W.z, r, top - course, top), 'roof', T.roof, 'cylinder');
    if (r > 5) footing(r, top, 'roof');
  }
  // (last, so that every other piece keeps its id)
  for (const { holds } of watchV2Climbs()) for (const h of holds) out.push(...h.pieces);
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
