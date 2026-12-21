import { expect, it } from 'vitest';
import type { CharacterView } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { CaneMotion } from './caneMotion';

const point=(x:number,z:number,y=0)=>({x,y,z});
function distance(x:number,z:number,a:Vec3,b:Vec3) {
  const dx=b.x-a.x, dz=b.z-a.z;
  const t=Math.min(1,Math.max(0,((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz||1)));
  return Math.hypot(x-a.x-dx*t,z-a.z-dz*t);
}

// Bound the entire mesh in the rendered frame, not just the tip or the
// unconstrained spring target. Every articulated shaft segment is linear;
// its widest ring plus the maximum knee bow bounds the interpolated span.
function check(field:CaneMotion,pos:Vec3,scarf:Vec3[],roll=false) {
  const data=field.offset.array;
  let min=Infinity;
  for(let i=0;i<data.length;i+=4) {
    const x=field.roots[i]+data[i], z=field.roots[i+2]+data[i+1];
    const reach=Math.max(.115,data[i+2])+1.1*data[i+3]+.12;
    min=Math.min(min, Math.hypot(x-pos.x,z-pos.z)-reach-(roll?.90:.70));
    for(let j=1;j<scarf.length;j++) min=Math.min(min,distance(x,z,scarf[j-1],scarf[j])-reach-.206);
  }
  expect(min).toBeGreaterThan(-.0001);
}

it('clears a walk, sprint, roll and abrupt reversal including the folded scarf at variable dt',()=>{
  const roots=[];
  for(let z=-9;z<=9;z++) for(let x=-5;x<=5;x++) roots.push(x,.4*x,z,.49);
  const field=new CaneMotion(new Float32Array(roots));
  let z=-5;
  for(const [anim,speed] of [['walk',3],['sprint',12],['dodge',-14],['sprint',11]] as const) {
    for(let frame=0;frame<21;frame++) {
      const dt=[1/120,1/60,1/30,0,.067][frame%5];
      z+=speed*dt;
      const pos=point(.17*Math.sin(z),z);
      const points=Array.from({length:27},(_,j)=>point(pos.x+.72*Math.sin(j*.17+z),z-j*.09*Math.sign(speed),1.44));
      field.update({pos,vel:point(0,speed),anim},{points,halfWidth:.106},dt);
      check(field,pos,points,anim==='dodge');
    }
  }
});

it('parts the exact centre on a zero-time Phase landing without sweeping across the gap',()=>{
  const field=new CaneMotion(new Float32Array([0,0,0,.75, 0,0,6,.5, 0,0,12,.65]));
  const player={pos:point(0,0),vel:point(0,0),anim:'idle' as CharacterView['anim']};
  field.update(player,undefined,0);
  check(field,player.pos,[]);
  const imprint=[point(0,0),point(0,-1)];
  player.pos.z=12;
  field.update(player,{points:imprint,halfWidth:.106},0);
  check(field,player.pos,imprint);
  expect([...field.offset.array.slice(4,6)]).toEqual([0,0]);
  expect(field.offset.getZ(1)).toBeCloseTo(1.9);
  const upload=field.offset.version;
  field.update(player,{points:imprint,halfWidth:.106},0);
  expect(field.offset.version).toBe(upload);
  const start=field.offset.getX(2);
  expect(start).toBeGreaterThan(.7);
  for(let i=0;i<45;i++) {
    const prev=field.offset.getX(2);
    field.update(undefined,undefined,1/60);
    expect(field.offset.getX(2)).toBeGreaterThanOrEqual(0);
    expect(field.offset.getX(2)).toBeLessThanOrEqual(prev);
  }
  expect(field.offset.getX(2)).toBe(0);
  expect(field.offset.getW(2)).toBe(1);
});
