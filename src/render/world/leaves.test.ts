import * as T from 'three';
import { expect, it } from 'vitest';
import { makeTestLevel } from '../../core/testLevel';
import type { CharacterView } from '../../core/contract';
import { terrainFromFn } from '../../core/terrain';
import { mapleLeaves } from './leaves';
import { WindDrift } from '../vfx/wind';
import { cultivar } from './nature';

it('sheds from dense crowns across cell seams, not from isolated trees or the cliff above',()=>{
  const level=makeTestLevel();
  level.terrain=terrainFromFn(-24,-24,1,49,49,()=>0);
  level.decor=(['maple','blossom','bamboo','pine','pine','bamboo','pine'] as const).map((kind,id)=>({
    kind,id,scale:1,seed:id,yaw:0,tag:id===3?'cedar':undefined,
    pos:{x:id===5?-15:6+id,y:id===6?15:0,z:0},
  }));
  const {mesh,update}=mapleLeaves(level),eye=new T.Vector3();
  update(eye,0);
  const m=new T.Matrix4(),counts=[0,0,0,0,0];
  for(let i=0;i<mesh.count;i++) {
    mesh.getMatrixAt(i,m);
    const e=m.elements;
    if(e[1]===0) continue;
    counts[e[3]]++;
    if(e[3]===2) {
      expect(e[13]+e[1]).toBeGreaterThan(6.7);
      expect(Math.hypot(e[12]-2.6-8,e[14])).toBeLessThan(.851);
    }
  }
  expect(counts).toEqual([28,12,2,3,3]);
  const array=mesh.instanceMatrix.array;
  update(eye.set(45,0,0),1);
  expect(mesh.visible).toBe(false);
  update(eye.set(7,0,0),2);
  expect(mesh.instanceMatrix.array).toBe(array);
  mesh.dispose();mesh.material.dispose();mesh.geometry.dispose();
});

it('follows shared drift to each landing without moving the carpet or reuploading a stationary view',()=>{
  const level=makeTestLevel(),eye=new T.Vector3(0,2,0);
  level.terrain=terrainFromFn(-16,-16,1,33,33,()=>0);
  level.decor=[{kind:'blossom',seed:91,id:1,scale:2,yaw:0,pos:{x:0,y:0,z:0}}];
  const {mesh,update}=mapleLeaves(level);
  update(eye,0);
  const data=mesh.instanceMatrix.array.slice(), version=mesh.instanceMatrix.version;
  const table:Float32Array=mesh.material.uniforms.before.value;
  expect(table.length).toBeGreaterThanOrEqual(2*(1+Math.ceil(1/.044)));
  for(const t of [0,20,40,60,80,100,120.25,0]) {
    update(eye,t);
    expect(mesh.material.uniforms.before.value).toBe(table);
    for (const s of [0,1,7,13,23]) {
      const way=new WindDrift();way.to(t);way.to(t+s);
      expect(table[2*s]).toBeCloseTo(-way.x,5);
      expect(table[2*s+1]).toBeCloseTo(-way.z,5);
    }
  }
  expect(mesh.instanceMatrix.version).toBe(version);
  expect(mesh.instanceMatrix.array).toEqual(data);
  mesh.dispose();mesh.material.dispose();mesh.geometry.dispose();
});

it('keeps red leaves out of summer stands and suppresses shedding above the snow line',()=>{
  const level=makeTestLevel();level.terrain=terrainFromFn(-16,-16,1,33,33,()=>10);
  level.decor=Array.from({length:5},(_,i)=>({kind:'maple',seed:i,id:i,tag:'summer',pos:{x:i,y:10,z:0},scale:1,yaw:0}));
  const count=()=>{
    const {mesh,update}=mapleLeaves(level);update(new T.Vector3(0,10,0),0);
    mesh.dispose();mesh.geometry.dispose();mesh.material.dispose();return mesh.count;
  };
  expect(count()).toBe(0);
  for(const d of level.decor) d.tag='slope summer';
  expect(count()).toBe(0);
  for(const d of level.decor) d.kind='bamboo';
  level.backdrop.snow={line:11,full:15};expect(count()).toBe(10);
  level.backdrop.snow.line=9;expect(count()).toBe(0);
});

it('reserves a single wind buffer for the den shower, fallen carpet and floating leaves',()=>{
  const level=makeTestLevel();
  level.terrain=terrainFromFn(-32,-32,1,65,65,x=>Math.min(0,x+14));
  level.paths=[];
  level.rivers=[{points:[{x:-19,y:-14},{x:-19,y:14}],surfaceY:[-1,-1],widths:[7,7],flow:1}];
  level.decor=[{kind:'maple',id:1,seed:48,yaw:0,scale:27/8.6,pos:{x:0,y:0,z:0},tag:'den-maple'}];
  const eye=new T.Vector3(0,2,0);
  const ordinary=mapleLeaves({...level,decor:[{...level.decor[0],tag:undefined}]}).mesh;
  expect(ordinary.material.defines.DEN_MAPLE).toBeUndefined();
  expect(ordinary.instanceMatrix.count).toBe(0);
  ordinary.dispose();ordinary.geometry.dispose();ordinary.material.dispose();
  level.decor.push({...level.decor[0],id:2,kind:'routeMarker',tag:'heart-well',pos:{x:4.5,y:0,z:0}});
  const {mesh,update}=mapleLeaves(level);
  update(eye,1);
  const m=new T.Matrix4(), air=[0,0,0,0];
  let floating=0,inner=0,outer=0,well=0,opposite=0;
  for(let i=0;i<mesh.count;i++) {
    mesh.getMatrixAt(i,m);
    const e=m.elements, x=e[12],y=e[13],z=e[14];
    if(e[1]>0) air[Number(x>0)+2*Number(z>0)]++;
    else if(x<-14) {
      expect(Math.abs(x+19)).toBeLessThan(3.5);
      expect(y).toBeGreaterThan(-1);expect(y).toBeLessThan(-.97);floating++;
    } else {
      if(Math.hypot(x,z)<6) inner++; else outer++;
      if(Math.hypot(x-4.5,z)<3.7) well++;
      if(Math.hypot(x+4.5,z)<3.7) opposite++;
    }
  }
  expect(Math.min(...air)).toBeGreaterThan(375);
  expect(air.reduce((a,b)=>a+b)).toBe(1920);
  expect(floating).toBeGreaterThan(30);
  expect(well-opposite).toBeGreaterThan(55);
  expect(inner).toBeGreaterThan(137);expect(inner/36).toBeGreaterThan(outer/100);
  expect(mesh.count).toBeLessThanOrEqual(32*84);
  const version=mesh.instanceMatrix.version;
  update(eye,15);expect(mesh.instanceMatrix.version).toBe(version);
  mesh.dispose();mesh.geometry.dispose();mesh.material.dispose();
});

it('keeps the campfire shower across the whole crown at the ring entrance and opens both tells on their first frame',()=>{
  const level=makeTestLevel(),eye=new T.Vector3(12,4,-11);
  level.terrain=terrainFromFn(-32,-32,1,65,65,()=>0);
  // Enough nearby trees to crowd out the whole cherry if nearer clusters go first.
  level.decor=Array.from({length:80},(_,id)=>({kind:'blossom',id,seed:id,scale:1,yaw:0,pos:{x:12,y:0,z:-11}}));
  level.decor.push({kind:'blossom',tag:'campfire-cherry',id:90,seed:53393,scale:2.3,yaw:0,pos:{x:0,y:0,z:0}});
  const {mesh,update}=mapleLeaves(level);
  update(eye,0);
  const {array,version}=mesh.instanceMatrix, quadrants=[0,0,0,0];
  let outer=0,fall=0;
  for(let j=0;j<mesh.count*16;j+=16) {
    if(array[j+11]!==-1) continue;
    fall++;
    const x=array[j+12], z=array[j+14];
    expect(array[j+1]).toBeGreaterThan(8);
    expect(array[j+8]).toBeGreaterThan(.6);
    expect(Math.hypot(x+5.6,z+5.2)).toBeGreaterThan(3);
    if(Math.hypot(x,z)>10) outer++;
    if(Math.hypot(x,z)>5) quadrants[Number(x>0)+2*Number(z>0)]++;
  }
  expect(Math.min(...quadrants)).toBeGreaterThan(160);
  expect(outer).toBeGreaterThan(550);
  expect(fall).toBe(2520);
  expect(mesh.count).toBeLessThanOrEqual(32*84);
  const {tells,tellCount}=mesh.material.uniforms;
  const attackers=[{kind:'ninja',telegraph:'rush',pos:{x:0,y:0,z:-7}},
    {kind:'ninja',telegraph:'slash',pos:{x:2,y:0,z:1}}] as CharacterView[];
  expect(tellCount.value).toBe(0);
  update(eye,1,attackers);
  expect(tellCount.value).toBe(2);
  expect(tells.value[1].toArray()).toEqual([2,1.3,1]);
  update(eye,2,[]);
  expect(tellCount.value).toBe(0);
  expect(mesh.instanceMatrix.version).toBe(version);
  mesh.dispose();mesh.geometry.dispose();mesh.material.dispose();
});

it('shares the same six hardwood variants and a single bounded wind buffer', () => {
  const level = makeTestLevel();
  level.terrain = terrainFromFn(-16,-16,1,40,40,(x,z) => x*.27+z*.06);
  level.decor = Array.from({length:48},(_,i) => ({
    id:i, seed:i, scale:1, kind:'maple', yaw:0, pos:{ x:0, y:0, z:0 },
  }));
  expect(new Set(level.decor.map(d => cultivar('maple',d.seed,12))).size).toBe(6);
  const leaves = mapleLeaves(level), { mesh } = leaves;
  const eye = new T.Vector3();
  leaves.update(eye,1);
  expect(mesh.count).toBe(32*84);
  const m = new T.Matrix4();
  let grounded = 0;
  for(let i=0;i<84;i++) {
    mesh.getMatrixAt(i,m);
    if(m.elements[1] !== 0) continue;
    const [x,y,z] = m.elements.slice(12);
    expect(y - x*.27 - z*.06).toBeCloseTo(.027,5);
    grounded++;
  }
  expect(grounded).toBe(56);
  const version = mesh.instanceMatrix.version;
  leaves.update(eye,20);
  expect(mesh.instanceMatrix.version).toBe(version);
  expect(mesh.material.uniforms.time.value).toBe(20);
  leaves.update(eye.set(0,0,65),21);
  expect(mesh.visible).toBe(false);
  mesh.dispose(); mesh.material.dispose(); mesh.geometry.dispose();
});
