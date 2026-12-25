import { expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { GARDEN_PLAN as plan } from '../../world/journey/palace/gardenPlan';
import { SCENE_PARTS } from '../../world/journey/palace/gardenScenes';
import { WALK_PARTS } from '../../world/journey/palace/gardenWalk';
import { cherryWalk } from './cherryWalk';

it('joins both ends of all five stairs, leaving the two high flights open underneath',()=>{
  const {tiers:w}=plan,lift=12;
  const solids:Solid[]=w.decks.map(({on,rect:{x0,x1,z0,z1}},id)=>({id,tag:SCENE_PARTS.path.deck,material:'wood',box:box3(x0,lift+w[on]-w.thick,z0,x1,lift+w[on],z1)}));
  for(const {rect:r,rises,to} of w.stairs) {
    const open=to==='high',foot=(open?w.mid:plan.floor)+lift;
    const n=Math.ceil((w[to]+lift-foot)/SCENE_PARTS.riser-1e-6),run=(r.x1-r.x0)/n;
    for(let i=0;i<n;i++) {
      const x0=rises==='+x'?r.x0+i*run:r.x0,x1=rises==='-x'?r.x1-i*run:open?Math.min(r.x1,x0+run+WALK_PARTS.lap):r.x1;
      const y=foot+(i+1)*(w[to]+lift-foot)/n;
      solids.push({id:solids.length,tag:'court-stair',material:'wood',box:box3(x0,open?y-w.thick:foot-.6,r.z0,x1,y,r.z1)});
    }
  }
  const omit:Solid[]=[{...solids.at(-1)!,material:'stone'},
    {...solids.at(-1)!,box:box3(0,1,2,3,4,5)}, {...solids[0],tag:'tower-floor'}];
  expect(cherryWalk(omit)).toBeUndefined();
  const input=[...omit,...solids].reverse(),before=JSON.stringify(input),parts=cherryWalk(input)!;
  expect(parts.size).toBe(solids.length);
  for(const s of omit) expect(parts.has(s)).toBe(false);
  for(const {rect:r,to} of w.stairs) {
    const row=[...parts.values()].filter(p=>p.kind==='step'&&p.box.min.z===r.z0).sort((a,b)=>a.box.min.x-b.box.min.x);
    const open=to==='high';
    expect(row.length).toBeGreaterThan(1);
    let next=r.x0;
    for(const {box:{min,max}} of row) {
      expect(min.x).toBeCloseTo(next,5);
      if(open) expect(max.y-min.y).toBeCloseTo(w.thick,5);
      next=max.x-(open&&max.x<r.x1?WALK_PARTS.lap:0);
    }
    expect(next).toBeCloseTo(r.x1,5);
  }
  expect(JSON.stringify(input)).toBe(before);
});
