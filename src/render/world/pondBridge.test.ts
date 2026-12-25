import * as T from 'three';
import { expect, it } from 'vitest';
import { parsePrebuilt, prebuiltJson } from '../../game/prebuiltLevel';
import { buildJourney } from '../../world/ascent/journey';
import { POND_CROSSING, POND_CROSSING_OF, POND_SOUTH, POND_SOUTH_OF } from '../../world/journey/pondCrossing';
import { cobbleBridges } from './cobbleBridge';

const level=buildJourney(1);
const landing=level.solids.find(s=>s.group===POND_CROSSING.group && s.tag==='temple-step')!;
const north=POND_CROSSING_OF.get(level)!, south=POND_SOUTH_OF.get(level)!;
const crossings=[
  {group:POND_CROSSING.group, ids:[...north.ids,landing.id]},
  {group:POND_SOUTH.group, ids:south.ids},
];

it('claims both pond arches, with no old stepping stone left under the north one, in live and prebuilt levels',()=>{
  const saved=parsePrebuilt(prebuiltJson(level));
  expect(POND_CROSSING_OF.has(saved)).toBe(false);
  expect(POND_SOUTH_OF.has(saved)).toBe(false);
  const ids=new Set([...north.ids,...south.ids,landing.id]);
  const laid=level.solids.filter(s=>ids.has(s.id));
  expect(laid).toHaveLength(ids.size);
  expect(saved.solids.filter(s=>ids.has(s.id))).toEqual(laid);
  for(const map of [level,saved]) {
    const {parts,spans}=cobbleBridges(map.solids,map.rivers);
    expect(spans.map(s=>s.anchor.group).sort()).toEqual([POND_SOUTH.group,POND_CROSSING.group]);
    expect([...parts].map(s=>s.id).sort()).toEqual([...ids].sort());
    expect(map.solids.some(s=>s.group===POND_CROSSING.group && s.tag==='stepping-stone')).toBe(false);
    expect(map.solids.some(s=>s.group===POND_SOUTH.group && s.material==='wood')).toBe(false);
  }
});

it.each(crossings)('matches the running surface and supports of pond arch $group',({group,ids})=>{
  const span=cobbleBridges(level.solids,level.rivers).spans.find(s=>s.anchor.group===group)!;
  const g=span.draw();
  expect(g.index!.count/3).toBeLessThan(18000);
  const mesh=new T.Mesh(g,new T.MeshBasicMaterial());
  const ray=new T.Raycaster();
  let error=0;
  const pieces=level.solids.filter(s=>ids.includes(s.id));
  expect(pieces).toHaveLength(ids.length);
  for(const {box:{min:a,max:b}} of pieces) {
    for(const t of [.001,.5,.999]) for(const dir of [-1,1]) {
      const y=dir<0?b.y:a.y;
      ray.ray.origin.set((a.x+b.x)/2,y-dir*.18,a.z+(b.z-a.z)*t);
      ray.ray.direction.set(0,dir,0);
      const hit=ray.intersectObject(mesh)[0];
      expect(hit).toBeDefined();
      error=Math.max(error,Math.abs(hit.point.y-y));
    }
  }
  expect(error).toBeLessThan(.15);
  g.dispose(); mesh.material.dispose();
});
