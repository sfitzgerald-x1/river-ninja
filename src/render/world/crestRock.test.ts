import {expect,it} from 'vitest';
import {box3} from '../../core/math';
import {Forms} from './forms';

it.each([[1.45,1.45,2],[1.45,2,4.7],[7.45,1.45,6]])('keeps the Ronin crest inside its %s × %s × %s m stone with no shelf',(w,d,h)=>{
  const f=new Forms();
  const stone={id:21,material:'rock' as const,tag:'ledge-cap',leg:3 as const,slideTop:true,
    box:box3(69,66,470,69+w,66+h,470+d)};
  const before=structuredClone(stone);
  f.solid(stone);
  const g=f.geometry();g.computeBoundingBox();
  const {min,max}=g.boundingBox!;
  for(const k of ['x','y','z'] as const) {
    expect(min[k]).toBeCloseTo(stone.box.min[k],4);
    expect(max[k]).toBeCloseTo(stone.box.max[k],4);
  }
  const index=g.index!,p=g.attributes.position;
  let shoulder=0;
  for(let i=0;i<p.count;i++) if(Math.abs(w>d?p.getX(i)-max.x:p.getZ(i)-max.z)<.0001)
    shoulder=Math.max(shoulder,p.getY(i));
  expect(shoulder).toBeLessThan(max.y-.3);
  for(let i=0;i<index.count;i+=3) {
    const y=[0,1,2].map(j=>p.getY(index.getX(i+j)));
    if(Math.max(...y)>max.y-.7) expect(Math.max(...y)-Math.min(...y)).toBeGreaterThan(.04);
  }
  expect(stone).toEqual(before);g.dispose();
});
