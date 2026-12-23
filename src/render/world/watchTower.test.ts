import * as T from 'three';
import { describe, expect, it } from 'vitest';
import { buildJourney } from '../../world/ascent/journey';
import { WATCH, watchAt, watchGaps, watchLandingGaps, watchPost, watchTreads } from '../../world/journey/watchTower';
import { watchTower } from './watchTower';
import { Forms } from './forms';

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

  it('keeps the autumn finish on the tower alone, not the cliff fence or other props in its batch',()=>{
    const f=new Forms();
    f.litter(tower.geometry.clone());
    f.litter(new T.BoxGeometry());
    const g=f.geometry(), {color,position}=g.attributes;
    let flagged=0, ordinary=0;
    for(let i=0;i<position.count;i++) {
      const byte=color.array[4*i+3];
      if(i>=tower.geometry.attributes.position.count) expect(byte).toBe(0);
      else if(byte===128) flagged++;
      else if(byte===0) ordinary++;
    }
    expect(flagged).toBeGreaterThan(0);
    expect(ordinary).toBeGreaterThan(0);
    expect(flagged+ordinary).toBe(tower.geometry.attributes.position.count);
    g.dispose();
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

  it('leaves a passage under the overlapping flights and closes the underside of every free tread',()=>{
    const {stair,rail,floor}=WATCH;
    const up=(a:number,r:number)=>{
      const [x,z]=watchAt(a,r);
      return new T.Raycaster(new T.Vector3(x,Y+2.1,z),new T.Vector3(0,1,0)).intersectObject(mesh,false);
    };
    for(const step of watchTreads().filter(t=>t.a<stair.hang.from)) {
      // Just behind the leading bow, clear of the next step's overhang.
      const r=stair.at[0], a=step.a+2*Math.asin(stair.r/(2*r))*180/Math.PI-1;
      const roof=up(a,r+.003);
      expect(roof,`soffit at ${a}°`).toHaveLength(1);
      expect(roof[0].point.y).toBeCloseTo(Y+step.top-stair.hang.by,3);
    }
    const end=up(rail.end.a-1,6.1);
    expect(end).toHaveLength(1);
    expect(end[0].point.y).toBeCloseTo(Y+floor.top-stair.hang.by,3);
    // From the hillside path the drum, not a solid stair or a hole,
    // should be visible behind the bridge.
    for(const a of [106,115,124]) {
      const [x,z]=watchAt(a,9), dir=new T.Vector3(WATCH.c.x-x,0,WATCH.c.z-z).normalize();
      const ray=new T.Raycaster(new T.Vector3(x,Y+2.1,z),dir,0,5);
      const side=ray.intersectObject(mesh,false);
      expect(side).toHaveLength(1);
      expect(Math.abs(side[0].distance-(9-floor.r))).toBeLessThan(.012);
    }
  });

  it('keeps the lower bow slits clear above their sills and draws the slim pier',()=>{
    const {landingWall:L,cheek,floor}=WATCH;
    function outward(a:number,h:number) {
      const [x,z]=watchAt(a,6.7), dir=new T.Vector3(x-WATCH.c.x,0,z-WATCH.c.z).normalize();
      return new T.Raycaster(new T.Vector3(x,Y+floor.low+h,z),dir,0,2).intersectObject(mesh,false);
    }
    for(const a of watchLandingGaps()) {
      expect(outward(a,L.gap+.1)).toHaveLength(0);
      expect(outward(a,L.gap-.35)[0].distance).toBeCloseTo(L.at-L.r-6.7,1);
      expect(hits(a,7.54,floor.low)).toHaveLength(1);
    }
    expect(outward(cheek.a,1.1)[0].distance).toBeCloseTo(cheek.at-cheek.r-6.7,1);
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

  it('draws the raised wall-walk behind all three upper gaps and leaves the centre clear',()=>{
    for(const who of ['upper','lower'] as const) {
      const post=watchPost(who);
      const feet=hits(post.a,post.r,post.y);
      expect(feet).toHaveLength(1);
      expect(feet[0].point.y).toBeCloseTo(Y+post.y,3);
    }
    const y=WATCH.floor.top+WATCH.walk.h;
    for(const a of watchGaps()) {
      for(const r of [3.13,3.76]) {
        const hit=hits(a,r,y);
        expect(hit).toHaveLength(1);
        expect(hit[0].point.y).toBeCloseTo(Y+y,3);
      }
      expect(hits(a,2.05,y)).toHaveLength(0);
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
