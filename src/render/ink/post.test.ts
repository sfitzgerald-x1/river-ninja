import * as T from 'three';
import { describe, expect, it, vi } from 'vitest';
import { InkPost } from './post';
import { Sight } from './sight';

vi.mock('./brush', () => ({ paperGrain: () => ({ width: 1, height: 1 }) }));

describe('InkPost targets', () => {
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
    expect(current).toBe(previous);expect(pass.value).toBe(0);
    post.dispose(); previous.dispose();
  });
});
