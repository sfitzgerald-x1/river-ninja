import { expect, it, vi } from 'vitest';
import * as T from 'three';
import type { CharacterView, Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { bigTrees, bigTrunkRadius } from '../../world/journey/palace/gardenLayouts';
import { GARDEN_BIG as plan } from '../../world/journey/palace/gardenBig';
import { Sight } from '../ink/sight';
import { stubForestAssets } from './forestTestKit';
import { readForest } from './nature';
import { gardenWoods } from './gardenWoods';
import { nearCrown } from './gardenCrowns';

const rows=bigTrees();
const solids:Solid[]=rows.map((t,id)=>{
  const {x,z,season}=t,r=bigTrunkRadius(t);
  return {id,material:'wood',tag:'garden-tree-'+season,shape:'cylinder',box:box3(x-r,79.4,z-r,x+r,80+plan.trunk,z+r)};
});
const level={solids} as Level;
function clean(root:T.Group,sight:Sight) {
  for(const m of root.children as T.Mesh<T.BufferGeometry,T.Material>[]) {m.geometry.dispose();m.material.dispose();}
  sight.dispose();
}
function cost(root:T.Group) {
  const meshes=(root.children as T.Mesh[]).filter(m=>m.visible);
  return {draws:meshes.length,tris:meshes.reduce((n,m)=>n+m.geometry.drawRange.count/3,0)};
}

it('keeps every column visible even when the forest textures fail',()=>{
  const root=new T.Group(),sight=new Sight();
  const update=gardenWoods(level,sight,root)!;
  expect(root.children).toHaveLength(2);
  update(new T.Vector3(35,83,840));
  const terrace=cost(root);
  expect(terrace.draws).toBe(2);
  update(new T.Vector3(35,83,730));
  expect(cost(root).draws).toBe(1);
  expect(cost(root).tris).toBeLessThan(terrace.tris);
  clean(root,sight);
});

it('removes a hidden trunk from both passes and restores it after a turn, with or without the forest kit',async()=>{
  await stubForestAssets();
  const kit=await readForest().finally(()=>vi.unstubAllGlobals());
  const camera=new T.PerspectiveCamera();
  const examples=new Map(rows.map((tree,i)=>[tree.kind,i]));
  try {
    for(const [kind,i] of examples) for(const assets of [kit,undefined]) {
      const root=new T.Group(),sight=new Sight();
      try {
        const {x,z}=rows[i];
        const update=gardenWoods({...level,solids:[solids[i]]},sight,root,assets)!;
        const player={kind:'player',height:1.8,pos:{x,y:80,z:z+2}} as CharacterView;
        camera.position.set(x,82,z-4);
        update(camera.position);
        sight.update(camera,1/60,[player]);
        const trunk=root.getObjectByName(assets?'Garden wood':'Garden mid') as T.Mesh;
        const fade=trunk.geometry.attributes.sightFade;
        expect(trunk.visible,kind).toBe(true);
        // -1 skips both depth writes; +1 would still draw a faint silhouette.
        expect(fade.getX(0),kind).toBe(-1);
        expect(fade.array.every(v=>v===fade.array[0]),kind).toBe(true);
        camera.position.set(x,82,z+18);
        player.pos.z=z+12;
        for(let frame=0;frame<16;frame++) sight.update(camera,1/60,[player]);
        expect(fade.array.every(v=>v===0),kind).toBe(true);
      } finally {clean(root,sight);}
    }
  } finally {kit.dispose();}
});

it('fits all planned crowns and 16 kinds to their real trunk radii, including the bank of the pond',async()=>{
  await stubForestAssets();
  const kit=await readForest().finally(()=>vi.unstubAllGlobals());
  const root=new T.Group(),sight=new Sight();
  try {
    let overhang=0,tips=0;
    expect(rows).toHaveLength(Object.values(plan.trees).flat().length);
    expect(rows.length).toBeGreaterThanOrEqual(120);
    expect(new Set(rows.map(t=>t.kind)).size).toBe(16);
    for(const [i,t] of rows.entries()) {
      const {wood,leaf}=nearCrown(t,kit,i%3);
      const {x0,z0,x1,z1}=plan.bounds;
      if(Math.min(t.x-x0,t.z-z0,x1-t.x,z1-t.z)<=8) {
        const box=new T.Box3();
        for(const g of [wood,leaf]) if(g) {g.computeBoundingBox();box.union(g.boundingBox!);}
        expect(box.max.y,t.kind).toBeGreaterThanOrEqual(10);
        expect(box.max.y,t.kind).toBeLessThanOrEqual(13.001);
      }
      const s=plan.shallow;
      for(const g of [wood,leaf]) if(g) {
        const p=g.attributes.position;
        expect(p.array.every(Number.isFinite),t.kind).toBe(true);
        for(let j=0;j<p.count;j++) if(p.getY(j)<=plan.trunk) {
          const x=p.getX(j),z=p.getZ(j);
          if(t.kind==='weeping'&&((t.x+x-s.x)/s.rx)**2+((t.z+z-s.z)/s.rz)**2<1) {tips++;continue;}
          overhang=Math.max(overhang,Math.hypot(x,z)-bigTrunkRadius(t));
        }
        g.dispose();
      }
    }
    expect(overhang).toBeLessThan(.1);
    expect(tips).toBeGreaterThan(0);
    const update=gardenWoods(level,sight,root,kit)!;
    const costs=[];
    for(const [x,z] of [[35,841],[96,851],[-23,847],[97,881],[-45,887],[0,710]]) {
      const eye=new T.Vector3(x,83,z);
      update(eye);
      const {draws,tris}=cost(root);
      costs.push({x,z,draws,tris});
      expect(draws).toBeLessThanOrEqual(7);
      expect(tris).toBeGreaterThan(10000);
      expect(tris).toBeLessThan(450000);
      const version=(root.children as T.Mesh[]).map(m=>m.geometry.index!.version);
      update(eye);
      expect((root.children as T.Mesh[]).map(m=>m.geometry.index!.version)).toEqual(version);
    }
    expect(cost(root).draws).toBe(1);
    expect(cost(root).tris).toBeLessThanOrEqual(rows.length*240);
    for(const mesh of root.children as T.Mesh[]) expect(mesh.geometry.hasAttribute('sightFade')).toBe(true);
    console.log('garden woods',overhang,tips,costs);
  } finally {clean(root,sight);kit.dispose();}
},30000);
