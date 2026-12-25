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

it('draws the two stable leaves as one barred entrance with one seal per face',()=>{
  const west=box3(24,74.87,750,26,81.5,750.7), east=box3(26,74.87,750,28,81.5,750.7);
  const gate={...door,id:20,court:box3(-14,74,694,52,78,748.5),bar:[east,west]};
  const bus=new EventBus<GameEvents>(), bars=new CourtBars([gate],new Texture(),bus);
  const {anchor,frame,part,clock}=bars.mesh.geometry.attributes;
  const modes=new Set<number>();
  let seals=0;
  for(let i=0;i<anchor.count;i++) {
    expect(anchor.getX(i)).toBe(26);
    expect(frame.getX(i)).toBe(4);
    expect(frame.getW(i)).toBe(-2);
    modes.add(part.getW(i));
    if(part.getW(i)===7) seals++;
  }
  expect([...modes]).toEqual([2,3,7]);
  expect(seals).toBe(2);
  expect(gate.bar).toEqual([east,west]);
  bus.emit('barredGate',{gateId:20,pos,liftIn:1.2,restored:true});
  expect(clock.array.every((n,i)=>n===(i%2?-1:0))).toBe(true);
  bars.dispose();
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

it('drops the temple grille on frame time without unlocking the other gates or restarting on a repeated cue',()=>{
  const temple:BarredGate={...grille,look:'portcullis',keepers:true,only:[3080,3081,3084]};
  const bus=new EventBus<GameEvents>(),bars=new CourtBars([temple,door],new Texture(),bus,()=>14);
  const {clock,anchor,part}=bars.mesh.geometry.attributes;
  const all=(x:number,y:number)=>{
    let chains=0,locks=0;
    for(let i=0;i<clock.count;i++) {
      const court=anchor.getY(i)===temple.bar[0].min.y;
      if(court&&anchor.getW(i)===4) chains++;
      if(court&&part.getW(i)===7) locks++;
      expect(clock.getX(i)).toBeCloseTo(court?x:0);
      expect(clock.getY(i)).toBeCloseTo(court?y:0);
    }
    expect([chains,locks]).toEqual([3,2]);
  };
  const close=()=>bus.emit('barredGateShut',{gateId:14,pos,state:'shutting',shutIn:.6});
  all(0,0);
  bus.emit('barredGateShut',{gateId:14,pos,state:'open',restored:true});
  bars.update(14,5); all(0,-1);
  close(); bars.update(14,.3); close(); all(5,-1.6);
  bars.update(14,0);
  expect(bars.mesh.material.uniforms.frameTime.value).toBeCloseTo(5.3);
  bars.update(14,.3);
  expect(bars.mesh.material.uniforms.frameTime.value).toBeCloseTo(5.6);
  expect(bars.mesh.material.uniforms.now.value).toBe(14);
  // The scene may end without sending a 'shut' event. A later victory
  // must still be able to lift the gate on the normal simulation clock.
  bus.emit('barredGate',{gateId:14,pos,liftIn:1}); all(14,1);
  bus.emit('barredGateShut',{gateId:14,pos,state:'shut'}); all(0,0);
  close(); bus.emit('worldReset',{shut:[14],refilled:[]}); all(0,0);
  bars.dispose(); close(); all(0,0);
});

it('keeps the Shogun visible for 1.8 s after the grille lands, but never delays a restore or skip',()=>{
  const bus=new EventBus<GameEvents>();
  const gateId=4, gate:BarredGate={...grille,id:gateId,look:'portcullis',keepers:true,only:[3080,3081,3084]};
  const bars=new CourtBars([gate],new Texture(),bus);
  const {clock,part,anchor}=bars.mesh.geometry.attributes;
  const close=()=>bus.emit('barredGateShut',{gateId,pos,state:'shutting',shutIn:.6});
  bus.emit('barredGateShut',{gateId,pos,state:'open',restored:true});
  bars.update(0,5); close(); bars.update(0,.6); close();
  const hardware=new Set<number>();
  for(let i=0;i<clock.count;i++) {
    const delayed=anchor.getW(i)===4 || part.getW(i)===7;
    if(delayed) hardware.add(anchor.getW(i));
    expect(clock.getX(i)).toBe(5);
    expect(clock.getY(i)).toBeCloseTo(delayed?-3.4:-1.6);
  }
  expect(hardware).toContain(4);
  expect(hardware).toContain(3);
  bus.emit('barredGateShut',{gateId,pos,state:'shut',restored:true});
  expect(clock.array.every(n=>n===0)).toBe(true);
  close();
  for(let i=0;i<clock.count;i++) expect(clock.getY(i)).toBeCloseTo(-1.6);
  bus.emit('barredGateShut',{gateId,pos,state:'shut'});
  expect(clock.array.every(n=>n===0)).toBe(true);
  bars.dispose();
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
  const {part}=bars.mesh.geometry.attributes;
  expect(Array.from({length:part.count},(_,i)=>part.getW(i)).filter(m=>m===7)).toHaveLength(4);
  bars.update(4);
  const {clock}=bars.mesh.geometry.attributes;
  bus.emit('barredGate',{gateId:19,pos,liftIn:1});
  expect(clock.array.every((n,i)=>n===(i%2?1:4))).toBe(true);
  bus.emit('barredGate',{gateId:19,pos,liftIn:1,restored:true});
  expect(clock.array.every((n,i)=>n===(i%2?-1:0))).toBe(true);
  bars.dispose();
});

it('opens and shuts the temple grille by the game\'s word however many keepers it has: the level names three, spring\'s battle its own four',()=>{
  for(const only of [[3080,3081,3084],[3081,3110,3084,3080]]) {
    const bus=new EventBus<GameEvents>(),bars=new CourtBars([{...grille,look:'portcullis',keepers:true,only}],new Texture(),bus,()=>14);
    const {clock}=bars.mesh.geometry.attributes, tell=(state:'open'|'shut')=>bus.emit('barredGateShut',{gateId:14,pos,state,restored:true});
    expect(clock.count).toBeGreaterThan(0);
    tell('open'); expect(clock.getY(0),`${only.length} keepers: open`).toBe(-1);
    tell('shut'); expect(clock.getY(0),`${only.length} keepers: shut`).toBe(0);
    bars.dispose();
  }
});
