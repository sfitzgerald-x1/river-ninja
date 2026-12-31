import * as T from 'three';
import { describe, expect, it, vi } from 'vitest';
import { oneCopy, sendPictureOnce } from './oneCopy';

/** What three does as it sends a shape's numbers to the graphics chip. */
const send = (at: T.BufferAttribute | T.InterleavedBuffer) => (at as unknown as { onUploadCallback(): void }).onUploadCallback();
const shape = (points = 2000) => {
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(new Float32Array(3 * points).map((_, i) => i % 7), 3));
  g.setAttribute('normal', new T.InterleavedBufferAttribute(new T.InterleavedBuffer(new Int16Array(4 * points), 4), 3, 0, true));
  g.setIndex(new T.BufferAttribute(new Uint32Array(3 * points), 1));
  return g;
};
const all = (g: T.BufferGeometry) => [g.index!, g.attributes.position as T.BufferAttribute, (g.attributes.normal as T.InterleavedBufferAttribute).data];

describe('one copy of the scenery on a phone', () => {
  it('lets go of a shape only once it is sent, and keeps its size, its count and its kind of number', () => {
    const root = new T.Group(), g = shape(), mesh = new T.Mesh(g);
    root.add(mesh);
    const casters = mesh.userData.casters = new T.BufferAttribute(new Uint32Array(3000), 1);
    oneCopy(root, true);
    expect(all(g).map((a) => a.array.length)).toEqual([6000, 6000, 8000]);
    expect(g.boundingSphere!.radius).toBeGreaterThan(0);
    const kinds = all(g).map((a) => a.array.constructor), counts = all(g).map((a) => a.count);
    for (const a of [...all(g), casters]) send(a);
    expect([...all(g), casters].every((a) => a.array.length === 0)).toBe(true);
    expect(all(g).map((a) => a.array.constructor)).toEqual(kinds);
    expect(all(g).map((a) => a.count)).toEqual(counts);
  });

  it('keeps what is rewritten in play: moving shapes, instances and figures', () => {
    const root = new T.Group(), moving = shape(), many = shape(), body = shape();
    (moving.attributes.position as T.BufferAttribute).setUsage(T.DynamicDrawUsage);
    many.setAttribute('root', new T.InstancedBufferAttribute(new Float32Array(8000), 4));
    const herd = new T.InstancedMesh(many, new T.MeshBasicMaterial(), 500);
    root.add(new T.Mesh(moving), herd, new T.SkinnedMesh(body));
    oneCopy(root, true);
    const kept = [moving.attributes.position, many.attributes.root, herd.instanceMatrix, ...all(body)] as T.BufferAttribute[];
    for (const a of kept) { send(a); expect(a.array.length).toBeGreaterThan(0); }
  });

  it('changes nothing on a computer', () => {
    const root = new T.Group(), g = shape();
    root.add(new T.Mesh(g));
    oneCopy(root, false);
    for (const a of all(g)) { send(a); expect(a.array.length).toBeGreaterThan(0); }
    expect(sendPictureOnce(new T.DataTexture(new Uint8Array(16), 2, 2), false).onUpdate).toBeNull();
  });

  it('lets go of a picture once it is sent, without asking for it again', () => {
    const map = sendPictureOnce(new T.DataTexture(new Uint8Array(16), 2, 2), true);
    map.needsUpdate = true;
    const { version } = map;
    map.onUpdate!(map);
    expect(map.image).toEqual({ data: null, width: 2, height: 2 });
    expect([map.version, map.onUpdate]).toEqual([version, null]);
  });

  it('loads the page anew when a lost graphics context comes back, but not for the power card’s own', async () => {
    const heard: ((e: unknown) => void)[] = [], reload = vi.fn();
    vi.stubGlobal('window', { addEventListener: (_: string, f: (e: unknown) => void) => heard.push(f) });
    vi.stubGlobal('location', { reload });
    vi.resetModules();
    (await import('./oneCopy')).oneCopy(new T.Group(), true);
    heard[0]({ target: { isConnected: false } });
    expect(reload).not.toHaveBeenCalled();
    heard[0]({ target: { isConnected: true } });
    expect(reload).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });
});
