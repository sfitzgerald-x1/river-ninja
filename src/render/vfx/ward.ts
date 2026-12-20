// Boss wards: while a run boss is engaged, a barrier stands along the arena's edge (`Fort.wards`, solid exactly
// while the gate is). The Dragon Empress's court burns behind a wall of ink-edged fire; the Hollow Ronin's shrine
// is closed by a veil of wet ink. It rises over the gate's swing, holds while the gate is shut, and is released
// (collapses) when the gate opens again: boss defeated, disengage, death.
//
// One mesh per warded fort, built once at level load (a vertical sheet through the middle of every ward box);
// every frame only sets a few uniforms. Budget per visible mesh: one draw normally, two with ghost sight
// (InkPost replays transparent foreground against ghost depth). Nothing is drawn outside a fight.
import * as T from 'three';
import type { BossId, CharacterView, EnemySpawn, Fort } from '../../core/contract';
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

function alongX(b: Box3) { return b.max.x - b.min.x >= b.max.z - b.min.z; }

/** Join touching perpendicular boxes at the intersection of their centre lines. The shorter wall extends
 *  half a thickness and the overhanging one trims back, with no extra quad or overlap along a straight run. */
export function wardSheet(b: Box3, boxes: readonly Box3[] = []) {
  const horizontal = alongX(b), axis = horizontal ? 'x' : 'z', cross = horizontal ? 'z' : 'x';
  const centre = (b.min[cross] + b.max[cross]) / 2;
  let lo = b.min[axis], hi = b.max[axis];
  for (const other of boxes) {
    if (alongX(other) === horizontal || other.min.y >= b.max.y || other.max.y <= b.min.y) continue;
    if (other.max[cross] < b.min[cross] || other.min[cross] > b.max[cross]) continue;
    const start = other.min[axis], end = other.max[axis], joint = (start + end) / 2;
    if (b.min[axis] >= start && b.min[axis] <= end) lo = joint;
    if (b.max[axis] >= start && b.max[axis] <= end) hi = joint;
  }
  return {
    a: axis === 'x' ? { x: lo, z: centre } : { x: centre, z: lo },
    b: axis === 'x' ? { x: hi, z: centre } : { x: centre, z: hi },
    y0: b.min.y, y1: b.max.y, length: hi - lo,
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
    float smoke = uRise * uFall * (1. - uFall) * 4.;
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
  uniform float uTime, uRise, uFall, uBase, uTop;
  varying float vU; varying float vV; varying float vH; varying vec3 vWorld;
  ${noise}
  ${clearView}
  // A short pale stroke of a ghostly glyph in a cell (p in -.5..5), at a hashed angle; 0 where the cell has none.
  float glyph(vec2 p, float seed) {
    float h = h1(vec2(seed, 3.7));
    if (h < .5) return 0.;
    float a = h * 6.283, along = dot(p, vec2(cos(a), sin(a))), across = dot(p, vec2(-sin(a), cos(a)));
    return (1. - smoothstep(.03, .06, abs(across))) * (1. - smoothstep(.2, .27, abs(along)));
  }
  void main() {
    // Heights in world metres: each box's foot is the ground (in a gap) or a wall top; the curtain's edge rises from
    // the lowest foot of the whole ward to its top, and its pattern travels up with it.
    float yl = vV * vH, yw = vWorld.y, foot = yw - yl, span = max(uTop - uBase, .01);
    float top = uBase + span * uRise;
    if (yw > top + .25) discard;
    float yy = yw - top + span, u = vU;
    // Released: it tears apart into drifting ink, the tear growing from noisy holes, and sinks.
    float tear = fbm(vec2(u * .55 + uTime * .3, yw * .3 + uTime * .2));
    if (uFall > 0. && tear < uFall * 1.15) discard;
    float view = clearView();
    // 1. The hard, wet ink rim where it meets the ground or the wall top, and a wet bloom bleeding up from it.
    float rimTop = .6 + .25 * fbm(vec2(u * 1.7, 3.1));
    float rim = 1. - smoothstep(rimTop - .04, rimTop + .03, yl);
    float bloom = (1. - smoothstep(rimTop, rimTop + .7 + .4 * fbm(vec2(u * 2.3, 7.)), yl)) * (1. - rim);
    // 2. Broad brush pulls rising from the rim (one every ~0.9 m), dragged upward and drying out as they climb;
    //    each stops at its own height in a dry streaked tail.
    float cell = floor(u / .9), fx = fract(u / .9) - .5;
    float reach = max(top - foot, 0.) * (.45 + .5 * h1(vec2(cell, 11.)));
    float drift = .06 * sin(yy * .5 - uTime * .8 + cell * 1.7);
    float stroke = 1. - smoothstep(.24, .34, abs(fx + drift));
    float streak = smoothstep(.3, .65, fbm(vec2(u * 7., yy * .25 - uTime * .15)));
    float climb = 1. - smoothstep(reach * .6, reach, yl);
    float pull = stroke * climb * mix(.5, 1., streak);
    // 3. Ink drifting within: slow clouds of wash rolling sideways and up through the whole sheet.
    float wash = smoothstep(.35, .75, fbm(vec2(u * .3 + uTime * .11, yy * .16 - uTime * .08)));
    // 4. His mark: pale, ghostly glyph strokes drifting slowly up through the wash.
    vec2 g = vec2(u / 2.4, (yy + uTime * .25) / 2.8), gc = floor(g), gp = fract(g) - .5;
    float ghost = max(glyph(gp, gc.x * 17. + gc.y * 3.1), glyph(gp + vec2(.08, -.1), gc.x * 5.3 + gc.y * 11.7 + 2.));
    ghost *= .65 + .35 * sin(uTime * 1.3 + gc.x * 2.1 + gc.y);
    // 5. A defined top edge: a ragged dry-brush line across the crown.
    float lip = top - .15 - .25 * fbm(vec2(u * .9, 5.));
    float crown = smoothstep(lip - .35, lip - .14, yw) * (1. - smoothstep(lip + .04, lip + .14, yw));
    crown *= mix(.6, 1., smoothstep(.3, .62, fbm(vec2(u * 6., yw * .4))));
    // A wall, not dusk: the sheet is a heavy blue-grey wash (the hillside reads only faintly through it); rim,
    // pulls and crown are near-black ink on it, the glyphs pale.
    float ink = max(max(rim, crown), max(pull, bloom * .85));
    float a = max(ink, .88 + wash * .08);
    a *= 1. - smoothstep(lip + .04, lip + .18, yw);
    a *= view * (1. - uFall * uFall);
    if (a < .02) discard;
    // Linear light (the frame is encoded to sRGB on output).
    vec3 sumi = vec3(.002, .003, .007), slate = vec3(.036, .048, .078), pale = vec3(.3, .38, .48);
    vec3 col = mix(mix(slate, slate * .55, wash), sumi, ink);
    col = mix(col, pale, ghost * (1. - ink) * .7);
    gl_FragColor = vec4(col, a);
  }`;

interface Ward {
  fortId: number;
  bossSpawnId: number;
  style: WardStyle;
  mesh: T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
  /** 'idle' (not drawn), rising/holding, or released (collapsing). Times are sim-time stamps. */
  state: 'idle' | 'up' | 'fall';
  since: number;
  riseTime: number;
  releaseHeight: number;
}

/** Sample the swing on the simulation clock, including gate events between render frames. */
function riseAt(w: Ward, time: number) {
  if (w.riseTime <= 0) return 1;
  const k = Math.min(1, Math.max(0, time - w.since) / w.riseTime);
  return 1 - (1 - k) ** 3;
}

/** How far a parallel box may stand from a ring slab (centre line to centre line, m) and still be one of its caps. */
const CAP_INSET = 1;
const EPS = 1e-3;

/** Is `c` a cap of ring slab `p`: parallel to it, standing beside it (its centre line off `p`'s by up to CAP_INSET,
 *  on the side nearer the ward's middle) and overlapping it along its length? A fight-time box over a low wall's top
 *  is one. Collinear boxes (one line, end to end: a gate's lintel, a gap's filler) are never caps: each keeps its own
 *  panel, as before. `mid` is the ward's middle, on the cross axis. */
function capOf(c: Box3, p: Box3, mid: { x: number; z: number }) {
  if (c === p) return false;
  const horizontal = alongX(p);
  if (alongX(c) !== horizontal) return false;
  const axis = horizontal ? 'x' : 'z', cross = horizontal ? 'z' : 'x';
  const cc = (c.min[cross] + c.max[cross]) / 2, pc = (p.min[cross] + p.max[cross]) / 2, off = Math.abs(cc - pc);
  if (off <= EPS || off > CAP_INSET) return false;
  if (Math.min(c.max[axis], p.max[axis]) - Math.max(c.min[axis], p.min[axis]) <= EPS) return false;
  return Math.abs(pc - mid[cross]) > Math.abs(cc - mid[cross]); // the slab is the one further out
}

/** One stretch of a ward's sheet: a quad from `a` to `b`, `y0`..`y1`, starting `u` metres along its run. */
export interface WardPanel { a: { x: number; z: number }; b: { x: number; z: number }; y0: number; y1: number; u: number }

/** The ward's sheets as continuous runs on the ring: one per ring slab (joined at the corners with the other ring
 *  slabs only, so corners close), each covering the caps beside it; where a cap stands taller than its slab, that
 *  stretch rises to the cap's top. A ward without caps gives exactly one panel per box, as before. */
export function wardPanels(boxes: readonly Box3[]): WardPanel[] {
  const mid = { x: 0, z: 0 };
  for (const b of boxes) { mid.x += (b.min.x + b.max.x) / 2 / boxes.length; mid.z += (b.min.z + b.max.z) / 2 / boxes.length; }
  const ring = boxes.filter(c => !boxes.some(p => capOf(c, p, mid)));
  const panels: WardPanel[] = [];
  let along = 0;
  for (const p of ring) {
    const s = wardSheet(p, ring), horizontal = alongX(p), axis = horizontal ? 'x' : 'z';
    const lo = Math.min(s.a[axis], s.b[axis]), hi = Math.max(s.a[axis], s.b[axis]), reversed = s.a[axis] > s.b[axis];
    // Break the run where a taller cap starts or ends (clipped to the run); each stretch takes the tallest top over it.
    const caps = boxes.filter(c => capOf(c, p, mid) && c.max.y > p.max.y + EPS);
    const cuts = [lo, hi];
    for (const c of caps) for (const t of [c.min[axis], c.max[axis]]) if (t > lo + EPS && t < hi - EPS) cuts.push(t);
    cuts.sort((x, y) => x - y);
    const at = (t: number) => (axis === 'x' ? { x: t, z: s.a.z } : { x: s.a.x, z: t });
    for (let i = 0; i + 1 < cuts.length; i++) {
      const t0 = cuts[i], t1 = cuts[i + 1];
      if (t1 - t0 <= EPS) continue;
      let top = s.y1;
      for (const c of caps) if (c.min[axis] <= t0 + EPS && c.max[axis] >= t1 - EPS) top = Math.max(top, c.max.y);
      const [from, to] = reversed ? [t1, t0] : [t0, t1];
      panels.push({ a: at(from), b: at(to), y0: s.y0, y1: top, u: along + (reversed ? hi - t1 : t0 - lo) });
    }
    along += s.length + 0.37; // runs do not share tongues exactly at their seams
  }
  return panels;
}

function buildSheet(boxes: readonly Box3[]): T.BufferGeometry {
  const pos: number[] = [], u: number[] = [], v: number[] = [], hgt: number[] = [], index: number[] = [];
  for (const s of wardPanels(boxes)) {
    const h = s.y1 - s.y0, base = pos.length / 3, length = Math.hypot(s.b.x - s.a.x, s.b.z - s.a.z);
    // Two triangles per panel (the fragment shader paints everything): along-the-ward metres in aU, 0..1 up in aV.
    pos.push(s.a.x, s.y0, s.a.z, s.b.x, s.y0, s.b.z, s.b.x, s.y1, s.b.z, s.a.x, s.y1, s.a.z);
    u.push(s.u, s.u + length, s.u + length, s.u);
    v.push(0, 0, 1, 1);
    hgt.push(h, h, h, h);
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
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
        transparent: true, depthWrite: false, side: T.DoubleSide, forceSinglePass: true,
        uniforms: {
          uTime: { value: 0 }, uRise: { value: 0 }, uFall: { value: 0 },
          uBase: { value: Math.min(...boxes.map(b => b.min.y)) }, uTop: { value: Math.max(...boxes.map(b => b.max.y)) },
          uFocus: { value: [new T.Vector3(), new T.Vector3()] }, uFocusOn: { value: [0, 0] },
        },
      });
      const mesh = new T.Mesh(buildSheet(boxes), material);
      mesh.name = `ward-${style}-${fort.id}`; mesh.renderOrder = 2; mesh.visible = false; mesh.frustumCulled = true;
      this.scene.add(mesh);
      this.wards.push({ fortId: fort.id, bossSpawnId: fort.bossSpawnId, style, mesh,
        state: 'idle', since: 0, riseTime: WARD_RISE, releaseHeight: 1 });
    }
  }

  /** `gate` event: a swing (closeIn) raises the ward over it; an opening without closeIn releases it. */
  gate(fortId: number, closed: boolean, closeIn: number | undefined, seal: boolean | undefined, at: number) {
    if (seal) return; // the way-onward seals are not the arena's gate
    const w = this.wards.find(x => x.fortId === fortId);
    if (!w) return;
    if (closed || closeIn !== undefined) {
      w.state = 'up'; w.since = at;
      w.riseTime = closed ? 0 : closeIn ?? WARD_RISE;
    } else if (w.state === 'up') {
      w.releaseHeight = riseAt(w, at);
      w.state = 'fall'; w.since = at;
    }
  }

  /** Drops every ward at once (run start/end). */
  clear() { for (const w of this.wards) { w.state = 'idle'; w.mesh.visible = false; } }

  /** Only a living boss in this fort can clear a sight line through its ward. */
  update(time: number, player: Vec3 | null, views: readonly Pick<CharacterView, 'id' | 'pos' | 'hp'>[] | null) {
    for (const w of this.wards) {
      if (w.state === 'idle') { w.mesh.visible = false; continue; }
      const fall = w.state === 'fall' ? Math.max(0, time - w.since) / WARD_FALL : 0;
      if (fall >= 1) { w.state = 'idle'; w.mesh.visible = false; continue; }
      const u = w.mesh.material.uniforms;
      u.uTime.value = time; u.uFall.value = fall;
      u.uRise.value = w.state === 'up' ? riseAt(w, time) : w.releaseHeight;
      let boss: Vec3 | undefined;
      if (views) {
        for (const view of views) {
          if (view.id === w.bossSpawnId && view.hp > 0) { boss = view.pos; break; }
        }
      }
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
