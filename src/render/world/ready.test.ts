import { portalPosts } from './portal';
import { afterEach, expect, it, vi } from 'vitest';
import * as T from 'three';
import { makeTestLevel } from '../../core/testLevel';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { InkWorldRenderer } from './index';
import * as nature from './nature';
import { buildJourney } from '../../world';
import type { CharacterView, GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { PhysicsWorld } from '../../core/physics';
import { InkVfx } from '../vfx';
import { stubForestAssets } from './forestTestKit';
import { sakuraCamp } from './campfire';
import { moved } from '../../perf/standstill';

// Node has no canvas. Keep the real renderer init, installation and disposal.
vi.mock('./contact', () => ({contact:()=>({})}));
vi.mock('./pigment', async importOriginal => ({
  ...await importOriginal<typeof import('./pigment')>(), inkField:()=>new T.Texture(),
}));
const world = new InkWorldRenderer();
afterEach(() => {
  world.dispose();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('drops the previous shot on short Phase steps, rescues and level replacement, and retires its listeners',()=>{
  const level=makeTestLevel(),scene=new T.Scene(),bus=new EventBus<GameEvents>();
  const camera=new T.PerspectiveCamera(),renderer={shadowMap:{}} as T.WebGLRenderer;
  level.zones=[];level.forts=[];level.rivers=[];level.decor=[];level.paths=[];level.solids=[];
  const pos={x:0,y:0,z:0},to={x:1,y:0,z:0};
  const player={id:1,kind:'player',pos,vel:pos,height:1.7,hp:5} as CharacterView;
  const wisp:CharacterView={...player,kind:'ninja',id:2,ninjaClass:'wisp',pos:to,targetId:null,telegraph:'rush'};
  camera.position.set(0,2,6);
  world.init(level,scene,renderer,bus);
  const cover=world['grove']!.bodyCover;
  const warn=()=>{world.update(camera,1,1/60,[player,wisp]);expect(cover.strength.value).toBe(1);};
  const phase=()=>bus.emit('abilityUsed',{ownerId:1,id:'phase',pos,dir:to,to});
  warn();world.update(camera,1,0,[player]);expect(cover.strength.value).toBe(1);
  phase();expect(cover.strength.value).toBe(0);
  warn();bus.emit('playerReturned',{pos,reason:'water'});expect(cover.strength.value).toBe(0);
  warn();bus.emit('playerDied',{pos});expect(cover.strength.value).toBe(0);
  warn();world.init(level,scene,renderer);
  expect(cover.strength.value).toBe(0);
  const next=world['grove']!.bodyCover;
  expect(next.strength.value).toBe(0);
  world.update(camera,1,1/60,[player,wisp]);phase();expect(next.strength.value).toBe(1);
});

it('passes a hidden sorcerer landing from VFX to the intervening crate material',()=>{
  const level=makeTestLevel(),scene=new T.Scene(),camera=new T.PerspectiveCamera();
  level.terrain=terrainFromFn(-8,-8,1,17,17,()=>0);
  level.zones=[];level.forts=[];level.rivers=[];level.decor=[];level.paths=[];
  level.solids=[{id:1,material:'wood',tag:'crate',box:box3(-1,0,-3,1,2,-1)}];
  world.init(level,scene,{shadowMap:{}} as T.WebGLRenderer);
  camera.position.set(0,3,-6);camera.lookAt(0,0,0);camera.updateMatrixWorld();
  const crate=scene.getObjectsByProperty('isMesh',true).find(m=>(m as T.Mesh).geometry.hasAttribute('loose')) as T.Mesh;
  const material=crate.material as T.ShaderMaterial;
  const shader={vertexShader:material.vertexShader,fragmentShader:material.fragmentShader,uniforms:{...material.uniforms}};
  material.onBeforeCompile(shader as T.WebGLProgramParametersWithUniforms,{} as T.WebGLRenderer);
  const opening=shader.uniforms.looseChest.value as T.Vector4;
  // Only the canvas for VFX's ink stamps is absent in Node.
  const ctx=new Proxy({canvas:{},createRadialGradient:()=>({addColorStop(){}})}, {get:(t,k)=>Reflect.get(t,k)??(()=>{})});
  vi.stubGlobal('Path2D',class {});vi.stubGlobal('document',{createElement:()=>({getContext:()=>ctx})});
  const bus=new EventBus<GameEvents>(),vfx=new InkVfx();
  vfx.setPhysics(new PhysicsWorld(level));vfx.attach(bus);vfx.init(scene,camera);
  vfx.setGroundSampler(()=>({y:0,normal:{x:0,y:1,z:0}}));
  const player={id:1,kind:'player',pos:{x:0,y:0,z:0},vel:{x:0,y:0,z:0},yaw:0,anim:'idle',height:1.7,hp:5,maxHp:5,grounded:true} as CharacterView;
  const caster:CharacterView={...player,id:5,kind:'ninja',ninjaClass:'sorcerer',anim:'levitate',pos:{x:0,y:3,z:5},awareness:'alert'};
  const views=[player,caster];
  let time=0;
  const frame=(dt=1/60)=>{time+=dt;vfx.update(dt,views,time,[]);world.update(camera,time,dt,views);};
  try {
    frame();expect(opening.w).toBe(0);
    bus.emit('groundTell',{ownerId:5,kind:'fireDisc',a:player.pos,radius:.6,burns:false,duration:1,dangerStart:1,tellId:3,litEvent:true});
    for(let i=0;i<6;i++) frame();
    expect(opening.w).toBe(1);
    const mark=scene.userData.hiddenMark;
    delete scene.userData.hiddenMark;
    for(let i=0;i<8;i++) frame();
    expect(opening.w).toBe(0);
    scene.userData.hiddenMark=mark;
    for(let i=0;i<6;i++) frame();
    expect(opening.w).toBe(1);
    frame(0);
    expect(opening.w,'pause holds the opening').toBe(1);
    camera.userData.cinematic=true;
    frame(0);
    expect(opening.w,'the cut closes cover even on a frozen step').toBe(0);
    camera.userData.cinematic=false;
    for(let i=0;i<6;i++) frame();
    expect(opening.w,'control returned with the same warning').toBe(1);
    bus.on('runEnd',({result})=>world.endRun(result.completed));
    bus.emit('runEnd',{result:{time,kills:0,bosses:0,completed:true,at:0},rank:null});
    for(let i=1;i<=120;i++) {
      frame(0);
      expect(opening.w,`victory frame ${i}`).toBe(0);
    }
  } finally { vfx.dispose(); }
});

it('opens only the tunnel beams and their own posts, keeping downhill feet and the guard screen',()=>{
  const level=makeTestLevel(),scene=new T.Scene(),camera=new T.PerspectiveCamera();
  level.terrain=terrainFromFn(-24,-24,1,49,49,(x)=>x*.1);
  level.zones=[];level.forts=[];level.rivers=[];level.paths=[];
  const gate={id:1,kind:'torii' as const,tag:'tunnel',scale:1,yaw:0,seed:1,pos:{x:0,y:0,z:0}};
  const other={...gate,id:2,tag:'ronin',pos:{x:14,y:2,z:0}};
  level.decor=[gate,other];
  // Only the left post has a solid. Its foot extends well below the sampled slope.
  const left={...portalPosts(gate)[0],id:3};
  left.box.min.y=-1.25;
  const stray={...portalPosts({...gate,pos:{x:-12,y:0,z:0}})[1],id:4};
  level.solids=[left,stray,...portalPosts(other).map((post,i)=>({...post,id:5+i}))];
  const original=structuredClone(level.solids);
  world.init(level,scene,{shadowMap:{}} as T.WebGLRenderer);
  expect(level.solids).toEqual(original);
  const mesh=scene.getObjectByName('Thousand gates') as T.Mesh<T.BufferGeometry,T.ShaderMaterial>;
  const posts=[0,0], p=mesh.geometry.attributes.position;
  let low=Infinity,high=-Infinity;
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i),y=p.getY(i);
    expect(Math.abs(x)).toBeLessThan(4);
    if(y<1) posts[Number(x>0)]++;
    low=Math.min(y,low);high=Math.max(y,high);
  }
  expect(low).toBeCloseTo(-1.25);expect(high).toBeGreaterThan(5);
  expect(posts[0]).toBeGreaterThan(0);expect(posts[0]).toEqual(posts[1]);
  const others=scene.getObjectsByProperty('isMesh',true).filter(o=>o!==mesh &&
    ((o as T.Mesh).material as T.ShaderMaterial).defines?.WELDED) as T.Mesh<T.BufferGeometry,T.ShaderMaterial>[];
  const xs=others.flatMap(o=>Array.from(o.geometry.attributes.position.array).filter((_,i)=>i%3===0));
  expect(xs.some(x=>x<-9)).toBe(true);expect(xs.some(x=>x>12)).toBe(true);
  expect(xs.some(x=>Math.abs(x)<4)).toBe(false);
  const {groveChest,groveFringe}=mesh.material.uniforms;
  const player={id:1,kind:'player',pos:{x:0,y:0,z:1},vel:{x:0,y:0,z:0},yaw:0,anim:'idle',height:1.7,hp:5,maxHp:5,grounded:true} as CharacterView;
  const guard:CharacterView={...player,id:2,kind:'ninja',pos:{x:0,y:0,z:4}};
  camera.position.set(0,1,-5);camera.lookAt(0,1,1);camera.updateMatrixWorld();
  world.update(camera,0,1/60,[player]);
  expect(groveChest.value.w).toBe(1);expect(groveFringe.value).toBe(1);
  world.update(camera,1,1/60,[player,guard]);expect(groveFringe.value).toBe(0);
  camera.userData.overview=true;
  world.update(camera,2,1/60,[player]);expect(groveChest.value.w).toBe(0);
});

it('publishes static world-space cover on init and drops it on level change',()=>{
  const level=makeTestLevel(), scene=new T.Scene(), gl={shadowMap:{}} as T.WebGLRenderer;
  level.terrain=terrainFromFn(-24,-24,1,49,49,()=>0);
  level.zones=[];level.forts=[];level.rivers=[];level.paths=[];
  level.solids=[
    {id:1,material:'roof',tag:'gatehouse-roof',box:box3(-2,6,-14,2,7,-5)},
    {id:2,material:'roof',tag:'village-roof',box:box3(6,4,1,14,4.38,8)},
    {id:3,material:'wood',tag:'porch',box:box3(6,0,7.2,14,.25,9)},
  ];
  level.decor=[{id:4,kind:'house',tag:'bandit-tent',scale:1,yaw:Math.PI/4,seed:1,pos:{x:-10,y:0,z:7}}];
  world.init(level,scene,gl);
  const boxes=world.weatherCover();
  expect(world.weatherCover()).toBe(boxes);
  const covered=(x:number,y:number,z:number)=>boxes.some(({min,max})=>
    x>=min.x&&x<=max.x&&z>=min.z&&z<=max.z&&min.y>=y);
  expect(covered(0,2,-13)).toBe(true);
  expect(covered(10,2,7.8)).toBe(true);
  expect(covered(10,2,8.8)).toBe(false);
  expect(covered(-10,1.75,7)).toBe(true);
  expect(covered(-10,2.75,7)).toBe(false);
  level.solids=[];level.decor=[];
  world.init(level,scene,gl);
  expect(world.weatherCover()).toEqual([]);
  expect(boxes.length).toBeGreaterThan(0);
});

it('releases the original ink-pressure owner even when only stems use its clones',()=>{
  const level=makeTestLevel(), scene=new T.Scene();
  level.terrain=terrainFromFn(-8,-8,1,17,17,()=>0);
  level.zones=[]; level.forts=[]; level.rivers=[]; level.decor=[];
  level.solids=[{id:1,material:'wood',tag:'trunk',shape:'cylinder',
    box:{min:{x:-.1,y:-.3,z:-.1},max:{x:.1,y:4,z:.1}}}];
  const disposed=vi.spyOn(T.ShaderMaterial.prototype,'dispose');
  world.init(level,scene,{shadowMap:{}} as T.WebGLRenderer);
  const bark=(scene.getObjectByName('bark-near') as T.Mesh).material as T.ShaderMaterial;
  const release=vi.fn();
  bark.uniforms.inkMap.value.addEventListener('dispose',release);
  world.dispose();world.dispose();
  expect(disposed.mock.contexts.filter(m=>m instanceof T.ShaderMaterial && m.uniforms===bark.uniforms)).toHaveLength(2);
  expect(release).toHaveBeenCalledOnce();
});

it('shares wash uniforms but keeps ordinary, instanced and instance-coloured program keys separate',async()=>{
  const level=makeTestLevel(), scene=new T.Scene();
  level.terrain=terrainFromFn(-8,-8,1,17,17,()=>0);
  level.forts[0].seal=[level.forts[0].entrances[0]];
  level.zones=[]; level.rivers=[]; level.decor=[];
  level.solids=(['wood','bamboo'] as const).map((material,id)=>({id,material,tag:'trunk',shape:'cylinder',
    box:{min:{x:id-.1,y:-.3,z:-.1},max:{x:id+.1,y:4,z:.1}}}));
  world.init(level,scene,{shadowMap:{}} as T.WebGLRenderer);
  await world.ready;
  const wash=(name:string)=>(scene.getObjectByName(name) as T.Mesh).material as T.ShaderMaterial;
  const plain=wash('bound-exit'), instances=wash('broken-binding'), coloured=wash('bark-near');
  expect(wash('canes-near')).toBe(instances);
  expect(wash('bark-far')).toBe(coloured);
  expect(new Set([plain,instances,coloured]).size).toBe(3);
  expect(instances.uniforms).toBe(plain.uniforms);
  expect(coloured.uniforms).toBe(plain.uniforms);
  const dispose=vi.fn();
  for(const m of [plain,instances,coloured]) m.addEventListener('dispose',dispose);
  world.dispose();
  expect(dispose).toHaveBeenCalledTimes(3);
});

it.each([1,4])('opens bent shafts and sprays in leg %i without translucent passes or shadow holes',async leg=>{
  const level=makeTestLevel(),scene=new T.Scene();
  level.solids=[]; level.paths=[]; level.zones=[]; level.forts=[]; level.rivers=[];
  level.backdrop.snow={line:47,full:61};
  level.decor=[{kind:'bamboo',id:1,pos:{x:.08,y:0,z:0},yaw:.4,scale:1,seed:1,tag:'cane',leg}];
  world.init(level,scene,{shadowMap:{}} as T.WebGLRenderer);
  await world.ready;
  const camera=new T.PerspectiveCamera(60,1.6,.1,500);
  camera.position.set(0,2,-5); camera.lookAt(0,1,1);
  const player={id:1,kind:'player',height:1.8,hp:1,awareness:'unaware',pos:{x:0,y:0,z:.5},vel:{x:0,y:0,z:0}} as CharacterView;
  world.update(camera,1,1/60,[player]);
  const openings:T.IUniform<number>[]=[], canes:T.IUniform<T.Vector4[]>[]=[];
  scene.traverse(mesh=>{
    if(!(mesh instanceof T.InstancedMesh) || !/^(canes-|bamboo-)/.test(mesh.name)) return;
    const material=mesh.material as T.Material;
    // A distant silhouette cannot enter the camera corridor.
    if(mesh.name==='bamboo-horizon') {
      expect(material.defines?.INK_HORIZON_CARD).toBe(1);
      expect(material.defines?.INK_TREE_DOOR).toBeUndefined();
      expect(mesh.count).toBe(0);
      return;
    }
    if(mesh.name==='canes-shadow') {
      expect(mesh.customDepthMaterial?.defines?.INK_TREE_DOOR).toBeUndefined();
      expect(mesh.count).toBe(1);
      return;
    }
    const shaft=mesh.name.startsWith('canes-');
    expect(mesh.userData.sightSlots).toBeUndefined();
    expect(material.defines?.INK_TREE_DOOR).toBe(1);
    const source=shaft ? material as T.ShaderMaterial : T.ShaderLib.lambert;
    const shader={vertexShader:source.vertexShader,fragmentShader:source.fragmentShader,uniforms:{...source.uniforms}};
    material.onBeforeCompile(shader as T.WebGLProgramParametersWithUniforms,{} as T.WebGLRenderer);
    expect(shader.vertexShader).toContain('caneCoverage(instanceMatrix[3].xyz)');
    expect(shader.fragmentShader).toContain('flat varying float vCaneCoverage');
    openings.push(shader.uniforms.openCount);
    canes.push(shader.uniforms.openCane);
    // Player coverage is radial on both programs; the whole-stalk list
    // is reserved for attacks and lens clearance, not the body corridor.
    expect(shader.uniforms.openCount.value).toBe(0);
    expect(shader.fragmentShader).toContain('roundOpening(ray,target,groveFringe)');
    expect(shader.fragmentShader).toContain(shaft?'treeCoverage(p-cameraPosition)':'treeCoverage(-vViewPosition');
    expect(shader.uniforms.groveChest.value).toEqual(new T.Vector4(0,1.08,.5,1));
    if(mesh.name.endsWith('-near')) {
      expect(mesh.count).toBe(1);
      expect(mesh.instanceColor?.getZ(0)??0).toBe(leg===4?1:0);
    }
  });
  expect(openings).toHaveLength(4);
  // A change in awareness must reach *both* cane programs without waiting
  // for a camera translation, even when the visibility list is reused.
  const red:CharacterView={...player,id:2,kind:'ninja',anim:'crouch',pos:{x:.1,y:0,z:-1}};
  const white:CharacterView={...red,id:3,ninjaClass:'phantom',snowAssassin:true,anim:'idle'};
  const distant={...red,pos:{x:0,y:0,z:350}};
  const states: [CharacterView[],number][]=[
    [[red],0], [[white],0], [[red,white],0], [[{...red,anim:'idle'}],0],
    [[{...red,awareness:'suspicious'},{...white,awareness:'alert'}],1],
    [[{...white,presence:0},{...red,hp:0}],1], [[{...white,vel:{x:1,y:0,z:0}}],1],
    [[distant,{...distant,id:4,targetId:1}],1],
    [Array.from({length:27},(_,i)=>({...red,id:i+2,pos:{x:0,y:0,z:10+i}})),0],
  ];
  // The player never authorizes a whole-stalk opening. A guarded strike
  // stays vetoed whether or not the disk crosses the same cane.
  const bandit:CharacterView={...red,id:99,ninjaClass:'bandit',awareness:'alert',targetId:player.id,anim:'attack',attackPhase:'active',pos:player.pos};
  const aside={...player,pos:{...player.pos,x:-3}};
  for(const [enemies,count] of states) {
    world.update(camera,1,1/60,[player,bandit,...enemies]);
    for(const uniform of openings) expect(uniform.value).toBe(count);
    world.update(camera,1,1/60,[aside,bandit,...enemies]);
    for(const uniform of openings) expect(uniform.value).toBe(count);
  }
  world.update(camera,1,1/60,[aside,bandit]);
  for(const uniform of openings) expect(uniform.value).toBe(1);
  for(const uniform of canes) expect(uniform.value[0].w).toBe(0);
  // A warning aimed elsewhere does not open it; one at the player
  // restores the whole original opening on frame one, tips included.
  camera.position.z=-1.4;
  world.update(camera,1,1/60,[player,{...bandit,targetId:4}]);
  for(const uniform of canes) expect(uniform.value[0].w).toBe(1);
  world.update(camera,1,1/60,[player,{...bandit,telegraph:'leap',attackPhase:'startup'}]);
  for(const uniform of canes) expect(uniform.value[0].w).toBe(0);
});

it('opens both great cherries from bole through every streamed branch and blossom between the lens and player',async()=>{
  const journey=buildJourney(1), level=makeTestLevel(), scene=new T.Scene();
  // Keep the two actual placements, their columns and the camp fire (it selects
  // a fourth low spray). Isolate the draws from ordinary cherries of the same cultivar.
  const trees=journey.decor.filter(d=>d.kind==='blossom' && d.tag==='great-tree');
  expect(trees).toHaveLength(2);
  const camp=sakuraCamp(journey.decor)!;
  expect(trees).toContain(camp.tree);
  level.terrain=journey.terrain;
  level.zones=[]; level.forts=[]; level.rivers=[]; level.paths=[];
  level.decor=[...trees,camp.fire];
  level.solids=journey.solids.filter(s=>s.tag==='trunk' && trees.some(({pos})=>
    Math.hypot((s.box.min.x+s.box.max.x)/2-pos.x,(s.box.min.z+s.box.max.z)/2-pos.z)<.002));
  expect(level.solids).toHaveLength(2);
  await stubForestAssets();
  world.init(level,scene,{shadowMap:{}} as T.WebGLRenderer);
  await world.ready;
  for(const tree of trees) {
    const {x,y,z}=tree.pos;
    const camera=new T.PerspectiveCamera(60,1.6,.1,500);
    const player={kind:'player',height:1.8,pos:{x:x+.45,y,z:z+1.75}} as CharacterView;
    camera.position.set(x,y+1.8,z-4.75);
    camera.lookAt(x,y+1.5,player.pos.z);
    world.update(camera,1,1/60,[player]);
    const seen={bole:0,branch:0,blossom:0};
    // Count every placement once. Its three or four branches now share
    // vertices with the bole, but its sprays are still separate instances.
    const boles=new Set<typeof tree>(), matrix=new T.Matrix4();
    scene.traverseVisible(mesh=>{
      if(!(mesh instanceof T.InstancedMesh) || !mesh.count) return;
      const material=mesh.material as T.Material;
      expect(['bark-near','bark-far']).not.toContain(mesh.name);
      const bole=!!material.defines?.INK_GREAT_FORK;
      if(bole) {
        for(let i=0;i<mesh.count;i++) {
          mesh.getMatrixAt(i,matrix);
          const m=matrix.elements;
          const owner=trees.find(({pos})=>Math.hypot(m[12]-pos.x,m[14]-pos.z)<.002);
          expect(owner,mesh.name).toBeDefined();
          expect(boles.has(owner!),`duplicate bark at ${m[12]}, ${m[14]}`).toBe(false);
          boles.add(owner!);
          if(owner===tree) {
            expect(mesh.name).toBe('Fork wood near');
            seen.bole++;
            const {section}=mesh.geometry.attributes;
            const first=new Set<number>();
            const idx=mesh.geometry.index!;
            for(let j=0;j<idx.count;j+=3) {
              const tri=[idx.getX(j),idx.getX(j+1),idx.getX(j+2)];
              if(tri.some(v=>section.getZ(v)===13)) for(const v of tri) {
                if(section.getZ(v)<0 && mesh.geometry.attributes.position.getY(v)>0) first.add(v);
              }
            }
            seen.branch=first.size/6;
          }
        }
        if(mesh.name==='Fork wood far') return;
      } else {
        if(!mesh.name.startsWith('CherryBlossom_') || !mesh.name.endsWith('-near')) return;
        expect(material.alphaTest).toBeGreaterThan(0);
        seen.blossom+=mesh.count;
      }
      expect(material.defines?.INK_TREE_DOOR,mesh.name).toBe(1);
      const source=T.ShaderLib.lambert;
      const shader={vertexShader:source.vertexShader,fragmentShader:source.fragmentShader,uniforms:{...source.uniforms}};
      material.onBeforeCompile(shader as T.WebGLProgramParametersWithUniforms,{} as T.WebGLRenderer);
      expect(shader.uniforms.groveChest.value).toEqual(new T.Vector4(player.pos.x,y+.6*player.height,player.pos.z,1));
      expect(shader.fragmentShader).toContain(bole?'treeCoverage(groveRay)':'treeCoverage(-vViewPosition');
    });
    const sprays=tree===camp.tree ? 4 : 3;
    expect(seen,`great cherry at ${x}, ${z}`).toEqual({bole:1,branch:sprays,blossom:sprays});
  }
});

it('grafts the campfire cherry to one camera-aware trunk, with only low roots outside the column',async()=>{
  const level=makeTestLevel(), scene=new T.Scene(), radius=1.35;
  level.terrain=terrainFromFn(-24,-24,1,49,49,()=>6);
  level.zones=[]; level.forts=[]; level.rivers=[]; level.paths=[];
  level.decor=[{id:2,kind:'blossom',tag:'campfire-cherry',scale:2.3,seed:53393,yaw:2.356,pos:{x:0,y:6,z:0}}];
  level.solids=[{id:1,material:'wood',tag:'trunk',shape:'cylinder',
    box:box3(-radius,5.4,-radius,radius,12,radius)}];
  await stubForestAssets();
  let impressions=0;
  const ctx={setTransform(){},stroke(){},fill(){},drawImage(){impressions++;}};
  vi.stubGlobal('Path2D',class {});vi.stubGlobal('document',{createElement:()=>({getContext:()=>ctx})});
  world.init(level,scene,{shadowMap:{}} as T.WebGLRenderer);
  await world.ready;
  expect(impressions).toBeGreaterThan(12000);
  const floor=scene.getObjectsByProperty('isMesh',true).map(m=>(m as T.Mesh).material as T.ShaderMaterial)
    .find(m=>m.uniforms?.cherryCarpet)!;
  const release=vi.fn();
  (floor.uniforms.cherryCarpet.value as T.CanvasTexture).addEventListener('dispose',release);
  const camera=new T.PerspectiveCamera(60,1.6,.1,500);
  camera.position.set(0,8,-5); camera.lookAt(0,7,1);
  world.update(camera,1,1/60,[{kind:'player',height:1.8,pos:{x:0,y:6,z:2}} as CharacterView]);
  expect(scene.getObjectByName('bark-near')).toBeUndefined();
  const tree=scene.getObjectByName('Campfire cherry') as T.Mesh<T.BufferGeometry,T.Material>;
  expect(tree.material.defines?.INK_TREE_DOOR).toBe(1);
  const p=tree.geometry.attributes.position;
  let roots=0, fork=0, sprays=0, triangles=tree.geometry.index!.count/3, overhang=0;
  for(let i=0;i<p.count;i++) {
    const h=p.getY(i)-6, r=Math.hypot(p.getX(i),p.getZ(i));
    if(h>.5 && h<=6) overhang=Math.max(overhang,r-radius);
    if(h>.02 && h<.5 && r>2) roots++;
    if(h>6 && r>3) fork++;
  }
  expect(overhang).toBeLessThan(.0001);
  // The caster remains the old tight fit. Check the colour surface too:
  // the ankle and shoulder swell, the climbing waist does not.
  const relief=tree.geometry.attributes.relief;
  let ankle=0,shoulder=0,waist=0;
  for(let i=0;i<p.count;i++) {
    const h=p.getY(i)+relief.getY(i)-6;
    if(h<=.5 || h>6) continue;
    const excess=Math.hypot(p.getX(i)+relief.getX(i),p.getZ(i)+relief.getZ(i))-radius;
    if(h<2) ankle=Math.max(ankle,excess);
    else if(h>3.5) shoulder=Math.max(shoulder,excess);
    else waist=Math.max(waist,excess);
  }
  expect(Math.min(ankle,shoulder)).toBeGreaterThan(.08);
  expect(waist).toBeLessThan(.001);
  expect(Math.max(ankle,shoulder)).toBeLessThan(.15);
  expect(roots).toBeGreaterThan(30);
  expect(fork).toBeGreaterThan(30);
  const ray=new T.Raycaster(), dir=new T.Vector3();
  let gap=0;
  for(const h of [.5,1.6,2.2,3.5,5.8]) for(let i=0;i<48;i++) {
    dir.set(Math.sin(i*Math.PI/24),0,Math.cos(i*Math.PI/24));
    ray.set(dir.clone().multiplyScalar(-2).setY(6+h),dir);
    const hit=ray.intersectObject(tree)[0];
    gap=Math.max(gap,hit.distance-(2-radius));
  }
  expect(gap).toBeLessThan(.02);
  scene.traverseVisible(m=>{
    if(!(m instanceof T.InstancedMesh) || !m.name.startsWith('CherryBlossom_') || !m.name.endsWith('-near')) return;
    triangles+=m.geometry.index!.count*m.count/3;
    if(m.material.alphaTest) sprays+=m.count;
  });
  expect(sprays).toBe(3);
  expect(triangles).toBeLessThanOrEqual(20_000);
  world.dispose();
  expect(release).toHaveBeenCalledTimes(1);
});

function stalledForest(fetchOnly = false) {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  type Kit = Awaited<ReturnType<typeof nature.readForest>>;
  let deliver!: (kit: Kit) => void;
  const pending = new Promise<Kit>(resolve => { deliver = resolve; });
  const fetch = vi.fn((_url: string, _init: RequestInit) => new Promise<Response>(() => {}));
  if (fetchOnly) vi.stubGlobal('fetch', fetch);
  else vi.spyOn(nature, 'readForest').mockReturnValue(pending);
  const scene = new T.Scene(), gl = { shadowMap: {} } as T.WebGLRenderer;
  const level = makeTestLevel();
  level.terrain = terrainFromFn(-8,-8,1,17,17,()=>0);
  level.solids=[]; level.zones=[]; level.forts=[]; level.rivers=[];
  level.decor=[{id:1,kind:'maple',seed:1,yaw:0,scale:1,pos:{x:0,y:0,z:0}}];
  world.init(level,scene,gl);
  const ready = world.ready, dispose = vi.fn();
  return { ready, fetch, reinit:()=>world.init({...level,decor:[]},scene,gl), async late() {
    deliver({variants:new Map(),dispose});
    await pending;
    expect(dispose).toHaveBeenCalledOnce();
  } };
}

it.each([true,false])('rejects after 15 s, aborting a stalled fetch or discarding late assets (fetch: %s)', async fetchOnly => {
  const load = stalledForest(fetchOnly);
  const rejected = expect(load.ready).rejects.toThrow(/timed out/i);
  await vi.advanceTimersByTimeAsync(15_000);
  await rejected;
  if (fetchOnly) {
    const [url, init] = load.fetch.mock.calls[0];
    expect(url).toMatch(/forest\.glb$/);
    expect(init.signal?.aborted).toBe(true);
  } else await load.late();
});

it('keeps the forest of a phone still at work after 15 s, and gives it up 15 s after the last move', async () => {
  const load = stalledForest(), given = vi.fn();
  load.ready.catch(given);
  await vi.advanceTimersByTimeAsync(10_000);
  moved();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(given).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(5_500);
  expect(given).toHaveBeenCalledOnce();
});

it.each(['dispose','reinit'])('settles captured readiness on %s without waiting for network', async action => {
  const load = stalledForest();
  if (action === 'dispose') world.dispose(); else load.reinit();
  await expect(load.ready).rejects.toMatchObject({name:'AbortError'});
  expect(vi.getTimerCount()).toBe(0);
  await expect(world.ready).resolves.toBeUndefined();
  await load.late();
});

it('prints a seamless maple floor only for the Watch gallery and releases it with the ground',()=>{
  const level=makeTestLevel();
  level.terrain=terrainFromFn(76,418,2,25,57,()=>50.6);
  level.zones=[];level.forts=[];level.rivers=[];level.paths=[];level.decor=[];
  const stamps:number[][]=[];
  const ctx={setTransform(){},stroke(){},fill(){},drawImage(_img:unknown,...args:number[]){stamps.push(args);}};
  vi.stubGlobal('Path2D',class {});vi.stubGlobal('document',{createElement:()=>({getContext:()=>ctx})});
  function floor(tag:string) {
    const scene=new T.Scene();
    level.solids=[{id:1,material:'wood',tag,box:box3(107,77,513,109,78,515)}];
    world.init(level,scene,{shadowMap:{}} as T.WebGLRenderer);
    return scene.getObjectsByProperty('isMesh',true).map(m=>(m as T.Mesh).material as T.ShaderMaterial)
      .find(m=>m.defines?.TERRAIN)!;
  }
  const old=floor('watch-post');
  expect(old.defines.WATCH_BASIN).toBeUndefined();
  expect(old.uniforms.watchLitter).toBeUndefined();
  expect(stamps).toHaveLength(0);
  world.dispose();
  const watch=floor('watch-gallery');
  expect(watch.defines.WATCH_BASIN).toBe(1);
  const tile=watch.uniforms.watchLitter.value as T.CanvasTexture;
  expect(tile.wrapS).toBe(T.RepeatWrapping);expect(tile.wrapT).toBe(T.RepeatWrapping);
  // drawImage args after the atlas: sx,sy,sw,sh,x,z,width,height.
  const size=tile.image.width, impressions=new Set(stamps.map(s=>s.join(',')));
  for(const axis of [4,5]) {
    const crossing=stamps.filter(s=>s[axis]+s[6]>size);
    expect(crossing.length).toBeGreaterThan(0);
    for(const stamp of crossing) {
      const copy=stamp.slice();copy[axis]-=size;
      expect(impressions.has(copy.join(','))).toBe(true);
    }
  }
  const released=vi.fn();tile.addEventListener('dispose',released);
  world.dispose();expect(released).toHaveBeenCalledTimes(1);
});

it('replaces only the tagged den post, keeping the lens fade and the passage to its east clear',async()=>{
  const level=makeTestLevel(), scene=new T.Scene();
  level.terrain=terrainFromFn(-24,-24,1,49,49,()=>4);
  level.zones=[];level.forts=[];level.rivers=[];level.paths=[];
  // Same dimensions and cultivar at both locations. Only the tag distinguishes them.
  level.decor=[-8,8].map((x,id)=>({id,kind:'maple',tag:id?'den-maple':'',pos:{x,y:4,z:3},scale:3,seed:48,yaw:0}));
  level.solids=level.decor.map(({id,pos:{x}})=>({id,material:'wood',tag:'trunk',shape:'cylinder',
    cameraTag:'duel-tree',box:box3(x-1.5,3.4,1.5,x+1.5,16,4.5)}));
  const original=structuredClone(level.solids);
  await stubForestAssets();
  // Count the actual leaf impressions without requiring a browser canvas.
  let stamps=0;
  const ctx={setTransform(){},stroke(){},fill(){},drawImage(){stamps++;}};
  vi.stubGlobal('Path2D',class {});vi.stubGlobal('document',{createElement:()=>({getContext:()=>ctx})});
  world.init(level,scene,{shadowMap:{}} as T.WebGLRenderer);
  await world.ready;
  expect(stamps).toBeGreaterThan(12000);
  const floor=scene.getObjectsByProperty('isMesh',true).map(m=>(m as T.Mesh).material as T.ShaderMaterial)
    .find(m=>m.uniforms?.denCarpet)!;
  const map=floor.uniforms.denCarpet.value as T.CanvasTexture;
  const releasePrint=vi.fn();map.addEventListener('dispose',releasePrint);
  expect(level.solids).toEqual(original);
  expect(scene.getObjectsByProperty('name','Den maple')).toHaveLength(1);
  const crowns=[new T.Box3(),new T.Box3()];
  for(const {near,rows} of world['grove']!['forest']!['batches']) for(const mesh of near.meshes) {
    if(Array.isArray(mesh.material) || !mesh.material.alphaTest) continue;
    expect(mesh.material.defines?.INK_TREE_DOOR).toBe(1);
    const p=mesh.geometry.attributes.position, v=new T.Vector3();
    for(const {matrix,anchor} of rows) for(let i=0;i<p.count;i++) {
      crowns[Number(anchor.elements[12]>0)].expandByPoint(v.fromBufferAttribute(p,i).applyMatrix4(matrix));
    }
  }
  const [plain,den]=crowns.map(c=>c.getSize(new T.Vector3()));
  expect(crowns[1].max.y).toBeCloseTo(crowns[0].max.y,5);
  for(const axis of ['x','z'] as const) {
    expect(den[axis]/plain[axis]).toBeGreaterThan(1.39);
    expect(den[axis]/plain[axis]).toBeLessThan(1.6);
  }
  const tree=scene.getObjectByName('Den maple') as T.Mesh;
  expect((tree.material as T.Material).defines?.INK_TREE_DOOR).toBe(1);
  expect((scene.getObjectByName('hardwood-near') as T.InstancedMesh).instanceMatrix.count).toBe(1);
  const p=tree.geometry.attributes.position;
  let roots=0, fork=0, foot=0, waist=0;
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i)-8, z=p.getZ(i)-3, y=p.getY(i)-4, r=Math.hypot(x,z);
    if(y<2.3 && r>1.501) {
      expect(y).toBeLessThan(.1);
      expect(x>1.5 && Math.abs(z)<1.2).toBe(false);
      if(y>0 && r>2.5) roots++;
    }
    if(y>5 && y<12 && r>4) fork++;
    if(y<.2 && r<1.501) foot=Math.max(foot,r);
    if(y>1.4 && y<1.8) waist=Math.max(waist,r);
  }
  expect(foot).toBeCloseTo(1.5,2);
  expect(waist).toBeGreaterThan(1.2);
  expect(foot-waist).toBeGreaterThan(.1);
  expect(roots).toBeGreaterThan(5);
  expect(fork).toBeGreaterThan(20);
  const released=vi.fn(); tree.geometry.addEventListener('dispose',released);
  world.dispose();expect(released).toHaveBeenCalledOnce();expect(releasePrint).toHaveBeenCalledOnce();
});
