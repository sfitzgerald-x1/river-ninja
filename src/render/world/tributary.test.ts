import * as T from 'three';
import { expect, it } from 'vitest';
import { buildJourney, buildRiverValley } from '../../world';
import { Heightfield } from '../../core/terrain';
import { FOREST_GROUND, FOREST_GROUND_ON } from '../../world/forestGround';
import { JOURNEY_STRETCH } from '../../world/stretch';
import { stillWater } from './pond';
import { confluence } from './confluence';
import { tributaries } from './tributary';
import { riverMeshes } from './pigment';

it('leaves the original valley alone',()=>{
  expect(tributaries(buildRiverValley(1)).size).toBe(0);
});

it.each([1,42])('meets each Journey bank once and grounds both shoulders (seed %i)',seed=>{
  const level=buildJourney(seed), joins=tributaries(level), field=new T.Texture();
  const terrain=new Heightfield(level.terrain);
  const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0));
  const sites:number[]=[];
  for(const [r,j] of joins) {
    if(!j.inlet) continue;
    const main=[...joins].find(([,v])=>!v.inlet && v.jet===j.jet)![0];
    const meshes=[r,main].map(stream=>riverMeshes(stream,field,level.backdrop,level.falls,[],undefined,undefined,joins.get(stream))[0]);
    const {z:dx,w:dz}=j.jet, a=r.points.at(-2)!;
    sites.push(Math.round(j.jet.y));
    const {bank}=j.inlet;
    for(let i=1;i<bank.length;i++) {
      const l=bank[i-1], b=bank[i];
      for(const t of [.19,.5,.86]) {
        const s=T.MathUtils.lerp(l.s,b.s,t), u=T.MathUtils.lerp(l.u,b.u,t);
        for(const sign of [-1,1]) {
          const d=s+sign*.0001;
          ray.ray.origin.set(a.x+d*dx-u*dz,100,a.y+d*dz+u*dx);
          const hits=ray.intersectObjects(meshes);
          expect(hits).toHaveLength(1);
          expect(hits[0].object===meshes[sign<0?0:1]).toBe(true);
          expect(hits[0].point.y).toBeCloseTo(T.MathUtils.lerp(l.y,b.y,t),4);
        }
      }
    }
    if(Math.round(j.jet.y)===351) {
      // Just beyond the old autumn ford edge (63.89, 346.54): previously
      // dry despite the ground still being 24 cm below the water plane.
      ray.ray.origin.set(63.79,100,346.44);
      expect(ray.intersectObjects(meshes)).toHaveLength(1);
    }
    // Sweep across the whole transition from the tributary's straight
    // edge to each end of the lip. Find the exposed triangle edge by ray,
    // not by sampling the intended contour or assuming a vertex order.
    for(const sign of [-1,1]) {
      const end=sign<0?bank[0]:bank.at(-1)!, radius=r.widths.at(-1)!/2;
      const start=j.inlet.cut+radius, finish=end.s+Math.abs(end.u);
      let gap=-Infinity;
      for(let i=0;i<=96;i++) {
        const q=T.MathUtils.lerp(start,finish,i/96);
        const hit=(s:number)=>{
          const u=sign*(q-s);
          ray.ray.origin.set(a.x+s*dx-u*dz,100,a.y+s*dz+u*dx);
          return ray.intersectObjects(meshes)[0]?.point;
        };
        let wet=q-radius+.1, dry=j.inlet.cut-1;
        for(let k=0;k<16;k++) {
          const mid=(wet+dry)/2;
          if(hit(mid)) wet=mid; else dry=mid;
        }
        const p=hit(wet)!;
        gap=Math.max(gap,p.y-terrain.height(p.x,p.z));
      }
      expect(gap,`air below shoulder at z=${a.y}, side ${sign}`).toBeLessThan(.02);
    }
    for(const m of meshes) {m.geometry.dispose();m.material.dispose();}
  }
  field.dispose();
  // The forest spur replaces the last flowing junction with a tarn.
  // Its brook and still water have to share a mouth wash, not a river jet.
  const forest=FOREST_GROUND_ON.on && JOURNEY_STRETCH.on;
  expect(sites.sort((a,b)=>a-b)).toEqual(forest ? [120,351] : [120,351,621]);
  if(forest) {
    const {x,z}=FOREST_GROUND.tarn;
    const tarn=level.rivers.find(r=>stillWater(r) && r.points.some(p=>Math.hypot(p.x-x,p.y-z)<.2))!;
    const mouth=confluence(tarn,level.rivers,terrain,level.falls);
    expect(mouth?.streams).toHaveLength(1);
    const brook=mouth!.streams[0];
    expect(brook.points.at(-1)!.x).toBeLessThan(x);
    expect(brook.surfaceY.at(-1)).toBeCloseTo(tarn.surfaceY[0],2);
    expect(joins.has(brook)).toBe(false);
    mouth!.uniforms.wetMap.value.dispose();
  }
});
