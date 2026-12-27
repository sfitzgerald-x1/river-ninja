import * as T from 'three';
import type { Box3 } from '../../core/math';
import type { Solid } from '../../core/contract';
import { WindDrift } from './wind';

export type GardenField = { texture: T.DataTexture; bounds: T.Vector4 };

/** Sample the same four neighbouring texels as the vertex shader. Outside the court there is no litter. */
export function gardenContact({ texture, bounds: b }: GardenField, x: number, z: number) {
  const { data, width, height } = texture.image;
  if (!data) return;
  const u = (x - b.x) * b.z * width - .5, v = (z - b.y) * b.w * height - .5;
  if (u < 0 || v < 0 || u >= width - 1 || v >= height - 1) return;
  const i = Math.floor(u), j = Math.floor(v), dx = u - i, dz = v - j;
  for (let c = 1; c <= 3; c++) {
    const k = 4 * (i + width * j) + c, t = k + 4 * width;
    const a = data[k] + dx * (data[k + 4] - data[k]), d = data[t] + dx * (data[t + 4] - data[t]);
    if (a + dz * (d - a) > 255 * (c === 3 ? .45 : .56)) return c;
  }
}

/** Most flakes ever drawn; `intensity` scales the instance count, not the alpha. */
export const SNOW_CAP = 2000;
/** Most pollen motes ever drawn in the low valley. */
export const POLLEN_CAP = 900;

// Both fields wrap a box around the camera, so they never run out whatever the path does,
// and all motion is computed on the GPU from static per-mote seeds: the CPU writes a few
// uniforms a frame. Defines pick the motion and the brush.
const vertex = /* glsl */ `
  attribute vec4 seed;
#ifdef GARDEN
  uniform sampler2D gardenMap;
  uniform vec4 gardenBounds;
#endif
  uniform float time, fog;
  uniform vec3 eye, box;
  uniform vec2 drift; // the way the air has come (m): see wind.ts
#ifdef ROOFED
  // The roof mask: per 0.5 m column round the camera, the highest underside of anything overhead (see RoofMask).
  uniform sampler2D roof;
  uniform vec3 roofGrid; // x, z of the grid's corner; the cell size
  uniform float roofN;
  float under(vec2 cell, float y) {
    if (any(lessThan(cell, vec2(0.0))) || any(greaterThanEqual(cell, vec2(roofN)))) return 0.0;
    return step(y, texture2D(roof, (cell + 0.5) / roofN).r);
  }
  // 0 in the open, 1 under a roof: the four nearest columns blended, so flakes fade over half a metre at an eave.
  float roofed(vec3 p) {
    vec2 u = (p.xz - roofGrid.xy) / roofGrid.z - 0.5, i = floor(u), f = u - i;
    return mix(mix(under(i, p.y), under(i + vec2(1.0, 0.0), p.y), f.x),
               mix(under(i + vec2(0.0, 1.0), p.y), under(i + vec2(1.0, 1.0), p.y), f.x), f.y);
  }
#endif
  varying vec2 vUv;
  varying float vFade, vSeed, vKind, vTwinkle;
  void main() {
    float s = seed.w;
  #ifdef POLLEN
    // Hovering motes, barely rising or sinking, with a few seed fluffs. The wind takes each by its own share, the light ones further.
    float fall = -0.04 + 0.12 * fract(s * 7.13);
    vec3 p = seed.xyz * box + vec3(0.0, -fall * time, 0.0);
    p.xz += drift * (0.22 + 0.3 * fract(s * 17.7));
    p.y += 0.1 * sin(time * (0.33 + 0.2 * s) + s * 17.0);
    vKind = step(0.86, fract(s * 11.3));
    float size = mix(0.07 + 0.06 * fract(s * 3.7), 0.15 + 0.06 * fract(s * 5.3), vKind);
    // Pollen turns in the light: a slow, out-of-step glint.
    vTwinkle = 0.5 + 0.5 * sin(time * (1.1 + 1.4 * fract(s * 2.9)) + s * 50.0);
    float near = 0.6, far = 7.5;
  #else
    // Snow: falling 0.55–1.15 m/s, a little unevenly, carried by the wind (each flake by its own share). It never swings sideways.
    float fall = 0.55 + 0.6 * fract(s * 7.13);
    vec3 p = seed.xyz * box + vec3(0.0, -fall * time, 0.0);
    p.xz += drift * (0.75 + 0.5 * fract(s * 17.7));
    p.y += 0.1 * sin(time * (0.7 + 0.5 * s) + s * 40.0);
    vKind = 0.0; vTwinkle = 1.0;
    float size = 0.09 + 0.15 * fract(s * 3.7);
    float near = 0.7, far = 9.0;
  #endif
    vec3 rel = mod(p - eye + 0.5 * box, box) - 0.5 * box;
    vec4 view = viewMatrix * vec4(eye + rel, 1.0);
    float a = s * 6.283 + time * (0.3 + 0.4 * fract(s * 5.1));
    view.xy += mat2(cos(a), sin(a), -sin(a), cos(a)) * (position.xy * vec2(size, size * 0.8));
    float dist = -view.z;
    // Fade in past the lens (never a blot over the HUD), out at the box walls (no popping
    // when a mote wraps) and into the fog with distance.
    vec3 edge = abs(rel) / (0.5 * box);
    vFade = smoothstep(near, near + 1.1, dist) * (1.0 - smoothstep(0.72, 1.0, max(edge.x, max(edge.y, edge.z))))
      * exp(-pow(fog * dist, 2.0)) * (1.0 - smoothstep(far * 0.72, far, dist));
  #ifdef GARDEN
    // Sample *after* wrapping and wind drift, not at the camera or the seed.
    vec2 uv = (eye.xz + rel.xz - gardenBounds.xy) * gardenBounds.zw;
    vec4 seasons = texture2D(gardenMap, clamp(uv, 0., 1.)); // pure winter border
    #ifdef POLLEN
      vec2 eyeUV = (eye.xz - gardenBounds.xy) * gardenBounds.zw;
      if (all(greaterThanEqual(eyeUV, vec2(0.))) && all(lessThanEqual(eyeUV, vec2(1.))))
        vFade *= smoothstep(.35, .95, seasons.r);
    #else
      vFade *= smoothstep(.55, .92, seasons.a);
    #endif
  #endif
  #ifdef ROOFED
    // Sky particles never fall indoors.
    vFade *= 1.0 - roofed(eye + rel);
    if (vFade < 0.003) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  #endif
    vUv = position.xy * 2.0; vSeed = s;
    gl_Position = projectionMatrix * view;
  }`;

// Shared by falling snow and the snow lifted at heart wells.
export const snowBrush = /* glsl */ `
  vec2 washEdge(vec2 uv, float a, float seed) {
    float edge = 0.78 + 0.13 * sin(a * 3.0 + seed * 31.0) + 0.06 * sin(a * 7.0 + seed * 57.0);
    float dry = 0.72 + 0.28 * smoothstep(-0.2, 0.6, sin(uv.x * 13.0 + uv.y * 4.0 + seed * 90.0));
    return vec2(edge, dry);
  }
  vec4 snowDab(vec2 brush, float r, vec3 core, vec3 rim) {
    float body = 1.0 - smoothstep(brush.x * 0.55, brush.x, r);
    return vec4(mix(core, rim, smoothstep(brush.x * 0.25, brush.x * 0.95, r)), body * brush.y * 0.86);
  }`;
const fragment = /* glsl */ `
  ${snowBrush}
  uniform vec3 core, rim, hub, hair;
  varying vec2 vUv;
  varying float vFade, vSeed, vKind, vTwinkle;
  void main() {
    float r = length(vUv), a = atan(vUv.y, vUv.x);
    vec3 color; float alpha;
    if (vKind > 0.5) {
      // Seed fluff: a pale hub and fine radial hairs, dry-brushed.
      float hairs = pow(abs(sin(a * 5.0 + vSeed * 20.0)), 18.0) * (1.0 - smoothstep(0.3, 1.0, r));
      float centre = 1.0 - smoothstep(0.0, 0.26, r);
      alpha = max(centre * 0.9, hairs * 0.6) * vFade;
      color = mix(hair, hub, centre);
    } else {
      // A wash blotch, not a dot: a wobbling edge, a darker bleed at the rim and a few
      // dry-brush bristle gaps across it.
      vec2 brush = washEdge(vUv, a, vSeed);
    #ifdef POLLEN
      float edge = brush.x, dry = brush.y;
      // A loaded gold dab inside a faint warm bloom, brightening as it turns to the light.
      float dab = 1.0 - smoothstep(edge * 0.28, edge * 0.5, r), bloom = 1.0 - smoothstep(0.2, 1.0, r);
      alpha = max(dab * dry * (0.55 + 0.4 * vTwinkle), bloom * 0.22 * vTwinkle) * vFade;
      color = mix(core, rim, smoothstep(edge * 0.1, edge * 0.5, r));
    #else
      vec4 dab = snowDab(brush, r, core, rim);
      alpha = dab.a * vFade;
      color = dab.rgb;
    #endif
    }
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(color, alpha);
  }`;

interface Look { name: string; cap: number; box: T.Vector3; pollen: boolean; core: string; rim: string; roofed?: boolean }

/** Whatever the roof mask reads: the solids overlapping a box (the VFX's live physics world, or one built from the level). */
export interface SolidQuery { querySolids(b: Box3): readonly Solid[] }

/**
 * Where the sky is covered, round the camera: a 48 × 48 grid of 0.5 m columns (24 m, wider than the snow's 18 m box),
 * each holding the highest underside of any solid over it within reach (below it a flake is indoors), or -1e9 in the
 * open. Rebuilt only when the camera has moved 2 m from the grid's centre or 1.5 s have passed (gates); between
 * rebuilds it costs nothing. The flakes test it on the GPU, blending the four nearest columns so they fade at an
 * eave instead of popping.
 */
export class RoofMask {
  static readonly N = 48;
  static readonly CELL = 0.5;
  /** Only roofs within this height above the camera count (snow's box reaches 6 m above it). */
  static readonly REACH = 36;
  readonly data = new Float32Array(RoofMask.N * RoofMask.N);
  readonly texture = new T.DataTexture(this.data, RoofMask.N, RoofMask.N, T.RedFormat, T.FloatType);
  /** The grid's corner (x, z) and cell size, as the shader reads it. */
  readonly grid = new T.Vector3(0, 0, RoofMask.CELL);
  /** Rebuilds so far (for tests and the cost report). */
  builds = 0;
  private cx = NaN; private cz = NaN; private cy = NaN; private at = -Infinity;
  private probe: Box3 = { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };
  constructor() {
    this.texture.minFilter = this.texture.magFilter = T.NearestFilter;
    this.texture.wrapS = this.texture.wrapT = T.ClampToEdgeWrapping;
    this.data.fill(-1e9); this.texture.needsUpdate = true;
  }
  /** The world renderer's drawn overhead cover (roofs and eaves reaching past their collision slabs): static boxes;
   *  everything in or under one is covered. */
  private cover: readonly Box3[] = [];
  // The garden appends its eaves to the live list after init. A replacement
  // list (even of equal length) always invalidates the grid in setCover.
  private builtCoverCount = 0;
  setCover(cover: readonly Box3[]) { this.cover = cover; this.at = -Infinity; }
  /** Rebuild if the camera has moved on or the mask is stale; `false` when nothing changed. */
  update(world: SolidQuery | undefined, x: number, y: number, z: number, time: number) {
    const fresh = Math.abs(x - this.cx) < 2 && Math.abs(z - this.cz) < 2 && Math.abs(y - this.cy) < 2 && time - this.at < 1.5 && time >= this.at;
    if (fresh && this.cover.length === this.builtCoverCount) return false;
    this.build(world, x, y, z); this.at = time;
    return true;
  }
  /**
   * Mark every column whose centre lies over `b`'s footprint as covered from `top` down: a solid's underside (a flake
   * inside a solid is hidden by the solid anyway), or a drawn roof's top, since its box holds a sloping roof whose
   * underside rises inward from `min.y` (a flake in that box is under the roof, bar a sliver above its outer slope).
   */
  private over(b: Box3, y: number, top = b.min.y) {
    const { N, CELL, REACH } = RoofMask, ox = this.grid.x, oz = this.grid.y;
    const bottom = top;
    if (b.min.y > y + REACH || b.max.y < y - 8) return;
    const i0 = Math.max(0, Math.ceil((b.min.x - ox) / CELL - 0.5)), i1 = Math.min(N - 1, Math.floor((b.max.x - ox) / CELL - 0.5));
    const j0 = Math.max(0, Math.ceil((b.min.z - oz) / CELL - 0.5)), j1 = Math.min(N - 1, Math.floor((b.max.z - oz) / CELL - 0.5));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * N + i;
      if (bottom > this.data[k]) this.data[k] = bottom;
    }
  }
  build(world: SolidQuery | undefined, x: number, y: number, z: number) {
    const { N, CELL, REACH } = RoofMask, half = N * CELL / 2;
    this.cx = x; this.cz = z; this.cy = y; this.builds++;
    this.builtCoverCount = this.cover.length;
    const ox = Math.floor((x - half) / CELL) * CELL, oz = Math.floor((z - half) / CELL) * CELL;
    this.grid.set(ox, oz, CELL);
    this.data.fill(-1e9);
    if (world) {
      const b = this.probe;
      b.min.x = ox; b.min.z = oz; b.max.x = ox + N * CELL; b.max.z = oz + N * CELL;
      b.min.y = y - 8; b.max.y = y + REACH;
      for (const s of world.querySolids(b)) this.over(s.box, y);
    }
    // The drawn roofs: a column is covered if either a solid or a drawn roof lies over it.
    const x0 = ox, x1 = ox + N * CELL, z0 = oz, z1 = oz + N * CELL;
    for (const c of this.cover) if (c.max.x >= x0 && c.min.x <= x1 && c.max.z >= z0 && c.min.z <= z1) this.over(c, y, c.max.y);
    this.texture.needsUpdate = true;
  }
  /** The shader's own test, on the CPU: 0 in the open, 1 under a roof, blended across an eave. */
  covered(x: number, y: number, z: number) {
    const { N } = RoofMask, u = (x - this.grid.x) / this.grid.z - 0.5, v = (z - this.grid.y) / this.grid.z - 0.5;
    const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
    const under = (a: number, b: number) => a < 0 || b < 0 || a >= N || b >= N ? 0 : y <= this.data[b * N + a] ? 1 : 0;
    const lerp = (p: number, q: number, t: number) => p + (q - p) * t;
    return lerp(lerp(under(i, j), under(i + 1, j), fu), lerp(under(i, j + 1), under(i + 1, j + 1), fu), fv);
  }
  dispose() { this.texture.dispose(); }
}

/** A pooled field of painted motes around the camera: one instanced draw, no per-frame allocation. */
class Field {
  private readonly air = new WindDrift();
  readonly mesh: T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial>;
  protected uniforms = {
    time: { value: 0 }, eye: { value: new T.Vector3() }, box: { value: new T.Vector3() }, drift: { value: new T.Vector2() },
    fog: { value: 0 }, core: { value: new T.Color() }, rim: { value: new T.Color() },
    hub: { value: new T.Color('#fbf8ef') }, hair: { value: new T.Color('#9c968b') },
  };
  /** Where the sky is covered (snow only: it falls from the sky; pollen is valley air). */
  readonly roof?: RoofMask;
  constructor(scene: T.Scene, private look: Look) {
    if (look.roofed) {
      this.roof = new RoofMask();
      Object.assign(this.uniforms, { roof: { value: this.roof.texture }, roofGrid: { value: this.roof.grid }, roofN: { value: RoofMask.N } });
    }
    const quad = new T.PlaneGeometry(1, 1), geometry = new T.InstancedBufferGeometry();
    geometry.index = quad.index; geometry.setAttribute('position', quad.getAttribute('position'));
    // Deterministic seeds (golden-ratio walks) so captures and tests repeat.
    const seeds = new Float32Array(look.cap * 4);
    for (let i = 0; i < look.cap; i++) {
      seeds[4 * i] = (i * 0.6180339887) % 1; seeds[4 * i + 1] = (i * 0.7548776662) % 1;
      seeds[4 * i + 2] = (i * 0.5698402910) % 1; seeds[4 * i + 3] = (i * 0.4142135624 + 0.137) % 1;
    }
    geometry.setAttribute('seed', new T.InstancedBufferAttribute(seeds, 4));
    this.uniforms.box.value.copy(look.box);
    this.uniforms.core.value.set(look.core); this.uniforms.rim.value.set(look.rim);
    const material = new T.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: vertex, fragmentShader: fragment,
      defines: { ...(look.pollen ? { POLLEN: '' } : {}), ...(look.roofed ? { ROOFED: '' } : {}) },
      transparent: true, depthWrite: false, depthTest: true, side: T.DoubleSide, toneMapped: false,
    });
    this.mesh = new T.Mesh(geometry, material);
    this.mesh.name = look.name;
    // The field wraps around the camera; bounds would always contain it.
    this.mesh.frustumCulled = false;
    // Below every VFX batch (5–8): telegraphs and hit marks paint over the weather.
    this.mesh.renderOrder = 4;
    geometry.instanceCount = 0; this.mesh.visible = false;
    scene.add(this.mesh);
  }
  setGarden(field?: GardenField) {
    const m = this.mesh.material;
    if (field) {
      m.defines.GARDEN = 1;
      m.uniforms.gardenMap = { value: field.texture };
      m.uniforms.gardenBounds = { value: field.bounds };
    } else {
      if (!m.defines.GARDEN) return;
      delete m.defines.GARDEN;
      delete m.uniforms.gardenMap;
      delete m.uniforms.gardenBounds;
    }
    m.needsUpdate = true;
  }
  /** `intensity` 0..1 scales the count. Zero hides the mesh: no draw call and no work. */
  update(intensity: number, time: number, camera: T.Camera, fog?: T.Fog | T.FogExp2 | null, world?: SolidQuery) {
    const count = Math.round(this.look.cap * Math.max(0, Math.min(1, intensity)));
    this.mesh.geometry.instanceCount = count; this.mesh.visible = count > 0;
    if (!count) return;
    const u = this.uniforms;
    u.time.value = time; u.eye.value.setFromMatrixPosition(camera.matrixWorld);
    const e = u.eye.value;
    this.roof?.update(world, e.x, e.y, e.z, time);
    this.air.to(time); u.drift.value.set(this.air.x, this.air.z);
    // Fade with the scene's own mist (FogExp2 density), a little stronger: motes are small.
    u.fog.value = fog && 'density' in fog ? fog.density * 9 : 0.05;
  }
  dispose() {
    this.roof?.dispose();
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose(); this.mesh.material.dispose();
  }
}

/** Falling ink-wash snow: grey-white blotches with a grey rim, 18 × 12 × 18 m around the camera. */
export class Snow extends Field {
  constructor(scene: T.Scene) {
    super(scene, { name: 'Ink snow', cap: SNOW_CAP, box: new T.Vector3(18, 12, 18), pollen: false, core: '#f6f3ec', rim: '#6f7a87', roofed: true });
  }
}

/** Low-valley air: gold pollen dabs that glint as they turn, and a few seed fluffs, hovering
 * 12 × 6 × 12 m around the camera. */
export class Pollen extends Field {
  constructor(scene: T.Scene) {
    super(scene, { name: 'Ink pollen', cap: POLLEN_CAP, box: new T.Vector3(12, 6, 12), pollen: true, core: '#eaa83a', rim: '#a35a19' });
  }
}
