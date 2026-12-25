// WHAT HIDES HIM KEEPS OFF A WAY IT WOULD CROSS (Captain 54532d10). A path drawn clear, on which he is hidden and slowed from one edge to
// the other, tells him nothing of either. Two such places stood on the journey: the Empress's wood lay over the first 11 m of the thousand
// gates, and the hunt's growth over the brook's bridge, which is no trail of the hunt's.
//
// Hiding ground only: no plant, solid, path or enemy is read or written here. Ground that merely reaches in over a path's EDGE is left (the
// far bank's trail: its middle is open everywhere, and its boxes are laid to the metre to keep the ways round slower than the road).
import { denseCover } from './denseCover';

type P2 = readonly [number, number];
export interface Plan { x0: number; z0: number; x1: number; z1: number }

/** on or off (one feature: off, the hiding ground is as before it) */
export const PATH_CLEAR_ON = { on: true };

export const PATH_CLEAR = {
  /** m beside a path's edge a dense box keeps off: a body 0.7 m wide standing on the very edge touches none, turned however it is */
  beside: 0.6,
  /** the most pieces one box is cut into (the deepest ground is served first), and the narrowest worth a zone (m): what is left out is a step
   *  or a sliver along the way's edge, and simply open */
  pieces: 8,
  narrow: 2,
  /** the discs that open a hunt's growth along a way: so far past its edges, at most so far apart, the end ones so far in from its ends */
  disc: { past: 0.5, every: 1.5, inset: 1 },
} as const;

const toLine = (line: readonly P2[], x: number, z: number): number => {
  let d = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1], ex = line[i][0] - ax, ez = line[i][1] - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
    d = Math.min(d, Math.hypot(ax + ex * t - x, az + ez * t - z));
  }
  return d;
};

/** THE GROUND OF ONE DENSE BOX WITHOUT THE WAY THROUGH IT, as few large overlapping boxes (denseCover.ts: the depth counts within one box, so
 *  pieces laid edge to edge would slow nobody at their seams). A box the way does not reach comes back as it is, the same object.
 *  The box's sides lie on whole metres from its corner, as denseCover lays them. */
export function boxOffWay<B extends Plan>(b: B, line: readonly P2[], width: number): (B | Plan)[] {
  const keep = width / 2 + PATH_CLEAR.beside;
  const open = (x: number, z: number) => toLine(line, x, z) < keep;
  let met = false;
  for (let x = b.x0; x <= b.x1 && !met; x += 0.25) for (let z = b.z0; z <= b.z1 && !met; z += 0.25) met = open(x, z);
  if (!met) return [b];
  return denseCover({ x0: b.x0, z0: b.z0, x1: b.x1, z1: b.z1, thick: (x, z) => !open(x, z), height: () => 0, floorMax: 0, above: 0, rise: 0, max: PATH_CLEAR.pieces })
    .boxes.map(({ x0, z0, x1, z1 }) => ({ x0, z0, x1, z1 }))
    .filter((q) => Math.min(q.x1 - q.x0, q.z1 - q.z0) >= PATH_CLEAR.narrow);
}

/** THE CLEARINGS THAT OPEN A HUNT's GROWTH ALONG A WAY, edge to edge: [x, z, radius]. (A clearing and not a trail: a trail is a path by its
 *  id, and `brook-bridge` is the id of three.) */
export function discsAlong(line: readonly P2[], width: number): [number, number, number][] {
  const { past, every, inset } = PATH_CLEAR.disc;
  const at = [0];
  for (let i = 1; i < line.length; i++) at.push(at[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const total = at[at.length - 1];
  const from = Math.min(inset, total / 2), to = total - from;
  const n = Math.ceil((to - from) / every - 1e-9);
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const out: [number, number, number][] = [];
  for (let k = 0, i = 1; k <= n; k++) {
    const s = n ? from + ((to - from) * k) / n : from;
    while (i < line.length - 1 && at[i] < s) i++;
    const u = at[i] > at[i - 1] ? (s - at[i - 1]) / (at[i] - at[i - 1]) : 0;
    out.push([r3(line[i - 1][0] + (line[i][0] - line[i - 1][0]) * u), r3(line[i - 1][1] + (line[i][1] - line[i - 1][1]) * u), width / 2 + past]);
  }
  return out;
}
