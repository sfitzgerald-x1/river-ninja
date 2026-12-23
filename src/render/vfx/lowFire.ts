import * as T from 'three';
import type { Flame } from './sorcerer';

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
    if (vHis > .5) {
      col = mix(uEdge * (1.15 - .5 * smoothstep(0., .1, fire)), uBody, smoothstep(.13, .3, fire));
      col = mix(col, uHeart, .75 * smoothstep(.56, .8, fire) * smoothstep(.1, .24, y) * (1. - smoothstep(.3, .55, hgt))); // (in its core, never along its foot)
    }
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
  private readonly foot: Float32Array; private readonly shape: Float32Array;
  private readonly feet: T.InstancedBufferAttribute; private readonly shapes: T.InstancedBufferAttribute;
  private readonly room: Float32Array; private readonly rooms: T.InstancedBufferAttribute; private readonly yields: Uint8Array; private readonly buffers: [T.InstancedBufferAttribute, Float32Array, number][];
  private readonly depth: Float32Array; private readonly order: number[] = []; private readonly byDepth = (a: number, b: number) => this.depth[a] - this.depth[b]; // (the camera looks down -z: the farthest first)
  private readonly eye = new T.Vector3();
  count = 0;
  /** `most` flames are drawn; if there are more, those of burning ground give way, thinned evenly: never a ring's or a line's, which strike. */
  constructor(private scene: T.Scene, readonly most = 1500, private readonly capacity = 2 * most) {
    const plane = new T.PlaneGeometry(), g = new T.InstancedBufferGeometry(); g.index = plane.index; g.setAttribute('position', plane.getAttribute('position'));
    this.foot = new Float32Array(capacity * 4); this.shape = new Float32Array(capacity * 4); this.depth = new Float32Array(capacity); this.room = new Float32Array(capacity * 2); this.yields = new Uint8Array(capacity);
    g.setAttribute('aFoot', this.feet = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(T.DynamicDrawUsage) as T.InstancedBufferAttribute);
    g.setAttribute('aShape', this.shapes = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(T.DynamicDrawUsage) as T.InstancedBufferAttribute);
    g.setAttribute('aRoom', this.rooms = new T.InstancedBufferAttribute(new Float32Array(capacity * 2), 2).setUsage(T.DynamicDrawUsage) as T.InstancedBufferAttribute);
    this.buffers = [[this.feet, this.foot, 4], [this.shapes, this.shape, 4], [this.rooms, this.room, 2]];
    g.instanceCount = 0;
    this.mesh = new T.Mesh(g, new T.ShaderMaterial({ vertexShader, fragmentShader, uniforms: { uTime: { value: 0 }, uEdge: { value: new T.Color() }, uBody: { value: new T.Color() }, uHeart: { value: new T.Color() } }, transparent: true, depthWrite: false, side: T.DoubleSide, forceSinglePass: true }));
    this.mesh.name = 'Low fire'; this.mesh.frustumCulled = false; this.mesh.renderOrder = 2; this.mesh.visible = false; scene.add(this.mesh);
  }
  /** One flame standing at `x, y, z` this frame. `lean`: how far its tip drifts to the camera's right (m). `left`, `right`: how far to each side
   *  of its foot it may be drawn at all (m). `yields`: ground that burns on, which gives way first when there are too many. `his`: a sorcerer's
   *  colours (one robe's at a time). */
  add(x: number, y: number, z: number, seed: number, width: number, height: number, lean = 0, left = 99, right = 99, yields = false, his?: Flame) {
    if (this.count >= this.capacity || !(height > 0.02)) return;
    const i = 4 * this.count; this.foot[i] = x; this.foot[i + 1] = y; this.foot[i + 2] = z; this.foot[i + 3] = seed % 61;
    this.shape[i] = width; this.shape[i + 1] = height; this.shape[i + 2] = lean; this.shape[i + 3] = his ? 1 : 0; this.room[i / 2] = left; this.room[i / 2 + 1] = right; this.yields[this.count] = yields ? 1 : 0; this.count++;
    if (his) { const u = this.mesh.material.uniforms; u.uEdge.value.copy(his.edge); u.uBody.value.copy(his.body); u.uHeart.value.copy(his.heart); }
  }
  /** Draw what was added since the last flush, far to near. */
  flush(camera: T.Camera, time: number) {
    const all = this.count, order = this.order, depth = this.depth; this.count = 0; let yielding = 0; for (let i = 0; i < all; i++) yielding += this.yields[i];
    const keep = all > this.most ? Math.max(0, this.most - (all - yielding)) : yielding; let n = 0, seen = 0; order.length = all;
    for (let i = 0; i < all; i++) { if (this.yields[i]) { const k = seen++; if (Math.floor((k + 1) * keep / yielding) === Math.floor(k * keep / yielding)) continue; } order[n++] = i; }
    order.length = n; this.mesh.visible = n > 0; this.mesh.geometry.instanceCount = n; if (!n) return;
    const e = this.eye.set(0, 0, 1).applyQuaternion(camera.quaternion);
    for (let k = 0; k < n; k++) { const i = order[k]; depth[i] = e.x * this.foot[4 * i] + e.y * this.foot[4 * i + 1] + e.z * this.foot[4 * i + 2]; }
    order.sort(this.byDepth);
    for (let q = 0; q < this.buffers.length; q++) {
      const [a, from, size] = this.buffers[q], to = a.array; for (let k = 0; k < n; k++) for (let c = 0; c < size; c++) to[size * k + c] = from[size * order[k] + c];
      a.clearUpdateRanges(); a.addUpdateRange(0, size * n); a.needsUpdate = true;
    }
    this.mesh.material.uniforms.uTime.value = time;
  }
  clear() { this.count = 0; this.mesh.visible = false; }
  dispose() { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
