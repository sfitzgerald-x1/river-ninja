import { it, expect } from 'vitest';
import * as T from 'three';
import type { Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { townGeometry, townParts, townPiece, townWall } from './townWall';

function slab(tag:string, a:number, b:number, c:number, d:number, e:number, f:number):Solid {
  return {tag,id:1,leg:2,material:'stone',box:box3(a,b,c,d,e,f)};
}
const head=slab('town-gate-head',-38.9,28.5,135.5,-37.9,32.7,139.5);
const sill=slab('town-wall',-39.2,19,135.5,-37.9,23.45,139.5);
const grate=slab('town-grate',-49.9,19,146.5,-37.9,32.7,147.5);
function fixture(parts:Solid[]) {
  const mesh=new T.Mesh(townGeometry(parts),new T.MeshBasicMaterial({side:T.DoubleSide}));
  return {
    hit(x:number,y:number,z:number,dx=1,dy=0,dz=0) {
      return new T.Raycaster(new T.Vector3(x,y,z),new T.Vector3(dx,dy,dz)).intersectObject(mesh)[0]?.point;
    },
    dispose(){mesh.geometry.dispose();mesh.material.dispose()},
    mesh,
  };
}
it('keeps the door sweep clear but closes the former daylight under the bridge',()=>{
  const t=fixture([head,sill]);
  for(const z of [135.501,136,137.5,139,139.499]) {
    for(const y of [19.01,20,21.2,22,22.89,23.42,23.449]) {
      expect(t.hit(-42,y,z).x).toBeCloseTo(sill.box.min.x,4);
      expect(t.hit(-36,y,z,-1).x).toBeCloseTo(sill.box.max.x,4);
    }
    for(const y of [23.9,25.7,28.49])expect(t.hit(-42,y,z)).toBeUndefined();
    expect(t.hit(-38.4,24,z,0,1).y).toBeCloseTo(28.5,4);
  }
  t.dispose();
});
it('leaves narrow openings in the grate, behind solid cheeks and beneath the tiled head',()=>{
  const t=fixture([grate]);
  let solid=0, openings=0;
  for(let i=0;i<100;i++) {
    const x=-48.9+(i+.5)/10;
    if(t.hit(x,21.5,142,0,0,1))solid++;else openings++;
    expect(t.hit(x,29,142,0,0,1)).toBeDefined();
  }
  expect(solid).toBeGreaterThan(20);
  expect(openings).toBeGreaterThan(50);
  t.dispose();
});
it('draws one watch with a pitched roof from three shuffled slide-off slabs',()=>{
  const piece=(a:number,b:number)=>slab('town-tower',a,19,-1.8,b,35.2,1.8);
  const t=fixture([piece(.6,1.8),piece(-1.8,-.6),piece(-.6,.6)]);
  const one=fixture([piece(-1.8,1.8)]);
  expect(t.mesh.geometry.index!.count).toBe(one.mesh.geometry.index!.count);
  expect(t.hit(-5,23,0).x).toBeCloseTo(-1.8,4);
  expect(t.hit(0,40,0,0,-1).y-t.hit(0,40,1.7,0,-1).y).toBeGreaterThan(.75);
  expect(t.mesh.geometry.index!.count/3).toBeLessThan(4800);
  t.dispose();one.dispose();
});
it('carries the ramp to the arch and back to the gate sill; the four lamp caps follow their own solids',()=>{
  const y=(x:number)=>x<-52?22.5+(x+58)*1.4/6:x<-40?23.9+.55*Math.sin(Math.PI*(x+52)/12):23.9;
  const span=[slab('town-bridge-deck',-58,22,135.5,-52,23.9,139.5),slab('town-bridge-deck',-40,23.45,135.5,-33,23.9,139.5)];
  for(const x of [-52,-43.5])for(const z of [135.72,139.28])span.push(slab('town-bridge-lamp',x-.22,y(x),z-.22,x+.22,y(x)+2.545,z+.22));
  const neighbour=slab('bridge-step',-28,20,135.5,-27,22,139.5);
  const step=slab('bridge-step',-33,21,135.5,-32,23.5,139.5);
  const parts=townParts([...span,neighbour,step]);
  expect(parts).not.toContain(neighbour);expect(parts).toContain(step);
  const t=fixture(parts);
  for(let x=-57.875;x<-33;x+=.25)for(const z of [136,137.5,139]) {
    expect(t.hit(x,28,z,0,-1).y).toBeCloseTo(y(x),2);
  }
  for(const x of [-52,-43.5])for(const z of [135.72,139.28])expect(t.hit(x,28,z,0,-1).y).toBeCloseTo(y(x)+2.545,4);
  expect(t.hit(-32.87,28,138,0,-1).y).toBeCloseTo(23.5,4);
  t.dispose();
});

it('does not take over gate leaves, trial hillside or unrelated structures',()=>{
  for(const tag of ['town-gate-bar','town-hillside','bridge','bridge-step','wall','tower'])expect(townPiece({...sill,tag})).toBe(false);
  expect(townWall([{...head,leg:4}])).toBeUndefined();
});
