import { knightSkirt } from './knightSkirt';
import * as T from 'three';
import { playerCloth, playerHood } from './playerInk';
import { rivalHood, wearsJacket } from './rivals';
import { wanderer } from './wanderer';
import { gripL, gripR } from './heavy';
import type { CharacterKind, NinjaClass } from '../../core/contract';
import { bandit, empress, ronin } from './regalia';
import { warlord } from './brute';
import { berserker } from './berserker';
import { lieutenant } from './lieutenant';
import { paperVow } from './paperVow';
import { conjurer } from './conjurer';
import { peony } from './peony';
import { bindRobe } from './robe';
import { katanaBow, katanaWidth, masterSwordScale } from './dimensions';
import { lining, scored } from './fracture';
import { templeArmour, templeBlade, templeGreaves, templeStroke, templePitch } from './shogun';

export type Costume = NinjaClass | 'wanderer' | 'bandit' | 'banditKing' | 'dragonEmpress' | 'hollowRonin' | 'shogun';

// The costume is an indexed mesh. The named sockets are children of UAL
// bones, sampled together for two batched draws (wash and broken outline).
export const joints = [
  'hips',
  'chest',
  'neck',
  'hood',
  'sword',
  'sash',
  'upperR',
  'upperL',
  'shinR',
  'shinL',
  'bootR',
  'bootL',
  'thighR',
  'thighL',
  'armR',
  'armL',
  'bow',
  'topString',
  'bottomString',
  'arrow',
  'offhand',
] as const;
export type Joint = (typeof joints)[number];
const [ink, red, gold, black, ivory, silver, , ember, shadow] = [0, 1, 2, 3, 4, 5, 6, 7, 8];
type Point = [number, number, number];
export type Ring = [number, number, number, number, number?];

// Hanging sode and skirt wings overhang the cuirass. Separate pigments
// let their brushes follow the inward edge around to the back of the plate.
export const shellInk = 43,
  shellGold = 44;
const tau = Math.PI * 2;
const { cos, sin } = Math;

/** Loft elliptical sections along a centreline. The guide fixes the direction
 * of the broad axis, e.g. the flat of the crescent or the width of a sleeve. */
export class Brush {
  joint: Joint = 'hips';
  private pos: number[] = [];
  private uv: number[] = [];
  private swatch: number[] = [];
  private idx: number[] = [];

  private seams: [number, number][] = [];
  /** Vertices so far, to mark out a span of loose cloth. */
  get vertices() {
    return this.pos.length / 3;
  }
  pitchFrom(first: number, angle: number) {
    const c = cos(angle), s = sin(angle);
    for (let i = first * 3; i < this.pos.length; i += 3) {
      const y = this.pos[i + 1], z = this.pos[i + 2];
      this.pos[i + 1] = y * c - z * s;
      this.pos[i + 2] = y * s + z * c;
    }
  }
  // Fit the common jacket to Paper Vow's floating sockets before computing
  // normals. Its arms use unit-length segments and the legs trail the hips.
  floatJacket() {
    const p = this.pos, sw = this.swatch;
    for (let i = 0; i < p.length; i += 3) {
      const joint = joints[sw[i]], color = sw[i + 1], side = joint.endsWith('L') ? 1 : -1;
      let dye = color === 70 ? 3 : color === 8 ? 2 : color === 0 ? 1 : 0;
      if (joint === 'chest') {
        p[i] *= 1.32;
        p[i + 1] = .786 + 1.02 * p[i + 1];
        p[i + 2] *= 1.24;
      } else if (joint === 'hips') {
        p[i] *= 1.16;
        p[i + 1] = .69 + 1.05 * p[i + 1];
        p[i + 2] *= 1.19;
      } else if (joint.startsWith('thigh') || joint.startsWith('shin')) {
        const shin = joint.startsWith('shin'), t = p[i + 1] + (shin ? .31 : 0);
        sw[i] = joints.indexOf('hips');
        p[i] = p[i] * 1.06 + side * (.107 + .061 * t) + .18 * t * t;
        p[i + 1] = .74 - t * .96;
        p[i + 2] += -.46 * t * t + side * t * .16;
        if (shin) dye = 9;
      } else if (joint.startsWith('upper')) {
        p[i] *= 1.03;
        p[i + 1] *= 4.29;
        p[i + 2] *= 1.03;
        dye = 1;
      } else if (joint.startsWith('arm')) {
        p[i + 1] = (p[i + 1] - .049) * 4.25;
        dye = 2;
      }
      sw[i + 1] = dye;
    }
  }
  playerRows(color: number, steps: number, rows: number, line: number, point: (a: number, row: number) => Point) {
    for (let i = 0; i < rows; i++) {
      const first = this.pos.length / 3;
      this.seams.push([first, first + steps]);
      for (let j = 0; j <= steps; j++) {
        const k = first + j;
        this.pos.push(...point((j / steps) * tau, i));
        this.uv.push(j / steps, i / (rows - 1));
        this.swatch.push(joints.indexOf(this.joint), color, line);
        if (i && j) this.idx.push(k - steps - 2, k - steps - 1, k, k, k - 1, k - steps - 2);
      }
    }
  }
  loft(color: number, path: Ring[], steps = 12, line = 0.009, guide: Point = [1, 0, 0], squared = false) {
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
        const x = cos(u * tau),
          z = sin(u * tau);
        const p = centers[i]
          .clone()
          .addScaledVector(a, r * (squared ? Math.sign(x) * Math.pow(Math.abs(x), 0.39) : x))
          .addScaledVector(b, depth * (squared ? Math.sign(z) * Math.pow(Math.abs(z), 0.39) : z));
        this.pos.push(p.x, p.y, p.z);
        this.uv.push(u, i / (path.length - 1));
        this.swatch.push(joints.indexOf(this.joint), color, line);
        const k = first + j;
        if (i && j) this.idx.push(k - steps - 2, k - steps - 1, k, k, k - 1, k - steps - 2);
      }
    }
  }
  // A flexible facing joins a moving top row to a second row sewn into
  // the sash. Wind both triangles from the fixed row, not the rigid plate.
  fasten(row: number, steps: number, scale: number, height: number) {
    const start = this.vertices;
    for (let i = 0; i <= steps; i++) {
      const k = row + i, h = start + i;
      this.pos.push(scale * this.pos[3 * k], height, scale * this.pos[3 * k + 2]);
      this.uv.push(i / steps, 0);
      this.swatch.push(joints.indexOf('hips'), ink, 0);
      if (i) this.idx.push(h - 1, h, k, h - 1, k, k - 1);
    }
  }
  // Horizontal sections of a hammered plate. Unlike an axial loft the hem
  // rolls down at its outer corner, independently of the slope of the dome.
  shell(side: number, color: number, rows: [number, number, number, number, number][]) {
    const count = 24;
    for (const [i, [inside, outside, innerY, outerY, depth]] of rows.entries()) {
      const first = this.pos.length / 3;
      this.seams.push([first, first + count]);
      for (let j = 0; j <= count; j++) {
        const u = j / count,
          a = u * tau,
          s = sin(a),
          t = (1 + side * cos(a)) * 0.5;
        const y = innerY + (outerY - innerY) * t * t + 0.035 * sin(t * Math.PI);
        this.pos.push(side * (inside + (outside - inside) * t), y, -depth * Math.sign(s) * Math.abs(s) ** 0.63);
        this.uv.push(t, i / (rows.length - 1));
        this.swatch.push(joints.indexOf(this.joint), color, color === shellGold ? 0 : 0.006);
        const k = first + j;
        if (i && j) this.idx.push(k - count - 2, k - count - 1, k, k, k - 1, k - count - 2);
      }
    }
  }
  // An open arc with a rolled lower lip. Keep the face on a rectangular
  // UV grid so the binding and stitches bend with each individual lame.
  lame(color: number, steps: number, point: (u: number, v: number, lip: number) => Point, from = 0, to = 1) {
    const stride = steps + 1;
    for (const [row, v] of [0, 0, 0.48, 1].entries()) {
      for (let j = 0; j <= steps; j++) {
        const u = from + (to - from) * j / steps,
          k = this.pos.length / 3;
        this.pos.push(...point(u, v, row === 0 ? 0.07 : 0));
        this.uv.push(u, v);
        this.swatch.push(joints.indexOf(this.joint), color, 0.007);
        if (row && j) this.idx.push(k - stride - 1, k - stride, k, k, k - 1, k - stride - 1);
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
  // Forged profiles: keep holes open on both faces and carry the colour
  // around the cut, including the inside of the hanging eye.
  forge(color: number, points: [number, number][], depth: number, eye = false) {
    const outline = new T.Shape(points.map(([z, y]) => new T.Vector2(-z, y)));
    if (eye) outline.holes.push(new T.Path().absarc(-0.923, -0.071, 0.047, 0, 2 * Math.PI, false));
    const g = new T.ExtrudeGeometry(outline, { depth, bevelEnabled: false, curveSegments: 8 });
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      this.idx.push(this.pos.length / 3);
      this.pos.push(p.getZ(i) - depth / 2, p.getY(i), -p.getX(i));
      this.uv.push(p.getY(i) + 0.2, -p.getX(i));
      this.swatch.push(joints.indexOf(this.joint), color, 0.005);
    }
    g.dispose();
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

function mask(b: Brush, boss: boolean, enemy: boolean, helmet = false) {
  const h = boss ? 0.3 : 0,
    w = boss ? 0.44 : 0.314,
    z = boss ? 0.21 : 0.145,
    d = boss ? 0.36 : 0.249;
  b.oval(enemy ? ember : black, 0, h, z, w, boss ? 0.365 : 0.304, d, 0, 28);
  // The stroke lives entirely in the head's horizontal plane. Keep its
  // centre flat across the nose, wrapping only in depth at the temples.
  const slit: Ring[] = [];
  const eye = boss ? 0.254 : helmet ? 0.012 : 0.078;
  for (let i = -12; i <= 12; i++) {
    const u = i / 12;
    slit.push([
      w * 0.744 * u,
      eye,
      z + d * (1.006 - 0.285 * u * u),
      (boss ? 0.03 : 0.019) * (1 - u ** 4) + 0.0002,
      0.006,
    ]);
  }
  // Negative outline width marks a cut (no hull); its magnitude gives
  // the quadratic depth coefficient for width compensation in paint.ts.
  b.loft(ivory, slit, 6, -(d * 0.285) / (w * 0.744) ** 2, [0, 1, 0]);
}

function hood(b: Brush, c: number) {
  b.joint = 'hood';
  b.loft(
    c,
    [
      [0, 0.004, -0.355, 0.003],
      [0, 0.03, -0.298, 0.213, 0.218],
      [0, 0.044, -0.165, 0.343, 0.316],
      [0, 0.045, -0.04, 0.39, 0.357],
      [0, 0.05, 0.14, 0.362, 0.344],
      [0, 0.062, 0.235, 0.342, 0.292],
      [0, 0.061, 0.309, 0.318, 0.254],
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
        [x, 0.36, -0.108, 0.111, 0.042],
        [x, 0.37, -0.211, 0.074, 0.028],
        [x, 0.334, -0.306, 0.033, 0.017],
        [x * 1.86 - 0.102, 0.244 + i * 0.051, -0.374 + i * 0.016, 0.001],
      ],
      8,
      0.004,
    );
  }
  // A swept brow tightens the opening at the inner edge of the eye cut.
  b.loft(
    c,
    [
      [-0.303, 0.181, 0.215, 0.001],
      [-0.195, 0.174, 0.32, 0.035, 0.028],
      [0, 0.164, 0.344, 0.044, 0.035],
      [0.195, 0.174, 0.32, 0.035, 0.028],
      [0.303, 0.181, 0.215, 0.001],
    ],
    9,
    0.003,
    [0, 1, 0],
  );
  mask(b, false, c === red);
}

// Laminar lacquer: a black face with overlapping gilt lips. The
// superellipse keeps the forged corners square from an oblique camera.
function panel(b: Brush, x: number, y: number, w: number, h: number, d: number, rake = 0) {
  const z = 0;
  const rim = (t: number, k: number): Ring => [x + t * rake, y + h * t, z, w * k, d * k];
  b.loft(
    40,
    [rim(0, 0.01), rim(0.01, 1), rim(0.55, 0.937), rim(1, 0.834), rim(1.01, 0.01)],
    16,
    0.011,
    [1, 0, 0],
    true,
  );
  for (const t of [0, 0.9]) {
    const k = t ? 0.87 : 1.016;
    b.loft(41, [rim(t, k), rim(t + (t ? 0.102 : 0.174), k - 0.022)], 16, 0, [1, 0, 0], true);
  }
  for (const s of [-1, 1])
    b.loft(
      41,
      [
        [x + s * w * 0.878, y + 0.027 * h, d * 0.92, 0.029, 0.016],
        [x + rake * 0.55 + s * w * 0.816, y + 0.55 * h, d * 0.873, 0.026, 0.016],
        [x + rake + s * w * 0.727, y + h, d * 0.777, 0.021, 0.015],
      ],
      6,
      0,
    );
}
function kabuto(b: Brush) {
  b.joint = 'hood';
  mask(b, true, false);
  b.oval(black, 0, 0.394, 0, 0.559, 0.49, 0.48);
  for (const s of [-1, 1]) panel(b, s * 0.642, -0.053, 0.253, 0.449, 0.433, -s * 0.204);
  // A black bridge divides the tapered eye cut into two slits.
  b.oval(black, 0, 0.252, 0.565, 0.091, 0.114, 0.04, 0);
  b.oval(ink, 0, 0.633, 0, 0.515, 0.292, 0.458, 0.012, 20);
  for (let j = 0; j < 16; j++) {
    const a = (j * tau) / 16,
      rib: Ring[] = [];
    for (let i = 0; i <= 6; i++) {
      const t = i * 0.25;
      rib.push([cos(a) * 0.52 * cos(t), 0.635 + 0.295 * sin(t), sin(a) * 0.463 * cos(t), 0.015]);
    }
    b.loft(j % 4 === 0 ? 41 : black, rib, 5, 0, [-sin(a), 0, cos(a)]);
  }
  b.oval(41, 0, 0.435, 0.38, 0.53, 0.053, 0.315);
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
      const width = 0.001 + 0.074 * (1 - i / 32) + 0.139 * sin(Math.PI * (i / 32) ** 1.5);
      return [x * 1.074, y * 1.268 - 0.156, z, width * 0.48, width];
    });
    b.loft(41, horn, 12, 0.008, [0, 0, 1]);
  }
  b.plate(41, 0, 0.503, 0.615, 0.064, 0.592, 0.055, 1, 0);
  b.oval(41, 0, 1.047, 0.542, 0.261, 0.252, 0.084, 0.004, 28);
}

function armor(b: Brush) {
  b.joint = 'hips';
  // A single apron under two overlapping wings. Leave a broad uninterrupted
  // black field above each gold lip, with the deepest flare at the knee.
  b.plate(black, 0, -1.21, 0, 1.38, 1.31, 0.797, 0.6);
  b.plate(40, 0, -1.114, 0, 0.864, 1.29, 0.941, 0.61);
  b.plate(41, 0, -1.125, 0, 0.867, 0.113, 0.95, 0.97, 0);
  for (const s of [-1, 1]) {
    b.shell(s, shellInk, [
      [1.15, 1.16, -1.15, -1.15, 0.01],
      [0.54, 1.911, -1.032, -1.23, 0.89],
      [0.48, 1.56, -0.56, -0.63, 0.76],
      [0.36, 1.23, -0.19, -0.21, 0.59],
      [0.84, 0.85, -0.17, -0.17, 0.01],
    ]);
    b.shell(s, shellGold, [
      [0.523, 1.93, -1.044, -1.24, 0.906],
      [0.511, 1.85, -0.908, -1.09, 0.88],
    ]);
    b.shell(s, shellInk, [
      [0.94, 0.95, -0.56, -0.56, 0.01],
      [0.426, 1.57, -0.465, -0.584, 0.82],
      [0.36, 1.358, -0.126, -0.193, 0.779],
      [0.31, 1.014, 0.111, 0.104, 0.585],
      [0.75, 0.76, 0.116, 0.116, 0.01],
    ]);
    b.shell(s, shellGold, [
      [0.412, 1.586, -0.474, -0.59, 0.836],
      [0.389, 1.52, -0.365, -0.47, 0.826],
    ]);
  }
  b.joint = 'chest';
  b.oval(40, 0, 0.366, 0, 0.988, 0.624, 0.722, 0.009, 24);
  b.plate(black, 0, -0.32, 0, 0.845, 0.53, 0.605, 0.99);
  for (const s of [-1, 1]) {
    b.shell(s, shellInk, [
      [1.1, 1.11, 0.27, 0.27, 0.01],
      [0.512, 1.772, 0.467, 0.183, 0.713],
      [0.453, 1.658, 0.673, 0.482, 0.666],
      [0.396, 1.415, 0.825, 0.756, 0.583],
      [0.364, 1.125, 0.875, 0.88, 0.414],
      [0.75, 0.76, 0.923, 0.921, 0.01],
    ]);
    b.shell(s, shellGold, [
      [0.5, 1.787, 0.456, 0.17, 0.724],
      [0.461, 1.737, 0.551, 0.301, 0.709],
    ]);
    b.shell(s, shellGold, [
      [0.379, 1.38, 0.827, 0.771, 0.574],
      [0.349, 1.24, 0.865, 0.849, 0.492],
    ]);
    b.oval(41, 0, 0.714, s * 0.686, 0.255, 0.153, 0.073, 0.004, 24);
  }
  kabuto(b);
}

function sword(b: Brush, boss: boolean, spirit = false, temple = false) {
  // Leave the Ronin's hilt and tsuba visible when the edge is in the saya.
  b.joint = spirit ? 'arrow' : 'sword';
  const k = boss ? masterSwordScale : 1;
  const hilt = b.vertices;
  b.loft(
    ink,
    [
      [0, 0, (boss ? -0.146 : -0.23) * k, 0.035 * k],
      [0, 0, 0.126 * k, 0.034 * k],
    ],
    8,
  );
  if (boss) {
    for (let i = 0; i < 6; i++) b.oval(41, 0, 0, k * (-0.135 + i * 0.047), 0.047 * k, 0.047 * k, 0.015 * k, 0, 10);
    if (temple) b.oval(41, 0, 0, 0.14 * k, 0.06 * k, 0.059 * k, 0.019 * k, 0.004, 20);
    else b.oval(41, 0, 0, 0.132 * k, 0.144 * k, 0.141 * k, 0.031 * k, 0.004, 20);
  } else {
    for (let i = 0; i < 5; i++)
      b.oval(spirit ? 12 : gold, 0, 0, k * (-0.224 + i * 0.066), 0.039 * k, 0.039 * k, 0.009 * k, 0, 7);
    b.oval(spirit ? 12 : gold, 0, 0, 0.132 * k, 0.104 * k, 0.109 * k, 0.028 * k);
  }
  b.joint = 'sword';
  if (temple) {
    b.pitchFrom(hilt, templePitch);
    return templeBlade(b);
  }
  const edge: Ring[] = [],
    flat: Ring[] = [];
  for (let i = 0; i <= 9; i++) {
    const u = i / 9,
      w = i === 9 ? 0.001 : katanaWidth(u) * k;
    const z = k * (0.154 + u * 0.905),
      y = boss ? 0 : k * katanaBow(u);
    flat.push([0, y, z, w, 0.017 * k]);
    edge.push([0, y + w * 0.84, z, w * 0.22, 0.009 * k]);
  }
  if (boss) {
    for (const r of flat) r[3] *= 1.68;
    for (const s of [-1, 1])
      b.loft(
        black,
        flat.map(([x, y, z, w], i): Ring => [x + s * 0.031, y + w * 0.05, z, w * (0.36 - 0.031 * i), 0.004]),
        6,
        0,
        [0, 1, 0],
      );
  }
  b.loft(boss ? 42 : silver, flat, 6, 0.008, [0, 1, 0]);
  b.loft(ivory, edge, 5, 0, [0, 1, 0]);
}

function archer(b: Brush) {
  b.joint = 'hood';
  // Sloped woven kasa with a swept black rim and vermilion binding.
  b.loft(
    gold,
    [
      [0, 0.261, 0, 0.768, 0.72],
      [0, 0.301, 0, 0.75, 0.71],
      [0, 0.45, 0, 0.28],
      [0, 0.525, 0, 0.063],
      [0, 0.52, 0, 0.001],
    ],
    32,
  );
  b.plate(black, 0, 0.241, 0, 0.77, 0.047, 0.72, 1);
  b.plate(red, 0, 0.426, 0, 0.34, 0.046, 0.34, 0.68);
  // Kasa ribs are tapered ink marks, not a second rim around the hat.
  for (let i = 0; i < 28; i++) {
    const a = i * tau / 28, x = cos(a), z = sin(a);
    b.loft(i % 3 ? shadow : black, [
      [x * .30, .45, z * .29, .002], [x * .53, .382, z * .51, .006], [x * .748, .302, z * .713, .003],
    ], 5, 0);
  }
  const bowSilk = 9;
  b.joint = 'bow';
  for (const sign of [-1, 1]) {
    b.loft(
      ink,
      [
        [0, 0, 0, 0.021],
        [0, sign * 0.19, 0.026, 0.027],
        [0, sign * 0.38, -0.016, 0.023],
        [0, sign * 0.61, -0.167, 0.016],
        [0, sign * 0.685, -0.194, 0.015],
        [0, sign * 0.76, -0.145, 0.003],
      ],
      10,
      0.004,
    );
    b.oval(gold, 0, sign * 0.678, -0.193, 0.022, 0.043, 0.02);
    b.oval(red, 0, sign * 0.19, 0.026, 0.03, 0.061, 0.03);
  }
  for (const j of ['topString', 'bottomString'] as const) {
    b.joint = j;
    b.loft(
      bowSilk,
      [
        [0, 0, 0, 0.005],
        [0, 0, 0.19, 0.005],
        [0, 0, 0.31, 0.005],
        [0, 0, 1, 0.005],
      ],
      6,
      0.001,
    );
  }
  b.joint = 'arrow';
  b.oval(bowSilk, 0, 0, 0.103, 0.024, 0.026, 0.029, 0, 8);
  b.loft(
    black,
    [
      [0, 0, 0, 0.009],
      [0, 0, 0.9, 0.009],
      [0, 0, 0.901, 0.032],
      [0, 0, 1, 0.001],
    ],
    6,
    0.002,
  );
  b.loft(
    red,
    [
      [0, 0, 0, 0.017, 0.039],
      [0, 0, 0.124, 0.009, 0.009],
    ],
    6,
  );
}

// Gate guard. Keep the lacquer broad and leave a dark stroke between courses;
// the three snow-capped peaks repeat on the forehead and chest.
function sentry(b: Brush, armoured: boolean) {
  const blue = 10;
  function course(x: number, y: number, z: number, w: number, h: number, d: number) {
    b.plate(black, x, y - 0.009, z, w + 0.003, 0.018, d + 0.003, 1, 0.003);
    b.plate(blue, x, y, z, w, h, d, 0.88, 0.005);
  }
  function peaks(y: number, z: number, s: number) {
    for (const i of [-1, 0, 1]) {
      const x = i * 0.074 * s,
        h = (i === 0 ? 0.094 : 0.052) * s;
      b.loft(
        ivory,
        [
          [x, y, z, 0.057 * s, 0.012 * s],
          [x, y + h, z, 0.001],
        ],
        6,
        0,
      );
    }
  }
  b.joint = 'hood';
  mask(b, false, false, true);
  // Flared shikoro neck lames, black peak and a low, ribbed iron bowl.
  for (let i = 0; i < 3; i++) course(0, -0.29 + i * 0.126, -0.11, 0.542 - i * 0.047, 0.143, 0.39 - i * 0.021);
  b.loft(
    blue,
    [
      [0, 0.09, 0, 0.432, 0.382],
      [0, 0.24, -0.017, 0.392, 0.351],
      [0, 0.374, -0.029, 0.269, 0.251],
      [0, 0.427, -0.041, 0.11],
      [0, 0.439, -0.041, 0.001],
    ],
    26,
  );
  for (let i = 0; i < 9; i++) {
    const a = (i * tau) / 9;
    b.loft(
      ink,
      [
        [0.433 * sin(a), 0.12, 0.38 * cos(a), 0.016],
        [0.39 * sin(a), 0.24, 0.349 * cos(a) - 0.017, 0.012],
        [0.267 * sin(a), 0.375, 0.251 * cos(a) - 0.029, 0.012],
        [0.09 * sin(a), 0.437, 0.09 * cos(a) - 0.04, 0.006],
      ],
      5,
      0,
    );
  }
  b.plate(gold, 0, 0.426, -0.04, 0.118, 0.05, 0.099, 0.74, 0.002);
  b.plate(black, 0, 0.115, 0.085, 0.49, 0.053, 0.468, 0.84, 0.009);
  b.plate(blue, 0, 0.134, 0.04, 0.447, 0.051, 0.421, 0.91, 0.004);
  b.oval(black, 0, 0.24, 0.404, 0.17, 0.165, 0.04);
  peaks(0.18, 0.452, 1.04);
  for (const s of [-1, 1]) {
    b.loft(
      blue,
      [
        [0.356 * s, -0.23, 0.171, 0.093, 0.128],
        [0.36 * s, 0.064, 0.2, 0.081, 0.132],
        [0.436 * s, 0.21, 0.25, 0.022, 0.094],
        [0.491 * s, 0.244, 0.226, 0.002],
      ],
      9,
    );
    b.oval(gold, 0.368 * s, 0.029, 0.332, 0.029, 0.031, 0.019, 0, 6);
  }
  b.joint = 'chest';
  b.oval(ink, 0, 0.186, 0, 0.247, 0.261, 0.175);
  if (armoured) {
    // A bib, not a barrel. Bright rolled edges stop at the armpits. The
    // same three peaks are bound to the front, never printed on the back.
    for (let i = 0; i < 4; i++) {
      const y = -0.096 + 0.108 * i,
        width = 0.218 + i * 0.022;
      b.plate(black, 0, y, 0.122, width, 0.123, 0.084, 0.94, 0.005);
      b.plate(blue, 0, y + 0.009, 0.131, width, 0.112, 0.09, 0.98, 0.004);
      b.plate(i === 3 ? gold : silver, 0, y + 0.013, 0.134, width, 0.019, 0.094, 0.99, 0);
      for (const s of [-1, 1]) b.oval(gold, s * width * 0.66, y + 0.065, 0.201, 0.015, 0.015, 0.013, 0, 6);
    }
    b.oval(ink, 0, 0.253, 0.224, 0.096, 0.095, 0.019, 0.002);
    peaks(0.218, 0.245, 0.62);
    // Indigo folds gathered into a dark sash across the unplated back.
    b.oval(ink, 0, 0.141, -0.058, 0.258, 0.285, 0.147);
    for (let i = -2; i <= 2; i++) {
      b.loft(
        i % 2 ? shadow : black,
        [
          [i * 0.113, 0.377 - Math.abs(i) * 0.04, -0.119, 0.002],
          [i * 0.094, 0.235, -0.179 + i * i * 0.013, 0.056, 0.027],
          [i * 0.074, 0.07, -0.202 + i * i * 0.009, 0.034, 0.018],
          [i * 0.065, -0.074, -0.166, 0.004],
        ],
        7,
        0.002,
      );
    }
  } else {
    for (let i = 0; i < 3; i++) course(0, -0.076 + i * 0.066, 0, 0.225 + i * 0.008, 0.074, 0.171 + i * 0.004);
    b.plate(blue, 0, 0.126, 0, 0.239, 0.229, 0.175, 1.15);
  }
  for (const s of [-1, 1]) {
    if (!armoured) {
      b.oval(ink, 0, 0.249, s * 0.192, 0.091, 0.091, 0.014, 0.002);
      peaks(0.22, s * 0.208, 0.54);
    }
    // Sode hang from the shoulder yoke rather than spinning with the elbows.
    for (let i = 0; i < 4; i++) {
      const x = s * (0.32 - 0.021 * i),
        y = 0.118 + i * 0.07;
      course(x, y, 0, 0.132, 0.085, 0.198 - 0.012 * i);
      for (const j of [-1, 1])
        b.oval(i === 3 ? gold : ink, x + j * 0.044, y + 0.042, 0.189 - 0.012 * i, 0.011, 0.019, 0.012, 0, 5);
    }
  }
  b.joint = 'hips';
  if (armoured) knightSkirt(b, black, blue, gold);
  else for (let i = 0; i < 4; i++) course(0, -0.218 + 0.064 * i, 0, 0.348 - i * 0.025, 0.077, 0.249 - 0.019 * i);
  b.joint = 'hips';
  b.plate(black, 0, 0.035, 0, 0.235, 0.077, 0.19, 0.94);
  b.oval(gold, 0, 0.071, 0.18, 0.045, 0.037, 0.014);
  for (const side of ['R', 'L'] as const) {
    b.joint = `upper${side}`;
    b.oval(ink, 0, 0.124, 0, 0.097, 0.182, 0.099);
    b.joint = `arm${side}`;
    for (let i = 0; i < 3; i++) course(0, 0.032 + i * 0.07, 0, 0.092 - i * 0.009, 0.076, 0.086 - i * 0.008);
    b.joint = `thigh${side}`;
    b.oval(ink, 0, 0.193, 0, 0.137, 0.225, 0.145);
    b.joint = `boot${side}`;
    b.oval(black, 0, 0.038, -0.008, 0.072, 0.129, 0.064, 0.004);
    for (let i = 0; i < 2; i++) b.oval(blue, 0, 0.033 + i * 0.047, -0.044, 0.075, 0.033, 0.042, 0.003);
    b.joint = `shin${side}`;
    for (let i = 0; i < 4; i++) course(0, 0.038 + i * 0.074, 0, 0.092 - i * 0.006, 0.083, 0.106 - i * 0.007);
  }
  sword(b, false);
  // Clenched kote on the tsuka, separated by one open hand-width.
  if (armoured) {
    b.oval(gold, 0, 0, -0.237, 0.055, 0.055, 0.028, 0.005);
    b.oval(ivory, 0, 0, -0.261, 0.034, 0.034, 0.009, 0);
  }
  for (const pin of [gripR, gripL]) {
    const free = armoured && pin === gripL;
    if (free) b.joint = 'offhand';
    const z = free ? 0 : pin;
    b.oval(black, 0, 0, z, 0.069, 0.064, 0.047, 0.006);
    for (let i = -1; i <= 1; i++) b.oval(ink, 0, -0.027, z + i * 0.024, 0.062, 0.041, 0.013, 0.002, 7);
  }
}

export function model(kind: CharacterKind, variant: Costume = 'blade', armoured = false) {
  const b = new Brush(),
    boss = kind === 'shogun',
    c = kind === 'ninja' ? red : ink,
    scarf = kind === 'player' ? red : ink;
  if (variant === 'sorcerer') {
    conjurer(b);
    return bindRobe(b.geometry(), joints.indexOf('topString'), joints.indexOf('armR'), joints.indexOf('armL'));
  }
  if (variant === 'sorceress') return peony(b);
  if (variant === 'wisp') {
    playerCloth(b, true);
    b.floatJacket();
    paperVow(b);
    return b.geometry();
  }
  if (variant === 'wanderer') return wanderer(b);
  if (variant === 'heavy') {
    sentry(b, armoured);
    return b.geometry();
  }
  if (variant === 'berserker' || variant === 'lieutenant') {
    if (variant === 'lieutenant') lieutenant(b);
    else berserker(b);
    return b.geometry();
  }
  if (variant === 'banditKing' || variant === 'bandit') {
    if (variant === 'banditKing') warlord(b);
    else bandit(b);
    return b.geometry();
  }
  if (variant === 'dragonEmpress' || variant === 'hollowRonin') {
    if (variant === 'dragonEmpress') {
      empress(b);
      return b.geometry();
    } else {
      ronin(b);
      sword(b, false, true);
    }
    b.joint = 'neck';
    b.oval(25, 0, 0, -0.033, 0.287, 0.151, 0.313);
    return b.geometry();
  }
  const temple = variant === 'shogun' && armoured;
  if (temple) templeArmour(b);
  else if (boss) armor(b);
  else {
    if (kind === 'player') playerHood(b);
    else if (wearsJacket(variant)) rivalHood(b, variant);
    else hood(b, c);
    if (variant === 'phantom') {
      for (const side of [-1, 1])
        for (let i = 0; i < 3; i++) {
          const x = side * (0.3 - i * 0.039),
            z = -0.12 - i * 0.06;
          b.loft(
            black,
            [
              [x, 0.09, z, 0.1],
              [x * 1.14, -0.18, z - 0.085, 0.067],
              [x * 1.2, -0.31, z - 0.16, 0.025],
              [x * 1.42, -0.49 - 0.11 * i, z - 0.39, 0.001],
            ],
            7,
          );
        }
    }
    if (kind === 'player' || wearsJacket(variant)) playerCloth(b);
    else {
      b.joint = 'hips';
      b.plate(shadow, 0, 0.018, 0, 0.188, 0.096, 0.153, 0.97, 0.004);
      for (const side of [-1, 1]) {
        b.loft(
          c,
          [
            [0, 0.074, 0, 0.14, 0.12],
            [side * 0.05, 0.023, -0.046, 0.133, 0.103],
            [side * 0.12, -0.12, -0.088, 0.106, 0.093],
            [side * 0.19, -0.24, -0.158, 0.07, 0.037],
            [side * 0.14, -0.324, -0.263, 0.002],
          ],
          12,
          0.007,
        );
      }
    }
    b.joint = 'sash';
    b.loft(
      black,
      [
        [0.167, 0.106, 0.185, 0.024],
        [0.175, 0.047, 0.068, 0.031],
        [0.187, -0.09, -0.255, 0.031],
        [0.22, -0.235, -0.618, 0.02],
      ],
      10,
      0.007,
    );
    b.oval(gold, 0.166, 0.095, 0.16, 0.036, 0.032, 0.026);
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
  for (const side of ['L', 'R'] as const) {
    if (kind === 'player' || (!boss && wearsJacket(variant))) continue;
    const sign = side === 'R' ? -1 : 1;
    b.joint = `upper${side}`;
    if (boss) {
      b.oval(black, 0, 0.149, 0, 0.132, 0.213, 0.129);
    } else {
      b.loft(
        c,
        [
          [0, -0.058, 0, 0.012],
          [0, -0.016, 0, 0.079],
          [0, 0.048, 0, 0.096],
          [0, 0.168, 0, 0.087],
          [0, 0.231, 0, 0.069],
          [0, 0.255, 0, 0.028],
        ],
        14,
        0.007,
      );
      b.loft(
        c,
        [
          [0, 0.05, 0, 0.07],
          [-0.022 * sign, 0.159, -0.055, 0.044],
          [-0.049 * sign, 0.181, -0.092, 0.02],
          [-0.062 * sign, 0.212, -0.092, 0.001],
        ],
        7,
        0.004,
      );
    }
    if (boss) {
      b.joint = `boot${side}`;
      // Follow the pitched ankle bone along the ground, not down into it.
      const shoe: Ring[] = [];
      for (const [depth, width, height] of [
        [-0.092, 0.085, 0.036],
        [-0.077, 0.103, 0.057],
        [0.049, 0.117, 0.063],
        [0.158, 0.128, 0.049],
        [0.23, 0.107, 0.024],
        [0.248, 0.001, 0.001],
      ]) {
        const down = 0.101 - height;
        shoe.push([0, depth * 0.86 + down * 0.51, down * 0.86 - depth * 0.51, width, height]);
      }
      // Close the heel: otherwise the trailing boot shows the floor
      // through its back when the ankle rolls forward off the stone.
      if (variant === 'shogun') shoe.unshift([0, shoe[0][1], shoe[0][2], 0]);
      b.loft(black, shoe, 12, 0.002, [1, 0, 0], true);
      b.oval(40, 0, 0.006, -0.049, 0.109, 0.069, 0.092, 0.003);
    }
    b.joint = `arm${side}`;
    if (boss) {
      b.oval(black, 0, 0.288, 0, 0.083, 0.107, 0.078, 0.004, 12);
      for (let i = 0; i < 3; i++) b.oval(40, 0, 0.265 + 0.036 * i, 0, 0.088 - 0.004 * i, 0.032, 0.081, 0.002, 9);
      b.plate(40, 0, 0.021, 0, 0.122, 0.229, 0.114, 0.68);
      b.plate(41, 0, 0.035, 0, 0.125, 0.038, 0.117, 0.93, 0);
      b.plate(41, 0, 0.218, 0, 0.09, 0.023, 0.085, 0.98, 0);
    } else
      for (let i = 0; i < 3; i++)
        b.plate(shadow, 0, 0.117 + i * 0.045, 0, 0.063 - i * 0.006, 0.037, 0.064 - i * 0.005, 0.97, 0.002);
    b.joint = `thigh${side}`;
    if (boss) {
      b.plate(black, 0, 0.038, 0, 0.129, 0.351, 0.15, 1.1);
    } else {
      // Broad hakama fold breaking to a fine point behind the knee.
      b.loft(
        c,
        [
          [0, -0.021, 0, 0.053],
          [0, 0.061, 0, 0.116],
          [0, 0.216, 0.016, 0.121, 0.127],
          [0, 0.307, 0.008, 0.093, 0.1],
          [0, 0.348, 0, 0.068],
          [0, 0.365, 0, 0.01],
        ],
        14,
        0.007,
      );
      for (let i = 0; i < 2; i++)
        b.loft(
          c,
          [
            [0, 0.151, 0, 0.087],
            [sign * 0.04, 0.232, 0.093, 0.062],
            [sign * 0.042, 0.303, 0.103, 0.026],
            [sign * 0.074, 0.328 + i * 0.043, 0.122 + i * 0.009, 0.001],
          ],
          7,
          0.003,
        );
    }
    b.joint = `shin${side}`;
    if (boss) {
      b.plate(black, 0, 0.014, 0, 0.121, 0.395, 0.125, 0.688);
      b.oval(40, 0, 0.189, -0.061, 0.093, 0.186, 0.054, 0.005);
      b.plate(41, 0, 0.033, 0, 0.125, 0.026, 0.128, 0.966, 0);
      if (temple) templeGreaves(b, side);
    }
  }
  if (variant === 'archer') archer(b);
  else sword(b, boss, false, temple);
  if (variant === 'shogun') {
    if (armoured) {
      // Lacquered saya. The existing sash socket is unused by the master;
      // keep the throat at the origin so the sheath can slide along the steel.
      b.joint = 'sash';
      b.loft(
        black,
        [
          [0, 0, 0, 0.068],
          [0, 0, 0.16, 0.065],
          [0, 0, 0.82, 0.045],
          [0, 0, 0.91, 0.037],
        ],
        12,
        0.005,
      );
      for (const z of [0, 0.08, 0.865]) {
        const r = z > 0.5 ? 0.046 : 0.073;
        b.loft(
          41,
          [
            [0, 0, z, r],
            [0, 0, z + 0.028, r],
          ],
          12,
          0.002,
        );
      }
    }
    b.joint = 'offhand';
    const axis: Point = [0, 1, 0];
    if (temple) {
      templeStroke(b);
      lining(b);
      return scored(b.geometry(), joints);
    }
    b.loft(
      ink,
      [
        [0, -0.005, -0.24, 0.043, 0.01],
        [0, 0, 0, 0.033, 0.015],
        [0, -0.002, 0.64, 0.009, 0.008],
        [0, 0, 1, 0.001],
      ],
      6,
      0.002,
      axis,
    );
    b.loft(
      41,
      [
        [0, 0.033, -0.25, 0.011],
        [0, 0.028, 0.01, 0.01],
        [0, 0.006, 0.88, 0.001],
      ],
      5,
      0,
      axis,
    );
  }
  return b.geometry();
}
