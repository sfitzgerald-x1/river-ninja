import { expect, it } from 'vitest';
import { GARDEN_PLAN as plan } from '../../world/journey/palace/gardenPlan';
import { gardenPaths } from '../../world/journey/palace/gardenParts';
import { gardenPath, sealPaving } from './gardenPath';

it('lays one unbroken border and cuts all five flares to it on the garden paving plate',()=>{
  const {seal:{at:[x,z],r},sealWays:{border,fan,ways}}=plan;
  const {gardenPaving:{value:map},gardenRect:{value:b}}=gardenPath(gardenPaths());
  const {width,height,data}=map.image;
  function red(dx:number,dz:number) {
    const i=Math.floor((x+dx-b.x)*width/b.z),j=Math.floor((z+dz-b.y)*height/b.w);
    return data![4*(i+j*width)];
  }
  const mid=r+border/2;
  for(let i=0;i<360;i++) {
    const a=i*Math.PI/180;
    expect(red(mid*Math.cos(a),mid*Math.sin(a))).toBeGreaterThan(160);
  }
  expect(sealPaving(x,z+r+border+.1)).toBeLessThan(0);
  for(const [u,v] of ways) {
    const half=(v<0 && u<=0?plan.pathWide:plan.sidePathWide)/2;
    for(const d of [.1,fan.long/2,fan.long]) {
      const radial=r+border+d;
      const edge=(q:number)=>{
        const along=Math.sqrt(radial**2-q**2);
        return sealPaving(x+u*along+v*q,z+v*along-u*q);
      };
      const extent=half*(d===.1?fan.wide:d===fan.long?1:(1+fan.wide)/2);
      expect(edge(extent-.04)).toBeGreaterThan(0);
      expect(edge(extent+.04)).toBeLessThan(0);
      expect(red(radial*u,radial*v)).toBeGreaterThan(200);
    }
  }
  map.dispose();
});
