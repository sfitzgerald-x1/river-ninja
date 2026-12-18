// Load-time GPU warm-up: compile every shader program AND issue one real draw of every object (so ANGLE / Metal build
// their pipeline states for the actual render targets), before the player can move. Without it each material's first
// appearance on screen — a fort, a pond, a far vine LOD, a cane thicket — stalls that frame in the GPU process (measured:
// a 267 ms frame on first sight of the toll road in the ascent while the JS main thread worked 13 ms).
//
// Everything is drawn once: hidden objects are made visible and frustum culling is switched off for the duration, then
// restored. Costs one heavy frame during loading.
import type * as THREE from 'three';

export interface WarmStats {
  ms: number;
  /** programs compiled by the warm-up (compile pass + draw pass) */
  programs: number;
  drawPrograms: number;
  objects: number;
}

type Cullable = THREE.Object3D & { isMesh?: boolean; isPoints?: boolean; isLine?: boolean; isSprite?: boolean };

/**
 * @param draw renders one frame exactly as the game does (post.render(…) or renderer.render(scene, camera))
 */
export async function warmUp(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, draw: () => void): Promise<WarmStats> {
  const t0 = performance.now();
  const p0 = renderer.info.programs?.length ?? 0;
  let objects = 0;
  // flags flipped only for synchronous spans: the game loop keeps rendering normal frames between them
  const exposeAll = (): (() => void) => {
    const hidden: THREE.Object3D[] = [];
    const culled: THREE.Object3D[] = [];
    objects = 0;
    scene.traverse((o) => {
      if (!o.visible) {
        o.visible = true;
        hidden.push(o);
      }
      const c = o as Cullable;
      if (c.isMesh || c.isPoints || c.isLine || c.isSprite) {
        objects++;
        if (o.frustumCulled) {
          o.frustumCulled = false;
          culled.push(o);
        }
      }
    });
    return () => {
      for (const o of hidden) o.visible = false;
      for (const o of culled) o.frustumCulled = true;
    };
  };
  // 1. compile (the synchronous part of compileAsync creates every program; it then waits, without blocking the main
  //    thread where KHR_parallel_shader_compile exists, until they are linked)
  let restore = exposeAll();
  let compiled: Promise<unknown>;
  try {
    compiled = renderer.compileAsync(scene, camera);
  } finally {
    restore();
  }
  await compiled;
  const p1 = renderer.info.programs?.length ?? 0;
  // 2. one real draw of everything, through the game's own passes and targets (pipeline states, shadow depth programs)
  restore = exposeAll();
  try {
    draw();
  } finally {
    restore();
  }
  const p2 = renderer.info.programs?.length ?? 0;
  return { ms: performance.now() - t0, programs: p2 - p0, drawPrograms: p2 - p1, objects };
}

/** Resolve after `n` animation frames (let a renderer build what it creates lazily on its first sync). */
export function frames(n: number): Promise<void> {
  return new Promise((res) => {
    const step = () => (n-- <= 0 ? res() : requestAnimationFrame(step));
    step();
  });
}
