import * as T from 'three';
import { planted, Stretches } from './stretches';
import { forestReach, surveyView } from './range';
import { sendUsed } from './sendUsed';
import { casterIndex, castWith } from './shadowCasters';
import type { Solid } from '../../core/contract';
import { TRUNK_COLUMN_HEIGHT, trunkVariantIndex } from '../../world/trunks';
import { Forms } from './forms';
import {inBower,fullLight} from './dawn';
import { caneDepth, caneProfile } from './bamboo';

/** Shared conservative bound for both draws; never drop a tree whose bark or
 * brush tips cross a frustum plane. Expanded when Grove attaches a crown. */
export class Stem {
  readonly box: T.Box3;
  readonly bounds: T.Sphere;
  readonly transform: T.Matrix4;
  readonly bamboo: boolean;
  readonly legacyBox: boolean;
  visible = true;
  active = true;
  joined = false; // the fork now owns the entire colour stroke, not the shadow
  plateau = false; // Backdrop above the switchbacks: keep the low sun on the waystation.
  bark = 0; // pine, maple, cherry, cedar; one instanced wash for all four
  leader=0; // extra painted height above the original camera/cover cylinder

  get batch() { return this.bamboo ? (this.legacyBox ? 2 : 1) : this.forked ? 3 : 0; }
  frost=false;
  forked=false;
  profile=0; // 0: original sleeve; 1: upright, 2: S-curve, 3: old
  soil=0;    // height of the ground in normalized instance space
  sightline=false; // taller contact band on the 2.2 m cherry columns
  seed=0;
  readonly climbable:boolean;
  readonly detailDistanceSq: number;
  readonly releaseDistanceSq: number;
  detailed=false;
  // A short collision column no longer dictates the height of the crown.
  get top() { return this.transform.elements[13]+this.transform.elements[5]; }
  readonly elbow=new T.Vector3();
  silhouette:T.Matrix4; // shadow and pond proxies share a low-poly axis

  // One deterministic profile per planted tree. Paint and shadow compaction
  // may change its instance index every frame, never its posture.
  grow(seed:number, ground:number, yaw:number, scale:number, tag?:string) {
    const {min,max}=this.box;
    this.seed=seed;
    this.plateau=tag==='plateau-wood';
    // The two tall gate columns don't grow, but need their real snow line.
    if(tag==='forecourt-tree') this.soil=(ground-min.y)/(max.y-min.y);
    // Only the maze raises a short post to 2.2 m to screen a sightline.
    // Legacy valley cherries can have the same height at the crown base.
    if(this.climbable) return;
    if(this.collidable && max.y-ground>TRUNK_COLUMN_HEIGHT+.002) {
      if(!this.forked || this.bark!==2 || (tag!=='sakura-trail' && tag!=='sakura-wall') ||
        Math.abs(max.y-ground-2.2)>.002) return;
      this.sightline=true;
    }
    this.profile=1+trunkVariantIndex(seed);
    if(!this.forked) this.transform.multiply(new T.Matrix4().makeRotationY(yaw));
    const m=this.transform.elements;
    // Cover the thin cut on the pine kit until it widens at 3.4×. Sugi
    // starts at 2.9×. Broadleaf grafts use our top, not a model socket.
    const rise=this.forked ? Math.max(this.sightline ? 2.55 : 2.49,2.61*scale)+(this.profile===3 ? 0 : .16) :
      this.bark===2 ? 3.5 : Math.max(2.21,(this.bark===3 ? 3.16 : 3.48)*scale);
    m[5]=ground-min.y+rise;
    this.soil=(ground-min.y)/m[5];
    if(this.forked) {
      const lean=reach(this.profile);
      this.elbow.set(m[0]*lean,0,m[2]*lean);
      // Shear the proxy from the soil to the same fork as the full mesh.
      this.silhouette=this.transform.clone();
      const p=this.silhouette.elements;
      p[4]=this.elbow.x/(1-this.soil); p[6]=this.elbow.z/(1-this.soil);
      p[12]-=p[4]*this.soil; p[14]-=p[6]*this.soil;
    }
    planted();
    this.bounds.expandByPoint(new T.Vector3((min.x+max.x)/2,this.top,(min.z+max.z)/2).add(this.elbow));
  }

  // Low scions pivot independently in Forest. Rotate the flutes, not the
  // collision envelope: old valley boles continue up through the low fork.
  fork(yaw:number) {
    this.forked=true;
    this.transform.multiply(new T.Matrix4().makeRotationY(yaw));
  }

  constructor(s: Solid,readonly collidable=false) {
    this.box = new T.Box3(new T.Vector3().copy(s.box.min), new T.Vector3().copy(s.box.max));
    this.bounds = this.box.getBoundingSphere(new T.Sphere());
    this.bamboo = s.material === 'bamboo';
    this.climbable=!!s.climbable;
    const size = this.box.getSize(new T.Vector3()), p = this.bounds.center;
    // Physics inscribes the cylinder in the shorter footprint dimension.
    // Keep box bounds conservative for culling, but never stretch the bark.
    if (s.shape === 'cylinder') size.x = size.z = Math.min(size.x, size.z);
    this.transform = new T.Matrix4().makeScale(size.x, size.y, size.z).setPosition(p.x, s.box.min.y, p.z);
    this.silhouette=this.transform;
    // At 1920×1080 / 60° vertical FOV a horizontal shift at the edge
    // (45.75°) projects to 2.05× its size in the middle. Both thresholds
    // keep the silhouette within a pixel. Only bark needs the extra metre
    // on retreat to keep a shaking camera from flipping its face normals.
    const detail=this.bamboo ? (fullLight() && inBower(p.x,p.z) ? 12 : 28) : Math.max(28,224*Math.max(size.x,size.z));
    this.detailDistanceSq=detail*detail;
    this.releaseDistanceSq=this.bamboo ? this.detailDistanceSq : (detail+1)**2;
    // Always draw the actual diameter, never an undersized decorative
    // cluster. Only pre-cylinder maps need a bevelled square footprint.
    this.legacyBox=this.bamboo && s.shape!=='cylinder' && Math.max(size.x,size.z)>.251;
  }
}

// Three's shadow renderer uses shadow.camera.layers when non-default. The
// main camera sees only the detailed stems; the proxy never writes scene depth.
export const SHADOW_LAYER = 30;
const UP = new T.Vector3(0, 1, 0);

// Enclose the 68 m sun square and texel snapping in light space.
export function inSun(bounds:T.Sphere,eye:T.Vector3,sun:T.Vector3,slack=0) {
  const c=bounds.center,r=bounds.radius+slack;
  const x=c.x-eye.x,y=c.y-eye.y,z=c.z-eye.z;
  const along=x*sun.x+y*sun.y+z*sun.z;
  return Math.abs(along)<=105+r && x*x+y*y+z*z-along*along<=(49+r)*(49+r);
}

// Horizontal displacement in local diameters. Grafts start at this exact
// offset and keep the old leader's rotation, not the tree's collider axis.
function reach(shape:number) { return shape===2 ? 1.48 : shape===3 ? -.70 : .34; }

// Positive h measures metres above ground through the contact sleeve;
// negative h measures the remaining stroke as a fraction up to the fork.
function section(shape:number,h:number,a:number,pine:boolean) {
  const bent=shape===2, old=shape===3, t=Math.max(0,-h);
  const flute=Math.sin(5*a+3*t)*.6+Math.sin(8*a-6*t)*.4;
  const rib=Math.max(0,Math.cos(5*a+1.5*t))**4;
  if(pine && h>=0) {
    // Four flutes run down from the knee into long, unequal toes. Their
    // crests land on spokes retained by the eight-sided distant mesh.
    const crest=(angle:number,power:number)=>Math.max(0,Math.cos(a-angle))**power;
    const toe=crest(.04,18)+.63*crest(1.55,10)+.91*crest(3.99,24)+.49*crest(5.48,30);
    const knee=1-T.MathUtils.smoothstep(h,.025,.64);
    const spread=.13*knee+.50*(1-T.MathUtils.smoothstep(h,0,.243));
    // The small raised knot swells one flank only. Bow the axis back
    // through the oval on the other side before meeting the upright.
    const knot=crest(shape===1?3.08:shape===2?.43:4.69,29)*Math.max(0,1-Math.abs(h-1.17)/.15);
    const r=.483+.036*Math.cos(2*a+.85*h+shape)+.017*flute+spread*toe+.22*knot;
    const x=r*Math.cos(a)+.094*Math.sin(3.48*h)*Math.sin(shape*2);
    const z=r*Math.sin(a)+.078*Math.sin(3.84*h)*Math.cos(shape*2);
    const k=Math.min(1,(h<.243?1.11:.646)/Math.hypot(x,z));
    return [k*x,k*z];
  }
  if(h>=0) {
    const flare=1-T.MathUtils.smoothstep(h,0,.45);
    const shoulder=T.MathUtils.smoothstep(h,1.5,TRUNK_COLUMN_HEIGHT);
    const r=.995+.005*flute+flare*(.54*rib-.16)-shoulder*.22;
    const drift=.004*Math.sin(h*4.2)+(pine ? 0 : shoulder*(bent ? -.11 : old ? -.08 : .07));
    const x=drift+r*Math.cos(a), z=r*Math.sin(a), k=.5/Math.max(1,Math.hypot(x,z));
    return [k*x,k*z];
  }
  const bow=Math.sin(t*Math.PI);
  const taper=pine ? .18 : old ? .29 : .36;
  const radius=.76-taper*t+.042*flute+(old ? .09 : .045)*bow;
  const bend=bent ? -.19*Math.sin(6.4*t) : old ? -.09*Math.sin(5*t) : .02;
  const x=pine ? bow*bend*.62 : reach(shape)*T.MathUtils.smoothstep(t,0,1)+bow*bend;
  return [x+.5*radius*Math.cos(a),.5*radius*Math.sin(a)+bow*(pine ? .05 : .12)*Math.cos(6*t)];
}

const boleSides = 24;

// The original near-full-width sleeve doubles as a contact envelope for
// climbable perches. Bake the three alternatives once per batch, not per tree.
export function bole(forked=false) {
  const xyz: number[] = [], tint: number[] = [], indices: number[] = [];
  const n = boleSides;
  const straight:number[]=[], forks:number[]=[];
  const rings = [0,.085,.14,.2,.27,.35,.46,.57,.68,.79,.88,.95,1];
  const heights=forked ? [0,0,.19,.48,.94,1.5,TRUNK_COLUMN_HEIGHT,-.16,-.34,-.52,-.72,-.88,-1] :
    [0,0,.103,.243,.56,.98,1.17,1.29,1.5,TRUNK_COLUMN_HEIGHT,-.27,-.68,-1];
  if (!forked) rings.push(1.035,1.065,1.1,1.14);
  for (const [j,y] of rings.entries()) {
    const t = Math.min(1,y), tip = (y-t)/.14;
    for (let i=0; i<n; i++) {
      const a = 2*Math.PI*i/n + .28*Math.sin(t*5);
      const groove = Math.sin(6*a+5*t) * .5 + Math.cos(9*a-11*t) * .5;
      const ridge = .019*groove + .018*Math.sin(a + 9*t);
      // Flute the flare *inside* the cylinder, including on sloping ground.
      const roots=(1-T.MathUtils.smoothstep(t,.19,.52))*(.034+.048*Math.max(0,Math.sin(6*a+2*t))**4);
      const bow=.036*Math.sin(a+.49)*Math.sin(7.5*t-.7);
      const profile=forked ? T.MathUtils.clamp(.963-.02*t+.009*groove+bow+roots,.917,1) : Math.min(1,.99-.038*t+ridge);
      const radius=profile*(1-.98*tip);
      const x=radius*Math.cos(a)+tip*.18;
      const z=radius*Math.sin(a)+tip*tip*.15;
      xyz.push(x*.5, y, z*.5);
      // Rings below soil and on the tapered conifer tip retain position.y.
      const h=heights[j]??-1;
      const angle=j<7 ? 2*Math.PI*i/n+.09*Math.sin(t*5) : a;
      const stroke=(shape:number)=>tip ? [x*.29,z*.29] : section(shape,h,angle,!forked);
      straight.push(...stroke(1),h);
      forks.push(...stroke(2),...stroke(3));
      const normal = a + .12*Math.sin(6*a+5*t);
      tint.push(Math.round(127.5*(1+Math.cos(normal))), Math.round(127.5*(1+Math.sin(normal))), 72, 6);
      const k = j*n+i, next = j*n+(i+1)%n;
      if (j) indices.push(k-n,k,next-n,next-n,k,next);
    }
  }
  // Flutes make the rim concave. All profiles are radial about their own
  // axis, so fan from that axis, never across the rim from its first vertex.
  const bottom=xyz.length/3, top=bottom+1, rim=bottom-n;
  xyz.push(0,0,0, forked?0:.18*.5,rings.at(-1)!,forked?0:.15*.5);
  const tip=(shape:number)=>forked ? [reach(shape),0] : [.18*.29,.15*.29];
  straight.push(0,0,0,...tip(1),-1);
  forks.push(0,0,0,0,...tip(2),...tip(3));
  tint.push(128,128,72,6,128,128,72,6);
  for(let i=0;i<n;i++) {
    const next=(i+1)%n;
    indices.push(bottom,i,next, top,rim+next,rim+i);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  geometry.setAttribute('straight',new T.Float32BufferAttribute(straight,3));
  geometry.setAttribute('forks',new T.Float32BufferAttribute(forks,4));
  geometry.setAttribute('color',new T.Uint8BufferAttribute(tint,4,true));
  return geometry.setIndex(indices);
}

// Conifers. Keep all four toes, shoulder, knot and the start of the taper.
// Reuse the near attributes and cap centres.
function distantBole(near: T.BufferGeometry) {
  const g = new T.BufferGeometry(), indices: number[] = [];
  for (const name in near.attributes) g.setAttribute(name, near.attributes[name]);
  const rings = [0,1,3,4,5,6,8,9,10,11,12,16];
  const bottom = near.attributes.position.count - 2, top = bottom + 1, rim = bottom - boleSides;
  const step = boleSides / 8;
  for (let i = 0; i < boleSides; i += step) {
    const next = (i + step) % boleSides;
    for (let j = 1; j < rings.length; j++) {
      const lo = rings[j-1] * boleSides, hi = rings[j] * boleSides;
      indices.push(lo+i, hi+i, lo+next, lo+next, hi+i, hi+next);
    }
    indices.push(bottom, i, next, top, rim+next, rim+i);
  }
  return g.setIndex(indices);
}

// Broadleaf trunks. Six sides cut from the near vertices would always fall
// inside the round bark, by over a pixel at the handoff. Instead give each
// ring a regular hexagon of the same mean width, in all four poses, so the
// outline error is split either side. Keep the box foot, the soil, the 1.5 m
// contact ring, the 1.8 m shoulder, every bend of the S-curve and the fork.
const hardwoodSides = 6, hardwoodRings = [0,1,5,6,7,8,9,10,12];
function distantHardwood(near: T.BufferGeometry) {
  const g = new T.BufferGeometry(), indices: number[] = [];
  const n = hardwoodSides, step = boleSides / n;
  const kept = hardwoodRings.flatMap(ring => Array.from({length:n}, (_,i) => ring*boleSides + i*step));
  for (const name in near.attributes) {
    const from = near.attributes[name] as T.BufferAttribute, size = from.itemSize;
    const to = new T.BufferAttribute(new (from.array.constructor as Float32ArrayConstructor)(kept.length*size), size, from.normalized);
    for (const [i,k] of kept.entries()) for (let c=0; c<size; c++) to.array[i*size+c] = from.array[k*size+c];
    g.setAttribute(name, to);
  }
  // Component pairs holding x and z: the legacy sleeve, then profiles 1–3.
  for (const [name,x,z] of [['position',0,2],['straight',0,1],['forks',0,1],['forks',2,3]] as const) {
    const from = near.attributes[name], to = g.attributes[name];
    for (const [j,ring] of hardwoodRings.entries()) {
      const rim = Array.from({length:boleSides}, (_,i) =>
        new T.Vector2(from.getComponent(ring*boleSides+i,x), from.getComponent(ring*boleSides+i,z)));
      const centre = rim.reduce((sum,p) => sum.add(p), new T.Vector2()).divideScalar(boleSides);
      for (const p of rim) p.sub(centre);
      let support = 0;
      for (let k=0; k<96; k++) {
        const a = k*Math.PI/48, c = Math.cos(a), s = Math.sin(a);
        support += Math.max(...rim.map(p => p.x*c+p.y*s))/96;
      }
      // Mean support is perimeter / 2π (Cauchy): n/π·sin(π/n) of the radius.
      const radius = support*Math.PI/(n*Math.sin(Math.PI/n));
      for (let i=0; i<n; i++) {
        const p = rim[i*step].setLength(radius).add(centre);
        to.setComponent(j*n+i,x,p.x); to.setComponent(j*n+i,z,p.y);
      }
    }
  }
  for (let j=1; j<hardwoodRings.length; j++) for (let i=0; i<n; i++) {
    const lo = (j-1)*n, hi = j*n, next = (i+1)%n;
    indices.push(lo+i, hi+i, lo+next, lo+next, hi+i, hi+next);
  }
  // A regular rim is convex, so its caps need no centre vertex.
  const rim = (hardwoodRings.length-1)*n;
  for (let i=1; i<n-1; i++) indices.push(0, i, i+1, rim, rim+i+1, rim+i);
  return g.setIndex(indices);
}

function caneTemplate(legacyBox: boolean) {
  const forms = new Forms(), width = .2, half = width / 2;
  forms.solid({ id: 73, material: 'bamboo', tag: 'trunk',
    box: { min: { x: -half, y: 0, z: -half }, max: { x: half, y: 6, z: half } } });
  const geometry = forms.geometry().scale(1 / width, 1 / 6, 1 / width);
  caneProfile(geometry);
  if (legacyBox) {
    const p=geometry.attributes.position;
    for(let i=0;i<p.count;i++) {
      const x=p.getX(i), z=p.getZ(i), k=.5/Math.max(Math.abs(x),Math.abs(z));
      const edge=Math.abs(Math.abs(x)-Math.abs(z))<.001 ? .974 : 1;
      p.setXYZ(i,x*k*edge,p.getY(i),z*k*edge);
    }
  }
  return geometry;
}

// Reuse the exact bark colours, UV bend weights and node heights of the full
// 16-sided shaft. Keep the buried foot, soil, shoulder, tangent, fork and
// tip. Above the fork the leader is straight. No camera-facing geometry.
function distantCane(near:T.BufferGeometry) {
  const g=new T.BufferGeometry(), indices:number[]=[];
  for(const name in near.attributes) g.setAttribute(name,near.attributes[name]);
  const p=g.attributes.position, rings:number[]=[];
  for(let i=0;i<p.count;i+=16) {
    if([0,10,25,45,51,100].includes(Math.round(p.getY(i)*100))) rings.push(i);
  }
  const tip=rings.at(-1)!;
  for(let i=0;i<16;i+=2) {
    const next=(i+2)%16;
    for(let j=1;j<rings.length;j++) {
      const lo=rings[j-1],hi=rings[j];
      indices.push(lo+i,hi+i,lo+next,lo+next,hi+i,hi+next);
    }
    if(i>0 && next>0) indices.push(tip,tip+next,tip+i,0,i,next);
  }
  return g.setIndex(indices);
}

export class StemBatches {
  private readonly range=new Stretches<Stem>(s=>s.transform,(run,s)=>{
    run.include(s);
    const {min,max}=s.box;
    const dx=Math.max(Math.abs(min.x-run.x),Math.abs(max.x-run.x));
    const dy=Math.max(Math.abs(min.y-run.y),Math.abs(max.y-run.y));
    const dz=Math.max(Math.abs(min.z-run.z),Math.abs(max.z-run.z));
    run.detail=Math.max(run.detail,Math.hypot(dx,dy,dz)+Math.sqrt(s.releaseDistanceSq)+.002);
  });
  readonly meshes: T.InstancedMesh[] = [];
  private readonly bark: T.InstancedMesh[] = [];
  private readonly proxies: T.InstancedMesh[] = [];
  private readonly slots:(Stem|undefined)[][]=[];
  private readonly direction: T.Vector3;

  constructor(stems: Stem[], material: T.Material, sun: T.Vector3) {
    for(const stem of stems) this.range.add(stem,stem.transform.elements[12],stem.transform.elements[14]);
    this.direction = sun.clone().normalize();
    for (const slot of [0,1,2,3]) {
      const bamboo=slot===1||slot===2;
      const capacity=stems.filter(s => s.batch===slot).length;
      if (!capacity) continue;
      const geometry = bamboo ? caneTemplate(slot===2) : bole(slot===3);
      const far = bamboo ? distantCane(geometry) : slot===3 ? distantHardwood(geometry) : distantBole(geometry);
      const frosted = bamboo && stems.some(s => s.batch === slot && s.frost);
      for (const near of [true, false]) {
        const mesh = new T.InstancedMesh(near ? geometry : far, material, capacity);
        mesh.name = `${bamboo ? 'canes' : slot===3 ? 'hardwood' : 'bark'}-${near ? 'near' : 'far'}`;
        if(!bamboo || frosted) mesh.instanceColor=new T.InstancedBufferAttribute(new Float32Array(capacity*3),3).setUsage(T.DynamicDrawUsage);
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        mesh.renderOrder = -1;
        this.bark[slot * 2 + Number(!near)] = mesh;
        this.slots[slot*2+Number(!near)]=new Array(capacity);
        this.meshes.push(mesh);
      }
      // Use one silhouette per species at every distance. Even a distant clump
      // can cast across the player's feet when the sun is low.
      const caster = bamboo ? far : new T.CylinderGeometry(.47, .5, 1, 8).translate(0, .5, 0);
      if (!bamboo) caster.deleteAttribute('normal'); // as the cane caster: one program for both
      const proxy = new T.InstancedMesh(caster, new T.MeshBasicMaterial(), capacity);
      proxy.name = bamboo ? 'canes-shadow' : 'stem-shadow';
      if (bamboo) proxy.customDepthMaterial = caneDepth();
      // Yaw, shear and a crown fitted later turn the bark, never the flat top: any sun overhead lights that.
      else if (this.direction.y > .01) castWith(proxy, casterIndex(caster, UP, { least: .999 }), this.direction);
      proxy.layers.set(SHADOW_LAYER);
      proxy.castShadow = true;
      this.proxies[slot] = proxy;
      this.meshes.push(proxy);
    }
    for (const mesh of this.meshes) {
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      mesh.frustumCulled = false; // already compacted against the view or the sun below
      mesh.count = 0;
    }
  }

  private append(stem:Stem,near:boolean) {
    const slot=stem.batch*2+(near?0:1),target=this.bark[slot],i=target.count++;
    const slots=this.slots[slot],color=target.instanceColor;
    // Only cane shear can change between plantings.
    const a=target.instanceMatrix.array,m=stem.transform.elements,k=i*16;
    if(slots[i]!==stem || (stem.bamboo &&
       (!Object.is(a[k+4],Math.fround(m[4])) || !Object.is(a[k+6],Math.fround(m[6]))))) {
      slots[i]=stem;
      target.setMatrixAt(i,stem.transform);
    }
    // Negative red encodes a pine leader; below −32, a cedar leader.
    if(color) color.setXYZ(i,stem.leader ? -(stem.bark===3?32:0)-stem.leader : stem.bark,
      -stem.profile,stem.frost ? 1 : stem.sightline ? -1-stem.soil : stem.soil);
  }

  update(eye: T.Vector3, overview?: boolean) {
    const survey=surveyView(eye,overview);
    if(this.range.stale) for(let i=0;i<this.slots.length;i++) this.slots[i]?.fill(undefined);
    const runs=this.range.select(eye,survey);
    const meshes = this.meshes, sun = this.direction;
    const ex = eye.x, ey = eye.y, ez = eye.z;
    for (let i=0; i<meshes.length; i++) meshes[i].count = 0;
    for(let j=0;j<runs.count;j++) {
      const run=runs.nearby[j],stems=run.rows;
      const flat=Math.sqrt((run.x-ex)**2+(run.z-ez)**2);
      if(!survey && flat-run.radius>forestReach) continue;
      const d=Math.sqrt(flat*flat+(run.y-ey)**2);
      if((survey || flat+run.radius<forestReach) && d>run.shadow && d>run.detail) {
        for(let i=run.start;i<run.end;i++) {
          const stem=stems[i];
          if(!stem.active || !stem.visible || stem.joined) continue;
          stem.detailed=false;
          this.append(stem,false);
        }
        continue;
      }
      this.range.singles+=run.end-run.start;
      for(let i=run.start;i<run.end;i++) {
        const stem = stems[i];
        if (!stem.active) continue;
        const m=stem.transform.elements;
        if(!survey && (m[12]-ex)**2+(m[14]-ez)**2>forestReach**2) continue;
        const slot = stem.batch;
        if (stem.visible && !stem.joined) {
          // Squared distance to the box, not its centre. Stay scalar here:
          // Three's shared vector call sites box numbers in the full game.
          const min = stem.box.min, max = stem.box.max;
          const dx = Math.max(0, min.x-ex, ex-max.x);
          const dy = Math.max(0, min.y-ey, ey-max.y);
          const dz = Math.max(0, min.z-ez, ez-max.z);
          const limit=stem.detailed ? stem.releaseDistanceSq : stem.detailDistanceSq;
          stem.detailed=dx*dx + dy*dy + dz*dz <= limit;
          this.append(stem,stem.detailed);
        }
        // Do not use the view frustum for shadows; light can enter from behind.
        if (!stem.plateau && inSun(stem.bounds,eye,sun)) {
          const proxy = this.proxies[slot];
          proxy.setMatrixAt(proxy.count++, stem.silhouette);
        }
      }
    }
    for (let i=0; i<meshes.length; i++) {
      const mesh = meshes[i];
      mesh.visible = mesh.count > 0;
      if (mesh.visible) {
        sendUsed(mesh.instanceMatrix,mesh.count);
        if(mesh.instanceColor) sendUsed(mesh.instanceColor,mesh.count);
      }
    }
  }
}
