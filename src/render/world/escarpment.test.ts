import * as T from 'three';
import { describe, expect, it } from 'vitest';
import { box3 } from '../../core/math';
import { BODY_SIZE } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { buildAscent, RELIEF_OF } from '../../world/ascent/build';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { escarpments, scarpRock } from './escarpment';
import { Forms } from './forms';
import { ground } from './ground';
import { WalkingPaths } from './paths';

function shelf(rise=12) {
  const l=makeTestLevel();
  l.solids=[]; l.forts=[]; l.rivers=[]; l.paths=[]; l.zones=[];
  l.terrain=terrainFromFn(-96,-10,2,97,12,(_,z)=>z<0?4:4+rise);
  l.terrain.paint=l.terrain.heights.map(()=>1);
  l.terrain.arenaEdges=[];
  for(let i=1;i<96;i++) l.terrain.arenaEdges.push(5*97+i,4*97+i);
  l.falls=[{lip:{x:0,y:16,z:0},foot:{x:0,y:4,z:-2},halfWidth:4,drop:12,dir:{x:0,z:-1}}];
  return l;
}

const build=(l:ReturnType<typeof shelf>)=>escarpments(l,new WalkingPaths(l.paths));

it('washes both banks at the alpine slot without adding a scarp or changing the climb',()=>{
  const l=shelf(9);
  l.terrain.arenaEdges=[];l.falls=[];
  const before=l.terrain.heights.slice();
  expect(build(l).mask).toBeUndefined();
  l.solids=[{id:1,tag:'run-rock',leg:4,material:'rock',box:box3(1,4,-5,2,21,8)}];
  const {mask,faces}=build(l);
  expect(faces).toEqual([]);
  for(let row=2;row<9;row++) expect(mask![row*97+42]).toBe(row===4||row===5?255:0);
  expect(l.terrain.heights).toEqual(before);
});

describe('waterfall escarpments',()=>{
  const ascent=buildAscent(1);
  // Support the integration fixture before the generator emits the new
  // optional tags. Always use the real tags when available.
  const {terrain}=ascent;
  if(!terrain.arenaEdges) {
    const {shelfIndex,arenaGroups,containD}=RELIEF_OF.get(ascent)!;
    const {cols,originX,originZ,cellSize:c,heights}=terrain;
    const shelf=(i:number)=>shelfIndex(originX+i%cols*c,originZ+Math.floor(i/cols)*c);
    terrain.arenaEdges=[];
    for(let i=0;i<heights.length;i++) if(!containD[i]) {
      for(const j of [i-1,i+1,i-cols,i+cols]) if(Math.abs(j%cols-i%cols)<=1 && heights[i]>heights[j]
        && arenaGroups.some(g=>shelf(i)>g && shelf(j)<=g)) terrain.arenaEdges.push(i,j);
    }
  }
  const cliffs=build(ascent);

  it('only inks and dresses edges across an actual ascent arena exit',()=>{
    const info=RELIEF_OF.get(ascent)!, {cellSize:c,cols,originX,originZ}=ascent.terrain;
    const exits=new Set<number>();
    for(const {x,z,nx,nz} of cliffs.faces) {
      const foot=info.shelfIndex(x,z),lip=info.shelfIndex(x-c*nx,z-c*nz);
      const exit=info.arenaGroups.find(g=>foot<=g && lip>g);
      expect(exit,`non-exit cluster ${x},${z}`).toBeDefined();
      exits.add(exit!);
    }
    expect([...exits].sort()).toEqual(info.arenaGroups);
    const field=new Heightfield(ascent.terrain);
    for(const face of cliffs.faces) {
      const g=scarpRock(face,field),p=g.attributes.position;
      // Each six-sided blade ends in a single buried apex, including the
      // partial-height spurs. No broad landing triangles above the lip.
      for(let i=18;i<p.count;i+=20) expect(p.getY(i)).toBeLessThan(field.height(p.getX(i),p.getZ(i))-.15);
      g.dispose();
    }
    const mask=cliffs.mask!;
    for(let i=0;i<mask.length;i++) if(mask[i]) expect(info.containD[i],`mask vertex ${i}`).toBe(0);
    for(const [x,z] of [[96,110],[122,164],[122,166],[124,164],[124,166]]) {
      expect(mask[(z-originZ)/c*cols+(x-originX)/c]).toBe(0);
    }
  });

  it('keeps the A1 chipped crest under the real player footprint at the reported false landing',()=>{
    const x=-46.175,z=-107.865,physics=new PhysicsWorld(ascent);
    const body={...BODY_SIZE.player,pos:{x,y:20,z},vel:{x:0,y:-6,z:0}};
    for(let i=0;i<30;i++) {
      const hit=physics.moveAndCollide(body,1/60);
      if(hit.grounded) { expect(hit.groundSolid).toBeFalsy(); break; }
    }
    expect(body.vel.y).toBe(0);
    // The gate approach was regraded. Use the live contact samples rather
    // than pinning this renderer regression to a superseded terrain height.
    const r=.9*body.radius;
    const support=Math.max(physics.terrainHeight(x,z),...[-r,r].flatMap(dx=>
      [-r,r].map(dz=>physics.terrainHeight(x+dx,z+dz))));
    expect(body.pos.y).toBeCloseTo(support,2);
    const forms=new Forms();
    for(const f of cliffs.faces) if(Math.hypot(f.x-x,f.z-z)<5) forms.escarpment(f,physics.terrain);
    const material=new T.MeshBasicMaterial({side:T.DoubleSide}),mesh=forms.mesh(material);
    const ray=new T.Raycaster();ray.ray.direction.set(0,-1,0);
    let top=-Infinity;
    for(let dx=-10;dx<=10;dx++) for(let dz=-10;dz<=10;dz++) {
      ray.ray.origin.set(x+dx*body.radius/10,25,z+dz*body.radius/10);
      const y=ray.intersectObject(mesh)[0]?.point.y;
      if(y!==undefined) top=Math.max(top,y);
    }
    expect(Number.isFinite(top)).toBe(true);
    expect(top).toBeLessThan(body.pos.y+.05);
    mesh.geometry.dispose(); material.dispose();
  });

  it('keeps the original ground, paint and solids; masks just the lip and foot of the sheer break',()=>{
    const l=shelf(),before=structuredClone(l),{mask,faces}=build(l);
    expect(faces.length).toBeGreaterThan(20);
    expect(build(l)).toEqual({mask,faces});
    const material=new T.MeshBasicMaterial();
    const plain=ground(l.terrain,material),ink=ground(l.terrain,material,[],undefined,mask);
    const {position,paintMix}=ink.geometry.attributes;
    expect(position.array).toEqual(plain.geometry.attributes.position.array);
    expect(ink.geometry.index!.array).toEqual(plain.geometry.index!.array);
    for(let i=0;i<position.count;i++) {
      expect(paintMix.getY(i)).toBe(1);
      expect(paintMix.getW(i)).toBe(Math.abs(position.getX(i))<96 && [-2,0].includes(position.getZ(i)) ? 1:0);
    }
    expect(l).toEqual(before);
    plain.geometry.dispose(); ink.geometry.dispose(); material.dispose();
  });

  it('skips gentle banks, unrelated mountain steps and levels with no falls',()=>{
    for(const rise of [0,4,36]) {
      const {mask,faces}=build(shelf(rise));
      expect(faces).toHaveLength(0);
      expect(mask?.some(Boolean)).toBe(false);
    }
    const l=shelf(); l.terrain.arenaEdges=undefined;
    expect(build(l)).toEqual({faces:[]});
    const dry=shelf(); dry.falls=[];
    expect(build(dry)).toEqual({faces:[]});
  });

  it('leaves room for the spill, seals, climbing faces, ford and stair route',()=>{
    const l=shelf();
    l.solids=[{id:1,material:'wood',tag:'seal',box:box3(-62,4,-2,-58,16,0)},
      {id:2,material:'rock',climbable:true,box:box3(58,4,-2,62,16,0)}];
    l.paths=[{id:'steps',surface:'stairs',width:4,points:[{x:-30,y:4,z:-10},{x:-30,y:16,z:10}]}];
    l.rivers=[{points:[{x:30,y:-10},{x:30,y:10}],widths:[4,4],surfaceY:[4,16],flow:2}];
    const before=structuredClone(l),{faces}=build(l);
    expect(faces.length).toBeGreaterThan(10);
    for(const a of faces) {
      expect(a).toMatchObject({y:4,z:-2,nx:0,nz:-1,rise:12});
      for(const x of [-60,-30,0,30,60]) expect(Math.abs(a.x-x)).toBeGreaterThanOrEqual(x===0?9:6);
    }
    expect(l).toEqual(before);
  });

  it('tapers a protruding crown where the cliff turns away from the path',()=>{
    const field=new Heightfield(terrainFromFn(-6,-6,2,7,7,(x,z)=>x<=0 && z>=0 ? 12:0));
    for(let seed=1;seed<=20;seed++) {
      const rock=scarpRock({x:0,y:0,z:-2,nx:0,nz:-1,rise:12,seed},field);
      const p=rock.attributes.position;
      for(let i=0;i<p.count;i++) expect(p.getY(i)).toBeLessThan(field.height(p.getX(i),0)+.001);
      rock.dispose();
    }
  });

  it('anchors each chipped blade in the bank, keeping talus low within the reserved footprint',()=>{
    const l=shelf(),field=new Heightfield(l.terrain),{faces}=build(l);
    let tallest=0, chips=0;
    for(const face of faces) {
      const g=scarpRock(face,field),p=g.attributes.position;
      for(let i=0;i<p.count;i+=20) {
        let base=Infinity;
        for(let j=i;j<i+20;j++) {
          base=Math.min(base,p.getY(j)-field.height(p.getX(j),p.getZ(j)));
          tallest=Math.max(tallest,p.getY(j));
        }
        expect(base).toBeLessThan(0);
      }
      const forms=new Forms(); forms.escarpment(face,field);
      const batch=forms.geometry(),v=batch.attributes.position;
      expect(batch.index!.count/3).toBeLessThanOrEqual(208);
      for(let i=0;i<v.count;i++) {
        expect(Math.hypot(v.getX(i)-face.x,v.getZ(i)+1)).toBeLessThan(4);
        if(i<p.count) continue;
        chips++;
        expect(v.getY(i)-field.height(v.getX(i),v.getZ(i))).toBeLessThan(.136);
      }
      g.dispose(); batch.dispose();
    }
    expect(chips).toBeGreaterThan(0);
    expect(tallest).toBeGreaterThan(15.5);
    expect(tallest).toBeLessThan(16);
  });
});
