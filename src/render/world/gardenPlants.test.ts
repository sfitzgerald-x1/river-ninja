import { expect, it } from 'vitest';
import { Group, Mesh, MeshBasicMaterial, Vector3 } from 'three';
import { Sight } from '../ink/sight';
import { FoliageFade } from './foliageFade';
import type { Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn, Heightfield } from '../../core/terrain';
import { GARDEN_PLAN as p } from '../../world/journey/palace/gardenPlan';
import { bigTrees, bigTrunkRadius } from '../../world/journey/palace/gardenLayouts';
import { plantCourt } from './gardenPlants';
import { gardenSeasons } from './gardenSeasons';

const floor=p.floor+12;
const terrain=terrainFromFn(-70,820,1,200,100,()=>floor), ground=new Heightfield(terrain);
const trees:Solid[]=bigTrees().map((t,id)=>{
  const {x,z,season}=t,r=bigTrunkRadius(t);
  return {tag:'garden-tree-'+season,id,material:'wood',shape:'cylinder',slideTop:true,
    box:box3(x-r,floor-.6,z-r,x+r,floor+p.trunk,z+r)};
});
const gate={...trees[0],tag:'temple-gatehouse',id:999};
const level=(solids:Solid[])=>({solids,terrain,decor:[]} as unknown as Level);

it('leaves the original level and a court without seasonal columns untouched',()=>{
  const ink=new MeshBasicMaterial(),root=new Group(),sight=new Sight();
  for(const solids of [[],[gate],trees]) plantCourt(level(solids),ground,ink,sight,new FoliageFade(),root,[]);
  expect(root.children).toHaveLength(0);
  ink.dispose();sight.dispose();
});

it('sets a fade on each lifted trunk even without the forest download',()=>{
  const ink=new MeshBasicMaterial(),root=new Group(),sight=new Sight(),rubble:Mesh[]=[];
  const source=level([gate,...trees]),field=gardenSeasons(source)!;
  const update=plantCourt(source,ground,ink,sight,new FoliageFade(),root,rubble,field)!;
  update(new Vector3(32,floor+4,841));
  expect(source.solids).toHaveLength(trees.length+1);
  expect(source.decor).toHaveLength(0);
  const batches=(root.children as Mesh[]).filter(m=>m.name.startsWith('Garden '));
  expect(batches).toHaveLength(2);
  const screen=root.getObjectByName('Seasonal wall screens') as Mesh;
  expect(rubble).toEqual([root.getObjectByName('Seasonal understory'),screen]);
  for(const detail of rubble) {
    const sphere=detail.geometry.boundingSphere!;
    expect(sphere.distanceToPoint(new Vector3(35,floor+5,841))).toBeLessThan(55);
    expect(sphere.distanceToPoint(new Vector3(0,floor+3,710))).toBeGreaterThan(55);
  }
  expect(screen.geometry.hasAttribute('sightFade')).toBe(true);
  for(const mesh of batches) {
    expect(mesh.geometry.hasAttribute('sightFade')).toBe(false);
    mesh.geometry.computeBoundingBox();
    expect(mesh.geometry.boundingBox!.min.y).toBeCloseTo(floor,3);
  }
  for(const m of root.children as Mesh[]) {m.geometry.dispose();if(!Array.isArray(m.material)) m.material.dispose();}
  sight.dispose();ink.dispose();field.texture.dispose();
},15000);
