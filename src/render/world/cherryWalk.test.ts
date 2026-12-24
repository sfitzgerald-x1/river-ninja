import { expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { GARDEN_PLAN as plan } from '../../world/journey/palace/gardenPlan';
import { SCENE_PARTS } from '../../world/journey/palace/gardenScenes';
import { cherryWalk } from './cherryWalk';

it('takes only the cherry stairs and covers every tread once in either direction',()=>{
  const {walk}=plan,tag=SCENE_PARTS.path,top=walk.top+12;
  const solids:Solid[]=walk.decks.map(({x0,x1,z0,z1},id)=>({id,tag:tag.deck,material:'wood',box:box3(x0,top-walk.thick,z0,x1,top,z1)}));
  const steps=(walk.top-plan.floor)/SCENE_PARTS.riser;
  for(const {rect:r,rises} of walk.stairs) for(let i=0;i<steps;i++) {
    const run=(r.x1-r.x0)*i/steps;
    const x0=r.x0+(rises==='+x'?run:0),x1=r.x1-(rises==='-x'?run:0);
    solids.push({id:solids.length,tag:'court-stair',material:'wood',box:box3(x0,plan.floor+11,r.z0,x1,top-(steps-1-i)*SCENE_PARTS.riser,r.z1)});
  }
  const omit:Solid[]=[{...solids.at(-1)!,material:'stone'},
    {...solids.at(-1)!,box:box3(0,1,2,3,4,5)}, {...solids[0],tag:'summer-ruin-floor'}];
  expect(cherryWalk(omit)).toBeUndefined();
  const input=[...omit,...solids].reverse(),before=JSON.stringify(input),parts=cherryWalk(input)!;
  expect(parts.size).toBe(solids.length);
  for(const s of omit) expect(parts.has(s)).toBe(false);
  for(const {rect:r} of walk.stairs) {
    const row=[...parts.values()].filter(p=>p.kind==='step'&&p.box.min.z===r.z0).sort((a,b)=>a.box.min.x-b.box.min.x);
    expect(row).toHaveLength(steps);
    let next=r.x0;
    for(const {box:{min,max}} of row) {
      expect(min.x).toBeCloseTo(next,5);
      expect(max.x-min.x).toBeCloseTo((r.x1-r.x0)/steps,5);
      next=max.x;
    }
    expect(next).toBeCloseTo(r.x1,5);
  }
  expect(JSON.stringify(input)).toBe(before);
});
