import { Box3, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { buildJourney } from '../../world/ascent/journey';
import { AUTUMN_WIDER as court } from '../../world/journey/palace/autumnWider';
import { GARDEN_PLAN as plan } from '../../world/journey/palace/gardenPlan';
import { gardenSeasons, gardenWeight, insideGarden } from './gardenSeasons';
import { hides, wallTops } from './gardenView';

const level=buildJourney(1);

it('carries the autumn wash through the former hall and lane, but not through the tunnel wall',()=>{
  const field=gardenSeasons(level)!;
  const gate=plan.doors.places.find(p=>p.group===3)!.at;
  for(const [x,z] of [[court.x0+.1,court.z0+.1],[-46,846],[-28,833],
    [plan.pagoda[0],court.z0+1],gate,[court.x1-.1,829]]) {
    expect(gardenWeight(field,x,z,1),`${x}, ${z}`).toBe(1);
    expect(gardenWeight(field,x,z,3)).toBe(0);
  }
  expect(insideGarden(court.x1-.4,829,.3)).toBe(true);
  expect(insideGarden(court.x1-.4,829,.5)).toBe(false);
  for(const [x,z] of [[-42,court.z0-1],[32,829],[60,829],[court.x0-1,835]]) {
    expect(insideGarden(x,z)).toBe(false);
    expect(gardenWeight(field,x,z,3)).toBe(1);
  }
  const [x,z]=plan.seal.at;
  const weights=([a,b]:readonly number[])=>([0,1,2,3] as const).map(i=>gardenWeight(field,a,b,i));
  expect(weights([x,z]).every(w=>Math.abs(w-.25)<.005)).toBe(true);
  expect(weights(plan.seasons.summer)).toEqual([1,0,0,0]);
  expect(weights(plan.seasons.spring)).toEqual([0,0,1,0]);
  expect(weights(plan.seasons.winter)).toEqual([0,0,0,1]);
  field.texture.dispose();
});

it('occludes the yard behind each wall plane, never the new court or a view above the rampart',()=>{
  const walls=wallTops(level);
  const y=level.solids.find(s=>s.tag==='court-wall' && s.box.max.z===court.z0)!.box.max.y;
  const box=(x:number,z:number)=>new Box3(new Vector3(x-1,y-14,z-1),new Vector3(x+1,y-10,z+1));
  expect(hides(walls,{x:-42,y:y-10,z:830},box(-42,805))).toBe(true);
  expect(hides(walls,{x:48,y:y-10,z:841},box(48,805))).toBe(true);
  expect(hides(walls,{x:-42,y:y-10,z:842},box(-42,826))).toBe(false);
  expect(hides(walls,{x:-42,y:y+12,z:830},box(-42,805))).toBe(false);
});
