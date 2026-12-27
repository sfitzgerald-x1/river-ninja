import { Box3, Vector3 } from 'three';
import { expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { GARDEN_PLAN } from '../../world/journey/palace/gardenPlan';
import { WatchBrush } from './watchBrush';
import { summerNeedles, summerTree } from './summerTree';

it('keeps the summer tower climb flush and both layers of needles inside the sorcerer exclusion',()=>{
  const {trunk:{at:[x,z],r,top},crown,platforms}=GARDEN_PLAN.tower;
  const tree:Solid={id:1,material:'wood',shape:'cylinder',tag:'summer-tower-tree',slideTop:true,
    box:{min:{x:x-r,y:platforms[0].top,z:z-r},max:{x:x+r,y:top,z:z+r}}};
  const brush=new WatchBrush(true);
  summerTree(brush,tree);
  const body=brush.geometry(),sprays=summerNeedles(tree);
  const {position:p,color}=body.attributes,index=body.index!;
  const a=new Vector3(),b=new Vector3(),leaves=new Box3();
  let reach=0;
  for(let i=0;i<index.count;i++) {
    const j=index.getX(i);
    a.fromBufferAttribute(p,j);
    if(color.getY(j)>color.getX(j)) leaves.expandByPoint(a);
    // Clip the slanting fork triangles at the top as well as checking
    // whole rings: the next ring can already be outside the cylinder.
    b.fromBufferAttribute(p,index.getX(i%3===2?i-2:i+1));
    if(a.y>top && b.y<=top) a.lerp(b,(top-a.y)/(b.y-a.y)).setY(top);
    if(a.y<=top) reach=Math.max(reach,Math.hypot(a.x-x,a.z-z));
  }
  expect(reach).toBeLessThanOrEqual(r+.15);
  const {x0,z0,x1,z1}=crown.rect;
  const safe=new Box3(new Vector3(x0,crown.from,z0),new Vector3(x1,crown.to,z1));
  sprays.computeBoundingBox();
  expect(safe.containsBox(leaves)).toBe(true);
  expect(safe.containsBox(sprays.boundingBox!)).toBe(true);
  const span=leaves.getSize(new Vector3());
  expect(Math.min(span.x,span.z)).toBeGreaterThan(9.5);
  expect(span.y).toBeGreaterThan(2.4);
});
