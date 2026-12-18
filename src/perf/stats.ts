// Frame-time statistics shared by the live overlay, the scripted benchmark and the CI budget tests. Pure: no DOM, no three.

export interface FrameStats {
  frames: number;
  mean: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
  /** frames over 33.4 ms (a missed 30 fps frame) */
  over33: number;
  /** frames over 50 ms (a visible hitch) */
  over50: number;
  /** effective fps over the window (frames / summed time) */
  fps: number;
}

/** Percentile by nearest rank on a sorted copy (q in 0..1). */
export function percentile(sorted: ArrayLike<number>, q: number): number {
  const n = sorted.length;
  if (!n) return 0;
  const i = Math.min(n - 1, Math.max(0, Math.ceil(q * n) - 1));
  return sorted[i];
}

/** Summarise `n` frame times (ms) from `values` (a typed array or plain array). */
export function summarize(values: ArrayLike<number>, n = values.length): FrameStats {
  const s = new Float64Array(n);
  let sum = 0;
  let over33 = 0;
  let over50 = 0;
  for (let i = 0; i < n; i++) {
    const v = values[i];
    s[i] = v;
    sum += v;
    if (v > 33.4) over33++;
    if (v > 50) over50++;
  }
  s.sort();
  return {
    frames: n,
    mean: n ? sum / n : 0,
    p50: percentile(s, 0.5),
    p95: percentile(s, 0.95),
    p99: percentile(s, 0.99),
    max: n ? s[n - 1] : 0,
    over33,
    over50,
    fps: sum > 0 ? (n * 1000) / sum : 0,
  };
}

/** Mean / p95 / max of one channel (per-system CPU ms). */
export function channelStats(values: ArrayLike<number>, n = values.length): { mean: number; p95: number; p99: number; max: number } {
  const s = summarize(values, n);
  return { mean: s.mean, p95: s.p95, p99: s.p99, max: s.max };
}

export const fmt = (v: number, d = 1): string => (Number.isFinite(v) ? v.toFixed(d) : '—');
