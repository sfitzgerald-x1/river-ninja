import { expect, it, vi } from 'vitest';
import * as T from 'three';
import type { Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { bigTrees, bigTrunkRadius } from '../../world/journey/palace/gardenLayouts';
import { GARDEN_BIG as plan } from '../../world/journey/palace/gardenBig';
import { FoliageFade, treeSight } from './foliageFade';
import { stubForestAssets } from './forestTestKit';
import { readForest } from './nature';
import { gardenWoods } from './gardenWoods';
import { clearSkirt, nearCrown } from './gardenCrowns';

const rows=bigTrees();
const solids:Solid[]=rows.map((t,id)=>{
  const {x,z,season}=t,r=bigTrunkRadius(t);
  return {id,material:'wood',tag:'garden-tree-'+season,shape:'cylinder',box:box3(x-r,79.4,z-r,x+r,80+plan.trunk,z+r)};
});
const level={solids} as Level;
function clean(root:T.Group) {
  for(const m of root.children as T.Mesh<T.BufferGeometry,T.Material>[]) {m.geometry.dispose();m.material.dispose();}
}
function cost(root:T.Group) {
  const meshes=(root.children as T.Mesh[]).filter(m=>m.visible);
  return {draws:meshes.length,tris:meshes.reduce((n,m)=>n+m.geometry.drawRange.count/3,0)};
}

it('keeps every column visible even when the forest textures fail',()=>{
  const root=new T.Group(),fade=new FoliageFade();
  const update=gardenWoods(level,fade,root)!;
  expect(root.children).toHaveLength(2);
  update(new T.Vector3(35,83,840));
  const terrace=cost(root);
  expect(terrace.draws).toBe(2);
  update(new T.Vector3(35,83,730));
  expect(cost(root).draws).toBe(1);
  expect(cost(root).tris).toBeLessThan(terrace.tris);
  clean(root);
});

it('cuts only the visible foliage surface with the shared player-lens kernel, with or without the forest kit',async()=>{
  await stubForestAssets();
  const kit=await readForest().finally(()=>vi.unstubAllGlobals());
  try {
    for(const assets of [kit,undefined]) {
      const root=new T.Group(),fade=new FoliageFade();
      const update=gardenWoods(level,fade,root,assets)!;
      update(new T.Vector3(60,87,881));
      try {
        for(const tree of root.children as T.Mesh<T.BufferGeometry,T.Material>[]) {
          const shader={...T.ShaderLib.lambert,uniforms:{...T.ShaderLib.lambert.uniforms}} as T.WebGLProgramParametersWithUniforms;
          tree.material.onBeforeCompile(shader,{} as T.WebGLRenderer);
          expect(shader.uniforms.groveChest).toBe(fade.chest);
          expect(shader.uniforms.groveFringe).toBe(fade.fringe);
          expect(shader.fragmentShader).toContain(treeSight);
          expect(shader.fragmentShader.indexOf('treeCoverage(inkPos-cameraPosition)')).toBeGreaterThan(shader.fragmentShader.indexOf('#include <alphatest_fragment>'));
          expect(tree.geometry.hasAttribute('sightFade')).toBe(false);
          expect(tree.material.defines?.INK_SIGHT).toBeUndefined();
        }
      } finally {clean(root);}
    }
  } finally {kit.dispose();}
},30000);

it('keeps a stepped spray distinct across the bottom of the near crown',()=>{
  for(const tree of rows) {
    const p=new T.Float32BufferAttribute([2,.5,0,2,1,0,2,1.5,0,2,2,0],3);
    const g=new T.BufferGeometry().setAttribute('position',p);
    clearSkirt(tree,g);
    for(let i=1;i<p.count;i++) expect(p.getY(i)).toBeGreaterThan(p.getY(i-1));
    g.dispose();
  }
});

it('keeps the horizontal spread of every season, including sprays crossing the walk',()=>{
  // All three tiers go through clearSkirt. Probe a fan in both directions
  // at and above the rail; the old deck fit squeezed it into a flat wall.
  for(const tree of rows) {
    const p=new T.Float32BufferAttribute([3,4.5,-3,-3,5,3,2,6,3,-2,7,-3],3);
    const g=new T.BufferGeometry().setAttribute('position',p),before=p.array.slice();
    clearSkirt(tree,g);
    for(let i=0;i<p.count;i++) {
      expect(p.getX(i)).toBe(before[3*i]);
      expect(p.getZ(i)).toBe(before[3*i+2]);
    }
    g.dispose();
  }
});

it('fits all planned crowns and 16 kinds to their real trunk radii, including the bank of the pond',async()=>{
  await stubForestAssets();
  const kit=await readForest().finally(()=>vi.unstubAllGlobals());
  const root=new T.Group(),fade=new FoliageFade();
  try {
    let overhang=0,tips=0,overDeck=0,lowest=Infinity;
    expect(rows).toHaveLength(Object.values(plan.trees).flat().length);
    // Door clearings change the count. Match every planted position, not
    // the old wall-screen census, so missing or doubled trees still fail.
    for(const [season,trees] of Object.entries(plan.trees)) {
      expect(rows.filter(t=>t.season===season).map(t=>[t.x,t.z,t.kind])).toEqual(trees);
    }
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
        if(t.season==='spring') for(let j=0;j<p.count;j++) {
          const x=t.x+p.getX(j),z=t.z+p.getZ(j);
          if(!plan.walk.decks.some(b=>x>b.x0&&x<b.x1&&z>b.z0&&z<b.z1)) continue;
          overDeck++;lowest=Math.min(lowest,p.getY(j)+plan.floor-plan.walk.top);
        }
        for(let j=0;j<p.count;j++) if(p.getY(j)<=plan.trunk) {
          const x=p.getX(j),z=p.getZ(j);
          if(t.kind==='weeping'&&((t.x+x-s.x)/s.rx)**2+((t.z+z-s.z)/s.rz)**2<1) {tips++;continue;}
          overhang=Math.max(overhang,Math.hypot(x,z)-bigTrunkRadius(t));
        }
        g.dispose();
      }
    }
    console.log('Spring vertices overhead and clearance (m)',overDeck,lowest);
    expect(overDeck).toBeGreaterThan(100);
    expect(lowest).toBeLessThan(3); // natural low blossom is welcome over the platform
    expect(overhang).toBeLessThan(.1);
    expect(tips).toBeGreaterThan(0);
    const update=gardenWoods(level,fade,root,kit)!;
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
    console.log('garden woods',overhang,tips,costs);
  } finally {clean(root);kit.dispose();}
},30000);
