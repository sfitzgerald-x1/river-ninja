import * as T from 'three';
import type { GameEvents, GroundSampler } from '../../core/contract';
import { Batch, Stamp } from './ink';

const soot = new T.Color('#240f17'), red = new T.Color('#e3310b'), heat = new T.Color('#ffbd42');
const orange = new T.Color('#ff6721'), z = new T.Vector3(0, 0, 1);
const up = new T.Vector3(0, 1, 0);
const maxEdges = 48, radialSteps = 4, quarterCap = 5;
// A straight chord's midpoint sits inside its circle. Centre each brush on the actual damage radius.
const radialCorrection = 1 / Math.cos(Math.PI / maxEdges);
/** `reach` (fireRing): the clear reach (m) along N rays from `a`, ray i at angle 2πi/N from +X
 * towards +Z. A ring point at radius r on a ray is live only while r <= reach. Absent: unobstructed. */
export type GroundTell = GameEvents['groundTell'] & { startTime?: number; reach?: readonly number[] };
const vectors = (count: number) => Array.from({ length: count }, () => new T.Vector3());

/** A lane lights all at once after a warning. A ring is already dangerous
 * while it closes. Sample terrain only when the spell is released. */
export class FireTell {
  owner = -1;
  remaining = 0;
  private duration = 0;
  private endTime?: number;
  private edges = 0;
  private points = vectors(maxEdges);
  private normals = vectors(maxEdges);
  private diameter = 0;
  private radius = 0;
  // Per-edge wall limit for a ring (m), from `reach` at release: an edge is drawn only inside it.
  private limits = new Float32Array(maxEdges).fill(Infinity);
  private centre = new T.Vector3();
  // Four 2 m intervals for an 8 m ring. Interpolate height and normal along
  // each spoke without calling the allocating terrain sampler during draw.
  private profiles = new Float32Array(maxEdges * (radialSteps + 1) * 4);
  private spoke = vectors(maxEdges);
  private p = new T.Vector3(); private along = new T.Vector3();
  private across = new T.Vector3(); private normal = new T.Vector3();
  private scale = new T.Vector3(); private m = new T.Matrix4();
  private right = new T.Vector3(); private q = new T.Quaternion(); private roll = new T.Quaternion();

  start(e: GroundTell, sample?: GroundSampler) {
    const { a, b, radius = 0, halfWidth = 0 } = e;
    if (!(e.duration > 0)) return;
    if (e.kind === 'fireRing') {
      if (!(radius > 0)) return;
      this.edges = maxEdges; this.centre.copy(a); this.radius = radius;
      this.diameter = halfWidth > 0 ? 2 * halfWidth : 0.36;
      this.clip(e.reach);
      const centre = sample?.(a.x, a.z, a.y);
      for (let i = 0; i < this.edges; i++) {
        const angle = i * Math.PI * 2 / this.edges;
        const spoke = this.spoke[i].set(radius * Math.cos(angle), 0, radius * Math.sin(angle));
        for (let step = 0; step <= radialSteps; step++) {
          const p = this.p.copy(a).addScaledVector(spoke, step / radialSteps);
          const support = step ? sample?.(p.x, p.z, a.y) : centre;
          const j = (i * (radialSteps + 1) + step) * 4;
          this.profiles[j] = support?.y ?? a.y;
          this.normal.copy(support?.normal ?? up).toArray(this.profiles, j + 1);
        }
      }
    } else {
      if (!b || !(halfWidth > 0)) return;
      this.limits.fill(Infinity);
      const dir = this.along.subVectors(b, a).setY(0), length = dir.length();
      if (length < 0.001) return;
      this.diameter = 0;
      dir.normalize();
      const side = this.across.crossVectors(dir, up);
      const n = Math.min(maxEdges / 2 - 2 * quarterCap, Math.max(2, Math.ceil(length / 1.15)));
      const half = n + 2 * quarterCap;
      this.edges = 2 * half;
      // Each path starts at a cap tip, turns through 90°, follows the lane
      // and turns another 90°. The return path is its reflection.
      for (let i = 0; i < quarterCap; i++) {
        const angle = i * Math.PI / (2 * quarterCap);
        const x = halfWidth * Math.cos(angle), z = halfWidth * Math.sin(angle);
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
        p.y = (support?.y ?? p.y) + 0.064;
        this.normals[i].copy(support?.normal ?? up);
      }
    }
    this.owner = e.ownerId; this.remaining = this.duration = e.duration;
    this.endTime = e.startTime === undefined ? undefined : e.startTime + e.duration;
  }

  /** Reduce the mechanics' rays to one limit per edge: the nearest wall over every ray the
   * edge spans, including the rays bracketing its two ends. Once per release. */
  private clip(reach?: readonly number[]) {
    this.limits.fill(Infinity);
    const n = reach?.length ?? 0;
    if (!reach || n < 4) return;
    const step = maxEdges / n; // edges per ray
    for (let i = 0; i < maxEdges; i++) {
      let limit = Infinity;
      for (let k = Math.floor(i / step); k <= Math.ceil((i + 1) / step); k++) {
        const r = reach[((k % n) + n) % n];
        if (Number.isFinite(r) && r >= 0) limit = Math.min(limit, r);
      }
      this.limits[i] = limit;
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
    }
  }

  draw(time: number, simDt: number, camera: T.PerspectiveCamera, stamps: Batch) {
    // Casts can arrive on any tick between renders. Only legacy events need
    // the old render-to-render simulation delta.
    this.remaining = this.endTime === undefined ? this.remaining - simDt : Math.min(this.duration, this.endTime - time);
    if (this.remaining <= 1e-9) { this.remaining = 0; return; }
    const t = 1 - this.remaining / this.duration;
    if (this.diameter) this.contract(this.remaining / this.duration);
    const pressure = 0.68 + t * 0.32, flash = Math.max(0, t * 5 - 4);
    this.right.set(1, 0, 0).applyQuaternion(camera.quaternion);
    // A ring edge behind a wall stays dark until the closing ring passes inside it.
    const ringRadius = this.diameter ? this.radius * this.remaining / this.duration : 0;
    for (let i = 0; i < this.edges; i++) {
      if (ringRadius > this.limits[i] + 1e-6) continue;
      const next = (i + 1) % this.edges, a = this.points[i], b = this.points[next];
      const axis = this.along.subVectors(b, a), len = axis.length();
      if (len < 1e-6) continue;
      axis.normalize(); this.normal.addVectors(this.normals[i], this.normals[next]);
      this.across.crossVectors(this.normal, axis).normalize();
      this.normal.crossVectors(axis, this.across);
      this.p.lerpVectors(a, b, 0.5);
      const order = Math.min(i, this.edges - i - 1) * 2 / this.edges;
      const lit = this.diameter ? 1 : T.MathUtils.smoothstep(t + 0.05, order, order + 0.08);
      // The damage test is in XZ. Preserve that width on sloping ground.
      const band = this.diameter / Math.max(0.1, Math.hypot(this.across.x, this.across.z));
      this.edge(stamps, len, band ? band + 0.14 : 0.55 * pressure, soot);
      this.p.y += 0.009;
      this.edge(stamps, len, band || 0.23 + 0.13 * lit, red);
      if (lit) {
        this.p.y += 0.009;
        this.edge(stamps, len, (band ? band * (0.34 + 0.16 * flash) : (0.11 + 0.1 * flash) * lit), heat);
      }
      // Dragon-scale flames: one tongue per edge, alternately a tall scarlet
      // tongue and a short gold scale, all swept the same way along the boundary.
      // They stand on the exact edge and face the camera, so they trace it even
      // at a grazing angle. One stamp each, as before.
      const tall = i % 2 === 0;
      const h = (0.16 + lit * (0.17 + 0.1 * Math.sin(13 * i - t * 19) + 0.23 * flash)) * (tall ? 1 : 0.62);
      this.q.copy(camera.quaternion).multiply(this.roll.setFromAxisAngle(z, -0.55 * axis.dot(this.right)));
      this.p.y += h * 0.36;
      this.m.compose(this.p, this.q, this.scale.set(tall ? 0.3 : 0.2, h, 1));
      stamps.add(this.m, tall ? red : lit > 0.3 ? heat : orange, 0.8 + lit * 0.2, Stamp.Rise);
    }
  }

  private edge(stamps: Batch, len: number, width: number, color: T.Color) {
    this.m.makeBasis(this.along, this.across, this.normal).scale(this.scale.set(len * 1.48, width, 1)).setPosition(this.p);
    stamps.add(this.m, color, 1, Stamp.Brush);
  }
}
