import { Vector3 } from 'three';
import type { Decor } from '../../core/contract';
import { Rng } from '../../core/math';
import type { Heightfield } from '../../core/terrain';
import type { WalkingPaths } from './paths';
import { Strokes } from './trees';

export const isShoot=(d:Decor)=>d.kind==='bamboo' && d.tag==='young-cane';
const radial=(a:number,r:number,h:number)=>new Vector3(Math.cos(a)*r,h,Math.sin(a)*r);

// A first-year cane has its own proportions. The adult spring's lowest
// branch alone would be taller than some of these entire shoots.
export function youngCane(d:Decor,field:Heightfield) {
  const r=new Rng(d.seed), g=new Strokes(true,r), {x,z}=d.pos;
  const height=6.8*d.scale, foot=new Vector3(x,field.height(x,z),z);
  const point=(t:number)=>foot.clone().add(radial(d.yaw,.108*t*t,t*height));
  const nodes=Math.round(2*height)+2;
  for(let i=0;i<nodes;i++) {
    const t=i/nodes, base=point(t), end=point((i+1)/nodes);
    const width=.045-.031*t;
    if(!i) base.y-=.15;
    g.stem(base,end,width,width-.031/nodes,'#809955');
    if(!i) continue;
    g.stem(base,base.clone().add(new Vector3(0,.011,0)),width+.004,width+.004,'#3a5036');
    if(t<.28) continue;
    const a=d.yaw+i*2.4, len=.29+.14*Math.sin(t*Math.PI);
    const tip=base.clone().add(radial(a,len,.19));
    g.stem(base,tip,.013,.005,'#506439',3);
    for(let j=0;j<7;j++) {
      const angle=a+(j%2?1:-1)*(1-j/7)*1.15;
      const root=base.clone().lerp(tip,.19+j*.13);
      const to=root.clone().add(radial(angle,r.range(.14,.25),r.range(-.19,.045)));
      g.blade(root,to,angle+Math.PI,r.range(.029,.046),r.pick(['#698042','#879f55','#adc078','#485e38']));
    }
  }
  return g.finish();
}

// Follow the planted edge in saved levels, including bends and gaps. Only
// drifts among the actual mixed understory, never a stripe across the path.
export function* mixedDrifts(decor:readonly Decor[],field:Heightfield,paths:WalkingPaths) {
  // Match the ford planting strip (plus the 9 m search halo for neighbours).
  // Other parts of the maze also contain shrubs beside adult bamboo.
  const inStrip=({pos:{x,z}}:Decor,pad=0)=>x>36-pad && x<92+pad && z>-227-pad && z< -203+pad;
  const cells=new Map<number,Decor[]>();
  const key=(x:number,z:number)=>Math.floor(x/9)+65536*Math.floor(z/9);
  for(const d of decor) {
    if(d.kind!=='bamboo' && !(d.kind==='blossom' && (d.tag==='sakura-trail'||d.tag==='sakura-wall'))) continue;
    if(!inStrip(d,9)) continue;
    const id=key(d.pos.x,d.pos.z);
    if(!cells.has(id)) cells.set(id,[]);
    cells.get(id)!.push(d);
  }
  for(const plant of decor) {
    if(!isShoot(plant) && !(plant.kind==='grass' && (plant.tag==='fern'||plant.tag==='shrub'))) continue;
    if(!inStrip(plant)) continue;
    const {x,z}=plant.pos;
    let bamboo=9, cherry=9;
    const id=key(x,z);
    for(let i=-1;i<=1;i++) for(let j=-1;j<=1;j++) {
      const cell=cells.get(id+i+65536*j);
      if(!cell) continue;
      for(const d of cell) {
        const distance=Math.sqrt((x-d.pos.x)**2+(z-d.pos.z)**2);
        if(d.kind==='bamboo') bamboo=Math.min(bamboo,distance);
        else cherry=Math.min(cherry,distance);
      }
    }
    if(cherry>=9 || bamboo>=9) continue;
    const chance=.10+.80*bamboo/Math.max(.01,bamboo+cherry);
    const r=new Rng(plant.seed^0x231a), g=new Strokes(true,r);
    const ground=(u:number,v:number)=>new Vector3(u,field.height(u,v)+.014,v);
    let count=0;
    for(let i=0;i<4;i++) {
      const angle=r.range(0,Math.PI*2), reach=r.range(.55,1.6);
      const cx=x+reach*Math.cos(angle), cz=z+reach*Math.sin(angle);
      const wind=r.range(-1.2,1.2);
      for(let j=0;j<11;j++) {
        const u=cx+r.range(-.64,.64), v=cz+r.range(-.35,.35);
        const petal=r.chance(chance), a=wind+r.range(-1.1,1.1);
        const size=petal?r.range(.04,.083):r.range(.085,.155);
        if(paths.overlaps(u,v,size+.035)) continue;
        const dx=size*Math.cos(a), dz=size*Math.sin(a);
        const tint=petal?r.pick(['#f1a2a3','#ffc0bf','#fff0de']):r.pick(['#ad8747','#87804c','#d2ad66']);
        // Unlike the two-sided tree shader the ground batch culls back faces.
        g.blade(ground(u-dx,v-dz),ground(u+dx,v+dz),a+Math.PI,size*(petal ? .79 : .24),tint);
        count++;
      }
    }
    if(count) yield {pos:plant.pos,geometry:g.finish()};
  }
}
