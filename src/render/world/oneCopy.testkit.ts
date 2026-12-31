import * as T from 'three';

type Shape = T.BufferAttribute | T.InterleavedBuffer;
type Bytes = { from: T.TypedArray };

/** A graphics chip that only keeps what it is sent, and three's way of sending it. */
export function fakeChip() {
  let bound: Bytes | null = null, asked: Bytes | null = null;
  const gl = {
    ARRAY_BUFFER_BINDING: 1, ELEMENT_ARRAY_BUFFER_BINDING: 2, COPY_READ_BUFFER: 3,
    getParameter: () => bound,
    bindBuffer: (_: number, b: Bytes | null) => { asked = b; },
    getBufferSubData: (_: number, __: number, into: T.TypedArray) => into.set(asked!.from),
  };
  const sent = new Set<Shape>();
  const send = (at: Shape) => {
    if (sent.has(at)) return;
    sent.add(at);
    bound = { from: at.array.slice() };
    (at as unknown as { onUploadCallback(): void }).onUploadCallback();
    bound = null;
  };
  /** Everything under `root` goes to the chip, seen or not, as in the game's warm-up. */
  const sendAll = (root: T.Object3D) => root.traverse((o) => {
    if (!(o instanceof T.Mesh)) return;
    const { index, attributes } = o.geometry as T.BufferGeometry;
    for (const at of [index, o.userData.casters, ...Object.values(attributes)] as (T.BufferAttribute | T.InterleavedBufferAttribute | null | undefined)[])
      if (at) send(at instanceof T.InterleavedBufferAttribute ? at.data : at);
  });
  return { renderer: { getContext: () => gl } as unknown as T.WebGLRenderer, send, sendAll };
}

/** Is the page's copy gone? (Asked without reading it: that would bring it back.) */
export const isGone = (at: Shape) => !!Object.getOwnPropertyDescriptor(at, 'array')!.get;
