import { MathUtils, Vector3 as V, type BufferAttribute, type Scene } from 'three';
import { Rng } from '../../core/math';
import type { CharacterView } from '../../core/contract';
import type { Heightfield } from '../../core/terrain';
import { GARDEN_PLAN as plan } from '../../world/journey/palace/gardenPlan';
import { gardenBamboo } from '../../world/journey/palace/gardenPartsData';
import { forestScarf } from '../ink/forest';
import { CaneMotion } from './caneMotion';
import type { GardenShake } from './gardenShake';
import { fern } from './gardenMoss';
import { clearings } from './gardenClearings';
import type { Forms } from './forms';
import { Strokes } from './trees';

const polar=(a:number,r:number,y:number)=>new V(Math.cos(a)*r,y,Math.sin(a)*r);
const leaf=['#456327','#668d36','#91af48','#a1be5a'];
const {up,floor,down}=plan.terrace;
const canopyClearings=[...clearings,plan.open,plan.duel,plan.avenue,up,floor,down];

function shoot(root:V,r:Rng,height:number) {
  const g=new Strokes(true,r),azimuth=r.range(0,6.28), lean=Math.min(1.08,r.range(.045,.19)*height);
  const width=r.range(.046,.085), ink=r.pick(['#819842','#95ad4b','#56752d']);
  const at=(t:number)=>root.clone().add(polar(azimuth,lean*t,t*height));
  // One continuous tapered culm. Only the ink rings need separate
  // sections; the silhouette between them is straight at either distance.
  g.stem(at(-.13/height),at(1),width,width*.42,ink,5);
  const count=Math.ceil(height/.93);
  for(let j=1;j<count;j++) {
    const t=j/count, p=at(t), w=width*(1-.58*t);
    g.stem(p,at(t+.012/height),w*1.19,w*1.16,'#364c29',4);
    if(height<1.4) {
      for(let k=0;k<9;k++) {
        const a=azimuth+2.4*k;
        g.blade(p,p.clone().add(polar(a,.43,r.range(.14,.58))),a,.071,leaf[k%4]);
      }
      continue;
    }
    if(p.y-root.y<2.22) continue;
    const a=azimuth+2.4*j, tip=p.clone().add(polar(a,r.range(.71,1.06),r.range(.19,.48)));
    g.stem(p,tip,.013,.005,'#536131',3);
    for(let k=0;k<8;k++) {
      const b=a+(k%2?1:-1)*r.range(.31,1.17), from=p.clone().lerp(tip,.34+k*.094);
      g.blade(from,from.clone().add(polar(b,r.range(.37,.71),r.range(-.51,.04))),b,r.range(.062,.091),leaf[(j+k)%4]);
    }
  }
  const shape=g.finish(),v=shape.attributes.position;
  // Compress the fan as a unit at stair and gate openings. Never let a
  // clear root grow into a passage overhead or across a landing.
  const {bounds}=plan;
  const margin=Math.min(root.x-bounds.x0,bounds.x1-root.x,root.z-bounds.z0,bounds.z1-root.z)-2;
  let scale=1;
  if(margin>0 && margin<3 && height>1.4) for(let i=0;i<v.count;i++) {
    const reach=Math.max(Math.abs(v.getX(i)-root.x),Math.abs(v.getZ(i)-root.z));
    if(reach>margin) scale=Math.min(scale,.98*margin/reach);
  }
  for(const b of canopyClearings) {
    if(root.x<b.x0-3||root.x>b.x1+3||root.z<b.z0-3||root.z>b.z1+3) continue;
    // A root already inside a rectangle cannot be brought outside by
    // shortening the fan. In production clear() excludes these roots.
    if(root.x>=b.x0&&root.x<=b.x1&&root.z>=b.z0&&root.z<=b.z1) continue;
    for(let i=0;i<v.count;i++) {
      const x=v.getX(i)-root.x,z=v.getZ(i)-root.z;
      const tx=x>0?(b.x0-root.x)/x:x<0?(b.x1-root.x)/x:0;
      const tz=z>0?(b.z0-root.z)/z:z<0?(b.z1-root.z)/z:0;
      if(root.x+x*scale>b.x0&&root.x+x*scale<b.x1&&root.z+z*scale>b.z0&&root.z+z*scale<b.z1)
        scale=Math.min(scale,.98*Math.max(tx,tz));
    }
  }
  if(scale<1) shape.translate(-root.x,0,-root.z).scale(scale,1,scale).translate(root.x,0,root.z);
  return {g:shape,axis:polar(azimuth,scale*lean/height,0)};
}

/** Keep the profiles, sight fades and existing two draws. Only moving stalks
 * need a position upload. The shaft springs part for the body AND the scarf. */
export function summerCanes(ground:Heightfield,tall:Forms,low:Forms,clear:(x:number,z:number,r:number,tall:boolean)=>boolean,shake?:GardenShake) {
  const sprays:{root:V;start:number;end:number}[]=[];
  const r=new Rng(138), roots:number[]=[],foot=new Strokes(true,r),seen=new Set<number>();
  const spans:{start:number;end:number;axis:V;height:number;rest:Float32Array}[]=[];
  for(const {x,z,season,clump} of gardenBamboo()) {
    if(season!=='summer'||!clear(x,z,.62,true)) continue;
    // Short bamboo at the foot of the wall, never a screen across it.
    const b=plan.bounds,edge=Math.min(x-b.x0,b.x1-x,z-b.z0,b.z1-z);
    const p=new V(x,ground.height(x,z),z),h=edge<2.36?1.18:r.range(4.4,8.7),{g,axis}=shoot(p,r,h);
    roots.push(x,p.y,z,r.next());
    tall.markProp(()=>tall.litter(g,true));
    const {start,end}=tall.props[tall.props.length-1];
    spans.push({start,end,axis,height:h,rest:g.attributes.position.array as Float32Array});
    shake?.add(p,start,end,'cane',h);
    if(seen.has(clump)) continue;
    seen.add(clump);
    // The 96 loose sites share the stream's fern budget. Reserve the
    // full fronds for the bank; here use a low spray of narrow leaves.
    for(let i=0;i<2;i++) {
      const a=clump+i*2.4, f=p.clone().add(polar(a,r.range(.28,.84),0));
      if(!clear(f.x,f.z,.91,false)) continue;
      f.y=ground.height(f.x,f.z);
      const first=foot.vertexCount;
      for(let k=0;k<9;k++) {
        const dir=a+2.4*k;
        foot.blade(f,f.clone().add(polar(dir,r.range(.2,.5),r.range(.12,.39))),dir,.067,leaf[k%4]);
      }
      if(shake) sprays.push({root:f,start:first,end:foot.vertexCount});
      if(i%2) continue;
      const stone=new Strokes(false,r),radius=r.range(.18,.34);
      stone.stem(f.clone().setY(f.y-.1),f.clone().add(polar(a,.052,.048)),radius,.73*radius,'#515852',6);
      stone.stem(f.clone().add(polar(a,.052,.054)),f.clone().add(polar(a,.067,.079)),radius*.7,radius*.5,'#788e36',5);
      low.litter(stone.finish(),true);
    }
  }
  if(!spans.length) return;
  for(const {root,start,end} of sprays) shake?.add(root,low.vertexCount+start,low.vertexCount+end,'bush');
  low.litter(foot.finish(),true);
  // The clearings enclose whole bends, not just the water line. Walk out
  // to the first dry shoulder; never bypass path or landing exclusions.
  const {line,wide,bridge,trunk,crossings}=plan.border;
  const fringe=new Strokes(true,r),patches=5, mouth=plan.stream.line[plan.stream.line.length-1][0];
  for(let k=1;k<line.length;k++) {
    const [u,v]=line[k-1],[x,z]=line[k];
    for(const sign of [-1,1]) for(let j=0;j<patches;j++) {
      const t=(j+r.next())/patches, a=u+(x-u)*t;
      if(a>bridge.x0-.9&&a<bridge.x1+.9||a>trunk.to[0]-1&&a<trunk.from[0]+1||
        crossings.some(c=>Math.abs(a-c.from[0])<1.45)||sign<0&&Math.abs(a-mouth)<plan.stream.wide/2+.9) continue;
      let b=v+(z-v)*t+sign*(wide*.5+r.range(.65,1.04));
      for(let s=0;s<8&&!clear(a,b,.91,true);s++) b+=sign*.25;
      if(!clear(a,b,.91,true)) continue;
      const root=new V(a,ground.height(a,b)-.04,b);
      fern(fringe,root,r.range(.71,.93));
      for(let i=0;i<15;i++) {
        const w=i*2.4, toe=root.clone().add(polar(w,r.range(.02,.25),-.05));
        const end=toe.clone().add(polar(w,r.range(.09,.29),r.range(.29,.54)));
        fringe.blade(toe,end,w,.041,leaf[i%4]);
      }
    }
  }
  low.litter(fringe.finish(),true);
  const motion=new CaneMotion(new Float32Array(roots),'garden'),last=new Float32Array(roots.length);
  last.set(motion.offset.array);
  return (pos:BufferAttribute,eye:V,dt:number,actors?:readonly CharacterView[],scene?:Scene)=>{
    const offset=motion.offset,version=offset.version;
    motion.update(actors?.find(a=>a.kind==='player'),scene&&forestScarf.get(scene),dt,actors,eye);
    if(version===offset.version) return;
    const next=offset.array;
    let begin=Infinity,finish=0;
    for(let i=0;i<spans.length;i++) {
      const j=i*4,dx=next[j],dz=next[j+1],width=next[j+2],lean=next[j+3];
      if(dx===last[j]&&dz===last[j+1]&&width===last[j+2]&&lean===last[j+3]) continue;
      const {start,end,rest,height,axis}=spans[i];
      for(let k=start,l=0;k<end;k++,l+=3) {
        const rise=rest[l+1]-roots[j+1],slope=MathUtils.clamp(rise/.48,0,1);
        const flex=slope*(1+.11*Math.sin(Math.PI*rise/height));
        const x=rest[l]-roots[j]-axis.x*rise,z=rest[l+2]-roots[j+2]-axis.z*rise;
        const fold=Math.min(1,width/Math.max(.01,Math.hypot(x,z)))-1;
        const straighten=(lean-1)*Math.max(0,rise);
        pos.setXYZ(k,rest[l]+x*fold+axis.x*straighten+dx*flex,rest[l+1],rest[l+2]+z*fold+axis.z*straighten+dz*flex);
      }
      begin=Math.min(begin,3*start);finish=Math.max(finish,3*end);
    }
    for(const range of pos.updateRanges) {
      begin=Math.min(begin,range.start);finish=Math.max(finish,range.start+range.count);
    }
    pos.clearUpdateRanges();pos.addUpdateRange(begin,finish-begin);
    last.set(next);pos.needsUpdate=true;
  };
}
