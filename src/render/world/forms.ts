import * as T from 'three';
import type { Decor, Solid, Zone } from '../../core/contract';
import { Rng } from '../../core/math';
import { boulder } from './boulder';
import { Architecture } from './architecture';
import { portalPosts } from './portal';
import { Strokes } from './trees';
import type { Heightfield } from '../../core/terrain';

/** Overhangs per side, in metres. The trim straddles the cap's lower seam. */
export function stoneLedge(height: number, tag: Solid['tag']) {
  return {
    cap: Math.min(height * .45, tag === 'fort-wall' ? .45 : .07),
    halfTrim: .05,
    end: { cap: .04, trim: .08 },
    broad: { cap: .06, trim: .09 },
  };
}

const ink = '#23232b', timber = '#4e3832', tile = '#414e5e', ivory = '#f4eadd';
const paper = '#dfc9aa', wood = '#83604a', lamp = '#ffac52', tileLight = '#516276', cedar = '#823e28';
// Fourth colour byte selects a wash in pigment.ts; still one draw per cell.
const shale = '#718390';
const planking = ['#c1bbad', '#a69e97', '#d4d0c7'];
const finishes = new Map([[shale, 9], [ivory, 1], [paper, 2], [timber, 3], [wood, 3], [cedar, 3], [tile, 4], [tileLight, 4], [lamp, 5], ['#e29f42', 5], ['#90cafa',5], ['#93cbed',5]]);
for (const color of planking) finishes.set(color, 8);

/** Weld face-local vertices once; the shader uses geometric face normals rather than
 * duplicating box corners for hard normals. These immutable templates never reach the GPU. */
function indexed(g: T.BufferGeometry) {
  const points: number[] = [], indices: number[] = [], ids = new Map<string, number>();
  const p = g.attributes.position;
  for (let i = 0; i < (g.index?.count ?? p.count); i++) {
    const j = g.index?.getX(i) ?? i;
    const x = p.getX(j), y = p.getY(j), z = p.getZ(j), key = `${x},${y},${z}`;
    if (!ids.has(key)) { ids.set(key, points.length / 3); points.push(x, y, z); }
    indices.push(ids.get(key)!);
  }
  const compact = new T.BufferGeometry();
  compact.setAttribute('position', new T.Float32BufferAttribute(points, 3));
  compact.setIndex(indices);
  return compact;
}
const log = indexed(new T.CylinderGeometry(.78,1,1,8));
const unit = indexed(new T.BoxGeometry());
const stone = indexed(new T.IcosahedronGeometry(.5, 0));

/** Bake small pieces straight into a spatial batch. Geometry is in metres, no per-frame
 * object transforms or thousands of separate draws for battens, rafters and roof tiles. */
export class Forms extends Architecture {
  private points: number[] = [];
  private indices: number[] = [];
  private colors: number[] = [];
  protected origin = new T.Vector3();
  protected scale = 1;

  protected add(g: T.BufferGeometry, color: string, x: number, y: number, z: number, w: number, h: number, d: number, tilt = 0) {
    const a = g.attributes.position, base = this.points.length / 3, c = new T.Color(color);
    const mat = new T.Matrix4().makeRotationY(this.yaw).scale(new T.Vector3().setScalar(this.scale));
    mat.setPosition(this.origin);
    mat.multiply(new T.Matrix4().makeRotationZ(tilt).scale(new T.Vector3(w, h, d)).setPosition(x, y, z));
    const v = new T.Vector3();
    const red = Math.round(c.r * 255), green = Math.round(c.g * 255), blue = Math.round(c.b * 255);
    const finish = finishes.get(color) ?? 0;
    // Shale packs pressure and the two local shoulder coordinates in RGB.
    const patina = g.attributes.patina;
    for (let i = 0; i < a.count; i++) {
      v.fromBufferAttribute(a, i).applyMatrix4(mat);
      this.points.push(v.x, v.y, v.z);
      if (patina) this.colors.push(Math.round(patina.getX(i)*255),
        Math.round(T.MathUtils.clamp(patina.getY(i),0,1)*255),
        Math.round(T.MathUtils.clamp(patina.getZ(i),0,1)*255),finish);
      else this.colors.push(red,green,blue,finish);
    }
    const index = g.index;
    if (index) for (let i = 0; i < index.count; i++) this.indices.push(base + index.getX(i));
    else for (let i = 0; i < a.count; i++) this.indices.push(base + i);
  }

  protected box(color: string, x: number, y: number, z: number, w: number, h: number, d: number, tilt = 0) {
    this.add(unit, color, x, y, z, w, h, d, tilt);
  }

  // A landing is solid all the way out to its four corners. Inset the lower
  // courses; split the top into flush strips so the tile strokes add no steps.
  private landing(y: number, w: number, h: number, d: number) {
    this.box(ink, 0, y + .23 * h, 0, w, .46 * h, d);
    this.box('#293746', 0, y + .6 * h, 0, w * .98, .28 * h, d * .98);
    const count = Math.max(1, Math.ceil(w / .38)), pitch = w / count;
    for (let j = 0; j < count; j++) {
      const x = (j + .5) * pitch - w / 2;
      this.box(j % 2 ? tileLight : tile, x, y + .87 * h, 0, pitch, .26 * h, d);
      if (j % 2 === 0) this.box(timber, x, y + .29 * h, 0, pitch * .47, .31 * h, d + .083);
    }
  }

  // Swept, overhanging eaves are only for non-colliding scenery.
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
    const yaw = this.yaw;
    // Recessed paper screens with ink rails; the shorter ends have a split
    // indigo shop curtain. Keep the relief shallow even on playable towers.
    for (let face = 0; face < 4; face++) {
      this.yaw = yaw + face * Math.PI / 2;
      const span = face % 2 ? d : w, z = (face % 2 ? w : d) / 2;
      const bays = span < 7 ? 4 : 6, pitch = span / bays, top = y + h;
      const storey = Math.min(h, 3.55);
      for (const f of [.07, .24, .64]) this.box(timber, 0, top - f * storey, z, span, .123, .134);
      for (let i = 0; i <= bays; i++) {
        const x = pitch * (i - bays / 2);
        this.box(timber, x, y + h / 2, z, .143, h, .148);
        if (i === bays) break;
        const door = face % 2 && h < 5 && Math.abs(i + .5 - bays / 2) < 1;
        if (!door && i % 3 === 0) continue;
        const cx = x + pitch / 2;
        this.box(ink, cx, top - .437 * storey, z, pitch * .92, .393 * storey, .056);
        this.box(paper, cx, top - .437 * storey, z + .03, pitch * .82, .336 * storey, .024);
        if (door) {
          this.box(wood, cx, top - .82 * storey, z, pitch * .92, .36 * storey, .07);
          this.box('#263442', cx, top - .305 * storey, z + .068, pitch * .95, .21 * storey, .025);
          this.add(stone, ivory, cx, top - .306 * storey, z + .083, .28, .28, .026);
        }
      }
      if (h > 5) for (const f of [.18, .45, .49]) this.box(ink, 0, y + h * f, z, span, .19, .18);
    }
    this.yaw = yaw;
  }

  // Pack a radial lighting vector into RG and a cane-specific node phase
  // into B. Only the two bark finishes use these channels instead of tint.
  private stem(x: number, z: number, rx: number, rz: number, h: number, cane: boolean, phase: number) {
    const sides = cane ? 16 : 12, base = this.points.length / 3;
    // caneProfile maps .10 to soil and .51 to the first fork. Sample more
    // densely as the shaft straightens into the overlapping crown.
    const rings = cane ? [0,.10,.14,.19,.25,.31,.36,.41,.45,.48,.51,.75,1].map(t => h*t)
      : [0, Math.min(1.16, .48 * h), h];
    for (let j = 0; j < rings.length; j++) {
      // A subtle flare at the root, easing into rounded shoulders. Keep
      // the four cardinal points on the box; even at the crown the corner
      // cut is at most 40 mm on each axis.
      const bevel = Math.min(rx * .65, rz * .65, [.009, .037, .0399][j]);
      for (let i = 0; i < sides; i++) {
        const a = i * 2 * Math.PI / sides, nx = Math.cos(a), nz = Math.sin(a);
        let dx = nx * rx, dz = nz * rz;
        if (!cane && i % 3) {
          dx = Math.sign(nx) * (rx - (Math.abs(nx) < .7 ? bevel : 0));
          dz = Math.sign(nz) * (rz - (Math.abs(nz) < .7 ? bevel : 0));
        }
        this.points.push(this.origin.x + x + dx, this.origin.y + rings[j], this.origin.z + z + dz);
        this.colors.push(Math.round(127.5 * (nx + 1)), Math.round(127.5 * (nz + 1)), phase, cane ? 7 : 6);
        if (!j) continue;
        const top = base + j * sides, p = top + i, q = top + (i + 1) % sides;
        this.indices.push(p - sides, p, q - sides, q - sides, p, q);
        if (j === rings.length - 1 && i > 0 && i < sides - 1) {
          this.indices.push(top, q, p, base, base + i, base + i + 1);
        }
      }
    }
  }

  solid(s: Solid) {
    const { min: a, max: b } = s.box, w = b.x - a.x, h = b.y - a.y, d = b.z - a.z;
    const r = new Rng(s.id);
    this.origin.set(a.x + w / 2, a.y, a.z + d / 2); this.scale = 1; this.yaw = 0;
    if (this.landmark(s,w,h,d)) return;
    if (s.tag === 'trunk' && h > Math.max(w, d)) {
      if (s.material === 'bamboo') {
        const radius = Math.min(w, d) / 2;
        this.stem(0, 0, radius, radius, h, true, r.int(0, 255));
      } else this.stem(0, 0, w / 2, d / 2, h, false, r.int(0, 255));
      return; // No projecting cliff grips on narrow trunks.
    } else if (s.material === 'roof') this.landing(0, w, h, d);
    else if (s.material === 'plaster' || s.tag === 'house') this.dwelling(0, w, h, d);
    else if (s.material === 'rock' && s.tag === 'rock') {
      this.add(boulder(w, h, d, s.id, true), shale, 0, 0, 0, 1, 1, 1);
    } else if (s.material === 'rock' || s.material === 'earth') {
      const g = new T.BoxGeometry(w, h, d, Math.min(28, Math.ceil(w * .65) + 2), Math.min(12, Math.ceil(h * .65) + 1), Math.min(28, Math.ceil(d * .65) + 2));
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const rim = Math.min(.14, w * .1, d * .1);
        const noise = Math.sin(127.31 * x + 85.7 * y + 27.14 * z + s.id);
        const corner = Math.min(w / 2 - Math.abs(x), d / 2 - Math.abs(z));
        const cut = Math.max(0, rim + Math.min(Math.abs(x) - w / 2, Math.abs(z) - d / 2));
        const relief = (noise * rim * .58 - cut * .66) * (1 - .6 * (y / h + .5));
        // Only the landing cap reaches the collision plane; bury the top ring inside it.
        const inset = Math.min(.03, h * .2);
        const lift = Math.abs(corner) < .01 && y < h * .49 ? noise * rim * .28 : 0;
        p.setXYZ(i, x + Math.sign(x) * relief, Math.min(y + lift, h / 2 - inset), z + Math.sign(z) * relief);
      }
      this.add(g, s.material === 'earth' ? '#b1aa95' : '#77889b', 0, h / 2, 0, 1, 1, 1);
      this.box('#d4d3c6', 0, h - .03, 0, w, .06, d);
      // Project each rotated accent onto X/Y before placing it. Shorten it for
      // small blocks, then inset the centre so neither tip sticks out at the ends.
      const vein = (color: string, x: number, y: number, side: number, width: number, height: number, thickness: number, angle: number) => {
        const c = Math.abs(Math.cos(angle)), sn = Math.abs(Math.sin(angle));
        const ex = width * c + height * sn, ey = height * c + width * sn;
        const k = Math.min(1, w / ex, h / ey);
        const limit = (w - k * ex) * .5, ry = ey * k * .5;
        const depth = Math.min(thickness, d * .5);
        this.add(stone, color, T.MathUtils.clamp(x, -limit, limit), T.MathUtils.clamp(y, ry, h - ry),
          side * (d / 2 - depth * .5 + .092), width * k, height * k, depth, angle);
      };
      // Mineral splinters on rock only. On low earth shelves their clipped
      // profiles repeat like a row of teeth; let the slope wash carry the edge.
      if (s.material === 'rock') for (const side of [-1, 1]) {
        for (let i = -w / 2; i < w / 2; i += r.range(.42, 1.24)) {
          const size = Math.min(h, r.range(.85, 3.7));
          vein(r.pick(['#141e25', '#283949', '#7590a0']), i, h - size * .51, side, .37, size, .22, r.range(-.16, .16));
          if (h > 4 && r.chance(.6)) {
            const length = r.range(1.4, 4.1), angle = r.range(.08, .59);
            vein('#182328', i, h - length, side, .59, length * 1.71, .24, angle);
            vein('#c5cbd0', i + .11, h - length, side, .19, length * 1.58, .12, angle);
          }
        }
      }
    } else if (s.material === 'stone') {
      const { cap, halfTrim, end, broad } = stoneLedge(h, s.tag);
      this.box('#87909b', 0, (h-cap) * .5, 0, w, h-cap, d);
      if (w < d) this.yaw = Math.PI / 2;
      const width = Math.max(w, d), depth = Math.min(w, d);
      for (let j = .5; j < h - cap; j += .65) {
        this.box('#505a65', 0, j, 0, width + .03, .036, depth + .04);
        for (let i = -width / 2 + r.range(.35, 1.4); i < width / 2; i += r.range(1.2, 2.3)) {
          const seam = Math.min(.62, j - .01);
          this.box('#535962', i, j - .01 - seam / 2, 0, .034, seam, depth + .045);
        }
      }
      this.box(tile, 0, h - cap / 2, 0, width + 2*end.cap, cap, depth + 2*broad.cap);
      this.box(ink, 0, h - cap, 0, width + 2*end.trim, 2*halfTrim, depth + 2*broad.trim);
      if (cap > .1) for (let x = -width / 2; x < width / 2; x += .32) this.box('#647080', x, h, 0, .1, .085, depth + .15);
    } else {
      const rail = s.tag === 'beam' && Math.min(w, d) <= .2 && Math.max(w, d) > 5;
      const cap = s.tag === 'gate' ? Math.min(.41, h * .25) : rail ? .18 * h : 0;
      const body = h - cap;
      this.box(s.material === 'bamboo' ? '#545756' : wood, 0, body / 2, 0, w, body, d);
      if (s.tag === 'gate') {
        this.landing(body, w, cap, d);
        this.box(ink, 0, .19, 0, w, .38, d + .14);
        for (const side of [-1, 1]) {
          this.box('#61392b', side * (w / 2 - .19), body * .5, 0, .38, body, d + .1);
          this.box(ink, 0, body * .51, side * (d / 2 + .02), w * .41, Math.min(.97, body * .7), .06);
          for (let j = -1; j <= 1; j++) this.add(stone, '#cc9b56', j * w * .11, body * .51, side * (d / 2 + .06), .22, .35, .07, j * .38);
        }
      } else if (rail) {
        if (w < d) this.yaw = Math.PI / 2;
        const span = Math.max(w, d), thick = Math.min(w, d), posts = Math.ceil(span / 2.4);
        this.box(ink, 0, h * .91, 0, span, h * .18, thick + .088);
        this.box(timber, 0, h * .22, 0, span, h * .1, thick + .06);
        for (let i = 0; i <= posts; i++) {
          const x = (i / posts - .5) * (span - .2);
          this.box('#862d1d', x, h * .435, 0, .156, h * .87, thick + .126);
          this.box(ink, x, h * .95, 0, .20, h * .16, thick + .158);
        }
      } else if (s.tag === 'bridge') {
        if (w > d) this.yaw = Math.PI / 2;
        const len = Math.max(w, d), wide = Math.min(w, d);
        const planks = Math.ceil(len / .32), spacing = len / planks;
        for (let i = 0; i < planks; i++) this.box(r.pick(planking), 0, h, (i + .5) * spacing - len / 2, wide + r.range(.03, .15), .06, spacing * .93);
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
          for (let x = -w / 2 + .36; x < w / 2 - .16; x += 3.7) this.box('#e1ded2', x, y, side * (d / 2 + .058), .48, .05, .04, side * .22);
          for (let z = -d / 2 + .36; z < d / 2 - .16; z += 3.7) this.box('#e1ded2', side * (w / 2 + .058), y, z, .04, .05, .48);
        }
      }
    }
  }

  /** A low fan of broken slate in the ground wash. Every shard intersects
   * terrain, even on steep banks; no false steps above ankle height. */
  scree(s: Solid, field: Heightfield) {
    const { min, max } = s.box, r = new Rng(s.id);
    const w = max.x-min.x, d = max.z-min.z;
    this.yaw = 0; this.scale = 1; this.origin.set(0, 0, 0);
    // No tall spalls in physics-clear space. Follow the actual grade at
    // every vertex (the downhill edge can be well below its centre).
    const start = this.points.length;
    if (s.tag==='rock') {
      for (const x of [min.x,max.x]) for (const z of [min.z,max.z]) {
        const y=field.height(x,z);
        if (y>max.y-.2 || y<min.y-.12) continue;
        this.origin.set(x,y,z); this.yaw=r.range(0,6.28);
        this.add(boulder(r.range(.48,.94),.19,r.range(.41,.83),r.int(1,999999),false),shale,0,-.08,0,1,1,1);
      }
      this.origin.set(0,0,0); this.yaw=0;
      for(let i=start;i<this.points.length;i+=3) {
        const support=field.height(this.points[i],this.points[i+2]);
        this.points[i+1]=Math.min(this.points[i+1],support+.135);
      }
    }
    for (let j = 0; j < 4; j++) {
      const alongX = j % 2 === 0, side = j < 2 ? 1 : -1;
      const length = alongX ? w : d;
      const patches = Math.min(12, Math.ceil(length/3));
      for (let i = 0; i < patches; i++) {
        const center = length * r.next();
        for (let k = 0; k < 10; k++) {
          const along = center + r.range(-.67,.67), out = r.next() ** 2;
          const x = alongX ? min.x + along : (side > 0 ? max.x : min.x) + side*out;
          const z = alongX ? (side > 0 ? max.z : min.z) + side*out : min.z + along;
          const y = field.height(x,z);
          if (y > max.y-.21 || y < min.y-.12) continue;
          const size = (.45-.29*out)*r.range(.29,1.17);
          const first = this.points.length;
          this.add(stone, shale, x, y, z, size*1.38, size*.54, size, r.range(-.24,.24));
          for (let i=first; i<this.points.length; i+=3) {
            const support = field.height(this.points[i],this.points[i+2]);
            this.points[i+1] = support + Math.min(.135, this.points[i+1] - y);
          }
        }
      }
    }
  }

  /** Twisting ribs wrap the physical bole rather than substituting a bent
   * collider. Extend the flare past it only in the top 10 cm of soil. */
  cherry(d: Decor, radius: number, ground: Heightfield) {
    const r=new Rng(d.seed), g=new Strokes(true,r);
    const {x,y,z}=d.pos;
    this.origin.copy(d.pos); this.scale=1; this.yaw=0;
    for(let i=0;i<10;i++) {
      const a=d.yaw+i*2.4, h=r.range(2.8,5.3)*d.scale*.53;
      let previous=new T.Vector3();
      for(let j=0;j<=17;j++) {
        const t=j/17, angle=a+.71*t+.21*Math.sin(t*6+a);
        const width=radius*(.136+.048*Math.sin(t*8+a))*(1-.55*t);
        const reach=radius-width+.025*Math.sin(a+12*t);
        const p=new T.Vector3(reach*Math.cos(angle),h*t,reach*Math.sin(angle));
        if(j) g.stem(previous,p,width*1.09,width,'#362c2c',7);
        previous=p;
      }
      const root=r.range(1.6,3.4)*radius;
      for(let j=0;j<=12;j++) {
        const t=j/12, angle=a+.12*Math.sin(t*4.5), distance=radius*.66+root*t;
        const dx=distance*Math.cos(angle), dz=distance*Math.sin(angle);
        const dy=ground.height(x+dx,z+dz)-y;
        const p=new T.Vector3(dx,dy-.05-.05*t,dz);
        if(j) g.stem(previous,p,.155*(1-t)+.023,.153*(1-t)+.01,'#392a26',7);
        previous=p;
      }
    }
    const gnarls=g.finish();
    this.add(gnarls,'#392e2d',0,0,0,1,1,1);
    gnarls.dispose();
  }

  decor(d: Decor, ground?: Heightfield, posts: readonly Solid[] = []) {
    // Legacy levels supplied a portal without solids. Only fill missing posts;
    // matched cylinders (even ones rounded to mm by LevelBuilder) draw once.
    if (d.kind === 'torii' || d.tag === 'temple-gate') {
      for (const post of portalPosts(d, ground)) {
        const { min, max } = post.box;
        if (!posts.some(({ box }) => Math.abs(box.min.x + box.max.x - min.x - max.x) < .01 &&
          Math.abs(box.min.z + box.max.z - min.z - max.z) < .01 && Math.abs(box.max.y - max.y) < .01)) {
          this.solid({ id: d.id, ...post });
        }
      }
    }
    this.origin.copy(d.pos); this.scale = d.scale; this.yaw = d.yaw;
    if (this.ornament(d)) return;
    switch (d.kind) {
      case 'rock': {
        const r = new Rng(d.seed);
        // Non-solid stones never create a knee-high obstacle. Fit a low
        // flake to the slope; reject a footprint that crosses a sharp fold.
        if (!ground) return;
        // Path-edge scale is the long diameter in metres. Ordinary scatter
        // retains its historical scale and footprint.
        const edging=d.tag==='path-edge';
        this.scale=edging ? d.scale/1.48 : Math.min(.4,d.scale*.29);
        const {x,y,z}=d.pos, n=ground.normal(x,z), base=ground.height(x,z);
        const plane=(px:number,pz:number)=>base-((px-x)*n.x+(pz-z)*n.z)/n.y;
        // On each grid cell the difference from a tangent plane is bilinear:
        // its maximum is at a corner. Bound whole triangles, not just vertices.
        const {originX,originZ,cellSize}=ground.data;
        const extent=this.scale*1.65; // encloses the rotated flake including shear
        const cuts=(center:number,origin:number)=>{
          const a=center-extent, b=center+extent, result=[a,b];
          for(let i=Math.floor((a-origin)/cellSize)+1;origin+i*cellSize<b;i++) result.push(origin+i*cellSize);
          return result;
        };
        const xs=cuts(x,originX), zs=cuts(z,originZ);
        let sink=0;
        for(const px of xs) for(const pz of zs) sink=Math.max(sink,plane(px,pz)-ground.height(px,pz));
        if(sink>.14) return;
        const start=this.points.length;
        this.add(boulder(1.48,r.range(.67,1.08),edging?r.range(.77,1.13):1.18,d.seed,false),shale,0,-.29,0,1,1,1);
        for(let i=start;i<this.points.length;i+=3) {
          const surface=plane(this.points[i],this.points[i+2])-sink;
          this.points[i+1]=surface+Math.min(edging ? .24 : .135,(this.points[i+1]-y)*(edging ? .57 : .38));
        }
        break;
      }
      case 'campfire': {
        const r=new Rng(d.seed);
        this.add(stone,ink,0,-.04,0,1.51,.21,1.46);
        for(let i=0;i<13;i++) {
          const angle=i*2*Math.PI/13, radius=r.range(.62,.69);
          this.add(stone,r.pick(['#544b49','#88817a','#665655']),radius*Math.cos(angle),.047,radius*Math.sin(angle),
            r.range(.27,.45),r.range(.19,.36),r.range(.28,.41),r.range(-.56,.56));
        }
        for(let i=0;i<7;i++) {
          this.yaw=d.yaw+i*2.4;
          this.add(log, i%2 ? timber : ink,
            .26,.24,0,.092,.78,.096,-1.95);
          this.add(stone,lamp,.26,.15,.11,.23,.11,.16);
        }
        break;
      }
      case 'lantern': {
        this.box(ink, 0, 1, 0, .13, 2, .13);
        this.box(ink, 0, 1.38, 0, .52, .11, .52);
        this.box(lamp, 0, 1.66, 0, .4, .52, .4);
        for (const x of [-.2, .2]) for (const z of [-.2, .2]) this.box(ink, x, 1.66, z, .042, .53, .042);
        this.box('#78492f', 0, 1.66, 0, .41, .025, .41);
        this.eaves(1.98, .74, .24, .74); break;
      }
      case 'banner':
        this.box(ink, 0, 1.9, 0, .08, 3.8, .08);
        this.box(d.tag==='dragon'?'#be2821':'#7c4034', .48, 2.24, 0, .94, 2.85, .04);
        if(d.tag==='dragon') {
          for(let i=0;i<17;i++) this.add(stone,'#e29f42',.48+.22*Math.sin(.48*i),3.21-i*.096,0,.22-.008*i,.24,.083);
        } else this.add(stone, ivory, .48, 2.62, 0, .38, .38, .07); break;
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
        this.add(stone, timber, 0, .23, 0, 1.48, .64, 4.83);
        this.box(ink, 0, .46, 0, 1.05, .11, 3.55); break;
    }
  }

  // One gate leaf in local coordinates; both faces get iron straps and studs.
  door(width: number, height: number, depth: number) {
    this.origin.set(0, 0, 0); this.yaw = 0; this.scale = 1;
    const n = Math.max(3, Math.round(width / .35)), pitch = width / n;
    this.box(ink, 0, 0, 0, width, height, depth * .88);
    for (let i = 0; i < n; i++) {
      const x = (i + .5) * pitch - width / 2;
      this.box(i % 2 ? wood : cedar, x, 0, 0, pitch * .948, height * .997, depth * .92);
      for (const j of [-1, 0, 1]) for (const side of [-1, 1]) {
        this.add(stone, '#ca9a65', x, j * height * .36, side * depth * .486,
          pitch * .26, height * .03, depth * .028);
      }
    }
    for (const j of [-1, 0, 1]) this.box(ink, 0, j * height * .36, 0, width, height * .069, depth * .974);
    for (const side of [-1, 1]) this.box(timber, side * width * .464, 0, 0, width * .072, height, depth);
  }

  ladder(z: Zone) {
    const { min, max } = z.box;
    const w = Math.max(max.x - min.x, max.z - min.z), h = max.y - min.y;
    this.origin.set((min.x + max.x) / 2, min.y, (min.z + max.z) / 2);
    this.yaw = max.x - min.x >= max.z - min.z ? 0 : Math.PI / 2; this.scale = 1;
    for (const side of [-1, 1]) this.box(timber, side * w / 2, h / 2, 0, .07, h, .07);
    for (let y = .18; y < h; y += .35) this.box('#96816a', 0, y, 0, w, .07, .07);
  }

  mesh(material: T.Material) { return new T.Mesh(this.geometry(), material); }

  geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.points, 3));
    g.setAttribute('color', new T.Uint8BufferAttribute(this.colors, 4, true));
    g.setIndex(this.indices);
    this.points = []; this.colors = []; this.indices = [];
    return g;
  }
}
