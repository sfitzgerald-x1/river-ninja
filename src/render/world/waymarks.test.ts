import * as T from 'three';
import { expect, it } from 'vitest';
import { EventBus } from '../../core/events';
import type { Decor, GameEvents, Pickup } from '../../core/contract';
import { ascent } from '../../poc/world-art/ascent';
import { inkCaches, Waymarks } from './waymarks';

function bounds(tag:string,yaw:number,scale=1) {
  const d:Decor={kind:'routeMarker',id:8,tag,scale,seed:63,pos:{x:11,y:13,z:-18},yaw};
  const f=new Waymarks(); f.marker(d);
  const g=f.geometry();
  // Undo author placement so the same assertions cover every heading.
  g.translate(-d.pos.x,-d.pos.y,-d.pos.z).rotateY(-yaw);
  g.computeBoundingBox();
  const result=g.boundingBox!;
  expect(g.index!.count).toBeGreaterThan(0);
  expect(g.index!.count).toBeLessThan(5000);
  g.dispose();
  return result;
}

it.each([0,Math.PI/2,-1.12,Math.PI])('attaches cloth, span and wrap to local axes at yaw %f', yaw=>{
  const cloth=bounds('banner',yaw);
  expect(cloth.min.z).toBeGreaterThan(0);
  expect(cloth.max.z).toBeLessThan(.13);
  expect(cloth.min.y).toBeGreaterThanOrEqual(0);
  expect(cloth.max.y).toBeCloseTo(2.36,2);
  const flags=bounds('flags',yaw,6);
  expect(flags.min.z).toBeCloseTo(-3,2);
  expect(flags.max.z).toBeCloseTo(3,2);
  expect(flags.min.y).toBeLessThan(-.55);
  expect(flags.min.y).toBeGreaterThan(-.9);
  expect(flags.max.y).toBeLessThan(.02);
  const lip=bounds('chalk',yaw);
  expect(lip.min.z).toBeLessThan(-.08);
  expect(lip.min.y).toBeLessThan(-.08);
  expect(lip.max.y).toBeCloseTo(.003,4);
  expect(lip.max.z).toBeCloseTo(.003,4);
});

it('ends chalk at the cap and hugs the cap, trim and bare wall independently',()=>{
  const level=ascent(), f=new Waymarks();
  const ledge=level.solids.at(-1)!;
  const chalk=level.decor.filter(d=>d.kind==='routeMarker' && d.tag==='chalk');
  expect(chalk).toHaveLength(2);
  for (const d of chalk) {
    const local=(g:T.BufferGeometry)=>g.translate(-d.pos.x,-d.pos.y,-d.pos.z).rotateY(-d.yaw);
    f.solid(ledge);
    const stone=new T.Mesh(local(f.geometry()),new T.MeshBasicMaterial({side:T.DoubleSide}));
    const face=(y:number)=>new T.Raycaster(new T.Vector3(0,y,.25),new T.Vector3(0,0,-1))
      .intersectObject(stone)[0].point.z;
    const cap=face(-.01),trim=face(-.07),wall=face(-.14);
    expect(cap).toBeGreaterThan(wall);
    expect(trim).toBeGreaterThan(cap);
    f.marker(d,level.solids);
    const g=local(f.geometry()), p=g.attributes.position, ix=g.index!;
    let edge=-Infinity;
    const counts=[0,0,0];
    for(let i=0;i<ix.count;i+=3) {
      const ids=[ix.getX(i),ix.getX(i+1),ix.getX(i+2)];
      const ys=ids.map(j=>p.getY(j)), zs=ids.map(j=>p.getZ(j));
      if(Math.min(...ys)>.001) {
        edge=Math.max(edge,...zs);
        continue;
      }
      if(Math.max(...ys)===Math.min(...ys)) continue; // clipped to zero height
      const mid=(Math.min(...ys)+Math.max(...ys))/2;
      const band=mid>-.02 ? 0 : mid>-.12 ? 1 : 2;
      const faceZ=[cap,trim,wall][band];
      expect(Math.min(...ys)).toBeGreaterThanOrEqual([-.02001,-.12001,-Infinity][band]);
      expect(Math.max(...ys)).toBeLessThanOrEqual([.00001,-.01999,-.11999][band]);
      expect(zs.every(z=>z>faceZ && z-faceZ<.004)).toBe(true);
      counts[band]++;
    }
    expect(edge).toBeCloseTo(cap,4);
    expect(counts.every(n=>n>0)).toBe(true);
    g.dispose(); stone.geometry.dispose(); stone.material.dispose();
  }
});

it('spends only the matching ink flask, leaves its altar and unsubscribes on teardown',()=>{
  const root=new T.Group(), events=new EventBus<GameEvents>(), mat=new T.MeshBasicMaterial();
  const level=ascent(), first=level.pickups![0];
  const other:Pickup={...first,id:88,pos:{x:7,y:12,z:4}};
  const stops=level.routes![0];
  expect(stops.moves.at(-1)?.at).toEqual(first.pos);
  const off=inkCaches(root,{pickups:[first,other],routes:[stops]},mat,events);
  const [base,flask,otherBase,otherFlask]=root.children as T.Mesh[];
  expect(base.position).toEqual(new T.Vector3().copy(first.pos));
  expect(base.geometry).toBe(otherBase.geometry);
  expect(flask.geometry).toBe(otherFlask.geometry);
  expect(flask.visible).toBe(true);
  events.emit('pickup',{...first,id:177});
  expect(flask.visible).toBe(true);
  events.emit('pickup',first); events.emit('pickup',first);
  expect(root.children.map(m=>m.visible)).toEqual([true,false,true,true]);
  events.emit('pickup',other);
  events.emit('worldReset',{shut:[first.id],refilled:[]});
  expect(root.children.map(m=>m.visible)).toEqual([true,false,true,false]);
  events.emit('worldReset',{shut:[],refilled:[other.id]});
  expect(root.children.map(m=>m.visible)).toEqual([true,false,true,true]);
  off!(); events.emit('pickup',other);
  events.emit('worldReset',{shut:[],refilled:[first.id]});
  expect(root.children.map(m=>m.visible)).toEqual([true,false,true,true]);
  base.geometry.dispose(); flask.geometry.dispose();mat.dispose();
});
