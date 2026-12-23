import { expect, it } from 'vitest';
import { riverSample } from '../../core/physics';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { box3 } from '../../core/math';
import { forestReeds } from './forestReeds';
import { WalkingPaths } from './paths';

it('leaves a swimming lane, bridge approaches and the mouth clear between broken clumps on all four banks',()=>{
  const level=makeTestLevel();
  const p=(x:number,z:number)=>({x,y:61,z});
  level.hunts=[{id:1,trails:['b'],bounds:[p(-52,594),p(12,594),p(12,691),p(-52,691)]}];
  level.terrain=terrainFromFn(-54,590,1,70,110,(x,z)=>z<600?60:60.7);
  level.rivers=[{points:[{x:0,y:690},{x:0,y:590}],flow:1,widths:[10,10],surfaceY:[61,61]},
    {points:[{x:-53,y:621},{x:-5,y:621}],flow:1,widths:[3,4],surfaceY:[61,61]}];
  level.falls=[{lip:{...p(0,658),y:73},foot:p(0,656),dir:{x:0,z:-1},drop:12,halfWidth:5}];
  level.solids=[{id:1,tag:'bridge',material:'wood',box:box3(-9,61,627,9,62,633)},
    {id:2,tag:'bridge',material:'wood',box:box3(-34,61,617,-31,62,625)}];
  const beds=forestReeds(level,new Heightfield(level.terrain),new WalkingPaths());
  const banks=[0,0,0,0];
  for(const {blades} of beds) {
    const v=blades.attributes.position;
    for(let i=0;i<v.count;i++) {
      const x=v.getX(i), z=v.getZ(i);
      if(z<599.5||z>=651||Math.hypot(x+5,z-621)<3 || (Math.abs(x)<9&&z>=624&&z<=636) || (x>=-37&&x<=-28))
        throw Error(`reed in a keep-out at ${x},${z}`);
      if(v.getY(i)>60.7) continue;
      const hit=riverSample(level.rivers[x<-5?1:0],x,z)!;
      if(hit.dist<hit.halfWidth*.55 || hit.dist>hit.halfWidth) throw Error(`not a shallow at ${x},${z}`);
      banks[x<-5?(z<621?2:3):(x<0?0:1)]++;
    }
    blades.dispose();
  }
  for(const n of banks) expect(n).toBeGreaterThan(12);
  expect(forestReeds({...level,hunts:[]},new Heightfield(level.terrain),new WalkingPaths())).toEqual([]);
});
