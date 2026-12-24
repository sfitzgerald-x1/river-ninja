import type { Solid } from '../../core/contract';
import { type Point, type WatchBrush, oak, sumi, turn } from './watchBrush';
import { fieldstones, coping, type Wall } from './fieldstones';
import { fern, growth } from './summerGrowth';

// Bearings in radians from the river (+Z). Two lights on the foundation,
// one on the middle drum and an off-centre pair below the crown. The
// eastern backs are plain; neither lights nor vines cover the three grabs.
const lights=[[-1.92,-.53],[-1.06],[-1.96,-1.22]];
const vines=[[-2.64,-2.4,-1.01,-.25,.52,2.86],[-2.48,-1.45,-.49,-.29,.61,2.13],[-2.84,-2.54,-1.61,-.76,-.55,.39,1.01]];

function window(b:WatchBrush,p:Wall,u:number,y:number) {
  const panel=(w:number,h:number,d:number)=>[p(u-w,y-h,d),p(u+w,y-h,d),p(u+w,y+h,d),p(u-w,y+h,d)];
  b.prism(sumi,panel(.46,.69,-.05),panel(.46,.69,.082),1,'top');
  const line=(c:string,a:number,k:number,w:number,h:number,d:number)=>
    b.face(c,1,p(u+a,y+k,d),p(u+a+w,y+k,d),p(u+a+w,y+k+h,d),p(u+a,y+k+h,d));
  line('#ffad41',-.354,-.593,.708,1.186,.09);
  line('#ffe596',-.308,-.48,.616,.96,.098);
  for(const a of [-.14,.093]) line(oak,a,-.61,.041,1.22,.112);
  for(const h of [-.22,.21]) line(oak,-.39,h,.78,.039,.114);
  for(const k of [-.692,.603]) line('#72402c',-.509,k,1.018,.089,.141);
}

/** A solid mortar bed up to the actual collision top. The fieldstone
 * patch wraps the circumference and returns under the worn edge. */
export function summerStone(b:WatchBrush,s:Solid,tier:number,ground:number) {
  const {min,max}=s.box,r=(max.x-min.x)/2,x=min.x+r,z=min.z+r;
  const base=Math.max(min.y,ground),height=max.y-base,length=turn*r;
  const p:Wall=(u,h,d)=>[x+(r+d)*Math.sin(u/r),base+h,z+(r+d)*Math.cos(u/r)];
  b.disc(x,z,r-.027,min.y,max.y-.012,'#545850',80,'none');
  fieldstones(b,p,length,height-.375,tier);
  coping(b,p,length,height);
  // Walkable cap, from a single centre to the coping. Uneven radial
  // flags trail off into a quiet central fighting floor.
  const n=Math.round(length/.81);
  const top=(i:number,w:number):Point=>p(i*length/n,height,w-r);
  for(let i=0;i<n;i++) {
    const w=r-1.1;
    b.face('#999988',b.random.range(.85,1.05),top(i,w),top(i,r-.006),top(i+1,r-.006),top(i+1,w));
    b.face('#86867e',.96,top(i,w),top(i+1,w),[x,max.y,z]);
  }
  for(const a of lights[tier]) window(b,p,a*r,1.66+.155*Math.cos(7*a));
  for(const a of vines[tier]) {
    growth(b,p,a*r,height,b.random.range(1.9,3.21));
    fern(b,p,a*r+.43,tier===0?.04:.32);
    if(!tier) growth(b,p,a*r-.72,.71,.44);
  }
  if(tier===0) for(let i=0;i<17;i++) {
    const u=length*(i+.2)/17;
    fern(b,p,u,0);
  }
}
