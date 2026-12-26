import * as T from 'three';
import { expect, it, vi } from 'vitest';
import { makeTestLevel } from '../../core/testLevel';
import { terrainFromFn } from '../../core/terrain';
import * as dawn from './dawn';
import { stubForestAssets } from './forestTestKit';
import { Grove } from './grove';
import { cultivar, readForest } from './nature';
import { SHADOW_LAYER } from './stems';

it('keeps each leaf caster through the 15 and 63 m paint cuts and a full about-face', async () => {
  vi.spyOn(dawn,'morning').mockReturnValue(true);
  vi.spyOn(dawn,'inBower').mockImplementation(x=>x<0);
  const level=makeTestLevel(), camera=new T.PerspectiveCamera(65,1,.1,180);
  level.zones=[]; level.paths=[]; level.solids=[];
  level.terrain=terrainFromFn(-120,-120,10,25,25,()=>0);
  level.backdrop.sunDir={x:-.2,y:.38,z:.9};
  level.decor=(['bamboo','maple','blossom','pine','bamboo'] as const).map((kind,id)=>({
    kind,id,seed:771,yaw:.3,scale:1,pos:{x:id*2-4,y:0,z:0},
  }));
  const grove=new Grove(level), meshes=[...grove.meshes];
  const sweep=(installed:boolean)=>{
    // Down the long axis of the sun square: these crowns still overlap it
    // 70 m up the path. Check the actual submitted shape and transforms,
    // not just a flag on an empty or double-drawn instance batch.
    const frame=(z:number,yaw:number)=>{
      camera.position.set(0,2,-z); camera.rotation.y=yaw;
      grove.update(camera);
      return meshes.filter(m=>m.visible && m.castShadow && m.count).map(m=>({
        name:m.name, geometry:m.geometry.uuid, material:(m.material as T.Material).uuid,
        matrices:m.instanceMatrix.array.slice(0,m.count*16),
      }));
    };
    const close=frame(3,Math.PI);
    for(const kind of ['opening','bamboo']) {
      const near=meshes.find(m=>m.name===`${kind}-3-near`)!;
      const sprays=close.filter(row=>row.geometry===near.geometry.uuid);
      expect(sprays).toHaveLength(1);
      expect(sprays[0].matrices).toHaveLength(16);
      expect(sprays[0].material).toBe((near.material as T.Material).uuid);
    }
    for(const kind of ['pine','maple','blossom'] as const) {
      const key=installed?cultivar(kind,771,8.6):kind;
      expect(close.some(row=>row.name.startsWith(key+'-')),key).toBe(true);
    }
    for(const z of [14,16,23,40,62,64,70]) {
      expect(frame(z,Math.PI)).toEqual(close);
      expect(frame(z,0)).toEqual(close);
    }
    for(const mesh of meshes) if(mesh.visible && mesh.castShadow) expect(mesh.layers.mask).toBe(1<<SHADOW_LAYER);
    expect(frame(175,0)).toEqual([]);
  };
  try {
    sweep(false);
    await stubForestAssets();
    const kit=await readForest();
    try {
      meshes.push(...grove.install(kit));
      sweep(true);
    } finally { kit.dispose(); }
  } finally {
    vi.unstubAllGlobals(); vi.restoreAllMocks();
    for(const depth of new Set(meshes.map(m=>m.customDepthMaterial))) depth?.dispose();
    for(const mesh of meshes) mesh.dispose();
    for(const geometry of new Set(grove.meshes.map(m=>m.geometry))) geometry.dispose();
    for(const material of new Set(grove.meshes.map(m=>m.material as T.Material))) material.dispose();
  }
});
