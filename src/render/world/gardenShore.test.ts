import * as T from 'three';
import { expect, it } from 'vitest';
import { PhysicsWorld } from '../../core/physics';
import { box3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { TEMPLE_COURT_GROUND_ON } from '../../world/palaceGround';
import { HALL_FIRST_ON } from '../../world/journey/palace/hallIsFirst';
import { TEMPLE_COURT_ON } from '../../world/journey/palace/templeCourt';
import { GARDEN_PLAN as plan } from '../../world/journey/palace/gardenPlan';
import { palaceLift } from '../../world/journey/palace/graph';
import { tributaries } from './tributary';
import { Pond, stillWater } from './pond';
import { riverMeshes } from './pigment';
import { paddies } from './paddies';
import * as gardenArt from './gardenBundle';

function garden() {
  const switches=[TEMPLE_COURT_ON,TEMPLE_COURT_GROUND_ON,HALL_FIRST_ON];
  const saved=switches.map(s=>s.on);
  try {
    for(const s of switches) s.on=true;
    return buildJourney(1);
  } finally { switches.forEach((s,i)=>s.on=saved[i]); }
}

// Include the caps of rivers whose centres never enter the garden. Test the
// actual indexed triangles, not a second copy of the intended shoreline.
const x0=-57,x1=112,z0=833,z1=897, rate=8;
const nx=(x1-x0)*rate,nz=(z1-z0)*rate;
const X=(i:number)=>x0+(i+.37)/rate, Z=(j:number)=>z0+(j+.61)/rate;
function survey(ph:PhysicsWorld, surfaces:T.BufferGeometry[]) {
  const height=new Float32Array(nx*nz).fill(-Infinity);
  const faults:Record<string,{count:number;worst:number;at:string}>={};
  const fault=(kind:string,x:number,y:number,z:number,d:number)=>{
    const f=faults[kind]??={count:0,worst:-1,at:''}; f.count++;
    if(d>f.worst) { f.worst=d; f.at=[x,y,z].map(n=>n.toFixed(3)).join(','); }
  };
  for(const g of surfaces) {
    const p=g.attributes.position, index=g.index!;
    const vertices=Array.from({length:p.count},(_,i)=>new T.Vector3().fromBufferAttribute(p,i));
    const edges=new Map<string,[T.Vector3,T.Vector3]>();
    function edge(a:T.Vector3,b:T.Vector3) {
      const key=[a.toArray().join(','),b.toArray().join(',')].sort().join('/');
      if(!edges.delete(key)) edges.set(key,[a,b]);
    }
    for(let k=0;k<index.count;k+=3) {
      const a=vertices[index.getX(k)],b=vertices[index.getX(k+1)],c=vertices[index.getX(k+2)];
      const loX=Math.min(a.x,b.x,c.x),hiX=Math.max(a.x,b.x,c.x);
      const loZ=Math.min(a.z,b.z,c.z),hiZ=Math.max(a.z,b.z,c.z);
      if(loX>x1 || hiX<x0 || loZ>z1 || hiZ<z0) continue;
      const u=b.x-a.x,v=b.z-a.z,s=c.x-a.x,t=c.z-a.z,det=u*t-v*s;
      if(!det) continue;
      edge(a,b);edge(b,c);edge(c,a);
      for(let j=Math.max(0,Math.floor((loZ-z0)*rate));j<nz && Z(j)<=hiZ;j++)
        for(let i=Math.max(0,Math.floor((loX-x0)*rate));i<nx && X(i)<=hiX;i++) {
          const dx=X(i)-a.x,dz=Z(j)-a.z;
          const q=(dx*t-dz*s)/det,r=(dz*u-dx*v)/det;
          if(q<0 || r<0 || q+r>1) continue;
          const y=a.y+q*(b.y-a.y)+r*(c.y-a.y),h=j*nx+i;
          if(height[h]!==-Infinity && Math.abs(y-height[h])>.001) fault('stacked',X(i),y,Z(j),Math.abs(y-height[h]));
          height[h]=Math.max(height[h],y);
        }
    }
    for(const [a,b] of edges.values()) {
      const n=Math.max(1,Math.ceil(a.distanceTo(b)*rate));
      for(let k=0;k<=n;k++) {
        const {x,y,z}=new T.Vector3().lerpVectors(a,b,k/n);
        if(x<x0 || x>x1 || z<z0 || z>z1) continue;
        const gap=y-ph.terrainHeight(x,z);
        if(gap>.001 && !ph.querySolids(box3(x-.001,y-.001,z-.001,x+.001,y+.001,z+.001)).length)
          fault('unsupported',x,y,z,gap);
      }
    }
  }
  let wet=0;
  for(let j=0;j<nz;j++) for(let i=0;i<nx;i++) {
    const x=X(i),z=Z(j),y=height[j*nx+i],w=ph.waterAt(x,z);
    // Fragments buried behind the bank do not draw. waterAt also excludes
    // land at or above the waterline. Keep the sub-millimetre float tie dry.
    const depth=y-ph.terrainHeight(x,z);
    if(depth>.001) {
      wet++;
      if(depth>1.5) fault('deep',x,y,z,depth);
      if(!w) fault('no zone',x,y,z,depth);
      else if(Math.abs(w.surfaceY-y)>.001) fault('wrong height',x,y,z,Math.abs(w.surfaceY-y));
    } else if(w && w.depth>.001) fault('no surface',x,w.surfaceY,z,w.depth);
  }
  return {wet,faults};
}

it('grounds every garden water rim and draws every wet zone once at its physical height',()=>{
  const level=garden(), ph=new PhysicsWorld(level), field=new T.Texture();
  const {rivers,terrain}=level,plots=paddies(level),joins=tributaries(level);
  const pools=Pond.planes(rivers.filter(r=>stillWater(r)&&!plots.has(r)),field,rivers,ph.terrain,level.falls,gardenArt);
  const flow=rivers.flatMap(r=>stillWater(r)?[]:riverMeshes(r,field,level.backdrop,level.falls,[],undefined,undefined,joins.get(r)));
  const meshes=[...pools.flatMap(p=>p.strips.map(s=>s.mesh)),...flow];
  try {
    // The frozen lake is painted, walkable ground, deliberately NOT a
    // liquid zone. Check its own flat core, not unrelated ice elsewhere.
    const {lake,stream,shallow,border}=plan, lift=palaceLift(level);
    const {originX,originZ,cellSize,cols,paint}=terrain;
    let frozen=0;
    for(let i=0;i<terrain.heights.length;i++) {
      const x=originX+i%cols*cellSize,z=originZ+Math.floor(i/cols)*cellSize;
      if(Math.hypot((x-lake.x)/lake.rx,(z-lake.z)/lake.rz)>.72) continue;
      expect(paint?.[i]).toBe(5);
      expect(ph.terrainHeight(x,z)).toBeCloseTo(lake.ice+lift);
      expect(ph.waterAt(x,z)).toBeNull();
      frozen++;
    }
    expect(frozen).toBeGreaterThan(0);
    // A missing river record AND mesh must not make the comparison vacuous.
    for(const [x,z] of [stream.line[1],[stream.basin.x,stream.basin.z],border.line[2],
      [border.pool.x,border.pool.z],[shallow.x,shallow.z]])
      expect(ph.waterAt(x,z)?.surfaceY,`at ${x},${z}`).toBeCloseTo(stream.surface+lift);
    const result=survey(ph,meshes.map(m=>m.geometry));
    expect(result.wet).toBeGreaterThan(10000);
    expect(result.faults).toEqual({});
  } finally {
    for(const m of meshes) {m.geometry.dispose();m.material.dispose();}
    for(const p of pools) p.dispose();
    field.dispose();
  }
},120000);
