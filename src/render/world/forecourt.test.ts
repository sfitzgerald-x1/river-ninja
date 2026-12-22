import { expect, it } from 'vitest';
import type { GameEvents, Level, Solid } from '../../core/contract';
import { EventBus } from '../../core/events';
import { box3 } from '../../core/math';
import { forecourt, paving } from './forecourt';
import { Box3, Texture } from 'three';

it('lays the flags on the drawn rectangle without adding a step',()=>{
  const field=new Texture();
  const plane=paving(box3(35,71.98,-31,59,72.02,-17),field);
  const bounds=new Box3().setFromObject(plane);
  expect(bounds.min.toArray()).toEqual([35,72.02,-31]);
  expect(bounds.max.toArray()).toEqual([59,72.02,-17]);
  expect(plane.material.uniforms.field.value).toBe(field);
});

const basin:Solid={id:5,material:'stone',tag:'forecourt-basin',box:box3(3.2,9.4,-5.5,4.8,10.9,-4.5)};
const lamp:Solid={id:9,material:'stone',tag:'lantern-post',box:box3(1.85,9.4,-2.15,2.15,12,-1.85)};
const wall:Solid={...lamp,id:10,tag:'wall-post'};
const pos={x:7,y:10,z:-2};

it('replaces only the tagged solids; water, glow and lamp follow translated hardware',()=>{
  expect(forecourt({solids:[lamp,wall]} as Level)).toBeUndefined();
  const level={solids:[basin,lamp,wall]} as Level, before=structuredClone(level);
  const {handled,art,glow}=forecourt(level)!;
  expect([...handled]).toEqual([basin,lamp]);
  expect(level).toEqual(before);
  const g=art.geometry();
  g.computeBoundingBox();
  expect(g.boundingBox!.min.y).toBeCloseTo(10);
  expect(g.boundingBox!.max.x).toBeCloseTo(4.8);
  const src=glow.geometry.attributes.source;
  expect(src.count).toBe(3);
  expect(src.getX(0)).toBe(4);
  expect(src.getY(0)).toBeCloseTo(10.86);
  expect(src.getZ(0)).toBe(-5);
  expect(src.getY(2)).toBeCloseTo(11.4);
  expect(glow.geometry.boundingSphere!.radius).toBeLessThan(6);
});

it('only an actual gateHeal turns the water to ink; it can recover and repeat',()=>{
  const events=new EventBus<GameEvents>();
  const {glow,update,off}=forecourt({solids:[basin]} as Level,events)!;
  const water=glow.material.uniforms.water;
  events.emit('barredGate',{gateId:9,pos,liftIn:1.2,restored:true});
  update(5); expect(water.value).toBe(1);
  const heal=()=>events.emit('gateHeal',{gateId:9,pos,amount:2});
  heal(); update(5.3); expect(water.value).toBe(0);
  update(8); expect(water.value).toBe(1);
  heal(); update(8.3); expect(water.value).toBe(0);
  off!(); update(11); heal(); update(11.3); expect(water.value).toBe(1);
});
