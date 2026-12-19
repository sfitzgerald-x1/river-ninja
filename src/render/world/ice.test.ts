import { it, expect } from 'vitest';
import * as T from 'three';
import { ground } from './ground';

it('interpolates ice coverage, not IDs, without moving the walkable or damp surface',()=>{
  const data={cols:3,rows:2,originX:0,originZ:0,cellSize:1,heights:[68,68,68,68,67.7,68]};
  const mat=new T.MeshBasicMaterial();
  const dry=ground({...data,paint:[0,4,1,2,3,4]},mat,[],[]).geometry;
  const lake=ground({...data,paint:[0,4,1,2,5,4]},mat,[],[]).geometry;
  expect(dry.hasAttribute('ice')).toBe(false);
  for(const name of ['position','normal','damp']) expect(lake.attributes[name].array).toEqual(dry.attributes[name].array);
  expect(lake.index!.array).toEqual(dry.index!.array);
  const {ice,position}=lake.attributes;
  expect(ice.count).toBeGreaterThan(6);
  expect(ice.count).toBe(position.count);
  for(let i=0;i<ice.count;i++) {
    const weight=(1-Math.abs(1-position.getX(i)))*position.getZ(i);
    expect(ice.getX(i)).toBeCloseTo(weight,2);
    expect(ice.getY(i)).toBeCloseTo(weight/5,2);
  }
  lake.dispose();dry.dispose();mat.dispose();
});

it('fades to shallows at both the shore and the island, independent of grid spacing',()=>{
  for(const cellSize of [1,.5]) {
    const mid=12/cellSize,cols=mid*2+1;
    const paint=Array.from({length:cols*cols},(_,i)=>i%cols===0 || i===mid*(cols+1) ? 0 : 5);
    const mat=new T.MeshBasicMaterial();
    const g=ground({cols,rows:cols,cellSize,paint,originX:0,originZ:0,heights:paint.map(()=>68)},mat).geometry;
    const ice=g.attributes.ice;
    for(const [x,z,d] of [[0,0,0],[1,0,1],[6,0,5],[9,0,3],[12,0,0],[13,1,Math.SQRT2]])
      expect(ice.getY((mid+z/cellSize)*cols+x/cellSize)).toBeCloseTo(d/5,2);
    g.dispose();mat.dispose();
  }
});
