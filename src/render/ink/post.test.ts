import * as T from 'three';
import { describe, expect, it, vi } from 'vitest';
import { InkPost } from './post';

vi.mock('./brush', () => ({ paperGrain: () => ({ width: 1, height: 1 }) }));

describe('InkPost targets', () => {
  it('restores the caller after failures and only upscales the final image at high DPR', () => {
    const post = new InkPost(), scene = new T.Scene(), camera = new T.PerspectiveCamera();
    const previous = new T.WebGLRenderTarget(3840, 2160);
    let current = previous;
    const render = vi.fn(() => current.width);
    const renderer = {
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
    post.dispose(); previous.dispose();
  });
});
