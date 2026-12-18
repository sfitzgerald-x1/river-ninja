import * as T from 'three';
import { expect, it } from 'vitest';
import type { Fall, River } from '../../core/contract';
import { riverSample } from '../../core/physics';
import { waterfall } from './falls';
import { riverMeshes } from './pigment';
import { makeTestLevel } from '../../core/testLevel';
import { riverGeometry } from './river';

const fall:Fall={lip:{x:-12,y:20,z:-56},foot:{x:-11.4,y:8,z:-57.4},dir:{x:-.486,z:-.874},halfWidth:5,drop:12};
const course=(pts:number[][],flow=1.4):River=>({points:pts.map(([x,,y])=>({x,y})),widths:pts.map(()=>10),surfaceY:pts.map(p=>p[1]),flow});

it('keeps every surface triangle within the wet reach and under 10° even with the original pond spill step',()=>{
  const ring=Array.from({length:33},(_,i)=>[13*Math.cos(i*Math.PI/16),20,13*Math.sin(i*Math.PI/16)]);
  for(const river of [course(ring,0),course([[12,20.5,-20],[-2,20,-38],[-12,20,-56],[-11.4,8,-57.4],[0,7,-78],[19,6,-105]]),
    course([[3,4,0],[0,3.5,12],[7,3,13],[7,3,16]]),course([[0,0,0],[0,.1,2],[0,22,2],[0,22,5]])]) {
    const g=riverGeometry(river), pos=g.attributes.position, index=g.index!;
    const tri=new T.Triangle(), p=new T.Vector3();
    expect(index.count).toBeGreaterThan(0);
    for(let i=0;i<index.count;i+=3) {
      tri.a.fromBufferAttribute(pos,index.getX(i)); tri.b.fromBufferAttribute(pos,index.getX(i+1)); tri.c.fromBufferAttribute(pos,index.getX(i+2));
      const angle=Math.acos(Math.min(1,Math.abs(tri.getNormal(p).y)))*180/Math.PI;
      expect(angle).toBeLessThanOrEqual(10.001);
      tri.getMidpoint(p);
      const s=riverSample(river,p.x,p.z)!;
      expect(s.dist).toBeLessThanOrEqual(s.halfWidth+.0001);
      expect(Math.max(tri.a.y,tri.b.y,tri.c.y)-Math.min(tri.a.y,tri.b.y,tri.c.y)).toBeLessThanOrEqual(1.001);
    }
    g.dispose();
  }
});

it('never infers a cascade from a steep reach, even a short height jump',()=>{
  for(const rise of [.18,1,30]) {
    const g=riverGeometry(course([[0,0,0],[1,rise,0]]));
    expect(g.index!.count).toBe(0);g.dispose();
  }
});

it.each([2,5])('draws the full %i m half-span with foam and wash on unequal reach widths',halfWidth=>{
  const field=new T.Texture(), b=makeTestLevel().backdrop;
  const f:Fall={lip:{x:0,y:9,z:0},foot:{x:0,y:1,z:1.5},dir:{x:0,z:1},drop:8,halfWidth};
  const upper={...course([[0,9,-28],[0,9,-7]]),widths:[4,12]};
  const lower={...course([[0,1,9.5],[0,1,32]]),widths:[11,4]};
  const [head]=riverMeshes(upper,field,b,[f]), [pool]=riverMeshes(lower,field,b,[f]);
  const [sheet,mist]=waterfall(f,field,[upper,lower]);
  const p=sheet.geometry.attributes.position;
  for(let j=0;j<4;j++) {
    expect(p.getX(j)).toBeCloseTo(halfWidth,5);
    expect(p.getX(p.count-4+j)).toBeCloseTo(-halfWidth,5);
  }
  for(let i=0;i<p.count;i+=4) expect(Math.hypot(p.getX(i),p.getZ(i)+7)).toBeLessThan(6);
  expect(head.material.defines.CREST).toBe(true);
  expect(pool.material.defines.PLUNGE).toBe(true);
  expect(pool.material.uniforms.span.value).toBe(halfWidth);
  for(const m of [head,pool,sheet,mist]) {m.geometry.dispose();m.material.dispose();} field.dispose();
});

it('draws only explicit curtains, plumb below the lip, with spray at the authored foot',()=>{
  const field=new T.Texture();
  const [sheet,spray]=waterfall(fall,field);
  expect(sheet.name).toBe('waterfall-ribbon'); expect(spray.name).toBe('waterfall-spray');
  const p=sheet.geometry.attributes.position;
  for(let i=2;i<p.count;i+=4) {
    expect(p.getX(i)).toBe(p.getX(i+1));expect(p.getZ(i)).toBe(p.getZ(i+1));
    expect(p.getY(i)).toBeGreaterThan(19);expect(p.getY(i+1)).toBeLessThan(8);
  }
  expect(spray.geometry.boundingSphere!.center.y).toBe(8);
  expect(waterfall({...fall,foot:{x:14,y:8,z:-57.4}},field)).toHaveLength(0);
  for(const m of [sheet,spray]) {m.geometry.dispose();m.material.dispose();} field.dispose();
});
