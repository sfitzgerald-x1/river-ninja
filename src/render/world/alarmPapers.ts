import * as T from 'three';
import type { Decor, GameEvents, Level } from '../../core/contract';
import type { EventBus } from '../../core/events';
import { boxCenter } from '../../core/math';

/** A sharp tug, then seven damped swings. A spawn pair shares an alarm;
 * only the red gate nearest its centre should answer, not the whole stair. */
export function alarmPapers(level: Pick<Level,'decor'|'spawns'>, events: EventBus<GameEvents>) {
  const ranges=new Map<Decor,number[]>();
  const alarms: {groupId:number; x:number; z:number; gate:Decor}[]=[];
  for(const {alarm,groupId} of level.spawns.enemies) for(const box of alarm?.gates??[]) {
    const {x,z}=boxCenter(box);
    if(alarms.some(a=>a.groupId===groupId && a.x===x && a.z===z)) continue;
    let gate:Decor|undefined, best=Infinity;
    for(const d of level.decor) if(d.kind==='torii' && d.tag!=='ronin') {
      const dist=(d.pos.x-x)**2+(d.pos.z-z)**2;
      if(dist<best) { best=dist; gate=d; }
    }
    if(gate) { ranges.set(gate,[]); alarms.push({groupId,x,z,gate}); }
  }
  if(!alarms.length) return;
  const strips=new Map<Decor, (age:number)=>void>();
  const active=new Map<Decor,number>();
  const off=events.on('gateAlarm',({gate,groupId})=>{
    const a=alarms.find(q=>q.groupId===groupId && q.x===gate.x && q.z===gate.z);
    if(a && strips.has(a.gate)) active.set(a.gate,0);
  });
  return {
    ranges,
    bind(g:T.BufferGeometry) {
      for(const [gate,offsets] of ranges) if(offsets.length) {
        strips.set(gate,folds((g.getAttribute('position') as T.BufferAttribute).setUsage(T.DynamicDrawUsage),offsets,gate.yaw));
        offsets.length=0;
      }
    },
    update(dt:number) {
      if(!active.size || dt<=0) return;
      for(const [gate,t] of active) {
        const age=t+dt;
        strips.get(gate)!(age);
        if(age>=1) active.delete(gate);
        else active.set(gate,age);
      }
    },
    dispose() {
      off();
      for(const gate of active.keys()) strips.get(gate)!(1);
      active.clear();
    },
  };
}

// Keep only the paper from this cell. Hinge each folded pair about its
// highest edge, so variations in the rope's sag, scale and yaw are baked in.
function folds(pos:T.BufferAttribute,offsets:number[],yaw:number) {
  const base=offsets[0], rest=pos.array.slice(base,offsets[offsets.length-1]);
  const pivots=offsets.slice(0,-1).map((offset,j)=>{
    const start=offset-base, end=offsets[j+1]-base;
    let high=-Infinity, count=0;
    const pin=new T.Vector3();
    for(let i=start;i<end;i+=3) {
      const y=rest[i+1];
      if(y>high) { high=y; count=0; pin.set(0,0,0); }
      if(y===high) { pin.x+=rest[i]; pin.y+=y; pin.z+=rest[i+2]; count++; }
    }
    return {start,end,pin:pin.divideScalar(count)};
  });
  const turn=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),yaw);
  const across=new T.Vector3(1,0,0).applyQuaternion(turn), forward=new T.Vector3(0,0,1).applyQuaternion(turn);
  const swing=new T.Quaternion(), bend=new T.Quaternion(), v=new T.Vector3();
  return (age:number)=>{
    if(age>=1) pos.array.set(rest,base);
    else for(let j=0;j<pivots.length;j++) {
      const {start,end,pin}=pivots[j];
      const phase=age*(26+j*.81)-Math.abs(j-3)*.38, kick=(1-age)**1.45;
      swing.setFromAxisAngle(forward,1.45*kick*Math.sin(phase+1.65));
      bend.setFromAxisAngle(across,.93*kick*Math.sin(phase*.77+j)).multiply(swing);
      for(let i=start;i<end;i+=3) {
        v.fromArray(rest,i).sub(pin).applyQuaternion(bend).add(pin);
        pos.setXYZ((base+i)/3,v.x,v.y,v.z);
      }
    }
    // three only empties this list when it uploads, so while the gate is culled every frame would add the same range again.
    // Never clear it here: another gate in this buffer may have its own range waiting.
    if(!pos.updateRanges.some(r=>r.start===base && r.count===rest.length)) pos.addUpdateRange(base,rest.length);
    pos.needsUpdate=true;
  };
}
