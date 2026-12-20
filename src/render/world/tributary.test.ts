import * as T from 'three';
import { expect, it } from 'vitest';
import { buildJourney, buildRiverValley } from '../../world';
import { tributaries } from './tributary';
import { riverMeshes } from './pigment';

it('leaves the original valley alone',()=>{
  expect(tributaries(buildRiverValley(1)).size).toBe(0);
});

it('meets each Journey bank once, with no cap over the main current or step under the brush',()=>{
  const level=buildJourney(1), joins=tributaries(level), field=new T.Texture();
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
    for(const m of meshes) {m.geometry.dispose();m.material.dispose();}
  }
  field.dispose();
  expect(sites.sort((a,b)=>a-b)).toEqual([120,351,621]);
});
