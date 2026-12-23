import * as T from 'three';
import type { Solid } from '../../core/contract';
import { Rng, type Box3 } from '../../core/math';

const buildings = new Set(['stable-long', 'stable-barn', 'stable-shed']);
const props = new Set([
  'stable-crates', 'stable-cart', 'stable-trough', 'stable-hay', 'stable-rail', 'stable-fence', 'stable-lookout',
  'stable-bamboo', 'stable-lantern-house',
]);

/** Groups are local to a leg; ordinary hamlets use the same roof and porch tags. */
export function stablePieces(walls: readonly Solid[]) {
  const pieces = new Set<Solid>();
  const houses = new Set<number>();
  for (const s of walls)
    if (s.leg === 4 && s.tag) {
      if (buildings.has(s.tag)) {
        if (s.group !== undefined) houses.add(s.group);
        pieces.add(s);
      } else if (props.has(s.tag)) pieces.add(s);
    }
  if (!pieces.size) return;
  for (const s of walls)
    if (s.leg === 4 && s.group !== undefined && houses.has(s.group) && (s.tag === 'village-roof' || s.tag === 'porch'))
      pieces.add(s);
  return pieces;
}

// Rectangles in the offline painting (stables.bake.mjs), inset for mip filtering.
type Patch = readonly [number, number, number, number];
const plain: Patch = [2024, 2024, 0, 0],
  cloth: Patch = [1553, 5, 226, 412],
  straw: Patch = [1553, 431, 476, 300];
const fire: Patch = [1553, 749, 476, 378],
  tack: Patch = [1553, 1143, 470, 506],
  snow: Patch = [1554, 1668, 474, 312];
// Opaque spatter inside the cart ruts. Stretch narrow strips into fibres;
// leave the same flecks broad and cool on weathered granite.
const flecks: Patch = [810, 850, 215, 204];
const ink = '#211c21',
  tar = '#352627',
  cedar = '#64412f',
  iron = '#33333c',
  stone = '#746962',
  frost = '#dee4e5';
const boards = ['#543424', '#67412f', '#82553a', '#4c2e26', '#734c37'];
const cube = new T.BoxGeometry(),
  sheet = new T.PlaneGeometry(),
  rim = new T.TorusGeometry(0.91, 0.09, 5, 20);
const sphere = new T.SphereGeometry(1, 8, 5),
  drum = new T.CylinderGeometry(1, 1, 1, 12),
  rick = new T.CylinderGeometry(0.78, 1, 1, 16),
  crown = new T.ConeGeometry(1, 1, 16);
const mid = ({ min: a, max: b }: Box3) => ({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, w: b.x - a.x, d: b.z - a.z, h: b.y - a.y });

/** One indexed mesh for the yard; trail cover is culled independently. */
class Timber {
  private xyz: number[] = [];
  private rgb: number[] = [];
  private uv: number[] = [];
  private indices: number[] = [];
  private decals: number[] = [];
  private readonly rng = new Rng(4518);
  private wood() {
    return this.rng.pick(boards);
  }

  private stamp(
    shape: T.BufferGeometry,
    colour: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rx = 0,
    ry = 0,
    rz = 0,
    patch = plain,
    roof?: Box3,
    mirrorX = false,
    mirrorZ = false,
  ) {
    const matrix = new T.Matrix4()
      .makeRotationFromEuler(new T.Euler(rx, ry, rz, 'YXZ'))
      .scale(new T.Vector3(w, h, d))
      .setPosition(x, y, z);
    const { position, normal, uv, color: stain } = shape.attributes,
      index = shape.index!,
      base = this.xyz.length / 3;
    const p = new T.Vector3(),
      n = new T.Vector3(),
      t = new T.Color(colour);
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i).applyMatrix4(matrix);
      n.fromBufferAttribute(normal, i).transformDirection(matrix);
      this.xyz.push(p.x, p.y, p.z);
      let u = uv.getX(i),
        v = 1 - uv.getY(i),
        light = patch === plain ? 0.82 + 0.29 * n.y - 0.12 * n.x + 0.11 * n.z : 1;
      // Project one broken drift across the entire stack. Let it spill onto
      // the vertical lips, without rounding off a single walkable tread.
      if (roof) {
        const { min, max } = roof;
        u = (p.x - min.x) / (max.x - min.x);
        v = (p.z - min.z) / (max.z - min.z);
        if (n.y < 0) light = 0.15;
        else if (!n.y) {
          const drop = 1 - uv.getY(i);
          u -= n.x * drop * 0.051;
          v -= n.z * drop * 0.042;
          light = 0.89 - 0.24 * drop;
        }
        if (mirrorX) u = 1 - u;
        if (mirrorZ) v = 1 - v;
      }
      if (stain) this.rgb.push(stain.getX(i) * light, stain.getY(i) * light, stain.getZ(i) * light);
      else this.rgb.push(t.r * light, t.g * light, t.b * light);
      this.uv.push((patch[0] + patch[2] * u) / 2048, 1 - (patch[1] + patch[3] * v) / 2048);
    }
    const target = shape === sheet ? this.decals : this.indices;
    for (let i = 0; i < index.count; i++) target.push(base + index.getX(i));
  }
  private box(colour: string, x: number, y: number, z: number, w: number, h: number, d: number, rx = 0, ry = 0, rz = 0) {
    this.stamp(cube, colour, x, y, z, w, h, d, rx, ry, rz);
  }
  private panel(tile: Patch, x: number, y: number, z: number, w: number, h: number, side = false) {
    this.stamp(sheet, '#fff', x, y + h / 2, z, w, h, 1, 0, side ? -Math.PI / 2 : 0, 0, tile);
  }

  private post(x: number, y: number, z: number, h: number) {
    this.box(stone, x, y + 0.16, z, 0.32, 0.32, 0.32);
    this.box(this.wood(), x, y + h / 2, z, 0.24, h, 0.24);
    for (const t of [0.41, h - 0.51]) this.box(iron, x, y + t, z, 0.26, 0.146, 0.26);
  }
  private lantern(x: number, y: number, z: number) {
    this.box(ink, x, y + 0.35, z, 0.045, 0.65, 0.045);
    this.stamp(sphere, '#ef812d', x, y, z, 0.16, 0.27, 0.16);
    for (const s of [-1, 1]) this.stamp(drum, ink, x, y + s * 0.24, z, 0.11, 0.07, 0.11);
    this.box('#ffcc60', x - 0.155, y, z, 0.025, 0.24, 0.036);
  }
  private bale(x: number, y: number, z: number, w: number, h: number, d: number, tint = '#fff') {
    this.stamp(cube, tint, x, y + h / 2, z, w, h, d, 0, 0, 0, straw);
    for (const s of [-1, 1]) this.box('#81562d', x + s * w * 0.32, y + h * 0.5, z, 0.033, h + 0.003, d + 0.005);
  }

  house(body: Solid, pieces: ReadonlySet<Solid>) {
    const { box, tag } = body,
      { x, z, w, d } = mid(box),
      top = box.max.y;
    const family = Array.from(pieces).filter((s) => s.group !== undefined && s.group === body.group);
    const porch = family.find((s) => s.tag === 'porch')?.box;
    const barn = tag === 'stable-barn',
      smith = tag === 'stable-shed';
    const sign = porch && mid(porch).x > x ? 1 : -1;
    const front = x + sign * (w / 2 - 0.12),
      back = x - sign * (w / 2 - 0.12);
    const y = porch?.max.y ?? box.min.y + 0.17,
      h = top - y;
    const base = box.min.y;
    this.box(stone, x, (base + y) / 2, z, w, y - base, d);
    this.box('#20191d', back, y + h / 2, z, 0.22, h, d);
    for (const side of [-1, 1]) {
      const p = z + side * (d / 2 - 0.12),
        count = Math.ceil(w / 0.29);
      for (let i = 0; i < count; i++)
        this.box(this.wood(), box.min.x + ((i + 0.5) * w) / count, y + h / 2, p, w / count - 0.003, h, 0.14);
      for (const v of [0.32, h - 0.73, h - 0.18]) this.box(tar, x, y + v, p + side * 0.066, w, 0.16, 0.12);
      for (const xx of [x, back]) this.post(xx, y, p, h);
      if (!smith) {
        this.panel(cloth, x, top - 2.21, p + side * 0.19, 1.01, 1.89);
        this.box(ink, x, top - 0.32, p + side * 0.16, 1.31, 0.08, 0.08);
      }
      if (barn && side < 0) {
        for (const q of [-1, 1]) {
          this.box(tar, x + q * w * 0.44, y + h * 0.5, p - 0.115, 0.175, h, 0.12);
          this.box(cedar, x + q * w * 0.27, y + h * 0.51, p - 0.132, w * 0.42, 0.126, 0.1, 0, 0, q * 0.67);
        }
        this.box(cedar, x, y + 0.63, p - 0.13, w * 0.92, 0.14, 0.14);
      }
    }
    // Half doors and a sill close each collision face. The space above is
    // genuinely open, with the partition and bedding set back in shadow.
    const count = smith || barn ? 2 : 4,
      l = (d - 0.24) / count;
    for (let j = 0; j <= count; j++) {
      const u = box.min.z + 0.12 + j * l;
      this.post(front, y, u, h);
      this.box(tar, x, top - 0.24, u, w + 0.56, 0.22, 0.23);
      for (const q of [-1, 1])
        if ((j > 0 && q < 0) || (j < count && q > 0)) this.box(cedar, front, top - 0.63, u + q * 0.35, 0.16, 0.16, 1.05, -q * 0.75);
      if (j === count) break;
      const k = u + l / 2;
      if (j && !smith) {
        this.box(tar, x, y + 0.63, u, w - 0.1, 1.26, 0.125);
        this.box(cedar, x, y + 1.29, u, w, 0.14, 0.17);
      }
      if (barn) {
        this.box(ink, front - 1.04, y + h * 0.5, k, 0.12, h, l);
        for (let m = 0; m < 2; m++)
          for (let v = 0; v < 3 + ((j + m) % 2); v++)
            this.bale(front - 0.49, y + v * 0.53, k + (m - 0.5) * l * 0.45, 0.93, 0.53, l * 0.43);
        // The fourth bale reaches within 30 cm of the lowered barn eave.
        const trim = 0.3;
        for (let m = 0; m < 6; m++) this.box(this.wood(), front, top - trim / 2, u + ((m + 0.5) * l) / 6, 0.12, trim, l / 7);
      } else if (!smith) {
        this.box('#211a20', front + 1.88, y + h * 0.5, k, 0.14, h, l);
        const closed = j === count - 1,
          n = closed ? 10 : 8;
        for (let m = 0; m < n; m++)
          this.box(
            this.wood(),
            front,
            y + (closed ? h / 2 : 0.44),
            u + ((m + 0.5) * l) / n,
            0.13,
            closed ? h : 0.88,
            closed ? l / n - 0.01 : l / n - 0.05,
          );
        if (closed) {
          this.panel(cloth, front - 0.128, y + 1, k, 0.95, 1.74, true);
          this.lantern(front - 0.25, top - 0.8, k + 0.88);
        } else {
          for (const v of [0.18, 0.86]) this.box(cedar, front, y + v, k, 0.15, 0.12, l);
          this.box('#a67444', front - 0.08, y + 0.49, k, 0.064, 0.09, l * 0.85, -0.31);
          this.box(cedar, front, y + 2.21, u + 0.65, 0.19, 0.105, 1.3);
          this.panel(tack, front - 0.16, y + 0.96, u + 0.65, 1.02, 1.31, true);
          if (j !== 1) for (let i = 0; i < 2; i++) this.bale(front + 0.66, y + i * 0.6, k + 0.48, 0.89, 0.6, 0.75);
          for (let i = 0; i < 13; i++)
            this.box(
              this.rng.pick(['#bf9041', '#dbb76a']),
              front + 0.02,
              y + 0.934,
              k + this.rng.range(-0.95, 0.95),
              0.24,
              0.017,
              0.03,
              0,
              this.rng.range(0, Math.PI),
            );
        }
      }
    }
    for (const v of [0.33, 0.11]) this.box(ink, front, top - v, z, 0.31, 0.21, d + 0.24);
    if (smith) this.forge(front, y, z, h);
    if (!smith && !barn) {
      this.lantern(front - 0.24, top - 0.82, box.min.z + 0.24);
      this.panel(cloth, front - 0.16, top - 1.91, z, 0.76, 1.58, true);
    }
    const courses = family.filter((s) => s.tag === 'village-roof').sort((a, b) => a.box.max.y - b.box.max.y);
    for (const course of courses) {
      const b = course.box,
        m = mid(b);
      this.stamp(cube, '#fff', m.x, b.max.y - m.h / 2, m.z, m.w, m.h, m.d, 0, 0, 0, snow, courses[0].box, barn, smith);
      if (course !== courses[0]) continue;
      for (const side of [-1, 1]) {
        this.box(ink, x + side * (m.w / 2 - 0.06), top + 0.018, z, 0.12, 0.12, m.d);
        for (let i = 0; i < Math.floor(m.d * 2); i++)
          this.box(cedar, x + side * (w / 2 + 0.25), top - 0.077, b.min.z + 0.26 + i * 0.5, 0.96, 0.15, 0.14);
      }
    }
  }

  private forge(front: number, y: number, z: number, h: number) {
    // Coals recessed under the masonry hood, not a free-standing campfire.
    const f = z - 1.34;
    this.box(ink, front + 1.93, y + h / 2, z, 0.14, h, 5.9);
    this.box('#633425', front + 0.55, y + 0.51, f, 1.3, 1.02, 2.6);
    this.box('#cf6428', front + 0.5, y + 1.055, f, 1.21, 0.08, 2.45);
    this.panel(fire, front + 0.21, y + 1.09, f, 2.36, 1.54, true);
    for (const side of [-1, 1])
      for (let i = 0; i < 8; i++)
        this.box(i % 2 ? '#6c4b3c' : '#84523a', front + 0.53, y + 0.14 + i * 0.31, f + side * 1.2, 1.25, 0.3, 0.33);
    this.box('#402a24', front + 0.55, y + 2.72, f, 1.31, 0.51, 2.8);
    const anvil = front + 0.25;
    this.box(cedar, anvil, y + 0.43, z + 0.71, 0.52, 0.86, 0.51);
    this.box(iron, anvil, y + 0.93, z + 0.71, 0.43, 0.2, 0.8);
    this.box('#171722', anvil, y + 1.06, z + 0.71, 0.58, 0.14, 1.13);
    this.box(cedar, front + 0.13, y + 2.72, z + 1.65, 0.15, 0.14, 2.6);
    this.panel(tack, front + 0.03, y + 1.07, z + 1.65, 1.74, 1.7, true);
  }

  // Continuous even without the atlas. Turn the ends of the hip up over
  // a dark eave; round and break the drift on each sheaf independently.
  private snowCap(x: number, top: number, z: number, w: number, d: number, hip: boolean) {
    const cap = new T.BoxGeometry(w, 1, d, 10, 1, 12), p = cap.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) * 2 / w, v = p.getZ(i) * 2 / d;
      const lip = Math.max(Math.abs(u), 1.8 * Math.abs(v) - .8);
      const wave = Math.sin(u * 7 + v * 4 + x * 2) * Math.cos(v * 12 - u * 3);
      const fall = hip ? .36 * (1 - (1 - lip) ** 2) - .105 * (u * v) ** 4 + .034 * wave * lip
        : .205 * u * u + .16 * v * v + .076 * wave;
      const bottom = hip ? -.525 + .113 * (u * v) ** 4 : -.55 + .051 * wave;
      p.setY(i, p.getY(i) > 0 ? -Math.max(0, fall) : bottom);
    }
    cap.computeVertexNormals();
    this.stamp(cap, frost, x, top, z, 1, 1, 1, 0, 0, 0, hip ? snow : [1562, 1676, 174, 104]);
    if (hip) {
      for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) - .095);
      this.stamp(cap, '#343339', x, top, z, .986, 1, .993);
    }
    cap.dispose();
  }

  private lash(x: number, y: number, z: number, w: number, d: number, slope: number) {
    const cord = (path: T.Vector3[], radius: number, closed: boolean, colour: string) => {
      const tube = new T.TubeGeometry(new T.CatmullRomCurve3(path, closed), path.length * 2, radius, 5, closed);
      // Tighten the curves to the sheaf: spline overshoot must not move
      // the visible edge outside the cover the player runs against.
      const p = tube.attributes.position;
      for (let i = 0; i < p.count; i++) {
        p.setX(i, T.MathUtils.clamp(p.getX(i), -w / 2, w / 2));
        p.setZ(i, T.MathUtils.clamp(p.getZ(i), -d / 2, d / 2));
      }
      this.stamp(tube, colour, x, y, z, 1, 1, 1, 0, 0, 0, flecks);
      tube.dispose();
    };
    const a = w / 2 - .023, b = d / 2 - .023;
    for (let k = -1; k <= 1; k++) {
      const path: T.Vector3[] = [];
      for (const sign of [-1, 1]) for (const [u, v] of [[-a + .105, -b], [0, -b], [a - .105, -b], [a, -b + .105], [a, 0], [a, b - .105]]) {
        const sag = .06 * (u * u + v * v) + slope * u * sign;
        path.push(new T.Vector3(u * sign, sag + k * (.049 + .009 * Math.sin(v + k)), v * sign));
      }
      cord(path, .026, true, k ? '#d5b896' : '#f1daaf');
    }
    for (const sign of [-1, 1]) {
      this.stamp(sphere, '#62472e', x, y + .022, z + sign * (b - .026), .087, .095, .046);
      cord([[0, 0], [.043, -.114], [.018, -.2], [-.016, -.27]].map(([u, v]) => new T.Vector3(sign * u, v, sign * b)), .022, false, '#e9c496');
    }
  }

  private bamboo(b: Box3) {
    const { x, z, w, d, h } = mid(b), top = b.max.y;
    const rng = new Rng(381), cane = new T.CylinderGeometry(.94, 1, 1, 8), joint = new T.CylinderGeometry(1, 1, 1, 8, 1, true);
    const greens = ['#617364', '#829175', '#9b9966', '#98854a', '#626447', '#a6a884'];
    // Show only the outside row. The deep green centre closes the spaces
    // between stalks and the two sheaves all the way down to the snow.
    this.box('#242921', x, b.min.y + (h - .35) / 2, z, w - .15, h - .35, d - .14);
    for (let i = 0; i < 12; i++) for (let j = 0; j < 7; j++) {
      if (i && i < 11 && j && j < 6) continue;
      const u = b.min.x + (i + .5) * w / 12, v = b.min.z + (j + .5) * d / 7;
      const tall = (i === 2 && j === 0) || (i === 11 && j === 4);
      const cut = top - (tall ? .015 : rng.range(.21, .54)), radius = rng.range(.075, .095);
      const grain: Patch = [rng.int(810, 890), 865, 117, 161];
      this.stamp(cane, rng.pick(greens), u, (cut + b.min.y) / 2, v, radius, cut - b.min.y, radius, 0, 0, 0, grain);
      this.stamp(cane, '#ab925f', u, cut, v, radius, .021, radius);
      this.stamp(cane, '#251e18', u, cut + .012, v, radius * .68, .006, radius * .68);
      if (!j && (tall || rng.chance(.5))) this.box('#241f18', u, cut - .235, v - radius * .94, .011, .47, .009, 0, 0, .044);
      for (let y = cut - rng.range(.14, .48); y > b.min.y + .35; y -= rng.range(.56, .83)) {
        this.stamp(joint, '#302c23', u, y - .014, v, radius + .006, .037, radius + .006);
        this.stamp(joint, '#8b8459', u, y, v, radius + .009, .023, radius + .009);
      }
    }
    cane.dispose(); joint.dispose();
    for (const side of [-1, 1]) {
      const u = x + side * w / 4;
      this.snowCap(u, top - (side < 0 ? .155 : .083), z, w / 2 - .03, d - .106, false);
      this.lash(u, top - 1.02 + side * .047, z, w / 2, d, side * .075);
      this.lash(u, top - 2.32 - side * .034, z, w / 2, d, -side * .047);
    }
  }

  private lanternHouse(b: Box3) {
    const { x, z, w, d, h } = mid(b), top = b.max.y;
    const slate = '#302e30', granite = '#645f54', rng = new Rng(815);
    const course = (c: string, drop: number, height: number, inset: number) =>
      this.box(c, x, top - drop - height / 2, z, w - inset * 2, height, d - inset * 2);
    // Stagger the joints of the plinth beneath one long bank of amber
    // lattice windows. No round lamp or free-standing pickup glow here.
    // Carry the backing out behind the chipped corners of the plinth.
    course(slate, 1.28, h - 1.28, .073);
    const moss = new T.Color('#74835f');
    for (let row = 0; row < 3; row++) {
      const n = row % 2 ? 4 : 3, depth = (d - .08) / n;
      for (let i = 0; i < n; i++) {
        const block = new T.BoxGeometry(1, 1, 1, 8, 4, 6), p = block.attributes.position;
        const stone = new T.Color(rng.pick(['#b1c5d7', '#9aacbd', '#c3cbd0', '#99adc8']));
        const rgb = new T.BufferAttribute(new Float32Array(p.count * 3), 3);
        for (let k = 0; k < p.count; k++) {
          const u = p.getX(k), v = p.getY(k), t = p.getZ(k);
          const chip = Math.abs(u) + Math.abs(v) + Math.abs(t) > 1.27 ? rng.range(.89, .96) : rng.range(.974, 1);
          p.setXYZ(k, u * chip, v * chip + rng.range(-.028, .028), t * chip);
          const wet = Math.sin(u * 8 + t * 6 + i) + row * .29 - v + rng.range(-1.2, .2);
          const c = stone.clone().lerp(moss, T.MathUtils.clamp(wet, 0, 1)).multiplyScalar(rng.range(.48, 1.21));
          rgb.setXYZ(k, c.r, c.g, c.b);
        }
        block.setAttribute('color', rgb);
        this.stamp(block, '#fff', x, top - 1.60 - row * .387, b.min.z + .04 + (i + .5) * depth,
          w - .106, .387, depth, 0, 0, 0, flecks);
        block.dispose();
      }
    }
    this.stamp(cube, '#a5aeb5', x, top - 1.346, z, w - .014, .151, d - .014, 0, 0, 0, flecks);
    course(slate, 1.225, .064, .032);
    // Soot at both edges of the paper, only a weak amber line in the middle.
    const paper = new T.BoxGeometry(1, 1, 1, 4, 5, 8), p = paper.attributes.position;
    const wash = new T.BufferAttribute(new Float32Array(p.count * 3), 3);
    for (let i = 0; i < p.count; i++) {
      const light = 1 - 1.85 * Math.abs(p.getY(i));
      const c = new T.Color('#613a29').lerp(new T.Color('#eca65c'), light * rng.range(.64, 1.1));
      wash.setXYZ(i, c.r, c.g, c.b);
    }
    paper.setAttribute('color', wash);
    this.stamp(paper, '#fff', x, top - .89, z, w - .21, .70, d - .21, 0, 0, 0, [1562, 1676, 174, 104]);
    paper.dispose();
    for (const side of [-1, 1]) {
      const u = x + side * (w / 2 - .15), v = z + side * (d / 2 - .15);
      for (const end of [-1, 1]) this.stamp(cube, '#81898b', u, top - .90, z + end * (d / 2 - .15), .19, .73, .19, 0, 0, 0, flecks);
      for (let i = -3; i <= 3; i++) this.box(slate, u + side * .063, top - .89, z + i * .34, .049, .69, i % 3 ? .037 : .09);
      for (const i of [-1, 0, 1]) this.box(slate, x + i * .29, top - .89, v + side * .063, .046, .69, .051);
    }
    course(slate, 1.065, .033, .073);
    course(granite, .48, .19, .077);
    course(slate, .38, .18, .051);
    this.snowCap(x, top, z, w, d, true);
  }

  prop(s: Solid) {
    const { box: b, tag } = s,
      { x, z, w, h, d } = mid(b),
      top = b.max.y;
    switch (tag) {
      case 'stable-bamboo':
        this.bamboo(b);
        break;
      case 'stable-lantern-house':
        this.lanternHouse(b);
        break;
      case 'stable-lookout':
      case 'porch': {
        const n = Math.ceil(d / 0.31);
        this.box(tar, x, top - h / 2 - 0.024, z, w, h - 0.048, d);
        for (let i = 0; i < n; i++) this.box(this.wood(), x, top - 0.024, b.min.z + ((i + 0.5) * d) / n, w, 0.048, d / n);
        break;
      }
      case 'stable-rail':
      case 'stable-fence': {
        const alongX = w > d,
          length = Math.max(w, d),
          t = Math.min(w, d),
          n = Math.ceil(length / 3.7);
        for (let i = 0; i <= n; i++) {
          const q = (i / n - 0.5) * (length - t);
          this.box(this.wood(), x + (alongX ? q : 0), top - h / 2, z + (alongX ? 0 : q), t, h, t);
        }
        for (const v of [0.1, 0.55]) this.box(cedar, x, top - v, z, w, 0.15, d);
        this.box(frost, x, top - 0.014, z, w, 0.028, d);
        if (tag === 'stable-rail') this.panel(tack, b.min.x - 0.008, top - 0.89, z - 0.9, 0.91, 0.79, true);
        break;
      }
      case 'stable-trough': {
        // Frozen water is walkable, flush with the rim.
        this.box('#718b95', x, top - 0.13, z, w - 0.2, 0.26, d - 0.22);
        for (const side of [-1, 1]) {
          const u = x + (w / 2 - 0.05) * side;
          this.box(cedar, u, top - 0.24, z, 0.1, 0.48, d);
          this.box(frost, u, top - 0.016, z, 0.101, 0.032, d);
          this.box(tar, x, top - 0.24, z + side * (d / 2 - 0.055), w - 0.2, 0.48, 0.11);
          this.box(ink, x, (b.min.y + top - 0.3) / 2, z + side * d * 0.32, w, h - 0.3, 0.18);
        }
        break;
      }
      case 'stable-crates': {
        // Two stacked packing chests, with recessed boards, corner straps
        // and alternating diagonal braces. Keep the entire lid flush.
        const row = h / 2;
        for (let i = 0; i < 2; ++i) {
          const y = b.min.y + (i + .5) * row;
          this.box(tar, x, y, z, w - .102, row - .04, d - .102);
          for (const side of [-1, 1]) {
            for (const axis of [0, 1]) {
              const length = axis ? d : w, depth = axis ? w : d;
              const beam = (colour: string, u: number, v: number, inset: number, l: number, height: number, thick: number, tilt = 0) => {
                const face = side * (depth / 2 - inset);
                this.box(colour, x + (axis ? face : u), y + v, z + (axis ? -u : face), l, height, thick, 0, axis * Math.PI / 2, tilt);
              };
              const inner = row - .26;
              for (let j = -1; j <= 1; ++j)
                beam(this.wood(), 0, j * inner / 3, .05, length - .14, inner / 3 - .014, .031);
              for (const sign of [-1, 1]) {
                beam('#996b43', 0, sign * (row / 2 - .078), .03, length - .15, .11, .044);
                beam(iron, sign * (length / 2 - .09), 0, .02, .102, row - .032, .04);
              }
              const run = length - .32, rise = inner - .075;
              beam('#ac7950', 0, 0, .018, Math.hypot(run, rise), .09, .03, (i ? -1 : 1) * Math.atan2(rise, run));
            }
          }
          this.box(cedar, x, y + row / 2 - .011, z, w, .022, d);
        }
        break;
      }
      case 'stable-cart':
        this.cart(s);
        break;
      case 'stable-hay': {
        if (s.shape === 'cylinder') {
          const r = Math.min(w, d) / 2;
          this.stamp(rick, '#fff', x, b.min.y + (h - 0.39) / 2, z, r, h - 0.39, r, 0, 0, 0, straw);
          this.stamp(crown, '#ffe0a5', x, top - 0.195, z, r * 0.84, 0.39, r * 0.84, 0, 0, 0, straw);
          for (const f of [0.28, 0.76]) {
            const radius = r * (1 - 0.22 * f) + 0.005;
            this.stamp(drum, '#85532d', x, b.min.y + f * (h - 0.39), z, radius, 0.047, radius);
          }
        } else {
          // Shadow in the seams, with a continuous flat top underfoot in the yard.
          // A loose cap distinguishes the slippery trail stacks from the walkable ones.
          const height = h - (s.slideTop ? 0.4 : 0),
            rows = s.slideTop ? 2 : 3,
            nx = Math.ceil(w / 1.1),
            nz = Math.ceil(d / 1.1),
            a = w / nx,
            c = d / nz,
            row = height / rows;
          // Keep the shadow core below the exposed straw so the two tops never fight for depth.
          const core = height - 0.018;
          this.box('#865627', x, b.min.y + core / 2, z, w - 0.13, core, d - 0.13);
          const tints = ['#fff5d1', '#edc88d', '#fff', '#f5e7bc'];
          for (let i = 0; i < nx; i++)
            for (let j = 0; j < nz; j++)
              for (let k = 0; k < rows; k++) {
                const tone = (i + 2 * j + 3 * k) % tints.length;
                this.bale(
                  b.min.x + (i + 0.5) * a,
                  b.min.y + k * row + 0.036,
                  b.min.z + (j + 0.5) * c,
                  a - 0.044,
                  row - 0.036,
                  c - 0.044,
                  tints[tone],
                );
              }
          if (s.slideTop) this.stamp(crown, '#fff3ca', x, top - 0.2, z, w / 2, 0.4, d / 2, 0, 0, 0, straw);
        }
        break;
      }
    }
  }
  private cart(s: Solid) {
    const { box: b } = s,
      { x, z, w, d } = mid(b),
      y = b.max.y - 1.3;
    const r = 0.54,
      axle = y + r,
      bed = w - 0.38;
    for (const side of [-1, 1]) {
      const u = x + side * (w / 2 - 0.095);
      this.stamp(rim, ink, u, axle, z, r, r, 0.69, 0, Math.PI / 2);
      this.stamp(rim, '#a77543', u, axle, z, r * 0.89, r * 0.89, 0.71, 0, Math.PI / 2);
      for (let k = 0; k < 5; k++) this.box(cedar, u, axle, z, 0.07, 0.05, r * 1.87, (k * Math.PI) / 5);
      this.stamp(drum, iron, u, axle, z, 0.116, 0.19, 0.116, 0, 0, Math.PI / 2);
      this.box(cedar, x + side * bed * 0.39, y + 0.4, z, 0.12, 0.12, d);
      for (const q of [-1, 1]) this.box(cedar, x + side * (bed / 2 - 0.04), y + 0.85, z + q * d * 0.455, 0.08, 0.76, 0.09);
      for (let j = 0; j < 3; j++)
        this.box(this.wood(), x + side * (bed / 2 - 0.044), y + 0.71 + j * 0.173, z, 0.088, 0.15, d * 0.94);
      this.box('#805038', x, y + 0.86, z + side * d * 0.45, bed - 0.17, 0.45, 0.09);
    }
    this.box(tar, x, y + 0.565, z, bed, 0.13, d * 0.94);
    if (s.slideTop) {
      this.stamp(rick, '#fff', x, y + 0.84, z, bed * 0.48, 0.42, d * 0.431, 0, 0, 0, straw);
      this.stamp(crown, '#fff3ca', x, y + 1.175, z, bed * 0.45, 0.25, d * 0.414, 0, 0, 0, straw);
    } else for (const q of [-1, 1]) this.bale(x, y + 0.63, z + q * d * 0.21, bed - 0.19, 0.67, d * 0.41);
  }

  /** Reuse the rendered snow triangles, including cliff refinements. A depth
   * bias on the paint avoids floating geometry or obscuring warning strokes. */
  yard(ground: T.BufferGeometry) {
    // Fixed world projection from stables.bake.mjs: the cart tracks follow
    // the road, not the barn when a new layout moves it.
    const left = -6, start = 677, width = 54;
    const pos = ground.attributes.position,
      index = ground.index!,
      seen = new Map<number, number>();
    for (let i = 0; i < index.count; i += 3) {
      const id = index.getX(i),
        dx = pos.getX(id) - left,
        dz = pos.getZ(id) - start;
      if (dx < -2 || dx > width + 2 || dz < -2 || dz > 62) continue;
      for (let j = i; j < i + 3; j++) {
        const k = index.getX(j);
        let n = seen.get(k);
        if (n === undefined) {
          n = this.xyz.length / 3;
          seen.set(k, n);
          const X = pos.getX(k),
            Z = pos.getZ(k);
          this.xyz.push(X, pos.getY(k), Z);
          this.rgb.push(1, 1, 1);
          this.uv.push(T.MathUtils.clamp((X - left) * 1536 / width, 2, 1534) / 2048, 1 - T.MathUtils.clamp((Z - start) * 32, 2, 1918) / 2048);
        }
        this.decals.push(n);
      }
    }
  }
  geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.xyz, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(this.rgb, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.indices.concat(this.decals));
    // Unpainted solids stay visible if the texture fails. Never show the
    // rectangular carrier for the yard wash or suspended tack as white slabs.
    g.setDrawRange(0, this.indices.length);
    g.computeBoundingSphere();
    return g;
  }
}

export function stableGeometry(pieces: ReadonlySet<Solid>, ground: T.BufferGeometry) {
  const yard = new Timber(),
    trail = new Timber();
  let cover = false;
  for (const s of pieces) {
    if (buildings.has(s.tag!)) yard.house(s, pieces);
    else if (s.slideTop && (s.tag === 'stable-hay' || s.tag === 'stable-cart')) {
      trail.prop(s);
      cover = true;
    } else yard.prop(s);
  }
  const barn = Array.from(pieces).find((s) => s.tag === 'stable-barn');
  if (barn) yard.yard(ground);
  return cover ? [yard.geometry(), trail.geometry()] : [yard.geometry()];
}

export function drawStables(pieces: ReadonlySet<Solid>, ground: T.BufferGeometry) {
  const material = new T.MeshBasicMaterial({
    vertexColors: true,
    side: T.DoubleSide,
    alphaTest: 0.42,
    polygonOffset: true,
    polygonOffsetFactor: -0.42,
    polygonOffsetUnits: -2,
  });
  const meshes = stableGeometry(pieces, ground).map((geometry, i) => {
    const mesh = new T.Mesh(geometry, material);
    mesh.name = i ? 'Stable trail cover' : 'Fortress stables';
    return mesh;
  });
  let disposed = false;
  material.addEventListener('dispose', () => {
    disposed = true;
    material.map?.dispose();
  });
  const url = new URL('./stables.webp', import.meta.url);
  const ready = new T.TextureLoader().loadAsync(url.href).then(
    (map) => {
      if (disposed) {
        map.dispose();
        return;
      }
      map.colorSpace = T.SRGBColorSpace;
      map.anisotropy = 4;
      material.map = map;
      material.needsUpdate = true;
      for (const mesh of meshes) mesh.geometry.setDrawRange(0, Infinity);
    },
    () => {
      if (!disposed) console.warn('Stable brushwork unavailable; keeping the unpainted timber');
    },
  );
  return { meshes, ready };
}
