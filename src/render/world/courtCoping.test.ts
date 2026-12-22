import {it,expect} from 'vitest';
import type { Solid } from '../../core/contract';
import { box3 } from '../../core/math';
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
