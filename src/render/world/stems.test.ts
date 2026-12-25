import * as T from 'three';
import { expect, it, vi } from 'vitest';
import { Heightfield } from '../../core/terrain';
import { cultivar, Forest, readForest } from './nature';
import { buildRiverValley } from '../../world';
import { trunkBaseRadius, trunkVariantIndex, TRUNK_COLUMN_HEIGHT } from '../../world/trunks';
import { makeTestLevel } from '../../core/testLevel';
import { box3 } from '../../core/math';
import { GHOST_LAYER } from '../ink/sight';
import { Grove } from './grove';
import { FoliageFade, HORIZON } from './foliageFade';
import { forestReach } from './range';
import { stubForestAssets } from './forestTestKit';
import { stemSurface } from '../../poc/world-art/stemSurface';
import { scaffoldHeight } from './trees';
import { bole, SHADOW_LAYER, Stem, StemBatches } from './stems';

const tree = (x: number, z: number, bamboo = false) => ({
  id: z, tag: 'trunk', material: bamboo ? 'bamboo' as const : 'wood' as const,
  box: bamboo ? box3(x-.1,-.6,z-.1,x+.1,6,z+.1) : box3(x - .38, -.6, z - .38, x + .38, 6, z + .38),
});

function release(meshes: T.InstancedMesh[]) {
  for (const m of meshes) { m.customDepthMaterial?.dispose(); m.dispose(); }
  for (const g of new Set(meshes.map(m => m.geometry))) g.dispose();
  for (const material of new Set(meshes.map(m => m.material as T.Material))) material.dispose();
}

it('keeps close canes and profiled trunks in the opaque pass without fade uploads', () => {
  const camera=new T.PerspectiveCamera();
  const stems=[true,false].map((forked,i)=>{
    const stem=new Stem(tree(i+1,7));
    if(forked) {stem.bark=2; stem.fork(.2);}
    stem.grow(i,0,.2,1);
    return stem;
  });
  const batches=new StemBatches([...stems,new Stem(tree(0,2,true))],new T.MeshBasicMaterial(),new T.Vector3(0,1,0));
  const cane=batches.meshes.find(m=>m.name==='canes-near')!;
  for(const z of [-2,0,1]) {
    camera.position.set(0,1.6,z); camera.lookAt(0,1.6,7);
    batches.update(camera.position);
    expect(cane.count).toBe(1);
    expect(cane.instanceColor).toBeNull();
    expect(cane.layers.isEnabled(GHOST_LAYER)).toBe(false);
    for(const [i,name] of ['hardwood-near','bark-near'].entries()) {
      const mesh=batches.meshes.find(m=>m.name===name)!;
      expect(mesh.visible && mesh.layers.test(camera.layers)).toBe(true);
      expect(mesh.count).toBe(1);
      // Sight's vertex selector clips positive green during this pass.
      const green=mesh.instanceColor!.getY(0);
      expect(green).toBeLessThan(0);
      expect(-green).toBe(stems[i].profile);
    }
  }
  release(batches.meshes);
});

it.each([true, false])('inscribes round bark and individual canes in non-square footprints (bamboo: %s)', bamboo => {
  const stem = new Stem({ ...tree(0, 0, bamboo), shape: 'cylinder', box: box3(7,2,-6,9,8,-5.5) });
  const scale = new T.Vector3().setFromMatrixScale(stem.transform);
  expect(scale.toArray()).toEqual([.5,6,.5]);
  expect(new T.Vector3().setFromMatrixPosition(stem.transform).toArray()).toEqual([8,2,-5.75]);
});

it.each([.06,.09,.125])('keeps a single cane within 1 cm of the entire %s m radius', radius => {
  const stem = new Stem({ ...tree(0,0,true), shape:'cylinder', box:box3(-radius,0,-radius,radius,6,radius) });
  expect(stem.legacyBox).toBe(false);
  const batches = new StemBatches([stem], new T.MeshBasicMaterial(), new T.Vector3(0,1,0));
  const mesh = batches.meshes.find(m => m.name === 'canes-near')!;
  const g = mesh.geometry.clone().applyMatrix4(stem.transform), p = g.attributes.position;
  // Test nearest distance to the actual faceted rim rather than ideal circles.
  const q = new T.Vector3(), hit = new T.Vector3(), edge = new T.Line3();
  let worst = 0;
  for (let i=0; i<720; i++) {
    const a = i*Math.PI/360;
    q.set(radius*Math.cos(a),6,radius*Math.sin(a));
    let gap = Infinity;
    const indices = g.index!;
    for (let j=0; j<indices.count; j++) {
      edge.start.fromBufferAttribute(p,indices.getX(j));
      edge.end.fromBufferAttribute(p,indices.getX(j%3 === 2 ? j-2 : j+1));
      if (edge.start.y < 5.999 || edge.end.y < 5.999) continue;
      gap = Math.min(gap,edge.closestPointToPoint(q,true,hit).distanceTo(q));
    }
    worst = Math.max(worst,gap);
  }
  expect(worst).toBeLessThan(.01);
  g.dispose(); release(batches.meshes);
});

async function valleyKit(fade?:FoliageFade) {
  await stubForestAssets();
  try { return await readForest(undefined,undefined,false,fade); } finally { vi.unstubAllGlobals(); }
}

it('binds both sides of every streamed tree to its own horizon, including shared bark and leaders',async()=>{
  const fade=new FoliageFade(HORIZON.journey), kit=await valleyKit(fade);
  for (const [key,parts] of kit.variants) for (const {material} of parts) {
    const shader = {...T.ShaderLib.lambert, uniforms:{...T.ShaderLib.lambert.uniforms}};
    material.onBeforeCompile(shader as T.WebGLProgramParametersWithUniforms,{} as T.WebGLRenderer);
    const evergreen=/^(GiantPine|Pine|CommonTree|TwistedTree)_/.test(key);
    expect(shader.uniforms.groveFar.value,key).toBe(evergreen ? 285 : forestReach);
    expect(shader.uniforms.groveSurvey).toBe(fade.survey);
    expect(shader.fragmentShader).toContain('groveThreshold() > vGroveBand.x');
    expect(material.transparent).toBe(false);
  }
  kit.dispose();
});

it.each([true,false])('keeps all three seeded silhouettes inside short columns through head height (forked: %s)',forked=>{
  const g=bole(forked), {position,straight}=g.attributes;
  const stems:Stem[]=[], seen=new Set<number>();
  const point=new T.Vector3(),ray=new T.Raycaster(), inward=new T.Vector3();
  const mat=new T.MeshBasicMaterial({side:T.DoubleSide});
  let overhang=0,gap=0;
  for(let seed=0;seed<30 && seen.size<3;seed++) {
    const stem=new Stem({...tree(0,0),shape:'cylinder',box:box3(-.69,-.63,-.69,.69,1.8,.69)},true);
    if(forked) stem.fork(.71);
    stem.grow(seed,0,.71,1.1);
    if(seen.has(stem.profile)) continue;
    seen.add(stem.profile); stems.push(stem);
    expect(point.set(0,stem.soil,0).applyMatrix4(stem.silhouette).length()).toBeLessThan(.0001);
    expect(point.set(0,1,0).applyMatrix4(stem.silhouette).setY(0).distanceTo(stem.elbow)).toBeLessThan(.0001);
    // Reconstruct the instance attributes used by the bark vertex shader.
    // Use the largest collider so the sagitta error is also bounded for saplings.
    const painted=stemSurface(g,stem), p=painted.attributes.position;
    for(let i=0;i<position.count;i++) {
      point.fromBufferAttribute(p,i);
      if(point.y<=TRUNK_COLUMN_HEIGHT) overhang=Math.max(overhang,Math.hypot(point.x,point.z)-.69);
      if(straight.getZ(i)===-1 && position.getY(i)===1) expect(Math.hypot(point.x-stem.elbow.x,point.z-stem.elbow.z)).toBeLessThan(forked ? .38 : .44);
    }
    // A fan across a concave rim can fold over itself. Even a very small
    // backwards wedge (below the sweep's area threshold) is a regression.
    const index=painted.index!;
    let caps=0;
    for(let i=0;i<index.count;i+=3) {
      const a=index.getX(i), b=index.getX(i+1), c=index.getX(i+2);
      if(p.getY(a)!==p.getY(b) || p.getY(a)!==p.getY(c)) continue;
      const normal=(p.getZ(b)-p.getZ(a))*(p.getX(c)-p.getX(a))-(p.getX(b)-p.getX(a))*(p.getZ(c)-p.getZ(a));
      expect(normal*Math.sign(p.getY(a))).toBeGreaterThan(0);
      caps++;
    }
    expect(caps).toBe(48);
    const mesh=new T.Mesh(painted,mat);
    for(const height of [.5,1.5]) for(let k=0;k<96;k++) {
      const angle=k*Math.PI/48;
      inward.set(Math.cos(angle),0,Math.sin(angle));
      ray.set(point.copy(inward).negate().setY(height),inward);
      const hit=ray.intersectObject(mesh)[0];
      gap=Math.max(gap,hit.distance-.31);
    }
    painted.dispose();
  }
  expect([...seen].sort()).toEqual([1,2,3]);
  expect(gap).toBeLessThan(.02);expect(overhang).toBeLessThan(.00001);
  const batches=new StemBatches(stems,mat,new T.Vector3(0,1,0));
  const [near,far]=batches.meshes;
  batches.update(new T.Vector3(0,0,28));
  const poses=near.instanceColor!.array.slice();
  expect(near.count).toBe(3);
  // At 180 m these full-width columns now retain their near profile.
  batches.update(new T.Vector3(0,0,180));
  expect(near.count).toBe(3);
  const releaseZ=Math.max(...stems.map(s=>s.box.max.z+Math.sqrt(s.releaseDistanceSq)));
  batches.update(new T.Vector3(0,0,releaseZ+.01));
  expect(far.count).toBe(3);
  expect(far.instanceColor!.array).toEqual(poses);
  expect(far.instanceMatrix.array).toEqual(near.instanceMatrix.array);
  // Hardwoods carry their own 54 vertices; conifers share the near buffers.
  for(const name of ['position','straight','forks','color']) {
    if(forked) expect(far.geometry.attributes[name].count).toBe(54);
    else expect(far.geometry.attributes[name]).toBe(near.geometry.attributes[name]);
  }
  expect(near.geometry.index!.count/3).toBe(forked ? 624 : 816);
  const index=far.geometry.index!;
  expect(index.count/3).toBe(forked ? 104 : 192);
  // Closed, consistently wound, and still seated on the same soil,
  // shoulder and crown rings (including the narrow pine tip).
  const edges=new Set<string>(), heights=new Set<number>();
  for(let i=0;i<index.count;i++) {
    const a=index.getX(i), b=index.getX(i%3===2 ? i-2 : i+1);
    expect(a).not.toBe(b);
    heights.add(Math.round(far.geometry.attributes.position.getY(a)*1000));
    if(!edges.delete(`${b}:${a}`)) edges.add(`${a}:${b}`);
  }
  expect(edges.size).toBe(0);
  expect(heights).toEqual(new Set(forked ? [0,85,350,460,570,680,790,880,1000] : [0,85,200,350,460,570,680,790,880,950,1000,1140]));
  release(batches.meshes);g.dispose();
});

// Slice the actual indexed triangles after the bark shader's bend, including
// the diagonal of each tapered quad. The support in each direction is one
// visible edge; sweeping a full turn checks both sides and off-axis bends.
function outline(g:T.BufferGeometry, levels:number[], distance:number) {
  const p=g.attributes.position, index=g.index!, result:number[]=[];
  for(const y of levels) {
    const slice:T.Vector2[]=[];
    for(let i=0;i<index.count;i++) {
      const a=index.getX(i), b=index.getX(i%3===2 ? i-2 : i+1);
      const lo=p.getY(a), hi=p.getY(b);
      if(hi<=lo || y<lo || y>hi) continue;
      const t=(y-lo)/(hi-lo);
      slice.push(new T.Vector2(T.MathUtils.lerp(p.getX(a),p.getX(b),t),T.MathUtils.lerp(p.getZ(a),p.getZ(b),t)));
    }
    expect(slice.length).toBeGreaterThan(0);
    for(let k=0;k<96;k++) {
      const a=k*Math.PI/48, c=Math.cos(a), s=Math.sin(a);
      // Camera-space x/depth. Put the axis itself at the box distance,
      // conservatively omitting the extra radius to the centre. Yaw maps
      // this ratio monotonically, so the same point stays outermost.
      let edge=-Infinity;
      for(const {x,y:z} of slice) edge=Math.max(edge,(c*x+s*z)/(distance-s*x+c*z));
      result.push(edge);
    }
  }
  g.dispose();
  return result;
}

it('limits bent bark outline changes to 1 px at 28 m and each size-dependent handoff (1080p, 60°)',()=>{
  const focal=540/Math.tan(Math.PI/6), side=960/focal;
  // Perspective divide after yaw, in 1920×1080 screen coordinates.
  const screenX=(ratio:number,tan:number)=>960+focal*(ratio+tan)/(1-ratio*tan);
  const views=[-side,-Math.tan(Math.PI/6),0,Math.tan(Math.PI/6),side];
  const worst=views.map(()=>0);
  let at28=0, hardwood=0;
  for(const forked of [false,true]) for(const diameter of [.125,.236,.50,.84,1.38]) {
    const r=diameter/2;
    const stem=new Stem({...tree(0,0),shape:'cylinder',box:box3(-r,-.63,-r,r,1.8,r)},true);
    if(forked) stem.fork(.71);
    stem.grow(0,0,.71,diameter/.6);
    const batch=new StemBatches([stem],new T.MeshBasicMaterial(),new T.Vector3(0,1,0));
    const [near,far]=batch.meshes;
    const distance=Math.sqrt(stem.detailDistanceSq);
    const shown=(d:number)=>{
      batch.update(new T.Vector3(0,1,d+r));
      expect(near.count+far.count).toBe(1);
      return near.count ? near.geometry : far.geometry;
    };
    expect(shown(distance+1.01)).toBe(far.geometry);
    expect(shown(distance-.01)).toBe(near.geometry);
    expect(shown(distance+.99)).toBe(near.geometry);
    expect(shown(distance+1.01)).toBe(far.geometry);
    if(diameter>.125) expect(shown(28.01)).toBe(near.geometry);
    expect(shown(27.99)).toBe(near.geometry);
    for(const profile of [0,1,2,3]) {
      stem.profile=profile;
      const painted=stemSurface(near.geometry,stem);
      const heights=[...new Set(Array.from(painted.attributes.position.array).filter((_,i)=>i%3===1))].sort((a,b)=>a-b);
      const levels=heights.flatMap((h,i)=>i ? [(h+heights[i-1])/2,h] : [h]);
      const a=outline(painted,levels,distance), b=outline(stemSurface(far.geometry,stem),levels,distance);
      for(let i=0;i<a.length;i++) for(let j=0;j<views.length;j++) {
        const delta=Math.abs(screenX(a[i],views[j])-screenX(b[i],views[j]));
        if(distance===28) at28=Math.max(at28,delta);
        worst[j]=Math.max(worst[j],delta);
        if(forked) hardwood=Math.max(hardwood,delta);
      }
    }
    release(batch.meshes);
  }
  const report=`Largest outline shifts (px): ${at28.toFixed(3)} at 28 m; left / -30° / centre / +30° / right: ${worst.map(x=>x.toFixed(3)).join(' / ')}`;
  console.info(report);
  expect(at28).toBeGreaterThan(0);
  expect(Math.max(...worst),report).toBeLessThan(1);
  // The even hexagon is closer than the octagon it replaced (.95 px).
  expect(hardwood).toBeLessThan(.7);
});

it('draws distant hardwoods as six even sides on the near trunk\'s own axis and mean width',()=>{
  const stem=new Stem({...tree(0,0),shape:'cylinder',box:box3(-.25,-.6,-.25,.25,1.8,.25)},true);
  stem.fork(0); stem.grow(0,0,0,1);
  const batch=new StemBatches([stem],new T.MeshBasicMaterial(),new T.Vector3(0,1,0));
  const near=batch.meshes.find(m=>m.name==='hardwood-near')!.geometry;
  const far=batch.meshes.find(m=>m.name==='hardwood-far')!.geometry;
  // 176 triangles before: every distant hardwood now saves 72.
  expect(far.index!.count/3).toBe(104);
  expect(new Set(Array.from(far.index!.array)).size).toBe(far.attributes.position.count);
  for(const name in near.attributes) {
    const a=near.attributes[name], b=far.attributes[name];
    expect([b.itemSize,b.normalized,b.array.constructor]).toEqual([a.itemSize,a.normalized,a.array.constructor]);
  }
  const width=(points:T.Vector2[])=>{
    let sum=0;
    for(let k=0;k<360;k++) {
      const a=k*Math.PI/180;
      sum+=Math.max(...points.map(p=>p.x*Math.cos(a)+p.y*Math.sin(a)))/180;
    }
    return sum;
  };
  const rings=[0,1,5,6,7,8,9,10,12];
  for(const [name,x,z] of [['position',0,2],['straight',0,1],['forks',0,1],['forks',2,3]] as const) {
    const ring=(g:T.BufferGeometry,j:number,n:number)=>Array.from({length:n},(_,i)=>
      new T.Vector2(g.attributes[name].getComponent(j*n+i,x),g.attributes[name].getComponent(j*n+i,z)));
    const centre=(points:T.Vector2[])=>points.reduce((sum,p)=>sum.add(p),new T.Vector2()).divideScalar(points.length);
    for(const [j,source] of rings.entries()) {
      const a=ring(near,source,24), b=ring(far,j,6), label=`${name}.${x} ring ${source}`;
      expect(width(b)/width(a),label).toBeCloseTo(1,2);
      expect(centre(b).distanceTo(centre(a)),label).toBeLessThan(.01);
      // Convex and turning one way, so the centreless caps cannot fold.
      for(let i=0;i<6;i++) {
        const p=b[i], q=b[(i+1)%6], r=b[(i+2)%6];
        expect(q.clone().sub(p).cross(r.clone().sub(q)),label).toBeGreaterThan(0);
      }
      // Heights and the shader's metre marks are untouched.
      for(let i=0;i<6;i++) {
        expect(far.attributes.position.getY(j*6+i)).toBe(near.attributes.position.getY(source*24+i*4));
        expect(far.attributes.straight.getZ(j*6+i)).toBe(near.attributes.straight.getZ(source*24+i*4));
      }
    }
  }
  release(batch.meshes);
});

it('keeps bark shading stable through jitter at either switch until the eye clears the band',()=>{
  const stem=new Stem(tree(0,0));
  const batch=new StemBatches([stem],new T.MeshBasicMaterial(),new T.Vector3(0,1,0));
  const eye=new T.Vector3(0,1,0), limit=Math.sqrt(stem.detailDistanceSq);
  const row=(offsets:number[])=>offsets.map(offset=>{
    eye.z=stem.box.max.z+limit+offset;
    batch.update(eye);
    return batch.meshes[0].count;
  });
  expect(row([2,.2,-.1,.1,-.2,.3,.9])).toEqual([0,0,1,1,1,1,1]);
  expect(row([1.1,.9,1.2,.8,.2,-.1])).toEqual([0,0,0,0,0,1]);
  release(batch.meshes);
});

it('seats near and far fallback branches on the visible fork without shifting the stream anchor',()=>{
  const level=makeTestLevel(), seen=new Set<number>();
  level.zones=[];level.solids=[];level.decor=[];
  for(let seed=0;seed<30 && seen.size<3;seed++) {
    const variant=trunkVariantIndex(seed);
    if(seen.has(variant)) continue;
    seen.add(variant);
    for(const [j,scale] of [.76,1.32,2].entries()) {
      const id=level.decor.length, x=variant*4, z=4*j, tag=j===2?'great-tree':undefined;
      const r=trunkBaseRadius('blossom',scale,seed,tag)!;
      level.decor.push({id,kind:'blossom',pos:{x,y:0,z},yaw:.57,scale,seed,tag});
      level.solids.push({...tree(x,z),id,shape:'cylinder',box:box3(x-r,-.61,z-r,x+r,TRUNK_COLUMN_HEIGHT,z+r)});
    }
  }
  const grove=new Grove(level), joint=new T.Vector3(), pose=new T.Matrix4();
  expect(grove.trees).toHaveLength(9);
  for(const [lod,distance] of [['near',10],['far',70]] as const) {
    grove.update(new T.Vector3(0,0,-distance));
    const found=new Set<Stem>();
    for(const mesh of grove.meshes) if(mesh.name===`blossom-3-${lod}`) {
      for(let i=0;i<mesh.count;i++) {
        mesh.getMatrixAt(i,pose);
        joint.set(0,scaffoldHeight,0).applyMatrix4(pose);
        const owner=grove.trees.find(({stem})=>stem.box.distanceToPoint(joint.clone().setY(0).sub(stem.elbow))<.001)!;
        const {stem,matrix}=owner;
        const center=stem.box.getCenter(new T.Vector3()).setY(0);
        expect(new T.Vector3().setFromMatrixPosition(matrix).distanceTo(center)).toBeLessThan(.00001);
        expect(joint.distanceTo(center.add(stem.elbow).setY(stem.top-.08))).toBeLessThan(.00001);
        found.add(stem);
      }
    }
    expect(found.size).toBe(9);
  }
  release(grove.meshes);
});

it('joins all hardwood and pine cultivars to a short-column tree without bare branches below 2 m', async()=>{
  const kit=await valleyKit(), wood=new T.Vector3(), pose=new T.Matrix4();
  let checked=0;
  for(const kind of ['blossom','maple','summer','pine'] as const) for(const scale of [.8,1.45]) {
    const keys=new Set<string>();
    for(let seed=0;seed<1024;seed++) {
      const key=cultivar(kind,seed,8.6*scale);
      if(keys.has(key)) continue;
      keys.add(key);
      const radius=.18*scale;
      const stem=new Stem({...tree(0,0),shape:'cylinder',box:box3(-radius,-.5,-radius,radius,1.8,radius)},true);
      if(kind!=='pine') stem.fork(0);
      stem.grow(seed,0,0,scale);
      const matrix=new T.Matrix4().makeScale(scale,scale,scale);
      const forest=new Forest([{kind,stem,seed,matrix}],kit);
      forest.update(new T.Vector3(),130);
      for(const mesh of forest.meshes) {
        if((mesh.material as T.Material).alphaTest || mesh.name.startsWith('Leader-')) continue;
        const p=mesh.geometry.attributes.position;
        for(let j=0;j<mesh.count;j++) {
          mesh.getMatrixAt(j,pose);
          let near=Infinity,low=Infinity;
          for(let i=0;i<p.count;i++) {
            wood.fromBufferAttribute(p,i).applyMatrix4(pose);
            if(wood.y<=stem.top) near=Math.min(near,Math.hypot(wood.x-stem.elbow.x,wood.z-stem.elbow.z));
            if(Math.hypot(wood.x,wood.z)>radius) low=Math.min(low,wood.y);
          }
          expect(near,key).toBeLessThan(radius);
          expect(low,key).toBeGreaterThan(2);
          checked++;
        }
      }
      for(const mesh of forest.meshes) mesh.dispose();
    }
  }
  expect(checked).toBeGreaterThan(100);kit.dispose();
});

it.each(['authored','short'])('fits valley hardwoods to %s columns and keeps streamed branches above head height',async mode=>{
  const level=buildRiverValley(), field=new Heightfield(level.terrain), kit=await valleyKit();
  level.zones=[];
  level.decor=level.decor.filter(d=>d.kind==='maple'||d.kind==='blossom');
  if(mode==='short') for(const solid of level.solids) {
    if(solid.tag!=='trunk' || solid.material!=='wood') continue;
    const {min,max}=solid.box, x=(max.x+min.x)/2, z=(max.z+min.z)/2;
    const d=level.decor.find(d=>Math.abs(d.pos.x-x)<.001 && Math.abs(d.pos.z-z)<.001);
    if(!d) continue;
    const r=trunkBaseRadius(d.kind,d.scale,d.seed,d.tag)!;
    solid.climbable=false;
    Object.assign(min,{x:x-r,z:z-r});
    Object.assign(max,{x:x+r,z:z+r,y:d.pos.y+TRUNK_COLUMN_HEIGHT});
  }
  const grove=new Grove(level), bark=bole(true), v=new T.Vector3();
  let overhang=0, gap=0, count=0;
  let clearance=Infinity, grafts=0;
  for(const tree of grove.trees) {
    const {stem,scenery,matrix}=tree;
    if(scenery || !stem.forked) continue;
    count++;
    const {min,max}=stem.box, radius=Math.min(max.x-min.x,max.z-min.z)/2;
    const cx=(max.x+min.x)/2,cz=(max.z+min.z)/2;
    if(mode==='short' || max.y-matrix.elements[13]<=TRUNK_COLUMN_HEIGHT+.002) {
      expect(stem.profile).toBe(1+trunkVariantIndex(tree.seed));
      expect(stem.top).toBeGreaterThan(max.y);
      expect(radius).toBeCloseTo(trunkBaseRadius(tree.kind==='summer' ? 'maple' : tree.kind,matrix.elements[5],tree.seed)!,3);
      continue; // profile-specific radii and surface gaps are ray-tested above
    }
    let top=-Infinity;
    for(let i=0;i<bark.attributes.position.count;i++) {
      v.fromBufferAttribute(bark.attributes.position,i).applyMatrix4(stem.transform);
      top=Math.max(top,v.y);
      const r=Math.hypot(v.x-cx,v.z-cz);
      overhang=Math.max(overhang,r-radius);
      // The two new cap centres are on the axis, not part of the sleeve.
      if(r>1e-6) gap=Math.max(gap,radius-r);
    }
    expect(top).toBeCloseTo(max.y,4);
  }
  // The mirror pass exposes all installed instance transforms, even for
  // grafts out of the current frustum. Match the fork pivot to its root.
  const installed=grove.install(kit);
  const joins=new Map<typeof grove.trees[number],number>();
  const owner=(transform:T.Matrix4)=>{
    v.set(0,.405,0).applyMatrix4(transform);
    return grove.trees.find(t=>Math.abs(t.matrix.elements[12]+t.stem.elbow.x-v.x)<.001 &&
      Math.abs(t.matrix.elements[14]+t.stem.elbow.z-v.z)<.001)!;
  };
  grove.reflect((mesh,transforms)=>{
    if(mesh.name==='Leader-near') for(const t of transforms) {
      const tree=owner(t);
      expect(t.elements[13]).toBeLessThan(tree.stem.top);
      joins.set(tree,t.elements[13]+t.elements[5]);
    }
  });
  grove.reflect((mesh,transforms)=>{
    const p=mesh.geometry.attributes.position;
    for(const transform of transforms) {
      const tree=owner(transform);
      if(tree.scenery || !tree.stem.forked) continue;
      const {min,max}=tree.stem.box, radius=Math.min(max.x-min.x,max.z-min.z)/2;
      const cx=(max.x+min.x)/2+tree.stem.elbow.x,cz=(max.z+min.z)/2+tree.stem.elbow.z;
      const leader=mesh.name==='Leader-near';
      if(!leader) grafts++;
      let attached=false;
      const tip=joins.get(tree)??tree.stem.top;
      for(let i=0;i<p.count;i++) {
        v.fromBufferAttribute(p,i).applyMatrix4(transform);
        const r=Math.hypot(v.x-cx,v.z-cz);
        if(leader) overhang=Math.max(overhang,r-radius);
        if(r<=radius && v.y<=tip) attached=true;
        if(r>radius+.00001)
          clearance=Math.min(clearance,v.y-Math.max(tree.matrix.elements[13],field.height(v.x,v.z)));
      }
      if(!Array.isArray(mesh.material) && !mesh.material.alphaTest) expect(attached).toBe(true);
    }
  });
  for(const mesh of installed) mesh.dispose();
  kit.dispose();
  expect(grafts).toBe(6*count); // wood + leaves, on all three grafts
  expect(clearance).toBeGreaterThan(2.2);
  expect(count).toBeGreaterThan(0);
  expect(overhang).toBeLessThan(.00001);
  expect(gap).toBeLessThan(.04);
  bark.dispose();release(grove.meshes);
});

it('draws one stem per authored cane, with or without legacy valley colliders',()=>{
  const level=buildRiverValley();
  level.decor=level.decor.filter(d=>d.kind==='bamboo');
  level.zones=[];
  const solids=level.solids.filter(s=>s.material==='bamboo' && s.tag==='trunk');
  expect(level.decor.length).toBeGreaterThan(0);
  for (const entries of [solids,[]]) {
    const grove=new Grove({...level,solids:entries});
    expect(grove.stems).toHaveLength(level.decor.length);
    for (const {pos,scale} of level.decor) {
      // Bounds can also include a leaning crown. Match the actual root.
      const root=grove.stems.find(s=>Math.abs(s.transform.elements[12]-pos.x)<.001 && Math.abs(s.transform.elements[14]-pos.z)<.001);
      expect(root?.bamboo).toBe(true);
      if (!entries.length) expect(root!.transform.elements[0]).toBeCloseTo(.1+.07*scale,5);
    }
    release(grove.meshes);
  }
  // Replay World 1ed6939 even when a newer valley replaces fat canes.
  solids.push({ id:1822, material:'bamboo', tag:'trunk', shape:'cylinder',
    box:box3(33.754,4.389,39.704,35.126,12.939,41.076) });
  let worst=0;
  for(const s of solids) {
    const stem=new Stem(s), {center}=stem.bounds;
    const batch=new StemBatches([stem],new T.MeshBasicMaterial(),new T.Vector3(0,1,0));
    batch.update(center);
    const m=batch.meshes.find(m=>m.name==='canes-near')!;
    expect(m.count).toBe(1);
    const transform=new T.Matrix4(); m.getMatrixAt(0,transform);
    const mesh=new T.Mesh(m.geometry,m.material); mesh.matrixWorld.copy(transform);
    const size=stem.box.getSize(new T.Vector3());
    const ray=new T.Raycaster();
    if (s.id===1822 && s.box.min.x===33.754) {
      ray.set(new T.Vector3(33.40,5,40.39),new T.Vector3(1,0,0));
      expect(ray.intersectObject(mesh)[0].distance).toBeCloseTo(.354,4);
    }
    for(let i=0;i<64;i++) {
      const a=i*Math.PI/32, x=Math.cos(a),z=Math.sin(a);
      const radius=s.shape==='cylinder' ? Math.min(size.x,size.z)/2 : Math.min(size.x/Math.abs(x),size.z/Math.abs(z))/2;
      ray.ray.origin.set(center.x+2*x,center.y,center.z+2*z);
      ray.ray.direction.set(-x,0,-z);
      const hit=ray.intersectObject(mesh)[0];
      worst=Math.max(worst,Math.abs(hit.distance-2+radius));
    }
    release(batch.meshes);
  }
  expect(worst).toBeLessThan(.04);
});

it('compacts a common crown and bark set on stationary turns, zoom and frustum edges', () => {
  const level = makeTestLevel();
  level.zones = [];
  level.solids = [tree(0, -205), tree(0, 205), tree(80, -205), tree(240, -205)];
  level.decor = level.solids.map(({ box: { min } }, id) => ({
    id, kind: 'pine', pos: { x: min.x + .38, y: 0, z: min.z + .38 }, scale: 1, seed: 1, yaw: .4,
  }));
  const grove = new Grove(level), camera = new T.PerspectiveCamera(60, 1, .1, 600);
  const batches = new StemBatches(grove.stems, new T.MeshBasicMaterial(), new T.Vector3(1, 1, 0));
  const crown = grove.meshes.find(m => m.name === 'pine-horizon')!;
  const bark = batches.meshes.find(m => m.name === 'bark-far')!;
  function check(expected: number[]) {
    expect(grove.update(camera)).toBe(true);
    expect(grove.update(camera)).toBe(false);
    batches.update(camera.position);
    for (const m of [crown, bark]) {
      expect(m.count).toBe(expected.length);
      for (const [i, id] of expected.entries()) {
        const matrix = new T.Matrix4(); m.getMatrixAt(i, matrix);
        expect(matrix.elements[12]).toBeCloseTo(level.decor[id].pos.x, 4);
        expect(matrix.elements[14]).toBeCloseTo(level.decor[id].pos.z, 4);
      }
    }
  }
  check([0, 2]);
  camera.rotation.y = Math.PI; check([1]);
  camera.rotation.y = 0; camera.zoom = 2; camera.updateProjectionMatrix(); check([0]);
  // The bark is outside the view by a metre, but the crown can overlap it.
  camera.zoom = Math.tan(Math.PI / 6) * 205 / 79; camera.updateProjectionMatrix(); check([0, 2]);
  release([...grove.meshes, ...batches.meshes]);
});

it('reuses bark and shadow buffers while matching box distance and sun-cylinder culling on moving frames',()=>{
  const stems=Array.from({length:170},(_,i)=>new Stem(tree(72*Math.sin(i),i-85,i%3===0)));
  const sun=new T.Vector3(-.6,.8,.3).normalize();
  const batches=new StemBatches(stems,new T.MeshBasicMaterial(),sun);
  const buffers=batches.meshes.map(m=>m.instanceMatrix.array);
  const eye=new T.Vector3(), offset=new T.Vector3();
  for(let frame=0;frame<32;frame++) {
    eye.set(frame*2-24,frame*.89,frame-8);
    const counts=new Map<string,number>();
    for(const [i,s] of stems.entries()) {
      s.active=(i+frame)%7!==0; s.visible=(i+frame)%4!==0;
      if(!s.active) continue;
      if(s.visible) {
        const threshold=s.detailed?s.releaseDistanceSq:s.detailDistanceSq;
        const name=(s.bamboo?'canes':'bark')+(s.box.distanceToPoint(eye)**2<=threshold?'-near':'-far');
        counts.set(name,1+(counts.get(name)??0));
      }
      offset.subVectors(s.bounds.center,eye);
      const along=offset.dot(sun), r=s.bounds.radius;
      if(Math.abs(along)<=105+r && offset.addScaledVector(sun,-along).length()<=49+r) {
        const name=s.bamboo?'canes-shadow':'stem-shadow';
        counts.set(name,1+(counts.get(name)??0));
      }
    }
    batches.update(eye);
    for(const [i,m] of batches.meshes.entries()) {
      expect(m.instanceMatrix.array).toBe(buffers[i]);
      expect(m.count).toBe(counts.get(m.name)??0);
    }
  }
  release(batches.meshes);
});

it('retains the same off-camera cane caster across the 28 m threshold', () => {
  const entries = [tree(0, 12), tree(0, 33, true), tree(0, 120)].map(s => new Stem(s));
  for (const stem of entries) stem.visible = false;
  const batches = new StemBatches(entries, new T.MeshBasicMaterial(), new T.Vector3(0, 1, 0));
  const find = (name: string) => batches.meshes.find(m => m.name === name)!;
  batches.update(new T.Vector3());
  expect(find('bark-near').count).toBe(0);
  expect(find('stem-shadow').count).toBe(1);
  expect(find('canes-far').count).toBe(0);
  const proxy = find('canes-shadow');
  expect(proxy.count).toBe(1);
  expect(proxy.layers.isEnabled(0)).toBe(false);
  expect(proxy.layers.isEnabled(SHADOW_LAYER)).toBe(true);
  const near=find('canes-near').geometry, far=find('canes-far').geometry;
  expect(proxy.geometry).toBe(far);
  expect(far.index!.count).toBeLessThan(near.index!.count*.24);
  // Every visible facet of the octagon is within 8% of a radius of the
  // original outline, even on bevelled legacy shafts and at grazing angles.
  const p=near.attributes.position;
  expect(far.attributes.position).toBe(p);
  const rim=Array.from(new Set(far.index!.array)).filter(i=>p.getY(i)===0);
  expect(rim).toHaveLength(8);
  for(let i=0;i<64;i++) {
    const a=i*Math.PI/32, project=(j:number)=>p.getX(j)*Math.cos(a)+p.getZ(j)*Math.sin(a);
    const full=Math.max(...Array.from({length:16},(_,j)=>project(j)));
    expect(Math.max(...rim.map(project))).toBeGreaterThanOrEqual(.92*full);
  }
  const original = proxy.instanceMatrix.array.slice(0, 16);
  for (const z of [4.619, 4.621]) {
    batches.update(new T.Vector3(0, 0, z));
    expect(proxy.count).toBe(1);
    expect(proxy.instanceMatrix.array.slice(0, 16)).toEqual(original);
  }
  entries[1].visible = true;
  batches.update(new T.Vector3());
  expect(find('canes-far').count).toBe(1);
  expect(find('canes-far').castShadow).toBe(false);
  batches.update(new T.Vector3(0, 0, 29));
  expect(find('canes-near').count).toBe(1);
  expect(find('canes-far').count).toBe(0);
  expect(proxy.count).toBe(1);
  expect(find('canes-near').castShadow).toBe(false);
  release(batches.meshes);
});
