import * as T from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { makeTestLevel } from '../../core/testLevel';
import { terrainFromFn } from '../../core/terrain';
import { contact } from './contact';
import { packCoverage } from './coverage';

it('packs independent paint channels and the wrapped stain into the input buffer', () => {
  const data = terrainFromFn(0, 0, 1, 2, 2, () => 0);
  const pixels = new Uint8ClampedArray([255, 0, 255, 0, 255, 255, 0, 0, 0, 0, 0, 0]);
  const pool = new Uint8ClampedArray([31, 0, 0, 0, 127, 0, 0, 0]);
  const packed = packCoverage({ data, pixels, width: 3, height: 1, pool, poolWidth: 1, poolHeight: 2 });
  expect(packed.buffer).toBe(pixels.buffer);
  expect([...packed]).toEqual([255, 255, 0, 127, 255, 0, 255, 127, 69, 0, 0, 127]);
});

afterEach(() => vi.unstubAllGlobals());

it('cancels stale results, caches only finished bytes and gives each view its own texture', () => {
  const jobs: FakeWorker[] = [];
  class FakeWorker {
    constructor() { jobs.push(this); }
    terminate = vi.fn();
    postMessage = vi.fn();
    onmessage!: (e: { data: Uint8Array }) => void;
  }
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('OffscreenCanvas', class {});
  function canvas() {
    const node = { width: 1, height: 1, getContext: () => ({
      canvas: node, fillRect() {}, scale() {}, translate() {}, getImageData: () => ({ data: new Uint8ClampedArray(4) }),
    }) };
    return node;
  }
  vi.stubGlobal('document', { createElement: canvas });
  const field = new T.CanvasTexture(canvas() as unknown as HTMLCanvasElement);
  const level = makeTestLevel();
  level.decor = []; level.solids = [];
  const first = contact(level, field);
  first.contactMap.value.dispose();
  expect(jobs[0].terminate).toHaveBeenCalledOnce();
  jobs[0].onmessage({ data: new Uint8Array(4) });
  const second = contact(level, field);
  expect(second.rawContact.value).toBe(true);
  const pixels = new Uint8Array(4);
  jobs[1].onmessage({ data: pixels });
  expect(jobs[1].terminate).toHaveBeenCalledOnce();
  expect(second.rawContact.value).toBe(false);
  const third = contact(level, field);
  expect(jobs).toHaveLength(2);
  expect(third.contactMap.value).not.toBe(second.contactMap.value);
  expect((third.contactMap.value as T.DataTexture).image.data).toBe(pixels);
  second.contactMap.value.dispose(); third.contactMap.value.dispose(); field.dispose();
});
