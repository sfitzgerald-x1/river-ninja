import * as T from 'three';
import { watchPicture } from './lostPicture';

/**
 * three keeps every shape and every drawn picture twice: in the page, and once sent, in the graphics chip's memory. A phone
 * has one small memory for both, and its browser ends a page that takes too much of it. Hardly anything reads the scenery's
 * shapes again once they are sent, so on a phone the page lets its own copy go as each piece is sent.
 *
 * What stays: whatever moves in play (`setUsage(DynamicDrawUsage)`), instances (their places are rewritten as he runs), what
 * its builder says is read again (`stillRead`), and what is too small to matter.
 *
 * Nobody can read an empty shape by mistake: whoever asks for numbers that are gone gets them back from the chip, for good.
 * That costs a pause, so it is told (`lateRead`), and oneCopyWorld.test.ts, which drives the whole journey, fails on it.
 */
const SMALL = 4 * 1024;

type Shape = T.BufferAttribute | T.InterleavedBuffer;

/** Touch-first devices. `?onecopy=0` switches it off on any device, `?onecopy=1` on. */
export function oneCopyOn(search = globalThis.location?.search): boolean {
  const asked = new URLSearchParams(search).get('onecopy');
  return asked === '0' ? false : asked === '1' || !!globalThis.matchMedia?.('(pointer: coarse)').matches;
}

/** Numbers that were gone have been asked for. */
export const lateRead = { told: (bytes: number): void => console.warn(`A sent shape was read again (${bytes} bytes): mark it with stillRead`) };

const kept = new WeakSet<Shape | T.BufferGeometry>();
/** For a builder: these numbers, or this whole shape, are read again in play. */
export function stillRead(...shapes: (T.BufferAttribute | T.InterleavedBufferAttribute | T.BufferGeometry)[]): void {
  for (const at of shapes) kept.add(at instanceof T.InterleavedBufferAttribute ? at.data : at);
}

interface Gone { gl: WebGL2RenderingContext; buffer: WebGLBuffer; length: number; Numbers: Float32ArrayConstructor }
const gone = new WeakMap<object, Gone>();
const own = (at: Shape, array: T.TypedArray) => { Object.defineProperty(at, 'array', { value: array, writable: true, configurable: true, enumerable: true }); };
// (one pair of functions for all of them, so that they stay objects of one make for the browser)
const absent: PropertyDescriptor = {
  configurable: true, enumerable: true,
  get(this: Shape) {
    const { gl, buffer, length, Numbers } = gone.get(this)!, array = new Numbers(length);
    // (this binding point takes a buffer of either kind, and three does not use it)
    gl.bindBuffer(gl.COPY_READ_BUFFER, buffer);
    gl.getBufferSubData(gl.COPY_READ_BUFFER, 0, array);
    gl.bindBuffer(gl.COPY_READ_BUFFER, null);
    own(this, array);
    lateRead.told(array.byteLength);
    return array;
  },
  set(this: Shape, array: T.TypedArray) { own(this, array); },
};

/** What kind of numbers `at` holds, by name. Asked of `at.array` itself, numbers that are gone would come back for it. */
export const numbersOf = (at: Shape): string => (Object.getOwnPropertyDescriptor(at, 'array')?.get ? gone.get(at)!.Numbers : at.array.constructor).name;

/** `at`'s numbers, once sent, are the chip's alone. */
function sendOnce(at: Shape | null | undefined, gl: WebGL2RenderingContext, isIndex = false): void {
  if (!at || kept.has(at) || at.usage !== T.StaticDrawUsage || at.array.byteLength < SMALL) return;
  at.onUpload(() => {
    // (three calls this with the buffer it has just filled still bound; the browser answers without asking the chip)
    const buffer = gl.getParameter(isIndex ? gl.ELEMENT_ARRAY_BUFFER_BINDING : gl.ARRAY_BUFFER_BINDING) as WebGLBuffer | null;
    if (!buffer) return;
    const { length } = at.array;
    gone.set(at, { gl, buffer, length, Numbers: at.array.constructor as Float32ArrayConstructor });
    Object.defineProperty(at, 'array', absent);
  });
}

/** The scenery's shapes. To be called once everything stands and before any of it is drawn: what is sent already stays twice. */
export function oneCopy(root: T.Object3D, renderer: Pick<T.WebGLRenderer, 'getContext'>, on = oneCopyOn()): void {
  const gl = on ? renderer.getContext?.() as WebGL2RenderingContext | null : null;
  if (!gl) return;
  watchPicture();
  root.traverse((o) => {
    if (!(o instanceof T.Mesh) || o instanceof T.SkinnedMesh) return;
    const shape = o.geometry as T.BufferGeometry;
    // (three measures a shape when it first looks for it in the picture: by then its points could be gone)
    if (!shape.boundingSphere) shape.computeBoundingSphere();
    if (kept.has(shape)) return;
    sendOnce(shape.index, gl, true);
    sendOnce(o.userData.casters as T.BufferAttribute | undefined, gl, true); // (castWith: its other index, for the shadow)
    for (const at of Object.values(shape.attributes) as (T.BufferAttribute | T.InterleavedBufferAttribute)[]) {
      const data = at instanceof T.InterleavedBufferAttribute ? at.data : at;
      if (!(data instanceof T.InstancedBufferAttribute || data instanceof T.InstancedInterleavedBuffer)) sendOnce(data, gl);
    }
  });
}

/** The same for a picture the page has drawn itself or loaded, and never looks at or changes again. */
export function sendPictureOnce<M extends T.Texture>(map: M, on = oneCopyOn()): M {
  if (!on) return map;
  watchPicture();
  map.onUpdate = () => {
    map.onUpdate = null;
    const image = map.image as HTMLCanvasElement, { width, height } = image;
    map.image = map instanceof T.DataTexture ? { data: null, width, height } : { width, height };
    if ('getContext' in image) image.width = image.height = 0; // (a canvas gives its pixels back at once, not with the next clean-up)
  };
  return map;
}
