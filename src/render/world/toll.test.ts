import * as T from 'three';
import { expect, it, vi } from 'vitest';
import { BODY_SIZE } from '../../core/contract';
import { Heightfield } from '../../core/terrain';
import { riverSample } from '../../core/physics';
import { buildAscent } from '../../world';
import { jointConflicts } from '../../poc/world-art/surfaceJoints';
import { Forms, rockJoints } from './forms';
import { SwingGate } from './gate';
import { InkWorldRenderer } from './index';
import { WalkingPaths } from './paths';
import { riverGeometry } from './river';
import { villageSolid } from './village';
import { tollBanks, tollCrossing } from './toll';

vi.mock('./contact',()=>({contact:()=>({})}));
vi.mock('./pigment',async original=>({
  ...await original<typeof import('./pigment')>(),inkField:()=>new T.Texture(),
}));
const level=buildAscent(1),site=tollCrossing(level)!;
const deck=site.bridge.box, walls=level.solids.filter(s=>s.group===101 && s.tag==='palisade');
const fort=level.forts.find(f=>f.id===1)!,gates=fort.entrances;
const ruins=level.solids.filter(s=>s.group===101 && s.material==='stone');

it('has no competing coplanar pigment on A1 decks and representative world joints (seed 1)',()=>{
  expect(jointConflicts(level).slice(0,5)).toEqual([]);
});

it('keeps one plank surface on all four sides of the stockade barricades or legacy crates',()=>{
  const crates=level.solids.filter(s=>s.group===101&&s.tag===(fort.gate?'crate':'barricade'));
  expect(crates).toHaveLength(4);
  const material=new T.MeshBasicMaterial(),ray=new T.Raycaster();
  for(const s of crates) {
    const {min,max}=s.box, h=max.y-min.y;
    const f=new Forms();f.solid(s);const mesh=f.mesh(material);
    const count=Math.ceil(h/.48);
    for(const axis of ['x','z'] as const) for(const sign of [-1,1]) for(let j=0;j<count;j++) {
      const y=min.y+(j+.47)*h/count;
      const origin=ray.ray.origin.set(min.x+.43*(max.x-min.x),y,min.z+.43*(max.z-min.z));
      origin[axis]=(sign===1?max:min)[axis]+sign;
      ray.ray.direction.setScalar(0);ray.ray.direction[axis]=-sign;
      const hits=ray.intersectObject(mesh);
      expect(hits.filter(hit=>Math.abs(hit.distance-1)<.001)).toHaveLength(1);
      if(axis==='z'&&max.z-min.z>max.x-min.x) {
        expect(hits.some(hit=>hit.distance>1.01&&hit.distance<1.03)).toBe(true);
      }
    }
    mesh.geometry.dispose();
  }
  material.dispose();
});

it.runIf(!fort.gate)('keeps a supporting tread across the whole ruined fort, including both rubble slopes',()=>{
  const before=JSON.stringify(ruins);
  const fit=rockJoints(ruins),material=new T.MeshBasicMaterial();
  const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0));
  for(const s of ruins) {
    const stone=fit.get(s)??s;
    const {min,max}=stone.box,f=new Forms();f.solid(stone);
    const mesh=f.mesh(material);
    if(s.tag==='gatehouse' && max.x-min.x<.5) {
      // The vine cheeks carry masonry relief, not extra projecting
      // standards or arrow slits that would crowd the climb.
      const b=new T.Box3().setFromObject(mesh);
      expect(b.min.x).toBeGreaterThan(min.x-.1);
      expect(b.max.x).toBeLessThan(max.x+.1);
    }
    if(s.tag==='merlons') {
      // World supplies one collision cap per run, including embrasures.
      // Every player footprint must still have at least one tooth under it.
      const along=max.x-min.x>max.z-min.z?'x':'z';
      // Guard the weathered cap at the actual walk height. A single
      // ivory slab used to fill the southeast camera's foreground.
      const {position,color}=mesh.geometry.attributes;
      const shades=new Set<number>();
      let peak=0;
      for(let i=0;i<position.count;i++) if(Math.abs(position.getY(i)-max.y)<.001) {
        const luma=.213*color.getX(i)+.715*color.getY(i)+.072*color.getZ(i);
        peak=Math.max(peak,luma);shades.add(Math.round(luma*255));
      }
      expect(shades.size).toBeGreaterThan(3);
      expect(peak).toBeLessThan(.32); // linear RGB, before sunlight
      let gap=0,teeth=0,air=false;
      const radius=BODY_SIZE.player.radius;
      for(let k=min[along];k<=max[along];k+=.025) {
        ray.ray.origin.set((min.x+max.x)/2,max.y+1,(min.z+max.z)/2)[along]=k;
        const top=ray.intersectObject(mesh)[0]?.point.y;
        // The sampled centreline now crosses recessed slate joints too.
        if(Math.abs(top-max.y)<.04) {
          if(air) teeth++;
          gap=0;air=false;
        } else {
          gap+=.025;air=true;
          expect(gap).toBeLessThan(teeth?radius*2:radius);
        }
      }
      expect(gap).toBeLessThan(radius);
      expect(teeth).toBeGreaterThan(1);
      mesh.geometry.dispose();continue;
    }
    let miss=0;
    for(const u of [.01,.18,.5,.79,.99]) for(const v of [.01,.33,.67,.99]) {
      ray.ray.origin.set(min.x+u*(max.x-min.x),max.y+1,min.z+v*(max.z-min.z));
      const hits=ray.intersectObject(mesh);
      // Loose fragments can stand proud. The actual tread must still be
      // there all the way across, within four centimetres of the collider.
      miss=Math.max(miss,Math.min(...hits.map(hit=>Math.abs(hit.distance-1))));
    }
    expect(miss,`${s.tag}#${s.id}`).toBeLessThan(.04);
    mesh.geometry.dispose();
  }
  const well=ruins.filter(s=>s.tag==='well');
  expect(well).toHaveLength(4);
  expect(well.some(villageSolid)).toBe(false);
  expect(ruins.filter(s=>s.tag==='arch-springer')).toHaveLength(2);
  expect(ruins.filter(s=>s.tag==='fallen-section')).toHaveLength(3);
  expect(ruins.filter(s=>s.tag==='rubble'&&s.box.max.x-s.box.min.x>=8)).toHaveLength(9);
  expect(JSON.stringify(ruins)).toBe(before);
  material.dispose();
});

it('keeps sharpened tips at the authored height and the ends clear of both low and raised gate openings',()=>{
  expect(walls.length).toBeGreaterThan(4);
  expect(gates.length).toBeGreaterThan(1);
  for(const s of walls) for(const rise of [0,3.7]) {
    const min=s.box.min,max={...s.box.max,y:s.box.max.y+rise};
    const f=new Forms();f.solid({...s,box:{min,max}});
    const g=f.geometry();g.computeBoundingBox();const b=g.boundingBox!;
    const axis=max.x-min.x>max.z-min.z?'x':'z';
    expect(b.min[axis]).toBeCloseTo(min[axis],4);
    expect(b.max[axis]).toBeCloseTo(max[axis],4);
    expect(b.min.y).toBeCloseTo(min.y,4);
    expect(b.max.y).toBeCloseTo(max.y,4);
    for(const gate of gates) {
      // A vault closure sits directly on a short wall. Raise its base
      // with the wall before checking for any intrusive geometry.
      const dx=Math.min(b.max.x,gate.max.x)-Math.max(b.min.x,gate.min.x);
      const dz=Math.min(b.max.z,gate.max.z)-Math.max(b.min.z,gate.min.z);
      if(dx>.001 && dz>.001) expect(b.max.y).toBeLessThan(gate.min.y+rise+.001);
    }
    g.dispose();
  }
});

it('supports the full crest between stakes, including both vault runs, within 5 cm of collision',()=>{
  const material=new T.MeshBasicMaterial(),ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0));
  let vaults=0,rays=0,worst=0;
  for(const s of walls) {
    const {min,max}=s.box,dx=max.x-min.x,dz=max.z-min.z;
    const n=Math.max(1,Math.round(Math.max(dx,dz)/.46));
    if(gates.some(g=>Math.abs(g.min.y-max.y)<.001 && g.max.x>min.x && g.min.x<max.x && g.max.z>min.z && g.min.z<max.z)) vaults++;
    const f=new Forms();f.solid(s);const mesh=f.mesh(material);
    // Every joint, both shoulders and the centre line. Also check the
    // stake centres, intermediate flanks and ends of the walkable top.
    for(let j=0;j<=4*n;j++) for(const across of [.02,.5,.98]) {
      const along=T.MathUtils.clamp(j/(4*n),.0001,.9999);
      ray.ray.origin.set(min.x+dx*(dx>dz?along:across),max.y+1,min.z+dz*(dx>dz?across:along));
      const hit=ray.intersectObject(mesh)[0];
      worst=Math.max(worst,hit?Math.abs(hit.point.y-max.y):Infinity);rays++;
    }
    mesh.geometry.dispose();
  }
  material.dispose();
  expect(vaults).toBeGreaterThanOrEqual(2);
  expect(worst,`${rays} crest rays over ${walls.length} walls (${vaults} vaults)`).toBeLessThan(.05);
});

it('fills every authored entrance when closed, including taller containment doors above the vaults',()=>{
  const material=new T.MeshBasicMaterial();
  for(const {min,max} of gates) for(const rise of [0,3.7]) {
    const opening={min,max:{...max,y:max.y+rise}};
    const gate=new SwingGate(opening,{courtyard:level.forts[0].courtyard},material);
    gate.closed=true;
    const bounds=new T.Box3();
    for(const leaf of gate.leaves) bounds.expandByObject(leaf);
    for(const k of ['x','y','z'] as const) {
      expect(bounds.min[k]).toBeCloseTo(min[k],4);
      expect(bounds.max[k]).toBeCloseTo(opening.max[k],4);
    }
    for(const leaf of gate.leaves) leaf.geometry.dispose();
    gate.impact.geometry.dispose();gate.impact.material.dispose();
  }
  material.dispose();
});

it('keeps the deck continuous across joints and its flags and bindings outside the crossing lane',()=>{
  const f=new Forms(),material=new T.MeshBasicMaterial();
  f.solid(site.bridge);const mesh=f.mesh(material);
  const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0));
  let error=0;
  for(let i=0;i<=200;i++) {
    ray.ray.origin.set(T.MathUtils.lerp(deck.min.x+.001,deck.max.x-.001,i/200),deck.max.y+1,site.z);
    error=Math.max(error,Math.abs(ray.intersectObject(mesh)[0].point.y-deck.max.y));
  }
  expect(error).toBeLessThan(.01);
  mesh.geometry.dispose();material.dispose();
  const flags=level.decor.filter(d=>d.kind==='banner' && site.camp(d));
  expect(flags).toHaveLength(fort.gate?2:1);
  for(const d of flags) {
    f.decor(d,undefined,[],true); const g=f.geometry();g.computeBoundingBox();
    const b=g.boundingBox!;
    if(fort.gate) {
      expect(b.max.x).toBeLessThan(fort.gate.min.x);
      expect(b.min.z>deck.max.z || b.max.z<deck.min.z).toBe(true);
    } else {
      const pier=ruins.find(s=>s.tag==='gatehouse'&&s.box.max.z<site.z)!;
      expect(b.min.y).toBeCloseTo(pier.box.max.y,3);
      expect(b.max.x).toBeLessThan(pier.box.max.x);
      expect(b.max.z).toBeLessThan(site.z);
    }
    g.dispose();
  }
});

it.runIf(!fort.gate)('keeps the tent, fly and hearth off the walking paths',()=>{
  const paths=new WalkingPaths(level.paths),f=new Forms();
  const camp=level.decor.filter(d=>site.camp(d)&&(d.kind==='campfire'||d.tag==='bandit-tent'));
  expect(camp).toHaveLength(2);
  for(const d of camp) {
    f.decor(d,undefined,[],true);
    const g=f.geometry(),p=g.attributes.position;
    expect(p.count).toBeGreaterThan(0);
    let hits=0;
    for(let i=0;i<p.count;i++) if(paths.overlaps(p.getX(i),p.getZ(i),0)) hits++;
    expect(hits,d.tag??d.kind).toBe(0);
    g.dispose();
  }
});

it('keeps the reed clusters at the waterline, off the road and out of the gate',()=>{
  const terrain=new Heightfield(level.terrain),paths=new WalkingPaths(level.paths);
  // Upstream solid counts change the reed seed. Exercise the passage
  // and two layouts with tips at the sharp change in river width.
  for(const id of new Set([site.bridge.id,483,462,495])) {
    const grass=tollBanks({...site,bridge:{...site.bridge,id}},terrain,paths),p=grass.attributes.position;
    expect(p.count).toBeGreaterThan(500);
    let onRoad=0,fromBank=0;
    for(let i=0;i<p.count;i++) {
      const x=p.getX(i),z=p.getZ(i),sample=riverSample(site.river,x,z)!;
      if(paths.overlaps(x,z,0)) onRoad++;
      fromBank=Math.max(fromBank,Math.abs(sample.dist-sample.halfWidth));
    }
    expect(onRoad).toBe(0);
    expect(fromBank,`bridge ${id}`).toBeLessThan(1.6);
    grass.dispose();
  }
});

it('keeps swim geometry unchanged and reuses one mist, smoke, light and wake batch as the camera advances',()=>{
  const world=new InkWorldRenderer(),scene=new T.Scene(),camera=new T.PerspectiveCamera();
  const decor=level.decor.filter(d=>site.camp(d) && ['banner','campfire','house'].includes(d.kind));
  const solids=level.solids.filter(s=>s.group===2001 || s.group===101);
  const local={...level,solids,decor,paths:[],rivers:[site.river],zones:[],forts:[],pickups:[],falls:[]};
  expect(tollCrossing({...local,rivers:[]})).toBeUndefined();
  const plain=riverGeometry(site.river);
  try {
    world.init(local,scene,{shadowMap:{}} as T.WebGLRenderer);
    const meshes:T.Mesh<T.BufferGeometry,T.ShaderMaterial>[]=[];
    scene.traverse(o=>{if(o instanceof T.Mesh && o.material instanceof T.ShaderMaterial) meshes.push(o);});
    const water=meshes.filter(m=>m.material.uniforms.landing?.value);
    expect(water).toHaveLength(1);
    const {geometry,material:{uniforms}}=water[0];
    expect(geometry.attributes.position.array).toEqual(plain.attributes.position.array);
    const piles=uniforms.piles.value;
    expect(piles).toHaveLength(4);
    const instances=meshes.filter(m=>m instanceof T.InstancedMesh);
    expect(instances).toHaveLength(2);
    const smoke=instances.find(m=>m.name==='hearth-ink')!;
    const buffer=smoke.instanceMatrix.array;
    const clock=uniforms.time;
    for(let i=0;i<60;i++) {
      camera.position.set(deck.max.x+6-i*.55,deck.max.y+3,site.z);
      world.update(camera,i/60,1/60);
    }
    expect(smoke.count).toBe(fort.gate?2:1);
    expect(buffer[5]).toBeCloseTo(14.5);
    expect(smoke.instanceMatrix.array).toBe(buffer);
    expect(scene.getObjectsByProperty('name','hearth-light')).toHaveLength(1);
    expect(clock.value).toBeCloseTo(59/60);
    expect(uniforms.time).toBe(clock);
    expect(uniforms.piles.value).toBe(piles);
  } finally {world.dispose();plain.dispose();}
});
