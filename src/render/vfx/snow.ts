import * as T from 'three';

/** Most flakes ever drawn; `intensity` scales the instance count, not the alpha. */
export const SNOW_CAP = 2000;
/** Flakes live in a box that wraps around the camera (m): wide, shallow above, deep below. */
const BOX = new T.Vector3(18, 12, 18);

const vertex = /* glsl */ `
  attribute vec4 seed;
  uniform float time, fog;
  uniform vec3 eye, box;
  uniform vec2 wind;
  varying vec2 vUv;
  varying float vFade, vSeed;
  void main() {
    // Static per-flake seed: position in the box, fall speed and sway phase. All motion is
    // computed here, so the CPU sets five uniforms a frame and nothing else.
    float s = seed.w, fall = 0.55 + 0.6 * fract(s * 7.13);
    vec3 p = seed.xyz * box + vec3(wind.x, -fall, wind.y) * time;
    p.x += 0.34 * sin(time * (0.7 + 0.5 * s) + s * 40.0);
    p.z += 0.26 * cos(time * (0.6 + 0.4 * s) + s * 23.0);
    // Wrap around the camera: the field never runs out, whatever the path does.
    vec3 rel = mod(p - eye + 0.5 * box, box) - 0.5 * box;
    vec4 view = viewMatrix * vec4(eye + rel, 1.0);
    float size = 0.09 + 0.15 * fract(s * 3.7);
    float a = s * 6.283 + time * (0.3 + 0.4 * fract(s * 5.1));
    vec2 corner = mat2(cos(a), sin(a), -sin(a), cos(a)) * (position.xy * vec2(size, size * 0.8));
    view.xy += corner;
    float dist = -view.z;
    // Fade in past the lens (never a blot over the HUD), out at the box walls (no popping
    // when a flake wraps) and into the fog with distance.
    vec3 edge = abs(rel) / (0.5 * box);
    vFade = smoothstep(0.7, 1.8, dist) * (1.0 - smoothstep(0.72, 1.0, max(edge.x, max(edge.y, edge.z))))
      * exp(-pow(fog * dist, 2.0)) * (1.0 - smoothstep(6.5, 9.0, dist));
    vUv = position.xy * 2.0; vSeed = s;
    gl_Position = projectionMatrix * view;
  }`;

const fragment = /* glsl */ `
  uniform vec3 paper, rim;
  varying vec2 vUv;
  varying float vFade, vSeed;
  void main() {
    // A wash blotch, not a dot: a wobbling edge, a grey bleed at the rim and a
    // few dry-brush bristle gaps across it.
    float r = length(vUv), a = atan(vUv.y, vUv.x);
    float edge = 0.78 + 0.13 * sin(a * 3.0 + vSeed * 31.0) + 0.06 * sin(a * 7.0 + vSeed * 57.0);
    float body = 1.0 - smoothstep(edge * 0.55, edge, r);
    float dry = 0.72 + 0.28 * smoothstep(-0.2, 0.6, sin(vUv.x * 13.0 + vUv.y * 4.0 + vSeed * 90.0));
    float alpha = body * dry * vFade * 0.86;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(mix(paper, rim, smoothstep(edge * 0.25, edge * 0.95, r)), alpha);
  }`;

/** Falling ink-wash snow around the camera: one instanced draw, pooled, no per-frame allocation. */
export class Snow {
  readonly mesh: T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial>;
  private uniforms = {
    time: { value: 0 }, eye: { value: new T.Vector3() }, box: { value: BOX.clone() }, wind: { value: new T.Vector2() },
    fog: { value: 0 }, paper: { value: new T.Color('#f6f3ec') }, rim: { value: new T.Color('#6f7a87') },
  };
  constructor(scene: T.Scene) {
    const quad = new T.PlaneGeometry(1, 1), geometry = new T.InstancedBufferGeometry();
    geometry.index = quad.index; geometry.setAttribute('position', quad.getAttribute('position'));
    // Deterministic seeds (a golden-ratio walk) so captures and tests repeat.
    const seeds = new Float32Array(SNOW_CAP * 4);
    for (let i = 0; i < SNOW_CAP; i++) {
      seeds[4 * i] = (i * 0.6180339887) % 1; seeds[4 * i + 1] = (i * 0.7548776662) % 1;
      seeds[4 * i + 2] = (i * 0.5698402910) % 1; seeds[4 * i + 3] = (i * 0.4142135624 + 0.137) % 1;
    }
    geometry.setAttribute('seed', new T.InstancedBufferAttribute(seeds, 4));
    const material = new T.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: vertex, fragmentShader: fragment,
      transparent: true, depthWrite: false, depthTest: true, side: T.DoubleSide, toneMapped: false,
    });
    this.mesh = new T.Mesh(geometry, material);
    this.mesh.name = 'Ink snow';
    // The flakes wrap around the camera; bounds would always contain it.
    this.mesh.frustumCulled = false;
    // Below every VFX batch (5–8): telegraphs and hit marks paint over falling snow.
    this.mesh.renderOrder = 4;
    geometry.instanceCount = 0; this.mesh.visible = false;
    scene.add(this.mesh);
  }
  /** `intensity` 0..1 (from `snowAt`). Zero hides the mesh: no draw call and no work. */
  update(intensity: number, time: number, camera: T.Camera, fog?: T.Fog | T.FogExp2 | null) {
    const count = Math.round(SNOW_CAP * Math.max(0, Math.min(1, intensity)));
    this.mesh.geometry.instanceCount = count; this.mesh.visible = count > 0;
    if (!count) return;
    const u = this.uniforms;
    u.time.value = time; u.eye.value.setFromMatrixPosition(camera.matrixWorld);
    // A slow sway with gusts, mostly across the valley.
    const gust = 0.55 + 0.35 * Math.sin(time * 0.23) + 0.15 * Math.sin(time * 0.71 + 1.3);
    u.wind.value.set(0.62 * gust, 0.21 * gust);
    // Fade with the scene's own mist (FogExp2 density), a little stronger: flakes are small.
    u.fog.value = fog && 'density' in fog ? fog.density * 9 : 0.05;
  }
  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose(); this.mesh.material.dispose();
  }
}
