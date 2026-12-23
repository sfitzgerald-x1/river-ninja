import * as T from 'three';
import { expect, it } from 'vitest';
import { parsePrebuilt, prebuiltJson } from '../../game/prebuiltLevel';
import { buildJourney } from '../../world/ascent/journey';
import { POND_CROSSING_OF, pondStones } from '../../world/journey/pondCrossing';
import { pondBridge, pondStone } from './pondBridge';
import { cobbleBridges } from './cobbleBridge';

const level=buildJourney(1);
const {stones,landing}=pondStones(level);
const ids=POND_CROSSING_OF.get(level)!.ids;
const pieces=level.solids.filter(s=>ids.includes(s.id));
const slabs=pieces.filter(s=>s.tag==='pond-slab');
const vaulted=pieces.some(s=>s.tag==='pond-parapet');
const parts=[...stones,...pieces,landing];

it('picks just the laid bridge, in the built level and in the public page\'s, read from its file',()=>{
  // (the page's own way: written to the file and read back, so without any record of the build)
  const saved=parsePrebuilt(prebuiltJson(level));
  expect(parts.length).toBe(stones.length+ids.length+1);
  expect(saved.solids.filter(s=>parts.some(p=>p.id===s.id))).toEqual(level.solids.filter(s=>parts.includes(s)));
  expect(POND_CROSSING_OF.has(saved)).toBe(false);
  for(const map of [level,saved]) {
    const arches=cobbleBridges(map.solids,map.rivers);
    expect(arches.spans).toHaveLength(vaulted?1:0);
    const drawn=vaulted?[...arches.parts]:map.solids.filter(pondBridge(map)!);
    expect(new Set(drawn.map(s=>s.id))).toEqual(new Set(parts.map(s=>s.id)));
  }
  expect(pondBridge({...saved,solids:saved.solids.filter(s=>!ids.includes(s.id))})).toBeUndefined();
});

it('keeps the running surface continuous and matches the bridge supports',()=>{
  if(vaulted) {
    const g=cobbleBridges(level.solids,level.rivers).spans[0].draw();
    expect(g.index!.count/3).toBeLessThan(18000);
    const mesh=new T.Mesh(g,new T.MeshBasicMaterial());
    const ray=new T.Raycaster();
    let error=0;
    for(const {box:{min:a,max:b}} of [...pieces,landing]) {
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
    return;
  }
  const material=new T.MeshBasicMaterial();
  const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0),0,.3);
  let triangles=0;
  for(const piece of parts) {
    const {min:a,max:b}=piece.box;
    const g=pondStone(piece), mesh=new T.Mesh(g,material);
    expect(g.attributes.patina.count).toBe(g.attributes.position.count);
    for(const attribute of Object.values(g.attributes)) expect(attribute.array.every(Number.isFinite)).toBe(true);
    triangles+=g.index!.count/3;
    g.computeBoundingBox();
    const bounds=g.boundingBox!;
    expect(bounds.min.y).toBeCloseTo(a.y,4);
    if(stones.includes(piece)) {
      expect(bounds.max.y).toBeCloseTo(b.y,4);
      expect(slabs.some(s=>s.box.min.y<b.y && s.box.max.z>a.z && s.box.min.z<b.z)).toBe(true);
    } else {
      expect(bounds.max.y).toBeLessThanOrEqual(b.y+.06);
      expect(bounds.min.x).toBeCloseTo(a.x,4);
      expect(bounds.max.x).toBeCloseTo(b.x,4);
      for(const dz of [.001,.27,.5,.87,.999]) for(let i=0;i<=50;i++) {
        ray.ray.origin.set(a.x+.2+(b.x-a.x-.4)*i/50,b.y+.2,a.z+(b.z-a.z)*dz);
        const y=ray.intersectObject(mesh)[0]?.point.y;
        expect(y).toBeGreaterThanOrEqual(b.y-.009);
        expect(y).toBeLessThanOrEqual(b.y+.00001);
      }
    }
    g.dispose();
  }
  expect(triangles).toBeLessThan(12000);
  material.dispose();
});
