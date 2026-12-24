import { expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { Heightfield } from '../../core/terrain';
import { buildJourney } from '../../world/ascent/journey';
import { GARDEN_PLAN as p, type Rect } from '../../world/journey/palace/gardenPlan';
import { gardenPaths } from '../../world/journey/palace/gardenParts';
import { palaceLift } from '../../world/journey/palace/graph';
import { TEMPLE_COURT_ON } from '../../world/journey/palace/templeCourt';
import { TEMPLE_COURT_GROUND_ON } from '../../world/palaceGround';
import { cherryMoss } from './cherryMoss';
import { cherryWalk, drawWalk } from './cherryWalk';
import { Forms } from './forms';
import { gardenSeasons, gardenWeight } from './gardenSeasons';

function draw(level:Level) {
  const low=new Forms();
  cherryMoss(level,new Heightfield(level.terrain),low);
  return low.geometry();
}

it('fits the lifted spring court, leaving travel lanes and climbing faces clear',()=>{
  const saved=[TEMPLE_COURT_ON.on,TEMPLE_COURT_GROUND_ON.on];
  let level:Level;
  try {
    TEMPLE_COURT_ON.on=TEMPLE_COURT_GROUND_ON.on=true;
    level=buildJourney(1);
  } finally {
    [TEMPLE_COURT_ON.on,TEMPLE_COURT_GROUND_ON.on]=saved;
  }
  const lift=palaceLift(level),ground=new Heightfield(level.terrain),field=gardenSeasons(level)!;
  const members=cherryWalk(level.solids)!,tally={deck:0,step:0,rail:0,pier:0,ledge:0};
  let wood=0,lamps=0,error=0;
  for(const [solid,member] of members) {
    const f=new Forms();drawWalk(f,member);
    const g=f.geometry(),{kind,box:{min:a,max:b}}=member;
    g.computeBoundingBox();
    const {min,max}=g.boundingBox!;
    expect(g.attributes.position.array.every(Number.isFinite)).toBe(true);
    error=Math.max(error,Math.abs(max.y-solid.box.max.y));
    // A lamp hangs beyond the face of a rail, never beyond its ends.
    if(!member.lamp||b.x-a.x>b.z-a.z) error=Math.max(error,Math.abs(a.x-min.x),Math.abs(b.x-max.x));
    if(!member.lamp||b.z-a.z>b.x-a.x) error=Math.max(error,Math.abs(a.z-min.z),Math.abs(b.z-max.z));
    if(kind==='deck') expect(min.y).toBeGreaterThanOrEqual(a.y-.15);
    if(member.lamp) lamps++;
    tally[kind]++;wood+=g.index!.count/3;g.dispose();
  }
  console.log('Cherry walk',tally,{wood,lamps,error});
  expect(tally.deck).toBe(p.walk.decks.length);
  expect(tally.step).toBe(36);
  expect(tally.rail).toBeGreaterThan(12);
  expect(tally.pier).toBeGreaterThan(0);
  expect(tally.ledge).toBe(tally.pier);
  expect(lamps).toBe(12);
  expect(error).toBeLessThan(.15);
  expect(wood).toBeLessThan(28000);
  const geometry=draw(level),pos=geometry.attributes.position,triangles=geometry.index!.count/3;
  const solid=level.solids.filter(s=>s.tag==='cherry-walk-pier'||s.tag?.startsWith('garden-tree')||s.tag==='garden-rock');
  const lanes=gardenPaths().flatMap(({points,width})=>points.slice(1).map(([x,z],i)=>{
    const [u,v]=points[i];
    return {u,v,dx:x-u,dz:z-v,r:width/2};
  }));
  let high=-Infinity,low=Infinity,under=0,stairs=0,shore=0,piers=0;
  for(let i=0;i<pos.count;i++) {
    const x=pos.getX(i),z=pos.getZ(i),h=pos.getY(i)-ground.height(x,z);
    low=Math.min(low,h);high=Math.max(high,h);
    const near=(b:Rect,d=0)=>x>b.x0-d&&x<b.x1+d&&z>b.z0-d&&z<b.z1+d;
    if(gardenWeight(field,x,z,2)<.99||near(p.open)||near(p.avenue)||near(p.duel)) throw Error('outside safe spring ground');
    for(const {rect} of p.walk.stairs) {
      if(near(rect)) throw Error('on stairs');
      if(near(rect,2)) stairs++;
    }
    if(p.walk.decks.some(b=>near(b))) under++;
    const o=p.shallow,dist=Math.hypot((x-o.x)/o.rx,(z-o.z)/o.rz);
    if(dist<1.1) throw Error('on shore');
    if(dist<1.9) shore++;
    for(const {box:{min,max},tag} of solid) {
      const gap=Math.max(min.x-x,x-max.x,min.z-z,z-max.z);
      if(gap<.3) throw Error('against '+tag);
      if(tag==='cherry-walk-pier'&&gap<1.5) piers++;
    }
    for(const {u,v,dx,dz,r} of lanes) {
      if(Math.abs(x-u)>r+Math.abs(dx)||Math.abs(z-v)>r+Math.abs(dz)) continue;
      const t=Math.max(0,Math.min(1,((x-u)*dx+(z-v)*dz)/(dx*dx+dz*dz)));
      if(Math.hypot(x-u-t*dx,z-v-t*dz)<r) throw Error('on path');
    }
  }
  console.log({lift,triangles,vertices:pos.count,low,high,under,stairs,shore,piers});
  expect(lift).toBeGreaterThan(0);
  expect(triangles).toBeLessThan(6500);
  expect(Math.min(under,stairs,shore,piers)).toBeGreaterThan(0);
  expect(low).toBeLessThan(0);
  expect(high).toBeLessThanOrEqual(.37);
  const repeat=draw(level);
  expect(repeat.attributes.position.array).toEqual(pos.array);
  const bare=draw({...level,solids:level.solids.filter(s=>!s.tag?.startsWith('cherry-walk'))});
  expect(bare.attributes.position.count).toBe(0);
  bare.dispose();repeat.dispose();geometry.dispose();field.texture.dispose();
},120000);
