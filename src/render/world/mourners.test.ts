import * as T from 'three';
import { expect,it } from 'vitest';
import { makeTestLevel } from '../../core/testLevel';
import { terrainFromFn,Heightfield } from '../../core/terrain';
import type { GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { winterTree } from './cemetery/winterTree';
import { drinkingWell, type PipWell } from './drinkingWell';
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

it('keeps a weathered, unbroken rock face behind the last grave without covering the fighting floor',()=>{
  const level=makeTestLevel(),field=new T.Texture(),mat=new T.MeshBasicMaterial();
  const ground=new Heightfield(terrainFromFn(65,518,1,90,100,x=>63+Math.max(0,x-122)*12));
  level.decor=[{tag:'mourners-tree',pos:tree,kind:'blossom',seed:71,id:1,yaw:0,scale:1},
    {tag:'heart-well',pos:{x:95.5,y:63,z:562.9},kind:'routeMarker',id:2,seed:0,yaw:0,scale:1}];
  const {root}=mourners(level,ground,field,mat)!;
  const face=root.getObjectByName('Hollow and memorials') as T.Mesh;
  const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(1,0,0));
  for(const z of [555.1,558.9,560.3,562.6,567.2]) {
    const profile=[];
    for(let h=.1;h<5;h+=.23) {
      ray.ray.origin.set(120.4,63+h,z);
      const hit=ray.intersectObject(face)[0];
      expect(hit).toBeDefined();
      // At chase height the old vertical skin stood up to a metre proud
      // of the sloping cut. Allow only a thin coat, even on grazing views.
      const collisionX=122+h/12;
      expect(Math.abs(collisionX-hit.point.x)).toBeLessThan(.015);
      profile.push(hit.point.x);
    }
    expect(Math.max(...profile)-Math.min(...profile)).toBeGreaterThan(.2);
  }
  root.traverse(obj=>{if(obj instanceof T.Mesh){obj.geometry.dispose();obj.material.dispose();}});
  field.dispose();mat.dispose();
});

it('lights the water only between opening the seal and drinking, and resets it',()=>{
  const state:PipWell={pos:{x:95.5,y:63,z:562.9}},field=new T.Texture();
  const well=drinkingWell(state,0,new T.MeshBasicMaterial(),field);
  const spring=well.root.getObjectByName('Spring light')!;
  expect(spring.visible).toBe(false);
  state.litAt=12;well.update(11);expect(spring.visible).toBe(false);
  well.update(13);expect(spring.visible).toBe(true);
  state.drunkAt=14;well.update(14);expect(spring.visible).toBe(false);
  state.litAt=state.drunkAt=undefined;well.update(0);expect(spring.visible).toBe(false);
  well.root.traverse(obj=>{if(obj instanceof T.Mesh){obj.geometry.dispose();obj.material.dispose();}});
  field.dispose();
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
  const well={x:tree.x-2,y:tree.y,z:tree.z+3};
  level.decor.push({tag:'heart-well',pos:well,kind:'routeMarker',id:2,seed:0,yaw:0,scale:1});
  const fog=shrineFog(level,ground,field)!,courtBanks=fog.mesh.geometry;
  const windows:T.Vector4[]=fog.mesh.material.uniforms.tops.value;
  for(const p of [tree,well]) expect(windows.some(v=>v.x===p.x && v.z===p.z && v.y<p.y+.6 && v.w>1.3)).toBe(true);
  expect(courtBanks.instanceCount).toBe(old.mesh.geometry.instanceCount);
  fog.update({x:101,y:65,z:568},1);
  const snow=fog.mesh.geometry;
  expect(snow).not.toBe(courtBanks);
  expect(snow.instanceCount*snow.index!.count/3).toBeLessThan(15000);
  const {anchor,shape}=snow.attributes;
  // Only the tree gets a contact fade. The outer ring retains the full
  // winter bank (height in shape.y, opacity in shape.w), even on a gust.
  expect(windows[windows.length-1]).toMatchObject({x:tree.x,z:tree.z});
  expect(fog.mesh.material.vertexShader).toContain('density*=smoothstep(1.5,2.85,length(root))');
  let approach=0,roots=0,graves=0,hollow=0;
  // Paired gusts must reach each exposed arc, not just the original inner oval.
  const ring=[[98,548],[89,553],[87,562],[87,571],[91,579],[98,579]];
  const cover=ring.map(()=>0);
  for(let i=0;i<anchor.count;i++) {
    const x=anchor.getX(i),z=anchor.getZ(i),height=shape.getY(i);
    if(x>109 && x<113.2){graves++;expect(height).toBeLessThan(1.7);}
    if(z>571 && x>=99 && x<107 && height>1.15){approach++;expect(height).toBeLessThan(1.7);}
    if(Math.hypot(x-tree.x,z-tree.z)<4 && height>1.65)roots++;
    if(height>1.7) {
      if(x>114) {
        hollow++;
        expect(height).toBeGreaterThanOrEqual(1.78);
        expect(height).toBeLessThanOrEqual(2.32);
        expect(shape.getW(i)).toBeCloseTo(.88);
      }
      ring.forEach(([a,b],j)=>{if(Math.hypot(x-a,z-b)<3) cover[j]++;});
    }
  }
  expect(Math.min(...cover)).toBeGreaterThanOrEqual(2);
  expect(Math.min(approach,roots,graves,hollow)).toBeGreaterThan(3);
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
