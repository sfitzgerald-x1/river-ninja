// Load-time GPU warm-up: compile every shader program AND issue one real draw of every object (so ANGLE / Metal build
// their pipeline states for the actual render targets), before the player can move. Without it each material's first
// appearance on screen — a fort, a pond, a far vine LOD, a cane thicket — stalls that frame in the GPU process (measured:
// a 267 ms frame on first sight of the toll road in the ascent while the JS main thread worked 13 ms).
//
// For the duration of each synchronous step every object is exposed: hidden objects are made visible, frustum culling
// is switched off, and empty instance batches (streamed forest LODs, horizon foliage, pooled VFX: InstancedMesh.count
// 0 submits no draw) get one instance. Everything — visibility, culling, instance counts and the renderer's render
// target / cube face / mip level — is snapshotted before the first mutation and restored in `finally`, also when a
// step throws. The game loop keeps rendering normal frames between the steps.
//
// Off-scene render paths (a pond's mirror scene into its own target) are only reached through `extra`: pass each
// { scene, target } there; anything not passed is not warmed.
import type * as THREE from 'three';

export interface WarmStats {
  ms: number;
  /** programs compiled by the warm-up (compile pass + draw passes) */
  programs: number;
  /** of which in the draw passes (variants `compile` cannot see: the post target's colour space, shadow depth, …) */
  drawPrograms: number;
  /** renderable objects drawn (main scene + extras) */
  objects: number;
  /** empty instance batches given one instance for the draw */
  batches: number;
  /** extra scenes drawn */
  extras: number;
  /** play-only material states drawn */
  variants: number;
}

/** A separate scene the game renders into its own target (e.g. a pond's mirror). */
/**
 * A material STATE that only appears in play (e.g. a held Phase turning the player's coats translucent: `transparent`
 * is part of three's program key, so the first Phase compiled 5 programs mid-fight). `apply` switches it on, `restore`
 * puts it back; the warm-up draws the scene once per variant, so its programs exist before spawn.
 * `restore` runs even when `apply` threw part-way, so it must tolerate a partial apply: put back the state captured
 * BEFORE apply (not undo apply's steps).
 */
export interface WarmVariant {
  name: string;
  apply(): void;
  restore(): void;
}

export interface WarmExtra {
  scene: THREE.Object3D;
  target: THREE.WebGLRenderTarget | null;
}

/** The subset of WebGLRenderer the warm-up uses (CPU-testable with a fake). */
export type WarmRenderer = Pick<THREE.WebGLRenderer, 'compileAsync' | 'getRenderTarget' | 'setRenderTarget' | 'getActiveCubeFace' | 'getActiveMipmapLevel' | 'render'> & {
  info: { programs: unknown[] | null };
};

type Renderable = THREE.Object3D & {
  isMesh?: boolean;
  isPoints?: boolean;
  isLine?: boolean;
  isSprite?: boolean;
  isInstancedMesh?: boolean;
  count?: number;
  instanceMatrix?: { count: number };
};

/**
 * Snapshot-then-expose every object under `roots`; returns the restore function. Each original value is recorded
 * BEFORE its mutation, so a throw part-way still restores exactly what was changed. Returns counts via `stats`.
 */
export function exposeAll(roots: readonly THREE.Object3D[], stats = { objects: 0, batches: 0 }): () => void {
  const hidden: THREE.Object3D[] = [];
  const culled: THREE.Object3D[] = [];
  const counts: [Renderable, number][] = [];
  const restore = () => {
    for (const o of hidden) o.visible = false;
    for (const o of culled) o.frustumCulled = true;
    for (const [o, n] of counts) o.count = n;
  };
  try {
    for (const root of roots)
      root.traverse((o) => {
        if (!o.visible) {
          hidden.push(o);
          o.visible = true;
        }
        const r = o as Renderable;
        if (!(r.isMesh || r.isPoints || r.isLine || r.isSprite)) return;
        stats.objects++;
        if (o.frustumCulled) {
          culled.push(o);
          o.frustumCulled = false;
        }
        // an empty instance batch submits no draw: give it its first slot (whatever matrix it holds) for this draw
        if (r.isInstancedMesh && !r.count && (r.instanceMatrix?.count ?? 0) > 0) {
          counts.push([r, r.count ?? 0]);
          r.count = 1;
          stats.batches++;
        }
      });
  } catch (e) {
    restore();
    throw e;
  }
  return restore;
}

/** Run `fn` with `roots` exposed and the renderer's target / cube face / mip level saved; restore all of it after. */
export function withExposure<T>(renderer: WarmRenderer, roots: readonly THREE.Object3D[], fn: () => T, stats?: { objects: number; batches: number }): T {
  const target = renderer.getRenderTarget();
  const face = renderer.getActiveCubeFace();
  const mip = renderer.getActiveMipmapLevel();
  let restore: (() => void) | null = null;
  try {
    restore = exposeAll(roots, stats);
    return fn();
  } finally {
    try {
      restore?.();
    } finally {
      renderer.setRenderTarget(target, face, mip);
    }
  }
}

/**
 * @param draw renders one frame exactly as the game does (post.render(…) or renderer.render(scene, camera))
 * @param extra off-scene render paths to warm too (each drawn into its own target with `camera`)
 */
/** The last warm-up's stats (read by the perf page's load report). */
export let lastWarm: WarmStats | null = null;

export async function warmUp(renderer: WarmRenderer, scene: THREE.Scene, camera: THREE.Camera, draw: () => void, extra: readonly WarmExtra[] = [], variants: readonly WarmVariant[] = []): Promise<WarmStats> {
  const t0 = performance.now();
  const p0 = renderer.info.programs?.length ?? 0;
  // 1. compile: the synchronous part of compileAsync creates every program for the CURRENT target; it then waits
  //    (without blocking the main thread where KHR_parallel_shader_compile exists) until they are linked
  const compiled = withExposure(renderer, [scene], () => renderer.compileAsync(scene, camera));
  await compiled;
  const p1 = renderer.info.programs?.length ?? 0;
  // 2. one real draw of everything through the game's own passes and targets (pipeline states, shadow depth,
  //    the post target's colour space)
  const stats = { objects: 0, batches: 0 };
  withExposure(renderer, [scene], draw, stats);
  // 3. the off-scene paths, each into its own target
  for (const x of extra)
    withExposure(
      renderer,
      [x.scene],
      () => {
        renderer.setRenderTarget(x.target);
        renderer.render(x.scene, camera);
      },
      stats,
    );
  // 4. play-only material states: one draw each, the state restored whatever happens
  for (const v of variants) {
    try {
      v.apply();
      withExposure(renderer, [scene], draw, stats);
    } finally {
      v.restore(); // (after a partial apply too)
    }
  }
  const p2 = renderer.info.programs?.length ?? 0;
  lastWarm = { ms: performance.now() - t0, programs: p2 - p0, drawPrograms: p2 - p1, objects: stats.objects, batches: stats.batches, extras: extra.length, variants: variants.length };
  return lastWarm;
}

/** Resolve after `n` animation frames (let a renderer build what it creates lazily on its first sync). */
export function frames(n: number): Promise<void> {
  return new Promise((res) => {
    const step = () => (n-- <= 0 ? res() : requestAnimationFrame(step));
    step();
  });
}
