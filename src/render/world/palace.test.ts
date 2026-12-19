import * as T from 'three';
import { describe, expect, it } from 'vitest';
import type { Fort, Solid } from '../../core/contract';
import { box3, type Box3 } from '../../core/math';
import { makeTestLevel } from '../../core/testLevel';
import { PhysicsWorld } from '../../core/physics';
import { palaceDrops } from '../../poc/world-art/palaceDrops';
import { Forms } from './forms';
import { FortRites } from './shrine';

const material=new T.MeshBasicMaterial();
function draw(s:Solid,palace=true) {
  const forms=new Forms();
  forms.palaceCourt=palace;
  forms.solid(s);
  return forms.mesh(material);
}

// Outside-in, with front faces only. Bounds alone won't catch an open return,
// a hollow window, or a hip cut through the corners of a collision box.
function coverage(mesh:T.Mesh,box:Box3,overhang:boolean) {
  mesh.updateMatrixWorld();
  const bounds=new T.Box3(new T.Vector3().copy(box.min),new T.Vector3().copy(box.max));
  const size=bounds.getSize(new T.Vector3());
  const centre=bounds.getCenter(new T.Vector3()),ray=new T.Raycaster();
  const actual=new T.Box3().setFromObject(mesh);
  expect(actual.max.y).toBeCloseTo(bounds.max.y,4);
  expect(actual.min.y).toBeCloseTo(bounds.min.y,4);
  let worst=0;
  for(const axis of ['x','y','z'] as const) for(const sign of [-1,1]) {
    const u=axis==='x'?'z':'x',v=axis==='y'?'z':'y';
    const eye=ray.ray.origin,dir=ray.ray.direction;
    dir.set(0,0,0);dir[axis]=-sign;
    for(const i of [-.499,-.21,0,.21,.499]) for(const j of [-.499,-.28,0,.32,.499]) {
      eye.copy(centre);eye[axis]+=sign*(size[axis]/2+3);
      eye[u]+=size[u]*i;eye[v]+=size[v]*j;
      const hit=ray.intersectObject(mesh,false)[0];
      if(!hit) throw new Error(`missing ${axis} face at ${eye.toArray()}`);
      const error=hit.distance-3;
      worst=Math.max(worst,!overhang||axis==='y'?Math.abs(error):error);
    }
  }
  expect(worst).toBeLessThan(.00005);
}

describe('Journey palace and sealed shrine',()=>{
  it.each([
    ['palace-tower',3.6,15.345,3.6,true],['palace-crown',8,4,1,true],
    ['palace-crown',7.779,4,3.099,true],['palace-wall',1.5,12.6,12.5,false],
    ['palace-terrace',3.4,.799,1.65,false],['plinth',2.5,4.8,4,false],
  ] as const)('backs every %s face and the full top (%s × %s × %s)',(tag,w,h,d,overhang)=>{
    const box=box3(0,0,0,w,h,d);
    const mesh=draw({id:327,group:102,material:'stone',tag,box});
    coverage(mesh,box,overhang);
    mesh.geometry.dispose();
  });

  it.each([1,42])('supports every reachable eave drop on Journey seed %i',seed=>{
    // Keep the original drop-through regression even for the retired crowns.
    const solids:Solid[]=[
      box3(-34,42,216,-26,46,217),box3(-8.573,42,251.399,-.794,46,254.498),
      box3(-41.1,28.655,211.9,-37.5,44,215.5),box3(-2.5,27.921,211.9,1.1,44,215.5),
    ].map((box,i)=>({box,id:(seed===1?325:326)+i,material:i===1?'wood':'stone',
      group:102,tag:i<2?'palace-crown':'palace-tower'}));
    const physics=new PhysicsWorld({...makeTestLevel(),solids});
    for(const s of solids) {
      const {rings,reachableTrim}=palaceDrops(s,physics);
      expect(rings).toHaveLength(s.tag==='palace-tower'?2:1);
      for(const r of rings) {
        expect(r.drops).toBeGreaterThan(50);
        expect(r.misses,`${s.tag} #${s.id} at ${r.lowest}`).toBe(0);
        // Even tiers above the movement ceiling currently need no exemption.
        expect(r.landed).toBe(r.drops);
        // Launch has towers only. palaceContact.mjs enforces the 5 cm limit
        // unconditionally on every actual piece, including any returning crown.
        if(s.tag==='palace-tower') expect(r.maxGap,`boot gap #${s.id} at ${r.lowest}`).toBeLessThanOrEqual(.05);
      }
      expect(reachableTrim).toBeLessThan(.30);
    }
  });

  it('only lights the Journey palace kick plinths',()=>{
    const pier:Solid={id:312,tag:'plinth',group:102,material:'stone',box:box3(0,0,0,2.5,4.8,3.5)};
    const count=(s:Solid,on:boolean)=>draw(s,on).geometry.attributes.position.count;
    expect(count(pier,true)).toBeGreaterThan(count(pier,false));
    const other={...pier,group:103};
    expect(count(other,true)).toBe(count(other,false));
  });

  it('retains the bound entrance and every live seal; both shrine wall axes are solid',()=>{
    const seal=[box3(39,52,489,43,56,489.6),box3(29.6,49,488.6,30,66,521.8),box3(30,49,488.6,37,66,489)];
    const fort:Fort={...makeTestLevel().forts[0],id:3,seal};
    const make=(bossSpawnId:number)=>new FortRites(new T.Group(),{decor:[],forts:[{...fort,bossSpawnId}]},material);
    const closed=make(-1), live=make(903), panels=closed.seals.get(3)!;
    for(const [i,{barrier}] of panels.entries()) {
      const same=live.seals.get(3)![i].barrier.geometry.index!.count===barrier.geometry.index!.count;
      expect(same).toBe(i===0);
      if(i) coverage(barrier,seal[i],false);
    }
    closed.open(3);
    expect(panels.every(p=>!p.barrier.visible)).toBe(true);
    closed.dispose();live.dispose();
  });
});
