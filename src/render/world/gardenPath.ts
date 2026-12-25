import * as T from 'three';
import { GARDEN_PLAN as plan, type P2 } from '../../world/journey/palace/gardenPlan';

const {seal:{at:[cx,cz],r},sealWays:{border,fan,ways}}=plan;
const radius=r+border;
// Both the entrance and the pagoda path are main-width. The autumn
// spur shares the latter's axis where the paving meets the seal.
const approaches=ways.map(([x,z])=>({x,z,half:(z<0 && x<=0 ? plan.pathWide : plan.sidePathWide)/2}));

export function sealPaving(x:number,z:number) {
  x-=cx;z-=cz;
  const d=Math.hypot(x,z)-radius;
  if(d>fan.long+.45) return -1;
  let inside=-d;
  const flare=T.MathUtils.lerp(fan.wide,1,T.MathUtils.smoothstep(d,0,fan.long));
  for(const way of approaches) if(x*way.x+z*way.z>0)
    inside=Math.max(inside,flare*way.half-Math.abs(x*way.z-z*way.x));
  return inside;
}

// The ring and the flared last three rows are incised directly in the
// terrain wash. Curved beds share a radius; no extra geometry underfoot.
export const sealJoints=`
  void fitSeal(inout vec3 stone,vec2 p,float tooth) {
    vec2 a=p-vec2(${cx.toFixed(2)},${cz.toFixed(2)});
    float d=length(a)-${radius.toFixed(3)};
    if(d<-${(border+.12).toFixed(3)} || d>${fan.long.toFixed(3)}) return;
    float theta=atan(a.y,a.x), slab=theta*(48./6.2831853);
    float cut=min(abs(d),abs(d+${border.toFixed(3)}));
    float hue=fract(7.13*floor(slab));
    if(d<=0.) {
      cut=min(cut,.96*(.5-abs(fract(slab)-.5)));
    } else {
      // A radial cut follows each spoke, not the world X/Z tile grid.
      float across=0., width=1., best=-100.;
      ${approaches.map(({x,z,half})=>`{
        vec2 way=vec2(${x.toFixed(7)},${z.toFixed(7)});
        float along=dot(way,a);
        if(along>best) {best=along; across=dot(a,vec2(way.y,-way.x)); width=${half.toFixed(3)};}
      }`).join('\n')}
      float row=d*${(3/fan.long).toFixed(5)};
      float flare=mix(${fan.wide.toFixed(3)},1.,smoothstep(0.,3.,row));
      float u=(across/(width*flare)+1.)*(width>1.2?2.:1.5)+.5*mod(floor(row),2.);
      hue=fract(.31*floor(u)+.46*floor(row));
      cut=min(.8*(.5-abs(fract(row)-.5)),.5-abs(fract(u)-.5));
    }
    float join=cut-.015*max(0.,tooth-.42);
    float aa=clamp(fwidth(d),.01,.085);
    float tone=(.87+.18*hue)*(.43+.57*smoothstep(.0,.024+aa,join));
    tone+=.14*smoothstep(.018,.056,join)*(1.-smoothstep(.056,.105,join));
    stone=vec3(.57,.57,.515)*tone*(d<=0.?vec3(.76,.83,.83):vec3(1.));
  }
`;

/** A small local plate, not a second surface. R is distance inside the union
 * of the paths. G carries the two pools of light at each bridge end and the
 * lanterns along the approach. B is individual inset stones, without grout.
 * Leave the lake bed clear under the arch. */
export function gardenPath(paths:readonly {points:readonly P2[]; width:number; stepping?:boolean}[]) {
  const {x0,z0,x1,z1}=plan.bounds, span=x1-x0, depth=z1-z0;
  const w=Math.ceil(span*6),h=Math.ceil(depth*6), sx=w/span,sz=h/depth;
  const data=new Uint8Array(w*h*4), bridge=plan.bridge;
  function mark([x,z]:P2,[u,v]:P2,r:number,channel:0|1|2) {
    const dx=u-x,dz=v-z,length=dx*dx+dz*dz || 1;
    const l=Math.max(0,Math.floor((Math.min(x,u)-r-x0)*sx)),right=Math.min(w,Math.ceil((Math.max(x,u)+r-x0)*sx));
    const low=Math.max(0,Math.floor((Math.min(z,v)-r-z0)*sz)),high=Math.min(h,Math.ceil((Math.max(z,v)+r-z0)*sz));
    for(let j=low;j<high;j++) for(let i=l;i<right;i++) {
      const px=x0+(i+.5)/sx,pz=z0+(j+.5)/sz;
      if(channel!==1 && px>=bridge.x0 && px<=bridge.x1 && pz>=bridge.z0 && pz<=bridge.z1) continue;
      const t=T.MathUtils.clamp(((px-x)*dx+(pz-z)*dz)/length,0,1);
      const d=Math.hypot(px-x-t*dx,pz-z-t*dz),k=4*(j*w+i)+channel;
      const strength=channel===1 ? Math.max(0,1-d/r)**2 : T.MathUtils.clamp(.5+(r-d)*(channel===2?5:1),0,1);
      data[k]=Math.max(data[k],Math.round(strength*255));
    }
  }
  for(const {points,width,stepping} of paths) {
    // Carry the stride through curve samples, including very short bends.
    let next=.33,n=0;
    for(let i=1;i<points.length;i++) {
      const a=points[i-1],b=points[i];
      if(!stepping) {mark(a,b,width/2,0); continue;}
      const length=Math.hypot(b[0]-a[0],b[1]-a[1]);
      if(!length) continue;
      const dx=(b[0]-a[0])/length,dz=(b[1]-a[1])/length;
      for(;next<length;next+=.91,n++) {
        const x=a[0]+dx*next,z=a[1]+dz*next,{from,to}=plan.stream.crossing;
        if(x>from[0]-.48 && x<to[0]+.48 && Math.abs(z-from[1])<plan.stream.wide/2) continue;
        const at=(offset:number):P2=>[x-offset*dz,z+offset*dx];
        const lean=n%2 ? .116 : -.116;
        mark(at(lean-.14),at(lean+.14),.305+.036*Math.sin(5.2*n),2);
      }
      next-=length;
    }
  }
  const reach=radius+fan.long+.5;
  for(let j=Math.floor((cz-reach-z0)*sz);j<(cz+reach-z0)*sz;j++)
    for(let i=Math.floor((cx-reach-x0)*sx);i<(cx+reach-x0)*sx;i++) {
      const x=x0+(i+.5)/sx,z=z0+(j+.5)/sz, k=4*(j*w+i);
      const ink=T.MathUtils.clamp(.5+sealPaving(x,z),0,1);
      // Replace the old round caps at the joint, then feather into the
      // actual path curves just beyond the straight approach.
      const blend=T.MathUtils.smoothstep(Math.hypot(x-cx,z-cz)-radius,fan.long-.45,fan.long);
      data[k]=Math.round(T.MathUtils.lerp(255*ink,data[k],blend));
    }
  for(const p of plan.lanterns) mark(p,p,2.35,1);
  // The gatehouse is roofed: carry the stone threshold across its yard
  // on the existing terrain, without a second floor under the fighters.
  const gate=plan.berserkerGate, yard=gate.yard;
  for(let j=Math.floor((yard.z0-z0)*sz);j<Math.ceil((yard.z1-z0)*sz);j++) {
    const door=Math.abs(z0+(j+.5)/sz-gate.z)<gate.half;
    const left=Math.floor(((door?gate.x:yard.x0)-x0)*sx);
    for(let i=left;i<Math.ceil((yard.x1-x0)*sx);i++) data[4*(j*w+i)]=255;
  }
  for(const side of [-1,1]) {
    const p:P2=[yard.x1-.25,gate.z+side*3.2];
    mark(p,p,2.7,1);
  }
  const map=new T.DataTexture(data,w,h,T.RGBAFormat);
  map.magFilter=map.minFilter=T.LinearFilter;
  map.needsUpdate=true;
  return {gardenPaving:{value:map}, gardenRect:{value:new T.Vector4(x0,z0,span,depth)}};
}
