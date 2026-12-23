// THE WALKING FLOOD the palace's proofs share (`gates.test.ts`: the barred gates; `reach.test.ts`: what the air spin opens): a PLAYER
// BODY moved through the real `moveAndCollide` from cell to cell (0.5 m), walking, dropping and sliding; no jump, no climb.
import { FIXED_DT, type Level } from '../../../core/contract';
import { box3, type Box3, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { MOVE } from '../../../mechanics/shared/tuning';
import { BODY } from '../../metrics';

export const R = BODY.player.radius, H = BODY.player.height, STEP = MOVE.stepHeight;
export const E = 1e-6;

export const crosses = (a: Box3, b: Box3) => a.min.x < b.max.x - E && b.min.x < a.max.x - E && a.min.y < b.max.y - E && b.min.y < a.max.y - E && a.min.z < b.max.z - E && b.min.z < a.max.z - E;
export const holds = (b: Box3, p: Vec3) => p.x >= b.min.x && p.x <= b.max.x && p.y >= b.min.y && p.y <= b.max.y && p.z >= b.min.z && p.z <= b.max.z;
export const bodyAt = (p: Vec3, r = R, h = H): Box3 => box3(p.x - r, p.y, p.z - r, p.x + r, p.y + h, p.z + r);
/** The level with the palace's own gates alone: a gate outside it (the four gatekeepers' at the stables, z 750, number 20) is none of its twelve. The palace's first
 *  bar is gate 1's door in the south, z 785.8. That all twelve are there, by number, is `gates.test.ts`: none of them can slip through here unseen. */
export const ownGates = (l: Level): Level => { l.barredGates = l.barredGates?.filter((g) => g.bar[0].min.z > 760); return l; };
export const show = (p: Vec3) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;

/** THE FLOOD: directed moves between standing places, found with no bar in the world; a set of shut bars then removes every move
 *  whose sweep meets one. (That a body never passes a bar is check 1's, by the physics itself with the bars solid.) */
export const C = 0.5, X0 = -70, X1 = 116, Z0 = 744, Z1 = 962;
export class Flood {
  readonly ph: PhysicsWorld;
  readonly at: Vec3[] = [];
  private readonly ids = new Map<string, number>();
  private readonly outs: (number[] | undefined)[] = [];
  private readonly sweeps = new Map<number, Box3>();
  constructor(readonly L: Level) {
    this.ph = new PhysicsWorld(L);
  }
  /** let a body fall to rest at x, z from `y`; null where it finds no footing within 40 m */
  private settle(x: number, y: number, z: number): Vec3 | null {
    const b = { pos: { x, y, z }, vel: { x: 0, y: 0, z: 0 }, radius: R, height: H };
    if (!this.ph.isFree(bodyAt({ x, y: y + 0.002, z }))) return null;
    for (let i = 0; i < 400; i++) {
      b.vel = { x: 0, y: -12, z: 0 };
      if (this.ph.moveAndCollide(b, FIXED_DT, { wasGrounded: i === 0, stepHeight: STEP, snapDown: MOVE.snapDown }).grounded) return Math.hypot(b.pos.x - x, b.pos.z - z) < 0.05 ? { ...b.pos } : null;
    }
    return null;
  }
  /** over ground too steep to stand on he slides down it: to the first standing place (one way: nothing walks back up) */
  private slide(at: Vec3): Vec3 | null {
    const b = { pos: { ...at }, vel: { x: 0, y: 0, z: 0 }, radius: R, height: H }, t = (x: number, z: number) => this.ph.terrainHeight(x, z);
    for (let i = 0; i < 400; i++) {
      const gx = t(b.pos.x + 0.35, b.pos.z) - t(b.pos.x - 0.35, b.pos.z), gz = t(b.pos.x, b.pos.z + 0.35) - t(b.pos.x, b.pos.z - 0.35), l = Math.hypot(gx, gz) || 1;
      b.vel = { x: (-gx / l) * 6, y: -12, z: (-gz / l) * 6 };
      if (!this.ph.moveAndCollide(b, FIXED_DT, { wasGrounded: false, stepHeight: 0, snapDown: 0 }).grounded) continue;
      const cx = (Math.floor(b.pos.x / C) + 0.5) * C, cz = (Math.floor(b.pos.z / C) + 0.5) * C, p = this.settle(cx, b.pos.y + 0.4, cz);
      if (p && Math.abs(p.y - b.pos.y) < 1) return p;
    }
    return null;
  }
  private node(p: Vec3): number {
    const k = `${Math.floor(p.x / C)},${Math.floor(p.z / C)},${Math.round(p.y * 5)}`;
    let id = this.ids.get(k);
    if (id === undefined) { this.ids.set(k, (id = this.at.length)); this.at.push(p); }
    return id;
  }
  /** the standing place nearest a point (its cell, else a cell beside it) */
  start(x: number, z: number, y?: number, avoid: Box3[] = []): number {
    for (const [dx, dz] of [[0, 0], [C, 0], [-C, 0], [0, C], [0, -C]]) {
      const cx = (Math.floor((x + dx) / C) + 0.5) * C, cz = (Math.floor((z + dz) / C) + 0.5) * C;
      const p = this.settle(cx, (y ?? this.ph.groundHeight(cx, cz, this.ph.terrainHeight(cx, cz) + 1.5).y) + 0.5, cz);
      if (p && !avoid.some((b) => crosses(b, bodyAt(p)))) return this.node(p);
    }
    throw new Error(`no standing place at (${x}, ${z})`);
  }
  /** the moves out of a standing place: walked (or dropped) one cell in each direction by the physics */
  private from(n: number): number[] {
    let out = this.outs[n];
    if (out) return out;
    out = this.outs[n] = [];
    const a = this.at[n];
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const tx = a.x + dx * C, tz = a.z + dz * C;
      if (tx < X0 || tx > X1 || tz < Z0 || tz > Z1) continue;
      const b = { pos: { ...a }, vel: { x: 0, y: 0, z: 0 }, radius: R, height: H };
      let g = true;
      for (let i = 0; i < 6; i++) {
        const left = (tx - b.pos.x) * dx + (tz - b.pos.z) * dz;
        if (left < 0.01) break;
        const v = Math.min(9, left / FIXED_DT);
        b.vel = { x: dx * v, y: g ? 0 : b.vel.y - 25 * FIXED_DT, z: dz * v };
        g = this.ph.moveAndCollide(b, FIXED_DT, { wasGrounded: g, stepHeight: STEP, snapDown: MOVE.snapDown }).grounded;
      }
      if (Math.hypot(b.pos.x - tx, b.pos.z - tz) > 0.03) continue;
      const p = this.settle(tx, b.pos.y, tz) ?? this.slide(b.pos);
      if (!p) continue;
      const m = this.node(p);
      if (m === n || out.includes(m)) continue;
      out.push(m);
      const top = Math.max(a.y, b.pos.y, p.y) + H;
      this.sweeps.set(n * 1e6 + m, box3(Math.min(a.x, tx, p.x) - R, Math.min(a.y, p.y), Math.min(a.z, tz, p.z) - R, Math.max(a.x, tx, p.x) + R, top, Math.max(a.z, tz, p.z) + R));
    }
    return out;
  }
  /** every standing place reached from `starts` with `bars` shut */
  reach(starts: number[], bars: Box3[]): Set<number> {
    const seen = new Set(starts), q = [...starts];
    while (q.length) {
      const n = q.pop()!;
      for (const m of this.from(n)) {
        if (seen.has(m)) continue;
        const s = this.sweeps.get(n * 1e6 + m)!;
        if (bars.some((b) => crosses(b, s))) continue;
        seen.add(m);
        q.push(m);
      }
    }
    return seen;
  }
  /** the shortest walk from `st` that meets `first` and then (there or later) `then`: its length in cells and where it ends */
  walk(st: number, first: (n: number) => boolean, then: (n: number) => boolean, bars: Box3[]): { cells: number; end: number } | null {
    let ring: [number, number][] = [[st, first(st) ? 1 : 0]];
    const seen = [new Set<number>(), new Set<number>()];
    seen[ring[0][1]].add(st);
    for (let d = 0; ring.length; d++) {
      const next: [number, number][] = [];
      for (const [n, k] of ring) {
        if (k && then(n)) return { cells: d, end: n };
        for (const m of this.from(n)) {
          const j = k || first(m) ? 1 : 0;
          if (seen[j].has(m) || bars.some((b) => crosses(b, this.sweeps.get(n * 1e6 + m)!))) continue;
          seen[j].add(m);
          next.push([m, j]);
        }
      }
      ring = next;
    }
    return null;
  }
  /** those of `within` that can reach one of `goals` with `bars` shut (moves run backwards) */
  canReach(goals: Set<number>, within: Set<number>, bars: Box3[]): Set<number> {
    const back = new Map<number, number[]>();
    for (const n of within) for (const m of this.from(n)) {
      if (!within.has(m) || bars.some((b) => crosses(b, this.sweeps.get(n * 1e6 + m)!))) continue;
      let a = back.get(m);
      if (!a) back.set(m, (a = []));
      a.push(n);
    }
    const seen = new Set([...goals].filter((g) => within.has(g))), q = [...seen];
    while (q.length) for (const n of back.get(q.pop()!) ?? []) if (!seen.has(n)) { seen.add(n); q.push(n); }
    return seen;
  }
}

export const cell = (x: number, z: number) => `${Math.floor(x / C)},${Math.floor(z / C)}`;
export const near = (x: number, z: number) => [[0, 0], [C, 0], [-C, 0], [0, C], [0, -C]].map(([a, b]) => cell(x + a, z + b));
