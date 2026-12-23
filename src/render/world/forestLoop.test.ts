import { expect, it } from 'vitest';
import * as T from 'three';
import { loopGrove } from './forestLoop';
import { Heightfield } from '../../core/terrain';
import { buildJourney } from '../../world';
import { huntFloor, plantFloor } from './forestFloor';
import { WalkingPaths, trail } from './paths';

// Landing dependency: main + the 100 m Journey stretch (world/stretch.ts)
// + the hunters’ forest (2339afac, including terrain 9f9650a0), not main alone.
// The stretched hunt has no palisade, no static cane wall and no old shelf
// screen. Exercise the actual level supplied to the renderer, not a diagram.
it('plants the Journey floor without obscuring the walk, a junction or the rest',()=>{
  const level=buildJourney(1), terrain=new Heightfield(level.terrain), hunt=huntFloor(level)!;
  expect(hunt).toBeDefined();
  expect(level.solids.some(s=>s.tag==='forest-palisade')).toBe(false);
  const paths=new WalkingPaths(level.paths,level.solids,hunt);
  const {area,roots}=plantFloor(level,hunt,terrain,paths);
  expect(area).toBeGreaterThan(7000);
  const hunts='plots' in hunt?hunt.plots:[hunt];
  expect(Math.abs(roots.length/4-area)).toBeLessThanOrEqual(.5*hunts.length);
  const hides=level.zones.filter(s=>s.tag==='hunter-hide');
  expect(hides).toHaveLength(level.spawns.enemies.filter(e=>hunts.some(h=>e.ambush?.hunt===h.id)).length);
  const discs:NonNullable<typeof hunt.clearings>=[...hunt.clearings!,...hunt.glades!];
  expect(hunt.clearings!.filter(d=>d.island)).toEqual([]);
  const cover=hides.map(()=>0);
  const occupied=new Set<number>();
  const pad=paths.localMask(.1499);
  for(let i=0;i<roots.length;i+=4) {
    const x=roots[i],y=roots[i+1],z=roots[i+2];
    if(Math.abs(y-terrain.height(x,z))>.001 || terrain.slopeDeg(x,z)>35.01) throw Error(`ungrounded at ${x} ${z}`);
    occupied.add(Math.floor(z)*2048+Math.floor(x));
    for(const d of discs) if(Math.hypot(x-d.pos.x,z-d.pos.z)<d.radius) throw Error(`occupied clearing ${x} ${z}`);
    if(pad(x,z)) throw Error(`occupied path ${x} ${z}`);
    for(let j=0;j<hides.length;j++) {
      const {min,max}=hides[j].box;
      if(x>=min.x && x<=max.x && z>=min.z && z<=max.z) cover[j]++;
    }
  }
  expect(occupied.size).toBe(roots.length/4);

  const map=paths.texture(level.terrain,level.solids,level.rivers,roots)!;
  const {width,height,data}=map.image, t=level.terrain;
  function pigment(x:number,z:number) {
    const col=Math.floor((x-t.originX)*width/((t.cols-1)*t.cellSize));
    const row=Math.floor((z-t.originZ)*height/((t.rows-1)*t.cellSize));
    return data![4*(col+row*width)+2];
  }
  for(const id of hunt.trails) {
    const path=level.paths!.find(p=>p.id===id)!;
    if(path.surface==='earth') expect(trail(path).some(p=>pigment(p.x,p.z)>180),id).toBe(true);
  }
  map.dispose();
  expect(hides.filter((_,i)=>cover[i]<3).map(z=>z.id),'hides with fewer than three canes').toEqual([]);
},45_000);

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
