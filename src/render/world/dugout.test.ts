import { expect, it } from 'vitest';
import { box3 } from '../../core/math';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { driftFoot, dugoutLights, dugoutStone, shoulder } from './dugout';

it('lights the find independently of the graveyard offerings',()=>{
  const field=new Heightfield(terrainFromFn(-74,638,2,16,11,()=>66.5));
  const marker={kind:'routeMarker',id:1,yaw:0,scale:1,seed:1,pos:{x:-68.6,y:66.5,z:646.6},tag:'mourners-candle'} as const;
  expect(dugoutLights([marker],field)).toBeUndefined();
  const pair=[646.6,649.6].map((z,i)=>({...marker,id:i+2,tag:'dugout-candle',pos:{...marker.pos,z}}));
  const {lights,bases}=dugoutLights([marker,...pair],field)!;
  expect(lights.count).toBe(2);
  bases.computeBoundingBox();
  expect(bases.boundingBox!.max.y).toBeCloseTo(66.9);
  for(const [i,{pos}] of pair.entries()) {
    const xyz=lights.instanceMatrix.array.slice(i*16+12,i*16+15);
    expect(xyz).toEqual(Float32Array.of(pos.x,pos.y+.47,pos.z));
  }
  bases.dispose();lights.material.dispose();lights.geometry.dispose();lights.dispose();
});

it('rolls the shoulders on D5’s boulders, not on ordinary landing rocks',()=>{
  const s={id:20,leg:4,material:'rock',shape:'cylinder',tag:'outcrop',slideTop:true,
    box:box3(-42,65,651.25,-40.5,67,652.75)} as const;
  expect(dugoutStone(s)).toBe(true);
  expect(dugoutStone({...s,tag:'rock'})).toBe(false);
  expect(dugoutStone({...s,box:box3(10,65,651,11.5,67,652.5)})).toBe(false);
  for(const [radius,h] of [[.45,1.05],[.75,1.6],[.7,2.05]]) {
    const g=shoulder(radius,h,s.id),p=g.attributes.position;
    let top=-Infinity,rim=-Infinity,low=Infinity;
    for(let i=0;i<p.count;i++) {
      const d=Math.hypot(p.getX(i),p.getZ(i));
      expect(d).toBeLessThan(radius+.10);
      top=Math.max(top,p.getY(i));
      if(d>.76*radius && p.getY(i)>.79*h) {
        rim=Math.max(rim,p.getY(i));low=Math.min(low,p.getY(i));
      }
    }
    expect(top).toBeCloseTo(h);
    expect(rim-low).toBeGreaterThan(.05);
    g.dispose();
  }
});

it('banks snow and rubble only along the wall foot, leaving the gap, fight and find free',()=>{
  const ground=new Heightfield(terrainFromFn(-74,638,2,16,11,(x,z)=>
    x>=-70 && ((x<=-56 && z>=642 && z<=654) || (z>=646 && z<=650)) ? 66.5 : 79));
  const g=driftFoot(ground),p=g.attributes.position;
  let rock=0,snow=0;
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i),h=p.getY(i)-66.5,z=p.getZ(i);
    const gap=Math.abs(z-648)-2;
    const corner=Math.hypot(Math.max(0,-56-x),Math.max(0,-gap));
    const wall=Math.min(x+70,z-642,654-z,corner);
    if(h>.44 || wall>.8 || (x< -69 && Math.abs(z-648)<1.5) || (x> -56.8 && z>646.8 && z<649.2))
      throw Error(`outside the foot at ${x}, ${h}, ${z}`);
    if(h>.2) { if(g.attributes.color.getX(i)>.5) snow++; else rock++; }
  }
  expect(rock).toBeGreaterThan(50);
  expect(snow).toBeGreaterThan(50);
  expect(g.index!.count/3).toBeLessThan(15_000);
  g.dispose();
});
