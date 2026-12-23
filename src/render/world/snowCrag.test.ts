import { expect, it } from 'vitest';
import { Mesh, Raycaster, Vector3 } from 'three';
import type { Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { isCrag, snowCrag } from './snowCrag';

const slab=(box:Solid['box'],tag='snow-crag-top'):Solid=>({id:1,box,material:'rock',tag});
const piece=slab(box3(-1.5,1.9,-1.5,1.5,3,0));
const step=slab(box3(-1.2,0,1,1.25,2.64,2.25));
const pieces=[piece,slab(box3(-1.5,0,0,1.5,3,1.5)),step,slab(box3(1.5,0,0,2,2,1),'snow-crag')];

it('opts in by the two rock tags only',()=>{
  expect(pieces.every(isCrag)).toBe(true);
  expect(isCrag({...piece,tag:'rock'})).toBe(false);
  expect(isCrag({...piece,material:'wood'})).toBe(false);
});

it('keeps the standing slab and overlapping tread flush and the underside open',()=>{
  const mesh=new Mesh(snowCrag(pieces));
  const hits=(x:number,y:number,z:number,dy:number)=>new Raycaster(new Vector3(x,y,z),new Vector3(0,dy,0)).intersectObject(mesh);
  for(let x=-1.48;x<1.5;x+=.26) for(let z=-1.49;z<1.5;z+=.215) {
    const surfaces=hits(x,5,z,-1);
    expect(surfaces[0].point.y).toBeCloseTo(3,5);
    // A grazing ray may meet an outer facet again below the lip. In the
    // overlap, beyond the 12 cm relief, there must be no buried tread.
    if(Math.abs(x)<1 && z>1.12 && z<1.38)
      expect(surfaces.every(h=>Math.abs(h.point.y-3)<1e-5)).toBe(true);
  }
  expect(hits(.15,5,1.83,-1)[0].point.y).toBeCloseTo(2.64,5);
  expect(hits(.35,0,-.86,1)[0].point.y).toBeGreaterThan(1.45);
});

it('welds the broken shoulders and removes all interior contact faces',()=>{
  const g=snowCrag(pieces), counts=new Map<string,number>();
  const index=g.index!, p=g.attributes.position;
  for(let i=0;i<index.count;i+=3) for(let j=0;j<3;j++) {
    const a=index.getX(i+j), b=index.getX(i+(j+1)%3);
    const edge=a<b?`${a}:${b}`:`${b}:${a}`;
    counts.set(edge,(counts.get(edge)??0)+1);
  }
  expect([...counts.values()].every(n=>n===2)).toBe(true);
  expect(g.attributes.patina.count).toBe(p.count);
  expect([...p.array].every(Number.isFinite)).toBe(true);
  expect(snowCrag([piece,piece]).index!.count).toBe(snowCrag([piece]).index!.count);
});
