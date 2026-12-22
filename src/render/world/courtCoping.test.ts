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

it('retains unmatched, offset and ambiguous pieces and skips ordinary levels',()=>{
  const ordinary=[base];expect(courtCourses(ordinary)).toBe(ordinary);
  for(const solids of [[cap],[base,cap,{...base,id:202}],
    [base,{...cap,box:box3(-62,80.71,831.5,24,81,833)}],
    [base,{...cap,box:box3(-62,80.7,831.51,24,81,833)}]]) expect(courtCourses(solids)).toEqual(solids);
});
