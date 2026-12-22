// The ground a committed straight charge can hurt (`groundTell` 'rushLane', #489: the ronin's draw slash, the berserker's
// rush): exactly the published rectangle a → b, 2 × `halfWidth` wide, square ends, nothing added (it already includes the
// body). One look for every enemy: nothing here reads who sent it.
//  - aiming (`CharacterView.rushAim`, while his aim still turns): the same lane, FAINT, turning with him: "he is looking for you".
//    The moment his line is fixed ('rushLane') it snaps to full strength and stays put: "get out now";
//  - warning: a crimson fill in a dark ink border with a pale line in it (so it stands out on snow, on fallen leaves and on
//    grass), and pale arrowheads pointing where he will go, lighting one after another as the moment nears;
//  - lit (only on `groundTellLit`): the red that means "it hurts now", with a white flash; drawn through the frame that
//    carries `groundTellEnd`, then gone. Called off (`groundTellCancel`): it fades at once, never lit.
// ONE continuous surface, laid over the ground on a fine grid when the tell is cast: over steps, planks and trail edges, never
// under them. The border and the arrowheads are painted IN it, so nothing can lie past the rectangle and no part of it is
// bare: its fill has the same opacity at every point.
// Its events end it. If they never come it goes with its owner: gone, dead, knocked out of it, or no longer charging.
import * as T from 'three';
import type { CharacterView, GameEvents } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { PALETTE as P } from '../../core/palette';

/** The warning's crimson (a fire ring's warning's own) and the lit red. */
export const LANE_WARN = new T.Color('#a3241a'), LANE_LIT = new T.Color('#e3310b');
/** The grid: this many cells across, a row every ROW m along (up to MAX_ROWS; a longer lane's rows are longer). */
const COLS = 16, MAX_ROWS = 110, ROW = 0.15;
/** Height over the ground (m), and how far toward the eye its depth is taken, so a ridge between two samples cannot cut it. */
const LIFT = 0.035, BIAS = 0.07;
const IN = 0.05, OUT = 0.12, FLASH = 0.12;
/** How much of the way to full strength an aimed lane grows as his wind-up runs out. The growing IS the warning for one who fixes
 *  his line only as he runs (the berserker, the Bandit King's way): by its last third nobody may miss it. The snap is the last step. */
const GROWS = 0.8;
/** A warning that neither its events nor its owner's state ends: how long past `duration` it may stand. (A lit lane never
 *  ages out: while he charges, it may hurt.) */
const FAILSAFE = 1.5;
/** The highest a charge steps up (the movement's 0.4 m, and a hair): what stands higher over the footing before it is not ground
 *  to him. It stands ON the lane and covers it. */
const STEP = 0.41;
/** The rows a footing is remembered for (his body spans a crack between two boards). */
const SPAN = 3;
/** The highest ground at (x, z) that is not over `fromY` (the live physics' `groundHeight`), whether it is bare terrain, and the terrain's own height there,
 *  under a solid too (NaN: not known). */
export type Footing = (x: number, z: number, fromY: number) => { y: number; terrain: boolean; land: number };
/** The solids that touch a box: the live physics' own. */
export type SolidsIn = (b: Box3) => readonly { box: Box3 }[];
/** How long its owner may be seen not charging before it is taken for over (s): his pose may change a step before its event. */
export const OWNER_GRACE = 0.1;
const CHARGING = new Set<string>(['rush', 'thrust', 'attack', 'sweep', 'slam']);
const KNOCKED = new Set<string>(['hurt', 'stagger', 'knockdown', 'getUp', 'launched', 'dead']);

const VERTEX = `attribute vec2 way; varying vec2 w; void main(){ w = way; vec4 v = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*v;
  vec4 n = projectionMatrix*vec4(v.xyz*(1.-${BIAS.toFixed(2)}/max(.2,length(v.xyz))),1.); gl_Position.z = n.z/n.w*gl_Position.w; }`;
/** `w`: metres along the lane and across it from its middle. `fill`: its least opacity, everywhere in it. */
const FRAGMENT = `uniform float len,half_,fill,fade,ripe,lit,faint; uniform vec3 tint,ink,pale; varying vec2 w;
  float h2(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
  float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}
  void main(){
    float dry = n2(vec2(w.x*1.1, w.y*17.))*.6 + n2(vec2(w.x*3.7, w.y*43.))*.4; // a loaded brush drawn along it
    vec3 c = mix(tint, mix(tint, ink, .30), smoothstep(.56,.72,dry)); c = mix(c, mix(tint, pale, .30), smoothstep(.36,.20,dry)); float a = fill;
    // Arrowheads: where he will go. In the warning they light one after another, from him to the end.
    float wing = .52*half_, deep = min(min(.6,.55*half_),len*.3), n = clamp(floor((len-.5)/1.5),1.,12.), gap = (len-deep)/n;
    float i = clamp(floor((w.x + deep*abs(w.y)/wing - deep)/gap),0.,n-1.), tip = (i+.5)*gap + deep, on = max(lit, step(tip/len, ripe*1.1));
    float off = abs(w.x - tip + deep*abs(w.y)/wing)*wing/length(vec2(wing,deep)) + .012*(dry-.5), thick = min(mix(.055,.09,on), .16*half_), inside = step(abs(w.y), wing);
    float dark = inside*smoothstep(thick+.055,thick+.03,off), head = inside*smoothstep(thick,thick-.02,off);
    c = mix(c, ink, dark*mix(.5,.85,on)); c = mix(c, pale, head*mix(.6,1.,on)); a = max(a, max(dark*.8, head)*mix(.75,1.,on));
    // The border, on the inside of its true edges: dark ink with a pale line down it.
    float e = min(half_-abs(w.y), min(w.x, len-w.x)), wide = min(.17, min(half_,len*.5)*.4), b = smoothstep(wide+.012, wide-.012, e + .025*(dry-.5)), hair = smoothstep(.2,.15,abs(e/wide-.52)*mix(1.,.7,lit));
    c = mix(c, mix(ink, pale, hair), b); a = max(a, b*.96);
    // Only aimed: a thin wash inside a plain thin edge, the arrowheads barely there. Nothing of it is as strong as any part of the warning.
    float edge = smoothstep(.085,.065, e + .02*(dry-.5)); a = mix(a, max(.38 + .16*head, .88*edge), faint); c = mix(c, mix(mix(tint, pale, .22*head), ink, .80*edge), faint);
    gl_FragColor = vec4(c, a*fade);
    #include <colorspace_fragment>
  }`;

/** Over every other mark on the ground (the decal batches, 5), under the ribbons (6): it always reads on top. */
export const LANE_ORDER = 5.5;

class Lane {
  live = false; owner = -1; tellId = -1;
  born = 0; danger = 0; duration = 1; litAt = NaN; dropAt = NaN; endSeen = false; endDone = false;
  /** Since when its owner has not been seen charging (NaN: he is); a lit lane's last frame, once he is known to be out of it. */
  idleAt = NaN; last = false;
  /** Only aimed so far (`rushAim`): faint, laid again whenever it turns. `at`: where it was last laid. `seen`: this frame. */
  aim = false; seen = false; snap = false; near = 0; readonly at = new Float64Array(7);
  /** The length and half width its `way` was last sent to the card for: turning changes neither. */
  wayLen = NaN; wayHalf = NaN; wayRows = 0;
  readonly mesh: T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
  readonly pos = new Float32Array((MAX_ROWS + 1) * (COLS + 1) * 3); readonly way = new Float32Array((MAX_ROWS + 1) * (COLS + 1) * 2);
  constructor(index: T.BufferAttribute, scene?: T.Scene) {
    const g = new T.BufferGeometry(); g.setIndex(index);
    g.setAttribute('position', new T.BufferAttribute(this.pos, 3)); g.setAttribute('way', new T.BufferAttribute(this.way, 2));
    const u = { len: { value: 1 }, half_: { value: 1 }, fill: { value: 1 }, fade: { value: 1 }, ripe: { value: 0 }, lit: { value: 0 }, faint: { value: 0 }, tint: { value: new T.Color() }, ink: { value: new T.Color(P.ink) }, pale: { value: new T.Color('#fff4dc') } };
    this.mesh = new T.Mesh(g, new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, toneMapped: false, vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: u }));
    this.mesh.name = 'Rush lane'; this.mesh.visible = false; this.mesh.frustumCulled = false; this.mesh.renderOrder = LANE_ORDER; scene?.add(this.mesh);
  }
}

/** An aimed lane is laid again once he turned by more than 1°, or an end, its length or its height moved by more than 5 cm. (When
 *  his line is fixed it is laid exactly.) */
const TURN = Math.cos(Math.PI / 180), SHIFT = 0.05;
function moved(at: Float64Array, a: Vec3, b: Vec3, half: number) {
  const x = b.x - a.x, z = b.z - a.z, x0 = at[3] - at[0], z0 = at[5] - at[2], n = Math.hypot(x, z), n0 = Math.hypot(x0, z0);
  return half !== at[6] || x * x0 + z * z0 < TURN * n * n0 || Math.abs(n - n0) > SHIFT || Math.hypot(a.x - at[0], a.z - at[2]) > SHIFT || Math.abs(a.y - at[1]) > SHIFT || Math.abs(b.y - at[4]) > SHIFT;
}

export class RushLanes {
  private lanes: Lane[] = [];
  private scene?: T.Scene;
  private readonly index = (() => {
    const s = COLS + 1, i = new Uint16Array(MAX_ROWS * COLS * 6); let k = 0;
    for (let r = 0; r < MAX_ROWS; r++) for (let c = 0; c < COLS; c++) { const a = r * s + c; i.set([a, a + 1, a + s, a + 1, a + s + 1, a + s], k); k += 6; }
    return new T.BufferAttribute(i, 1);
  })();
  private readonly raw = new Float32Array((MAX_ROWS + 1) * (COLS + 1));
  private readonly bare = new Uint8Array((MAX_ROWS + 1) * (COLS + 1));
  private readonly land = new Float32Array((MAX_ROWS + 1) * (COLS + 1));
  /** The footing round each point, with no allowance for a ridge: what a step is measured from. */
  private readonly reach = new Float32Array((MAX_ROWS + 1) * (COLS + 1));
  private static readonly white = new T.Color('#ffffff');

  /** Two are made with the scene, so their program is compiled at load, never in the frame of a first charge. */
  init(scene: T.Scene) { this.dispose(); this.scene = scene; for (let i = 0; i < 2; i++) this.lanes.push(new Lane(this.index, scene)); }
  dispose() { for (const k of this.lanes) { k.mesh.removeFromParent(); k.mesh.geometry.dispose(); k.mesh.material.dispose(); } this.lanes = []; }

  /** Take a 'rushLane' tell; false for any other kind. A live lane is never overwritten: the pool grows. */
  start(e: GameEvents['groundTell'], now: number, footing?: Footing, solids?: SolidsIn): boolean {
    if (e.kind !== 'rushLane') return false;
    const { a, b, halfWidth = 0 } = e;
    if (!b || !(halfWidth > 0) || !(e.duration > 0)) return true;
    const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
    if (len < 1e-3) return true;
    // His aim is fixed: his faint lane itself becomes the true one, at full strength on this very frame.
    const aimed = this.lanes.find(l => l.live && l.aim && l.owner === e.ownerId && l.dropAt !== l.dropAt);
    // He charges once at a time: a lit lane of his whose end never came is over now.
    for (const l of this.lanes) if (l.live && l.owner === e.ownerId && l.tellId !== (e.tellId ?? -1) && l.litAt === l.litAt) l.endSeen = true;
    let k = aimed ?? this.lanes.find(l => l.live && l.owner === e.ownerId && l.tellId === (e.tellId ?? -1)) ?? this.lanes.find(l => !l.live);
    if (!k) this.lanes.push(k = new Lane(this.index, this.scene));
    k.live = true; k.owner = e.ownerId; k.tellId = e.tellId ?? -1;
    k.born = e.startTime ?? now; k.danger = Math.max(0, e.dangerStart ?? 0); k.duration = e.duration;
    k.aim = false; k.snap = !!aimed;
    k.litAt = k.dropAt = k.idleAt = NaN; k.endSeen = k.endDone = k.last = false;
    if (!aimed || !this.laidAt(k, a, b, halfWidth)) this.lay(k, a, dx / len, dz / len, b.y - a.y, len, halfWidth, footing, solids); // (just as previewed: it lies there already)
    return true;
  }
  /** Whether an aimed lane was laid exactly on this rectangle. */
  private laidAt(k: Lane, a: Vec3, b: Vec3, half: number) { const t = k.at; return t[0] === a.x && t[1] === a.y && t[2] === a.z && t[3] === b.x && t[4] === b.y && t[5] === b.z && t[6] === half; }
  /** The lanes of those whose aim still turns, before anything is drawn: laid where each would run now, again only once it moved enough to see. */
  aims(views: readonly CharacterView[], time: number, footing?: Footing, solids?: SolidsIn) {
    for (const k of this.lanes) k.seen = false;
    for (const v of views) {
      const aim = v.rushAim; if (!aim || v.hp <= 0 || v.presence === 0) continue;
      const { a, b, halfWidth } = aim, dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz); if (len < 1e-3 || !(halfWidth > 0)) continue;
      // (his last charge's lane, still in its last frame, is another lane: it ends by itself)
      let k = this.lanes.find(l => l.live && l.aim && l.owner === v.id && l.dropAt !== l.dropAt), fresh = false;
      if (!k) {
        k = this.lanes.find(l => !l.live); if (!k) this.lanes.push(k = new Lane(this.index, this.scene));
        k.live = k.aim = fresh = true; k.owner = v.id; k.tellId = -2; k.born = time; k.danger = 0; k.duration = Infinity; k.snap = false; k.litAt = k.dropAt = k.idleAt = NaN; k.endSeen = k.endDone = k.last = false;
      }
      k.seen = true; k.near = v.anim === 'windup' ? Math.min(1, Math.max(0, v.animProgress || 0)) : 0; const at = k.at;
      if (!fresh && !moved(at, a, b, halfWidth)) continue;
      at[0] = a.x; at[1] = a.y; at[2] = a.z; at[3] = b.x; at[4] = b.y; at[5] = b.z; at[6] = halfWidth;
      this.lay(k, a, dx / len, dz / len, b.y - a.y, len, halfWidth, footing, solids);
    }
    for (const k of this.lanes) if (k.live && k.aim && !k.seen && k.dropAt !== k.dropAt) k.dropAt = time; // (broken off: he never ran)
  }
  /** Lay its surface along the footing the charge can reach: row by row from his feet, each sample is the ground no higher than a
   *  step over the footing before it. So it climbs stairs and never a crate, a wall or a raised bar, and goes on behind them at the
   *  height he does.
   *  A solid's edge can hide between two samples, so a point also takes the height of any SOLID sample beside it. Bare terrain has no
   *  such edges: there a point keeps its own height (a slope must not float the lane), and only a ridge between two samples adds
   *  what it can stand over them.
   *  LEFT AS IT IS, on purpose (the captain, #501): the lane hangs over an abrupt drop, and does not follow ramps steeper than anyone
   *  can walk, nor offset treads that a straight charge cannot climb; and a crest inside its outermost column can bury part of its
   *  outer 0.15 m by about 3 cm. */
  private lay(k: Lane, a: { x: number; y: number; z: number }, ux: number, uz: number, climb: number, len: number, half: number, footing?: Footing, solids?: SolidsIn) {
    const rows = Math.min(MAX_ROWS, Math.max(2, Math.ceil(len / ROW))), s = COLS + 1, raw = this.raw, bare = this.bare, land = this.land, reach = this.reach;
    for (let i = 0; i <= rows; i++) for (let j = 0; j < s; j++) {
      const u = len * i / rows, v = half * (2 * j / COLS - 1), o = i * s + j; let before = i ? -Infinity : a.y;
      for (let di = Math.max(0, i - SPAN); di < i; di++) for (let dj = Math.max(0, j - 1); dj <= Math.min(COLS, j + 1); dj++) before = Math.max(before, raw[di * s + dj]);
      k.way[2 * o] = u; k.way[2 * o + 1] = v; k.pos[3 * o] = ux * u + uz * v; k.pos[3 * o + 2] = uz * u - ux * v;
      const g = footing?.(a.x + k.pos[3 * o], a.z + k.pos[3 * o + 2], before + STEP); raw[o] = g && g.y === g.y ? g.y : a.y + climb * i / rows; bare[o] = g?.terrain ? 1 : 0; land[o] = g ? g.land : NaN;
    }
    for (let i = 0; i <= rows; i++) for (let j = 0; j < s; j++) {
      const o = i * s + j; let top = raw[o];
      for (let di = Math.max(0, i - 1); di <= Math.min(rows, i + 1); di++) for (let dj = Math.max(0, j - 1); dj <= Math.min(COLS, j + 1); dj++) if (!bare[di * s + dj]) top = Math.max(top, raw[di * s + dj]);
      reach[o] = top; // (the ridge's allowance is only drawn: a step is never measured from it)
      if (land[o] === land[o]) top = Math.max(top, land[o] + this.ridge(o, i, rows, s) + this.ridge(o, j, COLS, 1));
      k.pos[3 * o + 1] = top - a.y + LIFT;
    }
    if (solids) this.solidsInto(k, a, ux, uz, len, half, rows, solids);
    const g = k.mesh.geometry, u = k.mesh.material.uniforms; k.mesh.position.set(a.x, a.y, a.z); g.setDrawRange(0, rows * COLS * 6);
    // (where a point lies in the lane depends on its length and width alone)
    const same = k.wayRows === rows && Math.abs(k.wayLen - len) < 1e-4 && Math.abs(k.wayHalf - half) < 1e-4; // (a turn alone stirs the length's last digits)
    if (!same) { k.wayRows = rows; k.wayLen = len; k.wayHalf = half; }
    for (const name of same ? ['position'] : ['position', 'way']) { const t = g.getAttribute(name) as T.BufferAttribute; t.clearUpdateRanges(); t.addUpdateRange(0, (rows + 1) * s * t.itemSize); t.needsUpdate = true; }
    u.len.value = len; u.half_.value = half;
  }
  /** How far a ridge in the terrain can stand over the line between this sample (the `n`th of 0..`last`, `by` apart) and the next one
   *  on either side: where the slope before them is steeper up than the slope after, a quarter of the difference at most. From the terrain's own heights: a kerb on one of the samples does not hide the ridge beside it. */
  private ridge(o: number, n: number, last: number, by: number) {
    const land = this.land; let over = 0;
    for (const d of [by, -by]) { // the stretch from o to o + d, the sample before it and the one after
      const m = d > 0 ? n : last - n; if (m < 1 || m > last - 2) continue;
      over = Math.max(over, (land[o] - land[o - d] - land[o + 2 * d] + land[o + d]) / 4);
    }
    return over;
  }
  /** Take the tops of the solids that cross it into its surface: a sill, a plank or a kerb can be thinner than the grid. Every
   *  cell one touches is raised to its top at all four corners, so the surface stands over the whole of it. */
  private solidsInto(k: Lane, a: { x: number; y: number; z: number }, ux: number, uz: number, len: number, half: number, rows: number, solids: SolidsIn) {
    const s = COLS + 1, reach = this.reach, du = len / rows, dv = 2 * half / COLS; let lo = Infinity, hi = -Infinity;
    for (let o = (rows + 1) * s - 1; o >= 0; o--) { lo = Math.min(lo, reach[o]); hi = Math.max(hi, reach[o]); }
    const wx = Math.abs(uz) * half, wz = Math.abs(ux) * half, bx = a.x + ux * len, bz = a.z + uz * len;
    for (const { box } of solids({ min: { x: Math.min(a.x, bx) - wx, y: lo - 0.1, z: Math.min(a.z, bz) - wz }, max: { x: Math.max(a.x, bx) + wx, y: hi + STEP, z: Math.max(a.z, bz) + wz } })) {
      const cx = (box.min.x + box.max.x) / 2 - a.x, cz = (box.min.z + box.max.z) / 2 - a.z, hx = (box.max.x - box.min.x) / 2, hz = (box.max.z - box.min.z) / 2;
      // Its footprint in the lane's own frame, then cell by cell: two rectangles touch unless one of their four axes parts them.
      const u = cx * ux + cz * uz, v = cx * uz - cz * ux, ru = Math.abs(ux) * hx + Math.abs(uz) * hz, rv = Math.abs(uz) * hx + Math.abs(ux) * hz;
      const i0 = Math.max(0, Math.floor((u - ru) / du)), i1 = Math.min(rows - 1, Math.floor((u + ru) / du)), j0 = Math.max(0, Math.floor((v - rv + half) / dv)), j1 = Math.min(COLS - 1, Math.floor((v + rv + half) / dv));
      const ex = Math.abs(ux) * du / 2 + Math.abs(uz) * dv / 2, ez = Math.abs(uz) * du / 2 + Math.abs(ux) * dv / 2;
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const mu = (i + 0.5) * du, mv = (j + 0.5) * dv - half; if (Math.abs(ux * mu + uz * mv - cx) > hx + ex || Math.abs(uz * mu - ux * mv - cz) > hz + ez) continue;
        const o = i * s + j, top = box.max.y; if (top > Math.max(reach[o], reach[o + 1], reach[o + s], reach[o + s + 1]) + STEP) continue; // (a wall or a post: not ground)
        for (const c of [o, o + 1, o + s, o + s + 1]) k.pos[3 * c + 1] = Math.max(k.pos[3 * c + 1], top - a.y + LIFT);
      }
    }
  }
  private each(owner: number, tellId: number | undefined, f: (k: Lane) => void) {
    for (const k of this.lanes) if (k.live && k.owner === owner && k.tellId === (tellId ?? -1)) f(k);
  }
  light(owner: number, tellId: number | undefined, now: number) { this.each(owner, tellId, k => { if (k.dropAt !== k.dropAt && k.litAt !== k.litAt) { k.litAt = now; k.idleAt = NaN; } }); }
  ended(owner: number, tellId: number | undefined) { this.each(owner, tellId, k => { k.endSeen = true; }); }
  /** Called off. A lit lane is never cancelled (the contract): it stands until its end. */
  cancel(owner: number, tellId: number | undefined, now: number) { this.each(owner, tellId, k => { if (k.litAt !== k.litAt && k.dropAt !== k.dropAt) k.dropAt = now; }); }
  /** Whether `owner` has a lane on the ground (warning or lit): his charge's true shape is showing. */
  pending(owner: number) { for (const k of this.lanes) if (k.live && k.owner === owner && k.dropAt !== k.dropAt) return true; return false; }
  clear(owner?: number) { for (const k of this.lanes) if (owner === undefined || k.owner === owner) { k.live = false; k.mesh.visible = false; } }

  /** Whether its owner is out of his charge: at once if he is gone, dead or knocked out of it; else once he has not been
   *  seen charging for OWNER_GRACE. Only a fallback: his events come first. */
  private over(k: Lane, time: number, him?: CharacterView) {
    if (!him || him.hp <= 0 || KNOCKED.has(him.anim)) return true;
    if (CHARGING.has(him.anim) || (k.litAt !== k.litAt && (him.anim === 'windup' || him.telegraph === 'rush'))) { k.idleAt = NaN; return false; }
    if (k.idleAt !== k.idleAt) k.idleAt = time;
    return time - k.idleAt >= OWNER_GRACE - 1e-9;
  }
  /** `owner`: his view this frame, undefined once he is gone. */
  draw(time: number, owner: (id: number) => CharacterView | undefined) {
    for (const k of this.lanes) {
      k.mesh.visible = false;
      if (!k.live) continue;
      if (k.endDone || k.last) { k.live = false; continue; } // (its last frame was drawn)
      const lit = k.litAt === k.litAt, age = Math.max(0, time - k.born);
      if (!k.endSeen) { // (its end, whenever it comes, is drawn: no clock takes it first)
        if (!k.aim && k.dropAt !== k.dropAt && this.over(k, time, owner(k.owner))) { if (lit) k.last = true; else k.dropAt = time; } // (lit: it may have hurt on a step of this very frame)
        if (time - k.dropAt >= OUT || (!lit && age > k.duration + FAILSAFE)) { k.live = false; continue; }
      }
      const gone = k.dropAt === k.dropAt ? Math.max(0, (time - k.dropAt) / OUT) : 0, u = k.mesh.material.uniforms, ripe = k.danger > 0 && !k.snap ? Math.min(1, age / k.danger) : 1;
      u.lit.value = lit ? 1 : 0; u.ripe.value = ripe; u.fill.value = lit ? 0.92 : 0.64 + 0.16 * ripe; u.faint.value = k.aim ? 1 - GROWS * Math.min(1, k.near / 0.8) : 0; u.fade.value = (lit || k.snap ? 1 : Math.min(1, 0.4 + 0.6 * age / IN)) * Math.max(0, 1 - gone);
      u.tint.value.copy(lit ? LANE_LIT : LANE_WARN); if (lit) u.tint.value.lerp(RushLanes.white, 0.45 * Math.max(0, 1 - (time - k.litAt) / FLASH));
      k.mesh.visible = true; if (k.endSeen) k.endDone = true;
    }
  }
}
