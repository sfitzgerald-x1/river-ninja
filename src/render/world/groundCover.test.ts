import * as T from 'three';
import {expect,it} from 'vitest';
import type {CharacterView} from '../../core/contract';
import {makeTestLevel} from '../../core/testLevel';
import {box3} from '../../core/math';
import {Sight} from '../ink/sight';
import {GroundCover} from './groundCover';
import {Grove} from './grove';

function actor(x:number,kind:'ninja'|'player') {
  return {kind,pos:{x,y:2,z:0},vel:{x:0,y:0,z:5},height:1.8,hp:5} as CharacterView;
}

it.each([30,60,120])('bends away from both actors and settles without bouncing at %i Hz',hz=>{
  const field=new GroundCover({height:()=>2}), eye=new T.Vector3(0,3,-5),actors=[actor(4,'ninja'),actor(0,'player')];
  const store=field.pressure.image.data!;
  const value=(x:number)=>T.DataUtils.fromHalfFloat(store[4*((2*x)&63)]);
  for(let i=0;i<hz/4;i++) field.update(eye,1/hz,actors);
  for(const x of [0,4]) {
    expect(value(x-.5)).toBeLessThan(-.17);expect(value(x+.5)).toBeGreaterThan(.17);
    expect(value(x+1)).toBe(0);
  }
  const held=value(.5);
  field.update(eye,0,[]);
  expect(value(.5)).toBe(held);
  for(let i=0;i<hz;i++) {
    const prior=value(.5);
    field.update(eye,1/hz,[]);
    expect(value(.5)).toBeLessThanOrEqual(prior);
    if(i===hz/2) expect(value(.5)).toBeGreaterThan(0);
  }
  expect(store.every(n=>!n)).toBe(true);
  expect(field.pressure.image.data).toBe(store);
  field.pressure.dispose();
});

it('preserves a moving ground stamp when a stronger stamp crosses two metres overhead',()=>{
  const field=new GroundCover({height:()=>2}), eye=new T.Vector3(0,3,-5);
  const a=actor(0,'ninja'),b=actor(.5,'player');
  b.pos.y+=2;
  const lean=()=>T.DataUtils.fromHalfFloat(field.pressure.image.data![4]);
  for(let i=0;i<30;i++) field.update(eye,1/60,[a]);
  const held=lean();
  expect(held).toBeGreaterThan(.17);
  for(const actors of [[a,b],[b,a]]) {
    field.update(eye,1/60,actors);
    expect(lean()).toBeCloseTo(held,3);
  }
  field.update(eye,1/60,[b]);
  expect(lean()).toBeCloseTo(held*Math.exp(-6.7/60),3);
  for(let i=0;i<60;i++) field.update(eye,1/60,[b]);
  expect(lean()).toBe(0);
  field.pressure.dispose();
});

it('keeps every low species in the near pass across the chest ray, including draped stealth grass',()=>{
  const level=makeTestLevel(); level.solids=[];level.paths=[];
  level.zones=[{kind:'grass',id:1,box:box3(-1,0,-1,1,1.2,1)}];
  level.decor=['fern','sasa','shrub','shrub',undefined,undefined].map((tag,id)=>({
    id,seed:id,tag,kind:id===3?'maple':id===4?'reeds':'grass',pos:{x:0,y:0,z:-2},scale:.65,yaw:0,
  }));
  const sight=new Sight(), grove=new Grove(level,undefined,undefined,undefined,undefined,sight);
  const c=new T.PerspectiveCamera(),player=actor(0,'player'); player.pos.y=0;player.height=.92;
  for(const z of [-6,-2,0]) {
    c.position.set(0,.56,z); grove.update(c,.016,[player]); sight.update(c,.016,[player]);
    for(const kind of ['grass','cover','reeds','fern','sasa','bush','scrub']) {
      const m=grove.meshes.find(m=>m.visible&&m.name.startsWith(kind+'-'))!;
      expect(m.name).toMatch(/-near$/);expect(m.count).toBeGreaterThan(0);
      expect(m.geometry.attributes.bladeHeight.count).toBe(m.geometry.attributes.position.count);
      expect(m.userData.sightSlots).toBeUndefined();
    }
    expect(sight.active).toBe(0);
  }
  sight.dispose();
  for(const m of grove.meshes) {m.dispose();m.geometry.dispose()}
  for(const material of new Set(grove.meshes.map(m=>m.material as T.Material))) material.dispose();
});
