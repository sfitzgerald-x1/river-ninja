import { expect, it, vi } from 'vitest';
import * as T from 'three';
import type { CharacterView, Level, Solid } from '../../core/contract';
import { ThirdPersonCamera } from '../../core/camera';
import { heights, widths } from '../ink/staticCover';
import { BodyCover } from './bodyCover';
import { gardenTreeLod } from './gardenTreeLod';
import { SCENE_PARTS } from '../../world/journey/palace/gardenScenes';
import { box3 } from '../../core/math';
import { bigTrees, bigTrunkRadius } from '../../world/journey/palace/gardenLayouts';
import { GARDEN_BIG as plan } from '../../world/journey/palace/gardenBig';
import { FoliageFade, treeSight } from './foliageFade';
import { stubForestAssets } from './forestTestKit';
import { readForest } from './nature';
import { gardenWoods } from './gardenWoods';
import { sprig } from './sprig';
import { pondCherry } from './gardenSpecimens';
import { clearSkirt, gardenHeight, gardenYaw, nearCrown } from './gardenCrowns';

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
  return {draws:meshes.length,tris:meshes.reduce((n,m)=>n+m.geometry.index!.count/3,0)};
}

it('removes two thirds of hardwood limb triangles without moving any leaf stamp',()=>{
  for(const pink of [false,true]) for(const seed of [712,749,786]) {
    const full=sprig(seed,pink),knots=sprig(seed,pink,false,true);
    try {
      expect(knots.branch.index!.count*3).toBe(full.branch.index!.count);
      expect(knots.leaf.index!.array).toEqual(full.leaf.index!.array);
      for(const [name,a] of Object.entries(full.leaf.attributes))
        expect(knots.leaf.attributes[name].array).toEqual(a.array);
    } finally {
      for(const g of [full,knots]) {g.leaf.dispose();g.branch.dispose();}
    }
  }
});

it('keeps every column visible even when the forest textures fail',()=>{
  const root=new T.Group(),fade=new FoliageFade();
  const update=gardenWoods(level,fade,root)!;
  expect(root.children).toHaveLength(2);
  update(new T.Vector3(35,83,840));
  const terrace=cost(root);
  expect(terrace.draws).toBe(1);
  expect(root.getObjectByName('Garden mid')!.visible).toBe(true);
  update(new T.Vector3(-54,83,887));
  expect(cost(root)).toEqual(terrace);
  update(new T.Vector3(35,83,730)); // 103 m south of the garden, still full
  expect(cost(root)).toEqual(terrace);
  update(new T.Vector3(35,83,710));
  expect(root.getObjectByName('Garden far')!.visible).toBe(true);
  expect(cost(root).draws).toBe(1);
  expect(cost(root).tris).toBeLessThan(terrace.tris);
  clean(root);
},15000);

it('opens on the first chase frame behind the pond cherry, without cutting the whole north arm',async()=>{
  await stubForestAssets();
  const kit=await readForest().finally(()=>vi.unstubAllGlobals());
  const cover=new BodyCover(),root=new T.Group(),fade=new FoliageFade(undefined,cover.strength);
  const update=gardenWoods(level,fade,root,kit,cover)!;
  const shot=(x:number,z:number,yaw:number,expected:number)=>{
    const y=83.601,lens=new T.Vector3(x-6.298*Math.sin(yaw)-.45*Math.cos(yaw),y+3.108,z-6.298*Math.cos(yaw)+.45*Math.sin(yaw));
    update(lens);
    cover.update(lens,undefined,0);
    const player={pos:{x,y,z},height:1.7} as CharacterView;
    for(let i=0;i<=120;i++) {
      cover.update(lens,player,1/60);
      expect(fade.strength.value).toBe(expected);
    }
  };
  try {
    shot(52,885.94,1.727,1); // hanging spray between the lens and the ninja
    shot(52.4,885.94,1.727,0); // one step beyond it: partial cover only
    shot(58,886,Math.PI/2,0);
  } finally { clean(root);kit.dispose(); }
},15000);

it('waits for body cover beside the spring gate, with or without the forest kit',async()=>{
  await stubForestAssets();
  const kit=await readForest().finally(()=>vi.unstubAllGlobals());
  try {
    for(const assets of [kit,undefined]) {
      const cover=new BodyCover(),root=new T.Group(),fade=new FoliageFade(undefined,cover.strength);
      const update=gardenWoods(level,fade,root,assets,cover)!;
      const shot=(x:number,z:number,n:number,warning=false)=>{
        const eye=new T.Vector3(x-.45,83.109,z-6.298);
        const player={pos:{x,y:80,z},height:1.7} as CharacterView;
        update(eye);
        for(let i=0;i<n;i++) cover.update(eye,player,1/60,warning);
        return fade.strength.value;
      };
      try {
        expect(shot(70,893,600)).toBe(0);
        expect(cover.hits).toBe(0);
        expect(shot(70,893,1,true)).toBe(1); // first warning frame
        expect(shot(70,893,1)).toBe(0);
        // Approach the moved cherry without jumping the camera by >3 m.
        expect(shot(72,894,1)).toBe(0);
        expect(shot(73.56,895.1,23)).toBe(0);
        expect(cover.hits).toBe(16);
        expect(shot(73.56,895.1,1)).toBeGreaterThan(0);
        expect(shot(73.56,895.1,12)).toBe(1);
        expect(shot(72,894,1)).toBe(1);
        expect(shot(70,893,31)).toBe(0);
        // Views east along the raised walk: the hanging grafts obscure
        // the western arm, but there is clear air on the high platform.
        const east=(x:number,y:number,z:number)=>{
          const player={pos:{x,y,z},height:1.7} as CharacterView;
          const eye=new T.Vector3(x-6.298,y+3.108,z+.45);
          for(let i=0;i<40;i++) cover.update(eye,player,1/60);
          return cover.strength.value;
        };
        expect(east(47.5,83.601,869.4)).toBe(assets?1:0);
        expect(east(66,86.601,877)).toBe(0);
        for(const tree of root.children as T.Mesh<T.BufferGeometry,T.Material>[]) {
          const shader={...T.ShaderLib.lambert,uniforms:{...T.ShaderLib.lambert.uniforms}} as T.WebGLProgramParametersWithUniforms;
          tree.material.onBeforeCompile(shader,{} as T.WebGLRenderer);
          expect(shader.uniforms.groveChest).toBe(fade.chest);
          expect(shader.uniforms.groveFringe).toBe(fade.fringe);
          expect(shader.fragmentShader).toContain(treeSight);
          expect(shader.uniforms.groveStrength).toBe(cover.strength);
          expect(shader.fragmentShader).toContain('if (canopyCoverage<threshold) discard;');
          const fork=tree.name==='Garden wood'||tree.name==='Garden mid';
          expect(!!shader.uniforms.groveLens2).toBe(tree.name!=='Garden far');
          expect(tree.geometry.hasAttribute('forkHeight')).toBe(fork);
          expect(shader.fragmentShader.includes('lensCut*=smoothstep(0.,.12,vForkHeight)')).toBe(fork);
          if(fork) {
            expect(shader.vertexShader).toContain('vForkHeight=forkHeight;');
            expect(shader.uniforms.groveLens2).toBe(fade.lensRadius2);
            expect(shader.fragmentShader).toContain('openingStrength=max(groveStrength,lensCut)');
          }
          expect(tree.geometry.hasAttribute('sightFade')).toBe(false);
          expect(tree.material.defines?.INK_SIGHT).toBeUndefined();
        }
      } finally {clean(root);}
    }
  } finally {kit.dispose();}
},30000);

it('puts the lawn fork across the camera in the lens veil, not the solid bole',async()=>{
  await stubForestAssets();
  const kit=await readForest().finally(()=>vi.unstubAllGlobals());
  const root=new T.Group(),fade=new FoliageFade(undefined,{value:0});
  try {
    const player=new T.Vector3(88,80.001,891),cam=new ThirdPersonCamera();
    cam.snap(player,Math.atan2(16,-11)+.16);
    const eye=new T.Vector3().copy(cam.position),side=new T.Vector3(player.z-eye.z,0,eye.x-player.x).normalize();
    const update=gardenWoods(level,fade,root,kit)!;
    update(eye);
    fade.chest.value.set(player.x,player.y+1.02,player.z,1);
    fade.updateFringe(eye,[]);
    const wood=root.children.filter(m=>m.name==='Garden wood') as T.Mesh[];
    const ray=new T.Raycaster();
    ray.near=.1;ray.far=.75*Math.sqrt(fade.lensRadius2.value); // fully clear inner radius
    // The fork hides both silhouettes before any attack tell, including
    // the runner closing from screen-right, 1.76 m away on the lawn.
    const foe=player.clone().add(new T.Vector3(1.72,0,.37));
    for(const feet of [player,foe]) for(let i=0;i<16;i++) {
      const row=i>>2,target=feet.clone().addScaledVector(side,(2*(i%4)-3)*widths[row]/3);
      target.y+=1.7*heights[row];
      ray.set(eye,target.sub(eye).normalize());
      const hits=ray.intersectObjects(wood);
      expect(hits.length).toBeGreaterThan(0);
      for(const {object,face,point} of hits) {
        const g=(object as T.Mesh).geometry,{position:p,forkHeight:h}=g.attributes;
        const {a,b,c}=face!;
        for(const v of [a,b,c]) expect(h.getX(v)).toBeCloseTo(p.getY(v)-80-plan.trunk,4);
        expect(point.y-80-plan.trunk).toBeGreaterThan(.12);
      }
    }
    expect(fade.strength.value).toBe(0); // no whole-tree opening required
  } finally {clean(root);kit.dispose();}
},15000);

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

const {tiers,lane}=plan;
const flights=tiers.stairs.map(({rect:r,rises,to,name})=>{
  const base=to==='mid'?plan.floor:tiers.mid,rise=tiers[to]-base;
  const n=Math.ceil(rise/SCENE_PARTS.riser-1e-6),run=(r.x1-r.x0)/n,z=(r.z0+r.z1)/2;
  const steps=Array.from({length:n},(_,i)=>{
    const x=rises==='+x'?r.x0+i*run:r.x1-(i+1)*run;
    const y=base-plan.floor+rise*(i+1)/n;
    return new T.Box3(new T.Vector3(x,y,z-.95),new T.Vector3(x+run,y+2.5,z+.95));
  });
  return {name,steps,bounds:steps.reduce((b,s)=>b.union(s),new T.Box3())};
});

// Test complete triangles, including the transparent margins of leaf cards.
// Transform the low triangles into each lane segment's frame only once.
const segments=lane.line.slice(1).map(([x,z],i)=>{
  const [a,b]=lane.line[i],angle=Math.atan2(z-b,x-a);
  const local=new T.Matrix4().makeRotationY(angle).multiply(new T.Matrix4().makeTranslation(-a,0,-b));
  const box=new T.Box3(new T.Vector3(-lane.half,0,-lane.half),new T.Vector3(Math.hypot(x-a,z-b)+lane.half,2.6,lane.half));
  return {local,box,bounds:box.clone().applyMatrix4(local.clone().invert())};
});

function obstruction(g:T.BufferGeometry,x:number,z:number) {
  g.computeBoundingBox();
  const bounds=g.boundingBox!.clone().translate(new T.Vector3(x,0,z));
  const stairs=flights.filter(f=>bounds.intersectsBox(f.bounds));
  const route=segments.filter(f=>bounds.intersectsBox(f.bounds));
  if(!stairs.length&&!route.length) return;
  const p=g.attributes.position,index=g.index!,tri=new T.Triangle(),local=new T.Triangle();

  for(let i=0;i<index.count;i+=3) {
    tri.setFromAttributeAndIndices(p,index.getX(i),index.getX(i+1),index.getX(i+2));
    for(const v of [tri.a,tri.b,tri.c]) {v.x+=x;v.z+=z;}
    for(const f of stairs) if(f.bounds.intersectsTriangle(tri)&&f.steps.some(b=>b.intersectsTriangle(tri)))
      return f.name;
    if(Math.min(tri.a.y,tri.b.y,tri.c.y)>2.6) continue;
    for(const s of route) {
      local.copy(tri);
      for(const v of [local.a,local.b,local.c]) v.applyMatrix4(s.local);
      if(s.box.intersectsTriangle(local)) return 'lane';
    }
  }
}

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
    expect(flights).toHaveLength(5);
    const counts=new Map<string,number>();
    for(const t of rows) {
      const variant=(counts.get(t.kind)??0)%3;
      counts.set(t.kind,variant+1);
      const {wood,leaf}=nearCrown(t,kit,variant);
      for(const g of [wood,leaf]) if(g) {
        expect(obstruction(g,t.x,t.z),`${t.kind} at ${t.x}, ${t.z}`).toBeUndefined();
      }
      if(t.kind==='weeping') {
        // Every ink stamp keeps its authored shape, including both diagonals.
        // The old shore/bridge mask stretched one 12 cm side to 1.94 m.
        const raw=pondCherry(712),box=new T.Box3();
        for(const g of [raw.branch,raw.leaf]) {g.computeBoundingBox();box.union(g.boundingBox!);}
        const size=box.getSize(new T.Vector3()),scale=t.width/Math.max(size.x,size.z);
        const before=raw.leaf.attributes.position,after=leaf!.attributes.position;
        const a=new T.Vector3(),b=new T.Vector3();
        const edge=(p:typeof before,i:number,j:number)=>a.fromBufferAttribute(p,i).distanceTo(b.fromBufferAttribute(p,j));
        expect(after.count).toBe(before.count);
        let error=0;
        for(let i=0;i<after.count;i++) for(let j=i+1;j<4*(1+Math.floor(i/4));j++) {
          error=Math.max(error,Math.abs(edge(after,i,j)-scale*edge(before,i,j)));
        }
        expect(error).toBeLessThan(.00001);
        raw.branch.dispose();raw.leaf.dispose();
      }
      if(t.kind==='great') expect(leaf!.boundingBox!.min.y).toBeGreaterThan(tiers.high-plan.floor+2.5);
      if(t.season==='spring') {
        const tree=t;
        for(const tier of ['mid','far'] as const) {
          const g=gardenTreeLod(tree.kind,variant,tier,tree.width,bigTrunkRadius(tree));
          g.computeBoundingBox();
          g.rotateY(gardenYaw(tree)).scale(1,gardenHeight(tree)/g.boundingBox!.max.y,1);
          clearSkirt(tree,g);
          expect(obstruction(g,tree.x,tree.z),`${tier} at ${tree.x}`).toBeUndefined();
          g.dispose();
        }
      }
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
        if(t.season==='spring'&&g===leaf) for(let j=0;j<p.count;j++) {
          const x=t.x+p.getX(j),z=t.z+p.getZ(j);
          const deck=tiers.decks.find(({rect:b})=>x>b.x0&&x<b.x1&&z>b.z0&&z<b.z1);
          if(!deck) continue;
          const above=p.getY(j)+plan.floor-tiers[deck.on];
          if(above>0) {overDeck++;lowest=Math.min(lowest,above);}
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
    // Check the submissions before frustum culling, including what stands
    // behind the camera. A change to any crown, atlas or shadow must fail.
    const stands=root.children as T.Mesh<T.BufferGeometry,T.MeshLambertMaterial>[];
    const snapshot=()=>stands.map(m=>[m.visible,m.castShadow,m.geometry.id,m.geometry.index!.version,
      m.geometry.drawRange.start,m.geometry.drawRange.count,m.material.id,m.material.map!.id]);
    const eye=new T.Vector3(32,83,837);
    update(eye);
    const start=snapshot(),all=cost(root);
    expect(stands.some(m=>m.name==='Garden mid')).toBe(false);
    expect(stands.every(m=>m.visible===(m.name!=='Garden far'))).toBe(true);
    expect(all.draws).toBeLessThanOrEqual(72);
    expect(all.tris).toBeLessThan(760000);
    const seal=new T.Vector3(31,83,866);
    for(const [x,z] of [[32,828],[111,835],[-27,835],[111,896],[-56,896]]) {
      const corner=new T.Vector3(x,87,z);
      for(let i=0;i<=120;i++) {
        update(eye.lerpVectors(seal,corner,i/120));
        expect(snapshot()).toEqual(start);
      }
    }
    update(eye.set(0,83,710));
    expect(cost(root).draws).toBe(1);
    expect(cost(root).tris).toBeLessThanOrEqual(rows.length*240);
    update(seal);
    expect(snapshot()).toEqual(start);
    console.log('garden woods',overhang,tips,all);
  } finally {clean(root);kit.dispose();}
},30000);
