import * as T from 'three';
import type { Level } from '../../core/contract';
import { Rng } from '../../core/math';
import { snowAt } from '../../core/snow';
import type { Heightfield } from '../../core/terrain';
import type { Scarp } from './escarpment';
import type { WalkingPaths } from './paths';
import { Strokes } from './trees';

/** A diffuse canopy print on the heightfield, before the path and snow
 * washes. Overlapping crowns blend into ochre litter even on a flat pad.
 * Alpha is the strength of the court/approach treatment, not a season. */
export function canopyPrint(level:Level) {
  const {terrain:{cols,rows,originX,originZ,cellSize:c}}=level;
  const paint=new Float32Array(cols*rows*4);
  function dab(x:number,z:number,r:number,channel:number,weight:number) {
    const u=(x-originX)/c,v=(z-originZ)/c,d=r/c;
    for(let j=Math.max(0,Math.ceil(v-d));j<=Math.min(rows-1,v+d);j++) {
      for(let i=Math.max(0,Math.ceil(u-d));i<=Math.min(cols-1,u+d);i++) {
        const f=1-((i-u)**2+(j-v)**2)/(d*d);
        if(f<=0) continue;
        const k=(j*cols+i)*4+channel;
        if(channel===3) paint[k]=Math.max(paint[k],Math.min(1,weight*f*f));
        else paint[k]+=weight*f*f;
      }
    }
  }
  for(const s of level.solids) if(s.tag==='temple-wall') {
    const {min:a,max:b}=s.box;
    // The outer wash reaches the next terrace at half pressure.
    dab((a.x+b.x)*.5,(a.z+b.z)*.5,93,3,1.58);
  }
  for(const {kind,tag,pos,scale} of level.decor) {
    if(kind!=='maple' && kind!=='blossom' && kind!=='pine' && kind!=='bamboo') continue;
    const autumn=kind==='maple' && !tag?.split(' ').includes('summer');
    const channel=autumn ? 0 : kind==='blossom' ? 2 : 1;
    // A bank of low maple scrub should tint the nearby soil without
    // overwhelming a tall summer or blossom canopy on the next shelf.
    if(kind==='bamboo') dab(pos.x,pos.z,9,channel,.075);
    else if(tag==='shrub') dab(pos.x,pos.z,14,channel,.24);
    else dab(pos.x,pos.z,26,channel,Math.min(2,scale));
  }
  return (x:number,z:number)=>{
    const u=T.MathUtils.clamp((x-originX)/c,0,cols-1),v=T.MathUtils.clamp((z-originZ)/c,0,rows-1);
    const i=Math.min(cols-2,Math.floor(u)),j=Math.min(rows-2,Math.floor(v));
    const k=4*(i+j*cols), a=u-i,b=v-j;
    const read=(index:number)=>(paint[index]*(1-a)+paint[index+4]*a)*(1-b)+
      (paint[index+cols*4]*(1-a)+paint[index+cols*4+4]*a)*b;
    const red=read(k),green=read(k+1),rose=read(k+2),norm=1/(red+green+rose+.35);
    return {red:red*norm,green:green*norm,rose:rose*norm,weight:read(k+3)};
  };
}

export function courtWash(level:Level,geometry:T.BufferGeometry) {
  const at=canopyPrint(level), p=geometry.attributes.position;
  const colors=new Uint8ClampedArray(p.count*4);
  for(let i=0;i<p.count;i++) {
    const {red,green,rose,weight}=at(p.getX(i),p.getZ(i));
    colors[i*4]=red*255; colors[i*4+1]=green*255; colors[i*4+2]=rose*255; colors[i*4+3]=weight*255;
  }
  geometry.setAttribute('canopy',new T.Uint8BufferAttribute(new Uint8Array(colors.buffer),4,true));
  return at;
}

/** Root each clump on the dry side of the lip or just clear of the sill.
 * No vines across the climb faces, no roots in the gate or on the paving. */
export function undergrowth(level:Level,ground:Heightfield,paths:WalkingPaths,scarps:Scarp[],at:ReturnType<typeof canopyPrint>) {
  const patches:{x:number;y:number;z:number;leaves:T.BufferGeometry;tall:boolean}[]=[];
  // Do not grow snowy wall ferns through the boards of the enclosed hall.
  const openings=level.forts.flatMap(f=>[...(f.gate?[f.gate]:[]),...(f.seal??[])]);
  for(const zone of level.zones) if(zone.kind==='climb') openings.push(zone.box);
  for(const s of level.solids) if(s.tag==='temple-hall'||s.tag==='stairs'||s.climbable||s.tag?.startsWith('gate')||s.tag==='seal'||s.tag==='runnable') openings.push(s.box);
  const blocked=(x:number,z:number,pad:number)=>paths.overlaps(x,z,pad)||
    openings.some(({min,max})=>x>=min.x-pad&&x<=max.x+pad&&z>=min.z-pad&&z<=max.z+pad);
  function patch(x:number,z:number,nx:number,nz:number,r:Rng,lip:boolean) {
    // The fan reaches .66 m laterally plus .79 m from each stem.
    if(blocked(x,z,1.56)) return;
    const y=ground.height(x,z);
    if(!lip && ground.normal(x,z).y<.73) return;
    const season=at(x,z), ink=new Strokes(false,r);
    const snow=r.next()<snowAt(level,y);
    const hues=snow ? ['#728479','#b3bfaa','#657055'] : season.red>.35 ? ['#ac471f','#ba7024','#7d411e','#788045'] : ['#516432','#8c9b43','#647a35','#485938'];
    const wide=r.range(.73,1.23), height=wide*(lip?1.45:.8);
    let tall=false;
    for(let j=0;j<3;j++) {
      const side=r.range(-.53,.53)*wide;
      const u=x+nz*side,v=z-nx*side,h=ground.height(u,v);
      if(Math.abs(h-y)>.28) continue;
      const root=new T.Vector3(u,h-.025,v);
      for(let k=0;k<8;k++) {
        const a=r.range(-1.55,1.55)+Math.atan2(nz,nx),d=wide*r.range(.18,.64);
        const tip=new T.Vector3(u+Math.cos(a)*d,h+height*r.range(.27,.91)-.16*d,v+Math.sin(a)*d);
        // Measure each upright frond from the terrain at its own stem.
        // Neither the buried 25 mm nor a rise across the fan blocks sight.
        if(lip && tip.y-h>1.05) tall=true;
        ink.ivy(root,tip,a,d*r.range(.105,.28),r.pick(hues));
      }
      if(lip) {
        const drop=r.range(.25,1.62);
        for(let k=0;k<4;k++) {
          const t=k/4;
          const end=new T.Vector3(u+nx*(.22+.55*t),h+.11-drop*t*t,v+nz*(.22+.55*t));
          ink.ivy(root,end,Math.atan2(nz,nx),r.range(.083,.154),r.pick(hues));
        }
      }
    }
    // Small fans of shed leaves on the walk side of the foundation.
    if(!lip&&!snow) for(let j=0;j<19;j++) {
      const side=r.range(-1.13,1.13), out=.18+r.next()**2*1.73;
      const u=x+nz*side+nx*out,v=z-nx*side+nz*out;
      if(blocked(u,v,.24)||ground.normal(u,v).y<.97) continue;
      const angle=r.range(0,6.28), size=r.range(.08,.22);
      const tipX=u+Math.cos(angle)*size,tipZ=v+Math.sin(angle)*size;
      const h=ground.height(u,v),h2=ground.height(tipX,tipZ);
      if(Math.abs(h-y)>.16||Math.abs(h-h2)>.035) continue;
      ink.blade(new T.Vector3(u,h+.008,v),new T.Vector3(tipX,h2+.013,tipZ),angle,size*.35,
        r.pick(season.red>.35?['#b75a20','#e09132','#863613']:['#89743a','#bb8f3c','#888349']));
    }
    const leaves=ink.finish();
    // Only tall lip fans interrupt the chase ray. A hanging strand below
    // the root or the slope between two stems is not extra plant height.
    if(leaves.index!.count) {
      leaves.computeBoundingBox();
      patches.push({x,y,z,leaves,tall});
    }
  }
  for(const s of level.solids) {
    if(s.tag!=='temple-wall') continue;
    const {min,max}=s.box,w=max.x-min.x,d=max.z-min.z,span=Math.max(w,d);
    if(span<2.4||Math.min(w,d)>1.25||max.y-min.y<1.7) continue;
    const r=new Rng(s.id^0x7879);
    for(const side of [-1,1]) for(let i=.85;i<span-.7;i+=r.range(1.36,3.45)) {
      const off=r.range(.18,.44)*side;
      const x=w>d ? min.x+i : (side<0?min.x:max.x)+off;
      const z=w>d ? (side<0?min.z:max.z)+off : min.z+i;
      if(max.y-ground.height(x,z)<1.45) continue;
      patch(x,z,w>d?0:side,w>d?side:0,r,false);
    }
  }
  for(const {x,z,nx,nz,seed} of scarps) {
    const r=new Rng(seed^0x788);
    if(!r.chance(.76)) continue;
    const step=ground.data.cellSize+.14;
    patch(x-nx*step,z-nz*step,nx,nz,r,true);
  }
  return patches;
}
