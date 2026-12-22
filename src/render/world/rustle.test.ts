import * as T from 'three';
import {expect,it} from 'vitest';
import type {GameEvents} from '../../core/contract';
import {EventBus} from '../../core/events';
import {box3} from '../../core/math';
import {CaneSpring} from './bamboo';
import {ambushRustle} from './rustle';
import {Stem} from './stems';

function cane(x:number,y=0) {
  const stem=new Stem({id:3,tag:'trunk',material:'bamboo',shape:'cylinder',box:box3(x-.1,y-.6,-.1,x+.1,y+5.78,.1)});
  const crown=new T.Matrix4().setPosition(x,y,0);
  return {stem,crown,spring:new CaneSpring(stem,crown)};
}

it.each([30,60,120])('shakes only the ambush cover and sheds leaves for 0.6 seconds at %i Hz',hz=>{
  const bus=new EventBus<GameEvents>(), near=cane(1),far=cane(5),high=cane(1,9);
  const springs=[near.spring,far.spring,high.spring];
  const {mesh,update,off}=ambushRustle(bus,springs);
  const cue={groupId:12,pos:{x:0,y:0,z:0},duration:.6};
  update(10);
  bus.emit('ambush',cue);
  let peak=0,leaves=0,changes=0,last=0;
  for(let frame=1;frame<=.6*hz;frame++) {
    const elapsed=update(10+frame/hz);
    for(const c of springs) c.update([],1/hz,elapsed);
    const shaft=near.stem.transform.elements;
    const node=new T.Vector3(0,4.1,0).applyMatrix4(near.crown);
    expect(node.x-1).toBeCloseTo(shaft[4]*.465544,6);
    if(shaft[4]*last<0) changes++;
    last=shaft[4]; peak=Math.max(peak,Math.abs(last)); leaves=Math.max(leaves,mesh.count);
    expect(far.stem.transform.elements[4]).toBe(0);
    expect(high.stem.transform.elements[4]).toBe(0);
  }
  expect(peak).toBeGreaterThan(.75); expect(changes).toBeGreaterThanOrEqual(5);
  expect(leaves).toBe(48); expect(mesh.visible).toBe(false);
  expect(near.crown.equals(new T.Matrix4().setPosition(1,0,0))).toBe(true);
  off(); bus.emit('ambush',cue); update(.25);
  expect(mesh.count).toBe(0); expect(near.spring.update([],1/hz)).toBe(false);
  mesh.geometry.dispose(); mesh.material.dispose(); mesh.dispose();
});

it('holds both cues through hit-stop, then at quarter speed without slowing contact',()=>{
  const bus=new EventBus<GameEvents>(), a=cane(.2), b=cane(.2), dt=1/60;
  const rustle=ambushRustle(bus,[a.spring]);
  const actors=[{id:1,hp:1,height:1.6,pos:{x:0,y:0,z:0},vel:{x:0,y:0,z:6.5}}];
  let time=15; rustle.update(time);
  bus.emit('ambush',{groupId:1,pos:actors[0].pos,duration:.6});
  const frame=()=>{
    a.spring.update(actors,dt,rustle.update(time));
    b.spring.update(actors,dt);
    return a.stem.transform.elements[4]-b.stem.transform.elements[4];
  };
  time+=.15;
  const signal=frame(), leaves=rustle.mesh.instanceMatrix.array.slice();
  expect(Math.abs(signal)).toBeGreaterThan(.1);
  for(let i=0;i<48;i++) expect(frame()).toBeCloseTo(signal,7);
  expect(rustle.mesh.instanceMatrix.array).toEqual(leaves);
  expect(Math.abs(b.stem.transform.elements[4])).toBeGreaterThan(.3);
  for(let i=1;i<=108;i++) {
    time=15.15+i*dt/4; frame();
    if(i===75) expect(rustle.mesh.count).toBeGreaterThan(0);
  }
  expect(rustle.mesh.visible).toBe(false);
  expect(a.crown.equals(b.crown)).toBe(true);
  rustle.off(); rustle.mesh.geometry.dispose(); rustle.mesh.material.dispose(); rustle.mesh.dispose();
});

it('returns to the exact contact pose even when a second group interrupts',()=>{
  const a=cane(.2),b=cane(.2),actors=[{id:1,hp:1,height:1.6,pos:{x:0,y:0,z:0},vel:{x:0,y:0,z:3}}];
  for(let i=0;i<60;i++) {
    if(i===2 || i===20) a.spring.rustle(actors[0].pos,.6);
    a.spring.update(actors,1/60); b.spring.update(actors,1/60);
    if(i===25) expect(a.crown.equals(b.crown)).toBe(false);
  }
  expect(a.crown.equals(b.crown)).toBe(true);
  expect(a.stem.transform.equals(b.stem.transform)).toBe(true);
});

it('a snowy court\'s group throws snow and ink flecks, with exactly the leaves\' motion; any other group keeps the leaves',()=>{
  const run=(court:number)=>{
    const bus=new EventBus<GameEvents>(),r=ambushRustle(bus,[],id=>id===court),frames:{leaves:number;flecks:number;at:number[]}[]=[];
    r.update(10); bus.emit('ambush',{groupId:502,pos:{x:0,y:0,z:0},duration:.6});
    for(let i=1;i<=40;i++) {
      r.update(10+i/60);
      const lit=r.flecks.count ? r.flecks : r.mesh;
      frames.push({leaves:r.mesh.count,flecks:r.flecks.count,at:[...lit.instanceMatrix.array.slice(0,lit.count*16)]});
      if(r.flecks.count>10) {
        const c=new T.Color(),tones=new Set<string>();
        for(let k=0;k<r.flecks.count;k++) { r.flecks.getColorAt(k,c); tones.add(c.getHexString()); }
        expect(tones.size).toBe(2);
      }
    }
    expect(r.mesh.visible || r.flecks.visible).toBe(false); r.off();
    return frames;
  };
  const leaves=run(507),flecks=run(502); // (the group that rises is 502)
  expect(Math.max(...leaves.map(f=>f.leaves))).toBe(48); expect(leaves.every(f=>!f.flecks)).toBe(true);
  expect(flecks.every(f=>!f.leaves)).toBe(true); expect(flecks.map(f=>f.at)).toEqual(leaves.map(f=>f.at));
});
