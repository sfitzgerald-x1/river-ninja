import { Color, Float32BufferAttribute, SphereGeometry, Vector3 as V } from 'three';
import type { Level } from '../../core/contract';
import { Rng } from '../../core/math';
import type { Heightfield } from '../../core/terrain';
import { GARDEN_PLAN as p, type Rect } from '../../world/journey/palace/gardenPlan';
import { gardenPaths } from '../../world/journey/palace/gardenPartsData';
import type { Forms } from './forms';
import { gardenWeight, insideGarden, type GardenSeasons } from './gardenSeasons';
import { Strokes } from './trees';
import { clearings } from './gardenClearings';

const turn=2.39996;
const offset=(v:V,a:number,r:number,h:number)=>new V(v.x+r*Math.cos(a),v.y+h,v.z+r*Math.sin(a));
// Forms culls the back face of a Strokes blade. Reverse the spread so
// petals and low leaves show their painted side from above the water.
const leaf=(g:Strokes,u:V,v:V,a:number,w:number,c:string)=>g.blade(u,v,a+Math.PI,w,c);
const {open,descentDeep:d,gate}=p;
// The aisle and the bare gravel are reserved when
// present on the map; the smaller court has only a gatehouse.
const extra: { gravel?:Rect; avenue?:Rect }=p;
const lanes:Rect[]=[...clearings,open,p.duel,p.bridge,{...gate,z0:gate.z-d,z1:p.bounds.z1},
  ...[extra.gravel,extra.avenue].filter((v):v is Rect=>!!v),
];
const paths=gardenPaths().map(({points,width,main})=>({points,width,main}));
const walks=paths.flatMap(({points,width})=>points.slice(1).map(([x,z],i)=>{
  const [u,v]=points[i],dx=x-u,dz=z-v,len=Math.hypot(dx,dz);
  return {u,v,dx:dx/(len||1),dz:dz/(len||1),len,r:width*.5};
}));

// Reserve the whole spray, not just the root. Keep silhouettes out of the
// landing lanes, the open fight and the wisp entrances beside the ice.
function clear(x:number,z:number,r:number) {
  if(!insideGarden(x,z,r+.35)||lanes.some(b=>x+r>b.x0&&x-r<b.x1&&z+r>b.z0&&z-r<b.z1)) return false;
  if(p.lanterns.some(([a,b])=>Math.hypot(a-x,b-z)<r+.42)||
    p.wispsRise.some(([a,b])=>Math.hypot(a-x,b-z)<r+1)||Math.hypot(p.sorcererPost[0]-x,p.sorcererPost[1]-z)<r+1) return false;
  return !walks.some(s=>{
    const t=Math.max(0,Math.min(s.len,(x-s.u)*s.dx+(z-s.v)*s.dz));
    return Math.hypot(x-s.u-t*s.dx,z-s.v-t*s.dz)<s.r+r;
  });
}

// A curved rachis carrying paired, progressively shorter brush tips.
function fern(g:Strokes,root:V,a:number,size:number) {
  const tip=offset(root,a,size,size*.48),mid=offset(root,a,size*.39,size*.6);
  leaf(g,root,mid,a,.018,'#627c30');leaf(g,mid,tip,a,.022,'#adc34d');
  for(let i=1;i<=6;i++) {
    const at=i<3?root.clone().lerp(mid,i/3):mid.clone().lerp(tip,(i-3)/4);
    for(const sign of [-1,1]) {
      const b=a+sign*(1.42-.085*i);
      leaf(g,at,offset(at,b,size*(.41-.043*i),.052-i*.005),b,size*.065,i<3?'#3a8038':i<5?'#77a634':'#abc748');
    }
  }
}

// Flower cups sit between the leaves. The outer five strokes lean out from
// the throat; the one pale gold point is visible from the path above them.
function azalea(g:Strokes,root:V,a:number,size:number) {
  const r=g.detail,colour=r.pick(['#e2305f','#ed4862','#fa7290','#ffd8cc']);
  for(let j=0;j<5;j++) {
    const b=a+j*turn,at=offset(root,b,r.range(.13,.37)*size,r.range(.33,.47)*size);
    for(let k=0;k<5;k++) {
      const v=b+k*1.257;
      leaf(g,at,offset(at,v,.106*size,r.range(.024,.086)*size),v,.058*size,colour);
    }
    g.pad(offset(at,0,0,.036*size),size*.03,size*.039,size*.03,'#ffbb46',4);
  }
}

function cushion(g:Strokes,base:V,size:number,cold:number,flowers:boolean) {
  const r=g.detail,winter=cold>.42;
  const deep=winter?'#1c3437':'#244529';
  const tips=winter?['#405b5d','#2c4b46','#507064']:['#42692c','#678e2a','#7eab3f','#376035'];
  // Short overlapping sprays with dark hollows, not one continuous hedge.
  for(let i=0;i<5;i++) {
    const a=i*turn+base.x,q=offset(base,a,.36*Math.sqrt(i/4)*size,(.24-.034*i)*size);
    g.pad(q,.18*size,.16*size,.16*size,deep,5);
    for(let k=0;k<6;k++) {
      const b=a+k*1.047;
      leaf(g,q,offset(q,b,r.range(.21,.34)*size,r.range(.10,.25)*size),b,.084*size,r.pick(tips));
    }
    if(winter&&r.next()<cold) g.pad(offset(q,0,0,.16*size),.183*size,.142*size,.17*size,'#c3d3e0',7);
  }
  if(flowers&&!winter) azalea(g,base,base.z,size);
}

function reeds(g:Strokes,foot:V,ice:boolean,flower:boolean) {
  const r=g.detail,tip=r.range(ice?.28:.43,ice?.66:.76),a=foot.x*3+foot.z;
  for(let j=0;j<11;j++) {
    const b=a+j*turn;
    const tone=ice?r.pick(['#675441','#8b775b','#96a6af','#cedde4']):r.pick(['#22643e','#417836','#84a52d','#56904e']);
    leaf(g,foot,offset(foot,b,r.range(.09,.36),tip*r.range(.52,1.05)),b,r.range(.017,.039),tone);
  }
  const head=offset(foot,a,r.range(.04,.19),tip+.09);
  g.stem(foot,head,.013,.008,ice?'#624739':'#4c7522',3);
  if(!flower) {
    const end=offset(head,a,.046,.155);
    g.stem(head,end,.026,.018,ice?'#9a8469':'#88472d',4);
    if(ice) g.pad(end,.041,.055,.044,'#e1eff7',5);
    return;
  }
  // Three upright standards, three drooping falls, yellow signal stripes.
  const colour=r.pick(['#7545c0','#4431a0','#6860d9','#916ad8']);
  for(let j=0;j<3;j++) {
    const b=a+j*2.094;
    leaf(g,head,offset(head,b,.162,-.062),b,.078,colour);
    leaf(g,head,offset(head,b,.082,.027),b,.019,'#ffc551');
    leaf(g,head,offset(head,b+.9,.061,.123),b+.9,.051,'#bb99f0');
  }
}

// Keep an unbroken, blue-grey flank below a much lighter crown. Warp the
// entire closed shell to the heightfield so the uphill side cannot clip off.
function snowbank(low:Forms,ground:Heightfield,center:V,size:number) {
  const dome=new SphereGeometry(1,10,6),pos=dome.attributes.position;
  const tint=new Color(),colors:number[]=[];
  for(let i=0;i<pos.count;i++) {
    const u=pos.getX(i),v=pos.getY(i),w=pos.getZ(i);
    const x=center.x+size*(u+.09*w),z=center.z+size*.76*w;
    const y=ground.height(x,z)+size*(v*.61+.14-.08*u*w);
    pos.setXYZ(i,x,y,z);
    tint.set(v<.2?'#445570':v<.7?'#9bb7ce':'#eff4fa');
    colors.push(tint.r,tint.g,tint.b);
  }
  dome.setAttribute('color',new Float32BufferAttribute(colors,3));
  low.litter(dome,true);
}

/** Fold both banks into the garden's existing batches. The partners meet
 * halfway across the same ten-metre wash as the ground. */
export function plantBanks(level:Level,ground:Heightfield,low:Forms,field?:GardenSeasons) {
  if(!field) return;
  const r=new Rng(1879),g=new Strokes(true,r),planted:V[]=[];
  const foot=(x:number,z:number)=>new V(x,ground.height(x,z)-.035,z);
  const frost=(v:V)=>gardenWeight(field,v.x,v.z,3);
  const north=(v:V)=>insideGarden(v.x,v.z,1.25)&&frost(v)+gardenWeight(field,v.x,v.z,2)>=.5;
  function shrub(x:number,z:number,size:number) {
    const b=p.bounds;
    if(Math.min(x-b.x0,b.x1-x,z-b.z0,b.z1-z)<size+2.4) return;
    const v=foot(x,z);
    if(!north(v)||!clear(x,z,size*.84)||planted.some(q=>q.distanceToSquared(v)<1.05*size*size)) return;
    if([p.shallow,p.lake].some(o=>Math.hypot((x-o.x)/o.rx,(z-o.z)/o.rz)<1.008)) return;
    planted.push(v);
    const cold=frost(v);
    cushion(g,v,size,cold,r.next()<gardenWeight(field,x,z,2)*.93);
    if(cold<.35) for(let j=0;j<3;j++) fern(g,v,x+j*2.09,size*r.range(.48,.76));
  }
  let spacing=0;
  for(const {u,v,dx,dz,len,r:width} of walks) {
    // Carry the spacing over the short spans returned by gardenPaths.
    for(;spacing<len;spacing+=r.range(2.8,5.3)) {
      const side=r.chance(.5)?-1:1;
      const d=side*(width+r.range(.81,1.92));
      shrub(u+spacing*dx-d*dz,v+spacing*dz+d*dx,r.range(.53,1.01));
    }
    spacing-=len;
  }
  for(const {tag,box:{min,max}} of level.solids) {
    const cherry=tag==='garden-tree-spring';
    if(!cherry&&tag!=='garden-tree-winter'&&tag!=='garden-stone'&&tag!=='garden-rock') continue;
    const x=(min.x+max.x)*.5,z=(min.z+max.z)*.5;
    if(tag==='garden-stone'||tag==='garden-rock') {
      // Stone caps belong to the stone drawing; the moss breaks the seam at the foot.
      for(let j=0;j<14;j++) {
        const a=x+j*turn,u=Math.cos(a),v=Math.sin(a),s=.5/Math.max(Math.abs(u),Math.abs(v));
        const q=foot(x+u*(max.x-min.x)*s,z+v*(max.z-min.z)*s);
        if(!north(q)||!clear(q.x,q.z,.39)) continue;
        g.pad(q,.28,.14,.25,frost(q)>.5?'#b2c9db':'#617633',8);
        if(frost(q)<.42&&j%2===0) fern(g,q,a,.34);
      }
      continue;
    }
    // The dense grove shares a single torn hem of shrubs. Reserve the
    // finest strokes for the water and avoid a wreath around every trunk.
    for(let i=0;i<2;i++) {
      const a=i*turn+x,d=r.range(.91,3.04);
      shrub(x+d*Math.cos(a),z+d*Math.sin(a),r.range(.63,1.05));
    }
    if(cherry) for(let j=0;j<49;j++) {
      const a=j*turn,d=r.range(.64,4.75),q=foot(x+d*Math.cos(a),z+d*Math.sin(a));
      if(!north(q)||!clear(q.x,q.z,.11)||frost(q)>.2) continue;
      q.y+=.054;
      leaf(g,q,offset(q,a,r.range(.04,.099),-.001),a,.032,r.pick(['#ec7492','#f6b5bc','#ffddca']));
    }
  }
  for(const lake of [p.shallow,p.lake]) {
    const ice=lake===p.lake;
    // Broken groups rather than a ring. Sink the roots in the sloping bank,
    // just in from the winter ice line and in the shallows of the spring lake.
    const rng=new Rng(ice?914:924),groups=Math.ceil((lake.rx+lake.rz)*.5);
    for(let i=0;i<groups;i++) {
      const a=i*turn+rng.range(-.21,.21),n=rng.int(8,15);
      const growing=ice?.86:.93;
      const x=lake.x+lake.rx*growing*Math.cos(a),z=lake.z+lake.rz*growing*Math.sin(a);
      for(let j=0;j<n;j++) {
        const span=Math.sqrt(j/n),along=span*Math.cos(j*turn),across=span*Math.sin(j*turn);
        const q=foot(x-along*1.23*Math.sin(a)+across*.48*Math.cos(a),z+along*1.23*Math.cos(a)+across*.48*Math.sin(a));
        if(!north(q)||!clear(q.x,q.z,.43)) continue;
        if(j%4===0) {
          const size=ice?r.range(.42,.74):r.range(.21,.4);
          if(!clear(q.x,q.z,size*1.29)) continue;
          if(ice) {
            snowbank(low,ground,q,size);
            if(j===0) snowbank(low,ground,offset(q,a,.69*size,0),.54*size);
            continue;
          }
          for(let k=0;k<3;k++) {
            const at=offset(q,a+k*turn,k*.3*size,0),s=size*(.71-.16*k);
            at.y=ground.height(at.x,at.z)+.05*s;
            g.pad(at,s,s*.64,s*.88,'#51584a',9);
            if(k===0) g.pad(offset(at,a,s*.08,s*.33),s*.72,s*.45,s*.65,'#79803c',7);
          }
        } else reeds(g,q,ice,!ice&&i%3!==1);
      }
    }
  }
  // Two wet shoulders on the long axis: violet flags above the waterline,
  // brown rush heads just below it. Follow the bank rather than a straight
  // cut across the pond. Paint last so the winter drifts keep their seeds.
  const pond=p.shallow;
  for(const [start,count] of [[Math.PI+.46,11],[.31,8]]) {
    for(let j=0;j<count;j++) {
      const a=start+.29*Math.cos(j*turn)*Math.sqrt(j/count);
      const iris=j%3!==1,depth=(iris?1.047:.948)+.047*Math.sin(j*turn);
      const q=foot(pond.x+pond.rx*depth*Math.cos(a),pond.z+pond.rz*depth*Math.sin(a));
      if(!north(q)||!clear(q.x,q.z,.43)) continue;
      reeds(g,q,false,iris);
    }
  }
  low.litter(g.finish(),true);
}
