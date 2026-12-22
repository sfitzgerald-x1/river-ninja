import * as T from 'three';
import {it,expect} from 'vitest';
import {box3} from '../../core/math';
import {Heightfield,terrainFromFn} from '../../core/terrain';
import {Forms,rockJoints} from './forms';
import {shrineScreen} from './rockfall';

const screen=[[38.3,-133.8,1.9],[41.2,-133,1.36],[43,-135.3,1.66],[45.3,-134.3,2.12],
  [47.5,-136.5,1.86],[49.8,-136.2,2.05],[50.6,-135.4,.69]];
const rocks=screen.map(([x,z,r],i)=>({id:771+i,tag:'rock',group:901,climbable:false,
  material:'rock' as const,shape:'cylinder' as const,box:box3(x-r,5.4,z-r,x+r,10.3,z+r)}));
const field=new Heightfield(terrainFromFn(30,-150,2,20,20,()=>6));

it('covers all seven cylinders but never puts a ledge outside or above the Fort shrine screen',()=>{
  const initial=structuredClone(rocks),fit=rockJoints(rocks),ray=new T.Raycaster(),mat=new T.MeshBasicMaterial();
  for(const [i,rock] of rocks.entries()) {
    const [x,z,r]=screen[i],f=new Forms();
    f.solid(fit.get(rock)??rock,field);
    const mesh=f.mesh(mat),g=mesh.geometry,p=g.attributes.position;
    let tip=0,steepestTop=0,loss=0;
    for(let j=0;j<p.count;j++) {
      expect(Math.hypot(p.getX(j)-x,p.getZ(j)-z)).toBeLessThan(r+.00002);
      tip=Math.max(tip,p.getY(j));
    }
    expect(tip).toBeGreaterThan(10.44);
    const tri=new T.Triangle(),n=new T.Vector3();
    for(let k=0;k<g.index!.count;k+=3) {
      [tri.a,tri.b,tri.c].forEach((v,m)=>v.fromBufferAttribute(p,g.index!.getX(k+m)));
      if(Math.max(tri.a.y,tri.b.y,tri.c.y)>10.39) steepestTop=Math.max(steepestTop,tri.getNormal(n).y);
    }
    expect(steepestTop).toBeLessThan(.64);
    for(let j=0;j<96;j++) {
      const a=j*Math.PI/48,dx=Math.cos(a),dz=Math.sin(a);
      ray.ray.direction.set(-dx,0,-dz);
      for(const y of [6,7.2,8,9.3,10.22]) {
        ray.ray.origin.set(x+dx*(r+1),y,z+dz*(r+1));
        const hit=ray.intersectObject(mesh)[0];
        loss=Math.max(loss,hit.distance-1);
      }
      ray.ray.direction.set(0,-1,0);ray.ray.origin.set(x+dx*(r-.18),12,z+dz*(r-.18));
      expect(ray.intersectObject(mesh)[0].point.y).toBeCloseTo(10.3,1);
    }
    expect(loss).toBeLessThan(.12);
    g.dispose();
  }
  mat.dispose();expect(rocks).toEqual(initial);
});

it('keeps the moss and chips at grade and excludes gate masonry and ordinary stone',()=>{
  expect(rocks.every(shrineScreen)).toBe(true);
  expect(shrineScreen({...rocks[0],group:undefined})).toBe(false);
  expect(shrineScreen({...rocks[0],tag:'sakura-gate-rock',shape:undefined})).toBe(false);
  const f=new Forms(),mat=new T.MeshBasicMaterial();
  f.outcropDetail(rocks,field,'bank');
  const g=f.mesh(mat).geometry; g.computeBoundingBox();
  expect(g.boundingBox!.max.y).toBeGreaterThan(6.1);
  expect(g.boundingBox!.max.y).toBeLessThan(6.19);
  g.dispose();mat.dispose();
});
