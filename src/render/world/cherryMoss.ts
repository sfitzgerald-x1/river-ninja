import { Vector3 as V } from 'three';
import type { Level } from '../../core/contract';
import { Rng } from '../../core/math';
import type { Heightfield } from '../../core/terrain';
import { gardenPaths } from '../../world/journey/palace/gardenParts';
import { GARDEN_PLAN as p, type Rect } from '../../world/journey/palace/gardenPlan';
import { SCENE_PARTS } from '../../world/journey/palace/gardenScenes';
import type { Forms } from './forms';
import { insideGarden } from './gardenSeasons';
import { Strokes } from './trees';
import { clearings } from './gardenClearings';

const turn=2.39996;
const offset=(v:V,a:number,d:number,h:number)=>new V(v.x+d*Math.cos(a),v.y+h,v.z+d*Math.sin(a));

// Draw above a local zero. Fit every vertex to the turf after batching.
function island(g:Strokes,x:number,z:number,s:number,kind:'fern'|'iris'|'stone') {
  const r=g.detail,phase=r.range(0,2*Math.PI),root=new V(x,0,z);
  const at=(a:number,d:number,h:number)=>offset(root,a,d*s,h*s);
  const leaf=(v:V,a:number,d:number,h:number,w:number,c:string)=>{
    const end=offset(v,a,d*s,h*s);
    g.blade(v,end,a+Math.PI,w*s,c);
    return end;
  };
  // A shaded centre, overlapping lime shoulders and a ragged hem.
  g.pad(root,.54*s,.16*s,.45*s,'#526942',10);
  for(let i=0;i<4;i++) {
    const a=phase+turn*i,b=.33-.044*i;
    g.pad(at(a,.29+i*.065,.024),b*s,b*.47*s,b*.81*s,r.pick(['#849950','#9ba75e','#73894c']),7);
  }
  if(kind==='fern') {
    for(let i=0;i<3;i++) {
      const a=phase+i*turn,d=r.range(.22,.31);
      const mid=leaf(root,a,.22,.29,.024,'#729c36');
      const tip=leaf(mid,a,d,-.074,.029,'#a4be46');
      // Follow the arched midrib of Strokes.blade so each leaflet touches it.
      const bend=mid.clone().lerp(tip,.46);
      bend.y+=mid.distanceTo(tip)*.21;
      for(let j=0;j<4;j++) {
        const q=j<2?mid.clone().lerp(bend,j/2):bend.clone().lerp(tip,(j-2)/2);
        for(const side of [-1,1]) leaf(q,a+side*1.15,.16-j*.03,.009-j*.01,.032,j<2?'#669634':'#99b944');
      }
    }
  } else if(kind==='iris') {
    // Sword leaves, upright standards and three drooping violet petals.
    for(let i=0;i<2;i++) {
      const a=phase+i*turn,base=at(a,.23,-.018),q=at(a,.23,.27+i*.045);
      g.stem(base,q,.011*s,.007*s,'#476038',3);
      for(let j=-2;j<=2;j++)
        leaf(base,a+j*.73,.09+.06*Math.abs(j),.31-.045*Math.abs(j),.026,j%2?'#34563e':'#617f42');
      for(let j=0;j<3;j++) {
        const b=a+j*2*Math.PI/3;
        leaf(q,b,.09,-.035,.043,'#8065ad');
        leaf(q,b+1,.036,.048,.029,'#c6aae1');
      }
      g.pad(q,.026*s,.018*s,.026*s,'#ffdc81',4);
    }
  } else {
    g.pad(at(phase,.41,.044),.31*s,.15*s,.23*s,'#a6a28b',8);
    g.pad(at(phase+.93,.54,.028),.17*s,.095*s,.14*s,'#c3bba2',6);
  }
}

export function cherryMoss(level:Level,ground:Heightfield,low:Forms):void {
  const {deck,pier}=SCENE_PARTS.path;
  const decks=level.solids.filter(s=>s.tag===deck);
  if(!decks.length) return;
  const {tiers,shallow:pond,border,littleBridge}=p;
  const rng=new Rng(1741),g=new Strokes(true,new Rng(376));
  const reserved:Rect[]=[p.open,p.duel,p.avenue,p.gravel,...clearings];
  // The seasonal wash finishes inside the north bank.
  const northBank=Math.max(...border.line.map(([,z])=>z))+border.wide/2;
  const paths=[...gardenPaths(),{points:[littleBridge.from,littleBridge.to],width:littleBridge.wide}];
  const lanes=paths.flatMap(({points,width})=>points.slice(1).map(([x,z],i)=>{
    const [u,v]=points[i],dx=x-u,dz=z-v;
    return {u,v,dx,dz,len2:dx*dx+dz*dz||1,half:width/2};
  }));
  const obstacles=level.solids.filter(({tag,box:{min,max}})=>tag!==deck&&tag!==SCENE_PARTS.path.rail&&
    max.x>=p.bounds.x0&&min.x<=p.bounds.x1&&max.z>=p.bounds.z0&&min.z<=p.bounds.z1);
  const groups:{x:number;z:number;r:number}[]=[];
  // 76 moss triangles plus at most 74 for two irises. 43 groups <= 6450.
  function plant(x:number,z:number,iris=false) {
    if(groups.length>=43) return;
    const s=rng.range(.62,1),r=.82*s;
    if(!insideGarden(x,z,r+2)||x-r<p.open.x1||z-r<northBank) return;
    if(groups.some(q=>Math.hypot(q.x-x,q.z-z)<r+q.r)) return;
    if(reserved.some(b=>x+r>b.x0&&x-r<b.x1&&z+r>b.z0&&z-r<b.z1)) return;
    if(Math.hypot((x-pond.x)/pond.rx,(z-pond.z)/pond.rz)<1+(r+.6)/Math.min(pond.rx,pond.rz)) return;
    const y=ground.height(x,z);
    if(obstacles.some(({box:{min,max},tag})=>{
      const d=r+(tag===pier ? .38 : .85);
      return x+d>min.x&&x-d<max.x&&z+d>min.z&&z-d<max.z&&max.y>y+.02&&(min.y<y+1||tag===SCENE_PARTS.edge.tag);
    })) return;
    if(lanes.some(({u,v,dx,dz,len2,half})=>{
      const t=Math.max(0,Math.min(1,((x-u)*dx+(z-v)*dz)/len2));
      return Math.hypot(x-u-t*dx,z-v-t*dz)<half+r+.12;
    })) return;
    island(g,x,z,s,iris?'iris':groups.length%3?'fern':'stone');
    groups.push({x,z,r});
  }
  // Give the pond and stair flanks a share before sampling the many piers.
  for(let i=0;i<32&&groups.length<7;i++) {
    const a=turn*i;
    plant(pond.x+pond.rx*1.39*Math.cos(a),pond.z+pond.rz*1.39*Math.sin(a),true);
  }
  for(const {rect:b,rises} of tiers.stairs) {
    const east=rises==='+x';
    for(let i=0;i<12&&groups.length<19;i++) {
      const d=rng.range(0,3.6);
      plant(east?b.x0+d:b.x1-d,i%2?b.z0-rng.range(.9,2):b.z1+rng.range(.9,2));
    }
  }
  for(const {tag,box:{min,max}} of obstacles) if(tag===pier) {
    const phase=rng.range(0,6.28),before=groups.length;
    for(let i=0;i<7&&groups.length<35;i++) {
      const a=phase+i*turn,d=rng.range(1.75,2.65);
      plant((min.x+max.x)/2+d*Math.cos(a),(min.z+max.z)/2+d*Math.sin(a),true);
      if(groups.length>before) break;
    }
  }
  for(let i=0;i<24&&groups.length<43;i++) for(const {box:{min,max}} of decks) {
    const alongX=max.x-min.x>max.z-min.z;
    const side=(lo:number,hi:number)=>rng.next()<.5?lo-.8:hi+.8;
    plant(alongX?rng.range(min.x,max.x):side(min.x,max.x),
      alongX?side(min.z,max.z):rng.range(min.z,max.z));
  }
  if(!groups.length) return;
  const shape=g.finish(),pos=shape.attributes.position;
  for(let i=0;i<pos.count;i++) pos.setY(i,pos.getY(i)+ground.height(pos.getX(i),pos.getZ(i)));
  shape.computeVertexNormals();
  low.litter(shape,true);
}
