import {it,expect} from 'vitest';
import type { Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { FORTRESS_CAP, FORTRESS_CAPS_OF } from '../../world/fortressCap';
import { PALACE_STAGES } from '../../world/journey/palace/palace';
import { courtCourses } from './courtCoping';
import { Forms } from './forms';

const cap:Solid={id:201,tag:'court-coping',material:'stone',slideTop:true,box:box3(-62,80.7,831.5,24,81,833)};
const base:Solid={id:87,tag:'court-wall',material:'stone',box:box3(-62,72,831.5,24,80.7,833)};

it('preserves the uncut wall drawing, including the lower tag, origin and seed',()=>{
  for(const tag of ['court-wall','gatehouse','yard-wall','lintel']) {
    const wall={...base,tag},solids=[cap,wall],original=structuredClone(solids);
    const full={...wall,box:box3(-62,72,831.5,24,81,833)};
    const joined=courtCourses(solids);
    expect(joined).toEqual([full]);expect(solids).toEqual(original);
    const draw=(s:Solid)=>{const f=new Forms();f.solid(s);return f.geometry()};
    const a=draw(full),b=draw(joined[0]);
    for(const k of Object.keys(a.attributes)) expect(a.attributes[k].array).toEqual(b.attributes[k].array);
    expect(a.index!.array).toEqual(b.index!.array);a.dispose();b.dispose();
  }
});

it('restores the six hall posts in place without treating adjacent masonry as a post',()=>{
  const posts=Array.from({length:6},(_,i)=>({...base,id:455+i,tag:'wall-post',group:42,
    box:box3(19,77.34,935+i*5,19.6,86.36,935.6+i*5)}));
  const caps=posts.map((p,i)=>({...cap,id:3000+i,tag:'hall-eave',group:p.group,
    box:box3(19,86.36,p.box.min.z,19.6,86.66,p.box.max.z)}));
  const full=posts.map(p=>({...p,box:{min:p.box.min,max:{...p.box.max,y:86.66}}}));
  const split=[...caps.reverse(),...posts],original=structuredClone(split);
  expect(courtCourses(split)).toEqual(full);expect(split).toEqual(original);
  for(const wrong of [{tag:'temple-wall'},{group:43},{material:'rock' as const}]) {
    const pair=[{...posts[0],...wrong},caps[5]];
    expect(courtCourses(pair)).toEqual(pair);
  }
});

it('retains unmatched, offset and ambiguous pieces and skips ordinary levels',()=>{
  const ordinary=[base];expect(courtCourses(ordinary)).toBe(ordinary);
  for(const solids of [[cap],[base,cap,{...base,id:202}],
    [base,{...cap,box:box3(-62,80.71,831.5,24,81,833)}],
    [base,{...cap,box:box3(-62,80.7,831.51,24,81,833)}]]) expect(courtCourses(solids)).toEqual(solids);
});

it('draws the outer fortress wall, its towers, gatehouse and water gate exactly as without their slide-off strips (the built level, seed 1)',()=>{
  const stages=PALACE_STAGES as Record<string,boolean>,build=(on:boolean)=>{stages.outerWall=on;try{return buildJourney(1)}finally{stages.outerWall=true}};
  const L=build(true),bare=build(false),caps=L.solids.filter(s=>s.tag===FORTRESS_CAP.tag),capped=new Set(FORTRESS_CAPS_OF.get(L)!.values());
  expect(caps.length).toBeGreaterThan(10);
  const drawn=courtCourses(L.solids);
  expect(drawn.some(s=>s.tag===FORTRESS_CAP.tag)).toBe(false);
  expect(drawn.filter(s=>capped.has(s.id))).toEqual(bare.solids.filter(s=>capped.has(s.id)));
  // (a piece built after the strips, the gorge's corner stone, has its number moved on by exactly their count: they lie in one block)
  const ids=caps.map(s=>s.id).sort((a,b)=>a-b),last=ids[ids.length-1];
  expect(ids).toEqual(ids.map((_,i)=>ids[0]+i));
  expect(drawn.map(s=>s.id>last?{...s,id:s.id-ids.length}:s)).toEqual(courtCourses(bare.solids));
  // (the level itself keeps its strips)
  expect(L.solids.filter(s=>s.tag===FORTRESS_CAP.tag)).toEqual(caps);
},300_000);
it('leaves a strip that lies in no wall of its own width and stone, or beside it',()=>{
  const strip:Solid={...cap,tag:'fortress-coping',box:box3(-62,80.7,831.5,24,81,832.25)};
  expect(courtCourses([base,strip])).toEqual([{...base,box:box3(-62,72,831.5,24,81,833)}]);
  for(const wrong of [{box:box3(-61,80.7,831.5,24,81,832.25)},{box:box3(-62,80.7,831.4,24,81,832.25)},{box:box3(-62,80.71,831.5,24,81,832.25)},{material:'wood' as const}]) {
    const pair=[base,{...strip,...wrong}];
    expect(courtCourses(pair)).toEqual(pair);
  }
});
