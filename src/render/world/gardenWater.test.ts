import * as T from 'three';
import { expect, it } from 'vitest';
import type { River } from '../../core/contract';
import { GARDEN_PLAN } from '../../world/journey/palace/gardenPlan';
import { TEMPLE_COURT_GROUND } from '../../world/palaceGround';
import { Pond } from './pond';
import { gardenWater } from './gardenWater';
import { WATER_BOX, waterEdge } from '../../world/journey/palace/gardenWaters';
import { riverGeometry } from './river';
import { bankOverlap } from './gardenSurface';
import { ground } from './ground';

const {stream, shallow} = GARDEN_PLAN;
const still = (line: readonly (readonly [number,number])[], width:number):River => ({
  leg:4, flow:0, points:line.map(([x,y])=>({x:Math.fround(x),y:Math.fround(y)})),
  surfaceY:line.map(()=>stream.surface+12), widths:line.map(()=>width),
});
const oval = ({x,z,rx,rz}: {x:number;z:number;rx:number;rz:number}) => still([[x-rx+rz,z],[x+rx-rz,z]],2*rz);
const channel=still(stream.line,stream.wide), basin=oval(stream.basin), lake=oval(shallow);

it('draws the four garden courses once across every row; putting the old basin back fails the same scan',()=>{
  const {border}=GARDEN_PLAN;
  const courses=[still(TEMPLE_COURT_GROUND.streamLine,stream.wide),basin,still(border.line,border.wide),oval(border.pool)];
  const field=new T.Texture(), planes=Pond.planes(courses,field,courses,undefined,undefined,true);
  expect(planes).toHaveLength(1);
  const joined=planes[0].mesh.geometry;
  expect(joined.boundingBox?.containsPoint(new T.Vector3(73.5,Math.fround(79.85),846.5))).toBe(true);
  const {x0,z0,x1,z1}=WATER_BOX;
  const nx=(x1-x0)*4, nz=(z1-z0)*4, cover=new Uint8Array(nx*nz);
  // Off the grid diagonals. Count positive-area intersections in XZ,
  // independent of winding or which skin wins the depth test.
  function paint(g:T.BufferGeometry) {
    const p=g.attributes.position,index=g.index!;
    for(let k=0;k<index.count;k+=3) {
      const a=index.getX(k),b=index.getX(k+1),c=index.getX(k+2);
      const x=p.getX(a),z=p.getZ(a),u=p.getX(b)-x,v=p.getZ(b)-z,s=p.getX(c)-x,t=p.getZ(c)-z;
      const det=u*t-v*s;
      if(!det) continue;
      for(let j=Math.floor(4*(z+Math.min(0,v,t)-z0));j<4*(z+Math.max(0,v,t)-z0);j++)
        for(let i=Math.floor(4*(x+Math.min(0,u,s)-x0));i<4*(x+Math.max(0,u,s)-x0);i++) {
          if(i<0 || i>=nx || j<0 || j>=nz) continue;
          const dx=x0+.053+i/4-x,dz=z0+.137+j/4-z;
          const q=(dx*t-dz*s)/det,r=(dz*u-dx*v)/det;
          if(q>=0 && r>=0 && q+r<=1) cover[j*nx+i]++;
        }
    }
  }
  paint(joined);
  expect(cover.some(n=>n>1)).toBe(false);
  let holes=0;
  for(let j=0;j<nz;j++) for(let i=0;i<nx;i++) {
    const d=waterEdge(x0+.053+i/4,z0+.137+j/4)-bankOverlap;
    if(Math.abs(d)>.05 && cover[j*nx+i]!==Number(d<0)) holes++;
  }
  expect(holes).toBe(0);
  const old=riverGeometry(basin);paint(old);
  expect(cover.filter(n=>n>1).length).toBeGreaterThan(400);
  expect(joined.attributes.position.getY(0)).toBeCloseTo(79.85);
  old.dispose();joined.dispose();planes[0].mesh.material.dispose();planes[0].dispose();field.dispose();
});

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
