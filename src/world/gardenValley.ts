// THE VALLEY ROUND THE TEMPLE GARDEN (the user's screenshots, 2026-12-24: the mountains stood round the 169 m garden like upright boards, parallel to its
// walls, with sine-wave tops and nothing behind them; and the old temple walk was an empty snowfield). First bare form, for the pictures before and after.
//
//  PLAN     spurs and gorges (`SPURS`, `GORGES`): the mountain's foot is a distance field from the garden's walls, pushed out by the spurs, drawn back by the gorges.
//  SECTION  scree → a rock band → a snow shoulder → a band → a shoulder → a band → a broken crest.
//  DEPTH    three ranges in the one heightfield: the valley's own walls, a higher broken ridge behind them, and the massif near the grid's edge.
//
// WHAT HOLDS IT:
//  - `KEEP`: no vertex in there changes, and the mountain's foot starts outside it. Besides the brief's list the NW yard is kept (x −58 … −33, z 898 … 935: its granary, its stairs
//    and its walls stand on that ground), so the spur at x −36 comes down behind it.
//  - THE GRID'S EDGE: it ends at x ±150 and z 990, where the far fields join vertex for vertex. The edge never moves; near it the ground rises at most `EDGE_STEP` a cell.
//  - NO WAY OVER A WALL: the scree ends under the lowest coping, and the first band runs without a shoulder up to `lip`, over the coping and the 8.2 m he climbs from it.
//  - NO BLADE: `terrainRibs` (relief.ts) over every vertex changed here.
//
// TWO STEPS, because the palace ground between them paints every changed vertex plain and takes away all decor on it: `applyGardenValley` shapes the ground, first of all;
// `dressGardenValley` paints and plants it, last of all. Only with `TEMPLE_COURT_GROUND_ON`. Stretched coordinates, the palace's own heights (`northLift` raises it later).
import type { Decor, Level, TerrainData } from '../core/contract';
import { Heightfield } from '../core/terrain';
import { terrainRibs } from './relief';

type P2 = readonly [x: number, z: number];
type P3 = readonly [x: number, z: number, y: number];
type Rect = { x0: number; x1: number; z0: number; z1: number };
/** a line in plan and how wide it is at its two ends (half, m) */
type Line = { line: readonly P2[]; from: number; to: number };

/** Not one vertex in these changes */
export const GARDEN_VALLEY_KEEP: { rects: readonly (Rect & { name: string })[]; rounds: readonly { name: string; x: number; z: number; r: number }[] } = {
  rects: [
    { name: 'the garden and its walls', x0: -58, x1: 113, z0: 832, z1: 899 },
    { name: "spring's gate room", x0: 112, x1: 120, z0: 874, z1: 886 },
    { name: "winter's gate room", x0: -66, x1: -57, z0: 866, z1: 880 },
    { name: "the Shogun's forecourt, stair and hall", x0: -34, x1: 24, z0: 898, z1: 976 },
    { name: 'the south courts', x0: -150, x1: 64, z0: 780, z1: 832 },
    { name: "the palace's brook", x0: 64, x1: 112, z0: 780, z1: 832 },
    { name: "the waterfall's channel", x0: 82, x1: 88, z0: 898, z1: 912 },
    { name: 'the NW yard', x0: -58, x1: -33, z0: 898, z1: 935 },
  ],
  rounds: [] as readonly { name: string; x: number; z: number; r: number }[],
};

export const GARDEN_VALLEY = {
  /** the ground it may change; `fade`: from where to where it runs out into the old mountains in the south, what goes down `lower` m slower (the old ridge's end would stand as a blade) */
  area: { x0: -148, x1: 148, z0: 820, z1: 988 },
  fade: { east: [820, 834] as P2, west: [834, 846] as P2, lower: 24 },
  /** how far behind the walls the foot stands where neither spur nor gorge moves it */
  setback: { north: 15, east: 9, west: 8 },
  /** the west's floor, which `palaceSlope.ts` levels along the outer walls: the foot is measured from its far side (`split`: before the audience hall and before the alleys) */
  westFloor: { split: 866, south: -60, north: -67, z1: 922 },
  spurs: [
    { line: [[-40, 942], [-44, 956], [-50, 972]], from: 8, to: 17 },
    { line: [[-42, 946], [-54, 947], [-68, 950]], from: 10, to: 12 },
    { line: [[34, 904], [39, 924], [36, 944], [42, 964]], from: 7, to: 15 },
    { line: [[77, 899], [76, 916], [78, 936]], from: 10, to: 11 },
    { line: [[94, 899], [99, 918], [107, 938]], from: 11, to: 16 },
    { line: [[119, 850], [130, 846], [144, 842]], from: 6, to: 13 },
    { line: [[121, 904], [132, 910], [146, 912]], from: 6, to: 14 },
    { line: [[-71, 851], [-84, 849], [-104, 853]], from: 7, to: 14 },
    { line: [[-70, 901], [-84, 904], [-106, 912]], from: 6, to: 15 },
  ] as readonly Line[],
  /** `head`: how deep it runs in before its headwall stands (m from the walls). `floor`: it lies as high as the spring that runs out of it.
   *  Their low floors end inside the closed pockets' zones (`templeCourt.ts`), which give a strayed player back: north at z 916, east at x 136, west at x -90. Behind that they hang, out of reach */
  gorges: [
    { line: [[66, 899], [65, 918], [58, 934], [63, 956]], from: 6, to: 3, head: 15 },
    { line: [[50, 914], [52, 924], [48, 932]], from: 3.5, to: 2, head: 24 },
    { line: [[85, 914], [89, 928], [86, 948]], from: 2.5, to: 1.5, head: 34, floor: 93 },
    { line: [[113, 893], [122, 889], [134, 882]], from: 4.5, to: 3, head: 14 },
    { line: [[113, 867], [124, 867], [134, 871]], from: 4, to: 3, head: 13 },
    { line: [[-67, 874], [-82, 877], [-98, 884]], from: 7, to: 4, head: 14 },
    { line: [[-67, 920], [-82, 925], [-98, 922]], from: 6, to: 4, head: 15 },
  ] as readonly (Line & { head: number; floor?: number })[],
  /** the rock on either side of the waterfall: so high beside its channel, falling `fall` a metre, `wide` m far */
  cleft: { y: 107, fall: 1.1, wide: 7 },
  scree: { rise: 0.68, top: 75.4, walkTop: 80 },
  /** the first band's lip, over what he climbs to from the highest coping or roof beside it (8.2 m): the garden's walls are 81 and 86, by the forecourt the yard's 86.6 and the hall's 87 */
  lip: { garden: 95, court: 96 },
  /** the first shoulder is no ruler's line: how much higher than `lip` it lies (never lower: `lip` is what keeps him in), from corner to corner; the shoulders over it go with it.
   *  `east` along z, `north` along x. `ribs`: the rock runs up through the shoulders there, and no snow line crosses it */
  tilt: {
    east: [[836, 0], [844, 9], [852, 16], [861, 3], [868, 0], [877, 14], [884, 5], [891, 11], [900, 0]] as readonly P2[],
    north: [[26, 0], [34, 3], [41, 5], [47, 0], [53, 1], [57, 6], [64, 0]] as readonly P2[],
    ribs: [
      { line: [[115, 857], [128, 859], [146, 864]], from: 2.5, to: 4 },
      { line: [[121, 882], [132, 880], [146, 875]], from: 2.5, to: 3.5 },
    ] as readonly Line[],
  },
  /** THE MOUNTAIN OVER THE OLD TEMPLE WALK: staggered shoulders in place of one wedge. Each a crest (x, z, height), `flat` m wide on either side before it falls off;
   *  low ones by the wall, two or three in the middle, and a broken ridge that runs back into the massif */
  oldWalk: {
    area: { x0: 24, x1: 64, z0: 900, z1: 960 },
    shoulders: [
      { line: [[34, 908, 99], [37, 918, 101], [41, 928, 104]], flat: 3 },
      { line: [[58, 924, 99], [56, 931, 103]], flat: 2.5 },
      { line: [[38, 933, 112], [36, 943, 118]], flat: 3 },
      { line: [[49, 935, 113], [46, 944, 120]], flat: 4 },
      { line: [[60, 937, 115], [59, 944, 119]], flat: 3 },
      { line: [[33, 951, 132], [39, 947, 142], [45, 953, 134], [55, 949, 150], [65, 956, 139]], flat: 2 },
    ] as readonly { line: readonly P3[]; flat: number }[],
  },
  /** ridge lines behind: x, z, and the crest's height there */
  mid: [
    [[-146, 902, 140], [-122, 920, 157], [-106, 940, 144], [-88, 948, 162], [-68, 952, 146], [-50, 958, 153]],
    [[-120, 836, 142], [-124, 858, 158], [-114, 874, 141], [-124, 892, 152]],
    [[34, 952, 141], [48, 966, 156], [62, 960, 138], [76, 952, 160], [90, 958, 139], [104, 950, 164], [120, 944, 148], [128, 926, 160], [134, 908, 143]],
    [[133, 836, 134], [135, 852, 146], [134, 870, 131], [136, 890, 148]],
  ] as readonly (readonly P3[])[],
  /** the massif's peaks, each a cone of a few flat faces: x, z, height, and the fall of its sides */
  far: [
    [-138, 858, 168, 2.12], [-140, 888, 183, 2.17], [-140, 926, 192, 2.15], [-136, 962, 186, 2.17], [-108, 976, 197, 2.20], [-80, 977, 178, 2.15], [-58, 976, 190, 2.23],
    [40, 977, 176, 2.20], [62, 976, 194, 2.6], [84, 977, 180, 2.17], [106, 975, 203, 2.23], [130, 970, 188, 2.17], [142, 944, 182, 2.8], [143, 916, 174, 3.2], [143, 888, 176, 3.6], [143, 854, 169, 3.6],
  ] as readonly (readonly [x: number, z: number, y: number, fall: number])[],
  /** how far inside the foot the ranges behind may first stand over the valley's own wall, and how steeply they come up */
  behind: { from: 11, k: 2.8 },
  /** beside the grid's edge the ground stands at most this much a cell over it */
  edgeStep: 13,
  /** a face: this much a cell or more (50°, more than he walks on) */
  face: 2.4,
  decor: { pines: 50, rocks: 22, from: 95, slope: 38, apart: 7 },
};

export interface GardenValleyBand { vertices: number; min: number; max: number }
export interface GardenValleyRecord {
  vertices: number;
  /** vertices the no-blade pass had to lower, and blades it could not (0) */
  trimmed: number;
  blades: number;
  paintedRock: number;
  pines: number;
  boulders: number;
  bands: { foreground: GardenValleyBand; midground: GardenValleyBand; distant: GardenValleyBand };
  /** the highest place of each side's ground */
  ridges: { north: number; east: number; west: number };
}
const noBand = (): GardenValleyBand => ({ vertices: 0, min: Infinity, max: -Infinity });
const fresh = (): GardenValleyRecord => ({
  vertices: 0, trimmed: 0, blades: 0, paintedRock: 0, pines: 0, boulders: 0,
  bands: { foreground: noBand(), midground: noBand(), distant: noBand() },
  ridges: { north: -Infinity, east: -Infinity, west: -Infinity },
});
/** The last build's valley, for the tests */
export const GARDEN_VALLEY_LAST: GardenValleyRecord = fresh();
/** The vertices a level's valley changed (row-major indices), and the blades that stood before it */
export const GARDEN_VALLEY_OF = new WeakMap<Level, { changed: readonly number[]; oldBlades: ReadonlySet<number> }>();

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const mix = (a: number, b: number, u: number) => a + (b - a) * u;
const ease = (a: number, b: number, v: number) => { const u = clamp((v - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
const hash = (x: number, z: number, seed: number) => { const v = Math.sin(x * 127.1 + z * 311.7 + seed * 74.7) * 43758.5453; return v - Math.floor(v); };
/** noise with flat faces between its lattice points, 0 … 1: rock breaks along planes, a sine does not */
function facet(x: number, z: number, cell: number, seed: number): number {
  const [u, v] = [x / cell, z / cell], [i, j] = [Math.floor(u), Math.floor(v)], [a, b] = [u - i, v - j];
  const h = (p: number, q: number) => hash(i + p, j + q, seed);
  return a + b < 1 ? h(0, 0) + (h(1, 0) - h(0, 0)) * a + (h(0, 1) - h(0, 0)) * b : h(1, 1) + (h(0, 1) - h(1, 1)) * (1 - a) + (h(1, 0) - h(1, 1)) * (1 - b);
}
const outside = (r: Rect, x: number, z: number) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));
/** the nearest point of a line: how far, and how far along it (0 … 1) */
function along(line: readonly (readonly number[])[], x: number, z: number): { dist: number; at: number; k: number; u: number } {
  const best = { dist: Infinity, at: 0, k: 0, u: 0 };
  for (let k = 0; k + 1 < line.length; k++) {
    const [ax, az] = line[k], [ex, ez] = [line[k + 1][0] - ax, line[k + 1][1] - az];
    const u = clamp(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez), 0, 1), dist = Math.hypot(ax + ex * u - x, az + ez * u - z);
    if (dist < best.dist) Object.assign(best, { dist, at: (k + u) / (line.length - 1), k, u });
  }
  return best;
}
/** the height at `v` on a line of corners */
function corners(line: readonly P2[], v: number): number {
  const k = line.findIndex((q) => v <= q[0]);
  if (k <= 0) return line[k < 0 ? line.length - 1 : 0][1];
  return mix(line[k - 1][1], line[k][1], (v - line[k - 1][0]) / (line[k][0] - line[k - 1][0]));
}

/** may this vertex change? */
export function gardenValleyKept(x: number, z: number): boolean {
  const K = GARDEN_VALLEY_KEEP;
  return K.rects.some((r) => outside(r, x, z) < 1e-6) || K.rounds.some((q) => Math.hypot(x - q.x, z - q.z) <= q.r);
}

/** the ground just outside the walls that is not the mountain's: its distance, and how high the floor is there */
const [GARDEN, , , COURT, , , FALL] = GARDEN_VALLEY_KEEP.rects;
const W = GARDEN_VALLEY.westFloor;
const westEdge = (z: number) => (z < W.split ? W.south : W.north);
const WEST_FLOOR: readonly Rect[] = [{ x0: W.south, x1: -58, z0: 832, z1: W.split }, { x0: W.north, x1: -58, z0: W.split, z1: W.z1 }];
/** x 42 … 62 behind the inner wall stays under it (`TEMPLE_COURT_GROUND.stump`): scree only */
const LOW: Rect = { x0: 42, x1: 62, z0: 898, z1: 914 };

/** How far inside the mountain (m from its foot; less than 0: before it), and the scree's height there */
function foot(x: number, z: number): { s: number; scree: number; court: number } {
  const V = GARDEN_VALLEY;
  const dg = Math.min(outside(GARDEN, x, z), ...WEST_FLOOR.map((r) => outside(r, x, z)));
  const [e, n, w] = [Math.max(0, x - GARDEN.x1), Math.max(0, z - GARDEN.z1), Math.max(0, westEdge(z) - x)], sum = e + n + w || 1;
  const back = (V.setback.east * e + V.setback.north * n + V.setback.west * w) / sum;
  let raised = 0;
  let s = dg - back + 5 * (facet(x, z, 13, 3) - 0.5);
  for (const p of V.spurs) {
    const q = along(p.line, x, z);
    s = Math.max(s, mix(p.from, p.to, q.at) * (0.85 + 0.3 * facet(x, z, 9, 11)) - q.dist);
  }
  for (const g of V.gorges) {
    const q = along(g.line, x, z);
    s = Math.min(s, 1.15 * (q.dist - mix(g.from, g.to, q.at)) + 1.2 * Math.max(0, dg - g.head));
    if (g.floor && q.dist < 9) raised = g.floor + 5 * q.at;
  }
  // (what stays as it is, and the walls' own feet, keep a strip of open ground before them)
  let near = dg;
  for (const r of GARDEN_VALLEY_KEEP.rects.slice(1)) {
    // (the fall's flanks stand right beside its channel; the NW yard's and the hall's backs are against the rock already)
    if (r === FALL || r.name === 'the NW yard' || (r === COURT && (x < 0 || z > 954))) continue;
    const d = outside(r, x, z);
    s = Math.min(s, d - 2);
    near = Math.min(near, d);
  }
  for (const r of GARDEN_VALLEY_KEEP.rounds) { const d = Math.hypot(x - r.x, z - r.z) - r.r; s = Math.min(s, d - 1); near = Math.min(near, d); }
  if (outside(LOW, x, z) < 6) s = Math.min(s, outside(LOW, x, z) - 1);
  const walk = z > 915 && x > 24 && x < 64;
  const S = V.scree, scree = Math.max(raised, walk ? Math.min(78 + 0.5 * near, S.walkTop) : Math.min(68.6 + S.rise * near, S.top));
  return { s, scree, court: 1 - ease(10, 26, outside(COURT, x, z)) };
}

/** the valley's own wall: scree, three bands and the shoulders between them, up to a broken crest and a little down behind it */
function foreground(x: number, z: number): number {
  const { s, scree, court } = foot(x, z), F = GARDEN_VALLEY.cleft, side = outside(FALL, x, z);
  const flank = side < F.wide && z <= FALL.z1 + 2 ? F.y - F.fall * side - 3 * facet(x, z, 7, 25) : 0;
  return Math.max(flank, wall(x, z, s, scree, court));
}
/** how much higher the shoulders lie here, and how far the rock runs through them (0 … 1) */
function tilt(x: number, z: number): { rise: number; rib: number } {
  const T = GARDEN_VALLEY.tilt, A = GARDEN_VALLEY.oldWalk.area;
  if (x > GARDEN.x1 && z > 836 && z < 900) {
    const wander = 3 * (facet(x, z, 11, 81) - 0.5) * ease(836, 840, z) * (1 - ease(896, 900, z));
    const rib = Math.max(...T.ribs.map((r) => { const q = along(r.line, x, z), w = mix(r.from, r.to, q.at); return 1 - ease(0.6 * w, 1.4 * w, q.dist); }));
    return { rise: corners(T.east, z + wander), rib };
  }
  return { rise: x > A.x0 && x < A.x1 && z >= A.z0 && z < A.z1 ? corners(T.north, x) : 0, rib: 0 };
}
function wall(x: number, z: number, s: number, scree: number, court: number): number {
  if (s <= 0) return scree;
  const L = GARDEN_VALLEY.lip;
  const [a, b, c] = [facet(x, z, 17, 21), facet(x, z, 19, 22), facet(x, z, 15, 23)];
  const { rise: up, rib } = tilt(x, z);
  const lip = mix(L.garden, L.court, court) + 4 * a + up;
  // (each piece: how long it is, and to what height it leads)
  let y = scree, from = 0;
  const top = 111 + 25 * facet(x, z, 21, 24) + up;
  // (the first band is two, a ledge of 60 degrees between them: nobody stands on it)
  const first = Math.max(8, lip - scree) - 3.6, low = first * (0.4 + 0.2 * c);
  const pieces: [long: number, rise: number][] = [
    [2, low], [2, 3.6], [2, first - low], [6 + 4 * b, 1.8 + 2 * a],
    [2.5, 7 + 5 * c], [6 + 4 * a, 2 + 1.6 * b],
    [2.5, 7 + 6 * b], [5 + 4 * c, 2.2],
    [3, 6 + 6 * a],
  ];
  // (a rib: the three shoulders are as steep as rock)
  if (rib > 0) for (const k of [3, 5, 7]) pieces[k][1] = mix(pieces[k][1], 1.6 * pieces[k][0], rib);
  for (const [long, rise] of pieces) {
    if (s < from + long) return Math.min(y + (rise * (s - from)) / long, top);
    from += long;
    y += rise;
  }
  return Math.min(y, top) - 0.45 * (s - from);
}

/** The mountain over the old temple walk, in place of `y`. Its first band stays the wall's own, up to the lip (he does not get over it); the shoulders stand behind that */
function oldWalk(x: number, z: number, y: number): number {
  const { area: A, shoulders } = GARDEN_VALLEY.oldWalk, band = 6;
  if (x <= A.x0 || x >= A.x1 || z < A.z0 || z > A.z1) return y;
  const { s, scree, court } = foot(x, z);
  if (s <= band) return y;
  const lip = wall(x, z, band, scree, court), fan = lip + 0.6 * (s - band);
  let to = fan;
  for (const { line, flat } of shoulders) {
    const q = along(line, x, z), d = q.dist + 2.5 * (facet(x, z, 7, 82) - 0.5);
    to = Math.max(to, mix(line[q.k][2], line[q.k + 1][2], q.u) - 0.35 * clamp(d, 0, flat) - 2.3 * Math.max(0, d - flat));
  }
  // (over the lip a snow shelf, here wide and there narrow, before the next rise)
  to = Math.min(to, fan + 3.4 * Math.max(0, s - band - 1 - 8 * facet(x, z, 12, 83)));
  return mix(y, to, (1 - ease(57, A.x1, x)) * (1 - ease(950, A.z1 + 1, z)));
}

/** ground that would rise evenly, broken into beds: a shoulder, then a band. The beds dip, and no two stretches share a height */
function beds(y: number, x: number, z: number): number {
  const thick = 17, off = 0.09 * x - 0.06 * z + 9 * facet(x, z, 31, 41), v = (y + off) / thick, k = Math.floor(v), u = v - k, flat = 0.62;
  return (k + (u < flat ? (u / flat) * 0.16 : 0.16 + ((u - flat) / (1 - flat)) * 0.84)) * thick - off;
}
function midground(x: number, z: number): number {
  let y = -Infinity;
  for (const line of GARDEN_VALLEY.mid) {
    const q = along(line, x, z);
    y = Math.max(y, mix(line[q.k][2], line[q.k + 1][2], q.u) - (1.6 + 0.4 * facet(x, z, 14, 51)) * q.dist);
  }
  return beds(y + 7 * (facet(x, z, 8, 52) - 0.6), x, z);
}
function distant(x: number, z: number): number {
  let y = -Infinity;
  GARDEN_VALLEY.far.forEach(([px, pz, py, fall], i) => {
    // (five flat faces, turned another way on every peak)
    let d = 0;
    for (let k = 0; k < 5; k++) { const a = ((k + hash(i, 1, 61)) * 2 * Math.PI) / 5; d = Math.max(d, (x - px) * Math.cos(a) + (z - pz) * Math.sin(a)); }
    y = Math.max(y, py - fall * d);
  });
  return y > 138 ? beds(y, x, z) : y;
}

/** NO BLADE (`terrainRibs`): a changed vertex that stands up as one comes down to the pitch the rule allows; one beside the change that became one gets its lower neighbour raised to it */
function noBlades(level: Level): void {
  const { changed, oldBlades } = GARDEN_VALLEY_OF.get(level)!, t = level.terrain, H = t.heights, C = t.cols, cs = t.cellSize;
  const mine = new Set(changed), limit = Math.tan((60 * Math.PI) / 180) * cs, trimmed = new Set<number>();
  const blades = () => terrainRibs(level, () => false)
    .map((q) => ({ i: Math.round((q.z - t.originZ) / cs) * C + Math.round((q.x - t.originX) / cs), drop: q.drop }))
    .filter((q) => mine.has(q.i) || !oldBlades.has(q.i));
  let left = blades();
  for (let pass = 0; pass < 80 && left.length; pass++) {
    for (const { i, drop } of left) {
      if (mine.has(i)) {
        // (a diagonal's drop is given per cell: over the diagonal it is √2 times as much)
        H[i] -= drop - limit + 0.05;
        trimmed.add(i);
        continue;
      }
      for (const d of [1, C, C + 1, C - 1]) {
        const room = limit * (d === 1 || d === C ? 1 : Math.SQRT2) - 0.05, sides = [i - d, i + d];
        if (sides.some((j) => H[i] - H[j] <= room)) continue;
        const j = sides.find((q) => mine.has(q));
        if (j !== undefined) (H[j] = H[i] - room), trimmed.add(j);
      }
    }
    left = blades();
  }
  GARDEN_VALLEY_LAST.trimmed += trimmed.size;
  GARDEN_VALLEY_LAST.blades = left.length;
}

/** THE GROUND. Returns the vertices it changed (row-major indices) */
export function applyGardenValley(level: Level): readonly number[] {
  Object.assign(GARDEN_VALLEY_LAST, fresh());
  const V = GARDEN_VALLEY, A = V.area, t = level.terrain, H = t.heights, C = t.cols, cs = t.cellSize;
  const X = (i: number) => t.originX + (i % C) * cs, Z = (i: number) => t.originZ + Math.floor(i / C) * cs;
  const index = (x: number, z: number) => Math.round((z - t.originZ) / cs) * C + Math.round((x - t.originX) / cs);
  const [xEnd, zEnd] = [t.originX + (C - 1) * cs, t.originZ + (t.rows - 1) * cs];
  const oldBlades = new Set(terrainRibs(level, () => false).map((q) => index(q.x, q.z)));
  const was = Float64Array.from(H);
  const mine = new Set<number>();
  for (let z = A.z0; z <= A.z1; z += cs)
    for (let x = A.x0; x <= A.x1; x += cs) {
      if (gardenValleyKept(x, z)) continue;
      const i = index(x, z);
      // (behind the great hall the old rock is the gorge that frames it: only the sides close in)
      if (z > COURT.z1 && x > COURT.x0 && x < COURT.x1) continue;
      const ranges = [foreground(x, z), midground(x, z), distant(x, z)];
      let y = Math.max(...ranges);
      // (the walls' strip, the gorges' floors, the first band and its shoulder are the foreground's alone; the ranges behind come up from there on, `V.behind.k` a metre)
      y = Math.min(y, ranges[0] + V.behind.k * Math.max(0, foot(x, z).s - V.behind.from));
      y = oldWalk(x, z, y);
      const [ex, ez] = [Math.min(x - t.originX, xEnd - x) / cs, (zEnd - z) / cs];
      y = Math.min(y, was[index(x < 0 ? t.originX : xEnd, z)] + V.edgeStep * ex, was[index(x, zEnd)] + V.edgeStep * ez);
      const [f0, f1] = x > 0 ? V.fade.east : V.fade.west;
      y = mix(was[i], y, ease(f0, y < was[i] ? f1 + V.fade.lower : f1, z));
      if (Math.abs(y - was[i]) < 0.01) continue;
      H[i] = y;
      mine.add(i);
    }
  const changed = [...mine];
  GARDEN_VALLEY_OF.set(level, { changed, oldBlades });
  noBlades(level);
  // (the bands' heights: by the range that stands highest at each vertex)
  const L = GARDEN_VALLEY_LAST;
  for (const i of changed) {
    const [x, z] = [X(i), Z(i)], r = [foreground(x, z), midground(x, z), distant(x, z)], b = L.bands[foot(x, z).s <= 0 || H[i] <= r[0] + 1 ? 'foreground' : r[1] >= r[2] ? 'midground' : 'distant'];
    b.vertices++;
    b.min = Math.min(b.min, H[i]);
    b.max = Math.max(b.max, H[i]);
    const side = z >= 900 && x > -60 ? 'north' : x > 0 ? 'east' : 'west';
    L.ridges[side] = Math.max(L.ridges[side], H[i]);
  }
  L.vertices = changed.length;
  return changed;
}

/** the grid edges at this vertex that are faces: how much the steepest rises or falls */
function steepest(t: TerrainData, i: number): number {
  const c = i % t.cols, r = Math.floor(i / t.cols), H = t.heights;
  let m = 0;
  for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (c + dc >= 0 && c + dc < t.cols && r + dr >= 0 && r + dr < t.rows) m = Math.max(m, Math.abs(H[i + dr * t.cols + dc] - H[i]));
  return m;
}

/** two pines right under a rising face: the rock cuts away so much of their crown that they'd stand there as slim poles (treeFit.test.ts) */
const NO_ROOM = [{ x: -118.2, z: 966.5 }, { x: -136.5, z: 975.7 }];

/** THE PAINT AND THE PLANTS, on the finished ground: rock on the toe and the lip of every face, snow elsewhere; pines and boulders on the high shoulders, to look at only (no solid) */
export function dressGardenValley(level: Level): void {
  const changed = GARDEN_VALLEY_OF.get(level)?.changed;
  if (!changed?.length) return;
  noBlades(level); // (once more: `palaceSlope.ts` has levelled the floor row by row since, and a row it left stood up between two)
  const V = GARDEN_VALLEY, D = V.decor, t = level.terrain, L = GARDEN_VALLEY_LAST, hf = new Heightfield(t);
  const X = (i: number) => t.originX + (i % t.cols) * t.cellSize, Z = (i: number) => t.originZ + Math.floor(i / t.cols) * t.cellSize;
  if (t.paint)
    for (const i of changed) {
      t.paint[i] = steepest(t, i) > V.face ? 2 : 0;
      if (t.paint[i] === 2) L.paintedRock++;
    }
  // (the old temple walk's path lies under the mountain now, and its earth would be drawn up over the snow. It keeps its place in the list and its points, but no width: nothing is drawn)
  const O = V.oldWalk.area;
  level.paths = level.paths?.map((p) => (p.points.every((q) => outside(O, q.x, q.z) === 0) ? { ...p, width: 0 } : p));
  // (in an order of their own, so that they lie scattered and not row by row; the nearest ranges first get none of the others' share)
  const spots = changed
    .filter((i) => t.heights[i] >= D.from + 1 && Z(i) > 838 && Math.abs(X(i)) < 144 && Z(i) < 984)
    .map((i) => ({ x: X(i) + 1.2 * (hash(X(i), Z(i), 71) - 0.5), z: Z(i) + 1.2 * (hash(X(i), Z(i), 72) - 0.5), k: hash(X(i), Z(i), 73) }))
    .filter((p) => hf.height(p.x, p.z) >= D.from && hf.slopeDeg(p.x, p.z) <= D.slope)
    .sort((a, b) => a.k - b.k);
  const put: { x: number; z: number }[] = [];
  let id = level.decor.reduce((m, d) => Math.max(m, d.id), 0) + 1;
  for (const { x, z, k } of spots) {
    if (L.pines >= D.pines && L.boulders >= D.rocks) break;
    if (put.some((q) => Math.hypot(q.x - x, q.z - z) < D.apart)) continue;
    const pine = L.boulders >= D.rocks || (L.pines < D.pines && hash(x, z, 74) < D.pines / (D.pines + D.rocks));
    const d: Decor = { leg: 4, id: id++, kind: pine ? 'pine' : 'rock', pos: { x, y: hf.height(x, z) - (pine ? 0.15 : 0.3), z }, yaw: hash(x, z, 75) * Math.PI * 2, scale: pine ? 0.75 + 0.5 * hash(x, z, 76) : 0.9 + 0.9 * hash(x, z, 76), seed: Math.floor(k * 1e6), tag: 'garden-valley' };
    // (it keeps its number and its place in the count, so no other plant moves)
    if (!pine || !NO_ROOM.some((q) => Math.hypot(q.x - x, q.z - z) < 1)) level.decor.push(d);
    put.push({ x, z });
    if (pine) L.pines++;
    else L.boulders++;
  }
}
