import * as T from 'three';
import type { Solid } from '../../core/contract';
import { Rng } from '../../core/math';
import { caveInk } from './caveInk';

const enum Finish {
  Slate,
  Floor,
  Snow,
  Ice,
  Dark,
  Cloth,
  Wood,
  Flame,
  Print,
  Cane,
}

/** One indexed drawing for D5. The closed core IS the level's collision mesh;
 * keep the split edges shallow at shoulder height, roughening the roof and
 * the foot instead. No second scene, lamps, shadow maps or weather pass. */
export function winterCave(parts: Solid[]) {
  const roof = parts.find((s) => s.tag === 'winter-cave-roof')!.box;
  const origin = new T.Vector3((roof.min.x + roof.max.x) / 2, roof.max.y - 12, roof.min.z - 2);
  const xyz: number[] = [],
    index: number[] = [],
    kind: number[] = [];
  const rng = new Rng(86),
    rand = (a: number, b: number) => rng.range(a, b);
  function vertex(u: number, y: number, v: number, k: Finish) {
    xyz.push(origin.x - u, origin.y + y, origin.z + v);
    return kind.push(k) - 1;
  }
  function quad(a: number, b: number, c: number, d: number) {
    index.push(a, b, c, a, c, d);
  }
  function block(u: number, y: number, v: number, w: number, h: number, d: number, k = Finish.Slate) {
    const a = kind.length;
    for (const dy of [-1, 1])
      for (const dz of [-1, 1]) for (const dx of [-1, 1]) vertex(u + (dx * w) / 2, y + (dy * h) / 2, v + (dz * d) / 2, k);
    quad(a, a + 1, a + 3, a + 2);
    quad(a + 4, a + 6, a + 7, a + 5);
    for (const [i, j] of [
      [0, 1],
      [1, 3],
      [3, 2],
      [2, 0],
    ])
      quad(a + i, a + j, a + j + 4, a + i + 4);
  }
  // Tilt the bedding planes together; never leave open backs to the stone.
  function slab(u: number, y: number, v: number, w: number, h: number, d: number, k = Finish.Slate, lean = 0, flat = false) {
    const a = kind.length,
      slope = rand(-0.14, 0.14),
      dip = rand(-0.15, 0.15);
    for (const side of [-1, 1])
      for (let j = 0; j < 8; j++) {
        const angle = ((j + rand(-0.13, 0.13)) * Math.PI) / 4;
        const x = Math.cos(angle) * rand(0.45, 0.58),
          z = Math.sin(angle) * rand(0.45, 0.58);
        const t = flat && side === 1 ? 0.5 : side * rand(0.38, 0.56) + x * slope + z * dip;
        vertex(u + w * (x + t * lean), y + h * t, v + d * z, k);
      }
    for (let j = 0; j < 8; j++) {
      const m = a + j,
        n = a + ((j + 1) % 8);
      quad(m, n, n + 8, m + 8);
      if (j > 0 && j < 7) index.push(a, m, n, a + 8, n + 8, m + 8);
    }
  }
  function taper(u: number, y: number, v: number, top: number, base: number, h: number, k: Finish, n = 7, long = 1) {
    const a = kind.length;
    for (const r of [base, top])
      for (let j = 0; j < n; j++) {
        const t = (j * 2 * Math.PI) / n;
        vertex(u + r * Math.cos(t), y + (kind.length - a < n ? -0.5 : 0.5) * h, v + long * r * Math.sin(t), k);
      }
    for (let i = 0; i < n; i++) {
      const b = a + i,
        c = a + ((i + 1) % n);
      quad(b, c, c + n, b + n);
      if (i > 0 && i < n - 1) index.push(a, b, c, a + n, c + n, b + n);
    }
  }
  for (const s of parts) {
    if (s.tag === 'winter-cave-stone' || s.tag === 'winter-cave-lamp') continue;
    const { min: a, max: b } = s.box,
      w = b.x - a.x,
      d = b.z - a.z,
      h = b.y - a.y;
    const u = origin.x - b.x + w / 2,
      v = a.z - origin.z + d / 2;
    block(u, b.y - origin.y - h / 2, v, w, h, d);
    if (s.tag === 'winter-cave-roof') {
      block(u, -0.04, v, w + 0.02, 0.15, d + 0.02, Finish.Floor);
      for (let x = -w / 2; x < w / 2; x += 2.8)
        for (let z = -d / 2; z < d / 2; z += 2.8) slab(u + x + 1.2, a.y - origin.y + 0.23, v + z + 1.3, 3.8, rand(0.65, 1.28), 3.9);
    }
  }
  function wall(across: boolean, lo: number, hi: number, at: number, direction: number, height: number, outside = false) {
    for (let start = lo; start < hi;) {
      let end = Math.min(hi, start + rand(1.25, 3.8));
      if (hi - end < 0.75) end = hi;
      const tilt = rand(-0.12, 0.12);
      for (let y = -0.24; y < height;) {
        const h = rand(0.55, outside ? 3.6 : 2.65),
          p = (start + end) / 2 + tilt * y;
        const q = at + direction * (outside ? rand(0.08, 0.4) : -0.23),
          w = end - start + 0.65,
          d = outside ? rand(1.08, 1.87) : rand(0.59, 0.85);
        slab(across ? p : q, y + h / 2, across ? q : p, across ? w : d, h + 0.3, across ? d : w, Finish.Slate, tilt);
        if (outside && rng.next() < 0.7) slab(p, y + h, q - 0.18, w, 0.32, d + 0.25, Finish.Snow);
        y += h;
      }
      start = end;
    }
  }
  wall(true, -7, -2.85, 2, -1, 11.4, true);
  wall(true, 2.95, 15, 2, -1, 11.4, true);
  wall(false, 2, 5, -2.15, 1, 4);
  wall(false, 2, 5, 2.15, -1, 4);
  wall(false, 5, 13, -3, 1, 5);
  wall(false, 5, 7, 3, -1, 5);
  wall(true, -3, 8, 13, -1, 5);
  wall(true, 3, 8, 7, 1, 5);
  wall(false, 5, 7, 8, 1, 6);
  wall(false, 13, 17, 8, 1, 6);
  wall(true, 8, 20, 5, 1, 6.2);
  wall(false, 5, 17, 20, -1, 6.2);
  wall(true, 8, 11, 17, -1, 6);
  wall(true, 15, 20, 17, -1, 6);
  wall(false, 17, 19.5, 11, 1, 4.6);
  wall(false, 17, 19.5, 15, -1, 4.6);
  wall(true, 11, 15, 19.5, -1, 4.6);
  // Split lintel. One long tooth on the left; a sloping, snow-capped
  // buttress on the right. A line of frost breaks up the silhouette.
  for (let u = -4; u <= 4; u += 2.15) for (let y = 5.8; y < 12; y += 2.25) slab(u, y, 2, 3.8, 3.1, 2.25);
  for (const [u, y, v, w, h, d, lean] of [
    [-3.52, 2.53, 1.2, 2.43, 6.5, 2.95, 0.25],
    [3.48, 2.53, 1.5, 2.41, 6, 3.2, -0.27],
    [-1.7, 4.68, 1.35, 4.93, 1.88, 2.85, 0.24],
    [1.83, 4.97, 1.57, 4.88, 2.13, 3.13, -0.31],
    [-2.36, 3.95, 2, 1.72, 2.11, 3.41, 0.22],
    [2.21, 3.96, 2.25, 1.5, 2.21, 3.83, -0.16],
    [-2.9, 4.87, 6.3, 2.62, 2.48, 5, 0.03],
    [3.02, 4.73, 6.4, 3, 2.35, 4.2, 0.1],
    [4.41, 5, 12.5, 6.6, 2.61, 3.8, 0.26],
    [6.1, 4.89, 7.26, 5, 2.51, 3.1, -0.21],
    [8.7, 5.6, 10, 4, 2.38, 7.9, 0.35],
    [17, 6, 5.46, 7.1, 3.32, 3.72, 0.38],
    [13.2, 5.51, 17.1, 7.9, 2.48, 3.85, -0.17],
    [18.34, 5.91, 13, 4.11, 2.9, 8.21, 0.31],
  ])
    slab(u, y, v, w, h, d, Finish.Slate, lean);
  // Diagonal plates projecting from the jambs into the corners of the arch.
  slab(-2.36, 1.39, 1.87, 1.36, 3.52, 1.85, Finish.Slate, 0.46);
  slab(2.51, 0.95, 1.72, 1.65, 2.72, 2.14, Finish.Slate, 0.57);
  slab(-2.35, 3.36, 1.78, 2.32, 1.69, 2.13, Finish.Slate, 0.42);
  slab(2.35, 3.27, 1.87, 1.82, 2.45, 1.7, Finish.Slate, -0.52);
  slab(0.34, 4.24, 1.43, 3.7, 1.42, 1.48, Finish.Slate, 0.35);
  slab(0.35, 5.3, 0.61, 7.1, 0.47, 2.46, Finish.Snow);
  function ice(u: number, y: number, v: number, n: number, spread: number, len: number, along = false) {
    for (let i = 0; i < n; i++) {
      const a = rand(-0.5, 0.5) * spread,
        l = len * (0.13 + rng.next() ** 2.2),
        r = 0.024 + 0.066 * l;
      taper(u + (along ? rand(-0.2, 0.2) : a), y - l / 2, v + (along ? a : rand(-0.2, 0.2)), r, 0.003, l, Finish.Ice, 5);
    }
  }
  ice(-2.13, 4.13, 0.48, 21, 1.37, 1.64);
  ice(2.34, 4.25, 0.65, 26, 1.47, 1.4);
  ice(0.24, 4.11, 0.71, 17, 2.5, 0.56);
  ice(-0.86, 4.7, 12.57, 19, 2.6, 2.25);
  ice(6.4, 4.53, 7.45, 16, 3, 1.65);
  ice(19.41, 5.64, 10.5, 42, 8, 2.89, true);
  ice(14.3, 5.79, 5.38, 34, 7, 2.51);
  for (const [u, v, s] of [
    [-3, 0.5, 1.34],
    [3, 0.7, 1.34],
    [-2.18, 3.24, 0.64],
    [2.13, 4, 0.71],
    [-2.96, 7, 1.01],
    [-2, 12.77, 1.2],
    [4, 12.8, 0.8],
    [7.91, 7.16, 0.68],
    [10, 5.25, 0.87],
    [19.8, 8.65, 1.43],
    [19.56, 5.71, 1.37],
    [18.56, 16.76, 0.94],
    [10, 16.87, 0.86],
  ]) {
    slab(u, 0.13 * s, v, 1.65 * s, 0.68 * s, 1.33 * s);
    if (v < 4) slab(u, 0.46 * s, v, 1.69 * s, 0.23 * s, 1.18 * s, Finish.Snow);
    for (let i = 0; i < 7; i++) {
      const a = s * rand(0.045, 0.28);
      slab(u + rand(-1.24, 1.24) * s, 0.04, v + rand(-1, 1) * s, 1.4 * a, 0.73 * a, a);
    }
  }
  // Interrupt the long planar faces with frost-split strata, kept out of
  // the fighting floor. The mouth is asymmetrical even in silhouette.
  for (const [x, z, side] of [
    [-2.42, 2, 1],
    [2.27, 3.2, -1],
    [-3, 8.7, 1],
    [7.94, 14, -1],
    [10.76, 17.6, 1],
    [15.21, 17.6, -1],
    [20, 11, -1],
  ]) {
    for (let i = 0; i < 7; i++) {
      const y = i * 0.71;
      slab(
        x - 0.23 * side,
        y,
        z + rand(-0.76, 0.76),
        rand(0.45, 0.68),
        rand(0.53, 1.65),
        rand(0.9, 2.24),
        Finish.Slate,
        side * rand(-0.45, 0.45)
      );
    }
  }
  // The alternating prints turn through the opening, then peter out as
  // powder gives way to the raised stone floor just inside the lintel.
  for (let i = 0; i < 23; i++) {
    const v = -5.88 + 0.42 * i,
      track = i < 8 ? -1.67 * Math.exp(-0.16 * (v + 6) ** 2) : 0.48 + Math.min(v, 0) * 0.31,
      u = track + (i % 2 ? 0.12 : -0.12);
    taper(u, v >= 2 ? 0.045 : 0.014, v, 0.072, 0.08, 0.01, Finish.Print, 7, 1.76);
  }
  taper(0.89, 0.35, -2.45, 0.064, 0.075, 0.71, Finish.Cane);
  for (let i = 0; i < 5; i++)
    taper(0.89 + 0.05 * Math.cos(i * 1.3), 0.72, -2.45 + 0.05 * Math.sin(i * 1.3), 0.002, 0.019, rand(0.05, 0.21), Finish.Cane, 4);
  // Permanent knot and lantern. The blade itself is FindStones' removable draw.
  slab(18.53, 0.23, 15.2, 1.94, 0.62, 1.84, Finish.Dark, 0.08);
  slab(18.53, 0.63, 15.2, 1.83, 0.52, 1.56, Finish.Slate, 0.06, true);
  block(18.15, 0.9, 15.2, 0.94, 0.016, 0.31, Finish.Cloth);
  block(17.66, 0.74, 15.2, 0.034, 0.34, 0.31, Finish.Cloth);
  const u = 18.9,
    v = 12.6;
  for (const [y, top, base, h] of [
    [0.16, 0.38, 0.48, 0.32],
    [0.39, 0.16, 0.29, 0.17],
    [0.75, 0.16, 0.16, 0.74],
    [1.08, 0.42, 0.17, 0.21],
    [1.2, 0.38, 0.4, 0.1],
    [1.89, 0.47, 0.55, 0.11],
    [2.07, 0.1, 0.56, 0.28],
    [2.25, 0.035, 0.12, 0.17],
  ])
    taper(u, y, v, top, base, h, Finish.Dark, 8);
  taper(u, 1.54, v, 0.305, 0.305, 0.6, Finish.Flame, 8);
  for (let j = 0; j < 8; j++)
    taper(u + 0.308 * Math.cos((j * Math.PI) / 4), 1.54, v + 0.308 * Math.sin((j * Math.PI) / 4), 0.023, 0.023, 0.63, Finish.Wood, 5);
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
  geometry.setAttribute('surface', new T.Uint8BufferAttribute(kind, 1));
  geometry.setIndex(index);
  const mesh = new T.Mesh(geometry, caveInk(origin));
  mesh.name = 'D5 • slate and lantern';
  return mesh;
}
