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
// ONCE EACH: everything is drawn once, in shares (`parts`). The later steps draw only what is new in them: a variant the
// objects it changed or brought in (`changedBy`), the shadow step one caster of every make (`oneOfEachMake`). Drawing the
// whole valley again in every step was 28,000 draws and 119 million triangles for a dozen programs. And each picture is
// finished on the chip before the next is sent (`drained`): several in flight at once each hold memory of their own.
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
// SHADOWS: the warm-up only ever draws into shadow maps that REDRAW FROM SCRATCH EVERY FRAME (the renderer's
// shadowMap.autoUpdate and the light's shadow.autoUpdate both on): their next frame overwrites whatever the exposed
// draws put there. Every ON-DEMAND map (autoUpdate off, an update pending or not) is held still for the whole warm-up
// (its pending update stays pending, for the game's own next frame), so no hidden caster can be baked into one (Sol,
// #453). The depth variants of casters seen only by on-demand or frozen lights are therefore not warmed. (The game's
// sun auto-updates.)
import * as THREE from 'three';
import { numbersOf } from '../render/world/oneCopy';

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
  /** (absent in a fake) the chip's own interface, to wait until it is done */
  getContext?(): unknown;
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
 * them). Returns the restore function; `count` = casters given one, `given` = who they are.
 *
 * The temporary depth materials are OWNED by `set` (a ShadowWarmSet), one per distinct depth state, and REUSED by every
 * later warm-up: a material keeps the programs it was given, so warming again acquires nothing new and the programs'
 * use counts stay put (Sol, #453: fresh materials per warm-up, never disposed, grew them by one per warm-up). They are
 * not disposed after the draw on purpose: dropping a program's last user DESTROYS it, which would undo the warm-up
 * (three's own shared depth material only acquires that program on the frame it first needs it). `set.dispose()`
 * releases them all (the set is bounded: past `max` states a caster is skipped and counted in `stats.skipped`).
 */
export function exposeShadowVariants(roots: readonly THREE.Object3D[], shadowType: THREE.ShadowMapType, stats: { casters: number; skipped?: number } = { casters: 0 }, set: ShadowWarmSet = new ShadowWarmSet(), given: THREE.Object3D[] = []): () => void {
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
        // (without normals it is another program, and three does not pick anew for a material it has one for: the Water Guardian's shadow was built at his feet)
        const d = set.depthFor(m as DepthSource, shadowType, !!(o as THREE.Mesh).geometry?.attributes?.normal);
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
  depthFor(mm: DepthSource, shadowType: THREE.ShadowMapType, normals = true): THREE.MeshDepthMaterial | null {
    const side = mm.shadowSide !== null ? mm.shadowSide : shadowType === THREE.VSMShadowMap ? mm.side : SHADOW_SIDE[mm.side];
    const alphaTest = mm.alphaToCoverage ? 0.5 : mm.alphaTest;
    const planes = mm.clippingPlanes && mm.clippingPlanes.length ? mm.clippingPlanes : null;
    const key = [+normals, +mm.visible, +!!mm.wireframe, side, this.id(mm.alphaMap), alphaTest, this.id(mm.map), +mm.clipShadows, this.id(planes), +mm.clipIntersection, this.id(mm.displacementMap), mm.displacementScale ?? 1, mm.displacementBias ?? 0].join('|');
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
 * a NEW shadow map: Sol, #453) and onto the map seen at the start if that is another one. `hold()` stills every
 * ON-DEMAND map for the warm-up (the renderer's map and each light whose autoUpdate is off: needsUpdate cleared, so no
 * draw of the warm-up updates it); call it again after anything that may replace `renderer.shadowMap`. Returns the main
 * scene's AUTO-UPDATING shadow lights, whether the renderer's map auto-updates, hold and restore.
 */
function saveShadowFlags(renderer: WarmRenderer, scene: THREE.Object3D, roots: readonly THREE.Object3D[]): { lights: ShadowLight[]; mapAuto: boolean; hold: () => void; restore: () => void } {
  const lights: ShadowLight[] = [];
  const all = new Set<ShadowLight>();
  const collect = (root: THREE.Object3D, main: boolean) =>
    root.traverse((o) => {
      const l = o as ShadowLight;
      if (!l.isLight || !l.shadow) return;
      if (main && l.shadow.autoUpdate) lights.push(l);
      all.add(l);
    });
  collect(scene, true);
  for (const r of roots) if (r !== scene) collect(r, false);
  const sm0 = renderer.shadowMap;
  type ShadowMapFlags = NonNullable<WarmRenderer['shadowMap']>;
  // each renderer map's OWN saved request: the entry map's as the caller left it; a replacement (a context restore during
  // the compile) starts from the entry map's saved request (three carries the flags forward to it, and the warm-up may
  // have been holding the entry map's down), never the other way
  const mapNeeds = new Map<ShadowMapFlags, boolean>();
  if (sm0) mapNeeds.set(sm0, sm0.needsUpdate);
  const smAuto = sm0?.autoUpdate;
  const saved = [...all].map((l) => ({ l, needs: l.shadow!.needsUpdate, auto: l.shadow!.autoUpdate }));
  const mapAuto = !!sm0 && sm0.autoUpdate !== false;
  // STICKY: the warm-up never raises a needsUpdate itself (three's renders only clear them), so any flag found raised
  // was asked for by the caller meanwhile (e.g. while compileAsync was pending): fold it into the saved value before
  // each hold and at the restore, so a request is never dropped (Sol, #453)
  const fold = () => {
    const live = renderer.shadowMap;
    if (live && sm0 && !mapNeeds.has(live)) mapNeeds.set(live, mapNeeds.get(sm0)!); // forward only
    for (const [m, needs] of mapNeeds) if (m.needsUpdate && !needs) mapNeeds.set(m, true);
    for (const e of saved) if (e.l.shadow!.needsUpdate) e.needs = true;
  };
  return {
    lights,
    mapAuto,
    hold: () => {
      fold();
      const m = renderer.shadowMap;
      if (m && !mapAuto) {
        m.autoUpdate = false;
        m.needsUpdate = false;
      }
      for (const e of saved) if (!e.auto) e.l.shadow!.needsUpdate = false;
    },
    restore: () => {
      fold();
      for (const [m, needs] of mapNeeds) {
        m.needsUpdate = needs;
        if (smAuto !== undefined) m.autoUpdate = smAuto;
      }
      for (const e of saved) {
        e.l.shadow!.needsUpdate = e.needs;
        e.l.shadow!.autoUpdate = e.auto;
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

/** `scene`'s drawn objects in `n` shares of about the same weight (bytes of shapes and textures not in an earlier share): for each share, everybody else. */
/** What one more draw weighs, in bytes: its own numbers for the chip. Without it thousands of small things that share shapes and pictures all end up in the last share. */
const DRAW = 65536;
export function shares(scene: THREE.Object3D, n: number): THREE.Object3D[][] {
  const all: [THREE.Object3D, number][] = [];
  const known = new Set<object>();
  let sum = 0;
  const once = (o: object | null | undefined, bytes: number) => (!o || known.has(o) ? 0 : (known.add(o), bytes));
  scene.traverse((o) => {
    const r = o as Renderable & { geometry?: THREE.BufferGeometry; material?: THREE.Material | THREE.Material[] };
    if (!(r.isMesh || r.isPoints || r.isLine || r.isSprite)) return;
    let w = DRAW;
    for (const a of [...Object.values(r.geometry?.attributes ?? {}), r.geometry?.index]) w += once(a?.array, a?.array.byteLength ?? 0);
    for (const m of [r.material ?? []].flat())
      for (const t of [...Object.values(m), ...Object.values((m as THREE.ShaderMaterial).uniforms ?? {}).map((u) => u?.value)])
        if ((t as THREE.Texture | null)?.isTexture) {
          const { source, image } = t as THREE.Texture & { image: { width?: number; height?: number } | null };
          w += once(source, 4 * (image?.width ?? 0) * (image?.height ?? 0));
        }
    all.push([o, w]);
    sum += w;
  });
  const of: number[] = [];
  let at = 0;
  for (const [, w] of all) {
    of.push(Math.min(n - 1, Math.floor((n * at) / (sum || 1))));
    at += w;
  }
  return Array.from({ length: n }, (_, k) => all.filter((__, i) => of[i] !== k).map(([o]) => o));
}

/** Run `fn` while `objects` are on no layer (their children keep theirs, and the lights shine as ever). */
function withoutObjects(objects: readonly THREE.Object3D[], fn: () => void): void {
  const masks = objects.map((o) => o.layers.mask);
  try {
    for (const o of objects) o.layers.mask = 0;
    fn();
  } finally {
    objects.forEach((o, i) => (o.layers.mask = masks[i]));
  }
}

type Drawn = Renderable & { geometry?: THREE.BufferGeometry; material?: THREE.Material | THREE.Material[] };
const isDrawn = (o: THREE.Object3D): o is Drawn => !!((o as Drawn).isMesh || (o as Drawn).isPoints || (o as Drawn).isLine || (o as Drawn).isSprite);
const drawnIn = (scene: THREE.Object3D): Drawn[] => {
  const all: Drawn[] = [];
  scene.traverse((o) => { if (isDrawn(o)) all.push(o); });
  return all;
};

/** Everything of a material that can choose another program or pipeline state: its plain fields, its defines and its own key. As they are, not
 *  written out: the shaders' texts are among them, and copies of those for the whole valley were 220 MB a time at the fullest moment of a start. */
function stateOf(m: THREE.Material): unknown[] {
  const own = m.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey;
  const state: unknown[] = [m.onBeforeCompile, own ? m.customProgramCacheKey() : null, JSON.stringify((m as THREE.ShaderMaterial).defines ?? null)];
  for (const [name, v] of Object.entries(m)) if (v === null || typeof v !== 'object' && typeof v !== 'function') state.push(name, v);
  return state;
}
/** What `scene`'s objects are drawn with now. The function returned tells who is new or drawn differently since, for a draw of only those. */
export function changedBy(scene: THREE.Object3D): () => Set<THREE.Object3D> {
  const states = new Map<THREE.Material, unknown[]>(), worn = new Map<THREE.Object3D, unknown[]>();
  const wears = (o: Drawn) => [o.material ?? [], o.customDepthMaterial ?? []].flat() as THREE.Material[];
  /** All of it, and how much of which shape: the fire wreath lies in the scene with nothing to draw until its variant gives it a triangle. */
  const look = (o: Drawn) => [o.geometry, o.geometry?.drawRange.start, o.geometry?.drawRange.count, (o.geometry as THREE.InstancedBufferGeometry | undefined)?.instanceCount, o.count, o.layers.mask, ...wears(o)];
  for (const o of drawnIn(scene)) {
    worn.set(o, look(o));
    for (const m of wears(o)) if (!states.has(m)) states.set(m, stateOf(m));
  }
  return () => {
    const same = new Map<THREE.Material, boolean>();
    const kept = (m: THREE.Material) => {
      let k = same.get(m);
      if (k === undefined) {
        const was = states.get(m), now = stateOf(m);
        same.set(m, (k = was?.length === now.length && now.every((v, i) => Object.is(v, was[i]))));
      }
      return k;
    };
    return new Set(drawnIn(scene).filter((o) => {
      const before = worn.get(o), now = look(o);
      return !before || before.length !== now.length || now.some((v, i) => v !== before[i]) || !wears(o).every(kept);
    }));
  };
}

/** Of the casters that wear a depth material of `exposeShadowVariants`, the smallest of every make: the same depth material on
 *  the same kind of object with the same layout of points draws with the same program and the same pipeline state. */
export function oneOfEachMake(casters: readonly THREE.Object3D[]): Set<THREE.Object3D> {
  const best = new Map<string, [THREE.Object3D, number]>();
  for (const o of casters as readonly (Drawn & { skeleton?: THREE.Skeleton; instanceColor?: unknown; morphTexture?: unknown; isBatchedMesh?: boolean })[]) {
    const { attributes = {}, morphAttributes = {}, index } = o.geometry ?? {};
    const layout = Object.entries(attributes).map(([name, a]) => {
      const { data } = a as THREE.InterleavedBufferAttribute;
      return [name, numbersOf(data ?? a as THREE.BufferAttribute), a.itemSize, a.normalized, data?.stride, (a as THREE.InterleavedBufferAttribute).offset, (a as THREE.InstancedBufferAttribute).meshPerAttribute];
    });
    const key = JSON.stringify([o.type, o.customDepthMaterial!.uuid, layout, index && numbersOf(index), Object.entries(morphAttributes).map(([k, l]) => [k, l?.length]),
      !!o.isInstancedMesh, !!o.instanceColor, !!o.morphTexture, !!o.isBatchedMesh, o.skeleton?.bones.length, o.matrixWorld.determinant() < 0,
      o.layers.mask]); // (whoever stands on a layer of his own, as behind the garden's south wall, may not be drawn just now: he can't stand in for the others)
    const size = Math.min(index?.count ?? attributes.position?.count ?? 0, o.geometry?.drawRange.count ?? 0) || Infinity, had = best.get(key); // (nor can an empty shape)
    if (!had || size < had[1]) best.set(key, [o, size]);
  }
  return new Set([...best.values()].map(([o]) => o));
}

/** ms a whole warm-up waits for the chip, at most. */
const WAITS_MS = 6000;

/** Resolves once the chip has finished what was sent so far, or after `ms`: then it goes on as it did before. (It asks every few ms; in a tab
 *  behind others, where a timer takes a second, without one.) */
export async function drained(renderer: Pick<WarmRenderer, 'getContext'>, ms = 1500): Promise<void> {
  const gl = renderer.getContext?.() as WebGL2RenderingContext | undefined;
  const fence = gl?.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!gl || !fence) return breath();
  const end = performance.now() + ms;
  gl.flush();
  do await (document.hidden ? breath() : new Promise((go) => setTimeout(go, 2))); while (gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.UNSIGNALED && !gl.isContextLost() && performance.now() < end);
  gl.deleteSync(fence);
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

export async function warmUp(renderer: WarmRenderer, scene: THREE.Scene, camera: THREE.Camera, draw: () => void, extra: readonly WarmExtra[] = [], variants: readonly WarmVariant[] = [], parts = 1): Promise<WarmStats> {
  // the shadow update flags (the renderer's and each light's) as the caller left them: every on-demand map is held
  // still during the warm-up and every flag comes back after, whatever happens (Sol, #453)
  const flags = saveShadowFlags(renderer, scene, [scene, ...extra.map((x) => x.scene)]);
  try {
    flags.hold();
    return await warmUpInner(renderer, scene, camera, draw, extra, variants, flags.mapAuto ? flags.lights : null, flags.hold, parts);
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

/** `lights`: the main scene's auto-updating shadow lights; null = the renderer's map is on demand (no shadow-variant
 *  step). `hold`: re-stills the on-demand maps (after the compile, which a context restore may give a new map). */
async function warmUpInner(renderer: WarmRenderer, scene: THREE.Scene, camera: THREE.Camera, draw: () => void, extra: readonly WarmExtra[], variants: readonly WarmVariant[], lights: readonly ShadowLight[] | null, hold: () => void, parts: number): Promise<WarmStats> {
  const t0 = performance.now();
  const p0 = renderer.info.programs?.length ?? 0;
  // 1. compile: the synchronous part of compileAsync creates every program for the CURRENT target; it then waits
  //    (without blocking the main thread where KHR_parallel_shader_compile exists) until they are linked
  const compiled = withExposure(renderer, [scene], () => renderer.compileAsync(scene, camera));
  await compiled;
  hold();
  const p1 = renderer.info.programs?.length ?? 0;
  // 2. one real draw of everything through the game's own passes and targets (pipeline states, shadow depth,
  //    the post target's colour space)
  const stats = { objects: 0, batches: 0 };
  /** Between two pictures. All waits together end after WAITS_MS: a chip that never answers must not add a second and a half for every one of them. */
  let left = WAITS_MS;
  const settled = async () => {
    const since = performance.now();
    await (left > 0 ? drained(renderer, Math.min(1500, left)) : breath());
    left -= performance.now() - since;
  };
  // (this draw also sends every shape and texture to the graphics chip, 0.9 s in one go on a phone: `parts` sends them ahead)
  for (const others of parts > 1 ? shares(scene, parts) : [[]]) {
    withExposure(renderer, [scene], () => withoutObjects(others, draw), stats);
    await settled();
  }
  if (parts > 1) stats.objects /= parts, stats.batches /= parts; // (every share exposes everybody)
  /** One picture of these objects alone. */
  const drawOnly = (who: ReadonlySet<THREE.Object3D>) => withExposure(renderer, [scene], () => withoutObjects(drawnIn(scene).filter((o) => !who.has(o)), draw), stats);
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
  await settled();
  // 4. play-only material states: one draw each of what they change, the state restored whatever happens
  for (const v of variants) {
    const changed = changedBy(scene);
    try {
      v.apply();
      drawOnly(changed());
    } finally {
      v.restore(); // (after a partial apply too)
    }
    await settled();
  }
  // 5. shadow-depth variants (see exposeShadowVariants): one more draw with one caster of every make on its own depth material.
  //    ONLY into maps that redraw from scratch every frame (the renderer's map and the light auto-updating: see the
  //    file header): the hidden casters exposed for these draws are gone from them on the game's next frame. On-demand
  //    maps are held still (hold), so the step is skipped when the renderer's map is on demand or no auto-updating
  //    light remains.
  const sm = renderer.shadowMap;
  let casters = 0;
  const noAutoLight = lights !== null && lights.length === 0 && hasShadowLight(scene);
  if (sm?.enabled && lights !== null && !noAutoLight) {
    const cs = { casters: 0 };
    const sets = setsFor(renderer);
    // (a) with the light state of the frames so far
    let given: THREE.Object3D[] = [];
    let undo = exposeShadowVariants([scene], sm.type, cs, sets.lit, given);
    try {
      drawOnly(oneOfEachMake(given));
    } finally {
      undo();
    }
    await settled(); // (none between the two draws of (b): the second needs the light state the first leaves)
    // (b) three runs a frame's shadow pass BEFORE it sets up that frame's lights, so the depth programs it picks carry
    //     the PREVIOUS render's light counts. After a render that saw no lights (the post's sight-through passes render
    //     the scene on layers without them) those counts are all 0, and the next shadow pass compiled zero-light depth
    //     variants mid-run (perf, 2026-12-21: on the first sight-through in the grove and on leg 3). So: one render that
    //     sees no lights (a camera on an unused layer: nothing drawn), then the shadow-variant draw again with the OTHER
    //     set's depth materials (a depth material has lights = false: one used lit never re-picks its program for none)
    const dark = camera.clone();
    dark.layers.set(31);
    withExposure(renderer, [scene], () => renderer.render(scene, dark), stats);
    undo = exposeShadowVariants([scene], sm.type, { casters: 0 }, sets.dark, (given = []));
    try {
      drawOnly(oneOfEachMake(given));
    } finally {
      undo();
    }
    casters = cs.casters;
  }
  const p2 = renderer.info.programs?.length ?? 0;
  lastWarm = { ms: performance.now() - t0, programs: p2 - p0, drawPrograms: p2 - p1, objects: stats.objects, batches: stats.batches, extras: extra.length, variants: variants.length, shadowCasters: casters };
  return lastWarm;
}

/** Lets clicks and pictures through between two long steps. No timer: in a tab behind others one takes a second. */
export const breath = (): Promise<void> =>
  new Promise((go) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      go();
    };
    port2.postMessage(0);
  });

/** Resolve after `n` animation frames (let a renderer build what it creates lazily on its first sync). */
export function frames(n: number): Promise<void> {
  return new Promise((res) => {
    const step = () => (n-- <= 0 ? res() : requestAnimationFrame(step));
    step();
  });
}
