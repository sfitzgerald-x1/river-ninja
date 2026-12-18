import * as T from 'three';
import type { Decor, Solid, Zone } from '../../core/contract';
import { Rng } from '../../core/math';

const ink = '#23232b', timber = '#58483f', tile = '#414e5e', ivory = '#f4eadd';

/** Bake small pieces straight into a spatial batch. Geometry is in metres, no per-frame
 * object transforms or thousands of separate draws for battens, rafters and roof tiles. */
export class Forms {
  private points: number[] = [];
  private indices: number[] = [];
  private colors: number[] = [];
  private origin = new T.Vector3();
  private yaw = 0;
  private scale = 1;
  private unit = new T.BoxGeometry();
  private stone = new T.IcosahedronGeometry(.5, 1);

  private add(g: T.BufferGeometry, color: string, x: number, y: number, z: number, w: number, h: number, d: number, tilt = 0) {
    const a = g.attributes.position, base = this.points.length / 3, c = new T.Color(color);
    const mat = new T.Matrix4().makeRotationY(this.yaw).scale(new T.Vector3().setScalar(this.scale));
    mat.setPosition(this.origin);
    mat.multiply(new T.Matrix4().makeRotationZ(tilt).scale(new T.Vector3(w, h, d)).setPosition(x, y, z));
    const v = new T.Vector3();
    for (let i = 0; i < a.count; i++) {
      v.fromBufferAttribute(a, i).applyMatrix4(mat);
      this.points.push(v.x, v.y, v.z); this.colors.push(c.r, c.g, c.b);
    }
    const index = g.index;
    if (index) for (let i = 0; i < index.count; i++) this.indices.push(base + index.getX(i));
    else for (let i = 0; i < a.count; i++) this.indices.push(base + i);
  }

  private box(color: string, x: number, y: number, z: number, w: number, h: number, d: number, tilt = 0) {
    this.add(this.unit, color, x, y, z, w, h, d, tilt);
  }

  private eaves(y: number, w: number, h: number, d: number) {
    this.box(ink, 0, y, 0, w, .14, d);
    for (let j = 0; j < 5; j++) {
      const k = 1 - .124 * Math.sqrt(j * 3);
      this.box(j === 0 ? '#263445' : tile, 0, y + (j + .5) * h / 5, 0, w * k, h / 5, d * k);
    }
    this.box(ink, 0, y + h, 0, w * .64, .14, d * .32);
    for (const side of [-1, 1]) {
      this.box(ink, side * w * .45, y + .11, 0, w * .18, .14, d + .075, side * .23);
      for (let i = -.45 * w; i < w * .46; i += .34) this.box('#566170', i, y + .10, side * d * .46, .08, .11, .12 * d);
    }
  }

  private dwelling(y: number, w: number, h: number, d: number) {
    this.box(ivory, 0, y + h / 2, 0, w, h, d);
    for (const side of [-1, 1]) {
      for (let i = -3; i <= 3; i++) {
        const z = side * d * .5;
        this.box(timber, w * i / 6, y + h / 2, z, .14, h, .15);
        if (i < 3) this.box(ink, w * (i + .5) / 6, y + h * .61, z, w * .11, h * .29, .06);
      }
      this.box(timber, 0, y + h * .41, side * d * .5, w, .14, .13);
      this.box(timber, side * w * .5, y + h * .82, 0, .13, .16, d);
    }
  }

  solid(s: Solid) {
    const { min: a, max: b } = s.box, w = b.x - a.x, h = b.y - a.y, d = b.z - a.z;
    const r = new Rng(s.id);
    this.origin.set(a.x + w / 2, a.y, a.z + d / 2); this.scale = 1; this.yaw = 0;
    if (s.material === 'roof') this.eaves(0, w, h, d);
    else if (s.material === 'plaster' || s.tag === 'house') this.dwelling(0, w, h, d);
    else if (s.material === 'rock' || s.material === 'earth') {
      const g = new T.BoxGeometry(w, h, d, Math.min(70, Math.ceil(w * 1.4) + 2), Math.min(28, Math.ceil(h) + 1), Math.min(70, Math.ceil(d * 1.4) + 2));
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const rim = Math.min(.24, w * .1, d * .1);
        const noise = Math.sin(127.31 * x + 85.7 * y + 27.14 * z + s.id);
        const corner = Math.min(w / 2 - Math.abs(x), d / 2 - Math.abs(z));
        const cut = Math.max(0, rim + Math.min(Math.abs(x) - w / 2, Math.abs(z) - d / 2));
        const relief = (noise * rim * .58 - cut * .66) * (1 - .6 * (y / h + .5));
        p.setXYZ(i, x + Math.sign(x) * relief, y + (Math.abs(corner) < .01 && y < h * .49 ? noise * rim * .28 : 0), z + Math.sign(z) * relief);
      }
      this.add(g, s.material === 'earth' ? '#b1aa95' : '#77889b', 0, h / 2, 0, 1, 1, 1);
      this.box('#d4d3c6', 0, h - .028, 0, w - Math.min(.09, w * .035), .065, d - Math.min(.09, d * .035));
      for (const side of [-1, 1]) {
        for (let i = -w / 2; i < w / 2; i += r.range(.42, 1.24)) {
          const size = Math.min(h, r.range(.85, 3.7));
          this.add(this.stone, r.pick(['#485667', '#687889', '#98a4ae']), i, h - size * .51, side * (d / 2 - .03), .37, size, .44, r.range(-.16, .16));
          if (h > 4 && r.chance(.6)) {
            const length = r.range(1.4, 4.1), angle = r.range(.08, .59);
            this.add(this.stone, '#48596c', i, h - length, side * d * .5, .59, length * 1.71, .47, angle);
            this.add(this.stone, '#c5cbd0', i + .11, h - length, side * (d * .5 + .17), .19, length * 1.58, .22, angle);
          }
        }
      }
    } else if (s.material === 'stone') {
      const cap = s.tag === 'fort-wall' ? .45 : .07;
      this.box('#87909b', 0, h * .5, 0, w, h, d);
      if (w < d) this.yaw = Math.PI / 2;
      const width = Math.max(w, d), depth = Math.min(w, d);
      for (let j = .5; j < h - cap; j += .65) {
        this.box('#505a65', 0, j, 0, width + .03, .036, depth + .04);
        for (let i = -width / 2 + r.range(.35, 1.4); i < width / 2; i += r.range(1.2, 2.3)) {
          this.box('#535962', i, j - .32, 0, .034, .62, depth + .045);
        }
      }
      this.box(tile, 0, h - cap / 2, 0, width + .08, cap, depth + .3);
      this.box(ink, 0, h - cap, 0, width + .2, .10, depth + .45);
      if (cap > .1) for (let x = -width / 2; x < width / 2; x += .32) this.box('#647080', x, h, 0, .1, .085, depth + .34);
    } else {
      this.box(s.material === 'bamboo' ? '#606651' : '#846b53', 0, h / 2, 0, w, h, d);
      if (s.tag === 'gate') {
        this.eaves(h - .41, w + .85, .43, d + 1.51);
        this.box(ink, 0, .19, 0, w, .38, d + .44);
        for (const side of [-1, 1]) {
          this.box('#61392b', side * (w / 2 - .19), h * .5, 0, .38, h, d + .29);
          this.box(ink, 0, h * .51, side * (d / 2 + .09), w * .41, .97, .19);
          for (let j = -1; j <= 1; j++) this.add(this.stone, '#cc9b56', j * w * .11, h * .51, side * (d / 2 + .19), .22, .35, .08, j * .38);
        }
      } else if (s.tag === 'bridge') {
        if (w > d) this.yaw = Math.PI / 2;
        const len = Math.max(w, d), wide = Math.min(w, d);
        for (let z = .15; z < len; z += .32) this.box(r.pick(['#a78b71', '#917962', '#b0977a']), 0, h, z - len / 2, wide + r.range(.03, .15), .06, .297);
        for (const side of [-1, 1]) this.box(ink, side * wide / 2, h - .08, 0, .14, .15, len);
      } else {
        for (const side of [-1, 1]) for (const end of [-1, 1]) {
          this.box(timber, side * (w / 2 - .07), h / 2, end * (d / 2 - .07), .18, h, .18);
          this.box(timber, 0, (side + 1) * (h - .16) * .5 + .08, end * d / 2, w, .15, .09);
        }
        if (s.tag === 'crate') for (const side of [-1, 1]) this.box(timber, 0, h / 2, side * d / 2, Math.hypot(w, h) * .9, .18, .1, Math.atan2(h, w));
      }
    }
    if (s.climbable) {
      this.yaw = 0;
      for (const side of [-1, 1]) {
        for (let y = .62; y < h - .17; y += .89) {
          for (let x = -w / 2 + .36; x < w / 2; x += 3.7) this.box('#e1ded2', x, y, side * (d / 2 + .058), .48, .05, .04, side * .22);
          for (let z = -d / 2 + .36; z < d / 2; z += 3.7) this.box('#e1ded2', side * (w / 2 + .058), y, z, .04, .05, .48);
        }
      }
    }
  }

  decor(d: Decor) {
    this.origin.copy(d.pos); this.scale = d.scale; this.yaw = d.yaw;
    switch (d.kind) {
      case 'rock': this.add(this.stone, '#73808a', 0, .22, 0, 1.72, 1.09, 1.35, .24); break;
      case 'torii':
        for (const side of [-1, 1]) {
          this.box('#703d30', side * 2, 2.38, 0, .32, 4.76, .36, side * .045);
          this.box(ink, side * 2.09, .4, 0, .44, .8, .42);
          this.box(ink, side * 3, 5.08, 0, 1.38, .22, .69, .19 * side);
        }
        this.box(ink, 0, 4.97, 0, 5.1, .24, .69);
        this.box('#773b29', 0, 4.72, 0, 6, .29, .41);
        this.box('#823f30', 0, 3.74, 0, 5.63, .24, .26);
        this.box(ink, 0, 4.20, 0, .68, 1.16, .46); break;
      case 'stoneLantern': case 'lantern': {
        const stone = d.kind === 'stoneLantern';
        this.box(stone ? '#777e85' : ink, 0, 1, 0, .13, 2, .13);
        this.box(ink, 0, 1.38, 0, .52, .11, .52);
        this.box('#ffac52', 0, 1.66, 0, .4, .52, .4);
        for (const x of [-.2, .2]) for (const z of [-.2, .2]) this.box(ink, x, 1.66, z, .042, .53, .042);
        this.box('#78492f', 0, 1.66, 0, .41, .025, .41);
        this.eaves(1.98, .74, .24, .74); break;
      }
      case 'banner':
        this.box(ink, 0, 1.9, 0, .08, 3.8, .08);
        this.box('#7c4034', .48, 2.24, 0, .94, 2.85, .04);
        this.add(this.stone, ivory, .48, 2.62, 0, .38, .38, .07); break;
      case 'house': case 'pagoda': {
        const count = d.kind === 'house' ? 1 : 5;
        for (let i = 0; i < count; i++) {
          const width = 7.4 - i * .93;
          this.dwelling(i * 3.2, width, 2.74, width * .82);
          this.eaves(i * 3.2 + 2.74, width + 2.1, 1.19, width * .82 + 2.1);
        }
        if (count > 1) this.box(ink, 0, 17.55, 0, .18, 4.2, .18); break;
      }
      case 'fence': case 'bridge':
        for (const x of [-2, 0, 2]) this.box(timber, x, .58, 0, .14, 1.16, .14);
        for (const y of [.4, .91]) this.box(timber, 0, y, 0, 4.3, .12, .14);
        if (d.kind === 'bridge') this.box(timber, 0, 0, .7, 4.5, .2, 1.4);
        break;
      case 'boat':
        this.add(this.stone, timber, 0, .23, 0, 1.48, .64, 4.83);
        this.box(ink, 0, .46, 0, 1.05, .11, 3.55); break;
    }
  }

  ladder(z: Zone) {
    const { min, max } = z.box;
    const w = Math.max(max.x - min.x, max.z - min.z), h = max.y - min.y;
    this.origin.set((min.x + max.x) / 2, min.y, (min.z + max.z) / 2);
    this.yaw = max.x - min.x >= max.z - min.z ? 0 : Math.PI / 2; this.scale = 1;
    for (const side of [-1, 1]) this.box(timber, side * w / 2, h / 2, 0, .07, h, .07);
    for (let y = .18; y < h; y += .35) this.box('#96816a', 0, y, 0, w, .07, .07);
  }

  mesh(material: T.Material) {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.points, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3));
    g.setIndex(this.indices); g.computeVertexNormals();
    return new T.Mesh(g, material);
  }
}
