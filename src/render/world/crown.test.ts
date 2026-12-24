import { expect, it, vi } from 'vitest';
import { stubForestAssets } from './forestTestKit';
import * as T from 'three';
import { box3 } from '../../core/math';
import { makeTestLevel } from '../../core/testLevel';
import { ThirdPersonCamera } from '../../core/camera';
import { PhysicsWorld } from '../../core/physics';
import { terrainFromFn } from '../../core/terrain';
import { Grove } from './grove';
import { Sight } from '../ink/sight';
import { crownCut, crownEnd, crownShadow, crownWidth, reduceCrown, thinMaple } from './crown';
import { cultivar, Forest, readForest } from './nature';
import { sprig } from './sprig';
import { SHADOW_LAYER, Stem } from './stems';

function maples(positions:number[][]) {
  const level=makeTestLevel(),seed=771,key=cultivar('maple',seed,8.6);
  level.zones=[]; level.paths=[];
  level.terrain=terrainFromFn(-100,-100,10,21,21,()=>0);
  level.solids=[{id:1,tag:'wall',material:'wood',box:box3(-3,0,-3,3,5,-2)}];
  level.backdrop.sunDir={x:0,y:.4,z:-1};
  level.decor=positions.map(([z,y=0],id)=>({kind:'maple',id,seed,yaw:0,scale:1,pos:{x:0,y,z}}));
  const grove=new Grove(level),camera=new T.PerspectiveCamera(65,1,.1,150);
  camera.position.set(0,1.5,0); camera.rotation.y=Math.PI;
  const {branch,leaf}=sprig(267+Number(key.at(-1)),false);
  const parts=[branch,leaf].map(geometry=>{
    const material=new T.MeshLambertMaterial({alphaTest:geometry===leaf ? .33 : 0});
    const reduced=reduceCrown(geometry,geometry===leaf);
    return {geometry,material,reduced,shadow:crownShadow(reduced)};
  });
  const meshes=grove.install({variants:new Map([[key,parts]]),dispose(){}});
  const [near,,far,,shadow]=meshes;
  function refresh() {
    expect(grove.update(camera)).toBe(true);
    return [near.count,far.count,shadow.count];
  }
  return {level,camera,refresh,meshes,shadow,dispose(){
    for(const m of [...meshes,...grove.meshes]) m.dispose();
    for(const m of grove.meshes) {m.geometry.dispose();(m.material as T.Material).dispose();}
    for(const p of parts) {p.geometry.dispose();p.material.dispose();p.reduced.dispose();p.shadow.dispose();}
  }};
}

it('uploads only live grafts and keeps unchanged shadows on projection changes and a fast turn',()=>{
  const {camera,refresh,meshes,dispose}=maples([[20],[45]]);
  expect(refresh()).toEqual([3,3,6]);
  const buffers=[...new Set(meshes.map(m=>m.instanceMatrix))];
  expect(buffers).toHaveLength(3);
  expect(buffers.map(b=>b.updateRanges)).toEqual([3,3,6].map(n=>[{start:0,count:16*n}]));
  const versions=buffers.map(b=>b.version);
  camera.far=30; camera.updateProjectionMatrix();
  expect(refresh()).toEqual([3,0,6]);
  camera.far=150; camera.updateProjectionMatrix();
  expect(refresh()).toEqual([3,3,6]);
  camera.rotation.y=0;
  expect(refresh()).toEqual([0,0,6]);
  camera.rotation.y=Math.PI;
  expect(refresh()).toEqual([3,3,6]);
  expect(buffers.map(b=>b.version)).toEqual(versions);
  dispose();
});

it('replaces equal-size caster sets without reusing the old grafts',()=>{
  const {camera,refresh,shadow,dispose}=maples([[20],[180]]);
  expect(refresh()).toEqual([3,0,3]);
  const version=shadow.instanceMatrix.version;
  const a=new T.Matrix4(),b=new T.Matrix4(); shadow.getMatrixAt(0,a);
  camera.position.z=160;
  expect(refresh()).toEqual([3,0,3]);
  shadow.getMatrixAt(0,b);
  expect(b.elements[14]-a.elements[14]).toBeCloseTo(160,4);
  expect(shadow.instanceMatrix.version).toBe(version+1);
  expect(shadow.instanceMatrix.updateRanges).toEqual([{start:0,count:48}]);
  dispose();
});

it('retains a high sunward maple behind the camera and refreshes after a wall pull-in',()=>{
  const {camera,level,refresh,shadow,dispose}=maples([[32],[-64,25]]);
  const rig=new ThirdPersonCamera(), feet={x:0,y:0,z:0}; rig.pitch=0;
  rig.follow(feet,1/60,null,{shoulderOffset:0});
  camera.position.copy(rig.position);
  expect(refresh()).toEqual([0,3,6]);
  const version=shadow.instanceMatrix.version;
  rig.follow(feet,1/60,new PhysicsWorld(level),{shoulderOffset:0});
  expect(rig.position.z).toBeCloseTo(-1.7);
  camera.position.copy(rig.position);
  expect(refresh()).toEqual([3,0,6]);
  expect(shadow.instanceMatrix.version).toBe(version);
  camera.position.x=150;
  expect(refresh()).toEqual([0,0,0]);
  dispose();
});

it('keeps leaf clusters broad from every trail direction, not a stack of edge-on slivers',()=>{
  const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3(),view=new T.Vector3();
  function area(g:T.BufferGeometry) {
    const p=g.attributes.position, index=g.index!;
    let area=0;
    for(let j=0;j<index.count;j+=3) {
      a.fromBufferAttribute(p,index.getX(j));
      b.fromBufferAttribute(p,index.getX(j+1)).sub(a);
      c.fromBufferAttribute(p,index.getX(j+2)).sub(a);
      area+=Math.abs(b.cross(c).dot(view));
    }
    return area;
  }
  for(const seed of [268,269,270,271,272,273,732,733,734,735,736]) {
    const {leaf,branch}=sprig(seed,seed>=732);
    const reduced=reduceCrown(leaf,true);
    if(seed===268||seed===269) thinMaple(leaf,reduced,true);
    const posed=crownShadow(reduced);
    for(let i=0;i<8;i++) {
      view.set(Math.cos(i*Math.PI/8),0,Math.sin(i*Math.PI/8));
      expect(area(posed)/area(leaf)).toBeGreaterThan(.62);
    }
    leaf.dispose();branch.dispose();reduced.dispose();posed.dispose();
  }
});

it('keeps each maple outline and drops only closed triangles when the camera crosses the cut',async()=>{
  await stubForestAssets();
  const kit=await readForest().finally(()=>vi.unstubAllGlobals());
  try {
    for(const key of ['Maple_1','Maple_2']) {
      let triangles=0;
      for(const {geometry:g,material,reduced,shadow} of kit.variants.get(key)!) {
        const far=reduced!,target=g.attributes.crownTarget;
        expect(far.attributes.crownTarget).toBe(target);
        expect(far.attributes.position).toBe(g.attributes.position);
        triangles+=far.index!.count/3;
        // At 36 m the same vertex shader has already reached the end pose.
        // Swapping only the index must preserve the exact ordered triangles.
        const a=new T.Vector3(),b=a.clone(),c=a.clone(),live:number[]=[];
        for(let i=0;i<g.index!.count;i+=3) {
          const x=g.index!.getX(i),y=g.index!.getX(i+1),z=g.index!.getX(i+2);
          a.fromBufferAttribute(target,x);b.fromBufferAttribute(target,y);c.fromBufferAttribute(target,z);
          if(!a.equals(b)&&!a.equals(c)&&!b.equals(c)) live.push(x,y,z);
        }
        expect(Array.from(far.index!.array)).toEqual(live);
        if(!material.alphaTest) continue;
        expect(far.attributes.sprayLight).toBe(g.attributes.sprayLight);
        const extent=(mesh:T.BufferGeometry,axis:T.Vector3)=>{
          let high=-Infinity;
          const p=mesh.attributes.crownTarget??mesh.attributes.position;
          for(const i of mesh.index!.array) high=Math.max(high,a.fromBufferAttribute(p,i).dot(axis));
          return high;
        };
        for(let x=-1;x<=1;x++) for(let y=-1;y<=1;y++) for(let z=-1;z<=1;z++) {
          const axis=new T.Vector3(x,y,z);
          expect(extent(far,axis)).toBe(extent(shadow!,axis));
        }
      }
      expect(triangles).toBeLessThanOrEqual(256);
    }
  } finally { kit.dispose(); }
});

it('keeps six old summers beside two light maze crowns, with one fade even without colliders',async()=>{
  const level=makeTestLevel(), sight=new Sight();
  level.solids=[];level.paths=[];level.zones=[];
  level.terrain=terrainFromFn(-100,-100,10,21,21,()=>0);
  const seeds=new Map<string,number>();
  for(let i=0;i<256;i++) seeds.set(cultivar('summer',i,9,'summer'),i);
  expect(seeds.size).toBe(6);
  // Pair each old green with an identically seeded maze tree. The marker
  // is a whole word, not a zone, substring or seed convention.
  level.decor=[...seeds.values()].flatMap((seed,i)=>['summer','summer summer-wood'].map((tag,j)=>({
    id:2*i+j,kind:'maple' as const,tag,seed,yaw:0,scale:1,pos:{x:3*i-8,y:0,z:4+4*j},
  })));
  level.decor.push({id:12,kind:'blossom',tag:'sakura-trail',seed:7,yaw:0,scale:1,pos:{x:0,y:0,z:12}});
  expect(cultivar('summer',1,9,'summer summer-woodland')).toBe(cultivar('summer',1,9));
  const grove=new Grove(level,undefined,undefined,undefined,undefined,sight);
  await stubForestAssets();
  const kit=await readForest(undefined,undefined,false,grove.fade).finally(()=>vi.unstubAllGlobals());
  expect(kit.variants.has('SummerWood_1')).toBe(false);
  const meshes=grove.install(kit);
  grove.update(new T.Vector3(0,2,0));
  const leaves=meshes.filter(m=>m.name.endsWith('-near') && (m.material as T.Material).alphaTest);
  expect(leaves).toHaveLength(9);
  const disposed=vi.fn();
  for(const m of leaves) {
    const material=m.material as T.Material;
    expect(material.defines?.INK_TREE_DOOR).toBe(1);
    expect(material.defines?.INK_SIGHT).toBeUndefined();
    expect(m.userData.sightSlots).toBeUndefined();
    if(m.name.startsWith('sakura-trail_')) {expect(m.count).toBe(1);continue;}
    const key=m.name.slice(0,-5), maze=key.startsWith('SummerWood_');
    expect(m.count).toBe(maze?9:3);
    const autumn=kit.variants.get(`Maple_${key.at(-1)}`)!;
    kit.variants.get(key)!.forEach((part,i)=>{
      expect(part.geometry===autumn[i].geometry).toBe(!maze);
      expect(part.reduced===autumn[i].reduced).toBe(!maze);
      for(const mesh of [part.geometry,part.reduced!,part.shadow!]) mesh.addEventListener('dispose',disposed);
    });
  }
  for(const m of [...meshes,...grove.meshes]) m.dispose();
  for(const m of grove.meshes) {m.geometry.dispose();(m.material as T.Material).dispose();}
  sight.dispose();kit.dispose();
  expect(disposed).toHaveBeenCalledTimes(8*6);
});

it('keeps both light summer crowns cheap without dropping the distant canopy',()=>{
  for(const seed of [268,269]) {
    const {leaf,branch}=sprig(seed,false,true);
    const farLeaf=reduceCrown(leaf,true,{summer:true}), farBranch=reduceCrown(branch,false);
    expect((leaf.index!.count+branch.index!.count)/3).toBeLessThan(600);
    expect((farLeaf.index!.count+farBranch.index!.count)/3).toBeLessThan(130);
    expect(farLeaf.index!.count/3).toBeGreaterThan(50);
    expect(farBranch.index!.count/3).toBeGreaterThan(30);
    for(const g of [leaf,branch,farLeaf,farBranch]) g.dispose();
  }
});

it.each(['blossom','maple','summer'] as const)('separates %s crown shadows without losing close detail, far forks or sightline culling',kind=>{
  const seed=771, key=cultivar(kind,seed,8.6);
  const {branch,leaf}=sprig((kind==='blossom'?731:267)+Number(key.at(-1)),kind==='blossom',kind==='summer');
  const parts=[branch,leaf].map(geometry=>{
    const material=new T.MeshLambertMaterial({alphaTest:geometry===leaf ? .33 : 0});
    const reduced=reduceCrown(geometry,geometry===leaf,{summer:kind==='summer'});
    const shadow=crownShadow(reduced);
    expect(shadow.index).toBe(reduced.index);
    expect(shadow.attributes.position).toBe(geometry.attributes.crownTarget);
    expect(shadow.attributes.uv).toBe(geometry.attributes.uv);
    expect(reduced.index!.count).toBeLessThan(geometry.index!.count*.28);
    return {geometry,material,reduced,shadow};
  });
  const stem=new Stem({id:1,tag:'trunk',material:'wood',box:box3(-.35,0,-.35,.35,2,.35)});
  stem.fork(.5);
  const matrix=new T.Matrix4().makeScale(1.5,1.5,1.5);
  const forest=new Forest([{kind,seed,stem,matrix}],{variants:new Map([[key,parts]]),dispose(){}});
  const light=forest.meshes.filter(m=>m.castShadow),paint=forest.meshes.filter(m=>m.layers.isEnabled(0));
  expect(light.length).toBe(2);
  expect(light.every(m=>m.layers.isEnabled(SHADOW_LAYER)&&!m.layers.isEnabled(0))).toBe(true);
  expect(paint.length).toBe(4);
  const eye=new T.Vector3(),m=new T.Matrix4(),origin=new T.Vector3();
  for(let x=0;x<104;x+=.75) {
    forest.update(eye.setX(x),285);
    for(const part of parts) {
      const near=paint.find(mesh=>mesh.geometry===part.geometry)!;
      const far=paint.find(mesh=>mesh.geometry===part.reduced)!;
      expect(near.count+far.count).toBe(3);
      expect(near.receiveShadow).toBe(far.receiveShadow);
      // Any legal sub-metre camera movement before the next CPU snapshot
      // must still see fully collapsed triangles in the reduced index.
      for(let j=0;j<far.count;j++) {
        far.getMatrixAt(j,m);
        const scale=Math.max(1,new T.Vector3().setFromMatrixColumn(m,0).length()/crownWidth);
        expect((eye.distanceTo(origin.setFromMatrixPosition(m))-1)/scale).toBeGreaterThan(crownEnd);
      }
      if(x<15) expect(near.count).toBe(3);
      if(x>90) expect(far.count).toBe(3);
    }
  }
  expect(Math.sqrt(crownCut)).toBeGreaterThan(crownEnd+1);
  expect(light.every(m=>!m.visible)).toBe(true);
  for(const mesh of forest.meshes) mesh.dispose();
  for(const p of parts) {p.geometry.dispose();p.material.dispose();p.reduced.dispose();p.shadow.dispose();}
});
