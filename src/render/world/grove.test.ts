import * as T from 'three';
import { expect, it } from 'vitest';
import type { CharacterView } from '../../core/contract';
import { makeTestLevel } from '../../core/testLevel';
import { box3 } from '../../core/math';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { Grove } from './grove';
import { FoliageFade } from './foliageFade';
import { mapleLeaves } from './leaves';
import { ground } from './ground';
import { walkStudy } from '../../poc/world-art/walk';
import { fanBrush } from './foliage';
import { plantGeometry } from './trees';

function release(grove: Grove) {
  for (const depth of new Set(grove.meshes.map(m => m.customDepthMaterial))) depth?.dispose();
  for (const mesh of grove.meshes) mesh.dispose();
  for (const geometry of new Set(grove.meshes.map(m => m.geometry))) geometry.dispose();
  for (const material of new Set(grove.meshes.map(m => m.material as T.Material))) material.dispose();
}

it.each(['cedar','pine','maple','summer','blossom','bamboo'])('pairs all %s study stems with authored solids',kind=>{
  const level=walkStudy(false,false,kind);
  const solids=level.solids.filter(s=>s.tag==='trunk');
  expect(level.decor.filter(d=>d.tag===kind).length).toBeGreaterThan(50);
  expect(solids.length).toBe(level.decor.filter(d=>['pine','maple','blossom','bamboo'].includes(d.kind)).length);
  const grove=new Grove(level);
  expect(grove.stems.length).toBe(solids.length);
  expect(grove.trees.some(tree=>tree.scenery)).toBe(false);
  const crowns=grove.meshes.filter(m=>m.name.startsWith(`${kind}-`) && m.name.endsWith('-near'));
  expect(crowns.length).toBeGreaterThan(0);
  for(const m of crowns) {
    const material=m.material as T.Material;
    expect(material.defines?.INK_TREE_DOOR).toBe(1);
    expect(m.customDepthMaterial?.defines?.INK_TREE_DOOR).toBeUndefined();
  }
  if(kind==='blossom') expect(level.decor.filter(d=>d.kind==='maple')).toHaveLength(0);
  if(kind==='summer') {
    expect(grove.trees.filter(t=>t.kind==='summer' && t.stem.forked).length).toBeGreaterThan(50);
    expect(grove.meshes.some(m=>m.name==='summer-horizon')).toBe(true);
  }
  release(grove);
});

it('opens for the first attack warning even before a phantom materializes, not for mere proximity',()=>{
  const grove=new Grove(makeTestLevel()),camera=new T.PerspectiveCamera();
  camera.position.set(0,2,6);
  const player={id:7,kind:'player',height:1.8,pos:{x:0,y:0,z:0},vel:{x:0,y:0,z:0},hp:5} as CharacterView;
  const phantom:CharacterView={...player,id:8,kind:'ninja',awareness:'alert',targetId:7,presence:0};
  const frame=(v:CharacterView)=>{
    grove.update(camera,1/60,[player,v]);
    return grove.bodyCover.strength.value;
  };
  expect(frame(phantom)).toBe(0);
  expect(frame({...phantom,telegraph:'leap'})).toBe(1);
  expect(frame({...phantom,telegraph:'leap',feint:true})).toBe(0);
  expect(frame({...phantom,presence:1})).toBe(0);
  const wisp:CharacterView={...phantom,ninjaClass:'wisp',presence:1,targetId:null,telegraph:'rush',pos:{x:13,y:0,z:0}};
  expect(frame(wisp)).toBe(1);
  expect(frame({...wisp,targetId:9})).toBe(0);
  expect(frame({...wisp,pos:{x:13.01,y:0,z:0}})).toBe(0);
  grove.bodyCover.snow=c=>c.column(0,-3,-4,6,.4);
  for(let i=0;i<40;i++) frame(phantom);
  expect(grove.bodyCover.strength.value).toBe(1);
  camera.userData.cinematic=true;
  expect(frame({...phantom,telegraph:'leap'})).toBe(0);
  expect(grove.fade.chest.value.w).toBe(0);
  expect(grove.fade.survey.value).toBe(false);
  camera.userData.cinematic=false;
  expect(frame(phantom),'freshly sampled full cover on the return frame').toBe(1);
  expect(frame({...phantom,telegraph:'leap'})).toBe(1);
  grove.update(camera.clone(),1/60,[player]);
  expect(grove.bodyCover.strength.value).toBe(1);
  grove.bodyCover.snow=undefined;
  grove.update(camera.clone(),1/60,[player]);
  expect(grove.bodyCover.strength.value).toBe(0);
  release(grove);
});

it('keeps cedar skirts distinct after kit installation, with one bole per tree and a shared horizon',()=>{
  const level=makeTestLevel();level.solids=[];level.zones=[];
  level.decor=['cedar','cryptomeria'].map((tag,id)=>({kind:'pine',tag,id,pos:{x:4*id,y:0,z:0},scale:1,seed:id,yaw:0}));
  level.solids.push({id:1,tag:'trunk',shape:'cylinder',material:'wood',box:box3(-.31,-.6,-.31,.31,6,.31)});
  const partial=new Grove(level);
  expect(partial.stems).toHaveLength(1);
  partial.update(new T.Vector3());
  expect(partial.meshes.filter(m=>m.visible).map(m=>m.count)).toEqual([1]);
  release(partial);
  level.solids.push({id:2,tag:'trunk',shape:'cylinder',material:'wood',box:box3(3.69,-.6,-.31,4.31,6,.31)});
  const grove=new Grove(level);
  expect(grove.trees).toHaveLength(0);
  expect(grove.stems.map(s=>s.bark)).toEqual([3,3]);
  grove.install({variants:new Map(),dispose(){}});
  for(const [z,target] of [[0,'near'],[70,'far'],[215,'horizon']] as const) {
    grove.update(new T.Vector3(0,1,z));
    const active=grove.meshes.filter(m=>m.visible);
    expect(active).toHaveLength(1);
    expect(active[0].name).toMatch(new RegExp(`cedar-.*${target}$`));
    expect(active[0].count).toBe(2);
    active[0].geometry.computeBoundingBox();
    expect(active[0].geometry.boundingBox!.max.y).toBeGreaterThan(9);
  }
  release(grove);
});

it('keeps dwarf bamboo and maple scrub low at both distances, even after forest streaming',()=>{
  const level=makeTestLevel();level.solids=[];level.zones=[];level.paths=[];
  level.backdrop.snow={line:47,full:61};
  level.decor=[0,1,2,3].map(id=>({id,seed:id,yaw:id,pos:{x:id,y:0,z:0},
    kind:id?'maple':'grass',tag:id?'shrub':'sasa',scale:id ? .45 : 1.1}));
  const grove=new Grove(level), leaves=mapleLeaves(level);
  expect(grove.stems).toHaveLength(0);
  expect(grove.trees).toHaveLength(0);
  const eye=new T.Vector3();
  leaves.update(eye,0);
  expect(leaves.mesh.count).toBe(0); // scrub isn't a canopy shower
  leaves.mesh.geometry.dispose();leaves.mesh.material.dispose();leaves.mesh.dispose();
  for(const installed of [false,true]) {
    if(installed) grove.install({variants:new Map(),dispose(){}});
    for(const [z,lod] of [[0,'near'],[74,'far']] as const) {
      grove.update(eye.set(0,1,z));
      for(const kind of ['sasa','scrub']) {
        const m=grove.meshes.find(m=>m.name===`${kind}-0-${lod}`)!;
        expect(m.count).toBe(kind==='sasa'?1:3);
        const defs=(m.material as T.MeshLambertMaterial).defines;
        expect(defs?.INK_PETALS).toBeUndefined();
        expect(!!defs?.FROST).toBe(kind==='sasa');
        m.computeBoundingBox();
        // The shared base owns the roots even at arm's length.
        const rooted=kind==='scrub'?grove.meshes.find(mesh=>mesh.name==='scrub-0-far')!:m;
        rooted.computeBoundingBox();
        expect(rooted.boundingBox!.min.y).toBeLessThan(0);
        expect(m.boundingBox!.max.y).toBeLessThan(1.3);
        const p=m.geometry.attributes.position;
        let width=0;
        for(let i=0;i<p.count;i++) width=Math.max(width,Math.hypot(p.getX(i),p.getZ(i)));
        expect(width).toBeLessThan(kind==='sasa' ? .75 : 2.7);
      }
    }
  }
  grove.update(eye.set(0,1,132));
  expect(grove.meshes.some(m=>m.visible)).toBe(false);
  release(grove);
});

it('splits only Watch maple dabs, sharing both fan templates and retaining the wood gutter',()=>{
  const level=makeTestLevel();level.zones=[];level.paths=[];
  level.terrain=terrainFromFn(70,410,2,32,64,()=>51);
  level.solids=[{id:7,tag:'watch-gallery',material:'wood',box:box3(105,80,510,110,81,515)}];
  level.decor=[486,505].map((z,id)=>({id,seed:id,yaw:0,pos:{x:100,y:51,z},kind:'maple',tag:'shrub',scale:.5}));
  const grove=new Grove(level);
  for(const lod of ['near','far']) {
    const [bank,firs]=grove.meshes.filter(m=>m.name===`scrub-0-${lod}`);
    expect(bank.geometry).toBe(firs.geometry);
    const stamp=(m:T.Mesh)=>(m.material as T.MeshLambertMaterial).map as T.DataTexture;
    const alpha=(t:T.DataTexture,x:number,y:number)=>t.image.data![4*(512*y+x)+3];
    const fine=stamp(bank),plain=stamp(firs);
    expect(fine).not.toBe(plain);
    expect(alpha(fine,20,20)).toBe(255);
    expect(alpha(fine,304,256)).toBe(255);
    // At the middle dab, the old tip now fits in one third of the span.
    for(let x=-35;x<=35;x++) expect(alpha(fine,304+x,256)).toBeGreaterThanOrEqual(alpha(plain,304+3*x,256));
    const coverage=(t:T.DataTexture)=>{
      const data=t.image.data!;
      let n=0;
      for(let i=3;i<data.length;i+=4) if(data[i]>38) n++;
      return n;
    };
    expect(coverage(fine)).toBeGreaterThan(coverage(plain));
  }
  release(grove);
});

it('keeps independent paint weights even on steep, subdivided terrain',()=>{
  const data=terrainFromFn(0,0,1,2,2,(x,z)=>x*(3+z));
  data.paint=[0,2,1,2];
  const mesh=ground(data,new T.MeshBasicMaterial(),[]), {paintMix,position}=mesh.geometry.attributes;
  expect(position.count).toBeGreaterThan(4);
  for(let i=0;i<position.count;i++) {
    const x=position.getX(i),z=position.getZ(i);
    expect(paintMix.getX(i)).toBeCloseTo((1-x)*(1-z),2);
    expect(paintMix.getY(i)).toBeCloseTo((1-x)*z,2);
    expect(paintMix.getZ(i)).toBeCloseTo(x,2);
  }
  mesh.geometry.dispose();mesh.material.dispose();
});

it('leans slope bamboo downhill without new blockers and keeps the summer tag',()=>{
  const level=makeTestLevel();
  level.terrain=terrainFromFn(0,0,1,11,11,x=>x*2);
  level.solids=[];level.zones=[];
  const pos={x:4,y:8,z:3};
  level.decor=[{id:1,kind:'bamboo',tag:'slope',pos,seed:1,scale:1,yaw:0},
    {id:2,kind:'maple',tag:'slope summer',pos:{x:5,y:10,z:3},seed:42,scale:1,yaw:0}];
  const grove=new Grove(level);
  expect(level.solids).toHaveLength(0);
  expect(grove.stems).toHaveLength(2);
  const stem=grove.stems[0],start=stem.transform.clone();
  expect(start.elements[4]).toBeLessThan(-.25);
  expect(start.elements[12]).toBe(pos.x);
  expect(grove.meshes.some(m=>m.name.includes('summer'))).toBe(true);
  grove.update(new T.Vector3(4,10,5));
  expect(stem.transform.equals(start)).toBe(true);
  release(grove);
});

it('beds slope canes in the final ground and leaves only brush on rock faces',()=>{
  const level=makeTestLevel();
  level.solids=[]; level.zones=[]; level.paths=[];
  level.terrain=terrainFromFn(0,0,1,15,15,x=>x<7 ? 1.5*x : 10.5+3*(x-7));
  level.decor=[4,10].map(x=>({id:x,kind:'bamboo',tag:'slope',pos:{x,y:30,z:5},seed:1,scale:1,yaw:0}));
  const grove=new Grove(level);
  expect(grove.stems).toHaveLength(1);
  expect(grove.stems[0].transform.elements[13]).toBeCloseTo(6-.6);
  expect(grove.meshes.some(m=>m.name.startsWith('bush-'))).toBe(true);
  release(grove);
});

it('never fills an authored clearing with uncollidable thicket canes', () => {
  const level = makeTestLevel();
  level.terrain = terrainFromFn(0, 0, 1, 11, 11, (x, z) => x * .36 + z * .05);
  level.decor = []; level.solids = [];
  level.zones = [{ id: 341, kind: 'thicket', box: box3(0, 0, 0, 10, 6, 10) }];
  const grove = new Grove(level);
  expect(grove.stems).toHaveLength(0);
  for (const z of [1, 44]) {
    grove.update(new T.Vector3(0, 2, z));
    expect(grove.meshes).toHaveLength(0);
  }
  release(grove);
});

it.each(['5 m relief', 'raised solid', 'broken slope'])('roots each stealth blade on %s and caps tips at both LODs', fixture => {
  const raised = fixture === 'raised solid', level = makeTestLevel();
  level.terrain = terrainFromFn(0, 0, 1, 11, 5, (x, z) => fixture === 'broken slope'
    ? 5 - Math.abs(x - 5) - Math.abs(z - 2) : x / 2);
  const terrain = new Heightfield(level.terrain);
  level.decor = [];
  level.solids = raised ? [{ id: 1, material: 'rock', box: box3(0, 0, 0, 10, 8, 4) }] : [];
  const box = box3(0, raised ? 8 : 0, 0, 10, raised ? 8.85 : 6.2, 4);
  level.zones = [{ id: 2, kind: 'grass', box }];
  const grove = new Grove(level), matrix = new T.Matrix4();
  for (const z of [0, 55]) {
    grove.update(new T.Vector3(5, 6, z));
    const template = plantGeometry('cover', 0, z === 0), local = template.attributes.position;
    const point = new T.Vector3(), limit = raised ? .85 : 1.2;
    let count = 0, worstRoot = -Infinity, error = 0;
    for (const mesh of grove.meshes) {
      const pos = mesh.geometry.attributes.position;
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix);
        // Check each clump even when a sloping patch is batched into one instance.
        for (let start = 0; start < pos.count; start += local.count) {
          const offsets: number[] = [];
          for (let j = 0; j < local.count; j++) {
            const { x, y, z } = point.fromBufferAttribute(pos, start + j).applyMatrix4(matrix);
            const offset = y - Math.max(box.min.y, terrain.height(x, z));
            offsets.push(offset);
            // Each four-vertex blade begins at its buried foot.
            if (j % 4 === 0) worstRoot = Math.max(worstRoot, offset);
          }
          const tip = Math.max(...offsets);
          expect(tip).toBeGreaterThan(.9 * limit);
          expect(tip).toBeLessThanOrEqual(limit + 1e-5);
          offsets.forEach((h, j) => { error = Math.max(error, Math.abs(h - local.getY(j) * tip)); });
          count++;
        }
      }
    }
    expect(count).toBe(65);
    expect(worstRoot).toBeLessThan(0);
    expect(error).toBeLessThan(1e-5);
    template.dispose();
  }
  release(grove);
});

it('tracks a moving player without re-packing trees and clears survey / absent actors',()=>{
  const level=makeTestLevel();level.zones=[];level.paths=[];level.solids=[];
  level.decor=[{kind:'pine',id:1,yaw:0,scale:1,pos:{x:0,y:0,z:2},seed:1}];
  const grove=new Grove(level),camera=new T.PerspectiveCamera(60,16/9,.1,150);
  const player={kind:'player',height:1.8,pos:{x:0,y:0,z:0}} as import('../../core/contract').CharacterView;
  camera.position.set(0,2,5);
  grove.update(camera,0,[player]);
  const versions=()=>grove.meshes.map(m=>m.instanceMatrix.version),before=versions();
  const chest=grove.fade.chest.value;
  expect(chest.toArray()).toEqual([0,1.08,0,1]);
  player.pos.x=.45;
  expect(grove.update(camera,0,[player])).toBe(false);
  expect(chest.x).toBe(.45);
  expect(versions()).toEqual(before);
  grove.update(camera);
  expect(chest.w).toBe(0);
  camera.userData.overview=true;grove.update(camera,0,[player]);
  expect(chest.w).toBe(0);
  camera.userData.overview=false;player.pos.z=40;grove.update(camera,0,[player]);
  expect(chest.w).toBe(0);
  release(grove);
});

it.each(['scrub','bush','shrub'])('bends both tiers of %s without fading either tier, their caster or the ferns',tag=>{
  const level=makeTestLevel();level.zones=[];level.paths=[];level.solids=[];
  level.decor=[
    {kind:'grass',tag:'fern',id:1,yaw:0,scale:1,pos:{x:0,y:0,z:1},seed:1},
    {kind:tag==='scrub'?'maple':'grass',tag:tag==='bush'?'bush':'shrub',id:2,yaw:0,scale:1.7,pos:{x:0,y:0,z:2},seed:2},
  ];
  const grove=new Grove(level);
  const [leaf,root]=grove.meshes.filter(m=>m.name.startsWith(tag==='scrub'?'scrub-':'bush-'));
  const fern=grove.meshes.find(m=>m.name.startsWith('fern-')&&m.castShadow)!;
  expect(leaf.material).toBe(root.material);
  expect(root.customDepthMaterial).toBe(fern.customDepthMaterial);
  expect(root.customDepthMaterial!.defines?.INK_TREE_DOOR).toBeUndefined();
  expect((fern.material as T.Material).defines?.INK_TREE_DOOR).toBeUndefined();
  const shader={...T.ShaderLib.lambert,uniforms:{...T.ShaderLib.lambert.uniforms}} as T.WebGLProgramParametersWithUniforms;
  (leaf.material as T.Material).onBeforeCompile(shader,{} as T.WebGLRenderer);
  expect(shader.uniforms.coverPressure).toBeDefined();
  expect(shader.uniforms.groveChest).toBeUndefined();
  expect(shader.uniforms.groveFringe).toBeUndefined();
  expect(shader.uniforms.cherryScreen).toBeUndefined();
  expect(shader.fragmentShader).not.toContain('treeCoverage(');
  release(grove);
});

it('permits a lens cut on leaves and twigs, not trunks, cane tips or the pressure brush',()=>{
  const fade=new FoliageFade(undefined,{value:0});
  for(const [kind,alphaTest] of [['leaf',.33],['twig',0],['bark',0],['cane',.15],['brush',.15]] as const) {
    const material=new T.MeshLambertMaterial({alphaTest});
    if(kind==='cane') material.defines={INK_CANE_TIPS:1};
    if(kind==='twig') material.defines={INK_CROWN_END:42};
    if(kind==='brush') fade.bind(material); else fade.bindTree(material);
    const shader={...T.ShaderLib.lambert,uniforms:{...T.ShaderLib.lambert.uniforms}} as T.WebGLProgramParametersWithUniforms;
    material.onBeforeCompile(shader,{} as T.WebGLRenderer);
    const veil=kind==='leaf'||kind==='twig';
    expect(shader.fragmentShader.includes('max(groveStrength,lensCut)')).toBe(veil);
    expect(shader.fragmentShader.includes('if(groveInkPass) gl_FragColor.a*=1.-lensCut*(1.-canopyCoverage)')).toBe(veil);
    if(veil) {
      expect(shader.uniforms.groveLens2).toBe(fade.lensRadius2);
      expect(shader.uniforms.groveStrength).toBe(fade.strength);
      expect(shader.fragmentShader).toContain('if(!beforePlayer(ray,groveChest.xyz-cameraPosition)) return 1.');
    }
    material.dispose();
  }
});

it('shortens just the canopy veil when a wall pulls the lens into the player’s brush',()=>{
  const fade=new FoliageFade(undefined,{value:0});
  fade.chest.value.set(0,1,0,1);
  const radius=(z:number,y=1)=>{
    fade.updateFringe(new T.Vector3(0,y,z),[]);
    return Math.sqrt(fade.lensRadius2.value);
  };
  expect(radius(6)).toBe(2);
  expect(radius(3)).toBe(1.5);
  expect(radius(1.2)).toBeCloseTo(.4);
  expect(Math.hypot(.45,1.2-.2)).toBeGreaterThan(radius(1.2));
  expect(radius(1.2,4)).toBeCloseTo(.4);
  expect(radius(.7)).toBe(0);
});

it('keeps the shared fringe closed looking into the hidden clearing, even with no guard',()=>{
  const level=makeTestLevel();
  level.terrain=terrainFromFn(-24,-24,1,49,49,()=>0);
  level.zones=[];level.paths=[];
  level.solids=[{id:2,leg:1,tag:'find-stone',material:'rock',box:box3(-.25,-.6,-5.25,.25,.5,-4.75)}];
  level.decor=[{kind:'grass',tag:'shrub',id:1,pos:{x:0,y:0,z:2},seed:1,scale:2,yaw:0}];
  level.growths=[{id:1,trails:['sakura-hidden'],bounds:[],clearings:[{pos:{x:0,y:0,z:0},radius:7.5}]}];
  const camera=new T.PerspectiveCamera(60,16/9);
  const player={id:1,kind:'player',height:1.7,hp:1,pos:{x:0,y:0,z:9},vel:{x:0,y:0,z:0}} as CharacterView;
  const grove=new Grove(level), {chest,fringe,cherryScreen}=grove.fade;
  // The palisade can push the eye inside the two-metre lens opening.
  camera.position.set(0,1.8,10);camera.lookAt(0,1,0);
  grove.update(camera,1/60,[player]);
  expect(chest.value.w).toBe(1);
  expect(fringe.value).toBe(0);
  expect(cherryScreen.value).toEqual(new T.Vector4(0,-10,8.5,1));
  // Same camera: the player has entered the authored disk.
  player.pos.z=6;
  grove.update(camera,1/60,[player]);
  expect(fringe.value).toBe(1);
  expect(cherryScreen.value.w).toBe(0);
  player.pos.z=9;
  grove.update(camera,1/60,[player]);
  expect(fringe.value).toBe(0);
  expect(cherryScreen.value).toEqual(new T.Vector4(0,-10,8.5,1));
  camera.lookAt(0,1,16);
  grove.update(camera,1/60,[player]);
  expect(fringe.value).toBe(1);
  expect(cherryScreen.value.w).toBe(0);
  player.pos.z=60;camera.position.z=66.5;camera.lookAt(0,1,0);
  grove.update(camera,1/60,[player]);
  expect(fringe.value).toBe(1);
  expect(cherryScreen.value.w).toBe(0);
  release(grove);
});

it('withdraws the fringe, not the player opening, for a waiting rig even on a stationary camera',()=>{
  const level=makeTestLevel();level.zones=[];level.paths=[];level.solids=[];
  level.decor=[{kind:'grass',tag:'shrub',id:1,yaw:0,scale:2,pos:{x:0,y:0,z:2},seed:1}];
  const grove=new Grove(level), camera=new T.PerspectiveCamera(60,16/9);
  camera.position.set(0,1,6.5);camera.lookAt(0,1,0);
  const player={id:1,kind:'player',height:1.7,hp:1,pos:{x:0,y:0,z:0},vel:{x:0,y:0,z:0}} as CharacterView;
  // The scarf or blade can reach in even when the torso is clear of the ray.
  const waiting:CharacterView={...player,id:2,kind:'ninja',awareness:'unaware',pos:{x:2.8,y:0,z:-10}};
  const {chest,fringe}=grove.fade;
  grove.update(camera,1/60,[player]);
  expect(fringe.value).toBe(1);
  for(const awareness of ['unaware','suspicious','searching'] as const) {
    grove.update(camera,1/60,[player,{...waiting,awareness}]);
    expect(fringe.value).toBe(0);
    expect(grove.fade.cherryScreen.value.w).toBe(0);
    expect(chest.value.w).toBe(1);
  }
  for(const gone of [{...waiting,hp:0},{...waiting,presence:0},{...waiting,awareness:'alert' as const}]) {
    grove.update(camera,1/60,[player,gone]);
    expect(fringe.value).toBe(1);
  }
  // Same centre: a red scarf leaves a partial opening; the longer white
  // scarf can reach the centre ray. Keep the tightest of multiple bounds.
  waiting.pos={x:4,y:.17,z:0};
  const white:CharacterView={...waiting,id:3,ninjaClass:'phantom'};
  grove.update(camera,1/60,[player,waiting]);
  expect(fringe.value).toBeGreaterThan(0);
  expect(fringe.value).toBeLessThan(1);
  grove.update(camera,1/60,[player,waiting,white]);
  expect(fringe.value).toBe(0);
  waiting.pos={x:0,y:0,z:12}; // behind the lens
  grove.update(camera,1/60,[player,waiting]);
  expect(fringe.value).toBe(1);
  waiting.pos={x:10,y:0,z:0}; // entirely beside the opening
  grove.update(camera,1/60,[player,waiting]);
  expect(fringe.value).toBe(1);
  waiting.pos={x:0,y:0,z:-40};
  grove.update(camera,1/60,[player,waiting]);
  expect(fringe.value).toBe(0);
  waiting.pos.z=-41;
  grove.update(camera,1/60,[player,waiting]);
  expect(fringe.value).toBeGreaterThan(0);
  expect(fringe.value).toBeLessThan(1);
  camera.userData.overview=true;
  grove.update(camera,1/60,[player]);
  expect(chest.value.w).toBe(0);
  release(grove);
});

it('folds the last 105 bush shadow triangles from the portrait eye before the 96 m cutoff',()=>{
  const level=makeTestLevel();level.zones=[];level.paths=[];level.solids=[];
  level.decor=[{kind:'grass',tag:'bush',id:1,yaw:0,scale:1,pos:{x:0,y:0,z:0},seed:1}];
  const grove=new Grove(level),camera=new T.PerspectiveCamera(60,9/16,.1,150);
  const base=grove.meshes[1],depth=base.customDepthMaterial!;
  expect(base.castShadow).toBe(true);
  expect(base.geometry.index!.count/3).toBe(105);
  expect(depth).toBeInstanceOf(T.MeshDepthMaterial);
  function compile(material:T.Material,lib:typeof T.ShaderLib.depth) {
    const shader={...lib,uniforms:{...lib.uniforms}} as T.WebGLProgramParametersWithUniforms;
    material.onBeforeCompile(shader,{} as T.WebGLRenderer);
    const view=material===depth?'brushEye':'cameraPosition';
    expect(shader.vertexShader).toContain(`vec3 groveDelta = instanceMatrix[3].xyz-${view};`);
    expect(shader.vertexShader).toContain('groveCoverage(length(groveDelta),groveFar)');
    expect(shader.vertexShader).toContain('transformed=mix(brushDetail.xyz,transformed,');
    expect(shader.uniforms.groveFar.value).toBe(96);
    return shader.uniforms.brushEye;
  }
  const eye=compile(depth,T.ShaderLib.depth);
  expect(compile(base.material as T.Material,T.ShaderLib.lambert)).toBeUndefined();
  const scene=new T.Scene(),sun=new T.OrthographicCamera(),group=new T.Group();
  const shadow=()=>base.onBeforeShadow({} as T.WebGLRenderer,scene,camera,sun,base.geometry,depth,group);
  // The CPU keeps this instance for another metre. The light must already
  // see zero-area triangles at 96 m, even before the next compaction.
  for(const [distance,count] of [[95.9,1],[96.1,1],[97.2,0]]) {
    camera.position.z=distance;
    grove.update(camera);
    expect(base.count).toBe(count);
    camera.updateMatrixWorld();
    shadow();
    expect(eye.value.z).toBe(distance);
  }
  // Keep the caster live in both views. The second eye doesn't need to
  // rerun simulation or re-pack instances to move the shadow fold.
  camera.position.z=87;
  grove.update(camera);
  expect(base.count).toBe(1);
  camera.updateMatrixWorld();
  shadow();
  expect(eye.value.z).toBe(87);
  camera.position.z=12;
  camera.updateMatrixWorld();
  shadow();
  expect(eye.value.z).toBe(12);
  release(grove);
});

it('retains the full fern caster footprint near the player, not just the coloured quills',()=>{
  const level=makeTestLevel();level.zones=[];level.paths=[];level.solids=[];
  level.decor=[{kind:'grass',tag:'fern',id:1,yaw:0,scale:1,pos:{x:0,y:0,z:0},seed:1}];
  const grove=new Grove(level), [detail,base]=grove.meshes;
  grove.update(new T.Vector3(0,0,6));
  expect(detail.castShadow).toBe(false);
  expect(base.castShadow && base.count).toBe(1);
  const shader={...T.ShaderLib.depth,uniforms:{...T.ShaderLib.depth.uniforms}} as T.WebGLProgramParametersWithUniforms;
  base.customDepthMaterial!.onBeforeCompile(shader,{} as T.WebGLRenderer);
  expect(shader.vertexShader).not.toContain('brushDetail.w');
  expect(shader.vertexShader).toContain('transformed=mix(brushDetail.xyz,transformed,vGroveBand.x)');
  // The outer band is fully open at 6 m. Sum the nine unscaled fronds'
  // plan areas (overlap included) before the alpha stamp.
  const {index,attributes:{position}}=base.geometry;
  const point=(i:number)=>new T.Vector3().fromBufferAttribute(position,index!.getX(i));
  let area=0;
  for(let i=0;i<index!.count;i+=3) {
    const a=point(i);
    area+=Math.abs(point(i+1).sub(a).cross(point(i+2).sub(a)).y)/2;
  }
  expect(area).toBeCloseTo(.582,2);
  release(grove);
});

it.each(['fern','bush','shrub'])('draws one common %s base through the detail fade and the shadow pass',tag=>{
  const level=makeTestLevel();level.zones=[];level.paths=[];level.solids=[];
  level.decor=[23.99,24.01].map((x,id)=>({kind:tag==='shrub'?'maple':'grass',tag,id,
    pos:{x,y:0,z:0},scale:1,yaw:0,seed:id}));
  const grove=new Grove(level), eye=new T.Vector3(24,0,0);
  const [near,far]=grove.meshes;
  expect(grove.meshes).toHaveLength(2);
  expect(near.castShadow).toBe(false);
  expect(far.castShadow).toBe(true);
  expect(near.material).toBe(far.material);
  const material=near.material as T.MeshLambertMaterial;
  expect(material.defines?.INK_BRUSH_LOD).toBe(1);
  const shader={...T.ShaderLib.lambert,uniforms:{...T.ShaderLib.lambert.uniforms}};
  material.onBeforeCompile(shader as T.WebGLProgramParametersWithUniforms,{} as T.WebGLRenderer);
  expect(shader.vertexShader).toContain('float blend=smoothstep(21.,30.,length(groveDelta))');
  expect(shader.vertexShader).toContain('brushDetail.w>.5 ? 1.-blend : brushDetail.w<-.5 ? mix(.07,1.,blend) : 1.');
  expect(shader.vertexShader).toContain('transformed=mix(brushDetail.xyz,transformed,span*vGroveBand.x)');
  const triangles=new Set<string>();
  for(const mesh of [near,far]) {
    const {index,attributes:{brushDetail:centres}}=mesh.geometry;
    const a=new T.Vector3(),b=new T.Vector3();
    let maxError=0;
    for(let i=0;i<index!.count;i++) {
      const k=index!.getX(i);
      if((centres.getW(k)>0)!==(mesh===near)) throw Error('wrong brush tier');
      if(i%3===0) {
        a.fromBufferAttribute(centres,k);
        const triangle=[0,1,2].map(j=>b.fromBufferAttribute(mesh.geometry.attributes.position,index!.getX(i+j)).toArray().join(',')).sort().join(';');
        if(triangles.has(triangle)) throw Error('shared stroke drawn twice');
        triangles.add(triangle);
      }
      maxError=Math.max(maxError,a.distanceTo(b.fromBufferAttribute(centres,k)));
    }
    expect(maxError).toBe(0); // every triangle folds to a point before retirement
  }
  if(tag==='bush') {
    const full=plantGeometry('bush',0,true);
    expect(triangles.size).toBe(full.index!.count/3);
    full.dispose();
  }
  for(const [d,n,f] of [[0,2,2],[21,2,2],[25.5,2,2],[30,2,2],[31.1,0,2],[33,0,2],[94,0,2],[98,0,0]]) {
    grove.update(eye.setZ(d));
    expect([near.count,far.count]).toEqual([n,f]);
  }
  release(grove);
});

it('turns the fine fern strokes with the lens but keeps both shadow bases',()=>{
  const level=makeTestLevel(); level.zones=[]; level.paths=[]; level.solids=[];
  // Opposite sides of the lens, in one 48 m stand.
  level.decor=[12,36].map((z,id)=>({kind:'grass',tag:'fern',id,pos:{x:0,y:0,z},scale:1,yaw:0,seed:id}));
  const grove=new Grove(level), eye=new T.PerspectiveCamera(60,1,.1,100);
  const [tips,base]=grove.meshes;
  eye.position.z=24;
  for(const z of [12,36,12]) {
    eye.lookAt(0,0,z); grove.update(eye);
    expect([tips.count,base.count]).toEqual([1,2]);
    expect(tips.instanceMatrix.array[14]).toBe(z);
    // Same position, first without a frustum, then with the very same matrix.
    grove.update(eye.position);
    expect([tips.count,base.count]).toEqual([2,2]);
    grove.update(eye);
    expect([tips.count,base.count]).toEqual([1,2]);
    expect(tips.instanceMatrix.array[14]).toBe(z);
  }
  release(grove);
});

it('omits redundant decor tufts inside cover, but keeps shrubs and separate elevations', () => {
  const level = makeTestLevel();
  level.terrain = terrainFromFn(0, 0, 1, 11, 11, x => x * .5);
  level.zones = [{ id: 1, kind: 'grass', box: box3(0, 0, 0, 6, 4.2, 6) }];
  level.decor = [[3, 1.5], [4, 2], [3, 7], [8, 4], [5, 2.5]].map(([x, y], id) => ({
    id, kind: 'grass', tag: id === 1 ? 'bush' : id === 4 ? 'shrub' : undefined, pos: { x, y, z: 3 }, scale: 1, yaw: 0, seed: id,
  }));
  const grove = new Grove(level);
  for (const z of [0, 50]) {
    grove.update(new T.Vector3(2, 2, z));
    const count = (kind: string) => grove.meshes.filter(m => m.name.startsWith(kind)).reduce((n, m) => n + m.count, 0);
    expect(count('grass')).toBe(2);
    expect(count(z === 0 ? 'bush-0-near' : 'bush-0-far')).toBe(2);
    expect(count('cover')).toBeGreaterThan(0);
  }
  grove.update(new T.Vector3(2, 2, 140));
  expect(grove.meshes.filter(m => m.name.startsWith('bush')).every(m => !m.visible)).toBe(true);
  release(grove);
});

it('shares geometry but lets each camera cull stands behind it after LOD changes', () => {
  const level = makeTestLevel();
  level.zones = [];
  level.decor = [-32, 32].map(z => ({ id: z + 35, kind: 'pine', pos: { x: 0, y: 0, z }, yaw: 0, seed: 2, scale: 1 }));
  const grove = new Grove(level);
  const camera = new T.PerspectiveCamera(60, 1, .1, 200);
  const frustum = new T.Frustum().setFromProjectionMatrix(camera.projectionMatrix);
  grove.update(camera.position);
  const active = grove.meshes.filter(m => m.visible);
  expect(active).toHaveLength(2);
  expect(active[0].geometry).toBe(active[1].geometry);
  expect(active.filter(m => !m.frustumCulled || frustum.intersectsObject(m))).toEqual([active[0]]);
  grove.update(new T.Vector3(0, 0, 37));
  expect(grove.meshes.filter(m => m.visible && frustum.intersectsObject(m)).map(m => m.name)).toEqual(['pine-2-far']);
  release(grove);
});

it.each(['pine', 'blossom', 'bamboo'] as const)('pairs %s across mm rounding without a second trunk at either LOD', kind => {
  const level = makeTestLevel();
  level.zones = [];
  level.solids = [{ id: 1, tag: 'trunk', climbable: true, material: 'wood',
    box: box3(-99.628, 3.4, -140.215, -99.027, 10.7, -139.615) }];
  level.decor = [{ id: 1, kind, pos: { x: -99.328, y: 3.5, z: -139.915 }, yaw: 1.72, scale: 1.25, seed: 57 }];
  const grove = new Grove(level);
  expect(grove.meshes.map(m => m.name)).toEqual([`${kind}-3-near`, `${kind}-3-far`, `${kind}-horizon`]);
  for (const [range, lod] of [[0, 0], [80, 1], [129, 1], [131, 1], [160, 1], [206, 2], [248, 2], [330, 2], [51, 0], [11, 0]]) {
    const p = new T.Vector3().copy(level.decor[0].pos);
    grove.update(p.clone().add(new T.Vector3(0, 0, range)));
    expect(grove.meshes.map(m => m.count)).toEqual([0, 1, 2].map(i => Number(i === lod)));
    const matrix = new T.Matrix4();
    grove.meshes[lod].getMatrixAt(0, matrix);
    const joint = new T.Vector3(0,kind==='bamboo' ? 4.1 : 0,0).applyMatrix4(matrix);
    if (kind === 'bamboo') {
      expect(joint.y-p.y).toBeGreaterThan(3);
      const slope=Math.hypot(matrix.elements[4],matrix.elements[6])/matrix.elements[5];
      expect(Math.atan(slope)*180/Math.PI).toBeGreaterThanOrEqual(2);
      expect(Math.atan(slope)*180/Math.PI).toBeLessThanOrEqual(8);
    }
    expect(joint.setY(p.y).distanceTo(p)).toBeLessThan(.0001);
  }
  expect(grove.meshes[2].geometry.index!.count / 3).toBeLessThanOrEqual(24);
  for (const mesh of grove.meshes) {
    mesh.geometry.computeBoundingBox();
    expect(mesh.geometry.boundingBox!.min.y).toBeGreaterThan(.5);
  }
  release(grove);
});

it('leaves sky between bamboo blades and tapers the last metre of both LODs',()=>{
  for(const near of [true,false]) {
    const g=plantGeometry('bamboo',3,near),p=g.attributes.position;
    let middle=0,top=0;
    for(let i=0;i<p.count;i++) {
      const width=Math.hypot(p.getX(i),p.getZ(i));
      if(p.getY(i)>7.4) top=Math.max(top,width);
      else middle=Math.max(middle,width);
      expect(g.attributes.uv.getX(i)).toBeLessThan(.15); // no opaque fan cards
    }
    expect(top).toBeLessThan(middle*.79);
    g.dispose();
  }
});

it('separates autumn, summer and cherry washes even before the forest kit loads',()=>{
  const level=makeTestLevel();level.zones=[];level.solids=[];
  level.decor=(['maple','summer','blossom'] as const).map((season,id)=>({
    id,kind:season==='blossom'?'blossom':'maple',tag:season==='summer'?season:undefined,
    pos:{x:id*6,y:0,z:0},scale:1,yaw:0,seed:42,
  }));
  const grove=new Grove(level);
  expect(new Set(grove.meshes.map(m=>m.material)).size).toBe(1);
  for(const tier of ['near','far']) {
    const hue=(kind:string)=>{
      const m=grove.meshes.find(m=>m.name.startsWith(kind+'-')&&m.name.endsWith(tier))!;
      const wash=m.geometry.attributes.fanWash;
      expect(new Set(wash.array)).toEqual(new Set([kind==='blossom'?1:kind==='maple'?2:0]));
      const {color,uv}=m.geometry.attributes, sum=new T.Color(0);
      for(let i=0;i<color.count;i++) if(uv.getX(i)>.15) sum.add(new T.Color().fromBufferAttribute(color,i));
      return sum.multiplyScalar(1/Math.max(sum.r,sum.g,sum.b)).getHSL({h:0,s:0,l:0},T.SRGBColorSpace).h;
    };
    const autumn=hue('maple');
    expect(autumn).toBeGreaterThan(hue('blossom')+.015);
    expect(autumn).toBeLessThan(.13);
    expect(hue('summer')).toBeGreaterThan(.15);
  }
  release(grove);
});

it('uses volumetric vegetation at both distances; far trees reduce mesh cost', () => {
  for (const kind of ['pine', 'blossom', 'bamboo', 'grass', 'reeds', 'bush'] as const) {
    const near = plantGeometry(kind, 0, true), far = plantGeometry(kind, 0, false);
    expect(far.index!.count).toBeLessThan(near.index!.count);
    for (const g of [near, far]) {
      g.computeBoundingBox();
      expect(Math.min(...g.boundingBox!.getSize(new T.Vector3()).toArray())).toBeGreaterThan(.25);
      g.dispose();
    }
  }
});

it.each([false, true])('keeps the wood gutter opaque and tapers foliage edges (blossom %s)', blossom => {
  const stamp = fanBrush(blossom);
  const rgba = stamp.image.data!;
  const alpha = (u: number, v: number) => rgba[(Math.floor(v * 512) * 512 + Math.floor(u * 512)) * 4 + 3];
  expect(alpha(.04, .04)).toBe(255);
  expect(alpha(.594, .5)).toBe(255);
  for (const uv of [.194, .994]) {
    expect(alpha(uv, .01)).toBe(0);
    expect(alpha(uv, .99)).toBe(0);
  }
  stamp.dispose();
});

it('reuses mesh instances when crossing LOD thresholds', () => {
  const level = makeTestLevel();
  level.zones = [];
  level.decor = [0, 4].map(x => ({ id: x + 1, kind: 'pine', pos: { x, y: 0, z: 0 }, yaw: 0, seed: 2, scale: 1 }));
  const grove = new Grove(level);
  const meshes = grove.meshes.slice();
  for (const [x, near, far] of [[0, 2, 0], [65, 1, 1], [70, 0, 2], [280, 0, 2], [290, 0, 0]]) {
    grove.update(new T.Vector3(x, 0, 0));
    expect(grove.meshes.map(m => m.count)).toEqual([near, far, 0]);
    grove.meshes.forEach((m,i) => expect(m).toBe(meshes[i]));
  }
  release(grove);
});
