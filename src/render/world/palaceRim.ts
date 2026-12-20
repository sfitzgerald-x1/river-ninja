import * as T from 'three';
import { Rng, type Box3 } from '../../core/math';
import type { Heightfield } from '../../core/terrain';
import type { Scarp } from './escarpment';
import type { WalkingPaths } from './paths';
import { Strokes } from './trees';

/** Late cuts at the Empress court clear their original planting. Use the
 * finished grade on both sides of each fault, not pre-cut decor heights.
 * Coordinates are metres from the back edge of the court, not the road. */
export function palaceRim(court:Box3,field:Heightfield,paths:WalkingPaths) {
  const east=court.max.x, west=court.min.x, back=court.max.z;
  const faces:Scarp[]=[];
  function fault(x:number,z:number,nx:number,nz:number) {
    const y=field.height(x,z),run=field.data.cellSize;
    const rise=field.height(x-run*nx,z-run*nz)-y;
    if(rise>7 && !paths.overlaps(x,z,3)) faces.push({x,y,z,nx,nz,rise,seed:x*371+z*17});
  }
  // Keep the broken slabs on the outward faces. In particular, don't put
  // any on the walk from the seal, or in the gap behind the gallery.
  fault(east+5,back-1,-1,0);
  for(const dx of [-5,-9,-13,-17,-23]) fault(west+dx,back-1,0,-1);

  const clumps:{x:number;y:number;z:number;leaves:T.BufferGeometry}[]=[];
  // Windswept fans of scrub with occasional patches of autumn colour.
  // Root each frond below even the 49 mm ground triangulation tolerance.
  function scrub(x:number,z:number,size:number,autumn=false) {
    if(paths.overlaps(x,z,size*1.6)) return;
    const y=field.height(x,z), root=new T.Vector3(x,y-.09,z);
    const r=new Rng(Math.round(x*617+z*351)), brush=new Strokes(false,r);
    const hues=autumn?['#bd4819','#a63b13','#e88127','#834328']:['#575d30','#758040','#383f31','#939045'];
    const lean=r.range(-.32,.06);
    for(let i=0;i<21;i++) {
      const a=i*2.4+r.range(-.46,.46), span=r.range(.28,.96);
      const tip=new T.Vector3(Math.cos(a)*span+lean, r.range(.87,1.32)-.68*span,Math.sin(a)*span-.16);
      brush.ivy(root,tip.multiplyScalar(size).add(root),a,size*r.range(.079,.24),r.pick(hues));
    }
    // Turn the outside fronds down over the crest rather than leaving
    // a straight outline under each tuft. Always grow from the same heel.
    if(size>1) for(let i=0;i<10;i++) {
      const a=r.range(-2.47,-.76),d=size*r.range(.63,1.12);
      const tip=new T.Vector3(d*Math.cos(a),-size*r.range(.16,1.38),d*Math.sin(a));
      brush.ivy(root,tip.add(root),a,r.range(.08,.18)*size,r.pick(hues));
    }
    clumps.push({x,y,z,leaves:brush.finish()});
  }
  // Tail the scree down onto the lowered floor, outside the paving.
  for(const [u,v,s] of [[3.6,-3,.68],[4.5,-2.6,.47],[4.1,.86,.84],[3.57,1.32,.47],
    [2,1.57,.48],[1.15,2,.77],[.18,2.41,.46],[-6.3,2.72,.49],[-7.1,2.68,.6]])
    scrub(east+u,back+v,s);
  for(const [u,v,s] of [[7.2,-1.8,1.13],[7.4,1,.78],[5.44,3.32,.88]])
    scrub(east+u,back+v,s,v>0);
  for(const [u,v,s] of [[-22,1.2,1.45],[-15,1.45,.88],[-11,1.1,.86],[-9,1.1,1.62],[-7.7,1.4,.95],[-3,1.1,1.14],
    [-1.1,5,1.48],[-2,5,.72],[4,11.3,1.67],[6,11.2,1.09],[17,11.2,1.53],[24,7.5,1.18],[26,7.1,1.45]])
    scrub(west+u,back+v,s,s>1.4);
  return {faces,clumps};
}
