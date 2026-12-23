import { Vector3 as V, type Material, type Mesh, type Object3D } from 'three';
import type { Level, Solid } from '../../core/contract';
import { Rng } from '../../core/math';
import type { Heightfield } from '../../core/terrain';
import { GARDEN_PLAN as plan, type P2, type Rect } from '../../world/journey/palace/gardenPlan';
import { courtStands } from '../../world/journey/palace/templeCourt';
import { gardenBamboo, gardenPaths, type Season } from '../../world/journey/palace/gardenParts';
import type { Sight } from '../ink/sight';
import { Forms } from './forms';
import { gardenWeight, type GardenSeasons } from './gardenSeasons';
import { Strokes, plantGeometry } from './trees';

const walks=gardenPaths();
const banks:Rect[]=[{x0:20,x1:26,z0:843,z1:852},{x0:38,x1:46,z0:843,z1:852}];
const seasons:Season[]=['summer','autumn','spring','winter'];
const snow='#dee9ef', bark='#422d2a';
const tones={
  summer:['#22503b','#244f33','#457040','#6b923f','#83a847'],
  autumn:['#8f281d','#bd391c','#dd521d','#ea7923','#f3ac37'],
  spring:['#b84f66','#dd7284','#ef949c','#feb6b7','#ffd5c6'],
  winter:['#573e47','#8a5962','#ad7275','#e09a9b','#fcbcab'],
};
const radial=(a:number,r:number,h:number)=>new V(Math.cos(a)*r,h,Math.sin(a)*r);
const {open,gate,berserkerGate:yard,descentClear:w,descentDeep:d,terrace}=plan;
const protectedGround:Rect[]=[
  {x0:gate.x0,x1:gate.x1,z0:gate.z-8,z1:plan.bounds.z1},
  {x0:yard.x-d,x1:yard.x,z0:yard.z-yard.half,z1:yard.z+yard.half},
  {x0:yard.stair.x0,x1:yard.x,z0:yard.stair.z0,z1:yard.stair.landing},
  ...plan.descents.map(({at:[x,z],into})=>into==='-x'?
    {x0:x-d,x1:x,z0:z-w,z1:z+w}:{x0:x-w,x1:x+w,z0:z-d,z1:z}),
];
const tallKeepouts=[open,...protectedGround];
const steps=[terrace.up,terrace.floor,terrace.down];
const overlaps=(x:number,z:number,r:number,b:Rect)=>x+r>b.x0&&x-r<b.x1&&z+r>b.z0&&z-r<b.z1;

// A shelf of dark needles below a narrow ridge of snow, with a visible
// space between successive branches. Only alternating winter trees are pines.
function pine(g:Strokes,head:V,frost:number) {
  const r=g.detail;
  let joint=head;
  for(let i=0;i<6;i++) {
    const a=head.x+2.4*i, span=(1-i*.12)*r.range(1.55,2.04);
    const elbow=joint.clone().add(radial(a,span*.75,.28));
    const tip=elbow.clone().add(radial(a+.35,span*.25,.42));
    g.stem(joint,elbow,.125,.065,bark,5);g.stem(elbow,tip,.072,.034,bark,5);
    for(let j=-1;j<=1;j++) {
      const p=tip.clone().add(radial(a+1.57,j*span*.39,j===0?.14:0));
      const size=span*.39+.36;
      g.pad(p,size,.36,size*.85,j===0?'#345348':'#213d34',10);
      for(let k=0;k<10;k++) {
        const t=k*2.4;
        g.blade(p,p.clone().add(radial(t,size*r.range(.81,1.18),-.18)),t,.14,'#285246');
      }
      if(frost>.05) g.pad(p.clone().add(new V(0,.23,0)),size*.86*frost,.22,size*.7*frost,snow,9);
    }
    if(i<5) {
      const next=head.clone().add(radial(a,.37,.71*(i+1)));
      g.stem(joint,next,.18-i*.023,.16-i*.023,bark);joint=next;
    }
  }
}

function hardwood(g:Strokes,head:V,season:Season,index:number,frost:number) {
  const r=g.detail,summer=season==='summer',maple=season==='autumn',cold=season==='winter';
  const palette=tones[season], shade=maple?(index%3===1?2:0):1;
  const phase=r.range(0,6.28), scale=summer?1.19:maple?1.05:.95;
  // The two trees beside the terrace frame, rather than close, the first view.
  const lean=summer?Math.sign(head.x-plan.wayIn[0]):0;
  let joint=head;
  for(let i=0;i<8;i++) {
    const a=i*2.4+phase, height=i*.48*scale;
    const next=head.clone().add(radial(a,.24,height+.51));next.x+=lean*.14*(i+1);
    g.stem(joint,next,.23-i*.022,.207-i*.022,bark,7);
    const reach=scale*r.range(1.65,2.4)*(1-i*.085);
    const fork=joint.clone().add(radial(a,reach*.57,.62));
    g.stem(joint,fork,.132-i*.011,.074-i*.005,bark);
    for(const side of [-1,1]) {
      const angle=a+side*r.range(.35,1.08);
      const end=fork.clone().add(radial(angle,reach*.64,r.range(.56,1.05)));
      g.stem(fork,end,.068,.019,bark,5);
      // Interleave dense, shaded cores and fine, broken sprays. Leave forks
      // visible from the lane and through the gaps between flowering boughs.
      for(let j=0;j<4;j++) {
        const t=angle+j*2.4, p=end.clone().add(radial(t,r.range(.32,.83)*scale,r.range(-.24,.58)));
        g.stem(end,p,.022,.007,bark,3);
        const size=scale*r.range(.53,.94), tone=palette[shade+r.int(0,2)];
        g.pad(p,size,size*.57,size*.81,tone,8);
        for(let k=0;k<9;k++) {
          const b=t+k*2.4, span=size*r.range(.67,1.1);
          const tip=p.clone().add(radial(b,span,r.range(-.27,.23)));
          g.blade(p,tip,b,size*.19,tone);
          if(summer) {
            // Small pointed tips break up the broad masses nearest the camera.
            for(const side of [-1,1]) {
              const yaw=b+side*.86;
              g.blade(tip,tip.clone().add(radial(yaw,.29,-.12)),yaw,.094,palette[k%4]);
            }
          } else if(k%2===0) g.pad(tip,.16,.11,.13,palette[r.int(shade,4)],4);
        }
        if(cold&&frost>.05) g.pad(p.clone().add(new V(0,size*.38,0)),size*frost,.24,size*.78*frost,snow,7);
      }
    }
    joint=next;
  }
}

function tree(s:Solid,season:Season,index:number,field?:GardenSeasons) {
  const {min,max}=s.box,x=(min.x+max.x)/2,z=(min.z+max.z)/2,radius=(max.x-min.x)/2;
  const g=new Strokes(true,new Rng(1049+index*17)),head=new V(x,max.y,z);
  const base=max.y-plan.trunk;
  g.stem(new V(x,min.y,z),head,radius,radius*.94,bark,12);
  for(let i=0;i<6;i++) {
    const a=i*1.047+index;
    const start=new V(x,base+g.detail.range(.31,.57),z).add(radial(a,radius*.72,0));
    const end=new V(x,base-.13,z).add(radial(a,radius+.34,0));
    if(walks.some(p=>nearWalk(end.x,end.z,.09,p.points,p.width))) end.lerp(new V(x,base-.13,z),.48);
    g.stem(start,end,radius*.32,.048,'#352727',5);
  }
  const frost=gardenWeight(field,x,z,3);
  if(season==='winter'&&index%2===0) pine(g,head,frost);
  else hardwood(g,head,season,index,frost);
  // Train the branches away from drop lanes and the fighting ground. A soft
  // bend starts before the edge, rather than shearing off a face of leaves.
  const shape=g.finish(),p=shape.attributes.position;
  for(const b of tallKeepouts) {
    const dx=Math.max(b.x0-x,0,x-b.x1),dz=Math.max(b.z0-z,0,z-b.z1);
    if(Math.max(dx,dz)>7) continue;
    const useX=dx>dz, distance=Math.max(dx,dz),start=Math.max(radius,distance*.55),room=distance-start-.025;
    if(room<=0) continue;
    const sign=(useX?x<b.x0:z<b.z0)?1:-1,base=useX?x:z;
    for(let j=0;j<p.count;j++) {
      const t=sign*((useX?p.getX(j):p.getZ(j))-base)-start;
      if(t<=0) continue;
      const v=base+sign*(start+room*t/(room+t));
      if(useX) p.setX(j,v); else p.setZ(j,v);
    }
  }
  return shape;
}

function clump(roots:V[],r:Rng,season:Season,frost:number,young:boolean) {
  const g=new Strokes(true,r),turning=season==='autumn';
  for(const [j,p] of roots.entries()) {
    const a=j*2.09+r.range(0,.5),scale=young?.54:1;
    const foot=p.clone();foot.y-=.19;
    const tip=p.clone().add(radial(a,.23*scale,young?r.range(1.4,2.08):r.range(4.5,7.9)));
    g.stem(foot,tip,.071*scale,.025*scale,turning?'#8b8242':'#49613e',6);
    for(let i=1;i<=9;i++) {
      const node=foot.clone().lerp(tip,i/10);
      g.stem(node,node.clone().add(new V(0,.027,0)),(.082-i*.004)*scale,(.08-i*.004)*scale,'#344729',4);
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

function nearWalk(x:number,z:number,r:number,path:readonly P2[],width:number) {
  for(let i=1;i<path.length;i++) {
    const [u,v]=path[i-1],dx=path[i][0]-u,dz=path[i][1]-v;
    if(Math.abs(x-u)>r+width/2+Math.abs(dx)||Math.abs(z-v)>r+width/2+Math.abs(dz)) continue;
    const t=Math.min(1,Math.max(0,((x-u)*dx+(z-v)*dz)/(dx*dx+dz*dz)));
    if(Math.hypot(x-u-t*dx,z-v-t*dz)<r+width/2) return true;
  }
  return false;
}
function clear(x:number,z:number,r:number,tall:boolean) {
  return !(tall?tallKeepouts:protectedGround).some(b=>overlaps(x,z,r,b)) && !steps.some(b=>overlaps(x,z,r,b)) &&
    !walks.some(p=>nearWalk(x,z,r,p.points,p.width)) &&
    !plan.lanterns.some(([u,v])=>Math.hypot(x-u,z-v)<r+.39);
}

// Clipped azaleas and fern fronds bordering the walks. Save the tall,
// ragged silhouettes for the shoulders of the terrace, below its parapet.
function beds(low:Forms,ground:Heightfield,field?:GardenSeasons) {
  const r=new Rng(419),g=new Strokes(true,r),placed:V[]=[];
  function shrub(x:number,z:number,bank=false) {
    const size=r.range(.48,.79),reach=1.2*size;
    if(!clear(x,z,reach,bank) || placed.some(p=>Math.hypot(x-p.x,z-p.z)<(bank?.66:1.24))) return;
    if([plan.lake,plan.shallow].some(p=>Math.hypot((x-p.x)/p.rx,(z-p.z)/p.rz)<1.06)) return;
    if(Math.abs(x-plan.pagoda[0])<9.6&&Math.abs(z-plan.pagoda[1])<8.2) return;
    const p=new V(x,ground.height(x,z),z);
    placed.push(p);
    const frost=gardenWeight(field,x,z,3),warm=gardenWeight(field,x,z,1),pink=gardenWeight(field,x,z,2);
    const h=bank?r.range(.77,1.68):r.range(.22,.35);
    const leaf=warm>.5?r.pick(['#9d6023','#ba682c','#8c742b']):r.pick(['#477236','#406346','#729940']);
    g.pad(p,size,h,size,'#244833',9);
    for(let i=0;i<4;i++) {
      const a=i*1.57+x,q=p.clone().add(radial(a,size*.42,h*.62));
      g.pad(q,size*.55,h*.42,size*.5,leaf,6);
      if(frost>.5) g.pad(q.clone().add(new V(0,h*.28,0)),size*.47,.064,size*.38,snow,6);
      if(pink>.28) for(let j=0;j<4;j++) {
        const bud=q.clone().add(radial(j*1.57,.16,h*.29));
        g.pad(bud,.072,.056,.066,r.pick(tones.spring),4);
      }
    }
    for(let i=0;i<(bank?24:9);i++) {
      const a=2.4*i+x,tip=p.clone().add(radial(a,size*r.range(.73,1.14),h*r.range(.14,.72)));
      const stem=p.clone().lerp(tip,.53);stem.y+=h*.32;
      g.blade(stem,tip,a,.078,leaf);
      if(bank) for(let j=1;j<6;j++) {
        const base=stem.clone().lerp(tip,j*.15),b=a+(j%2?1:-1)*1.25;
        g.blade(base,base.clone().add(radial(b,.19-j*.017,-.07)),b,.045,'#659439');
      }
    }
  }
  for(const b of banks) for(let i=0;i<190;i++) shrub(r.range(b.x0,b.x1),r.range(b.z0,b.z1),true);
  for(const path of [plan.path,...plan.sidePaths]) for(let i=1;i<path.length;i++) {
    const [u,v]=path[i-1],dx=path[i][0]-u,dz=path[i][1]-v,len=Math.hypot(dx,dz);
    for(let j=.4;j<len;j+=r.range(1.15,2.32)) for(const side of [-1,1]) {
      const offset=side*((path===plan.path?plan.pathWide:plan.sidePathWide)/2+r.range(.85,1.97));
      shrub(u+(j*dx-offset*dz)/len,v+(j*dz+offset*dx)/len);
    }
  }
  // Group flowers at the feet of the cherries; let the reed beds break
  // into short stretches of open shoreline instead of tracing an ellipse.
  for(const places of Object.values(plan.trees)) for(const [x,z] of places) for(let i=0;i<11;i++) {
    const a=i*2.4,span=r.range(.73,3.6),u=x+span*Math.cos(a),v=z+span*Math.sin(a);
    const b=plan.bounds;
    if(u>b.x0+1&&u<b.x1-1&&v>b.z0+1&&v<b.z1-1) shrub(u,v);
  }
  low.litter(g.finish(),true);
  for(const pond of [plan.lake,plan.shallow]) for(let i=0;i<7;i++) for(let j=0;j<5;j++) {
    const a=i*.898+j*.052+r.range(-.014,.014),t=r.range(.93,1.04);
    const x=pond.x+pond.rx*t*Math.cos(a),z=pond.z+pond.rz*t*Math.sin(a);
    if(clear(x,z,.63,true)) low.litter(plantGeometry('reeds',j,true).scale(.72,r.range(.57,.96),.72).rotateY(a).translate(x,ground.height(x,z),z),true);
  }
}

// No decor twins or extra solids. Only the first batch casts shadows, and
// individual crowns and bamboo clumps retain the regular camera sight fade.
export function plantCourt(level:Level,ground:Heightfield,ink:Material,sight:Sight,root:Object3D,rubble:Mesh[],field?:GardenSeasons) {
  if(!courtStands(level)) return;
  const tall=new Forms(),low=new Forms(),r=new Rng(741);
  const foot=(x:number,z:number)=>new V(x,ground.height(x,z),z);
  for(const season of seasons) {
    const places=plan.trees[season];
    for(const s of level.solids) if(s.tag==='garden-tree-'+season) {
      const {min:a,max:b}=s.box;
      const i=places.findIndex(([x,z])=>Math.hypot(x-(a.x+b.x)/2,z-(a.z+b.z)/2)<.05);
      tall.markProp(()=>tall.litter(tree(s,season,i<0?s.id:i,field),true));
    }
  }
  if(!tall.props.length) return;
  function bamboo(roots:V[],season:Season,young:boolean) {
    const {x,z}=roots[0];
    tall.markProp(()=>tall.litter(clump(roots,r,season,gardenWeight(field,x,z,3),young),true));
  }
  const groups=new Map<number,{season:Season;roots:V[]}>();
  for(const cane of gardenBamboo()) {
    const {season,clump}=cane;
    let {x,z}=cane;
    // Train the young shoots between the east wall, the yard and descent B.
    if(season==='spring'&&z<open.z1) {
      x=Math.max(open.x1+.58,x);
      z=Math.min(z,plan.descents[1].at[1]-w-.56);
    }
    if(!clear(x,z,season==='spring'?.52:.94,true)) continue;
    if(!groups.has(clump)) groups.set(clump,{season,roots:[]});
    groups.get(clump)!.roots.push(foot(x,z));
  }
  for(const {season,roots} of groups.values()) bamboo(roots,season,season==='spring');
  for(const b of banks) for(let i=0;i<50;i++) {
    const x=r.range(b.x0,b.x1),z=r.range(b.z0,b.z1);
    if(clear(x,z,.69,true)) bamboo([foot(x-.13,z),foot(x+.13,z),foot(x,z+.13)],'summer',true);
  }
  beds(low,ground,field);
  for(const forms of [tall,low]) {
    const mesh=forms.mesh(ink);
    mesh.receiveShadow=true;
    if(forms===tall) {
      mesh.castShadow=true;
      sight.staticBatch(mesh,forms.props);
    } else {
      mesh.geometry.computeBoundingSphere();
      rubble.push(mesh);
    }
    root.add(mesh);
  }
}
