import { BufferGeometry, Float32BufferAttribute, Color, Vector3 as V } from 'three';
import type { Heightfield } from '../../core/terrain';
import { Rng } from '../../core/math';
import { Strokes } from './trees';
import type { Forms } from './forms';
import type { GardenShake } from './gardenShake';
import { GARDEN_PLAN as plan } from '../../world/journey/palace/gardenPlan';
import { gardenPaths } from '../../world/journey/palace/gardenPartsData';
import { gardenWeight, type GardenSeasons } from './gardenSeasons';

const arc=(a:number,d:number,y:number)=>new V(d*Math.cos(a),y,d*Math.sin(a));
const greens=['#9aca48','#bfdc64','#a3c75a','#78aa49'];
export function fern(g:Strokes,p:V,s:number) {
  const r=g.detail;
  for(let i=0;i<6;i++) {
    const a=p.x+i*2.4, spread=r.range(.46,.73)*s, lift=r.range(.51,.87)*s;
    const at=(t:number)=>p.clone().add(arc(a,spread*t,lift*(2.6*t-2.05*t*t)));
    const mid=at(.52),tip=at(1);
    g.blade(p,mid,a+Math.PI,.13*s,'#93ba43');g.blade(mid,tip,a+Math.PI,.11*s,'#b5cf56');
    for(let j=1;j<5;j++) {
      const t=.15+j*.16,from=at(t),w=(1-t*.86)*s;
      for(const k of [-1,1]) {
        const b=a+1.03*k;
        g.blade(from,from.clone().add(arc(b,.32*w,-.035*s)),b+Math.PI,.162*w,greens[(i+j)%4]);
      }
    }
    g.blade(at(.82),at(1.08),a+Math.PI,.045*s,'#badb66');
  }
}
// A shared, rounded shoulder below a patch of sunlight. Sink the last ring in the turf.
function cushions(low:Forms) {
  const xyz:number[]=[], rgb:number[]=[], faces:number[]=[], r=new Rng(42041);
  function dome(p:V,s:number,a:number,h:number,n:number) {
    const top=xyz.length/3, tint=new Color(r.pick(['#83aa4d','#87a046','#699748','#8ab048']));
    const vertex=(q:V,t:number)=>{xyz.push(q.x,q.y,q.z);rgb.push(t*tint.r,t*tint.g,t*tint.b)};
    vertex(p.clone().add(arc(a,.19*s,h)),1.35);
    for(const [j,[rad,y,t]] of [[.49,.9,1.14],[.86,.56,.82],[1,-.16,.43]].entries()) {
      for(let i=0;i<n;i++) {
        const b=i*2*Math.PI/n, radius=s*rad*(1+.065*Math.cos(3*b+a)+.04*Math.sin(5*b-a));
        const q=p.clone().add(arc(a,radius*Math.cos(b)+.19*s*y,h*y)).add(arc(a+1.571,radius*.8*Math.sin(b),0));
        vertex(q,t*r.range(.92,1.08));
        const k=top+1+n*j+i,m=top+1+n*j+(i+1)%n;
        if(!j) faces.push(top,m,k); else faces.push(k-n,m-n,k,m-n,m,k);
      }
    }
  }
  function group(p:V,s:number,a:number) {
    dome(p,.64*s,a,r.range(.25,.39)*s,9);
    for(const side of [-1,1]) {
      const size=r.range(.2,.39)*s;
      dome(p.clone().add(arc(a+side*r.range(1.41,2.3),s*.55,0)),size,a,size*r.range(.54,.82),6);
    }
  }
  function finish(){
    const shape=new BufferGeometry();
    shape.setAttribute('position',new Float32BufferAttribute(xyz,3));
    shape.setAttribute('color',new Float32BufferAttribute(rgb,3));shape.setIndex(faces);
    low.litter(shape,true);
  }
  return {group,finish};
}
function bush(g:Strokes,p:V,s:number) {
  const r=g.detail;
  for(let i=0;i<10;i++) {
    const a=i*2.4+p.z,d=.62*Math.sqrt(i/10),h=.78-d*d;
    const q=p.clone().add(arc(a,d*s,h*s));
    g.stem(p,q,.028*s,.012*s,'#685d32',3);
    g.pad(q,s*.32,s*.23,s*.33,r.pick(['#567f38','#679041','#70a547']),7);
    for(let j=0;j<8;j++) {
      const angle=a+j*2.4,base=q.clone().add(arc(angle,.19*s,r.range(-.04,.19)*s));
      g.blade(base,base.clone().add(arc(angle,.22*s,.08*s)),angle+Math.PI,.094*s,r.pick(greens));
    }
  }
}
export function gardenMoss(low:Forms,ground:Heightfield,field:GardenSeasons|undefined,clear:(x:number,z:number,r:number,tall:boolean)=>boolean,shake?:GardenShake) {
  const sprays:{root:V;start:number;end:number}[]=[];
  const r=new Rng(6591),g=new Strokes(true,new Rng(431)),moss=cushions(low);
  const foot=(x:number,z:number)=>new V(x,ground.height(x,z),z);
  const plant=(x:number,z:number,s:number,kind:'bush'|'fern'|'moss',lean=x+z)=>{
    const p=plan.bounds;
    if(x-s<p.x0||x+s>p.x1||z-s<p.z0||z+s>p.z1||gardenWeight(field,x,z,0)<.5||!clear(x,z,s*1.15,kind!=='moss')) return;
    if(kind==='moss') moss.group(foot(x,z),s,lean);
    else {
      if(kind==='fern') moss.group(foot(x,z),s*.68,lean);
      const root=foot(x,z),start=g.vertexCount;
      (kind==='fern'?fern:bush)(g,root,s);
      if(shake) sprays.push({root,start,end:g.vertexCount});
    }
  };
  for(const [x,z] of plan.trees.summer) for(let i=0;i<7;i++) {
    const a=i*2.4,d=r.range(.6,5.4);
    plant(x+Math.cos(a)*d,z+Math.sin(a)*d,r.range(.49,1.23),r.pick(['bush','bush','moss','fern','fern']));
  }
  for(const [places,reach] of [[plan.trees.summer,.58],[plan.rocks,1.24],[plan.stones,.53]] as const) {
    for(const [x,z] of places) for(let i=0;i<(reach>1?7:4);i++) {
      const a=i*2.4+z,d=reach*r.range(.87,1.2);
      plant(x+Math.cos(a)*d,z+Math.sin(a)*d,r.range(.46,1.04),'moss',a+Math.PI);
    }
  }
  for(const path of gardenPaths()) {
    let next=.34;
    for(let i=1;i<path.points.length;i++) {
      const [x,z]=path.points[i-1],dx=path.points[i][0]-x,dz=path.points[i][1]-z,len=Math.hypot(dx,dz);
      if(len<.001) continue;
      for(;next<len;next+=r.range(.69,.86)) {
        const u=x+dx*next/len,v=z+dz*next/len;
        if(gardenWeight(field,u,v,0)<.55) continue;
        for(const side of [-1,1]) {
          const d=side*(path.width*.5+r.range(.56,1.31));
          plant(u-dz*d/len,v+dx*d/len,r.range(.36,1.03),r.pick(['moss','fern','fern']));
        }

      }
      next-=len;
    }
  }
  moss.finish();
  for(const {root,start,end} of sprays) shake?.add(root,low.vertexCount+start,low.vertexCount+end,'bush');
  low.litter(g.finish(),true);
}
