// EARTH BENCHES UNDER THE AUTUMN PATHS, part 2 (AGENTS.md: "no path as steep and tilted as the hill it crosses"): the dry stretches of the fork in the
// thousand gates (journey/gatesFork.ts) and the far bank's middle curve with its blind end 2 (journey/farBank.ts), each a cut-and-fill bench: level across the
// path and `margin` m each side, uphill a bank of bare earth, downhill a shoulder.
//
// A LATE ground edit (`deferLateTerrain`), journey only: after every scatter, BEFORE the journey's legs are built, so the gates, lanterns, trees and slow
// ground of the fork and the far bank stand on the finished benches. Nothing outside its own cells changes.
//  - NEVER THE RIVER: no vertex under water or within `wet` m of it, none in the two crossings, none that the footbridge's end rests on.
//  - NEVER THE MAIN ROAD: no vertex of the road's own bed (the hairpin that the top way joins, the gates' road that the left way leaves).
//  - NOTHING BUILT IS UNDERCUT: no vertex of a cell that anything but a tree or a loose rock stands on.
//  - ONLY WHAT HANGS TOGETHER WITH A BENCH: a cliff further up the hill that rises over the bank's plane is not shaved.
import type { Level, TerrainData } from '../core/contract';
import { Rng, smoothstep } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { Heightfield } from '../core/terrain';
import type { LevelBuilder } from './builder';
import { smoothWay } from './journey/smoothWay';

type XZ = readonly [number, number];
type Rect = { x0: number; x1: number; z0: number; z1: number };
export const FORK_BANK_ON = { on: true };

/** THE WAYS AS DRAWN, whole (a piece smoothed by itself is another line): copies of `GATES_FORK` and `FAR_BANK.trail`, which cannot be read here (their
 *  files read relief.ts, which reads this one). forkBank.test.ts holds them equal, point for point. */
export const FORK_BANK_DRAWN = {
  left: [[20.6, 285], [27, 288.9], [34, 292.2], [44, 295], [58, 296], [70, 296], [75, 292.5], [80, 286.4]],
  link: [[90, 343.5], [84, 343.5], [79, 344.5], [73.4, 345.8], [64.5, 346], [57, 349.5], [50.5, 357], [46.16, 359.65], [44.3, 360.55]],
  top: [[74.2, 416.5], [73.4, 420.5], [69.5, 424.4], [64, 425.8], [60, 426]],
  main: [[67, 283], [80, 286], [96, 284], [109, 292], [108, 303], [96, 311], [86, 312], [81, 318], [83, 326], [90, 335], [90, 342], [90, 349], [95, 357], [104, 357], [109, 364], [106, 371], [97, 371], [86, 368], [85, 380], [97, 384], [109, 386], [108, 397], [109, 406], [106, 416], [95, 419], [86, 415]],
  end2: [[109, 364], [113, 366], [118, 373]],
  /** the ronin's straight, pinned while the trail is smoothed */
  straight: { x: 90, z0: 336, z1: 348 },
} as const;

export const FORK_BANK = {
  /** m: level this far beyond the path's edge; how far a bank or shoulder may run from there */
  margin: 1.6,
  reach: 16,
  cutDeg: 62,
  fillDeg: 30,
  /** the steepest a bench climbs (steeper only where two fixed ends ask for it) */
  maxGrade: 0.2,
  /** m: a blind end leaves the curve level, and climbs from here on: beside its climb the curve itself would lean */
  lead: 1,
  /** the four dry stretches: the path's width; the part of the way that is carved, from … to (the nearest points of the smoothed line) */
  stretches: [
    { id: 'left', width: 3.2, from: [22.5, 286.1], to: [56, 295.9] },
    { id: 'link', width: 2.6, from: [55, 351], to: [44.3, 360.55] },
    { id: 'top', width: 3.2, from: [74.2, 416.5], to: [60, 426] },
    { id: 'mid', width: 3.2, from: [104, 357], to: [98, 371] },
    // (a blind end: nothing follows, so its end is free, and it comes down to the height the grade allows)
    { id: 'end2', width: 3.2, from: [107.8, 364.4], to: [118, 373], open: true },
  ] as { id: 'left' | 'link' | 'top' | 'mid' | 'end2'; width: number; from: XZ; to: XZ; open?: boolean }[],
  /** the red gates of the tunnel: nothing at or west of x here, along the left way */
  gates: { x: 22.5, z0: 278, z1: 300 },
  /** no vertex in these, edges included: the two crossings; what the footbridge's west end rests on (its deck starts at x 74.2); the south
   *  fringe of the left way's first metres, bank only: a tree of the gates' wood that goes there lets another stand beside it, off the edit (seeds 2 and 3) */
  keep: [{ x0: 56, x1: 74, z0: 292, z1: 300 }, { x0: 55, x1: 76, z0: 342, z1: 352 }, { x0: 74, x1: 92, z0: 414, z1: 419 }, { x0: 18, x1: 32, z0: 276, z1: 285 }] as Rect[],
  /** nor within this of water, m: the ground of a cell reaches one vertex (2 m) further */
  wet: 2,
  /** nor on the main road's bed: these paths of the layout, half their width and this much more */
  roads: ['thousand-gates', 'waystation-road', 'hairpin-2', 'switchback-3'] as string[],
  roadside: 0.3,
  /** a smaller change is not made */
  least: 0.02,
  /** trees: none on a face steeper than this, none hanging over the ground beside its trunk by more; sunk this deep */
  tree: { slope: 42, hang: 0.6, sink: 0.12 },
  /** the dressing: a place every `every` m on each side. `low`: off the line, clear of what the fork clears for itself (2 m boxes round its line);
   *  `tall`: the same for the scrub (3.4 m boxes); nearer than `clear` / `clearTall` to any bench's line nothing is set */
  dress: { every: 1.25, low: 3.3, tall: 4.9, clear: 2.9, clearTall: 4.85, slope: 50 },
} as const;

const LINES = new Map<string, readonly XZ[]>();
/** a way's smoothed line, whole, as its own file draws it (`end2`: from the nearest point of the main trail) */
export function forkBankLine(id: 'left' | 'link' | 'top' | 'mid' | 'end2'): readonly XZ[] {
  let l = LINES.get(id);
  if (l) return l;
  const D = FORK_BANK_DRAWN;
  if (id === 'mid') l = smoothWay(D.main, { pin: (x, z) => Math.abs(x - D.straight.x) < 0.8 && z > D.straight.z0 && z < D.straight.z1 });
  else if (id === 'end2') l = smoothWay([nearestOf(forkBankLine('mid'), D.end2[0]).q, ...D.end2.slice(1)]);
  else l = smoothWay(D[id]);
  LINES.set(id, l);
  return l;
}
function nearestOf(l: readonly XZ[], [x, z]: XZ): { q: XZ; k: number } {
  let k = 0;
  for (let i = 1; i < l.length; i++) if (Math.hypot(l[i][0] - x, l[i][1] - z) < Math.hypot(l[k][0] - x, l[k][1] - z)) k = i;
  return { q: l[k], k };
}
/** the carved part of a stretch: consecutive points of its way's line */
export function forkBankStretch(s: (typeof FORK_BANK.stretches)[number]): readonly XZ[] {
  const l = forkBankLine(s.id);
  return l.slice(nearestOf(l, s.from).k, nearestOf(l, s.to).k + 1);
}

/** a bench's middle line: points every quarter of a metre, `s` m along, at height `y`; (ex, ez) its direction */
type Bench = { id: string; half: number; open: boolean; pts: { x: number; z: number; s: number; y: number; ex: number; ez: number }[] };
const STEP = 0.25;

/** The heights of the benches: the old ground along the line, evened, kept within the grade from each fixed end, then the middle way between the lowest line
 *  of that grade over it and the highest under it (so that it cuts about as much as it fills). A fixed end keeps its own height. */
function benches(hf: Heightfield): Bench[] {
  const out: Bench[] = [];
  for (const st of FORK_BANK.stretches) {
    const l = forkBankStretch(st), pts: Bench['pts'] = [];
    let s = 0;
    for (let i = 1; i < l.length; i++) {
      const [a, b] = [l[i - 1], l[i]], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / STEP));
      for (let k = i === 1 ? 0 : 1; k <= n; k++) pts.push({ x: a[0] + ((b[0] - a[0]) * k) / n, z: a[1] + ((b[1] - a[1]) * k) / n, s: s + (L * k) / n, y: 0, ex: (b[0] - a[0]) / L, ez: (b[1] - a[1]) / L });
      s += L;
    }
    const g = pts.map((p) => hf.height(p.x, p.z)), last = pts.length - 1;
    // (a blind end leaves the curve at the curve's new height)
    const trunk = st.id === 'end2' ? out.find((q) => q.id === 'mid')!.pts : null;
    const y0 = trunk ? trunk.reduce((m, q) => (Math.hypot(q.x - pts[0].x, q.z - pts[0].z) < Math.hypot(m.x - pts[0].x, m.z - pts[0].z) ? q : m)).y : g[0], y1 = g[last];
    const grade = Math.max(FORK_BANK.maxGrade, st.open ? 0 : (1.01 * Math.abs(y1 - y0)) / s);
    const nat = pts.map((p, i) => {
      let [m, n] = [0, 0];
      for (let k = Math.max(0, i - 6); k <= Math.min(last, i + 6); k++) (m += g[k]), n++;
      const lo = st.open ? y0 - grade * Math.max(0, p.s - FORK_BANK.lead) : Math.max(y0 - grade * p.s, y1 - grade * (s - p.s));
      const hi = st.open ? y0 + grade * Math.max(0, p.s - FORK_BANK.lead) : Math.min(y0 + grade * p.s, y1 + grade * (s - p.s));
      return Math.max(lo, Math.min(hi, m / n));
    });
    pts.forEach((p) => {
      let [over, under] = [Infinity, -Infinity];
      pts.forEach((q, k) => {
        over = Math.min(over, nat[k] + grade * Math.abs(p.s - q.s));
        under = Math.max(under, nat[k] - grade * Math.abs(p.s - q.s));
      });
      p.y = (over + under) / 2;
    });
    out.push({ id: st.id, half: st.width / 2 + FORK_BANK.margin, open: !!st.open, pts });
  }
  return out;
}

type Grid = { originX: number; originZ: number; cellSize: number; cols: number; rows: number };
type Heights = { [i: number]: number; length: number };
type Road = { id: string; width: number; points: readonly (readonly [number, number, number])[] };
const segD = (x: number, z: number, p: Road['points']): number => {
  let d = Infinity;
  for (let i = 1; i < p.length; i++) {
    const [ax, , az] = p[i - 1], ex = p[i][0] - ax, ez = p[i][2] - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
    d = Math.min(d, Math.hypot(ax + ex * t - x, az + ez * t - z));
  }
  return d;
};

/** The edit on a height grid, in place. Returns the vertices it changed (1) or not (0). `locked`: a vertex it must not move. */
function shapeForkBank(H: Heights, g: Grid, all: readonly Bench[], locked: (x: number, z: number) => boolean): Uint8Array {
  const B = FORK_BANK, before = Float64Array.from(H), changed = new Uint8Array(g.cols * g.rows);
  const [tCut, tFill] = [B.cutDeg, B.fillDeg].map((d) => Math.tan((d * Math.PI) / 180));
  // (the curve and its blind end are one piece of ground)
  for (const group of [['left'], ['link'], ['top'], ['mid', 'end2']]) {
    const own = all.filter((b) => group.includes(b.id)), pts = own.flatMap((b) => b.pts), far = Math.max(...own.map((b) => b.half)) + B.reach;
    const lim = (f: (p: { x: number; z: number }) => number, o: number, sg: 1 | -1) => Math.round((sg * Math.max(...pts.map((p) => sg * f(p))) + sg * far - o) / g.cellSize);
    const [c0, c1, r0, r1] = [lim((p) => p.x, g.originX, -1), lim((p) => p.x, g.originX, 1), lim((p) => p.z, g.originZ, -1), lim((p) => p.z, g.originZ, 1)];
    const target = new Map<number, number>(), seeds: number[] = [];
    for (let r = Math.max(1, r0); r <= Math.min(g.rows - 2, r1); r++)
      for (let c = Math.max(1, c0); c <= Math.min(g.cols - 2, c1); c++) {
        const x = g.originX + c * g.cellSize, z = g.originZ + r * g.cellSize, i = r * g.cols + c;
        // (the height of the line beside it: each point by its nearness, to the sixth power, so that it changes smoothly in the inside of a bend as well)
        let [w, y, d, e] = [0, 0, Infinity, Infinity];
        let beyond = false;
        for (const b of own)
          b.pts.forEach((p, k) => {
            const q = Math.hypot(p.x - x, p.z - z), v = 1 / (q * q + 0.1) ** 3;
            (w += v), (y += v * p.y);
            e = Math.min(e, Math.max(0, q - b.half));
            if (q >= d) return;
            d = q;
            // (past a fixed end the path goes on over ground that stays: no round cap there)
            const along = (x - p.x) * p.ex + (z - p.z) * p.ez;
            beyond = !b.open ? (k === 0 && along < -1e-6 && b.id !== 'end2') || (k === b.pts.length - 1 && along > 1e-6) : false;
          });
        if (beyond || e >= B.reach || locked(x, z)) continue;
        y /= w;
        const ceil = y + e * tCut, floor = y - e * tFill;
        const to = before[i] + (Math.min(ceil, Math.max(floor, before[i])) - before[i]) * (1 - smoothstep(B.reach - 4, B.reach, e));
        if (Math.abs(to - before[i]) <= B.least) continue;
        target.set(i, to);
        if (e === 0) seeds.push(i);
      }
    for (const i of seeds) changed[i] = 1;
    for (let i = seeds.pop(); i !== undefined; i = seeds.pop()) {
      H[i] = target.get(i)!;
      for (const n of [i + 1, i - 1, i + g.cols, i - g.cols]) if (!changed[n] && target.has(n)) (changed[n] = 1), seeds.push(n);
    }
  }
  return changed;
}

/** What `clearEditedCells` (relief.ts) does: passed in, so this file reads nothing of the relief's. */
type ClearEdited = (b: LevelBuilder, changed: Uint8Array, before: ArrayLike<number>, withTrees?: boolean) => { decor: number; solids: { id: number; tag: string; at: [number, number, number] }[]; structures: number[] };

/** The last build's edit (for the tests). `terrain`: the ground it was made in, in the plan's own coordinates (the stretch copies it);
 *  `trees`: taken away after `clear` for their slope or their overhang */
export const FORK_BANK_LAST: {
  terrain: TerrainData | null; cells: number; moved: { i: number; x: number; z: number; was: number; now: number }[]; benches: Bench[];
  cleared: ReturnType<ClearEdited> | null; trees: number; bankDecor: { kind: string; tag?: string; x: number; z: number }[];
} = { terrain: null, cells: 0, moved: [], benches: [], cleared: null, trees: 0, bankDecor: [] };

const TREES = new Set(['pine', 'maple', 'blossom', 'bamboo']);

export function applyForkBank(b: LevelBuilder, journey: boolean, clear: ClearEdited, paths: readonly Road[]): number {
  Object.assign(FORK_BANK_LAST, { terrain: null, cells: 0, moved: [], benches: [], cleared: null, trees: 0, bankDecor: [] });
  if (!FORK_BANK_ON.on || !journey) return 0;
  const B = FORK_BANK, t = b.terrain, before = Float64Array.from(t.heights);
  const old = new Heightfield({ ...t, heights: Array.from(before) }), hf = new Heightfield(t);
  const water = new PhysicsWorld({ terrain: old.data, solids: [], zones: [], rivers: b.rivers } as unknown as Level);
  const roads = paths.filter((p) => B.roads.includes(p.id));
  const wet = (x: number, z: number, m: number) => {
    for (let dx = -m; dx <= m; dx += 0.5) for (let dz = -m; dz <= m; dz += 0.5) if (water.waterAt(x + dx, z + dz)) return true;
    return false;
  };
  // (natural pieces by the rule of `clearEditedCells`: they go with their ground)
  const built = b.solids.filter((s) => s.tag !== 'trunk' && !(s.material === 'rock' && (s.tag === undefined || s.tag === 'rock'))).map((s) => s.box);
  const cs = t.cellSize + 0.01;
  const locked = (x: number, z: number) =>
    (x <= B.gates.x && z >= B.gates.z0 && z <= B.gates.z1) ||
    B.keep.some((k) => x >= k.x0 && x <= k.x1 && z >= k.z0 && z <= k.z1) ||
    roads.some((p) => segD(x, z, p.points) < p.width / 2 + B.roadside) ||
    built.some((q) => x > q.min.x - cs && x < q.max.x + cs && z > q.min.z - cs && z < q.max.z + cs) ||
    wet(x, z, B.wet);
  const all = benches(old), changed = shapeForkBank(t.heights, t, all, locked);
  const moved: typeof FORK_BANK_LAST.moved = [];
  changed.forEach((c, i) => {
    if (!c) return;
    moved.push({ i, x: t.originX + (i % t.cols) * t.cellSize, z: t.originZ + Math.floor(i / t.cols) * t.cellSize, was: before[i], now: t.heights[i] });
    // (what is dug is bare earth; a shore or a path keeps its paint)
    if (t.paint && t.heights[i] < before[i] - 0.05 && t.paint[i] < 3) t.paint[i] = 0;
  });
  const cleared = clear(b, changed, before, true);
  const trees = seatTrees(b, hf, changed);
  Object.assign(FORK_BANK_LAST, { terrain: t, cells: moved.length, moved, benches: all, cleared, trees, bankDecor: dress(b, hf, old, all, changed, (x, z) => wet(x, z, 1) || roads.some((p) => segD(x, z, p.points) < p.width / 2 + 0.6)) });
  return moved.length;
}

const onCell = (t: Grid, changed: Uint8Array, x: number, z: number): boolean => {
  const i = Math.floor((z - t.originZ) / t.cellSize) * t.cols + Math.floor((x - t.originX) / t.cellSize);
  return !!(changed[i] || changed[i + 1] || changed[i + t.cols] || changed[i + t.cols + 1]);
};

/** The trees `clearEditedCells` left on edited cells: off a steep face and off a lip with their trunks, the others set into the new ground. */
function seatTrees(b: LevelBuilder, hf: Heightfield, changed: Uint8Array): number {
  const T = FORK_BANK.tree;
  let gone = 0;
  for (let i = b.decor.length - 1; i >= 0; i--) {
    const d = b.decor[i];
    if (!TREES.has(d.kind) || !onCell(b.terrain, changed, d.pos.x, d.pos.z)) continue;
    const { x, z } = d.pos, y = hf.height(x, z);
    const k = b.solids.findIndex((s) => s.tag === 'trunk' && Math.hypot((s.box.min.x + s.box.max.x) / 2 - x, (s.box.min.z + s.box.max.z) / 2 - z) < 0.05);
    const r = k < 0 ? 0.3 : (b.solids[k].box.max.x - b.solids[k].box.min.x) / 2;
    const low = Math.min(...[[r, 0], [-r, 0], [0, r], [0, -r]].map(([dx, dz]) => hf.height(x + dx, z + dz)));
    if (hf.slopeDeg(x, z) > T.slope || y - low > T.hang) {
      b.decor.splice(i, 1);
      if (k >= 0) b.solids.splice(k, 1);
      gone++;
      continue;
    }
    const dy = y - T.sink - d.pos.y;
    d.pos.y += dy;
    if (k >= 0) (b.solids[k].box.min.y += dy), (b.solids[k].box.max.y += dy);
  }
  return gone;
}

/** What grows on the new earth (drawn only, no solid): stones, ferns and bushes at the foot of a bank, red maple scrub, bushes and ferns on a shoulder. By a
 *  stream of its own, on edited cells alone. */
function dress(b: LevelBuilder, hf: Heightfield, old: Heightfield, all: readonly Bench[], changed: Uint8Array, no: (x: number, z: number) => boolean): typeof FORK_BANK_LAST.bankDecor {
  const D = FORK_BANK.dress, rng = new Rng(0x0f0b), out: typeof FORK_BANK_LAST.bankDecor = [];
  const off = (x: number, z: number) => Math.min(...all.flatMap((q) => q.pts.map((p) => Math.hypot(p.x - x, p.z - z))));
  for (const q of all)
    for (let s = 0.6; s < q.pts[q.pts.length - 1].s; s += D.every)
      for (const side of [1, -1]) {
        const [k, a, u, yaw, v] = [rng.next(), rng.next(), rng.next(), rng.range(0, Math.PI * 2), rng.next()];
        const p = q.pts.reduce((m, c) => (Math.abs(c.s - s) < Math.abs(m.s - s) ? c : m));
        const at = (d: number): XZ => [p.x + p.ez * side * d + p.ex * (a - 0.5), p.z - p.ex * side * d + p.ez * (a - 0.5)];
        const [ex, ez] = at(q.half + 1.5), up = old.height(ex, ez) > p.y + 0.4;
        const put = (kind: 'rock' | 'grass' | 'maple', d: number, scale: number, tag?: string): boolean => {
          const [x, z] = at(d);
          // (off the other bench too, where the two part)
          if (off(x, z) < (kind === 'maple' ? D.clearTall : D.clear) || !onCell(b.terrain, changed, x, z) || no(x, z) || hf.slopeDeg(x, z) > (kind === 'grass' ? 64 : D.slope)) return false;
          b.decorAt(kind, x, z, { y: hf.height(x, z) - (kind === 'rock' ? 0.08 : 0), yaw, scale, seed: 1 + Math.floor(v * 1e6), tag });
          out.push({ kind, x, z, ...(tag ? { tag } : {}) });
          return true;
        };
        if (up) {
          if (k < 0.3) put('rock', D.low + 0.5 * u, 0.24 + 0.18 * v);
          else put('grass', D.low + 2.2 * u, 0.75 + 0.4 * v, k < 0.72 ? 'fern' : 'bush');
        } else if (k > 0.5 || !put('maple', D.tall + 0.5 * u, 0.5 + 0.3 * v, 'shrub')) put('grass', D.low + 1.8 * u, 0.75 + 0.4 * v, k < 0.75 ? 'bush' : 'fern');
      }
  return out;
}
