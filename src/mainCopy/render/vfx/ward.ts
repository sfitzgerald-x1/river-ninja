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
  attribute float aU; attribute float aV; attribute float aH; attribute float aG;
  varying float vU; varying float vV; varying float vH; varying float vG; varying vec3 vWorld;
  void main() {
    vU = aU; vV = aV; vH = aH; vG = aG;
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
  varying float vU; varying float vV; varying float vH; varying float vG; varying vec3 vWorld;
  ${noise}
  ${clearView}
  void main() {
    // Heights from the VISIBLE surface at the ward (the ground or a wall top, sampled at setup: vG above the sheet's
    // buried foot); below it, the burning line runs on down, under the ground.
    float y = max(0., vV * vH - vG), span = max(.5, vH - vG);
    float rise = uRise * (1. - uFall) * (1. - uFall), view = clearView(), t = uTime;
    // Flames that lick upward to wandering heights (broad slow swells and quick licks along the ward, so no stretch
    // repeats), torn from a turbulent field that rises up the sheet and is warped sideways.
    float tall = span * rise * (.26 + .52 * fbm(vec2(vU * .16, t * .22)) + .3 * n2(vec2(vU * .9, t * 1.6)));
    float warp = fbm(vec2(vU * .6, y * .4 - t * .9));
    float f = fbm(vec2(vU * 1.25 + (warp - .5) * 1.6, y * .75 - t * 2.4));
    float hgt = y / max(tall, .05);
    // The tongues break up right above the burning line (gaps from ~0.5 m), as they did when buried; tops unchanged.
    float fire = tall > .05 ? f * 1.3 - max(hgt, .66 * smoothstep(.3, .55, y)) + .1 : -1.;
    // The burning line along the foot is unbroken: where it burns always reads.
    float line = (1. - smoothstep(.14, .32, y)) * step(.02, rise);
    fire = max(fire, line * .5);
    float flick = .78 + .22 * sin(t * 11. + vU * .7) * sin(t * 7.3 + vU * .23);
    vec3 ink = vec3(.06, .05, .05);
    if (fire > 0.) {
      vec3 scarlet = vec3(.86, .12, .05), orange = vec3(1., .4, .13), ember = vec3(1., .78, .3);
      vec3 col = mix(scarlet, orange, smoothstep(.04, .3, fire));
      col = mix(col, ember, smoothstep(.3, .65, fire) * (1. - smoothstep(.2, .85, hgt)));
      // Ink at the tongues' edges and tips, as the court's other ink-edged fire.
      col = mix(col, ink, max(max((1. - smoothstep(0., .05, fire)) * .85, smoothstep(.8, 1.1, hgt) * .7), uFall));
      col *= .86 + .14 * flick;
      float a = min(1., .82 + fire) * view;
      if (a < .02) discard;
      gl_FragColor = vec4(col, a);
      return;
    }
    // Between and above the tongues: soot darkening the foot, a flickering glow cast on the wall, heat shimmer over
    // the flames, embers drifting up; once released, the fire goes up as ink smoke.
    float soot = (1. - smoothstep(0., 1.1, y)) * .5 * rise;
    float glow = (1. - smoothstep(0., 2.8, y)) * .3 * rise * flick;
    float above = y - tall;
    float shim = smoothstep(.64, .72, n2(vec2(vU * 2.6 + .25 * sin(y * 3.5 - t * 5.), y * 1.2 - t * 2.8)))
      * smoothstep(0., 1., above) * (1. - smoothstep(1.5, 3.5, above)) * .14 * rise;
    vec2 ec = vec2(vU * 1.4, (y - t * 1.3) * 1.1), ci = floor(ec);
    float eh = h1(ci);
    vec2 ed = fract(ec) - .5 - vec2(.35 * (h1(ci + 3.1) - .5) + .12 * sin(t * 2. + eh * 6.), .35 * (h1(ci + 7.3) - .5));
    float spark = eh > .8 ? (1. - smoothstep(.04, .09, length(ed))) * (1. - smoothstep(0., tall * 1.5 + 1.5, y)) * rise : 0.;
    float smoke = uRise * uFall * (1. - uFall) * 4.;
    float puff = smoothstep(.5, .78, fbm(vec2(vU * .3, y * .22 - t * 1.6))) * smoke * .55 * (1. - smoothstep(0., span, y));
    vec3 col = ink; float a = soot;
    col = mix(col, vec3(.95, .45, .12), glow / max(a + glow, 1e-3)); a += glow * (1. - a);
    col = mix(col, vec3(1., .9, .72), shim / max(a + shim, 1e-3)); a += shim * (1. - a);
    col = mix(col, vec3(1., .78, .3), spark); a = max(a, spark * .95);
    col = mix(col, vec3(.12, .1, .1), puff / max(a + puff, 1e-3)); a += puff * (1. - a);
    a *= view;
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

/** The visible surface's height under a ward (the ground or a wall top) at x/z, searching down from `fromY`. */
export type WardGround = (x: number, z: number, fromY: number) => number | undefined;

/** The visible surface along a ward sheet, as columns [k0, foot0, k1, foot1] (k: 0..1 along it; foot: the surface's
 *  height above the sheet's foot) that follow it: sampled every 0.5 m; a jump of more than 0.3 m between samples (a
 *  terrain break or a wall's end) is bisected to within 2 cm and becomes a hard break (the foot steps there, no ramp
 *  across it); smooth stretches merge into columns of up to 4 m while a straight line stays within 0.1 m of every
 *  sample. Setup only. */
export function footColumns(s: { a: { x: number; z: number }; b: { x: number; z: number }; y0: number; length: number }, h: number,
  ground: WardGround) {
  const at = (k: number) => {
    const x = s.a.x + (s.b.x - s.a.x) * k, z = s.a.z + (s.b.z - s.a.z) * k, y = ground(x, z, s.y0 + Math.min(h, 8));
    return y === undefined || !Number.isFinite(y) ? 0 : Math.min(Math.max(0, y - s.y0), h * 0.9);
  };
  const n = Math.max(1, Math.ceil(s.length / 0.5)), ks: number[] = [], gs: number[] = [];
  for (let i = 0; i <= n; i++) { ks.push(i / n); gs.push(at(i / n)); }
  // Runs between hard breaks: [k, foot] points, the break split into its two sides.
  const runs: { k: number[]; g: number[] }[] = [{ k: [ks[0]], g: [gs[0]] }];
  const eps = 0.02 / Math.max(s.length, 1e-6);
  for (let i = 1; i <= n; i++) {
    if (Math.abs(gs[i] - gs[i - 1]) > 0.3) {
      let lo = ks[i - 1], hi = ks[i], glo = gs[i - 1];
      while (hi - lo > eps) { const mid = (lo + hi) / 2, gm = at(mid); if (Math.abs(gm - glo) <= 0.3) lo = mid; else hi = mid; }
      // Both sides meet at one point, the foot stepping there (no sliver of sheet missing).
      const run = runs[runs.length - 1], kb = (lo + hi) / 2;
      run.k.push(kb); run.g.push(at(lo));
      runs.push({ k: [kb], g: [at(hi)] });
    }
    const run = runs[runs.length - 1];
    if (ks[i] > run.k[run.k.length - 1]) { run.k.push(ks[i]); run.g.push(gs[i]); }
  }
  const cols: [number, number, number, number][] = [];
  const maxSpan = 4 / Math.max(s.length, 1e-6);
  for (const { k, g } of runs) {
    if (k.length === 1) continue;
    let i = 0;
    while (i < k.length - 1) {
      let j = i + 1;
      // Extend while the straight line i..j+1 stays within 0.1 m of every sample between.
      while (j + 1 < k.length && k[j + 1] - k[i] <= maxSpan) {
        let ok = true;
        for (let m = i + 1; m <= j; m++) {
          const t = (k[m] - k[i]) / (k[j + 1] - k[i]);
          if (Math.abs(g[i] + (g[j + 1] - g[i]) * t - g[m]) > 0.1) { ok = false; break; }
        }
        if (!ok) break;
        j++;
      }
      cols.push([k[i], g[i], k[j], g[j]]);
      i = j;
    }
  }
  return cols;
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

type Axis = 'x' | 'z';
interface Span { t0: number; t1: number; y0: number; y1: number }

/** Subtract `cover` rectangles (t × y) from `rect`; what is left, as rectangles merged along t where their y matches. */
function uncovered(rect: Span, cover: readonly Span[]): Span[] {
  const cuts = [rect.t0, rect.t1];
  for (const c of cover) for (const t of [c.t0, c.t1]) if (t > rect.t0 + EPS && t < rect.t1 - EPS) cuts.push(t);
  cuts.sort((a, b) => a - b);
  const out: Span[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const t0 = cuts[i], t1 = cuts[i + 1];
    if (t1 - t0 <= EPS) continue;
    const over = cover.filter(c => c.t0 <= t0 + EPS && c.t1 >= t1 - EPS).map(c => [Math.max(c.y0, rect.y0), Math.min(c.y1, rect.y1)] as const)
      .filter(([a, b]) => b > a + EPS).sort((a, b) => a[0] - b[0]);
    let y = rect.y0;
    const free: [number, number][] = [];
    for (const [a, b] of over) { if (a > y + EPS) free.push([y, a]); y = Math.max(y, b); }
    if (rect.y1 > y + EPS) free.push([y, rect.y1]);
    for (const [y0, y1] of free) {
      const prev = out.find(o => Math.abs(o.t1 - t0) <= EPS && Math.abs(o.y0 - y0) <= EPS && Math.abs(o.y1 - y1) <= EPS);
      if (prev) prev.t1 = t1; else out.push({ t0, t1, y0, y1 });
    }
  }
  return out;
}

/** A capped ward (HEAD 2's Ronin: fight-time caps over his low walls' tops, so no wall top can be stood on): the veil
 *  is drawn WHERE THE BODY MEETS IT — every vertical face of the ward boxes' union that a player inside the court can
 *  reach: the faces turned to the court (a cap's inner face from its wall's top up; a slab's inner face from the floor
 *  where no cap stands in front of it; the side with no low wall from the floor) and the end faces met in a gap. A
 *  slab's face directly under a cap is the wall's (the wall is the barrier below the cap): no veil there. Outer faces
 *  (turned away from the court) get none. Corners close where the inner faces meet. */
function reachablePanels(boxes: readonly Box3[], mid: { x: number; z: number }, solids: readonly Box3[] = []): WardPanel[] {
  const panels: WardPanel[] = [];
  let along = 0;
  // The ward's footprint: a face on its edge, turned outward, is the ring's outside (a corner's end face).
  const lo = { x: Infinity, z: Infinity }, hi = { x: -Infinity, z: -Infinity };
  for (const b of boxes) for (const a of ['x', 'z'] as const) { lo[a] = Math.min(lo[a], b.min[a]); hi[a] = Math.max(hi[a], b.max[a]); }
  // The level's own solids near the ward (a gatehouse, the low walls): a face pressed against one is not met by a
  // body either, and a veil there would z-fight its stone.
  const near = solids.filter(o => o.max.x > lo.x - 1 && o.min.x < hi.x + 1 && o.max.z > lo.z - 1 && o.min.z < hi.z + 1);
  for (const b of boxes) {
    const long: Axis = alongX(b) ? 'x' : 'z';
    for (const n of ['x', 'z'] as const) for (const side of [-1, 1] as const) {
      const t: Axis = n === 'x' ? 'z' : 'x', c = side > 0 ? b.max[n] : b.min[n];
      // Turned away from the court: not met from inside. (End faces, across the box's length, are met in a gap.)
      if (n !== long && (mid[n] - c) * side <= 0) continue;
      if ((side > 0 && c >= hi[n] - EPS) || (side < 0 && c <= lo[n] + EPS)) continue;
      const rect: Span = { t0: b.min[t], t1: b.max[t], y0: b.min.y, y1: b.max.y }, cover: Span[] = [];
      const out = c + side * 2 * EPS;
      for (const o of near) if (o.min[n] < out && o.max[n] > out) cover.push({ t0: o.min[t], t1: o.max[t], y0: o.min.y, y1: o.max.y });
      for (const o of boxes) {
        if (o === b) continue;
        // Another ward box just outside this face hides it.
        if (o.min[n] < out && o.max[n] > out) cover.push({ t0: o.min[t], t1: o.max[t], y0: o.min.y, y1: o.max.y });
        // A cap standing in front of this (inward) face, up to CAP_INSET in: below the cap is its wall.
        if (n !== long && alongX(o) === alongX(b)) {
          const front = side > 0 ? o.max[n] : o.min[n], ahead = (front - c) * side;
          if (ahead > EPS && ahead <= CAP_INSET + EPS && o.min.y > b.min.y + EPS) cover.push({ t0: o.min[t], t1: o.max[t], y0: b.min.y, y1: o.min.y });
        }
      }
      // Two ward boxes sharing a face's plane (a slab's and its cap's end at a jamb): the first one drawn keeps it.
      for (const q of panels) {
        if (q.a[n] !== q.b[n] || Math.abs(q.a[n] - c) > EPS) continue;
        cover.push({ t0: Math.min(q.a[t], q.b[t]), t1: Math.max(q.a[t], q.b[t]), y0: q.y0, y1: q.y1 });
      }
      for (const r of uncovered(rect, cover)) {
        if (r.t1 - r.t0 < 0.02 || r.y1 - r.y0 < 0.02) continue;
        const at = (v: number) => (n === 'x' ? { x: c, z: v } : { x: v, z: c });
        panels.push({ a: at(r.t0), b: at(r.t1), y0: r.y0, y1: r.y1, u: along });
        along += r.t1 - r.t0 + 0.37;
      }
    }
  }
  return panels;
}

/** The ward's sheets. A ward of plain slabs (the King's fort, the Empress's court, the Shogun's hall, today's Ronin)
 *  draws one sheet through the middle of each box, joined at butt corners, exactly as before; a ward with caps (see
 *  `capOf`) draws on the faces a player inside meets (`reachablePanels`). */
export function wardPanels(boxes: readonly Box3[], solids: readonly Box3[] = []): WardPanel[] {
  const mid = { x: 0, z: 0 };
  for (const b of boxes) { mid.x += (b.min.x + b.max.x) / 2 / boxes.length; mid.z += (b.min.z + b.max.z) / 2 / boxes.length; }
  if (boxes.some(c => boxes.some(p => capOf(c, p, mid)))) return reachablePanels(boxes, mid, solids);
  const panels: WardPanel[] = [];
  let along = 0;
  for (const p of boxes) {
    const s = wardSheet(p, boxes);
    panels.push({ a: s.a, b: s.b, y0: s.y0, y1: s.y1, u: along });
    along += s.length + 0.37; // boxes do not share tongues exactly at their seams
  }
  return panels;
}

function buildSheet(boxes: readonly Box3[], solids: readonly Box3[] = [], ground?: WardGround): T.BufferGeometry {
  const pos: number[] = [], u: number[] = [], v: number[] = [], hgt: number[] = [], gnd: number[] = [], index: number[] = [];
  for (const s of wardPanels(boxes, solids)) {
    const h = s.y1 - s.y0, length = Math.hypot(s.b.x - s.a.x, s.b.z - s.a.z);
    // Two triangles per column (the fragment shader paints everything): along-the-ward metres in aU, 0..1 up in aV,
    // and in aG the visible surface's height above the panel's foot (its box may be buried), sampled once here.
    // Without a sampler: one column, from the panel's foot.
    const column = (k: number, g0: number, g1: number, k1: number) => {
      const base = pos.length / 3;
      const x0 = s.a.x + (s.b.x - s.a.x) * k, z0 = s.a.z + (s.b.z - s.a.z) * k;
      const x1 = s.a.x + (s.b.x - s.a.x) * k1, z1 = s.a.z + (s.b.z - s.a.z) * k1;
      pos.push(x0, s.y0, z0, x1, s.y0, z1, x1, s.y1, z1, x0, s.y1, z0);
      u.push(s.u + length * k, s.u + length * k1, s.u + length * k1, s.u + length * k);
      v.push(0, 0, 1, 1); hgt.push(h, h, h, h); gnd.push(g0, g1, g1, g0);
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    if (!ground) column(0, 0, 0, 1);
    else for (const [k0, g0, k1, g1] of footColumns({ a: s.a, b: s.b, y0: s.y0, length }, h, ground)) column(k0, g0, g1, k1);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('aU', new T.Float32BufferAttribute(u, 1));
  g.setAttribute('aV', new T.Float32BufferAttribute(v, 1));
  g.setAttribute('aH', new T.Float32BufferAttribute(hgt, 1));
  g.setAttribute('aG', new T.Float32BufferAttribute(gnd, 1));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}

export class Wards {
  readonly wards: Ward[] = [];
  constructor(private scene: T.Scene) {}

  /** Builds the wards of every fort whose boss raises one (and that has ward boxes). */
  /** `solids`: the level's solid boxes (optional): a capped ward draws no veil on a face pressed against one.
   *  `ground`: the visible surface under the wards (optional): the fire ward's flames stand on it, not on a buried foot.
   *  (The Ronin's veil ignores it: its sheet's buried part is simply hidden by the ground in front of it.) */
  setLevel(forts: readonly Fort[], enemies: readonly EnemySpawn[], solids: readonly Box3[] = [], ground?: WardGround) {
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
      const mesh = new T.Mesh(buildSheet(boxes, solids, ground), material);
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
