import { expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { GARDEN_PLAN as p, type Rect } from '../../world/journey/palace/gardenPlan';
import { SCENE_PARTS as parts } from '../../world/journey/palace/gardenScenes';
import { walkLayout } from '../../world/journey/palace/gardenWalk';
import { cherryMoss } from './cherryMoss';
import { Forms } from './forms';
import { clearings } from './gardenClearings';

it('reserves the tower, five stair approaches, lane and both river arms for every planting batch',()=>{
  const covered=(x:number,z:number)=>clearings.some(b=>x>=b.x0&&x<=b.x1&&z>=b.z0&&z<=b.z1);
  const {at:[cx,cz],ring}=p.tower;
  for(const x of [cx-ring,cx+ring]) for(const z of [cz-ring,cz+ring]) expect(covered(x,z)).toBe(true);
  expect(p.tiers.stairs).toHaveLength(5);
  for(const {rect:b} of p.tiers.stairs)
    for(const x of [b.x0-2,b.x1+2]) for(const z of [b.z0,b.z1]) expect(covered(x,z)).toBe(true);
  for(const route of [p.lane,p.stream,p.border]) {
    const half='half' in route?route.half:route.wide/2;
    route.line.slice(1).forEach(([x,z],i)=>{
      const [u,v]=route.line[i],k=half/Math.hypot(x-u,z-v);
      for(const t of [-k,k]) expect(covered((x+u)/2+t*(z-v),(z+v)/2-t*(x-u))).toBe(true);
    });
  }
});

it('roots low planting on sloping turf and leaves climbing faces bare',()=>{
  const ground=new Heightfield(terrainFromFn(30,850,1,90,50,(x,z)=>68+.003*(x+z-940)));
  const solid=(r:Rect,tag:string,y:number)=>({tag,box:box3(r.x0,y,r.z0,r.x1,y+3,r.z1)});
  const {piers}=walkLayout();
  const faces=piers.flatMap(q=>[q.box,...q.grips.map(g=>g.box)]);
  const solids=[
    ...p.tiers.decks.map(d=>solid(d.rect,parts.path.deck,p.tiers[d.on])),
    ...piers.flatMap(q=>[solid(q.box,parts.path.pier,67),...q.grips.map(g=>solid(g.box,parts.edge.tag,g.top))]),
  ];
  const low=new Forms();
  cherryMoss({solids} as Level,ground,low);
  const geometry=low.geometry(),pos=geometry.attributes.position,triangles=geometry.index!.count/3;
  let high=-Infinity,deep=Infinity,shore=0,shade=0;
  for(let i=0;i<pos.count;i++) {
    const x=pos.getX(i),z=pos.getZ(i),h=pos.getY(i)-ground.height(x,z);
    high=Math.max(high,h);deep=Math.min(deep,h);
    const gap=(b:Rect)=>Math.max(b.x0-x,x-b.x1,b.z0-z,z-b.z1);
    if(clearings.some(b=>gap(b)<0)||faces.some(b=>gap(b)<.3)) throw Error(`blocked at ${x},${z}`);
    if(h>.2&&piers.some(q=>gap(q.box)<1.5)) shade++;
    if(h>.2&&Math.hypot((x-p.shallow.x)/p.shallow.rx,(z-p.shallow.z)/p.shallow.rz)<1.8) shore++;
  }
  geometry.dispose();
  console.log({triangles,vertices:pos.count,high,deep,shore,shade});
  expect(triangles).toBeLessThan(6500);
  expect(high).toBeLessThanOrEqual(.37);
  expect(deep).toBeLessThan(0);
  expect(Math.min(shore,shade)).toBeGreaterThan(0);
});
