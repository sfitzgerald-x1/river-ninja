import * as T from 'three';
import type { TerrainData } from '../../core/contract';
import { bakeSnow, type SnowJob } from './furrow';

/** Clone only the forest rows, not the whole journey or any simulation buffers. */
function crop(data:TerrainData, bounds:T.Box2):TerrainData {
  const {cellSize,originX,originZ}=data;
  const left=Math.max(0,Math.floor((bounds.min.x-originX)/cellSize)-1);
  const top=Math.max(0,Math.floor((bounds.min.y-originZ)/cellSize)-1);
  const cols=Math.min(data.cols,Math.ceil((bounds.max.x-originX)/cellSize)+2)-left;
  const rows=Math.min(data.rows,Math.ceil((bounds.max.y-originZ)/cellSize)+2)-top;
  const heights=new Array<number>(cols*rows);
  for(let j=0;j<rows;j++) {
    const row=(top+j)*data.cols+left;
    for(let i=0;i<cols;i++) heights[j*cols+i]=data.heights[row+i];
  }
  return {cellSize,cols,rows,heights,originX:originX+left*cellSize,originZ:originZ+top*cellSize};
}

/** Keep the neutral texture and a zero draw range until the pressure and
 * geometry can change together. No second material or live texture. */
export function snowBanks(lines:SnowJob['lines'], plate:T.DataTexture, area:T.Box2,
  terrain:TerrainData, sun:SnowJob['sun'], {glades,clearings}:SnowJob['openings']) {
  const geometry=new T.BufferGeometry();
  geometry.setDrawRange(0,0);
  const {width,height,data}=plate.image;
  const job:SnowJob={lines,terrain:crop(terrain,area),width,height,ink:data as Uint8Array,
    bounds:[area.min.x,area.min.y,area.max.x,area.max.y],sun,openings:{glades,clearings}};
  const ready=new Promise<void>(resolve=>{
    let worker:Worker|undefined;
    let deadline:ReturnType<typeof setTimeout>|undefined;
    const stop=()=>{
      clearTimeout(deadline);
      worker?.terminate();worker=undefined;
      geometry.removeEventListener('dispose',stop);
      resolve();
    };
    const install=({ink,mesh}:ReturnType<typeof bakeSnow>)=>{
      if(mesh) {
        geometry.setAttribute('position',new T.BufferAttribute(mesh.position,3));
        geometry.setAttribute('normal',new T.BufferAttribute(mesh.normal,3));
        geometry.setAttribute('rise',new T.BufferAttribute(mesh.rise,1));
        geometry.setAttribute('coarse',new T.BufferAttribute(mesh.coarse,4));
        geometry.setIndex(new T.BufferAttribute(mesh.all,1));
        geometry.setDrawRange(0,mesh.all.length);
        geometry.boundingSphere=null;
      }
      plate.image.data=ink;
      plate.needsUpdate=true;
      stop();
    };
    const fallback=()=>install(bakeSnow(job));
    if(typeof Worker==='undefined') return fallback();
    try {
      worker=new Worker(new URL('./furrow.worker.ts',import.meta.url),{type:'module'});
      geometry.addEventListener('dispose',stop);
      worker.onmessage=({data}:MessageEvent<ReturnType<typeof bakeSnow>>)=>{if(worker) install(data);};
      worker.onerror=e=>{e.preventDefault();if(worker) fallback();};
      worker.onmessageerror=()=>{if(worker) fallback();};
      // The preview still owns its bytes. Only transfer on the way back.
      deadline=setTimeout(fallback,8000);
      worker.postMessage(job);
    } catch { fallback(); }
  });
  return {geometry,ready};
}
