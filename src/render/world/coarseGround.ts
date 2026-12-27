import * as T from 'three';

/** m the coarse ground may lie over or under the fine one, */
const HEIGHT = 0.1;
/** and how far off its painting (0 to 1: soil, damp, shade) may be */
const PAINT = 0.4;
/** That height has to stay under so much of one dot of the picture: then nobody can see it change. */
const DOT = 0.5;
/** m: nearer than this a block is never coarse, whatever the screen */
const NEAR = 150;
/** A coarse block turns fine again only when it has come so much nearer. */
const BACK = 0.92;

export interface GroundJob { position: Float32Array; paint: { array: T.TypedArray; size: number; scale: number }[]; blocks: Uint32Array[] }

/** What is used of meshoptimizer's simplifier (MIT; it comes with three, without types). */
interface Simplifier {
  ready: Promise<void>;
  simplifyWithAttributes(index: Uint32Array, at: Float32Array, stride: number, look: Float32Array, lookStride: number, weights: number[], lock: null, target: number, error: number, flags: string[]): [Uint32Array, number];
}

/** Fewer triangles over the same points, block by block. The outer edge of a block keeps every point: no crack beside a fine one. */
export async function reduce({ position, paint, blocks }: GroundJob): Promise<Uint32Array[]> {
  // @ts-expect-error (no types)
  const lib = (await import('three/examples/jsm/libs/meshopt_simplifier.module.js')).MeshoptSimplifier as Simplifier;
  await lib.ready;
  const wide = paint.reduce((n, a) => n + a.size, 0), weights = new Array<number>(wide).fill(HEIGHT / PAINT), slot = new Uint32Array(position.length / 3);
  return blocks.map((index) => {
    // (only this block's points, numbered anew: the library walks every point it is given)
    slot.fill(0);
    const own: number[] = [], local = new Uint32Array(index.length);
    for (let i = 0; i < index.length; i++) {
      const v = index[i];
      if (!slot[v]) slot[v] = own.push(v);
      local[i] = slot[v] - 1;
    }
    const at = new Float32Array(3 * own.length), look = new Float32Array(wide * own.length);
    own.forEach((v, k) => {
      for (let c = 0; c < 3; c++) at[3 * k + c] = position[3 * v + c];
      let o = k * wide;
      for (const { array, size, scale } of paint) for (let c = 0; c < size; c++) look[o++] = array[v * size + c] * scale;
    });
    const [less] = lib.simplifyWithAttributes(local, at, 3, look, wide, weights, null, 0, HEIGHT, ['LockBorder', 'ErrorAbsolute']);
    return Uint32Array.from(less, (k) => own[k]);
  });
}

/** Far blocks of the ground with fewer triangles, once a worker has worked them out. Until then, and without one, everything stays fine. */
export class CoarseGround {
  private readonly blocks: { geometry: T.BufferGeometry; box: T.Box3; fine: T.BufferAttribute; coarse?: T.BufferAttribute }[];
  private worker?: Worker;

  constructor(meshes: readonly T.Mesh[]) {
    this.blocks = meshes.filter((m) => m.geometry.index?.array instanceof Uint32Array).map(({ geometry }) => ({ geometry, box: geometry.boundingBox!, fine: geometry.index! }));
    if (!this.blocks.length || typeof Worker === 'undefined') return;
    const { position, ...rest } = this.blocks[0].geometry.attributes as Record<string, T.BufferAttribute>;
    const top = (a: T.TypedArray) => (a instanceof Uint8Array ? 255 : a instanceof Int8Array ? 127 : a instanceof Uint16Array ? 65535 : 32767);
    const paint = Object.values(rest).map((a) => ({ array: a.array as T.TypedArray, size: a.itemSize, scale: a.normalized ? 1 / top(a.array as T.TypedArray) : 1 }));
    try {
      const worker = this.worker = new Worker(new URL('./coarseGround.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<Uint32Array[]>) => {
        if (this.worker) data.forEach((index, i) => { this.blocks[i].coarse = new T.BufferAttribute(index, 1); });
        this.dispose();
      };
      worker.onerror = (e) => { e.preventDefault(); this.dispose(); };
      worker.postMessage({ position: position.array as Float32Array, paint, blocks: this.blocks.map((b) => b.fine.array as Uint32Array) } satisfies GroundJob);
    } catch { this.dispose(); }
  }

  /** Before each picture. `high`: dots of the picture from top to bottom. One block changes at a time: its new triangles have to go to the chip. */
  update(camera: T.PerspectiveCamera, high: number): void {
    const from = Math.max(NEAR, (HEIGHT * high) / (2 * DOT * Math.tan((camera.fov * Math.PI) / 360)));
    for (const { geometry, box, fine, coarse } of this.blocks) {
      if (!coarse) continue;
      const far = box.distanceToPoint(camera.position) > (geometry.index === coarse ? BACK * from : from);
      if (geometry.index === (far ? coarse : fine)) continue;
      geometry.index = far ? coarse : fine;
      return;
    }
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = undefined;
  }
}
