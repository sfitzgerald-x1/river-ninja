import * as T from 'three';
import { expect, it, vi } from 'vitest';
import { box3 } from '../../core/math';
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
      expect(shader.vertexShader).toContain('vGroveBand.x*=smoothstep(.26*span,.37*span,distance(cameraPosition,fork))');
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
