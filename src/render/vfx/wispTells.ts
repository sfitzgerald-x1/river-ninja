// The wisps' tells (the Hollow Ronin's ghost ninjas; `groundTell` kinds 'wispRise' and 'wispStrike', #395):
//  - 'wispRise': where a wisp will rise (a disc at `a`, `radius`, `duration` s). It never hurts: a cold paper-talisman
//    circle brushed round, four paper slips (ofuda) at its quarters and a pale seep — no dark edge, nothing like a cut.
//    Called off (`groundTellCancel`, its `tellId`) before it completes, it fades out where it is.
//  - 'wispStrike': its charge. The lane a → b (2 × `halfWidth`) is only its PATH: faint pale dabs, no edges. The CUT is
//    planted at b: a wedge of `radius`, ± `halfAngleDeg` round the lane's heading (read from the event: 1.5 m ± 20° today). From its first tick it shows as a
//    warning (a dark ink rim and edges, a light cold wash filling out), so the windup's 0.5 s reads at once; at
//    `dangerStart` it lights — a vivid cold blue, a white flash, a heavier rim — while it can hurt, then lifts off. A
//    `groundTellCancel` (the wisp killed before its cut was delivered: in its windup or dash, or on the ignition tick)
//    fades it out as a warning, never lit (or no longer).
// Every drawn stamp of the wedge stays inside the real wedge (the hurt shape): edges and rim are inset by their own
// half-widths. The floor under every stamp is sampled ONCE, when the tell is cast, into a fixed per-slot array: drawing
// samples nothing and allocates nothing.
import * as T from 'three';
import type { GameEvents, GroundSampler } from '../../core/contract';
import { PALETTE as P } from '../../core/palette';
import { type Batch, Stamp } from './ink';

type Tell = GameEvents['groundTell'];

// The wisps' palette: cold paper and a pale blue seep (never the Ronin's deep indigo or the fire's warm colours); the lit
// cut a vivid cold blue with white, held by a dark ink rim so it reads on pale stone and in fog alike.
const ink = new T.Color(P.ink), paper = new T.Color('#f3f7fa'), seep = new T.Color('#a9c4dc'), mist = new T.Color('#dfe9f2');
const cold = new T.Color('#2f7fe0'), flash = new T.Color('#ffffff'), warnWash = new T.Color('#6f93b8');

/** How long a tell brushes in; a lit cut and a cancelled warning lift off; the rise's circle is drawn round. */
export const WISP_IN = 0.08, WISP_OUT = 0.14, WISP_DROP = 0.25, RISE_DRAW = 0.5;
/** An announced strike whose events never come is dropped this long past its `duration` (fail-safe only). */
const WISP_FAILSAFE = 0.25;

// The rise: rim points, the four slips, seep points.
const R_RIM = 16, R_SLIPS = 4, R_SEEP = 5, R_POINTS = R_RIM + R_SLIPS + R_SEEP;
// The strike: wedge rays × pieces (the wash), the rim, the two edges × pieces, the cut's line, the lane's dabs.
const RAYS = 9, PIECES = 4, RIM = 13, EDGE_P = 3, LINE = 2, LANE = 18;
const W_WASH = 0, W_RIM = RAYS * PIECES, W_EDGE = W_RIM + RIM, W_LINE = W_EDGE + 2 * EDGE_P, W_LANE = W_LINE + LINE;
/** `pad` (#462: the wedge hurts by body overlap, drawn grown by `pad` on every side): side strips, the band past the arc,
 *  the two outer corners and the apex (the lane is never padded: it is harmless). */
const PADP = 4, PAD_ARC = 7;
const W_SIDE = W_LANE + LANE, W_ARC = W_SIDE + 2 * PADP, W_CORNER = W_ARC + PAD_ARC, W_APEX = W_CORNER + 2;
const S_POINTS = W_APEX + 1;
/** Stroke widths (m): the rim and edges (ink), and the inset that keeps each inside the wedge. */
const RIM_W = 0.16, EDGE_W = 0.12, LIT_RIM_W = 0.2, INSET = 0.02;
/** A wash stamp's length as a share of its piece, and an edge stamp's. */
const WASH_LEN = 1.6, EDGE_LEN = 1.1;
/** The angle between wash rays, as a share of the half-angle (they span ± 0.88 of it). */
const RAY_STEP = (2 * 0.88) / (RAYS - 1);
const MAX_RISE = 4, MAX_STRIKE = 3;
/** Stamps the tells can draw at most at once (the cut-mark batch makes room for them). */
export const WISP_STAMPS = MAX_RISE * (R_RIM * 2 + R_SLIPS * 2 + R_SEEP) + MAX_STRIKE * (RAYS * PIECES * 2 + RIM + EDGE_P * 4 + LINE + LANE + 2 * PADP + PAD_ARC + 3);

class Rise {
  live = false; owner = -1; tellId = -1; x = 0; z = 0; radius = 1; duration = 1.2; born = 0; dropAt = NaN;
  readonly pts = new Float32Array(R_POINTS * 6);
}
class Strike {
  live = false; owner = -1; tellId = -1;
  bx = 0; bz = 0; yaw = 0; radius = 1.8; half = Math.PI / 3; halfWidth = 0.35;
  duration = 1.3; danger = 1; born = 0; dropAt = NaN; lane = 0;
  /** ANNOUNCED (`litEvent` + `tellId`): lit only on its `groundTellLit` (`litAge`: its age then), drawn through the
   *  frame carrying its `groundTellEnd`, then gone; never lit or ended on a clock. */
  announced = false; litAge = NaN; endSeen = false; endDone = false;
  /** Drawn grown by this (m) on every side (#462 `pad`; 0: the published wedge as it is). */
  pad = 0;
  readonly pts = new Float32Array(S_POINTS * 6);
  /** Per wash point: the widest a stamp of WASH_LEN can be and stay inside the wedge (from its inner corners). */
  readonly washHalf = new Float32Array(RAYS * PIECES);
}

/** A tell's age at `time` (from its cast tick). An event stamped a tick ahead of the frame counts as just cast. */
const ageAt = (time: number, born: number) => { const a = time - born; return a >= 0 ? a : a >= -2 / 60 - 1e-6 ? 0 : NaN; };

export class WispTells {
  private readonly rises = Array.from({ length: MAX_RISE }, () => new Rise());
  private readonly strikes = Array.from({ length: MAX_STRIKE }, () => new Strike());
  private readonly m = new T.Matrix4(); private readonly s = new T.Vector3(); private readonly n = new T.Vector3();
  private readonly along = new T.Vector3(); private readonly side = new T.Vector3(); private readonly p = new T.Vector3();
  private decals?: Batch;

  /** Live tells (tests). */
  get count() { let n = 0; for (const r of this.rises) if (r.live) n++; for (const k of this.strikes) if (k.live) n++; return n; }

  /** A 'wispRise' or 'wispStrike' tell; false for any other kind. `now`: the sim time to age it from without `startTime`. */
  start(e: Tell, now: number, sample?: GroundSampler) {
    if (e.kind === 'wispRise') { this.rise(e, now, sample); return true; }
    if (e.kind === 'wispStrike') { this.strike(e, now, sample); return true; }
    return false;
  }

  /** `groundTellCancel`: the wisp sends it for a mark whose cut was never DELIVERED — before its danger, or on its
   *  ignition tick or in the spacing hold after (it died before its cut landed). However lit the cut already was, it
   *  fades out as a harmless warning: no cold blue, no flash, nothing that reads as a landed cut. A rise called off
   *  before it completes fades out where it is. */
  cancel(owner: number, tellId: number, time: number) {
    for (const r of this.rises) {
      if (!r.live || r.owner !== owner || r.tellId !== tellId || r.dropAt === r.dropAt) continue;
      r.dropAt = Math.max(0, ageAt(time, r.born) || 0);
    }
    for (const k of this.strikes) {
      if (!k.live || k.owner !== owner || k.tellId !== tellId || k.dropAt === k.dropAt) continue;
      // Authoritative whenever it arrives: never inferred from the tell's age (#409).
      k.dropAt = Math.max(0, ageAt(time, k.born) || 0);
    }
  }
  /** Whether `owner` still has a strike that can cut (live, not called off). */
  pending(owner: number) { for (const k of this.strikes) if (k.live && k.owner === owner && k.dropAt !== k.dropAt) return true; return false; }
  /** Clear one wisp's tells, or all. */
  clear(owner?: number) {
    for (const r of this.rises) if (owner === undefined || r.owner === owner) r.live = false;
    for (const k of this.strikes) if (owner === undefined || k.owner === owner) k.live = false;
  }
  /** Whether the strike with this owner and tell is lit at `time` (tests). */
  lit(owner: number, time: number) {
    for (const k of this.strikes) if (k.live && k.owner === owner && k.dropAt !== k.dropAt && this.isLit(k, ageAt(time, k.born))) return true;
    return false;
  }
  /** Its `groundTellLit` (on its contact tick, before the cut's damage): lit from this frame. */
  light(owner: number, tellId: number, time: number) {
    for (const k of this.strikes) if (k.live && k.announced && k.owner === owner && k.tellId === tellId && k.litAge !== k.litAge && k.dropAt !== k.dropAt) k.litAge = Math.max(0, ageAt(time, k.born) || 0);
  }
  /** Its `groundTellEnd`: drawn on the frame carrying it, gone after. */
  ended(owner: number, tellId: number) {
    for (const k of this.strikes) if (k.live && k.announced && k.owner === owner && k.tellId === tellId && k.litAge === k.litAge) k.endSeen = true;
  }
  private isLit(k: Strike, age: number) {
    return k.announced ? k.litAge === k.litAge : age >= k.danger && age <= k.duration;
  }

  private rise(e: Tell, now: number, sample?: GroundSampler) {
    let r = this.rises.find(x => !x.live);
    if (!r) { r = this.rises[0]; for (const x of this.rises) if (x.born < r.born) r = x; }
    r.live = true; r.owner = e.ownerId; r.x = e.a.x; r.z = e.a.z;
    r.radius = Math.max(0.3, e.radius ?? 1); r.duration = Math.max(0.1, e.duration); r.born = e.startTime ?? now;
    r.tellId = e.tellId ?? -1; r.dropAt = NaN;
    for (let i = 0; i < R_RIM; i++) this.put(r.pts, i, e.a, (i / R_RIM) * Math.PI * 2, r.radius * 0.92, sample);
    for (let i = 0; i < R_SLIPS; i++) this.put(r.pts, R_RIM + i, e.a, Math.PI / 4 + (i * Math.PI) / 2, r.radius * 1.12, sample);
    for (let i = 0; i < R_SEEP; i++) this.put(r.pts, R_RIM + R_SLIPS + i, e.a, (i / R_SEEP) * Math.PI * 2 + 0.4, i ? r.radius * 0.45 : 0, sample);
  }

  private strike(e: Tell, now: number, sample?: GroundSampler) {
    if (!e.b) return;
    let k = this.strikes.find(x => !x.live);
    if (!k) { k = this.strikes[0]; for (const x of this.strikes) if (x.born < k.born) k = x; }
    const dx = e.b.x - e.a.x, dz = e.b.z - e.a.z, len = Math.hypot(dx, dz);
    k.live = true; k.owner = e.ownerId; k.tellId = e.tellId ?? -1; k.bx = e.b.x; k.bz = e.b.z;
    k.yaw = len > 1e-3 ? Math.atan2(dx, dz) : (e.yaw ?? 0);
    k.radius = Math.max(0.5, e.radius ?? 1.8); k.half = ((e.halfAngleDeg ?? 60) * Math.PI) / 180;
    k.halfWidth = Math.max(0.1, e.halfWidth ?? 0.35); k.duration = Math.max(0.1, e.duration);
    k.danger = Math.min(k.duration, Math.max(0, e.dangerStart ?? 0)); k.born = e.startTime ?? now; k.dropAt = NaN;
    k.announced = !!e.litEvent && k.tellId >= 0; k.litAge = NaN; k.endSeen = k.endDone = false;
    k.pad = Math.max(0, (e as { pad?: number }).pad ?? 0);
    const r = k.radius, b = e.b;
    // The wash: rays well inside the edges (each stroke's half-width inset), from near b out to inside the rim.
    // Each stamp's inner corners (nearest b) are the tightest: its half-width is held to what fits there, inside the edges.
    const piece = (r - LIT_RIM_W - 0.3) / PIECES, washL = piece * WASH_LEN;
    for (let i = 0; i < RAYS; i++) for (let j = 0; j < PIECES; j++) {
      const d = 0.3 + piece * (j + 0.5), inner = Math.max(0.05, d - washL / 2);
      const theta = k.half * RAY_STEP * (i - (RAYS - 1) / 2);
      k.washHalf[i * PIECES + j] = Math.max(0, inner * Math.tan(Math.max(0, k.half - Math.abs(theta))) - INSET);
      this.put(k.pts, W_WASH + i * PIECES + j, b, k.yaw + theta, d, sample);
    }
    // The rim (laid across the radius at r - its half-width), its ends inset so its length stays within the edges.
    const p = k.pad;
    // Padded: the rim at the grown arc across the whole half-angle (its corners rounded by the corner blots).
    const rimR = r + p - LIT_RIM_W / 2 - INSET, rimSpan = p > 0 ? k.half : k.half - Math.atan((this.rimLen(k) / 2 + INSET) / (rimR - LIT_RIM_W / 2));
    for (let m = 0; m < RIM; m++) this.put(k.pts, W_RIM + m, b, k.yaw + rimSpan * (m / ((RIM - 1) / 2) - 1), rimR, sample);
    // The edges: along each straight side, inset by their half-width at every piece (padded: offset out to the grown side).
    const edgeL = this.edgeLen(k);
    for (let s = 0; s < 2; s++) for (let j = 0; j < EDGE_P; j++) {
      if (p > 0) {
        const ang = k.yaw + (s ? 1 : -1) * k.half, ux = Math.sin(ang), uz = Math.cos(ang), sg = s ? 1 : -1;
        const d = r * (j + 0.5) / EDGE_P, off = p - EDGE_W / 2 - INSET;
        this.put(k.pts, W_EDGE + s * EDGE_P + j, { x: b.x + ux * d + sg * uz * off, y: b.y, z: b.z + uz * d - sg * ux * off }, 0, 0, sample);
        continue;
      }
      const d = 0.45 + (r - 0.45 - LIT_RIM_W) * (j + 0.5) / EDGE_P, inner = d - edgeL / 2;
      this.put(k.pts, W_EDGE + s * EDGE_P + j, b, k.yaw + (s ? 1 : -1) * (k.half - Math.atan((EDGE_W / 2 + INSET) / inner)), d, sample);
    }
    if (p > 0) {
      for (let s = 0; s < 2; s++) {
        const ang = k.yaw + (s ? 1 : -1) * k.half, ux = Math.sin(ang), uz = Math.cos(ang), sg = s ? 1 : -1;
        for (let j = 0; j < PADP; j++) {
          const d = r * (j + 0.5) / PADP;
          this.put(k.pts, W_SIDE + s * PADP + j, { x: b.x + ux * d + sg * uz * p / 2, y: b.y, z: b.z + uz * d - sg * ux * p / 2 }, 0, 0, sample);
        }
        this.put(k.pts, W_CORNER + s, b, ang, r, sample);
      }
      for (let m = 0; m < PAD_ARC; m++) this.put(k.pts, W_ARC + m, b, k.yaw + k.half * (m / ((PAD_ARC - 1) / 2) - 1), r + p / 2, sample);
      this.put(k.pts, W_APEX, b, k.yaw, 0, sample);
    }
    for (let j = 0; j < LINE; j++) this.put(k.pts, W_LINE + j, b, k.yaw, 0.4 + (r - 0.6) * (j + 0.5) / LINE, sample);
    // The lane: dabs every ~0.55 m from a, stopping short of b (the wedge is the danger, the path is not).
    k.lane = len > 0.6 ? Math.min(LANE, Math.floor((len - 0.4) / 0.55)) : 0;
    for (let i = 0; i < k.lane; i++) {
      const f = (i + 0.5) / k.lane * Math.max(0, len - 0.4) / len;
      this.put(k.pts, W_LANE + i, { x: e.a.x + dx * f, y: e.a.y + (b.y - e.a.y) * f, z: e.a.z + dz * f }, k.yaw, 0, sample);
    }
  }

  /** Draw every live tell at sim time `time`; expired ones free their slot. */
  draw(time: number, decals: Batch, dead?: (owner: number) => boolean) {
    this.decals = decals;
    for (const r of this.rises) {
      if (!r.live) continue;
      const age = ageAt(time, r.born), dropped = r.dropAt === r.dropAt;
      if ((dropped && age > r.dropAt + WISP_DROP) || age > r.duration + WISP_OUT) { r.live = false; continue; }
      if (!(age >= 0)) continue;
      const fade = Math.min(1, age / WISP_IN) * (dropped ? Math.max(0, 1 - (age - r.dropAt) / WISP_DROP) : age > r.duration ? 1 - (age - r.duration) / WISP_OUT : 1);
      // A dropped rise stops where it was: no further brushing round or filling in.
      const at = dropped ? Math.min(age, r.dropAt) : age;
      const ripe = Math.min(1, at / r.duration), drawn = Math.min(1, at / RISE_DRAW);
      // The circle brushed round (a pale stroke over a cold seep line), then the slips and the seep filling in.
      const arc = (2 * Math.PI * r.radius * 0.92) / R_RIM * 1.25;
      for (let i = 0; i < R_RIM; i++) {
        if (i / R_RIM > drawn) break;
        this.stamp(r.pts, i, r.x, r.z, 1, arc, 0.16, seep, 0.75 * fade);
        this.stamp(r.pts, i, r.x, r.z, 1, arc * 0.9, 0.06, paper, 0.9 * fade);
      }
      for (let i = 0; i < R_SLIPS; i++) {
        const a = fade * Math.min(1, Math.max(0, (at - 0.15 * i) / 0.3));
        this.stamp(r.pts, R_RIM + i, r.x, r.z, 0, 0.34, 0.14, paper, 0.92 * a);
        this.stamp(r.pts, R_RIM + i, r.x, r.z, 0, 0.22, 0.03, seep, 0.9 * a);
      }
      for (let i = 0; i < R_SEEP; i++) {
        this.stamp(r.pts, R_RIM + R_SLIPS + i, r.x, r.z, i % 2 as 0 | 1, r.radius * (0.55 + 0.5 * ripe), r.radius * (0.4 + 0.4 * ripe), mist, 0.32 * fade * ripe);
      }
    }
    for (const k of this.strikes) {
      if (!k.live) continue;
      if (k.endDone) { k.live = false; continue; } // (its end's own frame was drawn)
      // A dead caster's warning fades; a lit announced cut stays (it may have hurt on a step of this frame) until its end.
      if (dead?.(k.owner) && k.dropAt !== k.dropAt && !(k.announced && k.litAge === k.litAge)) k.dropAt = Math.max(0, ageAt(time, k.born) || 0);
      const age = ageAt(time, k.born);
      const dropped = k.dropAt === k.dropAt;
      // Announced: ended by its events (a bounded fail-safe past its duration if they never come); else on its clock.
      if ((dropped && age > k.dropAt + WISP_DROP) || age > k.duration + (k.announced && !dropped ? WISP_FAILSAFE : WISP_OUT)) { k.live = false; continue; }
      if (!(age >= 0)) continue;
      const fade = Math.min(1, age / WISP_IN) * (dropped ? Math.max(0, 1 - (age - k.dropAt) / WISP_DROP) : !k.announced && age > k.duration ? 1 - (age - k.duration) / WISP_OUT : 1);
      const lit = !dropped && this.isLit(k, age);
      const ripe = k.danger > 0 ? Math.min(1, age / k.danger) : 1;
      // The lane: faint, pale, only until the dash is done.
      const laneA = fade * (lit ? 0 : 0.22 * (1 - 0.6 * ripe));
      for (let i = 0; i < k.lane; i++) this.stamp(k.pts, W_LANE + i, NaN, NaN, 0, 0.5, k.halfWidth * 2 * 0.9, mist, laneA, k.yaw);
      // The wedge.
      const r = k.radius, span = (2 * k.half * r * 0.5) / RAYS;
      const flashK = lit ? Math.max(0, 1 - (age - (k.announced ? k.litAge : k.danger)) / 0.12) : 0;
      const len = (r - LIT_RIM_W - 0.3) / PIECES * WASH_LEN;
      for (let i = 0; i < RAYS; i++) for (let j = 0; j < PIECES; j++) {
        // Wide enough to meet the next ray at its outer end (so the fill is solid), never past what fits inside the wedge.
        const outer = 0.3 + (r - LIT_RIM_W - 0.3) * (j + 0.5) / PIECES + len / 2;
        const wide = Math.min(Math.max(span * 0.8, outer * RAY_STEP * k.half * 1.12), 2 * k.washHalf[i * PIECES + j]);
        const at = W_WASH + i * PIECES + j;
        // A blot fill (solid, not streaks), a brush layer over it.
        if (lit) {
          this.stamp(k.pts, at, k.bx, k.bz, 0, len, wide, cold, 0.92 * fade, 0, Stamp.Stroke);
          this.stamp(k.pts, at, k.bx, k.bz, 0, len * 0.7, wide * 0.3, flash, (0.2 + 0.6 * flashK) * fade);
        } else {
          // The warning: the whole wedge from the first tick (the windup is short), darkening toward the cut.
          if ((j + 0.5) / PIECES > 0.6 + 0.4 * ripe + 0.15) continue;
          this.stamp(k.pts, at, k.bx, k.bz, 0, len, wide, warnWash, (0.5 + 0.25 * ripe) * fade, 0, Stamp.Stroke);
          this.stamp(k.pts, at, k.bx, k.bz, 0, len * 0.7, wide * 0.3, paper, 0.3 * fade);
        }
      }
      const rimW = lit ? LIT_RIM_W : RIM_W;
      for (let m = 0; m < RIM; m++) this.stamp(k.pts, W_RIM + m, k.bx, k.bz, 1, this.rimLen(k), rimW, ink, 0.95 * fade);
      const edgeLen = this.edgeLen(k), padded = k.pad > 0;
      if (padded) {
        // The grown band (#462): side strips, the band past the arc, blots at the corners and the apex — under the edges.
        const p = k.pad, piece = r / PADP, bandColor = lit ? cold : warnWash, bandA = (lit ? 0.92 : 0.5 + 0.25 * ripe) * fade;
        for (let s = 0; s < 2; s++) {
          const ang = k.yaw + (s ? 1 : -1) * k.half;
          for (let j = 0; j < PADP; j++) this.stamp(k.pts, W_SIDE + s * PADP + j, NaN, NaN, 0, piece * 1.2, p * 1.1, bandColor, bandA, ang, Stamp.Stroke);
          this.stamp(k.pts, W_CORNER + s, NaN, NaN, 0, p * 2.2, p * 2.2, bandColor, bandA, ang + (s ? 1 : -1) * Math.PI / 4, Stamp.Spill);
        }
        const arcLen = (2 * k.half * (r + p / 2)) / (PAD_ARC - 1) * 1.25;
        for (let m = 0; m < PAD_ARC; m++) this.stamp(k.pts, W_ARC + m, k.bx, k.bz, 1, arcLen, p * 1.1, bandColor, bandA, 0, Stamp.Stroke);
        this.stamp(k.pts, W_APEX, NaN, NaN, 0, p * 2.2, p * 2.2, bandColor, bandA, k.yaw, Stamp.Spill);
      }
      for (let s = 0; s < 2; s++) for (let j = 0; j < EDGE_P; j++) {
        const cx = padded ? NaN : k.bx, cz = padded ? NaN : k.bz, ang = k.yaw + (s ? 1 : -1) * k.half;
        this.stamp(k.pts, W_EDGE + s * EDGE_P + j, cx, cz, 0, edgeLen, EDGE_W, ink, 0.92 * fade, ang);
        this.stamp(k.pts, W_EDGE + s * EDGE_P + j, cx, cz, 0, edgeLen * 0.9, 0.04, lit ? flash : paper, 0.8 * fade, ang);
      }
      // The cut's line, sharpening toward the strike.
      for (let j = 0; j < LINE; j++) this.stamp(k.pts, W_LINE + j, k.bx, k.bz, 0, (r - 0.6) / LINE * 1.1, 0.05 + 0.05 * ripe, lit ? flash : paper, (0.4 + 0.5 * ripe) * fade);
      if (k.endSeen) k.endDone = true; // (its end's own frame is drawn; the next is not)
    }
  }

  /** An edge stamp's length (m). */
  private edgeLen(k: Strike) { return k.pad > 0 ? (k.radius / EDGE_P) * EDGE_LEN : ((k.radius - 0.45 - LIT_RIM_W) / EDGE_P) * EDGE_LEN; }
  /** The rim's stamp length (m), so its ends can be inset within the edges. */
  private rimLen(k: Strike) { return ((2 * k.half * (k.radius + k.pad)) / (RIM - 1)) * 1.1; }

  /** Sample the floor once for point `i` at `d` m from `o` along `ang` (yaw: 0 = +Z). */
  private put(pts: Float32Array, i: number, o: { x: number; y: number; z: number }, ang: number, d: number, sample?: GroundSampler) {
    const x = o.x + Math.sin(ang) * d, z = o.z + Math.cos(ang) * d;
    const g = sample?.(x, z, o.y + 2);
    const k = i * 6;
    pts[k] = x; pts[k + 1] = g?.y ?? o.y; pts[k + 2] = z;
    pts[k + 3] = g?.normal.x ?? 0; pts[k + 4] = g?.normal.y ?? 1; pts[k + 5] = g?.normal.z ?? 0;
  }
  /** One floor stamp at point `i`: along the radius from (cx, cz) (`cross` 0) or across it (1); NaN centre: along `yaw`. */
  private stamp(pts: Float32Array, i: number, cx: number, cz: number, cross: 0 | 1, length: number, width: number, color: T.Color, alpha: number, yaw = 0, tile: Stamp = Stamp.Brush) {
    if (alpha <= 0.01 || !this.decals) return;
    const o = i * 6;
    this.n.set(pts[o + 3], pts[o + 4], pts[o + 5]);
    let ax: number, az: number;
    if (cx === cx) { const dx = pts[o] - cx, dz = pts[o + 2] - cz, d = Math.hypot(dx, dz); ax = d > 1e-4 ? dx / d : Math.sin(yaw); az = d > 1e-4 ? dz / d : Math.cos(yaw); }
    else { ax = Math.sin(yaw); az = Math.cos(yaw); }
    if (cross) this.along.set(az, 0, -ax); else this.along.set(ax, 0, az);
    this.along.projectOnPlane(this.n).normalize();
    this.side.crossVectors(this.n, this.along);
    this.p.set(pts[o], pts[o + 1], pts[o + 2]).addScaledVector(this.n, 0.05);
    this.m.makeBasis(this.along, this.side, this.n).scale(this.s.set(length, width, 1)).setPosition(this.p);
    this.decals.add(this.m, color, alpha, tile);
  }
}
