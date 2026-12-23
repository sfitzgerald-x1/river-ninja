import * as T from 'three';
import type { Heightfield } from '../../core/terrain';
import { createInkMaterial } from '../ink/material';
import type { Sapling } from './nature';
import { barkWash } from './barkWash';

// One old maple. The streamed crown already has three high grafts, but on
// this tall collision column nothing used to break the silhouette below them.
// Shape in metres from the soil; never move the column or the crown sockets.
type Knot = [x:number, y:number, z:number, radius:number];
export function denMaple({stem,matrix}:Sapling, ground:Heightfield) {
  const {x,y,z}=new T.Vector3().setFromMatrixPosition(matrix);
  const {min,max}=stem.box, radius=Math.min(max.x-min.x,max.z-min.z)/2;
  const points:number[]=[], colors:number[]=[], indices:number[]=[];
  const bark=new T.Color('#684b39');
  function vertex(dx:number,h:number,dz:number,value:number) {
    points.push(x+dx,y+h,z+dz);
    colors.push(bark.r*value,bark.g*value,bark.b*value);
  }
  function join(n:number) {
    const k=points.length/3-n;
    for(let j=0;j<n;j++) {
      const a=k+j,b=k+(j+1)%n;
      indices.push(a-n,a,b-n,b-n,a,b);
    }
  }
  // Transport the cross section around each turn. The long ridges run with
  // the wood rather than wrapping horizontal rings round the trunk.
  function limb(n:number, knots:Knot[], bole=false) {
    const path=knots.map(([u,h,v])=>new T.Vector3(u,h,v));
    const axis=new T.Vector3(1,0,0), side=new T.Vector3(), tangent=new T.Vector3(), dir=new T.Vector3();
    knots.forEach(([u,h,v,r],i)=>{
      tangent.subVectors(path[Math.min(i+1,path.length-1)],path[Math.max(i-1,0)]).normalize();
      if(bole && h<3) tangent.set(0,1,0);
      side.crossVectors(axis,tangent).normalize(); axis.crossVectors(tangent,side);
      for(let j=0;j<n;j++) {
        const a=2*Math.PI*j/n+.13*Math.sin(h*.86);
        dir.copy(axis).multiplyScalar(Math.cos(a)).addScaledVector(side,Math.sin(a));
        const flute=.62*Math.cos(7*a-.5*h)+.38*Math.sin(13*a+.21*h);
        const w=r*(1+.078*flute);
        let dx=u+dir.x*w,dz=v+dir.z*w;
        // A shoulder or boot should meet the same round side as the motor.
        if(bole && h<3) {
          const k=Math.min(1,radius/Math.hypot(dx,dz)); dx*=k; dz*=k;
        }
        const light=.91+.28*dir.x-.19*dir.z;
        if(bole) {
          // Follow the transported fibre, not the changing compass bearing
          // of the leaning trunk. Keep the lighter branch and root strokes.
          points.push(x+dx,y+(h+dir.y*w),z+dz);
          barkWash(colors,bark,2*Math.PI*j/n,h,light*(.9+.18*flute));
        } else {
          const grain=.78+.36*flute+.19*Math.sin(j*7.3+.4*h);
          vertex(dx,h+dir.y*w,dz,grain*light);
        }
      }
      if(i) join(n);
    });
  }
  limb(48,[[0,-.62,0,1.6],[0,.05,0,1.52],[0,.58,0,1.32],[0,1.6,0,1.26],
    [-.06,2.6,.03,1.28],[-.24,3.42,.13,1.19],[-.19,4.23,.29,1.18],
    [.13,5.02,.35,1.03],[.44,6.6,.08,.88],[.12,8.2,-.14,.72],
    [-.33,9.8,.09,.6],[0,stem.top-y,0,.4],[.28,13.2,-.07,.02]],true);
  // The low, river-side fork is visible through the tunnel of green leaves.
  // The opposite fork clears the roof and leaves a window for the rising light.
  limb(16,[[-.22,3.15,.18,.83],[-1.33,4.15,.74,.72],[-2.23,4.54,1.72,.59],
    [-3.48,5.96,2.54,.46],[-3.73,7.39,3.2,.34],[-5.07,9.08,3.74,.23],[-5.58,12.4,4.13,.02]]);
  limb(10,[[-2.99,5.58,2.29,.35],[-4.88,6.28,2.11,.28],[-6.25,7.67,2.61,.19],[-6.97,10.4,1.54,.14],[-6.42,12.68,2.03,.02]]);
  limb(14,[[.08,4.56,.02,.74],[1.11,5.49,-.78,.63],[1.72,6.87,-1.43,.5],
    [3.52,7.86,-1.88,.36],[4.49,9.4,-3.02,.25],[6.21,11.63,-3.31,.16],[5.8,13.46,-4.21,.02]]);
  limb(10,[[1.58,6.65,-1.35,.34],[1.46,8.02,-2.04,.28],[2.12,9.15,-3.8,.17],[1.76,12.6,-4.92,.02]]);
  limb(12,[[.31,5.69,.1,.58],[1.19,6.61,1.59,.48],[1.77,8.53,2.1,.34],[3.63,10.22,3.33,.25],[3.9,13.6,4.8,.02]]);
  limb(12,[[-.06,6.79,.13,.55],[-1.21,7.84,-1.19,.44],[-2.52,8.35,-1.83,.32],[-3.21,10.55,-3.89,.21],[-4.99,12.81,-4.21,.02]]);

  // Buttresses start inside the bark. Outside the solid they taper into
  // strokes on the actual terrain. Leave the eastern passage to the well bare.
  for(const [i,angle] of [.99,1.7,2.51,3.12,3.79,4.5,5.19].entries()) {
    const reach=1.05+.65*Math.cos(4*i), height=1.6+.58*Math.sin(2*i);
    for(const [j,[d,width,lift]] of [[.99,.22,height],[1.36,.3,1.04],[1.43,.41,.47],
      [1.6,.5,.095],[1.84,.41,.083],[1.94+reach*.39,.31,.053],[2.05+reach*.72,.18,.034],[2.19+reach,.018,.002]].entries()) {
      const a=angle+.13*Math.sin(.9*j+i), c=Math.cos(a),s=Math.sin(a);
      // A buried underside, two dark edges, and a raised broken highlight.
      for(const [side,top,tint] of [[-1,-.1,.21],[-.46,.56,.65],[.06,1,1.45],[.55,.48,.69],[1,-.1,.15],[0,-.22,.13]]) {
        const dx=d*c+width*side*s,dz=d*s-width*side*c;
        const h=ground.height(x+dx,z+dz)-y;
        vertex(dx,h+lift*top,dz,tint*(1-.087*j));
      }
      if(j) join(6);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(points,3));
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  g.setIndex(indices).computeVertexNormals();
  const tree=new T.Mesh(g,createInkMaterial({color:'#ffffff',vertexColors:true,nature:'bark',scale:.85}));
  tree.name='Den maple';
  tree.castShadow=tree.receiveShadow=true;
  return tree;
}
