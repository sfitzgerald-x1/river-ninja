import * as T from 'three';
import { sendPictureOnce } from './oneCopy';

/**
 * The painted `.webp` atlases, decoded while the level loads. An <img> may put its decoding off until the first
 * texSubImage2D, where it blocks the main thread; an ImageBitmap is decoded off it, before anything can draw it.
 *
 * These are the options the <img> upload has in three (flipY, straight alpha, and no colour conversion: four of the
 * files carry an ICC profile). WebGL ignores its own unpack settings for a bitmap, so they must be given here.
 */
export const BITMAP: ImageBitmapOptions = { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' };

/** Only Chromium is trusted to decode a blob to straight alpha. Other engines may go through premultiplied pixels, which
 *  loses the colour under the cut-outs that the mips read. They (and Node) keep the <img>. */
const bitmaps = () => typeof createImageBitmap === 'function' && typeof navigator !== 'undefined' && 'userAgentData' in navigator;

async function bitmapOf(url: string, cache: RequestCache = 'default'): Promise<ImageBitmap | undefined> {
  try {
    // 'low' is an <img>'s own priority: the models and the forest keep their place in the queue
    const res = await fetch(url, { priority: 'low', cache });
    if (res.ok) return await createImageBitmap(await res.blob(), BITMAP);
  } catch { /* the <img> below may still manage */ }
  return undefined;
}

/** A failed decode() is not a failed load: the upload then decodes the image itself, as it always did. */
async function decoded(map: T.Texture): Promise<void> {
  const image = map.image as Partial<HTMLImageElement> | null | undefined;
  if (typeof image?.decode === 'function') await image.decode().catch(() => undefined);
}

async function fill(map: T.Texture, url: string): Promise<void> {
  let gone = false, loading = false, bitmap: ImageBitmap | undefined;
  const page = typeof window === 'undefined' ? undefined : window;

  /** Once uploaded, the decoded pixels are only a second copy in RAM. A blank of the same size takes their place: a new
   *  context allocates the texture from it, transparent (so the alpha test hides the drawing), until they are back. */
  const uploaded = () => {
    map.onUpdate = null;
    if (!bitmap) return;
    const { width, height } = bitmap;
    bitmap.close();
    bitmap = undefined;
    map.source.dataReady = false;
    map.image = { width, height };
    // The event does not bubble, and the canvas is not known here: the window sees it on its way down.
    page?.addEventListener('webglcontextrestored', restored, { capture: true });
  };

  const load = async (cache?: RequestCache) => {
    const pixels = await bitmapOf(url, cache);
    if (gone) { pixels?.close(); return; }
    if (pixels) {
      bitmap = pixels;
      map.image = pixels;
      map.flipY = false; // the bitmap is flipped already
      map.onUpdate = uploaded;
    } else {
      const plain = await new T.TextureLoader().loadAsync(url);
      await decoded(plain);
      if (gone) return;
      map.image = plain.image;
      map.flipY = true; // (after a restore, the bitmap before it had cleared this)
    }
    map.source.dataReady = true;
    map.needsUpdate = true;
  };

  /** The new context has none of the old one's textures. Pixels still in RAM go up again by themselves. */
  const restored = () => {
    if (gone || loading || map.source.dataReady) return;
    loading = true;
    load('force-cache')
      .catch(() => { if (!gone) console.warn('Atlas unavailable after the WebGL context was restored:', url); })
      .finally(() => { loading = false; });
  };

  map.addEventListener('dispose', () => {
    gone = true;
    map.onUpdate = null;
    bitmap?.close();
    bitmap = undefined;
    page?.removeEventListener('webglcontextrestored', restored, { capture: true });
  });
  await load();
}

/** The texture once its pixels are decoded; rejects if the file can't be had. */
export async function loadAtlas(url: string): Promise<T.Texture> {
  if (bitmaps()) {
    const map = new T.Texture();
    await fill(map, url);
    return map;
  }
  const map = await new T.TextureLoader().loadAsync(url);
  await decoded(map);
  return sendPictureOnce(map);
}

/** The same, with the (still empty) texture at once, so that its material compiles with a map. Draw it only after `ready`. */
export function openAtlas(url: string): { map: T.Texture; ready: Promise<void> } {
  if (bitmaps()) {
    const map = new T.Texture();
    return { map, ready: fill(map, url) };
  }
  let map: T.Texture = new T.Texture(); // (stands in if load() itself throws, as it does without a document)
  const ready = new Promise<T.Texture>((resolve, reject) => {
    map = new T.TextureLoader().load(url, resolve, undefined, reject);
  }).then(async (map) => { await decoded(map); sendPictureOnce(map); });
  return { map, ready };
}
