// A TRAIL's LINE AS A WALKER WEARS IT (the user, on the bamboo valley: "path could be a bit smoother here"): one flowing curve
// through a hand-drawn polyline, its corners eased toward `radius`. Give it a WHOLE way, not its pieces: the corners the
// user saw stood where two pieces met, each smooth on its own.
//
// WHAT IT DOES NOT PROMISE (Sol's review of #513): `radius` is what it works toward, not a floor. A line under about 2 m comes back
// with its corners; the last 1.5 m at each end and the join of a pinned stretch with a free one can turn tighter (the far bank's
// trail: 2.5 m where it meets the ronin's straight); and it stops after 4000 rounds, tight or not. Where a turn matters, measure the
// result with `turnRadius`.
//
// Use it on the points you put in `Level.paths`: the painter, the canes, the slow growth and the hunt's trail test all read
// those points, so what he sees is what the rules use.
//   const line = smoothWay(points);                              // the default: right for a trail 3–4 m wide
//   const line = smoothWay(points, { pin: (x, z) => onDeck });   // a stretch to keep in place (a bridge, a gate, a stair)
// The ends never move. A pinned stretch keeps its line, not its points: the points returned are spaced afresh every `step`, so they
// can pass over a pinned point and cut a corner drawn inside the stretch by a little. Draw pinned stretches straight. The inside edge of a bend is round while `radius` exceeds half the trail's width: keep ≥ 2 m more.
type XZ = readonly [number, number];

export interface SmoothOptions {
  /** m: the turn it eases tighter ones toward (not guaranteed: see above) */
  radius?: number;
  /** m between the points returned */
  step?: number;
  /** m: how far a corner's rounding reaches along the line */
  reach?: number;
  /** points held while the rest is smoothed (the line is spaced afresh afterwards: see above) */
  pin?: (x: number, z: number) => boolean;
}

const H = 0.5;
const D = (a: XZ, b: XZ) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** the polyline at even steps of about `h`, both ends kept */
export function evenly(p: readonly XZ[], h: number): [number, number][] {
  const at = [0];
  for (let i = 1; i < p.length; i++) at.push(at[i - 1] + D(p[i - 1], p[i]));
  const total = at[at.length - 1];
  const n = Math.max(1, Math.round(total / h));
  const out: [number, number][] = [];
  for (let k = 0, i = 1; k <= n; k++) {
    const s = (total * k) / n;
    while (i < p.length - 1 && at[i] < s) i++;
    const u = at[i] > at[i - 1] ? Math.min(1, (s - at[i - 1]) / (at[i] - at[i - 1])) : 0;
    out.push([p[i - 1][0] + (p[i][0] - p[i - 1][0]) * u, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * u]);
  }
  out[0] = [p[0][0], p[0][1]];
  out[n] = [p[p.length - 1][0], p[p.length - 1][1]];
  return out;
}

/** the radius (m) of the circle through three points: Infinity on a straight */
export function turnRadius(a: XZ, b: XZ, c: XZ): number {
  const cross = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  return cross < 1e-9 ? Infinity : (D(a, b) * D(b, c) * D(a, c)) / (2 * cross);
}

export function smoothWay(points: readonly XZ[], o: SmoothOptions = {}): [number, number][] {
  const radius = o.radius ?? 5.5;
  const pin = o.pin ?? (() => false);
  let p = evenly(points, H);
  if (p.length < 5) return p;
  // one pass of the heat flow: each free point toward the middle of its neighbours
  const pass = (q: [number, number][], w: (i: number) => number) =>
    q.map((c, i): [number, number] => {
      if (i === 0 || i === q.length - 1 || pin(c[0], c[1])) return c;
      const f = w(i);
      return f ? [c[0] + f * ((q[i - 1][0] + q[i + 1][0]) / 2 - c[0]), c[1] + f * ((q[i - 1][1] + q[i + 1][1]) / 2 - c[1])] : c;
    });
  // (n passes at 1/2 spread a corner over H·√(n/2) m)
  const n = Math.round(2 * ((o.reach ?? 1.6) / H) ** 2);
  for (let k = 0; k < n; k++) p = pass(p, () => 0.5);
  // then only where a turn is still too tight, and a little to each side of it, until none is
  const K = 3;
  for (let round = 0; round < 4000; round++) {
    const w = new Float64Array(p.length);
    let tight = false;
    for (let i = K; i < p.length - K; i++)
      if (turnRadius(p[i - K], p[i], p[i + K]) < radius) {
        if (p.slice(i - K, i + K + 1).every((q) => pin(q[0], q[1]))) continue;
        tight = true;
        for (let j = Math.max(1, i - 2 * K); j <= Math.min(p.length - 2, i + 2 * K); j++) w[j] = 0.5;
      }
    if (!tight) break;
    p = pass(p, (i) => w[i]);
    if (round % 20 === 19) {
      // (the flow draws points together: spread them again, unless a stretch is pinned in place)
      if (!p.some((q) => pin(q[0], q[1]))) p = evenly(p, H);
    }
  }
  return evenly(p, o.step ?? 1);
}
