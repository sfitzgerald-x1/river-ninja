import * as T from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mayReload } from './lostPicture';
import { lateRead, oneCopy, oneCopyOn, sendPictureOnce, stillRead } from './oneCopy';
import { fakeChip, isGone } from './oneCopy.testkit';

const shape = (points = 2000) => {
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(new Float32Array(3 * points).map((_, i) => i % 7), 3));
  g.setAttribute('normal', new T.InterleavedBufferAttribute(new T.InterleavedBuffer(new Int16Array(4 * points).fill(5), 4), 3, 0, true));
  g.setIndex(new T.BufferAttribute(new Uint32Array(3 * points).fill(9), 1));
  return g;
};
const all = (g: T.BufferGeometry) => [g.index!, g.attributes.position as T.BufferAttribute, (g.attributes.normal as T.InterleavedBufferAttribute).data];
const told = lateRead.told;
afterEach(() => { lateRead.told = told; vi.unstubAllGlobals(); });

describe('one copy of the scenery on a phone', () => {
  it('lets go of a shape only once it is sent', () => {
    const { renderer, sendAll } = fakeChip(), root = new T.Group(), g = shape(), mesh = new T.Mesh(g);
    root.add(mesh);
    const casters = mesh.userData.casters = new T.BufferAttribute(new Uint32Array(3000), 1);
    oneCopy(root, renderer, true);
    expect([...all(g), casters].some(isGone)).toBe(false);
    expect(g.boundingSphere!.radius).toBeGreaterThan(0);
    sendAll(root);
    expect([...all(g), casters].every(isGone)).toBe(true);
    expect(all(g).map((a) => a.count)).toEqual([6000, 2000, 2000]);
  });

  it('gives whoever reads a shape again its numbers back, for good, and tells of it', () => {
    const { renderer, sendAll } = fakeChip(), root = new T.Group(), g = shape();
    root.add(new T.Mesh(g));
    oneCopy(root, renderer, true); sendAll(root);
    const heard: number[] = [];
    lateRead.told = (bytes) => heard.push(bytes);
    const p = g.attributes.position;
    expect([p.getX(3), p.getY(3), p.getZ(3)]).toEqual([2, 3, 4]);
    expect(isGone(p as T.BufferAttribute)).toBe(false);
    p.setX(3, 40);
    expect(p.getX(3)).toBe(40);
    expect(g.attributes.normal.array.slice(0, 2)).toEqual(new Int16Array([5, 5]));
    expect(g.index!.array).toBeInstanceOf(Uint32Array);
    expect(heard).toEqual([24000, 16000, 24000]);
  });

  it('keeps what is rewritten or read in play: moving shapes, instances, figures, and what a builder names', () => {
    const { renderer, sendAll } = fakeChip(), root = new T.Group(), moving = shape(), many = shape(), body = shape(), named = shape();
    (moving.attributes.position as T.BufferAttribute).setUsage(T.DynamicDrawUsage);
    many.setAttribute('root', new T.InstancedBufferAttribute(new Float32Array(8000), 4));
    stillRead(named.attributes.position, named.attributes.normal);
    const herd = new T.InstancedMesh(many, new T.MeshBasicMaterial(), 500);
    root.add(new T.Mesh(moving), herd, new T.SkinnedMesh(body), new T.Mesh(named));
    oneCopy(root, renderer, true); sendAll(root);
    const kept = [moving.attributes.position, many.attributes.root, herd.instanceMatrix, ...all(body), ...all(named).slice(1)] as T.BufferAttribute[];
    expect(kept.some(isGone)).toBe(false);
  });

  it('is for touch-first devices, and the address has the last word', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    expect([oneCopyOn(''), oneCopyOn('?onecopy=0'), oneCopyOn('?onecopy=1')]).toEqual([true, false, true]);
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    expect([oneCopyOn(''), oneCopyOn('?onecopy=0'), oneCopyOn('?onecopy=1')]).toEqual([false, false, true]);
    const { renderer, sendAll } = fakeChip(), root = new T.Group(), g = shape();
    root.add(new T.Mesh(g));
    oneCopy(root, renderer); sendAll(root);
    expect(all(g).some(isGone)).toBe(false);
    expect(sendPictureOnce(new T.DataTexture(new Uint8Array(16), 2, 2)).onUpdate).toBeNull();
  });

  it('lets go of a picture once it is sent, and empties the canvas it was painted on', () => {
    const map = sendPictureOnce(new T.DataTexture(new Uint8Array(16), 2, 2), true);
    map.needsUpdate = true;
    const { version } = map;
    map.onUpdate!(map);
    expect(map.image).toEqual({ data: null, width: 2, height: 2 });
    expect([map.version, map.onUpdate]).toEqual([version, null]);
    const paper = { width: 2048, height: 1024, getContext() {} }, drawn = sendPictureOnce(new T.CanvasTexture(paper as unknown as HTMLCanvasElement), true);
    drawn.onUpdate!(drawn);
    expect(drawn.image).toEqual({ width: 2048, height: 1024 });
    expect([paper.width, paper.height]).toEqual([0, 0]);
  });
});

describe('when the browser takes the graphics chip away', () => {
  const memory = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  };

  it('loads the page anew by itself at most once a minute, and never without a memory of the last time', () => {
    const store = memory(), at = (s: number) => mayReload(1e12 + 1000 * s, () => store);
    expect([at(0), at(1), at(59), at(61), at(62), at(130)]).toEqual([true, false, false, true, false, true]);
    expect(mayReload(0, () => { throw Error('denied'); })).toBe(false);
    expect(mayReload(0, () => ({ getItem: () => null, setItem: () => {} }))).toBe(false);
  });

  it('asks him instead: when it is lost again within the minute, and when it does not come back', async () => {
    vi.useFakeTimers();
    const heard: Record<string, (e: unknown) => void> = {}, reload = vi.fn(), pages: { textContent: string; click?: () => void }[] = [];
    vi.stubGlobal('window', { addEventListener: (k: string, f: (e: unknown) => void) => { heard[k] = f; } });
    vi.stubGlobal('location', { reload });
    vi.stubGlobal('sessionStorage', memory());
    vi.stubGlobal('document', {
      getElementById: () => pages[0] ?? null, body: { append: (p: (typeof pages)[number]) => pages.push(p) },
      createElement: () => ({ style: {}, focus() {}, addEventListener(this: (typeof pages)[number], _: string, f: () => void) { this.click = f; } }),
    });
    vi.resetModules();
    (await import('./lostPicture')).watchPicture();
    const main = { target: { isConnected: true } }, card = { target: { isConnected: false } };
    heard.webglcontextlost(card); heard.webglcontextrestored(card); vi.advanceTimersByTime(10_000);
    expect([reload.mock.calls.length, pages.length]).toEqual([0, 0]);
    // back after a second: the page loads itself anew
    heard.webglcontextlost(main); vi.advanceTimersByTime(1000); heard.webglcontextrestored(main); vi.advanceTimersByTime(10_000);
    expect([reload.mock.calls.length, pages.length]).toEqual([1, 0]);
    // again, too soon
    heard.webglcontextlost(main); heard.webglcontextrestored(main);
    expect([reload.mock.calls.length, pages.length]).toEqual([1, 1]);
    pages[0].click!();
    expect(reload).toHaveBeenCalledTimes(2);
    // never given back
    pages.length = 0;
    heard.webglcontextlost(main); vi.advanceTimersByTime(3100);
    expect([reload.mock.calls.length, pages.length]).toEqual([2, 1]);
    vi.useRealTimers();
  });
});
