import { expect, it, vi } from 'vitest';
import * as T from 'three';
import type { CharacterView, Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { blankMap } from './blankMap';
import { SnowTracks } from './snowTracks';

function setup(change?:(l:Level)=>void,paths?:T.DataTexture,cover:T.Box3[]=[],bare:T.Box3[]=[]) {
  const l=makeTestLevel();
  l.solids=[]; l.rivers=[]; l.drawn=[];
  l.terrain=terrainFromFn(-5,-5,1,11,11,()=>66);
  l.backdrop.snow={line:48,full:62};
  change?.(l);
  const scene=new T.Scene(), yard=new T.MeshBasicMaterial();
  const tracks=new SnowTracks(l,scene,paths,yard,cover,bare);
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
  tracks.update(eye,4.1,.4,[]);
  expect(m.uniforms.elapsed.value-attr.hiddenAt.getX(0)).toBeGreaterThan(.4);
  expect(attr.hiddenAt.getX(1)).toBeCloseTo(m.uniforms.elapsed.value);
  const second=attr.hiddenAt.getX(1);
  contacts.clear(); step(5); expect(attr.hiddenAt.getX(0)).toBeCloseTo(hide);
  // Its half second is over: it leaves the draw, and the later print closes the gap.
  tracks.update(eye,5.1,.1,[]);
  expect(tracks.mesh.geometry.instanceCount).toBe(1); expect(attr.hiddenAt.getX(0)).toBe(second);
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

it('stops drawing each print once it has filled with snow, keeping the rest in ring order',()=>{
  const {step,contacts,plant,tracks,g,attr}=setup(), feet=contacts.get(7)!;
  const drawn=()=>Array.from({length:g.instanceCount},(_,i)=>attr.origin.getW(i));
  const origin=attr.origin as T.InstancedBufferAttribute;
  for(let t=1;t<=300;t++) { plant.x=t%2 ? .1 : -.1; step(t/10); } // wraps: slots 0–43 hold the newest 44
  expect(g.instanceCount).toBe(256);
  contacts.clear(); step(50.05); // made at 4.5 … 30: those up to 4 s are spent, and were overwritten already
  expect(g.instanceCount).toBe(256);
  const sent=origin.version;
  step(60.05); // everything up to 14 s is spent
  expect(origin.version).toBe(sent+1); expect(origin.updateRanges).toHaveLength(1);
  const left=drawn();
  expect(left).toHaveLength(160);
  // Newest 44 first (they took the low slots), then the older ones: the order the full ring drew them in.
  expect(left[0]).toBeCloseTo(25.7); expect(left[43]).toBeCloseTo(30);
  expect(left[44]).toBeCloseTo(14.1); expect(left[159]).toBeCloseTo(25.6);
  step(60.06); expect(origin.version).toBe(sent+1); // nothing more expired: nothing sent
  // A new print goes back into its own place in that order.
  contacts.set(7,feet); step(60.07);
  expect(g.instanceCount).toBe(161); expect(attr.origin.getW(44)).toBeCloseTo(60.07); expect(attr.origin.getW(45)).toBeCloseTo(14.1);
  contacts.clear(); step(106.1); expect(g.instanceCount).toBe(0); expect(tracks.mesh.visible).toBe(false);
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

it('prints on exposed snapped ends and spans at deck height, never over the lip or on bare boards',()=>{
  for(const [tag,material,snow] of [
    ['broken-bridge','wood',true], ['bridge-span','wood',true], ['bridge-span','stone',true],
    ['bridge','wood',true], ['lake-bridge','wood',true], ['broken-bridge-post','wood',false],
    ['walk-stair','stone',true], ['temple-step','stone',true],
  ] as const) {
    const {tracks,plant,step,g,attr}=setup(l=>{
      l.solids=[{id:1,material,tag,box:box3(-2,68.53,-.6,2,69,.6)}];
      l.rivers=[{points:[{x:0,y:-4},{x:0,y:4}],widths:[3,3],surfaceY:[67,67],flow:1}];
    },undefined,[new T.Box3(new T.Vector3(1,72,-1),new T.Vector3(2,73,1))]);
    const pos={x:0,y:69,z:0};
    expect(tracks.snowOnSurface(0,69,0),tag).toBe(snow);
    expect(tracks.snowOnSurface(0,66,0)).toBe(false);
    expect(tracks.snowOnSurface(1.5,69,0)).toBe(false);
    step(1,{pos});
    if(snow) expect(attr.origin.getY(0)).toBeCloseTo(tag==='bridge' ? 69.03 : 69);
    for(const x of [-1.9,.9,1.5,2.5]) { plant.x=x; step(2,{pos}); }
    expect(g.instanceCount,tag).toBe(snow ? 1 : 0);
  }
});

it('leaves the bare red deck between four forest lantern posts dry',()=>{
  const {tracks,step,g}=setup(l=>{
    l.solids=[{id:1,material:'wood',leg:4,group:42,tag:'bridge',box:box3(-2,65,-1,2,66,1)}];
    for(const x of [-1.8,1.8]) for(const z of [-1.2,1.2]) l.solids.push({id:l.solids.length+1,
      material:'wood',leg:4,group:42,tag:'forest-bridge-post',box:box3(x-.1,65,z-.1,x+.1,67,z+.1)});
  });
  expect(tracks.snowOnSurface(0,66,0)).toBe(false);
  step(1); expect(g.instanceCount).toBe(0);
});

it('keeps steps, landings and the whole roll brush off covered floors without sheltering the roof itself',()=>{
  const eave=new T.Box3(new T.Vector3(0,70,-1),new T.Vector3(3,71,1));
  const carpet=new T.Box3(new T.Vector3(-4,66.012,-1),new T.Vector3(-3,66.012,1));
  const {tracks,step,plant,g,attr}=setup(l=>{
    l.solids=[
      {id:1,box:box3(1,70,-1,3,71,1),material:'roof'},
      {id:2,box:box3(1,66,2,3,66.3,3),material:'stone',tag:'walk-stair'},
      {id:3,box:box3(-4,66,2,-2,69,3),material:'stone',tag:'fort-wall'},
    ];
    l.drawn=[{id:1,kind:'roof',box:box3(-1,70,-4,1,71,-2)}];
  },undefined,[eave],[carpet]);
  for(const [x,y,z,snow] of [
    [-2,66,0,true], [2,66,0,false], [.5,66,0,false], [-3.5,66,0,false], [0,66,-3,false],
    [2,66.3,2.5,true], [2,71,0,true], [-3,69,2.5,true],
  ] as const) expect(tracks.snowOnSurface(x,y,z),`${x},${y},${z}`).toBe(snow);
  let t=0;
  for(const x of [.5,2,-3.5]) {
    const pos={x,y:66,z:0}; plant.x=x;
    plant.landing=false; step(++t,{pos}); plant.landing=true; step(++t,{pos});
    step(++t,{pos,motorAnim:'dodge'});
    expect(g.instanceCount).toBe(0);
  }
  // Walk the roll through the drip line. A mark centred outside still
  // cannot overlap the dry boards. Earlier outdoor ink stays in place.
  for(const x of [-1.6,-.2,.5]) step(++t,{pos:{x,y:66,z:0},motorAnim:'dodge'});
  expect(g.instanceCount).toBeGreaterThan(0);
  for(let i=0;i<g.instanceCount;i++) {
    const right=attr.origin.getX(i)+Math.abs(attr.axes.getX(i))+Math.abs(attr.axes.getZ(i));
    expect(right).toBeLessThanOrEqual(0);
  }
});

it('reuses contact buffers without carrying cover or water onto the next patch of snow',()=>{
  const {tracks}=setup(l=>{
    l.solids=[{id:1,box:box3(-4,70,-1,-2,71,1),material:'roof'}];
    l.rivers=[{points:[{x:0,y:-4},{x:0,y:4}],widths:[3,3],surfaceY:[67,67],flow:1}];
  });
  const solids=vi.spyOn(PhysicsWorld.prototype,'queryInto');
  const water=vi.spyOn(PhysicsWorld.prototype,'waterAt');
  try {
    for(let i=0;i<100;i++) {
      expect(tracks.snowOnSurface(-3,66,0)).toBe(false); // under cover
      expect(tracks.snowOnSurface(0,66,0)).toBe(false);  // river
      expect(tracks.snowOnSurface(3,66,0)).toBe(true);   // open bank
    }
    expect(solids).toHaveBeenCalledTimes(300);
    expect(new Set(solids.mock.calls.map(c=>c[1])).size).toBe(1);
    expect(water).toHaveBeenCalledTimes(200);
    const out=water.mock.calls[0][2];
    expect(out).toBeDefined();
    expect(water.mock.results.every((r,i)=>r.value===(i%2 ? null : out))).toBe(true);
  } finally {
    solids.mockRestore(); water.mockRestore();
  }
});

it('uses the actual stable atlas cutout, including its late arrival',()=>{
  const {step,m,yard}=setup(); step(1); expect(m.uniforms.hasYard.value).toBe(false);
  yard.map=new T.Texture(); step(2); expect(m.uniforms.yard.value).toBe(yard.map);
  expect(m.fragmentShader).toContain('texture2D(yard,vec2(uv.x,1.-uv.y)).a>=.42');
});

it('keeps printing in the yard while the stables still wear their placeholder',()=>{
  const {step,m,yard}=setup();
  yard.map=blankMap(); step(1);
  expect(m.uniforms.hasYard.value).toBe(false); expect(m.uniforms.yard.value).toBeNull();
  const atlas=yard.map=new T.Texture(); step(2);
  expect(m.uniforms.hasYard.value).toBe(true); expect(m.uniforms.yard.value).toBe(atlas);
});
