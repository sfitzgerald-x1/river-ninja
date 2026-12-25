import * as T from 'three';
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { makeTestLevel } from '../../core/testLevel';
import { Forms, rockJoints } from './forms';
import { Hamlet } from './hamlet';

const { solids } = makeTestLevel();
const tagged = (tag: string) => solids.find(s => s.tag === tag)!;
const material = new T.MeshBasicMaterial();
function meshFor(s: Solid, sunkenCourt=false) {
  const batch = new Forms();
  batch.sunkenCourt=sunkenCourt;
  batch.solid(s);
  return batch.mesh(material);
}

describe('collidable ink architecture', () => {
  it.each([[30,1.5],[1.5,30]])('draws palace mortar as outward strips on the planes of the full joints (%s × %s)',(w,d)=>{
    const wall:Solid={id:7,material:'stone',tag:'court-wall',box:box3(0,0,0,w,15,d)};
    // The same stone under a tag that keeps its full joints.
    const flat=meshFor(wall), full=meshFor({...wall,tag:'plain-stone'});
    const count=(m:T.Mesh)=>m.geometry.index!.count;
    expect(count(flat)).toBeLessThan(count(full)*.45);
    expect(flat.geometry.attributes.position.array).toEqual(full.geometry.attributes.position.array);
    expect(flat.geometry.attributes.color.array).toEqual(full.geometry.attributes.color.array);
    // Seen squarely from each side, every sample meets the same surface.
    const ray=new T.Raycaster();
    for(const axis of ['x','z'] as const) for(const sign of [-1,1]) for(let i=1;i<40;i++) for(let j=1;j<24;j++) {
      const across=axis==='x'?'z':'x', span={x:w,z:d};
      ray.ray.origin.y=j*.6; ray.ray.origin[across]=span[across]*i/40;
      ray.ray.origin[axis]=sign>0?span[axis]+2:-2;
      ray.ray.direction.setScalar(0); ray.ray.direction[axis]=-sign;
      const [a,b]=[flat,full].map(m=>ray.intersectObject(m,false)[0]?.distance);
      expect(b).toBeDefined();
      // (a joint that lands on the very end showed 17 mm of its side there)
      if((axis==='x')===(w>d)) expect(Math.abs(a-b)).toBeLessThan(.018);
      else expect(a).toBeCloseTo(b,5);
    }
    flat.geometry.dispose(); full.geometry.dispose();
  });
  it('keeps plain plaster inside its bounds and reserves framed openings for buildings',()=>{
    const wall:Solid={id:1,tag:'village-screen',material:'plaster',box:box3(-4,1,3,4,5,4)};
    for(const tag of ['village-screen',undefined,'house','woodshed','tower','shrine-wall']) {
      const g=meshFor({...wall,tag}).geometry;
      if(!tag || tag==='village-screen') {
        expect(g.index!.count).toBe(36);
        g.computeBoundingBox();
        expect(g.boundingBox!.min.toArray()).toEqual([-4,1,3]);
        expect(g.boundingBox!.max.toArray()).toEqual([4,5,4]);
      } else expect(g.index!.count).toBeGreaterThan(36);
      g.dispose();
    }
  });
  it('covers every shrine landing and collision corner; only skirts, beams and stone cheeks flare below it',()=>{
    const boxes:[string,number,number,number][]=[['ronin-terrace',4,1.8,7],['ronin-terrace',7,1.4,1.6],
      ['ronin-stair',2.8,1.8,.6],['ronin-stair',.6,1,1.6],['ronin-rock',1.4,3,1.4],['ronin-rock',1.6,3,1.4],
      ['plinth',7,1.2,12]];
    for(const [tag,w,h,d] of boxes) {
      const box=box3(36,45.4,427,36+w,45.4+h,427+d);
      const mesh=meshFor({id:17,tag,group:103,material:'stone',box},true);
      const {position:p}=mesh.geometry.attributes;
      let flare=0,high=-Infinity,trimHigh=-Infinity,approach=0;
      for(let i=0;i<p.count;i++) {
        const x=p.getX(i),z=p.getZ(i);
        const outside=Math.max(box.min.x-x,x-box.max.x,box.min.z-z,z-box.max.z);
        high=Math.max(high,p.getY(i));
        flare=Math.max(flare,outside);
        if(outside>.00005) trimHigh=Math.max(trimHigh,p.getY(i));
        if(tag==='ronin-terrace') approach=Math.max(approach,d>w?z-box.max.z:x-box.max.x);
      }
      expect(high,tag).toBeCloseTo(box.max.y,4);
      expect(trimHigh,tag).toBeLessThan(box.max.y-.05);
      expect(approach,tag).toBeLessThan(.00005);
      if(tag==='ronin-rock') expect(flare).toBeLessThanOrEqual(.2);
      const ray=new T.Raycaster();
      for(const [axis,u,v] of [['y','x','z'],['x','y','z'],['z','x','y']] as const) {
        for(const sign of axis==='y'?[1]:[-1,1]) for(const a of [.001,.33,.71,.999]) for(const b of [.001,.65,.999]) {
          ray.ray.origin[axis]=(sign>0?box.max:box.min)[axis]+sign*.6;
          ray.ray.origin[u]=T.MathUtils.lerp(box.min[u],box.max[u],a);
          ray.ray.origin[v]=T.MathUtils.lerp(box.min[v],box.max[v],b);
          ray.ray.direction.setScalar(0);ray.ray.direction[axis]=-sign;
          const distance=ray.intersectObject(mesh,false)[0]?.distance;
          if(axis==='y'||tag==='ronin-stair') expect(distance,tag).toBeCloseTo(.6,4);
          else {
            expect(distance).toBeLessThanOrEqual(.60005);
            expect(distance).toBeGreaterThanOrEqual(tag==='ronin-rock'?.4:.11);
          }
        }
      }
      mesh.geometry.dispose();
    }
  });

  it('lightens just the five treads and side returns behind gate 11 without moving the mesh',()=>{
    const door=box3(15,68.9,787.95,17,73.5,788.45);
    const stairs: Solid[]=[];
    for(let k=1;k<=5;k++) {
      const near=.3*(k-1), far=.3*k, top=68.9+1.6*k/6;
      const add=(x:number,z:number,x1:number,z1:number)=>stairs.push({id:stairs.length,tag:'walk-stair',
        material:'stone',box:box3(x,67,z,x1,top,z1)});
      add(15-far,788.6+near,17+far,788.6+far);
      if(k>1) {
        add(15-far,788.6,15-near,788.6+near);
        add(17+near,788.6,17+far,788.6+near);
      }
    }
    const approach={...stairs[0],box:box3(17,67,785.8,17.3,68.9,787.8)};
    const deck={...stairs[0],tag:'walk-deck'};
    const draw=(fine:boolean)=>{
      const f=new Forms(true);
      if(fine) f.wallWalkDoor=door;
      f.solid(approach); f.solid(deck);
      const neighbours=f.geometry();
      for(const s of stairs) f.solid(s);
      return [neighbours,f.geometry()];
    };
    const [old,base]=draw(false),[next,bowl]=draw(true);
    expect(next.attributes.color.array).toEqual(old.attributes.color.array);
    expect(bowl.attributes.position.array).toEqual(base.attributes.position.array);
    expect(bowl.index!.array).toEqual(base.index!.array);
    const code=bowl.attributes.color.array, before=base.attributes.color.array;
    expect(code.some((v,i)=>i%4===3 && (v&16)!==0)).toBe(true);
    expect(code.every((v,i)=>i%4!==3 || v===(before[i]|64))).toBe(true);
    for(const g of [old,next,base,bowl]) g.dispose();
  });

  it('butts both ends of a low slot segment to its higher neighbors without moving collision',()=>{
    const cuts:Solid[]=[9,8,10].map((h,i)=>({id:i,tag:'runnable',material:'rock',group:9101,
      box:box3(i*4,0,0,i*4+4.05,h,3)}));
    const fit=rockJoints(cuts);
    expect(fit.size).toBe(1);
    expect(fit.get(cuts[1])!.box).toEqual(box3(4.05,0,0,8,8,3));
    expect(cuts[1].box).toEqual(box3(4,0,0,8.05,8,3));
  });

  it('separates flush jamb and plaster footings without moving the door or its top',()=>{
    const jamb:Solid={id:0,material:'stone',tag:'gatehouse',box:box3(37,51.4,488.6,39,64,489.6)};
    for(const side of [-1,1]) {
      const wall:Solid={id:1,material:'stone',tag:'temple-wall',box:side<0?
        box3(30,51.4,489,37,55,489.6):box3(39,51.4,489,46,55,489.6)};
      const fit=rockJoints([wall,jamb]);
      expect(fit.get(jamb)?.box).toEqual(box3(37,51.4-.018,488.6,39,64,489.6));
      expect(fit.has(wall)).toBe(false);
      expect(jamb.box.min.y).toBe(51.4);
    }
  });

  it('seats intersecting cliff crowns separately, including a third overlapping disc',()=>{
    const stones:Solid[]=[0,.3,.6,5].map((x,i)=>({id:i,tag:'cliff',material:'rock',shape:'cylinder',
      box:box3(x-1,0,-1,x+1,2,1)}));
    const fit=rockJoints(stones);
    const tops=stones.map(s=>(fit.get(s)??s).box.max.y);
    expect(tops).toEqual([2,1.994,1.988,2]);
    expect(stones.map(s=>s.box.max.y)).toEqual([2,2,2,2]);
  });

  it('uses the downhill sanmon shaft once it reaches the bracket, even below the roof base',()=>{
    const gate={id:7,kind:'pagoda' as const,tag:'temple-gate',pos:{x:28,y:68,z:719.2},scale:1,yaw:0,seed:7};
    const post:Solid={id:8,material:'wood',leg:4,shape:'cylinder',tag:'temple-gate-post',
      box:box3(24.125,67.067,717.775,24.975,72.794,718.625)};
    const build=(posts:Solid[])=>{
      const forms=new Forms();forms.decor(gate,undefined,posts);
      const g=forms.geometry(),p=g.attributes.position;
      let shaft=0;
      for(let i=0;i<p.count;i++) if(p.getY(i)<69&&Math.hypot(p.getX(i)-24.55,p.getZ(i)-718.2)<.5) shaft++;
      g.dispose();return shaft;
    };
    expect(build([])).toBeGreaterThan(0);
    expect(build([post])).toBe(0);
    post.box.max.y=72;
    expect(build([post])).toBe(build([]));
  });

  it('keeps the porch deck flush and its joists off the shared foundation plane',()=>{
    const porch=new Hamlet().pattern('porch');
    porch.computeBoundingBox();
    expect(porch.boundingBox!.min.y).toBeGreaterThan(0);
    expect(porch.boundingBox!.max.y).toBeCloseTo(1,6);
    porch.dispose();
  });

  it('keeps the stone pier foot clear of a lower return as well as its own wall',()=>{
    // An unconditional 18 mm skirt hits the return. A flush legacy post
    // also needs to clear the wall it shares its original bottom with.
    const pier:Solid={id:1,material:'stone',tag:'wall-post',box:box3(0,1,0,.76,5,.62)};
    const walls:Solid[]=[.982,1].map((y,i)=>({id:i+2,material:'stone',tag:'temple-wall',
      box:i ? box3(0,y,0,5,5,.5) : box3(0,y,.5,.5,5,5)}));
    for(const run of [walls.slice(0,1),walls,walls.slice().reverse()]) {
      const fit=rockJoints([pier,...run]), mesh=meshFor(fit.get(pier)??pier);
      mesh.geometry.computeBoundingBox();
      const foot=mesh.geometry.boundingBox!.min.y;
      if(run.length===1) expect(foot).toBeCloseTo(1,5);
      for(const w of run) expect(Math.abs(foot-w.box.min.y)).toBeGreaterThan(.006);
      expect(pier.box.min.y).toBe(1);
      mesh.geometry.dispose();
    }
  });

  it.each([3,undefined] as const)('clears shared bank feet and crowns without lowering colliders (leg %s)',leg=>{
    const bank:Solid[]=[448.81,452.1,455.39].map((z,id)=>({id,leg,tag:'rock',material:'rock',shape:'cylinder',
      box:box3(59.219,62.387,z,63.019,65.97,z+3.8)}));
    const fit=rockJoints(bank);
    expect(fit.size).toBe(1);
    expect(fit.get(bank[1])!.box.min.y).toBeCloseTo(62.381,4);
    expect(fit.get(bank[1])!.box.max.y).toBeCloseTo(65.964,4);
    expect(bank[1].box.max.y).toBe(65.97);
  });

  it('keeps the opening gatepost cap inside its palisade joints',()=>{
    const mesh=meshFor({id:501,tag:'gatepost',group:1300,material:'wood',box:box3(56,7.616,-435.3,57.2,22.1,-432.7)});
    const p=mesh.geometry.attributes.position;
    const cap=Array.from({length:p.count},(_,i)=>i).filter(i=>p.getY(i)>22.099).map(i=>p.getX(i));
    expect(Math.min(...cap)).toBeCloseTo(56,4);
    expect(Math.max(...cap)).toBeCloseTo(57.2,4);
    mesh.geometry.dispose();
  });

  it.each([false,true])('keeps flush court piers in front of the plaster and coping on both axes (turned %s)',turned=>{
    const box=(width:number)=>turned ? box3(0,24,0,.5,27,width) : box3(0,24,0,width,27,.5);
    const solid={id:1,material:'stone' as const,tag:'wall-post',box:box(.7)};
    const wall=meshFor({...solid,tag:'temple-wall',box:box(25)}),pier=meshFor(solid);
    expect(solid.box).toEqual(box(.7));
    const ray=new T.Raycaster();
    for(const side of [-1,1]) for(const y of [24.25,25.7,26.3,26.65,26.96]) {
      const x=.25+side*2;
      ray.ray.origin.set(turned?x:.21,y,turned?.21:x);
      ray.ray.direction.set(turned?-side:0,0,turned?0:-side);
      expect(ray.intersectObject(wall)[0].distance-ray.intersectObject(pier)[0].distance).toBeGreaterThan(.004);
    }
    ray.ray.origin.set(.25,29,.25);ray.ray.direction.set(0,-1,0);
    expect(ray.intersectObject(pier)[0].point.y).toBeGreaterThan(ray.intersectObject(wall)[0].point.y);
    wall.geometry.dispose();pier.geometry.dispose();
  });

  it.each(['roof', 'gate'])('supports every %s edge and corner without false landings', tag => {
    const s = tagged(tag), mesh = meshFor(s), { min, max } = s.box;
    const ray = new T.Raycaster(new T.Vector3(), new T.Vector3(0, -1, 0));
    const at = (x: number, z: number) => {
      ray.ray.origin.set(x, max.y + 2, z);
      return ray.intersectObject(mesh)[0]?.point.y;
    };
    for (const x of [min.x + .001, (min.x + max.x) * .5, max.x - .001]) {
      for (const z of [min.z + .001, min.z + .25, (min.z + max.z) * .5, max.z - .001]) {
        expect(at(x, z)).toBeCloseTo(max.y, 5);
      }
      for (const z of [min.z - .101, max.z + .101]) expect(at(x, z)).toBeUndefined();
    }
    for (const x of [min.x - .101, max.x + .101]) expect(at(x, min.z + .1)).toBeUndefined();
  });

  it('keeps rotated accents and climbing marks inside a 10 cm margin even on narrow cliffs', () => {
    const cliff = tagged('cliff');
    for (const s of [cliff, { ...cliff, box: box3(12, 1, 3, 12.55, 12, 4) }, ...solids]) {
      const g = meshFor(s).geometry;
      g.computeBoundingBox();
      const { min, max } = g.boundingBox!;
      for (const axis of ['x', 'y', 'z'] as const) {
        expect(min[axis], s.tag).toBeGreaterThanOrEqual(s.box.min[axis] - .101);
        expect(max[axis], s.tag).toBeLessThanOrEqual(s.box.max[axis] + .101);
      }
    }
  });

  it.each(['wood', 'bamboo'] as const)('keeps %s trunk bark on every collision face without projecting grips', material => {
    const box = material === 'bamboo' ? box3(-3.8,.9,42,-3.6,9,42.2) : box3(-3.8, .9, 42, -3.1, 9, 42.7);
    const mesh = meshFor({ box, tag: 'trunk', id: 53, material, climbable: true });
    mesh.geometry.computeBoundingBox();
    for (const axis of ['x','y','z'] as const) for (const sign of [-1, 1]) {
      const side = sign < 0 ? 'min' : 'max';
      const start = new T.Vector3().addVectors(box.min, box.max).multiplyScalar(.5);
      start[axis] = box[side][axis] + sign;
      const ray = new T.Raycaster(start, new T.Vector3().setComponent('xyz'.indexOf(axis), -sign));
      expect(ray.intersectObject(mesh)[0].distance).toBeCloseTo(1, 5);
      expect(mesh.geometry.boundingBox![side][axis]).toBeCloseTo(box[side][axis], 5);
    }
    mesh.geometry.dispose();
  });

  it('rounds the upper bark more than the root without cutting away the perch', () => {
    const box = box3(-.36, -.6, -.36, .36, 5.59, .36);
    const mesh = meshFor({ box, tag: 'trunk', id: 43, material: 'wood', climbable: true });
    const gaps = [0, 2, 5.58].map(y => {
      const hit = new T.Raycaster(new T.Vector3(1, y, .359), new T.Vector3(-1, 0, 0)).intersectObject(mesh)[0];
      return .36 - hit.point.x;
    });
    expect(gaps[0]).toBeGreaterThan(0);
    expect(gaps[0]).toBeLessThan(gaps[1]);
    expect(gaps[1]).toBeLessThan(gaps[2]);
    expect(Math.max(...gaps)).toBeLessThan(.04);
    mesh.geometry.dispose();
  });

  it('renders a single slender cane rather than multiple shells in a thin cylinder', () => {
    const mesh = meshFor({ box: box3(-.1, -.6, -.1, .1, 5.78, .1), shape:'cylinder', tag: 'trunk', id: 39, material: 'bamboo' });
    const through = (x: number) => new T.Raycaster(new T.Vector3(x, 1, 2), new T.Vector3(0, 0, -1)).intersectObject(mesh);
    expect(through(.025)).toHaveLength(1);
    expect(through(.101)).toHaveLength(0);
    expect(through(-.101)).toHaveLength(0);
    mesh.geometry.dispose();
  });

  it('leaves just one rock face on the landing plane', () => {
    const s: Solid = { id: 3, material: 'rock', box: box3(0, 0, 0, 6, 3, 4) };
    const ray = new T.Raycaster(new T.Vector3(2.18, 4, 1.71), new T.Vector3(0, -1, 0));
    const hits = ray.intersectObject(meshFor(s));
    expect(hits[0].point.y).toBe(3);
    // The former rectangular cap needed another shell 3 cm below it.
    // The fractured rim now closes the entire footprint itself.
    expect(hits).toHaveLength(1);
  });

  it.each(['stone', 'wood'] as const)('exposes just one top hit across %s rail and cap', material => {
    const mesh = meshFor({ id: 24, tag: 'beam', material, box: box3(0, 0, 0, 11, 1, .15) });
    const ray = new T.Raycaster(new T.Vector3(), new T.Vector3(0, -1, 0));
    for (const x of [.3, 1.2, 3.7, 7.4, 9.6]) {
      ray.ray.origin.set(x, 2, .054);
      expect(ray.intersectObject(mesh).filter(h => h.point.y > .999)).toHaveLength(1);
    }
    mesh.geometry.dispose();
  });

  it('compacts cliff details and resets the builder after each spatial batch', () => {
    const batch = new Forms();
    for (const tag of ['cliff', 'plateau']) batch.solid(tagged(tag));
    const g = batch.mesh(material).geometry;
    expect(g.attributes.position.count).toBeLessThan(24000);
    expect(batch.mesh(material).geometry.attributes.position.count).toBe(0);
  });
});
