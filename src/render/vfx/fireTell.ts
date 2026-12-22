import * as T from 'three';
import type { LowFire } from './lowFire';
import type { GameEvents, GroundSampler } from '../../core/contract';
import { Batch, Stamp, STROKE_BODY } from './ink';

// Fire as brushwork, not sprites (a playtester: "the fire ring sprites look fake / not matching the theme"): one loaded
// brush dragged round the ring in a few long strokes — irregular lengths, tapered heads and tails, dry splits between
// them, a vermilion wash bleeding into the floor — over a continuous ink base, with a thin lighter-cinnabar accent
// exactly on the damage band, and a few flame flicks rising off the strokes (ink-edged, leaning along the ring).
// The fire's palette is the game's (main before #369; the user: "the fire animation color change should get reverted,
// its not consistent with a lot of the other effects"): scarlet, orange and gold heat over an ink base. The ink-stroke
// SHAPES stay (long strokes, tapered heads and tails, dry splits, leaning flicks).
const soot = new T.Color('#240f17'), red = new T.Color('#e3310b'), heat = new T.Color('#ffbd42');
const orange = new T.Color('#ff6721'), steam = new T.Color('#e9e4da'), z = new T.Vector3(0, 0, 1);
/** "About to burn here": oxblood ink, never orange (orange means it burns). */
const warnInk = new T.Color('#3a0d0b'), warnRed = new T.Color('#7a1d14'), warnFill = new T.Color('#a3241a'), paperHatch = new T.Color('#f2ecdc');

/** Water deeper than this (m) puts the Empress's fire out (`empress.ts`: no fire damage there). */
const WET_VETO = 0.05;
/** A slow wobble in 0..1, its own phase and rate per `k` (an edge's raggedness wandering a little). */
const wob = (k: number, time: number) => 0.5 + 0.5 * Math.sin(hash(k) * 6.2832 + time * (0.6 + 0.8 * hash(k + 17)));
const ease = (t: number) => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u); };
/** How far a drawn edge may reach past the true damage edge (never inside it): the outline is ragged within this. */
export const FIRE_EDGE_SLACK = 0.3;
/** Seconds a dropped warning (its cast broken in its windup: it never lights) takes to fade out, harmless. */
export const WARN_FADE = 0.3;
/** Seconds an armed tell is drawn lit at the least (her lane's tell ends the instant it lights). */
export const LIT_FLARE = 0.2;
/** How far past its published half-width her fire is drawn. None: the drawn band IS the published one (± halfWidth);
 *  the mechanics' extra 0.3 m is a body's radius — a body touching the drawn band is hit (the Lead's ruling). Nothing
 *  lit lies outside it. */
export const FIRE_GRACE = 0;
/** STUDY (the user: "remove this from all enemies, I dont like it aesthetically"): with `on`, a warning paints nothing on the floor.
 *  Where the fire will break out, embers rise off the ground to chest height in a shimmer of heat, denser until it burns. */
export const FIRE_AIR = { on: false, /** The user on the first study: "I like something in between these two, but yes this is better than lines": the embers also light the
 *  stone under them, and stand closer. */ glow: true };
/** Embers per metre (at the start of the warning, and at its end), and how high they rise (m). */
const EMBERS: [number, number] = [9, 11], EMBER_RISE = 1.5;
const spark = new T.Color('#ffb340'), glow = new T.Color('#ff7a2a'), haze = new T.Color('#e08a4a'), light = new T.Color('#ff8a1c'), lightDeep = new T.Color('#e8480a');
/** A fixed hash in [0, 1) (stroke lengths and flick heights; no allocation, no Rng). */
const hash = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const up = new T.Vector3(0, 1, 0);
const maxEdges = 48, radialSteps = 8, quarterCap = 5;
// A straight chord's midpoint sits inside its circle. Centre each brush on the actual damage radius.
const radialCorrection = 1 / Math.cos(Math.PI / maxEdges);
type GroundTell = GameEvents['groundTell'];
const vectors = (count: number) => Array.from({ length: count }, () => new T.Vector3());
/** Where the ray at angle φ (from the chord's first end) crosses a chord spanning `wedge`. */
const chord = (phi: number, wedge: number) => {
  if (phi <= 0) return 0;
  if (phi >= wedge) return 1;
  const s0 = Math.sin(phi), s1 = Math.sin(wedge - phi);
  return s0 / (s0 + s1);
};

/** A lane lights all at once after a warning. A ring is already dangerous
 * while it closes. Sample terrain only when the spell is released. */
/** Seconds past an announced ring's nominal end its paint is held when its `groundTellEnd` never comes (a fail-safe). */
export const END_FAILSAFE = 0.25;

export class FireTell {
  owner = -1;
  remaining = 0;
  private duration = 0;
  private endTime?: number;
  private edges = 0;
  // The brush strokes round the boundary, per edge: where in its stroke it lies (0 head … 1 tail), whether a stroke
  // starts there (its wash bleeds into the floor) and which flick rises off it (0 none, 1 main, 2 small).
  private strokeU = new Float32Array(maxEdges);
  private strokeLen = new Uint8Array(maxEdges);
  private strokeHead = new Uint8Array(maxEdges);
  private flick = new Uint8Array(maxEdges);
  /** A tell with a warning phase (`dangerStart`): until `warnUntil` (sim time; legacy: `warnLeft` s) it cannot hurt and
   *  is drawn as a warning; then lit. `hurtHeight`: how high it hurts (low fire is drawn no taller). */
  /** The tell's id when it can be cancelled (`groundTellCancel`: published with `dangerStart` and `tellId`), else -1. */
  tellId = -1;
  private armed = false; private warnFor = 0; private warnUntil = -Infinity; private warnLeft = 0; private hurtHeight = Infinity;
  /** A warning whose cast was broken (it will never light): it fades out, harmless, over WARN_FADE s from `dropAt`. */
  private dropAt = NaN; private fade = 1;
  /** `litEvent` (announced lighting): it stays a warning until its owner's `groundTellLit` arrives, and lights on that
   *  event, never on a clock. */
  private announced = false; private litSeen = false;
  /** Its owner's `groundTellEnd` (the step it can no longer hurt): drawn on the frame that carries it, gone on the next. */
  private endSeen = false; private endDone = false; private struck = NaN;
  /** The next stamp's clip is exact (no pixel margin: the warning fill's tiling wedges). */
  private clipExact = false;
  // The outline's irregularity, fixed per cast (hashed from its place): per edge, how far its ink reaches past the true
  // edge (out, and a ring's in), how wide its scarlet wash runs each side, and whether a blot sits on it.
  private padOut = new Float32Array(maxEdges); private padIn = new Float32Array(maxEdges);
  private washOut = new Float32Array(maxEdges); private washIn = new Float32Array(maxEdges);
  private blot = new Uint8Array(maxEdges);
  /** Per edge: its wash's tone (scarlet toward orange) and whether its wash breaks (a dry gap; the burning line stays). */
  private washTone = new Float32Array(maxEdges); private dry = new Uint8Array(maxEdges);
  private washTint = new T.Color();
  private capPhase = 0;
  /** Per edge, this frame: the nearest wall limit over its live pieces (a ring's band never paints past it). */
  private edgeLim = new Float64Array(maxEdges);
  /** Per seep stretch of a lane (both sides, then four round each cap): whether any of its footprint lies over deep water. */
  private seepDeep = new Uint8Array(64); private seepSides = 1;
  // Per frame: which edges are whole and live in an unbounded run (they pair into two-edge segments).
  /** Per edge, this frame: how much is live, its live span (lo..hi), its run(s) (A, rarely B), and whether it lies over
   *  water deeper than 5 cm where her fire does not burn (quenched). */
  private edgeCover = new Float64Array(maxEdges);
  private edgeRuns = new Uint8Array(maxEdges);
  private edgeLo = new Float64Array(maxEdges); private edgeHi = new Float64Array(maxEdges);
  private runA0 = new Float64Array(maxEdges); private runA1 = new Float64Array(maxEdges);
  private runB0 = new Float64Array(maxEdges); private runB1 = new Float64Array(maxEdges);
  private quench = new Uint8Array(maxEdges);
  private deep = new Uint8Array(maxEdges);
  private points = vectors(maxEdges);
  private normals = vectors(maxEdges);
  private diameter = 0;
  private radius = 0;
  // The boundary as pieces in angular order, split where the wall limit changes: piece j covers
  // t ∈ [t0, t1] of edge `edge` and is live while the ring's radius <= limit. Built at release;
  // capacity grows only when a release brings more rays than any before.
  private pieces = 0;
  private pieceEdge = new Int32Array(2 * maxEdges);
  private pieceT0 = new Float64Array(2 * maxEdges);
  private pieceT1 = new Float64Array(2 * maxEdges);
  private pieceLimit = new Float64Array(2 * maxEdges);
  // Each piece's angles (rad, from +X towards +Z) and, per frame, the angular span of the live
  // run it belongs to: the GPU clips every stamp of a bounded run to exactly that span.
  private pieceA0 = new Float64Array(2 * maxEdges);
  private pieceA1 = new Float64Array(2 * maxEdges);
  private runStart = new Float64Array(2 * maxEdges);
  private runSpan = new Float64Array(2 * maxEdges);
  private clipStart = 0; private clipSpan = 0;
  private centre = new T.Vector3();
  // Eight 1 m intervals for an 8 m ring (fine enough to follow a channel's banks). Interpolate height and normal along
  // each spoke without calling the allocating terrain sampler during draw.
  private profiles = new Float32Array(maxEdges * (radialSteps + 1) * 4);
  // Where the boundary crosses water it lies ON the surface (drawn over it, the danger band reads there too); those
  // steps are marked wet, and no flame flick rises from an edge over water.
  private wetSteps = new Uint8Array(maxEdges * (radialSteps + 1));
  /** A ring: per edge, the nearest wall limit over its pieces (the farthest from its centre it ever hurts that way). */
  private edgeMin = new Float64Array(maxEdges);
  private submerged = new Uint8Array(maxEdges);
  private spoke = vectors(maxEdges);
  private p = new T.Vector3(); private along = new T.Vector3();
  private across = new T.Vector3(); private normal = new T.Vector3(); private centreNormal = new T.Vector3();
  private scale = new T.Vector3(); private m = new T.Matrix4();
  private right = new T.Vector3(); private q = new T.Quaternion(); private roll = new T.Quaternion();
  /** The way out of the danger at a stroke (XZ, unit), the stroke's place on the true edge, and a scratch colour. */
  private out = new T.Vector3(); private base = new T.Vector3(); private tint = new T.Color();
  /** A lane's half width and its segment count along one side (for its warning's seep and embers). */
  private laneHalf = 0; private laneSteps = 0;
  /** A ring's nearest wall (the shortest published reach; its radius when open): its embers stay well inside it. */
  private nearWall = Infinity;
  // A flat-ended line's two end planes (XZ): its ends, its direction and length. Every stamp that could paint past
  // one is clipped to it per pixel, so nothing lies beyond either end.
  private flatEnds = false; private endA = new T.Vector3(); private lineDir = new T.Vector3(); private lineLength = 0;

  /** `flat`: a line whose damage is the strip between its ends and no further (the Shogun master's, clipped at the
   *  first wall or pillar): drawn with flat ends, so nothing paints past the clipped point. Without it a line keeps its
   *  rounded caps (the Empress's lane burns everything within its half-width of the segment, ends included). */
  start(e: GroundTell, sample?: GroundSampler, flat = false, water?: (x: number, z: number) => number) {
    const { a, b, radius = 0, halfWidth = 0 } = e;
    if (!(e.duration > 0)) return;
    this.flatEnds = false;
    if (e.kind === 'fireRing') {
      if (!(radius > 0)) return;
      this.edges = maxEdges; this.centre.copy(a); this.radius = radius;
      this.diameter = halfWidth > 0 ? 2 * (halfWidth + FIRE_GRACE) : 0.36;
      this.clip(e.reach);
      this.nearWall = radius;
      if (e.reach && e.reach.length >= 4) for (const r of e.reach) if (r < this.nearWall) this.nearWall = r;
      // Copy the centre's sample now: a sampler may reuse ONE result object, overwritten by the next call.
      const centre = sample?.(a.x, a.z, a.y);
      const centreY = centre?.y ?? a.y;
      this.centreNormal.copy(centre?.normal ?? up);
      for (let i = 0; i < this.edges; i++) {
        const angle = i * Math.PI * 2 / this.edges;
        const spoke = this.spoke[i].set(radius * Math.cos(angle), 0, radius * Math.sin(angle));
        for (let step = 0; step <= radialSteps; step++) {
          const p = this.p.copy(a).addScaledVector(spoke, step / radialSteps);
          const j = (i * (radialSteps + 1) + step) * 4;
          const k = i * (radialSteps + 1) + step;
          if (!step) { this.profiles[j] = centreY; this.centreNormal.toArray(this.profiles, j + 1); this.wetSteps[k] = 0; continue; }
          const support = sample?.(p.x, p.z, a.y);
          const ground = support?.y ?? a.y, surface = water ? water(p.x, p.z) : NaN, wet = surface > ground;
          this.profiles[j] = wet ? surface : ground; this.wetSteps[k] = surface - ground > WET_VETO ? 2 : wet ? 1 : 0;
          this.normal.copy(wet ? up : support?.normal ?? up).toArray(this.profiles, j + 1);
        }
      }
    } else {
      if (!b || !(halfWidth > 0)) return;
      const dir = this.along.subVectors(b, a).setY(0), length = dir.length();
      if (length < 0.001) return;
      // Her lane is drawn to where it hurts (halfWidth + 0.3, ends included); the Shogun's to exactly its half-width.
      const edgeHalf = halfWidth + (flat ? 0 : FIRE_GRACE);
      this.diameter = 0; this.laneHalf = edgeHalf;
      dir.normalize();
      this.flatEnds = flat; this.endA.copy(a); this.lineDir.copy(dir); this.lineLength = length;
      const side = this.across.crossVectors(dir, up);
      const n = Math.min(maxEdges / 2 - 2 * quarterCap, Math.max(2, Math.ceil(length / 1.15)));
      const half = n + 2 * quarterCap;
      this.laneSteps = n;
      this.edges = 2 * half;
      // Each path starts at a cap tip, turns through 90°, follows the lane
      // and turns another 90°. The return path is its reflection.
      for (let i = 0; i < quarterCap; i++) {
        const angle = i * Math.PI / (2 * quarterCap);
        const x = flat ? 0 : edgeHalf * Math.cos(angle), z = edgeHalf * Math.sin(angle);
        this.points[i].copy(a).addScaledVector(dir, -x).addScaledVector(side, z);
        this.points[(this.edges - i) % this.edges].copy(a).addScaledVector(dir, -x).addScaledVector(side, -z);
        this.points[half - i].copy(b).addScaledVector(dir, x).addScaledVector(side, z);
        this.points[half + i].copy(b).addScaledVector(dir, x).addScaledVector(side, -z);
      }
      for (let i = 0; i <= n; i++) {
        const j = quarterCap + i;
        this.points[j].lerpVectors(a, b, i / n).addScaledVector(side, edgeHalf);
        this.points[this.edges - j].lerpVectors(a, b, i / n).addScaledVector(side, -edgeHalf);
      }
      for (let i = 0; i < this.edges; i++) {
        const p = this.points[i], support = sample?.(p.x, p.z, p.y);
        const ground = support?.y ?? p.y, surface = water ? water(p.x, p.z) : NaN, wet = surface > ground;
        p.y = (wet ? surface : ground) + 0.064; this.submerged[i] = wet ? 1 : 0; this.deep[i] = surface - ground > WET_VETO ? 1 : 0;
        this.normals[i].copy(wet ? up : support?.normal ?? up);
      }
      this.clip();
      // Her lane does not burn over deep water (the Shogun's pulse, flat-ended, has no wet veto: it stays burning).
      for (let i = 0; i < this.edges; i++) this.quench[i] = !flat && this.deep[i] && this.deep[(i + 1) % this.edges] ? 1 : 0;
      this.seepFootprints(a, sample, water, flat);
    }
    this.strokes(a.x * 12.9898 + a.z * 78.233);
    // Its warning phase (the ruled `dangerStart`): the first part of `duration`, before it can hurt.
    const ds = Math.min(Math.max(0, e.dangerStart ?? 0), e.duration); // lit at dangerStart exactly ("what is drawn lit is what hurts")
    this.armed = e.dangerStart !== undefined; this.warnFor = ds;
    this.hurtHeight = e.hurtHeight !== undefined && e.hurtHeight > 0 ? e.hurtHeight : Infinity;
    // A tell that lights for (almost) no time — her lane hurts at the instant it lights (its tell ends there) — still flares
    // lit for LIT_FLARE s, so the moment it lights is unmistakable.
    const flare = this.armed ? Math.max(0, LIT_FLARE - (e.duration - ds)) : 0;
    this.owner = e.ownerId; this.remaining = this.duration = e.duration - ds + flare;
    this.endTime = e.startTime === undefined ? undefined : e.startTime + e.duration + flare;
    this.warnUntil = e.startTime === undefined ? -Infinity : e.startTime + ds; this.warnLeft = e.startTime === undefined ? ds : 0;
    this.dropAt = NaN;
    this.tellId = e.dangerStart !== undefined && e.tellId !== undefined ? e.tellId : -1;
    // Announced lighting keys on litEvent + tellId alone (startTime optional): never lit by a clock.
    this.announced = !!e.litEvent && this.tellId >= 0; this.litSeen = false; this.endSeen = this.endDone = false;
  }

  /** Split the ring at the mechanics' rays (#131): strictly between rays k and k + 1 the ring is
   * live only while r <= min(reach[k], reach[k + 1]), and exactly on a ray while r <= reach[k].
   * Each edge is cut where that limit changes. Once per release, never per frame. */
  private clip(reach?: readonly number[]) {
    this.pieces = 0;
    const n = reach?.length ?? 0, rays = this.diameter && reach && n >= 4 ? n : 0;
    if (this.pieceT0.length < this.edges + rays) {
      const size = this.edges + rays + maxEdges;
      this.pieceEdge = new Int32Array(size); this.pieceT0 = new Float64Array(size);
      this.pieceT1 = new Float64Array(size); this.pieceLimit = new Float64Array(size);
      this.pieceA0 = new Float64Array(size); this.pieceA1 = new Float64Array(size);
      this.runStart = new Float64Array(size); this.runSpan = new Float64Array(size);
    }
    const clear = (k: number) => { const r = reach![k % rays]; return Number.isFinite(r) && r >= 0 ? r : Infinity; };
    const wedge = Math.PI * 2 / this.edges;
    for (let i = 0; i < this.edges; i++) {
      if (!rays) { this.piece(i, 0, 1, Infinity, i * wedge, (i + 1) * wedge); continue; }
      // The ray intervals [k, k + 1) this edge overlaps, by integer bounds: no float seam at the wrap.
      const first = Math.floor(i * rays / this.edges), last = Math.ceil((i + 1) * rays / this.edges) - 1;
      const a0 = i * wedge, a1 = a0 + wedge;
      for (let k = first; k <= last; k++) {
        const from = Math.max(a0, k * Math.PI * 2 / rays), to = Math.min(a1, (k + 1) * Math.PI * 2 / rays);
        if (to <= from) continue;
        // A ray exactly on the edge's start is in the interval that begins there.
        this.piece(i, chord(from - a0, wedge), chord(to - a0, wedge), Math.min(clear(k), clear(k + 1)), from, to);
      }
    }
    this.edgeMin.fill(Infinity, 0, this.edges);
    for (let j = 0; j < this.pieces; j++) this.edgeMin[this.pieceEdge[j]] = Math.min(this.edgeMin[this.pieceEdge[j]], this.pieceLimit[j]);
  }
  private piece(edge: number, t0: number, t1: number, limit: number, a0: number, a1: number) {
    const j = this.pieces - 1;
    if (j >= 0 && this.pieceEdge[j] === edge && this.pieceLimit[j] === limit) { this.pieceT1[j] = t1; this.pieceA1[j] = a1; return; }
    const k = this.pieces++;
    this.pieceEdge[k] = edge; this.pieceT0[k] = t0; this.pieceT1[k] = t1; this.pieceLimit[k] = limit;
    this.pieceA0[k] = a0; this.pieceA1[k] = a1;
  }
  /** Per frame: the angular span of each live run between dark pieces (span 0: unbounded). */
  private runs(ringRadius: number) {
    let dark = -1;
    for (let j = 0; j < this.pieces; j++) if (!(ringRadius <= this.pieceLimit[j])) { dark = j; break; }
    if (dark < 0) { this.runSpan.fill(0, 0, this.pieces); this.runStart.fill(0, 0, this.pieces); return; }
    let first = -1;
    for (let k = 1; k <= this.pieces; k++) {
      const j = (dark + k) % this.pieces, live = k < this.pieces && ringRadius <= this.pieceLimit[j];
      if (live && first < 0) first = k;
      if (!live && first >= 0) {
        // Close the run [first, k − 1]: from the first piece's start to the last piece's end.
        const start = this.pieceA0[(dark + first) % this.pieces], end = this.pieceA1[(dark + k - 1) % this.pieces];
        const span = ((end - start) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) || Math.PI * 2;
        for (let r = first; r < k; r++) { const q = (dark + r) % this.pieces; this.runStart[q] = start; this.runSpan[q] = span; }
        first = -1;
      }
      if (!live) { this.runSpan[j] = 0; this.runStart[j] = 0; }
    }
  }

  private contract(fraction: number) {
    const step = Math.min(radialSteps - 1, Math.floor(fraction * radialSteps));
    const mix = fraction * radialSteps - step, data = this.profiles;
    for (let i = 0; i < this.edges; i++) {
      const j = (i * (radialSteps + 1) + step) * 4;
      const p = this.points[i].copy(this.centre).addScaledVector(this.spoke[i], fraction * radialCorrection);
      p.y = T.MathUtils.lerp(data[j], data[j + 4], mix) + 0.064;
      this.normals[i].fromArray(data, j + 1).lerp(this.normal.fromArray(data, j + 5), mix);
      const k = i * (radialSteps + 1) + step;
      this.submerged[i] = this.wetSteps[k] || this.wetSteps[k + 1] ? 1 : 0;
      this.deep[i] = this.wetSteps[k] === 2 && this.wetSteps[k + 1] === 2 ? 1 : 0;
    }
    // An edge is quenched only when it lies over deep water end to end (by a bank it still burns: never shown safe
    // where it can hurt).
    for (let i = 0; i < this.edges; i++) this.quench[i] = this.deep[i] && this.deep[(i + 1) % this.edges] ? 1 : 0;
  }

  /** Lit at `time` with a published warning phase (`dangerStart`): past its warning, so it may have hurt on a step of
   *  this frame. (A tell published without one cannot say when it hurts: never counted lit here.) */
  litAt(time: number) { return this.remaining > 0 && this.armed && !this.warningAt(time); }
  /** Whether it is still a warning at `time` (it cannot hurt yet). */
  warningAt(time: number) {
    return this.remaining > 0 && (this.dropAt === this.dropAt || (this.announced && !this.litSeen) || (this.endTime === undefined ? this.warnLeft > 0 : time < this.warnUntil));
  }
  /** Its owner's `groundTellLit`: it lights now (from the next frame), whatever any clock says, and its contraction and
   *  burn start from this event (until it, its whole warning footprint holds). Ignored once dropped. */
  /** Its owner's `groundTellEnd`: it can no longer hurt. Drawn on this frame (the one carrying that last step), gone after. */
  ended() { if (this.announced && this.litSeen) this.endSeen = true; }
  lit(time: number) {
    if (!this.announced || this.litSeen || this.dropAt === this.dropAt) return;
    this.litSeen = true;
    // Its lit life is anchored to the event's own time (with or without a startTime): however long the render frame
    // that carries it, the frame after shows it lit for what is left of its flare.
    this.endTime = time + this.duration;
    this.warnUntil = -Infinity; this.warnLeft = 0; this.remaining = this.duration;
  }
  /** Its cast was broken in its windup: it never lights; its warning fades out, harmless (no flash). */
  /** `cancelled`: a matching `groundTellCancel`, authoritative whenever it arrives (#409) — even once lit, it fades out
   *  as a harmless warning with no further lit or flash rendering. Without it (the stagger inference, for a tell with no
   *  tellId) only a warning is dropped. */
  /** Whether it was dropped (cancelled or broken): it fades and never lights. */
  get dropped() { return this.dropAt === this.dropAt; }
  drop(time: number, cancelled = false) {
    if (this.dropAt === this.dropAt || (!cancelled && !this.warningAt(time))) return;
    this.dropAt = time; this.warnUntil = Infinity; this.warnLeft = Infinity;
  }

  draw(time: number, simDt: number, camera: T.PerspectiveCamera, stamps: Batch) {
    if (this.endDone) {
      // A line strikes on one step: its flames sink from there into the embers of the patches it leaves (they burn next, in the same place).
      const since = time - this.struck; if (FIRE_AIR.on && FIRE_AIR.glow && !this.diameter && since >= 0 && since < 0.22) { this.right.set(1, 0, 0).applyQuaternion(camera.quaternion); this.ablaze(stamps, camera, time, since, 0, 1 - since / 0.22); return; }
      this.remaining = 0; return;
    }
    if (this.dropAt === this.dropAt) {
      // Dropped: the warning, fading, never lit.
      const fade = 1 - (time - this.dropAt) / WARN_FADE;
      if (!(fade > 0)) { this.remaining = 0; return; }
      this.fade = fade;
    } else this.fade = 1;
    // Casts can arrive on any tick between renders. Only legacy events need
    // the old render-to-render simulation delta.
    let warnLeft: number;
    if (this.announced && !this.litSeen) { // (cancelled too: it fades out over its whole footprint, never contracting)
      // Announced and not yet settled: the warning over its whole footprint, brightening to its full by its planned
      // dangerStart and held there however late the event (never lit, never contracting, on any clock).
      warnLeft = this.endTime === undefined ? (this.warnLeft = Math.max(1e-9, this.warnLeft - simDt)) : Math.max(1e-9, this.warnUntil - time);
      this.remaining = this.duration;
    } else if (this.endTime === undefined) {
      warnLeft = this.warnLeft = Math.max(0, this.warnLeft - simDt);
      if (warnLeft <= 0) this.remaining -= simDt;
    } else {
      warnLeft = this.warnUntil - time; this.remaining = Math.min(this.duration, this.endTime - time);
    }
    if (this.remaining <= 1e-9) {
      // Its closing tick still hurts (the mechanics count the ring's last tick): a lit ring is painted THROUGH it — on
      // the frame at its end it is drawn at its last radius; past it, damage over, it is gone.
      // Announced and lit: painted until its owner says it can no longer hurt (`groundTellEnd`, the step it closes — under
      // hit-stop its last damaging step can start after its nominal end), never expired by this clock; without that event,
      // a bounded fail-safe past its nominal end.
      const closing = this.diameter > 0 && this.dropAt !== this.dropAt && this.endTime !== undefined
        && (this.announced ? this.litSeen && time <= this.endTime + END_FAILSAFE : time <= this.endTime + 1e-6 && this.warnUntil - time <= 0);
      if (!closing) { this.remaining = 0; return; }
      this.remaining = 1e-9;
    }
    if (this.endSeen) { this.endDone = true; this.struck = time; } // (its end's own frame is drawn; the next is not)
    // Before it can hurt: the warning ("about to burn here"), brightening toward the moment it can.
    const warning = warnLeft > 0, warnK = warning && this.warnFor > 0 ? T.MathUtils.clamp(1 - warnLeft / this.warnFor, 0, 1) : 1;
    // One fraction for both the geometry and the wall cutoff: a ring whose every ray reaches
    // exactly `radius` is live on its first frame (3.2 · 1.6 / 1.6 is not 3.2 in floats).
    const fraction = this.remaining / this.duration, t = 1 - fraction;
    if (this.diameter) this.contract(fraction);
    const pressure = 0.68 + t * 0.32, flash = Math.max(0, t * 5 - 4);
    this.right.set(1, 0, 0).applyQuaternion(camera.quaternion);
    // A piece behind a wall stays dark until the closing ring is inside it (r <= limit, exactly).
    const ringRadius = this.diameter ? this.radius * fraction : 0;
    if (this.diameter) this.runs(ringRadius); else { this.runSpan.fill(0, 0, this.pieces); this.runStart.fill(0, 0, this.pieces); }
    // Closed in under its own half-width, a lit ring hurts a whole disc round its centre (its band's segments shrink to
    // nothing there): paint that disc burning, out to its radius + half-width, never past any wall's reach.
    const blaze = !warning && this.armed && FIRE_AIR.on && FIRE_AIR.glow;
    if (!warning && !blaze && this.diameter && ringRadius < this.diameter / 2) this.closingDisc(ringRadius, stamps);
    // Each edge's live part this frame: how much of it is live, its live span, and the run (the arc between walls) it
    // lies in (rarely two). An edge is drawn WHOLE, clipped to its run's wedge (the clip is exact at the wall), so a
    // ring a wall clips costs no more than an open one; whole neighbours in one run pair into two-edge segments.
    this.edgeCover.fill(0, 0, this.edges); this.edgeRuns.fill(0, 0, this.edges); this.edgeLim.fill(Infinity, 0, this.edges);
    for (let j = 0; j < this.pieces; j++) {
      if (!(ringRadius <= this.pieceLimit[j])) continue;
      const i = this.pieceEdge[j], t0 = this.pieceT0[j], t1 = this.pieceT1[j];
      this.edgeCover[i] += t1 - t0;
      if (this.pieceLimit[j] < this.edgeLim[i]) this.edgeLim[i] = this.pieceLimit[j];
      const start = this.runStart[j], span = this.runSpan[j], n = this.edgeRuns[i];
      if (n === 0) { this.runA0[i] = start; this.runA1[i] = span; this.edgeLo[i] = t0; this.edgeHi[i] = t1; this.edgeRuns[i] = 1; continue; }
      this.edgeLo[i] = Math.min(this.edgeLo[i], t0); this.edgeHi[i] = Math.max(this.edgeHi[i], t1);
      // A second run only where this piece lies in a DIFFERENT bounded run (unbounded runs are all one).
      if (n === 1 && (span !== this.runA1[i] || (span > 0 && start !== this.runA0[i]))) { this.runB0[i] = start; this.runB1[i] = span; this.edgeRuns[i] = 2; }
    }
    // A ring's warning also covers the ground it will SWEEP as it closes: its whole interior, inside each way's wall.
    if (warning && this.diameter && !FIRE_AIR.on) this.interior(stamps, ringRadius, this.diameter / 2, warnK);
    if (blaze) this.ablaze(stamps, camera, time, t * this.duration, ringRadius);
    if (warning && FIRE_AIR.on) { if (FIRE_AIR.glow) this.aglow(stamps, time, warnK); if (this.diameter) this.coming(stamps, camera, time, warnK * this.warnFor); else if (FIRE_AIR.glow) this.rushing(stamps, camera, time, warnK * this.warnFor); }
    for (let i = 0; i < this.edges; i++) {
      const runs = this.edgeRuns[i];
      if (!runs) continue;
      if (i % 2 === 1 && this.paired(i - 1)) continue; // drawn with its pair
      const pair = this.paired(i), next = (i + 1) % this.edges;
      for (let r = 0; r < runs; r++) {
        this.clipStart = r ? this.runB0[i] : this.runA0[i]; this.clipSpan = r ? this.runB1[i] : this.runA1[i];
        const a = this.points[i], b = this.points[pair ? (i + 2) % this.edges : next];
        const axis = this.along.subVectors(b, a), len = axis.length();
        if (len < 1e-6) continue;
        axis.normalize();
        if (pair) {
          // Centred on the true circle at the shared vertex's angle (not on the chord, not outside it).
          this.p.copy(this.centre).addScaledVector(this.spoke[next], fraction); this.p.y = this.points[next].y;
          this.normal.copy(this.normals[next]);
        } else {
          this.p.lerpVectors(a, b, 0.5); this.normal.addVectors(this.normals[i], this.normals[next]);
        }
        this.across.crossVectors(this.normal, axis).normalize();
        this.normal.crossVectors(axis, this.across);
        // Segments overlap by their feathered ends (the stroke tile fades out over its last fifth), so they cross-fade
        // into one stroke: no seams, no dark bars where two meet.
        // (A ring's segment reaches its band's OUTER arc, which sweeps farther than its middle on a small ring.)
        const span = len * (this.diameter ? 1.1 * Math.min(3, (ringRadius + this.diameter / 2 + 0.2) / Math.max(0.3, ringRadius)) : 1.22) / 1.48;
        this.outward(this.p); this.base.copy(this.p);
        const ox = this.out.x, oz = this.out.z;
        if (this.quench[i]) {
          // Deep water: her fire does not burn there (no damage in water deeper than 5 cm). A dark broken line and a
          // breath of steam; no burning band.
          if (i % 2 === 0) this.edge(stamps, span * 0.7, 0.16, soot, 0.7, Stamp.Stroke);
          if (i % 3 === 0) {
            const phase = (time * 0.55 + hash(i + 23)) % 1, size = 0.45 + 0.5 * phase;
            this.p.y += 0.18 + 0.7 * phase;
            this.m.compose(this.p, camera.quaternion, this.scale.set(size, size * 1.3, 1));
            this.add(stamps, steam, 0.34 * (1 - phase) * (0.4 + 0.6 * Math.min(1, phase * 6)), Stamp.Mist, size * 0.82);
          }
          continue;
        }
        if (blaze) continue; // (its flames stand there: `ablaze`)
        const last = pair ? next : i;
        const order = Math.min(i, this.edges - i - 1) * 2 / this.edges;
        const lit = this.diameter ? 1 : this.armed ? (warning ? 0 : 1) : T.MathUtils.smoothstep(t + 0.05, order, order + 0.08);
        // The damage test is in XZ. Preserve that width on sloping ground.
        const band = this.diameter / Math.max(0.1, Math.hypot(this.across.x, this.across.z)), hb = band / 2;
        // The brush's pressure along its stroke: fuller in the middle, lighter at its head and tail.
        const u = (this.strokeU[i] + this.strokeU[last]) / 2, press = Math.sin(Math.PI * (0.06 + 0.88 * u)) ** 0.7;
        const whole = this.edgeCover[i] > 1 - 1e-9;
        const head = whole && (this.strokeHead[i] === 1 || (pair && this.strokeHead[next] === 1));
        const tail = this.strokeU[last] > 1 - 0.6 / this.strokeLen[last];
        // A ring hurts only up to each sector's reach (the mechanics: d <= the published limit): the room outside its
        // line there. Nothing of the band paints past it.
        const room = band ? (pair ? Math.min(this.edgeLim[i], this.edgeLim[next]) : this.edgeLim[i]) - ringRadius - 0.01 : Infinity;
        // A straight segment's corners stand out past its middle by its sagitta: within the slack (outerSag, at the
        // band's outer edge) and within a wall's reach (roomSag: measured at the ring's own radius, as conservative).
        const half = span * 0.74, outerSag = band ? half * half / (2 * (ringRadius + hb)) : 0;
        const roomSag = band ? half * half / (2 * Math.max(0.3, ringRadius)) : 0;
        if (warning && FIRE_AIR.on) { this.rising(stamps, camera, time, i, len, warnK, hb, room); continue; }
        if (warning) {
          // About to burn here: the exact ground it will hurt in oxblood ink, its true edges as thin lines brightening and
          // pulsing faster toward the moment it can. No orange, no flames: nothing here burns yet.
          const pulse = 0.72 + 0.28 * Math.sin(time * (7 + 18 * warnK)), lw = 0.2 + 0.1 * warnK, la = (0.8 + 0.2 * warnK) * pulse * this.fade;
          if (band) {
            // The band's whole width, so a player standing on it sees he is ON it: a crimson fill (it must stand off a grey
            // stone floor at a distance — still never the fire's orange), pale hatch strokes across it edge to edge, and
            // both edges in gold.
            const outerW = Math.min(hb + 0.04, room - roomSag);
            this.bandStamp(stamps, span, outerW, hb + 0.04, warnFill, (0.75 + 0.2 * warnK) * this.fade, 0, 0, true);
            if (outerW > -hb) {
              const across = outerW + hb;
              this.p.copy(this.base).addScaledVector(this.out, (outerW - hb) / 2); this.p.y = this.base.y + 0.006;
              this.m.makeBasis(this.across, this.along, this.normal).scale(this.scale.set(across, 0.07, 1)).setPosition(this.p);
              this.add(stamps, paperHatch, (0.45 + 0.25 * warnK) * this.fade, Stamp.Stroke, Math.hypot(across, 0.07) / 2);
            }
            const outer = Math.min(hb, room - roomSag) - lw / 2;
            if (outer > 0) this.lineAt(stamps, span, outer, lw, heat, la);
            this.lineAt(stamps, span, -(hb - lw / 2), lw, heat, la);
          } else {
            this.bandStamp(stamps, span, 0.16, 0.2, warnInk, (0.55 + 0.3 * warnK) * this.fade, 0);
            this.lineAt(stamps, span, 0, lw, heat, la);
          }
          continue;
        }
        // The ink base covers the whole damage band (the stroke tile's body is 89 % of its height), each side reaching
        // its own distance past the true edge (fixed per cast and wandering a little; never inside it, never more than
        // FIRE_EDGE_SLACK past it): a torn outline, not a circle or a capsule.
        if (band) {
          // A straight segment's ends fall inside the circle by its sagitta: widen it on the inside by that much (so the
          // band's inner edge stays inked to the ends), and keep its outer corners within the slack.
          const sag = Math.min(0.6, half * half / (2 * Math.max(0.3, ringRadius - hb)));
          const po = 0.145 + Math.max(0, 0.15 - outerSag) * (0.8 * this.padOut[i] + 0.2 * wob(2 * i, time));
          const pi = sag + 0.145 + 0.15 * (0.8 * this.padIn[i] + 0.2 * wob(2 * i + 1, time));
          this.bandStamp(stamps, span, Math.min(hb + po, room - roomSag), hb + pi, soot, 0.82, 0);
        } else {
          // A lane's ink: its own width, reaching its own pad past the true edge, lopsided round each cap.
          const w = (0.32 + 0.22 * this.padIn[i]) * (0.94 + 0.06 * pressure), pad = this.lanePad(i, time);
          this.bandStamp(stamps, span, pad, w - pad, soot, 1, 0);
        }
        // The scarlet wash: one loaded stroke, its load following the pressure, its width each side its own (a ring's
        // runs unevenly inside the band). A lane in its warning: a lighter wash than when lit (its ignition reads).
        const load = (0.7 + 0.3 * press) * (tail ? 0.8 : 1) * (band ? 1 : 0.7 + 0.3 * lit) * (0.72 + 0.28 * this.washTone[last]);
        this.washTint.copy(red).lerp(orange, 0.32 * this.washTone[i]);
        // A dry break: this segment's wash is laid short, toward its head or tail, leaving a gap of bare ink (the gold
        // burning line runs on through it).
        const dryLen = this.dry[i] ? 0.55 : 1, dryShift = this.dry[i] ? (hash(i + 29) < 0.5 ? -1 : 1) * span * 0.33 : 0;
        if (band) {
          const k = 0.85 + 0.15 * press;
          this.bandStamp(stamps, span * dryLen, Math.min(hb * (0.58 + 0.47 * this.washOut[i]) * k, room - roomSag), hb * (0.8 + 0.25 * this.washIn[i]) * k, this.washTint, load, 0.009, dryShift);
        } else {
          const w = Math.min(0.28, 0.23 + 0.13 * lit) * (0.75 + 0.25 * press) * (0.8 + 0.4 * this.washOut[i]);
          this.bandStamp(stamps, span * dryLen, w / 2, w / 2, this.washTint, load, 0.009, dryShift);
        }
        if (head && (band || lit > 0.3)) {
          // Where a stroke is laid down, its wash bleeds into the floor (inside a wall).
          // (Lit: inside the band's true edges.)
          const sw = band ? band * 0.95 : 0.46, so = Math.min(sw / 2, room - roomSag);
          if (so > 0) {
            const w2 = so + sw / 2;
            this.p.copy(this.base).addScaledVector(this.out, (so - sw / 2) / 2); this.p.y = this.base.y + 0.009;
            this.m.makeBasis(this.along, this.across, this.normal).scale(this.scale.set(len * 0.9, w2, 1)).setPosition(this.p);
            this.add(stamps, red, 0.42, Stamp.Spill, Math.hypot(len * 0.9, w2) / 2);
          }
        }
        if (lit) {
          // A thin gold accent exactly on the damage band, continuous round the whole boundary.
          // (A ring's reads at a distance: wider and brighter than a lane's.)
          const aw = band ? 0.24 + 0.2 * flash : (0.11 + 0.16 * flash) * lit;
          this.bandStamp(stamps, span, Math.min(aw / 2, room - roomSag), aw / 2, heat, 1, 0.018);
        }
        const edgeOff = band ? hb : 0; // a ring's outer edge from its line; a lane's boundary IS its true edge
        // Torn bits (blots, teeth) once per two edges: a pair carries them once, a wall-cut lone edge on every other edge.
        const torn = pair || i % 2 === 0;
        if (torn && this.blot[i] && (band || lit > 0.3)) {
          // A blot on the outer edge at uneven intervals: the outline bulges there, within the slack (inside a wall).
          const sz = 0.3 + 0.14 * this.padOut[last], reach = Math.hypot(sz, sz * 0.8) / 2;
          const c = Math.min(edgeOff + FIRE_EDGE_SLACK - 0.02 - reach, room - reach);
          if (c > edgeOff - 0.35) {
            this.p.copy(this.base).addScaledVector(this.out, c); this.p.y = this.base.y + 0.004;
            this.m.makeBasis(this.along, this.across, this.normal).scale(this.scale.set(sz, sz * 0.8, 1)).setPosition(this.p);
            this.add(stamps, soot, 0.8, Stamp.Spill, reach);
          }
        }
        // A dry-brush tooth off an edge (a ring's outer and inner edges in turn; a lane's outer edge on every other
        // edge), so the border is torn; it reaches 0.1–0.28 m past the true edge (a ring's outer one inside a wall).
        const ty = this.base.y + 0.006, side = band && (i >> 1) % 2 ? -1 : 1;
        if (torn) {
          const reach = Math.min(0.1 + 0.18 * wob(5 * i + 2, time), side > 0 ? room - edgeOff : Infinity);
          if (reach >= 0.08) this.tooth(stamps, this.base.x + side * ox * edgeOff, ty, this.base.z + side * oz * edgeOff, side * ox, side * oz, reach, 3 * i, 0.85);
        }
      }
    }
    // Embers only while some of it is live (a ring wholly behind walls is dark).
    let live = false;
    for (let i = 0; i < this.edges && !live; i++) live = this.edgeRuns[i] > 0;
    if (live && !warning) this.embers(t, flash, ringRadius, camera, stamps);
    // A lane's seep fills it as its warning builds (an armed lane: over its warning phase; lit, it is the fire's).
    if (!this.diameter && !(warning && FIRE_AIR.on)) {
      if (!this.armed) this.seep(t, flash, stamps);
      else if (warning) this.seep(warnK, this.dropAt === this.dropAt ? 0 : Math.max(0, warnK * 5 - 4), stamps);
    }
    // Flame tongues standing on the rim at uneven spacing and heights (short licks, a few tall ones), ink-edged and
    // leaning along the ring; a lane's only once it is lit (its warning is the bands alone); none over water.
    for (let i = 0; i < this.edges; i++) {
      const tier = this.flick[i];
      if (!tier || !this.edgeRuns[i] || this.submerged[i] || this.quench[i]) continue;
      const order = Math.min(i, this.edges - i - 1) * 2 / this.edges;
      if (warning || blaze) break; // nothing burns yet, or its flames stand already
      const lit = this.diameter ? 1 : this.armed ? 1 : T.MathUtils.smoothstep(t + 0.05, order, order + 0.08);
      if (lit < 0.95) continue; // once its stretch is lit (the bands show it lighting)
      this.clipStart = this.runA0[i]; this.clipSpan = this.runA1[i];
      const next = (i + 1) % this.edges;
      const a = this.points[i], b = this.points[next], axis = this.along.subVectors(b, a).normalize();
      // Somewhere along its live part, standing just inside the true edge (a ring's outer rim; a lane's edge).
      const at = this.edgeLo[i] + (this.edgeHi[i] - this.edgeLo[i]) * (0.15 + 0.7 * hash(i + 41));
      this.p.lerpVectors(a, b, at); this.outward(this.p);
      const rim = this.diameter ? this.diameter * 0.36 : -0.08;
      this.p.x += this.out.x * rim; this.p.z += this.out.z * rim; this.p.y += 0.03;
      const roll = -1.05 * axis.dot(this.right) * (0.6 + 0.6 * hash(i + 43)) + 0.3 * (hash(i) - 0.5);
      this.q.copy(camera.quaternion).multiply(this.roll.setFromAxisAngle(z, roll));
      const base = tier === 3 ? 1.0 : tier === 2 ? 0.55 : 0.28;
      const h = base * (0.8 + 0.4 * hash(i + 7)) * (0.85 + 0.15 * lit) * (1 + 0.3 * flash) * (this.diameter ? 1 : 0.9)
        + 0.05 * Math.sin(13 * i - t * 17);
      // Low fire looks low: no tongue stands taller than the fire hurts (a player must believe he can jump it).
      const hh = Math.min(h, this.hurtHeight * 0.95);
      // (A capped tongue spreads a little wider: low, broad fire.)
      const w = (tier === 3 ? 0.3 : tier === 2 ? 0.22 : 0.14) * (0.8 + 0.4 * hash(i + 11)) * (hh < h ? 1 + 0.5 * (1 - hh / h) : 1);
      this.p.y += hh * 0.42;
      this.m.compose(this.p, this.q, this.scale.set(w * 1.4, hh * 1.08, 1));
      this.add(stamps, soot, 0.88, Stamp.Rise, Math.hypot(w * 1.4, hh * 1.08) / 2);
      this.washTint.copy(red).lerp(orange, 0.25 + 0.5 * hash(i + 13));
      this.m.compose(this.p, this.q, this.scale.set(w, hh, 1));
      this.add(stamps, this.washTint, 0.9, Stamp.Rise, Math.hypot(w, hh) / 2);
      if (tier === 3) {
        this.p.y -= hh * 0.2;
        this.m.compose(this.p, this.q, this.scale.set(w * 0.45, hh * 0.55, 1));
        this.add(stamps, heat, 0.85, Stamp.Rise, Math.hypot(w * 0.45, hh * 0.55) / 2);
      }
    }
  }

  /** Two whole neighbouring ring edges (`k` even, `k + 1`) in one run, neither over deep water: one two-edge segment. */
  private paired(k: number) {
    const n = k + 1;
    return this.diameter > 0 && k % 2 === 0 && n < this.edges && this.edgeRuns[k] === 1 && this.edgeRuns[n] === 1
      && this.edgeCover[k] > 1 - 1e-9 && this.edgeCover[n] > 1 - 1e-9 && this.runA0[k] === this.runA0[n]
      && this.runA1[k] === this.runA1[n] && !this.quench[k] && !this.quench[n];
  }

  /** Lay the boundary's edges into a few long strokes of 3–7 edges each, from a fixed hash of the cast's place. */
  private strokes(seed: number) {
    for (let i = 0, k = 0; i < this.edges; k++) {
      let len = 3 + Math.floor(hash(seed + k) * 5);
      if (this.edges - (i + len) < 3) len = this.edges - i; // no stub at the end: the last stroke takes it
      for (let e = 0; e < len; e++) {
        this.strokeU[i + e] = (e + 0.5) / len; this.strokeLen[i + e] = len;
        this.strokeHead[i + e] = e === 0 ? 1 : 0; this.flick[i + e] = 0;
      }
      i += len;
    }
    // Slow lobes round the boundary (a few per ring, their phases from the cast's place) with a little jitter on top:
    // neighbours differ a little, so the outline wanders instead of stepping from one segment to the next.
    const p1 = hash(seed + 0.37) * 6.2832, p2 = hash(seed + 0.59) * 6.2832, p3 = hash(seed + 0.83) * 6.2832, p4 = hash(seed + 0.97) * 6.2832;
    const lobe = (phase: number, n: number, i: number) => 0.5 + 0.5 * Math.sin(phase + i * 2 * Math.PI * n / this.edges);
    for (let i = 0; i < this.edges; i++) {
      this.padOut[i] = 0.65 * lobe(p3, 5, i) + 0.35 * hash(seed + 3.17 * i + 0.71);
      this.padIn[i] = 0.65 * lobe(p4, 3, i) + 0.35 * hash(seed + 5.31 * i + 1.93);
      this.washOut[i] = 0.8 * lobe(p1, 3, i) + 0.2 * hash(seed + 7.73 * i + 2.37);
      this.washIn[i] = 0.8 * lobe(p2, 4, i) + 0.2 * hash(seed + 9.13 * i + 4.11);
      this.blot[i] = hash(seed + 11.37 * i + 5.53) < 0.45 ? 1 : 0;
      const u = hash(seed + 17.31 * i + 8.93);
      this.flick[i] = hash(seed + 13.13 * i + 6.71) < 0.42 ? (u < 0.4 ? 1 : u < 0.72 ? 2 : 3) : 0;
      this.washTone[i] = hash(seed + 19.7 * i + 2.9); this.dry[i] = hash(seed + 23.3 * i + 7.1) < 0.28 ? 1 : 0;
    }
    this.capPhase = hash(seed + 0.123) * 6.2832;
  }

  /** The way out of the danger at `p` in XZ (unit): a ring's spoke; a lane's offset from its axis. */
  private outward(p: T.Vector3) {
    if (this.diameter) this.out.set(p.x - this.centre.x, 0, p.z - this.centre.z);
    else {
      const u = Math.min(this.lineLength, Math.max(0, (p.x - this.endA.x) * this.lineDir.x + (p.z - this.endA.z) * this.lineDir.z));
      this.out.set(p.x - this.endA.x - this.lineDir.x * u, 0, p.z - this.endA.z - this.lineDir.z * u);
    }
    const l = Math.hypot(this.out.x, this.out.z);
    if (l > 1e-6) this.out.multiplyScalar(1 / l); else this.out.set(0, 0, 0);
  }
  /** A thin line along this segment, `offset` m out from its boundary line (XZ). */
  private lineAt(stamps: Batch, span: number, offset: number, width: number, color: T.Color, alpha: number) {
    this.p.copy(this.base).addScaledVector(this.out, offset); this.p.y = this.base.y + 0.012;
    this.edge(stamps, span, width, color, alpha, Stamp.Stroke);
  }
  /** A band stamp along this segment: from the boundary line (`base`) it reaches `outer` out and `inner` in (XZ). */
  private bandStamp(stamps: Batch, span: number, outer: number, inner: number, color: T.Color, alpha: number, lift: number, shift = 0, insideLine = false) {
    // `insideLine` (the warning, whose fill marks the ground out to the exact reach): a reach at or inside the ring's line
    // ends the band inside it, its straight ends' sag included — never clamped out to the line.
    if (!insideLine) outer = Math.max(0, outer);
    if (outer + inner <= 0.01) return;
    this.p.copy(this.base).addScaledVector(this.out, (outer - inner) / 2).addScaledVector(this.along, shift); this.p.y = this.base.y + lift;
    this.edge(stamps, span, outer + inner, color, alpha, Stamp.Stroke);
  }
  /** How far a lane edge's ink reaches past its true edge: 0.06–0.26 m, and lopsided round each cap (not a semicircle). */
  private lanePad(i: number, time: number) {
    const half = this.edges / 2, q = quarterCap;
    let cap = -1;
    if (i < q) cap = q + i; else if (i >= this.edges - q) cap = i - (this.edges - q);
    else if (i >= half - q && i < half + q) cap = i - (half - q) + 2 * q;
    const jitter = 0.8 * this.padOut[i] + 0.2 * wob(2 * i, time);
    if (cap < 0) return 0.06 + 0.2 * jitter;
    const k = cap % (2 * q), shape = 0.5 + 0.5 * Math.sin(this.capPhase + (cap >= 2 * q ? 2.1 : 0) + k * Math.PI / (2 * q) * 1.6);
    return 0.06 + 0.2 * (0.35 * jitter + 0.65 * shape);
  }
  /** A dry-brush tooth on the edge at (x, y, z), leaning off the way out (dx, dz) by a hashed angle: its farthest
   *  painted corner reaches exactly `reach` past the edge. Uses (and leaves) this piece's normal. */
  private tooth(stamps: Batch, x: number, y: number, z: number, dx: number, dz: number, reach: number, k: number, alpha: number) {
    const th = 0.9 * (hash(k + 0.5) - 0.5), len = 0.22 + 0.2 * hash(k + 3.5), w = 0.09 + 0.06 * hash(k + 5.5);
    const c = Math.cos(th), s = Math.sin(th), ax = dx * c - dz * s, az = dx * s + dz * c;
    const off = reach - (len / 2) * Math.abs(c) - (w / 2) * Math.abs(s);
    this.p.set(x + dx * off, y, z + dz * off);
    this.along.set(ax, 0, az); this.across.crossVectors(this.normal, this.along).normalize();
    this.along.crossVectors(this.across, this.normal).normalize();
    this.m.makeBasis(this.along, this.across, this.normal).scale(this.scale.set(len, w, 1)).setPosition(this.p);
    this.add(stamps, soot, alpha, Stamp.Brush, Math.hypot(len, w) / 2);
  }
  /** A lane's warning builds: ink seeps in from its edges toward the axis (meeting it at ignition), warming from
   *  scarlet to orange and flaring gold just before it lights. Laid from the lane's own shape (long strokes down each
   *  side, a few round each rounded cap), so it never strays outside the lane; none over deep water. */
  /** Where each stretch of a lane's seep will lie (at its full depth), sampled at release: any of its footprint over
   *  deep water, and that stretch is never drawn (it would paint a burning wash where nothing burns). */
  private seepFootprints(a: T.Vector3 | { x: number; y: number; z: number }, sample?: GroundSampler, water?: (x: number, z: number) => number, flat = false) {
    this.seepSides = Math.min(28, Math.max(1, Math.ceil(this.lineLength / 3.5)));
    this.seepDeep.fill(0);
    if (!water || flat) return;
    const dx = this.lineDir.x, dz = this.lineDir.z, L = this.lineLength, sides = this.seepSides, seg = L / sides;
    const depth = 0.96 * this.laneHalf;
    const deepAt = (x: number, zz: number) => {
      const surface = water(x, zz);
      if (!(surface === surface)) return false; // NaN: dry
      const ground = sample?.(x, zz, a.y)?.y ?? a.y;
      return surface - ground > WET_VETO;
    };
    for (let sIdx = 0; sIdx < 2; sIdx++) {
      const side = sIdx ? -1 : 1;
      for (let k = 0; k < sides; k++) {
        let hit = false;
        const u0 = (k + 0.5) * seg, reach = seg * 0.59;
        for (let du = -reach; du <= reach + 1e-6 && !hit; du += Math.max(0.25, reach / 6)) {
          const u = Math.min(L, Math.max(0, u0 + du));
          for (let q = 0; q < 3 && !hit; q++) {
            const off = side * (this.laneHalf - depth * q / 2);
            hit = deepAt(a.x + dx * u - dz * off, a.z + dz * u + dx * off);
          }
        }
        this.seepDeep[sIdx * sides + k] = hit ? 1 : 0;
      }
    }
    for (let end = 0; end < 2; end++) for (let k = 0; k < 4; k++) {
      const ang = (k + 0.5) * Math.PI / 4, ex = end ? L : 0, c = Math.cos(ang), sn = Math.sin(ang), out = end ? sn : -sn;
      const px = -dz * c + dx * out, pz = dx * c + dz * out;
      let hit = false;
      for (let q = 0; q < 3 && !hit; q++) {
        const r = this.laneHalf - depth * q / 2;
        hit = deepAt(a.x + dx * ex + px * r, a.z + dz * ex + pz * r);
      }
      this.seepDeep[2 * sides + end * 4 + k] = hit ? 1 : 0;
    }
  }
  private seep(t: number, flash: number, stamps: Batch) {
    const fill = ease(t * 1.05), depth = 0.96 * this.laneHalf * Math.max(0.12, fill);
    // Oxblood ink seeping in (a warning is never orange: orange means it burns), flaring gold just before it lights.
    this.tint.copy(warnRed).lerp(red, 0.3 * fill).lerp(heat, flash * 0.7);
    const alpha = ((this.armed ? 0.3 + 0.35 * fill : 0.12 + 0.3 * fill) + 0.22 * flash) * this.fade, dx = this.lineDir.x, dz = this.lineDir.z;
    this.clipStart = 0; this.clipSpan = 0;
    const sides = this.seepSides, seg = this.lineLength / sides;
    for (let sIdx = 0; sIdx < 2; sIdx++) for (let k = 0; k < sides; k++) {
      const side = sIdx ? -1 : 1;
      const u = (k + 0.5) * seg, step = Math.round(u / this.lineLength * this.laneSteps);
      const idx = side > 0 ? quarterCap + step : (this.edges - quarterCap - step) % this.edges;
      if (this.quench[idx] || this.seepDeep[sIdx * sides + k]) continue;
      // An uneven inner edge: each stretch seeps in its own distance.
      const dk = depth * (0.78 + 0.22 * hash(k * 2 + (side > 0 ? 0 : 1) + 31)), off = side * (this.laneHalf - dk / 2);
      this.p.set(this.endA.x + dx * u - dz * off, this.points[idx].y + 0.004, this.endA.z + dz * u + dx * off);
      this.seepStamp(dx, dz, idx, seg * 1.18, dk, alpha, stamps);
    }
    if (this.flatEnds) return;
    for (let end = 0; end < 2; end++) for (let k = 0; k < 4; k++) {
      // Round each cap: quarter-turn arcs at the seep's middle radius.
      const r = this.laneHalf - depth / 2, a = (k + 0.5) * Math.PI / 4, ex = end ? this.lineLength : 0;
      const c = Math.cos(a), sn = Math.sin(a), out = end ? sn : -sn; // along the line: out of the cap
      const px = -dz * c + dx * out, pz = dx * c + dz * out; // the radial direction (XZ)
      const idx = end ? (this.edges / 2 + (k < 2 ? -1 : 1) * Math.min(quarterCap - 1, 1 + k % 2 * 2)) % this.edges : (k < 2 ? 2 : this.edges - 2);
      if (this.quench[idx] || this.seepDeep[2 * sides + end * 4 + k]) continue;
      this.p.set(this.endA.x + dx * ex + px * r, this.points[idx].y + 0.004, this.endA.z + dz * ex + pz * r);
      this.seepStamp(-pz, px, idx, 2 * r * Math.sin(Math.PI / 8) * 1.18, depth, alpha, stamps);
    }
  }
  private seepStamp(ax: number, az: number, idx: number, len: number, width: number, alpha: number, stamps: Batch) {
    this.normal.copy(this.normals[idx]); this.along.set(ax, 0, az);
    this.across.crossVectors(this.normal, this.along).normalize(); this.along.crossVectors(this.across, this.normal).normalize();
    this.m.makeBasis(this.along, this.across, this.normal).scale(this.scale.set(len, width, 1)).setPosition(this.p);
    this.add(stamps, this.tint, alpha, Stamp.Stroke, Math.hypot(len, width) / 2);
  }
  /** The warning's embers, gathering as it builds: a lane's drift in from its edges toward the axis; a ring's toward the
   *  centre where it ignites; brightening just before. Camera-facing beads just above the ground. */
  /** One soft patch of warm light on the ground at `p` (its normal in `normal`), `w` m across, flickering on its own. */
  private patch(stamps: Batch, time: number, s: number, w: number, alpha: number) {
    const live = 0.7 + 0.3 * Math.sin(time * (6 + 5 * hash(s + 40)) + s * 1.9) * Math.sin(time * 2.7 + s * 0.7), turn = 6.2832 * hash(s + 41);
    this.across.set(Math.cos(turn), 0, Math.sin(turn)).projectOnPlane(this.normal).normalize(); this.along.crossVectors(this.normal, this.across);
    this.m.makeBasis(this.along, this.across, this.normal).scale(this.scale.set(w, w * (0.65 + 0.3 * hash(s + 42)), 1)).setPosition(this.p);
    this.add(stamps, hash(s + 43) < 0.55 ? light : lightDeep, alpha * live * this.fade, Stamp.Mist, w * 0.35);
  }
  /** The light the embers throw on the stone: patches of every size, laid unevenly along the edges of the danger and thinning out inward. No
   *  outline and no fill; it gathers as the fire comes nearer. */
  private aglow(stamps: Batch, time: number, warnK: number) {
    const ring = this.diameter > 0, hb = this.diameter / 2, inner = ring ? 2 * hb : this.laneHalf, power = 0.42 + 0.26 * warnK; this.clipStart = 0; this.clipSpan = 0;
    for (let i = 0; i < this.edges; i++) {
      if (!this.edgeRuns[i] || this.quench[i]) continue;
      const next = (i + 1) % this.edges, a = this.points[i], b = this.points[next], len = a.distanceTo(b); if (len < 1e-6) continue;
      const room = ring ? this.edgeLim[i] - this.radius : 0, n = Math.max(1, Math.round(len / 0.34));
      for (let k = 0; k < n; k++) {
        const s = i * 23 + k * 5 + 700; if (hash(s) < 0.12) continue; // (a gap here and there)
        const deep = hash(s + 1) < 0.62 ? 0.05 + 0.3 * hash(s + 2) : (0.3 + 0.7 * hash(s + 2)) * inner, w = (1.1 + 1.2 * hash(s + 3)) * (0.85 + 0.3 * warnK);
        this.p.lerpVectors(a, b, (k + hash(s + 4)) / n); this.normal.addVectors(this.normals[i], this.normals[next]).normalize(); this.outward(this.p);
        const d = Math.min(hb, room) - deep; this.p.x += this.out.x * d; this.p.z += this.out.z * d; this.p.y += 0.004 + 0.003 * hash(s + 5);
        this.patch(stamps, time, s, w, power * (deep < 0.4 ? 1 : 0.6 * (1 - deep / (inner + 0.4)) + 0.2));
      }
    }
  }
  /** The low flames of this fire go here (set by the effects; without it only the ground is lit). */
  low?: LowFire;
  /** It burns over the whole width that hurts, for as long as it does: a crowd of flames of every height and width (lowFire.ts), closest
   *  along its edges, so near each other that they merge, on scorched stone lit by them. None stands past its edge, and none taller than
   *  the fire hurts (a player must believe he can jump it). `age`: s since it caught; `left`: 1 while it hurts, sinking to 0 after. */
  private ablaze(stamps: Batch, camera: T.PerspectiveCamera, time: number, age: number, ringRadius: number, left = 1) {
    const ring = this.diameter > 0, hb = this.diameter / 2, flare = Math.max(0, 1 - age / 0.22), tall = Math.min(1.25, this.hurtHeight * 0.95), sink = 0.25 + 0.75 * left;
    for (let i = 0; i < this.edges; i++) {
      if (!this.edgeRuns[i] || this.submerged[i] || this.quench[i]) continue;
      const next = (i + 1) % this.edges, a = this.points[i], b = this.points[next], len = a.distanceTo(b); if (len < 0.02) continue;
      this.clipStart = this.runA0[i]; this.clipSpan = this.runA1[i];
      const outer = ring ? Math.min(hb, this.edgeLim[i] - ringRadius - 0.05) : 0, inner = ring ? -hb : -this.laneHalf, wide = outer - inner, lo = this.edgeLo[i], hi = this.edgeHi[i]; if (wide <= 0) continue;
      { // the ground: scorched, and lit by what burns on it
        this.normal.addVectors(this.normals[i], this.normals[next]).normalize(); const nx = this.normal.x, ny = this.normal.y, nz = this.normal.z;
        for (let k = 0; k < Math.max(1, Math.round(len * 2.4)); k++) {
          const s = i * 19 + k * 7 + 4100, w = Math.min(1.1 + 0.8 * hash(s + 2), wide * 0.95), d = inner + 0.47 * w + (wide - 0.94 * w) * hash(s);
          this.p.lerpVectors(a, b, lo + (hi - lo) * hash(s + 1)); this.outward(this.p); this.p.x += this.out.x * d; this.p.z += this.out.z * d; this.normal.set(nx, ny, nz);
          if (k % 2) this.patch(stamps, time, s, w, 0.4 + 0.6 * left);
          else { this.across.crossVectors(this.normal, this.right).normalize(); this.along.crossVectors(this.across, this.normal); this.m.makeBasis(this.along, this.across, this.normal).scale(this.scale.set(w, w * 0.8, 1)).setPosition(this.p); this.add(stamps, soot, 0.8 * left, Stamp.Mist, w * 0.35); }
        }
      }
      // The flames: a ragged row just inside each edge (a few cm in and out, never past it), and more between them.
      const live = len * (hi - lo), rows = ring ? 2 : 1, rim = Math.max(1, Math.round(live * 3.6)), mid = Math.round(live * wide * 2.6);
      for (let k = 0; k < rows * rim + mid; k++) {
        const s = i * 37 + k * 11 + 5200, row = k < rim ? 0 : k < rows * rim ? 1 : 2, at = row === 2 ? hash(s) : ((k % rim) + 0.15 + 0.7 * hash(s)) / rim, w = 0.3 + 0.34 * hash(s + 4);
        const high = hash(s + 3) ** 1.25, h = 1.08 * tall * (0.4 + 0.6 * high + 0.5 * flare * (0.6 - 0.6 * high)) * sink * (row === 2 ? 0.85 : 1);
        this.p.lerpVectors(a, b, lo + (hi - lo) * at); this.outward(this.p); const across = this.out.x * this.right.x + this.out.z * this.right.z, drift = ring ? -across : 0;
        // (in by as much of its own half width as reaches over the edge from here: what is seen is what hurts)
        const stray = 0.04 + 0.47 * w * Math.abs(across) + 0.14 * hash(s + 1), d = row === 0 ? outer - stray : row === 1 ? inner + stray : inner + wide * (0.2 + 0.6 * hash(s + 1));
        this.low?.add(this.p.x + this.out.x * d, this.p.y, this.p.z + this.out.z * d, s, w, h, h * (0.35 * drift + 0.5 * (hash(s + 5) - 0.5)));
      }
    }
    this.clipStart = 0; this.clipSpan = 0;
  }
  /** What a ring's fire is going to do, shown before it does: every quarter of a second a thin row of sparks sets out from its edge and runs
   *  in, low over the ground, at the very speed the fire will have. `elapsed`: s into the warning. */
  private coming(stamps: Batch, camera: T.PerspectiveCamera, time: number, elapsed: number) {
    const speed = this.radius / this.duration;
    this.clipStart = 0; this.clipSpan = 0;
    for (let row = 0; row < 3; row++) {
      const gone = elapsed - 0.08 - row * 0.25; if (gone <= 0) continue;
      const front = this.radius - this.diameter / 2 - speed * gone; if (front < 0.4) continue;
      // The light under a row, and the trail of it behind her fire's front, thinning out toward where it came from.
      if (FIRE_AIR.glow) for (let i = 0; i < this.edges; i++) for (let k = 0; k < 3; k++) {
        const s = i * 11 + k * 5 + row * 173 + 1900, back = k ? 1.5 * hash(s) : 0.25 * hash(s), reach = Math.min(this.radius, front + back); if (!this.edgeRuns[i] || hash(s + 1) < 0.12 || !this.ground(i, reach)) continue;
        const y = this.p.y, f = reach / this.radius, u = hash(s + 2); this.p.copy(this.centre).addScaledVector(this.spoke[i], f * (1 - u)).addScaledVector(this.spoke[(i + 1) % this.edges], f * u); this.p.y = y - 0.02;
        this.patch(stamps, time, s, (1.2 + 1.1 * hash(s + 3)) * Math.min(1, 0.5 + front / this.radius), (0.72 - 0.1 * row) * (1 - 0.5 * back) * Math.min(1, gone * 8));
      }
      for (let i = 0; i < this.edges; i++) {
        if (!this.edgeRuns[i]) continue; // (behind a wall it does not burn)
        const next = (i + 1) % this.edges;
        for (let k = 0; k < 2; k++) {
          const s = i * 5 + k + row * 311, u = (k + 0.2 + 0.6 * hash(s)) / 2, reach = front + 0.22 * (hash(s + 1) - 0.5); if (!this.ground(i, reach)) continue;
          const y = this.p.y, f = reach / this.radius; this.p.copy(this.centre).addScaledVector(this.spoke[i], f * (1 - u)).addScaledVector(this.spoke[next], f * u);
          this.p.y = y + 0.1 + 0.14 * Math.abs(Math.sin(time * 9 + s)); const size = 0.085 + 0.05 * hash(s + 2);
          this.m.compose(this.p, camera.quaternion, this.scale.set(size, size * 1.7, 1)); this.add(stamps, hash(s + 3) < 0.5 ? spark : glow, Math.min(1, gone * 12) * (1 - 0.18 * row) * this.fade, Stamp.Bead, size);
        }
      }
    }
  }
  /** A lane's: rows of sparks across it that run from her end to the far one, the first of them there as it lights. */
  private rushing(stamps: Batch, camera: T.PerspectiveCamera, time: number, elapsed: number) {
    const speed = this.lineLength / Math.max(0.2, this.warnFor * 0.85), across = Math.max(4, Math.round(this.laneHalf * 5)); this.clipStart = 0; this.clipSpan = 0;
    for (let row = 0; row < 3; row++) for (let trail = 0; trail < 2; trail++) {
      const at = speed * (elapsed - row * 0.1) - 0.45 * trail; if (at <= 0 || at >= this.lineLength) continue;
      for (let k = 0; k < 4; k++) {
        const s = row * 41 + trail * 17 + k * 3 + 2600, off = this.laneHalf * 0.8 * (2 * hash(s) - 1), u = Math.min(this.lineLength, Math.max(0, at - 0.5 * hash(s + 1))), step = Math.min(this.laneSteps, Math.round(u / this.lineLength * this.laneSteps)), idx = off > 0 ? quarterCap + step : (this.edges - quarterCap - step) % this.edges; if (this.deep[idx]) continue;
        this.normal.copy(this.normals[idx]); this.p.set(this.endA.x + this.lineDir.x * u - this.lineDir.z * off, this.points[idx].y + 0.005, this.endA.z + this.lineDir.z * u + this.lineDir.x * off); this.patch(stamps, time, s, 1.3 + 0.9 * hash(s + 2), 0.7 - 0.12 * row);
      }
      for (let k = 0; k < across; k++) {
        const s = row * 97 + trail * 31 + k * 7, off = this.laneHalf * 0.94 * (2 * (k + 0.5) / across - 1), u = Math.min(this.lineLength, Math.max(0, at + 0.25 * (hash(s) - 0.5) - 0.35 * (off / this.laneHalf) ** 2));
        const step = Math.min(this.laneSteps, Math.round(u / this.lineLength * this.laneSteps)), idx = off > 0 ? quarterCap + step : (this.edges - quarterCap - step) % this.edges; if (this.deep[idx]) continue;
        this.p.set(this.endA.x + this.lineDir.x * u - this.lineDir.z * off, this.points[idx].y + 0.1 + 0.16 * Math.abs(Math.sin(time * 11 + s)), this.endA.z + this.lineDir.z * u + this.lineDir.x * off);
        const size = (0.12 + 0.05 * hash(s + 2)) * (trail ? 0.75 : 1);
        this.m.compose(this.p, camera.quaternion, this.scale.set(size, size * 1.7, 1)); this.add(stamps, trail ? glow : spark, (trail ? 0.7 : 1) * this.fade, Stamp.Bead, size);
      }
    }
  }
  /** The warning in the air over edge `i` (its middle in `base`, `along` and `across` its axes): a ring's over the whole width of its
   *  band, drifting the way it will close; a lane's from its edge in to its middle. Nothing past a wall's reach (`room`). */
  private rising(stamps: Batch, camera: T.PerspectiveCamera, time: number, i: number, len: number, warnK: number, hb: number, room: number) {
    const ring = this.diameter > 0, ox = this.out.x, oz = this.out.z, ax = this.along.x, az = this.along.z, lit = FIRE_AIR.glow, dense = lit ? (ring ? 1.6 : 2) : 1, n = Math.max(1, Math.round(len * EMBERS[1] * dense)), some = (EMBERS[0] + (EMBERS[1] - EMBERS[0]) * warnK) / EMBERS[1];
    const outer = ring ? Math.min(hb, room) : 0, inner = ring ? -hb : -this.laneHalf; if (ring && outer <= -hb) return;
    // A breath of heat over it.
    for (let k = 0; k < Math.max(1, Math.round(len / (ring || !lit ? 0.6 : 1.1))); k++) {
      const s = i * 7 + k * 3, u = (hash(s) - 0.5) * len, d = inner + (outer - inner) * hash(s + 5), wave = 0.75 + 0.25 * Math.sin(time * 5 + s * 1.7), tall = (0.6 + 0.8 * warnK) * wave;
      this.p.set(this.base.x + ax * u + ox * d, this.base.y + tall * 0.45, this.base.z + az * u + oz * d);
      this.m.compose(this.p, camera.quaternion, this.scale.set(0.7, tall, 1)); this.add(stamps, haze, (0.05 + 0.1 * warnK) * wave * this.fade, Stamp.Mist, 0.35);
    }
    // The embers break out of the ground: large and bright where they start, along its edges first of all (nine in ten of them), so that
    // the eye finds its border; smaller and fainter as they climb.
    for (let k = 0; k < n; k++) {
      const s = i * 61 + k * 13; if (hash(s + 1) > some) continue;
      const rate = 0.9 + 0.7 * hash(s + 2), life = time * rate + hash(s + 3), cycle = Math.floor(life), a = life - cycle, q = s + 0.37 * (cycle % 97), u = (hash(q + 4) - 0.5) * len, side = hash(q + 6), near = 0.16 * hash(q + 7);
      let d = side < (ring ? (lit ? 0.6 : 0.45) : lit ? 0.93 : 0.75) ? outer - near * (ring || !lit ? 1 : 0.7) : ring && side < 0.9 ? inner + near : inner + (outer - inner) * hash(q + 5); if (ring) d -= 0.4 * a * a; // (the way it will close)
      const high = a ** 1.5 * EMBER_RISE * (0.6 + 0.4 * warnK) * (0.55 + 0.45 * hash(q + 8)), sway = 0.06 * Math.sin(time * 6 + s) * a, alpha = Math.min(1, a * 14) * (1 - a) ** 0.8 * this.fade, size = (0.1 + 0.07 * hash(q + 9)) * (1 - 0.6 * a) * (0.8 + 0.35 * warnK) * (!lit ? 1 : side < (ring ? 0.6 : 0.93) ? 1.3 : 0.85);
      this.p.set(this.base.x + ax * (u + sway) + ox * d, this.base.y + 0.07 + high, this.base.z + az * (u + sway) + oz * d); this.tint.copy(a < (lit ? 0.45 : 0.3) ? spark : glow);
      this.m.compose(this.p, camera.quaternion, this.scale.set(size * 1.5, size * (1.7 + 2 * a), 1)); this.add(stamps, this.tint, alpha, Stamp.Bead, size);
    }
  }
  private embers(t: number, flash: number, ringRadius: number, camera: T.PerspectiveCamera, stamps: Batch) {
    this.clipStart = 0; this.clipSpan = 0;
    this.q.copy(camera.quaternion);
    const count = this.diameter ? 6 : 8;
    for (let k = 0; k < count; k++) {
      const appear = 0.08 + 0.5 * hash(k + 40), a = (t - appear) / (1 - appear);
      if (a <= 0) continue;
      let y: number;
      if (this.diameter) {
        // Well inside the nearest wall, and never over deep water.
        const angle = hash(k + 50) * 6.2832 + 0.4 * t;
        const d = Math.max(0.15, Math.min(ringRadius, this.nearWall * 0.6) * (0.25 + 0.4 * hash(k + 60)) * (1 - 0.8 * a));
        const edge = Math.round(((angle / 6.2832) % 1) * this.edges) % this.edges, step = Math.min(radialSteps, Math.round(d / this.radius * radialSteps));
        if (this.wetSteps[edge * (radialSteps + 1) + step] === 2) continue;
        this.p.set(this.centre.x + d * Math.cos(angle), 0, this.centre.z + d * Math.sin(angle));
        y = this.profiles[0];
      } else {
        const u = (0.08 + 0.84 * hash(k + 50)) * this.lineLength, side = k % 2 ? 1 : -1;
        const d = this.laneHalf * (0.85 * (1 - a) + 0.08);
        const step = Math.min(this.laneSteps, Math.max(0, Math.round(u / this.lineLength * this.laneSteps)));
        const idx = side > 0 ? quarterCap + step : (this.edges - quarterCap - step) % this.edges;
        if (this.deep[idx]) continue;
        this.p.set(this.endA.x + this.lineDir.x * u - this.lineDir.z * side * d, 0, this.endA.z + this.lineDir.z * u + this.lineDir.x * side * d);
        y = this.points[idx].y;
      }
      this.p.y = y + 0.06 + 0.22 * a;
      const size = 0.08 + 0.06 * a + 0.1 * flash;
      this.m.compose(this.p, this.q, this.scale.set(size, size, 1));
      this.add(stamps, heat, 0.45 + 0.45 * a, Stamp.Bead, size / 2);
    }
  }
  private edge(stamps: Batch, len: number, width: number, color: T.Color, alpha = 1, tile: Stamp = Stamp.Brush) {
    this.m.makeBasis(this.along, this.across, this.normal).scale(this.scale.set(len * 1.48, width, 1)).setPosition(this.p);
    this.add(stamps, color, alpha, tile, Math.hypot(len * 1.48, width) / 2);
  }
  /** Add a stamp with this piece's clip: a ring's wall wedge, or — on a flat-ended line — the end plane its painted
   *  extent (`reach` from its centre) could cross, so no pixel lies past either end. */
  /** A ring's warning over the disc it will sweep (inside its band, inside each way's wall limit): soft crimson blots,
   *  lighter than the band, in rings round its centre. Each blot lies wholly within the swept ground; none over deep water. */
  private interior(stamps: Batch, ringRadius: number, hb: number, warnK: number) {
    const inner = ringRadius - hb, alpha = (0.2 + 0.14 * warnK) * this.fade, tau = Math.PI * 2;
    if (inner < 0.6 && !(this.pieces > 0)) return;
    // The reach each piece of the boundary fills to: where its whole band is drawn, to just inside the band (the band
    // marks the rest); where a reach cuts the band or stops the ring short (a wall; her court's own reach, = the ring's
    // radius, cuts its outer half), to that exact reach — the band's straight segments cannot follow a curved reach.
    const open = ringRadius + hb;
    this.fillMode = 0; this.fillA = open; this.fillB = inner + 0.3;
    const s0 = inner / Math.max(1, Math.round(inner / 2.4));
    let walled = false;
    for (let j = 0; j < this.pieces; j++) if (this.pieceLimit[j] < open) { walled = true; break; }
    if (!walled) {
      // Open: rings of soft blots, spaced so every point of the disc lies within 0.4 of a blot's size from its centre
      // (the blot's solid body): ring spacing s0, blots 1.5 s0 across, at most 0.6 s0 apart along each ring.
      if (inner < 0.6) return;
      this.clipStart = 0; this.clipSpan = 0;
      for (let k = 0, K = Math.round(inner / s0); k < K; k++) {
        const r = s0 * (k + 0.5), n = k === 0 ? 5 : Math.ceil((2 * Math.PI * r) / (0.6 * s0));
        for (let q = 0; q < n; q++) {
          const ang = ((q + 0.5 * (k % 2)) / n) * tau, size = 1.5 * s0;
          const e = Math.floor(ang / (tau / this.edges)) % this.edges;
          if (!this.ground(e, r)) continue;
          this.p.set(this.centre.x + Math.cos(ang) * r, this.p.y, this.centre.z + Math.sin(ang) * r);
          this.across.set(-Math.sin(ang), 0, Math.cos(ang)).projectOnPlane(this.normal).normalize();
          this.along.crossVectors(this.normal, this.across);
          this.m.makeBasis(this.across, this.along, this.normal).scale(this.scale.set(size, size, 1)).setPosition(this.p);
          this.add(stamps, warnFill, alpha, Stamp.Spill, size / 2);
        }
      }
      return;
    }
    // Walled: each way filled to its OWN reach — one flat stroke per run of pieces with the same reach (at most 10°
    // wide), clipped to that run's wedge: its solid body spans the wedge, its feathered ends lie outside (cut away), and
    // its far end stays inside the reach across the whole wedge (a straight end on a curved reach: shortened by cos).
    // A wall never unmarks its neighbours' ground, and nothing is painted past one.
    this.wedgeFill(stamps, warnFill, alpha);
  }
  /** How far piece j is filled: the warning (mode 0) to its own reach where that cuts the band, else to just inside the
   *  band (fillB); the closing disc (mode 1) to its own reach, or radius + half-width (fillA) where that is nearer. */
  private fillMode = 0; private fillA = 0; private fillB = 0;
  private fillOf(j: number) {
    const lim = this.pieceLimit[j];
    return this.fillMode === 0 ? (lim < this.fillA ? lim : this.fillB) : Math.min(lim, this.fillA);
  }
  /** Each way filled to its OWN reach (fillOf) — one flat stroke per run of pieces with the same reach (at most 10° wide),
   *  clipped to that run's wedge: its solid body spans the wedge, its feathered ends lie outside (cut away), and its far
   *  end stays inside the reach across the whole wedge (a straight end on a curved reach: shortened by cos). The wedges
   *  tile the circle (exact clips: no seams); a wall never unmarks its neighbours' ground, nothing is painted past one. */
  private wedgeFill(stamps: Batch, color: T.Color, alpha: number) {
    const tau = Math.PI * 2;
    let first = 0;
    for (let j = 1; j < this.pieces; j++) if (this.fillOf(j) !== this.fillOf(j - 1)) { first = j; break; }
    // (the closing disc is short — radius + half-width — so its strokes may span 20°: their ends then stop within 3 cm
    // of the curved reach; the warning's long strokes keep 10°)
    const maxSpan = ((this.fillMode === 1 ? 20 : 10) * Math.PI) / 180;
    for (let n = 0; n < this.pieces; ) {
      const j0 = (first + n) % this.pieces, L = this.fillOf(j0), a0 = this.pieceA0[j0];
      let a1 = this.pieceA1[j0]; n++;
      while (n < this.pieces) {
        const j = (first + n) % this.pieces;
        let w = this.pieceA1[j] - a0; w -= Math.floor(w / tau) * tau;
        if (this.fillOf(j) !== L || w > maxSpan) break;
        a1 = a0 + w; n++;
      }
      const half = (a1 - a0) / 2, len = (L - 0.01) * Math.cos(half), from = -0.05;
      if (!(half > 1e-6) || len < 0.2) continue;
      const mid = a0 + half, c = Math.cos(mid), sn = Math.sin(mid), at = (len + from) / 2;
      const e = Math.floor((((mid % tau) + tau) % tau) / (tau / this.edges)) % this.edges;
      if (!this.ground(e, at)) continue;
      this.p.set(this.centre.x + c * at, this.p.y, this.centre.z + sn * at);
      this.across.set(-sn, 0, c).projectOnPlane(this.normal).normalize(); // tile x: across the wedge
      this.along.set(c, 0, sn).projectOnPlane(this.normal).normalize(); // tile y (its solid body): out along it
      const width = (2 * (len * Math.tan(half) + 0.05)) / 0.6, height = (len - from) / STROKE_BODY;
      this.m.makeBasis(this.across, this.along, this.normal).scale(this.scale.set(width, height, 1)).setPosition(this.p);
      this.clipStart = a0; this.clipSpan = a1 - a0; this.clipExact = true;
      this.add(stamps, color, alpha, Stamp.Stroke, Math.hypot(width, height) / 2);
      this.clipExact = false;
    }
  }
  /** The burning disc a lit ring hurts once it has closed in under its half-width (to its very last tick). */
  private closingDisc(ringRadius: number, stamps: Batch) {
    // PER DIRECTION, by the mechanics' own rule (reachAt: between rays, the smaller of the two): each way out to its own
    // reach, or to radius + half-width where that is nearer — never the whole disc capped at its shortest ray.
    this.fillMode = 1; this.fillA = ringRadius + this.diameter / 2;
    this.wedgeFill(stamps, red, 0.88);
  }
  /** The ground `r` out along edge `e`'s spoke: its height (in p.y) and normal; false over deep water (never burns). */
  private ground(e: number, r: number) {
    const step = Math.min(radialSteps, Math.max(0, Math.round((r / this.radius) * radialSteps))), k4 = e * (radialSteps + 1) + step;
    if (this.wetSteps[k4] === 2) return false;
    this.normal.set(this.profiles[k4 * 4 + 1], this.profiles[k4 * 4 + 2], this.profiles[k4 * 4 + 3]);
    this.p.y = this.profiles[k4 * 4] + 0.045;
    return true;
  }
  private add(stamps: Batch, color: T.Color, alpha: number, tile: number, reach: number) {
    let x = this.centre.x, z = this.centre.z, start = this.clipStart, span = this.clipSpan;
    if (this.flatEnds) {
      const u = (this.p.x - this.endA.x) * this.lineDir.x + (this.p.z - this.endA.z) * this.lineDir.z;
      const overB = u + reach - this.lineLength, overA = reach - u;
      if (overB > 0 || overA > 0) {
        // The kept half-plane faces back along the line from the end it would cross (the nearer overshoot wins).
        const atB = overB >= overA, s = atB ? -1 : 1;
        x = this.endA.x + (atB ? this.lineDir.x * this.lineLength : 0); z = this.endA.z + (atB ? this.lineDir.z * this.lineLength : 0);
        start = Math.atan2(s * this.lineDir.z, s * this.lineDir.x) - Math.PI / 2; span = Math.PI;
      } else span = 0;
    }
    stamps.addClipped(this.m, color, alpha, tile, x, z, start, span, this.clipExact && !this.flatEnds);
  }
}
