import { expect, it } from 'vitest';
import { Forms } from './forms';
import { plantBeds } from './gardenBeds';
import { clearings } from './gardenClearings';
import { gardenSeasons } from './gardenSeasons';
import { terrainFromFn, Heightfield } from '../../core/terrain';
import type { Level } from '../../core/contract';
import { GARDEN_PLAN as p, type Rect } from '../../world/journey/palace/gardenPlan';
import { gardenPaths } from '../../world/journey/palace/gardenParts';
import { ARROW_WALK } from '../../world/journey/palace/arrowWalk';

it('leaves the four walls bare except for light vines and keeps approaches clear',()=>{
  const tall=new Forms(),low=new Forms(),y=p.floor+12;
  const terrain=terrainFromFn(-70,820,1,200,100,()=>y);
  const field=gardenSeasons({solids:[{tag:'temple-gatehouse'}],terrain} as unknown as Level)!;
  plantBeds(new Heightfield(terrain),tall,low,field);
  const inside=(x:number,z:number,b:Rect)=>x>b.x0&&x<b.x1&&z>b.z0&&z<b.z1;
  const lanes=gardenPaths().flatMap(({points,width})=>points.slice(1).map(([x,z],i)=>{
    const [u,v]=points[i],dx=x-u,dz=z-v;
    return {u,v,dx,dz,r:width/2};
  }));
  const {bounds:b,gate,berserkerGate:yard}=p;
  const maple=p.doors.places.find(d=>d.group===3)!,step=maple.forward!;
  const walls=[0,0,0,0],costs=[],ivy=new Set<number>();
  for(const forms of [tall,low]) {
    const g=forms.geometry(),v=g.attributes.position;
    costs.push(g.index!.count/3);
    expect(v.array.every(Number.isFinite)).toBe(true);
    for(let i=0;i<v.count;i++) {
      const x=v.getX(i),z=v.getZ(i),h=v.getY(i)-y;
      if(!inside(x,z,b)) throw Error(`off map ${x},${z}`);
      // A2's ivy lies on the stepped south wall, not on the old perimeter.
      const south=x>=step.x0&&x<=step.x1?maple.at[1]:b.z0;
      const wall=Math.min(x-b.x0,b.x1-x,Math.abs(z-south),b.z1-z);
      if(wall>.16&&clearings.some(box=>inside(x,z,box))) throw Error(`in approach at ${x},${z}`);
      if(wall>.16&&wall<2&&h>1.4) throw Error(`wall screen at ${x},${z}`);
      if(h>4) {
        if(x-b.x0<4) walls[0]++;if(b.x1-x<4) walls[1]++;
        if(Math.abs(z-south)<4) walls[2]++;if(b.z1-z<4) walls[3]++;
      }
      if(inside(x,z,p.open)&&h>.48) throw Error(`tall in fight at ${x},${z}`);
      for(const {at:[u,v],into} of p.descents) {
        const [d,side]=into==='+x'?[x-u,z-v]:[into==='-z'?v-z:z-v,x-u];
        if(d>=0&&d<p.descentDeep&&Math.abs(side)<p.descentClear) {
          if(d>.16 || h<1) throw Error(`on drop at ${x},${z}`);
          ivy.add(u);
        }
      }
      if(inside(x,z,p.avenue)||inside(x,z,yard.yard)||(z>gate.z-8&&x>gate.x0&&x<gate.x1)) throw Error(`at gate ${x},${z}`);
      if(inside(x,z,ARROW_WALK.g3)) throw Error(`inside entry gatehouse at ${x},${z} height ${h}`);
      if(inside(x,z,p.terrace.down)||inside(x,z,p.terrace.floor)||inside(x,z,p.terrace.up)) throw Error(`on steps at ${x},${z}`);
      if(h>p.trunk||h<0) continue;
      for(const {u,v,dx,dz,r} of lanes) {
        if(Math.abs(x-u)>r+Math.abs(dx)||Math.abs(z-v)>r+Math.abs(dz)) continue;
        const t=Math.min(1,Math.max(0,((x-u)*dx+(z-v)*dz)/(dx*dx+dz*dz)));
        if(Math.hypot(x-u-t*dx,z-v-t*dz)<r) throw Error(`on walk at ${x},${z} height ${h}`);
      }
    }
    g.dispose();
  }
  console.log('wall and warm bed triangles',costs,'tall vertices on walls',walls);
  expect(ivy.size).toBe(p.descents.length);
  expect(walls.reduce((a,b)=>a+b,0)).toBeLessThan(15000);
  expect(costs[0]+costs[1]).toBeLessThan(450000);
  field.texture.dispose();
},30000);
