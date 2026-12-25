import { afterEach, describe, expect, it, vi } from 'vitest';
import { GLB_GZ, loadGlb } from './loadGlb';

const URL_ = 'https://game.test/models/a.glb';
// "glTF" and then bytes that are not valid text, so any string round trip would show
const GLB = Uint8Array.from({ length: 5000 }, (_, i) => [0x67, 0x6c, 0x54, 0x46][i] ?? (i * 31) & 255);

const gzip = async (data: Uint8Array<ArrayBuffer>) =>
  new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());

/** Serves these files, 404 for the rest; returns the URLs asked for, in order. */
function serve(files: Record<string, Uint8Array<ArrayBuffer> | string>) {
  const asked: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    asked.push(url);
    init?.signal?.throwIfAborted();
    return url in files ? new Response(files[url]) : new Response('missing', { status: 404 });
  });
  return asked;
}

function expectBytes(actual: ArrayBuffer, expected: Uint8Array) {
  expect(actual).toBeInstanceOf(ArrayBuffer);
  expect(actual.byteLength).toBe(expected.byteLength);
  const a = new Uint8Array(actual);
  expect(a.findIndex((byte, i) => byte !== expected[i])).toBe(-1);
}

afterEach(() => vi.unstubAllGlobals());

describe('loadGlb', () => {
  it('unpacks the gzipped copy to identical bytes without asking for the plain file', async () => {
    const asked = serve({ [`${URL_}.gz`]: await gzip(GLB), [URL_]: GLB });
    expectBytes(await loadGlb(URL_, undefined, true), GLB);
    expect(asked).toEqual([`${URL_}.gz`]);
  });

  it('accepts a copy the browser already unpacked (Content-Encoding: gzip)', async () => {
    const asked = serve({ [`${URL_}.gz`]: GLB });
    expectBytes(await loadGlb(URL_, undefined, true), GLB);
    expect(asked).toEqual([`${URL_}.gz`]);
  });

  it('reads only the plain file outside a production build', async () => {
    expect(GLB_GZ).toBe(false);
    const asked = serve({ [URL_]: GLB });
    expectBytes(await loadGlb(URL_), GLB);
    expect(asked).toEqual([URL_]);
  });

  it('reads only the plain file without DecompressionStream', async () => {
    const asked = serve({ [URL_]: GLB });
    vi.stubGlobal('DecompressionStream', undefined);
    expectBytes(await loadGlb(URL_, undefined, true), GLB);
    expect(asked).toEqual([URL_]);
  });

  it('falls back when the gzipped copy is missing, cut short or a web page', async () => {
    const cut = (await gzip(GLB)).slice(0, 60);
    for (const copy of [undefined, cut, '<!doctype html>']) {
      const asked = serve({ [URL_]: GLB, ...(copy === undefined ? {} : { [`${URL_}.gz`]: copy }) });
      expectBytes(await loadGlb(URL_, undefined, true), GLB);
      expect(asked).toEqual([`${URL_}.gz`, URL_]);
    }
  });

  it('fails when the plain file is missing too', async () => {
    serve({});
    await expect(loadGlb(URL_, undefined, true)).rejects.toThrow(/404/);
  });

  it('does not start the plain download after an abort', async () => {
    const asked = serve({ [URL_]: GLB });
    const abort = new AbortController();
    abort.abort();
    await expect(loadGlb(URL_, abort.signal, true)).rejects.toMatchObject({ name: 'AbortError' });
    expect(asked).toEqual([`${URL_}.gz`]);
  });
});

describe('the build plugin (vite.config.ts glbGzip)', () => {
  type Emitted = { fileName: string; source: Uint8Array<ArrayBuffer> };
  const plugin = async () => {
    const { glbGzip } = await import('../../vite.config.ts' as string);
    return glbGzip();
  };

  it('ships copies of the three game models that load byte for byte', async () => {
    const fs = await import(/* @vite-ignore */ 'node:fs/promises' as string);
    const emitted: Emitted[] = [];
    (await plugin()).generateBundle.call({ emitFile: (file: Emitted) => emitted.push(file) });
    expect(emitted.map((file) => file.fileName).sort()).toEqual([
      'models/ual-body.glb.gz', 'models/ual-moves.glb.gz', 'nature/forest.glb.gz',
    ]);
    for (const { fileName, source } of emitted) {
      const url = `https://game.test/${fileName.slice(0, -3)}`;
      const asked = serve({ [`${url}.gz`]: new Uint8Array(source) });
      const plain: Uint8Array = await fs.readFile(`public/${fileName.slice(0, -3)}`);
      expectBytes(await loadGlb(url, undefined, true), plain);
      expect(asked).toEqual([`${url}.gz`]);
      expect(source.length).toBeLessThan(plain.length * 0.7);
    }
  });

  it('points only the .glb preloads at the copies', async () => {
    const { transformIndexHtml } = await plugin();
    const other = '<link rel="preload" href="./a.json" as="fetch" /><a href="./b.glb">b</a>';
    expect(transformIndexHtml(`<link rel="preload" href="./models/a.glb" as="fetch" crossorigin="anonymous" />${other}`))
      .toBe(`<link rel="preload" href="./models/a.glb.gz" as="fetch" crossorigin="anonymous" />${other}`);
  });
});
