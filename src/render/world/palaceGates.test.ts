import { expect, it } from 'vitest';
import { Texture } from 'three';
import type { BarredGate, GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { box3 } from '../../core/math';
import { barFrame, CourtBars } from './palaceGates';

const court=box3(-24,67.5,790,33,71,822);
const grille:BarredGate={id:14,groups:[11],court,bar:[box3(-36,68,822,-32,73,822.4)]};
const door:BarredGate={...grille,id:19,look:'doors',bar:[box3(-35,73.5,822,-33,76.5,822.4)]};
const bridge:BarredGate={...grille,id:24,look:'drawbridge',court:box3(-28,67.5,837,20,71,860),bar:[box3(-28.4,68,849,-28,73,853)]};
const fire:BarredGate={...grille,id:30,look:'barricade',bar:[box3(-40,68,869,-35,73,869.5)]};
const pos={x:-34,y:70.5,z:822.2};
const entry:BarredGate={...door,shutsBehind:court,shutTime:2};

it('loads entrances open without a lift, including previews, and closes every piece on contact',()=>{
  const bus=new EventBus<GameEvents>(), gates=[entry,grille];
  const bars=new CourtBars(gates,new Texture(),bus), preview=new CourtBars(gates,new Texture());
  const {clock}=bars.mesh.geometry.attributes;
  expect(clock.array).toEqual(preview.mesh.geometry.attributes.clock.array);
  const n=new CourtBars([entry],new Texture()).mesh.geometry.instanceCount;
  const check=(state:number[])=>{
    for(let i=0;i<clock.count;i++) expect([clock.getX(i),clock.getY(i),clock.getZ(i),clock.getW(i)])
      .toEqual(i<n?state:[0,0,0,0]);
  };
  check([0,0,1,1]);
  bars.update(5);
  bus.emit('barredGateShut',{pos,gateId:grille.id,state:'shutting'});
  bus.emit('barredGateShut',{pos,gateId:entry.id,state:'shutting',shutIn:1.5});
  check([5,1.5,-1,1]);
  bus.emit('barredGateShut',{pos,gateId:entry.id,state:'shut'});
  check([0,0,0,0]);
  bus.emit('barredGateShut',{pos,gateId:entry.id,state:'open'});
  check([5,2,1,0]);
  bars.dispose(); preview.dispose();
});

it('reverses at the eased position in both directions using event time, not the previous frame',()=>{
  const bus=new EventBus<GameEvents>(); let time=10;
  const bars=new CourtBars([entry],new Texture(),bus,()=>time);
  const {clock}=bars.mesh.geometry.attributes;
  const send=(state:'shutting'|'open')=>bus.emit('barredGateShut',{pos,gateId:entry.id,state});
  send('shutting');
  time+=.5; send('open');
  // One quarter through a smoothstep: 5/32 of the journey to reverse.
  expect(clock.getW(0)).toBeCloseTo(27/32);
  expect(clock.getY(0)).toBeCloseTo(10/32);
  time+=5/32; send('shutting');
  expect(clock.getW(0)).toBeCloseTo(59/64);
  expect(clock.getY(0)).toBe(2);
  expect(clock.getZ(0)).toBe(-1);
  bars.dispose();
});

it('distinguishes a permanent lift from an aborted close and forgets both on a death',()=>{
  const bus=new EventBus<GameEvents>(), bars=new CourtBars([entry,grille],new Texture(),bus);
  const {clock}=bars.mesh.geometry.attributes, initial=clock.array.slice();
  const reset=()=>{
    bus.emit('worldReset',{shut:[grille.id],refilled:[]});
    bus.emit('barredGateShut',{pos,gateId:entry.id,state:'open',restored:true});
    expect(clock.array).toEqual(initial);
  };
  bus.emit('barredGateShut',{pos,gateId:entry.id,state:'shutting'});
  bus.emit('barredGate',{pos,gateId:entry.id,liftIn:1,restored:true});
  expect([clock.getY(0),clock.getZ(0)]).toEqual([-1,0]);
  reset();
  bus.emit('barredGateShut',{pos,gateId:entry.id,state:'shut'});
  for(const g of [entry,grille]) bus.emit('barredGate',{pos,gateId:g.id,liftIn:1});
  expect([clock.getY(0),clock.getZ(0)]).toEqual([1,0]);
  bars.update(3); reset();
  bars.dispose();
  bus.emit('barredGateShut',{pos,gateId:entry.id,state:'shut'});
  expect(clock.array).toEqual(initial);
});

it('fits the sill of G5 on the moat side, not inside the hall',()=>{
  const f=barFrame(bridge.bar[0],bridge.court);
  expect(f).toMatchObject({x:-28.2,y:68,z:851,w:4,h:5,nx:1,nz:0});
  expect(f.x+f.d/2).toBeCloseTo(-28);
  expect(barFrame(grille.bar[0],court)).toMatchObject({w:4,h:5,nx:0,nz:-1});
  expect(barFrame(box3(0,1,0,1,5,3),court).nx).toBe(1);
  expect(barFrame(box3(0,1,0,3,5,1),court).nz).toBe(1);
});

it('draws the four looks and both doorways in one opaque batch; a lift changes only the clocks',()=>{
  const gates=[grille,door,bridge,fire], before=structuredClone(gates);
  const bus=new EventBus<GameEvents>(), bars=new CourtBars(gates,new Texture(),bus,()=>12.5);
  const {geometry:g,material:m}=bars.mesh;
  expect(g.groups).toHaveLength(0);
  expect(g.isInstancedBufferGeometry).toBe(true);
  expect(g.instanceCount*g.index!.count/3).toBeLessThan(6000);
  expect(m.transparent).toBe(false); expect(m.depthWrite).toBe(true);
  const {clock,part}=g.attributes, last=clock.count-1;
  expect(clock.count).toBe(g.instanceCount);
  expect(clock.array.every(n=>n===0)).toBe(true);
  const types=new Set<number>();
  for(let i=0;i<part.count;i++) types.add(part.getW(i));
  expect([...types].sort()).toEqual([1,2,3,4,5,6,7]);
  bars.update(12.4);
  bus.emit('barredGate',{gateId:14,pos,liftIn:.85});
  bars.update(12.9);
  expect(m.uniforms.now.value).toBe(12.9);
  expect(clock.getX(0)).toBe(12.5); expect(clock.getY(0)).toBeCloseTo(.85);
  expect(clock.getY(last)).toBe(0);
  bus.emit('barredGate',{gateId:14,pos,liftIn:2});
  bus.emit('barredGate',{gateId:99,pos,liftIn:2});
  expect(clock.getY(0)).toBeCloseTo(.85);
  bus.emit('barredGate',{gateId:30,pos,liftIn:1,restored:true});
  expect(clock.getY(last)).toBe(-1);
  bus.emit('playerRespawn',{pos});
  expect(clock.getY(last)).toBe(-1);
  expect(bars.mesh.material).toBe(m); expect(bars.mesh.geometry).toBe(g);
  expect(gates).toEqual(before);
  const frozen=clock.array.slice();
  bars.dispose();
  bus.emit('barredGate',{gateId:19,pos,liftIn:1});
  expect(clock.array).toEqual(frozen);
});

it('drops only the named gates and both seals at once, then permits a new live lift',()=>{
  const bus=new EventBus<GameEvents>();
  const bars=new CourtBars([grille,bridge,fire,door],new Texture(),bus);
  const {clock}=bars.mesh.geometry.attributes;
  bars.update(2);
  for(const gate of [grille,bridge,fire,door]) bus.emit('barredGate',{gateId:gate.id,pos,liftIn:1});
  bars.update(5);
  bus.emit('worldReset',{shut:[14,24,30,99],refilled:[19]});
  const last=new CourtBars([door],new Texture());
  const split=clock.count-last.mesh.geometry.instanceCount;
  for(let i=0;i<clock.count;i++) {
    expect(clock.getX(i)).toBe(i<split?0:2);
    expect(clock.getY(i)).toBe(i<split?0:1);
  }
  bus.emit('barredGate',{gateId:14,pos,liftIn:1.5});
  expect([clock.getX(0),clock.getY(0)]).toEqual([5,1.5]);
  bars.dispose();
  bus.emit('worldReset',{shut:[14],refilled:[]});
  expect(clock.getY(0)).toBe(1.5);
});

it('cancels a lift halfway through on every leaf, even before the next frame',()=>{
  const bus=new EventBus<GameEvents>();
  const bars=new CourtBars([{...door,bar:[...door.bar,...grille.bar]}],new Texture(),bus);
  const {clock}=bars.mesh.geometry.attributes;
  bars.update(10);
  bus.emit('barredGate',{gateId:19,pos,liftIn:2});
  bars.update(11);
  bus.emit('worldReset',{shut:[19],refilled:[]});
  expect(clock.array.every(n=>n===0)).toBe(true);
  bars.update(13);
  expect(clock.array.every(n=>n===0)).toBe(true);
  bars.dispose();
});

it('matches a fresh load when an empty court reopens during the reset step',()=>{
  const gates=[grille,door,bridge];
  const bus=new EventBus<GameEvents>(), fresh=new EventBus<GameEvents>();
  const bars=new CourtBars(gates,new Texture(),bus), reload=new CourtBars(gates,new Texture(),fresh);
  for(const gate of gates) bus.emit('barredGate',{gateId:gate.id,pos,liftIn:1});
  bus.emit('worldReset',{shut:[14,19],refilled:[]});
  for(const events of [bus,fresh]) {
    for(const gateId of [19,24]) events.emit('barredGate',{gateId,pos,liftIn:1,restored:true});
    events.emit('playerRespawn',{pos});
  }
  expect(bars.mesh.geometry.attributes.clock.array).toEqual(reload.mesh.geometry.attributes.clock.array);
  bars.dispose(); reload.dispose();
});

it('reserves the split gold crest for the doors guarding a heal',()=>{
  const bars=new CourtBars([door,{...door,id:21,heal:court}],new Texture());
  const {anchor,part}=bars.mesh.geometry.attributes;
  let petals=0;
  for(let i=0;i<anchor.count;i++) if(anchor.getW(i)===1) {
    expect([2,3]).toContain(part.getW(i));
    petals++;
  }
  expect(petals).toBe(28); // fourteen on each face
});

it('opens a zero-duration gate immediately, even before the first frame',()=>{
  const bus=new EventBus<GameEvents>(), bars=new CourtBars([bridge],new Texture(),bus);
  bus.emit('barredGate',{gateId:bridge.id,pos,liftIn:0});
  const {clock}=bars.mesh.geometry.attributes;
  expect(clock.array.every((n,i)=>n===(i%2?-1:0))).toBe(true);
  bars.dispose();
});

it('opens every solid of a gate in sync, with snapshot taking priority over an unfinished lift',()=>{
  const bus=new EventBus<GameEvents>();
  const bars=new CourtBars([{...door,bar:[...door.bar,...grille.bar]}],new Texture(),bus);
  bars.update(4);
  const {clock}=bars.mesh.geometry.attributes;
  bus.emit('barredGate',{gateId:19,pos,liftIn:1});
  expect(clock.array.every((n,i)=>n===(i%2?1:4))).toBe(true);
  bus.emit('barredGate',{gateId:19,pos,liftIn:1,restored:true});
  expect(clock.array.every((n,i)=>n===(i%2?-1:0))).toBe(true);
  bars.dispose();
});
