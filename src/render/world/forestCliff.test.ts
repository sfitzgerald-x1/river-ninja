import {expect,it} from 'vitest';
import { Heightfield } from '../../core/terrain';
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
  expect(edges.length).toBeGreaterThan(140);
  for(const x of [-40,0,42,64,90,94]) for(const z of [656,658]) expect(at(x,z),`${x},${z}`).toBe(255);
  for(const x of [96,98,112,114]) for(const z of [660,664,668]) expect(at(x,z),`${x},${z}`).toBe(255);
  for(const z of [656,658,660,666,674]) expect(at(104,z)).toBe(0);
  const front=faces.filter(f=>f.z===656), cheeks=faces.filter(f=>f.z>=658&&f.z<682&&f.nx);
  expect(front.length).toBeGreaterThan(20);
  expect(cheeks.some(f=>f.nx>0)).toBe(true);
  expect(cheeks.some(f=>f.nx<0)).toBe(true);
  const forms=new Forms();
  for(const f of [...front,...cheeks]) forms.escarpment(f,field);
  const rock=forms.geometry(),v=rock.attributes.position;
  for(let i=0;i<v.count;i++) {
    const x=v.getX(i),z=v.getZ(i);
    if((x>=71&&x<=83) || (x>=65&&x<=89&&z>=688) || paths.overlaps(x,z,0)) throw Error(`rock on water or trail at ${x},${z}`);
  }
  expect(rock.index!.count/3).toBeLessThanOrEqual((front.length+cheeks.length)*208);
  rock.dispose();
  expect(forestCliff({...level,hunts:[]})).toEqual([]);
},60_000);
