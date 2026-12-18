import * as T from 'three';
import { Rng } from '../../core/math';

export type Plant = 'pine' | 'blossom' | 'bamboo' | 'grass' | 'reeds' | 'bush';
const V = T.Vector3;
const radial = (angle: number, span: number, rise: number) => new V(span * Math.cos(angle), rise, span * Math.sin(angle));
const bark = '#493a34';

/** Paper strokes with real volume. Each template is built twice (near and distant),
 * with the same random stream for the branch skeleton so LOD keeps its silhouette. */
class Strokes {
  private xyz: number[] = [];
  private colors: number[] = [];
  private index: number[] = [];
  private color = new T.Color();
  constructor(readonly near: boolean, readonly detail: Rng) {}

  private point(p: T.Vector3, weight: number) {
    this.xyz.push(p.x, p.y, p.z);
    this.colors.push(this.color.r * weight, this.color.g * weight, this.color.b * weight);
  }

  // Tapered, irregular cross sections. Joined segments overlap slightly at the knuckles.
  stem(a: T.Vector3, b: T.Vector3, r: number, tip: number, ink = bark, sides = this.near ? 6 : 3) {
    const axis = b.clone().sub(a).normalize();
    const u = axis.clone().cross(Math.abs(axis.y) > .96 ? new V(1, 0, 0) : new V(0, 1, 0)).normalize();
    const v = axis.clone().cross(u), base = this.xyz.length / 3;
    this.color.set(ink);
    for (let j = 0; j < sides; j++) {
      const phase = 2 * Math.PI * j / sides;
      const dir = u.clone().multiplyScalar(Math.cos(phase)).addScaledVector(v, Math.sin(phase));
      const value = this.detail.range(.6, 1.65);
      this.point(a.clone().addScaledVector(dir, r).addScaledVector(axis, -.47 * r), value);
      this.point(b.clone().addScaledVector(dir, tip).addScaledVector(axis, .47 * tip), value);
      const i = base + j * 2, k = base + (j + 1) % sides * 2;
      this.index.push(i, k, i + 1, k, k + 1, i + 1);
      if (j > 0 && j < sides - 1) this.index.push(base + 1, i + 1, k + 1);
    }
  }

  // An uneven flattened crown; the upper plane takes a pale, dilute second wash.
  pad(center: T.Vector3, w: number, h: number, d: number, color: string, count: number) {
    const r = this.detail, base = this.xyz.length / 3;
    this.color.set(color);
    this.point(center.clone().add(new V(0, h, 0)), 1.95);
    this.point(center.clone().add(new V(0, -h * .7, 0)), .44);
    for (let i = 0; i < count; i++) {
      const a = 2 * Math.PI * i / count, span = r.range(.74, 1.2);
      this.point(center.clone().add(new V(Math.cos(a) * w * span, h * r.range(-.43, .45), Math.sin(a) * d * span)), r.range(.59, 1.41));
      const j = base + 2 + i, k = base + 2 + (i + 1) % count;
      this.index.push(base, k, j, base + 1, j, k);
    }
  }

  blade(a: T.Vector3, b: T.Vector3, angle: number, width: number, color: string) {
    const i = this.xyz.length / 3, m = a.clone().lerp(b, .46);
    m.y += a.distanceTo(b) * .21;
    const spread = radial(angle + 1.57, width, 0);
    this.color.set(color);
    this.point(a, .48); this.point(m.clone().sub(spread), .88);
    this.point(m.clone().add(spread), 1.12); this.point(b, 1.8);
    this.index.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
  }

  finish() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.xyz, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3));
    g.setIndex(this.index);
    return g;
  }
}

function pine(g: Strokes, rng: Rng, blossom: boolean, rigid: boolean) {
  const fine = g.detail, direction = rng.range(0, 6.28), lean = rng.range(.6, 2.1);
  const greens = ['#334846', '#425e53', '#516960', '#34514c'];
  const pinks = ['#bc7169', '#e6987d', '#efb79e'];
  const crown = (p: T.Vector3, size: number) => {
    const tone = () => fine.pick(blossom ? pinks : greens);
    g.pad(p, size, size * .49, size * .82, tone(), g.near ? 11 : 6);
    if (!g.near) return;
    for (let j = 0; j < 11; j++) {
      const a = j * 2.4, s = size * fine.range(.21, .49);
      const leaf = p.clone().add(radial(a, size * fine.range(.38, .84), size * fine.range(-.12, .28)));
      g.pad(leaf, s, s * .68, s * .92, tone(), 6);
      for (let k = 0; k < 3; k++) {
        const theta = a + fine.range(-1, 1);
        g.blade(leaf, leaf.clone().add(radial(theta, s * fine.range(.95, 1.65), s * fine.range(-.43, .65))), theta, s * .17, tone());
      }
    }
  };
  let last = new V(0, -.48, 0);
  for (let i = 0; i < 6; i++) {
    const foot = radial(i * 1.047, rng.range(.55, 1.3), -.34);
    g.stem(new V(0, .42, 0), foot, .19, .019);
  }
  for (let i = 1; i <= 8; i++) {
    const joint = radial(direction + rng.range(-.16, .16), rigid ? .035 * Math.sin(i) : lean * i / 8 + .28 * Math.sin(i * 1.76), i * .83);
    const width = rigid ? .315 - i * .013 : .288 - i * .029;
    g.stem(last, joint, width + .055, width, bark, g.near ? 9 : 5);
    last = joint;
    if (i < 3) continue;
    const count = i === 8 ? 1 : 2;
    for (let j = 0; j < count; j++) {
      const a = direction + i * 2.38 + j * 2.79 + rng.range(-.31, .31);
      const span = (4.6 - .45 * i) * rng.range(.71, 1.21);
      const elbow = joint.clone().add(radial(a, span * .54, rng.range(-.14, .55)));
      const tip = elbow.clone().add(radial(a + rng.range(-.47, .47), span * .46, rng.range(.34, .79)));
      g.stem(joint, elbow, width * .74, width * .45);
      g.stem(elbow, tip, width * .51, .037);
      crown(tip, rng.range(.72, 1.23));
      const fork = elbow.clone().add(radial(a + 1.3, span * .34, rng.range(.45, 1.1)));
      g.stem(elbow, fork, width * .44, .025);
      crown(fork, rng.range(.45, .85));
    }
  }
  crown(last.add(new V(0, .32, 0)), 1.09);
}

function cane(g: Strokes, r: Rng) {
  for (let i = 0; i < 4; i++) {
    const base = radial(i * 2.4, .45, -.23), step = radial(i * 2.4, r.range(.02, .14), r.range(.57, .91));
    g.stem(base.clone().sub(step), base.clone().addScaledVector(step, 8), .086, .042, '#56664c');
    for (let j = 1; j <= 8; j++) {
      const node = base.clone().addScaledVector(step, j);
      if (g.near) g.stem(node, node.clone().add(new V(0, .048, 0)), .094, .078, '#22292a');
      if (j < 3) continue;
      const a = r.range(0, Math.PI * 2), tip = node.clone().add(radial(a, .83, .41));
      g.stem(node, tip, .035, .008, '#293731', 3);
      for (let k = 0; k < (g.near ? 9 : 3); k++) {
        const from = node.clone().lerp(tip, g.detail.range(.2, 1));
        const b = a + g.detail.range(-1.2, 1.2);
        g.blade(from, from.clone().add(radial(b, g.detail.range(.2, .68), g.detail.range(-.46, .2))), b, .052, '#344233');
      }
    }
  }
}

export function plantGeometry(kind: Plant, variant: number, near: boolean) {
  const g = new Strokes(near, new Rng(432 + variant)), r = new Rng(782 + variant * 761);
  if (kind === 'pine' || kind === 'blossom') pine(g, r, kind === 'blossom', variant === 3);
  else if (kind === 'bamboo') {
    if (variant === 3) g.stem(new V(0,-.1,0), new V(0,5.95,0), .24, .15, '#56664c');
    cane(g, r);
  }
  else if (kind === 'bush') {
    for (let i = 0; i < (near ? 12 : 5); i++) {
      const size = r.range(.25,.49), a = i * 2.4;
      const center = radial(a, r.range(.09,.55), r.range(.19,.55));
      g.stem(new V(), center, .035,.018, bark, 3);
      g.pad(center, size, size * .83, size, r.pick(['#43574d', '#3b4742', '#64745c']), near ? 9 : 5);
    }
  }
  else for (let i = 0; i < (near ? 29 : 9); i++) {
    const a = i * 2.4, foot = radial(a, r.range(0, .19), -.068), reach = r.range(.02, .49);
    const tip = foot.clone().add(radial(a, reach, r.range(.56, .91) - reach * .74));
    if (kind === 'reeds' && i % 5 === 0) {
      tip.y += .61;
      g.stem(foot, tip, .018, .009, '#544d39', 3);
      g.stem(tip, tip.clone().add(radial(a, .044, .23)), .04, .021, '#5e4938', 4);
    } else g.blade(foot, tip, a, r.range(.016, .048), r.pick(['#4c5341', '#353932', '#767656']));
  }
  return g.finish();
}
