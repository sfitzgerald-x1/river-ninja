import * as T from 'three';
import type { Level, Solid } from '../../core/contract';
import { Rng, type Box3 } from '../../core/math';
import type { Heightfield } from '../../core/terrain';
import { loadAtlas } from './atlas';
import { partitionGates } from './villageGates';
import { courseHeight, damp, riverLintel, stone as stones } from './kingWall';

type Point = [number, number, number];
type Pair = [number, number];
interface Opening {
  water: boolean;
  bar: Box3;
  walls: Solid[];
  foot: number;
  abutment?: { lintel: Box3; terrain: Heightfield };
}

/** Only the fixed ironwork is a solid. Find the moving grille under its
 * own lintel, irrespective of the order or numbering of the other courts. */
export function sakuraOpenings(level: Pick<Level, 'solids' | 'barredGates'>, terrain: Heightfield) {
  const pieces = level.solids.filter(
    (s) =>
      s.tag === 'sakura-toll-wall' ||
      s.tag === 'sakura-water-wall' ||
      s.tag === 'sakura-water-grate' ||
      s.tag === 'sakura-gate-rock',
  );
  if (!pieces.length) return;
  const openings: Opening[] = [],
    handled = new Set<Solid>();
  for (const water of [false, true]) {
    const walls = pieces.filter((s) => s.tag === (water ? 'sakura-water-wall' : 'sakura-toll-wall'));
    if (!walls.length) continue;
    const depth = water ? 'z' : 'x',
      span = water ? 'x' : 'z';
    const header = walls.reduce((a, b) => (a.box.min.y > b.box.min.y ? a : b)).box;
    const below = (b: Box3) =>
      Math.abs(b.max.y - header.min.y) < 0.001 &&
      b.min[depth] >= header.min[depth] &&
      b.max[depth] <= header.max[depth] &&
      Math.abs(b.min[span] - header.min[span]) < 0.001 &&
      Math.abs(b.max[span] - header.max[span]) < 0.001;
    const fixed = water ? pieces.find((s) => s.tag === 'sakura-water-grate' && below(s.box)) : undefined;
    const bar = water
      ? fixed?.box
      : level.barredGates?.find((g) => g.bar.length === 1 && (!g.look || g.look === 'portcullis') && below(g.bar[0]))
          ?.bar[0];
    if (!bar) continue;
    if (fixed) handled.add(fixed);
    for (const s of pieces)
      if (s.tag === 'sakura-gate-rock' && s.box.min[depth] === header.min[depth] && s.box.max[depth] === header.max[depth])
        walls.push(s);
    for (const s of walls) handled.add(s);
    // The collision box is sunk into the road; only the visible height
    // matters to the braces, lock and spikes. Never edit the authored box.
    const grade = terrain.height((bar.min.x + bar.max.x) / 2, (bar.min.z + bar.max.z) / 2);
    const foot = water ? bar.min.y : Math.max(bar.min.y, Math.min(grade - 0.08, bar.max.y - 1));
    const lintel = water && riverLintel(level.solids, bar);
    openings.push({ water, bar, foot, walls, abutment: lintel ? { lintel, terrain } : undefined });
  }
  if (!openings.length) return;
  return { openings, handled, toll: openings.find((o) => !o.water) };
}

/** The two village gates have their own motion. Palace records always
 * specify a look; the default grille is authored under the toll lintel.
 * Leave unclaimed records out of both batches, and observable in tests. */
export function gateLayout(level: Pick<Level, 'solids' | 'barredGates'>, terrain: Heightfield) {
  const { village, palace } = partitionGates(level.barredGates ?? []);
  const sakura = sakuraOpenings({ solids: level.solids, barredGates: [...palace] }, terrain);
  const court = palace.filter(
    (g) =>
      (!g.shutsBehind || (g.shutsAtAlarm && g.look === 'doors')) &&
      g.bar.length > 0 &&
      (g.bar[0] === sakura?.toll?.bar ||
        g.look === 'portcullis' ||
        g.look === 'doors' ||
        g.look === 'barricade' ||
        g.look === 'drawbridge'),
  );
  return { village, court, sakura, unclaimed: palace.filter((g) => !court.includes(g)) };
}

const sides = [-1, 1],
  pi = Math.PI,
  iron = '#28232a',
  brass = '#dd9a57';
const cube = new T.BoxGeometry(),
  ring = new T.TorusGeometry(1, 0.19, 4, 8),
  petal = new T.SphereGeometry(1, 4, 2);
const cobble = new T.IcosahedronGeometry(1);
// One static batch for the two mouths of the same ridge. +Z in this
// frame faces the approach, local X spans the opening. The back gets
// dressed too: both faces are visible from the far side of the bridge.
export function gateGeometry(openings: readonly Opening[]) {
  const P: number[] = [],
    C: number[] = [],
    U: number[] = [],
    I: number[] = [],
    rng = new Rng(113),
    R = (a: number, b: number) => rng.range(a, b),
    pick = <A>(a: A[]) => rng.pick(a),
    c = new T.Color();
  let X: number,
    Z: number,
    water: boolean,
    side = 1,
    depth = 1.5;
  function pt(x: number, y: number, z: number, col: string, shade = 1, im = -1, u = 0, v = 0) {
    z *= side;
    if (water) P.push(X - x, y, Z - z);
    else P.push(X + z, y, Z - x);
    c.set(col);
    C.push(c.r * shade, c.g * shade, c.b * shade);
    if (im === 12) U.push((1536 + u * 512) / 2048, 1 - (v * 1520) / 2048);
    else if (im < 0) U.push(0.93, 0.064);
    else U.push(((im % 3) * 512 + 8 + u * 496) / 2048, 1 - (Math.floor(im / 3) * 512 + 8 + v * 496) / 2048);
  }
  function shape(
    g: T.BufferGeometry,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    col: string,
    rz = 0,
    ry = 0,
    im = -1,
    rx = 0,
  ) {
    const m = new T.Matrix4()
      .makeRotationFromEuler(new T.Euler(rx, ry, rz, 'ZXY'))
      .scale(new T.Vector3(w, h, d))
      .setPosition(x, y, z);
    const { position: p, normal: n, uv } = g.attributes,
      q = new T.Vector3(),
      a = new T.Vector3(),
      off = P.length / 3;
    for (let i = 0; i < p.count; i++) {
      q.fromBufferAttribute(p, i).applyMatrix4(m);
      a.fromBufferAttribute(n, i).transformDirection(m);
      pt(q.x, q.y, q.z, col, 0.8 + a.y * 0.33 - a.x * 0.16 + a.z * 0.12, im, uv.getX(i), 1 - uv.getY(i));
    }
    if (g.index) for (const i of g.index.array) I.push(i + off);
    else for (let i = 0; i < p.count; i++) I.push(i + off);
  }
  const box = shape.bind(null, cube);
  function quad(a: Point, b: Point, c: Point, d: Point, col: string, light: number, im = -1) {
    const k = P.length / 3;
    pt(...a, col, light, im, 0, 1);
    pt(...b, col, light, im, 1, 1);
    pt(...c, col, light, im, 1, 0);
    pt(...d, col, light, im, 0, 0);
    I.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  function ashlar(x: number, y: number, w: number, h: number, z: number, col: string) {
    const cx = x + w * 0.5,
      cy = y + h * 0.5,
      clip = Math.min(0.17, w * 0.22, h * 0.28),
      face = pick([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    const pts: Pair[] = [
      [x + R(0.02, clip), y],
      [x + w - R(0.03, clip), y + 0.006],
      [x + w, y + R(0.04, clip)],
      [x + w, y + h - R(0.02, clip)],
      [x + w - R(0.02, clip), y + h],
      [x + R(0.02, clip), y + h],
      [x, y + h - R(0.03, clip)],
      [x, y + R(0.03, clip)],
    ];
    const rim: Point[] = pts.map(([u, v]) => [cx + (u - cx) * 0.93, cy + (v - cy) * 0.9, z + R(0.024, 0.061)]);
    const k = P.length / 3;
    for (const [u, v, t] of rim) pt(u, v, t, col, 0.79 + (0.19 * (v - y)) / h, face, (u - x) / w, 1 - (v - y) / h);
    for (let i = 1; i < 7; i++) I.push(k, k + i, k + i + 1);
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      quad(
        [...pts[i], z - 0.06],
        [...pts[j], z - 0.06],
        rim[j],
        rim[i],
        col,
        [0.32, 0.36, 0.49, 0.68, 1, 0.87, 0.72, 0.49][i],
        face,
      );
    }
  }
  const courses = (height: number) => Math.max(1, Math.round(height / 0.79));
  function rockfield(a: number, b: number, y: number, end: number, deep: number) {
    const n = courses(end - y),
      step = (end - y) / n;
    for (let i = 0; i < n; i++) {
      let left = a;
      while (left < b - 0.05) {
        let w = R(0.82, 2.22);
        if (b - left - w < 0.54) w = b - left;
        const stain = water && y + i * step < 5.3;
        ashlar(
          left + 0.014,
          y + i * step + 0.018,
          w - 0.028,
          step - 0.027,
          deep + R(-0.018, 0.031),
          stain ? pick(['#646456', '#77776a', '#616563']) : pick(stones),
        );
        left += w;
      }
    }
  }
  // Broad, leaning fault planes, irrespective of the rectangular solids behind them.
  function cliff(left: number, right: number, floor: number, crest: number) {
    // Shade the rock flanking the channel like the bank. A pale sliver
    // between the right jamb and the ground looks like daylight.
    const faces = water && (left >= 0 || right <= 0)
      ? ['#576457', '#616b5e', '#47544f', '#565f52', '#4b5b52', '#576259']
      : ['#87919a', '#8e989e', '#75828b', '#87939d', '#818b92', '#84919c'];
    const n = Math.ceil((right - left) / 1.25),
      rows = Math.ceil((crest - floor) / 1.47),
      map: Point[][] = [];
    for (let j = 0; j <= rows; j++) {
      const row: Point[] = [];
      map.push(row);
      for (let i = 0; i <= n; i++) {
        const f = i / n,
          g = j / rows,
          u = left + (right - left) * f,
          v = floor + (crest - floor) * g;
        const x = u + (i && i < n ? R(-0.23, 0.23) + 0.32 * Math.sin(1.3 * u + v * 0.56) : 0),
          y = v + (j && j < rows ? R(-0.52, 0.5) + 0.2 * Math.sin(u * 0.73) : 0);
        const lobe = Math.cos(x * 2.6 - 0.62 * y) + 0.54 * Math.sin(x * 4.1 - 0.52 * y);
        row.push([x, y, depth + 0.055 + 0.049 * lobe + R(-0.023, 0.032)]);
      }
    }
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < n; i++) {
        const a = map[j][i],
          b = map[j][i + 1],
          d = map[j + 1][i],
          c = map[j + 1][i + 1],
          im = pick([1, 3, 4, 6, 7, 8]);
        const face = pick(faces);
        function tri(A: Point, B: Point, C: Point, p: Pair, q: Pair, r: Pair) {
          const k = P.length / 3,
            shade = 0.92 + 0.66 * (B[2] - A[2]) - 0.45 * (C[2] - A[2]);
          pt(...A, face, shade, im, ...p);
          pt(...B, face, shade, im, ...q);
          pt(...C, face, shade, im, ...r);
          I.push(k, k + 1, k + 2);
        }
        tri(a, b, c, [0, 1], [1, 1], [1, 0]);
        tri(c, d, a, [1, 0], [0, 0], [0, 1]);
      }
  }
  function pennant(x: number, y: number, z: number, w: number, h: number, tilt = 0) {
    const start = P.length / 3,
      cols = 11,
      rows = 18;
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= cols; i++) {
        const u = i / cols,
          v = j / rows;
        pt(
          x + w * (u - 0.5) + tilt * v * v,
          y - v * h + 0.047 * Math.cos(7 * u + 3 * v) * v,
          z + 0.09 * Math.sin(u * 15 + v * 5) + 0.07 * v,
          '#fff',
          0.88 + 0.14 * Math.cos(15 * u + v * 5),
          12,
          u,
          v,
        );
        if (i && j) {
          let n = start + j * (cols + 1) + i;
          I.push(n, n - 1, n - cols - 2, n, n - cols - 2, n - cols - 1);
        }
      }
    box(x, y + 0.01, z, w + 0.4, 0.096, 0.09, brass);
    for (const s of sides) box(x + s * 0.4 * w, y + 0.101, z, 0.072, 0.29, 0.084, iron);
  }
  function strand(x1: number, y1: number, x2: number, y2: number, z: number, bow: number, chain = false) {
    const n = Math.ceil(Math.hypot(x2 - x1, y2 - y1) / (chain ? 0.173 : 0.116));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n,
        x = x1 + (x2 - x1) * t,
        y = y1 + (y2 - y1) * t - 4 * bow * t * (1 - t),
        a = Math.atan2(y2 - y1 - 4 * bow * (1 - 2 * t), x2 - x1);
      if (chain) shape(ring, x, y, z, 0.126, 0.071, 0.114, i % 2 ? '#241e22' : '#514642', a, 0, -1, i % 2 ? 1.12 : 0);
      else box(x, y, z, 0.16, 0.068, 0.068, i % 2 ? '#90623d' : '#be8a52', a);
    }
  }
  function petals(x: number, y: number, z: number, range: number, n: number) {
    for (let i = 0; i < n; i++)
      shape(
        petal,
        x + R(-range, range),
        y + R(-0.02, 0.07),
        z + R(-0.05, 0.05),
        R(0.035, 0.088),
        0.022,
        0.046,
        pick(['#ffb5b6', '#f4919d', '#ffe3d9', '#df8393']),
        R(-0.85, 0.85),
        R(-1, 1),
      );
  }
  // The gate is twice as thick as the curtain. Bond the wider courses back
  // into the wall at staggered joints and slope the last row into the lintel.
  // The inside ends sit behind the ring of arch stones, not across the bars.
  function abutments({ lintel, terrain }: NonNullable<Opening['abutment']>, r: number, top: number, bottom: number) {
    const cap = lintel.min.y, step = courseHeight(cap, lintel.max.y);
    const wing = (lintel.max.x - lintel.min.x) / 2, back = (lintel.max.z - lintel.min.z) / 2;
    const rise = 2.05, spring = top - rise;
    // Tangents to the inner ellipse keep the corner of each stone buried
    // in the ring even near the keystone, where the curve turns sharply.
    const cutoff = (y: number, mid: number) => {
      if (mid >= top) return 0;
      const k = Math.max(0, (mid - spring) / rise);
      return Math.max(0, r * (1 - k * (y - spring) / rise) / Math.sqrt(1 - k * k));
    };
    for (side of sides) for (const s of sides) {
      for (let row = 0; cap - row * step > bottom; row++) {
        const hi = cap - row * step, lo = Math.max(bottom, hi - step);
        const edge = wing + (row % 2 ? 0.33 : 0.87) + R(-0.14, 0.14);
        const mid = (hi + lo) / 2;
        const from = cutoff(lo, mid), to = cutoff(hi, mid);
        const inner = (y: number) => from + (to - from) * (y - lo) / (hi - lo);
        const face = (x: number, y: number, relief: number): Point => {
          const taper = Math.max(0, (x - wing + 0.22) / (edge - wing + 0.22), 1 - (cap - y) / step);
          return [s * x, y, depth - (depth - back + 0.025) * taper + relief];
        };
        for (let x = from; x < edge; ) {
          let end = x + R(1.06, 1.83);
          if (x >= wing - 0.2) end = edge;
          else if (end > wing - 0.75) end = wing - 0.2;
          const point = (left: boolean, y: number, margin: number, relief: number) =>
            face(left ? (x === from ? inner(y) : x) + margin : end - margin, y, relief);
          const grade = terrain.height(X - s * (x + end) / 2, Z - side * depth);
          const wet = lo < grade + R(0.65, 1.55), col = pick(wet ? damp : stones);
          const tile = wet ? rng.int(6, 8) : rng.int(0, 5), shade = side > 0 ? 0.77 : 0.86;
          const h = R(0.017, 0.042);
          const a = point(true, lo + 0.053, 0.03, h), b = point(false, lo + 0.05, 0.052, h);
          const c = point(false, hi - 0.061, 0.029, h), d = point(true, hi - 0.067, R(0.026, 0.07), h);
          const low = point(true, lo, 0, -0.04), high = point(true, hi, 0, -0.04);
          const farLow = point(false, lo, 0, -0.04), farHigh = point(false, hi, 0, -0.04);
          quad(a, b, c, d, col, shade, tile);
          quad(low, farLow, b, a, col, shade * 0.48, tile);
          quad(d, c, farHigh, high, col, shade * 1.32, tile);
          quad(low, a, d, high, col, 0.46, tile);
          quad(b, farLow, farHigh, c, col, 0.38, tile);
          // Close the seam where two successive rows return at different lengths.
          if (end === edge) {
            const inset = (p: Point): Point => [p[0], p[1], back - 0.06];
            quad(high, farHigh, inset(farHigh), inset(high), col, 0.72, tile);
            quad(low, farLow, inset(farLow), inset(low), col, 0.4, tile);
          }
          x = end;
        }
      }
    }
    side = 1;
  }
  function banks(terrain: Heightfield, r: number) {
    // Keep the open water readable. Break up the two straight bank seams
    // with embedded pebbles and short rushes at the actual terrain grade.
    for (side of sides) for (const s of sides) {
      for (let j = 0; j < 14; j++) {
        const x = s * (r + R(-0.16, 1.65)), z = depth + R(0.06, 0.37) + (j % 5) * 0.16;
        const y = terrain.height(X - x, Z - side * z), size = R(0.085, 0.3);
        shape(cobble, x, y - 0.025, z, size * 1.3, size * 0.84, size, pick(damp), R(-0.5, 0.5), R(0, pi), rng.int(6, 8));
        if (j % 4 !== 0) continue;
        for (let i = 0; i < 11; i++) {
          const u = x + R(-0.15, 0.15), v = z + R(-0.12, 0.12), lean = R(-0.22, 0.22), h = R(0.31, 0.71);
          const root = terrain.height(X - u, Z - side * v) - 0.09;
          quad([u - 0.024, root, v], [u + 0.024, root, v], [u + lean * 0.33, root + h * 0.62, v + 0.035],
            [u + lean, root + h, v + 0.08], pick(['#454b32', '#6e7145', '#92905b']), 0.83);
        }
      }
    }
    side = 1;
  }
  // The same bonded stones face the iron inside the opening and turn
  // outward over the shoulders where the thinner curtain meets the gate.
  function stoneReturn(edge: number, bottom: number, top: number, outer: boolean) {
    const rows = outer ? courses(top - bottom) : Math.ceil((top - bottom) / 0.7);
    const normal = outer ? Math.sign(edge) : -Math.sign(edge);
    const near = edge + normal * (outer ? 0.036 : 0.012), far = edge - normal * 0.033;
    for (let j = 0; j < rows; j++) {
      const y = bottom + (j * (top - bottom)) / rows, h = (top - bottom) / rows - 0.015;
      const join = j % 2 ? 0.38 : -0.41;
      const reveal = water ? (j % 2 ? '#918973' : '#817e6d') : '#827365';
      for (const [a, b] of [[-depth, join], [join, depth]]) {
        // Cycle the atlas without advancing the stream for the rest of the gate.
        const tile = outer ? (j * 5 + (a === -depth ? 3 : 1)) % 9 : j % 8;
        const col = outer ? stones[tile % stones.length] : reveal;
        const A: Point = [near, y + 0.028, a + 0.032],
          B: Point = [near, y + 0.028, b - 0.032],
          C: Point = [near, y + h - 0.023, b - 0.032],
          D: Point = [near, y + h - 0.023, a + 0.032];
        quad(A, B, C, D, col, outer ? 0.84 : 0.72, tile);
        quad([far, y, a], [far, y, b], B, A, col, 0.44);
        quad(D, C, [far, y + h, b], [far, y + h, a], col, 0.98);
        quad([far, y, a], A, D, [far, y + h, a], col, 0.51);
        quad(B, [far, y, b], [far, y + h, b], C, col, 0.6);
      }
    }
  }
  function aperture(w: number, top: number, bottom: number, bonded: boolean) {
    const r = w / 2,
      spring = water ? top - 2.05 : top,
      rise = top - spring;
    for (const s of sides) stoneReturn(s * r, bottom, spring, false);
    if (!water) {
      // A flat, morticed throat for the rising portcullis. No lintel below collision.
      for (const s of sides) {
        for (const dx of [0.15, 0.44])
          box(
            s * (r + dx),
            (bottom + top) / 2 + 0.18,
            1.55,
            top - bottom + 0.5,
            0.29,
            0.24,
            dx < 0.2 ? '#734737' : '#b08056',
            pi / 2,
            0,
            9,
          );
        for (let i = 0; i < 4; i++) {
          const x = s * (r + 0.31),
            y = bottom + 0.3 + i * 1.2;
          box(x, y, 1.656, 0.68, 0.25, 0.152, iron);
          for (const q of sides) box(x + 0.185 * q, y, 1.748, 0.091, 0.091, 0.052, brass, pi / 4);
        }
        for (let i = 0; i < 6; i++)
          box(s * (r + 0.307), top - 1.19 + 0.049 * i, 1.727, 0.69, 0.041, 0.055, i % 2 ? '#e1b675' : '#bc8948', 0.032);
        // patched uprights; narrow timber flush to the wall, no climbable cap
        box(s * (r + 0.311), bottom + 1.31, 1.746, 0.96, 0.13, 0.057, '#bb8d5b', s * 0.87, 0, 10);
      }
      for (let i = 0; i < 3; i++)
        box(0, top + 0.141 + i * 0.26, 1.55, 5.98 - 0.14 * i, 0.247, 0.287, i === 1 ? '#8d512f' : '#ab754c', 0, 0, 9 + i);
      for (const s of sides) {
        for (const x of [1.28, 2.46]) {
          box(s * x, top + 0.4, 1.703, 0.217, 0.83, 0.09, iron);
          for (const y of [0.14, 0.64]) box(s * x, top + y, 1.76, 0.096, 0.096, 0.06, '#bf8554', pi / 4);
        }
        strand(0, top + 0.5, 2.6 * s, top - 0.15, 1.83, 0.49, true);
        pennant(s * 3.35, top + 0.25, 1.71, 1.19, s === 1 ? 3.46 : 3.04, 0.13 * s);
        petals(s * 1.92, top + 0.8, 1.63, 0.72, 32);
      }
      strand(-2.56, top + 0.87, 2.56, top + 0.86, 1.88, 0.36);
      for (let j = -2; j <= 2; j++) {
        const x = j * 0.84,
          y = top + 0.53 + 0.16 * (j / 2) ** 2;
        box(x, y - 0.15, 1.905, 0.079, 0.33, 0.087, '#b58a58');
        for (const s of sides) box(x + 0.055 * s, y - 0.352, 1.895, 0.061, 0.24, 0.04, '#af3622', s * 0.264);
      }
      // Reverse lintel, seen when the player looks back across the bridge.
      box(0, top + 0.22, -depth - 0.055, w + 1.4, 0.41, 0.25, '#945d3b', 0, 0, 10);
      return;
    }
    // Rough voussoirs and inset iron bars. The upstream grate never lifts.
    const wedge = (a: number, rise: number, r: number, z: number): Point => [
      Math.cos(a) * r,
      spring + Math.sin(a) * rise,
      z,
    ];
    for (let i = 0; i < 17; i++) {
      const a = (i * pi) / 17,
        b = ((i + 1) * pi) / 17,
        ex = i === 8 ? 0.78 : 0.58,
        d = 1.68 + R(-0.02, 0.045),
        col = pick(['#b3a487', '#a39985', '#978d79', '#968b7d', '#847e70']),
        im = pick([1, 3, 5, 6, 7]);
      const p = (a: number, z: number) => wedge(a, rise, r, z),
        q = (a: number, z: number) => wedge(a, rise + ex, r + ex, z);
      quad(
        p(a, 1.46),
        p(b, 1.46),
        [r * Math.cos(b), top + 0.22, 1.46],
        [r * Math.cos(a), top + 0.22, 1.46],
        '#403f38',
        0.88,
      );
      quad(p(a, d), p(b, d), p(b, -1.59), p(a, -1.59), '#3b3d34', 0.83, im);
      quad(p(a, 1.565), p(b, 1.565), q(b, 1.565), q(a, 1.565), iron, 0.85);
      quad(p(a + 0.004, d), p(b - 0.004, d), q(b - 0.004, d), q(a + 0.004, d), col, 0.97, im);
      for (const t of [a + 0.004, b - 0.004]) quad(p(t, d), q(t, d), q(t, 1.48), p(t, 1.48), col, 0.54);
      quad(
        p(a, -1.49),
        p(b, -1.49),
        [r * Math.cos(b), top + 0.22, -1.49],
        [r * Math.cos(a), top + 0.22, -1.49],
        '#403f38',
        0.88,
      );
      quad(p(a + 0.004, -1.59), p(b - 0.004, -1.59), q(b - 0.004, -1.59), q(a + 0.004, -1.59), col, 0.93, im);
      if (bonded) {
        quad(q(a, -1.59), q(b, -1.59), q(b, -1.42), q(a, -1.42), col, 0.66, im);
        if (i % 3 !== 1) {
          const [x, y] = q((a + b) / 2, 0);
          petals(x, y, -1.61, 0.2, 7);
        }
      }
      if (i % 3 !== 0) {
        const [x, y] = q((a + b) * 0.5, 0);
        petals(x, y, d, 0.22, 10);
      }
    }
    for (side of bonded ? sides : [1]) for (const s of sides) {
      for (let j = 0; j < 3; j++)
        ashlar(s * r + (s < 0 ? -0.62 : 0), spring - 0.61 * (j + 1), 0.62, 0.605, side > 0 ? 1.61 : 1.56, j ? '#6f7160' : '#958b75');
    }
    side = 1;
    // Seat the outer posts in the jambs. The horizontal ties also extend
    // through the last bars, not just up to their centres.
    const pitch = (r - 0.04) / 9;
    for (let j = -9; j <= 9; j++) {
      const x = j * pitch,
        cap = spring + rise * Math.sqrt(1 - (x / r) ** 2),
        h = cap - bottom;
      if (Math.abs(j) === 9) {
        box(x, bottom + h * 0.5, 0, 0.18, h + 0.05, 0.18, iron);
        continue;
      }
      box(x, bottom + h * 0.5, 0, 0.119, h, 0.135, pick(['#27232a', '#373132', '#3e302d']), R(-0.012, 0.012));
      for (const y of [3.58, 4.63]) {
        box(x, y, 0.117, 0.177, 0.246, 0.078, '#502f24');
        box(x, y, 0.166, 0.074, 0.074, 0.04, '#a56844', pi / 4);
      }
    }
    for (const y of [3.58, 4.63]) box(0, y, 0.054, w + 0.05, 0.14, 0.104, '#50372c');
    // Wind each end around a bar, bringing the knot out to the drape
    // in front of the cross ties. The iron chain hangs from staple eyes.
    function lashing(bar: number, y: number) {
      const x = bar * pitch;
      for (const turn of [-1, 0, 1])
        shape(ring, x, y + turn * 0.053, 0, 0.104, 0.119, 0.15, turn ? '#c6985e' : '#945629', 0.08, 0, -1, pi / 2);
      box(x, y, 0.184, 0.112, 0.142, 0.19, '#a36a39', 0.45);
      box(x, y - 0.106, 0.259, 0.052, 0.262, 0.055, '#d9a35b', 0.22);
      return x;
    }
    function staple(bar: number, y: number) {
      const x = bar * pitch;
      shape(ring, x, y, 0.14, 0.145, 0.091, 0.126, iron, 0, pi / 2);
      return x;
    }
    strand(staple(-8, 4.86), 4.86, staple(6, 5.36), 5.36, 0.247, 1.08, true);
    strand(lashing(-7, 4.41), 4.41, lashing(1, 4.34), 4.34, 0.25, 0.73);
    for (let i = 0; i < 26; i++) {
      const a = R(0.3, 2.88),
        [x, y] = wedge(a, rise + 0.58, r + 0.58, 0),
        length = R(0.11, 0.51);
      for (let j = 0; j < 6; j++)
        shape(
          petal,
          x + 0.028 * Math.sin(j),
          y - (j * length) / 6,
          1.746,
          0.047,
          0.095,
          0.023,
          j % 2 ? '#545930' : '#65734a',
          j % 2 ? 0.34 : -0.37,
        );
    }
    for (const x of [-1.93, -1.68, -0.35, 0.41, 1.04, 1.37]) {
      const y = x > 0 ? 3.65 : 4.706;
      petals(x, y, 0.19, 0.29, 16);
    }
    for (const [x, y] of [
      [-1.85, 4.65],
      [1.53, 4.65],
    ])
      for (let j = 0; j < 4; j++)
        box(
          x + 0.044 * j,
          y - R(0.12, 0.25),
          0.208,
          0.064,
          R(0.37, 0.86),
          0.035,
          j % 2 ? '#883124' : '#b64325',
          R(-0.08, 0.23),
        );
  }
  for (const opening of openings) {
    water = opening.water;
    const { bar, walls, foot, abutment } = opening;
    X = (bar.min.x + bar.max.x) * 0.5;
    Z = (bar.min.z + bar.max.z) * 0.5;
    const span = water ? 'x' : 'z',
      axis = water ? 'z' : 'x',
      center = water ? X : Z;
    depth = (walls[0].box.max[axis] - walls[0].box.min[axis]) / 2;
    const width = bar.max[span] - bar.min[span];
    for (const s of walls) {
      const { min: a, max: b } = s.box,
        l = center - b[span],
        r = center - a[span];
      const rock = s.tag === 'sakura-gate-rock';
      if (abutment && !rock) {
        box((l + r) / 2, (a.y + b.y) / 2, 0, r - l, b.y - a.y, abutment.lintel.max.z - abutment.lintel.min.z - 0.08, '#423f3e');
        continue;
      }
      box((l + r) * 0.5, (a.y + b.y) * 0.5, 0, r - l, b.y - a.y, 2 * depth - 0.09, rock ? '#626d71' : '#423f3e');
      for (side of [1, -1]) {
        if (rock) cliff(l, r, a.y, b.y);
        else rockfield(l, r, a.y, b.y, depth - 0.012);
      }
      side = 1;
      if (!water && !rock && a.y < bar.max.y) stoneReturn(l > 0 ? r : l, a.y, b.y, true);
    }
    if (abutment) abutments(abutment, width / 2, bar.max.y, foot);
    aperture(width, bar.max.y, foot, !!abutment);
    if (abutment) banks(abutment.terrain, width / 2);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(P, 3));
  geo.setAttribute('color', new T.Float32BufferAttribute(C, 3));
  geo.setAttribute('uv', new T.Float32BufferAttribute(U, 2));
  geo.setIndex(I);
  return geo;
}

export function drawSakuraGates(openings: readonly Opening[], material = new T.MeshBasicMaterial({ side: T.DoubleSide, vertexColors: true, alphaTest: 0.44 })) {
  const mesh = new T.Mesh(gateGeometry(openings), material);
  mesh.name = 'Sakura masonry';
  let disposed = false;
  material.addEventListener('dispose', () => {
    disposed = true;
    material.map?.dispose();
  });
  const ready = loadAtlas(new URL('./sakuraGates.webp', import.meta.url).href).then(
    (map) => {
      if (disposed) {
        map.dispose();
        return;
      }
      map.colorSpace = T.SRGBColorSpace;
      map.anisotropy = 4;
      material.map?.dispose();
      material.map = map;
      material.needsUpdate = true;
    },
    () => {
      if (!disposed) console.warn('Sakura brushwork unavailable; keeping the unpainted gates');
    },
  );
  return { mesh, ready };
}
