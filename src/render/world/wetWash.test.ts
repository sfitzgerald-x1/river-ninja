import * as T from 'three';
import { expect, it, vi } from 'vitest';
import { InkPost } from '../ink/post';
import { Sight } from '../ink/sight';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { clearElevation, wetWash } from './wetWash';

vi.mock('../ink/brush', () => ({ paperGrain: () => ({ width: 1, height: 1 }) }));

it('keeps distant heads and weapons below the first ink, without a jump at the near fade', () => {
  const eye={x:-16,y:11,z:240};
  const guard=(r:number)=>clearElevation(eye,[{pos:{x:eye.x,y:eye.y+18,z:eye.z+r}}]);
  expect(clearElevation(eye)).toBe(.035);
  expect(guard(3)).toBe(clearElevation(eye));
  for(let r=98;r<=460;r++) {
    expect(guard(r)).toBeGreaterThan(23/Math.hypot(r-5,23));
    expect(Math.abs(guard(r)-guard(r-1))).toBeLessThan(.004);
  }
});

it('uses one depth-tested pass with a continuous chain of low banks on both sides of a rising valley', () => {
  const terrain=new Heightfield(terrainFromFn(-150,-460,2,151,676,(_,z)=>.05*(z+460)));
  const field=new T.Texture();
  const mesh=wetWash(terrain,{paper:'',ink:'',wash:'',accent:'',fog:.01,sunDir:{x:0,y:1,z:0},seed:1},field);
  expect(mesh.material).toMatchObject({depthTest:true,depthWrite:false,transparent:true,side:T.FrontSide});
  expect(mesh.renderOrder).toBeLessThan(0);
  expect(mesh.geometry.groups).toHaveLength(0);
  const {position:p,bank}=mesh.geometry.attributes;
  for(let z=-460;z<=890;z+=10) for(const sign of [-1,1]) {
    let count=0;
    for(let i=0;i<p.count;i++) if(bank.getX(i)>0 && sign*p.getX(i)>0) {
      const r=Math.hypot(p.getX(i),p.getZ(i)-z);
      if(r>120 && r<305 && p.getY(i)>terrain.height(0,z)+15) count++;
    }
    expect(count).toBeGreaterThan(0);
  }
  mesh.material.uniforms.pools.value.dispose(); mesh.material.dispose(); mesh.geometry.dispose(); field.dispose();
});

it('faces the overhead strokes down and carries one unbroken UV patch across the zenith',()=>{
  const terrain=new Heightfield(terrainFromFn(-150,-460,2,151,676,()=>0)), field=new T.Texture();
  const mesh=wetWash(terrain,{paper:'',ink:'',wash:'',accent:'',fog:.01,sunDir:{x:0,y:1,z:0},seed:1},field);
  const {position,bank,uv}=mesh.geometry.attributes, index=mesh.geometry.getIndex()!;
  let triangles=0;
  for(let i=0;i<index.count;i+=3) {
    const ids=[index.getX(i),index.getX(i+1),index.getX(i+2)];
    if(bank.getX(ids[0])!==0) continue;
    const [a,b,c]=ids.map(j=>new T.Vector3().fromBufferAttribute(position,j));
    expect(new T.Triangle(a,b,c).getNormal(new T.Vector3()).y).toBeCloseTo(-1);
    const [s,t,u]=ids.map(j=>new T.Vector2(uv.getX(j),uv.getY(j)));
    expect(t.sub(s).cross(u.sub(s))).toBeGreaterThan(0);
    triangles++;
  }
  expect(triangles).toBeGreaterThan(2);
  // The older sheets store collapsed centres. Only the flat cards can
  // intersect a CPU ray. Sweep both extremes of their shader translation.
  for(const drift of [-1,0,1]) {
    const origin=new T.Vector3(-54*drift,0,-17*drift);
    const hits=new T.Raycaster(origin,new T.Vector3(0,1,0),0,4000).intersectObject(mesh);
    expect(hits).toHaveLength(1);
    expect(hits[0].distance).toBeCloseTo(760);
    expect(hits[0].uv!.length()).toBeLessThan(.3);
  }
  mesh.material.uniforms.pools.value.dispose(); mesh.material.dispose(); mesh.geometry.dispose(); field.dispose();
});

it('draws the sky wash once even when a fading occluder replays foreground spray',()=>{
  const terrain=new Heightfield(terrainFromFn(-150,-460,2,151,676,()=>0)), field=new T.Texture();
  const wash=wetWash(terrain,{paper:'',ink:'',wash:'',accent:'',fog:.01,sunDir:{x:0,y:1,z:0},seed:1},field);
  const spray=new T.Mesh(new T.PlaneGeometry(),new T.MeshBasicMaterial({transparent:true,depthWrite:false}));
  const post=new InkPost(), scene=new T.Scene(), camera=new T.PerspectiveCamera(), sight=new Sight();
  sight.active=1; sight.attach(scene);
  let skies=0, sprays=0;
  const transparent=[wash,spray].map(object=>({object,material:object.material}));
  const renderer={
    shadowMap:{autoUpdate:true},autoClear:true,
    renderLists:{get:()=>({transparent})},getRenderTarget:()=>null,setRenderTarget:()=>{},
    render:(target:T.Scene)=>{
      if(target!==scene) return;
      if(wash.layers.test(camera.layers)) skies++;
      if(spray.layers.test(camera.layers)) sprays++;
    },
  };
  post.render(renderer as unknown as T.WebGLRenderer,scene,camera,0);
  expect(sprays).toBe(2);
  expect(skies).toBe(1);
  post.dispose(); spray.geometry.dispose(); spray.material.dispose();
  wash.material.uniforms.pools.value.dispose(); wash.material.dispose(); wash.geometry.dispose(); field.dispose();
});
