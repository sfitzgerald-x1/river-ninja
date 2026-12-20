import * as T from 'three';
import { expect, it } from 'vitest';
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

it.each([1,42])('carries the playable Journey grid into three draw-only distant fields, seed %i',seed=>{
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
  // Each side gains 260 rows at 2 m when the two strips extend south
  // from z=60 to z=-460. Keep the old cap for the old footprint; no
  // material split, hidden subdivision or extra skirt in either case.
  const {originZ,cellSize}=level.farTerrain![1];
  expect(originZ).toBeGreaterThanOrEqual(-460);
  expect([2,4]).toContain(cellSize);
  expect(triangles).toBe(9_520+2*2*(88/cellSize)*((890-originZ)/cellSize));
  const gap=Math.max(seam(floor,north,'z',890),seam(floor,west,'x',-150),seam(floor,east,'x',150),
    seam(west,north,'z',890),seam(east,north,'z',890));
  console.log({seed,triangles,gap});
  expect(gap).toBeLessThan(.00003);
  for(const m of meshes) m.geometry.dispose();
  north.material.dispose(); field.dispose(); floor.geometry.dispose(); floor.material.dispose();
},30_000);
