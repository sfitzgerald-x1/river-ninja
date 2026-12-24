import * as T from 'three';
import { expect, it, vi } from 'vitest';
import { box3 } from '../../core/math';
import type { CharacterView } from '../../core/contract';
import { makeTestLevel } from '../../core/testLevel';
import { terrainFromFn } from '../../core/terrain';
import { Grove } from './grove';
import { FoliageFade } from './foliageFade';
import { stubForestAssets } from './forestTestKit';
import { cultivar, Forest, readForest } from './nature';
import { sakuraFork } from './sakura';
import { Stem } from './stems';

it('only replaces tagged maze cherries, leaving the old grove and fire tree alone',()=>{
  for(const tag of ['sakura-trail','sakura-wall']) {
    const keys=new Set(Array.from({length:60},(_,i)=>cultivar('blossom',i,9,tag)));
    expect(keys.size).toBe(3);
    expect(cultivar('maple',1,9,tag)).toMatch(/^Maple_/);
  }
  for(const tag of [undefined,'great-tree','sakura-maze','snow-sakura'])
    expect(cultivar('blossom',1,9,tag)).toMatch(/^CherryBlossom_/);
});

it('keeps one low, fading crown on each fork, clear on the trail side and cheap at a distance',async()=>{
  await stubForestAssets();
  const fade=new FoliageFade();
  const kit=await readForest(undefined,undefined,false,fade).finally(()=>vi.unstubAllGlobals());
  const seen=new Set<string>();
  for(const tag of ['sakura-trail','sakura-wall']) for(let seed=1;seed<=50;seed++) {
    const key=cultivar('blossom',seed,9,tag);
    if(seen.has(key)) continue;
    seen.add(key);
    const wall=tag==='sakura-wall', scale=seed%2 ? .88 : 1.25;
    const r=wall ? .52 : .42, yaw=.61;
    const stem=new Stem({id:seed,tag:'trunk',material:'wood',shape:'cylinder',box:box3(-r,-.6,-r,r,1.8,r)},true);
    stem.fork(yaw); stem.grow(seed,0,yaw,scale);
    const matrix=new T.Matrix4().makeRotationY(yaw).scale(new T.Vector3(scale,scale,scale));
    const forest=new Forest([{kind:'blossom',seed,stem,matrix,tag}],kit);
    forest.update(new T.Vector3(1,2,5),285);
    const near=forest.meshes.filter(m=>m.name.endsWith('-near'));
    expect(near).toHaveLength(2);
    const m=new T.Matrix4();near[0].getMatrixAt(0,m);
    const fork=new T.Vector3(0,sakuraFork,0).applyMatrix4(m);
    expect(fork.distanceTo(stem.elbow.clone().setY(stem.top-.08))).toBeLessThan(.001);
    const parts=kit.variants.get(key)!;
    let close=0,far=0;
    for(const {geometry,material,reduced,shadow} of parts) {
      const shader={...T.ShaderLib.lambert,uniforms:{...T.ShaderLib.lambert.uniforms}};
      material.onBeforeCompile(shader as T.WebGLProgramParametersWithUniforms,{} as T.WebGLRenderer);
      expect(shader.uniforms.groveChest.value).toBe(fade.chest.value);
      expect(shader.uniforms.openCherry).toBe(fade.cherries.forks);
      expect(shader.uniforms.cherryScreen).toBe(fade.cherryScreen);
      expect(shader.vertexShader).toContain('cherryCoverage(instanceMatrix[3].xyz)');
      expect(shader.vertexShader).not.toContain('distance(cameraPosition,fork)');
      expect(material.defines?.INK_SAKURA).toBe(1);
      expect(kit.variants.get('CherryBlossom_1')!.every(p=>!p.material.defines?.INK_SAKURA)).toBe(true);
      expect(shadow!.index).toBe(reduced!.index);
      close+=geometry.index!.count/3;far+=reduced!.index!.count/3;
      if(!material.alphaTest) continue;
      const p=geometry.attributes.position, b=new T.Box3().setFromBufferAttribute(p as T.BufferAttribute);
      // Compare the lateral and vertical footprint of the surviving blossom
      // cards above the root sprays, not the thousands of collapsed cards.
      const target=geometry.attributes.crownTarget, index=reduced!.index!;
      let width=0,height=0;
      for(let j=0;j<index.count;j+=6) {
        const a=index.getX(j);
        if(target.getY(a)<.2) continue;
        for(const b of [index.getX(j+1),index.getX(j+2)]) {
          width+=Math.hypot(target.getX(b)-target.getX(a),target.getZ(b)-target.getZ(a));
          height+=Math.abs(target.getY(b)-target.getY(a));
        }
      }
      expect(width).toBeGreaterThan(1.55*height);
      expect(b.max.x-b.min.x).toBeGreaterThan(.45);
      expect(b.min.y).toBeLessThan(.015);
      expect(b.max.y).toBeGreaterThan(.6);
      let low=0,cover=0;
      for(let j=0;j<p.count;j++) {
        if(p.getZ(j)>.14 && p.getY(j)<.208) low++;
        if(p.getY(j)>.12 && p.getY(j)<.20) cover++;
      }
      if(!wall) expect(low).toBe(0);
      else expect(cover).toBeGreaterThan(100);
    }
    expect(close).toBeLessThan(wall?5600:4500);
    expect(far).toBeLessThan(800);
    expect(near.every(mesh=>mesh.count===1)).toBe(true);
    forest.update(new T.Vector3(50,2,0),285);
    expect(near.every(mesh=>!mesh.count)).toBe(true);
    for(const mesh of forest.meshes) mesh.dispose();
  }
  expect(seen.size).toBe(6);
  kit.dispose();
});

it('opens both halves of the lane cherry, but never widens the player hole over a waiting ninja',async()=>{
  const level=makeTestLevel();
  level.terrain=terrainFromFn(-60,-160,1,33,33,()=>5.386);
  level.paths=[];level.zones=[];
  const x=-41.362,z=-146.051,r=.452;
  level.solids=[{id:1,tag:'trunk',material:'wood',shape:'cylinder',box:box3(x-r,4.786,z-r,x+r,7.586,z+r)}];
  level.decor=[{id:2,kind:'blossom',pos:{x,y:5.386,z},tag:'sakura-trail',scale:1.25,yaw:-.785,seed:292875056}];
  const grove=new Grove(level), fade=grove.fade, {roots,forks,count}=fade.cherries;
  await stubForestAssets();
  const kit=await readForest(undefined,undefined,false,fade).finally(()=>vi.unstubAllGlobals());
  const meshes=grove.install(kit);
  const camera=new T.PerspectiveCamera(60,16/9);
  camera.position.set(-39.873565,8.260906,-148.969474);
  const player={id:1,kind:'player',pos:{x:-44.5,y:5.725337,z:-144.5},height:1.7,hp:1,vel:{x:0,y:0,z:0}} as CharacterView;
  camera.lookAt(-44.5,6.745337,-144.5);
  grove.update(camera,1/60,[player]);
  expect(count.value).toBe(1);
  const bark=grove.stems[0].transform;
  const crown=new T.Matrix4();
  meshes.find(m=>m.name.endsWith('-near')&&m.count)!.getMatrixAt(0,crown);
  for(const [slots,m] of [[roots,bark],[forks,crown]] as const) {
    expect(slots.value[0].toArray().map(Math.fround)).toEqual([...m.elements.slice(12,15).map(Math.fround),0]);
  }
  const wood=new T.ShaderMaterial({defines:{WELDED:1}});
  fade.bindTree(wood);
  const shader={vertexShader:wood.vertexShader,fragmentShader:wood.fragmentShader,uniforms:wood.uniforms};
  wood.onBeforeCompile(shader as T.WebGLProgramParametersWithUniforms,{} as T.WebGLRenderer);
  expect(shader.uniforms.openCherry).toBe(roots);
  expect(shader.uniforms.cherryScreen).toBe(fade.cherryScreen);
  expect(shader.uniforms.cherryCount).toBe(count);
  expect(shader.fragmentShader).toContain('treeCoverage(p-cameraPosition)');

  // Same camera, no frustum rebuild. A motionless ambusher sits on the
  // projected trunk line, at the limit measured from the player, not the eye.
  const guard:CharacterView={...player,id:2,kind:'ninja',awareness:'unaware',anim:'idle',pos:{x:-68.5,y:5.7,z:-112.5}};
  grove.update(camera,1/60,[player,guard]);
  expect(fade.screens.count.value).toBe(1);
  expect(count.value).toBe(0);
  expect(fade.chest.value.w).toBe(1);
  guard.pos.z+=.01;
  grove.update(camera,1/60,[player,guard]);
  expect(count.value).toBe(1);
  camera.userData.overview=true;
  grove.update(camera,1/60,[player]);
  expect(count.value).toBe(0);
  wood.dispose();
  for(const m of [...meshes,...grove.meshes]) m.dispose();
  for(const m of grove.meshes) {m.geometry.dispose();(m.material as T.Material).dispose();}
  kit.dispose();
});

it('keeps the hidden clearing screened after its guard leaves, not the reverse view',()=>{
  const level=makeTestLevel();
  level.terrain=terrainFromFn(-24,-24,1,49,49,()=>0);
  level.paths=[];level.zones=[];level.decor=[];
  level.solids=[{id:2,leg:1,tag:'find-stone',material:'rock',box:box3(-.25,-.6,-16.25,.25,.5,-15.75)}];
  level.growths=[{id:1,trails:['sakura-hidden'],bounds:[],clearings:[{pos:{x:0,y:0,z:-11},radius:7.5}]}];
  const grove=new Grove(level),{cherries}=grove.fade;
  const stem=new Stem({id:1,tag:'trunk',material:'wood',box:box3(-.4,-.6,2.6,.4,2.6,3.4)},true);
  cherries.plant(stem,new T.Matrix4().setPosition(0,0,3));
  const camera=new T.PerspectiveCamera(60,16/9);
  const player={kind:'player',pos:{x:0,y:0,z:0},height:1.7,vel:{x:0,y:0,z:0}} as CharacterView;
  for(const [eye,z,expected] of [[6,0,0],[0,6,1],[6,0,0]]) {
    camera.position.set(0,2,eye);player.pos.z=z;camera.lookAt(0,1,z);
    grove.update(camera,1/60,[player]);
    expect(cherries.count.value).toBe(expected);
  }
  for(const m of grove.meshes) {m.dispose();m.geometry.dispose();(m.material as T.Material).dispose();}
});

it('feathers the two draws identically and leaves adjacent, rear and beyond-player trees intact',()=>{
  const fade=new FoliageFade(),{cherries}=fade;
  const eye=new T.Vector3(0,2,6),chest=new T.Vector4(0,1,0,1);
  for(const [x,z] of [[0,3],[2,4],[0,-1],[0,8],[300,300]]) {
    const stem=new Stem({id:1,tag:'trunk',material:'wood',box:box3(x-.4,-.6,z-.4,x+.4,2.6,z+.4)},true);
    cherries.plant(stem,new T.Matrix4().setPosition(x+.3,0,z));
  }
  let previous=0;
  for(let i=0;i<=20;i++) {
    eye.x=chest.x=-1.14-.03*i;
    cherries.update(eye,chest,fade.screens);
    const n=cherries.count.value;
    expect(n).toBeLessThanOrEqual(1);
    const coverage=n?cherries.roots.value[0].w:1;
    if(n) expect(cherries.forks.value[0].w).toBe(coverage);
    expect(coverage-previous).toBeGreaterThanOrEqual(0);
    expect(coverage-previous).toBeLessThan(.08);
    previous=coverage;
  }
  expect(previous).toBe(1);
});
