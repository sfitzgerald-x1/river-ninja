import * as T from 'three';
import { expect, it } from 'vitest';
import { box3 } from '../../core/math';
import { SwingGate } from './gate';

const material=new T.MeshBasicMaterial();
const gate=box3(-5,72,245,5,78,246), courtyard=box3(-18,71.5,246,18,80,270);

it.each(['x','z'] as const)('derives inward-facing jambs and closes exactly onto the %s collider',axis=>{
  for(const sign of [-1,1]) {
    const box=axis==='x'?box3(-4,2,-1,1,5,1):box3(-1,-2,5,1,1,10);
    const court=box3(20*sign-1,0,20*sign-1,20*sign+1,8,20*sign+1);
    const door=new SwingGate(box,{courtyard:court},material);
    const normal=axis==='x'?'z':'x';
    const [a,b]=door.leaves;
    expect(a.position[axis]).toBe(box.min[axis]);expect(b.position[axis]).toBe(box.max[axis]);
    const hinge=sign>0?box.max[normal]:box.min[normal];
    expect(a.position[normal]).toBe(hinge);
    expect(new T.Box3().setFromObject(a).getCenter(new T.Vector3())[normal]*sign).toBeGreaterThan(sign*hinge);
    door.closed=true; // no swing notification: snap shut synchronously
    const bounds=new T.Box3().setFromObject(a), right=new T.Box3().setFromObject(b);
    expect(bounds.max[axis]).toBeCloseTo(right.min[axis],5);
    bounds.union(right);
    for(const k of ['x','y','z'] as const) {
      expect(bounds.min[k]).toBeCloseTo(box.min[k],5);
      expect(bounds.max[k]).toBeCloseTo(box.max[k],5);
    }
  }
});

it('uses authored hinge, width, height and the short arc through the yaw seam',()=>{
  const gateLeaves=[{hinge:{x:5,y:72,z:246},width:3,height:4,openYaw:Math.PI*2,shutYaw:-1.571}];
  const door=new SwingGate(gate,{courtyard,gateLeaves},material);
  expect(door.leaves).toHaveLength(1);
  const [leaf]=door.leaves, start=leaf.rotation.y;
  door.update(14);door.closing(2);door.update(14.84);
  expect(leaf.rotation.y-start).toBeCloseTo(-Math.PI/4);
  expect(leaf.position.toArray()).toEqual([5,72,246]);
  door.update(16);
  const b=new T.Box3().setFromObject(leaf);
  expect(b.min.x).toBeCloseTo(2);expect(b.max.y).toBeCloseTo(76);
  expect(b.max.z).toBeCloseTo(246);expect(b.min.z).toBeCloseTo(245);
});

it('eases, settles, and waits for the solid event before striking, all on absolute sim time',()=>{
  const door=new SwingGate(gate,{courtyard,gateCloseTime:1.2},material),[leaf]=door.leaves;
  const open=leaf.rotation.y;
  door.update(30);door.closing(.9);door.update(30.1);
  expect(leaf.rotation.y-open).toBeGreaterThan(0);
  expect(leaf.rotation.y-open).toBeLessThan(.1);
  const frozen=leaf.rotation.y;
  for(let i=0;i<120;i++) door.update(30.1);
  expect(leaf.rotation.y).toBe(frozen);
  door.closing(.9);door.update(30+.9*.42);
  expect(leaf.rotation.y).toBeCloseTo(-Math.PI/4);
  door.update(30+.9*.92);expect(leaf.rotation.y).toBeLessThan(-.01);
  door.update(30.9);expect(leaf.rotation.y).toBeCloseTo(0);
  expect(door.impact.visible).toBe(false);
  door.closed=true;door.update(31.06);door.closed=true;
  expect(door.impact.material.uniforms.age.value).toBeCloseTo(.5);
  door.closed=false;expect(leaf.rotation.y).toBeCloseTo(0);
  door.update(31.06+1.2*.42);expect(leaf.rotation.y).toBeCloseTo(-Math.PI/4);
  door.update(32.3);expect(leaf.rotation.y).toBeCloseTo(open);
  expect(door.impact.visible).toBe(false);expect(leaf.visible).toBe(true);
});

it('reverses a blocked swing without snapping, striking or restarting on duplicate events',()=>{
  const door=new SwingGate(gate,{courtyard},material),[leaf]=door.leaves;
  door.closing(1);door.update(.42);
  const start=leaf.rotation.y;
  door.closed=false;expect(leaf.rotation.y).toBe(start);
  door.update(.6);expect(leaf.rotation.y).toBeLessThan(start);
  const abort=leaf.rotation.y;
  door.closed=false;door.closing(.9);expect(leaf.rotation.y).toBe(abort);
  door.update(.8);expect(leaf.rotation.y).toBeGreaterThan(abort);
  expect(door.impact.visible).toBe(false);
  door.closed=true;expect(leaf.rotation.y).toBeCloseTo(0);
});
