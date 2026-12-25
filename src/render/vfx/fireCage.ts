import * as T from 'three';
import type { GameEvents } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { flameOf } from './sorcerer';
import type { DeckAt } from './fireDeck';

// Two concentric vertical skins, never a floor. The angular texture travels with the
// cast, not the world or camera. Integer frequencies meet at the seam.
const segments = 256;
const vertexShader = `
  attribute float layer;
  uniform float height;
  varying vec3 at;
  varying vec3 world;
  void main() {
    at = vec3(uv, layer);
    world = position + vec3(0., uv.y * height, 0.);
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.);
  }`;
const fragmentShader = `
  uniform float clock, lit;
  uniform vec3 edge, body, heart;
  varying vec3 at;
  varying vec3 world;
  void main() {
    float y = at.y, a = at.x * 6.2831853, back = at.z;
    float phase = 13. * a + 2. * sin(31. * a) + back * 3.;
    float bend = sin(phase + clock * 3. - y * 5.) + .38 * sin(23.*a - clock*4. + y*7.);
    float u = at.x * mix(141., 83. + 24.*back, lit) + .37*back + .14*sin(phase) + y*(.28 + (.15 + .5*lit)*bend);
    float side = abs(fract(u) - .5) * 2.;
    float peak = .81 + .13*sin(37.*a + back + clock*2.) + .06*cos(17.*a - clock*3.);
    float h = y / peak;
    // Overlap at ankle height once lit. Above it, independent, tapering brush tips.
    float width = mix(.74, 1.52, lit) * (1. - h) + .12*sin(h*6. + phase)*h;
    float ink = width - side;
    if (ink <= 0. || h >= 1.) discard;
    float vein = .5 + .5*sin(3. * u * 6.2831853 + bend + y*9.);
    vec3 col = mix(edge, body, smoothstep(.08, .3, ink) * (.74 + .26*vein));
    float core = (1. - smoothstep(.01, .16 + .06*sin(phase), h)) * (1. - smoothstep(.08, .52, side));
    col = mix(col, edge, (.35 + .45*vein) * (1. - smoothstep(.02, .31, h)));
    col = mix(col, heart, core);
    float nearFade = smoothstep(1., 5., distance(cameraPosition.xz, world.xz));
    float alpha = mix(.12, 1., nearFade) * (1. - .34 * lit * smoothstep(.13, .52, y));
    float foot = smoothstep(0., .025, h + .018 * vein);
    gl_FragColor = vec4(col, foot * alpha * smoothstep(0., .045, ink));
    #include <colorspace_fragment>
  }`;

type Key = GameEvents['groundTellEnd'];
type Height = (x: number, z: number, y: number) => number;

class Ring {
  ownerId = -1;
  tellId = -1;
  lit = false;
  radius = 0;
  halfWidth = 0;
  height = 0;
  deckY?: number;
  dirty = false;
  readonly center = new T.Vector3();
  private readonly bounds = new T.Sphere();
  readonly mesh: T.Mesh<T.BufferGeometry, T.ShaderMaterial>;

  constructor(scene: T.Scene) {
    const geometry = new T.BufferGeometry(), indices: number[] = [], uv: number[] = [], layers: number[] = [];
    for (let layer = 0; layer < 2; layer++) for (let i = 0; i <= segments; i++) {
      const j = layers.length;
      uv.push(i / segments, 0, i / segments, 1); layers.push(layer, layer);
      if (i < segments) indices.push(j, j+1, j+2, j+2, j+1, j+3);
    }
    geometry.setIndex(indices);
    geometry.setAttribute('position', new T.BufferAttribute(new Float32Array(layers.length * 3), 3).setUsage(T.DynamicDrawUsage));
    geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    geometry.setAttribute('layer', new T.Float32BufferAttribute(layers, 1));
    const f = flameOf(scene);
    this.mesh = new T.Mesh(geometry, new T.ShaderMaterial({ vertexShader, fragmentShader,
      uniforms: { clock: { value: 0 }, lit: { value: 0 }, height: { value: 0 }, edge: { value: f.edge }, body: { value: f.body }, heart: { value: f.heart } },
      transparent: true, depthWrite: false, side: T.DoubleSide, forceSinglePass: true }));
    this.mesh.name = 'Fire cage'; this.mesh.visible = false; this.mesh.renderOrder = 2;
    // The shader lifts its upper edge, so the bounds are ours to give (see `draw`): out of the picture it costs no draw.
    geometry.boundingSphere = this.bounds; scene.add(this.mesh);
  }

  move(a: Vec3) { this.center.set(a.x, a.y, a.z); this.dirty = true; }
  draw(time: number, ground: Height, deckAt?: DeckAt) {
    const u = this.mesh.material.uniforms;
    u.clock.value = time; u.lit.value = +this.lit; u.height.value = this.lit ? this.height : Math.min(.55, this.height);
    if (this.dirty) {
      const deck = deckAt?.(this.center, this.radius + this.halfWidth, this.deckY);
      const geometry = this.mesh.geometry, p = geometry.getAttribute('position'), indices = geometry.index!;
      let count = 0, low = Infinity, high = -Infinity;
      for (let layer = 0; layer < 2; layer++) {
        let previousOpen = false;
        // Stagger the feet across the band instead of drawing two parallel fences.
        for (let i = 0; i <= segments; i++) {
          const a = (i % segments) * Math.PI * 2 / segments, j = 2 * (layer * (segments + 1) + i);
          const offset = .46 + .11 * Math.sin(13*a + layer) + .05 * Math.sin(31*a);
          const r = this.radius + (layer ? -1 : 1) * this.halfWidth * offset;
          const x = this.center.x + r * Math.sin(a), z = this.center.z + r * Math.cos(a);
          const floor = deck ? deck.height(x,z) : ground(x, z, this.center.y);
          // Omit the span rather than stretch a skin down a cliff or across a post.
          const open = Number.isFinite(floor), y = open ? floor : this.center.y;
          low = Math.min(low, y); high = Math.max(high, y);
          if (previousOpen && open && (!deck || Number.isFinite(deck.height((x + p.getX(j-2)) / 2, (z + p.getZ(j-2)) / 2)))) {
            indices.setXYZ(count, j-2, j-1, j); indices.setXYZ(count + 3, j, j-1, j+1); count += 6;
          }
          previousOpen = open;
          p.setXYZ(j, x, y, z); p.setXYZ(j + 1, x, y, z);
        }
      }
      geometry.setDrawRange(0, count); indices.needsUpdate = true;
      // Round all it can reach at its full height, lit or not (the feet stand off by at most .62 of the half width).
      high += this.height;
      this.bounds.center.set(this.center.x, (low + high) / 2, this.center.z);
      this.bounds.radius = Math.hypot(this.radius + .62 * this.halfWidth, (high - low) / 2) + .05;
      p.needsUpdate = true; this.dirty = false;
    }
    this.mesh.visible = true;
  }
  stop() { this.ownerId = -1; this.mesh.visible = false; }
}

/** Simulation events, not render time, decide when a warning becomes dangerous. */
export class FireCages {
  private rings: Ring[] = [];
  constructor(private scene: T.Scene) { this.rings.push(new Ring(scene)); }
  private find(e: Key) { return this.rings.find(r => r.ownerId === e.ownerId && r.tellId === e.tellId); }
  start(e: GameEvents['groundTell']) {
    if (e.tellId === undefined || !e.radius || !e.halfWidth || !e.hurtHeight) return;
    let r = this.rings.find(k => k.ownerId < 0);
    if (!r) this.rings.push(r = new Ring(this.scene));
    r.ownerId = e.ownerId; r.tellId = e.tellId; r.lit = false;
    r.deckY = e.deckY;
    r.radius = e.radius; r.halfWidth = e.halfWidth; r.height = e.hurtHeight; r.move(e.a);
  }
  move(e: GameEvents['groundTellMove']) { const r = this.find(e); if (r && !r.lit) r.move(e.a); }
  light(e: GameEvents['groundTellLit']) {
    const r = this.find(e); if (!r || r.lit) return;
    if (e.a) r.move(e.a);
    r.lit = true;
  }
  end(e: Key) { this.find(e)?.stop(); }
  clear(owner?: number) { for (const r of this.rings) if (owner === undefined || r.ownerId === owner) r.stop(); }
  draw(time: number, ground: Height, deckAt?: DeckAt) { for (const r of this.rings) if (r.ownerId >= 0) r.draw(time, ground, deckAt); }
  dispose() {
    for (const { mesh } of this.rings) { this.scene.remove(mesh); mesh.geometry.dispose(); mesh.material.dispose(); }
    this.rings.length = 0;
  }
}
