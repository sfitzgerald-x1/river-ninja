import { expect, it } from 'vitest';
import * as T from 'three';
import type { CharacterView, Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { SnowTracks } from './snowTracks';

function setup(change?:(l:Level)=>void,paths?:T.DataTexture) {
  const l=makeTestLevel();
  l.solids=[]; l.rivers=[]; l.drawn=[];
  l.terrain=terrainFromFn(-5,-5,1,11,11,()=>66);
  l.backdrop.snow={line:48,full:62};
  change?.(l);
  const scene=new T.Scene(), yard=new T.MeshBasicMaterial();
  const tracks=new SnowTracks(l,scene,paths,yard);
  const plant={x:.1,z:0,yaw:.2,side:1,landing:false};
  const contacts=scene.userData.snowContacts=new Map([[7,[plant]]]);
  const pos={x:0,y:66,z:0}, eye={x:0,y:68,z:-4};
  const v={id:7,kind:'player',yaw:0,pos,grounded:true,hp:1,anim:'walk',animProgress:0} as CharacterView;
  const step=(t:number,patch:Partial<CharacterView>={},dt=1/60)=>tracks.update(eye,t,dt,[{...v,...patch}]);
  const {geometry:g,material:m}=tracks.mesh;
  return {step,eye,tracks,plant,contacts,g,m,attr:g.attributes,yard};
}

it('takes the exact alternating planted positions immediately and deepens landings and heavy feet',()=>{
  const {step,attr,plant,g,contacts}=setup();
  step(1); plant.x=-.15; plant.side=-1; plant.yaw=Math.PI/2; plant.landing=true; step(2);
  contacts.clear(); step(3);
  expect(g.instanceCount).toBe(2);
  expect(attr.origin.getX(0)).toBeCloseTo(.1);
  expect(attr.origin.getX(1)).toBeCloseTo(-.15);
  expect(attr.axes.getW(1)).toBeCloseTo(0);
  expect(-attr.pressure.getZ(1)).toBeGreaterThan(attr.pressure.getZ(0));
  for(const patch of [{ninjaClass:'heavy'},{ninjaClass:'berserker'},{ninjaClass:'lieutenant'},{boss:'banditKing'}] as const) {
    const big=setup(); big.step(1,patch);
    expect(big.attr.pressure.getZ(0)).toBeGreaterThan(attr.pressure.getZ(0));
    expect(big.attr.axes.getX(0)).toBeGreaterThan(attr.axes.getX(0));
  }
});

it('never prints hidden, phased, dead, distant, airborne or hovering bodies; a white must be alert',()=>{
  const {step,g,eye}=setup();
  for(const patch of [{presence:.99},{shadow:true},{untargetable:true},{phased:true},{anim:'dead'},
    {grounded:false},{hp:0},{anim:'levitate'},{ninjaClass:'wisp'},
    {snowAssassin:true},{snowAssassin:true,awareness:'unaware'}] as const) step(1,patch);
  eye.z=40; step(2); expect(g.instanceCount).toBe(0);
  eye.z=0; step(3,{snowAssassin:true,awareness:'alert'}); expect(g.instanceCount).toBe(1);
});

it('starts a one-way half-second erase on concealment or removal, not a jump, and never erases another maker',()=>{
  const {step,attr,tracks,eye,m,contacts}=setup();
  const white={snowAssassin:true,awareness:'alert'} as const;
  step(1,white); step(2,{...white,grounded:false});
  expect(attr.hiddenAt.getX(0)).toBeGreaterThan(1e10);
  step(3,{...white,presence:0}); const hide=m.uniforms.elapsed.value;
  step(4,white); expect(attr.hiddenAt.getX(0)).toBeCloseTo(hide);
  tracks.update(eye,4.1,.5,[]);
  expect(m.uniforms.elapsed.value-attr.hiddenAt.getX(0)).toBeGreaterThan(.5);
  expect(attr.hiddenAt.getX(1)).toBeCloseTo(m.uniforms.elapsed.value);
  contacts.clear(); step(5); expect(attr.hiddenAt.getX(0)).toBeCloseTo(hide);
  expect(m.vertexShader).toContain('smoothstep(0.,.5,elapsed-hiddenAt)');
});

it('fills the 256-slot ring at two triangles a mark, ages without uploads and resets with the simulation',()=>{
  const {step,contacts,tracks,g,attr}=setup();
  step(0,{snowAssassin:true,awareness:'alert'});
  for(let j=1;j<=256;j++) step(j/60);
  expect(g.instanceCount).toBe(256); expect(g.index!.count).toBe(6);
  expect(attr.origin.getW(0)).toBeCloseTo(256/60);
  expect(attr.hiddenAt.getX(0)).toBeGreaterThan(1e10);
  const origin=attr.origin as T.InstancedBufferAttribute, uploads=origin.version;
  contacts.clear(); step(27); expect(tracks.mesh.visible).toBe(true); expect(origin.version).toBe(uploads);
  step(51); expect(tracks.mesh.visible).toBe(false);
  step(0); expect(g.instanceCount).toBe(0);
});

it('draws connected roll and slide smears along movement, never bridging a teleport',()=>{
  for(const motorAnim of ['dodge','slide','slideAttack'] as const) {
    const {step,g,attr,contacts}=setup(); contacts.clear();
    step(1,{motorAnim}); step(1.1,{motorAnim});
    expect(g.instanceCount).toBe(1);
    step(1.2,{motorAnim,pos:{x:1,y:66,z:0}});
    expect(g.instanceCount).toBe(6);
    expect(attr.axes.getW(1)).toBeCloseTo(0);
    expect(attr.pressure.getW(1)).toBe(1);
    step(2,{motorAnim,pos:{x:-3,y:66,z:0}}); expect(g.instanceCount).toBe(7);
  }
});

it('follows gentle slopes and rejects rock, ice, shore, wood, paving, water, steep faces, warm ground and flagstones',()=>{
  const hill=setup(l=>{l.terrain=terrainFromFn(-5,-5,1,11,11,x=>66+x*.15)});
  hill.step(1); expect(hill.attr.pressure.getX(0)).toBeCloseTo(.15);
  const box=box3(-1,65,-1,1,66,1);
  const patches:((l:Level)=>void)[]=[
    ...[2,3,5].map(n=>(l:Level)=>{l.terrain.paint=Array(121).fill(n)}),
    l=>{l.solids=[{id:1,box,material:'wood'}]},
    l=>{l.drawn=[{id:1,box,kind:'paving'}]},
    l=>{l.rivers=[{points:[{x:0,y:-4},{x:0,y:4}],widths:[3,3],surfaceY:[67,67],flow:1}]},
    l=>{l.terrain=terrainFromFn(-5,-5,1,11,11,x=>66+x)},
    l=>{l.backdrop.snow={line:67,full:68}},
  ];
  for(const change of patches) {const b=setup(change); b.step(1); expect(b.g.instanceCount).toBe(0)}
  const bridge=setup(); bridge.step(1,{pos:{x:0,y:66.4,z:0}}); expect(bridge.g.instanceCount).toBe(0);
  const flags=setup(undefined,new T.DataTexture(new Uint8Array([0,255,0,0]),1,1));
  flags.step(1); expect(flags.g.instanceCount).toBe(0);
});

it('uses the actual stable atlas cutout, including its late arrival',()=>{
  const {step,m,yard}=setup(); step(1); expect(m.uniforms.hasYard.value).toBe(false);
  yard.map=new T.Texture(); step(2); expect(m.uniforms.yard.value).toBe(yard.map);
  expect(m.fragmentShader).toContain('texture2D(yard,vec2(uv.x,1.-uv.y)).a>=.42');
});
