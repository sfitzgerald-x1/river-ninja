import * as T from 'three';
import { expect, it } from 'vitest';
import type { River } from '../../core/contract';
import { GARDEN_PLAN } from '../../world/journey/palace/gardenPlan';
import { TEMPLE_COURT_GROUND } from '../../world/palaceGround';
import { Pond } from './pond';
import { gardenWater } from './gardenWater';

const {stream, shallow} = GARDEN_PLAN;
const still = (line: readonly (readonly [number,number])[], width:number):River => ({
  leg:4, flow:0, points:line.map(([x,y])=>({x:Math.fround(x),y:Math.fround(y)})),
  surfaceY:line.map(()=>stream.surface+12), widths:line.map(()=>width),
});
const oval = ({x,z,rx,rz}: typeof stream.basin | typeof shallow) => still([[x-rx+rz,z],[x+rx-rz,z]],2*rz);
const channel=still(stream.line,stream.wide), basin=oval(stream.basin), lake=oval(shallow);

it('reuses the spring lake petal wash on both parts of the new crossing',()=>{
  const {line,wide,pool}=GARDEN_PLAN.border;
  expect(gardenWater(still(line,wide))).toBe(gardenWater(lake));
  expect(gardenWater(still([[pool.x-pool.rx+pool.rz,pool.z],[pool.x+pool.rx-pool.rz,pool.z]],2*pool.rz))).toBe(gardenWater(lake));
});

it('matches both lifted stream strips to one continuous bed distinct from the spring lake',()=>{
  expect(gardenWater(channel)).not.toBe('');
  expect(gardenWater(channel)).toBe(gardenWater(basin));
  const joined=still(TEMPLE_COURT_GROUND.streamLine,stream.wide);
  expect(gardenWater(joined)).toBe(gardenWater(basin));
  expect(gardenWater(joined)).toContain(gardenWater(lake));
  expect(gardenWater(lake)).not.toBe('');
  expect(gardenWater(lake)).not.toBe(gardenWater(basin));
  expect(gardenWater({...channel,flow:1})).toBe('');
  expect(gardenWater({...lake,leg:2})).toBe('');
  expect(gardenWater({...channel,points:channel.points.slice(0,-1)})).toBe('');
});

it('changes only three existing washes, with no extra geometry, samplers or passes',()=>{
  const field=new T.Texture();
  const rivers=[channel,basin,lake,still([[77,840],[78,839]],4),still([[0,0],[0,40]],10)];
  const planes=(on:boolean)=>Pond.planes(rivers,field,rivers,undefined,undefined,on);
  const old=planes(false), live=planes(true);
  expect(live).toHaveLength(old.length);
  expect(live.map((p,i)=>p.mesh.material.fragmentShader!==old[i].mesh.material.fragmentShader))
    .toEqual([true,true,true,false,false]);
  for(const [i,p] of live.entries()) {
    expect(p.strips).toHaveLength(1);
    expect(p.mesh.geometry.index!.count).toBe(old[i].mesh.geometry.index!.count);
    expect(Object.keys(p.mesh.material.uniforms)).toEqual(Object.keys(old[i].mesh.material.uniforms));
    expect(p.mesh.material.uniforms.pool.value).toBe(p.warmExtra().target.texture);
  }
  for(const p of [...live,...old]) { p.mesh.geometry.dispose(); p.mesh.material.dispose(); p.dispose(); }
  field.dispose();
});
