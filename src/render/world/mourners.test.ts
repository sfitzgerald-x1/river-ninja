import * as T from 'three';
import { expect,it } from 'vitest';
import { makeTestLevel } from '../../core/testLevel';
import { terrainFromFn,Heightfield } from '../../core/terrain';
import type { GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { winterTree } from './cemetery/winterTree';
import { shrineFog } from './cemetery/fog';
import { plantFloor } from './forestFloor';
import { WalkingPaths } from './paths';

import { drawStone, isMemorial, litCandles, mourners } from './cemetery/mourners';
import { Brush } from './cemetery/brush';
import { MOURNERS, mournersAfterStretch } from '../../world/journey/mourners';

it('fits the actual caps and post, including all leaning stones, without adding a scene when absent',()=>{
  const level=makeTestLevel();
  level.terrain=terrainFromFn(65,518,1,90,100,(x,z)=>63+.003*x+.001*z);
  level.solids=[];level.decor=[];
  const ground=new Heightfield(level.terrain),field=new T.Texture(),mat=new T.MeshBasicMaterial();
  expect(mourners(level,ground,field,mat)).toBeUndefined();
  const was=MOURNERS.on;
  try {
    MOURNERS.on=true;
    // A placement job on a finished synthetic grade, with one existing stretch.
    mournersAfterStretch(level,{} as Parameters<typeof mournersAfterStretch>[1],
      {cuts:[{}]} as Parameters<typeof mournersAfterStretch>[2]);
  } finally {MOURNERS.on=was;}
  const stones=level.solids.filter(isMemorial);
  expect(stones).toHaveLength(MOURNERS.graves.stones.length+2);
  let leaned=0;
  for(const s of stones) {
    const {min,max}=s.box, x=(min.x+max.x)/2,z=(min.z+max.z)/2;
    const mark=level.decor.find(d=>d.tag===s.tag&&Math.hypot(d.pos.x-x,d.pos.z-z)<.01);
    if(s.tag!=='mourners-marker') {
      expect(mark).toBeDefined();
      if(mark!.seed!==100)leaned++;
      expect(max.y-ground.height(x,z)).toBeLessThan(1.203);
    }
    const brush=new Brush(ground);
    drawStone(brush,s,mark,MOURNERS.tree);
    const g=brush.finish();g.computeBoundingBox();
    expect(g.boundingBox!.max.y).toBeCloseTo(max.y,4);
    expect(g.boundingBox!.min.y).toBeLessThan(ground.height(x,z));
    g.dispose();
  }
  expect(leaned).toBe(MOURNERS.graves.stones.filter(s=>s.lean).length);
  mat.dispose();field.dispose();
});

it('dims only for actual rises, and honors both resets and a saved victory',()=>{
  const progress=(risen:number)=>litCandles(6,{state:'fighting',wisps:{risen,of:6}});
  expect([0,1,1,2,4,5,6].map(progress)).toEqual([6,5,5,4,2,1,0]);
  expect(litCandles(6,{state:'asleep'})).toBe(6);
  expect(litCandles(6,{state:'waiting'})).toBe(6);
  expect(litCandles(6,{state:'won'})).toBe(0);
});

const tree={x:97.8,y:63,z:560};
it('screens the far maples without reseeding existing canes or intruding on the path or clearing',()=>{
  const level=makeTestLevel(),pos=(x:number,z:number)=>({x,y:63,z});
  const hunt={id:71,trails:['way'],bounds:[pos(85,542),pos(111,542),pos(111,562),pos(85,562)],
    clearings:[{pos:tree,radius:9}]};
  level.paths=[{id:'way',points:[pos(88,542),pos(88,562)],width:3.5,surface:'earth'}];
  level.decor=[];level.solids=[];level.rivers=[];
  const ground=new Heightfield(terrainFromFn(65,518,1,90,100,()=>63));
  const paths=new WalkingPaths(level.paths,[],hunt);
  const old=plantFloor(level,hunt,ground,paths).roots;
  level.decor=[{tag:'mourners-tree',pos:tree,kind:'blossom',seed:71,id:1,yaw:0,scale:1}];
  expect(plantFloor(level,hunt,ground,paths).roots).toEqual(old);
  const thicker=plantFloor(level,hunt,ground,paths,tree).roots;
  expect(thicker.slice(0,old.length)).toEqual(old);
  expect(thicker.length).toBeGreaterThan(old.length*1.5);
  expect(thicker.length).toBeLessThanOrEqual(old.length*3);
  for(let i=old.length;i<thicker.length;i+=4){
    expect(Math.abs(thicker[i]-88)).toBeGreaterThanOrEqual(5);
    expect(Math.hypot(thicker[i]-tree.x,thicker[i+2]-tree.z)).toBeGreaterThanOrEqual(11.5);
  }
});
it('shows only this group’s waiting candles, in id order, with no flash on a loaded win',()=>{
  const level=makeTestLevel(),field=new T.Texture(),wash=new T.MeshBasicMaterial();
  const well={x:95.5,y:63,z:562.9},from={x:114.7,y:63,z:562.2};
  level.terrain=terrainFromFn(65,518,1,90,100,()=>63);level.solids=[];
  level.battles=[{groupId:71,gap:.4,well,wisps:{from}}];
  const marker={kind:'routeMarker' as const,seed:0,yaw:0,scale:1};
  level.decor=[{...marker,pos:{x:-49.4,y:6,z:-135.6},tag:'heart-well',id:7},
    {...marker,pos:tree,kind:'blossom',tag:'mourners-tree',id:8},
    {...marker,pos:well,tag:'heart-well',id:9},
    ...[3,1,5,2,4,6].map(id=>({...marker,pos:{x:111,y:63,z:554+id},tag:'mourners-candle',id}))];
  const m=mourners(level,new Heightfield(level.terrain),field,wash)!;
  const lights=m.root.getObjectByName('Six offerings') as T.InstancedMesh;
  const pools=m.root.getObjectByName('Amber on snow') as T.InstancedMesh;
  expect(pools.instanceMatrix.array).toEqual(lights.instanceMatrix.array);
  const base=m.root.getObjectByName('Drinking well')!;
  expect(base.position).toMatchObject(well);expect(lights.count).toBe(6);
  const mat=new T.Matrix4();lights.getMatrixAt(5,mat);expect(mat.elements[14]).toBe(555);
  m.update(0,[]);
  const seal=base.children[4].position;
  for(const chain of base.children.slice(2,4) as T.Mesh[]) {
    const links=chain.geometry.attributes.position;
    let gap=Infinity;
    for(let i=0;i<links.count;i++)gap=Math.min(gap,new T.Vector3().fromBufferAttribute(links,i).add(chain.position).distanceTo(seal));
    expect(gap).toBeLessThan(.08);
  }
  m.setBattles([{groupId:71,state:'won',outside:0}]);
  expect(lights.visible).toBe(false);expect(pools.visible).toBe(false);expect(base.children[1].visible).toBe(false);
  m.setBattles([{groupId:71,state:'waiting',outside:0},{groupId:32,state:'won',outside:0}]);
  m.update(0,[]);expect(lights.count).toBe(6);expect(base.children[1].visible).toBe(true);
  m.setBattles([{groupId:71,state:'fighting',outside:0,wisps:{risen:2,of:6}}]);
  expect(lights.count).toBe(4);expect(pools.count).toBe(4);expect(pools.visible).toBe(true);
  m.setBattles([{groupId:71,state:'won',outside:0}]);m.update(12,[]);
  expect(lights.visible).toBe(false);expect(base.children[1].visible).toBe(true);
  m.update(14,[]);expect(base.children[1].visible).toBe(false);
  m.root.traverse(o=>{if(o instanceof T.Mesh){o.geometry.dispose();o.material.dispose();}});
  lights.dispose();pools.dispose();field.dispose();
});
it('keeps the fresh grave lit when all six wisp offerings have gone out',()=>{
  const level=makeTestLevel(),field=new T.Texture(),wash=new T.MeshBasicMaterial();
  const well={x:95.5,y:63,z:562.9};
  level.terrain=terrainFromFn(65,518,1,90,100,()=>63);
  level.battles=[{groupId:71,gap:.4,well,wisps:{from:tree}}];
  const marker={kind:'routeMarker' as const,seed:0,yaw:0,scale:1};
  level.decor=[{...marker,pos:tree,kind:'blossom',tag:'mourners-tree',id:10},
    {...marker,pos:well,tag:'heart-well',id:11},
    ...[8,7,3,1,5,2,4,6].map(id=>({...marker,pos:{x:111,y:63,z:554+id},tag:id<7?'mourners-candle':'mourners-votive',id}))];
  level.solids=[{id:12,tag:'mourners-headstone',material:'stone',box:{min:{x:110.71,y:62.8,z:562.61},max:{x:111.29,y:64.4,z:563.39}}}];
  const m=mourners(level,new Heightfield(level.terrain),field,wash)!;
  const lights=m.root.getObjectByName('Six offerings') as T.InstancedMesh;
  const pools=m.root.getObjectByName('Amber on snow') as T.InstancedMesh;
  for(const risen of [0,1,5,6,0]) {
    m.setBattles([{groupId:71,state:'fighting',outside:0,wisps:{risen,of:6}}]);
    expect([lights.count,pools.count]).toEqual([8-risen,8-risen]);
  }
  m.setBattles([{groupId:71,state:'won',outside:0}]);
  expect(lights.count).toBe(2);expect(pools.visible).toBe(true);
  const a=new T.Matrix4();lights.getMatrixAt(0,a);expect(a.elements[14]).toBe(562);
  m.root.traverse(o=>{if(o instanceof T.Mesh){o.geometry.dispose();o.material.dispose();}});
  lights.dispose();pools.dispose();field.dispose();
});
it('keeps the white canopy above the bamboo and its old bole on the measured cylinder',()=>{
  const field=new T.Texture(),{mesh}=winterTree(tree,field);
  const p=mesh.geometry.attributes.position;
  let outer=0,high=0,low=0,left=0,right=0;
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    high=Math.max(high,y);low=Math.min(low,y);
    if(y>.4&&y<8)outer=Math.max(outer,Math.hypot(x,z));
    left=Math.min(left,x);right=Math.max(right,x);
  }
  expect(outer).toBeLessThan(1.321);expect(outer).toBeGreaterThan(1.28);
  expect(high).toBeGreaterThan(20.4);expect(high).toBeLessThan(21.3);
  expect(right-left).toBeGreaterThan(27);expect(right-left).toBeLessThan(31.2);expect(low).toBeLessThan(0);
  expect(mesh.geometry.index!.count/3).toBeLessThan(150000);
  mesh.geometry.dispose();mesh.material.dispose();field.dispose();
});

it('switches the mist geometry without drawing the other region or changing the Ronin’s bank count',()=>{
  const level=makeTestLevel(),field=new T.Texture();
  const ground=new Heightfield(terrainFromFn(-40,440,2,96,90,(_x,z)=>z>536?63:52));
  const court=level.forts[0];
  court.bounds={min:{x:25,y:51,z:480},max:{x:57,y:59,z:515}};
  level.solids=[{tag:'haka',leg:3,id:20,box:court.bounds,material:'stone'}];
  level.spawns.enemies=[{kind:'shogun',boss:'hollowRonin',id:court.bossSpawnId,pos:{x:35,y:52,z:490},yaw:0,groupId:3}];
  const old=shrineFog(level,ground,field)!;
  expect(old.mesh.material.uniforms.drift.value).toBeUndefined();
  expect(old.mesh.material.defines.TOPS).toBe(0);
  expect(old.mesh.material.vertexShader).not.toContain('uniform float snowBank;');
  level.decor=[{tag:'mourners-tree',pos:tree,kind:'blossom',seed:71,id:1,yaw:0,scale:1}];
  const fog=shrineFog(level,ground,field)!,courtBanks=fog.mesh.geometry;
  expect(courtBanks.instanceCount).toBe(old.mesh.geometry.instanceCount);
  fog.update({x:101,y:65,z:568},1);
  const snow=fog.mesh.geometry;
  expect(snow).not.toBe(courtBanks);
  expect(snow.instanceCount*snow.index!.count/3).toBeLessThan(15000);
  const {anchor,shape}=snow.attributes;
  let approach=0,roots=0,graves=0;
  for(let i=0;i<anchor.count;i++) {
    const x=anchor.getX(i),z=anchor.getZ(i),height=shape.getY(i);
    if(x>109 && x<113.2){graves++;expect(height).toBeLessThan(1.7);}
    if(z>571 && x<107 && height>1.15){approach++;expect(height).toBeLessThan(1.7);}
    if(Math.hypot(x-tree.x,z-tree.z)<4 && height>1.65)roots++;
  }
  expect(Math.min(approach,roots,graves)).toBeGreaterThan(3);
  expect(fog.mesh.material.uniforms.snowBank.value).toBe(1);
  fog.update({x:35,y:55,z:490},2);
  expect(fog.mesh.geometry).toBe(courtBanks);
  expect(fog.mesh.material.uniforms.snowBank.value).toBe(0);
  let released=false;snow.addEventListener('dispose',()=>{released=true;});fog.off();expect(released).toBe(true);
  old.off();old.mesh.geometry.dispose();old.mesh.material.dispose();courtBanks.dispose();fog.mesh.material.dispose();field.dispose();
});

it('keeps the winter wash after the old court was skipped, with a clear window for five fighters and a rising wisp',()=>{
  const level=makeTestLevel(),field=new T.Texture();
  level.terrain=terrainFromFn(65,518,1,90,100,()=>63);
  const ground=new Heightfield(level.terrain);
  level.forts=[];level.spawns.enemies=[];level.solids=[];
  level.decor=[{tag:'mourners-tree',pos:tree,kind:'blossom',seed:71,id:1,yaw:0,scale:1}];
  const events=new EventBus<GameEvents>(),fog=shrineFog(level,ground,field,events)!;
  expect(fog).toBeDefined();
  const eye={x:99.5,y:66,z:581};
  const actors=[555,558,561,565,569].map(z=>({hp:3,pos:{x:109,y:63,z}}));
  fog.update(eye,8,actors);
  expect(fog.mesh.visible).toBe(true);
  const u=fog.mesh.material.uniforms;
  expect(u.count.value).toBe(5);const drift=u.drift.value.clone();
  events.emit('groundTell',{ownerId:20,kind:'wispRise',a:{x:114.7,y:63,z:562.2},radius:1,duration:1});
  fog.update(eye,8.2,actors);expect(u.count.value).toBe(6);expect(u.drift.value).not.toEqual(drift);
  fog.update(eye,10,actors);expect(u.count.value).toBe(5);
  events.emit('groundTell',{ownerId:21,kind:'rushLane',a:{x:110,y:63,z:562},b:{x:115,y:63,z:562},halfWidth:.72,duration:.6});
  fog.update(eye,10.1,actors);expect(u.count.value).toBeGreaterThan(7);
  events.emit('playerRespawn',{pos:tree} as GameEvents['playerRespawn']);
  fog.update(eye,10.2,actors);expect(u.count.value).toBe(5);
  fog.update({...eye,y:83},11);expect(fog.mesh.visible).toBe(false);
  fog.update({x:12,y:53,z:496},12);expect(fog.mesh.visible).toBe(false);
  fog.off();fog.mesh.geometry.dispose();fog.mesh.material.dispose();field.dispose();
});
