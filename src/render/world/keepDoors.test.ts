import { describe, expect, it } from 'vitest';
import * as T from 'three';
import type { BarredGate, GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { box3, boxCenter } from '../../core/math';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { MAZE_GROUPS, mazeEntryGates, mazeGates } from '../../world/journey/palace/innerMazeBattle';
import { gateLayout } from './sakuraGates';
import { CourtBars } from './palaceGates';

const exits=mazeGates();
const sanmon={...exits[0],id:1,groups:[MAZE_GROUPS.knights],court:box3(-28,65.5,771,34,75,787.8)};
const entries=mazeEntryGates([...exits,sanmon]);
const terrain=new Heightfield(terrainFromFn(0,0,1,2,2,()=>0));
const pos=boxCenter(entries[0].bar[0]);

function fixture(gates:BarredGate[]) {
  const events=new EventBus<GameEvents>();
  const bars=new CourtBars(gates,new T.Texture(),events);
  const {anchor,clock}=bars.mesh.geometry.attributes;
  function motion(id:number) {
    const p=boxCenter(gates.find(g=>g.id===id)!.bar[0]);
    const rows=[];
    for(let i=0;i<anchor.count;i++)if(anchor.getX(i)===p.x && anchor.getZ(i)===p.z)rows.push(i);
    expect(rows.length).toBeGreaterThan(0);
    const start=clock.getX(rows[0]), duration=clock.getY(rows[0]);
    expect(rows.every(i=>clock.getX(i)===start && clock.getY(i)===duration)).toBe(true);
    return {count:rows.length,start,duration};
  }
  return {bars,events,motion};
}

describe('keep pocket doors',()=>{
  it('routes all nine room records to the palace even before a village pair',()=>{
    const court=box3(0,0,0,20,4,20);
    const village={...exits[0],id:90,groups:[123],court,shutsBehind:court};
    const exit={...exits[1],id:91,groups:[123],court};
    for(const withVillage of [true,false]) {
      const room=[...entries,...exits];
      const layout=gateLayout({solids:[],barredGates:withVillage?[...room,village,exit]:room},terrain);
      expect(layout.court).toEqual(room);
      expect(layout.unclaimed).toEqual([]);
      expect(layout.village?.entry.id).toBe(withVillage?90:undefined);
      expect(layout.village?.exit.id).toBe(withVillage?91:undefined);
    }
  });

  it.each([[31,36],[34,39]])('shares one pair across exit %i and alarm %i, even on a restore', (exit,entry)=>{
    const {events,motion,bars}=fixture([...entries,...exits]);
    expect(motion(exit).count).toBe(motion(35).count);
    expect(motion(entry).duration).toBe(0);
    events.emit('barredGateShut',{gateId:entry,state:'open',pos,restored:true});
    expect(motion(entry).duration).toBe(0);
    events.emit('barredGate',{gateId:exit,pos,liftIn:1.2,restored:true});
    expect(motion(entry).duration).toBe(-1);
    bars.update(5,.016);
    events.emit('barredGateShut',{gateId:entry,state:'shutting',pos,shutIn:.9});
    expect(motion(exit).start).toBe(5);
    expect(motion(exit).duration).toBeCloseTo(-1.9);
    events.emit('barredGateShut',{gateId:entry,state:'shut',pos});
    events.emit('barredGate',{gateId:exit,pos,liftIn:1.2,restored:true});
    expect(motion(exit).duration).toBe(0);
    events.emit('barredGate',{gateId:entry,pos,liftIn:1.2});
    expect(motion(exit).duration).toBeCloseTo(1.2);
    events.emit('worldReset',{shut:[exit],refilled:[]});
    events.emit('barredGateShut',{gateId:entry,state:'open',pos,restored:true});
    expect(motion(entry).duration).toBe(0);
    bars.dispose();
  });

  it('starts unpaired entries open and reverses an aborted close without jumping',()=>{
    const {events,motion,bars}=fixture([...exits,...entries]);
    for(const id of [35,37,38])expect(motion(id).duration).toBe(-1);
    for(const id of [31,32,33,34])expect(motion(id).duration).toBe(0);
    bars.update(4);
    events.emit('barredGateShut',{gateId:35,pos,state:'shutting',shutIn:.9});
    bars.update(4.3);
    events.emit('barredGateShut',{gateId:35,pos,state:'open'});
    const {start,duration}=motion(35);
    expect((4.3-start)/duration).toBeCloseTo(2/3);
    bars.dispose();
    events.emit('barredGateShut',{gateId:35,pos,state:'shut'});
    expect(motion(35).duration).toBe(duration);
  });
});
