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
/** The paper lines just inside the fan's two straight edges, per piece. */
const POINTS = RAYS * PIECES + RIM * 2 + 2 * PIECES + LINE + BARS;
const RIM0 = RAYS * PIECES, INNER0 = RIM0 + RIM, EDGE0 = INNER0 + RIM, LINE0 = EDGE0 + 2 * PIECES, BAR0 = LINE0 + LINE;
/** Rays that carry a pale hatch stroke (not the edges, not the centre, where the cut's own line runs). */
const HATCH = [1, 3, 5, 7];
/** How long a mark takes to brush in, and to lift off once its cut has landed. */
export const CUT_IN = 0.1, CUT_OUT = 0.15;
/** The numeral bars, from his feet outward, and where the cut's pale line starts past them. */
const BAR_FROM = 0.95, BAR_STEP = 0.2, LINE_FROM = BAR_FROM + BAR_STEP * BARS;
const MAX = 8;
/** Floor stamps one mark can draw at most (edges once, the wash twice, both rims, the line): the batch holds all 8. */
export const CUT_MARK_STAMPS = MAX * (2 * RAYS * PIECES + 2 * RIM + 2 * PIECES + 4 * PIECES + LINE);

type CutTell = GameEvents['groundTell'];

class Mark {
  live = false;
  owner = -1; portal = 0; index = 0;
  x = 0; z = 0; yaw = 0; radius = 2.6; half = Math.PI / 3; duration = 0.6; born = 0;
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

  /** A new 'cutWedge' tell. `now` = the sim time to age it from when the event carries no `startTime`. */
  start(e: CutTell, now: number, sample?: GroundSampler) {
    let k = this.marks.find(x => !x.live);
    if (!k) { k = this.marks[0]; for (const x of this.marks) if (x.born < k.born) k = x; }
    k.live = true; k.owner = e.ownerId; k.portal = e.portalId ?? 0; k.index = e.index ?? 0;
    k.x = e.a.x; k.z = e.a.z; k.yaw = e.yaw ?? 0; k.radius = Math.max(0.5, e.radius ?? 2.6);
    k.half = ((e.halfAngleDeg ?? 60) * Math.PI) / 180; k.duration = Math.max(0.05, e.duration); k.born = e.startTime ?? now;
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
    for (let m = 0; m < RIM; m++) put(RIM0 + m, k.yaw + k.half * (m / ((RIM - 1) / 2) - 1), r);
    for (let m = 0; m < RIM; m++) put(INNER0 + m, k.yaw + k.half * (m / ((RIM - 1) / 2) - 1), r - 0.2);
    for (let e = 0; e < 2; e++) for (let j = 0; j < PIECES; j++) {
      put(EDGE0 + e * PIECES + j, k.yaw + (e ? 1 : -1) * (k.half - 0.075), 0.35 + (r - 0.35) * (j + 0.5) / PIECES);
    }
    for (let j = 0; j < LINE; j++) put(LINE0 + j, k.yaw, LINE_FROM + (r + 0.1 - LINE_FROM) * (j + 0.5) / LINE);
    for (let b = 0; b < BARS; b++) put(BAR0 + b, k.yaw, BAR_FROM + BAR_STEP * b);
  }

  /** Clear an actor's marks: one feint portal's (`portal` given), or all of them. */
  clear(owner?: number, portal?: number) {
    for (const k of this.marks) {
      if (!k.live) continue;
      if (owner === undefined || (k.owner === owner && (portal === undefined || k.portal === portal))) k.live = false;
    }
  }

  /** Draw every live mark at sim time `time`; marks whose cut has landed lift off, then free their slot. */
  draw(time: number, decals: Batch, dead?: (owner: number) => boolean) {
    this.decals = decals;
    for (const k of this.marks) {
      if (!k.live) continue;
      if (dead?.(k.owner)) { k.live = false; continue; }
      const age = time - k.born;
      if (age > k.duration + CUT_OUT) { k.live = false; continue; }
      if (age < 0) continue;
      const fade = Math.min(1, age / CUT_IN) * (age > k.duration ? 1 - (age - k.duration) / CUT_OUT : 1);
      const ripe = Math.min(1, age / k.duration);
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
        if (edge) this.stamp(k, i * PIECES + j, 0, len, 0.21, ink, 0.92 * fade * weight);
        else {
          // Two layers (a soft brush stamp alone stays too thin on grass and dark planks), the second narrower.
          this.stamp(k, i * PIECES + j, 0, len, wide, wash, (0.5 + 0.3 * ripe) * fade * weight);
          this.stamp(k, i * PIECES + j, 0, len * 0.85, wide * 0.6, wash, (0.4 + 0.3 * ripe) * fade * weight);
        }
      }
      // The fan's straight edges as bold as its rim: a paper line inside each dark edge (dark ground loses the wash),
      // and a sparse pale hatch across the slice so it reads as an AREA on dark planks and grass, not just an outline.
      for (let e = 0; e < 2; e++) for (let j = 0; j < PIECES; j++) {
        this.stamp(k, EDGE0 + e * PIECES + j, 0, (k.radius - 0.35) / PIECES * 1.15, 0.07, paperLine, 0.75 * fade);
      }
      for (const i of HATCH) for (let j = 0; j < PIECES; j++) {
        if ((j + 0.5) / PIECES > reach + 0.2) continue;
        this.stamp(k, i * PIECES + j, 0, (k.radius - 0.35) / PIECES * 0.9, 0.05, paperLine, (0.3 + 0.25 * ripe) * fade);
      }
      // The rim: where the blade reaches.
      const rimLen = (2 * k.half * k.radius) / (RIM - 1) * 1.2;
      for (let m = 0; m < RIM; m++) this.stamp(k, RIM0 + m, 1, rimLen, 0.2, ink, 0.92 * fade * weight);
      const innerLen = (2 * k.half * (k.radius - 0.2)) / (RIM - 1) * 1.15;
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
