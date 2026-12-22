import { expect, it } from 'vitest';
import { Heightfield } from '../../core/terrain';
import { buildJourney } from '../../world';
import { huntFloor, plantFloor } from './forestFloor';
import { WalkingPaths, trail } from './paths';

// Landing dependency: main + the 100 m Journey stretch (world/stretch.ts)
// + the hunters’ forest (2339afac, including terrain 9f9650a0), not main alone.
// The stretched hunt has no palisade, no static cane wall and no old shelf
// screen. Exercise the actual level supplied to the renderer, not a diagram.
it('plants the Journey floor and junction islands without obscuring the walk or rest',()=>{
  const level=buildJourney(1), terrain=new Heightfield(level.terrain), hunt=huntFloor(level)!;
  expect(hunt).toBeDefined();
  expect(level.solids.some(s=>s.tag==='forest-palisade')).toBe(false);
  const paths=new WalkingPaths(level.paths,level.solids,hunt);
  const {area,roots}=plantFloor(level,hunt,terrain,paths);
  expect(area).toBeGreaterThan(7000);
  expect(roots.length/4).toBe(Math.round(area));
  const hides=level.zones.filter(s=>s.tag==='hunter-hide');
  expect(hides).toHaveLength(48);
  const discs:NonNullable<typeof hunt.clearings>=[...hunt.clearings!,...hunt.glades!];
  const islands=hunt.clearings!.filter(d=>d.island);
  expect(islands).toHaveLength(20);
  const counts=new Map(islands.map(d=>[d,0])), cover=hides.map(()=>0);
  const occupied=new Set<number>();
  const pad=paths.localMask(.1499);
  for(let i=0;i<roots.length;i+=4) {
    const x=roots[i],y=roots[i+1],z=roots[i+2];
    if(Math.abs(y-terrain.height(x,z))>.001 || terrain.slopeDeg(x,z)>35.01) throw Error(`ungrounded at ${x} ${z}`);
    occupied.add(Math.floor(z)*2048+Math.floor(x));
    let island=false;
    for(const d of discs) {
      const r=Math.hypot(x-d.pos.x,z-d.pos.z);
      if(r>=d.radius) continue;
      if(!d.island || r>d.island+.0001) throw Error(`occupied clearing ${x} ${z}`);
      counts.set(d,counts.get(d)!+1);
      island=true;
    }
    if(!island && pad(x,z)) throw Error(`occupied path ${x} ${z}`);
    for(let j=0;j<hides.length;j++) {
      const {min,max}=hides[j].box;
      if(x>=min.x && x<=max.x && z>=min.z && z<=max.z) cover[j]++;
    }
  }
  expect(occupied.size).toBe(roots.length/4);
  expect(Math.min(...counts.values())).toBeGreaterThanOrEqual(3);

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
  for(const d of islands) expect(pigment(d.pos.x,d.pos.z)).toBe(0);
  map.dispose();
  expect(hides.filter((_,i)=>cover[i]<3).map(z=>z.id),'hides with fewer than three canes').toEqual([]);
},45_000);
