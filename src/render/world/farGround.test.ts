import * as T from 'three';
import { expect, it, vi } from 'vitest';
import { buildJourney } from '../../world';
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

function checkRidges(seed:number, diagnostic=false) {
  const level=buildJourney(seed), field=new T.Texture();
  const floor=ground(level.terrain,new T.MeshBasicMaterial(),level.solids);
  expect(farGround({backdrop:level.backdrop},field)).toEqual([]);
  const meshes=farGround(level,field);
  expect(meshes).toHaveLength(3);
  const [north,west,east]=meshes;
  expect(new Set(meshes.map(m=>m.material)).size).toBe(1);
  let triangles=0;
  for(const [i,m] of meshes.entries()) {
    const {cols,rows,heights}=level.farTerrain![i];
    const {position,normal}=m.geometry.attributes;
    expect(position.count).toBe(cols*rows);
    expect(m.castShadow||m.receiveShadow).toBe(false);
    for(let j=0;j<position.count;j++) {
      if(position.getY(j)!==Math.fround(heights[j]) || !(normal.getY(j)>0)) throw Error(`Bad ridge ${i}:${j}`);
    }
    triangles+=m.geometry.index!.count/3;
  }
  // Align both side grids to the north seam. At 4 m the first row is
  // 2 m south of the playable edge, giving 39,264 triangles in total.
  const {originZ,cellSize}=level.farTerrain![1];
  expect([2,4]).toContain(cellSize);
  expect(originZ).toBeGreaterThanOrEqual(cellSize===4 ? -462 : -460);
  if(diagnostic) expect(cellSize).toBe(2);
  else expect(triangles).toBeLessThanOrEqual(83_000);
  expect(triangles).toBe(9_520+2*2*(88/cellSize)*((890-originZ)/cellSize));
  const gap=Math.max(seam(floor,north,'z',890),seam(floor,west,'x',-150),seam(floor,east,'x',150),
    seam(west,north,'z',890),seam(east,north,'z',890));
  console.log({seed,triangles,gap});
  expect(gap).toBeLessThan(.00003);
  for(const m of meshes) m.geometry.dispose();
  north.material.dispose(); field.dispose(); floor.geometry.dispose(); floor.material.dispose();
}

it.each([1,42])('carries the playable Journey grid into three draw-only distant fields, seed %i',seed=>{
  checkRidges(seed);
},30_000);

// FAR_SIDE_DIAGNOSTIC=2 adds the quality reference. Neither a smaller
// generated cell nor FAR_SIDE_CELL=2 exempts the shipping tests above.
it.runIf(import.meta.env.FAR_SIDE_DIAGNOSTIC==='2')('checks the 2 m reference seams outside the shipping budget',()=>{
  vi.stubEnv('FAR_SIDE_CELL','2');
  try { checkRidges(1,true); } finally { vi.unstubAllEnvs(); }
},30_000);
