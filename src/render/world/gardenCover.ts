import * as T from 'three';
import type { Solid } from '../../core/contract';
import { Rng } from '../../core/math';
import { GARDEN_PLAN as plan } from '../../world/journey/palace/gardenPlan';

// Viewed from the terrace: direction of the high end, shoulder height,
// crown breadth, dip and depth of the split between the two high points.
// The first three alternate a leaning slab, forked crest and long table.
const profiles = [
  [ .36, .68, .42, .59, 0], [ .55, .74, .69, .09, .54], [2.84, .82, .72, .12, 0],
  [-.83, .76, .59, .36, .18], [3.43, .69, .44, .54, 0], [ .11, .74, .69, .12, .47],
  [1.25, .83, .71, .21, 0], [2.61, .69, .48, .52, 0], [3.24, .78, .56, .38, .21], [4.33, .84, .79, .07, 0],
];

/** One fractured shell per crossed pair. Use the actual eight outer corners
 * right up to head height. The smaller stones around the foot are buried
 * below a shin; they cannot suggest extra cover. */
export function gardenCover(a: Solid, b: Solid) {
  const A=a.box,B=b.box;
  const [w,d]=A.max.x-A.min.x>B.max.x-B.min.x?[A,B]:[B,A];
  const x=(w.min.x+w.max.x)/2,z=(d.min.z+d.max.z)/2,y=Math.min(w.min.y,d.min.y)+.6;
  const h=Math.max(w.max.y,d.max.y)-y;
  const slot=plan.rocks.findIndex(([u,v])=>Math.hypot(u-x,v-z)<.01);
  const [angle,shoulder,width,dip,split]=profiles[(slot<0?2:slot)%profiles.length];
  const rng=new Rng(39271+slot*109),dx=Math.cos(angle),dz=Math.sin(angle);
  const corners=[[w.min.x,w.min.z],[d.min.x,d.min.z],[d.max.x,d.min.z],[w.max.x,w.min.z],
    [w.max.x,w.max.z],[d.max.x,d.max.z],[d.min.x,d.max.z],[w.min.x,w.max.z]];
  const xyz:number[]=[],patina:number[]=[],index:number[]=[];
  function vertex(u:number,v:number,rise:number,light:number,moss=0) {
    xyz.push(u,rise,v);
    patina.push(light,moss,.8);
    return xyz.length/3-1;
  }
  // A shared sunken vein and a narrow light lip run down the faces at
  // the same angle. Split the facets in the shader, not into more draws.
  function stitch(base:number,rows:number,n:number,top:number) {
    for(let i=0;i<n;i++) {
      const j=base+i*rows,k=base+(i+1)%n*rows;
      for(let t=0;t<rows-1;t++) index.push(j+t,j+t+1,k+t,k+t,j+t+1,k+t+1);
      index.push(j+rows-1,top,k+rows-1);
    }
  }
  const n=16;
  for(let i=0;i<n;i++) {
    const j=i>>1,p=corners[j],q=corners[(j+1)%8],t=i%2?rng.range(.38,.62):0;
    const u=p[0]+(q[0]-p[0])*t-x,v=p[1]+(q[1]-p[1])*t-z,r=Math.hypot(u,v);
    const rise=(dx*u+dz*v)/r,shade=Math.max(0,(v-u*.5)/r);
    const bed=h*(.39+.21*rise+rng.range(-.065,.065)),skirt=rng.range(.19,.36)/r;
    const lean=rise*dip, cut=split*Math.max(0,1-1.65*Math.abs(rise));
    // Even the low side of a leaning slab must stay full at eye height.
    const crown=Math.max(h-.52,h-dip*(1-rise)*.5-cut-rng.range(.005,.042));
    const shoulderY=Math.min(crown-.09,Math.max(h-.61,h*shoulder+lean*.47+rng.range(-.14,.12)));
    const fault=Math.max(0,Math.cos(i*Math.PI/8-angle*2));
    const section=(scale:number,height:number,tone:number,growth:number)=>vertex(u*scale,v*scale,height,tone,shade*growth);
    section(1+skirt,-.28,.23,.88);
    section(1+skirt*.79,.16,.56,1);
    section(1,bed,.49,.21);
    section(1-.072*fault/r,bed+.048,.47-.34*fault,.37);
    section(1,bed+.096,.52+.34*fault,.16);
    section(rng.range(.91,.99),shoulderY,.51,.68);
    section(width+lean*.37+rng.range(-.09,.04),crown,.74,.86);
  }
  stitch(0,7,n,vertex(dx*dip*.37,dz*dip*.37,h-split*.82,.7,.25));

  // A recumbent stone, a flat one and, on every other outcrop, a small
  // chip. Keep them on the sheltered side rather than forming a necklace.
  const rx=(w.max.x-w.min.x)/2,rz=(d.max.z-d.min.z)/2;
  for(let j=0;slot>=0 && j<2+(slot&1);j++) {
    const theta=-1.5+1.12*dx+j*(dx>0?-.88:.88), co=Math.cos(theta),si=Math.sin(theta);
    const cx=(rx+.43)*co,cz=(rz+.43)*si;
    const long=[.87,.63,.37][j],short=[.46,.39,.28][j],high=[.335,.24,.15][j];
    const start=xyz.length/3;
    for(let k=0;k<8;k++) {
      const arc=k*Math.PI/4, u=long*Math.cos(arc),v=short*Math.sin(arc);
      const du=v*co+u*si,dv=v*si-u*co;
      vertex(cx+du,cz+dv,-.19,.24,1);
      vertex(cx+.94*du,cz+.94*dv,high*rng.range(.32,.65),.51,.72);
      vertex(cx+.65*du,cz+.65*dv,high*rng.range(.8,.99),.82,.5);
    }
    stitch(start,3,8,vertex(cx,cz,high,.71,.31));
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setAttribute('patina',new T.Float32BufferAttribute(patina,3));
  return {g:g.setIndex(index),x,y,z};
}
