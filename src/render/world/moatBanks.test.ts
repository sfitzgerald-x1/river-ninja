import { expect, it } from 'vitest';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { BANDIT_MOAT, banditMoatTargets } from '../../world/banditMoat';
import { moatShingle } from './moatShingle';
import { WalkingPaths } from './paths';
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
  for(const [x,z] of [[-24,-144],[-18,-116],[10,-118],[0,-162],[18,-158]]) expect(mask[at(x,z)]).toBe(255);
  for(const [x,z] of [[-32,-144],[-18,-112],[0,-116],[0,-160],[18,-150],[20,-158]]) expect(mask[at(x,z)]).toBe(0);
  // Follow the south cut to its submerged toe, not the old bed row.
  // Keep the shelf's shared vertices for its three vertical sides; the
  // shader rejects the horizontal floor by its triangle normal.
  const foot=BANDIT_MOAT.south.bed[0];
  for(const [west,south,east] of BANDIT_MOAT.hillRock) {
    for(let z=south;z<=foot;z+=t.cellSize) {
      for(let x=west;x<=east;x+=t.cellSize) expect(mask[at(x,z)]).toBe(255);
      for(const x of [west-t.cellSize,east+t.cellSize]) expect(mask[at(x,z)]).toBe(0);
    }
    expect(mask[at(0,south-t.cellSize)]).toBe(0);
    expect(mask[at(0,foot+t.cellSize)]).toBe(0);
  }
  expect(t.heights).toEqual(before);
});

it('beds moss in the wall, leaves the bay open and keeps the shingle below a step',()=>{
  const targets=banditMoatTargets();
  const ground=terrainFromFn(-40,-180,2,44,40,(x,z)=>
    targets.get(`${x},${z}`)?.y ?? (x<=16?6:x<=30?3:4));
  const before=ground.heights.slice();
  const field=new Heightfield(ground), paths=new WalkingPaths();
  const {stones,blades}=moatShingle(field,paths);
  let moss=0,submerged=0,exposed=0,triangles=0;
  for(const g of [stones,blades]) {
    const p=g.attributes.position;
    triangles+=g.index!.count/3;
    for(let i=0;i<p.count;i++) {
      const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
      if(x>21 && x<26 && z> -167 && z< -164) throw Error('closed the main channel');
      if(g!==stones) continue;
      const rise=y-field.height(x,z);
      if(x<20 && z> -164) { if(rise>.2) moss++; continue; }
      if(rise>.2) throw Error(`shingle too tall at ${x},${z}: ${rise}`);
      if(z< -168 && x>14 && x<26) {
        if(y<BANDIT_MOAT.water) submerged++; else exposed++;
      }
    }
    g.dispose();
  }
  expect(Math.min(moss,submerged,exposed,blades.attributes.position.count)).toBeGreaterThan(0);
  expect(triangles).toBeLessThan(6000);
  expect(ground.heights).toEqual(before);
});
