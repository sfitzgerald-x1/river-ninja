import { Vector3 } from 'three';
import { expect,it } from 'vitest';
import type { CharacterView } from '../../core/contract';
import { BodyCover } from './bodyCover';

const eye=new Vector3(0,1.5,0);
const player={height:1.7,pos:{x:0,y:0,z:6}} as CharacterView;
function shot() {
  const c=new BodyCover();
  c.update(eye,player,1/60); // ordinary motion starts from a clear shot
  const frames=(n:number,columns:(c:BodyCover)=>void)=>{
    c.snow=columns;
    for(let i=0;i<n;i++) c.update(eye,player,1/60);
    return c.strength.value;
  };
  return {c,frames};
}
const full=(c:BodyCover)=>c.column(0,-2,4,6,.4);
const clear=()=>{};

it('settles the first frame on start, return, respawn and a new eye without flicker or a stale hole',()=>{
  const c=new BodyCover();
  c.snow=full;
  c.update(eye,player,0);
  expect(c.strength.value).toBe(1);
  for(let i=0;i<36;i++) {
    c.update(eye,player,1/60);
    expect(c.strength.value).toBe(1);
  }
  c.update(eye,undefined,0); // the cinematic owns this frame
  expect(c.strength.value).toBe(0);
  c.snow=cover=>cover.puff(0,-.1,1,.4);
  c.update(eye,player,0);
  expect(c.strength.value).toBe(1);
  c.snow=clear;
  c.update(new Vector3(4,1.5,0),player,1/60);
  expect(c.strength.value).toBe(0);
  c.snow=full;
  c.update(eye,player,1/60);
  expect(c.strength.value).toBe(1);
  c.reset(); // same-position rescue beside a partial screen
  c.snow=cover=>cover.column(.1,-2,4,5,.1);
  c.update(eye,player,1/60);
  expect(c.hits).toBe(8);
  expect(c.strength.value).toBe(0);
});

it('requires unbroken coverage, then eases in, holds through gaps and eases out',()=>{
  const {frames,c}=shot();
  expect(frames(23,full)).toBe(0);
  expect(c.hits).toBe(16);
  frames(1,clear);
  expect(frames(23,full)).toBe(0);
  expect(frames(1,full)).toBeGreaterThan(0);
  expect(frames(5,full)).toBeLessThan(1);
  expect(frames(6,full)).toBe(1);
  expect(frames(14,clear)).toBe(1);
  expect(frames(1,full)).toBe(1);
  expect(frames(14,clear)).toBe(1);
  expect(frames(1,clear)).toBeLessThan(1);
  expect(frames(15,clear)).toBe(0);
});

it('holds at ten, releases after a quarter second at nine, and never latches at eight',()=>{
  const {frames,c}=shot();
  const half=()=>c.column(.1,-2,4,5,.1);
  const nine=()=>{half();c.column(-.03,0,4,1,.02);};
  const ten=()=>{half();c.column(-.05,0,4,1,.04);};
  expect(frames(40,full)).toBe(1);
  expect(frames(60,ten)).toBe(1);
  expect(c.hits).toBe(10);
  expect(frames(14,nine)).toBe(1);
  expect(c.hits).toBe(9);
  expect(frames(1,nine)).toBeLessThan(1);
  expect(frames(15,nine)).toBe(0);
  expect(frames(40,full)).toBe(1);
  expect(frames(600,half)).toBe(0);
  expect(c.hits).toBe(8);
});

it('freezes on pause and drops accumulated cover on death, Phase, warp or an eye cut',()=>{
  const {frames,c}=shot();
  expect(frames(23,full)).toBe(0);
  c.snow=clear;
  c.update(eye,player,0,true);
  expect(c.strength.value).toBe(0);
  expect(frames(1,full)).toBeGreaterThan(0);
  for(const [lens,view] of [[eye,{...player,hp:0}],[eye,{...player,phased:true}],
    [eye,{...player,pos:{x:4,y:0,z:6}}],[new Vector3(4,1.5,0),player]] as const) {
    expect(frames(40,full)).toBe(1);
    c.update(lens,view,1/60);
    expect(c.strength.value).toBe(0);
  }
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
  expect(c.strength.value).toBe(1);
});
