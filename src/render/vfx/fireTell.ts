import * as T from 'three';
import type { GameEvents, GroundSampler } from '../../core/contract';
import { Batch, Stamp } from './ink';

const soot = new T.Color('#240f17'), red = new T.Color('#e3310b'), heat = new T.Color('#ffbd42');
const up = new T.Vector3(0, 1, 0);
const maxEdges = 48;

/** The fine outline is visible in full from frame one. A second, much
 * hotter brush fills both sides towards the far end as the cast completes.
 * Cache support heights only once, including along long lines over a slope. */
export class FireTell {
  owner = -1;
  remaining = 0;
  private duration = 0;
  private edges = 0;
  private points = Array.from({ length: maxEdges }, () => new T.Vector3());
  private p = new T.Vector3(); private along = new T.Vector3();
  private across = new T.Vector3(); private normal = new T.Vector3();
  private scale = new T.Vector3(); private m = new T.Matrix4();

  start(e: GameEvents['groundTell'], sample?: GroundSampler) {
    const { a, b, radius = 0, halfWidth = 0 } = e;
    if (!(e.duration > 0)) return;
    if (e.kind === 'fireRing') {
      if (!(radius > 0)) return;
      this.edges = maxEdges;
      for (let i = 0; i < this.edges; i++) {
        const angle = i * Math.PI * 2 / this.edges;
        this.points[i].set(a.x + radius * Math.cos(angle), a.y, a.z + radius * Math.sin(angle));
      }
    } else {
      if (!b || !(halfWidth > 0)) return;
      const dir = this.along.subVectors(b, a).setY(0), length = dir.length();
      if (length < 0.001) return;
      const side = this.across.crossVectors(dir, up).multiplyScalar(halfWidth / length);
      const n = Math.min(maxEdges / 2 - 2, Math.max(2, Math.ceil(length / 1.15)));
      this.edges = 2 * (n + 2);
      // Walk from the near cap to the far cap on each side. Exact endpoints
      // and half-width, even if the floor is not horizontal.
      this.points[0].copy(a); this.points[n + 2].copy(b);
      for (let i = 0; i <= n; i++) {
        this.points[i + 1].lerpVectors(a, b, i / n).add(side);
        this.points[this.edges - 1 - i].lerpVectors(a, b, i / n).sub(side);
      }
    }
    for (let i = 0; i < this.edges; i++) {
      const p = this.points[i];
      p.y = (sample?.(p.x, p.z, p.y)?.y ?? p.y) + 0.064;
    }
    this.owner = e.ownerId; this.remaining = this.duration = e.duration;
  }

  draw(dt: number, camera: T.PerspectiveCamera, stamps: Batch) {
    this.remaining = Math.max(0, this.remaining - dt);
    if (!this.remaining) return;
    const t = 1 - this.remaining / this.duration;
    const pressure = 0.68 + t * 0.32, flash = Math.max(0, t * 5 - 4);
    for (let i = 0; i < this.edges; i++) {
      const a = this.points[i], b = this.points[(i + 1) % this.edges];
      const axis = this.along.subVectors(b, a), len = axis.length();
      axis.normalize(); this.across.crossVectors(up, axis).normalize();
      this.normal.crossVectors(axis, this.across);
      this.p.lerpVectors(a, b, 0.5);
      const order = Math.min(i, this.edges - i - 1) * 2 / this.edges;
      const lit = T.MathUtils.smoothstep(t + 0.05, order, order + 0.08);
      this.edge(stamps, len, 0.55 * pressure, soot);
      this.p.y += 0.009;
      this.edge(stamps, len, 0.23 + 0.13 * lit, red);
      if (lit) {
        this.p.y += 0.009;
        this.edge(stamps, len, (0.11 + 0.1 * flash) * lit, heat);
      }
      // Upright embers trace the entire boundary even at a grazing angle.
      const h = 0.14 + lit * (0.15 + 0.12 * Math.sin(13 * i - t * 19) + 0.23 * flash);
      this.p.y += h * 0.36;
      this.m.compose(this.p, camera.quaternion, this.scale.set(0.19, h, 1));
      stamps.add(this.m, lit > 0.4 ? heat : red, 0.76 + lit * 0.24, Stamp.Rise);
    }
  }

  private edge(stamps: Batch, len: number, width: number, color: T.Color) {
    this.m.makeBasis(this.along, this.across, this.normal).scale(this.scale.set(len * 1.48, width, 1)).setPosition(this.p);
    stamps.add(this.m, color, 1, Stamp.Brush);
  }
}
