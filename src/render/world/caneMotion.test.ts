import { expect, it } from 'vitest';
import type { CharacterView } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { Vector4 } from 'three';
import { CaneMotion, hunterSight } from './caneMotion';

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

it('parts only at a white hunter’s actual feet from the burst to the cut, then settles',()=>{
  const field=new CaneMotion(new Float32Array([0,0,0,.75, 0,0,1.51,.8, 0,0,3,.6, 0,0,6,.8]));
  const arrival={pos:point(0,0),ninjaClass:'phantom' as const,snowAssassin:true,strikeAim:{pos:point(0,6),yaw:0}};
  const eye=point(0,-10);
  for(const actor of [{...arrival,strikeAim:undefined},{...arrival,shadow:true},{...arrival,summonedBy:0},
    {...arrival,snowAssassin:false},{...arrival,ninjaClass:undefined}]) {
    field.update(undefined,undefined,1/60,[actor],eye);
    expect(field.offset.version).toBe(0); expect(field.powder.version).toBe(0);
  }
  field.update(undefined,undefined,0,[arrival],eye);
  expect(field.offset.getX(0)).toBeGreaterThan(1.3);
  expect(field.powder.getX(0)).toBe(0); // paused
  field.update(undefined,undefined,1/60,[arrival],eye);
  expect(field.powder.getX(0)).toBeGreaterThan(0);
  for(let i=1;i<=3;i++) expect(field.offset.getX(i)).toBe(0);
  for(let frame=0;frame<48;frame++) {
    if(frame>=30) arrival.pos.z=3;
    field.update(undefined,undefined,1/60,[arrival],eye);
    expect(field.offset.getX(frame<30?0:2)).toBeGreaterThan(1.3);
    expect(field.offset.getX(3)).toBe(0);expect(field.powder.getX(3)).toBe(0);
  }
  for(let i=0;i<105;i++)field.update(undefined,undefined,1/60);
  for(let i=0;i<4;i++) {
    expect(field.powder.getX(i)).toBe(0); expect(field.offset.getX(i)).toBe(0);
    expect(field.offset.getW(i)).toBe(1);
  }
});

it('keeps even close roots behind the arriving body still and snowy',()=>{
  const field=new CaneMotion(new Float32Array([0,0,-.55,.62, 0,0,.55,.62]));
  const hunter={pos:point(0,0),ninjaClass:'phantom' as const,snowAssassin:true,strikeAim:{pos:point(0,4),yaw:0}};
  field.update(undefined,undefined,.1,[hunter],point(0,-8));
  expect(field.powder.getX(0)).toBeGreaterThan(0);
  expect(field.powder.getX(1)).toBe(0);
  expect([...field.offset.array.slice(4)]).toEqual([0,0,Math.fround(1.9),1]);
});

it('opens on the visible chest over a tenth of a second and closes on interruption',()=>{
  const rays=Array.from({length:3},()=>new Vector4()),eye=point(0,0);
  const actor={pos:point(6,8),ninjaClass:'phantom',snowAssassin:true,anim:'portal',animProgress:.1,
    strikeAim:{pos:point(-3,1),yaw:0},presence:.1} as CharacterView;
  expect(hunterSight(rays,eye,[actor])).toBe(1);
  expect(rays[0].toArray()).toEqual([.6,.8,10,.5]);
  expect(hunterSight(rays,eye,[{...actor,anim:'windup',animProgress:.2}])).toBe(1);
  expect(rays[0].w).toBe(1);
  const leap={...actor,anim:'leapStrike' as const,animProgress:0,pos:point(0,8)};
  expect(hunterSight(rays,eye,[leap,leap,leap,leap])).toBe(3);
  expect(rays[0].toArray()).toEqual([0,1,8,1]);
  expect(hunterSight(rays,eye,[{...actor,presence:0},{...actor,strikeAim:undefined},
    {...actor,pos:point(0,18)},{...actor,shadow:true}])).toBe(0);
});

it('keeps the runner and scarf clear between two strikes without repeated snowfall when paused',()=>{
  const field=new CaneMotion(new Float32Array([0,0,0,.78, .75,0,.32,.8]));
  const hero={pos:point(0,0),vel:point(0,10),anim:'sprint' as const};
  const points=[hero.pos,point(.1,-1)];
  const actors=[-.7,.7].map(x=>({pos:point(x,0),snowAssassin:true,ninjaClass:'phantom' as const,
    strikeAim:{pos:point(0,5),yaw:0}}));
  for(let j=0;j<60;j++) {
    field.update(hero,{points,halfWidth:.085},1/60,actors,point(0,-5));
    check(field,hero.pos,points);
  }
  expect(field.powder.getX(0)).toBeCloseTo(.8);
  const version=field.powder.version;
  field.update(hero,{points,halfWidth:.085},0,actors,point(0,-5));
  expect(field.powder.version).toBe(version);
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
