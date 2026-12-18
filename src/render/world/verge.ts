import * as T from 'three';
import type { Level, River, Solid } from '../../core/contract';
import { Rng, type Vec3 } from '../../core/math';
import { riverSample } from '../../core/physics';
import type { Heightfield } from '../../core/terrain';
import { trail, type WalkingPaths } from './paths';

interface Drift extends Vec3 { seed:number; tangent:number; cane?:Vec3 }

/** Locate each corner at the actual oblique shoreline, not at the ends
 * of the long underwater slab. Never scatter into the walked strip. */
export function fordShingle(s:Solid,rivers:readonly River[],paths:WalkingPaths) {
  const {min,max}=s.box,mid=(min.z+max.z)/2,r=new Rng(s.id);
  const chips:{x:number;z:number;size:number}[]=[];
  for(const river of rivers) {
    const center=riverSample(river,(min.x+max.x)/2,mid);
    if(!center || center.dist>center.halfWidth || Math.abs(center.surfaceY-max.y)>.6) continue;
    for(const side of [-1,1]) for(const end of [-1,1]) {
      const edge=side<0?min.x:max.x;
      for(let i=0;i<16;i++) {
        const size=r.range(.16,.61)*(1-i/25),x=edge+side*(size*.6+r.range(.24,1.82));
        // Start outside and advance by at most the distance to water.
        // A diagonal reach may leave the road midpoint dry on this side.
        let z=mid+end*(max.z-min.z),hit=riverSample(river,x,z);
        if(!hit || hit.dist<=hit.halfWidth) continue;
        while(hit && hit.dist>hit.halfWidth && Math.abs(z-mid)<=max.z-min.z) {
          z-=end*Math.max(.08,hit.dist-hit.halfWidth);
          hit=riverSample(river,x,z);
        }
        if(!hit || hit.dist>hit.halfWidth) continue;
        z+=end*r.range(.04,.69);
        if(!paths.overlaps(x,z,size*.6)) chips.push({x,z,size});
      }
    }
  }
  return chips;
}

/** Fallen leaves collect in pockets, not evenly along the edge. Only
 * expose a root where there is an actual cane to grow it from. */
export function verge(level:Level,paths:WalkingPaths,ground:Heightfield) {
  const drifts:Drift[]=[];
  const road=level.paths?.find(p=>p.id==='grove' && p.surface==='earth');
  if(!road) return drifts;
  const canes=level.decor.filter(d=>d.kind==='bamboo');
  if(!canes.length) return drifts;
  const points=trail(road),r=new Rng(level.backdrop.seed^0xa176);
  for(const side of [-1,1]) {
    let gap=r.range(1,3);
    for(let i=1;i<points.length;i++) {
      const a=points[i-1],b=points[i];
      gap-=b.distanceTo(a);
      if(gap>0) continue;
      gap=r.range(.77,2.78)+(r.chance(.13)?3:0);
      const tangent=Math.atan2(b.z-a.z,b.x-a.x),offset=side*(road.width*.5+r.range(.42,1.31));
      const x=b.x+offset*Math.sin(tangent),z=b.z-offset*Math.cos(tangent);
      if(ground.normal(x,z).y<.9 || paths.overlaps(x,z,.32)) continue;
      if(level.rivers.some(river=>{
        const hit=riverSample(river,x,z);
        return hit && hit.dist<hit.halfWidth+1.42;
      })) continue;
      let near=1.65,cane:Vec3|undefined;
      for(const {pos:p} of canes) {
        const dx=p.x-x,dz=p.z-z;
        if(Math.abs(dx)>near || Math.abs(dz)>near) continue;
        const d=Math.hypot(dx,dz);
        if(d<near && d>.26 && !paths.overlaps(p.x,p.z,.38)) {near=d;cane=p;}
      }
      drifts.push({x,y:ground.height(x,z),z,tangent,cane,seed:r.int(1,1e8)});
    }
  }
  return drifts;
}

/** A folded blade or fork of a rhizome is a pair of tapered brush strokes.
 * Drape every station onto the bilinear field rather than a tangent plane. */
export function litter(p:Drift,paths:WalkingPaths,field:Heightfield) {
  const r=new Rng(p.seed),xyz:number[]=[],tint:number[]=[],idx:number[]=[];
  function point(x:number,z:number,h:number,c:T.Color,k:number) {
    xyz.push(x,field.height(x,z)+h,z);
    tint.push(Math.min(1,c.r*k),c.g*k,c.b*k);
  }
  const palette=['#d79d3e','#ad7441','#d4ad48','#81713e','#8c783b','#eccb7f'];
  const count=r.int(10,26),wind=p.tangent+r.range(-.54,.54);
  for(let i=0;i<count;i++) {
    const u=r.range(-1.24,1.24),v=r.range(-.59,.59);
    const x=p.x+u*Math.cos(p.tangent)-v*Math.sin(p.tangent);
    const z=p.z+u*Math.sin(p.tangent)+v*Math.cos(p.tangent);
    const a=wind+r.range(-1.21,1.21),dx=Math.cos(a),dz=Math.sin(a);
    const size=r.range(.104,.238),width=size*r.range(.15,.31);
    if(paths.overlaps(x,z,size+.035)) continue;
    const base=xyz.length/3,c=new T.Color(r.pick(palette)),bend=r.range(-.64,.64)*width;
    point(x-dx*size,z-dz*size,.008,c,.55);
    point(x+dz*width,z-dx*width,.014,c,.41);
    point(x-dz*bend,z+dx*bend,r.range(.03,.054),c,1.43);
    point(x-dz*width,z+dx*width,.011,c,.81);
    point(x+dx*size,z+dz*size,.008,c,.52);
    idx.push(base,base+2,base+1,base,base+3,base+2,base+1,base+2,base+4,base+2,base+3,base+4);
  }
  if(p.cane) {
    const root=new T.Color('#725134'),head=Math.atan2(p.z-p.cane.z,p.x-p.cane.x);
    for(const angle of [head,head+r.range(-1.25,1.25)]) {
      let x=p.cane.x,z=p.cane.z;
      for(let i=0;i<=7;i++) {
        const a=angle+.54*Math.sin(i*1.73),dx=Math.cos(a),dz=Math.sin(a);
        const size=.084*(1-i/8);
        if(paths.overlaps(x,z,size+.06)) break;
        const j=xyz.length/3;
        point(x+dz*size,z-dx*size,-.03,root,.21);
        point(x,z,i===7?-.01:size,root,1.34);
        point(x-dz*size,z+dx*size,-.03,root,.4);
        if(i) for(const k of [j-3,j-2]) idx.push(k,k+1,k+3,k+3,k+1,k+4);
        x+=dx*.177;z+=dz*.177;
      }
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setAttribute('patina',new T.Float32BufferAttribute(tint,3));
  return g.setIndex(idx);
}
