import { bakeSnow, type SnowJob } from './furrow';

self.onmessage=({data}:MessageEvent<SnowJob>)=>{
  const result=bakeSnow(data);
  const {ink,mesh}=result;
  const transfer:Transferable[]=[ink.buffer];
  if(mesh) transfer.push(mesh.position.buffer,mesh.normal.buffer,mesh.rise.buffer,mesh.coarse.buffer,mesh.all.buffer);
  self.postMessage(result,{transfer});
};
