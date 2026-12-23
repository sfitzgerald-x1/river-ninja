// WHAT THE PLAYER's HIGHEST JUMP OPENS IN THE PALACE (seed 1): with the gates opened one after another and the rest shut, the places he
// can come to by walking (the shared flood) and by any flight the reach numbers allow, chained from every new place until nothing is
// added. An upper bound, by geometry: a flight is a straight line in plan, clear for his feet and head at some height up to his lift.
// It can miss a jump that bends round a corner in the air; the real player's tries cover those (the movement coder's).
//
// THE CLAIM: a shut gate is passed only by the design's two parkour links, both from the garden (fortress v2; `graph.ts`, kind `climb`):
// the terrace face, and the slot gorge, whose wall kicks no straight flight makes, so its far end is given. The audience hall comes before the
// lane: with G-D open he has it and its landing (W5), and no more until its own gate (5) opens. From the terrace he comes down the hall stair into
// the room before it, behind the shut drawbridge. The north-west yard, the Shogun's hall and every barrier's top are never reached.
//
// THE CONTROLS: a stretch of the garden's south wall cut to 0.1 m under his highest grab over W3's parapet must be found, and 0.1 m over
// it must not (the real player's walls: 6.6 m climbed, 6.8 m never, 5,580 tries each; movement, 2026-12-22).
import { beforeAll, describe, expect, it } from 'vitest';
import type { BarredGate, Level, Solid } from '../../../core/contract';
import { box3, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { LOCAL, STAND_HEIGHT } from '../../../mechanics/player/motor';
import { isUnstandableTop } from '../../../mechanics/shared/kinematics';
import { MOVE } from '../../../mechanics/shared/tuning';
import { airReachContain, lipContain } from '../../airReach';
import { buildJourney } from '../../ascent/journey';
import { bodyAt, C, cell, Flood, holds, near, show, X0, X1, Z0, Z1 } from './flood.testkit';
import { fortGraph } from './graph';
import { asBuilt } from './lift.testkit';

/** HIS LIFT, the one number to change if the spin's extra height goes (3.84 without it): the highest his feet come over the ground he left,
 *  so the highest top or ground he LANDS on. Measured by the movement coder with the real player: a charged spin released on top of a
 *  double jump, with a dash. */
const LIFT = 6.36;
/** The highest plain ledge he can GRAB over the ground he left: the motor's `edgeCap` (`ledgeAhead`; its 0.05 is written there). Whatever
 *  lifted him, the motor refuses a higher one. Bare ground is never grabbed. */
const EDGE = LOCAL.liftCap + STAND_HEIGHT + MOVE.ledgeReachUp + 0.05;
const TOP = Math.max(LIFT, EDGE);
/** the farthest flight looked at (m), and how far his full lift is taken to carry him (beyond it the shared containment table, Phase in) */
const FAR = 35, FULL = 20;
/** a barrier's top stands at 80 or over; nothing he should reach stands this high */
const BARRIER = 79.5;
const T = { timeout: 1_800_000 };

interface Cand { p: Vec3; s: Solid | null }
let L: Level, F: Flood, air: PhysicsWorld, gates: BarredGate[], cands: Cand[];

// WALLS AS A RASTER (0.5 m): the height each column is solid to, unbroken from the ground: a quick no for most flights
const W = Math.round((X1 - X0) / C), D = Math.round((Z1 - Z0) / C), col = new Float32Array(W * D);
function raster(x0 = X0, x1 = X1, z0 = Z0, z1 = Z1): void {
  for (let i = Math.max(0, Math.floor((x0 - X0) / C)); i < Math.min(W, Math.ceil((x1 - X0) / C)); i++)
    for (let j = Math.max(0, Math.floor((z0 - Z0) / C)); j < Math.min(D, Math.ceil((z1 - Z0) / C)); j++) {
      const x = X0 + (i + 0.5) * C, z = Z0 + (j + 0.5) * C;
      let y = F.ph.terrainHeight(x, z);
      const up = F.ph.querySolids(box3(x - 0.01, y - 5, z - 0.01, x + 0.01, 120, z + 0.01)).sort((a, b) => a.box.min.y - b.box.min.y);
      for (const q of up) if (q.box.min.y <= y + 1) y = Math.max(y, q.box.max.y);
      col[i * D + j] = y;
    }
}
const walled = (a: Vec3, b: Vec3, y: number): boolean => {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.4);
  for (let k = 1; k < n; k++) {
    const x = a.x + ((b.x - a.x) * k) / n, z = a.z + ((b.z - a.z) * k) / n;
    if (Math.hypot(x - b.x, z - b.z) > 0.8 && col[Math.floor((x - X0) / C) * D + Math.floor((z - Z0) / C)] > y + 0.05) return true;
  }
  return false;
};
const HEIGHTS = [LIFT, 5, 3.8, 2.5, 1.2, 0.4].filter((h) => h <= LIFT);
/** Can he fly from `a` to `c`? 'bar': only a shut bar is in the way. */
function flight(a: Vec3, c: Cand): 'yes' | 'no' | 'bar' {
  const b = c.p, rise = b.y - a.y, d = Math.hypot(a.x - b.x, a.z - b.z);
  if (d > FAR || rise > (c.s ? TOP : LIFT) || rise < -25) return 'no';
  if (d > FULL && rise > Math.max(lipContain(d, true), 0) && d > airReachContain(6, rise, 'solid', true)) return 'no';
  if (walled(a, b, a.y + LIFT)) return 'no';
  let bar = false;
  const hit = (p: Vec3, q: Vec3): boolean => {
    const r = air.raycast(p, q);
    if (!r || (r.solid && r.solid === c.s)) return false;
    if (r.solid?.tag === 'gate') bar = true;
    return true;
  };
  for (const h of HEIGHTS) {
    const y = a.y + h;
    if (y < b.y + 0.05 && !(rise > LIFT && h === LIFT)) continue; // (over his lift: by the grab, from his highest)
    if (hit({ x: a.x, y: a.y + 1.6, z: a.z }, { x: a.x, y: y + 1.65, z: a.z })) continue;
    if (hit({ x: a.x, y: y + 0.1, z: a.z }, { x: b.x, y: y + 0.1, z: b.z }) || hit({ x: a.x, y: y + 1.6, z: a.z }, { x: b.x, y: y + 1.6, z: b.z })) continue;
    if (y > b.y + 0.2 && hit({ x: b.x, y: y + 0.1, z: b.z }, { x: b.x, y: b.y + 0.1, z: b.z })) continue;
    return 'yes';
  }
  return bar ? 'bar' : 'no';
}

/** every standing place looked at: open ground each 1.5 m, and every standable top */
function places(): Cand[] {
  const out: Cand[] = [], ph = F.ph;
  for (let x = X0 + 0.75; x < X1; x += 1.5) for (let z = Z0 + 0.75; z < Z1; z += 1.5) {
    const y = ph.terrainHeight(x, z);
    if (ph.terrain.normal(x, z).y > 0.65 && ph.isFree(bodyAt({ x, y: y + 0.12, z }))) out.push({ p: { x, y, z }, s: null });
  }
  for (const q of L.solids) if (!isUnstandableTop(q)) out.push(...onTop(q));
  return out;
}
function onTop(q: Solid): Cand[] {
  const out: Cand[] = [], B = q.box, nx = Math.max(1, Math.ceil((B.max.x - B.min.x) / 1.5)), nz = Math.max(1, Math.ceil((B.max.z - B.min.z) / 1.5));
  if (B.max.x < X0 || B.min.x > X1 || B.max.z < Z0 || B.min.z > Z1) return out;
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const p = { x: B.min.x + ((i + 0.5) * (B.max.x - B.min.x)) / nx, y: B.max.y, z: B.min.z + ((j + 0.5) * (B.max.z - B.min.z)) / nz };
    if (p.x > X0 + 1 && p.x < X1 - 1 && p.z > Z0 + 1 && p.z < Z1 - 1 && F.ph.terrainHeight(p.x, p.z) < p.y + 0.05 && F.ph.isFree(bodyAt({ ...p, y: p.y + 0.02 }))) out.push({ p, s: q });
  }
  return out;
}

/** The flood's place at a landing. In a corner (the hall's, by the wall across it) his own cell and the four beside it can all touch a wall, though he
 *  stands there: then the free one across its corner, never more than 0.9 m off, so none beyond a wall (they are 1 m thick) */
function landed(p: Vec3): number {
  let why: unknown;
  for (const [dx, dz] of [[0, 0], [C, C], [-C, C], [C, -C], [-C, -C]]) {
    try {
      const n = F.start(p.x + dx, p.z + dz, p.y);
      if ((!dx && !dz) || Math.hypot(F.at[n].x - p.x, F.at[n].z - p.z) <= 0.9) return n;
    } catch (e) { why ??= e; }
  }
  throw why ?? new Error(`no standing place at ${show(p)}`);
}

/** THE SEARCH: it keeps what it has, so each gate opened goes on from the last state */
class Search {
  readonly reached = new Set<number>();
  /** where he can take off: every reached top, and the reached ground each 1.5 m */
  readonly launches: number[] = [];
  private readonly have = new Map<string, number[]>();
  private looked = 0;
  private barred = new Set<number>();
  private left = cands;
  /** how each space was first come to */
  readonly by = new Map<string, string>();
  constructor(private readonly spacesOf: (p: Vec3) => string[]) {}
  private add(starts: number[], bars: BarredGate[], how: string): void {
    for (const n of F.reach(starts, bars.flatMap((g) => g.bar))) {
      if (this.reached.has(n)) continue;
      this.reached.add(n);
      const p = F.at[n], k = cell(p.x, p.z), v = this.have.get(k);
      if (v) v.push(p.y); else this.have.set(k, [p.y]);
      if (p.y > F.ph.terrainHeight(p.x, p.z) + 0.3 || (Math.floor(p.x / C) % 3 === 0 && Math.floor(p.z / C) % 3 === 0)) this.launches.push(n);
      for (const q of this.spacesOf(p)) if (!this.by.has(q)) this.by.set(q, how);
    }
  }
  private has = (p: Vec3): boolean => near(p.x, p.z).some((k) => (this.have.get(k) ?? []).some((y) => Math.abs(y - p.y) < 0.45));
  /** with `shut` the bars still down, from `starts` and everything reached before */
  run(shut: BarredGate[], starts: number[]): void {
    air.setDynamicSolids(shut.flatMap((g) => g.bar).map((box, i): Solid => ({ id: 910_000 + i, box, material: 'wood', tag: 'gate', slideTop: true })));
    // (a gate has opened: the floors reached before run on through it, and the flights only a bar stopped are looked at again)
    this.reachedAgain(shut);
    this.add(starts, shut, 'given');
    let batch = [...this.barred, ...this.launches.slice(this.looked)];
    this.barred = new Set();
    while (batch.length) {
      this.looked = this.launches.length;
      const grid = new Map<string, number[]>();
      for (const n of batch) { const p = F.at[n], k = `${Math.floor(p.x / 5)},${Math.floor(p.z / 5)}`, v = grid.get(k); if (v) v.push(n); else grid.set(k, [n]); }
      this.left = this.left.filter((c) => {
        if (this.has(c.p)) return false;
        const from = this.launchTo(c, grid);
        if (from === null) return true;
        const at = landed(c.p), a = F.at[from];
        this.add([at], shut, `a flight from ${show(a)} to ${show(c.p)}${c.s ? ` (#${c.s.id} ${c.s.tag})` : ''}, ${(c.p.y - a.y).toFixed(2)} m up, ${Math.hypot(c.p.x - a.x, c.p.z - a.z).toFixed(1)} m off`);
        return false;
      });
      batch = this.launches.slice(this.looked);
    }
  }
  private reachedAgain(shut: BarredGate[]): void {
    if (!this.reached.size) return;
    this.add([...this.reached], shut, 'on foot');
  }
  private launchTo(c: Cand, grid: Map<string, number[]>): number | null {
    const cx = Math.floor(c.p.x / 5), cz = Math.floor(c.p.z / 5);
    for (let r = 0; r <= 7; r++) for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
      if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
      for (const n of grid.get(`${cx + i},${cz + j}`) ?? []) {
        const f = flight(F.at[n], c);
        if (f === 'yes') return n;
        if (f === 'bar') this.barred.add(n);
      }
    }
    return null;
  }
  spaces(): string[] {
    return [...this.by.keys()].sort();
  }
}

beforeAll(() => {
  L = asBuilt(() => buildJourney(1));
  gates = L.barredGates!;
  F = new Flood(L);
  air = new PhysicsWorld(L);
  raster();
  cands = places();
}, 600_000);

describe('what his highest jump opens in the palace', () => {
  it('with each gate opened in turn he reaches what the design lets him, and no further', T, () => {
    const g = fortGraph(L);
    const spacesOf = (p: Vec3) => {
      const q = { ...p, y: p.y + 0.05 };
      return [...g.spaces.filter((s) => (s.parts ?? [s.box]).some((b) => holds(b, q))).map((s) => s.id), ...(p.y > BARRIER ? ["a barrier's top"] : [])];
    };
    const shut = (open: number[]) => gates.filter((q) => !open.some((i) => gates.find((m) => m.id === i)!.groups.join() === q.groups.join()));
    const S = new Search(spacesOf), t0 = Date.now();
    const box = ['K0', 'K1', 'K2', 'EW'], drill = [...box, 'KD', 'W1', 'W2'], hall = [...drill, 'HALL', 'W5'], lane = [...hall, 'K3', 'W3'], garden = [...lane, 'K5', 'W4', 'TERRACE', 'S3', 'STAIRHALL', 'K6'], gorge = [...garden, 'K9', 'K8', 'K7'];
    console.log(`REACH: his lift ${LIFT} m, his highest grab ${EDGE.toFixed(2)} m; ${cands.length} standing places looked at`);
    const step = (name: string, open: number[], starts: number[], want: string[]) => {
      const before = new Set(S.by.keys());
      S.run(shut(open), starts);
      console.log(`REACH ${name}: ${S.reached.size} places, ${S.launches.length} take-offs, ${((Date.now() - t0) / 1000).toFixed(0)} s so far`);
      for (const [k, how] of S.by) if (!before.has(k)) console.log(`  ${k}: ${how}`);
      expect(S.spaces(), name).toEqual([...want].sort());
    };
    step('every gate shut', [], [F.start(28, 755)], box);
    step('G-SANMON open', [1], [], drill);
    step('and G-D', [1, 2], [], hall);
    step("and the hall's way out", [1, 2, 5], [], lane);

    // THE CONTROLS, on the take-offs of this state: the wall between the lane and the garden, over W3's parapet
    const wall = L.solids.find((q) => q.tag === 'court-wall' && Math.abs(q.box.min.z - 831.5) < 0.01 && Math.abs(q.box.max.x - 24) < 0.01)!, B = wall.box, was = B.max.y;
    const parapet = Math.max(...L.solids.filter((q) => q.tag === 'merlon' && q.box.min.z > 827 && q.box.max.z < 832).map((q) => q.box.max.y));
    expect(parapet).toBeCloseTo(71.7, 6);
    const found = (top: number): number => {
      B.max.y = top;
      raster(B.min.x, B.max.x, B.min.z, B.max.z);
      const on = onTop(wall);
      expect(on.length).toBeGreaterThan(10);
      return on.filter((c) => S.launches.some((n) => flight(F.at[n], c) === 'yes')).length;
    };
    const low = found(parapet + TOP - 0.1), high = found(parapet + TOP + 0.1);
    B.max.y = was;
    raster(B.min.x, B.max.x, B.min.z, B.max.z);
    console.log(`REACH CONTROLS: the wall ${(TOP - 0.1).toFixed(2)} m over the parapet: ${low} places on it reached; ${(TOP + 0.1).toFixed(2)} m: ${high}`);
    expect(low).toBeGreaterThan(0);
    expect(high).toBe(0);

    step('and G3', [1, 2, 5, 3], [], garden);
    step('and G3, by the slot gorge', [1, 2, 5, 3], [F.start(56, 947)], gorge);
    console.log(`REACH took ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  });
});
