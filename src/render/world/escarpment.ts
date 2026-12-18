import * as T from 'three';
import type { Level } from '../../core/contract';
import { Rng, type Vec3 } from '../../core/math';
import { riverSample } from '../../core/physics';
import type { Heightfield } from '../../core/terrain';
import type { WalkingPaths } from './paths';

export interface Scarp extends Vec3 {
  // Origin is the foot. Local +Z points out into the valley.
  nx:number; nz:number; rise:number; seed:number;
}

/** Find the exposed side of a one-cell step, without depending on the
 * generator's shelf labels. One cluster at most per lip vertex. Keep
 * the full footprint away from the climbing line, seals and water. */
export function escarpments(level:Level, paths:WalkingPaths) {
  const {cols,rows,originX,originZ,cellSize:c,heights:h}=level.terrain;
  const faces:Scarp[]=[],falls=level.falls;
  if(!falls?.length) return {faces};
  const mask=new Uint8Array(h.length);
  const openings=level.solids.filter(s=>s.climbable || s.tag?.startsWith('gate') ||
    s.tag==='stairs' || s.tag==='seal' || s.tag==='runnable').map(s=>s.box);
  for(const zone of level.zones) if(zone.kind==='climb') openings.push(zone.box);
  for(const fort of level.forts) {
    if(fort.gate) openings.push(fort.gate);
    if(fort.seal) openings.push(...fort.seal);
  }
  const neighbours=[1,-1,cols,-cols], threshold=Math.max(3,c*Math.tan(70*Math.PI/180));
  for(let row=1;row<rows-1;row++) for(let col=1;col<cols-1;col++) {
    const i=row*cols+col;
    let low=i;
    for(const step of neighbours) if(h[i+step]<h[low]) low=i+step;
    const rise=h[i]-h[low];
    if(rise<threshold) continue;
    const nx=low%cols-col,nz=Math.floor(low/cols)-row;
    const x=originX+(col+nx)*c,z=originZ+(row+nz)*c;
    // Follow only the waterfall tiers, never the distant mountain walls.
    if(!falls.some(f=>Math.abs(h[low]-f.foot.y)<5 && Math.abs(h[i]-f.lip.y)<8 &&
      Math.hypot(x-f.foot.x,z-f.foot.z)<145)) continue;
    // The wash spans the whole face, including the gaps between stones.
    mask[i]=mask[low]=255;
    const seed=Math.imul(i,17239)^level.backdrop.seed;
    // Let the wash carry stretches between outcrops. The tallest bands
    // catch more splinters; don't erect a second continuous parapet.
    if(!new Rng(seed).chance(Math.min(.77,.21+.031*rise))) continue;
    const u=x-nx*c*.5,v=z-nz*c*.5,pad=c*.5+3;
    if(paths.overlaps(u,v,pad) || openings.some(({min,max})=>u>=min.x-pad && u<=max.x+pad && v>=min.z-pad && v<=max.z+pad)) continue;
    if(falls.some(({lip,foot,halfWidth})=>Math.hypot(u-lip.x,v-lip.z)<halfWidth+pad+Math.hypot(foot.x-lip.x,foot.z-lip.z))) continue;
    if(level.rivers.some(r=>{
      const sample=riverSample(r,u,v);
      return sample && sample.dist<sample.halfWidth+pad;
    })) continue;
    faces.push({x,y:h[low],z,nx,nz,rise,seed});
  }
  return {faces,mask};
}

/** Dipping, interlocked fault planes. Each buttress shears back into its
 * own heightfield edge as it rises; the chipped head is a rake, not a
 * horizontal landing. Keep the ridge and the talus on the same fault. */
export function scarpRock(face:Scarp,field:Heightfield) {
  const {x,y,z,nx,nz,rise,seed}=face,r=new Rng(seed^0x725d);
  const run=field.data.cellSize;
  const xyz:number[]=[],index:number[]=[];
  function vertex(u:number,h:number,out:number,root=false) {
    // At outside corners taper the cheek before it projects over the
    // valley floor. Along the grid edge the height is linear in u.
    const lipX=x-nx*run,lipZ=z-nz*run;
    let prev=rise;
    for(let d=0;d<Math.abs(u);d+=run) {
      const to=Math.min(d+run,Math.abs(u)),step=to*Math.sign(u);
      const side=field.height(lipX+nz*step,lipZ-nx*step)-y;
      if(side<h-1.14) {
        u=Math.sign(u)*(d+(to-d)*(prev-h+1.14)/(prev-side));
        break;
      }
      prev=side;
    }
    const px=x+nz*u+nx*out,pz=z-nx*u+nz*out;
    // At an inside corner the next cell may turn sharply away from this
    // edge. Bury the entire heel, not just its centre, on that side too.
    xyz.push(px,root ? Math.min(y+h,field.height(px,pz)-.16) : y+h,pz);
  }
  const lean=r.range(-.45,.45), crest=r.chance(.77);
  const height=crest ? rise+r.range(.27,1.14) : rise*r.range(.45,.86);
  const count=r.int(2,3),width=r.range(1.54,2.18),depth=r.range(.36,.71);
  const sides=6;
  for(let k=0;k<count;k++) {
    const end=k===0 ? height : k===1 ? r.range(.66,1.83) : r.range(.19,.51)*rise;
    const start=k===0 && crest ? end*r.range(.03,.31) : -.51;
    const offset=k===0?0:(k===1?-1:1)*width*.39;
    const radius=width*(k===0?1:.63), phase=r.range(-.36,.36);
    const base=xyz.length/3;
    for(let i=0;i<sides;i++) {
      const angle=phase+(i+r.range(-.16,.16))*Math.PI*2/sides;
      const a=Math.cos(angle),b=Math.sin(angle),fault=r.range(.76,1.04);
      const drop=Math.min(1.7,(end-start)*.27)*(.54+.28*a+.16*b);
      const knee=start+(end-start)*(.48+.18*a);
      for(let j=0;j<3;j++) {
        const h=j===0 ? start : j===1 ? knee : end-drop;
        const span=fault*(j===0?1:j===1?r.range(.71,1.07):r.range(.59,1.02));
        const along=offset+radius*a*span+lean*h/rise;
        const inset=j===0&&start>0 ? -depth : j===2 ? -.13 : .08;
        const out=depth*b*span+inset-run*Math.max(0,Math.min(1,h/rise));
        vertex(along,h,out,j===0);
        const p=base+i*3+j,q=base+(i+1)%sides*3+j;
        if(j) index.push(p-1,p,q-1,q-1,p,q);
        else index.push(p,q,base+sides*3+1);
        if(j===2) index.push(p,base+sides*3,q);
      }
    }
    vertex(offset+lean*end/rise-.24*radius,end,-run*Math.min(1,end/rise));
    vertex(0,start,-run*Math.max(0,start/rise)-.14,true);
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  return geometry.setIndex(index);
}
