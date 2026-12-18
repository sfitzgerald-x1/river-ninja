// THE REACH CLOSURE (stage 1.1b, plan §11.2a): every surface the real motor can stand on, from an arena's floor and its
// approach, relaying through every surface reached. A surface is reached from a stood one when it is ≤ REACH.up higher
// and ≤ REACH.across away (sprint + double jump + air dash: MOTOR_REACH's 18 m) along an arc that clears everything in
// between (no obstacle top on the straight x/z line above the stood surface + REACH.up). Deep-water HAZARD cells are
// no way on (the player is returned); calm water is swum / run on. Checks (ascent/validate.ts): nothing beyond the HARD
// line (the way on past the seal) is ever reached with the seals closed, and every reached top on or near the arena pad
// is cover (≤ 0.6 m), a boss-usable deck (≤ 4.5 m) or a soft perimeter wall top (≤ 4 m).
import { MAX_WALK_SLOPE_DEG } from '../../core/contract';
import type { Level, Solid } from '../../core/contract';
import { box3, boxesOverlap, type Box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { ASCENT } from './layout';

/** MOTOR_REACH (src/mechanics/shared/motorReach.ts, mirrored): ≤ 7.5 m up from the last stood surface; 18 m across when
 *  the landing is ≤ 2 m higher, 14 m when higher; thin stems (faces < 1.2 m) are only landed on (double jump ≤ 3.5 m). */
export const REACH = { up: 7.5, across: 18, acrossUp: 14, flatRise: 2, stem: 1.2, landOn: 3.5 } as const;
const C = 1; // cell size (m)

export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}
export interface CNode {
  x: number;
  z: number;
  y: number;
  solid: Solid | null;
}
export interface Closure {
  nodes: CNode[];
  reached: Uint8Array;
  /** For each reached node, the node it was reached from (−1 for a start). */
  parent: Int32Array;
  /** The relay chain that reached node i (start first): "(x, y, z) tag" strings. */
  chain(i: number): string[];
  /** Reached nodes within a rect (x/z). */
  reachedIn(r: Rect): CNode[];
}

/**
 * The closure over `dom` from the surfaces nearest each start (x, z, y), with `extra` boxes (closed seals / gates) as
 * solids.
 */
export function reachClosure(level: Level, dom: Rect, starts: { x: number; z: number; y: number }[], extra: Box3[] = []): Closure {
  const solids: Solid[] = [...level.solids, ...extra.map((b, i) => ({ id: 96000 + i, box: b, material: 'wood' as const, tag: 'door' }))];
  const phys = new PhysicsWorld({ ...level, solids });
  const nx = Math.ceil((dom.x1 - dom.x0) / C);
  const nz = Math.ceil((dom.z1 - dom.z0) / C);
  const hazards = level.zones.filter((z) => z.kind === 'deepWater' || z.kind === 'killVolume');
  const nodes: CNode[] = [];
  const cell: number[][] = Array.from({ length: nx * nz }, () => []);
  // the solids over each cell (an arc must pass above every solid on its line except the take-off and landing ones)
  const cellSolids: Solid[][] = Array.from({ length: nx * nz }, () => []);
  const idx = (x: number, z: number) => {
    const c = Math.floor((x - dom.x0) / C);
    const r = Math.floor((z - dom.z0) / C);
    return c < 0 || r < 0 || c >= nx || r >= nz ? -1 : r * nx + c;
  };
  const add = (n: CNode) => {
    const k = idx(n.x, n.z);
    if (k < 0) return;
    if (cell[k].some((i) => Math.abs(nodes[i].y - n.y) < 0.1)) return;
    cell[k].push(nodes.length);
    nodes.push(n);
  };
  const inHazard = (x: number, z: number, y: number) => hazards.some((h) => boxesOverlap(h.box, box3(x - 0.3, y - 0.05, z - 0.3, x + 0.3, y + 1.6, z + 0.3)));
  for (let r = 0; r < nz; r++)
    for (let c = 0; c < nx; c++) {
      const x = dom.x0 + (c + 0.5) * C;
      const z = dom.z0 + (r + 0.5) * C;
      cellSolids[r * nx + c] = phys.querySolids(box3(x - C / 2, -1e4, z - C / 2, x + C / 2, 1e4, z + C / 2));
      // the MOTOR's ground test (physics: grounded where the terrain's normal is within MAX_WALK_SLOPE_DEG), sampled at
      // the cell's centre and four points ± 0.35 m: a body finds footing anywhere in the cell where the ground is
      // walkable, so the cell's node stands at the highest walkable sample (a cell-centre slope alone understated it)
      let best: { x: number; z: number; y: number } | null = null;
      for (const [dx, dz] of [[0, 0], [0.35, 0.35], [-0.35, 0.35], [0.35, -0.35], [-0.35, -0.35]]) {
        const sx = x + dx;
        const sz = z + dz;
        if (phys.terrain.slopeDeg(sx, sz) > MAX_WALK_SLOPE_DEG) continue;
        // (the body's feet rest on the HIGHEST ground under its footprint — the motor's rule — not the sample's own)
        let t = -Infinity;
        for (const [ex, ez] of [[0, 0], [0.35, 0.35], [-0.35, 0.35], [0.35, -0.35], [-0.35, -0.35]]) t = Math.max(t, phys.terrain.height(sx + ex, sz + ez));
        const w = phys.waterAt(sx, sz);
        const y = w && w.surfaceY > t ? w.surfaceY : t;
        if (!best || y > best.y) best = { x: sx, z: sz, y };
      }
      // (the body's box clears the slope by the step height: on a 49° face its uphill corner is ~0.3 m into the ground)
      if (best && !inHazard(best.x, best.z, best.y) && phys.isFree(box3(best.x - 0.25, best.y + 0.4, best.z - 0.25, best.x + 0.25, best.y + 1.95, best.z + 0.25))) add({ x, z, y: best.y, solid: null });
    }
  // every standable solid top: nodes over the cells it covers and at its centre
  for (const s of phys.querySolids(box3(dom.x0, -1e4, dom.z0, dom.x1, 1e4, dom.z1))) {
    const w = Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z);
    if (w < 0.12) continue;
    const y = s.box.max.y;
    const pts: [number, number][] = [[(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2]];
    for (let x = Math.ceil(s.box.min.x - 0.5) + 0.5; x < s.box.max.x; x += C) for (let z = Math.ceil(s.box.min.z - 0.5) + 0.5; z < s.box.max.z; z += C) pts.push([x, z]);
    for (const [x, z] of pts) {
      const hw = Math.min(0.2, w / 2 - 1e-3);
      if (!phys.isFree(box3(x - hw, y + 0.02, z - hw, x + hw, y + 1.6, z + hw))) continue;
      if (inHazard(x, z, y)) continue;
      add({ x, z, y, solid: s });
    }
  }
  const reached = new Uint8Array(nodes.length);
  const parent = new Int32Array(nodes.length).fill(-1);
  const queue: number[] = [];
  for (const st of starts) {
    const k = idx(st.x, st.z);
    if (k < 0 || !cell[k].length) continue;
    const i = cell[k].reduce((b, j) => (Math.abs(nodes[j].y - st.y) < Math.abs(nodes[b].y - st.y) ? j : b));
    if (!reached[i]) {
      reached[i] = 1;
      queue.push(i);
    }
  }
  const R = Math.ceil(REACH.across / C);
  /**
   * The arc from u to v clears every obstacle on the straight x/z line between them (samples every 0.25 m): the terrain
   * and every solid there except u's and v's own, their tops ≤ u.y + REACH.up (a landing higher than u lowers that
   * ceiling by the climb still to do).
   */
  const clear = (u: CNode, v: CNode) => {
    const ceil = u.y + REACH.up;
    const d = Math.hypot(v.x - u.x, v.z - u.z);
    const n = Math.max(1, Math.ceil(d / 0.25));
    for (let i = 1; i < n; i++) {
      const x = u.x + ((v.x - u.x) * i) / n;
      const z = u.z + ((v.z - u.z) * i) / n;
      if (phys.terrain.height(x, z) > ceil) return false;
      const k = idx(x, z);
      if (k < 0) continue;
      for (const s of cellSolids[k]) {
        if (s === u.solid || s === v.solid) continue;
        if (x < s.box.min.x || x > s.box.max.x || z < s.box.min.z || z > s.box.max.z) continue;
        if (s.box.max.y > ceil && s.box.min.y < ceil + 2) return false;
      }
    }
    return true;
  };
  while (queue.length) {
    const ui = queue.pop()!;
    const u = nodes[ui];
    const cu = Math.floor((u.x - dom.x0) / C);
    const ru = Math.floor((u.z - dom.z0) / C);
    for (let dr = -R; dr <= R; dr++) {
      const rr = ru + dr;
      if (rr < 0 || rr >= nz) continue;
      for (let dc = -R; dc <= R; dc++) {
        const cc = cu + dc;
        if (cc < 0 || cc >= nx) continue;
        if (dc * dc + dr * dr > R * R) continue;
        for (const vi of cell[rr * nx + cc]) {
          if (reached[vi]) continue;
          const v = nodes[vi];
          const h = Math.hypot(v.x - u.x, v.z - u.z);
          const dy = v.y - u.y;
          // a climbable face is climbed from its foot, whatever its height (vines, climbable trunks)
          const climb = !!v.solid?.climbable && h <= 3 && u.y >= v.solid.box.min.y - 1 && u.y <= v.solid.box.max.y;
          if (!climb) {
            if (dy > REACH.up) continue;
            // across: 18 m when the landing is ≤ 2 m higher (sprint + double jump + dash), 14 m when higher
            if (h > (dy <= REACH.flatRise ? REACH.across : REACH.acrossUp)) continue;
            // a thin stem (a face < 1.2 m: posts, trunks) is no run-up or grab surface: only landed on (≤ 3.5 m up)
            if (v.solid && Math.min(v.solid.box.max.x - v.solid.box.min.x, v.solid.box.max.z - v.solid.box.min.z) < REACH.stem && dy > REACH.landOn) continue;
            if (!clear(u, v)) continue;
          }
          reached[vi] = 1;
          parent[vi] = ui;
          queue.push(vi);
        }
      }
    }
  }
  return {
    nodes,
    reached,
    parent,
    chain(i: number) {
      const out: string[] = [];
      for (let k = i; k >= 0 && out.length < 60; k = parent[k]) {
        const n = nodes[k];
        out.unshift(`(${n.x.toFixed(1)}, ${n.y.toFixed(1)}, ${n.z.toFixed(1)})${n.solid ? ` ${n.solid.tag ?? 'solid'} ${n.solid.id}` : ''}`);
      }
      return out;
    },
    reachedIn(r: Rect) {
      return nodes.filter((n, i) => reached[i] && n.x >= r.x0 && n.x <= r.x1 && n.z >= r.z0 && n.z <= r.z1);
    },
  };
}

/** Points along the layout's walked chain (x, y, z) with their arc length. */
export function pathChain(): { x: number; y: number; z: number; s: number }[] {
  const out: { x: number; y: number; z: number; s: number }[] = [];
  for (const p of ASCENT.paths)
    for (const q of p.points) {
      const last = out[out.length - 1];
      if (last && last.x === q[0] && last.z === q[2]) continue;
      const s = last ? last.s + Math.hypot(q[0] - last.x, q[2] - last.z) : 0;
      out.push({ x: q[0], y: q[1], z: q[2], s });
    }
  return out;
}

/** Arc length along the chain of the point nearest (x, z). */
export function chainArc(chain: { x: number; z: number; s: number }[], x: number, z: number): { s: number; d: number } {
  let best = { s: 0, d: Infinity };
  for (let i = 1; i < chain.length; i++) {
    const a = chain[i - 1];
    const b = chain[i];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const L2 = dx * dx + dz * dz;
    const t = L2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / L2)) : 0;
    const d = Math.hypot(a.x + dx * t - x, a.z + dz * t - z);
    if (d < best.d) best = { s: a.s + Math.sqrt(L2) * t, d };
  }
  return best;
}

/** Probe points on the way on past a seal: the chain from 2 m to 40 m beyond it (x, y, z). */
export function beyondSeal(seal: Box3): { x: number; y: number; z: number }[] {
  const chain = pathChain();
  const s0 = chainArc(chain, (seal.min.x + seal.max.x) / 2, (seal.min.z + seal.max.z) / 2).s;
  const out: { x: number; y: number; z: number }[] = [];
  for (let s = s0 + 2; s <= s0 + 40; s += 2)
    for (let i = 1; i < chain.length; i++)
      if (chain[i].s >= s) {
        const a = chain[i - 1];
        const b = chain[i];
        const t = (s - a.s) / Math.max(1e-6, b.s - a.s);
        out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
        break;
      }
  return out;
}
