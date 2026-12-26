import { it, expect } from 'vitest';
import * as T from 'three';
import type { Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { SUMMER_TOWN as town, TOWN_TOWERS, townRuns } from '../../world/journey/summerTown';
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
it.each([
  ['main',town.main,town.top,'main-south'],
  ['exit',town.exit,townRuns().find(r=>r.key==='exit-north')!.top,'exit-north'],
  ['exit with lower village watch',town.exit,town.top,'exit-north'],
] as const)('%s: centres the gate over the sweep and clears the rendered watch at every height',(_,door,top,key)=>{
  const {x,z0,z1,head}=door, mid=(z0+z1)/2;
  const watch=TOWN_TOWERS.find(t=>t.key===key)!, r=town.towerSide/2;
  const watchTop=(top===town.top ? town.top : watch.top)+town.towerOver;
  const tower=townGeometry([slab('town-tower',watch.x-r,19,watch.z-r,watch.x+r,watchTop,watch.z+r)]);
  const lintel=slab('town-gate-head',x-.5,head,z0,x+.5,top,z1);
  // The return wall of the second gate puts its lanterns on the +X side.
  const back=door===town.exit ? [slab('town-wall',town.river.west,19,town.river.z-.5,x+.5,top,town.river.z+.5)] : [];
  const gate=fixture([lintel,...back]);
  // Use the actual drawn quads, including the watch's projecting deck,
  // roof, lanterns and railings. Allow shared edges, but no penetration.
  function bounds(g:T.BufferGeometry) {
    const p=g.attributes.position,out:T.Box3[]=[];
    for(let i=0;i<p.count;i+=4) {
      const b=new T.Box3();
      for(let j=i;j<i+4;j++)b.expandByPoint(new T.Vector3().fromBufferAttribute(p,j));
      out.push(b);
    }
    return out;
  }
  const onlyGate=townGeometry([lintel]);
  const faces=bounds(gate.mesh.geometry).slice(0,onlyGate.attributes.position.count/4), body=bounds(tower);
  onlyGate.dispose();
  const posts=faces.filter(f=>f.min.y<head-1);
  expect(posts.length).toBeGreaterThan(0);
  expect(posts.every(f=>door===town.exit ? f.min.x>x : f.max.x<x)).toBe(true);
  const overlap=faces.find(f=>{
    const envelope=new T.Box3();
    for(const b of body)if(f.min.y<b.max.y-.0001 && f.max.y>b.min.y+.0001)envelope.union(b);
    return f.min.x<envelope.max.x-.0001 && f.max.x>envelope.min.x+.0001 &&
      f.min.z<envelope.max.z-.0001 && f.max.z>envelope.min.z+.0001;
  });
  expect(overlap).toBeUndefined();
  for(const [part,y] of [['beam',head+.08],['gable',head+1.3],['roof',head+2.56]] as const) {
    const section=faces.filter(b=>b.min.y<=y && b.max.y>=y && (part!=='beam' || (b.min.x<x && b.max.x>x)));
    const left=mid-Math.min(...section.map(b=>b.min.z)),right=Math.max(...section.map(b=>b.max.z))-mid;
    expect(left,part).toBeGreaterThan(1.5);
    expect(right,part).toBeCloseTo(left,4);
  }
  for(const z of [z0+.001,mid,z1-.001]) {
    expect(gate.hit(x-4,head-.01,z)).toBeUndefined();
    expect(gate.hit(x,head-2,z,0,1).y).toBeCloseTo(head,4);
  }
  gate.dispose();tower.dispose();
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

it('does not take over gate leaves or unrelated structures',()=>{
  for(const tag of ['town-gate-bar','bridge','bridge-step','wall','tower'])expect(townPiece({...sill,tag})).toBe(false);
  expect(townWall([{...head,leg:4}])).toBeUndefined();
});

/** Upright drawn quads of `t` that lie in one plane and overlap: their shared area in m2, by plane and height. */
function doubled(t:ReturnType<typeof fixture>) {
  const p=t.mesh.geometry.attributes.position,sides:{k:0|2;at:number;u0:number;u1:number;y0:number;y1:number}[]=[];
  for(let i=0;i<p.count;i+=4) {
    const b=new T.Box3();
    for(let j=i;j<i+4;j++)b.expandByPoint(new T.Vector3().fromBufferAttribute(p,j));
    const s=b.getSize(new T.Vector3());
    if(s.y<.02) continue;
    if(s.z<.0005 && s.x>.02) sides.push({k:2,at:b.min.z,u0:b.min.x,u1:b.max.x,y0:b.min.y,y1:b.max.y});
    if(s.x<.0005 && s.z>.02) sides.push({k:0,at:b.min.x,u0:b.min.z,u1:b.max.z,y0:b.min.y,y1:b.max.y});
  }
  const where=new Map<string,number>();
  sides.forEach((a,i)=>{for(const b of sides.slice(i+1)) if(a.k===b.k && Math.abs(a.at-b.at)<.005) {
    const area=Math.max(0,Math.min(a.u1,b.u1)-Math.max(a.u0,b.u0))*Math.max(0,Math.min(a.y1,b.y1)-Math.max(a.y0,b.y0));
    if(area>.0005) {const key=`${a.k?'z':'x'} ${a.at.toFixed(2)}, y ${Math.max(a.y0,b.y0).toFixed(1)}`;where.set(key,(where.get(key)??0)+area);}
  }});
  return where;
}
// (the user, 2026-12-26: a flickering strip in the stones beside the way out)
it.each([
  ['the way out',town.exit,'exit-north','exit-north','z0',23.6],
  ['the main gate',town.main,'main-south','river-1','z1',23],
] as const)('%s: wall and tower never draw the same stones twice in the plane of the gateway; no hole in it either',(_,door,tower,wall,side,floor)=>{
  const watch=TOWN_TOWERS.find(t=>t.key===tower)!,r=town.towerSide/2,top=townRuns().find(q=>q.key===wall)!.top;
  const z=door===town.exit?town.exit.z1:town.main.z0, out=door===town.exit?1:-1;
  const slabs=[0,1,2].map(k=>slab('town-tower',watch.x-r+1.2*k,19,watch.z-r,watch.x-r+1.2*(k+1),watch.top+town.towerOver,watch.z+r));
  const run=slab('town-wall',door.x-.5,19,side==='z0'?z:z-9,door.x+.5,top,side==='z0'?z+6:z);
  const t=fixture([run,...slabs]);
  const twice=doubled(t);
  const here=[...twice].filter(([k])=>k.startsWith(`z ${z.toFixed(2)},`)).reduce((sum,[,v])=>sum+v,0);
  // (14.2 and 12.0 m2 before. What may stay: the watch's own 1.4 cm of stone, all round, behind its beam)
  expect(here,JSON.stringify([...twice])).toBeLessThan(.06);
  // seen from the gateway: stones in that plane from the ground up to the wall's top or the tower's timber
  for(const x of [door.x-1.7,door.x-.45,door.x,door.x+.45,door.x+1.7]) for(let y=floor;y<29;y+=.5)
    expect(t.hit(x,y,z-out,0,0,out)?.z,`(${x}, ${y})`).toBeCloseTo(z,3);
  for(const y of [31.2,32]) if(y<top-.3) expect(t.hit(door.x,y,z-out*3,0,0,out)).toBeDefined();
  t.dispose();
});
