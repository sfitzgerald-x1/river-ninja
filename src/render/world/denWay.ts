import * as T from 'three';
import type { Decor } from '../../core/contract';
import { Rng, type Vec3 } from '../../core/math';
import type { Heightfield } from '../../core/terrain';
import type { WalkingPaths } from './paths';
import { Strokes } from './trees';

/** The stones are laid in walking order. Follow the groups, not the lateral
 * jitter of each foot. Only use data retained in the prebuilt journey. */
export function denWay(decor: readonly Decor[]) {
  const stones=decor.filter(d=>d.kind==='rock' && d.tag==='den-way-stone').sort((a,b)=>a.id-b.id);
  if(stones.length<2) return;
  return stones.map(({pos:p},i)=>{
    if(!i || i===stones.length-1) return p;
    const a=stones[i-1].pos,b=stones[i+1].pos;
    return {x:(a.x+6*p.x+b.x)/8,y:p.y,z:(a.z+6*p.z+b.z)/8};
  });
}

/** Journey clears the tall brush between the stones. Put back small fans
 * of bent straw there, grading out to upright green blades on either side. */
export function pressedGrass(a:Vec3,b:Vec3,ground:Heightfield,paths:WalkingPaths) {
  const dx=b.x-a.x,dz=b.z-a.z,length=Math.hypot(dx,dz);
  const r=new Rng(Math.round(731*a.x+1153*a.z)),ink=new Strokes(false,r);
  const n=Math.round(length*1.6);
  for(let i=0;i<n;i++) {
    const t=r.next(), side=r.range(-1.6,1.6);
    const x=a.x+dx*t-dz*side/length,z=a.z+dz*t+dx*side/length;
    if(paths.overlaps(x,z,.2)) continue;
    const upright=T.MathUtils.smoothstep(Math.abs(side),.33,1.14);
    const root=new T.Vector3(x,ground.height(x,z)-.015,z);
    const tint=upright>r.next()?['#667736','#889244','#566735']:['#957337','#997f40','#82763b'];
    const blades=r.int(2,4);
    for(let j=0;j<blades;j++) {
      const angle=Math.atan2(dz,dx)+r.range(-1.55,1.55), reach=r.range(.035,.105);
      const h=(.045+.066*upright)*r.range(.76,1.16);
      const tip=new T.Vector3(x+Math.cos(angle)*reach,root.y+h,z+Math.sin(angle)*reach);
      // Detail batches are front-sided. Wind the bent face upward and
      // back toward the walker, not down into the bank.
      ink.blade(root,tip,angle+Math.PI,r.range(.009,.018),r.pick(tint));
    }
  }
  return ink.finish();
}
