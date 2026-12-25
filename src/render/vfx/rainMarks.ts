import * as T from 'three';
import type { DeckAt, FireDeck } from './fireDeck';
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
  #ifdef DECK
    uniform sampler2D bounds;
    varying vec2 worldXZ;
    flat varying ivec2 row;
    bool onFloor() {
      bool floorHere = false;
      for (int i = 0; i < row.y; i++) {
        vec4 b = texelFetch(bounds, ivec2(i, row.x), 0);
        vec2 d = abs(worldXZ - b.xy);
        bool hit = b.z < 0. ? dot(d,d) < b.z*b.z : d.x <= b.z && d.y <= abs(b.w);
        if (!hit) continue;
        if (b.w < 0.) return false;
        floorHere = true;
      }
      return floorHere;
    }
  #endif
  float hash(vec2 p) { return fract(sin(dot(p, vec2(31.3, 79.7))) * 43758.54); }
  void main() {
    float r = length(at);
    if (r >= 1.) discard;
    #ifdef DECK
      if (!onFloor()) discard;
    #endif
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

// One quad per distinct floor height crossed by a mark, with the terrain pigment above.
// One texture row per instance holds nearby solid footprints, uploaded only
// when landings change. Signed half extents: negative X = circle, Z = blocker.
function deckMaterial() {
  return new T.ShaderMaterial({
    defines: { DECK: 1 }, uniforms: { bounds: { value: null as T.DataTexture | null } }, fragmentShader,
    vertexShader: `attribute vec4 foot; attribute vec2 state;
      varying vec2 at, worldXZ; varying float hot; flat varying ivec2 row;
      void main() {
        at = position.xy * 2.; hot = state.x; row = ivec2(gl_InstanceID, int(state.y));
        worldXZ = foot.xz + at * foot.w;
        gl_Position = projectionMatrix * viewMatrix * vec4(worldXZ.x, foot.y, worldXZ.y, 1.);
      }`,
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
    side: T.DoubleSide, forceSinglePass: true,
  });
}
// `material` outlives the discs: they are made anew when more are needed, and to let go of the only material that uses
// a program deletes it, so that the next draw would compile the very same shader again in the middle of the fight.
function deckDiscs(scene: T.Scene, marks: number, width: number, material: T.ShaderMaterial) {
  const geometry = new T.InstancedBufferGeometry(), plane = new T.PlaneGeometry();
  geometry.setAttribute('position', plane.getAttribute('position')); geometry.setIndex(plane.index);
  const foot = new T.InstancedBufferAttribute(new Float32Array(marks * 4), 4);
  const state = new T.InstancedBufferAttribute(new Float32Array(marks * 2), 2).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('foot', foot); geometry.setAttribute('state', state);
  const data = new Float32Array(marks * width * 4), owners: FireDeck[] = [];
  const bounds = new T.DataTexture(data, width, marks, T.RGBAFormat, T.FloatType);
  material.uniforms.bounds.value = bounds;
  const mesh = new T.Mesh(geometry, material);
  mesh.name = 'Deck rain discs'; mesh.frustumCulled = false; scene.add(mesh);
  function add(i: number, m: RainMarkView, deck: NonNullable<FireDeck>, heat: number) {
    state.setXY(i, heat, deck.nearby.length);
    if (owners[i] === deck) return;
    owners[i] = deck;
    foot.setXYZW(i, m.x, deck.y + .025, m.z, m.radius);
    let k = i * width * 4;
    for (const solid of deck.nearby) {
      const {box: {min, max}, shape} = solid;
      const x = (max.x-min.x)/2, z = (max.z-min.z)/2;
      data[k++] = min.x+x; data[k++] = min.z+z;
      data[k++] = shape === 'cylinder' ? -Math.min(x,z) : x;
      data[k++] = max.y > deck.y || !deck.supports(solid) ? -z : z;
    }
    bounds.needsUpdate = foot.needsUpdate = true;
  }
  return { mesh, state, width, add, dispose() { mesh.removeFromParent(); bounds.dispose(); geometry.dispose(); } };
}

export class RainMarks {
  private discs?: ReturnType<typeof deckDiscs>;
  private discMaterial?: T.ShaderMaterial;
  private readonly geometry = new T.InstancedBufferGeometry();
  private readonly material = new T.ShaderMaterial({ vertexShader, fragmentShader, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2, side: T.DoubleSide, forceSinglePass: true });
  readonly mesh = new T.Mesh(this.geometry, this.material);
  private readonly slots: (RainMarkView & { used: boolean; layers?: NonNullable<FireDeck>[]; tile: number; heat: number })[] = [];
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
    this.heat = new T.InstancedBufferAttribute(new Float32Array(n).fill(-1), 1, false, cells);
    this.geometry.setAttribute('foot', this.foot); this.geometry.setAttribute('tileData', this.tileData); this.geometry.setAttribute('heat', this.heat);
    for (const s of this.slots) s.tile = -1;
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
  /** The free slot that holds this very spot already, or -1. */
  private slotOf(m: RainMarkView) {
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (!s.used && s.x === m.x && s.y === m.y && s.z === m.z && s.radius === m.radius && s.deckY === m.deckY) return i;
    }
    return -1;
  }
  update(views: readonly CharacterView[], sample?: GroundSampler, deckAt?: DeckAt) {
    let count = 0;
    for (const v of views) count += v.rainMarks?.length ?? 0;
    if (!count) { this.clear(); return; }
    if (this.heat && count > this.heat.count) this.reserve(count);
    else this.heat?.array.fill(-1);
    // Keep surviving spots in their slots when an earlier group lands. Only the
    // clock changes per frame; no more terrain queries until a new spot appears.
    for (const s of this.slots) s.used = false;
    let drawn = 0, terrainSlots = 0, widest = 0, planes = 0;
    for (const v of views) if (v.rainMarks) for (const m of v.rainMarks) {
      let i = this.slotOf(m);
      if (i < 0) {
        i = this.slots.length < Math.max(24, count) ? this.slots.length : this.slots.findIndex(s => !s.used);
        const deck = deckAt?.(m, m.radius, m.deckY);
        // Each higher top masks the layer below it. No matching floor means
        // no quad, never a fallback landing in the valley below.
        const layers = deck && [...new Set(deck.nearby.filter(deck.supports).map(s => s.box.max.y))]
          .map(y => ({ ...deck, y, nearby: deck.nearby.filter(s => s.box.max.y >= y) }));
        this.slots[i] = { ...m, used: true, layers, tile: -1, heat: 0 };
      }
      const slot = this.slots[i];
      slot.used = true; slot.heat = 1 - T.MathUtils.clamp(m.left / Math.max(.001, m.of), 0, 1);
      if (slot.layers) for (const layer of slot.layers) { planes++; widest = Math.max(widest, layer.nearby.length); }
    }
    if (widest && (!this.discs || this.discs.state.count < planes || this.discs.width < widest)) {
      this.discs?.dispose(); this.discs = deckDiscs(this.scene, Math.max(24, planes), Math.max(16, widest), this.discMaterial ??= deckMaterial());
    }
    for (let i = 0; i < this.slots.length; i++) {
      const m = this.slots[i];
      if (!m.used) continue;
      const { heat, layers } = m;
      if (!layers) {
        if (!this.heat) this.reserve(Math.max(24, count));
        const tile = widest ? terrainSlots : i;
        if (this.slots[i].tile !== tile) {
          for (const s of this.slots) if (s.tile === tile) s.tile = -1;
          this.lay(tile, m, sample); this.slots[i].tile = tile;
        }
        this.heat.setX(tile, heat); terrainSlots = Math.max(terrainSlots, tile+1); continue;
      }
      for (const layer of layers) this.discs!.add(drawn++, m, layer, heat);
    }
    if (this.discs) {
      this.discs.mesh.visible = drawn > 0; this.discs.mesh.geometry.instanceCount = drawn;
      if (drawn) this.discs.state.needsUpdate = true;
    }
    this.geometry.instanceCount = terrainSlots * cells; this.mesh.visible = terrainSlots > 0;
    if (terrainSlots) this.heat.needsUpdate = true;
  }
  clear() { this.mesh.visible = false; if (this.discs) this.discs.mesh.visible = false; this.slots.length = 0; }
  dispose() { this.discs?.dispose(); this.discMaterial?.dispose(); this.mesh.removeFromParent(); this.material.dispose(); this.geometry.dispose(); }
}
