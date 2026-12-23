import { expect, it } from 'vitest';
import * as T from 'three';
import type { Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { kingWall } from './kingWall';

const terrain=new Heightfield(terrainFromFn(0,-192,2,64,96,(x,z)=>5+x*.01+z*.01));
function part(box:Solid['box'],tag='king-wall'):Solid {
  return {id:0,material:'stone',tag,box,group:901,slideTop:true};
}

it('leaves the gate, its grate and the ordinary world alone',()=>{
  expect(kingWall(['sakura-water-grate','sakura-water-wall','sakura-toll-wall','wall'].map(t=>part(box3(0,0,0,1,1,1),t)),terrain)).toBeUndefined();
});

it('keeps both apertures clear right up to their respective headers',()=>{
  const solids=[part(box3(25.75,8.25,-170.25,33.75,15.2,-168.75)),part(box3(31.25,12.4,-149.5,32.75,15.2,-140.5))];
  const {mesh,parts}=kingWall([...solids,part(solids[0].box,'sakura-water-wall')],terrain)!;
  expect(parts).toEqual(new Set(solids));
  for(const [x,y,z,dx,dz] of [[29,8.25,-174,0,1],[38,12.4,-145,-1,0]]) {
    const hit=(h:number)=>new T.Raycaster(new T.Vector3(x,h,z),new T.Vector3(dx,0,dz),0,9).intersectObject(mesh);
    expect(hit(y-.01)).toHaveLength(0);
    expect(hit(y+.2).length).toBeGreaterThan(0);
  }
  mesh.geometry.dispose(); mesh.material.dispose();
});

it('closes the untowered meadow elbow with a single coping surface',()=>{
  const walls=[part(box3(27.25,3,-104,28.75,17.5,-84)),part(box3(23.25,2,-84.75,28.75,17.5,-83.25))];
  const before=structuredClone(walls);
  const {mesh}=kingWall(walls,terrain)!;
  const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0));
  for(const z of [-85.08,-84.82,-84.79,-84.58,-84.32,-84.07,-83.63]) {
    ray.ray.origin.set(28.13,19,z);
    // A merlon's underside sits on the coping at exactly the same height.
    // It has a single dark atlas sample; only a coping top spans a tile.
    const uv=mesh.geometry.attributes.uv;
    const caps=ray.intersectObject(mesh).filter(({point,face})=>Math.abs(point.y-17.08)<.0001 && face &&
      (uv.getX(face.a)!==uv.getX(face.b) || uv.getX(face.a)!==uv.getX(face.c)));
    expect(caps).toHaveLength(1);
  }
  expect(walls).toEqual(before);
  mesh.geometry.dispose(); mesh.material.dispose();
});

it('bonds each three-piece tower without flattening its stepped top or changing the boxes',()=>{
  const slabs=[0,.45,.2].map((rise,i)=>part(box3(9+1.2*i,2,3,9+1.2*(i+1),17+rise,6.6))).reverse();
  const before=structuredClone(slabs);
  const {mesh,parts}=kingWall(slabs,terrain)!;
  expect(slabs).toEqual(before);
  expect(parts.size).toBe(3);
  expect(mesh.geometry.index!.count/3).toBeLessThan(2500);
  for(const {box:{min:a,max:b}} of slabs) {
    const ray=new T.Raycaster(new T.Vector3(a.x+.6,25,4.4),new T.Vector3(0,-1,0));
    expect(ray.intersectObject(mesh)[0].point.y).toBeCloseTo(b.y,4);
  }
  for(const a of Object.values(mesh.geometry.attributes)) expect(a.array.every(Number.isFinite)).toBe(true);
  mesh.geometry.dispose(); mesh.material.dispose();
});
