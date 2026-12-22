import { vi } from 'vitest';

/** Parse the real quantized meshes; stub only transport and image decoding.
 * Call vi.unstubAllGlobals() after the loader finishes. */
export async function stubForestAssets() {
  const fs=await import('node:'+'fs/promises');
  const bytes=new Uint8Array(await fs.readFile('public/nature/forest.glb'));
  vi.stubGlobal('self',globalThis);
  vi.stubGlobal('createImageBitmap',async()=>({width:1,height:1}));
  const fetch=globalThis.fetch;
  vi.stubGlobal('fetch',(url:string,init?:RequestInit)=>String(url).endsWith('forest.glb') ?
    Promise.resolve(new Response(bytes)) : fetch(url,init));
}
