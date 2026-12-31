import { moved } from '../perf/standstill';

/** True only in a `vite build` made with vite.config.ts (glbGzip), which writes `<file>.glb.gz` beside every `<file>.glb`.
 * The dev server, vitest and scripts/single-file.mjs don't define it, so they read the plain files. */
declare const __GLB_GZ__: boolean | undefined;
export const GLB_GZ: boolean = typeof __GLB_GZ__ === 'undefined' ? false : __GLB_GZ__;

const startsWith = (data: ArrayBuffer, ...magic: number[]) => {
  const head = new Uint8Array(data, 0, Math.min(magic.length, data.byteLength));
  return magic.every((byte, i) => head[i] === byte);
};
const isGzip = (data: ArrayBuffer) => startsWith(data, 0x1f, 0x8b);
const isGlb = (data: ArrayBuffer) => startsWith(data, 0x67, 0x6c, 0x54, 0x46); // "glTF"

async function read(url: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Model request failed: ${response.status} ${url}`);
  // (piece by piece, only to tell that it is still coming)
  const pieces = response.body?.getReader(), got: Uint8Array<ArrayBuffer>[] = [];
  if (!pieces) return response.arrayBuffer();
  for (;;) {
    const { done, value } = await pieces.read();
    moved();
    if (done) return new Blob(got).arrayBuffer();
    got.push(value);
  }
}

async function readZipped(url: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  let data = await read(`${url}.gz`, signal);
  // A host may label the file `Content-Encoding: gzip`; the browser has then already unpacked it.
  if (isGzip(data)) {
    data = await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }
  // A host may also answer a missing file with a page and status 200.
  if (!isGlb(data)) throw new Error(`Not a GLB: ${url}.gz`);
  return data;
}

/** The bytes of a .glb, downloaded gzipped where the build ships that copy (the live host does not compress .glb).
 * Any problem with the gzipped copy falls back to the plain file; an abort never does. */
export async function loadGlb(url: string, signal?: AbortSignal, zipped = GLB_GZ): Promise<ArrayBuffer> {
  if (zipped && typeof DecompressionStream !== 'undefined') {
    try {
      return await readZipped(url, signal);
    } catch {
      signal?.throwIfAborted();
    }
  }
  return read(url, signal);
}
