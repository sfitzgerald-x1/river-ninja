import * as T from 'three';

/** Most flakes ever drawn; `intensity` scales the instance count, not the alpha. */
export const SNOW_CAP = 2000;
/** Most pollen motes ever drawn in the low valley. */
export const POLLEN_CAP = 900;

// Both fields wrap a box around the camera, so they never run out whatever the path does,
// and all motion is computed on the GPU from static per-mote seeds: the CPU writes a few
// uniforms a frame. Defines pick the motion and the brush.
const vertex = /* glsl */ `
  attribute vec4 seed;
  uniform float time, fog;
  uniform vec3 eye, box;
  uniform vec2 wind;
  varying vec2 vUv;
  varying float vFade, vSeed, vKind, vTwinkle;
  void main() {
    float s = seed.w;
  #ifdef POLLEN
    // Hovering motes: a slow meander and bob, barely rising or sinking, with a few seed fluffs.
    float fall = -0.04 + 0.12 * fract(s * 7.13);
    vec3 p = seed.xyz * box + vec3(wind.x, -fall, wind.y) * time;
    p.x += 0.6 * sin(time * (0.21 + 0.17 * s) + s * 40.0) + 0.15 * sin(time * 1.3 + s * 9.0);
    p.y += 0.35 * sin(time * (0.33 + 0.2 * s) + s * 17.0);
    p.z += 0.5 * cos(time * (0.19 + 0.15 * s) + s * 23.0);
    vKind = step(0.86, fract(s * 11.3));
    float size = mix(0.07 + 0.06 * fract(s * 3.7), 0.15 + 0.06 * fract(s * 5.3), vKind);
    // Pollen turns in the light: a slow, out-of-step glint.
    vTwinkle = 0.5 + 0.5 * sin(time * (1.1 + 1.4 * fract(s * 2.9)) + s * 50.0);
    float near = 0.6, far = 7.5;
  #else
    // Snow: falling 0.55–1.15 m/s with a sway.
    float fall = 0.55 + 0.6 * fract(s * 7.13);
    vec3 p = seed.xyz * box + vec3(wind.x, -fall, wind.y) * time;
    p.x += 0.34 * sin(time * (0.7 + 0.5 * s) + s * 40.0);
    p.z += 0.26 * cos(time * (0.6 + 0.4 * s) + s * 23.0);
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
    vUv = position.xy * 2.0; vSeed = s;
    gl_Position = projectionMatrix * view;
  }`;

const fragment = /* glsl */ `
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
      float edge = 0.78 + 0.13 * sin(a * 3.0 + vSeed * 31.0) + 0.06 * sin(a * 7.0 + vSeed * 57.0);
      float dry = 0.72 + 0.28 * smoothstep(-0.2, 0.6, sin(vUv.x * 13.0 + vUv.y * 4.0 + vSeed * 90.0));
    #ifdef POLLEN
      // A loaded gold dab inside a faint warm bloom, brightening as it turns to the light.
      float dab = 1.0 - smoothstep(edge * 0.28, edge * 0.5, r), bloom = 1.0 - smoothstep(0.2, 1.0, r);
      alpha = max(dab * dry * (0.55 + 0.4 * vTwinkle), bloom * 0.22 * vTwinkle) * vFade;
      color = mix(core, rim, smoothstep(edge * 0.1, edge * 0.5, r));
    #else
      float body = 1.0 - smoothstep(edge * 0.55, edge, r);
      alpha = body * dry * vFade * 0.86;
      color = mix(core, rim, smoothstep(edge * 0.25, edge * 0.95, r));
    #endif
    }
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(color, alpha);
  }`;

interface Look { name: string; cap: number; box: T.Vector3; pollen: boolean; core: string; rim: string }

/** A pooled field of painted motes around the camera: one instanced draw, no per-frame allocation. */
class Field {
  readonly mesh: T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial>;
  protected uniforms = {
    time: { value: 0 }, eye: { value: new T.Vector3() }, box: { value: new T.Vector3() }, wind: { value: new T.Vector2() },
    fog: { value: 0 }, core: { value: new T.Color() }, rim: { value: new T.Color() },
    hub: { value: new T.Color('#fbf8ef') }, hair: { value: new T.Color('#9c968b') },
  };
  constructor(scene: T.Scene, private look: Look) {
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
      uniforms: this.uniforms, vertexShader: vertex, fragmentShader: fragment, defines: look.pollen ? { POLLEN: '' } : {},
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
  /** `intensity` 0..1 scales the count. Zero hides the mesh: no draw call and no work. */
  update(intensity: number, time: number, camera: T.Camera, fog?: T.Fog | T.FogExp2 | null) {
    const count = Math.round(this.look.cap * Math.max(0, Math.min(1, intensity)));
    this.mesh.geometry.instanceCount = count; this.mesh.visible = count > 0;
    if (!count) return;
    const u = this.uniforms;
    u.time.value = time; u.eye.value.setFromMatrixPosition(camera.matrixWorld);
    // A slow sway with gusts, mostly across the valley; pollen barely feels it.
    const gust = (0.55 + 0.35 * Math.sin(time * 0.23) + 0.15 * Math.sin(time * 0.71 + 1.3)) * (this.look.pollen ? 0.25 : 1);
    u.wind.value.set(0.62 * gust, 0.21 * gust);
    // Fade with the scene's own mist (FogExp2 density), a little stronger: motes are small.
    u.fog.value = fog && 'density' in fog ? fog.density * 9 : 0.05;
  }
  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose(); this.mesh.material.dispose();
  }
}

/** Falling ink-wash snow: grey-white blotches with a grey rim, 18 × 12 × 18 m around the camera. */
export class Snow extends Field {
  constructor(scene: T.Scene) {
    super(scene, { name: 'Ink snow', cap: SNOW_CAP, box: new T.Vector3(18, 12, 18), pollen: false, core: '#f6f3ec', rim: '#6f7a87' });
  }
}

/** Low-valley air: gold pollen dabs that glint as they turn, and a few seed fluffs, hovering
 * 12 × 6 × 12 m around the camera. */
export class Pollen extends Field {
  constructor(scene: T.Scene) {
    super(scene, { name: 'Ink pollen', cap: POLLEN_CAP, box: new T.Vector3(12, 6, 12), pollen: true, core: '#eaa83a', rim: '#a35a19' });
  }
}
