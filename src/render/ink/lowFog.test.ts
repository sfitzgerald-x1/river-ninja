import { expect, it } from 'vitest';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { fogBed, lowFogTrial } from './lowFog';

it('leaves fog off by default and pools the trial at the river surface, below both clearings',()=>{
  expect(lowFogTrial).toBe(false);
  // Isolate the river, the roadside rise and the hollow without building the whole valley.
  const terrain=new Heightfield(terrainFromFn(-80,-464,2,96,192,(x,z)=>
    x<1 ? 17 : z<-405 ? 10 : z<-300 ? 3 : Math.abs(x-22)<6 ? 2 : 5));
  const bed=fogBed(terrain,{
    points:[{x:22,y:-200},{x:22,y:-100}],widths:[10,10],surfaceY:[3.4,3.4],flow:1,
  });
  const {width}=bed.image, data=bed.image.data!;
  const at=(x:number,z:number)=>{
    const offset=x+80+width*(z+464);
    return {height:data[offset]*16/255-1, density:data[offset+1]/255};
  };
  const bridge=at(22,-146), hollow=at(58,-344), road=at(62,-426);
  expect(bridge.height).toBeCloseTo(3.4,1);
  expect(bridge.height).toBeGreaterThan(terrain.height(22,-146));
  expect(bridge.density).toBeGreaterThan(hollow.density);
  expect(hollow.density).toBeGreaterThan(road.density);
  expect(road.density).toBeGreaterThan(at(46,-256).density);
  expect(road.density).toBeGreaterThan(at(4,-134).density);
  expect(at(0,-88).density).toBe(0);
  expect(at(0,-400).density).toBe(0);
  bed.dispose();
});
