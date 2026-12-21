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
//
// LIFETIME: the shadow-variant step keeps its depth materials (two ShadowWarmSets per renderer, lit and zero-light,
// at most 2 × 512 MeshDepthMaterials) for as long as the renderer lives, so a later warm-up reuses them and acquires no
// program. Whoever disposes a renderer that was warmed must call `disposeShadowWarmSets(renderer)` FIRST: after
// `renderer.dispose()` the materials' dispose no longer reaches that renderer's program cache, and the programs stay.
// (The game's renderer lives as long as the page and is never disposed.)
//
// FROZEN SHADOWS: the shadow-depth step only draws into LIVE shadow maps (updating every frame, or with an update
// pending). A frozen one (autoUpdate off, nothing pending) is left untouched, so the depth variants of casters seen only
// by frozen lights are not warmed.
import * as THREE from 'three';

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
  /** shadow casters drawn once on their own depth material (exposeShadowVariants) */
  shadowCasters: number;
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
  /** (optional in the CPU tests) the shadow map: its type decides the depth material's side, as in three */
  shadowMap?: { enabled: boolean; type: THREE.ShadowMapType; needsUpdate: boolean; autoUpdate?: boolean };
};

/** three's shadow-pass side for a caster's material (WebGLShadowMap: front ↔ back swapped, except for VSM) */
const SHADOW_SIDE: Record<number, THREE.Side> = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide };

/**
 * Shadow-depth variants. Opaque casters without their own depth material share ONE three.js MeshDepthMaterial whose
 * side / map / alphaTest are rewritten per caster, and whose program is re-picked only when a checked flag changes
 * (instancing, skinning, …) — so which variant gets built depends on the draw order, and culling changes that order
 * mid-run (perf found a new depth program on first sight of the gorge deck, the grove and leg 3's barrier: 2–7 ms on a
 * quiet machine, 178–414 ms under load). Every program three can pick for the shared material is the one for some
 * caster's OWN state, so: give each such caster a temporary depth material set exactly as three sets the shared one for
 * it, draw once, and take it away (programs are cached by their parameters, not by material, so the shared material finds
 * them). Returns the restore function; `count` = casters given one.
 *
 * The temporary depth materials are OWNED by `set` (a ShadowWarmSet), one per distinct depth state, and REUSED by every
 * later warm-up: a material keeps the programs it was given, so warming again acquires nothing new and the programs'
 * use counts stay put (Sol, #453: fresh materials per warm-up, never disposed, grew them by one per warm-up). They are
 * not disposed after the draw on purpose: dropping a program's last user DESTROYS it, which would undo the warm-up
 * (three's own shared depth material only acquires that program on the frame it first needs it). `set.dispose()`
 * releases them all (the set is bounded: past `max` states a caster is skipped and counted in `stats.skipped`).
 */
export function exposeShadowVariants(roots: readonly THREE.Object3D[], shadowType: THREE.ShadowMapType, stats: { casters: number; skipped?: number } = { casters: 0 }, set: ShadowWarmSet = new ShadowWarmSet()): () => void {
  const given: THREE.Object3D[] = [];
  const restore = () => {
    for (const o of given) o.customDepthMaterial = undefined;
  };
  try {
    for (const root of roots)
      root.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        if (!o.castShadow || !m || Array.isArray(m) || o.customDepthMaterial) return;
        const r = o as Renderable;
        if (!(r.isMesh || r.isPoints || r.isLine)) return;
        const d = set.depthFor(m as DepthSource, shadowType);
        if (!d) {
          stats.skipped = (stats.skipped ?? 0) + 1;
          return;
        }
        given.push(o);
        o.customDepthMaterial = d;
        stats.casters++;
      });
  } catch (e) {
    restore();
    throw e;
  }
  return restore;
}

type DepthSource = THREE.Material & { map?: THREE.Texture | null; alphaMap?: THREE.Texture | null; displacementMap?: THREE.Texture | null; displacementScale?: number; displacementBias?: number; wireframe?: boolean };

/**
 * The warm-up's own depth materials: one per distinct depth state (side, maps, alpha test, clipping, displacement,
 * wireframe, visibility), created once and reused, at most `max` of them; `dispose()` releases them (and so their
 * programs, once nothing else uses those). The game keeps one set per renderer for the run (see `warmUp`).
 */
export class ShadowWarmSet {
  private readonly byKey = new Map<string, THREE.MeshDepthMaterial>();
  private readonly ids = new WeakMap<object, number>();
  private nextId = 1;
  constructor(readonly max = 512) {}
  get size(): number {
    return this.byKey.size;
  }
  private id(o: object | null | undefined): number {
    if (!o) return 0;
    let n = this.ids.get(o);
    if (n === undefined) this.ids.set(o, (n = this.nextId++));
    return n;
  }
  /** The depth material three's shared one would be for `mm` (WebGLShadowMap.getDepthMaterial); null past `max`. */
  depthFor(mm: DepthSource, shadowType: THREE.ShadowMapType): THREE.MeshDepthMaterial | null {
    const side = mm.shadowSide !== null ? mm.shadowSide : shadowType === THREE.VSMShadowMap ? mm.side : SHADOW_SIDE[mm.side];
    const alphaTest = mm.alphaToCoverage ? 0.5 : mm.alphaTest;
    const planes = mm.clippingPlanes && mm.clippingPlanes.length ? mm.clippingPlanes : null;
    const key = [+mm.visible, +!!mm.wireframe, side, this.id(mm.alphaMap), alphaTest, this.id(mm.map), +mm.clipShadows, this.id(planes), +mm.clipIntersection, this.id(mm.displacementMap), mm.displacementScale ?? 1, mm.displacementBias ?? 0].join('|');
    let d = this.byKey.get(key);
    if (d) return d;
    if (this.byKey.size >= this.max) return null;
    d = new THREE.MeshDepthMaterial(); // as three's shared one (WebGLShadowMap: default, basic depth packing)
    d.visible = mm.visible;
    d.wireframe = !!mm.wireframe;
    d.side = side;
    d.alphaMap = mm.alphaMap ?? null;
    d.alphaTest = alphaTest;
    d.map = mm.map ?? null;
    d.clipShadows = mm.clipShadows;
    d.clippingPlanes = mm.clippingPlanes;
    d.clipIntersection = mm.clipIntersection;
    d.displacementMap = mm.displacementMap ?? null;
    d.displacementScale = mm.displacementScale ?? 1;
    d.displacementBias = mm.displacementBias ?? 0;
    this.byKey.set(key, d);
    return d;
  }
  dispose(): void {
    for (const d of this.byKey.values()) d.dispose();
    this.byKey.clear();
  }
}

/** Per renderer: the two warm sets (lit, zero-light) every warm-up on it reuses. */
const warmSets = new WeakMap<object, { lit: ShadowWarmSet; dark: ShadowWarmSet }>();
function setsFor(renderer: object): { lit: ShadowWarmSet; dark: ShadowWarmSet } {
  let s = warmSets.get(renderer);
  if (!s) warmSets.set(renderer, (s = { lit: new ShadowWarmSet(), dark: new ShadowWarmSet() }));
  return s;
}
/** Release the warm-up's depth materials for `renderer`; the next warm-up makes new ones. Call it BEFORE `renderer.dispose()` (after it, the
 *  programs these materials hold are no longer released: see the file header). */
export function disposeShadowWarmSets(renderer: object): void {
  const s = warmSets.get(renderer);
  if (!s) return;
  s.lit.dispose();
  s.dark.dispose();
  warmSets.delete(renderer);
}

type ShadowLight = THREE.Object3D & { isLight?: boolean; shadow?: { needsUpdate: boolean; autoUpdate: boolean } };
/**
 * Snapshot the shadow update flags the warm-up can touch: the renderer's shadow map's, and every shadow light's in
 * `roots` (the main scene AND the extra scenes: their draws run shadow passes too). The restore writes the saved
 * values back onto `renderer.shadowMap` AS IT IS THEN (a context loss and restore during compileAsync gives the renderer
 * a NEW shadow map: Sol, #453) and onto the map seen at the start if that is another one. Returns the main scene's
 * lights whose shadow is LIVE as the caller left it (updating every frame, or an update pending: the ones the
 * shadow-variant draws may force), whether the renderer's shadow map was live, and the restore.
 */
function saveShadowFlags(renderer: WarmRenderer, scene: THREE.Object3D, roots: readonly THREE.Object3D[]): { lights: ShadowLight[]; mapLive: boolean; restore: () => void } {
  const lights: ShadowLight[] = [];
  const all = new Set<ShadowLight>();
  const collect = (root: THREE.Object3D, main: boolean) =>
    root.traverse((o) => {
      const l = o as ShadowLight;
      if (!l.isLight || !l.shadow) return;
      if (main && (l.shadow.autoUpdate || l.shadow.needsUpdate)) lights.push(l);
      all.add(l);
    });
  collect(scene, true);
  for (const r of roots) if (r !== scene) collect(r, false);
  const sm0 = renderer.shadowMap;
  const smNeeds = sm0?.needsUpdate;
  const smAuto = sm0?.autoUpdate;
  const saved = [...all].map((l) => [l, l.shadow!.needsUpdate, l.shadow!.autoUpdate] as const);
  return {
    lights,
    mapLive: !!sm0 && (sm0.autoUpdate !== false || sm0.needsUpdate),
    restore: () => {
      for (const m of new Set([renderer.shadowMap, sm0])) {
        if (!m || smNeeds === undefined) continue;
        m.needsUpdate = smNeeds;
        if (smAuto !== undefined) m.autoUpdate = smAuto;
      }
      for (const [l, needs, auto] of saved) {
        l.shadow!.needsUpdate = needs;
        l.shadow!.autoUpdate = auto;
      }
    },
  };
}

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
  // the shadow update flags (the renderer's and each light's) as the caller left them: every draw below may clear them
  // (three resets them after a shadow pass), and the shadow-variant draws force them on; restored whatever happens
  // (Sol, #453: a finished warm-up cleared a requested update; a failed one left a forced one set)
  const flags = saveShadowFlags(renderer, scene, [scene, ...extra.map((x) => x.scene)]);
  try {
    return await warmUpInner(renderer, scene, camera, draw, extra, variants, flags.mapLive ? flags.lights : null);
  } finally {
    flags.restore();
  }
}

function hasShadowLight(scene: THREE.Object3D): boolean {
  let any = false;
  scene.traverse((o) => {
    const l = o as ShadowLight;
    if (l.isLight && l.shadow) any = true;
  });
  return any;
}

/** `lights`: the main scene's live shadow lights; null = the shadow map is frozen (no shadow-variant step). */
async function warmUpInner(renderer: WarmRenderer, scene: THREE.Scene, camera: THREE.Camera, draw: () => void, extra: readonly WarmExtra[], variants: readonly WarmVariant[], lights: readonly ShadowLight[] | null): Promise<WarmStats> {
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
  // 5. shadow-depth variants (see exposeShadowVariants): one more draw with every caster on its own depth material.
  //    ONLY into LIVE shadow maps: a forced pass re-renders a light's map with every hidden caster exposed, and a FROZEN
  //    map (autoUpdate off, no update pending) would keep that until its owner next updates it (Sol, #453: a hidden
  //    box's shadow stayed on the floor). So a frozen renderer map skips this step, and a frozen light is not forced:
  //    the depth variants of casters seen only by frozen lights are NOT warmed (their first update may add programs).
  //    A live map's contents are redrawn by the game's next frame (every frame, or by the pending update restored below).
  const sm = renderer.shadowMap;
  let casters = 0;
  const allFrozen = lights !== null && lights.length === 0 && hasShadowLight(scene);
  if (sm?.enabled && lights !== null && !allFrozen) {
    const cs = { casters: 0 };
    const sets = setsFor(renderer);
    // a shadow pass is drawn for the live lights even where the game updates them on demand (flags come back after)
    const force = () => {
      sm.needsUpdate = true;
      for (const l of lights) l.shadow!.needsUpdate = true;
    };
    // (a) with the light state of the frames so far
    let undo = exposeShadowVariants([scene], sm.type, cs, sets.lit);
    try {
      force();
      withExposure(renderer, [scene], draw, stats);
    } finally {
      undo();
    }
    // (b) three runs a frame's shadow pass BEFORE it sets up that frame's lights, so the depth programs it picks carry
    //     the PREVIOUS render's light counts. After a render that saw no lights (the post's sight-through passes render
    //     the scene on layers without them) those counts are all 0, and the next shadow pass compiled zero-light depth
    //     variants mid-run (perf, 2026-12-21: on the first sight-through in the grove and on leg 3). So: one render that
    //     sees no lights (a camera on an unused layer: nothing drawn), then the shadow-variant draw again with the OTHER
    //     set's depth materials (a depth material has lights = false: one used lit never re-picks its program for none)
    const dark = camera.clone();
    dark.layers.set(31);
    withExposure(renderer, [scene], () => renderer.render(scene, dark), stats);
    undo = exposeShadowVariants([scene], sm.type, { casters: 0 }, sets.dark);
    try {
      force();
      withExposure(renderer, [scene], draw, stats);
    } finally {
      undo();
    }
    casters = cs.casters;
  }
  const p2 = renderer.info.programs?.length ?? 0;
  lastWarm = { ms: performance.now() - t0, programs: p2 - p0, drawPrograms: p2 - p1, objects: stats.objects, batches: stats.batches, extras: extra.length, variants: variants.length, shadowCasters: casters };
  return lastWarm;
}

/** Resolve after `n` animation frames (let a renderer build what it creates lazily on its first sync). */
export function frames(n: number): Promise<void> {
  return new Promise((res) => {
    const step = () => (n-- <= 0 ? res() : requestAnimationFrame(step));
    step();
  });
}
