import * as T from 'three';
import {it,expect,vi,afterEach} from 'vitest';
import {look,prepareLook,settings} from './state';
import {InkPost} from '../ink/post';
import {nibTargets} from '../ink/nib';

vi.mock('../ink/brush',()=>({paperGrain:()=>({width:1,height:1})}));
afterEach(()=>{look?.dispose();vi.unstubAllGlobals();});
it('opts in only on high and honours the effect list',()=>{
  const active=(s:string)=>settings(new URLSearchParams(s)).taa;
  expect(active('fx=taa')).toBe(true);
  for(const q of ['tier=medium','tier=low&fx=taa','look=today&fx=taa','fx=none','fx=ssr']) expect(active(q)).toBe(false);
});
it('uses a warmed pigment pair and forgets previous ink across discontinuities',async()=>{
  vi.stubGlobal('location',{search:'?fx=taa'});vi.stubGlobal('matchMedia',()=>({matches:false}));
  vi.stubGlobal('navigator',{userAgent:'desktop'});
  const r={shadowMap:{autoUpdate:true},autoClear:true,getRenderTarget:()=>null,setRenderTarget:vi.fn(),render:vi.fn()} as unknown as T.WebGLRenderer;
  await prepareLook(r,{backdrop:{sunDir:new T.Vector3(0,1,0)},forts:[]} as never);
  const post=new InkPost(),camera=new T.PerspectiveCamera(),scene=new T.Scene();
  post.setSize(1280,720,1);const extras=post.warmExtras(),second=extras.at(-1)!.target!,u=post['quad'].material.uniforms;
  expect(nibTargets.has(second)).toBe(true);expect(second.width).toBe(1280);
  const projection=camera.projectionMatrix.clone();
  const frame=(t:number,step=.12)=>{
    camera.position.z+=step;camera.updateMatrixWorld();vi.mocked(r.render).mockClear();post.render(r,scene,camera,t);
    expect(r.render).toHaveBeenCalledTimes(2);expect(camera.projectionMatrix.equals(projection)).toBe(true);
    expect(u.pigment.value).not.toBe(u.ghost.value);expect(u.depthMap.value).not.toBe(u.ghostDepth.value);
    return u.reuseInk.value;
  };
  expect(frame(0)).toBe(false);expect(u.ghost.value).toBe(second.texture);
  expect(frame(.016)).toBe(true);expect(u.pigment.value).toBe(second.texture);
  expect(frame(.032,0)).toBe(false);expect(frame(.032)).toBe(false);
  expect(frame(.048,25)).toBe(false);expect(frame(.064)).toBe(true);
  look!.enabled.value=false;expect(frame(.08)).toBe(false);
  look!.enabled.value=true;expect(frame(.096)).toBe(false);expect(frame(.112)).toBe(true);
  look!.epoch++;expect(frame(.128)).toBe(false);
  post.setSize(800,450,1);expect(second.width).toBe(800);expect(frame(.144)).toBe(false);
  expect(frame(.5)).toBe(false);expect(frame(.516)).toBe(true);
  // A Sight frame overwrites both bindings, including depth. The first
  // normal frame rebinds the pair but cannot reuse the ghost's picture.
  const temporal=post['temporal']!, ghost=post['ghost'], primary=post['target'];
  const draw=(t:number,active:boolean)=>{
    u.hasGhost.value=active;
    const target=temporal.begin(primary,ghost);
    const pair=active?ghost:target===primary?second:primary;
    expect(u.ghost.value).toBe(pair.texture);
    expect(u.ghostDepth.value).toBe(pair.depthTexture);
    camera.position.z+=.12;camera.updateMatrixWorld();temporal.capture(camera,t,active);
    return u.reuseInk.value;
  };
  expect(draw(.532,true)).toBe(false);expect(draw(.548,true)).toBe(false);
  expect(draw(.564,false)).toBe(false);expect(draw(.580,false)).toBe(true);
  const dispose=vi.spyOn(second,'dispose');post.dispose();expect(dispose).toHaveBeenCalledOnce();expect(nibTargets.has(second)).toBe(false);
});
