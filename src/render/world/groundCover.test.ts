import * as T from 'three';
import {expect,it} from 'vitest';
import type {CharacterView, GameEvents} from '../../core/contract';
import {EventBus} from '../../core/events';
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

it('presses a distant fire streak through its rim without repeating into the actor field',()=>{
  const cover=new GroundCover({height:()=>2}), eye=new T.Vector3();
  const a=new T.Vector3(-28,2,-2), b=new T.Vector3(-22,2,2);
  const mark={a,b,radius:.8,strength:1};
  const pressed={count:0,list:[mark,{...mark,a:eye,b:eye}]};
  cover.update(eye,1/60,[],pressed);
  expect(cover.fireMap.value).toBeNull();
  pressed.count=1;
  for(let i=0;i<15;i++) cover.update(eye,1/60,[],pressed);
  const map=cover.fireMap.value!, {data,width}=map.image;
  const value=(x:number,z:number)=>T.DataUtils.fromHalfFloat(data![2*((2*x+width)%width+width*((2*z+width)%width))]);
  for(const [x,z] of [[-28,-2],[-25,0],[-22,2],[-25.5,.5]]) expect(value(x,z)).toBeGreaterThan(.98);
  expect(value(-25,3)).toBe(0);
  expect(value(4,-2)).toBe(0);
  expect(cover.fireBounds.z).toBeLessThan(0);
  expect(cover.pressure.image.data!.every(n=>!n)).toBe(true);
  // Stop receiving marks. The old record is reused immediately by VFX.
  a.x=4;pressed.count=0;
  for(let i=0;i<30;i++) cover.update(eye,1/60,[],pressed);
  expect(value(-25,0)).toBeCloseTo(.067,2);
  for(let i=0;i<30;i++) cover.update(eye,1/60,[]);
  expect(cover.fireMap.value).toBeNull();
  const version=map.version;
  cover.update(eye,1/60,[],pressed);
  expect(map.version).toBe(version);
  cover.dispose();
});

it('extends fire 1.25 m towards the camera only, respecting floor and easing as it turns',()=>{
  const cover=new GroundCover({height:(x,z)=>x===1&&z===2?4:2});
  const eye=new T.Vector3(0,3,12), actors=[actor(0,'player')];
  const mark={a:new T.Vector3(-2,2,0),b:new T.Vector3(2,2,0),radius:.75,strength:1};
  const pressed={count:1,list:[mark]};
  cover.update(eye,.2,actors,pressed);
  const {data,width}=cover.fireMap.value!.image;
  const value=(x:number,z:number)=>T.DataUtils.fromHalfFloat(data![2*(2*x+width*((2*z+width)%width))]);
  expect(value(0,2)).toBe(value(0,0));
  expect(value(1,2)).toBe(0); // raised ground in front
  expect(value(0,-2)).toBe(0);
  expect(value(4,0)).toBe(0);
  expect(value(0,3)).toBeCloseTo(1-T.MathUtils.smoothstep(3-1.25,1.15,1.8),3);
  eye.z=-12;
  const held=value(0,2);
  cover.update(eye,.1,actors,pressed);
  expect(value(0,2)).toBeCloseTo(held*Math.exp(-.54),3);
  expect(value(0,-2)).toBeCloseTo(1-Math.exp(-2.5),3);
  expect(value(0,0)).toBeGreaterThan(.99);
  cover.dispose();
});

it('keeps the old fire pressure around a waiting enemy, even on arrival and during recovery',()=>{
  const cover=new GroundCover({height:()=>2}), eye=new T.Vector3(0,3,12);
  const mark={a:new T.Vector3(-4,2,0),b:new T.Vector3(4,2,0),radius:.75,strength:1};
  const pressed={count:1,list:[mark]};
  const enemy=actor(0,'ninja');enemy.pos.z=2;enemy.awareness='unaware';
  cover.update(eye,.2,[],pressed);
  const {data,width}=cover.fireMap.value!.image;
  const value=(x:number,z:number)=>T.DataUtils.fromHalfFloat(data![2*(2*x+width*((2*z+width)%width))]);
  expect(value(0,2)).toBeGreaterThan(.99);
  cover.update(eye,1/60,[enemy],pressed);
  // The rear rim is an unextended reference, including its feather and easing.
  for(const z of [1,1.5,2,2.5,3]) expect(value(0,z)).toBe(value(0,-z));
  expect(value(0,1.5)).toBeGreaterThan(.4);
  expect(value(0,2)).toBe(0);
  expect(value(4,2)).toBeGreaterThan(.99); // same streak, clear at the other end
  enemy.awareness='alert';
  cover.update(eye,.2,[enemy],pressed);
  expect(value(0,2)).toBeGreaterThan(.99);
  enemy.awareness='unaware';
  cover.update(eye,1/60,[enemy]);
  expect(value(0,2)).toBe(0);
  expect(value(0,1.5)).toBe(value(0,-1.5));
  expect(value(4,2)).toBeGreaterThan(.8);
  cover.dispose();
});

it('holds the fire field unchanged during ordinary pause, even during recovery',()=>{
  const cover=new GroundCover({height:()=>2}), eye=new T.Vector3(0,2,0);
  cover.update(eye,.2,[],{count:1,list:[{a:eye,b:eye,radius:.75,strength:1}]});
  cover.update(eye,.1,[]);
  const map=cover.fireMap.value!, version=map.version, bounds=cover.fireBounds.clone();
  cover.update(eye,0,[]);
  expect(cover.fireMap.value).toBe(map);
  expect(map.version).toBe(version);
  expect(cover.fireBounds).toEqual(bounds);
  cover.dispose();
});

it.each(['playerRespawn','runEnd'] as const)('clears fire immediately on %s',event=>{
  const events=new EventBus<GameEvents>(), cover=new GroundCover({height:()=>2},events);
  const eye=new T.Vector3(0,2,0);
  const pressed={count:1,list:[{a:eye,b:eye,radius:.75,strength:1}]};
  cover.update(eye,.2,[],pressed);
  expect(cover.fireMap.value).not.toBeNull();
  pressed.count=0;
  if(event==='playerRespawn') events.emit(event,{pos:eye});
  else events.emit(event,{result:{time:1,kills:0,bosses:4,completed:true,at:1},rank:null});
  expect(cover.fireMap.value).toBeNull();
  expect(cover.fireBounds.x).toBeGreaterThan(cover.fireBounds.z);
  cover.update(eye,event==='runEnd'?0:1/60,[],pressed);
  expect(cover.fireMap.value).toBeNull();
  cover.dispose();
});

it('respects floor height and strength, including overlapping point warnings and a teleport',()=>{
  const cover=new GroundCover({height:()=>2}), eye=new T.Vector3();
  const mark=(y:number,strength:number)=>{
    const a=new T.Vector3(0,y,0);
    return {a,b:a,radius:.75,strength};
  };
  const list=[mark(4,1),mark(2,.5),mark(2,.25)];
  cover.update(eye,.25,[],{count:1,list});
  expect(cover.fireMap.value).toBeNull();
  cover.update(eye,.25,[],{count:3,list});
  const map=cover.fireMap.value!;
  expect(T.DataUtils.fromHalfFloat(map.image.data![0])).toBeCloseTo(.5,2);
  eye.x=map.image.width*.5;
  cover.update(eye,.016,[],{count:3,list});
  expect(cover.fireMap.value).toBeNull();
  cover.dispose();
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
    c.position.set(0,.56,z);
    // Aim down the chest ray, not Three's default -Z (away from the patch).
    // At the player, turn back across the same clumps.
    c.lookAt(0,player.height*.60,z===0?-2:0);
    grove.update(c,.016,[player]); sight.update(c,.016,[player]);
    for(const kind of ['grass','cover','reeds','fern','sasa','bush','scrub']) {
      // A shadow base alone is not evidence of the fine strokes.
      const m=grove.meshes.find(m=>m.name.startsWith(kind+'-')&&m.name.endsWith('-near'))!;
      expect(m.visible,kind).toBe(true);expect(m.count,kind).toBeGreaterThan(0);
      expect(m.geometry.attributes.bladeHeight.count).toBe(m.geometry.attributes.position.count);
      expect(m.userData.sightSlots).toBeUndefined();
    }
    expect(sight.active).toBe(0);
  }
  sight.dispose();
  for(const m of grove.meshes) {m.dispose();m.geometry.dispose()}
  for(const material of new Set(grove.meshes.map(m=>m.material as T.Material))) material.dispose();
});
