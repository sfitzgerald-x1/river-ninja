import * as T from 'three';
import { GARDEN_PLAN as plan, type P2 } from '../../world/journey/palace/gardenPlan';

/** A small local plate, not a second surface. R is distance inside the union
 * of the paths. G carries the two pools of light at each bridge end and the
 * lanterns along the approach. Leave the lake bed clear under the arch. */
export function gardenPath(paths:readonly {points:readonly P2[]; width:number}[]) {
  const {x0,z0,x1,z1}=plan.bounds, span=x1-x0, depth=z1-z0;
  const w=Math.ceil(span*6),h=Math.ceil(depth*6), sx=w/span,sz=h/depth;
  const data=new Uint8Array(w*h*2), bridge=plan.bridge;
  function mark([x,z]:P2,[u,v]:P2,r:number,light:boolean) {
    const dx=u-x,dz=v-z,length=dx*dx+dz*dz || 1;
    const l=Math.max(0,Math.floor((Math.min(x,u)-r-x0)*sx)),right=Math.min(w,Math.ceil((Math.max(x,u)+r-x0)*sx));
    const low=Math.max(0,Math.floor((Math.min(z,v)-r-z0)*sz)),high=Math.min(h,Math.ceil((Math.max(z,v)+r-z0)*sz));
    for(let j=low;j<high;j++) for(let i=l;i<right;i++) {
      const px=x0+(i+.5)/sx,pz=z0+(j+.5)/sz;
      if(!light && px>=bridge.x0 && px<=bridge.x1 && pz>=bridge.z0 && pz<=bridge.z1) continue;
      const t=T.MathUtils.clamp(((px-x)*dx+(pz-z)*dz)/length,0,1);
      const d=Math.hypot(px-x-t*dx,pz-z-t*dz),k=2*(j*w+i)+Number(light);
      const strength=light?Math.max(0,1-d/r)**2:T.MathUtils.clamp(r-d,0,1);
      data[k]=Math.max(data[k],Math.round(strength*255));
    }
  }
  for(const {points,width} of paths) for(let i=1;i<points.length;i++) mark(points[i-1],points[i],width/2+.5,false);
  for(const p of plan.lanterns) mark(p,p,2.35,true);
  const map=new T.DataTexture(data,w,h,T.RGFormat);
  map.magFilter=map.minFilter=T.LinearFilter;
  map.needsUpdate=true;
  return {gardenPaving:{value:map}, gardenRect:{value:new T.Vector4(x0,z0,span,depth)}};
}
