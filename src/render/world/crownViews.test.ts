import * as T from 'three';
import { expect, it, vi } from 'vitest';
import { buildJourney } from '../../world/ascent';
import { ThirdPersonCamera } from '../../core/camera';
import { Heightfield } from '../../core/terrain';
import { Grove } from './grove';
import { readForest } from './nature';
import { stubForestAssets } from './forestTestKit';

// The perf views' own stands (costGate.mjs `start`, aaa.mjs `town`), both looking along +Z.
const views={start:[0,0],town:[-23,31]} as const;

// A count, not a picture: the colour pass only, frustum-culled but before
// any wall or hill hides a tree. Maple_1/2 were thin before the others.
it('counts the far-crown triangles saved at the start and in the town',async()=>{
  const level=buildJourney(1),ground=new Heightfield(level.terrain);
  await stubForestAssets();
  const kit=await readForest().finally(()=>vi.unstubAllGlobals());
  const grove=new Grove(level),meshes=grove.install(kit);
  let grafts=0;
  for(const [view,[x,z]] of Object.entries(views)) {
    const rig=new ThirdPersonCamera();
    rig.follow({x,y:ground.height(x,z),z},1/60,null,{shoulderOffset:0});
    const camera=new T.PerspectiveCamera(rig.fov,16/9,.1,800);
    camera.position.copy(rig.position);
    camera.lookAt(rig.target.x,rig.target.y,rig.target.z);
    grove.update(camera);
    const saved:Record<string,number>={};
    let far=0,total=0;
    for(const mesh of meshes) {
      if(!mesh.name.endsWith('-far') || !mesh.count) continue;
      const key=mesh.name.slice(0,-4),autumn=key.replace('Summer_','Maple_');
      const part=kit.variants.get(key)!.find(p=>p.reduced===mesh.geometry && p.material===mesh.material);
      if(!part?.shadow) continue;
      const cut=(part.shadow.index!.count-part.reduced!.index!.count)/3;
      expect(cut).toBeGreaterThanOrEqual(0);
      if(autumn==='Maple_1' || autumn==='Maple_2' || !cut) continue;
      if(!(mesh.material as T.Material).alphaTest) far+=mesh.count;
      saved[key]=(saved[key]??0)+cut*mesh.count;
      total+=cut*mesh.count;
    }
    console.log(`[crown far LOD] ${view}: ${far} far grafts, ${total} triangles saved`,saved);
    grafts+=far;
  }
  expect(grafts).toBeGreaterThan(0);
  for(const m of [...meshes,...grove.meshes]) m.dispose();
  kit.dispose();
},600000);
