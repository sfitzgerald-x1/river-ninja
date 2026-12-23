import { expect, it } from 'vitest';
import * as T from 'three';
import { box3 } from '../../core/math';
import type { Solid } from '../../core/contract';
import { forkBridge } from './forkBridge';

function crossing(rise: number) {
  const parts: Solid[] = [];
  function add(tag: string, box: Solid['box']) {
    parts.push({id: parts.length, tag: `fork-bridge-${tag}`, material: 'wood', box});
  }
  // Deliberately displaced and with two different bank profiles: the drawing
  // must read this seed's boxes, not the coordinates from the study.
  const y = (i: number) => 18 + i/28*rise + .6*Math.sin(Math.PI*i/28);
  for (let i=0; i<29; i++) add('deck',box3(i/2,y(i)-.35,6,(i+1)/2,y(i),9.2));
  for (const side of [-1,1]) {
    const edge = side<0 ? 6 : 9.2;
    const rail=edge+side*.1, post=edge+side*.15;
    for (let i=0; i<15; i++) add('rail',box3(i,y(i*2)-.35,rail-.1,Math.min(14.5,i+1),y(i*2)+.9,rail+.1));
    for (const x of [0,14.5]) {
      const h=y(x ? 28 : 0);
      add('post',box3(x-.15,h-.5,post-.15,x+.15,h+1.5,post+.15));
    }
  }
  return parts.reverse();
}

it('leaves unrelated bridges to the ordinary renderer',()=>{
  expect(forkBridge([])).toBeUndefined();
  expect(forkBridge([{...crossing(0)[0],tag:'bridge'}])).toBeUndefined();
});

it.each([.58,-.38])('covers every walking tread once, all the way across (rise %s m)',rise=>{
  const parts=crossing(rise), other={...parts[0],tag:'bridge-rail'};
  const solids=[...parts,other], before=structuredClone(solids);
  const {mesh,parts:handled}=forkBridge(solids)!;
  expect(handled).toEqual(new Set(parts));
  expect(solids).toEqual(before);
  expect(mesh.geometry.index!.count/3).toBeLessThan(5000);
  expect(mesh.material.polygonOffset).toBe(false);
  const ray=new T.Raycaster();
  for (const {box:{min,max}} of parts.filter(s=>s.tag==='fork-bridge-deck')) {
    for (const dx of [.003,.13,.253,.421,.499]) for (const dz of [.0005,.22,1.6,2.98,3.1995]) {
      ray.set(new T.Vector3(min.x+dx,25,min.z+dz),new T.Vector3(0,-1,0));
      const hits=ray.intersectObject(mesh);
      expect(hits[0].point.y).toBeCloseTo(max.y,5);
      expect(hits.filter(h=>Math.abs(h.point.y-max.y)<.001)).toHaveLength(1);
    }
  }
  mesh.geometry.dispose(); mesh.material.dispose();
});
