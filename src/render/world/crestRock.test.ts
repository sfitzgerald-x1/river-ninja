import {it, expect} from 'vitest';
import {box3} from '../../core/math';
import {makeTestLevel} from '../../core/testLevel';
import {terrainFromFn} from '../../core/terrain';
import {WalkingPaths} from './paths';
import {escarpments} from './escarpment';
import {Forms} from './forms';

it.each([[1.45,1.45],[1.45,27.4],[7.45,1.45]])('breaks up slide-off caps inside a %s × %s footprint', (w,d)=>{
  const f=new Forms();
  f.solid({id:21,material:'rock',tag:'rock-face-cap',leg:4,box:box3(10,85,704,10+w,89.7,704+d)});
  const g=f.geometry(); g.computeBoundingBox();
  const {min,max}=g.boundingBox!;
  expect(min.x).toBeCloseTo(10,4);expect(max.x).toBeCloseTo(10+w,4);
  expect(min.z).toBeCloseTo(704,4);expect(max.z).toBeCloseTo(704+d,4);
  expect(min.y).toBeCloseTo(85,4);expect(max.y).toBeCloseTo(89.7,4);
  const index=g.index!,p=g.attributes.position;
  for(let i=0;i<index.count;i+=3) {
    const heights=[0,1,2].map(j=>p.getY(index.getX(i+j)));
    if(Math.max(...heights)>89) expect(Math.max(...heights)-Math.min(...heights)).toBeGreaterThan(.04);
  }
  g.dispose();
});

it('inks the stable ridge slopes but stops at the snow on either side',()=>{
  const level=makeTestLevel();
  level.hunts=[{id:1,trails:['a'],bounds:[{x:0,z:630},{x:100,z:630},{x:100,z:658}]}];
  level.terrain=terrainFromFn(0,678,2,48,24,(_,z)=>[84,86.65,89.3,84][(z-690)/2]??75);
  level.falls=[];level.rivers=[];
  level.zones=[{id:1,kind:'deepWater',tag:'valley gorge',box:box3(59,50,659,89,62,740)}];
  level.solids=[{id:2,material:'rock',leg:4,tag:'rock-face-cap',box:box3(20,85,693.275,28,89.7,694.725)}];
  const {mask}=escarpments(level,new WalkingPaths());
  const at=(z:number)=>mask![(z-678)/2*48+12];
  expect(at(686)).toBe(0);expect(at(700)).toBe(0);
  for(const z of [688,690,692,694,696,698])expect(at(z)).toBe(255);
});
