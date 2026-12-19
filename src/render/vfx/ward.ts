// Boss wards: while a run boss is engaged, a barrier stands along the arena's edge (`Fort.wards`, solid exactly
// while the gate is). The Dragon Empress's court burns behind a wall of ink-edged fire; the Hollow Ronin's shrine
// is closed by a veil of wet ink. It rises over the gate's swing, holds while the gate is shut, and is released
// (collapses) when the gate opens again: boss defeated, disengage, death.
//
// One mesh per warded fort, built once at level load (a vertical sheet through the middle of every ward box);
// every frame only sets a few uniforms. Nothing is drawn outside a fight.
import * as T from 'three';
import type { BossId, EnemySpawn, Fort } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';

export type WardStyle = 'fire' | 'veil';

/** Which ward a boss raises; bosses not listed raise none. */
export const WARD_STYLE: Partial<Record<BossId, WardStyle>> = { dragonEmpress: 'fire', hollowRonin: 'veil' };

/** Seconds the ward takes to rise when the gate gives no swing time, and to collapse on release. */
export const WARD_RISE = 0.9;
export const WARD_FALL = 0.55;

/** Ward boxes of a fort (`Fort.wards`; none when the level has no ward). */
export function fortWards(fort: Fort): readonly Box3[] {
  return fort.wards ?? [];
}

/** The sheet a ward box is drawn as: its long horizontal axis through its middle, bottom to top. */
export function wardSheet(b: Box3) {
  const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
  const alongX = b.max.x - b.min.x >= b.max.z - b.min.z;
  const half = (alongX ? b.max.x - b.min.x : b.max.z - b.min.z) / 2;
  return {
    a: { x: alongX ? cx - half : cx, z: alongX ? cz : cz - half },
    b: { x: alongX ? cx + half : cx, z: alongX ? cz : cz + half },
    y0: b.min.y, y1: b.max.y, length: 2 * half,
  };
}

const vertex = /* glsl */ `
  attribute float aU; attribute float aV; attribute float aH;
  varying float vU; varying float vV; varying float vH; varying vec3 vWorld;
  void main() {
    vU = aU; vV = aV; vH = aH;
    vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

const noise = /* glsl */ `
  float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p) { float a = .5, s = 0.; for (int i = 0; i < 4; i++) { s += a * n2(p); p *= 2.03; a *= .5; } return s; }`;

// Fades that keep the fight readable: the ward thins where the camera is close to it (the camera swings against
// the perimeter) and in a tube round the line of sight to the player and to the boss, so it never sits over them.
const clearView = /* glsl */ `
  uniform vec3 uFocus[2]; uniform float uFocusOn[2];
  float tube(vec3 focus) {
    vec3 d = vWorld - cameraPosition, f = focus - cameraPosition;
    float ff = max(dot(f, f), 1e-4), t = dot(d, f) / ff;
    if (t <= 0. || t >= 1.) return 1.;
    return smoothstep(1.1, 2.8, length(d - t * f));
  }
  float clearView() {
    float k = smoothstep(1.2, 4.5, distance(vWorld, cameraPosition));
    if (uFocusOn[0] > .5) k *= tube(uFocus[0]);
    if (uFocusOn[1] > .5) k *= tube(uFocus[1]);
    return k;
  }`;

const fireFragment = /* glsl */ `
  uniform float uTime, uRise, uFall;
  varying float vU; varying float vV; varying float vH; varying vec3 vWorld;
  ${noise}
  ${clearView}
  void main() {
    float y = vV * vH, rise = uRise * (1. - uFall) * (1. - uFall);
    // A palisade of brushed flame tongues, one every ~1.3 m along the ward, each wavering and licking to its own
    // height; between them a low heat haze and drifting ink smoke, so it reads as one burning wall while the
    // hillside stays in sight through the gaps. Ink at the tips and edges.
    float cell = floor(vU / 1.3), fx = fract(vU / 1.3) - .5;
    float tall = (vH * (.5 + .42 * h1(vec2(cell, 7.))) + .9 * sin(uTime * (1.3 + h1(vec2(cell, 3.))) + cell)) * rise;
    float sway = .18 * sin(y * .9 - uTime * 3.1 + cell * 2.) * smoothstep(0., 4., y);
    float width = .62 * (1. - smoothstep(0., max(tall, .01), y)) * (.8 + .3 * fbm(vec2(cell, y * .7 - uTime * 2.)));
    float inside = tall > .05 ? width - abs(fx + sway) : -1.;
    float view = clearView();
    // Released: the flames drop and what is left goes up as ink smoke, thinning away.
    float smoke = uFall * (1. - uFall) * 4.;
    if (inside < 0.) {
      float top = vH * rise;
      float haze = (1. - smoothstep(0., 2.6, y)) * .42 * uRise * (1. - uFall)
        + smoothstep(.55, .8, fbm(vec2(vU * .4, y * .35 - uTime * .8))) * (1. - smoothstep(top * .35, top + .01, y)) * .22 * rise
        + smoothstep(.5, .78, fbm(vec2(vU * .3, y * .22 - uTime * 1.6))) * smoke * .55 * (1. - smoothstep(0., vH, y));
      haze *= view;
      if (haze < .02) discard;
      vec3 col = mix(vec3(.95, .45, .12), vec3(.12, .1, .1), max(smoothstep(1.5, 5., y), uFall));
      gl_FragColor = vec4(col, haze);
      return;
    }
    float edge = 1. - smoothstep(0., .14, inside), core = smoothstep(.12, .4, inside);
    vec3 ember = vec3(1., .78, .3), scarlet = vec3(.86, .12, .05), ink = vec3(.06, .05, .05);
    vec3 col = mix(scarlet, ember, core * (1. - smoothstep(0., tall, y)));
    col = mix(col, ink, max(max(edge * .9, smoothstep(.7, 1., y / tall)), uFall));
    float a = .96 * view;
    if (a < .02) discard;
    gl_FragColor = vec4(col, a);
  }`;

const veilFragment = /* glsl */ `
  uniform float uTime, uRise, uFall;
  varying float vU; varying float vV; varying float vH; varying vec3 vWorld;
  ${noise}
  ${clearView}
  void main() {
    // The veil is drawn up like a curtain: its top edge stands at vH * rise and its pattern travels up with it.
    float top = vH * uRise, y = vV * vH, yy = y + vH - top;
    if (y > top + .25) discard;
    float u = vU;
    // Released: it tears apart into drifting ink, the tear growing from noisy holes, and sinks.
    float tear = fbm(vec2(u * .55 + uTime * .3, y * .3 + uTime * .2));
    if (uFall > 0. && tear < uFall * 1.15) discard;
    float view = clearView();
    // 1. The hard, wet ink rim along its foot: a solid band with a ragged top, and a wet bloom bleeding up from it.
    float rimTop = .55 + .2 * fbm(vec2(u * 1.7, 3.1));
    float rim = 1. - smoothstep(rimTop - .04, rimTop + .03, y);
    float bloom = (1. - smoothstep(rimTop, rimTop + .5 + .3 * fbm(vec2(u * 2.3, 7.)), y)) * (1. - rim);
    // 2. Broad brush pulls rising from the rim (one every ~0.8 m), dragged upward and drying out as they climb;
    //    each stops at its own height, a dry streaked tail rather than a point.
    float cell = floor(u / .7), fx = fract(u / .7) - .5;
    float reach = top * (.55 + .45 * h1(vec2(cell, 11.)));
    float drift = .06 * sin(yy * .5 - uTime * .8 + cell * 1.7);
    float stroke = 1. - smoothstep(.22, .3, abs(fx + drift));
    float streak = smoothstep(.3, .65, fbm(vec2(u * 7., yy * .25 - uTime * .15)));
    float climb = 1. - smoothstep(reach * .55, reach, y);
    float pull = stroke * climb * mix(.55, 1., streak);
    // 3. Ink drifting within: slow clouds of wash rolling sideways and up through the whole sheet.
    float wash = smoothstep(.38, .75, fbm(vec2(u * .3 + uTime * .11, yy * .16 - uTime * .08)));
    // 4. A defined top edge: a ragged dry-brush line across the crown.
    float lip = top - .12 - .18 * fbm(vec2(u * .9, 5.));
    float crown = smoothstep(lip - .3, lip - .12, y) * (1. - smoothstep(lip + .04, lip + .14, y));
    float dry = smoothstep(.3, .62, fbm(vec2(u * 6., y * .4)));
    crown *= mix(.6, 1., dry);
    // The sheet itself is a mid ink wash (blended in linear light, so it needs real weight to read dark), so the
    // barrier reads as one dark curtain; the arena behind stays in sight through it.
    float a = max(max(rim, crown * .98), max(bloom * .95, max(pull * .97, .4 + wash * .3)));
    a *= 1. - smoothstep(lip + .04, lip + .18, y);
    a *= view * (1. - uFall * uFall);
    if (a < .02) discard;
    // Linear light (the frame is encoded to sRGB on output): sumi near black, slate a dark blue-grey wash.
    vec3 sumi = vec3(.004, .005, .011), slate = vec3(.03, .036, .06);
    float solid = max(rim, max(crown, max(pull, bloom)));
    vec3 col = mix(sumi, slate, (1. - solid) * (.35 + .5 * wash));
    gl_FragColor = vec4(col, a);
  }`;

interface Ward {
  fortId: number;
  style: WardStyle;
  mesh: T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
  /** 'idle' (not drawn), rising/holding, or released (collapsing). Times are sim-time stamps. */
  state: 'idle' | 'up' | 'fall';
  since: number;
  riseTime: number;
}

function buildSheet(boxes: readonly Box3[]): T.BufferGeometry {
  const pos: number[] = [], u: number[] = [], v: number[] = [], hgt: number[] = [], index: number[] = [];
  let along = 0;
  for (const b of boxes) {
    const s = wardSheet(b), h = s.y1 - s.y0, base = pos.length / 3;
    // Two triangles per box (the fragment shader paints everything): along-the-ward metres in aU, 0..1 up in aV.
    pos.push(s.a.x, s.y0, s.a.z, s.b.x, s.y0, s.b.z, s.b.x, s.y1, s.b.z, s.a.x, s.y1, s.a.z);
    u.push(along, along + s.length, along + s.length, along);
    v.push(0, 0, 1, 1);
    hgt.push(h, h, h, h);
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    along += s.length + 0.37; // boxes do not share tongues exactly at their seams
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('aU', new T.Float32BufferAttribute(u, 1));
  g.setAttribute('aV', new T.Float32BufferAttribute(v, 1));
  g.setAttribute('aH', new T.Float32BufferAttribute(hgt, 1));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}

export class Wards {
  readonly wards: Ward[] = [];
  constructor(private scene: T.Scene) {}

  /** Builds the wards of every fort whose boss raises one (and that has ward boxes). */
  setLevel(forts: readonly Fort[], enemies: readonly EnemySpawn[]) {
    this.disposeWards();
    for (const fort of forts) {
      const boxes = fortWards(fort);
      const boss = enemies.find(e => e.id === fort.bossSpawnId)?.boss;
      const style = boss ? WARD_STYLE[boss] : undefined;
      if (!style || boxes.length === 0) continue;
      const material = new T.ShaderMaterial({
        vertexShader: vertex,
        fragmentShader: style === 'fire' ? fireFragment : veilFragment,
        transparent: true, depthWrite: false, side: T.DoubleSide,
        uniforms: {
          uTime: { value: 0 }, uRise: { value: 0 }, uFall: { value: 0 },
          uFocus: { value: [new T.Vector3(), new T.Vector3()] }, uFocusOn: { value: [0, 0] },
        },
      });
      const mesh = new T.Mesh(buildSheet(boxes), material);
      mesh.name = `ward-${style}-${fort.id}`; mesh.renderOrder = 2; mesh.visible = false; mesh.frustumCulled = true;
      this.scene.add(mesh);
      this.wards.push({ fortId: fort.id, style, mesh, state: 'idle', since: 0, riseTime: WARD_RISE });
    }
  }

  /** `gate` event: a swing (closeIn) raises the ward over it; an opening without closeIn releases it. */
  gate(fortId: number, closed: boolean, closeIn: number | undefined, seal: boolean | undefined, at: number) {
    if (seal) return; // the way-onward seals are not the arena's gate
    const w = this.wards.find(x => x.fortId === fortId);
    if (!w) return;
    if (closed) { if (w.state !== 'up') { w.state = 'up'; w.since = at - w.riseTime; } return; }
    if (closeIn !== undefined) { w.state = 'up'; w.since = at; w.riseTime = Math.max(0.2, closeIn); return; }
    if (w.state === 'up') { w.state = 'fall'; w.since = at; }
  }

  /** Drops every ward at once (run start/end). */
  clear() { for (const w of this.wards) { w.state = 'idle'; w.mesh.visible = false; } }

  /** Per frame: rise/fall progress and the fight's focus points (player, boss), or null when there is none. */
  update(time: number, player: Vec3 | null, boss: Vec3 | null) {
    for (const w of this.wards) {
      if (w.state === 'idle') { w.mesh.visible = false; continue; }
      const age = Math.max(0, time - w.since), u = w.mesh.material.uniforms;
      let rise = 1, fall = 0;
      if (w.state === 'up') { const k = Math.min(1, age / w.riseTime); rise = 1 - (1 - k) ** 3; }
      else { fall = Math.min(1, age / WARD_FALL); if (fall >= 1) { w.state = 'idle'; w.mesh.visible = false; continue; } }
      u.uTime.value = time; u.uRise.value = rise; u.uFall.value = fall;
      const focus = u.uFocus.value as T.Vector3[], on = u.uFocusOn.value as number[];
      on[0] = player ? 1 : 0; on[1] = boss ? 1 : 0;
      if (player) focus[0].set(player.x, player.y + 1, player.z);
      if (boss) focus[1].set(boss.x, boss.y + 1.2, boss.z);
      w.mesh.visible = true;
    }
  }

  /** Study/test: the ward of a fort. */
  ward(fortId: number) { return this.wards.find(w => w.fortId === fortId); }

  private disposeWards() {
    for (const w of this.wards) { this.scene.remove(w.mesh); w.mesh.geometry.dispose(); w.mesh.material.dispose(); }
    this.wards.length = 0;
  }
  dispose() { this.disposeWards(); }
}
