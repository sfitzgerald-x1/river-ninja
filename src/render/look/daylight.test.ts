import { expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { Daylight } from './daylight';

const route={
  forts:[{id:1,courtyard:{min:{x:-14},max:{z:-126}}},{id:2,courtyard:{max:{z:246}}}],
  paths:[{leg:1,id:'sakura-hidden',points:[{x:51,z:-70}]},
    {leg:2,id:'town-road',points:[{x:-30,z:-15}]},{leg:2,id:'falls-trail',points:[{x:-65,z:-23}]}],
  backdrop:{snow:{line:52,full:67}},
} as Level;

it('holds the returned arm of the maze in sunrise while the western road climbs into noon',()=>{
  const day=new Daylight(route);
  for(const [x,z] of [[62,-425],[54,-282],[42,-265],[62,-210],[51,-70],[15,-145],[-43,-141]])
    expect(day.springAt(x,z)).toBe(1);
  expect(day.springAt(-30,-70)).toBeCloseTo(.435,2);
  expect(day.springAt(-65,-23)).toBe(0);
  expect(day.springAt(-30,-15)).toBe(0);
  expect(new Daylight({...route,paths:[]}).springAt(62,-425)).toBe(0);
});

it('reverses continuously through the court and the existing snow band without reallocating the uniform',()=>{
  const day=new Daylight(route), vector=day.weights.value;
  for(const [z,y,w] of [[-400,10,[1,0,0,0]],[120,20,[0,1,0,0]],[266,30,[0,.5,.5,0]],
    [340,33,[0,0,1,0]],[510,61.5,[0,0,.5,.5]],[805,81,[0,0,0,1]],[-400,10,[1,0,0,0]]] as const) {
    expect(day.track({x:0,y,z})).toBe(vector);
    expect(vector.toArray()).toEqual(w);
  }
  for(let i=0;i<=400;i++){
    const w=day.track({x:12,y:6,z:-148+i*.5});
    expect(w.x+w.y+w.z+w.w).toBeCloseTo(1,12);
  }
});
