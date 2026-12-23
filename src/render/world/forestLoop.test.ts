import * as T from 'three';
import { expect, it } from 'vitest';
import { Heightfield } from '../../core/terrain';
import { buildJourney } from '../../world';
import { LEG4_LOOP_SHELF } from '../../world/relief';
import { Grove } from './grove';
import { caneBarrier, loopGrove } from './forestLoop';
import { WalkingPaths, trail } from './paths';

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
  const hides=level.spawns.enemies.filter(e=>e.leg===4 && e.ambush && e.class!=='heavy' && e.ambush.at.x<0 && e.ambush.at.z>607);
  expect(hides.length).toBeGreaterThanOrEqual(9);
  for(const e of hides) expect(screens.some(p=>p.distanceTo(e.pos)<1.2)).toBe(true);
  console.log({triangles,probes,route:route.length,shelf:shelf.length,screens:screens.length});
});

it('removes only the audience hall heavy’s screen (3020), preserving every other planting exactly',()=>{
  const level=buildJourney(1), hf=new Heightfield(level.terrain), paths=new WalkingPaths(level.paths,level.solids);
  const {enemies}=level.spawns;
  type Plant=Parameters<Parameters<typeof loopGrove>[3]>;
  function placements(spawns:typeof enemies) {
    const result:Plant[]=[];
    loopGrove({...level,spawns:{...level.spawns,enemies:spawns}},hf,paths,(...args)=>result.push(args));
    return result;
  }
  // Replay the old, class-blind rule at the same posts, including the raised stair (3030).
  const before=placements(enemies.map(e=>e.class==='heavy'?{...e,class:'blade' as const}:e));
  const after=placements(enemies);
  const waiters=enemies.filter(e=>e.class==='heavy' && e.ambush);
  const removed=new Set<number>();
  const kept=before.filter(([kind,p])=>{
    if(kind!=='thicket') return true;
    const waiter=waiters.find(e=>new T.Vector3().copy(p).distanceTo(e.pos)<1.2);
    if(waiter) removed.add(waiter.id);
    return !waiter;
  });
  expect([...removed]).toEqual([3020]);
  expect(after).toEqual(kept); // Includes position, size, yaw and seed, in planting order.
  console.log({removed:[...removed],screensRemoved:before.length-after.length,unchanged:kept.length});
});
