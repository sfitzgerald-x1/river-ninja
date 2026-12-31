import * as T from 'three';

/**
 * three keeps every shape and every drawn picture twice: in the page, and once sent, in the graphics chip's memory. A phone
 * has one small memory for both, and its browser ends a page that takes too much of it. Nothing reads the scenery's shapes
 * again once they are drawn, so on a phone the page lets its own copy go as each piece is sent.
 *
 * What stays: whatever moves in play, instances (their places are rewritten as he runs), and what is too small to matter.
 * A shape that is rewritten in play has to say so with `setUsage(DynamicDrawUsage)`, or it would be rewritten empty.
 */
const SMALL = 4 * 1024;

export const onPhone = () => !!globalThis.matchMedia?.('(pointer: coarse)').matches;

let watching = false;
/** A lost graphics context comes back empty, and then the page has nothing left to fill it from: load it anew (the run is saved). */
function reloadWhenRestored(): void {
  if (watching || typeof window === 'undefined') return;
  watching = true;
  // (the event does not bubble: the window sees it on its way down. A canvas outside the page is the power card's)
  window.addEventListener('webglcontextrestored', (e) => { if ((e.target as Element | null)?.isConnected) location.reload(); }, { capture: true });
}

/** `at`'s numbers, once sent, are the chip's alone. */
function sendOnce(at: T.BufferAttribute | T.InterleavedBuffer | null | undefined): void {
  if (!at || at.usage !== T.StaticDrawUsage || at.array.byteLength < SMALL) return;
  at.onUpload(() => { at.array = new (at.array.constructor as Uint8ArrayConstructor)(0); });
}

/** The scenery's shapes. To be called once everything stands and before any of it is drawn: what is sent already stays twice. */
export function oneCopy(root: T.Object3D, on = onPhone()): void {
  if (!on) return;
  reloadWhenRestored();
  root.traverse((o) => {
    if (!(o instanceof T.Mesh) || o instanceof T.SkinnedMesh) return;
    const shape = o.geometry as T.BufferGeometry;
    // (three measures a shape when it first looks for it in the picture: by then its points could be gone)
    if (!shape.boundingSphere) shape.computeBoundingSphere();
    sendOnce(shape.index);
    sendOnce(o.userData.casters as T.BufferAttribute | undefined); // (castWith: its other index, for the shadow)
    for (const at of Object.values(shape.attributes) as (T.BufferAttribute | T.InterleavedBufferAttribute)[]) {
      const own = at instanceof T.InterleavedBufferAttribute ? at.data : at;
      if (!(own instanceof T.InstancedBufferAttribute || own instanceof T.InstancedInterleavedBuffer)) sendOnce(own);
    }
  });
}

/** The same for a picture the page has drawn itself or loaded, and never looks at or changes again. */
export function sendPictureOnce<M extends T.Texture>(map: M, on = onPhone()): M {
  if (!on) return map;
  reloadWhenRestored();
  map.onUpdate = () => {
    map.onUpdate = null;
    const { width, height } = map.image as { width: number; height: number };
    map.image = map instanceof T.DataTexture ? { data: null, width, height } : { width, height };
  };
  return map;
}
