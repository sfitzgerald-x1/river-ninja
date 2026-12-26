import { expect, it, vi } from 'vitest';
import * as T from 'three';
import { makeTestLevel } from '../../core/testLevel';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { bigTrees, bigTrunkRadius } from '../../world/journey/palace/gardenLayouts';
import { GARDEN_PLAN } from '../../world/journey/palace/gardenPlan';
import { InkWorldRenderer } from './index';
import { SealedRooms } from './sealedRoom';
import * as nature from './nature';

vi.mock('./contact', () => ({contact:()=>({})}));
vi.mock('./pigment', async importOriginal => ({
  ...await importOriginal<typeof import('./pigment')>(), inkField:()=>new T.Texture(),
}));

it('lists the seasonal fallback meshes even if the forest fails before garden code arrives',async()=>{
  const world=new InkWorldRenderer(),scene=new T.Scene(),level=makeTestLevel();
  const t=bigTrees()[0],{x,z,season}=t,r=bigTrunkRadius(t),h=GARDEN_PLAN.floor;
  level.terrain=terrainFromFn(-70,820,1,200,100,()=>h);
  level.forts=[];level.rivers=[];level.zones=[];level.paths=[];
  level.decor=[{id:1,kind:'maple',seed:1,yaw:0,scale:1,pos:{x:0,y:h,z:862}}];
  level.solids=[{id:2,tag:'temple-gatehouse',material:'wood',box:box3(72,h,862,73,h+4,863)},
    {id:3,tag:'garden-tree-'+season,material:'wood',box:box3(x-r,h-.6,z-r,x+r,h+GARDEN_PLAN.trunk,z+r)}];
  vi.spyOn(console,'warn').mockImplementation(()=>{});
  // The seal loads independently. Supply its textures without a DOM so
  // the real world can reach the failed forest and plant its fallback.
  vi.spyOn(T.TextureLoader.prototype,'load').mockImplementation(((_url:string,onLoad?:(texture:T.Texture)=>void)=>{
    const texture=new T.Texture();
    onLoad?.(texture);
    return texture;
  }) as unknown as T.TextureLoader['load']);
  vi.spyOn(nature,'readForest').mockRejectedValue(new Error('forest offline'));
  let listed:string[]=[];
  vi.spyOn(SealedRooms.prototype,'list').mockImplementation(root=>{listed=root.children.map(m=>m.name);});
  try {
    world.init(level,scene,{shadowMap:{}} as T.WebGLRenderer);
    await expect(world.ready).rejects.toThrow('forest offline');
    await vi.waitFor(()=>expect(listed).toEqual(expect.arrayContaining(['Garden mid','Garden far','Seasonal wall screens'])),{timeout:10000});
    expect(listed).not.toContain('Garden wood');
  } finally {world.dispose();vi.restoreAllMocks();}
},15000);
