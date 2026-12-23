import { expect, it } from 'vitest';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { box3 } from '../../core/math';
import { courtIce, courtShore } from './courtIce';

it('draws the full basin on the original walking field with a low, broken rim outside the central lane',()=>{
  const data=terrainFromFn(-34,842,2,36,27,(x,z)=>Math.hypot(x+15.5,z-871.5)<=12?67.7:68);
  data.paint=data.heights.map(()=>0);
  data.paint[0]=5;
  data.paint[12*36+26]=5; // stale paint beside the former pond
  const before=structuredClone(data),field=new Heightfield(data);
  expect(courtIce(field,[])).toBeUndefined();
  const pond=courtIce(field,[{tag:'temple-gatehouse',material:'stone',id:1,box:box3(-9,67,895,-5,79,900)}])!;
  expect(pond.terrain.paint).toEqual(data.heights.map((h,i)=>h<68||i===0?5:0));
  expect(pond.terrain.heights).toBe(data.heights);
  const rim=courtShore(field,pond),p=rim.attributes.position;
  let max=0, maxX=-Infinity;
  for(let i=0;i<p.count;i++) {
    maxX=Math.max(maxX,p.getX(i));
    max=Math.max(max,p.getY(i)-field.height(p.getX(i),p.getZ(i)));
  }
  expect(maxX).toBeLessThan(-3);
  expect(max).toBeGreaterThan(.13);
  expect(max).toBeLessThan(.3);
  expect(data).toEqual(before);
  rim.dispose();
});
