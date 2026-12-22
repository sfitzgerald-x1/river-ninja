import * as T from 'three';
import type { Decor, Solid } from '../../core/contract';
import { Rng } from '../../core/math';
import type { Forms } from './forms';

type Point = [number, number, number];
const slate=['#686765','#807e74','#807c72','#5e6360','#827e6d'];
const moss=['#657040','#828149','#58603c','#887746'];
const shade=['#403d42','#464047','#3a3b40','#524e49'];

/** A single front-sided skin per piece, including the underside. The roof's
 * collision strips meet at a shared profile, not four climbable-looking steps. */
export function caveRock(s:Solid, walls:readonly Solid[]) {
  const {min:a,max:b}=s.box, w=b.x-a.x, h=b.y-a.y, d=b.z-a.z;
  const rng=new Rng(s.id+419), xyz:number[]=[], rgb:number[]=[], faces:number[]=[];
  const tint=new T.Color();
  function face(c:string,value:number,p:Point,q:Point,r:Point,t?:Point) {
    const i=xyz.length/3;
    tint.set(c).multiplyScalar(value);
    xyz.push(...p,...q,...r); faces.push(i,i+1,i+2);
    if(t) { xyz.push(...t); faces.push(i,i+2,i+3); }
    for(let j=0;j<(t?4:3);j++) rgb.push(tint.r,tint.g,tint.b);
  }
  if(s.tag==='cave-roof') {
    const neighbour=(edge:'min'|'max',x:number)=>walls.find(t=>t.tag==='cave-roof' &&
      Math.abs(t.box[edge].x-x)<.001 && Math.abs(t.box.min.z-a.z)<.001)?.box.max.y;
    const left=neighbour('max',a.x), right=neighbour('min',b.x);
    // Wind the grain along the hillside. The two sides of each joint use
    // identical positions even when they fall into different render cells.
    const crown=(i:number,j:number):Point=>{
      const x=a.x+w*i/2, z=a.z+d*j/11;
      const adjacent=i===0?left:i===2?right:undefined;
      const ridge=adjacent===undefined?b.y:(b.y+adjacent)/2;
      const cut=.105+.096*Math.sin(5*z+1.7*x)+.12*Math.abs(Math.sin(2*z-x));
      return [x,ridge-cut,z];
    };
    const under=(i:number,j:number):Point=>[a.x+w*i/2,a.y,a.z+d*j/11];
    for(let j=0;j<11;j++) {
      for(let i=0;i<2;i++) {
        const p=crown(i,j), q=crown(i,j+1), r=crown(i+1,j+1), t=crown(i+1,j);
        const c=rng.pick(rng.chance(.38)?moss:slate);
        face(c,1,p,q,r); face(c,rng.range(.72,1.1),p,r,t);
        face(rng.pick(shade),.72,under(i,j),under(i+1,j),under(i+1,j+1),under(i,j+1));
      }
      if(left===undefined) {
        const lip=(n:number):Point=>[a.x-.03-.055*Math.sin(n*2.7),a.y+.09+.05*Math.cos(n*3.5),a.z+d*n/11];
        face('#342f32',1,under(0,j),under(0,j+1),lip(j+1),lip(j));
        face(rng.pick(slate),1,lip(j),lip(j+1),crown(0,j+1),crown(0,j));
      }
      if(right===undefined) face(rng.pick(slate),1,under(2,j+1),under(2,j),crown(2,j),crown(2,j+1));
    }
    for(const j of [0,11]) for(let i=0;i<2;i++) {
      const [l,r]=j?[i,i+1]:[i+1,i];
      face(rng.pick(slate),.87,under(l,j),under(r,j),crown(r,j),crown(l,j));
    }
  } else {
    const stone=s.tag==='cave-stone', screen=s.tag==='cave-boulder';
    // The long screen splits into irregular hewn boulders. Their waists
    // overlap slightly; the chipped shoulders dip but never rise above 8.7.
    const alongX=w>d, count=stone?1:Math.ceil(Math.max(w,d)/2.05);
    for(let n=0;n<count;n++) {
      const x=a.x+w*(alongX?(n+.5)/count:.5), z=a.z+d*(alongX?.5:(n+.5)/count);
      const rx=w/(alongX?count:1)/2, rz=d/(alongX?1:count)/2;
      const edges=[[-.65,-1],[.63,-1],[1,-.62],[1,.67],[.61,1],[-.56,1],[-1,.68],[-1,-.57]];
      const cap=stone?.065:screen?rng.range(.24,.43):.12;
      let prev:Point[]=[];
      for(const [i,y] of [a.y,a.y+h*.43,a.y+h*.69,b.y-cap,b.y].entries()) {
        const row=edges.map(([u,v]):Point=>{
          const cut=i===4?(stone?.79:screen?.65:.96):1;
          const rough=stone?.011:.055;
          const wobble=()=>rng.range(-rough,rough);
          const skew=i===0||i===4?0:(u*.6-v*.4)*Math.min(cap*.49,.12)+wobble();
          return [x+u*(rx*cut+(alongX&&count>1?.085:0))+wobble(),y+skew,z+v*(rz*cut+(!alongX&&count>1?.085:0))+wobble()];
        });
        if(i) for(let j=0;j<row.length;j++) {
          const k=(j+1)%row.length;
          const c=rng.pick(stone?slate:screen?(i===4&&rng.chance(.65)?moss:slate):shade);
          const light=i===1?.62:i===4?1.23:1;
          face(c,light,prev[k],prev[j],row[j]);
          face(c,light*rng.range(.73,1.12),prev[k],row[j],row[k]);
        }
        prev=row;
      }
      for(let i=0;i<prev.length;i++) face(stone?'#a79c82':rng.pick(screen?moss:shade),1,[x,b.y,z],prev[(i+1)%prev.length],prev[i]);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setAttribute('patina',new T.Float32BufferAttribute(rgb,3));
  g.setIndex(faces);
  return g;
}

/** One wick in a shallow stone cup on a flake of the south wall. Use the
 * village lamp pigment only for the flame; no light, sprite or extra draw. */
export function caveCandle(f:Forms,{pos:{x,y,z}}:Decor) {
  function piece(g:T.BufferGeometry,c:string,dy:number,dz=0,lit=false) {
    g.translate(x,y+dy,z+dz);
    const tint=new T.Color(c), colors=new T.BufferAttribute(new Float32Array(g.attributes.position.count*3),3);
    for(let i=0;i<colors.count;i++) colors.setXYZ(i,tint.r,tint.g,tint.b);
    g.setAttribute(lit?'color':'patina',colors);
    f.litter(g,lit);
  }
  piece(new T.CylinderGeometry(.39,.16,.24,7).scale(.89,1,1.38),'#746456',-.38,-.24);
  piece(new T.CylinderGeometry(.153,.105,.055,10),'#ac7742',-.232);
  piece(new T.CylinderGeometry(.064,.079,.168,9),'#f0c480',-.124);
  piece(new T.CylinderGeometry(.01,.01,.067,5),'#281d16',-.026);
  piece(new T.OctahedronGeometry(.078).scale(.88,1.83,.88).rotateZ(-.14),'#ff902b',.072,0,true);
  piece(new T.OctahedronGeometry(.061).scale(1,1.23,1),'#fff5b2',.041,.037,true);
}
