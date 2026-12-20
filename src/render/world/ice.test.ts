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

it('tracks the local snow lip through peaks, saddles and the receding shoulder without moving any ground',()=>{
  const heights=[78,78,78,78,78,78, 90,119,105,114,96,78, 90,119,105,114,96,78];
  const data={cols:6,rows:3,originX:0,originZ:86,cellSize:2,heights,paint:heights.map((_,i)=>i===17?5:2)};
  const mat=new T.MeshBasicMaterial();
  const g=ground(data,mat,[],undefined,undefined,{x:0,z:0}).geometry;
  const {ice,position}=g.attributes;
  for(let i=0;i<ice.count;i++) {
    if(position.getZ(i)>88) continue;
    const x=position.getX(i)/2, k=Math.min(4,Math.floor(x));
    const lip=T.MathUtils.lerp(heights[k+6],heights[k+7],x-k);
    // The leftmost column also rises to the east at the right-angle bend.
    const jog=29*Math.max(0,1-x);
    expect(ice.getX(i)).toBe(0);
    expect(Math.abs(position.getY(i)+ice.getY(i)*63.75-lip-jog*(position.getZ(i)-86)/2)).toBeLessThan(.126);
  }
  expect(ice.getX(17)).toBe(1);
  g.dispose();mat.dispose();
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
