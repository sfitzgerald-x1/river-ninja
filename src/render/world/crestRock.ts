import * as T from 'three';
import { Rng } from '../../core/math';

/** A long slide-off cap is a serrated ridge, never a flat shelf. Connect
 * transverse slices so even the stepped joints have no cracks. Coordinates
 * stay inside the box, and the taller corner in each pair meets its top. */
export function crestRock(w:number,h:number,d:number,seed:number) {
  const alongX=w>d, length=Math.max(w,d), half=Math.min(w,d)/2;
  const n=Math.max(2,Math.ceil(length/.85)), rng=new Rng(seed);
  const pts:number[]=[], indices:number[]=[];
  for(let i=0;i<=n;i++) {
    const u=i===0||i===n?i:i+rng.range(-.21,.21);
    const a=length*(u/n-.5), peak=rng.range(-.31,.31)*half;
    // Shear the last exposed shoulder down toward the next stone. The
    // opposite tooth still touches the true top; the buried foot stays put.
    const dip=i%2?rng.range(.05,.34):0;
    const y=h-(i===n ? Math.min(h*.2,.56+.25*Math.sin(seed*3.7)) : dip);
    const ring=[[-half,0],[-half,y-rng.range(.9,1.4)],[-half*rng.range(.73,.96),y-rng.range(.39,.74)],
      [peak,y],[half*rng.range(.7,.95),y-rng.range(.43,.85)],[half,y-rng.range(1,1.58)],[half,0]];
    const b=pts.length/3;
    for(const [s,t] of ring) pts.push(alongX?a:-s,t,alongX?s:a);
    if(i) for(let j=0;j<6;j++) {
      const now=b+j, prev=now-7;
      indices.push(prev,prev+1,now,now,prev+1,now+1);
    }
    if(i===0 || i===n) for(let j=1;j<=5;j++) {
      if(i===n) indices.push(b,b+j,b+j+1);
      else indices.push(b,b+j+1,b+j);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pts,3));g.setIndex(indices);
  return g;
}
