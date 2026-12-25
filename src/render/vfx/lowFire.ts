import * as T from 'three';
import type { Flame } from './sorcerer';
import { sendFirst, type UploadRange } from './ink';

// Fire that burns low on the ground: her ring, her line and the patches they leave. Many separate flames of every height
// and width, each grown from a rising noise field like the fire on her court's walls (ward.ts), painted from far to near
// so that they merge into one fire: no band, no frame, no line on the floor. Ink only at the tips, gold only in the cores.
// One draw call; hidden while nothing burns. A sorcerer's burns in his own colours: his rim's outside, his black within, his white heart low in the core.
const vertexShader = /* glsl */ `
  attribute vec4 aFoot; attribute vec4 aShape; attribute vec2 aRoom; // x y z seed; width height lean his(0/1); room to the left, to the right (m)
  varying vec2 vAt; varying vec2 vSize; varying float vSeed; varying float vHis; varying float vOff; varying vec2 vRoom;
  void main() {
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = normalize(vec3(0., 1., 0.) + .3 * vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]));
    float k = position.y + .5;
    vAt = vec2(position.x * 2., k); vSize = aShape.xy * vec2(1.7, 1.); vSeed = aFoot.w; vHis = aShape.w;
    vec3 p = aFoot.xyz + right * (position.x * aShape.x * 1.7 + aShape.z * k * k) + up * (k * aShape.y - .02);
    vOff = position.x * aShape.x * 1.7 + aShape.z * k * k; vRoom = aRoom;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
  }`;
const fragmentShader = /* glsl */ `
  uniform float uTime; uniform vec3 uEdge; uniform vec3 uBody; uniform vec3 uHeart;
  varying vec2 vAt; varying vec2 vSize; varying float vSeed; varying float vHis; varying float vOff; varying vec2 vRoom;
  float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p) { float a = .5, s = 0.; for (int i = 0; i < 4; i++) { s += a * n2(p); p *= 2.03; a *= .5; } return s; }
  void main() {
    float y = vAt.y, t = uTime, m = vAt.x * vSize.x * .5, up = y * vSize.y;
    // The cage's overlapping feet and independent, brush-pointed tips, in the same violet ink.
    if (vHis > .5) {
      float room = min(vRoom.y - vOff, vOff + vRoom.x);
      if (room < 0.) discard;
      float phase = vSeed * 2.7;
      float bend = sin(phase + t*3. - y*5.) + .38*sin(phase*1.7 - t*4. + y*7.);
      float h = y / (.9 + .07*sin(phase+t*3.) + .03*cos(phase*2.-t*5.));
      float u = vAt.x + .27*y*bend + .15*sin(phase + 8.*y - 5.*t)*sin(3.14*y);
      float side = abs(u);
      // One brushstroke per foot. A rising notch cuts the point free, then it burns away.
      float split = fract(t*1.65 + phase);
      float ink = (.76 + .11*sin(9.*h + phase - 6.*t)) * pow(max(0., 1. - h), 1.45) - side;
      ink -= .26 * (1. - smoothstep(.005,.08,abs(h - .57 - .5*split))) * smoothstep(.0,.16,split);
      if (ink <= 0. || h >= 1.) discard;
      float vein = .5 + .5*sin(9.*u + bend + y*9.);
      vec3 col = mix(uEdge, uBody, smoothstep(.07,.26,ink)*(.68+.28*vein));
      col = mix(col, uEdge, (.35+.45*vein)*(1.-smoothstep(.02,.38,h)));
      col = mix(col, uHeart, (1.-smoothstep(.08,.48+.09*sin(phase),h))*(1.-smoothstep(.08,.51,side)));
      col = mix(col, uBody, .72*smoothstep(.38,.84,h));
      float alpha = smoothstep(0.,.035,ink)*smoothstep(0.,.12,h+.055*vein)*(1.-smoothstep(.86,1.,h));
      gl_FragColor = vec4(col, alpha*(1.-.3*smoothstep(.15,.55,h)));
      return;
    }
    // It licks: torn by a field that rises through it, warped sideways the more the higher.
    float warp = fbm(vec2(m * 3. + vSeed, up * 3.4 - t * 1.5));
    float x = vAt.x + (warp - .47) * 1.3 * y;
    float f = fbm(vec2(m * 6.5 + vSeed * 3.7 + (warp - .47) * 1.4, up * 4.2 - t * 2.9));
    float tall = .62 + .38 * n2(vec2(m * 7. + vSeed * 5.3, t * 2.1));
    float hgt = y / tall, side = abs(x) * (1.3 + 1.5 * y) + .5 * smoothstep(.16, 0., y) * abs(x); // (tapers to its tip, rounds to its foot)
    float fire = f * 1.15 + .27 - max(hgt * .92, 1.1 * smoothstep(.3, 1., side)) - smoothstep(.86, 1., y);
    // Never past what burns (a wall, a line's end), however it leans: torn off there, not cut straight.
    float room = min(vRoom.y - vOff, vOff + vRoom.x); if (room < 0.) discard; fire -= .35 * (1. - smoothstep(0., .08, room));
    if (fire <= 0.) discard;
    vec3 ink = vec3(.06, .05, .05), scarlet = vec3(.86, .12, .05), orange = vec3(1., .4, .13), ember = vec3(1., .78, .3);
    vec3 col = mix(scarlet, orange, smoothstep(.05, .28, fire));
    col = mix(col, ember, smoothstep(.4, .68, fire) * (1. - smoothstep(.3, .75, hgt)));
    // Dry bristles along the lick; ink where the brush lifts, never at the foot.
    col *= .84 + .2 * n2(vec2((m + .1 * warp) * 46. + vSeed, up * 5. - t * 1.6));
    col = mix(col, ink, (1. - smoothstep(0., .07, fire)) * .85 * smoothstep(.16, .42, y) * (1. - vHis));
    // The foot is torn, never a line.
    float a = min(1., .8 + fire) * smoothstep(0., .13, y - .1 * n2(vec2(m * 13. + vSeed, vSeed)));
    if (a < .02) discard;
    gl_FragColor = vec4(col, a);
  }`;

export class LowFire {
  readonly mesh: T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial>;
  private foot!: Float32Array; private shape!: Float32Array; private room!: Float32Array; private depth!: Float32Array;
  private buffers!: [T.InstancedBufferAttribute, Float32Array, number, UploadRange][];
  private readonly order: number[] = []; private readonly byDepth = (a: number, b: number) => this.depth[a] - this.depth[b]; // (the camera looks down -z: the farthest first)
  private readonly eye = new T.Vector3();
  count = 0;
  /** `places`: how many flames there is room for at first. It grows with what burns: every one that is given is drawn, for no flame has to mean no harm. */
  constructor(private scene: T.Scene, private places = 3000) {
    const plane = new T.PlaneGeometry(), g = new T.InstancedBufferGeometry(); g.index = plane.index; g.setAttribute('position', plane.getAttribute('position'));
    this.make(g);
    g.instanceCount = 0;
    this.mesh = new T.Mesh(g, new T.ShaderMaterial({ vertexShader, fragmentShader, uniforms: { uTime: { value: 0 }, uEdge: { value: new T.Color() }, uBody: { value: new T.Color() }, uHeart: { value: new T.Color() } }, transparent: true, depthWrite: false, side: T.DoubleSide, forceSinglePass: true }));
    this.mesh.name = 'Low fire'; this.mesh.frustumCulled = false; this.mesh.renderOrder = 2; this.mesh.visible = false; scene.add(this.mesh);
  }
  /** Buffers for `places` flames, with what was already given this frame in them. */
  private make(g: T.InstancedBufferGeometry) {
    const n = this.places, wide = (was: Float32Array | undefined, size: number) => { const a = new Float32Array(n * size); if (was) a.set(was); return a; }, attribute = (name: string, size: number) => { const a = new T.InstancedBufferAttribute(new Float32Array(n * size), size).setUsage(T.DynamicDrawUsage) as T.InstancedBufferAttribute; g.setAttribute(name, a); return a; };
    this.foot = wide(this.foot, 4); this.shape = wide(this.shape, 4); this.room = wide(this.room, 2); this.depth = new Float32Array(n);
    this.buffers = [[attribute('aFoot', 4), this.foot, 4, { start: 0, count: 0 }], [attribute('aShape', 4), this.shape, 4, { start: 0, count: 0 }], [attribute('aRoom', 2), this.room, 2, { start: 0, count: 0 }]];
  }
  /** One flame standing at `x, y, z` this frame. `lean`: how far its tip drifts to the camera's right (m). `left`, `right`: how far to each side
   *  of its foot it may be drawn at all (m). `his`: a sorcerer's
   *  colours (one robe's at a time). */
  add(x: number, y: number, z: number, seed: number, width: number, height: number, lean = 0, left = 99, right = 99, his?: Flame) {
    if (!(height > 0.02)) return;
    if (this.count >= this.places) { this.places *= 2; this.mesh.geometry.dispose(); this.make(this.mesh.geometry); }
    const i = 4 * this.count; this.foot[i] = x; this.foot[i + 1] = y; this.foot[i + 2] = z; this.foot[i + 3] = seed % 61;
    this.shape[i] = width; this.shape[i + 1] = height; this.shape[i + 2] = lean; this.shape[i + 3] = his ? 1 : 0; this.room[i / 2] = left; this.room[i / 2 + 1] = right; this.count++;
    if (his) { const u = this.mesh.material.uniforms; u.uEdge.value.copy(his.edge); u.uBody.value.copy(his.body); u.uHeart.value.copy(his.heart); }
  }
  /** Draw what was added since the last flush, far to near. */
  flush(camera: T.Camera, time: number) {
    const n = this.count, order = this.order, depth = this.depth; this.count = 0; for (let i = 0; i < n; i++) order[i] = i;
    order.length = n; this.mesh.visible = n > 0; this.mesh.geometry.instanceCount = n; if (!n) return;
    const e = this.eye.set(0, 0, 1).applyQuaternion(camera.quaternion);
    for (let k = 0; k < n; k++) { const i = order[k]; depth[i] = e.x * this.foot[4 * i] + e.y * this.foot[4 * i + 1] + e.z * this.foot[4 * i + 2]; }
    order.sort(this.byDepth);
    for (let q = 0; q < this.buffers.length; q++) {
      const [a, from, size, range] = this.buffers[q], to = a.array; for (let k = 0; k < n; k++) for (let c = 0; c < size; c++) to[size * k + c] = from[size * order[k] + c];
      sendFirst(a, range, size * n);
    }
    this.mesh.material.uniforms.uTime.value = time;
  }
  clear() { this.count = 0; this.mesh.visible = false; }
  dispose() { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
