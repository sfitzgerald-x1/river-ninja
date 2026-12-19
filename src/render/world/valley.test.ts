import { describe, expect, it } from 'vitest';
import * as T from 'three';
import { makeTestLevel } from '../../core/testLevel';
import { terrainFromFn, Heightfield } from '../../core/terrain';
import { box3 } from '../../core/math';
import { canopyPrint, courtWash, undergrowth } from './valley';
import { WalkingPaths } from './paths';
import { ground } from './ground';
import { Forms } from './forms';

function garden() {
  const level=makeTestLevel();
  level.terrain=terrainFromFn(-40,80,2,41,41,()=>24);
  level.forts=[];
  level.solids=[{id:123,tag:'temple-wall',material:'stone',box:box3(-21,23.5,110,16,27,110.6)}];
  level.decor=[{id:501,kind:'maple',tag:'summer',pos:{x:-4,y:24,z:110},seed:91,scale:1,yaw:0}];
  return level;
}

describe('continuous court wash',()=>{
  it('takes overlapping seasons from the actual trees, not altitude, leg or pad flatness',()=>{
    const level=garden(),tree=level.decor[0];
    expect(canopyPrint(level)(0,110).green).toBeGreaterThan(.5);
    tree.tag=undefined;
    expect(canopyPrint(level)(0,110).red).toBeGreaterThan(.5);
    level.decor.push({...tree,kind:'blossom',pos:{x:4,y:24,z:110}});
    const at=canopyPrint(level),middle=at(0,110);
    expect(middle.red).toBeCloseTo(middle.rose);
    expect(middle.weight).toBe(1);
    expect(at(1,110).rose).toBeGreaterThan(at(-1,110).rose);
    expect(at(-40,160).weight).toBeLessThan(.5);
    level.solids=[];
    expect(canopyPrint(level)(0,110).weight).toBe(0);
  });
  it('packs sill, barrel and plaster separately without retinting adjacent stone caps',()=>{
    const forms=new Forms(true), [s]=garden().solids;
    forms.solid(s);
    const wall=forms.geometry(),colors=wall.attributes.color;
    const surfaces=new Set<number>();
    for(let i=0;i<colors.count;i++) if((Math.round(colors.getW(i)*255)&15)===1)
      surfaces.add(Math.round(colors.getX(i)*255));
    expect(surfaces).toEqual(new Set([0,64,198]));
    forms.solid({...s,tag:'wall-post'});
    const post=forms.geometry(),caps=post.attributes.color;
    const codes=Array.from({length:caps.count},(_,i)=>Math.round(caps.getW(i)*255)&15);
    expect(codes).toContain(4);
    expect(codes).not.toContain(1);
    wall.dispose();post.dispose();
  });
  it('covers every stitched ground vertex without displacing any of them',()=>{
    const level=garden();level.terrain.heights[20*41+20]+=8;
    const {geometry,material}=ground(level.terrain,new T.MeshBasicMaterial());
    const p=geometry.attributes.position, before=p.array.slice();
    courtWash(level,geometry);
    expect(geometry.attributes.canopy.count).toBe(p.count);
    expect(p.count).toBeGreaterThan(level.terrain.heights.length);
    expect(p.array).toEqual(before);
    geometry.dispose();material.dispose();
  });
  it('does not count an uphill stem’s elevation as extra foliage on the seed 1 banks',()=>{
    // Pin just the two terrain cells across each lip so a later world
    // re-cut cannot move or silently remove these regression cases.
    for(const [x,z,seed,height,left,mid,right] of [
      [-56,-118,457126562,.874,[15.95,18.563,16.76],[7.28,16.439,16.661],[7.387,17.287,17.997]],
      [54,-64,529289016,.984,[7.803,24.139,23.32],[7.678,26.187,25.682],[10.827,31.805,31.261]],
    ] as const) {
      const level=garden(); level.solids=[];
      level.terrain=terrainFromFn(x-2,z,2,3,3,(u,v)=>[left,mid,right][1+(u-x)/2][(v-z)/2]);
      const face={x,y:mid[0],z,nx:0,nz:-1,seed,rise:mid[1]-mid[0]};
      const field=new Heightfield(level.terrain);
      const [fan]=undergrowth(level,field,new WalkingPaths([]),[face],canopyPrint(level));
      expect(fan.z).toBeCloseTo(z+2.14);
      expect(fan.leaves.boundingBox!.max.y-fan.y).toBeGreaterThan(1.05);
      const p=fan.leaves.attributes.position;
      // Welded ivy has six vertices per frond, starting at the buried foot.
      let rise=0;
      for(let i=0;i<p.count;i+=6) {
        const base=field.height(p.getX(i),p.getZ(i));
        for(let j=i;j<i+6;j++) rise=Math.max(rise,p.getY(j)-base);
      }
      expect(rise).toBeCloseTo(height,3);
      expect(fan.tall).toBe(false);
      fan.leaves.dispose();
    }
  });
  it('leaves the earth, flag and stair walk clear at the planted foot and carries foliage across the rim',()=>{
    const level=garden(),field=new Heightfield(level.terrain);
    const paths=new WalkingPaths(['earth','stone','stairs'].map((surface,i)=>({id:`run${i}`,width:3,
      surface:surface as 'earth'|'stone'|'stairs',points:[{x:0,y:24,z:90+20*i},{x:0,y:24,z:110+20*i}]})));
    const faces=Array.from({length:12},(_,i)=>({x:i*2-20,y:14,z:122,rise:10,nx:0,nz:1,seed:i*2171}));
    const patches=undergrowth(level,field,paths,faces,canopyPrint(level));
    expect(patches.some(p=>p.z>117)).toBe(true);
    expect(patches.some(p=>p.z<117)).toBe(true);
    expect(patches.some(p=>p.tall)).toBe(true);
    expect(patches.some(p=>!p.tall)).toBe(true);
    let gap=Infinity;
    for(const {leaves,tall,y} of patches) {
      if(tall) expect(leaves.boundingBox!.max.y-y).toBeGreaterThan(1.05);
      const p=leaves.attributes.position;
      for(let i=0;i<p.count;i++) gap=Math.min(gap,Math.abs(p.getX(i)));
      leaves.dispose();
    }
    expect(gap).toBeGreaterThan(1.5);
  });
});
