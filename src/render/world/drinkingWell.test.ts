import { afterEach, expect, it, vi } from 'vitest';
import * as T from 'three';
import type { BattleView, Decor, GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { InkWorldRenderer } from './index';

// Only the canvas textures are absent in Node. Exercise init → setBattles →
// update in the same order as the game, including a fresh level after a load.
vi.mock('./contact',()=>({contact:()=>({})}));
vi.mock('./pigment',async original=>({
  ...await original<typeof import('./pigment')>(),inkField:()=>new T.Texture(),
}));
const world=new InkWorldRenderer(), scene=new T.Scene(), camera=new T.PerspectiveCamera();
afterEach(()=>{world.dispose();vi.restoreAllMocks();});
const pos={x:-6,y:0,z:3};
const won:BattleView={groupId:71,state:'won',outside:0};
function init(events?:EventBus<GameEvents>, clock=()=>12) {
  const level=makeTestLevel();
  level.terrain=terrainFromFn(-24,-24,1,49,49,()=>0);
  level.zones=[]; level.forts=[]; level.rivers=[]; level.paths=[]; level.pickups=[];
  level.decor=[-6,0,6].map((x,id):Decor=>({
    id,pos:{...pos,x},kind:'routeMarker',tag:'heart-well',yaw:.65,seed:1,scale:1,
  }));
  level.solids=[
    {id:1,material:'stone',shape:'cylinder',tag:'heart-well',box:box3(-7.15,-.6,1.85,-4.85,2.37,4.15)},
    {id:2,material:'roof',shape:'cylinder',tag:'heart-well-roof',box:box3(-7.35,2.37,1.65,-4.65,3.6,4.35)},
  ];
  level.battles=[{groupId:28,gap:.4,well:{...pos,x:0}},{groupId:32,gap:.4},
    {groupId:71,gap:.4,well:{...pos,z:3.0004}}];
  world.init(level,scene,{shadowMap:{}} as T.WebGLRenderer,events,clock);
  return scene.getObjectsByProperty('name','Drinking well');
}
function part(w:T.Object3D,name:string) {return w.getObjectByName(name) as T.Mesh;}
function expectLock(w:T.Object3D,locked:boolean) {
  const chains=w.getObjectsByProperty('name','Well chain');
  expect(chains).toHaveLength(2);
  for(const m of [...chains,part(w,'Well lid'),part(w,'Well seal')]) expect(m.visible).toBe(locked);
}

it('places one per marker, sharing geometry but not poses; a saved win and a saved drink apply before drawing',()=>{
  const wells=init(new EventBus<GameEvents>());
  expect(wells).toHaveLength(3);
  const [open,spent,unassigned]=wells;
  expect(open.position.toArray()).toEqual([-6,0,3]);
  expect(open.rotation.y).toBe(.65);
  expect(world.weatherCover().some(({min,max})=>min.x<=-6 && max.x>=-6 && min.y<=3 && max.y>=3 && min.z<=3 && max.z>=3)).toBe(true);
  expect(scene.getObjectByName('Spring light')).toBeUndefined();
  expect(part(open,'Ring and roof').geometry).toBe(part(spent,'Ring and roof').geometry);
  world.setBattles([won,{...won,groupId:32},{...won,groupId:28,drunk:true}]);
  expectLock(open,false);expectLock(spent,false);expectLock(unassigned,true);
  expect(part(open,'Well water').visible).toBe(true);
  expect(new T.Box3().setFromObject(part(open,'Well water')).max.y).toBeCloseTo(.76);
  expect(part(spent,'Well water').visible).toBe(false);
});

it('drops the lock and slides the lid on the victory clock; no restart on repeated views or pause',()=>{
  const events=new EventBus<GameEvents>(), [a,b]=init(events);
  for(const state of ['waiting','asleep','fighting'] as const) {
    world.setBattles([{...won,state}]);expectLock(a,true);
  }
  events.emit('wellOpened',{groupId:71,pos});
  const frame=(t:number)=>{world.setBattles([won]);world.update(camera,t,0);};
  frame(12.5);
  const lid=part(a,'Well lid'), z=lid.position.z;
  expect(z).toBeLessThan(0);
  expect(part(a,'Well seal').position.y).toBeLessThan(1);
  for(const chain of a.getObjectsByProperty('name','Well chain')) expect(chain.position.y).toBeLessThan(1);
  frame(12.5);expect(lid.position.z).toBe(z);
  frame(12.95);expect(part(a,'Well seal').visible).toBe(false);expect(lid.visible).toBe(true);
  expect(lid.position.z).toBeLessThan(-1);
  frame(13.2);expectLock(a,false);expectLock(b,true);
  world.setBattles([{...won,drunk:true}]);expectLock(a,false);expect(part(a,'Well water').visible).toBe(false);
  world.setBattles([{...won,state:'waiting'}]);expectLock(a,true);expect(lid.position.z).toBeCloseTo(0);
  expect(part(a,'Well water').visible).toBe(true);
});

it('plays a view-only win without an event bus and releases shared assets and the event hook on reinit',()=>{
  const events=new EventBus<GameEvents>(), clock=vi.fn(()=>12), [old]=init(events,clock);
  const geometry=vi.spyOn(part(old,'Ring and roof').geometry,'dispose');
  const shader=vi.spyOn(part(old,'Well seal').material as T.Material,'dispose');
  const [a]=init();
  clock.mockClear();events.emit('wellOpened',{groupId:71,pos});expect(clock).not.toHaveBeenCalled();
  expect(geometry).toHaveBeenCalledTimes(1);expect(shader).toHaveBeenCalledTimes(1);
  expect(scene.getObjectsByProperty('name','Drinking well')).toHaveLength(3);
  world.setBattles([{...won,state:'fighting'}]);world.setBattles([won]);world.update(camera,3,0);
  expectLock(a,true);world.update(camera,4.2,0);expectLock(a,false);
});
