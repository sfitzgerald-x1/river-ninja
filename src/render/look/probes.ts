import * as T from 'three';
import type {Level} from '../../core/contract';

// Each wet grid node sees a small cylindrical panorama. Two guard columns
// let bilinear filtering cross due east without reading the next node.
const azimuths=40, rows=12;
export function bakeBanks(level:Level,probes:boolean){
  if(!level.terrain) return;
  const frozen=level.terrain.paint?.includes(5);
  if(!level.rivers?.length && !frozen) return;
  const {originX:x0,originZ:z0,cols,rows:nz,cellSize,heights}=level.terrain;
  const pitch=Math.max(.6,cols*cellSize/1024,nz*cellSize/2560);
  const w=Math.ceil(cols*cellSize/pitch), h=Math.ceil(nz*cellSize/pitch);
  const spacing=Math.max(8,w*pitch/92,h*pitch/190);
  const nx=Math.ceil(w*pitch/spacing)+1,ny=Math.ceil(h*pitch/spacing)+1;
  const water=new Uint8Array(w*h*4);
  const surface=new Float32Array(nx*ny).fill(-Infinity);
  const nearest=new Float32Array(nx*ny).fill(Infinity);
  const origin=new Int32Array(nx*ny);
  function mark(x:number,z:number,y:number,amount:number){
    const k=4*(z*w+x);
    if(amount<=water[k+2]) return;
    const bits=T.MathUtils.clamp(Math.round((y+64)*256),0,65535);
    water[k]=bits>>8;water[k+1]=bits&255;water[k+2]=amount;water[k+3]=255;
    if(!probes) return;
    // Move inland corners onto water so silhouettes don't start inside a hill.
    const gx=(x+.5)*pitch/spacing,gz=(z+.5)*pitch/spacing;
    for(let n=0;n<4;n++){
      const i=Math.floor(gx)+(n&1),l=Math.floor(gz)+(n>>1),id=l*nx+i;
      const d=(i-gx)**2+(l-gz)**2+(amount===255?0:.15);
      if(d<nearest[id]){nearest[id]=d;surface[id]=y;origin[id]=z*w+x;}
    }
  }
  // Rasterise the actual half-width, interpolated elevation and a 1.7 m
  // fringe. Avoid connecting the upper and lower pools across a drop.
  for(const river of level.rivers??[]) for(let j=1;j<river.points.length;j++){
    const a=river.points[j-1],b=river.points[j];
    const dx=b.x-a.x,dz=b.y-a.y,len=Math.hypot(dx,dz);
    if(!len) continue;
    const r0=river.widths[j-1]/2,r1=river.widths[j]/2;
    const y0=river.surfaceY[j-1],y1=river.surfaceY[j];
    const margin=Math.max(r0,r1)+2;
    const left=Math.max(0,Math.floor((Math.min(a.x,b.x)-margin-x0)/pitch));
    const right=Math.min(w-1,Math.ceil((Math.max(a.x,b.x)+margin-x0)/pitch));
    const top=Math.max(0,Math.floor((Math.min(a.y,b.y)-margin-z0)/pitch));
    const bottom=Math.min(h-1,Math.ceil((Math.max(a.y,b.y)+margin-z0)/pitch));
    for(let z=top;z<=bottom;z++) for(let x=left;x<=right;x++){
      const u=x0+(x+.5)*pitch-a.x,v=z0+(z+.5)*pitch-a.y;
      const t=T.MathUtils.clamp((u*dx+v*dz)/(len*len),0,1);
      const edge=Math.sqrt((u-t*dx)**2+(v-t*dz)**2)-r0-t*(r1-r0);
      if(edge>=1.7) continue;
      mark(x,z,y0+t*(y1-y0),Math.round(255*(1-T.MathUtils.smoothstep(edge,.05,1.7))));
    }
  }
  function vertex(i:number,j:number){
    return Math.min(nz-1,Math.round((j+.5)*pitch/cellSize))*cols+
      Math.min(cols-1,Math.round((i+.5)*pitch/cellSize));
  }
  // The frozen garden is painted terrain. Leave its cracks visible.
  if(frozen) for(let j=0;j<h;j++) for(let i=0;i<w;i++){
    const k=vertex(i,j);
    if(level.terrain.paint![k]===5) mark(i,j,heights[k],95);
  }
  const shore=new T.DataTexture(water,w,h);
  shore.minFilter=shore.magFilter=T.LinearFilter;
  shore.needsUpdate=true;
  const bounds=new T.Vector4(x0,z0,1/(w*pitch),1/(h*pitch));
  if(!probes) return {shore,bounds,spacing,atlas:undefined};

  // A temporary height/ink buffer gives all probes the same static banks.
  // No actors, VFX, sky cards or reflective surfaces enter the bake.
  const high=new Float32Array(w*h),ink=new Uint32Array(w*h);
  for(let j=0;j<h;j++) for(let i=0;i<w;i++){
    const id=j*w+i;
    high[id]=heights[vertex(i,j)]??0;
    ink[id]=0x34464b;
  }
  function stamp(x:number,z:number,y:number,rx:number,rz:number,color:number,crown=0){
    const a=(x-x0)/pitch,b=(z-z0)/pitch,r=Math.max(.72,rx/pitch),s=Math.max(.72,rz/pitch);
    for(let j=Math.max(0,Math.floor(b-s));j<Math.min(h,b+s);j++)
      for(let i=Math.max(0,Math.floor(a-r));i<Math.min(w,a+r);i++){
        const fall=crown?((i+.5-a)/r)**2+((j+.5-b)/s)**2:0;
        if(fall>1) continue;
        const id=j*w+i,top=y-crown*fall;
        if(top>high[id]){high[id]=top;ink[id]=color;}
      }
  }
  for(const {box:{min,max},material,tag} of level.solids){
    if(tag?.includes('bridge')||material==='vine') continue;
    stamp((min.x+max.x)/2,(min.z+max.z)/2,max.y,(max.x-min.x)/2,(max.z-min.z)/2,
      material==='roof'?0x111d2b:material==='wood'?0x271d1c:material==='plaster'?0xa7b8bd:0x374453);
  }
  for(const {pos,kind,scale:s} of level.decor){
    if(kind!=='maple' && kind!=='pine' && kind!=='blossom' && kind!=='bamboo') continue;
    const r=(kind==='bamboo'?.45:kind==='pine'?1.6:2.6)*s;
    stamp(pos.x,pos.z,pos.y+(kind==='pine'?10:7)*s,r,r,
      kind==='blossom'?0x965057:kind==='maple'?0x863315:0x112c25,3*s);
  }
  const width=nx*(azimuths+2),pixels=new Uint8Array(width*ny*rows*4);
  for(let id=0;id<surface.length;id++){
    if(!Number.isFinite(surface[id])) continue;
    const gx=id%nx,gz=Math.floor(id/nx),y=surface[id]+.16;
    const x=(origin[id]%w+.5)*pitch,z=(Math.floor(origin[id]/w)+.5)*pitch;
    for(let a=-1;a<=azimuths;a++){
      const angle=((a+azimuths)%azimuths)*2*Math.PI/azimuths,dx=Math.cos(angle),dz=Math.sin(angle);
      let row=0;
      const paint=(end:number,color:number)=>{
        while(row<end){
          const k=4*((gz*rows+row++)*width+gx*(azimuths+2)+a+1);
          pixels[k]=color>>16;pixels[k+1]=(color>>8)&255;pixels[k+2]=color&255;pixels[k+3]=255;
        }
      };
      for(let d=1.5;d<54 && row<rows;d+=.68+d*.065){
        const i=Math.floor((x+dx*d)/pitch),j=Math.floor((z+dz*d)/pitch);
        if(i<0||j<0||i>=w||j>=h) break;
        const k=j*w+i;
        paint(Math.min(rows,Math.round((high[k]-y)*rows/d)),ink[k]);
      }
      paint(rows,0xb5cfe3);
    }
  }
  const atlas=new T.DataTexture(pixels,width,ny*rows);
  atlas.minFilter=atlas.magFilter=T.LinearFilter;
  atlas.needsUpdate=true;
  return {shore,bounds,spacing,atlas};
}
