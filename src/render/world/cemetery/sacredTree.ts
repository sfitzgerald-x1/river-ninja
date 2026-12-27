import { Vector3 as V } from 'three';
import type { Box3 } from '../../../core/math';
import { TRUNK_COLUMN_HEIGHT } from '../../../world/trunks';
import { Brush,tau } from './brush';

const bark=['#2b2628','#31282b','#372f30','#231f24'];
// A wind-twisted spine and fork directions in the sacred tree's local
// frame. The two younger trees echo it at different angles and scales.
const limbs=[
  [[0,1.8,0,.68],[-.27,2.89,-.04,.59],[-1.04,4.36,.22,.49],[-.88,5.37,.51,.45],[.56,6.94,.61,.35],[.82,7.8,.38,.29],[.51,9.23,.1,.21],[-.39,10.18,-.17,.125],[.09,11.45,.19,.062]],
  [[-.98,4.42,.31,.27],[-2.55,5.15,.25,.19],[-3.37,5.35,-.32,.125],[-4.55,5.8,-.9,.084],[-5.64,6.34,-2.05,.048]],
  [[-2.44,5.14,.22,.18],[-3.22,6.8,.49,.16],[-3.05,7.57,.73,.1],[-3.86,8.42,.78,.067]],
  [[-.9,5.31,.54,.24],[-1.16,6.75,1.68,.198],[-2.47,7.91,2.69,.149],[-3.35,8.16,2.65,.078]],
  [[.39,6.87,.6,.264],[2.18,7.4,.24,.204],[3.19,7.27,-.83,.163],[4.72,7.57,-1.73,.098],[5,8.04,-2.24,.05]],
  [[.5,9.16,.084,.2],[1.59,9.92,-.46,.128],[2.49,10.1,-.23,.081],[3.07,11.41,-.98,.047]],
  [[.49,6.91,.55,.217],[.2,7.81,2.45,.17],[1.07,8.18,3.71,.104],[1.69,9.4,4.4,.042]],
  [[-.6,3.77,.04,.218],[.82,4.75,-.95,.15],[1.74,5.1,-1.68,.116],[2.91,5.57,-1.61,.081],[3.76,6.12,-2.69,.052]],
  [[.39,9.24,.09,.133],[-1.2,9.55,-.49,.096],[-2.34,10.04,-.86,.068],[-2.85,10.96,-1.58,.036]],
];

export function sacredTree(p:Brush,b:Box3,x:number,z:number) {
  const r=p.random,radius=(b.max.x-b.min.x)/2,major=radius>.6;
  const k=major?1:radius>.3?.58:.39,turn=major?0:radius>.3?1.44:-.72;
  const y=b.max.y-TRUNK_COLUMN_HEIGHT;
  // Exactly one straight solid column. Raise even the smallest tree's
  // first fork above a standing player's head; no walkable-looking limbs.
  // Carry the same facets up the two bends to the first fork, rather
  // than capping the column and intersecting it with two slanted tubes.
  // Four rings of eight keep the old 32 samples and 60 triangles.
  const bends=limbs[0].slice(1,3).map(([u,h,v,w])=>[
    b.max.y+(h-1.8)*k,w*k,k*(u*Math.cos(turn)-v*Math.sin(turn)),k*(v*Math.cos(turn)+u*Math.sin(turn)),
  ]);
  p.turned(x,z,[[b.min.y-.37,radius],[b.max.y,radius],...bends],'#32272a',8);
  for(let j=0;j<9;j++) {
    const a=tau*j/9,dx=Math.sin(a),dz=Math.cos(a);
    let prev=new V(x,y+radius*1.2,z);
    for(const [d,h,w,t] of [[1.23,.17,.34,.235],[1.67,.062,.235,.109],[2.24,-.13,.109,.019]]) {
      const X=x+dx*d*k,Z=z+dz*d*k,next=new V(X,p.field.height(X,Z)+h*k,Z);
      p.stem(prev,next,w*k,t*k,r.pick(bark));prev=next;
    }
  }
  if(major) {
    const loop=(a:number)=>new V(x+radius*Math.sin(a),y+1.52+.073*Math.cos(3*a),z+radius*Math.cos(a));
    for(let j=0;j<24;j++) {
      const a=j*tau/24,heel=loop(a);
      p.stem(heel,loop(a+tau/24),.082,.082,'#c3995d',6);
      if(j%4) continue;
      for(let i=0;i<4;i++) {
        const tip=heel.clone().add(new V((i%2?1:-1)*.115,-.13,0));
        p.stem(heel,tip,.084,.077,'#fff9e5',4);heel.copy(tip);
      }
    }
  }
  function spray(a:V,dir:V,length:number,w:number,depth:number) {
    const jitter=()=>r.range(-.42,.42),axis=dir.normalize();
    const m=a.clone().addScaledVector(axis,length*.52).addScaledVector(new V(jitter(),jitter(),jitter()),length*.26);
    const tip=m.clone().addScaledVector(axis,length*.48).addScaledVector(new V(jitter(),jitter(),jitter()),length*.43);
    // Stop at the court-side lane instead of clipping a twig against the wall.
    if(Math.max(m.x,tip.x)>26.28 || Math.min(m.y,tip.y)<y+2.5) return;
    p.stem(a,m,w,w*.6,r.pick(bark),3);p.stem(m,tip,w*.67,w*.2,r.pick(bark),3);
    if(!depth) return;
    spray(tip,axis.clone().add(new V(jitter(),.18+jitter(),jitter())),length*r.range(.57,.91),w*.58,depth-1);
    spray(m,axis.multiplyScalar(.43).add(new V(r.range(-1,1),r.range(-.32,.91),r.range(-1,1))),length*r.range(.55,.9),w*.57,depth-1);
  }
  for(const limb of limbs) {
    let prev:V|undefined;
    for(const [i,[u,h,v,w]] of limb.entries()) {
      const next=new V(x+k*(u*Math.cos(turn)-v*Math.sin(turn)),b.max.y+(h-1.8)*k,z+k*(v*Math.cos(turn)+u*Math.sin(turn)));
      if(prev) {
        const width=limb[i-1][3]*k, ink=r.pick(bark), sides=width>.35?10:6;
        if(limb===limbs[0] && i<=bends.length) {
          // Retire the old stroke's pigment draws without moving a twig.
          for(let j=0;j<sides;j++)r.next();
        } else p.stem(prev,next,width,w*k,ink,sides);
        if(i>=2) {
          const dir=next.clone().sub(prev).addScaledVector(new V(r.range(-1.1,1.1),r.range(.36,1.28),r.range(-1.5,1.5)),k);
          spray(next,dir,k*r.range(1.05,1.61),k*Math.min(.095,w),major?3:1);
        }
      }
      prev=next;
    }
  }
}
