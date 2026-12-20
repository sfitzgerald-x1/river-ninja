import * as T from 'three';
import type { GameEvents, GroundSampler } from '../../core/contract';
import { Batch, Stamp } from './ink';

// Fire as brushwork, not sprites (a playtester: "the fire ring sprites look fake / not matching the theme"): one loaded
// brush dragged round the ring in a few long strokes — irregular lengths, tapered heads and tails, dry splits between
// them, a vermilion wash bleeding into the floor — over a continuous ink base, with a thin lighter-cinnabar accent
// exactly on the damage band, and a few flame flicks rising off the strokes (ink-edged, leaning along the ring).
const soot = new T.Color('#240f17'), red = new T.Color('#a8281a'), heat = new T.Color('#e8693f');
const cinnabar = new T.Color('#c83a22'), z = new T.Vector3(0, 0, 1);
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
  // Per frame: which edges are whole and live in an unbounded run (they pair into two-edge segments).
  private fullEdge = new Uint8Array(maxEdges);
  private edgeCover = new Float64Array(maxEdges);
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
  private submerged = new Uint8Array(maxEdges);
  private spoke = vectors(maxEdges);
  private p = new T.Vector3(); private along = new T.Vector3();
  private across = new T.Vector3(); private normal = new T.Vector3(); private centreNormal = new T.Vector3();
  private scale = new T.Vector3(); private m = new T.Matrix4();
  private right = new T.Vector3(); private q = new T.Quaternion(); private roll = new T.Quaternion();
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
      this.diameter = halfWidth > 0 ? 2 * halfWidth : 0.36;
      this.clip(e.reach);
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
          this.profiles[j] = wet ? surface : ground; this.wetSteps[k] = wet ? 1 : 0;
          this.normal.copy(wet ? up : support?.normal ?? up).toArray(this.profiles, j + 1);
        }
      }
    } else {
      if (!b || !(halfWidth > 0)) return;
      const dir = this.along.subVectors(b, a).setY(0), length = dir.length();
      if (length < 0.001) return;
      this.diameter = 0;
      dir.normalize();
      this.flatEnds = flat; this.endA.copy(a); this.lineDir.copy(dir); this.lineLength = length;
      const side = this.across.crossVectors(dir, up);
      const n = Math.min(maxEdges / 2 - 2 * quarterCap, Math.max(2, Math.ceil(length / 1.15)));
      const half = n + 2 * quarterCap;
      this.edges = 2 * half;
      // Each path starts at a cap tip, turns through 90°, follows the lane
      // and turns another 90°. The return path is its reflection.
      for (let i = 0; i < quarterCap; i++) {
        const angle = i * Math.PI / (2 * quarterCap);
        const x = flat ? 0 : halfWidth * Math.cos(angle), z = halfWidth * Math.sin(angle);
        this.points[i].copy(a).addScaledVector(dir, -x).addScaledVector(side, z);
        this.points[(this.edges - i) % this.edges].copy(a).addScaledVector(dir, -x).addScaledVector(side, -z);
        this.points[half - i].copy(b).addScaledVector(dir, x).addScaledVector(side, z);
        this.points[half + i].copy(b).addScaledVector(dir, x).addScaledVector(side, -z);
      }
      for (let i = 0; i <= n; i++) {
        const j = quarterCap + i;
        this.points[j].lerpVectors(a, b, i / n).addScaledVector(side, halfWidth);
        this.points[this.edges - j].lerpVectors(a, b, i / n).addScaledVector(side, -halfWidth);
      }
      for (let i = 0; i < this.edges; i++) {
        const p = this.points[i], support = sample?.(p.x, p.z, p.y);
        const ground = support?.y ?? p.y, surface = water ? water(p.x, p.z) : NaN, wet = surface > ground;
        p.y = (wet ? surface : ground) + 0.064; this.submerged[i] = wet ? 1 : 0;
        this.normals[i].copy(wet ? up : support?.normal ?? up);
      }
      this.clip();
    }
    this.strokes(a.x * 12.9898 + a.z * 78.233);
    this.owner = e.ownerId; this.remaining = this.duration = e.duration;
    this.endTime = e.startTime === undefined ? undefined : e.startTime + e.duration;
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
    if (dark < 0) { this.runSpan.fill(0, 0, this.pieces); return; }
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
      if (!live) this.runSpan[j] = 0;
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
      this.submerged[i] = this.wetSteps[k] | this.wetSteps[k + 1];
    }
  }

  draw(time: number, simDt: number, camera: T.PerspectiveCamera, stamps: Batch) {
    // Casts can arrive on any tick between renders. Only legacy events need
    // the old render-to-render simulation delta.
    this.remaining = this.endTime === undefined ? this.remaining - simDt : Math.min(this.duration, this.endTime - time);
    if (this.remaining <= 1e-9) { this.remaining = 0; return; }
    // One fraction for both the geometry and the wall cutoff: a ring whose every ray reaches
    // exactly `radius` is live on its first frame (3.2 · 1.6 / 1.6 is not 3.2 in floats).
    const fraction = this.remaining / this.duration, t = 1 - fraction;
    if (this.diameter) this.contract(fraction);
    const pressure = 0.68 + t * 0.32, flash = Math.max(0, t * 5 - 4);
    this.right.set(1, 0, 0).applyQuaternion(camera.quaternion);
    // A piece behind a wall stays dark until the closing ring is inside it (r <= limit, exactly).
    const ringRadius = this.diameter ? this.radius * fraction : 0;
    if (this.diameter) this.runs(ringRadius); else this.runSpan.fill(0, 0, this.pieces);
    // An edge is "full" when a ring's whole edge is live in an unbounded run: those pair up into two-edge segments.
    // Anything a wall clips (and every lane) is drawn piece by piece, exactly on its live part.
    // (The Empress publishes 96 rays: every edge is split in two pieces, so an edge is whole when its live pieces in an
    // unbounded run cover it end to end.)
    this.fullEdge.fill(0, 0, this.edges); this.edgeCover.fill(0, 0, this.edges);
    for (let j = 0; j < this.pieces; j++) {
      if (!this.diameter || !(ringRadius <= this.pieceLimit[j]) || this.runSpan[j] !== 0) continue;
      this.edgeCover[this.pieceEdge[j]] += this.pieceT1[j] - this.pieceT0[j];
    }
    for (let i = 0; i < this.edges; i++) if (this.edgeCover[i] > 1 - 1e-9) this.fullEdge[i] = 1;
    // The strokes: the ink base, the vermilion wash and the accent, each segment drawn with an untapered stroke body
    // so segments end to end read as one long stroke; a stroke's head and tail with the tapered brush.
    for (let j = 0; j < this.pieces; j++) {
      if (!(ringRadius <= this.pieceLimit[j])) continue;
      const i = this.pieceEdge[j], prev = (i + this.edges - 1) % this.edges, next = (i + 1) % this.edges;
      const full = this.fullEdge[i] === 1;
      if (full && this.pieceT0[j] > 1e-9) continue; // a whole edge is drawn once, at its first piece
      if (full && i % 2 === 1 && this.fullEdge[prev]) continue; // drawn with its pair
      const pair = full && i % 2 === 0 && next !== 0 && this.fullEdge[next] === 1;
      this.clipStart = this.runStart[j]; this.clipSpan = this.runSpan[j];
      const t0 = this.pieceT0[j], t1 = this.pieceT1[j];
      const a = this.points[i], b = this.points[pair ? (i + 2) % this.edges : next];
      const axis = this.along.subVectors(b, a), chord = axis.length();
      if (chord < 1e-6) continue;
      axis.normalize();
      let len: number;
      if (pair) {
        // Centred on the true circle at the shared vertex's angle (not on the chord, not outside it).
        this.p.copy(this.centre).addScaledVector(this.spoke[next], fraction); this.p.y = this.points[next].y;
        this.normal.copy(this.normals[next]); len = chord;
      } else {
        this.p.lerpVectors(a, b, (t0 + t1) / 2); this.normal.addVectors(this.normals[i], this.normals[next]);
        len = full ? chord : chord * (t1 - t0);
        if (full) this.p.lerpVectors(a, b, 0.5);
      }
      this.across.crossVectors(this.normal, axis).normalize();
      this.normal.crossVectors(axis, this.across);
      const last = pair ? next : i;
      const order = Math.min(i, this.edges - i - 1) * 2 / this.edges;
      const lit = this.diameter ? 1 : T.MathUtils.smoothstep(t + 0.05, order, order + 0.08);
      // The damage test is in XZ. Preserve that width on sloping ground.
      const band = this.diameter / Math.max(0.1, Math.hypot(this.across.x, this.across.z));
      // The brush's pressure along its stroke: tapered head and tail, full in the middle; a dry split at the tail.
      const u = (this.strokeU[i] + this.strokeU[last]) / 2, press = Math.sin(Math.PI * (0.06 + 0.88 * u)) ** 0.7;
      const head = (this.strokeHead[i] === 1 || (pair && this.strokeHead[next] === 1)) && (full || t0 < 1e-9), tail = this.strokeU[last] > 1 - 0.6 / this.strokeLen[last];
      const span = len * 1.06 / 1.48;
      // The ink base: continuous and full width, so where it burns always reads.
      this.edge(stamps, span, band ? band + 0.14 : 0.55 * pressure, soot, 1, Stamp.Stroke);
      this.p.y += 0.009;
      // The vermilion wash: one loaded stroke, its width and load following the pressure; tapered at head and tail.
      // (A lane in its warning: a lighter wash than when lit — its ignition reads at a glance.)
      this.edge(stamps, head || tail ? span * 1.1 : span, (band || 0.23 + 0.13 * lit) * (0.55 + 0.45 * press), red,
        (0.55 + 0.45 * press) * (tail ? 0.6 : 1) * (band ? 1 : 0.7 + 0.3 * lit), head || tail ? Stamp.Brush : Stamp.Stroke);
      if (head && (band || lit > 0.3)) {
        // Where a stroke is laid down, its wash bleeds into the floor.
        this.m.makeBasis(this.along, this.across, this.normal).scale(this.scale.set(len * 0.9, (band || 0.4) * 1.35, 1)).setPosition(this.p);
        this.add(stamps, red, 0.42, Stamp.Spill, Math.hypot(len * 0.9, (band || 0.4) * 1.35) / 2);
      }
      if (lit) {
        // A thin lighter-cinnabar accent exactly on the damage band, continuous round the whole boundary.
        this.p.y += 0.009;
        this.edge(stamps, span, band ? 0.16 + 0.22 * flash : (0.11 + 0.16 * flash) * lit, heat, 1, Stamp.Stroke);
      }
    }
    // Flame flicks rising off the strokes (one or two per stroke, not a fence): ink-edged, leaning along the ring,
    // varied in height; a lane's only once it is lit (its warning is the bands alone).
    for (let j = 0; j < this.pieces; j++) {
      if (!(ringRadius <= this.pieceLimit[j])) continue;
      const i = this.pieceEdge[j], kind = this.flick[i];
      if (!kind || this.submerged[i]) continue;
      const order = Math.min(i, this.edges - i - 1) * 2 / this.edges;
      const lit = this.diameter ? 1 : T.MathUtils.smoothstep(t + 0.05, order, order + 0.08);
      if (lit <= 0.3) continue;
      this.clipStart = this.runStart[j]; this.clipSpan = this.runSpan[j];
      const t0 = this.pieceT0[j], t1 = this.pieceT1[j], next = (i + 1) % this.edges;
      const a = this.points[i], b = this.points[next], axis = this.along.subVectors(b, a).normalize();
      this.p.lerpVectors(a, b, (t0 + t1) / 2); this.p.y += 0.03;
      const roll = -1.05 * axis.dot(this.right) + 0.12 * (hash(i) - 0.5);
      this.q.copy(camera.quaternion).multiply(this.roll.setFromAxisAngle(z, roll));
      if (kind === 1) {
        const h = (0.5 + 0.4 * hash(i + 7) + 0.1 * Math.sin(13 * i - t * 17)) * (0.75 + 0.25 * lit) * (1 + 0.3 * flash);
        this.p.y += h * 0.42;
        this.m.compose(this.p, this.q, this.scale.set(0.34, h * 1.1, 1));
        this.add(stamps, soot, 0.9, Stamp.Rise, Math.hypot(0.34, h * 1.1) / 2);
        this.m.compose(this.p, this.q, this.scale.set(0.24, h, 1));
        this.add(stamps, cinnabar, 0.82, Stamp.Rise, Math.hypot(0.24, h) / 2);
      } else {
        const h = (0.26 + 0.18 * hash(i + 3)) * (0.75 + 0.25 * lit);
        this.p.y += h * 0.42;
        this.q.multiply(this.roll.setFromAxisAngle(z, 0.25));
        this.m.compose(this.p, this.q, this.scale.set(0.14, h, 1));
        this.add(stamps, soot, 0.8, Stamp.Rise, Math.hypot(0.14, h) / 2);
      }
    }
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
      this.flick[i + Math.floor(len * 0.35)] = 1;
      if (len >= 5) this.flick[i + Math.floor(len * 0.78)] = 2;
      i += len;
    }
  }

  private edge(stamps: Batch, len: number, width: number, color: T.Color, alpha = 1, tile: Stamp = Stamp.Brush) {
    this.m.makeBasis(this.along, this.across, this.normal).scale(this.scale.set(len * 1.48, width, 1)).setPosition(this.p);
    this.add(stamps, color, alpha, tile, Math.hypot(len * 1.48, width) / 2);
  }
  /** Add a stamp with this piece's clip: a ring's wall wedge, or — on a flat-ended line — the end plane its painted
   *  extent (`reach` from its centre) could cross, so no pixel lies past either end. */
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
    stamps.addClipped(this.m, color, alpha, tile, x, z, start, span);
  }
}
