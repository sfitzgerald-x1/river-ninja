// What holds the player in an arena: a reach flood over every surface a body can stand on, with the movement
// envelope as its rules (the motor about to land: walking into a wall never lifts you; a JUMP onto a ledge ≤ 2.2 m;
// a ledge grab of any edge ≤ 3.6 m; a jump at a PLAIN solid face runs up it to an edge ≤ 6.7 m — kick pairs reach the
// same; climbable faces / vines go any height; leaps across gaps ≤ 5 m to a landing ≤ 0.5 m higher, ≤ 1.5 m higher
// within 3 m with a grab). Terrain faces are never wall-run (grab only). Hazard water is never a way (it returns
// you); calm deep water is swum (feet 1.5 m under its surface).
//
// Used by the ascent's validator (arenas sealed: the entrance door + the seals closed, nothing but the arena is
// reached; the entrance open, the approach is reached and nothing beyond the seals) and by the containment table.
import type { Level, Solid } from '../../core/contract';
import { box3, boxesOverlap, type Box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';

export interface Envelope {
  name: string;
  /** Auto step (m). */
  step: number;
  /** Jump onto a ledge (m above the feet). */
  jump: number;
  /** Ledge grab of any edge, terrain included (m). */
  grab: number;
  /** Run up a plain SOLID face to its edge (m). */
  plain: number;
  /** Horizontal leap (m); 0: none. */
  leap: number;
  /** Climbable faces go any height. */
  climb: boolean;
}

/** A body that only walks (the walkable flood: step ≤ 0.45 m, any drop ≤ 0.45 m). */
export const WALK: Envelope = { name: 'walk', step: 0.45, jump: 0.45, grab: 0.45, plain: 0.45, leap: 0, climb: false };
/** The parkour envelope (movement's next motor; plan §9.3 + the lead's ruling). */
export const KICK: Envelope = { name: 'kick', step: 0.45, jump: 2.2, grab: 3.6, plain: 6.7, leap: 5, climb: true };

export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

interface Node {
  y: number;
  /** The solid whose top this is (null: terrain or water). */
  solid: Solid | null;
}

/** The standable surfaces of every column of a domain (0.5 m columns), for a given set of extra solids. */
export class Columns {
  readonly C = 0.5;
  readonly nx: number;
  readonly nz: number;
  readonly nodes: Node[][];
  readonly phys: PhysicsWorld;
  constructor(
    readonly level: Level,
    extra: Box3[],
    readonly dom: Rect,
    walkOnly = false,
  ) {
    const solids: Solid[] = [...level.solids, ...extra.map((b, i) => ({ id: 95000 + i, box: b, material: 'wood' as const, tag: 'door' }))];
    this.phys = new PhysicsWorld({ ...level, solids });
    const C = this.C;
    this.nx = Math.ceil((dom.x1 - dom.x0) / C);
    this.nz = Math.ceil((dom.z1 - dom.z0) / C);
    const hazards = level.zones.filter((z) => z.kind === 'deepWater' || z.kind === 'killVolume');
    const ph = this.phys;
    this.nodes = new Array(this.nx * this.nz);
    for (let r = 0; r < this.nz; r++)
      for (let c = 0; c < this.nx; c++) {
        const x = dom.x0 + (c + 0.5) * C;
        const z = dom.z0 + (r + 0.5) * C;
        const out: Node[] = [];
        const t = ph.terrain.height(x, z);
        const cands: Node[] = [];
        const w = ph.waterAt(x, z);
        if (w && w.depth > 1.2) cands.push({ y: w.surfaceY - 1.5, solid: null });
        else if (ph.terrain.slopeDeg(x, z) <= 50) cands.push({ y: t, solid: null });
        for (const s of ph.querySolids(box3(x - C / 2, t - 0.5, z - C / 2, x + C / 2, t + 200, z + C / 2))) if (s.box.max.y > t + 0.1) cands.push({ y: s.box.max.y, solid: s });
        for (const n of cands) {
          // a body there: its 0.6 m footprint on the surface, 1.6 m of headroom, no hazard
          const body = box3(x - 0.3, n.y + 0.05, z - 0.3, x + 0.3, n.y + 1.6, z + 0.3);
          if (!ph.isFree(body)) continue;
          if (hazards.some((h) => boxesOverlap(h.box, box3(x - 0.3, n.y - 0.05, z - 0.3, x + 0.3, n.y + 1.6, z + 0.3)))) continue;
          if (out.some((o) => Math.abs(o.y - n.y) < 0.05)) continue;
          if (walkOnly && n.solid && n.solid.climbable) continue;
          out.push(n);
        }
        this.nodes[r * this.nx + c] = out;
      }
  }
  centre(k: number): { x: number; z: number } {
    return { x: this.dom.x0 + ((k % this.nx) + 0.5) * this.C, z: this.dom.z0 + (Math.floor(k / this.nx) + 0.5) * this.C };
  }
  index(x: number, z: number): number {
    const c = Math.floor((x - this.dom.x0) / this.C);
    const r = Math.floor((z - this.dom.z0) / this.C);
    return c < 0 || r < 0 || c >= this.nx || r >= this.nz ? -1 : r * this.nx + c;
  }
}

export interface Reach {
  /** Reached column surfaces: key = column index, value = the reached node heights. */
  reached: Map<number, number[]>;
  cols: Columns;
  /** Does the flood stand anywhere in this column (any height)? */
  at(x: number, z: number): boolean;
  /** Did it stand within `r` m of (x, z)? */
  near(x: number, z: number, r: number): boolean;
  /** Reached columns outside a rect (grown by `margin`). */
  outside(rect: Rect, margin: number): { x: number; z: number; y: number }[];
  /** The highest surface reached inside a rect. */
  highest(rect: Rect): number;
  /** Did it touch the domain's edge (escaped the region studied)? */
  edge: boolean;
}

/** Flood every surface reachable from (x, z) — the surface nearest `y` there — under an envelope. */
export function reachFlood(cols: Columns, start: { x: number; z: number; y: number }, env: Envelope): Reach {
  const { nx, nz, nodes, phys } = cols;
  const reached = new Map<number, number[]>();
  const k0 = cols.index(start.x, start.z);
  let edge = false;
  const stack: [number, number][] = [];
  const mark = (k: number, y: number): void => {
    const a = reached.get(k);
    if (a?.some((v) => Math.abs(v - y) < 0.05)) return;
    if (a) a.push(y);
    else reached.set(k, [y]);
    stack.push([k, y]);
  };
  if (k0 >= 0 && nodes[k0].length) {
    const n = nodes[k0].reduce((b, n) => (Math.abs(n.y - start.y) < Math.abs(b.y - start.y) ? n : b));
    mark(k0, n.y);
  }
  const reachUp = (y: number, n: Node): boolean => {
    const dy = n.y - y;
    if (dy <= env.step) return true;
    if (dy <= env.jump || dy <= env.grab) return true;
    if (n.solid && dy <= env.plain && n.solid.box.min.y <= y + 1) return true;
    if (env.climb && n.solid?.climbable) return true;
    return false;
  };
  while (stack.length) {
    const [k, y] = stack.pop()!;
    const c = k % nx;
    const r = Math.floor(k / nx);
    if (c === 0 || r === 0 || c === nx - 1 || r === nz - 1) edge = true;
    let atEdge = false;
    for (const [dc, dr] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const cc = c + dc;
      const rr = r + dr;
      if (cc < 0 || rr < 0 || cc >= nx || rr >= nz) continue;
      const q = rr * nx + cc;
      let lower = true;
      for (const n of nodes[q]) {
        if (n.y >= y - 1) lower = false;
        if (n.y < y - env.step && env === WALK) continue; // a walker steps down ≤ step only
        if (n.y <= y + env.step || reachUp(y, n)) {
          // the passage: nothing body-high between the two column centres above the higher surface
          const top = Math.max(y, Math.min(n.y, y + env.step));
          const a = cols.centre(k);
          const b = cols.centre(q);
          if (n.y <= y + env.step && !phys.isFree(box3(Math.min(a.x, b.x) - 0.25, top + 0.45, Math.min(a.z, b.z) - 0.25, Math.max(a.x, b.x) + 0.25, top + 1.6, Math.max(a.z, b.z) + 0.25))) continue;
          mark(q, n.y);
        }
      }
      if (lower) atEdge = true;
      // a body cannot stand in the cell against a wall (its footprint overlaps the face): reach UP over that cell onto
      // the next one (a wall top, a ledge) — jumps, grabs, run-ups and climbs start a body-width off the face
      if (!nodes[q].length) {
        const c2 = c + 2 * dc;
        const r2 = r + 2 * dr;
        if (c2 >= 0 && r2 >= 0 && c2 < nx && r2 < nz) for (const n of nodes[r2 * nx + c2]) if (n.y > y + env.step && reachUp(y, n)) mark(r2 * nx + c2, n.y);
      }
    }
    // leaps from an edge: straight out along the four axes, to a landing ≤ 0.5 m higher (≤ 1.5 m within 3 m)
    if (env.leap > 0 && atEdge)
      for (const [dc, dr] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ])
        for (let d = 2; d * cols.C <= env.leap; d++) {
          const cc = c + dc * d;
          const rr = r + dr * d;
          if (cc < 0 || rr < 0 || cc >= nx || rr >= nz) break;
          const q = rr * nx + cc;
          const a = cols.centre(k);
          const b = cols.centre(q);
          // the flight: a body-high corridor 1.0–1.7 m over the take-off
          if (!phys.isFree(box3(Math.min(a.x, b.x) - 0.3, y + 1.0, Math.min(a.z, b.z) - 0.3, Math.max(a.x, b.x) + 0.3, y + 1.7, Math.max(a.z, b.z) + 0.3))) break;
          for (const n of nodes[q]) if (n.y <= y + (d * cols.C <= 3 ? 1.5 : 0.5) && n.y >= y - 12) mark(q, n.y);
        }
  }
  return {
    reached,
    cols,
    edge,
    at: (x, z) => reached.has(cols.index(x, z)),
    near: (x, z, rad) => {
      for (const k of reached.keys()) {
        const p = cols.centre(k);
        if (Math.hypot(p.x - x, p.z - z) <= rad) return true;
      }
      return false;
    },
    outside: (R, m) => {
      const out: { x: number; z: number; y: number }[] = [];
      for (const [k, ys] of reached) {
        const p = cols.centre(k);
        if (p.x < R.x0 - m || p.x > R.x1 + m || p.z < R.z0 - m || p.z > R.z1 + m) out.push({ ...p, y: Math.max(...ys) });
      }
      return out;
    },
    highest: (R) => {
      let h = -Infinity;
      for (const [k, ys] of reached) {
        const p = cols.centre(k);
        if (p.x >= R.x0 && p.x <= R.x1 && p.z >= R.z0 && p.z <= R.z1) h = Math.max(h, ...ys);
      }
      return h;
    },
  };
}
