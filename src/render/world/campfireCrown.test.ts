import * as T from 'three';
import { describe, expect, it } from 'vitest';
import { Forest, cultivar, type Sapling } from './nature';
import { Stem } from './stems';
import { sprig } from './sprig';
import { reduceCrown, crownShadow } from './crown';
import { campfireCherry } from './campfireCherry';
import { Heightfield, terrainFromFn } from '../../core/terrain';

// The played seed-1 clearing, not a sphere standing in for the blossom cards.
// The same cultivar untagged is the old crown and a regression for other trees.
const root=new T.Vector3(-53,6,-134), fire=new T.Vector3(-58.6,0,-139.2);
function fixture(tag?:string,glade=false) {
  const seed=53393,scale=2.3,yaw=2.356;
  const stem=new Stem({id:1,tag:'trunk',material:'wood',shape:'cylinder',
    box:{min:{x:-54.35,y:5.4,z:-135.35},max:{x:-51.65,y:12,z:-132.65}}},true);
  stem.bark=2;stem.grow(seed,root.y,yaw,scale,tag);
  const matrix=new T.Matrix4().makeRotationY(yaw).scale(new T.Vector3(scale,scale,scale)).setPosition(root);
  const tree:Sapling={kind:'blossom',matrix,seed,stem,tag,glade};
  const key=cultivar('blossom',seed,8.6*scale),{leaf,branch}=sprig(731+Number(key.at(-1)),true);
  const parts=[{geometry:branch,material:new T.MeshLambertMaterial()},
    {geometry:leaf,material:new T.MeshLambertMaterial({alphaTest:.33})}].map(part=>{
    const reduced=reduceCrown(part.geometry,!!part.material.alphaTest);
    return {...part,reduced,shadow:crownShadow(reduced)};
  });
  const forest=new Forest([tree],{variants:new Map([[key,parts]]),dispose(){}});
  const placements:{geometry:T.BufferGeometry;matrix:T.Matrix4;leaf:boolean}[]=[];
  forest.reflect((mesh,rows)=>{for(const matrix of rows) placements.push({geometry:mesh.geometry,matrix,leaf:!!(mesh.material as T.Material).alphaTest});});
  return {forest,tree,parts,placements,dispose(){
    for(const mesh of forest.meshes)mesh.dispose();
    for(const p of parts){p.geometry.dispose();p.reduced.dispose();p.shadow.dispose();p.material.dispose();}
  }};
}

function bounds(placements:ReturnType<typeof fixture>['placements']) {
  const box=new T.Box3(),point=new T.Vector3();let radius=0;
  for(const {geometry,matrix} of placements) {
    const p=geometry.attributes.position;
    for(let i=0;i<p.count;i++) {
      point.fromBufferAttribute(p,i).applyMatrix4(matrix);box.expandByPoint(point);
      radius=Math.max(radius,Math.hypot(point.x-root.x,point.z-root.z));
    }
  }
  return {box,radius,size:box.getSize(new T.Vector3())};
}

// Checking projected triangle interiors catches a leaf whose three vertices
// miss the hearth but whose centre covers it. Test the moving LOD as well.
function fireClearance(geometry:T.BufferGeometry,matrix:T.Matrix4,blend=0) {
  const p=geometry.attributes.position,target=geometry.attributes.crownTarget,index=geometry.index!;
  const a=new T.Vector3(),b=a.clone(),c=a.clone(),far=a.clone(),closest=a.clone();
  const tri=new T.Triangle(a,b,c);let clear=Infinity;
  for(let i=0;i<index.count;i+=3) {
    for(const [j,q] of [a,b,c].entries()) {
      const k=index.getX(i+j);q.fromBufferAttribute(p,k);
      if(target)q.lerp(far.fromBufferAttribute(target,k),blend);
      q.applyMatrix4(matrix);q.y=0;
    }
    tri.closestPointToPoint(fire,closest);clear=Math.min(clear,closest.distanceTo(fire));
  }
  return clear;
}

// The convex hull of both endpoint triangles encloses the entire morph,
// so a clear hull proves every intermediate pose, not just sampled frames.
function sweptFireClearance(geometry:T.BufferGeometry,matrix:T.Matrix4) {
  const {position,crownTarget}=geometry.attributes,index=geometry.index!;
  const point=new T.Vector3();let clear=Infinity;
  type P={x:number;z:number};
  const cross=(a:P,b:P,c:P)=>(b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x);
  for(let i=0;i<index.count;i+=3) {
    const points:P[]=[];
    for(const p of [position,crownTarget]) for(let j=0;j<3;j++) {
      point.fromBufferAttribute(p,index.getX(i+j)).applyMatrix4(matrix);
      points.push({x:point.x,z:point.z});
    }
    points.sort((a,b)=>a.x-b.x||a.z-b.z);
    const hull:P[]=[];
    for(const p of points) {
      while(hull.length>1 && cross(hull.at(-2)!,hull.at(-1)!,p)<=0)hull.pop();
      hull.push(p);
    }
    const lower=hull.length;
    for(let j=points.length-2;j>=0;j--) {
      const p=points[j];
      while(hull.length>lower && cross(hull.at(-2)!,hull.at(-1)!,p)<=0)hull.pop();
      hull.push(p);
    }
    hull.pop();
    let inside=hull.length>=3,distance=Infinity;
    for(let j=0;j<hull.length;j++) {
      const a=hull[j],b=hull[(j+1)%hull.length],dx=b.x-a.x,dz=b.z-a.z;
      const length=dx*dx+dz*dz;
      const t=length ? T.MathUtils.clamp(((fire.x-a.x)*dx+(fire.z-a.z)*dz)/length,0,1) : 0;
      distance=Math.min(distance,Math.hypot(a.x+t*dx-fire.x,a.z+t*dz-fire.z));
      if(cross(a,b,fire)<-1e-10)inside=false;
    }
    clear=Math.min(clear,inside?0:distance);
  }
  return clear;
}

describe('the campfire cherry crown',()=>{
  it('widens just the named crown by half at the original height and three shared layers',()=>{
    const old=fixture(),camp=fixture('campfire-cherry');
    const before=bounds(old.placements),after=bounds(camp.placements);
    expect(after.box.min.y).toBeCloseTo(before.box.min.y,7);
    expect(after.box.max.y).toBeCloseTo(before.box.max.y,7);
    for(const axis of ['x','z'] as const) {
      expect(after.size[axis]/before.size[axis]).toBeGreaterThan(1.39);
      expect(after.size[axis]/before.size[axis]).toBeLessThan(1.61);
    }
    expect(after.radius/before.radius).toBeGreaterThan(1.4);
    expect(after.radius/before.radius).toBeLessThan(1.7);
    expect(camp.placements.filter(p=>p.leaf)).toHaveLength(3);
    expect(camp.forest.meshes).toHaveLength(old.forest.meshes.length);
    expect(camp.placements.map(p=>p.geometry.index!.count)).toEqual(old.placements.map(p=>p.geometry.index!.count));
    expect(camp.tree.stem.transform.elements).toEqual(old.tree.stem.transform.elements);
    expect(camp.tree.stem.box).toEqual(old.tree.stem.box);
    expect(camp.tree.matrix.elements).toEqual(old.tree.matrix.elements);
    old.dispose();camp.dispose();
  });

  it('leaves the island and the older four-spray valley cherry alone',()=>{
    const plain=fixture(),island=fixture('great-tree'),valley=fixture('great-tree',true);
    expect(island.placements.map(p=>p.matrix.elements)).toEqual(plain.placements.map(p=>p.matrix.elements));
    expect(valley.placements.filter(p=>p.leaf)).toHaveLength(4);
    expect(bounds(island.placements).radius).toBeCloseTo(9.4309436,5);
    plain.dispose();island.dispose();valley.dispose();
  });

  it('keeps wood and every blossom triangle clear of the open-sky hearth through the LOD morph',()=>{
    const camp=fixture('campfire-cherry');
    for(const p of camp.placements) {
      expect(sweptFireClearance(p.geometry,p.matrix)).toBeGreaterThan(2);
      for(const blend of [0,.25,.5,.75,1])
        expect(fireClearance(p.geometry,p.matrix,blend)).toBeGreaterThan(2);
    }
    // The separately modelled trunk, roots and big fork must obey the same disc.
    const field=new Heightfield(terrainFromFn(-75,-155,1,45,45,()=>6));
    const trunk=campfireCherry(camp.tree,field);
    expect(fireClearance(trunk.geometry,new T.Matrix4())).toBeGreaterThan(2);
    trunk.geometry.dispose();trunk.material.dispose();camp.dispose();
  });

  it('retains opposing east and west scaffolds under the upper fan',()=>{
    const camp=fixture('campfire-cherry');
    const sprays=camp.placements.filter(p=>p.leaf);
    expect(sprays[1].matrix.elements[4]).toBeGreaterThan(0);
    expect(sprays[2].matrix.elements[4]).toBeLessThan(0);
    // The west fork bends north of the hearth, not across to the east fork.
    expect(sprays[2].matrix.elements[6]).toBeGreaterThan(0);
    camp.dispose();
  });

  it('keeps the lower collar inside the trunk and all spreading boughs above player height',()=>{
    const camp=fixture('campfire-cherry'),point=new T.Vector3();
    for(const {geometry,matrix} of camp.placements) {
      const p=geometry.attributes.position;
      for(let i=0;i<p.count;i++) {
        point.fromBufferAttribute(p,i).applyMatrix4(matrix);
        expect(point.y-root.y).toBeGreaterThan(5.6);
        if(point.y<12)expect(Math.hypot(point.x-root.x,point.z-root.z)).toBeLessThan(1.35);
      }
    }
    camp.dispose();
  });
});
