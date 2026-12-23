import * as T from 'three';
import { expect, it, vi } from 'vitest';
import type { CharacterView, GameEvents, ProjectileView, River, Solid } from '../../core/contract';
import { EventBus } from '../../core/events';
import { box3 } from '../../core/math';
import { riverSample } from '../../core/physics';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { BANDIT_MOAT_STRIPS } from '../../world/banditMoatWater';
import { InkWorldRenderer } from './index';
import { Koi } from './koi';

vi.mock('./contact', () => ({ contact: () => ({}) }));
vi.mock('./pigment', async original => ({
  ...await original<typeof import('./pigment')>(), inkField: () => new T.Texture(),
}));
const dt=1/60;
function lake(x=0,z=0):River {
  return {flow:0,points:[{x:x-.1,y:z},{x:x+.1,y:z}],surfaceY:[2,2],widths:[16,16]};
}
function garden(solids:Solid[]=[],bed=(x:number,z:number)=>1) {
  const terrain=new Heightfield(terrainFromFn(-15,-15,.25,121,121,bed));
  const camera=new T.PerspectiveCamera(65,1,.1,200),events=new EventBus<GameEvents>();
  camera.position.set(0,9,3); camera.lookAt(0,2,0);camera.updateMatrixWorld();
  const water=lake(),root=new T.Group(),koi=new Koi(root,[water],terrain,solids,events);
  return {koi,root,camera,events,terrain,water,pool:koi.pools[0],school:koi.pools[0].groups[0]};
}

it('adds one wash to each still garden pond, never to a river, paddy or painted ice; releases it with the world',()=>{
  const level=makeTestLevel(),world=new InkWorldRenderer(),scene=new T.Scene();
  // The rice terrace needs shallow water for the village's actual rice mesh.
  level.terrain=terrainFromFn(-48,-48,1,97,97,x=>x<-15?1.65:1);
  level.terrain.paint=level.terrain.heights.map((_,i)=>i%97>76?5:0);
  level.zones=[];level.forts=[];level.paths=[];level.pickups=[];level.solids=[];
  level.decor=[{id:1,kind:'reeds',tag:'paddy',pos:{x:-26,y:2,z:10},scale:1,yaw:0,seed:1}];
  level.rivers=[lake(),lake(18),lake(38),lake(-26,10),{...lake(-20,-20),flow:1},{...lake(0,-20),surfaceY:[2,1]}];
  const meshes:T.Mesh[]=[];
  try {
    world.init(level,scene,{shadowMap:{}} as T.WebGLRenderer);
    scene.traverse(o=>{ if(o instanceof T.Mesh&&o.name==='pond-koi') meshes.push(o); });
    expect(meshes).toHaveLength(2);
    expect(meshes.map(o=>o.geometry.boundingSphere!.center.x)).toEqual([0,18]);
    const dispose=vi.spyOn(meshes[0].geometry,'dispose');
    world.dispose(); expect(dispose).toHaveBeenCalledTimes(1);
  } finally {world.dispose();}
});

it('finds the spring garden’s wading lake by its water and banks, even above the snow line',()=>{
  const x=53.2,z=890,rx=6.6,rz=4.5,y=67.85;
  const terrain=new Heightfield(terrainFromFn(40,880,.25,101,81,(u,v)=>
    ((u-x)/rx)**2+((v-z)/rz)**2<1?67.2:68));
  const river={flow:0,points:[{x:x-rx,y:z},{x:x+rx,y:z}],surfaceY:[y,y],widths:[2*rz,2*rz]};
  const koi=new Koi(new T.Group(),[river],terrain,[]);
  expect(koi.pools).toHaveLength(1);
  expect(koi.pools[0].mesh.material.uniforms.water.value).toBe(y);
  expect(koi.pools[0].groups[0].fish.every(f=>terrain.height(f.x,f.z)<y)).toBe(true);
});

it('excludes both still strips of the moat and ankle-deep channels',()=>{
  const {terrain}=garden();
  const strips=Object.values(BANDIT_MOAT_STRIPS).map(points=>({flow:0,points:points.map(([x,y])=>({x,y})),
    widths:points.map(p=>p[2]),surfaceY:points.map(()=>2)}));
  const fish=new Koi(new T.Group(),[...strips,{...lake(),surfaceY:[1.09,1.09]}],terrain,[]);
  expect(fish.pools).toHaveLength(0);
});

it('pauses without drift, culls out of sight and leaves one draw with all three colour families and a fixed expanding ring',()=>{
  const {koi,school,pool,camera,root}=garden();
  expect(root.children).toEqual([pool.mesh]);
  expect(pool.mesh.geometry.index!.count).toBe(12);
  expect(pool.mesh.material.depthWrite).toBe(false);
  expect(pool.mesh.userData.skipForegroundReplay).toBe(true);
  expect(school.fish.length).toBeGreaterThanOrEqual(4);expect(school.fish.length).toBeLessThanOrEqual(8);
  expect(school.fish.every(f=>f.size>=.25&&f.size<=.6)).toBe(true);
  expect(new Set(school.fish.map(f=>Math.floor(f.pigment)))).toEqual(new Set([0,1,2,3]));
  const first=school.fish[0];first.nextRise=0;
  koi.update(camera,dt); const before=pool.strokes.array.slice(), at=[first.rx,first.rz];
  expect(pool.mesh.visible).toBe(true); expect(first.ring).toBe(0);
  koi.update(camera,0);expect(pool.strokes.array).toEqual(before);
  for(let i=0;i<20;i++) koi.update(camera,dt);
  expect(first.ring).toBeGreaterThan(0);expect([first.rx,first.rz]).toEqual(at);
  const phase=first.phase;
  camera.lookAt(0,40,3);camera.updateMatrixWorld();koi.update(camera,dt);
  expect(pool.mesh.visible).toBe(false);
  camera.position.y=40;camera.lookAt(0,2,0);camera.updateMatrixWorld();koi.update(camera,dt);
  expect(pool.mesh.visible).toBe(false);expect(first.phase).toBe(phase);
});

it.each(['player','ninja'])('bursts away from a %s four metres off, spreads and gathers in quiet water',kind=>{
  const {koi,school,camera}=garden();
  const threat={kind,hp:1,pos:{x:-3.95,y:3,z:0}} as CharacterView;
  const width=()=>Math.max(...school.fish.map(f=>f.z))-Math.min(...school.fish.map(f=>f.z));
  const before=width();
  for(let i=0;i<40;i++) koi.update(camera,dt,[threat]);
  expect(school.home.x).toBeGreaterThan(2);expect(width()).toBeGreaterThan(before+.4);
  const spread=width();
  for(let i=0;i<600;i++) koi.update(camera,dt,[]);
  expect(school.rush).toBe(0);expect(width()).toBeLessThan(spread);
  expect(school.fish.every(f=>Math.hypot(f.x-school.home.x,f.z-school.home.z)<2)).toBe(true);
});

it.each(['arrow','shuriken'] as const)('reacts at the water crossing of a %s, not the far impact point',kind=>{
  const {koi,camera,school,events}=garden();
  events.emit('throw',{ownerId:1,projectileId:2,kind,pos:{x:-9,y:3,z:0},vel:{x:15,y:-2,z:0}});
  const p={id:2,kind,pos:{x:-6,y:2.5,z:0}} as ProjectileView;
  koi.update(camera,dt,[],[p]);expect(school.rush).toBe(0);
  p.pos={x:6,y:1.5,z:0};koi.update(camera,dt,[],[p]);expect(school.rush).toBeGreaterThan(.9);
});

it('handles an entire shot within one tick, nearby splashes and listener teardown',()=>{
  const {events,school,koi}=garden();
  events.emit('throw',{ownerId:1,projectileId:2,pos:{x:-7,y:3,z:0},vel:{x:15,y:-2,z:0}});
  events.emit('projectileImpact',{projectileId:2,pos:{x:7,y:1,z:0},normal:{x:0,y:1,z:0},onEntity:false});
  expect(school.rush).toBe(1);
  const next=garden(),splash={pos:{x:-5,y:2,z:0},size:1};
  next.events.emit('splash',splash);expect(next.school.rush).toBe(1);
  const gone=garden();gone.koi.off();gone.events.emit('splash',splash);expect(gone.school.rush).toBe(0);
  koi.off();next.koi.off();
});

it('keeps turning tails wet even when repeatedly chased towards a thin pier and a raised island',()=>{
  const pier:Solid={box:box3(1.71,0,-3,1.79,4,3),id:1,material:'wood'};
  const {koi,camera,pool,terrain,water}=garden([pier],(x,z)=>Math.hypot(x+3,z-2)<1.5?4:1);
  let dry=0;
  for(let tick=0;tick<2400;tick++) {
    if(!(tick%95)) for(const s of pool.groups) s.scare(s.home.x-2*Math.cos(tick),s.home.z-2*Math.sin(tick),4);
    koi.update(camera,.035);
    for(const s of pool.groups) for(const f of s.fish) for(const sign of [-1,1]) {
      const x=f.x+sign*.31*Math.cos(f.angle),z=f.z+sign*.31*Math.sin(f.angle);
      const sample=riverSample(water,x,z)!;
      if(sample.dist>sample.halfWidth||terrain.height(x,z)>=2||x>=1.71&&x<=1.79&&Math.abs(z)<=3) dry++;
    }
  }
  expect(dry).toBe(0);
});
