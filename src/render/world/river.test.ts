import * as T from 'three';
import { expect, it, vi } from 'vitest';
import { BANDIT_MOAT_STRIPS } from '../../world/banditMoatWater';
import type { Fall, River } from '../../core/contract';
import { riverSample } from '../../core/physics';
import { nibTargets } from '../ink/nib';
import { feeds, receives, shelf, waterfall } from './falls';
import { buildRiverValley } from '../../world';
import { buildAscent } from '../../world/ascent/build';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { Pond, stillWater } from './pond';
import { confluence, reedBeds, riverMouths } from './confluence';
import { WalkingPaths } from './paths';
import { riverMeshes, washMaterial } from './pigment';
import { makeTestLevel } from '../../core/testLevel';
import { riverGeometry } from './river';
import { cutPool } from './waterline';

const fall:Fall={lip:{x:-12,y:20,z:-56},foot:{x:-11.4,y:8,z:-57.4},dir:{x:-.486,z:-.874},halfWidth:5,drop:12};
const course=(pts:number[][],flow=1.4):River=>({points:pts.map(([x,,y])=>({x,y})),widths:pts.map(()=>10),surfaceY:pts.map(p=>p[1]),flow});

it('shares one reflection across the moat but draws neither strip in the dry centre',()=>{
  const strip=(side:keyof typeof BANDIT_MOAT_STRIPS,y=3.4):River=>{
    const rows=BANDIT_MOAT_STRIPS[side];
    return {...course(rows.map(([x,z])=>[x,y,z]),0),widths:rows.map(row=>row[2])};
  };
  const field=new T.Texture(), rivers=[strip('east'),strip('ring')];
  const planes=Pond.planes(rivers,field,rivers);
  expect(planes).toHaveLength(1);
  const pond=planes[0], {target}=pond.warmExtra();
  expect(pond.strips).toHaveLength(2);
  for(const s of pond.strips) expect(s.mesh.material.uniforms.pool.value).toBe(target.texture);
  const camera=new T.OrthographicCamera(-2,2,2,-2,.1,100);
  const render=vi.fn(),setRenderTarget=vi.fn();
  const renderer={render,setRenderTarget,getRenderTarget:()=>null} as unknown as T.WebGLRenderer;
  function look(x:number,z:number,span=2) {
    camera.position.set(x,28,z);camera.up.set(0,0,-1);camera.lookAt(x,0,z);
    camera.zoom=2/span;camera.updateProjectionMatrix();camera.updateMatrixWorld();
    pond.update(renderer,camera,1);
    return pond.strips.map(s=>s.mesh.visible);
  }
  expect(look(0,-140)).toEqual([false,false]); // inside the ring's AABB
  expect(setRenderTarget).not.toHaveBeenCalled();
  expect(look(13,-114)).toEqual([false,true]);
  expect(look(-28,-140)).toEqual([true,false]);
  expect(look(0,-140,40)).toEqual([true,true]);
  expect(look(0,-140,40)).toEqual([true,true]);
  expect(render).toHaveBeenCalledTimes(3);
  expect(look(60,-140)).toEqual([false,false]);
  expect(look(0,-140,40)).toEqual([true,true]);
  expect(render).toHaveBeenCalledTimes(4);
  const split=Pond.planes([strip('ring'),strip('east',4)],field,[]);
  expect(split).toHaveLength(2);
  for(const p of [pond,...split]) {
    for(const s of p.strips) { s.mesh.geometry.dispose();s.mesh.material.dispose(); }
    p.dispose();
  }
  field.dispose();
});

it('keeps every surface triangle within the wet reach and under 10° even with the original pond spill step',()=>{
  const ring=Array.from({length:33},(_,i)=>[13*Math.cos(i*Math.PI/16),20,13*Math.sin(i*Math.PI/16)]);
  for(const river of [course(ring,0),course([[12,20.5,-20],[-2,20,-38],[-12,20,-56],[-11.4,8,-57.4],[0,7,-78],[19,6,-105]]),
    course([[3,4,0],[0,3.5,12],[7,3,13],[7,3,16]]),course([[0,0,0],[0,.1,2],[0,22,2],[0,22,5]])]) {
    const g=riverGeometry(river), pos=g.attributes.position, index=g.index!;
    const tri=new T.Triangle(), p=new T.Vector3();
    expect(index.count).toBeGreaterThan(0);
    for(let i=0;i<index.count;i+=3) {
      tri.a.fromBufferAttribute(pos,index.getX(i)); tri.b.fromBufferAttribute(pos,index.getX(i+1)); tri.c.fromBufferAttribute(pos,index.getX(i+2));
      const angle=Math.acos(Math.min(1,Math.abs(tri.getNormal(p).y)))*180/Math.PI;
      expect(angle).toBeLessThanOrEqual(10.001);
      tri.getMidpoint(p);
      const s=riverSample(river,p.x,p.z)!;
      expect(s.dist).toBeLessThanOrEqual(s.halfWidth+.0001);
      expect(Math.max(tri.a.y,tri.b.y,tri.c.y)-Math.min(tri.a.y,tri.b.y,tri.c.y)).toBeLessThanOrEqual(1.001);
    }
    g.dispose();
  }
});

it('never infers a cascade from a steep reach, even a short height jump',()=>{
  for(const rise of [.18,1,30]) {
    const g=riverGeometry(course([[0,0,0],[1,rise,0]]));
    expect(g.index!.count).toBe(0);g.dispose();
  }
});

it.each([-1,1])('closes the 20 cm split one metre inside a 90° downhill bend (%i)',sign=>{
  const r=course([[0,2,-10],[0,1,0],[sign*10,0,0]]);
  r.widths=[4,4,4];
  const [mesh]=riverMeshes(r,new T.Texture(),makeTestLevel().backdrop);
  const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0));
  for(const u of [1,.2,1.95]) {
    const heights=[-.0001,.0001].map(offset=>{
      ray.ray.origin.set(sign*u,4,-u+offset);
      return ray.intersectObject(mesh)[0].point.y;
    });
    expect(Math.abs(heights[0]-heights[1])).toBeLessThan(.0001);
  }
  mesh.geometry.dispose();mesh.material.dispose();
});

// Raycast the actual triangulated water (not its idealised circular cap).
function wet(sheet:T.Mesh,head:T.Mesh,pool:T.Mesh) {
  const p=sheet.geometry.attributes.position;
  const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0));
  const stride=p.count/45;
  for(const [j,mesh] of [[0,head],[stride-1,pool]] as const) for(let k=j;k<p.count;k+=stride) {
    const a=new T.Vector3().fromBufferAttribute(p,k),b=new T.Vector3().fromBufferAttribute(p,Math.min(k+stride,p.count-stride+j));
    for(const f of [0,.5]) {
      ray.ray.origin.lerpVectors(a,b,f);
      const sheetY=ray.ray.origin.y;
      ray.ray.origin.y=p.getY(k-j)+2;
      const hit=ray.intersectObject(mesh)[0];
      expect(hit,`dry row ${j} at ${k} + ${f}`).toBeDefined();
      if(j===0) expect(hit.point.y).toBeCloseTo(a.y,5);
      else {
        expect(hit.point.y).toBeGreaterThan(sheetY);
        // The last row follows the bed. Deep pools also submerge the toe.
        expect(hit.point.y).toBeLessThan(Math.max(p.getY(k-1),p.getY(k-2)));
      }
    }
  }
}

it('launches the valley gorge across 4 m to the real pool, not the cap under the cliff',()=>{
  const level=buildRiverValley(1),field=new T.Texture();
  // Also exercise the geometry before the split-reach migration lands on main.
  const migrated=level.falls!==undefined;
  const f:Fall=migrated ? level.falls![0] : {lip:{x:0,y:35,z:220},foot:{x:0,y:12.6,z:216},dir:{x:0,z:-1},halfWidth:5,drop:22.4};
  expect(f.drop).toBeCloseTo(22.4);
  const rivers=migrated ? level.rivers : [course([[0,35.3,226],[0,35.25,225]]),
    {...course([[0,12.6,216],[0,12.3,212]]),widths:[12,13]}];
  const [head]=riverMeshes(rivers.find(r=>feeds(r,f))!,field,level.backdrop,[f]);
  const [pool]=riverMeshes(rivers.find(r=>receives(r,f))!,field,level.backdrop,[f]);
  const meshes=waterfall(f,field,rivers);
  expect(meshes.map(m=>m.name)).toEqual(['waterfall-ribbon','waterfall-spray']);
  const [sheet,mist]=meshes;wet(sheet,head,pool);
  const p=sheet.geometry.attributes.position,n=p.count/45,k=22*n;
  expect(n).toBeGreaterThan(8);
  expect(sheet.material.fragmentShader).toContain('h>.055) discard');
  expect(pool.material.uniforms.pool.value.y).toBeCloseTo(216);
  expect(p.getZ(k+n-1)).toBeCloseTo(216);
  const mid=k+1+(n-2)/2;
  expect(p.getZ(mid)).toBeCloseTo(218);
  expect(p.getY(mid)).toBeCloseTo(T.MathUtils.lerp(p.getY(k+1),12.6,.25),4);
  for(const m of [head,pool,sheet,mist]) {m.geometry.dispose();m.material.dispose();} field.dispose();
});

it('meets offset and turning reaches even with a narrower pool and different endpoint heights',()=>{
  const field=new T.Texture(),b=makeTestLevel().backdrop;
  const f={lip:{x:0,y:9,z:0},foot:{x:.3,y:1,z:1.5},dir:{x:0,z:1},drop:8,halfWidth:5};
  const upper=course([[-4,9,-28],[1,8.6,-5.5]]);
  const lower={...course([[2,.61,6.5],[9,.4,32]]),widths:[6,4]};
  const [head]=riverMeshes(upper,field,b,[f]), [pool]=riverMeshes(lower,field,b,[f]);
  const [sheet,mist]=waterfall(f,field,[upper,lower]);
  wet(sheet,head,pool);
  for(const m of [head,pool,sheet,mist]) {m.geometry.dispose();m.material.dispose();} field.dispose();
});

it.each([2,5])('draws the full %i m half-span with foam and wash on unequal reach widths',halfWidth=>{
  const field=new T.Texture(), b=makeTestLevel().backdrop;
  const f:Fall={lip:{x:0,y:9,z:0},foot:{x:0,y:1,z:1.5},dir:{x:0,z:1},drop:8,halfWidth};
  const upper={...course([[0,9,-28],[0,9,-7]]),widths:[4,12]};
  const lower={...course([[0,1,9.5],[0,1,32]]),widths:[11,4]};
  const [head]=riverMeshes(upper,field,b,[f]), [pool]=riverMeshes(lower,field,b,[f]);
  const [sheet,mist]=waterfall(f,field,[upper,lower]);
  const p=sheet.geometry.attributes.position;
  for(let j=0;j<4;j++) {
    expect(p.getX(j)).toBeCloseTo(halfWidth,5);
    expect(p.getX(p.count-4+j)).toBeCloseTo(-halfWidth,5);
  }
  for(let i=0;i<p.count;i+=4) {
    expect(p.getZ(i)).toBe(f.lip.z);
    expect(p.getY(i)).toBe(f.lip.y);
    expect(p.getY(i+1)).toBeLessThan(f.lip.y);
  }
  wet(sheet,head,pool);
  expect(head.material.defines.CREST).toBe(true);
  expect(pool.material.defines.PLUNGE).toBe(true);
  expect(pool.material.uniforms.span.value).toBe(halfWidth);
  for(const m of [head,pool,sheet,mist]) {m.geometry.dispose();m.material.dispose();} field.dispose();
});

it.each([-1,1])('draws just one pool surface when the receiving reach crosses the plunge (%i)',sign=>{
  const f:Fall={lip:{x:0,y:6,z:0},foot:{x:0,y:3.4,z:-1.5},dir:{x:0,z:-1},drop:2.6,halfWidth:5};
  const lower=course([[0,3.4,-5.6],[sign*5.09,3.4,-6.44],[sign*6.8,3.4,-18]]);
  const pool=new T.Mesh(riverGeometry(lower,f),new T.MeshBasicMaterial({side:T.DoubleSide}));
  const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0));
  for(const d of [2.05,2.7,3.6,4.8]) for(let x=-4.97;x<5;x+=.19) {
    ray.ray.origin.set(x,8,-d);
    expect(ray.intersectObject(pool),`x=${x}, d=${d}`).toHaveLength(1);
  }
  pool.geometry.dispose();pool.material.dispose();
});

it('turns at the full straight lip and tracks a sloping face even when both reaches bend',()=>{
  const f:Fall={lip:{x:0,y:28,z:0},foot:{x:0,y:21.35,z:-1.97},dir:{x:0,z:-1},drop:6.65,halfWidth:5};
  const hf=new Heightfield(terrainFromFn(-6,-2,2,7,2,(x,z)=>z===0?27.65:20+x*.15));
  const upper=course([[-3,28,12],[0,28,5.1]]),lower=course([[3,21.35,-6.4],[11,21,-22]]);
  const field=new T.Texture(), backdrop=makeTestLevel().backdrop;
  const [head]=riverMeshes(upper,field,backdrop,[f]),[pool]=riverMeshes(lower,field,backdrop,[f]);
  const [sheet,mist]=waterfall(f,field,[upper,lower],hf);
  wet(sheet,head,pool);
  expect(head.geometry.boundingBox!.min.z).toBe(0);
  expect(sheet.material.fragmentShader).not.toContain('discard');
  const p=sheet.geometry.attributes.position;
  for(let i=0;i<p.count;i+=4) {
    const x=p.getX(i);
    expect(p.getZ(i)).toBe(0);
    expect(x).toBeCloseTo((2*i/(p.count-4)-1)*f.halfWidth,5);
    for(const t of [.1,.4,.8]) {
      const y=T.MathUtils.lerp(p.getY(i+1),p.getY(i+2),t);
      const z=T.MathUtils.lerp(p.getZ(i+1),p.getZ(i+2),t);
      expect(hf.height(x,z)).toBeLessThan(y);
      expect(hf.height(x,z+.1)).toBeGreaterThan(y);
    }
  }
  for(const m of [head,pool,sheet,mist]) {m.geometry.dispose();m.material.dispose();} field.dispose();
});

it('carries one bank and one brush phase through a narrowing turn',()=>{
  const r=course([[0,3,0],[0,3,3.5],[2,3,6.5]]);
  r.widths=[7.4,5,5];
  const g=riverGeometry(r), {position,uv,run}=g.attributes;
  const angle=Math.atan2(2,3), side=2.5*Math.tan(angle/2);
  // The shorter bank used to stop 31 cm behind the wider one. Both
  // inside corners and both edges of the outer fan must agree in XYZ/UV.
  for(const [x,z] of [[-2.5,3.5],[2.5,3.5-side],[-2.5*Math.cos(angle),3.5+2.5*Math.sin(angle)]]) {
    const samples=[];
    for(let i=0;i<position.count;i++) if(Math.hypot(position.getX(i)-x,position.getZ(i)-z)<1e-5)
      samples.push([uv.getX(i),run.getX(i)]);
    expect(samples.length).toBeGreaterThanOrEqual(2);
    for(const sample of samples) expect(sample).toEqual(samples[0]);
  }
  g.dispose();
});

it('removes a doubled surface without losing either side of a split pool',()=>{
  const terrain=new Heightfield(terrainFromFn(-30,-30,2,31,31,()=>2));
  const arm=course([[-15,3,0],[15,3,0]],0), river=course([[0,3,-15],[0,3,0],[0,3,15]]);
  const ink=new T.Texture(), pond=new Pond(arm,ink,[arm,river],terrain);
  const [stream]=riverMeshes(river,ink,makeTestLevel().backdrop,[],[],undefined,pond.mouth);
  expect(pond.mesh.receiveShadow && pond.mesh.material.lights).toBe(true);
  expect(stream.material.polygonOffset).toBe(false);
  const g=pond.mesh.geometry, before=g.index!.count;
  cutPool(g,[stream.geometry]);
  expect(g.index!.count).toBeLessThanOrEqual(before);
  const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0));
  for(const z of [-4.9,.23,4.9]) for(const x of [-14,-5.001,-4.999,1,4.999,5.001,14]) {
    ray.ray.origin.set(x,6,z);
    const hits=ray.intersectObjects([pond.mesh,stream]);
    expect(hits).toHaveLength(1);
    expect(hits[0].object===stream).toBe(Math.abs(x)<5);
    expect(hits[0].point.y).toBeCloseTo(3,5);
  }
  for(const m of [pond.mesh,stream]) {m.geometry.dispose();m.material.dispose();}
  pond.mouth!.uniforms.wetMap.value.dispose();pond.dispose();ink.dispose();
});

it('shares both pond masks with one stream, in either pond order',()=>{
  const river=course([[0,3,0],[0,3,25],[0,3,50]]), field=new T.Texture();
  const terrain=new Heightfield(terrainFromFn(-20,-20,2,21,46,()=>2));
  const ponds=[0,50].map(z=>({mouth:confluence(course([[-10,3,z],[0,3,z]],0),[river],terrain)!}));
  for(const order of [ponds,[...ponds].reverse()]) {
    const mouths=riverMouths(river,order);
    const [m]=riverMeshes(river,field,makeTestLevel().backdrop,[],[],undefined,mouths);
    const {wetMap,wetUV}=m.material.uniforms;
    expect(wetMap.value).toHaveLength(2);
    ponds.forEach(({mouth},i)=>{
      expect(wetMap.value[i]).toBe(mouth.uniforms.wetMap.value);
      expect(wetUV.value[i]).toBe(mouth.uniforms.wetUV.value);
    });
    m.geometry.dispose();m.material.dispose();
  }
  for(const p of ponds) p.mouth.uniforms.wetMap.value.dispose();
  field.dispose();
});

it('shares one wash at the pond mouth and lands every ascent ribbon inside both wet reaches',()=>{
  const level=buildAscent(1), {rivers,falls,backdrop}=level, ink=new T.Texture();
  const field=new Heightfield(level.terrain),paths=new WalkingPaths(level.paths);
  const ponds=rivers.filter(stillWater).map(r=>new Pond(r,ink,rivers,field,falls));
  const mouth=ponds.find(p=>p.mouth)?.mouth!;
  expect(mouth).toBeDefined();
  // Only the outlet's terrain may lose pressure, not the whole ascent or
  // the separate opaque material used for structures and characters' props.
  const spill=mouth.spill!;
  expect(falls).toContain(spill);
  const gorge=washMaterial(ink,backdrop,true,spill);
  const plain=washMaterial(ink,backdrop,true),prop=washMaterial(ink,backdrop,false,spill);
  expect(gorge.uniforms.gorge.value.toArray()).toEqual([spill.foot.x,spill.foot.z,spill.halfWidth+6]);
  expect(gorge.uniforms.inkPass.value).toBe(false);
  expect(plain.defines.GORGE).toBeUndefined();
  expect(prop.defines.GORGE).toBeUndefined();
  for(const m of [gorge,plain,prop]) m.dispose();
  const beds=reedBeds(mouth,field,paths);
  expect(beds.length).toBeGreaterThan(0);
  for(const bed of beds) {
    expect(Math.abs(field.height(bed.x,bed.z)-bed.y)).toBeLessThan(.3);
    expect(paths.overlaps(bed.x,bed.z,1.5)).toBe(false);
    bed.blades.dispose();
  }
  for(const r of mouth.streams) {
    const [m]=riverMeshes(r,ink,backdrop,falls,[],undefined,mouth);
    expect(m.material.uniforms.wetMap.value).toBe(ponds.find(p=>p.mouth)!.mesh.material.uniforms.wetMap.value);
    m.geometry.dispose();m.material.dispose();
  }
  const {outlet:{value:lip},roll:{value:extent}}=mouth.uniforms;
  expect(extent.x).toBeGreaterThan(0);
  expect(falls?.length).toBeGreaterThan(0);
  for(const f of falls!) {
    const [head]=riverMeshes(rivers.find(r=>feeds(r,f))!,ink,backdrop,falls);
    const [pool]=riverMeshes(rivers.find(r=>receives(r,f))!,ink,backdrop,falls);
    const [sheet,mist]=waterfall(f,ink,rivers,field);
    wet(sheet,head,pool);
    // The receiver's mask must follow the actual, often off-axis foot.
    const {pool:{value:center},contact:{value:arc}}=pool.material.uniforms;
    const row=sheet.geometry.attributes.position,stride=row.count/45;
    for(let k=stride-1;k<row.count;k+=stride) {
      const x=row.getX(k)-center.x,z=row.getZ(k)-center.y;
      const u=(z*arc.x-x*arc.y)/arc.z;
      const sag=arc.w*(1-Math.sqrt(Math.max(0,1-u*u)));
      if(shelf(f)) {
        const i=k-stride+1;
        expect(row.getY(i)).toBeCloseTo(f.lip.y,4);
        expect((row.getX(i)-f.lip.x)*f.dir.x+(row.getZ(i)-f.lip.z)*f.dir.z).toBeCloseTo(0,4);
        expect(row.getY(k)).toBeLessThan(sheet.material.uniforms.poolY.value);
        expect(Math.abs(x*arc.x+z*arc.y)).toBeLessThan(1);
      } else {
        expect(Math.abs(x*arc.x+z*arc.y+sag)).toBeLessThan(.01);
        expect(row.getY(k)+.34).toBeCloseTo(sheet.material.uniforms.poolY.value,4);
      }
    }
    if(f.lip.x===lip.x && f.lip.z===lip.y) {
      // Both rows at the crest, including the upstream ends,
      // must be in the full-strength region of the common wash.
      const p=sheet.geometry.attributes.position;
      for(let i=0;i<p.count;i+=p.count/45) for(const j of [i,i+1]) {
        const x=p.getX(j)-lip.x, z=p.getZ(j)-lip.y;
        expect(x*lip.z+z*lip.w).toBeGreaterThan(-extent.x);
        expect(Math.abs(z*lip.z-x*lip.w)).toBeLessThan(extent.y);
      }
      expect(p.getY(1)-p.getY(0)).toBeLessThan(.003);
    }
    for(const m of [head,pool,sheet,mist]) {m.geometry.dispose();m.material.dispose();}
  }
  for(const pond of ponds) {pond.mesh.geometry.dispose();pond.mesh.material.dispose();pond.dispose();}
  mouth.uniforms.wetMap.value.dispose();ink.dispose();
},120_000);

it('keeps the uninked water opaque and spray from refilling the ink mask',()=>{
  const field=new T.Texture(),target=new T.WebGLRenderTarget(),scene=new T.Scene(),eye=new T.Camera();
  const lower=course([[-11.4,8,-57.4],[-11.4,8,-68]]);
  const [pool]=riverMeshes(lower,field,makeTestLevel().backdrop,[fall]);
  const [sheet,spray]=waterfall(fall,field,[lower]);
  const pond=new Pond(course([[0,8,0],[0,8,10]],0),field);
  nibTargets.add(target);
  for(const t of [null,target,null]) {
    const renderer={getRenderTarget:()=>t} as T.WebGLRenderer;
    for(const m of [sheet,pool,pond.mesh]) {
      m.material.onBeforeRender(renderer,scene,eye,m.geometry,m,null!);
      expect(m.material.uniforms.inkPass.value).toBe(t===target);
    }
    spray.onBeforeRender(renderer,scene,eye,spray.geometry,spray.material,null!);
    expect(spray.material.blending).toBe(t?T.CustomBlending:T.NormalBlending);
    expect(spray.material.blendSrcAlpha).toBe(T.ZeroFactor);
    expect(spray.material.blendDstAlpha).toBe(T.OneFactor);
    spray.onAfterRender(renderer,scene,eye,spray.geometry,spray.material,null!);
    expect(spray.material.blending).toBe(T.NormalBlending);
  }
  for(const m of [pool,sheet,spray,pond.mesh]) {m.geometry.dispose();m.material.dispose();}
  pond.dispose();field.dispose();target.dispose();
});

it('draws only explicit curtains, plumb below the lip, with spray at the authored foot',()=>{
  const field=new T.Texture();
  const [sheet,spray]=waterfall(fall,field);
  expect(sheet.name).toBe('waterfall-ribbon'); expect(spray.name).toBe('waterfall-spray');
  const p=sheet.geometry.attributes.position;
  for(let i=2;i<p.count;i+=4) {
    expect(p.getX(i)).toBe(p.getX(i+1));expect(p.getZ(i)).toBe(p.getZ(i+1));
    expect(p.getY(i)).toBeGreaterThan(19);expect(p.getY(i+1)).toBeLessThan(8);
  }
  expect(spray.geometry.boundingSphere!.center.y).toBe(8);
  expect(waterfall({...fall,foot:{x:14,y:8,z:-57.4}},field)).toHaveLength(0);
  for(const m of [sheet,spray]) {m.geometry.dispose();m.material.dispose();} field.dispose();
});
