import * as T from 'three';
import type { Level } from '../../core/contract';
import { sheet } from '../ink/brush';
import { oneCopyOn, sendPictureOnce } from './oneCopy';
import { paint, paintAndPack, type PaintJob } from './paint';

// Level data and seed are immutable. Cache CPU bytes only: every renderer owns
// its texture, so disposing one view never invalidates another.
const cache = new WeakMap<Level, Uint8Array>();

function packedTexture(bytes: Uint8Array, width: number, height: number) {
  const map = new T.DataTexture(bytes, width, height);
  map.generateMipmaps = true;
  map.magFilter = T.LinearFilter; map.minFilter = T.LinearMipmapLinearFilter;
  map.needsUpdate = true;
  return map;
}

export function contact(level: Level, field: T.CanvasTexture, solids = level.solids, denWay?: PaintJob['level']['denWay']) {
  const { terrain, decor, backdrop } = level;
  const { cols, rows, originX, originZ, cellSize } = terrain;
  const w = (cols - 1) * cellSize, h = (rows - 1) * cellSize;
  const width = Math.ceil(Math.min(2048, w * 8)), height = Math.ceil(Math.min(2048, h * 8));
  const bounds = { value: new T.Vector4(originX, originZ, w, h) };
  const rawContact = { value: false };
  const cached = cache.get(level);
  if (cached) return { contactMap: { value: packedTexture(cached, width, height) }, rawContact, bounds };

  const source = field.image as HTMLCanvasElement;
  const input = (): PaintJob => ({
    level: { terrain: { ...terrain, paint: undefined }, decor, solids, backdrop, denWay }, width, height,
    pool: source.getContext('2d')!.getImageData(0, 0, source.width, source.height).data,
    poolWidth: source.width, poolHeight: source.height,
  });
  // Keep paths, stains and grounding visible even if the first draw beats the
  // worker. This small preview uses the same XZ registration as the raw bytes.
  const c = sheet(Math.min(width, 512), Math.min(height, 512));
  const preview = new T.CanvasTexture(c.canvas);
  preview.flipY = false;
  const contactMap = { value: preview as T.Texture };
  rawContact.value = true;
  let worker: Worker | undefined;
  preview.addEventListener('dispose', () => { worker?.terminate(); worker = undefined; });
  const finish = (bytes: Uint8Array) => {
    if (!oneCopyOn()) cache.set(level, bytes); // (16 MB, for a second view of the same level: a phone shows one)
    contactMap.value = sendPictureOnce(packedTexture(bytes, width, height));
    rawContact.value = false;
    preview.dispose();
  };
  const fallback = () => finish(paintAndPack(sheet(width, height), input()));
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') fallback();
  else {
    try {
      worker = new Worker(new URL('./coverage.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<Uint8Array>) => { if (worker) finish(data); };
      worker.onerror = e => {
        e.preventDefault();
        // If module loading failed, our transferred buffer is already detached.
        if (worker) fallback();
      };
      const job = input();
      worker.postMessage(job, [job.pool.buffer]);
      paint(c, { terrain, decor, solids, backdrop, denWay }, true);
    } catch {
      fallback();
    }
  }
  return { contactMap, rawContact, bounds };
}
