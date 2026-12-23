import * as T from 'three';
import type { Level } from '../../core/contract';
import { Rng, type Vec3 } from '../../core/math';
import { riverSample } from '../../core/physics';
import type { Heightfield } from '../../core/terrain';
import type { WalkingPaths } from './paths';
import { forestCliff, forestStep } from './forestCliff';

export interface Scarp extends Vec3 {
  // Origin is the foot. Local +Z points out into the valley.
  nx:number; nz:number; rise:number; seed:number;
}

/** Authored arena exits and the hunters’ valley. Wash both sides of a turn, but place at
 * most one cluster per lip, on the steeper of its tagged faces. */
export function escarpments(level:Level, paths:WalkingPaths) {
  const {cols,originX,originZ,cellSize:c,heights:h,arenaEdges}=level.terrain;
  const faces:Scarp[]=[],falls=level.falls??[];
  const step=forestStep(level), gorge=step?.gorge??[];
  const forest=step?forestCliff(level,step):[];
  if((!arenaEdges?.length || !falls.length) && !forest.length && !gorge.length) return {faces};
  const mask=new Uint8Array(h.length);
  const openings=level.solids.filter(s=>s.climbable || s.tag?.startsWith('gate') ||
    s.tag==='stairs' || s.tag==='seal' || s.tag==='runnable').map(s=>s.box);
  for(const zone of level.zones) if(zone.kind==='climb') openings.push(zone.box);
  for(const fort of level.forts) {
    if(fort.gate) openings.push(fort.gate);
    if(fort.seal) openings.push(...fort.seal);
  }
  const threshold=Math.max(3,c*Math.tan(70*Math.PI/180));
  const steps=new Map<number,number>();
  const edges=arenaEdges??[];
  for(let k=0;k<edges.length;k+=2) {
    const i=edges[k],low=edges[k+1];
    if(h[i]-h[low]<threshold) continue;
    const x=originX+(low%cols)*c,z=originZ+Math.floor(low/cols)*c;
    // Stay on the waterfall tiers, not their continuation up the mountains.
    if(!falls.some(f=>Math.abs(h[low]-f.foot.y)<5 && Math.abs(h[i]-f.lip.y)<8 &&
      Math.hypot(x-f.foot.x,z-f.foot.z)<145)) continue;
    // The wash spans the whole face, including the gaps between stones.
    mask[i]=mask[low]=255;
    if(h[low]<h[steps.get(i)??i]) steps.set(i,low);
  }
  // The cutting rises well above the waterfall and bends away from its
  // level. Keep both faces on the same wash, including gaps in the talus.
  for(let k=0;k<forest.length;k+=2) {
    const i=forest[k],low=forest[k+1];
    mask[i]=mask[low]=255;
    if(h[low]<h[steps.get(i)??i]) steps.set(i,low);
  }
  // Draw the gorge on the cut itself, including the transverse faces at
  // each offset in the rim. Never stamp projecting rock on the run-ups.
  const ridge=level.solids.filter(s=>s.tag==='rock-face-cap'||s.tag==='gorge-cap').map(s=>s.box);
  // Sloped shoulders extend 5 m from each crest. Don't paint over the
  // flatter snow in the yard, the landing or the two run-ups.
  for(const boxes of [gorge,ridge]) for(const {min,max} of boxes) {
    const crest=boxes===ridge;
    const pad=crest?Math.ceil(5/c):1;
    const x0=Math.max(0,Math.floor((min.x-originX)/c)-pad);
    const x1=Math.min(cols-2,Math.ceil((max.x-originX)/c)+pad);
    const z0=Math.max(0,Math.floor((min.z-originZ)/c)-pad);
    const z1=Math.min(h.length/cols-2,Math.ceil((max.z-originZ)/c)+pad);
    for(let j=z0;j<=z1;j++) for(let k=x0;k<=x1;k++) {
      const i=j*cols+k;
      for(const other of [i+1,i+cols]) if(Math.abs(h[i]-h[other])>=(crest?c:threshold))
        mask[i]=mask[other]=255;
    }
  }
  for(const [i,low] of steps) {
    const rise=h[i]-h[low];
    const nx=low%cols-i%cols,nz=Math.floor(low/cols)-Math.floor(i/cols);
    const x=originX+(low%cols)*c,z=originZ+Math.floor(low/cols)*c;
    const seed=Math.imul(i,17239)^level.backdrop.seed;
    // Let the wash carry stretches between outcrops. The tallest bands
    // catch more splinters; don't erect a second continuous parapet.
    if(!new Rng(seed).chance(Math.min(.77,.21+.031*rise))) continue;
    const u=x-nx*c*.5,v=z-nz*c*.5,pad=c*.5+3;
    // Allow for the whole projecting fan. Keep the narrow east ridge
    // and the two bridge run-ups bare even where a cheek meets the rim.
    if(gorge.some(({min,max})=>u>=min.x-7 && u<=max.x+10 && v>=min.z-7 && v<=max.z+7)) continue;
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
      if(side<h) {
        u=Math.sign(u)*(d+(to-d)*(prev-h)/(prev-side));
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
  // The apex is sunk in the lip itself. A broad fan just above the lip
  // would look like a landing with no supporting physics beneath it.
  const height=crest ? rise-r.range(.16,.49) : rise*r.range(.45,.86);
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
      const drop=Math.min(2.8,(end-start)*.25)*(.79+.18*a+.12*b);
      const knee=start+(end-start)*(.48+.18*a);
      for(let j=0;j<3;j++) {
        const h=j===0 ? start : j===1 ? knee : end-drop;
        const span=fault*(j===0?1:j===1?r.range(.71,1.07):r.range(.59,1.02));
        const along=offset+radius*a*span+lean*h/rise;
        const inset=j===0&&start>0 ? -depth : j===2 ? -.06 : .08;
        const out=depth*b*span*(j===2?.62:1)+inset-run*Math.max(0,h/rise);
        vertex(along,h,out,j===0);
        const p=base+i*3+j,q=base+(i+1)%sides*3+j;
        if(j) index.push(p-1,p,q-1,q-1,p,q);
        else index.push(p,q,base+sides*3+1);
        if(j===2) index.push(p,base+sides*3,q);
      }
    }
    // Rake the shoulders into one buried point, not a flat exposed cap.
    vertex(k===0 ? 0 : offset,end,k===0 && crest ? -run : -run*end/rise-.18,true);
    vertex(0,start,-run*Math.max(0,start/rise)-.14,true);
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  return geometry.setIndex(index);
}
