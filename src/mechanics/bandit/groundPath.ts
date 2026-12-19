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
  y: number;
  ok: boolean;
}

const caches = new WeakMap<PhysicsWorld, Map<string, Map<number, Cell>>>();
const key = (i: number, j: number) => i * 1_000_003 + j;

/** A walking body's ground planner (one per body shape; the cell cache is shared by every planner of that shape). */
export class GroundPlanner {
  private readonly cells: Map<number, Cell>;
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
  }

  /** The cell at grid (i, j): its floor height and whether the body stands there. */
  cell(i: number, j: number): Cell {
    const k = key(i, j);
    let c = this.cells.get(k);
    if (c) return c;
    const x = i * GRID.cell;
    const z = j * GRID.cell;
    const t = this.phys.terrainHeight(x, z);
    const g = this.phys.groundHeight(x, z, t + GRID.deckAbove);
    const y = Number.isFinite(g.y) ? Math.max(g.y, t) : t;
    const feet = { x, y, z };
    const r = this.radius * GRID.bodyMul;
    const box: Box3 = bodyBox({ pos: { x, y: y + MOVE.stepHeight + 0.02, z }, radius: r, height: this.height - MOVE.stepHeight - 0.05 });
    const w = this.phys.waterAt(x, z);
    const wet = w ? Math.max(0, w.surfaceY - y) : 0;
    const ok = this.phys.isFree(box) && !hazardFor(this.phys, feet, r, this.height) && wet <= this.maxWade;
    c = { y, ok };
    this.cells.set(k, c);
    return c;
  }

  private step(a: Cell, b: Cell): boolean {
    if (!b.ok) return false;
    const dy = b.y - a.y;
    return dy <= GRID.maxRise && -dy <= this.maxDrop;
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
      const here = k === start ? { y: from.y, ok: true } : this.cell(i, j);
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
      out.push({ x: i * c, y: this.cell(i, j).y, z: j * c });
    }
    out.reverse();
    out.push({ ...to });
    return out;
  }
}
