import * as T from 'three';
import { expect, it, vi } from 'vitest';
import { Heightfield } from '../../core/terrain';
import { buildJourney } from '../../world';
import { farShape, lowerRim } from './farRibs';
import { farGround, ground } from './ground';

// The difference between two piecewise-linear edges is linear between
// consecutive knots of their union. Check all of those, not just shared posts.
function profile(mesh:T.Mesh, axis:'x'|'z', cut:number) {
  const p=mesh.geometry.attributes.position, knots=new Map<number,number>();
  for(let i=0;i<p.count;i++) {
    const [fixed,along]=axis==='x' ? [p.getX(i),p.getZ(i)] : [p.getZ(i),p.getX(i)];
    if(fixed===cut) knots.set(along,p.getY(i));
  }
  return [...knots.entries()].sort(([a],[b])=>a-b);
}

function seam(a:T.Mesh,b:T.Mesh,axis:'x'|'z',cut:number) {
  const u=profile(a,axis,cut),v=profile(b,axis,cut);
  function compare(points:number[][],line:number[][]) {
    let j=0, gap=0,count=0;
    for(const [along,h] of points) {
      if(along<line[0][0] || along>line[line.length-1][0]) continue;
      while(along>line[j+1][0]) j++;
      const y=T.MathUtils.mapLinear(along,line[j][0],line[j+1][0],line[j][1],line[j+1][1]);
      gap=Math.max(gap,Math.abs(y-h)); count++;
    }
    expect(count).toBeGreaterThan(2);
    return gap;
  }
  return Math.max(compare(u,v),compare(v,u));
}

// A matching position array alone could hide an unused stitch vertex.
// Follow the indexed rim and require one edge per playable interval.
function checkRim(mesh:T.Mesh, x:number, start:number, end:number) {
  const p=mesh.geometry.attributes.position, index=mesh.geometry.index!;
  const segments:number[]=[];
  for(let i=0;i<index.count;i+=3) for(let j=0;j<3;j++) {
    const a=index.getX(i+j), b=index.getX(i+(j+1)%3);
    if(p.getX(a)!==x || p.getX(b)!==x) continue;
    const lo=Math.min(p.getZ(a),p.getZ(b)), hi=Math.max(p.getZ(a),p.getZ(b));
    if(hi-lo!==2) throw Error(`Unstitched rim at ${x}: ${lo} to ${hi}`);
    segments.push(lo);
  }
  expect(segments.sort((a,b)=>a-b)).toEqual(Array.from({length:(end-start)/2},(_,i)=>start+2*i));
}

function checkRidges(seed:number, diagnostic=false) {
  const level=buildJourney(seed), field=new T.Texture();
  const floor=ground(level.terrain,new T.MeshBasicMaterial(),level.solids);
  lowerRim(level,floor.geometry); // as drawn: the rim comes down with the far hills' flank
  const shaped=farShape(level);
  expect(farGround({terrain:level.terrain,backdrop:level.backdrop},field)).toEqual([]);
  const meshes=farGround(level,field);
  expect(meshes).toHaveLength(3);
  const [north,west,east]=meshes;
  expect(new Set(meshes.map(m=>m.material)).size).toBe(1);
  let triangles=0;
  for(const [i,m] of meshes.entries()) {
    const {cols,rows,heights,cellSize}=shaped[i];
    const {position,normal}=m.geometry.attributes;
    expect(position.count).toBe(cols*rows+(i>0 && cellSize===4 ? rows-1 : 0));
    expect(m.castShadow||m.receiveShadow).toBe(false);
    for(let j=0;j<position.count;j++) {
      if(j<cols*rows && position.getY(j)!==Math.fround(heights[j])) throw Error(`Moved post ${i}:${j}`);
      if(!(normal.getY(j)>0)) throw Error(`Bad ridge normal ${i}:${j}`);
    }
    triangles+=m.geometry.index!.count/3;
  }
  // Align both side grids to the north seam. At 4 m the first row is
  // 2 m south of the playable edge. Each split adds just one triangle.
  const {originZ,cellSize}=level.farTerrain![1];
  expect([2,4]).toContain(cellSize);
  expect(originZ).toBeGreaterThanOrEqual(cellSize===4 ? -462 : -460);
  if(diagnostic) expect(cellSize).toBe(2);
  else expect(triangles).toBeLessThanOrEqual(83_000);
  // The stretch lengthens both sides but only translates the 160 m north field.
  // Use the playable bounds, not the far meshes under test, to locate the join.
  const {maxZ:join,maxX}=new Heightfield(level.terrain), head=level.farTerrain![0];
  const sideWidth=88, northDepth=160, northWidth=maxX-level.terrain.originX+2*sideWidth;
  expect(head.originZ).toBe(join);
  expect(head.cellSize).toBe(4);
  expect((head.rows-1)*head.cellSize).toBe(northDepth);
  const northTriangles=2*(northWidth/head.cellSize)*(northDepth/head.cellSize);
  const intervals=(join-originZ)/cellSize;
  const sideTriangles=intervals*(2*sideWidth/cellSize+(cellSize===4 ? 1 : 0));
  expect(triangles).toBe(northTriangles+2*sideTriangles);
  checkRim(west,-150,originZ,join);
  checkRim(east,150,originZ,join);
  const gap=Math.max(seam(floor,north,'z',join),seam(floor,west,'x',-150),seam(floor,east,'x',150),
    seam(west,north,'z',join),seam(east,north,'z',join));
  console.log({seed,triangles,gap});
  expect(gap).toBeLessThanOrEqual(.000021);
  for(const m of meshes) m.geometry.dispose();
  north.material.dispose(); field.dispose(); floor.geometry.dispose(); floor.material.dispose();
}

it.each([1,42])('carries the playable Journey grid into three draw-only distant fields, seed %i',seed=>{
  checkRidges(seed);
},120_000);

// FAR_SIDE_DIAGNOSTIC=2 adds the quality reference. Neither a smaller
// generated cell nor FAR_SIDE_CELL=2 exempts the shipping tests above.
it.runIf(import.meta.env.FAR_SIDE_DIAGNOSTIC==='2')('checks the 2 m reference seams outside the shipping budget',()=>{
  vi.stubEnv('FAR_SIDE_CELL','2');
  try { checkRidges(1,true); } finally { vi.unstubAllEnvs(); }
},120_000);
