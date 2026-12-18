import * as T from 'three';
import { Rng } from '../../core/math';

export type Plant = 'pine' | 'maple' | 'blossom' | 'bamboo' | 'thicket' | 'grass' | 'cover' | 'reeds' | 'bush';
const V = T.Vector3;
const radial = (angle: number, span: number, rise: number) => new V(span * Math.cos(angle), rise, span * Math.sin(angle));
const bark = '#202328';

/** Paper strokes with real volume. Each template is built twice (near and distant),
 * with the same random stream for the branch skeleton so LOD keeps its silhouette. */
export class Strokes {
  private xyz: number[] = [];
  private colors: number[] = [];
  private index: number[] = [];
  private uv: number[] = [];
  private color = new T.Color();
  constructor(readonly near: boolean, readonly detail: Rng) {}

  private point(p: T.Vector3, weight: number, u = .04, v = .04) {
    this.uv.push(u, v);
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

  // Curved fans tilted around a central volume. Each side presents a different
  // arrangement of loaded brush tips, even looking up through a crown.
  fan(p: T.Vector3, size: number, color: string, angle: number, elevation: number) {
    const u = radial(angle, size * 1.48, 0);
    const v = radial(angle + 1.57, size * Math.cos(elevation), size * Math.sin(elevation));
    this.color.set(color);
    const i = this.xyz.length / 3;
    this.point(p.clone().add(new V(0, size * .17, 0)), .71, .594, .5);
    for (let j = 0; j < 4; j++) {
      const x = j === 0 || j === 3 ? -1 : 1, y = j < 2 ? -1 : 1;
      this.point(p.clone().addScaledVector(u, x).addScaledVector(v, y), 1.46 + y * .61, .594 + x * .4, .5 + y * .49);
      this.index.push(i, i + (j + 1) % 4 + 1, i + j + 1);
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

  // Climbing-distance foliage. Curl two uneven lobes down from a narrow,
  // raised midrib, then sweep them back into a single bent brush tip.
  ivy(a: T.Vector3, b: T.Vector3, angle: number, width: number, color: string) {
    const r = this.detail, base = this.xyz.length / 3;
    const spread = radial(angle + Math.PI / 2, width, 0);
    const bend = r.range(-.49,.49), twist = r.range(-.28,.28);
    this.color.set(color);
    this.point(a, .47);
    const stride = this.near ? 5 : 2;
    let prev = base;
    for (const [t, span] of [[.12,.66],[.29,1],[.51,.93],[.72,.54],[.89,.24]]) {
      const arc = Math.sin(t*Math.PI);
      const mid = a.clone().lerp(b,t).addScaledVector(spread,bend*arc);
      mid.y += width*.41*arc;
      const i = this.xyz.length / 3;
      // Both distances use the same contour samples and random stream.
      // The far strip keeps just the two broadest pairs and the endpoints.
      const keep = this.near || t === .29 || t === .72;
      for (const side of [-1,1]) {
        const rim = mid.clone().addScaledVector(spread,side*span*r.range(.84,1.1));
        rim.y -= width*span*(.32+twist*side+r.range(-.06,.09));
        const value = (side < 0 ? .53 : .96)*r.range(.67,1.36)+.24*t;
        if (!keep) continue;
        if (side < 0) this.point(rim, value);
        if (this.near) {
          this.point(mid.clone().lerp(rim,.069), side < 0 ? 1.12 : 2.13);
          if (side < 0) this.point(mid, .21+.14*arc);
        }
        if (side > 0) this.point(rim, value);
      }
      if (!keep) continue;
      for (let k=0; k<stride-1; k++) {
        const l = i+k, p = prev+k;
        if (prev === base) this.index.push(base,l,l+1);
        else this.index.push(p,l,p+1, p+1,l,l+1);
      }
      prev = i;
    }
    const tip = this.xyz.length / 3;
    this.point(b, 1.58);
    for (let k=0; k<stride-1; k++) this.index.push(prev+k,tip,prev+k+1);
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
    g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.index);
    g.computeVertexNormals();
    return g;
  }
}

function pine(g: Strokes, rng: Rng, blossom: boolean, rigid: boolean, autumn: boolean) {
  const fine = g.detail, direction = rng.range(0, 6.28), lean = rng.range(.6, 2.1);
  const greens = ['#32393c', '#566365', '#616c72', '#414747'];
  const pinks = autumn ? ['#ed6927','#c1361f','#f79522','#932918'] : ['#faaca0', '#ee807b', '#ffd2bd', '#ed968e'];
  const crown = (p: T.Vector3, size: number) => {
    const tone = () => fine.pick(blossom ? pinks : greens);
    if (blossom) {
      // Split the brush at the twig tips. Leave room for the dark fork to show
      // through clusters, rather than wrapping the whole branch in a pink pad.
      for (let j = 0; j < (g.near ? 4 : 2); j++) {
        const a = j * 2.4 + p.x, tip = p.clone().add(radial(a, size * fine.range(.36, .81), size * fine.range(.03, .54)));
        if (g.near) g.stem(p, tip, .026, .005, '#291e21', 3);
        const width = size * (g.near ? fine.range(.45, .81) : .97);
        g.fan(tip, width, tone(), a, fine.range(.46, 1.4));
        if (g.near) g.fan(tip, width * .86, tone(), a + 1.48, fine.range(.1, 1.24));
      }
      return;
    }
    if (g.near) g.pad(p, size * .27, size * .15, size * .24, tone(), 7);
    for (let j = 0; j < (g.near ? 13 : 3); j++) {
      const a = j * 2.4, offset = j < 4 ? .1 : fine.range(.36, .92);
      const leaf = p.clone().add(radial(a, size * offset, size * fine.range(-.11, .21)));
      g.fan(leaf, size * (j < 4 ? .93 : fine.range(.44, .76)), tone(), a, j === 0 ? .03 : fine.range(.43, 1.22));
    }
  };
  let last = new V(0, -.48, 0);
  for (let i = 0; i < 6; i++) {
    const foot = radial(i * 1.047, rng.range(.55, 1.3), -.34);
    if (!rigid && g.near) g.stem(new V(0, .42, 0), foot, .19, .019);
  }
  for (let i = 1; i <= 8; i++) {
    const joint = radial(direction + rng.range(-.16, .16), rigid ? 0 : lean * i / 8 + .28 * Math.sin(i * 1.76), i * .83);
    const width = rigid ? .315 - i * .013 : .288 - i * .029;
    if (!rigid && blossom) joint.add(radial(direction + i * 1.19, .29, 0));
    // The solid already supplies paired trunks. Only a slender leader joins
    // the crown forks above short stumps; it stays inside the bark below.
    if (!rigid) g.stem(last, joint, width + .055, width, bark, g.near ? 9 : 5);
    else if (i >= 4) g.stem(last, joint, .072, .055);
    last = joint;
    if (i < 3) continue;
    const count = i === 8 ? 1 : 2;
    for (let j = 0; j < count; j++) {
      const a = direction + i * 2.38 + j * 2.79 + rng.range(-.31, .31);
      const span = (4.6 - .45 * i) * rng.range(.71, 1.21);
      const elbow = joint.clone().add(radial(a, span * .54, rng.range(-.14, .55)));
      const tip = elbow.clone().add(radial(a + rng.range(-.47, .47), span * .46, rng.range(.34, .79)));
      const radius = width * (blossom ? .65 : 1);
      if (g.near) {
        g.stem(joint, elbow, radius * .74, radius * .45);
        g.stem(elbow, tip, radius * .51, .027);
      } else g.stem(joint, tip, radius * .7, .03);
      crown(tip, rng.range(.72, 1.23));
      const fork = elbow.clone().add(radial(a + 1.3, span * .34, rng.range(.45, 1.1)));
      g.stem(g.near ? elbow : joint.clone().lerp(tip, .54), fork, radius * .44, .022);
      crown(fork, rng.range(.45, .85));
    }
  }
  crown(last.add(new V(0, .32, 0)), 1.09);
}

function cane(g: Strokes, r: Rng, rigid: boolean) {
  for (let i = 0; i < 4; i++) {
    const base = radial(i * 2.4, rigid ? 0 : .45, -.23);
    const step = radial(i * 2.4, rigid ? 0 : r.range(.02, .14), rigid ? .76 + .04 * i : r.range(.57, .91));
    if (!rigid) g.stem(base.clone().sub(step), base.clone().addScaledVector(step, 8), .086, .042, '#4b5350');
    for (let j = 1; j <= 8; j++) {
      const node = base.clone().addScaledVector(step, j);
      if (!rigid && g.near) g.stem(node, node.clone().add(new V(0, .048, 0)), .094, .078, '#22292a');
      if (j < 3) continue;
      const a = r.range(0, Math.PI * 2), tip = node.clone().add(radial(a, rigid ? 1.19 : .83, .41));
      g.stem(node, tip, .035, .008, '#293731', 3);
      for (let k = 0; k < (g.near ? 9 : 3); k++) {
        const from = node.clone().lerp(tip, g.detail.range(.2, 1));
        const b = a + g.detail.range(-1.2, 1.2);
        g.blade(from, from.clone().add(radial(b, g.detail.range(.2, .68), g.detail.range(-.46, .2))), b, .052, '#22292c');
      }
    }
  }
}

/** Three crossed pairs of brush fans. At 130+ m the whole tree covers only
 * a few pixels; keep a coloured silhouette without the near branch skeleton. */
export function horizonCrown(kind: Plant) {
  const g = new Strokes(false, new Rng(218));
  const bamboo = kind === 'bamboo', tint = kind === 'maple' ? '#da602b' : kind === 'blossom' ? '#faa397' : '#424e51';
  for (let j = 0; j < 3; j++) {
    const p = radial(j * 2.4, bamboo ? .12 : .44, 3.65 + j * 1.34);
    const size = bamboo ? 1.46 : 3.06 - j * .44;
    for (const a of [0, Math.PI / 2]) g.fan(p, size, tint, a + j, bamboo ? 1.47 : .96);
  }
  return g.finish();
}

export function plantGeometry(kind: Plant, variant: number, near: boolean) {
  const g = new Strokes(near, new Rng(432 + variant)), r = new Rng(782 + variant * 761);
  if (kind === 'pine' || kind === 'blossom' || kind === 'maple') pine(g, r, kind !== 'pine', variant === 3, kind === 'maple');
  else if (kind === 'bamboo') {
    if (variant === 3) g.stem(new V(0,1.4,0), new V(0,6.82,0), .056, .029, '#4b5350');
    cane(g, r, variant === 3);
  }
  else if (kind === 'thicket') {
    // Fine hollow stalks and layered sprays, not additional climbable trunks.
    // Keep a gap at eye level; leaf fans frame the path above and below it.
    for (let i = 0; i < 3; i++) {
      const base = radial(i * 2.4, .19, -.36);
      const step = radial(i * 2.4, r.range(.025, .086), r.range(.74,.94));
      g.stem(base, base.clone().addScaledVector(step, 9), .045, .023, '#455b4c', near ? 5 : 3);
      for (let j = 1; j <= 9; j++) {
        const node = base.clone().addScaledVector(step, j);
        if (near) g.stem(node, node.clone().add(new V(0,.033,0)),.057,.05,'#212823',4);
        if (j === 3 || j % 2 === i % 2) continue;
        const a = j * 2.4 + i, tip = node.clone().add(radial(a, .45, .15));
        if (near) g.stem(node, tip, .022, .009, '#304337', 3);
        g.fan(tip, j < 3 ? .29 : .44, j < 3 ? '#2f493f' : '#577360', a, .72);
      }
    }
  }
  else if (kind === 'bush') {
    for (let i = 0; i < (near ? 12 : 5); i++) {
      const size = r.range(.25,.49), a = i * 2.4;
      const center = radial(a, r.range(.09,.55), r.range(.19,.55));
      g.stem(new V(), center, .035,.018, bark, 3);
      g.pad(center, size * .54, size * .54, size * .54, '#262c32', 5);
      g.fan(center, size * 1.39, r.pick(['#404949', '#383e43', '#646d6d']), a, 1.04);
    }
  }
  else for (let i = 0; i < (near ? 29 : 9); i++) {
    const a = i * 2.4, foot = radial(a, r.range(0, .19), -.068), reach = r.range(.02, .49);
    const tip = foot.clone().add(radial(a, reach, r.range(.56, .91) - reach * .74));
    if (kind === 'reeds' && i % 5 === 0) {
      tip.y += .61;
      g.stem(foot, tip, .018, .009, '#544d39', 3);
      g.stem(tip, tip.clone().add(radial(a, .044, .23)), .04, .021, '#5e4938', 4);
    } else g.blade(foot, tip, a, r.range(.016, .048), r.pick(['#323638', '#282a2f', '#68645b']));
  }
  const geometry = g.finish();
  if (kind === 'cover') {
    // Stealth-zone scale is the actual tip height in metres at either LOD.
    geometry.computeBoundingBox();
    geometry.scale(1.3, 1 / geometry.boundingBox!.max.y, 1.3);
  }
  return geometry;
}
