// Finds drawn surfaces that lie (almost) in the same plane: the geometry half of the shimmer guard (shimmerScene.test.ts).
// Two such surfaces get nearly the same depth, so which one wins changes from pixel to pixel and from frame to frame:
// they flicker as the camera moves (z-fighting). Pure arithmetic on a list of triangles, no three.js.
//
// How: every triangle is entered in the 2 m grid cells its plane passes through, one list per cell and per direction it
// faces. Only triangles of one list are compared, and only while their extents along the facing axis touch.

/** World-space triangles, 9 floats each. `both[i]` is 1 when triangle i is drawn from both sides. */
export interface Soup {
  xyz: Float32Array;
  both: Uint8Array;
}

/** Two triangles that lie in nearly the same plane and face the same way. `a` is the one the pair is measured on: chosen by
 *  size and position (isMeasuredOn), so everything here but the two indices is the same in whatever order they are listed. */
export interface Overlap {
  a: number;
  b: number;
  /** m² of `a` with `b` less than GAP away */
  area: number;
  /** the part of `area` with `b` less than TIGHT away: this flickers from any distance */
  tight: number;
  /** centre of the shared area, on `a` */
  x: number;
  y: number;
  z: number;
  /** the side it is seen from */
  nx: number;
  ny: number;
  nz: number;
  /** corners of the shared area, on `a`: x, y, z, x, y, z, … Only when `area` is at least the size asked for */
  outline?: number[];
}

/** m: surfaces closer than this can flicker at the distances a player sees them from. */
export const GAP = 0.015;
/** m: closer than this counts as the same plane. */
export const TIGHT = 0.001;
/** Planes at a larger angle than 5 degrees only cross; they do not lie on each other. */
const MIN_COS = Math.cos((5 * Math.PI) / 180);

/** m: edge of a grid cell. */
const CELL = 2;
/** m: half a cell's diagonal (√3 / 2, rounded up), widened by GAP: a plane farther than this from the centre misses it. */
const CELL_REACH = CELL * 0.8661 + GAP;
/** A normal between two axes is listed under both, so that two planes 5 degrees apart always share one list. */
const NEARLY_DOMINANT = 0.85;
const BUCKETS = 1 << 22;
/** Areas that differ by less than this part are equal: the same triangle computed from another corner differs that little. */
const SAME_SIZE = 1e-9;

/** The triangles with their planes: normal x, y, z and distance from the origin, 4 numbers each. */
interface Faces extends Soup {
  planes: Float64Array;
  /** twice the area, m² */
  sizes: Float64Array;
  /** 0: too small to share the minimum area with anything */
  usable: Uint8Array;
}

/** Triangle indices sorted by bucket: bucket h holds items[starts[h]] … items[starts[h + 1] - 1]. */
interface Buckets {
  starts: Int32Array;
  items: Int32Array;
}

/**
 * Every pair of triangles that lies less than GAP apart over at least `minArea` m², each pair once. The pairs go to
 * `onPair` when it is given (a whole level has too many to keep), otherwise into the returned list. Pairs that share at
 * least `outlineFrom` m² also carry their outline.
 */
export function coplanar(soup: Soup, minArea = 1e-4, onPair?: (overlap: Overlap) => void, outlineFrom = Infinity): Overlap[] {
  const found: Overlap[] = [];
  const report = onPair ?? ((overlap: Overlap) => void found.push(overlap));
  const faces = withPlanes(soup, minArea);
  const { starts, items } = fillBuckets(faces);
  const reported = new Set<number>(); // large triangles meet in several cells
  const compare = (i: number, j: number): void => {
    const overlap = overlapOf(faces, i, j, minArea, outlineFrom);
    if (!overlap) return;
    // (which of the two is `a` never changes, so one key is enough)
    const key = overlap.a * soup.both.length + overlap.b;
    if (reported.has(key)) return;
    reported.add(key);
    report(overlap);
  };
  let axis = 0;
  const byLowEnd = (i: number, j: number): number => low(soup.xyz, i, axis) - low(soup.xyz, j, axis);
  for (let h = 0; h < BUCKETS; h++) {
    if (starts[h + 1] - starts[h] < 2) continue;
    const bucket = items.subarray(starts[h], starts[h + 1]);
    axis = dominantAxis(faces.planes, bucket[0] * 4);
    bucket.sort(byLowEnd);
    sweep(soup.xyz, bucket, axis, compare);
  }
  return found;
}

/** Compare the triangles of one bucket (sorted by their low end) whose extents along `axis` come within GAP. */
function sweep(xyz: Float32Array, bucket: Int32Array, axis: number, compare: (i: number, j: number) => void): void {
  for (let i = 0; i < bucket.length; i++) {
    const top = high(xyz, bucket[i], axis) + GAP;
    for (let j = i + 1; j < bucket.length && low(xyz, bucket[j], axis) <= top; j++) {
      // (two cells whose hashes collide can list one triangle twice)
      if (bucket[i] !== bucket[j]) compare(bucket[i], bucket[j]);
    }
  }
}

function withPlanes(soup: Soup, minArea: number): Faces {
  const { xyz, both } = soup;
  const planes = new Float64Array(both.length * 4);
  const sizes = new Float64Array(both.length);
  const usable = new Uint8Array(both.length);
  for (let i = 0; i < both.length; i++) {
    const k = i * 9;
    const ax = xyz[k];
    const ay = xyz[k + 1];
    const az = xyz[k + 2];
    const ux = xyz[k + 3] - ax;
    const uy = xyz[k + 4] - ay;
    const uz = xyz[k + 5] - az;
    const vx = xyz[k + 6] - ax;
    const vy = xyz[k + 7] - ay;
    const vz = xyz[k + 8] - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const twiceArea = Math.hypot(nx, ny, nz);
    if (!(twiceArea > 2 * minArea)) continue; // (also drops NaN)
    const p = i * 4;
    planes[p] = nx / twiceArea;
    planes[p + 1] = ny / twiceArea;
    planes[p + 2] = nz / twiceArea;
    planes[p + 3] = planes[p] * ax + planes[p + 1] * ay + planes[p + 2] * az;
    sizes[i] = twiceArea;
    usable[i] = 1;
  }
  return { xyz, both, planes, sizes, usable };
}

/** Counting sort: count each bucket's triangles, then place them, so the lists need two flat arrays only. */
function fillBuckets(faces: Faces): Buckets {
  const starts = new Int32Array(BUCKETS + 1);
  forEachBucket(faces, (bucket) => void starts[bucket + 1]++);
  for (let h = 0; h < BUCKETS; h++) starts[h + 1] += starts[h];
  const next = starts.slice(0, BUCKETS);
  const items = new Int32Array(starts[BUCKETS]);
  forEachBucket(faces, (bucket, face) => void (items[next[bucket]++] = face));
  return { starts, items };
}

function forEachBucket(faces: Faces, visit: (bucket: number, face: number) => void): void {
  const { xyz, planes, usable } = faces;
  for (let i = 0; i < usable.length; i++) {
    if (!usable[i]) continue;
    const x1 = lastCell(xyz, i, 0);
    const y1 = lastCell(xyz, i, 1);
    const z1 = lastCell(xyz, i, 2);
    for (let x = firstCell(xyz, i, 0); x <= x1; x++)
      for (let y = firstCell(xyz, i, 1); y <= y1; y++)
        for (let z = firstCell(xyz, i, 2); z <= z1; z++) if (planeMeetsCell(planes, i * 4, x, y, z)) visitFacings(faces, i, x, y, z, visit);
  }
}

/** One bucket per axis the triangle (nearly) faces, and per direction along it: both directions when it is two-sided. */
function visitFacings(faces: Faces, i: number, x: number, y: number, z: number, visit: (bucket: number, face: number) => void): void {
  const { planes, both } = faces;
  const p = i * 4;
  const least = Math.max(Math.abs(planes[p]), Math.abs(planes[p + 1]), Math.abs(planes[p + 2])) * NEARLY_DOMINANT;
  for (let axis = 0; axis < 3; axis++) {
    const along = planes[p + axis];
    if (Math.abs(along) < least) continue;
    if (both[i] || along <= 0) visit(bucketOf(x, y, z, axis * 2), i);
    if (both[i] || along > 0) visit(bucketOf(x, y, z, axis * 2 + 1), i);
  }
}

function bucketOf(x: number, y: number, z: number, facing: number): number {
  const hash = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791) ^ Math.imul(facing + 1, 49979693);
  return hash & (BUCKETS - 1);
}

function planeMeetsCell(planes: Float64Array, p: number, x: number, y: number, z: number): boolean {
  const centre = (planes[p] * (x + 0.5) + planes[p + 1] * (y + 0.5) + planes[p + 2] * (z + 0.5)) * CELL;
  return Math.abs(centre - planes[p + 3]) <= CELL_REACH;
}

const firstCell = (xyz: Float32Array, i: number, axis: number): number => Math.floor((low(xyz, i, axis) - GAP) / CELL);
const lastCell = (xyz: Float32Array, i: number, axis: number): number => Math.floor((high(xyz, i, axis) + GAP) / CELL);

function low(xyz: Float32Array, i: number, axis: number): number {
  const k = i * 9 + axis;
  return Math.min(xyz[k], xyz[k + 3], xyz[k + 6]);
}

function high(xyz: Float32Array, i: number, axis: number): number {
  const k = i * 9 + axis;
  return Math.max(xyz[k], xyz[k + 3], xyz[k + 6]);
}

/** The axis (0, 1, 2) the plane at `p` faces most. */
function dominantAxis(planes: Float64Array, p: number): number {
  const x = Math.abs(planes[p]);
  const y = Math.abs(planes[p + 1]);
  const z = Math.abs(planes[p + 2]);
  if (x >= y && x >= z) return 0;
  return y >= z ? 1 : 2;
}

/** Is the pair measured on triangle `i`, not on `j`? The smaller one is taken; of two equal ones the one with the smaller
 *  corners, whichever corner each starts with. Called for every candidate pair: no allocation. */
function isMeasuredOn({ xyz, sizes }: Faces, i: number, j: number): boolean {
  const difference = sizes[i] - sizes[j];
  if (Math.abs(difference) > SAME_SIZE * (sizes[i] + sizes[j])) return difference < 0;
  for (let rank = 0; rank < 3; rank++) {
    const order = compareCorners(xyz, cornerOfRank(xyz, i, rank), cornerOfRank(xyz, j, rank));
    if (order !== 0) return order < 0;
  }
  // the same three corners: compare them as they are listed, which also tells the two windings apart
  for (let k = 0; k < 9; k += 3) {
    const order = compareCorners(xyz, i * 9 + k, j * 9 + k);
    if (order !== 0) return order < 0;
  }
  return i < j; // (identical: both give the same result)
}

/** Below 0 when the corner at `p` comes before the one at `q`: by x, then y, then z. */
function compareCorners(xyz: Float32Array, p: number, q: number): number {
  return xyz[p] - xyz[q] || xyz[p + 1] - xyz[q + 1] || xyz[p + 2] - xyz[q + 2];
}

/** Where the first (rank 0), second or last corner of triangle `i` stands in `xyz`, in the order of compareCorners. */
function cornerOfRank(xyz: Float32Array, i: number, rank: number): number {
  const p = i * 9;
  const q = p + 3;
  const r = p + 6;
  const lower = compareCorners(xyz, p, q) < 0 ? p : q;
  const upper = p + q - lower;
  const first = compareCorners(xyz, r, lower) < 0 ? r : lower;
  if (rank === 0) return first;
  const last = compareCorners(xyz, r, upper) < 0 ? upper : r;
  return rank === 2 ? last : p + q + r - first - last;
}

/** What triangles `i` and `j` share, or null. Works in the plane of one of them, `a`, seen along its dominant axis: 2D
 *  coordinates (u, v). */
function overlapOf(faces: Faces, i: number, j: number, minArea: number, outlineFrom: number): Overlap | null {
  const { xyz, both, planes } = faces;
  const cos = planes[i * 4] * planes[j * 4] + planes[i * 4 + 1] * planes[j * 4 + 1] + planes[i * 4 + 2] * planes[j * 4 + 2];
  if (Math.abs(cos) < MIN_COS || (cos < 0 && !both[i] && !both[j])) return null;
  const a = isMeasuredOn(faces, i, j) ? i : j;
  const b = a === i ? j : i;
  const pa = a * 4;
  const pb = b * 4;
  const axis = dominantAxis(planes, pa);
  const u = (axis + 1) % 3;
  const v = (axis + 2) % 3;
  if (apart(xyz, a, b, u) || apart(xyz, a, b, v)) return null;

  // b's height over a's plane, along a's normal, is hu * u + hv * v + h0: linear, so "less than GAP away" is a straight
  // band and clips exactly
  const na = planes[pa + axis];
  const nb = planes[pb + axis];
  const hu = na * (planes[pa + u] / na - planes[pb + u] / nb);
  const hv = na * (planes[pa + v] / na - planes[pb + v] / nb);
  const h0 = na * (planes[pb + 3] / nb - planes[pa + 3] / na);
  if (outOfReach(xyz, b, u, v, hu, hv, h0)) return null;

  const shared = clipToTriangle(cornersOf(xyz, b, u, v), cornersOf(xyz, a, u, v));
  const near = clipToBand(shared, hu, hv, h0, GAP);
  if (near.length < 6) return null;
  const area = polygonArea(near) / Math.abs(na); // (the view along the axis shortens a slope)
  if (area < minArea) return null;
  const same = clipToBand(shared, hu, hv, h0, TIGHT);

  const centre = ontoPlane(middleOf(near), planes, pa, axis);
  const side = seenFrom(both[a] === 1, both[b] === 1, cos < 0, planes[pa + 1]);
  const overlap: Overlap = {
    a,
    b,
    area,
    tight: same.length < 6 ? 0 : polygonArea(same) / Math.abs(na),
    x: centre[0],
    y: centre[1],
    z: centre[2],
    nx: planes[pa] * side,
    ny: planes[pa + 1] * side,
    nz: planes[pa + 2] * side,
  };
  if (area >= outlineFrom) overlap.outline = ontoPlane(near, planes, pa, axis);
  return overlap;
}

/** The world coordinates (x, y, z, x, y, z, …) of 2D points on the plane at `p`, seen along `axis`. */
function ontoPlane(points: number[], planes: Float64Array, p: number, axis: number): number[] {
  const u = (axis + 1) % 3;
  const v = (axis + 2) % 3;
  const world = new Array<number>((points.length / 2) * 3);
  for (let i = 0, k = 0; i < points.length; i += 2, k += 3) {
    world[k + u] = points[i];
    world[k + v] = points[i + 1];
    world[k + axis] = (planes[p + 3] - planes[p + u] * points[i] - planes[p + v] * points[i + 1]) / planes[p + axis];
  }
  return world;
}

/** 1 when the pair is seen from the side `a`'s normal points to, -1 from the other. A one-sided surface decides it; two
 *  two-sided ones are seen from above (a steep pair has no clear above and gets the side of `a`, however that is wound). */
function seenFrom(bothA: boolean, bothB: boolean, opposed: boolean, ny: number): 1 | -1 {
  if (!bothA) return 1;
  if (!bothB) return opposed ? -1 : 1;
  return ny < -0.5 ? -1 : 1;
}

/** Do the extents of the two triangles along `axis` at most touch? */
function apart(xyz: Float32Array, a: number, b: number, axis: number): boolean {
  return low(xyz, a, axis) >= high(xyz, b, axis) || low(xyz, b, axis) >= high(xyz, a, axis);
}

/** Are all three corners of `b` more than GAP away on one side? Then all of it is: saves the clipping. */
function outOfReach(xyz: Float32Array, b: number, u: number, v: number, hu: number, hv: number, h0: number): boolean {
  let above = 0;
  let below = 0;
  for (let k = b * 9; k < b * 9 + 9; k += 3) {
    const height = hu * xyz[k + u] + hv * xyz[k + v] + h0;
    if (height > GAP) above++;
    else if (height < -GAP) below++;
  }
  return above === 3 || below === 3;
}

// 2D polygons are flat lists: u0, v0, u1, v1, …

function cornersOf(xyz: Float32Array, i: number, u: number, v: number): number[] {
  const k = i * 9;
  return [xyz[k + u], xyz[k + v], xyz[k + 3 + u], xyz[k + 3 + v], xyz[k + 6 + u], xyz[k + 6 + v]];
}

/** The part of `polygon` where a * u + b * v + c >= 0 (Sutherland-Hodgman). */
function clip(polygon: number[], a: number, b: number, c: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < polygon.length; i += 2) {
    const j = (i + 2) % polygon.length;
    const here = a * polygon[i] + b * polygon[i + 1] + c;
    const there = a * polygon[j] + b * polygon[j + 1] + c;
    if (here >= 0) out.push(polygon[i], polygon[i + 1]);
    if (here >= 0 !== there >= 0) {
      const t = here / (here - there);
      out.push(polygon[i] + t * (polygon[j] - polygon[i]), polygon[i + 1] + t * (polygon[j + 1] - polygon[i + 1]));
    }
  }
  return out;
}

function clipToTriangle(polygon: number[], t: number[]): number[] {
  const winding = Math.sign((t[2] - t[0]) * (t[5] - t[1]) - (t[4] - t[0]) * (t[3] - t[1]));
  let out = polygon;
  for (let e = 0; e < 6 && out.length; e += 2) {
    const f = (e + 2) % 6;
    const du = t[f] - t[e];
    const dv = t[f + 1] - t[e + 1];
    out = clip(out, -dv * winding, du * winding, (dv * t[e] - du * t[e + 1]) * winding);
  }
  return out;
}

/** The part of `polygon` where the height hu * u + hv * v + h0 lies within ±reach. */
function clipToBand(polygon: number[], hu: number, hv: number, h0: number, reach: number): number[] {
  return clip(clip(polygon, hu, hv, h0 + reach), -hu, -hv, reach - h0);
}

function polygonArea(polygon: number[]): number {
  let twice = 0;
  for (let i = 0; i < polygon.length; i += 2) {
    const j = (i + 2) % polygon.length;
    twice += polygon[i] * polygon[j + 1] - polygon[j] * polygon[i + 1];
  }
  return Math.abs(twice) / 2;
}

function middleOf(polygon: number[]): [number, number] {
  let u = 0;
  let v = 0;
  for (let i = 0; i < polygon.length; i += 2) {
    u += polygon[i];
    v += polygon[i + 1];
  }
  const corners = polygon.length / 2;
  return [u / corners, v / corners];
}
