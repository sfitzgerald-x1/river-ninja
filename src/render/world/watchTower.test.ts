import * as T from 'three';
import { describe, expect, it } from 'vitest';
import { buildJourney } from '../../world/ascent/journey';
import { WATCH, watchAt, watchTreads } from '../../world/journey/watchTower';
import { watchTower } from './watchTower';

// Real hillside: the fence buries much more stone than a flat fixture.
const parts=buildJourney(1).solids.filter(s=>s.tag?.startsWith('watch-'));
const Y=parts.find(s=>s.tag==='watch-body')!.box.max.y-WATCH.floor.low;
const tower=watchTower(parts)!;
const mesh=new T.Mesh(tower.geometry,new T.MeshBasicMaterial());
function hits(a:number,r:number,h:number) {
  const [x,z]=watchAt(a,r);
  const ray=new T.Raycaster(new T.Vector3(x,Y+h+.12,z),new T.Vector3(0,-1,0),0,.24);
  return ray.intersectObject(mesh,false);
}

describe('the Watch — painted surfaces',()=>{
  it('replaces only the round tower and its cliff fence; no draw group, finite wash, within budget',()=>{
    expect(watchTower([])).toBeUndefined();
    const other={...parts[0],tag:'watch-other'};
    expect(watchTower([...parts,other])!.handled.has(other)).toBe(false);
    expect(tower.handled.size).toBe(parts.length);
    const g=tower.geometry;
    expect(g.groups).toHaveLength(0);
    console.log('Watch triangles including the cliff fence:',g.index!.count/3);
    expect(g.index!.count/3).toBeLessThan(40000);
    expect(g.attributes.patina.count).toBe(g.attributes.position.count);
    for(const a of Object.values(g.attributes)) expect(a.array.every(Number.isFinite)).toBe(true);
  });

  it('carries both bows and the recessed waist on every step at the exact playable height',()=>{
    const {at:[inner,outer],r}=WATCH.stair;
    const waist=Math.sqrt(inner*outer+r*r);
    for(const step of watchTreads()) for(const d of [inner,waist,outer]) {
      const centre=d===outer?outer:inner;
      const edge=step.a+Math.acos((centre**2+d**2-r**2)/(2*centre*d))*180/Math.PI;
      const here=hits(edge-.32,d+.003,step.top);
      expect(here,`inside step ${step.a} at ${d}`).toHaveLength(1);
      expect(here[0].point.y).toBeCloseTo(Y+step.top,3);
      expect(hits(edge+.32,d+.003,step.top),`beyond step ${step.a} at ${d}`).toHaveLength(0);
    }
  });

  it('keeps the open bay clear below the slab and shows a single soffit from below',()=>{
    const [x,z]=watchAt(-37,3.13);
    const ray=new T.Raycaster(new T.Vector3(x,Y+WATCH.floor.low+.2,z),new T.Vector3(0,1,0));
    const ceiling=ray.intersectObject(mesh,false);
    expect(ceiling).toHaveLength(1);
    expect(ceiling[0].point.y).toBeCloseTo(Y+WATCH.floor.top-WATCH.floor.slab,3);
  });

  it('draws a single continuous inside and outside wall across the cylinder joins',()=>{
    for(const a of [11.6,36.2,70.8,118.4,146.3,169.8,188.4,227.8,246.8]) {
      const [x,z]=watchAt(a,WATCH.wall.at);
      const dir=new T.Vector3(x-WATCH.c.x,0,z-WATCH.c.z).normalize();
      for(const side of [-1,1]) {
        const origin=new T.Vector3(x,Y+8.1,z).addScaledVector(dir,side);
        const ray=new T.Raycaster(origin,dir.clone().multiplyScalar(-side),0,.95);
        const hits=ray.intersectObject(mesh,false);
        expect(hits,`wall at ${a}° from side ${side}`).toHaveLength(1);
        expect(Math.abs(hits[0].distance-(1-WATCH.wall.r))).toBeLessThan(.01);
      }
    }
  });

  it('paints the landing and both rooms exactly once and leaves the stair openings clear',()=>{
    for(const a of [-41,-53,-68,-83]) for(const r of [4.84,5.71,6.77])
      expect(hits(a,r,WATCH.floor.low)).toHaveLength(1);
    for(const h of [WATCH.floor.low,WATCH.floor.top]) expect(hits(-39.6,2.9,h)).toHaveLength(1);
    const last=watchTreads().at(-1)!;
    for(const r of [4.84,5.71,6.77]) {
      const landing=hits(last.a,r,WATCH.floor.top);
      expect(landing).toHaveLength(1);
      expect(landing[0].point.y).toBeCloseTo(Y+WATCH.floor.top,3);
    }
    const upper=(WATCH.arrival.from+WATCH.arrival.to)/2;
    for(const [a,h] of [[-37,WATCH.floor.low],[upper,WATCH.floor.top]]) {
      const [x,z]=watchAt(a,2.2), dir=new T.Vector3(x-WATCH.c.x,0,z-WATCH.c.z).normalize();
      const ray=new T.Raycaster(new T.Vector3(x,Y+h+.88,z),dir,0,3.5);
      expect(ray.intersectObject(mesh,false)).toHaveLength(0);
    }
  });
});
