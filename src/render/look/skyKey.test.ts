import { expect, it } from 'vitest';
import { Vector3 } from 'three';
import type { Level } from '../../core/contract';
import { Daylight } from './daylight';
import { Look, settings } from './state';

const route={forts:[{id:1,courtyard:{min:{x:-14},max:{z:-126}}},{id:2,courtyard:{max:{z:246}}}],
  paths:[{leg:2,id:'town-road',points:[{x:-30,z:-15}]}],backdrop:{snow:{line:52,full:67}}} as Level;
function scene(){
  const look=new Look(settings(new URLSearchParams('look=aaa')));
  look.daylight=new Daylight(route);
  look.sun.set(-.2,.38,.9).normalize();
  return look;
}

it('shares the sky key across both directions of travel without moving the actor key',()=>{
  const look=scene(), key=look.skyKey, original=look.sun.clone();
  const eye=new Vector3(-30,20,100);
  look.aimSky(eye);
  expect(key.y).toBeGreaterThan(.95);
  const noon=key.clone();
  for(let z=246;z<=300;z+=.25){
    const previous=key.clone();
    look.aimSky(eye.setZ(z));
    expect(key.angleTo(previous)).toBeLessThan(.032);
    expect(key.y).toBeLessThanOrEqual(previous.y+1e-6);
    expect(key.length()).toBeCloseTo(1);
  }
  expect(key.y).toBeCloseTo(.22,2);
  look.aimSky(eye.setZ(100));
  expect(look.skyKey).toBe(key);
  expect(key).toEqual(noon);
  expect(look.sun).toEqual(original);
});

it('restores the authored key in spring and winter, and when the desktop look is disabled',()=>{
  const look=scene();
  for(const eye of [new Vector3(-30,20,-355),new Vector3(30,74,760)]){
    look.aimSky(new Vector3(0,30,325));
    look.aimSky(eye);
    expect(look.skyKey).toEqual(look.sun);
  }
  look.enabled.value=false;
  look.aimSky(new Vector3(-22,23,118));
  expect(look.skyKey).toEqual(look.sun);
  expect(settings(new URLSearchParams('look=aaa&tier=high'),true).shafts).toBe(false);
});
