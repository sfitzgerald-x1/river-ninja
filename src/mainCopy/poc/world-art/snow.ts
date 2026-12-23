import type { Level } from '../../core/contract';
import { box3, Rng } from '../../core/math';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { portalPosts } from '../../render/world/portal';

/** Lift the same pass through the actual snow line. Never move the band
 * with the camera: the roof, tree tips and path each see their own height. */
export function snowStudy(height: number): Level {
  const level=makeTestLevel(), rng=new Rng(3826);
  level.solids=[]; level.zones=[]; level.rivers=[]; level.forts=[]; level.decor=[];
  level.backdrop.snow={line:47,full:61}; level.backdrop.fog=.017;
  level.terrain=terrainFromFn(-48,-18,1,97,89,(x,z)=>{
    const flank=Math.max(0,Math.abs(x)-8), bank=Math.max(0,-x-3.8);
    return height+.047*Math.min(20,z)+.21*Math.sin(x*.36+z*.44)+
      flank*(.63+.34*Math.sin(z*.23)) + Math.min(5,bank*1.4)*Math.max(0,1-((z-7)/8)**2);
  });
  const field=new Heightfield(level.terrain);
  level.terrain.paint=level.terrain.heights.map((_,i)=>i%97<44 ? 2 : 1);
  const at=(x:number,z:number)=>({x,y:field.height(x,z),z});
  level.paths=[{id:'rise',surface:'earth',main:true,width:3.65,points:[at(1,-14),at(0,1),at(-.8,6),at(0,12),at(0,16)]},
    {id:'court',surface:'stone',main:true,width:8,points:[at(0,16),at(0,22)]}];
  const gate={id:1,seed:1,kind:'torii' as const,pos:at(0,12),yaw:0,scale:1};
  level.decor.push(gate);
  for(const post of portalPosts(gate,field)) level.solids.push({...post,id:level.solids.length+1});
  level.solids.push({id:3,material:'wood',tag:'temple-hall',box:box3(-4.8,height+.54,22,5.8,height+5.7,29)});
  for(const side of [-1,1]) {
    const x=side*3.15, z=side===1?6:9.5, y=field.height(x,z);
    level.solids.push({id:5+side,material:'stone',tag:'toro',shape:'cylinder',box:box3(x-.22,y-.5,z-.22,x+.22,y+2,z+.22)},
      {id:8+side,material:'stone',tag:'temple-wall',box:box3(side*5-.32,height,14,side*5+.32,height+2.5,22)});
    for(let i=0;i<94;i++) {
      const cane=i%3!==0, scale=rng.range(.83,1.46), r=(cane?.08:.28)*scale;
      const pos=at(side*rng.range(cane?4.9:7,22),rng.range(-6,40)), id=level.decor.length+100;
      level.decor.push({id,pos,kind:cane?'bamboo':'pine',scale,seed:rng.int(1,9999),yaw:rng.range(0,6.28)});
      level.solids.push({id,tag:'trunk',shape:'cylinder',material:cane?'bamboo':'wood',
        box:box3(pos.x-r,pos.y-.6,pos.z-r,pos.x+r,pos.y+5.59*scale,pos.z+r)});
    }
    for(let i=0;i<140;i++) {
      const id=level.decor.length+100;
      level.decor.push({id,kind:i%7?'grass':'rock',scale:rng.range(.32,.72),pos:at(side*rng.range(2.2,9.8),rng.range(-5,16)),seed:id,yaw:rng.range(0,6.28)});
    }
  }
  return level;
}
