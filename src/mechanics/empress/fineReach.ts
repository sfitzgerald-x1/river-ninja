// INCREMENTAL FINE WALKABLE REACHABILITY (0.25 m grid, ignoreFire, A* best-first):
// Same validated-edge check as `fireReachFrom` in `../shared/firepath`, but computes `groundHeight` lazily only on
// touched cells, guides expansion toward `to` via A* (so even a 25 m route through a 0.9 m doorway finishes in ~3 steps),
// exits as soon as `to` is reached, and advances at most `budget` cells per simulation step so no step stalls the frame.
import type { SimContext } from '../../core/contract';
import { clamp, type Vec3 } from '../../core/math';
import { MOVE } from '../shared/tuning';

export interface FineRect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export class FineReachJob {
  private readonly step = 0.25;
  private readonly hw = 0.35;
  private readonly r: FineRect;
  private readonly nx: number;
  private readonly nz: number;
  private readonly from: Vec3;
  private readonly to: Vec3;
  private readonly gi: number;
  private readonly gj: number;
  private readonly groundY: Float64Array;
  private readonly seen: Uint8Array;
  private readonly heapK: number[] = [];
  private readonly heapF: number[] = [];
  private readonly gScore: Uint16Array;
  private seeded = false;
  private popped = 0;
  private readonly maxPopped: number;
  private toY = NaN;
  done = false;
  ok = false;
  /** True only when the cell limit was hit before exhausting the open set (caller keeps last answer). */
  capped = false;

  constructor(from: Vec3, to: Vec3, rect: FineRect, maxPopped = 12000) {
    this.from = { ...from };
    this.to = { ...to };
    this.r = rect;
    this.nx = Math.max(1, Math.floor((rect.x1 - rect.x0) / this.step));
    this.nz = Math.max(1, Math.floor((rect.z1 - rect.z0) / this.step));
    this.gi = clamp(Math.floor((to.x - rect.x0) / this.step), 0, this.nx - 1);
    this.gj = clamp(Math.floor((to.z - rect.z0) / this.step), 0, this.nz - 1);
    const N = this.nx * this.nz;
    this.groundY = new Float64Array(N);
    this.groundY.fill(-Infinity);
    this.seen = new Uint8Array(N);
    this.gScore = new Uint16Array(N);
    this.maxPopped = maxPopped;
  }

  private cx(i: number): number { return this.r.x0 + (i + 0.5) * this.step; }
  private cz(j: number): number { return this.r.z0 + (j + 0.5) * this.step; }

  private push(k: number, g: number, i: number, j: number): void {
    this.seen[k] = 1;
    this.gScore[k] = g;
    const f = g + Math.abs(i - this.gi) + Math.abs(j - this.gj);
    const hk = this.heapK, hf = this.heapF;
    let idx = hk.length;
    hk.push(k); hf.push(f);
    while (idx > 0) {
      const p = (idx - 1) >> 1;
      if (hf[p] <= hf[idx]) break;
      hk[idx] = hk[p]; hf[idx] = hf[p];
      hk[p] = k; hf[p] = f;
      idx = p;
    }
  }

  private pop(): number {
    const hk = this.heapK, hf = this.heapF;
    const top = hk[0];
    const lk = hk.pop()!, lf = hf.pop()!;
    if (hk.length > 0) {
      hk[0] = lk; hf[0] = lf;
      let idx = 0;
      const n = hk.length;
      while (true) {
        let s = idx;
        const l = idx * 2 + 1, r = l + 1;
        if (l < n && hf[l] < hf[s]) s = l;
        if (r < n && hf[r] < hf[s]) s = r;
        if (s === idx) break;
        const tk = hk[idx], tf = hf[idx];
        hk[idx] = hk[s]; hf[idx] = hf[s];
        hk[s] = tk; hf[s] = tf;
        idx = s;
      }
    }
    return top;
  }

  private gy(ctx: SimContext, i: number, j: number): number {
    const k = i * this.nz + j;
    let y = this.groundY[k];
    if (y === -Infinity) {
      const g = ctx.physics.groundHeight(this.cx(i), this.cz(j), this.from.y + 1.0).y;
      y = Number.isFinite(g) ? g : NaN;
      this.groundY[k] = y;
    }
    return y;
  }

  private segOpen(ctx: SimContext, ax: number, az: number, ya: number, bx: number, bz: number, yb: number): boolean {
    if (!Number.isFinite(ya) || !Number.isFinite(yb)) return false;
    if (Math.abs(ya - yb) > MOVE.stepHeight + 0.05) return false;
    const mx = (ax + bx) * 0.5;
    const mz = (az + bz) * 0.5;
    const gm = ctx.physics.groundHeight(mx, mz, Math.max(ya, yb) + 0.5).y;
    if (!Number.isFinite(gm) || Math.max(ya, yb) - gm > MOVE.stepHeight + 0.05) return false;
    const y0 = Math.max(ya, yb) + 0.3;
    const box = {
      min: { x: Math.min(ax, bx) - this.hw, y: y0, z: Math.min(az, bz) - this.hw },
      max: { x: Math.max(ax, bx) + this.hw, y: y0 + 1.3, z: Math.max(az, bz) + this.hw },
    };
    if (!ctx.physics.isFree(box)) return false;
    const foot = {
      min: { x: box.min.x, y: Math.min(ya, yb, gm), z: box.min.z },
      max: { x: box.max.x, y: Math.max(ya, yb) + 1.6, z: box.max.z },
    };
    return !ctx.physics.inZone(foot, 'killVolume') && !ctx.physics.inZone(foot, 'deepWater');
  }

  private reachesGoalFrom(ctx: SimContext, x: number, z: number, y: number): boolean {
    if (Math.hypot(x - this.to.x, z - this.to.z) > this.step * 1.6) return false;
    return this.segOpen(ctx, x, z, y, this.to.x, this.to.z, this.toY);
  }

  /** Advance up to `budget` A* cells. Returns true once finished (result in `this.ok`). */
  advance(ctx: SimContext, budget = 80): boolean {
    if (this.done) return true;
    const nz = this.nz;
    if (!this.seeded) {
      this.seeded = true;
      const fromY = ctx.physics.groundHeight(this.from.x, this.from.z, this.from.y + 0.5).y;
      this.toY = ctx.physics.groundHeight(this.to.x, this.to.z, this.to.y + 0.5).y;
      if (!Number.isFinite(fromY) || !Number.isFinite(this.toY)) { this.done = true; this.ok = false; return true; }
      if (this.reachesGoalFrom(ctx, this.from.x, this.from.z, fromY)) { this.done = true; this.ok = true; return true; }
      const si = clamp(Math.floor((this.from.x - this.r.x0) / this.step), 0, this.nx - 1);
      const sj = clamp(Math.floor((this.from.z - this.r.z0) / this.step), 0, nz - 1);
      for (let a = si - 1; a <= si + 1; a++) {
        for (let b = sj - 1; b <= sj + 1; b++) {
          if (a < 0 || b < 0 || a >= this.nx || b >= nz) continue;
          const kk = a * nz + b;
          const yk = this.gy(ctx, a, b);
          if (this.seen[kk] || !this.segOpen(ctx, this.from.x, this.from.z, fromY, this.cx(a), this.cz(b), yk)) continue;
          if (this.reachesGoalFrom(ctx, this.cx(a), this.cz(b), yk)) { this.done = true; this.ok = true; return true; }
          this.push(kk, 1, a, b);
        }
      }
    }
    let used = 0;
    while (this.heapK.length > 0 && used < budget && this.popped < this.maxPopped) {
      const k = this.pop();
      used++;
      this.popped++;
      const gNext = this.gScore[k] + 1;
      const i = Math.floor(k / nz);
      const j = k % nz;
      const yi = this.gy(ctx, i, j);
      const xi = this.cx(i), zi = this.cz(j);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const ni = i + di, nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= this.nx || nj >= nz) continue;
        const nk = ni * nz + nj;
        if (this.seen[nk]) continue;
        const yn = this.gy(ctx, ni, nj);
        if (!this.segOpen(ctx, xi, zi, yi, this.cx(ni), this.cz(nj), yn)) continue;
        if (this.reachesGoalFrom(ctx, this.cx(ni), this.cz(nj), yn)) { this.done = true; this.ok = true; return true; }
        this.push(nk, gNext, ni, nj);
      }
    }
    if (this.heapK.length === 0) {
      this.done = true;
      this.ok = false;
      return true;
    }
    if (this.popped >= this.maxPopped) {
      this.done = true;
      this.capped = true;
      return true;
    }
    return false;
  }
}
