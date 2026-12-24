import { Vector3 } from 'three';
import { expect,it } from 'vitest';
import type { CharacterView } from '../../core/contract';
import { BodyCover } from './bodyCover';

const eye=new Vector3(0,1.5,0);
const player={height:1.7,pos:{x:0,y:0,z:6}} as CharacterView;
function shot() {
  const c=new BodyCover();
  const frames=(n:number,columns:(c:BodyCover)=>void)=>{
    c.snow=columns;
    for(let i=0;i<n;i++) c.update(eye,player,1/60);
    return c.strength.value;
  };
  return {c,frames};
}
const full=(c:BodyCover)=>c.column(0,-2,4,6,.4);
const clear=()=>{};

it('requires unbroken coverage, then eases in, holds through gaps and eases out',()=>{
  const {frames,c}=shot();
  expect(frames(23,full)).toBe(0);
  expect(c.hits).toBe(16);
  frames(1,clear);
  expect(frames(23,full)).toBe(0);
  expect(frames(1,full)).toBeGreaterThan(0);
  expect(frames(5,full)).toBeLessThan(1);
  expect(frames(6,full)).toBe(1);
  expect(frames(47,clear)).toBe(1);
  expect(frames(1,full)).toBe(1);
  expect(frames(47,clear)).toBe(1);
  expect(frames(1,clear)).toBeLessThan(1);
  expect(frames(15,clear)).toBe(0);
});

it('rejects ground brush, head-only cover, a side tree, a rear tree and coincident partial screens',()=>{
  const {frames,c}=shot();
  for(const col of [
    ()=>c.column(0,-2,4,1.3,1),()=>c.column(0,0,4,2,1),
    ()=>c.column(.67,-2,4,5,.5),()=>c.column(0,-2,6.51,5,.5),
    ()=>{for(let i=0;i<16;i++)c.column(.08,-2,4,5,.09);},
  ]) {
    expect(frames(60,col)).toBe(0);
    expect(c.hits).toBeLessThan(14);
  }
});

it('requires the same 14 covered samples for the fast lens trigger and eases from 150 ms',()=>{
  const {frames,c}=shot();
  expect(frames(60,()=>c.puff(.2,0,1,.16))).toBe(0);
  const lens=()=>c.puff(0,-.1,1,.4);
  expect(frames(8,lens)).toBe(0);
  expect(frames(1,lens)).toBeGreaterThan(0);
  expect(c.strength.value).toBeLessThan(1);
  expect(frames(12,lens)).toBe(1);
});

it('does not turn an attack into a forest latch',()=>{
  const {c}=shot();
  c.update(eye,player,1/60,true);
  expect(c.strength.value).toBe(1);
  c.update(eye,player,1/60);
  expect(c.strength.value).toBe(0);
});

it('unites silhouettes on separate sides and resets on leaving the chase camera',()=>{
  const {frames,c}=shot();
  expect(frames(40,()=>{c.column(.1,-2,4,5,.1);c.column(-.1,-2,5,5,.1);})).toBe(1);
  expect(c.hits).toBe(16);
  c.update(eye,undefined,.1);
  expect(c.strength.value).toBe(0);
  c.update(eye,player,2);
  expect(c.strength.value).toBe(0);
});
