import { expect, it } from 'vitest';
import { terrainFromFn } from '../../core/terrain';
import { BANDIT_MOAT } from '../../world/banditMoat';
import { moatBanks } from './moatBanks';

it('paints only the cut with the moat present, retaining existing rock and heights',()=>{
  const t=terrainFromFn(-40,-180,2,40,40,()=>6);
  const at=(x:number,z:number)=>(z-t.originZ)/2*t.cols+(x-t.originX)/2;
  const mask=new Uint8Array(t.heights.length);
  mask[0]=255;
  expect(moatBanks(t,mask)).toBeUndefined();
  expect(mask.reduce((a,b)=>a+b)).toBe(255);
  t.heights[at(-28,-140)]=BANDIT_MOAT.bed;
  const before=t.heights.slice();
  expect(moatBanks(t,mask)).toBe(mask);
  expect(mask[0]).toBe(255);
  for(const [x,z] of [[-24,-144],[-18,-116],[10,-118],[0,-162],[-20,-170],[-30,-166],[0,-166],[6,-166]]) expect(mask[at(x,z)]).toBe(255);
  for(const [x,z] of [[-32,-144],[-18,-112],[0,-116],[0,-160],[-32,-166],[8,-166]]) expect(mask[at(x,z)]).toBe(0);
  expect(t.heights).toEqual(before);
});
