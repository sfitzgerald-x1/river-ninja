import * as T from 'three';
import type { CharacterKind } from '../../core/contract';

export const joints = [
  'hips',
  'chest',
  'neck',
  'hood',
  'sword',
  'sash',
  'upperR',
  'lowerR',
  'handR',
  'thighR',
  'shinR',
  'footR',
  'upperL',
  'lowerL',
  'handL',
  'thighL',
  'shinL',
  'footL',
] as const;
export type Joint = (typeof joints)[number];
export const sides = ['R', 'L'] as const;
const [ink, red, gold, black, ivory, silver, bladeGold, ember, shadow] = [0, 1, 2, 3, 4, 5, 6, 7, 8];
type Point = [number, number, number];
type Ring = [number, number, number, number, number?];
const tau = Math.PI * 2;
const { cos, sin } = Math;

/** Loft elliptical sections along a centreline. The guide fixes the direction
 * of the broad axis, e.g. the flat of the crescent or the width of a sleeve. */
class Brush {
  joint: Joint = 'hips';
  private pos: number[] = [];
  private uv: number[] = [];
  private swatch: number[] = [];
  private idx: number[] = [];
  private seams: [number, number][] = [];
  loft(color: number, path: Ring[], steps = 12, line = 0.009, guide: Point = [1, 0, 0]) {
    const centers = path.map(([x, y, z]) => new T.Vector3(x, y, z));
    const axis = new T.Vector3(...guide);
    for (let i = 0; i < path.length; i++) {
      const t = centers[Math.min(i + 1, path.length - 1)]
        .clone()
        .sub(centers[Math.max(0, i - 1)])
        .normalize();
      const b = t.clone().cross(axis).normalize(),
        a = b.clone().cross(t);
      const r = path[i][3],
        depth = path[i][4] ?? r;
      const first = this.pos.length / 3;
      this.seams.push([first, first + steps]);
      for (let j = 0; j <= steps; j++) {
        const u = j / steps;
        const p = centers[i]
          .clone()
          .addScaledVector(a, r * cos(u * tau))
          .addScaledVector(b, depth * sin(u * tau));
        this.pos.push(p.x, p.y, p.z);
        this.uv.push(u, i / (path.length - 1));
        this.swatch.push(joints.indexOf(this.joint), color, line);
        const k = first + j;
        if (i && j) this.idx.push(k - steps - 2, k - steps - 1, k, k, k - 1, k - steps - 2);
      }
    }
  }
  oval(c: number, x: number, y: number, z: number, w: number, h = w, d = w, line = 0.008, steps = 12) {
    const rings: Ring[] = [];
    for (let i = -4; i <= 4; i++) {
      const a = i * 0.39;
      rings.push([x, y + h * sin(a), z, w * cos(a), d * cos(a)]);
    }
    this.loft(c, rings, steps, line);
  }
  plate(c: number, x: number, y: number, z: number, w: number, h: number, d: number, flare = 0.84, line = 0.011) {
    this.loft(
      c,
      [
        [x, y, z, 0.001],
        [x, y + 0.006, z, w, d],
        [x, y + h - 0.006, z, w * flare, d * flare],
        [x, y + h, z, 0.001],
      ],
      14,
      line,
    );
  }
  geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('swatch', new T.Float32BufferAttribute(this.swatch, 3));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    const n = g.attributes.normal;
    for (const [a, b] of this.seams) {
      const v = new T.Vector3().fromBufferAttribute(n, a).add(new T.Vector3().fromBufferAttribute(n, b)).normalize();
      n.setXYZ(a, v.x, v.y, v.z);
      n.setXYZ(b, v.x, v.y, v.z);
    }
    // Bind space bounds don't include animated joints or the blade extension.
    g.boundingSphere = new T.Sphere(new T.Vector3(0, 1, 0), 3.8);
    return g;
  }
}

function mask(b: Brush, boss: boolean, enemy: boolean) {
  const h = boss ? 0.3 : 0,
    w = boss ? 0.44 : 0.314,
    z = boss ? 0.21 : 0.145,
    d = boss ? 0.36 : 0.249;
  b.oval(enemy ? ember : black, 0, h, z, w, boss ? 0.365 : 0.304, d, 0, 28);
  // A single calligraphic cut that follows the mask around both temples.
  const slit: Ring[] = [];
  for (let i = -12; i <= 12; i++) {
    const u = i / 12,
      angle = u * 0.792;
    const y = -0.009 + 0.036 * u * u + u * (boss ? 0.066 : 0.087);
    const k = Math.sqrt(1 - (y / (boss ? 0.365 : 0.304)) ** 2);
    slit.push([
      w * sin(angle) * k,
      h + y,
      z + (d + 0.007) * cos(angle) * k,
      (boss ? 0.039 : 0.026) * Math.pow(1 - Math.abs(u), 0.74) + 0.0001,
      0.009,
    ]);
  }
  b.loft(ivory, slit, 6, 0, [0, 1, 0]);
}

function hood(b: Brush, c: number) {
  b.joint = 'hood';
  b.loft(
    c,
    [
      [0, 0.004, -0.446, 0.003],
      [0, 0.03, -0.4, 0.21, 0.195],
      [0, 0.044, -0.24, 0.351, 0.313],
      [0, 0.045, -0.04, 0.392, 0.356],
      [0, 0.05, 0.14, 0.373, 0.344],
      [0, 0.061, 0.25, 0.342, 0.292],
      [0, 0.061, 0.284, 0.325, 0.274],
      [0, 0.061, 0.27, 0.3, 0.25],
      [0, 0.048, 0.19, 0.249, 0.21],
    ],
    32,
    0.012,
  );
  // Pulled tips of the hood, with split bristles.
  for (const i of [-1, 0, 1]) {
    const x = 0.092 * i;
    b.loft(
      c,
      [
        [x, 0.305, 0.02, 0.131, 0.045],
        [x, 0.36, -0.17, 0.111, 0.042],
        [x, 0.37, -0.31, 0.074, 0.028],
        [x, 0.301, -0.48, 0.033, 0.017],
        [x * 0.7, 0.23 + i * 0.038, -0.57 + i * 0.055, 0.001],
      ],
      8,
      0.004,
    );
  }
  b.oval(c, 0.087, 0.293, -0.532, 0.014, 0.016, 0.052, 0, 6);
  b.oval(c, 0.124, 0.287, -0.584, 0.008, 0.008, 0.02, 0, 6);
  mask(b, false, c === red);
}

function lamella(b: Brush, x: number, y: number, z: number, w: number, h: number, d: number) {
  b.plate(gold, x, y, z, w, h, d, 0.83);
  b.plate(black, x, y + h * 0.38, z, w * 0.97, 0.023, d * 0.97, 1, 0);
  for (let i = 0; i < 10; i++) {
    const a = ((i + 0.5) * tau) / 10;
    b.oval(ink, x + 0.94 * w * cos(a), y + h * 0.46, z + 0.94 * d * sin(a), 0.03, 0.052, 0.03, 0, 5);
  }
}
function kabuto(b: Brush) {
  b.joint = 'hood';
  mask(b, true, false);
  b.oval(black, 0, 0.394, 0, 0.559, 0.49, 0.48);
  for (let i = 0; i < 3; i++)
    b.plate(gold, 0, 0.385 + i * 0.125, -0.045, 0.75 - i * 0.076, 0.153, 0.58 - i * 0.052, 0.84);
  b.oval(gold, 0, 0.633, 0, 0.515, 0.292, 0.458, 0.012, 20);
  for (let j = 0; j < 16; j++) {
    const a = (j * tau) / 16,
      rib: Ring[] = [];
    for (let i = 0; i <= 6; i++) {
      const t = i * 0.25;
      rib.push([cos(a) * 0.52 * cos(t), 0.635 + 0.295 * sin(t), sin(a) * 0.463 * cos(t), 0.015]);
    }
    b.loft(black, rib, 5, 0, [-sin(a), 0, cos(a)]);
  }
  b.oval(gold, 0, 0.435, 0.38, 0.53, 0.093, 0.315);
  for (const s of [-1, 1]) {
    const curve = new T.CatmullRomCurve3(
      [
        [0, 0.53, 0.615],
        [s * 0.32, 0.57, 0.6],
        [s * 0.64, 0.685, 0.548],
        [s * 0.904, 0.86, 0.474],
        [s * 1.02, 1.062, 0.383],
        [s * 0.968, 1.232, 0.287],
        [s * 0.812, 1.355, 0.23],
        [s * 0.593, 1.415, 0.2],
      ].map(([x, y, z]) => new T.Vector3(x, y, z)),
    );
    const horn: Ring[] = curve.getPoints(32).map(({ x, y, z }, i) => {
      const width = 0.001 + 0.075 * (1 - i / 32) + 0.112 * sin(Math.PI * (i / 32) ** 1.5);
      return [x, y, z, width * 0.59, width];
    });
    b.loft(gold, horn, 12, 0.011, [0, 0, 1]);
  }
  b.plate(gold, 0, 0.435, 0.67, 0.125, 0.229, 0.103, 1);
  b.oval(ink, 0, 0.558, 0.769, 0.056, 0.069, 0.025, 0);
}

function armor(b: Brush) {
  b.joint = 'hips';
  for (let i = 0; i < 3; i++) lamella(b, 0, -0.35 + i * 0.14, 0, 0.792 - i * 0.064, 0.177, 0.52 - i * 0.045);
  b.joint = 'chest';
  b.oval(ink, 0, 0.4, 0, 0.609, 0.55, 0.41);
  for (let i = 0; i < 4; i++)
    b.plate(gold, 0, 0.078 + i * 0.149, 0, 0.567 + i * 0.022, 0.174, 0.412 + i * 0.016, 1.025);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++)
      lamella(b, s * (0.864 - 0.064 * i), 0.518 + 0.137 * i, 0, 0.412 - i * 0.035, 0.166, 0.523 - i * 0.041);
    b.oval(gold, 0.358 * s, 0.624, 0.409, 0.11, 0.11, 0.061);
    b.loft(
      ink,
      [
        [s * 0.4, 0.65, 0.445, 0.03],
        [s * 0.414, 0.464, 0.482, 0.035],
        [s * 0.418, 0.416, 0.49, 0.061],
        [s * 0.42, 0.244, 0.483, 0.09],
      ],
      7,
    );
  }
  kabuto(b);
}

function sword(b: Brush, boss: boolean) {
  b.joint = 'sword';
  const k = boss ? 1.85 : 1;
  b.loft(
    ink,
    [
      [0, 0, -0.23 * k, 0.035 * k],
      [0, 0, 0.126 * k, 0.034 * k],
    ],
    8,
  );
  for (let i = 0; i < 5; i++) b.oval(gold, 0, 0, k * (-0.224 + i * 0.066), 0.039 * k, 0.039 * k, 0.009 * k, 0, 7);
  b.oval(gold, 0, 0, 0.132 * k, 0.104 * k, 0.109 * k, 0.028 * k);
  const edge: Ring[] = [],
    flat: Ring[] = [];
  for (let i = 0; i <= 9; i++) {
    const u = i / 9,
      w = i === 9 ? 0.001 : 0.049 * k;
    const z = k * (0.154 + u * 0.905),
      y = k * (0.121 * u * u + (i === 9 ? 0.036 : 0));
    flat.push([0, y, z, w, 0.017 * k]);
    edge.push([0, y + w * 0.84, z, w * 0.22, 0.009 * k]);
  }
  b.loft(boss ? bladeGold : silver, flat, 6, 0.008, [0, 1, 0]);
  b.loft(ivory, edge, 5, 0, [0, 1, 0]);
}

export function model(kind: CharacterKind) {
  const b = new Brush(),
    boss = kind === 'shogun',
    c = kind === 'ninja' ? red : ink,
    scarf = kind === 'player' ? red : ink;
  if (boss) armor(b);
  else {
    hood(b, c);
    b.joint = 'chest';
    b.loft(
      c,
      [
        [0, -0.12, 0, 0.02],
        [0, -0.055, 0, 0.178, 0.129],
        [0, 0.14, 0, 0.148, 0.127],
        [0, 0.334, 0, 0.217, 0.17],
        [0, 0.443, 0, 0.153, 0.125],
        [0, 0.47, 0, 0.02],
      ],
      16,
    );
    b.plate(shadow, 0, 0.046, 0, 0.179, 0.073, 0.147, 0.95, 0.004);
    b.joint = 'sash';
    b.loft(
      c,
      [
        [0, 0.09, -0.092, 0.131, 0.087],
        [0, 0.07, -0.258, 0.077, 0.046],
        [0, -0.021, -0.42, 0.001],
      ],
      9,
      0.004,
    );
  }
  b.joint = 'neck';
  const k = boss ? 2.16 : 1;
  for (let i = 0; i < 3; i++) {
    const fold: Ring[] = [];
    for (let j = 0; j <= 20; j++) {
      const a = (j * tau) / 20;
      fold.push([
        0.218 * k * cos(a),
        ((i - 1) * 0.046 + 0.029 * sin(2 * a + i * 1.63) - 0.043 * sin(a)) * k,
        (0.018 + 0.203 * sin(a)) * k,
        0.071 * k,
        0.047 * k,
      ]);
    }
    b.loft(i === 1 && scarf === ink ? shadow : scarf, fold, 8, 0.006, [0, 1, 0]);
  }
  b.oval(scarf, 0, 0, -0.237 * k, 0.114 * k, 0.101 * k, 0.112 * k);
  for (const side of sides) {
    for (const limb of ['upper', 'lower', 'thigh', 'shin'] as const) {
      const leg = limb === 'thigh' || limb === 'shin';
      const proximal = limb === 'upper' || limb === 'thigh';
      const w = (leg ? 0.118 : 0.082) * (boss ? 2.06 : 1) * (proximal ? 1 : 0.78);
      b.joint = `${limb}${side}`;
      b.loft(
        c,
        [
          [0, -0.15, 0, 0.004],
          [0, -0.02, 0, w * 0.91],
          [0, 0.29, 0, w],
          [0, 0.77, 0, w * 0.74],
          [0, 1, 0, w * 0.68],
          [0, 1.1, 0, 0.005],
        ],
        10,
      );
      if (boss) {
        if (limb === 'upper')
          for (let i = 0; i < 3; i++) lamella(b, 0, 0.18 + i * 0.28, 0, 0.357 - i * 0.022, 0.362, 0.407 - i * 0.019);
        else for (let i = 0; i < 3; i++) b.plate(gold, 0, 0.14 + i * 0.262, 0, w * 1.105, 0.235, w * 1.15, 0.93);
      } else if (!proximal) {
        for (let i = 0; i < 2; i++)
          b.plate(c === red ? red : shadow, 0, 0.44 + i * 0.17, 0, w * 0.989, 0.145, w * 0.984, 0.918, 0.003);
      }
    }
    b.joint = `hand${side}`;
    b.oval(boss ? gold : c, 0, 0, 0, boss ? 0.16 : 0.084);
    if (!boss) {
      const s = side === 'R' ? -1 : 1;
      b.oval(c, 0.078 * s, 0.029, -0.084, 0.009, 0.012, 0.027, 0, 6);
      b.oval(c, 0.107 * s, 0.033, -0.137, 0.006, 0.006, 0.012, 0, 6);
    }
    b.joint = `foot${side}`;
    const f = boss ? 2.25 : 1;
    b.loft(
      boss ? ink : c,
      [
        [0, 0.062 * f, -0.096 * f, 0.002],
        [0, 0.071 * f, -0.039 * f, 0.073 * f, 0.067 * f],
        [0, 0.072 * f, 0.043 * f, 0.081 * f, 0.071 * f],
        [0, 0.044 * f, 0.155 * f, 0.068 * f, 0.038 * f],
        [0, 0.059 * f, 0.244 * f, 0.001],
      ],
      10,
    );
    if (boss)
      for (let i = 0; i < 3; i++)
        b.oval(gold, 0, 0.151 - i * 0.019, 0.019 + i * 0.144, 0.182, 0.151 - i * 0.015, 0.099);
  }
  sword(b, boss);
  return b.geometry();
}
