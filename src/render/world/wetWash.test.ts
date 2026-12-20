import * as T from 'three';
import { expect, it } from 'vitest';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { clearElevation, wetWash } from './wetWash';

it('keeps distant heads and weapons below the first ink, without a jump at the near fade', () => {
  const eye={x:-16,y:11,z:240};
  const guard=(r:number)=>clearElevation(eye,[{pos:{x:eye.x,y:eye.y+18,z:eye.z+r}}]);
  expect(guard(3)).toBe(clearElevation(eye));
  for(let r=98;r<=460;r++) {
    expect(guard(r)).toBeGreaterThan(23/Math.hypot(r-5,23));
    expect(Math.abs(guard(r)-guard(r-1))).toBeLessThan(.004);
  }
});

it('uses one depth-tested pass with a continuous chain of low banks on both sides of a rising valley', () => {
  const terrain=new Heightfield(terrainFromFn(-150,-460,2,151,676,(_,z)=>.05*(z+460)));
  const field=new T.Texture();
  const mesh=wetWash(terrain,{paper:'',ink:'',wash:'',accent:'',fog:.01,sunDir:{x:0,y:1,z:0},seed:1},field);
  expect(mesh.material).toMatchObject({depthTest:true,depthWrite:false,transparent:true,side:T.FrontSide});
  expect(mesh.renderOrder).toBeLessThan(0);
  expect(mesh.geometry.groups).toHaveLength(0);
  const {position:p,bank}=mesh.geometry.attributes;
  for(let z=-460;z<=890;z+=10) for(const sign of [-1,1]) {
    let count=0;
    for(let i=0;i<p.count;i++) if(bank.getX(i)>0 && sign*p.getX(i)>0) {
      const r=Math.hypot(p.getX(i),p.getZ(i)-z);
      if(r>120 && r<305 && p.getY(i)>terrain.height(0,z)+15) count++;
    }
    expect(count).toBeGreaterThan(0);
  }
  mesh.material.uniforms.pools.value.dispose(); mesh.material.dispose(); mesh.geometry.dispose(); field.dispose();
});
