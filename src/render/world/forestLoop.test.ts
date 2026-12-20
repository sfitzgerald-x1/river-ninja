import * as T from 'three';
import { expect, it } from 'vitest';
import { Heightfield } from '../../core/terrain';
import { buildJourney } from '../../world';
import { LEG4_LOOP_SHELF } from '../../world/relief';
import { Grove } from './grove';
import { caneBarrier, loopGrove } from './forestLoop';
import { WalkingPaths, trail } from './paths';
import { rampart } from './rampart';

it('packs every forest lip and both faces in bamboo and leaves the new road clear',()=>{
  const level=buildJourney(1), hf=new Heightfield(level.terrain);
  const palisade=level.solids.filter(s=>s.tag==='forest-palisade');
  expect(palisade).toHaveLength(3);
  const ray=new T.Raycaster(), material=new T.MeshBasicMaterial({side:T.DoubleSide});
  let triangles=0, probes=0;
  for(const s of palisade) {
    const {min,max}=s.box, g=caneBarrier(s), m=new T.Mesh(g,material);
    triangles+=g.index!.count/3;
    for(let i=0;i<=24;i++) {
      const x=T.MathUtils.lerp(min.x,max.x,i/24);
      for(const z of [min.z,(min.z+max.z)/2,max.z]) {
        ray.set(new T.Vector3(x,max.y+8,z),new T.Vector3(0,-1,0));
        const hit=ray.intersectObject(m)[0];
        if(!hit || hit.point.y<max.y) throw Error(`Uncovered lip at ${x} ${z}`);
        probes++;
      }
      for(const dir of [-1,1]) for(const y of [hf.height(x,min.z),max.y-.01]) {
        ray.set(new T.Vector3(x,y,dir<0?max.z+2:min.z-2),new T.Vector3(0,0,dir));
        const hit=ray.intersectObject(m)[0];
        if(!hit || hit.distance>2.05) throw Error(`Open cane wall at ${x} ${y}`);
        probes++;
      }
    }
    g.dispose();
  }
  material.dispose();
  expect(triangles).toBeLessThan(32_000);
  const paths=new WalkingPaths(level.paths,level.solids);
  const loop=level.paths!.find(p=>p.id==='snow-road-3')!;
  const map=paths.texture(level.terrain,level.solids,level.rivers)!;
  const {width,height,data}=map.image, t=level.terrain;
  function pigment(x:number,z:number) {
    const col=Math.floor((x-t.originX)*width/((t.cols-1)*t.cellSize));
    const row=Math.floor((z-t.originZ)*height/((t.rows-1)*t.cellSize));
    return data![2*(col+row*width)];
  }
  const route=trail(loop).slice(2,-3);
  expect(Math.min(...route.map(p=>pigment(p.x,p.z)))).toBeGreaterThan(110);
  for(const s of palisade) expect(pigment(s.box.min.x+.5,s.box.min.z+.3)).toBe(0);
  map.dispose();
  const screens:T.Vector3[]=[];
  loopGrove(level,hf,paths,(kind,p)=>{
    if(kind==='bamboo') expect(paths.overlaps(p.x,p.z,1)).toBe(false);
    if(kind==='thicket') screens.push(new T.Vector3().copy(p));
  });
  // F4 brings its own canes. Count the resulting grove, not just gap
  // fillers. Preserve the original 41 stems and check for bare patches.
  const {x0,x1,z0,z1}=LEG4_LOOP_SHELF;
  const grove=new Grove(level,paths);
  const shelf=grove.stems.filter(s=>s.bamboo).map(s=>s.box.getCenter(new T.Vector3()))
    .filter(p=>p.x>=x0 && p.x<=x1 && p.z>=z0 && p.z<=z1);
  for(const m of grove.meshes) {m.dispose();m.geometry.dispose();(m.material as T.Material).dispose();}
  expect(shelf.length).toBeGreaterThanOrEqual(41);
  for(let x=x0;x<=x1;x++) for(let z=z0;z<=z1;z++) {
    if(hf.normal(x,z).y<.88 || paths.overlaps(x,z,1.15)) continue;
    expect(shelf.some(p=>Math.hypot(p.x-x,p.z-z)<3),`bare shelf at ${x},${z}`).toBe(true);
  }
  const hides=level.spawns.enemies.filter(e=>e.leg===4 && e.ambush && e.ambush.at.x<0 && e.ambush.at.z>607);
  expect(hides.length).toBeGreaterThanOrEqual(9);
  for(const e of hides) expect(screens.some(p=>p.distanceTo(e.pos)<1.2)).toBe(true);
  console.log({triangles,probes,route:route.length,shelf:shelf.length,screens:screens.length});
},30_000);

it('keeps both ramparts sealed to the bamboo, without projecting steps',()=>{
  const level=buildJourney(1), hf=new Heightfield(level.terrain);
  const walls=level.solids.filter(s=>s.tag==='forest-wall');
  expect(walls).toHaveLength(2);
  const ray=new T.Raycaster(), material=new T.MeshBasicMaterial({side:T.DoubleSide});
  let triangles=0;
  for(const wall of walls) {
    const {min,max}=wall.box, mesh=new T.Mesh(rampart(wall),material);
    const g=mesh.geometry;
    triangles+=g.index!.count/3;
    g.computeBoundingBox();
    const bounds=g.boundingBox!;
    // Include leaf tips in the relief limit, even at the base of a rib.
    expect(bounds.min.z).toBeGreaterThan(min.z-.09);
    expect(bounds.max.z).toBeLessThan(max.z+.09);
    expect(bounds.min.x).toBeCloseTo(min.x,4);
    expect(bounds.max.x).toBeCloseTo(max.x,4);
    expect(bounds.max.y).toBeLessThan(max.y+.33);
    for(let i=0;i<=32;i++) {
      // Stay a millimetre inside the cut ends to allow for Float32 rounding.
      const x=T.MathUtils.lerp(min.x+.001,max.x-.001,i/32);
      for(const sign of [-1,1]) {
        const z=sign<0?min.z:max.z;
        for(const y of [hf.height(x,z),max.y-3.5,max.y-.005]) {
          ray.set(new T.Vector3(x,y,z+sign),new T.Vector3(0,0,-sign));
          const hit=ray.intersectObject(mesh)[0];
          if(!hit || hit.distance>1.001) throw Error(`Open stone face at ${x},${y},${z}`);
        }
        ray.set(new T.Vector3(x,max.y+1,z-sign*.01),new T.Vector3(0,-1,0));
        const hit=ray.intersectObject(mesh)[0];
        if(!hit || hit.point.y<max.y) throw Error(`Missing crown at ${x},${z}`);
      }
    }
    g.dispose();
  }
  material.dispose();
  expect(triangles).toBeLessThan(26_000);
},30_000);
