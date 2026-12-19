// OPEN CAMP PURSUIT (arena 1, user ruling: "if you leave, the King and his henchmen chase you … you can't shake the
// fight"): a coarse ground planner for a body that only WALKS (no hop, ledge or climb) — the Bandit King.
//
// The enemies' nav graph (enemies/nav.ts) treats all terrain as ONE surface and leaves ground-to-ground travel to the
// steerer; that is right for a blade, but the King, walking out of his camp after a player who ran over the river bridge
// and down the road, meets a river bank and a mountain ridge between them that no local steering rounds. This planner
// is an A* over a lazily sampled grid of GRID.cell m cells round the two ends:
//   a cell is walkable when the body (radius × GRID.bodyMul, the given height) stands free of solids on its floor — the
//   terrain, or a solid top within GRID.deckAbove of it (a bridge deck) — and not in a hazard (deep water, a kill
//   volume); two neighbouring cells connect when the rise is ≤ GRID.maxRise and the drop ≤ the body's maxDrop.
// Cells are cached per PhysicsWorld and body shape (static geometry: a gate's state at first sampling is kept). Each
// query is bounded (GRID.maxNodes expansions): no route within the budget returns null — the caller keeps closing on
// the straight line (never "unreachable" on that alone).
import type { Box3, Vec3 } from '../../core/math';
import { bodyBox, type PhysicsWorld } from '../../core/physics';
import { MOVE } from '../shared/tuning';
import { hazardFor } from './common';

export const GRID = {
  cell: 1.5, // m
  bodyMul: 0.95, // × the body radius a cell must hold (his straight-line check uses the same)
  maxRise: 0.9, // m between neighbouring cells (a 31° slope over 1.5 m; a riser taller than this is a wall)
  deckAbove: 4.5, // m: a solid top this far above the terrain is a floor (a bridge deck, a camp platform)
  maxNodes: 12000, // A* expansions per query
  margin: 25, // m the search window extends beyond the two ends
};

interface Cell {
  /** Where in the cell the body stands (its centre, or the first offset that fits — a narrow way off the cell line). */
  x: number;
  z: number;
  y: number;
  ok: boolean;
}
/** Offsets (m) tried inside a cell whose centre does not hold the body, nearest first: a 2 m corridor for a 1.6 m body
 *  leaves a 0.4 m band of centres, so the 0.375 m spacing always finds one (measured: every offset routes). */
const OFFSETS: [number, number][] = (() => {
  const v = [0, -0.375, 0.375, -0.7, 0.7];
  const out: [number, number][] = [];
  for (const a of v) for (const b of v) out.push([a, b]);
  return out.sort((p, q) => Math.hypot(...p) - Math.hypot(...q));
})();

const caches = new WeakMap<PhysicsWorld, Map<string, Map<number, Cell>>>();
const edgeCaches = new WeakMap<PhysicsWorld, Map<string, Map<string, boolean>>>();
const key = (i: number, j: number) => i * 1_000_003 + j;

/** A walking body's ground planner (one per body shape; the cell cache is shared by every planner of that shape). */
export class GroundPlanner {
  private readonly cells: Map<number, Cell>;
  /** Passage between two neighbouring cells' points (keyed by both cells; shared like the cells). */
  private readonly edges: Map<string, boolean>;
  /** Cells sampled by the last query, expansions it made (bench / tests). */
  lastExpanded = 0;

  constructor(
    private readonly phys: PhysicsWorld,
    private readonly radius: number,
    private readonly height: number,
    private readonly maxDrop: number,
    /** Water deeper than this over a cell's floor is no way (Infinity: any river the hazards allow). */
    private readonly maxWade: number = Infinity,
  ) {
    let byShape = caches.get(phys);
    if (!byShape) caches.set(phys, (byShape = new Map()));
    const k = `${radius}:${height}:${maxDrop}:${maxWade}`;
    let c = byShape.get(k);
    if (!c) byShape.set(k, (c = new Map()));
    this.cells = c;
    let byShapeE = edgeCaches.get(phys);
    if (!byShapeE) edgeCaches.set(phys, (byShapeE = new Map()));
    let e = byShapeE.get(k);
    if (!e) byShapeE.set(k, (e = new Map()));
    this.edges = e;
  }

  /** The cell at grid (i, j): its floor height and whether the body stands there. */
  cell(i: number, j: number): Cell {
    const k = key(i, j);
    let c = this.cells.get(k);
    if (c) return c;
    const cx = i * GRID.cell;
    const cz = j * GRID.cell;
    const r = this.radius * GRID.bodyMul;
    c = null as unknown as Cell;
    // the floor near the terrain first (the ground, a low step), then a solid top up to deckAbove over it (a bridge deck,
    // a platform) — never a wall's top while the ground beside it holds the body
    pass: for (const high of [false, true])
      for (const [ox, oz] of OFFSETS) {
        const x = cx + ox;
        const z = cz + oz;
        const t = this.phys.terrainHeight(x, z);
        const g = this.phys.groundHeight(x, z, t + (high ? GRID.deckAbove : MOVE.stepHeight + 0.05));
        const y = Number.isFinite(g.y) ? Math.max(g.y, t) : t;
        if (high && y <= t + MOVE.stepHeight + 0.05) break; // no deck over this cell
        const box: Box3 = bodyBox({ pos: { x, y: y + MOVE.stepHeight + 0.02, z }, radius: r, height: this.height - MOVE.stepHeight - 0.05 });
        const w = this.phys.waterAt(x, z);
        const wet = w ? Math.max(0, w.surfaceY - y) : 0;
        const ok = this.phys.isFree(box) && !hazardFor(this.phys, { x, y, z }, r, this.height) && wet <= this.maxWade;
        if (!c) c = { x, z, y, ok };
        if (ok) {
          c = { x, z, y, ok };
          break pass;
        }
        if (ox === 0 && oz === 0 && this.phys.isFree(box)) break; // a hazard / deep water there, not a solid: no offset helps
      }
    this.cells.set(k, c);
    return c;
  }

  /**
   * Sample the cells within `radius` of `center` ahead of time, at most `budget` a call (a ring cursor: call it every
   * step while nothing needs the grid — the King does while he waits at his post, so his first chase never pays for
   * the grid in one frame). True once the disc is done.
   */
  warm(center: Vec3, radius: number, budget: number): boolean {
    const c = GRID.cell;
    const n = Math.ceil(radius / c);
    const ci = Math.round(center.x / c);
    const cj = Math.round(center.z / c);
    const side = 2 * n + 1;
    let done = 0;
    while (this.warmAt < side * side && done < budget) {
      const di = (this.warmAt % side) - n;
      const dj = Math.floor(this.warmAt / side) - n;
      this.warmAt++;
      if (di * di + dj * dj > n * n) continue;
      if (!this.cells.has(key(ci + di, cj + dj))) {
        this.cell(ci + di, cj + dj);
        done++;
      }
    }
    return this.warmAt >= side * side;
  }
  private warmAt = 0;

  private step(a: Cell, b: Cell): boolean {
    if (!b.ok) return false;
    const dy = b.y - a.y;
    return dy <= GRID.maxRise && -dy <= this.maxDrop;
  }
  /**
   * Nothing solid stands on the straight line between two cells' points (a cell's point may sit anywhere inside it, so a
   * wall thinner than a cell can stand between two cells that both hold the body): a thin box sampled every 0.3 m along it (solids only: never below the terrain there),
   * its floor at the higher end (a lower end's step is the step rule's). Cached per cell pair; `ak` null = an uncached
   * start point.
   */
  private passable(a: Cell, b: Cell, ak: number | null, bk: number): boolean {
    const ek = ak === null ? null : ak < bk ? `${ak}|${bk}` : `${bk}|${ak}`;
    if (ek) {
      const hit = this.edges.get(ek);
      if (hit !== undefined) return hit;
    }
    // a thin probe (half the body's radius): it catches a wall between the two points — a palisade thinner than a cell —
    // without re-judging the squeeze itself, which each cell's own body test already did
    const r = this.radius * 0.5;
    const y = Math.max(a.y, b.y);
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.ceil(d / 0.3));
    let ok = true;
    for (let s = 1; s < n && ok; s++) {
      const x = a.x + ((b.x - a.x) * s) / n;
      const z = a.z + ((b.z - a.z) * s) / n;
      // solids only: the terrain between the points (a bank, a bump) is the cells' and the step rule's business
      const fy = Math.max(y, this.phys.terrainHeight(x, z));
      ok = this.phys.isFree(bodyBox({ pos: { x, y: fy + MOVE.stepHeight + 0.02, z }, radius: r, height: this.height - MOVE.stepHeight - 0.05 }));
    }
    if (ek) this.edges.set(ek, ok);
    return ok;
  }

  /**
   * A walking route from `from` to within one cell of `to` (feet points along cell centres, the first after `from`) —
   * ending on a floor within `goalDy` of `to`'s height — or null (no route inside the budget / window).
   */
  path(from: Vec3, to: Vec3, goalDy = Infinity): Vec3[] | null {
    const c = GRID.cell;
    const si = Math.round(from.x / c);
    const sj = Math.round(from.z / c);
    const gi = Math.round(to.x / c);
    const gj = Math.round(to.z / c);
    const m = Math.ceil(GRID.margin / c);
    const lo = { i: Math.min(si, gi) - m, j: Math.min(sj, gj) - m };
    const hi = { i: Math.max(si, gi) + m, j: Math.max(sj, gj) + m };
    const h = (i: number, j: number) => Math.hypot(i - gi, j - gj);
    const start = key(si, sj);
    const gScore = new Map<number, number>([[start, 0]]);
    const came = new Map<number, number>();
    const pos = new Map<number, [number, number]>([[start, [si, sj]]]);
    // a binary heap of [f, key]
    const heap: [number, number][] = [[h(si, sj), start]];
    const push = (f: number, k: number) => {
      heap.push([f, k]);
      let n = heap.length - 1;
      while (n > 0) {
        const p = (n - 1) >> 1;
        if (heap[p][0] <= heap[n][0]) break;
        [heap[p], heap[n]] = [heap[n], heap[p]];
        n = p;
      }
    };
    const pop = (): [number, number] => {
      const top = heap[0];
      const last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        let n = 0;
        for (;;) {
          const l = 2 * n + 1;
          const r = l + 1;
          let s = n;
          if (l < heap.length && heap[l][0] < heap[s][0]) s = l;
          if (r < heap.length && heap[r][0] < heap[s][0]) s = r;
          if (s === n) break;
          [heap[s], heap[n]] = [heap[n], heap[s]];
          n = s;
        }
      }
      return top;
    };
    const closed = new Set<number>();
    let expanded = 0;
    let found: number | null = null;
    while (heap.length && expanded < GRID.maxNodes) {
      const [, k] = pop();
      if (closed.has(k)) continue;
      closed.add(k);
      expanded++;
      const [i, j] = pos.get(k)!;
      if (Math.abs(i - gi) <= 1 && Math.abs(j - gj) <= 1 && (k === start || Math.abs(this.cell(i, j).y - to.y) <= goalDy)) {
        found = k;
        break;
      }
      // the start stands on its own cell's floor when it is that floor give or take a step (a body a little above its
      // floor — wading, settling — must not probe its first steps from up there, into a bridge deck it stands under)
      const sc = k === start ? this.cell(si, sj) : null;
      const here = sc ? { x: from.x, z: from.z, y: sc.ok && Math.abs(sc.y - from.y) <= MOVE.stepHeight ? sc.y : from.y, ok: true } : this.cell(i, j);
      for (let di = -1; di <= 1; di++)
        for (let dj = -1; dj <= 1; dj++) {
          if (!di && !dj) continue;
          const ni = i + di;
          const nj = j + dj;
          if (ni < lo.i || ni > hi.i || nj < lo.j || nj > hi.j) continue;
          const nk = key(ni, nj);
          if (closed.has(nk)) continue;
          const nc = this.cell(ni, nj);
          if (!this.step(here, nc)) continue;
          if (!this.passable(here, nc, k === start ? null : k, nk)) continue;
          // a diagonal needs both orthogonal neighbours (no corner cutting past a post)
          if (di && dj && (!this.cell(i + di, j).ok || !this.cell(i, j + dj).ok)) continue;
          const g = gScore.get(k)! + (di && dj ? Math.SQRT2 : 1) + Math.abs(nc.y - here.y) * 0.5;
          if (g < (gScore.get(nk) ?? Infinity)) {
            gScore.set(nk, g);
            came.set(nk, k);
            pos.set(nk, [ni, nj]);
            push(g + h(ni, nj), nk);
          }
        }
    }
    this.lastExpanded = expanded;
    if (found === null) return null;
    const out: Vec3[] = [];
    for (let k: number | undefined = found; k !== undefined && k !== start; k = came.get(k)) {
      const [i, j] = pos.get(k)!;
      const cl = this.cell(i, j);
      out.push({ x: cl.x, y: cl.y, z: cl.z });
    }
    out.reverse();
    out.push({ ...to });
    return out;
  }
}
