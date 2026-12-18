// FIRE PATH: does burning ground (plus an optional candidate patch) still leave the player a walkable, unburnt route to
// a goal? A flood over a grid whose EDGES are validated, not only its nodes: an edge between two cell centres is open
// only if a player-width box swept along it is free of solids, the ground under its midpoint is supported (no drop
// deeper than a step) and no point of it burns the player. So a thin wall between two free cells blocks, and a doorway
// counts only if a player fits through it. Shaped for reuse (the Dragon Empress needs the same rule): a candidate to
// lift into shared.
import type { SimContext } from '../../../core/contract';
import type { Vec3 } from '../../../core/math';
import { clamp } from '../../../core/math';
import { fireField } from '../../shared/fire';
import { MOVE } from '../../shared/tuning';

export interface FirePathOptions {
  /** The area searched (x0 ≤ x ≤ x1, z0 ≤ z ≤ z1). */
  rect: { x0: number; z0: number; x1: number; z1: number };
  /** Grid step (m). */
  cell?: number;
  /** A patch being considered (centre on the ground, radius): it burns as if lit. */
  candidate?: { pos: Vec3; radius: number } | null;
  /** Burning ground this close to `from` does not block (the patch the player may already stand in). */
  freeAroundFrom?: number;
  /** Half-width of the swept player (m). */
  halfWidth?: number;
}

/** Is there an unburnt, supported, player-wide route from `from` to within one cell of `to`? */
export function fireLeavesPath(ctx: SimContext, from: Vec3, to: Vec3, o: FirePathOptions): boolean {
  const step = o.cell ?? 0.5;
  const hw = o.halfWidth ?? 0.35;
  const r = o.rect;
  const nx = Math.max(1, Math.floor((r.x1 - r.x0) / step));
  const nz = Math.max(1, Math.floor((r.z1 - r.z0) / step));
  const fire = fireField(ctx.physics);
  const free0 = o.freeAroundFrom ?? 0;
  const cx = (i: number) => r.x0 + (i + 0.5) * step;
  const cz = (j: number) => r.z0 + (j + 0.5) * step;
  const groundY = new Float64Array(nx * nz);
  const burnt = new Uint8Array(nx * nz);
  // the CANDIDATE is tested before any start exemption: an already-burning player may walk out of his existing patch,
  // but new fire is never "safe" to start in — a candidate over his own feet leaves no route
  if (o.candidate && Math.hypot(from.x - o.candidate.pos.x, from.z - o.candidate.pos.z) <= o.candidate.radius + hw) return false;
  const burnsAt = (x: number, y: number, z: number) => {
    if (o.candidate && Math.hypot(x - o.candidate.pos.x, z - o.candidate.pos.z) <= o.candidate.radius + hw) return true;
    if (Math.hypot(x - from.x, z - from.z) <= free0) return false;
    return fire.burns(ctx, { x, y, z }, 'player');
  };
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < nz; j++) {
      const g = ctx.physics.groundHeight(cx(i), cz(j), from.y + 1.0).y;
      const k = i * nz + j;
      groundY[k] = Number.isFinite(g) ? g : NaN;
      burnt[k] = Number.isFinite(g) && !burnsAt(cx(i), g, cz(j)) ? 0 : 1;
    }
  const edgeOpen = (a: number, b: number): boolean => {
    if (burnt[a] || burnt[b]) return false;
    const ai = Math.floor(a / nz);
    const aj = a % nz;
    const bi = Math.floor(b / nz);
    const bj = b % nz;
    const ya = groundY[a];
    const yb = groundY[b];
    if (Math.abs(ya - yb) > MOVE.stepHeight + 0.05) return false;
    const mx = (cx(ai) + cx(bi)) / 2;
    const mz = (cz(aj) + cz(bj)) / 2;
    const gm = ctx.physics.groundHeight(mx, mz, Math.max(ya, yb) + 0.5).y;
    if (!Number.isFinite(gm) || Math.max(ya, yb) - gm > MOVE.stepHeight + 0.05) return false; // a gap between the cells
    if (burnsAt(mx, gm, mz)) return false;
    const y0 = Math.max(ya, yb) + 0.3;
    const box = {
      min: { x: Math.min(cx(ai), cx(bi)) - hw, y: y0, z: Math.min(cz(aj), cz(bj)) - hw },
      max: { x: Math.max(cx(ai), cx(bi)) + hw, y: y0 + 1.3, z: Math.max(cz(aj), cz(bj)) + hw },
    };
    if (!ctx.physics.isFree(box)) return false;
    // a hazard is not a route: the player's footprint along the edge must touch no kill volume / deep water
    const foot = { min: { x: box.min.x, y: Math.min(ya, yb, gm), z: box.min.z }, max: { x: box.max.x, y: Math.max(ya, yb) + 1.6, z: box.max.z } };
    return !ctx.physics.inZone(foot, 'killVolume') && !ctx.physics.inZone(foot, 'deepWater');
  };
  const cell = (x: number, z: number) => clamp(Math.floor((x - r.x0) / step), 0, nx - 1) * nz + clamp(Math.floor((z - r.z0) / step), 0, nz - 1);
  const start = cell(from.x, from.z);
  const goal = cell(to.x, to.z);
  const gi = Math.floor(goal / nz);
  const gj = goal % nz;
  const seen = new Uint8Array(nx * nz);
  const q = new Int32Array(nx * nz);
  let head = 0;
  let tail = 0;
  q[tail++] = start;
  seen[start] = 1;
  burnt[start] = 0; // the player stands where he stands (in an EXISTING patch he may walk out; the candidate was checked above)
  while (head < tail) {
    const k = q[head++];
    const i = Math.floor(k / nz);
    const j = k % nz;
    if (Math.abs(i - gi) + Math.abs(j - gj) <= 1) return true;
    for (const [di, dj] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const a = i + di;
      const b = j + dj;
      if (a < 0 || b < 0 || a >= nx || b >= nz) continue;
      const kk = a * nz + b;
      if (seen[kk] || !edgeOpen(k, kk)) continue;
      seen[kk] = 1;
      q[tail++] = kk;
    }
  }
  return false;
}
