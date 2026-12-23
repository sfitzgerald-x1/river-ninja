import * as T from 'three';
import { Rng } from '../../core/math';

/** Local X follows the grain. A seat uses a single trunk; a sight screen
 * stacks several and Forms fills in the dark heart behind the seams. */
export function logPile(length: number, height: number, depth: number, rng: Rng, rows = Math.max(2, Math.round(height / .57))) {
  const xyz: number[] = [], rgb: number[] = [], indices: number[] = [];
  const half = length / 2, sides = 20, cuts = Math.ceil(length / .56);
  const vertex = (x: number, y: number, z: number, c: T.Color) => {
    xyz.push(x, y, z);
    rgb.push(c.r, c.g, c.b);
    return xyz.length / 3 - 1;
  };
  const quad = (a: number, b: number, c: number, d: number) => indices.push(a, b, c, a, c, d);
  const coal = new T.Color('#251e1c'), lichen = new T.Color('#89914b');
  const weights = Array.from({ length: rows }, () => rng.range(.8, 1.2));
  const unit = height / weights.reduce((a, b) => a + b, 0);
  let base = 0;
  for (const [row, weight] of weights.entries()) {
    const rise = weight * unit, y = base + rise / 2;
    const crown = row === weights.length - 1;
    const bark = new T.Color(rng.pick(['#675044', '#49352f', '#675646', '#57403a', '#75604e']));
    const cut = new T.Color(rng.pick(['#ce9d69', '#c29674', '#daaf78', '#b58460']));
    const left = -half + rng.range(.004, .043), right = half - rng.range(.004, .043);
    const radius = depth * rng.range(.391, .44);
    // Reuse the angular scars down the length of one trunk, but not the
    // next. Broken olive washes gather on the shaded flank and in the forks.
    const scars = Array.from({ length: sides }, () => rng.range(.35, 1.28));
    const start = xyz.length / 3;
    for (let k = 0; k <= cuts; k++) {
      const x = left + (right - left) * k / cuts;
      const bow = (k === 0 || k === cuts) ? 0 : rng.range(-.024, .024);
      for (let i = 0; i < sides; i++) {
        const a = i * 2 * Math.PI / sides, u = Math.cos(a), v = Math.sin(a);
        const r = .94 + .048 * scars[i] + rng.range(-.031, .036);
        const moss = Math.max(0, .54 * u - .42 * v + rng.range(-.67, .55));
        const tint = bark.clone().lerp(lichen, Math.min(1, moss)).multiplyScalar(scars[i] * rng.range(.58, 1.35));
        const dy = u * rise * .54 * r;
        // A low crooked crown above the topmost join; one high spot at
        // the authored slide height. Keep the bottom buried in the bank.
        const top = crown && u > 0;
        const py = top ? y + u * (rise / 2 - (k === 1 ? 0 : rng.range(.012, .081))) : y + dy + bow;
        vertex(x, Math.max(0, py), radius * v * r + bow, tint);
        if (!k) continue;
        const p = start + k * sides + i, q = start + k * sides + (i + 1) % sides;
        quad(p - sides, q - sides, q, p);
      }
    }
    // Broken dry-brush flecks along the grain, never across it. Lay each
    // tapered streak on a single bark triangle to follow the bow exactly.
    const brush = new Rng(1729 + row * 13 + cuts);
    for (let k = 0; k < cuts; k++) for (let i = 0; i < sides; i++) {
      const a = (i + .5) * 2 * Math.PI / sides;
      if (Math.abs(Math.sin(a)) < .4 || brush.chance(.37)) continue;
      const p = start + k * sides + i, q = p + 1, t = q + sides;
      const stroke = brush.chance(.64) ? coal : Math.sin(a) < 0 ? lichen : cut;
      const f = brush.range(.24, .86), width = brush.range(.055, .23);
      const dab = (u: number, v: number, c: T.Color) => {
        const coord = (j: number) => (1 - u) * xyz[3 * p + j] + (u - v) * xyz[3 * q + j] + v * xyz[3 * t + j];
        return vertex(coord(0), coord(1) + .004 * Math.cos(a), coord(2) + .004 * Math.sin(a), c);
      };
      indices.push(dab(f - width, .01, stroke), dab(f, .035, stroke), dab(f, f * .97, bark));
    }
    // Eccentric growth rings, with radial checks running in from the edge.
    for (const end of [-1, 1]) {
      const x = end < 0 ? left : right, edge = start + (end < 0 ? 0 : cuts * sides);
      const cy = y + rng.range(-.04, .04), cz = rng.range(-.046, .046);
      let outer = edge;
      for (const [ratio, light] of [[.88, .28], [.84, 1.16], [.64, .94], [.595, .52], [.56, .98], [.33, .82], [.28, .42], [.24, .84]]) {
        const inner = xyz.length / 3;
        for (let i = 0; i < sides; i++) {
          const f = ratio + .014 * Math.sin(i * 2 + ratio * 5);
          vertex(x, cy + (xyz[3 * (edge + i) + 1] - cy) * f, cz + (xyz[3 * (edge + i) + 2] - cz) * f,
            cut.clone().multiplyScalar(light * rng.range(.79, 1.14)));
          const j = (i + 1) % sides;
          if (end > 0) quad(outer + i, outer + j, inner + j, inner + i);
          else quad(outer + j, outer + i, inner + i, inner + j);
        }
        outer = inner;
      }
      const heart = vertex(x, cy, cz, coal);
      for (let i = 0; i < sides; i++) {
        const p = outer + i, q = outer + (i + 1) % sides;
        indices.push(heart, end > 0 ? p : q, end > 0 ? q : p);
      }
      for (let n = 0; n < 3; n++) {
        const a = rng.range(0, Math.PI * 2), u = Math.cos(a), v = Math.sin(a);
        const split = (f: number, off: number) => vertex(x + end * .002, cy + u * rise * f / 2 - v * off, cz + v * radius * f + u * off, coal);
        const p = split(.82, -.012), q = split(.82, .012), tip = split(rng.range(.15, .57), .014);
        indices.push(tip, end > 0 ? p : q, end > 0 ? q : p);
      }
    }
    base += rise;
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
  g.setAttribute('patina', new T.Float32BufferAttribute(rgb, 3));
  g.setIndex(indices);
  return g;
}
