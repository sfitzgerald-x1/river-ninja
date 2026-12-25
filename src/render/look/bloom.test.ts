import * as T from 'three';
import {it,expect,vi,afterEach} from 'vitest';
import {look,prepareLook,settings} from './state';
import {InkPost} from '../ink/post';
import {Emitters} from './bloom';

vi.mock('../ink/brush',()=>({paperGrain:()=>({width:1,height:1})}));
afterEach(()=>{look?.dispose();vi.unstubAllGlobals();});
it('limits bloom to high and leaves today and individual effects alone',()=>{
  const active=(q:string)=>settings(new URLSearchParams(q)).bloom;
  expect(active('fx=bloom')).toBe(true);
  for(const q of ['fx=taa','tier=medium','tier=low&fx=bloom','look=today&fx=bloom']) expect(active(q)).toBe(false);
});
it('clears every transient source when the shot or charge ends',()=>{
  const e=new Emitters(),lamp=new T.PointLight(0xffffff,1,5),pos=new T.Vector3(1,2,3);
  e.sync(lamp,[{kind:'player',anim:'chargeWindup',pos,charge:1}] as never,
    [{kind:'arrow',pos},{kind:'fireBolt',pos,stuck:true},{kind:'fireBolt',pos}] as never);
  expect(e.count.value).toBe(1);expect(e.fire.w).toBeGreaterThan(0);expect(e.steel.w).toBeGreaterThan(0);
  e.sync();expect(e.count.value+e.fire.w+e.steel.w).toBe(0);
});
it('uses the posed crook during charge only and bounds the combined list',()=>{
  const e=new Emitters(),pos=new T.Vector3(3,2,1),tips=new Map([[7,pos]]);
  const caster={id:7,ninjaClass:'sorcerer',hp:1,castPhase:'charge',castT:.5};
  e.sync(undefined,[caster] as never,undefined,tips);
  expect(e.count.value).toBe(1);expect(e.bolts[0].toArray()).toEqual([3,2,1,.75]);
  e.sync(undefined,[caster] as never,Array(10).fill({kind:'fireBolt',pos}),tips);
  expect(e.count.value).toBe(6);
  for(const change of [{id:6},{hidden:true},{hp:0},{castPhase:'release'},{ninjaClass:'blade'}]){
    e.sync(undefined,[{...caster,...change}] as never,undefined,tips);
    expect(e.count.value).toBe(0);
  }
});
it('warms both small masks, reads current pigment and skips both draws in Today',async()=>{
  vi.stubGlobal('location',{search:'?fx=bloom'});vi.stubGlobal('matchMedia',()=>({matches:false}));
  vi.stubGlobal('navigator',{userAgent:'desktop'});
  const r={shadowMap:{autoUpdate:true},autoClear:true,getRenderTarget:()=>null,setRenderTarget:vi.fn(),render:vi.fn()} as unknown as T.WebGLRenderer;
  await prepareLook(r,{backdrop:{sunDir:new T.Vector3(0,1,0)},forts:[]} as never);
  const post=new InkPost(),camera=new T.PerspectiveCamera(),scene=new T.Scene();
  post.setSize(1280,720,1);
  const extra=post.warmExtras()[1],m=(extra.scene as T.Mesh<T.PlaneGeometry,T.ShaderMaterial>).material;
  expect(extra.target!.width).toBe(214);expect(extra.target!.height).toBe(120);
  expect(m.uniforms.pigment).toBe(post['quad'].material.uniforms.pigment);
  expect(post['quad'].material.fragmentShader).toContain('!keepRed && !keepPaper');
  const wide=post.warmExtras()[2];
  expect(wide.target!.width).toBe(107);expect(wide.target!.height).toBe(60);
  expect(post['quad'].material.uniforms.halo.value).toBe(wide.target!.texture);
  expect(post['quad'].material.uniforms.haloGain.value).toBe(1.48);
  expect(post['quad'].material.fragmentShader).toContain('code==255. && !hasGhost');
  expect(m.fragmentShader).toContain('distance(eye[3].xyz+ray*z,steel.xyz)<steel.w');
  expect(m.fragmentShader).toContain('peak<f.b+.036');
  const composite=post['quad'].material.fragmentShader;
  expect(composite).toContain('flake=stormWeight*max(fall.x');
  expect(composite).toContain('1.-smoothstep(0.,.25,flake)');
  post.render(r,scene,camera,0);expect(r.render).toHaveBeenCalledTimes(4);
  look!.enabled.value=false;vi.mocked(r.render).mockClear();post.render(r,scene,camera,.016);expect(r.render).toHaveBeenCalledTimes(2);
  const dispose=vi.spyOn(extra.target!,'dispose'),release=vi.spyOn(wide.target!,'dispose');
  post.dispose();expect(dispose).toHaveBeenCalledOnce();expect(release).toHaveBeenCalledOnce();
});
