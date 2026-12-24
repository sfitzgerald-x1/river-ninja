import * as T from 'three';
import { expect,it,vi } from 'vitest';
import { InkWorldRenderer } from './index';
import { makeTestLevel } from '../../core/testLevel';
import { terrainFromFn,Heightfield } from '../../core/terrain';
import type { GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { Sim } from '../../core/sim';
import { HeartBattles } from '../../game/battles';
import { applySaveToLevel, parseSave, serializeSave } from '../../game/runSave';
import { winterTree } from './cemetery/winterTree';
import { shrineFog } from './cemetery/fog';
import { plantFloor } from './forestFloor';
import { WalkingPaths } from './paths';

import { drawStone, isMemorial, mourners } from './cemetery/mourners';
import { Brush } from './cemetery/brush';
import { MOURNERS, mournersAfterStretch } from '../../world/journey/mourners';

it('fits the actual caps and post, including all leaning stones, without adding a scene when absent',()=>{
  const level=makeTestLevel();
  level.terrain=terrainFromFn(65,518,1,90,100,(x,z)=>63+.003*x+.001*z);
  level.solids=[];level.decor=[];
  const ground=new Heightfield(level.terrain),field=new T.Texture();
  expect(mourners(level,ground,field)).toBeUndefined();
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
  field.dispose();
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

// Only the canvas textures are absent in Node. Use the real placement job,
// well, battle dispatcher and cemetery, including the first frame after a load.
vi.mock('./contact',()=>({contact:()=>({})}));
vi.mock('./pigment',async original=>({
  ...await original<typeof import('./pigment')>(),inkField:()=>new T.Texture(),
}));

function memorialLevel() {
  const level=makeTestLevel();
  level.terrain=terrainFromFn(65,518,1,90,100,()=>63);
  level.zones=[];level.forts=[];level.rivers=[];level.paths=[];level.pickups=[];level.solids=[];level.decor=[];
  mournersAfterStretch(level,{} as Parameters<typeof mournersAfterStretch>[1],
    {cuts:[{}]} as Parameters<typeof mournersAfterStretch>[2]);
  level.hunts=[];
  return level;
}

it('pairs the six offerings with just their well and preserves the other votives',()=>{
  const world=new InkWorldRenderer(),scene=new T.Scene(),was=MOURNERS.on;
  try {
    MOURNERS.on=true;
    const level=memorialLevel();
    const well=level.decor.find(d=>d.tag==='heart-well')!;
    const other={...well,id:700,pos:{...well.pos,x:74}};
    level.decor.unshift(other);
    // Drawn order is by the authored wick number, not the current array order.
    const candles=level.decor.filter(d=>d.tag==='mourners-candle');
    candles.forEach((d,i)=>{d.id=800-i;});
    level.battles=[{groupId:32,gap:.4,well:other.pos},{groupId:71,gap:.4,well:well.pos,wisps:{from:tree}}];
    const renderer={shadowMap:{}} as T.WebGLRenderer;
    world.init(level,scene,renderer);
    const wells=scene.getObjectsByProperty('name','Drinking well');
    expect(wells).toHaveLength(2);
    const lid=wells[1].getObjectByName('Well lid')!,water=wells[1].getObjectByName('Well water')!;
    expect(scene.getObjectsByProperty('name','Snow elder')).toHaveLength(1);
    const lights=scene.getObjectByName('Six offerings') as T.InstancedMesh;
    const pools=scene.getObjectByName('Amber on snow') as T.InstancedMesh;
    const masonry=scene.getObjectByName('Hollow and memorials') as T.Mesh<T.BufferGeometry,T.MeshLambertMaterial>;
    const shader={uniforms:{},vertexShader:'',fragmentShader:'#include <color_fragment>'} as T.WebGLProgramParametersWithUniforms;
    masonry.material.onBeforeCompile(shader,renderer);
    const count=MOURNERS.votives.at.length,mat=new T.Matrix4();
    const won={groupId:71,state:'won' as const,outside:0};
    world.setBattles([won]);
    expect(lights.count).toBe(count);expect(lid.visible).toBe(false);expect(water.visible).toBe(true);
    expect(wells[0].getObjectByName('Well lid')!.visible).toBe(true);
    world.setBattles([{...won,drunk:true}]);expect(water.visible).toBe(false);
    for(const state of ['waiting','asleep'] as const) {
      world.setBattles([{...won,groupId:32},{...won,state}]);
      expect(lights.count).toBe(count+6);expect(lid.visible).toBe(true);
    }
    for(const risen of [0,1,1,2,4,5,6,0]) {
      world.setBattles([{...won,state:'fighting',wisps:{risen,of:6}}]);
      expect(lights.count).toBe(count+6-risen);
      expect(pools.count).toBe(lights.count);
      expect(shader.uniforms.litWicks.value).toBe(lights.count);
      if(risen<6) {
        lights.getMatrixAt(lights.count-1,mat);
        expect(mat.elements[14]).toBeCloseTo(candles[risen].pos.z,3);
      }
    }
    world.setBattles([{...won,opening:.5}]);
    expect(pools.count).toBe(count);expect(pools.visible).toBe(true);expect(lid.visible).toBe(true);
    world.setBattles([won]);expect(lid.visible).toBe(false);
    const released=vi.spyOn(lights,'dispose'),poolRelease=vi.spyOn(pools,'dispose');
    world.dispose();expect(released).toHaveBeenCalledTimes(1);expect(poolRelease).toHaveBeenCalledTimes(1);
    MOURNERS.on=false;
    // A stale prebuilt marker must not enable the new scene by itself.
    level.decor.find(d=>d.tag==='mourners-tree')!.kind='routeMarker';
    world.init(level,scene,renderer);
    expect(scene.getObjectByName('Mourners')).toBeUndefined();
    expect(scene.getObjectsByProperty('name','Drinking well')).toHaveLength(2);
  } finally {MOURNERS.on=was;world.dispose();vi.restoreAllMocks();}
});

it('opens a saved well before the first frame even after the defeated group has been removed',()=>{
  const world=new InkWorldRenderer(),scene=new T.Scene(),was=MOURNERS.on;
  try {
    MOURNERS.on=true;
    const level=memorialLevel();
    const well=level.decor.find(d=>d.tag==='heart-well')!.pos;
    level.battles=[{groupId:71,gap:.4,ground:[level.bounds],well,wisps:{from:tree}}];
    level.spawns.enemies=[{id:701,groupId:71,kind:'ninja',yaw:0,pos:{...tree}}];
    const key={level:'ascent',seed:1};
    const save=parseSave(serializeSave({v:1,...key,shrine:null,shrines:[],pose:null,time:90,kills:1,deaths:0,bosses:0,
      beaten:[],rung:[],abilities:[],killed:[],counted:[701],spent:[],savedAt:0,battles:[71]}),key)!;
    const battles=new HeartBattles(level,save,{sim:new Sim(level),spawn:vi.fn()});
    expect(applySaveToLevel(level,save)).toEqual([701]);
    world.init(level,scene,{shadowMap:{}} as T.WebGLRenderer);
    world.setBattles(battles.list());
    const fog=scene.getObjectByName('Sunken shrine mist') as T.Mesh<T.BufferGeometry,T.ShaderMaterial>;
    const cuts:T.Vector4[]=fog.material.uniforms.tops.value;
    // From either bank the window must include both sides of the stone foot, not just the former seal.
    for(const side of [-1,1]) {
      expect(cuts.some(c=>Math.hypot(c.x-well.x-side*1.12,1.18*(c.y-well.y),c.z-well.z)<c.w)).toBe(true);
    }
    expect(scene.getObjectByName('Well seal')!.visible).toBe(false);
    expect(scene.getObjectByName('Well lid')!.visible).toBe(false);
    expect(scene.getObjectByName('Well water')!.visible).toBe(true);
    expect((scene.getObjectByName('Six offerings') as T.InstancedMesh).count).toBe(MOURNERS.votives.at.length);
  } finally {MOURNERS.on=was;world.dispose();}
});
