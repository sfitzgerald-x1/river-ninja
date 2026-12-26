import { expect, it } from 'vitest';
import { BufferGeometry, Float32BufferAttribute } from 'three';
import type { GameEvents } from '../../core/contract';
import { GardenShake } from './gardenShake';

const at={x:0,y:0,z:0};
const sign:GameEvents['hidingSign']={hideId:'west',at,exit:{x:0,y:0,z:3},sign:'bamboo',seconds:2,count:4};
function fixture() {
  const shake=new GardenShake();
  const pos=new Float32BufferAttribute([0,0,0, 0,3,0, 0,6,0, 5,6,0],3);
  shake.cane=new BufferGeometry().setAttribute('position',pos);
  shake.add(at,0,3,'cane',6);
  shake.add({...at,x:5},3,4,'cane',6);
  const tick=(t:number)=>{shake.restore(); shake.update(t); return pos.getX(2);};
  return {shake,pos,tick};
}

it('kicks straight canes in strengthening bursts, keeps their foot and distant neighbours still and settles without drift',()=>{
  const {shake,pos,tick}=fixture(),rest=pos.array.slice();
  for(const kind of ['ice','sand'] as const) shake.push({...sign,sign:kind});
  tick(.1);
  expect(pos.version).toBe(0);
  shake.push(sign,0);
  const trace=Array.from({length:120},(_,i)=>{
    const x=tick(i/60);
    expect(pos.getX(0)).toBe(0);
    expect(pos.getX(1)).toBeCloseTo(x*.5,6);
    expect(pos.getX(3)).toBe(5);
    return x;
  });
  expect(trace.slice(10,35).filter(x=>x===0).length).toBeGreaterThan(4);
  expect(Math.max(...trace.slice(95))).toBeGreaterThan(.95);
  expect(Math.min(...trace.slice(95))).toBeLessThan(-.95);
  expect(Math.max(...trace.slice(0,35))).toBeLessThan(.75);
  expect(tick(2.08)).not.toBe(0);
  tick(2.45);
  expect(pos.array).toEqual(rest);
  expect(pos.updateRanges).toHaveLength(1);
  const v=pos.version;tick(5);expect(pos.version).toBe(v);
});

it('extends a cue in phase, allows a second hide, then resets to the latest contact pose',()=>{
  const {shake,pos,tick}=fixture();
  shake.push(sign);
  const x=tick(1.87);
  expect(Math.abs(x)).toBeGreaterThan(.5);
  shake.push(sign,1.87);
  expect(tick(1.87)).toBe(x);
  shake.push({...sign,hideId:'east',at:{...at,x:5},sign:'wood'},2);
  expect(Math.abs(tick(2.8))).toBeGreaterThan(.1);
  expect(pos.getX(3)).not.toBe(5);
  shake.restore();
  pos.setX(2,.75); // a running player parted the shaft this frame
  shake.update(2.85);
  expect(pos.getX(2)).not.toBe(.75);
  shake.reset();
  expect(tick(3)).toBe(.75);
  expect(pos.getX(3)).toBe(5);
});

it('shakes the undergrowth and the leaves, never the wood in the fallback atlas',()=>{
  const {shake,tick}=fixture();
  const leaves=new Float32BufferAttribute([0,5,0, 0,6,0],3), bush=new Float32BufferAttribute([0,0,0, 0,.8,0],3);
  const tree=new BufferGeometry().setAttribute('position',leaves)
    .setAttribute('forkHeight',new Float32BufferAttribute([2,3],1))
    .setAttribute('uv',new Float32BufferAttribute([.04,0,.6,.6],2));
  shake.push({...sign,sign:'wood'});
  tick(.1); // the forest download may finish after the event
  shake.add(at,0,2,tree);
  shake.bush=new BufferGeometry().setAttribute('position',bush);
  shake.add(at,0,2,'bush');
  tick(1.8);
  expect(leaves.getX(0)).toBe(0);
  expect(bush.getX(0)).toBe(0);
  expect(Math.abs(leaves.getX(1))).toBeGreaterThan(.5);
  expect(Math.abs(bush.getX(1))).toBeGreaterThan(.3);
  tick(4);
  expect(leaves.getX(1)).toBe(0);
  expect(bush.getX(1)).toBe(0);
});
