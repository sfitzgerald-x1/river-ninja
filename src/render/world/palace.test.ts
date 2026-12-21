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
    ['palace-crown',8,4,.5,true],
    ['palace-gallery',23.5,16.27,1.28,true],['palace-gallery',2.44,15.9,28.2,true],
    ['palace-gallery',3.5,15.715,1.28,true],
    ['palace-gallery',13.5,15.874,1.28,true],['palace-gallery',13.5,16.27,1.28,true],
    ['palace-crown',7.779,4,3.099,true],['palace-wall',1.5,12.6,12.5,false],
    ['palace-wall',4.927,12.56,2.499,false],['palace-wall',3.794,6.62,3.099,false],
    ['palace-terrace',3.4,.799,1,false],['palace-terrace',1.3,.799,1.65,false],
    ['plinth',2.5,4.8,3.5,false],
  ] as const)('backs every %s face and the full top (%s × %s × %s)',(tag,w,h,d,overhang)=>{
    const box=box3(0,0,0,w,h,d);
    const mesh=draw({id:327,group:102,material:'stone',tag,box});
    coverage(mesh,box,overhang);
    mesh.geometry.dispose();
  });

  it.each([1,42])('supports every reachable eave drop on Journey seed %i',seed=>{
    // Original crown regression plus the narrower front seat, east walk
    // and short return. Use isolated sites for the drop grid.
    const level=makeTestLevel();
    // Move the range under the Journey coordinates. Otherwise PhysicsWorld
    // clamps rear-gate drops to its old z=236 boundary before measuring.
    level.terrain.originZ+=100;
    level.bounds.min.z+=100;level.bounds.max.z+=100;
    for(const [tag,box,tiers] of [
      ['palace-crown',box3(-34,42,216,-26,46,seed===1?217:216.5),1],
      ['palace-crown',box3(-24,42,216,-16,46,216.5),1],
      ['palace-gallery',box3(-37.5,29.126,214.18,-24,45,215.46),1],
      ['palace-gallery',box3(-16,28.73,214.18,-2.5,45,215.46),1],
      ['palace-crown',box3(-8.573,42,251.399,-.794,46,254.498),1],
      ['palace-wall',box3(-13.5,29.44,249.9,-8.573,42,252.399),1],
      ['palace-wall',box3(-.794,35.38,251.399,3,42,254.498),1],
      ['palace-tower',box3(-41.1,28.655,211.9,-37.5,44,215.5),2],
      ['palace-tower',box3(-2.5,27.921,211.9,1.1,44,215.5),2],
      ['palace-gallery',box3(-2.47,29.3,215.5,-.03,45,243.7),1],
      ['palace-gallery',box3(-37.5,29.285,214.18,-34,45,215.46),1],
    ] as const) {
      const s:Solid={box,id:325+seed,material:'stone',group:102,tag};
      const {rings,reachableTrim}=palaceDrops(s,new PhysicsWorld({...level,solids:[s]}));
      expect(rings).toHaveLength(tiers);
      for(const r of rings) {
        expect(r.drops).toBeGreaterThan(50);
        if(tag==='palace-crown' && box.min.z>250) expect(r.reach).toBeLessThan(.18);
        expect(r.misses,`${s.tag} #${s.id} at ${r.lowest}`).toBe(0);
        // Even tiers above the movement ceiling currently need no exemption.
        expect(r.landed).toBe(r.drops);
        expect(r.maxGap,`boot gap #${s.id} at ${r.lowest}`).toBeLessThanOrEqual(.05);
      }
      expect(reachableTrim).toBeLessThan(.30);
    }
  });

  it.each([
    ['palace-gallery',2.44,28.2],['palace-gallery',23.5,1.28],['palace-gallery',3.5,1.28],
    ['palace-wall',10.5,11.5],['plinth',2.5,3.5],['plinth',2.5,4],
  ] as const)('tiles a single flush %s top without entering the retired towers (%s × %s)',(tag,w,d)=>{
    const box=box3(-w,tag==='plinth'?40.2:29,243.7-d,0,45,243.7);
    const mesh=draw({id:1981,group:102,tag,material:'stone',box});
    if(d>w) expect(new T.Box3().setFromObject(mesh).max.z).toBeCloseTo(box.max.z,4);
    const g=mesh.geometry,p=g.attributes.position,idx=g.index!;
    const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3();
    let area=0,sections=0;
    for(let i=0;i<idx.count;i+=3) {
      a.fromBufferAttribute(p,idx.getX(i));b.fromBufferAttribute(p,idx.getX(i+1));c.fromBufferAttribute(p,idx.getX(i+2));
      if(Math.min(a.y,b.y,c.y)<45-.00005) continue;
      const dy=b.sub(a).cross(c.sub(a)).y;
      expect(dy).toBeGreaterThan(0);
      area+=dy/2;sections++;
    }
    expect(sections).toBeGreaterThan(50);
    expect(area).toBeCloseTo(w*d,3);
    g.dispose();
  });

  it('counts same-height gallery corner ties but rejects a raised neighbour',()=>{
    const level=makeTestLevel();
    const side:Solid={id:1,tag:'palace-gallery',group:102,material:'stone',box:box3(-2.47,27,115.5,-.03,45,143.7)};
    const front:Solid={...side,id:2,box:box3(-26,28,114.18,-2.5,45,115.46)};
    const drop=()=>palaceDrops(front,new PhysicsWorld({...level,solids:[side,front]})).rings[0];
    const flush=drop();
    expect(flush.reach).toBeLessThan(.00005);
    expect(flush.shared).toBeGreaterThan(0);
    expect(flush.landed).toBe(flush.drops);
    side.box.max.y+=.08;
    expect(drop().misses).toBe(flush.shared);
  });

  it('only stacks the six-roof keep in Journey and budgets its silhouette',()=>{
    const hall:Solid={id:318,group:102,tag:'crimson-pavilion',material:'wood',box:box3(-37,29.4,246,-15,45.1,257.5)};
    const keep=draw(hall),old=draw(hall,false);
    const bounds=new T.Box3().setFromObject(keep);
    expect(bounds.min.y).toBeCloseTo(hall.box.min.y,4);
    expect(bounds.max.y-30).toBeGreaterThan(36);
    // The collider centre is −26; the seal, boss and keep axis are −20.
    // Sample the full stacked silhouette, paired finials and entry porch
    // independently: a centred spire alone can disguise an offset doorway.
    const p=keep.geometry.attributes.position;
    const tiers=Array.from({length:3},()=>new T.Box3());
    for(let i=0;i<p.count;i++) {
      const v=new T.Vector3().fromBufferAttribute(p,i);
      if(v.y>hall.box.max.y+.01) tiers[0].expandByPoint(v);
      if(v.y>bounds.max.y-.2) tiers[1].expandByPoint(v);
      if(v.y<40 && v.z<hall.box.min.z-.91) tiers[2].expandByPoint(v);
    }
    for(const tier of tiers) {
      expect(tier.isEmpty()).toBe(false);
      expect(tier.getCenter(new T.Vector3()).x).toBeCloseTo(-20,4);
    }
    expect(new T.Box3().setFromObject(old).max.y).toBeLessThan(52);
    expect(keep.geometry.index!.count/3).toBeLessThan(30_000);
    keep.geometry.dispose();old.geometry.dispose();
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
