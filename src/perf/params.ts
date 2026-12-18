// Timing inputs of the perf page's scripted run (?run=1), read from the query and validated up front: a non-finite or
// out-of-range value (`tail=oops`, `speed=-1`, `deadline=Infinity`) is an error before any window opens, never a NaN
// that silently disables the run's finish test or its deadline.

export interface RunParams {
  /** m/s along the route (0 = stand still: the deadline ends the run) */
  speed: number;
  /** look-around amplitude (0 = none) */
  look: number;
  /** seconds held at the route's end */
  tail: number;
  /** seconds standing at the spawn turning round (0 = run the route) */
  hold: number;
  /** synthetic dense foliage density (0 = none) */
  foliage: number;
  /** the page's own deadline in seconds (null = computed from the route) */
  deadline: number | null;
}

/** Read and check the run's timing inputs; `errors` lists every bad one (values fall back to the defaults there). */
export function readRunParams(q: URLSearchParams): { params: RunParams; errors: string[] } {
  const errors: string[] = [];
  const num = (name: string, fallback: number, min: number, minOpen = false): number => {
    const raw = q.get(name);
    if (raw === null) return fallback;
    const v = raw.trim() === '' ? NaN : Number(raw);
    if (!Number.isFinite(v) || (minOpen ? v <= min : v < min)) {
      errors.push(`&${name}=${JSON.stringify(raw)} must be a finite number ${minOpen ? '>' : '≥'} ${min}`);
      return fallback;
    }
    return v;
  };
  const params: RunParams = {
    speed: num('speed', 9, 0),
    look: num('look', 1, 0),
    tail: num('tail', 2, 0),
    hold: num('hold', 0, 0),
    // (a bare &foliage means density 1)
    foliage: q.has('foliage') && q.get('foliage') === '' ? 1 : num('foliage', 0, 0),
    deadline: q.has('deadline') ? num('deadline', 0, 0, true) || null : null,
  };
  return { params, errors };
}

/** The deadline (s) for a run: the explicit one, else the expected run time + 60 s (capped at 30 min). Always finite. */
export function runDeadline(p: RunParams, metresToGo: number): number {
  if (p.deadline !== null) return p.deadline;
  if (p.hold > 0) return p.hold + 60;
  return Math.min(1800, Math.max(0, metresToGo) / Math.max(0.5, p.speed) + p.tail + 60);
}
