// FIRE PATH: does burning ground (plus an optional candidate patch) still leave the player a walkable, unburnt route to
// a goal? A flood over a grid whose EDGES are validated, not only its nodes: an edge between two cell centres is open
// only if a player-width box swept along it is free of solids, the ground under its midpoint is supported (no drop
// deeper than a step) and no point of it burns the player. So a thin wall between two free cells blocks, and a doorway
// counts only if a player fits through it. Shared by every fire-casting boss (the Shogun, the Dragon Empress).
//
// The START: fire already burning the player's FEET may be walked out of — those patches (and only those) are passable
// until the route first steps out of them; every other patch, and the candidate, block from the first edge.
import type { SimContext } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { clamp } from '../../core/math';
import { fireField } from './fire';
import { FIRE, MOVE } from './tuning';

export interface FirePathOptions {
  /** The area searched (x0 ≤ x ≤ x1, z0 ≤ z ≤ z1). */
  rect: { x0: number; z0: number; x1: number; z1: number };
  /** Grid step (m). */
  cell?: number;
  /** A patch being considered (centre on the ground, radius): it burns as if lit. */
  candidate?: { pos: Vec3; radius: number } | null;
  /** Several patches being considered together (a fire line's discs, a fan's patches): each blocks like `candidate`. */
  candidates?: { pos: Vec3; radius: number }[];
  /** Half-width of the swept player (m). */
  halfWidth?: number;
  /** Plain walkable reachability: burning ground (existing patches) does not block; candidates still do. */
  ignoreFire?: boolean;
}

/** Is there an unburnt, supported, player-wide route from `from` to `to` (validated to the goal's actual position)? */
export function fireLeavesPath(ctx: SimContext, from: Vec3, to: Vec3, o: FirePathOptions): boolean {
  return fireReachFrom(ctx, from, o).reaches(to);
}

const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

/**
 * ONE flood from `from` (the same validated edges and start-patch rule as fireLeavesPath), then `reaches(to)` for as many
 * goals as needed — each with its own validated final edge. fireLeavesPath is this with one goal.
 * It spreads towards the goal and only as far as that needs: a cell's ground and fire are read when the flood gets to it,
 * and it stops once the goal is reached (neither the order nor more reached cells change the answer). Ask it in the step
 * it was made in.
 */
export function fireReachFrom(ctx: SimContext, from: Vec3, o: FirePathOptions): { reaches(to: Vec3): boolean } {
  const step = o.cell ?? 0.5;
  const hw = o.halfWidth ?? 0.35;
  const r = o.rect;
  const nx = Math.max(1, Math.floor((r.x1 - r.x0) / step));
  const nz = Math.max(1, Math.floor((r.z1 - r.z0) / step));
  const fire = fireField(ctx.physics);
  const cx = (i: number) => r.x0 + (i + 0.5) * step;
  const cz = (j: number) => r.z0 + (j + 0.5) * step;
  // the CANDIDATE is never "safe" to start in: a candidate over the player's own feet leaves no route
  const cands = [...(o.candidate ? [o.candidate] : []), ...(o.candidates ?? [])];
  if (cands.some((c) => Math.hypot(from.x - c.pos.x, from.z - c.pos.z) <= c.radius + hw)) return { reaches: () => false };
  // the patches that burn the PLAYER (any faction but his) and, among them, those burning his starting feet
  const hostile = o.ignoreFire ? [] : fire.views().filter((v) => v.faction !== 'player');
  const covers = (v: { pos: Vec3; radius: number }, p: Vec3) => p.y >= v.pos.y - FIRE.below && p.y <= v.pos.y + FIRE.height && Math.hypot(p.x - v.pos.x, p.z - v.pos.z) <= v.radius;
  const startPatches = !o.ignoreFire && fire.burns(ctx, from, 'player') ? hostile.filter((v) => covers(v, from)) : [];
  const inStart = (p: Vec3) => startPatches.some((v) => covers(v, p));
  /** Burning that blocks always: the candidate, or a hostile patch the player did NOT start in. */
  const blocks = (p: Vec3) => {
    if (cands.some((q) => Math.hypot(p.x - q.pos.x, p.z - q.pos.z) <= q.radius + hw)) return true;
    if (o.ignoreFire || !fire.burns(ctx, p, 'player')) return false; // (water etc.: no patch burns there)
    return hostile.some((v) => !startPatches.includes(v) && covers(v, p));
  };
  /** A point inside a start patch: passable only while the route has not yet left them (state 0). */
  const startBurn = (p: Vec3) => startPatches.length > 0 && fire.burns(ctx, p, 'player') && inStart(p);

  const N = nx * nz;
  const groundY = new Float64Array(N);
  const other = new Uint8Array(N); // blocked for good
  const inS = new Uint8Array(N); // inside a start patch
  const known = new Uint8Array(N); // the three above are filled in
  const look = (k: number): void => {
    known[k] = 1;
    const p = { x: cx(Math.floor(k / nz)), y: 0, z: cz(k % nz) };
    const g = (p.y = ctx.physics.groundHeight(p.x, p.z, from.y + 1.0).y);
    groundY[k] = Number.isFinite(g) ? g : NaN;
    other[k] = !Number.isFinite(g) || blocks(p) ? 1 : 0;
    inS[k] = Number.isFinite(g) && startBurn(p) ? 1 : 0;
  };
  // a supported, player-wide, hazard-free connection between two ground points; `exited`: the route has already left
  // the start patches (they burn now)
  const segOpen = (ax: number, az: number, ya: number, bx: number, bz: number, yb: number, exited: boolean): boolean => {
    if (!Number.isFinite(ya) || !Number.isFinite(yb)) return false;
    if (Math.abs(ya - yb) > MOVE.stepHeight + 0.05) return false;
    const mx = (ax + bx) / 2;
    const mz = (az + bz) / 2;
    const gm = ctx.physics.groundHeight(mx, mz, Math.max(ya, yb) + 0.5).y;
    if (!Number.isFinite(gm) || Math.max(ya, yb) - gm > MOVE.stepHeight + 0.05) return false; // a gap between the cells
    const mid = { x: mx, y: gm, z: mz };
    if (blocks(mid) || (exited && startBurn(mid))) return false;
    const y0 = Math.max(ya, yb) + 0.3;
    const box = {
      min: { x: Math.min(ax, bx) - hw, y: y0, z: Math.min(az, bz) - hw },
      max: { x: Math.max(ax, bx) + hw, y: y0 + 1.3, z: Math.max(az, bz) + hw },
    };
    if (!ctx.physics.isFree(box)) return false;
    // a hazard is not a route: the player's footprint along the edge must touch no kill volume / deep water
    const foot = { min: { x: box.min.x, y: Math.min(ya, yb, gm), z: box.min.z }, max: { x: box.max.x, y: Math.max(ya, yb) + 1.6, z: box.max.z } };
    return !ctx.physics.inZone(foot, 'killVolume') && !ctx.physics.inZone(foot, 'deepWater');
  };
  // stepping into cell `b` in state s (0: still inside the start patches, 1: left them): the new state, or -1 (blocked)
  const enter = (b: number, s: number): number => {
    if (!known[b]) look(b);
    if (other[b]) return -1;
    if (inS[b]) return s === 0 ? 0 : -1;
    return 1;
  };
  const cell = (x: number, z: number) => clamp(Math.floor((x - r.x0) / step), 0, nx - 1) * nz + clamp(Math.floor((z - r.z0) / step), 0, nz - 1);
  const start = cell(from.x, from.z);
  const seen = new Uint8Array(N * 2);
  const q = new Int32Array(N * 2); // the reached cells
  let tail = 0;
  // those still to spread from, by their distance in cells to the goal asked for (gi, gj): the nearest goes first
  const spent = new Uint8Array(N * 2);
  const first = new Int32Array(nx + nz);
  const next = new Int32Array(N * 2);
  let nearest = 0;
  let gi = 0;
  let gj = 0;
  const waits = (n: number): void => {
    const k = q[n] >> 1;
    const d = Math.abs(Math.floor(k / nz) - gi) + Math.abs((k % nz) - gj);
    next[n] = first[d];
    first[d] = n;
    if (d < nearest) nearest = d;
  };
  // the flood starts from the player's ACTUAL position (a cell centre next to a wall may be unusable for a player-wide
  // edge while the player himself has room): it seeds every neighbouring cell it can step to (state 0: in his patch)
  const fromY = ctx.physics.groundHeight(from.x, from.z, from.y + 0.5).y;
  const si = Math.floor(start / nz);
  const sj = start % nz;
  for (let a = si - 1; a <= si + 1; a++)
    for (let b = sj - 1; b <= sj + 1; b++) {
      if (a < 0 || b < 0 || a >= nx || b >= nz) continue;
      const kk = a * nz + b;
      const ns = enter(kk, 0);
      if (ns < 0 || seen[kk * 2 + ns] || !segOpen(from.x, from.z, fromY, cx(a), cz(b), groundY[kk], false)) continue;
      seen[kk * 2 + ns] = 1;
      q[tail++] = kk * 2 + ns;
    }
  /** The neighbours of reached cell `n`. */
  const spread = (n: number): void => {
    spent[n] = 1;
    const node = q[n];
    const k = node >> 1;
    const st = node & 1;
    const i = Math.floor(k / nz);
    const j = k % nz;
    for (const [di, dj] of SIDES) {
      const a = i + di;
      const b = j + dj;
      if (a < 0 || b < 0 || a >= nx || b >= nz) continue;
      const kk = a * nz + b;
      const ns = enter(kk, st);
      if (ns < 0 || seen[kk * 2 + ns]) continue;
      if (!segOpen(cx(i), cz(j), groundY[k], cx(a), cz(b), groundY[kk], st === 1)) continue; // (the edge that leaves may cross it)
      seen[kk * 2 + ns] = 1;
      q[tail] = kk * 2 + ns;
      waits(tail++);
    }
  };
  return {
    reaches(to: Vec3): boolean {
      // success needs a VALIDATED final edge — supported, player-wide — from a reached cell to the goal's actual
      // position (adjacency is not enough: a thin wall may stand between them)
      const goal = cell(to.x, to.z);
      gi = Math.floor(goal / nz);
      gj = goal % nz;
      const goalY = ctx.physics.groundHeight(to.x, to.z, to.y + 0.5).y;
      // the goal's ACTUAL point must not burn (the final edge's midpoint may be clear while its end is inside a patch):
      // a blocking patch or candidate over it → unreachable; a start patch over it → reachable only without leaving them
      const end = { x: to.x, y: goalY, z: to.z };
      if (!Number.isFinite(goalY) || blocks(end)) return false;
      const endInStart = startBurn(end);
      nearest = 0;
      first.fill(-1);
      for (let n = 0; n < tail; n++) if (!spent[n]) waits(n);
      // (every reached cell once, those of the goals before this one first)
      for (let n = 0; ; n++) {
        while (n >= tail) {
          while (nearest < first.length && first[nearest] < 0) nearest++;
          if (nearest === first.length) return false;
          const from = first[nearest];
          first[nearest] = next[from];
          spread(from);
        }
        const k = q[n] >> 1;
        const st = q[n] & 1;
        const a = Math.floor(k / nz);
        const b = k % nz;
        if (Math.abs(a - gi) > 1 || Math.abs(b - gj) > 1 || (st === 1 && endInStart)) continue;
        if (segOpen(cx(a), cz(b), groundY[k], to.x, to.z, goalY, st === 1)) return true;
      }
    },
  };
}
