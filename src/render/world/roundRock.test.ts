import * as T from 'three';
import {it,expect} from 'vitest';
import {box3} from '../../core/math';
import {PhysicsWorld} from '../../core/physics';
import {Heightfield,terrainFromFn} from '../../core/terrain';
import {makeTestLevel} from '../../core/testLevel';
import {Forms} from './forms';

it('fits round rock contacts to the inscribed cylinder, including the narrow axis and top rim',()=>{
  const level=makeTestLevel();
  level.terrain=terrainFromFn(-5,-5,1,11,11,()=>0);
  const mat=new T.MeshBasicMaterial(),ray=new T.Raycaster(),f=new Forms();
  for(const [w,d,h] of [[1.84,1.84,1.16],[3.57,4.12,4.08],[6,.92,.73]]) {
    const rock={id:85,tag:'rock',material:'rock' as const,shape:'cylinder' as const,box:box3(-w/2,-.62,-d/2,w/2,h,d/2)};
    level.solids=[rock];
    const physics=new PhysicsWorld(level), radius=Math.min(w,d)/2;
    f.solid(rock); const mesh=f.mesh(mat);
    for(let i=0;i<96;i++) {
      const a=i*Math.PI/48, x=Math.cos(a),z=Math.sin(a);
      ray.ray.direction.set(0,-1,0);
      for(const r of [radius*.99999,radius+.005]) {
        const origin=ray.ray.origin.set(x*r,h+1,z*r);
        const hit=physics.raycast(origin,{x:x*r,y:.03,z:z*r});
        const top=ray.intersectObject(mesh)[0];
        if(r>radius) {expect(hit).toBeFalsy();expect(top).toBeUndefined();}
        else expect(top?.point.y).toBeCloseTo(hit!.point.y,5);
      }
      ray.ray.direction.set(-x,0,-z);
      for(const t of [.01,.29,.56,.89,.99]) {
        ray.ray.origin.set(x*(radius+1),h*t,z*(radius+1));
        const hit=ray.intersectObject(mesh)[0];
        expect(Math.abs(hit.distance-1)).toBeLessThan(.04);
      }
    }
    mesh.geometry.dispose();
    const field=new Heightfield(level.terrain);
    f.moss(rock,field);f.scree(rock,field);
    const growth=f.geometry(),p=growth.attributes.position;
    expect(p.count).toBeGreaterThan(36);
    for(let i=0;i<p.count;i++) {
      const r=Math.hypot(p.getX(i),p.getZ(i));
      if(p.getY(i)>h*.85) expect(r).toBeGreaterThan(radius*.53);
    }
    growth.dispose();
  }
  mat.dispose();
});
