import * as T from 'three';
import type { DeckAt, FireDeck } from './fireDeck';
import type { Encounters } from './encounters';
import { flameOf } from './sorcerer';
import type { CharacterView, GroundSampler, RainMarkView } from '../../core/contract';

// One batch for the whole storm. Sample each little square independently: a step
// must end in a cut edge, never a ramp down to the next tread or under a bridge.
const N = 13, cells = N * N;
const vertexShader = /* glsl */ `
  attribute vec4 foot;  // centre of this piece, half width in metres
  attribute vec2 tileData; // offset in the mark
  attribute vec4 corners; // heights shared on a slope, split across steps
  attribute float heat;
  varying vec2 at; varying float hot;
  void main() {
    if (heat < 0.) { gl_Position = vec4(2., 2., 2., 1.); return; }
    vec2 local = position.xy * 2.;
    vec2 d = local * foot.w;
    vec2 heights = local.y < 0. ? corners.xy : corners.zw;
    vec3 p = foot.xyz + vec3(d.x, local.x < 0. ? heights.x : heights.y, d.y);
    at = tileData.xy + local / ${N}.; hot = heat;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
  }`;
const fragmentShader = /* glsl */ `
  varying vec2 at; varying float hot;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(31.3, 79.7))) * 43758.54); }
  void main() {
    float r = length(at);
    if (r >= 1.) discard;
    // Fixed, broken ash edge at the patch radius. Only the light inside draws in.
    float grain = hash(floor(at * 45. + vec2(2.*sin(at.y*17.), 3.*cos(at.x*13.))));
    float vein = sin(19.*at.x + 4.*sin(8.*at.y)) * cos(22.*at.y - 6.*at.x);
    float glow = 1. - smoothstep(0., 1. - .56*hot, r);
    float spark = smoothstep(.77, 1., grain + .18*vein);
    float ember = clamp(.27 + .17*vein + .54*spark + (.26 + .65*hot)*glow, 0., 1.);
    vec3 c = mix(vec3(.027,.006,.052), vec3(.38,.04,.98), ember);
    c = mix(c, vec3(.99,.78,1.), glow*(.25 + .74*hot) + .35*spark*hot);
    float edge = 1. - smoothstep(.81 + .13*grain, 1., r);
    gl_FragColor = vec4(c, edge * (.54 + .24*hot + .22*ember));
    #include <colorspace_fragment>
  }`;

export class RainMarks {
  private readonly geometry = new T.InstancedBufferGeometry();
  private readonly material = new T.ShaderMaterial({ vertexShader, fragmentShader, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2, side: T.DoubleSide, forceSinglePass: true });
  readonly mesh = new T.Mesh(this.geometry, this.material);
  private readonly slots: { x: number; y: number; z: number; radius: number; used: boolean; deck: FireDeck }[] = [];
  private foot!: T.InstancedBufferAttribute;
  private tileData!: T.InstancedBufferAttribute;
  private corners!: T.InstancedBufferAttribute;
  private heights = new Float32Array((N + 1) ** 2);
  private heat!: T.InstancedBufferAttribute;
  constructor(private scene: T.Scene) {
    const plane = new T.PlaneGeometry();
    this.geometry.setAttribute('position', plane.getAttribute('position')); this.geometry.setIndex(plane.index);
    this.mesh.name = 'Rain embers'; this.mesh.frustumCulled = this.mesh.visible = false;
    scene.add(this.mesh);
  }
  private reserve(n: number) {
    this.geometry.dispose();
    this.foot = new T.InstancedBufferAttribute(new Float32Array(n * cells * 4), 4);
    this.tileData = new T.InstancedBufferAttribute(new Float32Array(n * cells * 2), 2);
    this.corners = new T.InstancedBufferAttribute(new Float32Array(n * cells * 4), 4);
    this.geometry.setAttribute('corners', this.corners);
    this.heat = new T.InstancedBufferAttribute(new Float32Array(n), 1, false, cells);
    this.geometry.setAttribute('foot', this.foot); this.geometry.setAttribute('tileData', this.tileData); this.geometry.setAttribute('heat', this.heat);
    this.slots.length = 0;
  }
  private lay(i: number, m: RainMarkView, sample?: GroundSampler) {
    const half = m.radius / N, stride = N + 1;
    for (let k = 0; k < this.heights.length; k++) {
      const x = m.x + (2 * (k % stride) - N) * half, z = m.z + (2 * Math.floor(k / stride) - N) * half;
      this.heights[k] = sample?.(x, z, m.y).y ?? m.y;
    }
    for (let k = 0; k < cells; k++) {
      const u = (2 * (k % N) + 1 - N) / N, v = (2 * Math.floor(k / N) + 1 - N) / N;
      const x = m.x + m.radius * u, z = m.z + m.radius * v, g = sample?.(x, z, m.y);
      const y = g?.y ?? m.y, normal = g?.normal, j = i * cells + k;
      const slope = normal ? -1 / Math.max(.35, normal.y) : 0;
      this.foot.setXYZW(j, x, y + .025, z, Math.abs(y - m.y) > m.radius ? 0 : half);
      this.tileData.setXY(j, u, v);
      const start = k + Math.floor(k / N);
      for (let c = 0; c < 4; c++) {
        const dy = this.heights[start + (c & 1) + (c >> 1) * stride] - y;
        const tangent = half * slope * ((c & 1 ? 1 : -1) * (normal?.x ?? 0) + (c & 2 ? 1 : -1) * (normal?.z ?? 0));
        this.corners.array[j * 4 + c] = Math.abs(dy - tangent) < .12 ? dy : tangent;
      }
    }
    this.foot.needsUpdate = this.tileData.needsUpdate = this.corners.needsUpdate = true;
  }
  update(views: readonly CharacterView[], sample?: GroundSampler, deckAt?: DeckAt, effects?: Encounters) {
    let count = 0;
    for (const v of views) count += v.rainMarks?.length ?? 0;
    if (!count) { this.clear(); return; }
    if (!this.heat || count > this.heat.count) this.reserve(Math.max(24, count));
    // Keep surviving spots in their slots when an earlier group lands. Only the
    // clock changes per frame; no more terrain queries until a new spot appears.
    for (const s of this.slots) s.used = false;
    this.heat.array.fill(-1);
    for (const v of views) if (v.rainMarks) for (const m of v.rainMarks) {
      let i = this.slots.findIndex(s => !s.used && s.x === m.x && s.y === m.y && s.z === m.z && s.radius === m.radius);
      if (i < 0) {
        i = this.slots.length < this.heat.count ? this.slots.length : this.slots.findIndex(s => !s.used);
        const deck = deckAt?.(m, m.radius);
        this.slots[i] = { x: m.x, y: m.y, z: m.z, radius: m.radius, used: true, deck };
        if (!deck) this.lay(i, m, sample);
      }
      this.slots[i].used = true;
      const heat = 1 - T.MathUtils.clamp(m.left / Math.max(.001, m.of), 0, 1), deck = this.slots[i].deck;
      if (!deck) { this.heat.setX(i, heat); continue; }
      // No painted tiles on a built floor. Keep the original terrain cue untouched.
      effects?.rainWarning(m, m.radius, heat, deck, flameOf(this.scene));
    }
    this.heat.needsUpdate = true; this.geometry.instanceCount = this.slots.length * cells; this.mesh.visible = true;
  }
  clear() { this.mesh.visible = false; this.slots.length = 0; }
  dispose() { this.mesh.removeFromParent(); this.material.dispose(); this.geometry.dispose(); }
}
