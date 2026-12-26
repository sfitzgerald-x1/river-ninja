import { Vector3 as V, type BufferGeometry } from 'three';
import { Rng } from '../../core/math';
import type { Heightfield } from '../../core/terrain';
import { GARDEN_PLAN as plan, type P2, type Rect } from '../../world/journey/palace/gardenPlan';
import { gardenPaths, gardenBamboo, type Season } from '../../world/journey/palace/gardenPartsData';
import { ARROW_WALK } from '../../world/journey/palace/courtData';
import { gardenWeight, type GardenSeasons } from './gardenSeasons';
import { gardenMoss } from './gardenMoss';
import { summerCanes } from './gardenCanes';
import type { GardenShake } from './gardenShake';
import { autumnPlant } from './gardenAutumn';
import type { Forms } from './forms';
import { Strokes } from './trees';
import { clearings } from './gardenClearings';

const {bounds,open,gate,terrace,stream}=plan;
// Gate 3 extends into the garden before the first stair. Keep the entire
// gatehouse clear, including the camera's approach between its jambs.
const keep:Rect[]=[...clearings,plan.avenue,plan.gravel,ARROW_WALK.g3,terrace.up,terrace.floor,terrace.down,
  {x0:gate.x0,x1:gate.x1,z0:gate.z-8,z1:bounds.z1},
  {x0:bounds.x0,x1:plan.hallCorner.x,z0:bounds.z0,z1:plan.hallCorner.z},
  {x0:plan.pagoda[0]-9.6,x1:plan.pagoda[0]+9.6,z0:plan.pagoda[1]-8.3,z1:plan.pagoda[1]+8.3},
  ...plan.edge.gates.map(([x,z])=>({x0:x-2,x1:x+2,z0:z-plan.edge.gateWide/2,z1:z+plan.edge.gateWide/2})),
];
const overlaps=(x:number,z:number,r:number,b:Rect)=>x+r>b.x0&&x-r<b.x1&&z+r>b.z0&&z-r<b.z1;

function segments(points:readonly P2[],width:number) {
  return points.slice(1).map(([x,z],i)=>{
    const [u,v]=points[i],dx=x-u,dz=z-v;
    return {u,v,dx,dz,len:Math.hypot(dx,dz),half:width/2};
  }).filter(s=>s.len>.001);
}

function clearances() {
  const paths=gardenPaths().flatMap(p=>segments(p.points,p.width));
  const lanes=[...paths,...segments(stream.line,stream.wide)];
  function clear(x:number,z:number,r:number,tall:boolean) {
    const {at,r:radius}=plan.seal;
    if((x-at[0])**2+(z-at[1])**2<(radius+r)**2) return false;
    if(x-r<bounds.x0||x+r>bounds.x1||z-r<bounds.z0||z+r>bounds.z1) return false;
    if(tall&&(overlaps(x,z,r,open)||overlaps(x,z,r,plan.duel))) return false;
    if(keep.some(b=>overlaps(x,z,r,b))||plan.lanterns.some(([u,v])=>Math.hypot(u-x,v-z)<r+.4)) return false;
    if([plan.shallow,plan.lake,stream.basin].some(p=>Math.hypot((x-p.x)/(p.rx+r),(z-p.z)/(p.rz+r))<1.03)) return false;
    for(const {u,v,dx,dz,len,half} of lanes) {
      if(Math.abs(x-u)>Math.abs(dx)+r+half||Math.abs(z-v)>Math.abs(dz)+r+half) continue;
      const t=Math.min(1,Math.max(0,((x-u)*dx+(z-v)*dz)/(len*len)));
      if(Math.hypot(x-u-t*dx,z-v-t*dz)<r+half) return false;
    }
    return true;
  }
  return {paths,clear};
}

type Beds=ReturnType<typeof clearances>;
const seasons:Season[]=['summer','autumn','spring','winter'];
// Conform ground-hugging drifts to the bank.
function settle(g:BufferGeometry,ground:Heightfield) {
  const p=g.attributes.position;
  for(let i=0;i<p.count;i++) p.setY(i,p.getY(i)+ground.height(p.getX(i),p.getZ(i)));
  return g;
}

// Flat ivy hangs from the coping, never a freestanding screen across a
// drop. Leave a narrow central seam so a figure coming over reads clearly.
function creepers(tall:Forms,ground:Heightfield,field:GardenSeasons) {
  const r=new Rng(909),palettes=[['#316138','#718b36'],['#b5441e','#c37d26'],
    ['#547140','#a8b944'],['#204843','#809e90']];
  for(const {at:[x,z],into} of plan.descents) {
    const yaw=into==='+x'?Math.PI/2:into==='+z'?0:Math.PI;
    const u=x+Math.sin(yaw),v=z+Math.cos(yaw);
    const weights=seasons.map((_,i)=>gardenWeight(field,u,v,i as 0|1|2|3));
    const s=weights.indexOf(Math.max(...weights));
    const g=new Strokes(false,r);
    for(const i of [-6,-4,5]) {
      const home=i*.39,reach=Math.abs(i)/7;
      const length=2.5+5.6*reach+r.range(-1.1,1.8),n=Math.ceil(length/.55);
      const at=(t:number)=>new V(home+.18*Math.sin(t*8+i)+.19*Math.sin(13*t-i),
        10.94-t*length,.061+.027*Math.cos(7*t+i));
      let a=at(0);
      for(let j=1;j<=n;j++) {
        const t=j/n,b=at(t);
        g.stem(a,b,.027,.019,'#40482a',3);
        for(const side of [-1,1]) {
          const q=a.clone().lerp(b,r.range(.1,.65));
          const size=r.range(.68,1.22)*(1-.4*t);
          const tip=q.clone().add(new V(.32*size*side,-.64*size,.041));
          g.blade(q,tip,-Math.PI/2,.27*size,r.pick(palettes[s]));
          if(s===3&&j%3===1) g.blade(q,q.clone().lerp(tip,.55).add(new V(0,0,.015)),-Math.PI/2,.17*size,snow);
        }
        a=b;
      }
    }
    const sheet=g.finish().rotateY(yaw).translate(x,ground.height(u,v),z);
    tall.markProp(()=>tall.litter(sheet,true));
  }
}

function corners(low:Forms,ground:Heightfield,field:GardenSeasons,clear:Beds['clear']) {
  const r=new Rng(5302),g=new Strokes(false,r);
  for(const x of [open.x0,open.x1]) for(const z of [open.z0,open.z1]) {
    const sx=x===open.x0?1:-1,sz=z===open.z0?1:-1;
    for(let k=-4;k<=4;k++) {
      const u=x+sx*(Math.max(0,k)*.76-r.range(.15,.65));
      const v=z+sz*(Math.max(0,-k)*.76-r.range(.15,.65));
      if(!clear(u,v,.81,false)||overlaps(u,v,.81,plan.duel)) continue;
      const frost=gardenWeight(field,u,v,3)>.48;
      for(let j=0;j<7;j++) {
        const a=j*2.4+v,d=.39*Math.sqrt(j/7),h=.25-.61*d*d;
        const p=new V(u+Math.cos(a)*d,h,v+Math.sin(a)*d);
        g.pad(p,.29,.16,.31,r.pick(['#345b39','#4b7336','#71983d']),7);
        for(let l=0;l<6;l++) {
          const b=a+l*2.4,q=p.clone().add(radial(b,.16,.049));
          g.blade(q,q.clone().add(radial(b,.18,.09)),b+Math.PI,.079,frost?snow:r.pick(['#84a945','#9dbc55']));
        }
      }
    }
  }
  low.litter(settle(g.finish(),ground),true);
}

function autumn(low:Forms,ground:Heightfield,field:GardenSeasons,{paths,clear}:Beds) {
  const r=new Rng(4701),places:V[]=[];
  function plant(x:number,z:number,kind:Parameters<typeof autumnPlant>[0],yaw:number) {
    const drift=kind==='drift',scale=r.range(.51,.89),radius=(drift?1.8:1)*scale;
    if(gardenWeight(field,x,z,1)<.5||!clear(x,z,radius,!drift)) return;
    if(places.some(p=>Math.hypot(p.x-x,p.z-z)<.6*(p.y+radius))) return;
    places.push(new V(x,radius,z));
    const g=autumnPlant(kind,r.int(0,65535)).scale(scale,scale,scale).rotateY(yaw).translate(x,0,z);
    low.litter(settle(g,ground),true);
  }
  for(const [x,z,kind] of plan.trees.autumn) for(let i=0;i<8;i++) {
    const a=i*2.4+x,d=r.range(.7,3.9);
    plant(x+Math.cos(a)*d,z+Math.sin(a)*d,i<3?'drift':i<5?'fern':kind==='gold'?'red':'gold',a);
  }
  for(const {u,v,dx,dz,len,half} of paths) {
    if(gardenWeight(field,u,v,1)<.35) continue;
    for(let j=r.range(.05,1.4);j<len;j+=1.4) {
      const d=(r.chance(.5)?1:-1)*(half+r.range(.9,1.85));
      plant(u+(dx*j-dz*d)/len,v+(dz*j+dx*d)/len,r.pick(['drift','fern','red','gold']),Math.atan2(-dz,dx));
    }
  }
}

const radial=(a:number,r:number,h:number)=>new V(Math.cos(a)*r,h,Math.sin(a)*r);
const snow='#dee9ef';
function clump(roots:V[],r:Rng,season:Season,frost:number,young:boolean) {
  const g=new Strokes(true,r),turning=season==='autumn';
  for(const [j,p] of roots.entries()) {
    const a=j*2.09+r.range(0,.5),scale=young?.54:1;
    const foot=p.clone();foot.y-=.19;
    const tip=p.clone().add(radial(a,.23*scale,young?r.range(1.4,2.08):r.range(4.5,7.9)));
    g.stem(foot,tip,.071*scale,.025*scale,turning?'#8b8242':'#49613e',6);
    for(let i=1;i<=9;i++) {
      const node=foot.clone().lerp(tip,i/10);
      if(i%3===2) g.stem(node,node.clone().add(new V(0,.027,0)),(.082-i*.004)*scale,(.08-i*.004)*scale,'#344729',3);
      if(i<4) continue;
      const yaw=a+2.4*i;
      for(let k=-2;k<=2;k++) {
        const b=yaw+k*.39;
        const end=node.clone().add(radial(b,r.range(.36,.67)*scale,r.range(-.43,.1)*scale));
        const color=turning?(k<0?'#bea03e':'#8e8330'):(k<0?'#829e42':'#365e34');
        g.blade(node,end,b,.071*scale,season==='winter'&&k===0&&i%2===1&&frost>.35?snow:color);
      }
    }
  }
  return g.finish();
}

export function plantBeds(ground:Heightfield,tall:Forms,low:Forms,field:GardenSeasons,shake?:GardenShake) {
  const beds=clearances(),r=new Rng(741);
  creepers(tall,ground,field);
  corners(low,ground,field,beds.clear);
  const groups=new Map<number,{season:Season;roots:V[]}>();
  for(const {clump:id,season,x,z} of gardenBamboo()) {
    if(season==='summer') continue;
    if(Math.min(x-bounds.x0,bounds.x1-x,z-bounds.z0,bounds.z1-z)<3) continue;
    if(!beds.clear(x,z,season==='spring'?.53:1,true)) continue;
    if(!groups.has(id)) groups.set(id,{season,roots:[]});
    groups.get(id)!.roots.push(new V(x,ground.height(x,z),z));
  }
  for(const {season,roots} of groups.values()) {
    const {x,z}=roots[0];
    tall.markProp(()=>tall.litter(clump(roots,r,season,gardenWeight(field,x,z,3),season==='spring'),true));
  }
  gardenMoss(low,ground,field,beds.clear,shake);
  autumn(low,ground,field,beds);
  return summerCanes(ground,tall,low,beds.clear,shake);
}
