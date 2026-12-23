import { it, expect } from 'vitest';
import type { Decor } from '../../core/contract';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { WalkingPaths } from './paths';
import { isShoot, mixedDrifts, youngCane } from './youngCane';

const field=new Heightfield(terrainFromFn(30,-240,1,80,60,(x,z)=>.1*x+.04*z));
const shoot:Decor={id:1,kind:'bamboo',tag:'young-cane',pos:{x:63.1,y:0,z:-212},scale:.43,seed:14,yaw:1};

it('only draws tagged bamboo as first-year shoots, within the planting clearance on sloped ground',()=>{
  expect(isShoot(shoot)).toBe(true);
  expect(isShoot({...shoot,tag:'cane'})).toBe(false);
  expect(isShoot({...shoot,kind:'grass'})).toBe(false);
  const {x,z}=shoot.pos, h=field.height(x,z);
  for(const scale of [.32,.43,.6]) for(let seed=1;seed<=12;seed++) {
    const g=youngCane({...shoot,scale,seed,yaw:seed},field), p=g.attributes.position;
    g.computeBoundingBox();
    expect(g.boundingBox!.min.y).toBeLessThan(h-.12);
    expect(g.boundingBox!.max.y-h).toBeCloseTo(6.8*scale,1);
    let radius=0;
    for(let i=0;i<p.count;i++) radius=Math.max(radius,Math.hypot(p.getX(i)-x,p.getZ(i)-z));
    expect(radius).toBeLessThan(.8);
  }
});

it('mixes petals and cane leaves across cell boundaries only at the ford and clear of the path',()=>{
  const cherry:Decor={...shoot,kind:'blossom',tag:'sakura-wall',pos:{...shoot.pos,x:58}};
  const fern:Decor={...shoot,kind:'grass',tag:'fern',pos:{...shoot.pos,x:62}};
  const paths=new WalkingPaths([{id:'ford',surface:'earth',width:2,points:[{x:61,y:0,z:-220},{x:61,y:0,z:-204}]}]);
  const plants=[shoot,fern,cherry];
  expect([...mixedDrifts([shoot,fern],field,paths)]).toHaveLength(0);
  expect([...mixedDrifts([cherry,fern],field,paths)]).toHaveLength(0);
  expect([...mixedDrifts(plants.map(d=>({...d,pos:{...d.pos,z:-196}})),field,paths)]).toHaveLength(0);
  const patches=[...mixedDrifts(plants,field,paths)];
  expect(patches).toHaveLength(2);
  for(const {geometry} of patches) {
    const {position:p,color:c}=geometry.attributes;
    let pink=0;
    for(let i=0;i<p.count;i++) {
      expect(paths.overlaps(p.getX(i),p.getZ(i),0)).toBe(false);
      expect(geometry.attributes.normal.getY(i)).toBeGreaterThan(0);
      if(c.getZ(i)>.7*c.getY(i)) pink++;
    }
    expect(pink).toBeGreaterThan(0);
    expect(pink).toBeLessThan(p.count);
  }
});
