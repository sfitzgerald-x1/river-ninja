import {expect,it} from 'vitest';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { box3 } from '../../core/math';
import { makeTestLevel } from '../../core/testLevel';
import { buildJourney } from '../../world';
import { escarpments } from './escarpment';
import { forestCliff } from './forestCliff';
import { huntFloor } from './forestFloor';
import { WalkingPaths } from './paths';
import { Forms } from './forms';

it('inks the raised forest step and both cheeks without crossing the route, river or bridge bearings',()=>{
  const level=buildJourney(1), field=new Heightfield(level.terrain);
  const {originX,originZ,cols,cellSize:c}=level.terrain;
  const paths=new WalkingPaths(level.paths,level.solids,huntFloor(level));
  const edges=forestCliff(level), {mask,faces}=escarpments(level,paths);
  const at=(x:number,z:number)=>mask![(z-originZ)/c*cols+(x-originX)/c];
  const gorge=level.zones.some(z=>z.kind==='deepWater' && z.tag==='valley gorge');
  expect(edges.length).toBeGreaterThan(gorge?108:140);
  for(const x of (gorge?[-44,-28,0,42,94]:[-44,-28,0,42,64,90,94])) for(const z of [656,658]) expect(at(x,z),`${x},${z}`).toBe(255);
  // The hidden cave's mouth (x -37): it draws its own rock, so the step leaves just that gap.
  for(const x of [-40,-36,-32]) for(const z of [656,658]) expect(at(x,z),`${x},${z}`).toBe(0);
  for(const x of [96,98,112,114]) for(const z of [660,664,668]) expect(at(x,z),`${x},${z}`).toBe(255);
  for(const z of [656,658,660,666,674]) expect(at(104,z)).toBe(0);
  const front=faces.filter(f=>f.z===656), cheeks=faces.filter(f=>f.z>=658&&f.z<682&&f.nx);
  expect(front.length).toBeGreaterThan(20);
  expect(cheeks.some(f=>f.nx>0)).toBe(!gorge);
  expect(cheeks.some(f=>f.nx<0)).toBe(true);
  const forms=new Forms();
  for(const f of [...front,...cheeks]) forms.escarpment(f,field);
  const rock=forms.geometry(),v=rock.attributes.position;
  for(let i=0;i<v.count;i++) {
    const x=v.getX(i),z=v.getZ(i);
    if(gorge && x>=55 && x<=96 && z>=655) throw Error(`rock on gorge rim at ${x},${z}`);
    if((x>=71&&x<=83) || (x>=65&&x<=89&&z>=688) || paths.overlaps(x,z,0)) throw Error(`rock on water or trail at ${x},${z}`);
  }
  expect(rock.index!.count/3).toBeLessThanOrEqual((front.length+cheeks.length)*208);
  rock.dispose();
  expect(forestCliff({...level,hunts:[]})).toEqual([]);
},60_000);

it('finds the step by its gorge without a crossing or a waterfall at the cliff',()=>{
  const level=makeTestLevel();
  level.hunts=[{id:1,trails:['walk'],bounds:[{x:0,z:630},{x:120,z:630},{x:120,z:730},{x:0,z:730}]}];
  level.falls=[]; level.rivers=[]; level.paths=[]; level.solids=[];
  level.terrain=terrainFromFn(-2,628,2,64,60,(x,z)=>z>=658&&(x<=58||x>=90)?75:61);
  level.zones=[{id:1,kind:'deepWater',tag:'valley gorge',box:box3(59,50,659,89,62,740)}];
  const {mask,faces}=escarpments(level,new WalkingPaths());
  const at=(x:number,z:number)=>mask![(z-628)/2*64+(x+2)/2];
  expect(at(76,658)).toBe(0);
  for(const x of [58,60,88,90]) expect(at(x,700)).toBe(255);
  expect(at(76,700)).toBe(0);
  expect(forestCliff({...level,zones:[]})).toEqual([]);
  expect(at(12,658)).toBe(255);
  expect(faces.length).toBeGreaterThan(10);
  expect(faces.some(f=>f.x>=52 && f.x<=98)).toBe(false);
});
