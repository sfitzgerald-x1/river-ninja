import * as T from 'three';
import type {Level} from '../../core/contract';

// One immutable field instead of re-ranking lamps or drawing decals each frame.
// R contact, G projected shade, B lamp flux, A emitter height or unlit bank wetness.
export function groundField(level:Level,sun:T.Vector3,bounds:T.Vector4){
  const {originX,originZ,cols,rows,cellSize}=level.terrain;
  const density=Math.min(4,4096/(cellSize*Math.max(cols,rows)));
  const w=Math.ceil(cols*cellSize*density), h=Math.ceil(rows*cellSize*density);
  bounds.set(originX,originZ,density/w,density/h);
  const bytes=new Uint8Array(w*h*4);
  function dab(x:number,z:number,r:number,channel:number,strength:number,y=0){
    const cx=(x-originX)*density-.5,cz=(z-originZ)*density-.5, radius=Math.max(1.35,r*density);
    for(let j=Math.max(0,Math.ceil(cz-radius));j<=Math.min(h-1,cz+radius);j++){
      for(let i=Math.max(0,Math.ceil(cx-radius));i<=Math.min(w-1,cx+radius);i++){
        const f=1-((i-cx)**2+(j-cz)**2)/(radius*radius);
        const k=(j*w+i)*4+channel,v=255*strength*f*f;
        if(f>0 && v>bytes[k] && (channel!==3||bytes[k-1]===0)){
          bytes[k]=Math.min(255,v);
          if(channel===2) bytes[k+1]=T.MathUtils.clamp(Math.round(y*2+20),0,255);
        }
      }
    }
  }
  for(const {kind,pos,scale,tag} of level.decor){
    const {x,y,z}=pos;
    const fire=kind==='campfire',lamp=kind==='lantern'||kind==='stoneLantern';
    const tree=kind==='pine'||kind==='maple'||kind==='blossom';
    if(!fire&&!lamp&&!tree&&kind!=='rock'&&kind!=='bamboo') continue;
    const r=T.MathUtils.clamp(scale*(tree?1.3:kind==='bamboo'?.31:.91),.3,2.6);
    dab(x,z,r,0,1);
    const reach=Math.min(9,(tree?6:lamp?3.7:1.6)*scale);
    for(let d=0;d<reach;d+=.48*r)
      dab(x-d*sun.x,z-d*sun.z,r*(.63+.6*d/reach),1,.87*(1-d/reach));
    if(tree) dab(x-4*sun.x,z-4*sun.z,3*r,1,.72);
    if(fire||lamp && tag!=='forest-lantern' && tag!=='forest-lantern-dark' && tag!=='ronin'){
      dab(x,z,fire?6:3.6,2,fire?1:.82,y+(fire?.65:1.59*scale));
    }
  }
  for(const {tag,box:{min,max}} of level.solids){
    if(tag==='wood-bridge-lamp'){
      // Timber bridge lantern centre, .23 m above the .72 m cap base.
      dab((min.x+max.x)*.5,(min.z+max.z)*.5,3.6,2,.82,max.y-.49);
      continue;
    }
    const stone=tag==='haka'||tag==='mourners-grave'||tag==='mourners-headstone';
    if(tag!=='cemetery-lantern' && tag!=='toro' && tag!=='trunk' && !stone) continue;
    const x=(min.x+max.x)*.5,z=(min.z+max.z)*.5;
    dab(x,z,T.MathUtils.clamp(Math.max(max.x-min.x,max.z-min.z),.65,2.5),0,1);
    if(stone){
      // The foot is buried. Keep the cast stroke close to the upright.
      const length=T.MathUtils.clamp((max.y-min.y-.4)/Math.max(.2,sun.y),.6,3.4);
      for(let d=0;d<length;d+=.18)
        dab(x-d*sun.x,z-d*sun.z,.42+.14*d,1,.94*(1-d/length));
    }
    if(tag==='cemetery-lantern'||tag==='toro') dab(x,z,3.45,2,.87,min.y+1.25);
  }
  for(const river of level.rivers){
    for(let k=1;k<river.points.length;k++){
      const a=river.points[k-1],b=river.points[k];
      const count=Math.ceil(Math.hypot(b.x-a.x,b.y-a.y));
      for(let i=0;i<count;i++){
        const t=i/count;
        const radius=T.MathUtils.lerp(river.widths[k-1],river.widths[k],t)*.5+4;
        dab(a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t,radius,3,1);
      }
    }
  }
  const map=new T.DataTexture(bytes,w,h);
  map.generateMipmaps=true;
  return map;
}
