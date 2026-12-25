import * as T from 'three';
import type { LowFire } from './lowFire';
import type { FireDeck } from './fireDeck';
import type { Flame } from './sorcerer';
import type { GameEvents, GroundSampler } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { Batch, ROUND, Stamp } from './ink';

// An enemy's fire on the ground: her ring, her line, the Shogun's. The user: "remove this from all enemies, I dont like it aesthetically"
// (painted ground), then of this: "Feels right, do the others like this", "yes this looks great", with one wish: "if the whole area is going
// to be flamed, then the little warning flames should appear". So nothing is outlined, filled or banded. Until it can hurt, small flames
// and embers stand wherever it will burn, and nowhere else, lighting the stone under them; then it burns there (lowFire.ts), at most as high
// as it hurts. No flame means safe: none past the edge, behind a wall or over deep water.
/** How high over the ground (m) a fire looks past cover: hers and her ring's; the Shogun's line's. As mechanics tests it: `lineOfSight` in empress.ts
 *  and master.ts. */
const HIGH_COVER = 1, LOW_COVER = 0.5;
const soot = new T.Color('#240f17'), steam = new T.Color('#e9e4da');

/** Water deeper than this (m) puts the Empress's fire out (`empress.ts`: no fire damage there). */
const WET_VETO = 0.05;
/** Her fire lies on ground from this far below its own base to this far above it (m; `lowFire` in empress.ts): nothing off that slab burns. */
const SLAB_BELOW = 0.6, SLAB_ABOVE = 1.8;
/** Seconds a dropped warning (its cast broken in its windup: it never lights) takes to fade out, harmless. */
export const WARN_FADE = 0.3;
/** Seconds an armed tell is drawn lit at the least (her lane's tell ends the instant it lights). */
export const LIT_FLARE = 0.2;
/** How far past its published half-width her fire is drawn. None: the drawn band IS the published one (± halfWidth);
 *  the mechanics' extra 0.3 m is a body's radius — a body touching the drawn band is hit (the Lead's ruling). Nothing
 *  lit lies outside it. */
export const FIRE_GRACE = 0;
/** Embers per metre (at the start of the warning, and at its end), and how high they rise (m). */
const EMBERS: [number, number] = [9, 11], EMBER_RISE = 0.9;
const fireInk = new T.Color('#1d1214');
const WARM = { spark: new T.Color('#ffb340'), glow: new T.Color('#ff7a2a'), haze: new T.Color('#e08a4a'), light: new T.Color('#ff8a1c'), lightDeep: new T.Color('#e8480a'), /** how strong its light on the ground is, and how large its small flames are */ lit: 1, large: 1 };
/** The same, of a sorcerer's fire: its small flames and its light on the ground are his colours too. */
const huesOf = (f: Flame): typeof WARM => ({ spark: f.small, glow: f.spark, haze: f.edge, light: f.edge, lightDeep: f.edge, lit: 0.42, large: 1.35 });
/** A fixed hash in [0, 1) (no allocation, no Rng). */
const hash = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const up = new T.Vector3(0, 1, 0);
const maxEdges = 48, radialSteps = 16, quarterCap = 5;
/** Most samples of the cover along one side of a lane. */
const SIDE = 100;
/** The most samples along a lane, and those across it. */
const GRID_U = 97, GRID_V = 9;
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
  /** A sorcerer's fire: his colours (the Empress's and the Shogun's without). */
  private flameTint?: Flame; private hue = WARM;
  /** A sorcerer's fire warns with its small flames alone: nothing is laid on the ground before it burns (the user wants no painted ground). */
  private unlit = false;
  owner = -1;
  remaining = 0;
  private duration = 0;
  private endTime?: number;
  private edges = 0;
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
  /** Per edge, this frame: the nearest wall limit over its live pieces (a ring's band never paints past it). */
  /** The shortest and the longest of the stretches of one edge that burn. */
  private edgeLim = new Float64Array(maxEdges); private edgeTop = new Float64Array(maxEdges);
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
  private diameter = 0; /** How far out a ring's ground is sampled: to the outer edge of its band (m). */ private wide = 1;
  private radius = 0;
  // The boundary as pieces in angular order, split where the wall limit changes: piece j covers
  // t ∈ [t0, t1] of edge `edge` and is live while the ring's radius <= limit. Built at release;
  // capacity grows only when a release brings more rays than any before.
  private pieces = 0;
  private pieceEdge = new Int32Array(2 * maxEdges);
  private pieceT0 = new Float64Array(2 * maxEdges);
  private pieceT1 = new Float64Array(2 * maxEdges);
  /** How far out it burns there, and up to which radius the ring's middle still hurts there. */
  private pieceLimit = new Float64Array(2 * maxEdges); private pieceUntil = new Float64Array(2 * maxEdges);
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
  private spoke = vectors(maxEdges);
  private p = new T.Vector3(); private along = new T.Vector3();
  private across = new T.Vector3(); private normal = new T.Vector3(); private centreNormal = new T.Vector3();
  private scale = new T.Vector3(); private m = new T.Matrix4();
  private right = new T.Vector3();
  /** The way out of the danger at a stroke (XZ, unit), the stroke's place on the true edge, and a scratch colour. */
  private out = new T.Vector3(); private base = new T.Vector3(); private tint = new T.Color();
  /** A lane's half width and its segment count along one side (for its warning's seep and embers). */
  private laneHalf = 0; private laneSteps = 0;
  // A flat-ended line's two end planes (XZ): its ends, its direction and length. Every stamp that could paint past
  // one is clipped to it per pixel, so nothing lies beyond either end.
  // THE GROUND IT STANDS ON, sampled once as the warning starts (a lane again if a wall has clipped it as it lights): a lane as a grid, a ring
  // along its spokes. Every flame takes its own height from here, and whether that spot burns at all.
  private deck: FireDeck;
  private sampler?: GroundSampler; private surface?: (x: number, z: number) => number; private clearTo?: (from: Vec3, to: Vec3) => number;
  private baseY = 0; private laneY = new Float32Array(GRID_U * GRID_V); private laneCode = new Uint8Array(GRID_U * GRID_V); private gridSteps = 1; private gridLen = 1; private gridFrom = 0;
  /** What the last `probe` or `floor` found: the height it would stand at, and (after a probe) the normal there. */
  private fy = 0; private fn = new T.Vector3(0, 1, 0);
  /** This very spot: 0 it burns; 2 deep water; 3 off her fire's slab. (The Shogun's fire knows neither limit.) */
  private probe(x: number, z: number) {
    // Do not interpolate the deck lip into a slope down to the valley.
    // Actual flame positions are clipped to the footprint in floor().
    if (this.deck) { this.fy = this.deck.y; this.fn.copy(up); return 0; }
    const g = this.sampler?.(x, z, this.baseY), ground = g?.y ?? this.baseY, s = this.surface ? this.surface(x, z) : NaN, wet = s > ground;
    this.fy = wet ? s : ground; this.fn.copy(wet ? up : g?.normal ?? up);
    return this.flatEnds ? 0 : s - ground > WET_VETO ? 2 : ground < this.baseY - SLAB_BELOW || ground > this.baseY + SLAB_ABOVE ? 3 : 0;
  }
  /** Whether it burns at this spot; its height into `fy`. Between samples that agree it is the plane through them; where they do not (a bank, a
   *  step, a kerb) the spot itself is asked. */
  private floor(x: number, z: number) {
    if (this.deck) { this.fy = this.deck.height(x, z); return Number.isFinite(this.fy); }
    let h00: number, h10: number, h01: number, h11: number, c0: number, same: boolean, wet: boolean, fu: number, fv: number, du: number, dv: number;
    if (this.diameter) {
      const dx = x - this.centre.x, dz = z - this.centre.z, r = Math.hypot(dx, dz), wedge = Math.PI * 2 / this.edges, turn = (Math.atan2(dz, dx) + Math.PI * 2) % (Math.PI * 2) / wedge, f = Math.min(r / this.wide, 1) * radialSteps;
      const e = Math.floor(turn) % this.edges, n = (e + 1) % this.edges, i = Math.min(radialSteps - 1, Math.floor(f)), a = e * (radialSteps + 1) + i, b = n * (radialSteps + 1) + i, y = this.profiles, c = this.wetSteps;
      fu = f - i; fv = turn - Math.floor(turn); du = this.wide / radialSteps; dv = Math.max(0.05, r * wedge); h00 = y[4 * a]; h10 = y[4 * a + 4]; h01 = y[4 * b]; h11 = y[4 * b + 4]; c0 = c[a]; same = c0 === c[a + 1] && c0 === c[b] && c0 === c[b + 1]; wet = c0 === 2 || c[a + 1] === 2 || c[b] === 2 || c[b + 1] === 2;
    } else {
      const dx = x - this.endA.x, dz = z - this.endA.z; if (this.sided) { const along = dx * this.lineDir.x + dz * this.lineDir.z, off = dz * this.lineDir.x - dx * this.lineDir.z; if (along >= 0 && along <= this.lineLength && Math.abs(off) > this.laneHalf * this.sideAt(along, off > 0) + 0.005) return false; }
      const u = T.MathUtils.clamp((dx * this.lineDir.x + dz * this.lineDir.z - this.gridFrom) / this.gridLen, 0, 1) * this.gridSteps, v = T.MathUtils.clamp((dz * this.lineDir.x - dx * this.lineDir.z) / this.laneHalf * 0.5 + 0.5, 0, 1) * (GRID_V - 1);
      const i = Math.min(this.gridSteps - 1, Math.floor(u)), j = Math.min(GRID_V - 2, Math.floor(v)), a = i * GRID_V + j, y = this.laneY, c = this.laneCode;
      fu = u - i; fv = v - j; du = this.gridLen / this.gridSteps; dv = 2 * this.laneHalf / (GRID_V - 1); h00 = y[a]; h10 = y[a + GRID_V]; h01 = y[a + 1]; h11 = y[a + GRID_V + 1]; c0 = c[a]; same = c0 === c[a + GRID_V] && c0 === c[a + 1] && c0 === c[a + GRID_V + 1]; wet = c0 === 2 || c[a + GRID_V] === 2 || c[a + 1] === 2 || c[a + GRID_V + 1] === 2;
    }
    if ((!same && wet) || Math.abs(h00 + h11 - h10 - h01) > 0.1 || Math.max(Math.abs(h10 - h00), Math.abs(h11 - h01)) > 0.9 * du + 0.04 || Math.max(Math.abs(h01 - h00), Math.abs(h11 - h10)) > 0.9 * dv + 0.04) return this.probe(x, z) === 0;
    this.fy = (h00 * (1 - fu) + h10 * fu) * (1 - fv) + (h01 * (1 - fu) + h11 * fu) * fv; return same ? c0 === 0 : this.fy >= this.baseY - SLAB_BELOW && this.fy <= this.baseY + SLAB_ABOVE;
  }
  private flatEnds = false; private endA = new T.Vector3(); private lineDir = new T.Vector3(); private lineLength = 0;

  /** `flat`: a line whose damage is the strip between its ends and no further (the Shogun master's, clipped at the
   *  first wall or pillar): drawn with flat ends, so nothing paints past the clipped point. Without it a line keeps its
   *  rounded caps (the Empress's lane burns everything within its half-width of the segment, ends included). */
  start(e: GroundTell, sample?: GroundSampler, flat = false, water?: (x: number, z: number) => number, clearTo?: (from: Vec3, to: Vec3) => number, tint?: Flame, deck?: FireDeck) {
    this.deck = deck;
    const { a, b, radius = 0, halfWidth = 0 } = e;
    if (!(e.duration > 0)) return;
    this.hurtHeight = e.hurtHeight !== undefined && e.hurtHeight > 0 ? e.hurtHeight : Infinity;
    this.drawn = 0; this.sampler = sample; this.surface = water; this.clearTo = clearTo; this.baseY = a.y; this.flatEnds = false; if (this.flameTint !== tint) { this.flameTint = tint; this.hue = tint ? huesOf(tint) : WARM; }
    if (e.kind === 'fireRing') {
      if (!(radius > 0)) return;
      this.edges = maxEdges; this.centre.copy(a); this.radius = radius;
      this.diameter = halfWidth > 0 ? 2 * (halfWidth + FIRE_GRACE) : 0.36; this.wide = radius + this.diameter / 2;
      this.clip(this.published = e.reach);
      const middle = this.probe(a.x, a.z), centreY = this.fy; this.centreNormal.copy(this.fn);
      for (let i = 0; i < this.edges; i++) {
        const angle = i * Math.PI * 2 / this.edges;
        const spoke = this.spoke[i].set(radius * Math.cos(angle), 0, radius * Math.sin(angle));
        for (let step = 0; step <= radialSteps; step++) {
          const p = this.p.copy(a).addScaledVector(spoke, step / radialSteps * this.wide / radius);
          const j = (i * (radialSteps + 1) + step) * 4;
          const k = i * (radialSteps + 1) + step;
          if (!step) { this.profiles[j] = centreY; this.centreNormal.toArray(this.profiles, j + 1); this.wetSteps[k] = middle; continue; }
          this.wetSteps[k] = this.probe(p.x, p.z); this.profiles[j] = this.fy; this.fn.toArray(this.profiles, j + 1);
        }
      }
    } else {
      if (!b || !(halfWidth > 0)) return;
      // Her lane is drawn to where it hurts (halfWidth + 0.3, ends included); the Shogun's to exactly its half-width.
      this.laneHalf = halfWidth + (flat ? 0 : FIRE_GRACE); this.flatEnds = flat; if (!this.lane(a, b)) return;
    }
    // Its warning phase (the ruled `dangerStart`): the first part of `duration`, before it can hurt.
    const ds = Math.min(Math.max(0, e.dangerStart ?? 0), e.duration); // lit at dangerStart exactly ("what is drawn lit is what hurts")
    this.armed = e.dangerStart !== undefined; this.warnFor = ds;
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

  /** Lay a lane from `a` to `b` (`again`: clipped by a wall as it lights; however short, it still burns round its start). */
  private lane(a: Vec3, b: Vec3, again = false) {
    const dir = this.along.subVectors(b, a).setY(0), flat = this.flatEnds, edgeHalf = this.laneHalf; let length = dir.length();
    // (cast right at the edge of her court it has no length, and hurts round that spot all the same)
    if (length < 0.05) { if (again) dir.copy(this.lineDir); else if (length < 0.001) dir.set(1, 0, 0); else dir.normalize(); length = 0.05; } else dir.normalize();
    this.diameter = 0; const from = this.endA.set(a.x, a.y, a.z), to = this.base.copy(from).addScaledVector(dir, length); to.y = again ? a.y : b.y; this.lineDir.copy(dir); this.lineLength = length;
    const side = this.across.crossVectors(dir, up);
    const n = Math.min(maxEdges / 2 - 2 * quarterCap, Math.max(2, Math.ceil(length / 1.15))), half = n + 2 * quarterCap;
    this.laneSteps = n; this.edges = 2 * half;
    // Each path starts at a cap tip, turns through 90°, follows the lane and turns another 90°. The return path is its reflection.
    for (let i = 0; i < quarterCap; i++) {
      const angle = i * Math.PI / (2 * quarterCap), x = flat ? 0 : edgeHalf * Math.cos(angle), z = edgeHalf * Math.sin(angle);
      this.points[i].copy(from).addScaledVector(dir, -x).addScaledVector(side, z);
      this.points[(this.edges - i) % this.edges].copy(from).addScaledVector(dir, -x).addScaledVector(side, -z);
      this.points[half - i].copy(to).addScaledVector(dir, x).addScaledVector(side, z);
      this.points[half + i].copy(to).addScaledVector(dir, x).addScaledVector(side, -z);
    }
    for (let i = 0; i <= n; i++) {
      const j = quarterCap + i;
      this.points[j].lerpVectors(from, to, i / n).addScaledVector(side, edgeHalf);
      this.points[this.edges - j].lerpVectors(from, to, i / n).addScaledVector(side, -edgeHalf);
    }
    for (let i = 0; i < this.edges; i++) { const p = this.points[i]; this.deep[i] = this.probe(p.x, p.z) === 2 ? 1 : 0; p.y = this.fy + 0.064; this.normals[i].copy(this.fn); }
    // Steam rises along an edge only where deep water puts it out end to end. (The Shogun's pulse has no wet veto: it stays burning.)
    for (let i = 0; i < this.edges; i++) this.quench[i] = this.deep[i] && this.deep[(i + 1) % this.edges] ? 1 : 0;
    this.clip();
    const cap = flat ? 0 : edgeHalf; this.gridFrom = -cap; this.gridLen = length + 2 * cap; this.gridSteps = Math.min(GRID_U - 1, Math.max(2, Math.ceil(this.gridLen / 0.35)));
    for (let i = 0; i <= this.gridSteps; i++) for (let j = 0; j < GRID_V; j++) {
      const u = this.gridFrom + this.gridLen * i / this.gridSteps, v = edgeHalf * (2 * j / (GRID_V - 1) - 1), k = i * GRID_V + j;
      this.laneCode[k] = this.probe(from.x + dir.x * u - dir.z * v, from.z + dir.z * u + dir.x * v); this.laneY[k] = this.fy;
    }
    this.shelters(); return true;
  }
  private side = new Float64Array(2 * SIDE + 2).fill(1); private sideSteps = 2; private sided = false;
  /** How far (0..1 of its half width) a lane burns to one side, `u` m along it: the longer of the two samples round it (better a flame too many). */
  private sideAt(u: number, plus: boolean) {
    if (!this.sided) return 1; const f = T.MathUtils.clamp(u / this.lineLength, 0, 1) * this.sideSteps, k = Math.floor(f), q = plus ? 1 : 0; return Math.max(this.side[2 * k + q], this.side[2 * Math.min(this.sideSteps, k + 1) + q]);
  }
  /** How much of the way (0..1) from (`x`, `y`, `z`) to (`X`, `Y`, `Z`), both on the ground, is clear to anybody it can hurt: `eye` m over his feet, and
   *  they stand on the ground or as high over it as it still hurts (in a jump, on something low). So a low wall shelters nobody for certain: asked at
   *  the lowest and at the highest, and level at the highest, for the nearer he is behind it the steeper he is seen over it. Better a flame too
   *  many in the shadow of something low than a hit without one. */
  private way(x: number, y: number, z: number, X: number, Y: number, Z: number, eye: number) {
    const top = eye + Math.min(this.hurtHeight, SLAB_ABOVE), low = this.clearTo!({ x, y: y + eye, z }, { x: X, y: Y + eye, z: Z }); if (low >= 1) return 1;
    const high = this.clearTo!({ x, y: y + eye, z }, { x: X, y: Y + top, z: Z }); if (high >= 1) return 1;
    return Math.max(low, high, this.clearTo!({ x, y: y + top, z }, { x: X, y: Y + top, z: Z }));
  }
  /** How far from its middle it burns towards each edge (0..1): a wall alongside shelters what is behind it, by the very line of sight that
   *  spares him (`lightLine` in empress.ts; the line's `clear` in master.ts). */
  private shelters() {
    const { endA: a, lineDir: dir } = this, n = this.sideSteps = Math.min(SIDE, Math.max(2, Math.ceil(this.lineLength / 0.3))); this.sided = false;
    // Along both its sides, every 0.3 m: a pillar beside a long lane shelters what is behind it, not two metres of its edge.
    for (let k = 0; k <= n; k++) {
      const u = this.lineLength * k / n, x = a.x + dir.x * u, z = a.z + dir.z * u; let y = a.y; if (!this.flatEnds) { this.probe(x, z); y = this.fy; }
      for (let q = 0; q < 2; q++) {
        const v = q ? this.laneHalf : -this.laneHalf, X = x - dir.z * v, Z = z + dir.x * v; this.probe(X, Z);
        const open = this.side[2 * k + q] = this.clearTo ? this.way(x, y, z, X, this.fy, Z, this.flatEnds ? LOW_COVER : HIGH_COVER) : 1; if (open < 1) this.sided = true;
      }
    }
    for (let i = 0; i < this.edges; i++) {
      const p = this.points[i], u = Math.min(this.lineLength, Math.max(0, (p.x - a.x) * dir.x + (p.z - a.z) * dir.z)), x = a.x + dir.x * u, z = a.z + dir.z * u; if (!this.clearTo) { this.open[i] = 1; continue; }
      // (hers looks at chest height over the ground at both ends; the Shogun's low, from his line's own height: a wall that shelters him from one may not from the other)
      if (this.flatEnds) { this.open[i] = this.way(x, a.y, z, p.x, p.y - 0.064, p.z, LOW_COVER); continue; }
      this.probe(x, z); this.open[i] = this.way(x, this.fy, z, p.x, p.y - 0.064, p.z, HIGH_COVER);
    }
  }

  /** A ring whose owner's damage asks for cover as it stands (the Empress's), as it lights: what has closed since her release shelters too; what
   *  has opened never widens it. Lengths alone (the captain): each direction burns as far as the longest of the three, its own and its two
   *  neighbours'. So a post cuts nothing away beside it, behind a broad wall all three end at the wall, and it errs by one direction at most, to
   *  the side of more fire. Between two that are both cut short seven more are measured: a slit there is as long as it is (12 cm at 7.85 m was missed with two). */
  private recover() {
    if (!this.clearTo) return;
    const was = this.published, given = !!was && was.length >= 4, n = given ? was!.length : 96, step = Math.PI * 2 / n, c = this.centre, raw = this.found, now = this.cover; raw.length = now.length = n;
    const far = (k: number) => { const r = given ? was![k % n] : Infinity; return Math.min(this.radius + this.diameter, Number.isFinite(r) && r >= 0 ? r : Infinity); };
    /** How far out it is clear at angle `a`, `r` m at most. */
    const clear = (a: number, r: number) => { const x = c.x + r * Math.cos(a), z = c.z + r * Math.sin(a); this.probe(x, z); return this.way(c.x, c.y, c.z, x, this.fy, z, HIGH_COVER) * r; };
    let cut = false; for (let k = 0; k < n; k++) { raw[k] = clear(k * step, far(k)); cut ||= raw[k] < far(k) - 1e-3; }
    if (!cut) return;
    for (let k = 0; k < n; k++) now[k] = Math.max(raw[(k + n - 1) % n], raw[k], raw[(k + 1) % n]);
    for (let k = 0; k < n; k++) {
      const q = (k + 1) % n, r = Math.min(far(k), far(q)); if (raw[k] >= r - 1e-3 || raw[q] >= r - 1e-3) continue;
      let between = 0; for (let i = 1; i < 8; i++) between = Math.max(between, clear((k + i / 8) * step, r)); now[k] = Math.max(now[k], between); now[q] = Math.max(now[q], between);
    }
    this.clip(now, was);
  }
  private published?: readonly number[]; private readonly found: number[] = []; private readonly cover: number[] = [];
  /** Split the ring at the mechanics' rays (#131): strictly between rays k and k + 1 the ring is
   * live only while r <= min(reach[k], reach[k + 1]), and exactly on a ray while r <= reach[k].
   * Each edge is cut where that limit changes. Once per release, never per frame.
   *  `until`: the reach she published, where `reach` is the cover as it stands now. She hurts while the ring's middle is within that, and the
   *  whole width of its band does: so where a wall stands close behind him the band burns up to the wall before its middle is through it. */
  private clip(reach?: readonly number[], until = reach) {
    this.pieces = 0;
    const n = reach?.length ?? 0, rays = this.diameter && reach && n >= 4 ? n : 0;
    if (this.pieceT0.length < this.edges + rays) {
      const size = this.edges + rays + maxEdges;
      this.pieceEdge = new Int32Array(size); this.pieceT0 = new Float64Array(size);
      this.pieceT1 = new Float64Array(size); this.pieceLimit = new Float64Array(size); this.pieceUntil = new Float64Array(size);
      this.pieceA0 = new Float64Array(size); this.pieceA1 = new Float64Array(size);
      this.runStart = new Float64Array(size); this.runSpan = new Float64Array(size);
    }
    const at = (of: readonly number[] | undefined, k: number) => { const r = of?.[k % rays] ?? Infinity; return Number.isFinite(r) && r >= 0 ? r : Infinity; }, both = (of: readonly number[] | undefined, k: number) => Math.min(at(of, k), at(of, k + 1));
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
        this.piece(i, chord(from - a0, wedge), chord(to - a0, wedge), both(reach, k), from, to, both(until, k));
      }
    }
    this.edgeMin.fill(Infinity, 0, this.edges);
    for (let j = 0; j < this.pieces; j++) this.edgeMin[this.pieceEdge[j]] = Math.min(this.edgeMin[this.pieceEdge[j]], this.pieceLimit[j]);
    this.pieceFirst.fill(-1); for (let j = 0; j < this.pieces; j++) if (this.pieceFirst[this.pieceEdge[j]] < 0) this.pieceFirst[this.pieceEdge[j]] = j;
  }
  private piece(edge: number, t0: number, t1: number, limit: number, a0: number, a1: number, until = limit) {
    const j = this.pieces - 1;
    if (j >= 0 && this.pieceEdge[j] === edge && this.pieceLimit[j] === limit && this.pieceUntil[j] === until + 0.1) { this.pieceT1[j] = t1; this.pieceA1[j] = a1; return; }
    const k = this.pieces++;
    this.pieceEdge[k] = edge; this.pieceT0[k] = t0; this.pieceT1[k] = t1; this.pieceLimit[k] = limit; this.pieceUntil[k] = until + 0.1; // (about a step sooner: her damage and this turn over on the same step, and it must not lose by a rounding)
    this.pieceA0[k] = a0; this.pieceA1[k] = a1;
  }
  /** Per frame: the angular span of each live run between dark pieces (span 0: unbounded). */
  private runs(ringRadius: number) {
    let dark = -1;
    for (let j = 0; j < this.pieces; j++) if (!(ringRadius <= this.pieceUntil[j])) { dark = j; break; }
    if (dark < 0) { this.runSpan.fill(0, 0, this.pieces); this.runStart.fill(0, 0, this.pieces); return; }
    let first = -1;
    for (let k = 1; k <= this.pieces; k++) {
      const j = (dark + k) % this.pieces, live = k < this.pieces && ringRadius <= this.pieceUntil[j];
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
    const at = fraction * radialSteps * this.radius / this.wide, step = Math.min(radialSteps - 1, Math.floor(at)), mix = at - step, data = this.profiles;
    for (let i = 0; i < this.edges; i++) {
      const j = (i * (radialSteps + 1) + step) * 4;
      const p = this.points[i].copy(this.centre).addScaledVector(this.spoke[i], fraction * radialCorrection);
      p.y = T.MathUtils.lerp(data[j], data[j + 4], mix) + 0.064;
      this.normals[i].fromArray(data, j + 1).lerp(this.normal.fromArray(data, j + 5), mix);
      const k = i * (radialSteps + 1) + step;
      this.deep[i] = this.wetSteps[k] === 2 && this.wetSteps[k + 1] === 2 ? 1 : 0;
    }
    // An edge is quenched only when it lies over deep water end to end (by a bank it still burns: never shown safe
    // where it can hurt).
    for (let i = 0; i < this.edges; i++) this.quench[i] = this.deep[i] && this.deep[(i + 1) % this.edges] ? 1 : 0;
  }

  /** Lit at `time` with a published warning phase (`dangerStart`): past its warning, so it may have hurt on a step of
   *  this frame. (A tell published without one cannot say when it hurts: never counted lit here.) */
  litAt(time: number) { return this.remaining > 0 && this.armed && !(this.endDone && time > this.struck) && !this.warningAt(time); }
  /** Whether it is still a warning at `time` (it cannot hurt yet). */
  warningAt(time: number) {
    return this.remaining > 0 && (this.dropAt === this.dropAt || (this.announced && !this.litSeen) || (this.endTime === undefined ? this.warnLeft > 0 : time < this.warnUntil));
  }
  /** Its owner's `groundTellLit`: it lights now (from the next frame), whatever any clock says, and its contraction and
   *  burn start from this event (until it, its whole warning footprint holds). Ignored once dropped. */
  /** Its owner's `groundTellEnd`: it can no longer hurt. Drawn on this frame (the one carrying that last step), gone after. */
  ended() { if (this.announced && this.litSeen) this.endSeen = true; }
  /** `a`, `b`: a line's ends as it really lights, clipped again on that tick; walls beside it are measured again in any case. */
  /** `live`: its owner's damage asks for cover as it stands on each step, so a ring of his is clipped again now. Without it the whole published ring
   *  burns, as it does for the sorcerer, who hurts by its published reach alone. */
  lit(time: number, a?: Vec3, b?: Vec3, live = false) {
    if (!this.announced || this.litSeen || this.dropAt === this.dropAt) return;
    this.litSeen = true;
    if (!this.diameter) {
      const far = this.lineLength; if (a && b && (Math.hypot(a.x - this.endA.x, a.z - this.endA.z) > 0.01 || Math.hypot(b.x - this.endA.x - this.lineDir.x * far, b.z - this.endA.z - this.lineDir.z * far) > 0.01)) this.lane(a, b, true); else this.shelters();
    } else if (live) this.recover();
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

  draw(time: number, simDt: number, camera: T.PerspectiveCamera, stamps: Batch) { this.asked = 0; this.paint(time, simDt, camera, stamps); this.tongues(stamps, camera); this.drawn = this.asked; }
  private paint(time: number, simDt: number, camera: T.PerspectiveCamera, stamps: Batch) {
    if (this.endDone) {
      // A line strikes on one step: its flames sink from there into the embers of the patches it leaves (they burn next, in the same place).
      const since = time - this.struck; if (!this.diameter && since >= 0 && since < 0.22) { this.remaining = 1e-9; this.right.set(1, 0, 0).applyQuaternion(camera.quaternion); this.ablaze(stamps, time, since, 0, 1 - since / 0.22); return; }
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
    this.unlit = !!this.flameTint && (warnLeft > 0 || !this.armed);
    const warning = warnLeft > 0, warnK = warning && this.warnFor > 0 ? T.MathUtils.clamp(1 - warnLeft / this.warnFor, 0, 1) : 1;
    // One fraction for both the geometry and the wall cutoff: a ring whose every ray reaches
    // exactly `radius` is live on its first frame (3.2 · 1.6 / 1.6 is not 3.2 in floats).
    const fraction = this.remaining / this.duration, t = 1 - fraction;
    if (this.diameter) this.contract(fraction);
    this.right.set(1, 0, 0).applyQuaternion(camera.quaternion);
    // A piece behind a wall stays dark until the closing ring is inside it (r <= limit, exactly).
    const ringRadius = this.diameter ? this.radius * fraction : 0;
    if (this.diameter) this.runs(ringRadius); else { this.runSpan.fill(0, 0, this.pieces); this.runStart.fill(0, 0, this.pieces); }
    // Each edge's live part this frame: how much of it is live, its live span, and the run (the arc between walls) it
    // lies in (rarely two). An edge is drawn WHOLE, clipped to its run's wedge (the clip is exact at the wall), so a
    // ring a wall clips costs no more than an open one; whole neighbours in one run pair into two-edge segments.
    this.edgeCover.fill(0, 0, this.edges); this.edgeRuns.fill(0, 0, this.edges); this.edgeLim.fill(Infinity, 0, this.edges); this.edgeTop.fill(0, 0, this.edges);
    for (let j = 0; j < this.pieces; j++) {
      if (!(ringRadius <= this.pieceUntil[j])) continue;
      const i = this.pieceEdge[j], t0 = this.pieceT0[j], t1 = this.pieceT1[j];
      this.edgeCover[i] += t1 - t0;
      if (this.pieceLimit[j] < this.edgeLim[i]) this.edgeLim[i] = this.pieceLimit[j]; if (this.pieceLimit[j] > this.edgeTop[i]) this.edgeTop[i] = this.pieceLimit[j];
      const start = this.runStart[j], span = this.runSpan[j], n = this.edgeRuns[i];
      if (n === 0) { this.runA0[i] = start; this.runA1[i] = span; this.edgeLo[i] = t0; this.edgeHi[i] = t1; this.edgeRuns[i] = 1; continue; }
      this.edgeLo[i] = Math.min(this.edgeLo[i], t0); this.edgeHi[i] = Math.max(this.edgeHi[i], t1);
      // A second run only where this piece lies in a DIFFERENT bounded run (unbounded runs are all one).
      if (n === 1 && (span !== this.runA1[i] || (span > 0 && start !== this.runA0[i]))) { this.runB0[i] = start; this.runB1[i] = span; this.edgeRuns[i] = 2; }
    }
    // Until it can hurt: light on the stone, embers and small flames wherever it will burn, and nowhere else. (A tell that never says when
    // it can hurt is all warning.) Then it burns.
    if (warning || !this.armed) this.about(stamps, camera, time, warning ? warnK : t);
    else this.ablaze(stamps, time, t * this.duration, ringRadius);
    this.steaming(stamps, camera, time);
  }
  /** About to burn here (`k` 0..1: how near it is). */
  private about(stamps: Batch, camera: T.PerspectiveCamera, time: number, k: number) {
    this.aglow(stamps, time, k);
    if (this.diameter) { this.coming(stamps, camera, time, k * this.warnFor); this.inside(stamps, camera, time, k); } else this.rushing(stamps, camera, time, k * this.warnFor);
    for (let i = 0; i < this.edges; i++) {
      const next = (i + 1) % this.edges, a = this.points[i], b = this.points[next], len = this.along.subVectors(b, a).length(); if (len < 1e-6) continue;
      this.along.divideScalar(len); this.base.lerpVectors(a, b, 0.5); this.outward(this.base);
      for (let r = 0; r < this.edgeRuns[i]; r++) {
        this.clipStart = r ? this.runB0[i] : this.runA0[i]; this.clipSpan = r ? this.runB1[i] : this.runA1[i];
        this.rising(stamps, camera, time, i, len, k, this.diameter / 2, this.edgeLim[i] - this.radius - 0.01);
      }
    }
    this.clipStart = 0; this.clipSpan = 0;
  }
  /** Small flames over the ground a ring will sweep as it closes: all of it burns in its turn. Densest towards the edge it starts from; none
   *  behind a wall, none over deep water. */
  private inside(stamps: Batch, camera: T.PerspectiveCamera, time: number, k: number) {
    this.behind(stamps, camera, time, k); const R = this.radius - this.diameter / 2; if (R < 0.3) return;
    const n = Math.round(Math.PI * R * R * (this.flameTint && R < 3 ? 4 : 2.6)), wedge = Math.PI * 2 / this.edges; this.clipStart = 0; this.clipSpan = 0;
    for (let q = 0; q < n; q++) {
      const s = q * 7 + 9100, far = R * ((q + 0.5) / n) ** 0.43, turn = (q * 2.39996 + 0.5 * hash(s)) % (Math.PI * 2), e = Math.min(this.edges - 1, Math.floor(turn / wedge));
      let j = this.pieceFirst[e]; while (j + 1 < this.pieces && this.pieceEdge[j + 1] === e && this.pieceA1[j] <= turn) j++;
      if (j < 0 || far > this.pieceLimit[j] - 0.05) continue;
      this.p.x = this.centre.x + Math.cos(turn) * far; this.p.z = this.centre.z + Math.sin(turn) * far; if (!this.floor(this.p.x, this.p.z)) continue;
      this.p.y = this.fy + 0.045; this.small(stamps, camera, time, s, k);
    }
  }
  /** Where a wall cuts into the width of its outer band, the band's own small flames are dark that way until it has closed inside the wall. But
   *  the ground up to that wall burns in its turn, so small flames stand there too (the sorcerer's reader). */
  private behind(stamps: Batch, camera: T.PerspectiveCamera, time: number, k: number) {
    const from = Math.max(0, this.radius - this.diameter / 2), wide = this.radius * this.radius - from * from, n = Math.round(Math.PI * wide * 5), wedge = Math.PI * 2 / this.edges; this.clipStart = 0; this.clipSpan = 0;
    for (let q = 0; q < n; q++) {
      const s = q * 7 + 14300, turn = (q * 2.39996 + 0.5 * hash(s)) % (Math.PI * 2), e = Math.min(this.edges - 1, Math.floor(turn / wedge));
      let j = this.pieceFirst[e]; while (j + 1 < this.pieces && this.pieceEdge[j + 1] === e && this.pieceA1[j] <= turn) j++;
      if (j < 0 || this.pieceLimit[j] >= this.radius) continue; const to = this.pieceLimit[j] - 0.05; if (to <= from) continue;
      const far = Math.sqrt(from * from + (to * to - from * from) * ((q * 0.7548777) % 1)); // (spread evenly over what the wall leaves of it)
      this.p.x = this.centre.x + Math.cos(turn) * far; this.p.z = this.centre.z + Math.sin(turn) * far; if (!this.floor(this.p.x, this.p.z)) continue;
      this.p.y = this.fy + 0.045; this.small(stamps, camera, time, s, k);
    }
  }
  private pieceFirst = new Int32Array(maxEdges);
  /** Closed in under its own half-width a ring hurts a whole disc, `R` m round its middle, to its last tick: flames all over it, each way as
   *  far as it reaches there. */
  private closed(R: number, tall: number) {
    const n = Math.round(Math.PI * R * R * 7), radius = R - this.diameter / 2; this.clipStart = 0; this.clipSpan = 0;
    for (let q = 0; q < n; q++) {
      const s = q * 11 + 7700, w = 0.3 + 0.34 * hash(s + 4), turn = (q * 2.39996) % (Math.PI * 2), c = Math.cos(turn), sn = Math.sin(turn);
      const far = Math.max(0, (R - 0.04 - 0.47 * w * Math.abs(c * this.right.x + sn * this.right.z)) * Math.sqrt((q + 0.5) / n));
      const x = this.centre.x + c * far, z = this.centre.z + sn * far; if (!this.sector(x, z, radius) || !this.floor(x, z)) continue;
      this.round(c * far, sn * far, R); const h = 1.08 * tall * (0.45 + 0.55 * hash(s + 3)); this.stand(x, z, s, w, h, h * 0.6 * (hash(s + 5) - 0.5));
    }
  }
  // THE REAL FLAME, as lowFire.ts draws it, is wider than its foot and leans as it rises. How far each may be drawn to the camera's left and
  // right before it would leave what burns (m); the shader cuts it there.
  private roomL = 99; private roomR = 99;
  /** It ends `dist` m from here in the (unit, XZ) direction `nx, nz`. */
  private bound(nx: number, nz: number, dist: number) { const k = nx * this.right.x + nz * this.right.z, d = Math.max(0, dist); if (k > 1e-3) this.roomR = Math.min(this.roomR, d / k); else if (k < -1e-3) this.roomL = Math.min(this.roomL, d / -k); }
  /** It ends on a circle of `R` m; the spot lies `dx, dz` from its middle. */
  private round(dx: number, dz: number, R: number) { if (R > 1e6) return; const b = dx * this.right.x + dz * this.right.z, c = b * b - dx * dx - dz * dz + R * R, s = c > 0 ? Math.sqrt(c) : 0; this.roomR = Math.min(this.roomR, Math.max(0, s - b)); this.roomL = Math.min(this.roomL, Math.max(0, s + b)); }
  private stand(x: number, z: number, seed: number, w: number, h: number, lean: number) { if (this.roomL + this.roomR > 0.1) this.low?.add(x, this.fy + 0.05, z, seed, w, h, lean, this.roomL, this.roomR, this.flameTint); }
  /** A lane's room to its two sides (as far as a wall leaves it open there), or round its end. */
  private beside(x: number, z: number) {
    const dx = x - this.endA.x, dz = z - this.endA.z, d = this.lineDir, u = dx * d.x + dz * d.z, v = dz * d.x - dx * d.z, n = this.edges;
    this.bound(-d.z, d.x, this.laneHalf * this.sideAt(u, true) - v); this.bound(d.z, -d.x, this.laneHalf * this.sideAt(u, false) + v);
    if (this.flatEnds || (u >= 0 && u <= this.lineLength)) return;
    // Round its end; where a wall cuts into that, along what the wall leaves of it (its corners as far out as each stays open).
    const e = u < 0 ? 0 : this.lineLength, ex = this.endA.x + d.x * e, ez = this.endA.z + d.z * e, mid = u < 0 ? 0 : n / 2; this.round(x - ex, z - ez, this.laneHalf);
    for (let k = -quarterCap; k < quarterCap; k++) {
      const i = (mid + k + n) % n, j = (i + 1) % n, oi = this.open[i], oj = this.open[j]; if (oi >= 1 && oj >= 1) continue; const p = this.points[i], q = this.points[j];
      const ax = (p.x - ex) * oi, az = (p.z - ez) * oi, bx = (q.x - ex) * oj, bz = (q.z - ez) * oj; let nx = bz - az, nz = ax - bx; const l = Math.hypot(nx, nz); if (l < 1e-6) continue; if (nx * (ax + bx) + nz * (az + bz) < 0) { nx = -nx; nz = -nz; }
      this.bound(nx / l, nz / l, (nx * (ax + ex - x) + nz * (az + ez - z)) / l);
    }
  }
  /** Whether piece `q` lets a ring at `ringRadius` burn `r` m from its middle. (No closure: this is asked for every flame, every frame.) */
  private free(q: number, ringRadius: number, r: number) { return ringRadius <= this.pieceUntil[q] && r <= this.pieceLimit[q] + 1e-6; }
  /** Whether a ring at `ringRadius` burns at this spot, by the walls round it (rays, `clip`); and its room up to the nearest of them. Starts a
   *  flame's room afresh. */
  private sector(x: number, z: number, ringRadius: number) {
    this.roomL = this.roomR = 99; const dx = x - this.centre.x, dz = z - this.centre.z, r = Math.hypot(dx, dz), turn = (Math.atan2(dz, dx) + Math.PI * 2) % (Math.PI * 2), e = Math.min(this.edges - 1, Math.floor(turn * this.edges / (Math.PI * 2)));
    let j = this.pieceFirst[e]; while (j + 1 < this.pieces && this.pieceEdge[j + 1] === e && this.pieceA1[j] <= turn) j++;
    if (j < 0 || !this.free(j, ringRadius, r)) return false;
    this.round(dx, dz, this.pieceLimit[j]);
    for (let way = -1; way <= 1; way += 2) for (let k = j, n = 0; n < this.pieces; n++) {
      const edge = way > 0 ? this.pieceA1[k] : this.pieceA0[k], off = ((edge - turn) * way + Math.PI * 4) % (Math.PI * 2); if (off * r > 1.3 || off > 1.5) break;
      k = (k + way + this.pieces) % this.pieces; if (!this.free(k, ringRadius, r)) { this.bound(-way * Math.sin(edge), way * Math.cos(edge), r * Math.sin(off)); break; }
      this.round(dx, dz, this.pieceLimit[k]); // (drawn sideways it lies further out: never past a nearer wall beside it)
    }
    return true;
  }
  /** One small flame at `p`: it stands where it will burn, flares and dies down again, never the same twice. */
  private small(stamps: Batch, camera: T.PerspectiveCamera, time: number, s: number, k: number) {
    const life = time * (0.9 + 0.7 * hash(s + 2)) + hash(s + 3), cycle = Math.floor(life), a = life - cycle, q = s + 0.37 * (cycle % 97), size = this.hue.large * (0.1 + 0.07 * hash(q + 9)) * (1 - 0.5 * a) * (0.85 + 0.35 * k);
    this.p.y += 0.06 + 0.3 * a ** 1.5; if (this.flameTint) { this.tongue(size * 1.5, size * (1.7 + 2 * a), Math.min(1, a * 14) * Math.min(1, 3.2 * (1 - a)) * this.fade, size); return; } this.tint.copy(a < 0.45 ? this.hue.spark : this.hue.glow);
    this.m.compose(this.p, camera.quaternion, this.scale.set(size * 1.5, size * (1.7 + 2 * a), 1)); this.add(stamps, this.tint, Math.min(1, a * 14) * (1 - a) ** 0.8 * this.fade, Stamp.Bead, size);
  }
  /** Deep water: it does not burn there. A breath of steam. */
  private steaming(stamps: Batch, camera: T.PerspectiveCamera, time: number) {
    for (let i = 0; i < this.edges; i += 3) {
      if (!this.quench[i] || !this.edgeRuns[i]) continue;
      const phase = (time * 0.55 + hash(i + 23)) % 1, size = 0.45 + 0.5 * phase;
      this.p.lerpVectors(this.points[i], this.points[(i + 1) % this.edges], 0.5); this.p.y += 0.18 + 0.7 * phase; this.clipStart = this.runA0[i]; this.clipSpan = this.runA1[i];
      this.m.compose(this.p, camera.quaternion, this.scale.set(size, size * 1.3, 1)); this.add(stamps, steam, 0.34 * (1 - phase) * (0.4 + 0.6 * Math.min(1, phase * 6)), Stamp.Mist, size * 0.82);
    }
    this.clipStart = 0; this.clipSpan = 0;
  }



  /** The way out of the danger at `p` in XZ (unit): a ring's spoke; a lane's offset from its axis. */
  private open = new Float64Array(maxEdges).fill(1);
  /** A lane's edge `i` from where it burns (m, 0 or less): short of a wall alongside. */
  private shelter(i: number) {
    const n = this.edges, plus = i < n / 2, j = plus ? i : n - 1 - i; if (j < quarterCap || j >= quarterCap + this.laneSteps) return -this.laneHalf * (1 - Math.min(this.open[i], this.open[(i + 1) % n]));
    if (!this.sided) return 0; const u0 = (j - quarterCap) / this.laneSteps, u1 = (j + 1 - quarterCap) / this.laneSteps, q = plus ? 1 : 0; let far = 0; for (let k = Math.floor(u0 * this.sideSteps); k <= Math.ceil(u1 * this.sideSteps); k++) far = Math.max(far, this.side[2 * k + q]); return -this.laneHalf * (1 - far);
  }
  private outward(p: T.Vector3) {
    if (this.diameter) this.out.set(p.x - this.centre.x, 0, p.z - this.centre.z);
    else {
      const u = Math.min(this.lineLength, Math.max(0, (p.x - this.endA.x) * this.lineDir.x + (p.z - this.endA.z) * this.lineDir.z));
      this.out.set(p.x - this.endA.x - this.lineDir.x * u, 0, p.z - this.endA.z - this.lineDir.z * u);
    }
    const l = Math.hypot(this.out.x, this.out.z);
    if (l > 1e-6) this.out.multiplyScalar(1 / l); else this.out.set(0, 0, 0);
  }
  /** The warning's embers, gathering as it builds: a lane's drift in from its edges toward the axis; a ring's toward the
   *  centre where it ignites; brightening just before. Camera-facing beads just above the ground. */
  /** One soft patch of warm light on the ground at `p` (its normal in `normal`), `w` m across, flickering on its own. */
  private patch(stamps: Batch, time: number, s: number, w: number, alpha: number) {
    if (this.unlit) return;
    const live = 0.7 + 0.3 * Math.sin(time * (6 + 5 * hash(s + 40)) + s * 1.9) * Math.sin(time * 2.7 + s * 0.7), turn = 6.2832 * hash(s + 41);
    this.across.set(Math.cos(turn), 0, Math.sin(turn)).projectOnPlane(this.normal).normalize(); this.along.crossVectors(this.normal, this.across);
    this.m.makeBasis(this.along, this.across, this.normal).scale(this.scale.set(w, w * (0.65 + 0.3 * hash(s + 42)), 1)).setPosition(this.p);
    this.add(stamps, hash(s + 43) < 0.55 ? this.hue.light : this.hue.lightDeep, alpha * live * this.fade * this.hue.lit, Stamp.Mist, w * 0.35);
  }
  /** The light the embers throw on the stone: patches of every size, laid unevenly along the edges of the danger and thinning out inward. No
   *  outline and no fill; it gathers as the fire comes nearer. */
  private aglow(stamps: Batch, time: number, warnK: number) {
    const ring = this.diameter > 0, hb = this.diameter / 2, inner = ring ? 2 * hb : this.laneHalf, power = 0.42 + 0.26 * warnK; this.clipStart = 0; this.clipSpan = 0;
    for (let i = 0; i < this.edges; i++) {
      if (!this.edgeRuns[i]) continue;
      const next = (i + 1) % this.edges, a = this.points[i], b = this.points[next], len = a.distanceTo(b); if (len < 1e-6) continue;
      const room = ring ? this.edgeLim[i] - this.radius : this.shelter(i), n = Math.max(1, Math.round(len / 0.34));
      for (let k = 0; k < n; k++) {
        const s = i * 23 + k * 5 + 700; if (hash(s) < 0.12) continue; // (a gap here and there)
        const deep = hash(s + 1) < 0.62 ? 0.05 + 0.3 * hash(s + 2) : (0.3 + 0.7 * hash(s + 2)) * inner, w = (1.1 + 1.2 * hash(s + 3)) * (0.85 + 0.3 * warnK);
        this.p.lerpVectors(a, b, (k + hash(s + 4)) / n); this.normal.addVectors(this.normals[i], this.normals[next]).normalize(); this.outward(this.p);
        const d = Math.min(hb, room) - deep; this.p.x += this.out.x * d; this.p.z += this.out.z * d; if (!this.floor(this.p.x, this.p.z)) continue; this.p.y = this.fy + 0.068 + 0.003 * hash(s + 5);
        this.patch(stamps, time, s, w, power * (deep < 0.4 ? 1 : 0.6 * (1 - deep / (inner + 0.4)) + 0.2));
      }
    }
  }
  /** The low flames of this fire go here (set by the effects; without it only the ground is lit). */
  low?: LowFire;
  /** It burns over the whole width that hurts, for as long as it does: a crowd of flames of every height and width (lowFire.ts), closest
   *  along its edges, so near each other that they merge, on scorched stone lit by them. None stands past its edge, and none taller than
   *  the fire hurts (a player must believe he can jump it). `age`: s since it caught; `left`: 1 while it hurts, sinking to 0 after. */
  private ablaze(stamps: Batch, time: number, age: number, ringRadius: number, left = 1) {
    const ring = this.diameter > 0, hb = this.diameter / 2, flare = Math.max(0, 1 - age / 0.22), tall = Math.min(1.25, this.hurtHeight * 0.95), sink = 0.25 + 0.75 * left;
    if (ring && ringRadius < hb) { this.closed(ringRadius + hb, tall * sink); return; }
    for (let i = 0; i < this.edges; i++) {
      if (!this.edgeRuns[i]) continue; // (where water or a slope puts it out is asked of each flame's own spot)
      const next = (i + 1) % this.edges, a = this.points[i], b = this.points[next], len = a.distanceTo(b); if (len < 0.02) continue;
      this.clipStart = this.runA0[i]; this.clipSpan = this.runA1[i];
      const outer = ring ? Math.min(hb, this.edgeTop[i] - ringRadius - 0.05) : this.shelter(i), inner = ring ? -hb : -this.laneHalf, wide = outer - inner, lo = this.edgeLo[i], hi = this.edgeHi[i]; if (wide <= 0) continue;
      { // the ground: scorched, and lit by what burns on it
        this.normal.addVectors(this.normals[i], this.normals[next]).normalize(); const nx = this.normal.x, ny = this.normal.y, nz = this.normal.z;
        for (let k = 0; k < Math.max(1, Math.round(len * 2.4)); k++) {
          const s = i * 19 + k * 7 + 4100, w = Math.min(1.1 + 0.8 * hash(s + 2), wide * 0.95), d = inner + 0.47 * w + (wide - 0.94 * w) * hash(s);
          this.p.lerpVectors(a, b, lo + (hi - lo) * hash(s + 1)); this.outward(this.p); this.p.x += this.out.x * d; this.p.z += this.out.z * d; if (!this.floor(this.p.x, this.p.z)) continue; this.p.y = this.fy + 0.064; this.normal.set(nx, ny, nz);
          if (k % 2) this.patch(stamps, time, s, w, 0.4 + 0.6 * left);
          else { this.across.crossVectors(this.normal, this.right).normalize(); this.along.crossVectors(this.across, this.normal); this.m.makeBasis(this.along, this.across, this.normal).scale(this.scale.set(w, w * 0.8, 1)).setPosition(this.p); this.add(stamps, soot, 0.8 * left, Stamp.Mist, w * 0.35); }
        }
      }
      // The flames: a ragged row just inside each edge (a few cm in and out, never past it), and more between them.
      const live = len * (hi - lo), rows = ring ? 2 : 1, split = ring && this.edgeTop[i] > this.edgeLim[i] + 0.05, /* (cut short in part: one alone may fall into the part that is dark) */ rim = Math.max(split ? 3 : 1, Math.round(live * 3.6)), cols = Math.max(split ? 3 : 1, Math.ceil(live / 0.6)), rimmed = Math.min(0.27, wide / 4), deep = Math.max(1, Math.ceil((wide - 2 * rimmed) / 0.6)), mid = ring ? cols * deep : 0; // (between the edges in even cells: thrown at random, one spot in eight has none within half a metre)
      for (let k = 0; k < rows * rim + mid; k++) {
        const s = i * 37 + k * 11 + 5200, row = k < rim ? 0 : k < rows * rim ? 1 : 2, cell = k - rows * rim, at = row === 2 ? (cell % cols + 0.5 + 0.24 * (hash(s) - 0.5)) / cols : ((k % rim) + (split ? 0.35 + 0.3 * hash(s) : 0.15 + 0.7 * hash(s))) / rim, w = 0.3 + 0.34 * hash(s + 4);
        const high = hash(s + 3) ** 1.25, h = 1.08 * tall * (0.4 + 0.6 * high + 0.5 * flare * (0.6 - 0.6 * high)) * sink * (row === 2 ? 0.85 : 1);
        this.p.lerpVectors(a, b, lo + (hi - lo) * at); this.outward(this.p); const across = this.out.x * this.right.x + this.out.z * this.right.z, drift = ring ? -across : 0;
        // (in by as much of its own half width as reaches over the edge from here: what is seen is what hurts)
        const stray = 0.04 + 0.47 * w * Math.abs(across) + 0.14 * hash(s + 1), d = row === 0 ? (ring ? outer : this.reachBeside(i)) - stray : row === 1 ? Math.min(inner + stray, Math.max(inner + 0.01, outer - 0.01)) : /* (a wall may leave it a few cm) */ inner + rimmed + (wide - 2 * rimmed) * (Math.floor(cell / cols) + 0.5 + 0.24 * (hash(s + 1) - 0.5)) / deep; if (row === 0 && d < inner + 0.02) continue;
        let x = this.p.x + this.out.x * d, z = this.p.z + this.out.z * d; this.roomL = this.roomR = 99; if (ring && !this.sector(x, z, ringRadius)) continue;
        if (ring) { this.round(x - this.centre.x, z - this.centre.z, ringRadius + Math.min(hb, this.edgeTop[i] - ringRadius)); this.bound(-this.out.x, -this.out.z, d - inner); }
        if (this.flatEnds) { // (a wall stops it there: no flame's width past either end)
          const u = (x - this.endA.x) * this.lineDir.x + (z - this.endA.z) * this.lineDir.z, half = Math.min(this.lineLength / 2, 0.04 + 0.47 * w * Math.abs(this.right.x * this.lineDir.x + this.right.z * this.lineDir.z)), by = Math.min(this.lineLength - half, Math.max(half, u)) - u; x += this.lineDir.x * by; z += this.lineDir.z * by;
          this.bound(-this.lineDir.x, -this.lineDir.z, u + by); this.bound(this.lineDir.x, this.lineDir.z, this.lineLength - u - by);
        }
        if (!ring) this.beside(x, z);
        if (this.floor(x, z)) this.stand(x, z, s, w, h, h * (0.35 * drift + 0.5 * (hash(s + 5) - 0.5)));
      }
    }
    this.clipStart = 0; this.clipSpan = 0; if (!ring) this.strewn(tall * sink, flare);
  }
  /** Where a lane's edge `i` burns to at the spot in `p` (m from its edge, 0 or less): by the cover right there; round its ends the edge's own. */
  private reachBeside(i: number) {
    const n = this.edges, plus = i < n / 2, j = plus ? i : n - 1 - i; if (j < quarterCap || j >= quarterCap + this.laneSteps) return this.shelter(i);
    return -this.laneHalf * (1 - this.sideAt((this.p.x - this.endA.x) * this.lineDir.x + (this.p.z - this.endA.z) * this.lineDir.z, plus));
  }
  /** How far (0..1) the round end of a lane burns towards a spot `past` m beyond it (before its start: less than 0) and `v` m to its side. */
  private endOpen(past: number, v: number) {
    const lo = Math.min(quarterCap - 1, Math.floor(Math.atan2(Math.abs(v), Math.abs(past)) * 2 * quarterCap / Math.PI)); return Math.min(this.openAt(lo, past, v), this.openAt(lo + 1, past, v));
  }
  private openAt(k: number, past: number, v: number) { const n = this.edges; return this.open[past < 0 ? (v > 0 ? k : (n - k) % n) : (v > 0 ? n / 2 - k : n / 2 + k)]; }
  /** A lane's flames between its edges: staggered rows, each a little out of place, so that no spot of it is further than half a metre from one. */
  private strewn(tall: number, flare: number) {
    const H = this.laneHalf, cap = this.flatEnds ? 0 : H, d = this.lineDir, long = this.lineLength + 2 * cap, rows = Math.max(1, Math.ceil((2 * H - 0.9) / 0.64) + 1), cols = Math.max(1, Math.ceil(long / 0.66));
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const s = r * 131 + c * 17 + 6400, w = 0.3 + 0.34 * hash(s + 4), v = (rows > 1 ? (2 * H - 0.9) * (r / (rows - 1) - 0.5) : 0) + 0.14 * (hash(s + 1) - 0.5); let u = long * (c + (r % 2 ? 0.28 : 0.72)) / cols - cap + 0.14 * (hash(s) - 0.5);
      if (this.flatEnds) { const half = Math.min(this.lineLength / 2, 0.04 + 0.47 * w * Math.abs(this.right.x * d.x + this.right.z * d.z)); u = Math.min(this.lineLength - half, Math.max(half, u)); } else { const past = u < 0 ? u : u > this.lineLength ? u - this.lineLength : 0; if (past && Math.hypot(past, v) > H * this.endOpen(past, v) - 0.04 || Math.hypot(past, v) > H - 0.04 - 0.24 * w) continue; }
      const x = this.endA.x + d.x * u - d.z * v, z = this.endA.z + d.z * u + d.x * v; this.roomL = this.roomR = 99; if (!this.floor(x, z)) continue; this.beside(x, z);
      if (this.flatEnds) { this.bound(-d.x, -d.z, u); this.bound(d.x, d.z, this.lineLength - u); }
      const high = hash(s + 3) ** 1.25, h = 1.08 * tall * (0.4 + 0.6 * high + 0.5 * flare * (0.6 - 0.6 * high)) * 0.85; this.stand(x, z, s, w, h, 0.5 * h * (hash(s + 5) - 0.5));
    }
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
      const every = this.flameTint ? Math.max(1, Math.round(4 / this.radius)) : 1; // (a sorcerer's small ring: fewer of its short edges. Hers is as it was approved)
      for (let i = row % every; i < this.edges; i += every) for (let k = 0; k < 3; k++) {
        const s = i * 11 + k * 5 + row * 173 + 1900, back = k ? 1.5 * hash(s) : 0.25 * hash(s), reach = Math.min(this.radius, front + back); if (!this.edgeRuns[i] || hash(s + 1) < 0.12) continue;
        this.clipStart = this.runA0[i]; this.clipSpan = this.runA1[i];
        const f = reach / this.radius, u = hash(s + 2); this.p.copy(this.centre).addScaledVector(this.spoke[i], f * (1 - u)).addScaledVector(this.spoke[(i + 1) % this.edges], f * u); if (!this.floor(this.p.x, this.p.z)) continue; this.p.y = this.fy + 0.025; this.normal.copy(this.normals[i]);
        this.patch(stamps, time, s, (1.2 + 1.1 * hash(s + 3)) * Math.min(1, 0.5 + front / this.radius), (0.72 - 0.1 * row) * (1 - 0.5 * back) * Math.min(1, gone * 8));
      }
      for (let i = row % every; i < this.edges; i += every) {
        if (!this.edgeRuns[i]) continue; // (behind a wall it does not burn: nor over the part of an edge that one covers)
        this.clipStart = this.runA0[i]; this.clipSpan = this.runA1[i];
        const next = (i + 1) % this.edges;
        for (let k = 0; k < 2; k++) {
          const s = i * 5 + k + row * 311, u = (k + 0.2 + 0.6 * hash(s)) / 2, reach = front + 0.22 * (hash(s + 1) - 0.5);
          const f = reach / this.radius; this.p.copy(this.centre).addScaledVector(this.spoke[i], f * (1 - u)).addScaledVector(this.spoke[next], f * u);
          if (!this.floor(this.p.x, this.p.z)) continue; this.p.y = this.fy + 0.145 + 0.14 * Math.abs(Math.sin(time * 9 + s)); const size = 0.085 + 0.05 * hash(s + 2);
          this.m.compose(this.p, camera.quaternion, this.scale.set(size, size * 1.7, 1)); this.add(stamps, hash(s + 3) < 0.5 ? this.hue.spark : this.hue.glow, Math.min(1, gone * 12) * (1 - 0.18 * row) * this.fade, Stamp.Bead, size);
        }
      }
    }
    this.clipStart = 0; this.clipSpan = 0;
  }
  /** A lane's: rows of sparks across it that run from her end to the far one, the first of them there as it lights. */
  private rushing(stamps: Batch, camera: T.PerspectiveCamera, time: number, elapsed: number) {
    const speed = this.lineLength / Math.max(0.2, this.warnFor * 0.85), across = Math.max(4, Math.round(this.laneHalf * 5)); this.clipStart = 0; this.clipSpan = 0;
    for (let row = 0; row < 3; row++) for (let trail = 0; trail < 2; trail++) {
      const at = speed * (elapsed - row * 0.1) - 0.45 * trail; if (at <= 0 || at >= this.lineLength) continue;
      for (let k = 0; k < 4; k++) {
        const s = row * 41 + trail * 17 + k * 3 + 2600, off = this.laneHalf * 0.8 * (2 * hash(s) - 1), u = Math.min(this.lineLength, Math.max(0, at - 0.5 * hash(s + 1))), step = Math.min(this.laneSteps, Math.round(u / this.lineLength * this.laneSteps)), idx = off > 0 ? quarterCap + step : (this.edges - quarterCap - step) % this.edges;
        this.normal.copy(this.normals[idx]); this.p.set(this.endA.x + this.lineDir.x * u - this.lineDir.z * off, 0, this.endA.z + this.lineDir.z * u + this.lineDir.x * off); if (!this.floor(this.p.x, this.p.z)) continue; this.p.y = this.fy + 0.069; this.patch(stamps, time, s, 1.3 + 0.9 * hash(s + 2), 0.7 - 0.12 * row);
      }
      for (let k = 0; k < across; k++) {
        const s = row * 97 + trail * 31 + k * 7, off = this.laneHalf * 0.94 * (2 * (k + 0.5) / across - 1), u = Math.min(this.lineLength, Math.max(0, at + 0.25 * (hash(s) - 0.5) - 0.35 * (off / this.laneHalf) ** 2));
        if (Math.abs(off) > this.laneHalf * this.sideAt(u, off > 0)) continue;
        this.p.set(this.endA.x + this.lineDir.x * u - this.lineDir.z * off, 0, this.endA.z + this.lineDir.z * u + this.lineDir.x * off); if (!this.floor(this.p.x, this.p.z)) continue; this.p.y = this.fy + 0.164 + 0.16 * Math.abs(Math.sin(time * 11 + s));
        const size = (0.12 + 0.05 * hash(s + 2)) * (trail ? 0.75 : 1);
        this.m.compose(this.p, camera.quaternion, this.scale.set(size, size * 1.7, 1)); this.add(stamps, trail ? this.hue.glow : this.hue.spark, (trail ? 0.7 : 1) * this.fade, Stamp.Bead, size);
      }
    }
  }
  /** The warning in the air over edge `i` (its middle in `base`, `along` and `across` its axes): a ring's over the whole width of its
   *  band, drifting the way it will close; a lane's from its edge in to its middle. Nothing past a wall's reach (`room`). */
  private rising(stamps: Batch, camera: T.PerspectiveCamera, time: number, i: number, len: number, warnK: number, hb: number, room: number) {
    const ring = this.diameter > 0, ox = this.out.x, oz = this.out.z, ax = this.along.x, az = this.along.z, outer = ring ? Math.min(hb, room) : this.shelter(i), inner = ring ? -hb : -this.laneHalf, dense = ring ? (this.flameTint ? 1.3 * Math.min(1, (outer - inner) / 1.8) : 1.6) : 2, n = Math.max(1, Math.round(len * EMBERS[1] * dense)), some = (EMBERS[0] + (EMBERS[1] - EMBERS[0]) * warnK) / EMBERS[1];
    if (outer <= inner + 0.05) return;
    // A breath of heat over it.
    for (let k = 0; k < Math.max(1, Math.round(len / (ring ? 0.6 : 1.1))); k++) {
      const s = i * 7 + k * 3, u = (hash(s) - 0.5) * len, d = inner + (outer - inner) * hash(s + 5), wave = 0.75 + 0.25 * Math.sin(time * 5 + s * 1.7), tall = (0.6 + 0.8 * warnK) * wave;
      this.p.set(this.base.x + ax * u + ox * d, 0, this.base.z + az * u + oz * d); if (!this.floor(this.p.x, this.p.z)) continue; this.p.y = this.fy + 0.064 + tall * 0.45;
      this.m.compose(this.p, camera.quaternion, this.scale.set(0.7, tall, 1)); this.add(stamps, this.hue.haze, (0.05 + 0.1 * warnK) * wave * this.fade, Stamp.Mist, 0.35);
    }
    // The embers break out of the ground wherever it will burn, a third of them along its edge; large and bright where they start, smaller
    // and fainter as they climb.
    for (let k = 0; k < n; k++) {
      const s = i * 61 + k * 13; if (hash(s + 1) > some) continue;
      const rate = 0.9 + 0.7 * hash(s + 2), life = time * rate + hash(s + 3), cycle = Math.floor(life), a = life - cycle, q = s + 0.37 * (cycle % 97), side = hash(q + 6), near = 0.16 * hash(q + 7); let u = (hash(q + 4) - 0.5) * len;
      let d = side < 0.34 ? outer - near : ring && side < 0.5 ? inner + near : inner + (outer - inner) * hash(q + 5); if (ring) d -= 0.4 * a * a; // (the way it will close)
      if (this.flameTint) { // (his are fewer and stronger: spread evenly over the band, each a little off its place and off it anew every time, so that no gap opens between them)
        const f = (k * 0.618034 + hash(i * 3 + 1)) % 1, rim = Math.min(0.1, (outer - inner) / 4); u = ((k + 0.5) / n - 0.5 + 0.5 * (hash(q + 4) - 0.5) / n) * len; d = inner + rim + (outer - inner - 2 * rim) * f + 0.12 * (hash(q + 5) - 0.5) - 0.15 * a * a;
      }
      const high = a ** 1.5 * EMBER_RISE * (0.6 + 0.4 * warnK) * (0.55 + 0.45 * hash(q + 8)), sway = 0.06 * Math.sin(time * 6 + s) * a, alpha = Math.min(1, a * 14) * (1 - a) ** 0.8 * this.fade, size = this.hue.large * (0.1 + 0.07 * hash(q + 9)) * (1 - 0.6 * a) * (0.8 + 0.35 * warnK) * (side < 0.34 ? 1.25 : 0.95);
      this.p.set(this.base.x + ax * (u + sway) + ox * d, 0, this.base.z + az * (u + sway) + oz * d); if (!this.floor(this.p.x, this.p.z)) continue; this.p.y = this.fy + 0.134 + high; if (this.flameTint) { this.tongue(size * 1.5, size * (1.7 + 2 * a), Math.min(1, a * 14) * Math.min(1, 3.2 * (1 - a)) * this.fade, size); continue; } this.tint.copy(a < 0.45 ? this.hue.spark : this.hue.glow);
      this.m.compose(this.p, camera.quaternion, this.scale.set(size * 1.5, size * (1.7 + 2 * a), 1)); this.add(stamps, this.tint, alpha, Stamp.Bead, size);
    }
  }
  /** Too many great fires at once: each is drawn with this part of its strokes, thinned evenly all over it. 1 but for that. */
  share = 1; private asked = 0; private drawn = 0;
  /** How many strokes it wants (as last drawn; before that, at most what a ring or a lane of its size takes). */
  get wants() { return this.drawn || (this.diameter > 0 ? 240 * this.radius : 30 * this.lineLength); }
  /** One small flame of a sorcerer's at `p`, three strokes like his bolt's marks (encounters.ts, `tongues`): painted with all the others by `tongues`. */
  private tongue(w: number, h: number, alpha: number, reach: number) {
    if (!this.floor(this.p.x, this.p.z)) return;
    const tip = this.p.y + h / 2; if (tip - h < this.fy) { h = Math.max(0.02, tip - this.fy); this.p.y = tip - h / 2; } // (whole and round on the floor, not cut off by it: encounters.ts, `tongue`)
    const k = this.licks++; this.asked += 3; if (this.share < 1 && Math.floor((k + 1) * this.share) === Math.floor(k * this.share)) return;
    this.lick.push(this.p.x, this.p.y, this.p.z, w, h, alpha, reach, this.clipStart, this.clipSpan);
  }
  private readonly lick: number[] = []; private licks = 0; private readonly body = new T.Color();
  /** Ink round a deep violet body, a small light heart low in it; all the ink first, so that none blackens its neighbour. */
  private tongues(stamps: Batch, camera: T.PerspectiveCamera) {
    const q = this.lick, f = this.flameTint; if (f) { this.body.copy(f.spark).lerp(f.edge, 0.85); const start = this.clipStart, span = this.clipSpan;
      for (let layer = 0; layer < 3; layer++) for (let o = 0; o < q.length; o += 9) {
        const w = q[o + 3], h = q[o + 4], c = layer === 0 ? 1.06 : layer === 1 ? 0.82 : 0.34, d = layer === 0 ? 1.08 : layer === 1 ? 0.86 : 0.36; this.p.set(q[o], q[o + 1] - (layer === 2 ? 0.17 * h : 0), q[o + 2]); this.clipStart = q[o + 7]; this.clipSpan = q[o + 8];
        this.m.compose(this.p, camera.quaternion, this.scale.set(w * c + (layer ? 0 : 0.012), h * d + (layer ? 0 : 0.02), 1)); this.put(stamps, layer === 0 ? fireInk : layer === 1 ? this.body : f.heart, q[o + 5], Stamp.Bead, q[o + 6], ROUND);
      }
      this.clipStart = start; this.clipSpan = span; }
    q.length = 0; this.licks = 0;
  }
  private add(stamps: Batch, color: T.Color, alpha: number, tile: number, reach: number) {
    if (color !== steam && !this.floor(this.p.x, this.p.z)) return;
    const k = this.asked++; if (this.share < 1 && Math.floor((k + 1) * this.share) === Math.floor(k * this.share)) return;
    this.put(stamps, color, alpha, tile, reach);
  }
  private put(stamps: Batch, color: T.Color, alpha: number, tile: number, reach: number, heel = 0) {
    let x = this.centre.x, z = this.centre.z, start = this.clipStart, span = this.clipSpan;
    if (this.flatEnds) {
      const u = (this.p.x - this.endA.x) * this.lineDir.x + (this.p.z - this.endA.z) * this.lineDir.z;
      const e = this.m.elements, dx = this.lineDir.x, dz = this.lineDir.z; reach = Math.max(reach, 0.5 * (Math.abs(e[0] * dx + e[2] * dz) + Math.abs(e[4] * dx + e[6] * dz))); // (all of the stroke, to its corners)
      const overB = u + reach - this.lineLength, overA = reach - u;
      if (overB > 0 || overA > 0) {
        // The kept half-plane faces back along the line from the end it would cross (the nearer overshoot wins).
        const atB = overB >= overA, s = atB ? -1 : 1;
        x = this.endA.x + (atB ? this.lineDir.x * this.lineLength : 0); z = this.endA.z + (atB ? this.lineDir.z * this.lineLength : 0);
        start = Math.atan2(s * this.lineDir.z, s * this.lineDir.x) - Math.PI / 2; span = Math.PI;
      } else span = 0;
    }
    stamps.addClipped(this.m, color, alpha, tile, x, z, start, span, false, heel);
  }
}
