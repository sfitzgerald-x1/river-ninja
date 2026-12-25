import type { BufferAttribute } from 'three';
import { expect, it } from 'vitest';
import type { Decor, EnemySpawn, GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { box3, boxCenter, v3 } from '../../core/math';
import { alarmPapers } from './alarmPapers';
import { Waymarks } from './waymarks';

const box=box3(0,1,11,6,9,13), gate=boxCenter(box);
const decor:Decor[]=[7,12.1,17].map((z,id)=>({id,kind:'torii',pos:v3(3,2,z),yaw:1.05,scale:1.11,seed:13}));
const enemies:EnemySpawn[]=[8,9].map(id=>({id,kind:'ninja',pos:v3(id,2,20),yaw:0,groupId:33,alarm:{gates:[box]}}));
const spawns={enemies,player:v3(),playerYaw:0};

it('does not subscribe without an alarm or a red gate',()=>{
  const events=new EventBus<GameEvents>();
  expect(alarmPapers({decor,spawns:{...spawns,enemies:[]}},events)).toBeUndefined();
  expect(alarmPapers({decor:decor.map(d=>({...d,tag:'ronin'})),spawns},events)).toBeUndefined();
});

it('only moves the seven strips, once per alarm, restoring every bit after one second or on disposal',()=>{
  const events=new EventBus<GameEvents>(), art=alarmPapers({decor,spawns},events)!;
  const f=new Waymarks(); f.paperRanges=art.ranges;
  for(const d of decor) f.decor(d);
  expect([...art.ranges.keys()]).toEqual([decor[1]]);
  const ends=art.ranges.get(decor[1])!.slice();
  expect(ends).toHaveLength(8);
  const g=f.geometry(), p=g.getAttribute('position'), before=p.array.slice();
  art.bind(g);
  f.decor(decor[0]); art.bind(f.geometry()); // the next cell must not steal the range
  const ring=(groupId=33,z=gate.z)=>events.emit('gateAlarm',{groupId,gate:{...gate,z},from:enemies[0].pos});
  const still=()=>p.array.every((x,i)=>x===before[i]);
  art.update(.2); ring(10); ring(33,7); art.update(.02);
  expect(still()).toBe(true);
  ring(); art.update(0); expect(still()).toBe(true);
  art.update(.02);
  for(let j=0;j<7;j++) {
    const part=p.array.slice(ends[j],ends[j+1]);
    expect(part.some((x,i)=>Math.abs(x-before[ends[j]+i])>.1)).toBe(true);
  }
  expect(p.array.every((x,i)=>Number.isFinite(x) && (i>=ends[0] && i<ends[7] || x===before[i]))).toBe(true);
  const kicked=p.array.slice(); art.update(.1);
  expect(p.array.some((x,i)=>Math.abs(x-kicked[i])>.1)).toBe(true);
  art.update(.88); expect(still()).toBe(true);
  ring(); art.update(.02); expect(still()).toBe(false);
  art.dispose(); ring(); art.update(.1); expect(still()).toBe(true);
});

it('queues its range for the GPU once however long nothing is drawn, and leaves other ranges alone',()=>{
  const events=new EventBus<GameEvents>(), art=alarmPapers({decor,spawns},events)!;
  const f=new Waymarks(); f.paperRanges=art.ranges;
  for(const d of decor) f.decor(d);
  const ends=art.ranges.get(decor[1])!.slice(), own={start:ends[0],count:ends[7]-ends[0]};
  const g=f.geometry(), p=g.getAttribute('position') as BufferAttribute;
  art.bind(g);
  p.addUpdateRange(0,3); // someone else's, still waiting
  events.emit('gateAlarm',{groupId:33,gate,from:enemies[0].pos});
  for(let i=0;i<30;i++) art.update(.02);
  expect(p.updateRanges).toEqual([{start:0,count:3},own]);
  p.clearUpdateRanges(); // drawn
  art.update(.02);
  expect(p.updateRanges).toEqual([own]);
});
