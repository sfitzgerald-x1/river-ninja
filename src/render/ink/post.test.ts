import * as T from 'three';
import { describe, expect, it, vi } from 'vitest';
import { InkPost } from './post';
import { withNib } from './nib';
import { Sight } from './sight';

vi.mock('./brush', () => ({ paperGrain: () => ({ width: 1, height: 1 }) }));

describe('InkPost targets', () => {
  it('only encodes outline pressure while drawing into the pigment target',()=>{
    const post=new InkPost(), scene=new T.Scene(), camera=new T.PerspectiveCamera();
    const material=withNib(new T.ShaderMaterial()), mesh=new T.Mesh(new T.PlaneGeometry(),material);
    const other=new T.WebGLRenderTarget(8,8);
    let target:T.WebGLRenderTarget|null=null;
    const renderer={getRenderTarget:()=>target} as T.WebGLRenderer;
    for(const t of [null,post['target'],null,post['target'],other,post['ghost'],post['foreground']]) {
      target=t;
      material.onBeforeRender(renderer,scene,camera,mesh.geometry,mesh,null!);
      expect(material.uniforms.inkPass.value).toBe(t===post['target']);
    }
    mesh.geometry.dispose();material.dispose();other.dispose();post.dispose();
  });

  it('restores the caller after failures and only upscales the final image at high DPR', () => {
    const post = new InkPost(), scene = new T.Scene(), camera = new T.PerspectiveCamera();
    const previous = new T.WebGLRenderTarget(3840, 2160);
    let current = previous;
    const render = vi.fn(() => current.width);
    const transparent:T.Mesh[]=[];
    const renderer = {
      shadowMap:{autoUpdate:true},autoClear:true,
      renderLists:{get:()=>({transparent:transparent.map(object=>({object,material:object.material}))})},
      getRenderTarget: () => current,
      setRenderTarget: (next: T.WebGLRenderTarget) => { current = next; }, render,
    } as unknown as T.WebGLRenderer;
    post.setSize(1920, 1080, 2);
    render.mockImplementationOnce(() => { throw new Error('scene failed'); });
    const frame = () => post.render(renderer, scene, camera, 0);
    expect(frame).toThrow('scene failed');
    expect(current).toBe(previous);
    render.mockClear(); frame();
    expect(render.mock.results.map(r => r.value)).toEqual([1920, 1920, 3840]);
    post.setSize(1280, 720, 1);
    render.mockClear(); frame();
    expect(render.mock.results.map(r => r.value)).toEqual([1280, 3840]);
    const sight=new Sight(),pass=sight.pass;
    sight.active=1;sight.attach(scene);
    render.mockImplementationOnce(()=>current.width).mockImplementationOnce(()=>{
      expect(pass.value).toBe(2);expect(renderer.shadowMap.autoUpdate).toBe(false);
      throw new Error('ghost failed');
    });
    expect(frame).toThrow('ghost failed');
    expect(renderer.shadowMap.autoUpdate).toBe(true);
    expect(camera.layers.mask).toBe(1);expect(current).toBe(previous);expect(pass.value).toBe(0);
    const spray=new T.Mesh(undefined,new T.MeshBasicMaterial({transparent:true,depthWrite:false}));
    const solid=new T.Mesh(undefined,new T.MeshBasicMaterial({transparent:true,depthWrite:true}));
    transparent.push(spray,solid);
    const sky=scene.background=new T.Color(0xeeeeee);
    render.mockImplementationOnce(()=>0).mockImplementationOnce(()=>0).mockImplementationOnce(()=>0)
      .mockImplementationOnce(()=>{
        expect(spray.layers.test(camera.layers)).toBe(true);
        expect(solid.layers.test(camera.layers)).toBe(false);
        expect(renderer.autoClear).toBe(false);expect(scene.background).toBeNull();
        throw new Error('spray failed');
      });
    expect(frame).toThrow('spray failed');
    expect(renderer.autoClear).toBe(true);expect(scene.background).toBe(sky);
    expect(camera.layers.mask).toBe(1);expect(spray.layers.mask).toBe(1);
    expect(post['frontObjects']).toEqual([null]);
    expect(current).toBe(previous);expect(pass.value).toBe(0);
    post.dispose(); previous.dispose();
  });

  it('replays only single-material normal alpha and keeps empty slots at the high-water mark',()=>{
    const post=new InkPost(),scene=new T.Scene(),camera=new T.PerspectiveCamera(),sight=new Sight();
    sight.active=1;sight.attach(scene);
    const alpha=new T.MeshBasicMaterial({transparent:true,depthWrite:false});
    const additive=alpha.clone(),overlay=alpha.clone(),opaque=alpha.clone();
    additive.blending=T.AdditiveBlending;overlay.depthTest=false;opaque.transparent=false;
    const plane=new T.PlaneGeometry();plane.addGroup(0,3,0);plane.addGroup(3,3,1);
    const mixed=new T.Mesh(plane,[alpha,opaque]);
    const spray=new T.Mesh(plane,alpha),mist=new T.Mesh(plane,alpha);
    const excluded=[new T.Mesh(plane,additive),new T.Mesh(plane,overlay),new T.Mesh(plane,opaque),mixed];
    const items=[{object:excluded[0],material:additive},{object:excluded[1],material:overlay},
      {object:excluded[2],material:opaque},{object:mixed,material:alpha}];
    const slots=post['frontObjects'];
    const extras=post.warmExtras();
    expect(extras).toHaveLength(1);
    const [mask]=extras;
    let target:T.WebGLRenderTarget|null=null;
    let passes=0,maskDraws=0;
    const renderer={
      shadowMap:{autoUpdate:true},autoClear:true,
      renderLists:{get:()=>({transparent:items})},getRenderTarget:()=>target,
      setRenderTarget:(next:T.WebGLRenderTarget|null)=>{target=next;},
      render:(object:T.Object3D)=>{
        if(object===mask.scene) {
          expect(target).toBe(mask.target);
          maskDraws++;
        }
        if(object!==scene || renderer.autoClear) return;
        passes++;
        expect(excluded.some(o=>o.layers.test(camera.layers))).toBe(false);
        expect(spray.layers.test(camera.layers)).toBe(true);
        expect(mist.layers.test(camera.layers)).toBe(passes===1);
      },
    };
    const frame=()=>post.render(renderer as unknown as T.WebGLRenderer,scene,camera,0);
    items.push({object:spray,material:alpha},{object:spray,material:alpha},{object:mist,material:alpha});
    frame();
    expect(slots).toEqual([null,null]);
    items.pop();frame();
    items.splice(4);frame();
    expect(passes).toBe(2);
    expect(maskDraws).toBe(passes);
    expect(post['frontObjects']).toBe(slots);
    expect(slots).toEqual([null,null]);
    expect([spray,mist,...excluded].every(o=>o.layers.mask===1)).toBe(true);
    post.dispose();plane.dispose();
    for(const material of [alpha,additive,overlay,opaque]) material.dispose();
  });
});
