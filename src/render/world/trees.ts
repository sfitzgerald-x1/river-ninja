import * as T from 'three';
import { Rng } from '../../core/math';
import { ambushScreen } from './thicket';

export type Plant = 'pine' | 'cedar' | 'summer' | 'maple' | 'blossom' | 'bamboo' | 'grass' | 'cover' | 'reeds' | 'bush' | 'fern' | 'thicket' | 'sasa' | 'scrub';
const V = T.Vector3;
const radial = (angle: number, span: number, rise: number) => new V(span * Math.cos(angle), rise, span * Math.sin(angle));
const bark = '#202328';

/** Paper strokes with real volume. Each template is built twice (near and distant),
 * with the same random stream for the branch skeleton so LOD keeps its silhouette. */
export class Strokes {
  private xyz: number[] = [];
  get vertexCount() { return this.xyz.length/3; }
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

  nib(a:T.Vector3,b:T.Vector3,angle:number){
    const i=this.xyz.length/3,spread=radial(angle+1.57,.024,0); spread.y=.009;
    this.color.set('#405745');
    this.point(a.clone().add(spread),this.detail.range(.6,1.65));
    this.point(a.clone().sub(spread),this.detail.range(.6,1.65));
    this.point(b,this.detail.range(.6,1.65));this.index.push(i,i+1,i+2);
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

// The first paired scaffold is also the foot of the crown-only leader.
const firstScaffold=3, jointRise=.83;
export const scaffoldHeight=firstScaffold*jointRise;

function pine(g: Strokes, rng: Rng, blossom: boolean, rigid: boolean, kind: Plant) {
  const fine = g.detail, direction = rng.range(0, 6.28), lean = rng.range(.6, 2.1);
  const greens = ['#32393c', '#566365', '#616c72', '#414747'];
  const hardwood = kind==='summer' ? ['#6c923f','#9db853','#597d3e','#38573b'] : kind==='maple' ? ['#ed6927','#c1361f','#f79522','#932918'] : ['#faaca0', '#ee807b', '#ffd2bd', '#ed968e'];
  const crown = (p: T.Vector3, size: number) => {
    const tone = () => fine.pick(blossom ? hardwood : greens);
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
    const joint = radial(direction + rng.range(-.16, .16), rigid ? 0 : lean * i / 8 + .28 * Math.sin(i * 1.76), i * jointRise);
    const width = rigid ? .315 - i * .013 : .288 - i * .029;
    if (!rigid && blossom) joint.add(radial(direction + i * 1.19, .29, 0));
    // The solid already supplies paired trunks. Only a slender leader joins
    // the crown forks above short stumps; it stays inside the bark below.
    if (!rigid) g.stem(last, joint, width + .055, width, bark, g.near ? 9 : 5);
    else if (i > firstScaffold) g.stem(last, joint, .072, .055);
    last = joint;
    if (i < firstScaffold) continue;
    const count = i === 8 ? 1 : 2;
    for (let j = 0; j < count; j++) {
      const a = direction + i * 2.38 + j * 2.79 + rng.range(-.31, .31);
      const span = (4.6 - .45 * i) * rng.range(.71, 1.21);
      const elbow = joint.clone().add(radial(a, span * .54, rng.range(-.14, .55)));
      // Lift the paired scaffold like the streamed side grafts rather than
      // making a horizontal crossbar across the new tip.
      if (rigid && blossom && i===firstScaffold) elbow.y+=.66;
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

// Sugi: a single straight leader and close, pendant skirts, in contrast
// to the pine's wide, twisting pads. Crown-only when paired with a bole.
function cedar(g:Strokes,r:Rng) {
  const inks=['#284842','#315646','#51774a','#193938'];
  g.stem(new V(0,2.9,0),new V(0,10.24,0),.082,.015,'#422722');
  for(let i=0;i<37;i++) {
    const t=i/37, a=2.4*i+r.range(-.2,.2), y=3.8+6.25*t;
    const size=(1-t)**.68, span=(.17+1.88*size)*r.range(.81,1.22);
    const color=r.pick(inks), joint=new V(0,y,0);
    const tip=radial(a,span,y-.33*size);
    if(g.near) g.stem(joint,tip,.046*size+.013,.009,'#3b2d29',3);
    const at=joint.clone().lerp(tip,.59);
    g.fan(at,.72*span,color,a,-.16);
    g.fan(at,.62*span,color,a+1.57,1.1);
    if(g.near) for(let j=0;j<5;j++) {
      const side=j%2 ? 1 : -1, b=a+side*.94;
      const root=joint.clone().lerp(tip,.29+.16*j);
      const drop=root.clone().add(radial(b,.37*span,-.4*span));
      g.blade(root,drop,b,.079,color);
      g.fan(drop,.31*span,g.detail.pick(inks),b+.92,.96);
    }
  }
}

function cane(g: Strokes, r: Rng, rigid: boolean, snow: boolean, broad: boolean) {
  // One tapering leader. The walkable lower storey has no secondary
  // stalks; sprays alternate around the cane, bending under their weight.
  g.stem(new V(0,rigid ? 4.1 : -.45,0), new V(0,8,0), .064, .014, '#485a43');
  for (let j=0; j<12; j++) {
    const a=j*2.4+r.range(-.3,.3), y=4.24+j*.312;
    // Leave negative space between alternating sprays. Even in silhouette
    // there is no continuous fan card across the upper valley wall.
    const taper=1-.68*T.MathUtils.smoothstep(j,4,12);
    const span=r.range(.68,1.22)*taper;
    const node=new V(0,y,0),tip=radial(a,span,y+r.range(.16,.48));
    const color=r.pick(['#859958','#5b8063','#98a45e','#517568']);
    const loaded = snow && j % 3 !== 1;
    if (loaded) tip.y -= (j % 4 === 0 ? .55 : .20) * taper;
    if(broad && !g.near) g.nib(node,tip,a);
    else g.stem(node,tip,.016,.004,'#405745',3);
    for(let k=0;k<(g.near?7:3);k++) {
      const from=node.clone().lerp(tip,1-k*.105);
      const b=a+(k%2?1:-1)*g.detail.range(.21,1.41);
      const reach=g.detail.range(.31,.72)*Math.sqrt(taper)*(broad?1.26:1);
      const end=from.clone().add(radial(b,reach,-reach*g.detail.range(.16,.91)));
      // Fold two existing blades over the spray, retaining the same vertex
      // order and random stream so mixed stands can use a single draw.
      if (loaded && k < 2) {
        const size = Math.sqrt(taper);
        const start = node.clone().lerp(tip, .07 + k * .43);
        const drop = tip.clone().add(radial(a + .41 * k, (.12 + k * .28) * size, -.13 * k * size));
        g.blade(start, drop, a + k * .37, (.35 - k * .09) * size, k ? '#cfdeee' : '#f3f9ff');
      } else g.blade(from,end,b,broad?(g.near?.106:.151):g.near?.041:.064,color);
    }
  }
}

/** Three crossed pairs of brush fans. At 130+ m the whole tree covers only
 * a few pixels; keep a coloured silhouette without the near branch skeleton. */
export function horizonCrown(kind: Plant) {
  const g = new Strokes(false, new Rng(218));
  if(kind==='cedar') {
    for(let i=0;i<3;i++) for(const a of [0,1.57])
      g.fan(new V(0,4.62+2.22*i,0),1.93-.39*i,'#315646',a,1.49);
    return g.finish();
  }
  const bamboo = kind === 'bamboo', tint = bamboo ? '#809478' : kind==='summer' ? '#698e44' : kind === 'maple' ? '#da602b' : kind === 'blossom' ? '#faa397' : '#424e51';
  for (let j = 0; j < 3; j++) {
    const p = radial(j * 2.4, bamboo ? .12 : .44, bamboo ? 4.76+j*1.17 : 3.65+j*1.34);
    const size = bamboo ? .84-.18*j : 3.06 - j * .44;
    for (const a of [0, Math.PI / 2]) g.fan(p, size, tint, a + j, bamboo ? 1.47 : .96);
  }
  return g.finish();
}

export function plantGeometry(kind: Plant, variant: number, near: boolean, snow = false, splitBrush = false, broad = false) {
  const g = new Strokes(near, new Rng(432 + variant)), r = new Rng(782 + variant * 761);
  if (kind === 'pine' || kind === 'blossom' || kind === 'maple' || kind==='summer') pine(g, r, kind !== 'pine', variant === 3, kind);
  else if(kind==='cedar') cedar(g,r);
  else if (kind === 'bamboo') {
    cane(g, r, variant === 3, snow, broad);
  }
  else if (kind === 'sasa') {
    // Short jointed culms; opposite sprays of broad, drooping spear tips.
    for(let i=0;i<5;i++) {
      const a=i*2.4, root=radial(a,.077,-.09);
      const tip=radial(a,r.range(.14,.32),r.range(.39,.74));
      const node=root.clone().lerp(tip,.59);
      const green=r.pick(['#568069','#82934a','#6f8a65','#355849']);
      if(near) g.stem(root,tip,.014,.007,'#435540',3);
      else g.blade(root,tip,a,.024,'#435540');
      for(let j=0;j<(near?6:3);j++) {
        const p=j%2?node:tip, theta=a+(j%3-1)*1.23;
        const b=p.clone().add(radial(theta,r.range(.26,.41),r.range(-.16,.09)));
        g.blade(p,b,theta,near ? .056 : .087,green);
      }
    }
  }
  else if (kind === 'scrub') {
    // Authored at .28–.45 scale. Split from ground level: no tree cylinder
    // or high canopy, just bent twigs under fans of persimmon and cinnabar.
    for(let i=0;i<7;i++) {
      const a=i*2.4, root=new V(0,-.2,0);
      const fork=radial(a+.27,.48,r.range(.48,.86));
      const tip=radial(a,r.range(.66,1.16),r.range(.92,1.77));
      const leaf=r.pick(['#f36017','#cc3413','#ff9219','#ac2414']);
      // In the streamed pair the main fork and fan live permanently in
      // the base. Only the little offshoot and side fans need to fold.
      if(splitBrush && !near) {
        g.blade(root,fork,a,.054,bark);
        g.blade(fork,tip,a,.035,bark);
      } else if(!splitBrush && near) {
        g.stem(root,fork,.054,.035,bark,3);
        g.stem(fork,tip,.036,.012,bark,3);
      }
      if(near) {
        const twig=fork.clone().lerp(tip,.56).add(radial(a+1.46,.51,.27));
        g.stem(fork,twig,.028,.012,bark,3);
        g.fan(twig,.53,'#dd4914',a+.7,.84);
      } else if(!splitBrush) g.blade(root,tip,a,.064,bark);
      if(!splitBrush || !near) g.fan(tip,near || splitBrush ? .67 : .84,leaf,a,1.14);
      if(near) g.fan(tip,.59,leaf,a+1.53,.37);
    }
  }
  else if (kind === 'fern') {
    // Alternating pinnae on arching stems. Distant plants reduce each
    // compound leaf to a single folded brush mark on the same axis.
    for(let j=0;j<9;j++) {
      const a=j*2.4, reach=r.range(.36,.88), height=r.range(.27,.58);
      const tint=r.pick(['#40623c','#798750','#385543','#74804d']);
      const point=(t:number)=>radial(a,reach*t,height*(t+Math.sin(t*2.92)*.66)-.035);
      if(!near) { g.blade(point(0),point(1),a,.122,tint); continue; }
      for(let i=1;i<=8;i++) {
        const t=i/8, p=point(t), size=.16*Math.sin(t*2.86);
        g.blade(point(t-.125),p,a,.009,'#596039');
        for(const side of [-1,1]) {
          const angle=a+side*1.14;
          g.blade(p,p.clone().add(radial(angle,size,.037-t*.068)),angle,.024,tint);
        }
      }
    }
  }
  else if (kind === 'thicket') ambushScreen(g);
  else if (kind === 'bush') {
    for (let i = 0; i < (near ? 12 : 5); i++) {
      const size = r.range(.25,.49), a = i * 2.4;
      const center = radial(a, r.range(.09,.55), r.range(.19,.55));
      g.stem(new V(), center, .035,.018, bark, 3);
      g.pad(center, size * .54, size * .54, size * .54, '#262c32', 5);
      g.fan(center, size * 1.39, r.pick(['#46584b', '#383e43', '#747b54']), a, 1.04);
    }
  }
  else for (let i = 0; i < (near ? 29 : 9); i++) {
    const a = i * 2.4, foot = radial(a, r.range(0, .19), -.068), reach = r.range(.02, .49);
    const tip = foot.clone().add(radial(a, reach, r.range(.56, .91) - reach * .74));
    if (kind === 'reeds' && i % 5 === 0) {
      tip.y += .61;
      g.stem(foot, tip, .018, .009, '#544d39', 3);
      g.stem(tip, tip.clone().add(radial(a, .044, .23)), .04, .021, '#5e4938', 4);
    } else {
      const tint=kind==='cover' && variant===1 ? ['#c9b254','#98aa58','#f4d679'] : kind==='cover' && variant===2 ? ['#c98a3a','#b0602a','#e0b45a','#8f5a30'] : ['#323638','#282a2f','#68645b'];
      g.blade(foot, tip, a, r.range(.016, .048), r.pick(tint));
    }
  }
  const geometry = g.finish();
  if (kind === 'cover') {
    // Stealth-zone scale is the actual tip height in metres at either LOD.
    geometry.computeBoundingBox();
    // A wild tuft of autumn grass sprawls: the same strokes over more ground than a stem of rice.
    const width = variant === 2 ? 1.3 * 1.6 : 1.3;
    geometry.scale(width, 1 / geometry.boundingBox!.max.y, width);
  }
  return geometry;
}
