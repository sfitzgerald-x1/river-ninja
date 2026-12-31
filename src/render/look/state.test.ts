import { afterEach, expect, it, vi } from 'vitest';
import type { WebGLRenderer } from 'three';
import type { Level } from '../../core/contract';
import { look, prepareLook } from './state';

const level={forts:[],backdrop:{sunDir:{x:0,y:1,z:0}}} as unknown as Level;
const renderer={initTexture:vi.fn()} as unknown as WebGLRenderer;
function setup(fetch:typeof globalThis.fetch){
  vi.useFakeTimers();
  vi.stubGlobal('location',{search:'?fx=shafts,grade'});
  vi.stubGlobal('fetch',fetch);
  vi.spyOn(console,'warn').mockImplementation(()=>{});
}
afterEach(()=>{
  look?.dispose();vi.restoreAllMocks();vi.unstubAllGlobals();vi.useRealTimers();
});

it('keeps daylight through a missing grade and a level taking longer than the old timeout',async()=>{
  setup(async()=>new Response(null,{status:404}));
  const pending=prepareLook(renderer,new Promise<Level>(resolve=>setTimeout(()=>resolve(level),30000)),false);
  await vi.advanceTimersByTimeAsync(30000);
  await pending;
  expect(look?.fx.shafts).toBe(true);
  expect(look?.fx.grade).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});

it('only aborts the stalled request and starts a fresh idle budget for each chunk',async()=>{
  let stream!:ReadableStreamDefaultController<Uint8Array>, signal!:AbortSignal;
  setup(async(_,init)=>{
    signal=init!.signal!;
    return new Response(new ReadableStream({start(c){stream=c;signal.onabort=()=>c.error(signal.reason);}}));
  });
  const pending=prepareLook(renderer,level,false);
  for(let i=0;i<2;i++){
    await vi.advanceTimersByTimeAsync(9500);
    expect(signal.aborted).toBe(false);
    stream.enqueue(new Uint8Array([1]));
  }
  await vi.advanceTimersByTimeAsync(13000);
  await pending;
  expect(signal.aborted).toBe(true);
  expect(look?.fx.shafts).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});
