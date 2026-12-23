import { expect, it } from 'vitest';
import * as T from 'three';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { scarpShade } from './scarpShade';

it('blocks the low sun between buttresses, not across a path cut into the lip',()=>{
  const terrain=terrainFromFn(-12,-6,2,13,7,(x,z)=>z>=0 && Math.abs(x)>=2 ? 12+.25*x:0);
  const field=new Heightfield(terrain);
  const faces=[-10,-6,6,10].map(x=>({x,y:0,z:-2,nx:0,nz:-1,rise:12+.25*x,seed:1}));
  const strips=scarpShade(faces,terrain);
  const material=new T.MeshBasicMaterial({side:T.BackSide});
  const panels=[...strips.values()].map(g=>new T.Mesh(g,material));
  for(const {geometry:g} of panels) {
    const p=g.attributes.position;
    for(let i=0;i<p.count;i++) expect(p.getY(i)).toBeLessThan(field.height(p.getX(i),p.getZ(i)));
  }
  // The shadow pass sees the back faces from the light, not the valley.
  const lightRay=new T.Vector3(.2,-.38,-.9).normalize();
  for(let x=-9.95;x<10;x+=.1) {
    const ray=new T.Raycaster(new T.Vector3(x,3,0).addScaledVector(lightRay,-7),lightRay);
    expect(ray.intersectObjects(panels).length>0,`x=${x}`).toBe(Math.abs(x)>2);
  }
  for(const m of panels) m.geometry.dispose();
  material.dispose();
});
