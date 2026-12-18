import * as T from 'three';
import type { Decor, LevelPath, Solid, TerrainData } from '../../core/contract';
import { Rng } from '../../core/math';
import type { Heightfield } from '../../core/terrain';

// Respect every authored knot. Insert guards on very long chords so a
// hairpin cannot bow an entire straight off its graded shelf.
export function trail(path:LevelPath) {
  const knots:T.Vector3[]=[];
  for(const p of path.points) {
    const a=knots.at(-1),b=new T.Vector3(p.x,0,p.z);
    if(a?.equals(b)) continue;
    if(a && (path.surface==='earth'||path.surface==='stone')) {
      const n=Math.ceil(a.distanceTo(b)/3.5);
      for(let j=1;j<n;j++) knots.push(a.clone().lerp(b,j/n));
    }
    knots.push(b);
  }
  if(knots.length<2 || path.surface==='boards'||path.surface==='stairs') return knots;
  const curve=new T.CatmullRomCurve3(knots,false,'centripetal');
  const points=[knots[0]];
  for(let i=1;i<knots.length;i++) {
    const n=Math.ceil(knots[i-1].distanceTo(knots[i])/.38);
    for(let j=1;j<=n;j++) {
      const b=j===n?knots[i]:curve.getPoint((i-1+j/n)/(knots.length-1));
      const a=points.at(-1)!,steps=Math.ceil(a.distanceTo(b)/.5);
      for(let k=1;k<=steps;k++) {
        points.push(k===steps?b:a.clone().lerp(b,k/steps));
      }
    }
  }
  return points;
}

/** The same metre-space stroke drives both the ground pigment and the
 * clearance of foliage. Rounded joins; flat ends tuck under the first
 * stair/board without drawing a half-disc in the stream underneath. */
class Stroke {
  readonly dx: number;
  readonly dz: number;
  readonly length: number;
  readonly radius: number;
  readonly minX: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxZ: number;
  readonly turn:number;
  constructor(readonly path: LevelPath, readonly i: number, readonly start: number, readonly total: number, radius:number) {
    const a=path.points[i-1], b=path.points[i];
    this.length=Math.hypot(b.x-a.x,b.z-a.z);
    this.dx=(b.x-a.x)/this.length; this.dz=(b.z-a.z)/this.length;
    this.radius=radius;
    const prev=path.points[Math.max(0,i-4)],next=path.points[Math.min(path.points.length-1,i+3)];
    const vx=b.x-prev.x,vz=b.z-prev.z,ux=next.x-a.x,uz=next.z-a.z;
    this.turn=path.surface==='earth' ? (vx*uz-vz*ux)/(Math.hypot(vx,vz)*Math.hypot(ux,uz)||1) : 0;
    const r=radius*(1+.33*Math.abs(this.turn));
    this.minX=Math.min(a.x,b.x)-r; this.minZ=Math.min(a.z,b.z)-r;
    this.maxX=Math.max(a.x,b.x)+r; this.maxZ=Math.max(a.z,b.z)+r;
  }

  // Inset from the edge: positive inside. Square the two open ends.
  inset(x:number,z:number) {
    const a=this.path.points[this.i-1];
    const along=(x-a.x)*this.dx+(z-a.z)*this.dz;
    const across=(x-a.x)*this.dz-(z-a.z)*this.dx;
    // Pedestrians cut the inside only, never widening the outside bank.
    const cut=Math.max(0,-this.turn*across)*.245;
    // Keep the end feather independent of collinear sampling density.
    // Built openings are clipped from the union after all bends are drawn.
    const beyond=Math.max(0,-along,along-this.length);
    const alongPath=this.start+along;
    return Math.min(this.radius+cut-Math.sqrt(beyond*beyond+across*across),
      alongPath+.18,this.total-alongPath+.18);
  }
}

export class WalkingPaths {
  private readonly strokes: Stroke[]=[];
  constructor(paths?: readonly LevelPath[]) {
    if (!paths) return;
    for(const path of paths) {
      if (!(path.width>0)) continue;
      const points=trail(path);
      const clean={...path,points};
      const distance=[0];
      for(let i=1;i<points.length;i++) {
        const a=points[i-1], b=points[i];
        distance.push(distance[i-1]+Math.hypot(b.x-a.x,b.z-a.z));
      }
      const total=distance.at(-1)!;
      for(let i=1;i<points.length;i++) {
        const s=(distance[i-1]+distance[i])*.5;
        const feather=T.MathUtils.smoothstep(Math.min(s,total-s),0,3);
        const wander=path.surface==='earth' ? feather*(.1*Math.sin(s*.39)+.05*Math.sin(s*.82)) : 0;
        this.strokes.push(new Stroke(clean,i,distance[i-1],total,path.width*.5*(1+wander)));
      }
    }
  }

  overlaps(x:number,z:number,pad:number) {
    for(const s of this.strokes) {
      if (x<s.minX-pad || x>s.maxX+pad || z<s.minZ-pad || z>s.maxZ+pad) continue;
      if (s.inset(x,z)>=-pad) return true;
    }
    return false;
  }

  /** Re-seat only World's existing edging. Retain authored gaps; do not
   * generate a second, evenly spaced string of stones beside the wash. */
  edging(d:Decor,ground:Heightfield) {
    const r=new Rng(d.seed^0x60cda),{x,z}=d.pos;
    if(r.chance(.17)) return;
    let best:Stroke|undefined,depth=-Infinity;
    for(const s of this.strokes) {
      if(s.path.surface!=='earth' || x<s.minX-2 || x>s.maxX+2 || z<s.minZ-2 || z>s.maxZ+2) continue;
      const inset=s.inset(x,z);
      if(inset>depth) { best=s;depth=inset; }
    }
    if(!best || depth< -1.4 || depth>.9) return;
    const a=best.path.points[best.i-1];
    const sign=Math.sign((x-a.x)*best.dz-(z-a.z)*best.dx);
    const off=sign*(depth+r.range(.11,.46)),along=r.range(-.3,.3);
    const px=x+off*best.dz+along*best.dx,pz=z-off*best.dx+along*best.dz;
    if(this.overlaps(px,pz,.04)) return;
    return {...d,scale:d.scale*r.range(.7,1.18),pos:{x:px,z:pz,y:ground.height(px,pz)}};
  }

  /** Bake only the stroke bounds, once. Max-union is independent of order
   * and of point density. Separate channels survive mip filtering at joins.
   * No terrain decal, additional draw or per-frame segment search. */
  texture(data: TerrainData, solids: readonly Solid[] = []) {
    const w=(data.cols-1)*data.cellSize, h=(data.rows-1)*data.cellSize;
    const width=Math.min(2048,Math.ceil(w*6)), height=Math.min(2048,Math.ceil(h*6));
    const sx=width/w, sz=height/h;
    if (!this.strokes.some(s=>s.path.surface==='earth' || s.path.surface==='stone')) return;
    const bytes=new Uint8Array(2*width*height);
    // Cut both channels after the entire painted union, not along the axis
    // of each approach segment. A short turn can put several older segments
    // inside the opening. Never extend the cut beyond the built width.
    for(const cut of [false,true]) for(const s of this.strokes) {
      const {surface,main}=s.path;
      if (cut !== (surface==='stairs' || surface==='boards')) continue;
      const x0=Math.max(0,Math.floor((s.minX-data.originX-.35)*sx));
      const x1=Math.min(width,Math.ceil((s.maxX-data.originX+.35)*sx));
      const z0=Math.max(0,Math.floor((s.minZ-data.originZ-.35)*sz));
      const z1=Math.min(height,Math.ceil((s.maxZ-data.originZ+.35)*sz));
      const channel=surface==='earth'?0:1;
      const feather=Math.min(.34,s.radius*.24);
      for(let j=z0;j<z1;j++) for(let i=x0;i<x1;i++) {
        const x=data.originX+(i+.5)/sx, z=data.originZ+(j+.5)/sz;
        if (cut) {
          const a=s.path.points[s.i-1];
          const along=(x-a.x)*s.dx+(z-a.z)*s.dz;
          if (along>=0 && along<=s.length && Math.abs((x-a.x)*s.dz-(z-a.z)*s.dx)<=s.radius) {
            const k=2*(i+j*width);
            bytes[k]=bytes[k+1]=0;
          }
          continue;
        }
        const inset=s.inset(x,z);
        if(inset<=-feather) continue;
        const edge=T.MathUtils.smoothstep(inset,-feather,feather);
        const wear=T.MathUtils.smoothstep(inset/s.radius,.35,.93);
        const k=2*(i+j*width)+channel;
        bytes[k]=Math.max(bytes[k],Math.round(edge*((main?186:133)+wear*69)));
      }
    }
    // World’s steps can be wider than the walked band, and authored deck
    // points can be on the first/last plank rather than at their edges.
    for(const {tag,box:{min,max}} of solids) {
      if (tag!=='bridge' && tag!=='temple-step') continue;
      const left=Math.max(0,Math.ceil((min.x-data.originX)*sx-.5));
      const right=Math.min(width,Math.ceil((max.x-data.originX)*sx-.5));
      const first=Math.max(0,Math.ceil((min.z-data.originZ)*sz-.5));
      const end=Math.min(height,Math.ceil((max.z-data.originZ)*sz-.5));
      if (right<=left) continue;
      for(let j=first;j<end;j++) bytes.fill(0,2*(j*width+left),2*(j*width+right));
    }
    const map=new T.DataTexture(bytes,width,height,T.RGFormat);
    map.magFilter=T.LinearFilter; map.minFilter=T.LinearMipmapLinearFilter;
    map.generateMipmaps=true; map.needsUpdate=true;
    return map;
  }
}
