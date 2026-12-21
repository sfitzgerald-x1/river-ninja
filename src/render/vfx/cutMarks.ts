// The Hollow Ronin's marked cuts (`groundTell` kind 'cutWedge', user: "marked teleport strings"): the floor under a
// cut he WILL make — a blue-grey ink wedge from `a` out to `radius`, ± `halfAngleDeg` round `yaw`, with a dark rim, a
// pale stroke along the cut's line and, for a string, its place as a small ink numeral (一 二 三) on a paper chip,
// drawn on screen at the floor point by his feet (on the floor, bars read too thin at the grazing chase angle). Aged from
// the cast tick, gone when the cut lands; a feint's fake portal clears its own mark at once.
//
// The floor under every stamp is sampled ONCE, when the mark is cast, into a fixed per-slot array: drawing samples
// nothing and allocates nothing.
import * as T from 'three';
import type { GameEvents, GroundSampler } from '../../core/contract';
import { PALETTE as P } from '../../core/palette';
import { type Batch, Stamp } from './ink';

// A deep indigo wash (the pale blue-grey of the first cut vanished on the court's grass and paving: only the rim read),
// a dark rim with a paper line just inside it, so the wedge reads on pale paving and dark stone alike.
const wash = new T.Color('#27304a'), ink = new T.Color(P.ink), pale = new T.Color('#c8d0d8'), paperLine = new T.Color('#fff4dc');
const CHIP = 'rgba(255,249,227,0.88)', NUMERAL = P.ink;
/** Rays across the wedge × pieces along each; rim stamps; the line of the cut; numeral bars. */
const RAYS = 9, PIECES = 3, RIM = 11, LINE = 2, BARS = 5;
/** `pad` (#462: a body-overlap wedge drawn grown by `pad` on every side): strips along each side, pieces of the band
 *  past the outer arc, the two outer corners and the apex. */
const PADP = 4, PAD_ARC = 7;
/** The paper lines just inside the fan's two straight edges, per piece. */
const POINTS = RAYS * PIECES + RIM * 2 + 2 * PIECES + LINE + BARS + 2 * PADP + PAD_ARC + 2 + 1;
const RIM0 = RAYS * PIECES, INNER0 = RIM0 + RIM, EDGE0 = INNER0 + RIM, LINE0 = EDGE0 + 2 * PIECES, BAR0 = LINE0 + LINE;
const SIDE0 = BAR0 + BARS, ARC0 = SIDE0 + 2 * PADP, CORNER0 = ARC0 + PAD_ARC, APEX0 = CORNER0 + 2;
/** Rays that carry a pale hatch stroke (not the edges, not the centre, where the cut's own line runs). */
const HATCH = [1, 3, 5, 7];
/** How long a mark takes to brush in, and to lift off once its cut has landed. */
export const CUT_IN = 0.1, CUT_OUT = 0.15;
/** An announced mark whose events never come is dropped this long past its `duration` (fail-safe only). */
const CUT_FAILSAFE = 0.25;
/** The numeral bars, from his feet outward, and where the cut's pale line starts past them. */
const BAR_FROM = 0.95, BAR_STEP = 0.2, LINE_FROM = BAR_FROM + BAR_STEP * BARS;
const MAX = 8;
/** Floor stamps one mark can draw at most (edges once, the wash twice, both rims, the line): the batch holds all 8. */
export const CUT_MARK_STAMPS = MAX * (2 * RAYS * PIECES + 2 * RIM + 2 * PIECES + 4 * PIECES + LINE + 3 * 2 * PADP + PAD_ARC + 3);

type CutTell = GameEvents['groundTell'];

class Mark {
  live = false;
  owner = -1; portal = 0; index = 0;
  x = 0; z = 0; yaw = 0; radius = 2.6; half = Math.PI / 3; duration = 0.6; born = 0;
  /** ANNOUNCED (`litEvent` + `tellId`): held as a warning until its `groundTellLit`, drawn LIT from then (sim time
   *  `litAt`), drawn through the frame carrying its `groundTellEnd`, then gone; never on a clock. */
  tellId = -1; announced = false; danger = 0.6; litAt = NaN; endSeen = false; endDone = false;
  /** Drawn grown by this (m) on every side (#462 `pad`; 0: the published wedge as it is). */
  pad = 0;
  /** Per point: x, y, z, normal x, y, z. */
  readonly pts = new Float32Array(POINTS * 6);
}

export class CutMarks {
  private readonly marks = Array.from({ length: MAX }, () => new Mark());
  private readonly m = new T.Matrix4(); private readonly s = new T.Vector3();
  private readonly n = new T.Vector3(); private readonly along = new T.Vector3(); private readonly side = new T.Vector3();
  private readonly p = new T.Vector3();

  /** Live marks (tests, budgets). */
  get count() { let n = 0; for (const k of this.marks) if (k.live) n++; return n; }
  /** Live marks drawn lit (tests). */
  get litCount() { let n = 0; for (const k of this.marks) if (k.live && k.litAt === k.litAt) n++; return n; }

  /** A new 'cutWedge' tell. `now` = the sim time to age it from when the event carries no `startTime`. */
  start(e: CutTell, now: number, sample?: GroundSampler) {
    let k = this.marks.find(x => !x.live);
    if (!k) { k = this.marks[0]; for (const x of this.marks) if (x.born < k.born) k = x; }
    k.live = true; k.owner = e.ownerId; k.portal = e.portalId ?? 0; k.index = e.index ?? 0;
    k.x = e.a.x; k.z = e.a.z; k.yaw = e.yaw ?? 0; k.radius = Math.max(0.5, e.radius ?? 2.6);
    k.half = ((e.halfAngleDeg ?? 60) * Math.PI) / 180; k.duration = Math.max(0.05, e.duration); k.born = e.startTime ?? now;
    k.tellId = e.tellId ?? -1; k.announced = !!e.litEvent && k.tellId >= 0; k.litAt = NaN; k.endSeen = k.endDone = false;
    k.danger = Math.min(k.duration, Math.max(0.05, e.dangerStart ?? k.duration));
    k.pad = Math.max(0, (e as { pad?: number }).pad ?? 0);
    const put = (i: number, ang: number, d: number) => {
      const x = e.a.x + Math.sin(ang) * d, z = e.a.z + Math.cos(ang) * d;
      // From above him: he may land on a step or a slope; copy at once (a sampler may reuse its result).
      const g = sample?.(x, z, e.a.y + 2);
      const o = i * 6;
      k.pts[o] = x; k.pts[o + 1] = g?.y ?? e.a.y; k.pts[o + 2] = z;
      k.pts[o + 3] = g?.normal.x ?? 0; k.pts[o + 4] = g?.normal.y ?? 1; k.pts[o + 5] = g?.normal.z ?? 0;
    };
    const r = k.radius;
    for (let i = 0; i < RAYS; i++) for (let j = 0; j < PIECES; j++) {
      put(i * PIECES + j, k.yaw + k.half * (i / ((RAYS - 1) / 2) - 1), 0.35 + (r - 0.35) * (j + 0.5) / PIECES);
    }
    // Its rim marks where the blade reaches: grown by `pad` (a body overlapping it is hit).
    for (let m = 0; m < RIM; m++) put(RIM0 + m, k.yaw + k.half * (m / ((RIM - 1) / 2) - 1), r + k.pad);
    for (let m = 0; m < RIM; m++) put(INNER0 + m, k.yaw + k.half * (m / ((RIM - 1) / 2) - 1), r + k.pad - 0.2);
    if (k.pad > 0) {
      // The grown band: strip centres pad/2 outside each straight side (apex to r), the band past the arc, the corners.
      const putAt = (i: number, x: number, z: number) => {
        const g = sample?.(x, z, e.a.y + 2), o = i * 6;
        k.pts[o] = x; k.pts[o + 1] = g?.y ?? e.a.y; k.pts[o + 2] = z;
        k.pts[o + 3] = g?.normal.x ?? 0; k.pts[o + 4] = g?.normal.y ?? 1; k.pts[o + 5] = g?.normal.z ?? 0;
      };
      for (let sd = 0; sd < 2; sd++) {
        const ang = k.yaw + (sd ? 1 : -1) * k.half, ux = Math.sin(ang), uz = Math.cos(ang);
        const nx = (sd ? 1 : -1) * uz, nz = -(sd ? 1 : -1) * ux; // outward normal of that side
        for (let j = 0; j < PADP; j++) {
          const d = r * (j + 0.5) / PADP;
          putAt(SIDE0 + sd * PADP + j, e.a.x + ux * d + nx * k.pad / 2, e.a.z + uz * d + nz * k.pad / 2);
        }
        putAt(CORNER0 + sd, e.a.x + ux * r, e.a.z + uz * r);
      }
      for (let m = 0; m < PAD_ARC; m++) put(ARC0 + m, k.yaw + k.half * (m / ((PAD_ARC - 1) / 2) - 1), r + k.pad / 2);
      putAt(APEX0, e.a.x, e.a.z);
    }
    for (let e = 0; e < 2; e++) for (let j = 0; j < PIECES; j++) {
      put(EDGE0 + e * PIECES + j, k.yaw + (e ? 1 : -1) * (k.half - 0.075), 0.35 + (r - 0.35) * (j + 0.5) / PIECES);
    }
    for (let j = 0; j < LINE; j++) put(LINE0 + j, k.yaw, LINE_FROM + (r + 0.1 - LINE_FROM) * (j + 0.5) / LINE);
    for (let b = 0; b < BARS; b++) put(BAR0 + b, k.yaw, BAR_FROM + BAR_STEP * b);
  }

  /** Clear an actor's marks: one feint portal's (`portal` given), or all of them. `spareLit`: a lit announced mark
   *  stays (it may have hurt on a step of this frame; its own `groundTellEnd` retires it). */
  clear(owner?: number, portal?: number, spareLit = false) {
    for (const k of this.marks) {
      if (!k.live || (spareLit && k.litAt === k.litAt)) continue;
      if (owner === undefined || (k.owner === owner && (portal === undefined || k.portal === portal))) k.live = false;
    }
  }
  /** Its `groundTellLit`: the cut lands now — drawn lit from this frame. */
  light(owner: number, tellId: number, time: number) {
    for (const k of this.marks) if (k.live && k.announced && k.owner === owner && k.tellId === tellId && k.litAt !== k.litAt) k.litAt = time;
  }
  /** Its `groundTellEnd`: drawn on the frame carrying it, gone after. */
  ended(owner: number, tellId: number) {
    for (const k of this.marks) if (k.live && k.announced && k.owner === owner && k.tellId === tellId && k.litAt === k.litAt) k.endSeen = true;
  }
  /** Whether `owner` still has a live mark (one that can still cut). */
  pending(owner: number) { for (const k of this.marks) if (k.live && k.owner === owner) return true; return false; }
  /** Its `groundTellCancel` (a feint's decoy at the cut, an aborted portal, his death): gone at once, never lit. */
  cancel(owner: number, tellId: number) {
    for (const k of this.marks) if (k.live && k.owner === owner && k.tellId === tellId) k.live = false;
  }

  /** Draw every live mark at sim time `time`; marks whose cut has landed lift off, then free their slot. */
  draw(time: number, decals: Batch, dead?: (owner: number) => boolean) {
    this.decals = decals;
    for (const k of this.marks) {
      if (!k.live) continue;
      if (k.endDone) { k.live = false; continue; } // (its end's own frame was drawn)
      const lit = k.announced && k.litAt === k.litAt;
      if (dead?.(k.owner) && !lit) { k.live = false; continue; }
      const age = time - k.born;
      // An announced mark ends on its events (a bounded fail-safe if they never come); any other on its clock.
      if (k.announced ? age > k.duration + CUT_FAILSAFE : age > k.duration + CUT_OUT) { k.live = false; continue; }
      if (age < 0 && !(k.announced && age >= -2 / 60 - 1e-6)) continue;
      const fade = Math.min(1, Math.max(0, age) / CUT_IN) * (!k.announced && age > k.duration ? 1 - (age - k.duration) / CUT_OUT : 1);
      const ripe = lit ? 1 : Math.min(1, Math.max(0, age) / (k.announced ? k.danger : k.duration));
      if (lit) { this.drawLit(k, time); if (k.endSeen) k.endDone = true; continue; }
      // A later cut in a string reads a little heavier.
      const weight = Math.min(1.25, 1 + 0.08 * Math.max(0, k.index - 1));
      const span = (2 * k.half * k.radius * 0.62) / RAYS;
      // The wash: radial brush strokes across the wedge, filling outward as the cut nears.
      const reach = 0.45 + 0.55 * ripe;
      for (let i = 0; i < RAYS; i++) for (let j = 0; j < PIECES; j++) {
        if ((j + 0.5) / PIECES > reach + 0.2) continue;
        const edge = i === 0 || i === RAYS - 1;
        // Long, wide and overlapping, so the strokes merge into one wash rather than a dotted fan.
        const len = (k.radius - 0.35) / PIECES * 1.7, wide = span * (1.1 + 0.9 * (j + 1) / PIECES);
        if (edge && !(k.pad > 0)) this.stamp(k, i * PIECES + j, 0, len, 0.21, ink, 0.92 * fade * weight);
        else {
          // Two layers (a soft brush stamp alone stays too thin on grass and dark planks), the second narrower.
          this.stamp(k, i * PIECES + j, 0, len, wide, wash, (0.5 + 0.3 * ripe) * fade * weight);
          this.stamp(k, i * PIECES + j, 0, len * 0.85, wide * 0.6, wash, (0.4 + 0.3 * ripe) * fade * weight);
        }
      }
      // The fan's straight edges as bold as its rim: a paper line inside each dark edge (dark ground loses the wash),
      // and a sparse pale hatch across the slice so it reads as an AREA on dark planks and grass, not just an outline.
      if (!(k.pad > 0)) for (let e = 0; e < 2; e++) for (let j = 0; j < PIECES; j++) {
        this.stamp(k, EDGE0 + e * PIECES + j, 0, (k.radius - 0.35) / PIECES * 1.15, 0.07, paperLine, 0.75 * fade);
      }
      if (k.pad > 0) this.drawPad(k, (0.5 + 0.3 * ripe) * fade * weight, 0.92 * fade * weight, 0.75 * fade);
      for (const i of HATCH) for (let j = 0; j < PIECES; j++) {
        if ((j + 0.5) / PIECES > reach + 0.2) continue;
        this.stamp(k, i * PIECES + j, 0, (k.radius - 0.35) / PIECES * 0.9, 0.05, paperLine, (0.3 + 0.25 * ripe) * fade);
      }
      // The rim: where the blade reaches.
      const rimLen = (2 * k.half * (k.radius + k.pad)) / (RIM - 1) * 1.2;
      for (let m = 0; m < RIM; m++) this.stamp(k, RIM0 + m, 1, rimLen, 0.2, ink, 0.92 * fade * weight);
      const innerLen = (2 * k.half * (k.radius + k.pad - 0.2)) / (RIM - 1) * 1.15;
      for (let m = 0; m < RIM; m++) this.stamp(k, INNER0 + m, 1, innerLen, 0.07, paperLine, 0.75 * fade);
      // The cut's line: pale, sharpening as it nears.
      for (let j = 0; j < LINE; j++) {
        this.stamp(k, LINE0 + j, 0, (k.radius + 0.1 - LINE_FROM) / LINE * 1.15, 0.08 + 0.05 * ripe, pale, (0.4 + 0.6 * ripe) * fade);
      }
    }
  }

  /** Each string mark's place (一 二 三 …) as a small brush numeral on a paper chip at its floor point, on screen.
   *  `time` is the sim time the world marks were last drawn at. `seen`: whether the camera sees the floor point (a chip
   *  is drawn on the screen overlay, over everything: one whose floor is hidden behind a wall or a platform would
   *  float on that wall, so it is not drawn). Returns how many bars it drew (tests). */
  drawScreen(c: CanvasRenderingContext2D, time: number, project: (p: { x: number; y: number; z: number }) => { x: number; y: number; visible: boolean },
    seen?: (p: { x: number; y: number; z: number }) => boolean) {
    let drawn = 0;
    for (const k of this.marks) {
      if (!k.live || k.index <= 0) continue;
      const age = time - k.born;
      if (age < 0 || age > k.duration + CUT_OUT) continue;
      const fade = Math.min(1, age / CUT_IN) * (age > k.duration ? 1 - (age - k.duration) / CUT_OUT : 1);
      const o = BAR0 * 6;
      this.at.x = k.pts[o]; this.at.y = k.pts[o + 1] + 0.05; this.at.z = k.pts[o + 2];
      const p = project(this.at);
      if (!p.visible || (seen && !seen(this.at))) continue;
      const bars = Math.min(BARS, k.index), gap = 8, top = p.y - ((bars - 1) * gap) / 2;
      c.save(); c.globalAlpha = fade; c.lineCap = 'round';
      // The paper chip, then the bars: the lowest longest, as the numerals are written.
      c.fillStyle = CHIP; c.beginPath(); c.ellipse(p.x, p.y, 25, 9 + bars * 4.5, 0, 0, Math.PI * 2); c.fill();
      c.strokeStyle = NUMERAL; c.lineWidth = 4.6;
      for (let b = 0; b < bars; b++) {
        const half = b === bars - 1 ? 14 : 10 + (b % 2);
        c.beginPath(); c.moveTo(p.x - half, top + b * gap + 0.8); c.lineTo(p.x + half, top + b * gap - 0.8); c.stroke();
        drawn++;
      }
      c.restore();
    }
    return drawn;
  }
  private readonly at = { x: 0, y: 0, z: 0 };

  /** One floor stamp at point `i`, laid along the radial direction (`cross` 0) or across it (1). */
  /** The cut LANDING (its hurting frame, then its short lit flare): the whole wedge washed solid and dark, a heavy rim,
   *  a white cut line and a pale flash across the slice — the struck area, unlike the warning's filling wash. */
  private drawLit(k: Mark, time: number) {
    const flash = Math.max(0, 1 - (time - k.litAt) / 0.12);
    const span = (2 * k.half * k.radius * 0.62) / RAYS, len = (k.radius - 0.35) / PIECES * 1.7;
    for (let i = 0; i < RAYS; i++) for (let j = 0; j < PIECES; j++) {
      const edge = i === 0 || i === RAYS - 1, wide = span * (1.1 + 0.9 * (j + 1) / PIECES);
      if (edge && !(k.pad > 0)) this.stamp(k, i * PIECES + j, 0, len, 0.24, ink, 1);
      else if (edge) this.stamp(k, i * PIECES + j, 0, len, wide, wash, 0.95);
      else {
        this.stamp(k, i * PIECES + j, 0, len, wide, wash, 0.95);
        this.stamp(k, i * PIECES + j, 0, len * 0.8, wide * 0.35, paperLine, 0.35 + 0.5 * flash);
      }
    }
    if (k.pad > 0) this.drawPad(k, 0.95, 1, 0.9);
    else for (let e = 0; e < 2; e++) for (let j = 0; j < PIECES; j++) this.stamp(k, EDGE0 + e * PIECES + j, 0, (k.radius - 0.35) / PIECES * 1.15, 0.09, paperLine, 0.9);
    const rimLen = (2 * k.half * (k.radius + k.pad)) / (RIM - 1) * 1.2;
    for (let m = 0; m < RIM; m++) this.stamp(k, RIM0 + m, 1, rimLen, 0.26, ink, 1);
    const innerLen = (2 * k.half * (k.radius + k.pad - 0.2)) / (RIM - 1) * 1.15;
    for (let m = 0; m < RIM; m++) this.stamp(k, INNER0 + m, 1, innerLen, 0.08, paperLine, 0.9);
    for (let j = 0; j < LINE; j++) this.stamp(k, LINE0 + j, 0, (k.radius + 0.1 - LINE_FROM) / LINE * 1.15, 0.16, paperLine, 1);
  }
  /** The band `pad` grows the wedge by (#462): washed strips along both sides (from the apex), the band past the arc,
   *  blots at the two outer corners and round the apex; its dark sides at the grown edge, a paper line inside them. */
  private drawPad(k: Mark, washA: number, inkA: number, paperA: number) {
    const p = k.pad, r = k.radius, piece = r / PADP;
    for (let sd = 0; sd < 2; sd++) {
      const ang = k.yaw + (sd ? 1 : -1) * k.half, side = sd ? 1 : -1;
      for (let j = 0; j < PADP; j++) {
        const i = SIDE0 + sd * PADP + j;
        this.stampAt(k, i, ang, 0, piece * 1.2, p * 1.1, wash, washA);
        this.stampAt(k, i, ang, side * (p / 2 - 0.105), piece * 1.2, 0.21, ink, inkA); // its edge, at the grown side
        this.stampAt(k, i, ang, side * (p / 2 - 0.25), piece * 1.1, 0.07, paperLine, paperA);
      }
      this.stampAt(k, CORNER0 + sd, ang + side * Math.PI / 4, 0, p * 2.2, p * 2.2, wash, washA, Stamp.Spill);
    }
    const arcLen = (2 * k.half * (r + p / 2)) / (PAD_ARC - 1) * 1.25;
    for (let m = 0; m < PAD_ARC; m++) this.stamp(k, ARC0 + m, 1, arcLen, p * 1.1, wash, washA);
    this.stampAt(k, APEX0, k.yaw, 0, p * 2.2, p * 2.2, wash, washA, Stamp.Spill);
  }
  /** One floor stamp at point `i` laid along yaw `ang` (across by `shift` m), `length` × `width`. */
  private stampAt(k: Mark, i: number, ang: number, shift: number, length: number, width: number, color: T.Color, alpha: number, tile: Stamp = Stamp.Brush) {
    const o = i * 6;
    this.n.set(k.pts[o + 3], k.pts[o + 4], k.pts[o + 5]);
    this.along.set(Math.sin(ang), 0, Math.cos(ang)).projectOnPlane(this.n).normalize();
    this.side.crossVectors(this.n, this.along);
    this.p.set(k.pts[o], k.pts[o + 1], k.pts[o + 2]).addScaledVector(this.side, shift).addScaledVector(this.n, 0.025);
    this.m.makeBasis(this.along, this.side, this.n).scale(this.s.set(length, width, 1)).setPosition(this.p);
    this.decals?.add(this.m, color, alpha, tile);
  }
  private stamp(k: Mark, i: number, cross: 0 | 1, length: number, width: number, color: T.Color, alpha: number) {
    if (alpha <= 0.01) return;
    const o = i * 6, pts = k.pts;
    this.n.set(pts[o + 3], pts[o + 4], pts[o + 5]);
    const dx = pts[o] - k.x, dz = pts[o + 2] - k.z, d = Math.hypot(dx, dz) || 1;
    if (cross) this.along.set(dz / d, 0, -dx / d); else this.along.set(dx / d, 0, dz / d);
    this.along.projectOnPlane(this.n).normalize();
    this.side.crossVectors(this.n, this.along);
    this.p.set(pts[o], pts[o + 1], pts[o + 2]).addScaledVector(this.n, 0.05);
    this.m.makeBasis(this.along, this.side, this.n).scale(this.s.set(length, width, 1)).setPosition(this.p);
    this.decals?.add(this.m, color, alpha, Stamp.Brush);
  }
  private decals?: Batch;
}
