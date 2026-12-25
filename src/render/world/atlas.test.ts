import * as T from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Level } from '../../core/contract';
import { BITMAP, loadAtlas, openAtlas } from './atlas';
import { shogunCourt } from './shogunCourt';

type Bitmap = ImageBitmap & { close: ReturnType<typeof vi.fn> };
const bitmap = () => ({ width: 4, height: 4, close: vi.fn() }) as unknown as Bitmap;
const missing = () => new Response(null, { status: 404 });
const fetched = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
const decode = vi.fn<(blob: Blob, options?: ImageBitmapOptions) => Promise<ImageBitmap>>();

/** An <img> as TextureLoader hands it over, with its own decode(). */
function img(decoding: () => Promise<void>) {
  const map = new T.Texture<HTMLImageElement>();
  map.image = { width: 4, height: 4, decode: vi.fn(decoding) } as unknown as HTMLImageElement;
  const load = vi.spyOn(T.TextureLoader.prototype, 'load').mockImplementation((_url, done) => {
    queueMicrotask(() => done?.(map));
    return map;
  });
  return { map, load };
}

beforeEach(() => {
  fetched.mockReset().mockImplementation(async () => new Response('webp'));
  decode.mockReset().mockImplementation(async () => bitmap());
  vi.stubGlobal('fetch', fetched);
  vi.stubGlobal('createImageBitmap', decode);
  vi.stubGlobal('navigator', { userAgentData: {} }); // Chromium
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('decodes five atlases at once, one request each, and none is ready or uploadable before its pixels are', async () => {
  const load = vi.spyOn(T.TextureLoader.prototype, 'load');
  const release: (() => void)[] = [];
  decode.mockImplementation(() => new Promise((done) => release.push(() => done(bitmap()))));
  const open = ['a', 'b', 'c'].map(openAtlas), later = ['d', 'e'].map(loadAtlas);
  const settled = vi.fn();
  const waiting: Promise<unknown>[] = [...open.map((a) => a.ready), ...later];
  for (const p of waiting) void p.then(settled);
  await vi.waitFor(() => expect(release).toHaveLength(5)); // all five in flight together
  expect(settled).not.toHaveBeenCalled();
  for (const { map } of open) expect([map.image, map.version]).toEqual([null, 0]);
  for (const go of release) go();
  await Promise.all(open.map((a) => a.ready));
  for (const map of [...open.map((a) => a.map), ...await Promise.all(later)]) {
    expect(map.image).toMatchObject({ width: 4, height: 4 });
    expect(map.flipY).toBe(false); // flipped in the decode, never twice
    expect(map.version).toBe(1); // one upload
  }
  expect(fetched.mock.calls.map(([url]) => url).sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
  expect(load).not.toHaveBeenCalled();
});

it('asks for the pixels an <img> upload gives: flipped, straight alpha, the ICC profile ignored', async () => {
  await loadAtlas('a');
  expect(decode.mock.calls[0][1]).toBe(BITMAP);
  expect(BITMAP).toEqual({ imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
});

it.each([
  ['another engine', () => vi.stubGlobal('navigator', {})],
  ['no navigator', () => vi.stubGlobal('navigator', undefined)],
  ['no createImageBitmap', () => vi.stubGlobal('createImageBitmap', undefined)],
])('keeps the <img> and waits for its decode(): %s', async (_name, without) => {
  without();
  let finish!: () => void;
  const { map, load } = img(() => new Promise((done) => { finish = done; }));
  const settled = vi.fn(), atlas = openAtlas('a');
  void atlas.ready.then(settled);
  expect(atlas.map).toBe(map);
  await vi.waitFor(() => expect(map.image.decode).toHaveBeenCalledOnce());
  expect(settled).not.toHaveBeenCalled();
  finish();
  await atlas.ready;
  expect(map.flipY).toBe(true);
  expect(load).toHaveBeenCalledOnce();
  expect(fetched).not.toHaveBeenCalled();
});

it('still shows an <img> whose decode() is refused', async () => {
  vi.stubGlobal('navigator', {});
  const { map } = img(() => Promise.reject(new Error('EncodingError')));
  await expect(openAtlas('a').ready).resolves.toBeUndefined();
  await expect(loadAtlas('a')).resolves.toBe(map);
});

it.each([
  ['a refused fetch', () => fetched.mockRejectedValue(new TypeError('blocked'))],
  ['a missing file', () => fetched.mockResolvedValue(missing())],
  ['a refused decode', () => decode.mockRejectedValue(new Error('InvalidStateError'))],
])('falls back to the <img> after %s', async (_name, fail) => {
  fail();
  const { map: plain } = img(async () => {});
  const { map, ready } = openAtlas('a');
  await ready;
  expect(map.image).toBe(plain.image);
  expect(map.flipY).toBe(true);
  expect(map.version).toBe(1);
});

it('closes the bitmap with its texture, also when it arrives after the level is gone', async () => {
  const kept = bitmap(), late = bitmap();
  decode.mockResolvedValueOnce(kept);
  const map = await loadAtlas('a');
  expect(kept.close).not.toHaveBeenCalled();
  map.dispose();
  expect(kept.close).toHaveBeenCalledOnce();

  let arrive!: (b: ImageBitmap) => void;
  decode.mockReturnValueOnce(new Promise((done) => { arrive = done; }));
  const left = openAtlas('b');
  await vi.waitFor(() => expect(decode).toHaveBeenCalledTimes(2));
  left.map.dispose();
  arrive(late);
  await left.ready;
  expect(late.close).toHaveBeenCalledOnce();
  expect([left.map.image, left.map.version]).toEqual([null, 0]);
});

/** Bitmaps that lose their size when closed, as real ones do. */
function closable() {
  const made: Bitmap[] = [];
  decode.mockImplementation(async () => {
    const b = { width: 4, height: 4, close: vi.fn() };
    b.close.mockImplementation(() => { b.width = b.height = 0; });
    made.push(b as unknown as Bitmap);
    return b as unknown as ImageBitmap;
  });
  return made;
}

/** One WebGL context, as three's setTexture2D/uploadTexture use it: a new version is uploaded, then onUpdate is called.
 *  `held` is what the GPU has: the image, or 'blank' where only the storage was allocated. */
function context() {
  const versions = new Map<T.Texture, number>(), held = new Map<T.Texture, unknown>();
  const draw = (map: T.Texture) => {
    if (map.version === 0 || versions.get(map) === map.version) return;
    const image = map.image as { width: number; height: number };
    expect([image.width, image.height]).toEqual([4, 4]); // never a closed bitmap
    held.set(map, map.source.dataReady ? image : 'blank');
    versions.set(map, map.version);
    map.onUpdate?.(map);
  };
  return { draw, held };
}

it('frees each bitmap after its upload, and all five atlases recover from a lost and restored context', async () => {
  const page = new EventTarget(), made = closable();
  vi.stubGlobal('window', page);
  const urls = ['a', 'b', 'c', 'd', 'e'];
  const open = urls.slice(0, 3).map(openAtlas);
  await Promise.all(open.map((a) => a.ready));
  const maps = [...open.map((a) => a.map), ...await Promise.all(urls.slice(3).map(loadAtlas))];
  expect(made).toHaveLength(5);
  for (const b of made) expect(b.close).not.toHaveBeenCalled(); // not before the upload

  const first = context();
  for (const map of maps) {
    first.draw(map);
    first.draw(map); // a second frame uploads nothing
    expect(made).toContain(first.held.get(map));
    expect(map.onUpdate).toBeNull();
  }
  for (const b of made) expect(b.close).toHaveBeenCalledOnce();

  page.dispatchEvent(new Event('webglcontextlost'));
  expect(fetched).toHaveBeenCalledTimes(5); // nothing to do until there is a context again
  page.dispatchEvent(new Event('webglcontextrestored'));
  const second = context();
  for (const map of maps) {
    second.draw(map); // a frame before the pixels are back
    expect(second.held.get(map)).toBe('blank');
  }
  await vi.waitFor(() => { for (const map of maps) expect(map.version).toBe(2); });
  for (const map of maps) {
    second.draw(map);
    expect(made.slice(5)).toContain(second.held.get(map));
    expect(map.flipY).toBe(false);
    expect(map.onUpdate).toBeNull();
  }
  expect(new Set(second.held.values()).size).toBe(5);
  expect(made).toHaveLength(10);
  expect(fetched.mock.calls.slice(5).map(([url, init]) => [url, init?.cache]).sort()).toEqual(urls.map((u) => [u, 'force-cache']));

  for (const map of maps) map.dispose();
  for (const b of made) expect(b.close).toHaveBeenCalledOnce(); // never twice
  page.dispatchEvent(new Event('webglcontextrestored'));
  expect(fetched).toHaveBeenCalledTimes(10); // the listeners went with the textures
});

it('does not fetch again on a restore when the pixels were never uploaded', async () => {
  const page = new EventTarget(), made = closable(), gl = context();
  vi.stubGlobal('window', page);
  const map = await loadAtlas('a');
  page.dispatchEvent(new Event('webglcontextrestored'));
  expect(fetched).toHaveBeenCalledOnce();
  gl.draw(map);
  expect(gl.held.get(map)).toBe(made[0]);
  expect(made[0].close).toHaveBeenCalledOnce();
});

it('closes a re-decoded bitmap that arrives after its texture is disposed', async () => {
  const page = new EventTarget(), late = bitmap();
  closable();
  vi.stubGlobal('window', page);
  const map = await loadAtlas('a');
  context().draw(map);
  let arrive!: (b: ImageBitmap) => void;
  decode.mockReturnValueOnce(new Promise((done) => { arrive = done; }));
  page.dispatchEvent(new Event('webglcontextrestored'));
  await vi.waitFor(() => expect(decode).toHaveBeenCalledTimes(2));
  map.dispose();
  arrive(late);
  await vi.waitFor(() => expect(late.close).toHaveBeenCalledOnce());
  expect(map.version).toBe(1);
});

it('rejects without a document instead of throwing at the drawing', async () => {
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('document', undefined);
  const atlas = openAtlas('a');
  expect(atlas.map).toBeInstanceOf(T.Texture);
  await expect(atlas.ready).rejects.toThrow();
});

const court = () => shogunCourt({
  solids: [{ tag: 'temple-hall', box: { min: { x: -22, y: 8, z: 0 }, max: { x: 22, y: 9, z: 26 } } }], decor: [],
} as unknown as Level)!;

it('hides a drawing until its atlas is decoded, with the map already in its material', async () => {
  let arrive!: (b: ImageBitmap) => void;
  decode.mockReturnValueOnce(new Promise((done) => { arrive = done; }));
  const { panels, ready } = court();
  await vi.waitFor(() => expect(decode).toHaveBeenCalledOnce());
  expect(panels.material.map).toBeInstanceOf(T.Texture);
  expect(panels.material.map!.colorSpace).toBe(T.SRGBColorSpace);
  expect(panels.material.visible).toBe(false);
  arrive(bitmap());
  await ready;
  expect(panels.material.visible).toBe(true);
});

it('leaves a drawing hidden, and the level loading, when its atlas cannot be had at all', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  fetched.mockResolvedValue(missing());
  vi.spyOn(T.TextureLoader.prototype, 'load').mockImplementation((_url, _done, _progress, fail) => {
    fail?.(new Error('missing'));
    return new T.Texture<HTMLImageElement>();
  });
  const { panels, ready } = court();
  await ready;
  expect(panels.material.visible).toBe(false);
  expect(warn).toHaveBeenCalledOnce();
});
