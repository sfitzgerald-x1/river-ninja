// I-2, THE BARRED GATES: the proof that every bar shuts its opening and that no shut gate can trap the player, on the built journey
// level (seed 1). The flood moves a PLAYER BODY (0.35 × 1.7 m) through the real `moveAndCollide` from cell to cell (0.5 m), at the
// motor's step height, walking and dropping only: no jump, no climb, so a route found here is one anybody can walk. The links the
// palace makes by parkour (`climb` in the graph) are given to the flood as places the player may have come to, never as a way out.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type BarredGate, type Level, type Solid } from '../../../core/contract';
import { box3, type Box3, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { buildAscent } from '../../ascent/build';
import { buildJourney } from '../../ascent/journey';
import { BODY } from '../../metrics';
import { emptyInput } from '../../../core/input';
import { Sim } from '../../../core/sim';
import { createPlayer } from '../../../mechanics/player';
import { inp, jumpOnto } from '../../../mechanics/player/testkit';
import { HEAVY, MOVE } from '../../../mechanics/shared/tuning';
import { memberIds } from '../../../core/barredGates';
import { FORECOURT } from './forecourt';
import { COURT_GROUPS, PALACE_GATES, placeGates } from './gates';
import { GARDEN } from './garden';
import { fortGraph } from './graph';
import { MAIN_WAY, WEST_WAY } from './palace';

const T = { timeout: 1_800_000 };
const R = BODY.player.radius, H = BODY.player.height, STEP = MOVE.stepHeight;
const E = 1e-6;
const MAIN = PALACE_GATES.filter((g) => g.id < 10);
const nameOf = (id: number) => PALACE_GATES.find((g) => g.id === id)?.gate ?? (id === 8 ? 'G8' : `#${id}`);
const specOf = (id: number) => PALACE_GATES.find((g) => g.id === id);
/** a gate and what lifts with it */
const withSides = (ids: number[], gates: BarredGate[]) => gates.filter((g) => ids.some((i) => gates.find((m) => m.id === i)!.groups.join() === g.groups.join())).map((g) => g.id);

// THE POSTS: the garrison as placed in the level (groups 500 … 520; `garrison.ts`)
type Post = { id: number; group: number; kind: string; x: number; y: number; z: number };
const SIZE: Record<string, { radius: number; height: number }> = { blade: BODY.ninja, archer: BODY.ninja, phantom: BODY.ninja, heavy: { radius: HEAVY.radius, height: HEAVY.height } };
let POSTS: Post[] = [];

const touches = (a: Box3, b: Box3) => a.min.x <= b.max.x && b.min.x <= a.max.x && a.min.y <= b.max.y && b.min.y <= a.max.y && a.min.z <= b.max.z && b.min.z <= a.max.z;
const crosses = (a: Box3, b: Box3) => a.min.x < b.max.x - E && b.min.x < a.max.x - E && a.min.y < b.max.y - E && b.min.y < a.max.y - E && a.min.z < b.max.z - E && b.min.z < a.max.z - E;
const holds = (b: Box3, p: Vec3) => p.x >= b.min.x && p.x <= b.max.x && p.y >= b.min.y && p.y <= b.max.y && p.z >= b.min.z && p.z <= b.max.z;
const bodyAt = (p: Vec3, r = R, h = H): Box3 => box3(p.x - r, p.y, p.z - r, p.x + r, p.y + h, p.z + r);
const show = (p: Vec3) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;

/** THE FLOOD: directed moves between standing places, found with no bar in the world; a set of shut bars then removes every move
 *  whose sweep meets one. (That a body never passes a bar is check 1's, by the physics itself with the bars solid.) */
const C = 0.5, X0 = -70, X1 = 116, Z0 = 744, Z1 = 962;
class Flood {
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
      const p = this.settle(tx, b.pos.y, tz);
      if (!p) continue;
      const m = this.node(p);
      if (m === n || out.includes(m)) continue;
      out.push(m);
      const top = Math.max(a.y, b.pos.y, p.y) + H;
      this.sweeps.set(n * 1e6 + m, box3(Math.min(a.x, tx) - R, Math.min(a.y, p.y), Math.min(a.z, tz) - R, Math.max(a.x, tx) + R, top, Math.max(a.z, tz) + R));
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

const cell = (x: number, z: number) => `${Math.floor(x / C)},${Math.floor(z / C)}`;
const near = (x: number, z: number) => [[0, 0], [C, 0], [-C, 0], [0, C], [0, -C]].map(([a, b]) => cell(x + a, z + b));

/** the real player at `a`, jumping and holding forward (a climb attaches from the air): does he come to stand on one of `ok`? */
function getsOut(a: Vec3, ok: Set<number>, shutBars: Box3[]): boolean {
  const tops = new Map<string, number[]>();
  for (const n of ok) { const q = F.at[n]; if (Math.hypot(q.x - a.x, q.z - a.z) > 30) continue; const k = cell(q.x, q.z), v = tops.get(k); if (v) v.push(q.y); else tops.set(k, [q.y]); }
  for (let d = 0; d < 16; d++) {
    const yaw = (d * Math.PI) / 8, sim = new Sim(L);
    sim.physics.setDynamicSolids(shutBars.map((box, i): Solid => ({ id: 910_000 + i, box, material: 'wood', tag: 'gate', slideTop: true })));
    const p = createPlayer({ spawn: { x: a.x, y: a.y + 0.01, z: a.z }, yaw });
    sim.add(p);
    for (let i = 0; i < 6; i++) sim.step(emptyInput(), FIXED_DT);
    for (let i = 0; i < 300; i++) {
      sim.step(inp(jumpOnto({ down: ['forward'], yaw })(i % 150)), FIXED_DT);
      if (p.motor.grounded && (tops.get(cell(p.pos.x, p.pos.z)) ?? []).some((y) => Math.abs(y - p.pos.y) < 0.3)) return true;
    }
  }
  return false;
}

let L: Level, gates: BarredGate[], F: Flood;
const gate = (id: number) => gates.find((g) => g.id === id)!;
const shut = (open: number[]) => { const o = withSides(open, gates); return gates.filter((g) => !o.includes(g.id)); };
const bars = (gs: BarredGate[]) => gs.flatMap((g) => g.bar);
/** a standing place `d` m before (−) or behind (+) a gate's bar, at its middle */
const beside = (g: BarredGate, d: number): number => {
  const s = specOf(g.id), b = g.bar[0], w = s?.way ?? '+z', n = w[1] as 'x' | 'z', up = w[0] === '+';
  const p = { x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2 };
  // (2 m where nothing stands 1 m off: the hall's ground dips by the drawbridge's sill)
  for (const k of [1, 2]) {
    p[n] = (up ? d < 0 : d > 0) ? b.min[n] - k * Math.abs(d) : b.max[n] + k * Math.abs(d);
    try { return F.start(p.x, p.z, F.ph.groundHeight(p.x, p.z, b.min.y + 2).y, g.bar); } catch (e) { if (k === 2) throw e; }
  }
  throw new Error('unreachable');
};
/** the shrines in the fortress, each with the gates that have lifted before he can have reached it (the fewest, by parkour, and the
 *  main way's) */
const BEFORE: Record<string, number[][]> = {
  'Sanmon shrine': [[1]],
  'Garden gate shrine': [[1, 2, 3]],
  'Terrace shrine': [[1, 2, 3], [1, 2, 3, 4, 5]], // (by the terrace face, the hall's two gates still shut)
  'Forecourt shrine': [[1, 2, 3], [1, 2, 3, 4, 5, 6]], // (by the gorge way)
  'Temple walk shrine': [[1, 2, 3]], // (the gorge way's)
};

beforeAll(() => {
  L = buildJourney(1);
  placeGates(L);
  gates = L.barredGates!;
  POSTS = L.spawns.enemies.filter((s) => s.groupId >= 500 && s.groupId <= 520).map((s) => ({ id: s.id, group: s.groupId, kind: s.class ?? 'blade', x: s.pos.x, y: s.pos.y, z: s.pos.z }));
  F = new Flood(L);
}, 600_000);

describe('the barred gates (I-2)', () => {
  it('the records: seven main gates and the four side doors, each fitted to its opening', T, () => {
    for (const g of gates) for (const b of g.bar) console.log(`GATE ${g.id} ${nameOf(g.id)} ${g.look}: x ${b.min.x.toFixed(2)} … ${b.max.x.toFixed(2)}, y ${b.min.y.toFixed(2)} … ${b.max.y.toFixed(2)}, z ${b.min.z.toFixed(2)} … ${b.max.z.toFixed(2)}; groups ${g.groups.join(', ')}; court x ${g.court.min.x} … ${g.court.max.x}, y ${g.court.min.y} … ${g.court.max.y.toFixed(2)}, z ${g.court.min.z} … ${g.court.max.z}`);
    expect(gates.map((g) => g.id).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 8, 11, 12, 13, 14]);
    // every barred link of the graph has its record, and nothing is added twice
    expect(fortGraph(L).links.filter((l) => l.barred).map((l) => l.barred!.gate).sort()).toEqual(gates.map((g) => nameOf(g.id)).sort());
    placeGates(L);
    expect(L.barredGates!.length).toBe(11);
    // a side door has its main gate's court and groups
    for (const [side, main] of [[11, 1], [12, 1], [13, 2], [14, 4]]) expect([gate(side).court, gate(side).groups]).toEqual([gate(main).court, gate(main).groups]);
    const today = buildAscent(1);
    placeGates(today);
    expect(today.barredGates ?? []).toEqual([]);
  });

  it('(1) shut means shut: no body fits in, over, under or beside a bar, and none is pushed through one', T, () => {
    const out: string[] = [];
    const ph = new PhysicsWorld(L);
    ph.setDynamicSolids(bars(gates).map((box, i): Solid => ({ id: 910_000 + i, box, material: 'wood', tag: 'gate', slideTop: true })));
    for (const g of gates) for (const b of g.bar) {
      const way = specOf(g.id)?.way ?? '+z', n = way[1] as 'x' | 'z', w = n === 'x' ? 'z' : 'x';
      const mid = (b.min[n] + b.max[n]) / 2;
      // (gate 8 is the forecourt's: a beam against the FACE of his hall's wall, not in an opening; its plane is that face)
      // THE PLANE: wherever a body (and one half as wide and 0.5 m high: any gap at all worth the name) stands in the bar's plane,
      // from 0.3 m inside one jamb to 0.3 m inside the other and from 1 m under the sill to 2 m over the head, something solid is there
      for (const [r, h, what] of [[R, H, 'a body'], [0.1, 0.3, 'a 0.2 m gap']] as [number, number, string][])
        for (const at of g.id === 8 ? [b.max[n] - 0.01] : [b.min[n] + 0.01, mid, b.max[n] - 0.01]) for (let a = b.min[w] - 0.3; a <= b.max[w] + 0.3 + E; a += 0.05)
          for (let y = b.min.y - 1; y <= b.max.y + 2 + E; y += 0.1) {
            const p = n === 'x' ? { x: at, y, z: a } : { x: a, y, z: at };
            if (ph.isFree(bodyAt(p, r, h))) out.push(`${nameOf(g.id)}: ${what} fits at ${show(p)}`);
          }
      // THE PUSH: a body driven at it from both sides at the player's fastest (30 m/s), across the opening, standing and in the air
      for (const side of [-1, 1])
        for (let a = b.min[w] + R + 0.02; a <= b.max[w] - R; a += 0.25)
          for (const up of [0, 1.2, b.max.y - b.min.y - H - 0.1]) {
            const s = { x: 0, y: 0, z: 0 };
            s[w] = a;
            s[n] = (side < 0 ? b.min[n] - R : b.max[n] + R) + side * 0.1;
            s.y = ph.groundHeight(s.x, s.z, b.min.y + 1.5).y + 0.01 + up;
            if (!ph.isFree(bodyAt(s))) continue; // (a tread or the ceiling there)
            const q = { pos: { ...s }, vel: { x: 0, y: 0, z: 0 }, radius: R, height: H };
            for (let i = 0; i < 30; i++) {
              q.vel = { x: 0, y: up ? 0 : -3, z: 0 };
              q.vel[n] = -side * 30;
              ph.moveAndCollide(q, FIXED_DT, { wasGrounded: !up, stepHeight: STEP, snapDown: MOVE.snapDown });
            }
            if ((q.pos[n] - mid) * side < 0) out.push(`${nameOf(g.id)}: pushed through from ${show(s)} to ${show(q.pos)}`);
          }
      // NO LEDGE: the head over the bar is wall over its whole depth
      if (g.id !== 8 && !L.solids.some((s) => Math.abs(s.box.min.y - b.max.y) < 0.01 && s.box.min.x <= b.min.x + E && s.box.max.x >= b.max.x - E && s.box.min.z <= b.min.z + E && s.box.max.z >= b.max.z - E)) out.push(`${nameOf(g.id)}: its top at ${b.max.y} is not under one lintel`);
    }
    expect(out.slice(0, 30)).toEqual([]);
  });

  it('(1b) and round it: with a gate shut, walking and dropping never leads from its approach to its far side', T, () => {
    const out: string[] = [];
    for (const m of MAIN) {
      const before = PALACE_GATES.filter((g) => g.id < m.id && g.id < 10).map((g) => g.id);
      const s = F.reach([beside(gate(m.id), -1)], bars(shut(before)));
      const far = beside(gate(m.id), 1);
      console.log(`SHUT ${m.gate}: ${s.size} places reached from its approach with gates ${before.join() || 'none'} open`);
      if (s.has(far)) out.push(`${m.gate}: ${show(F.at[far])} reached round it`);
    }
    expect(out).toEqual([]);
  });

  it('(1c) the east ward leads nowhere past G-D: with only the sanmon and the postern lifted, no walk reaches a later court', T, () => {
    const b = bars(shut([1])), s = F.reach([F.start(28, 755)], b), out: string[] = [];
    const east = [...s].filter((n) => F.at[n].x > 62.5);
    expect(east.length).toBeGreaterThan(1000); // (he does get into it)
    for (const q of fortGraph(L).spaces.filter((x) => !['K0', 'K1', 'K2', 'KD', 'W1', 'W2', 'EW'].includes(x.id))) {
      const got = [...s].filter((n) => (q.parts ?? [q.box]).some((p) => holds(p, F.at[n])));
      if (got.length) out.push(`${q.id}: ${got.length} places reached, first ${show(F.at[got[0]])}`);
    }
    // THE RIDGE between the ward and the gorge, north of the x 62 wall: how far its crest stands over the ward's ground beside it
    const ridge: string[] = [];
    for (let z = GARDEN.east.z1 - 1; z <= 930; z += 2) {
      let crest = -Infinity;
      for (let x = 56; x <= 66; x += 0.25) crest = Math.max(crest, F.ph.groundHeight(x, z, 95).y);
      const here = east.filter((n) => Math.abs(F.at[n].z - z) < 1.5 && F.at[n].x < 72).map((n) => F.at[n].y);
      if (here.length) ridge.push(`${z}:${(crest - Math.max(...here)).toFixed(1)}`);
    }
    console.log(`EAST WARD: ${east.length} places; the crest over its highest ground, by z: ${ridge.join(' ')}`);
    const back = F.canReach(new Set([F.start(58, 807)]), s, b), kept = east.filter((n) => !back.has(n));
    console.log(`EAST WARD: ${kept.length} places without a walk back through the postern${kept.length ? ': ' + kept.slice(0, 8).map((n) => show(F.at[n])).join(' ') : ''}`);
    if (kept.length) out.push(`${kept.length} places of the east ward have no walk back`);
    expect(out).toEqual([]);
  });

  it('(2) no trap: every approach, every shrine and every place he can stand leads to a court still to clear, crossing no bar', T, () => {
    const out: string[] = [];
    const floorOf = (s: Set<number>, g: BarredGate) => new Set([...s].filter((n) => holds(g.court, F.at[n])));
    // ALL GATES SHUT: from each gate's approach to its court's floor and back
    const all = bars(gates);
    for (const g of gates) {
      const a = beside(g, -1), s = F.reach([a], all), floor = floorOf(s, g);
      // (the postern is not on its court: he meets it only from the drill yard, where it and the sanmon have both lifted)
      if (g.id === 12) continue;
      const back = F.canReach(new Set([a]), s, all), stuck = [...floor].filter((n) => !back.has(n));
      console.log(`ALL SHUT ${nameOf(g.id)}: from ${show(F.at[a])} ${floor.size} places of its court's floor, ${stuck.length} of them without a way back`);
      // (each enemy it waits for stands on that floor: a place the player walks to)
      // (or one hop, ≤ 1.2 m, up from it: two blades drill on the yard's dais, 1 m high)
      for (const p of POSTS.filter((q) => g.groups.includes(q.group))) if (![...floor].some((n) => Math.hypot(F.at[n].x - p.x, F.at[n].z - p.z) < 2 && p.y - F.at[n].y < 1.2)) out.push(`${nameOf(g.id)}: post ${p.id} ${show(p)} is not on the floor reached from its approach`);
      if (floor.size < 100) out.push(`${nameOf(g.id)}: only ${floor.size} places of its court reached from ${show(F.at[a])}`);
      for (const n of stuck.slice(0, 6)) out.push(`${nameOf(g.id)}: no way back to it from ${show(F.at[n])} (${stuck.length} such)`);
    }
    // THE DRAWBRIDGE's DECK stays down while its gate is shut: from the deck at the shut leaf and from the dry moat under it (every
    // 0.5 m of its floor) he walks back to the garden's floor
    const M = GARDEN.moat, moat = new Set([F.start(-27.25, 856, 68, bars([gate(4)]))]);
    for (let x = M.x0 + 0.75; x < M.x1 - 0.5; x += C) for (let z = M.z0 + 0.75; z < M.z1 - 4; z += C) { try { moat.add(F.start(x, z, M.floor)); } catch { /* (inside a flight) */ } }
    const wet = F.reach([...moat], all), out2 = F.canReach(floorOf(wet, gate(4)), wet, all), held = [...moat].filter((n) => !out2.has(n));
    console.log(`MOAT AND BRIDGE: ${moat.size} places, ${held.length} without a way to the garden's floor; lowest ${Math.min(...[...moat].map((n) => F.at[n].y)).toFixed(2)}`);
    for (const n of held.slice(0, 8)) out.push(`the moat: no way out from ${show(F.at[n])} (${held.length} such)`);
    // EVERY SHRINE: with the gates before it open and the rest shut, to the floor of a court still to clear, and back
    const shrines = L.checkpoints.filter((c) => c.shrine && c.pos.z > Z0);
    expect(shrines.map((c) => c.name).sort()).toEqual(Object.keys(BEFORE).sort());
    for (const h of shrines.flatMap((c) => BEFORE[c.name!].map((open) => ({ name: c.name!, x: c.pos.x, z: c.pos.z, open })))) {
      const sh = shut(h.open), b = bars(sh), a = F.start(h.x, h.z), s = F.reach([a], b);
      const courts = sh.filter((g) => floorOf(s, g).size >= 100);
      console.log(`SHRINE ${h.name}: gates ${h.open.join()} open; reaches the floor of ${[...new Set(courts.map((g) => nameOf(g.id)))].join(', ') || 'NONE'}`);
      if (!courts.length) out.push(`${h.name}: no court still to clear is reached from ${show(F.at[a])}`);
      const back = F.canReach(new Set([a]), s, b);
      if (courts.length && !courts.some((g) => [...floorOf(s, g)].some((n) => back.has(n)))) out.push(`${h.name}: no way back to it from any court it reaches`);
    }
    // EVERY PLACE HE CAN STAND, in every state the gates can be in: he can always walk to the floor of a court still to clear
    const freed = new Map<number, boolean>();
    const states = [[], [1], [1, 2], [1, 2, 3], [1, 2, 3, 4], [1, 2, 3, 6], [1, 2, 3, 4, 5], [1, 2, 3, 4, 6], [1, 2, 3, 4, 5, 6], [1, 2, 3, 8], [1, 2, 3, 4, 5, 6, 8]];
    for (const open of states) {
      const sh = shut(open), b = bars(sh);
      const from = [F.start(28, 755)];
      // (from the garden on: the terrace face and the gorge way, by parkour)
      if (open.includes(3)) from.push(F.start(-28, 886), F.start(56, 947), F.start(FORECOURT.shrine.x, FORECOURT.shrine.z));
      const s = F.reach(from, b);
      const goals = new Set(sh.flatMap((g) => [...floorOf(s, g)]));
      if (open.includes(8)) goals.add(beside(gate(8), 1)); // (his doors stand open: the fight itself)
      const ok = F.canReach(goals, s, b), stuck = [...s].filter((n) => !ok.has(n));
      // A PLACE NOBODY CAN WALK OUT OF: the real player must get out of it by one jump or climb (any of 16 ways, within 5 s),
      // standing at the end where the walk goes on; asked once a place
      const held = stuck.filter((n) => { if (!freed.has(n)) freed.set(n, getsOut(F.at[n], ok, b)); return !freed.get(n); });
      console.log(`STATE ${open.join() || 'none'} open: ${s.size} places, ${goals.size} on a floor still to clear, ${stuck.length} not left by walking, ${held.length} of them not by the real player either`);
      for (const n of held.slice(0, 12)) out.push(`gates ${open.join() || 'none'} open: stuck at ${show(F.at[n])} (${held.length} such)`);
    }
    expect(out).toEqual([]);
  });

  it('(3) no bar overlaps a spawn post, and every group a gate names has its posts on the counted floor', T, () => {
    const out: string[] = [];
    for (const p of POSTS) for (const g of gates) for (const b of g.bar) if (touches(b, bodyAt(p, SIZE[p.kind].radius, SIZE[p.kind].height))) out.push(`${nameOf(g.id)}'s bar overlaps post ${p.id} ${show(p)}`);
    expect(POSTS.length).toBe(50);
    for (const g of gates) {
      // THE CONTROLLER's OWN COUNT: every post of the gate's groups (none lost as a boss's group or escort), each group with some
      const ids = memberIds(L, g), mine = POSTS.filter((p) => g.groups.includes(p.group));
      expect([...ids].sort((a, b) => a - b), nameOf(g.id)).toEqual(mine.map((p) => p.id).sort((a, b) => a - b));
      for (const q of g.groups) if (!mine.some((p) => p.group === q)) out.push(`${nameOf(g.id)}: group ${q} has no post: it would open by itself`);
      for (const p of mine) {
        if (!holds(g.court, p)) out.push(`${nameOf(g.id)}: post ${p.id} of group ${p.group} ${show(p)} is outside its court`);
        const y = F.ph.groundHeight(p.x, p.z, p.y + 0.3).y;
        if (Math.abs(y - p.y) > 0.15) out.push(`${nameOf(g.id)}: post ${p.id} ${show(p)} is ${(p.y - y).toFixed(2)} m off its ground`);
      }
      console.log(`COUNTED ${nameOf(g.id)}: ${mine.length} (${g.groups.join(', ')}), feet y ${Math.min(...mine.map((p) => p.y)).toFixed(2)} … ${Math.max(...mine.map((p) => p.y)).toFixed(2)}`);
    }
    expect(out).toEqual([]);
  });

  it('(3b) no wall-walk, gallery or pagoda ring stands inside a court', T, () => {
    const out: string[] = [];
    const g = fortGraph(L);
    for (const q of gates) {
      for (const s of L.solids) {
        if (s.tag !== 'walk-deck' && !(s.tag === 'pagoda' && s.material === 'roof')) continue;
        const top = s.box.max.y;
        if (top >= q.court.min.y && top <= q.court.max.y && crosses({ min: { ...s.box.min, y: 0 }, max: { ...s.box.max, y: 1 } }, { min: { ...q.court.min, y: 0 }, max: { ...q.court.max, y: 1 } })) out.push(`${nameOf(q.id)}: #${s.id} ${s.tag} top ${top} inside its court`);
      }
      for (const w of g.spaces.filter((x) => x.kind === 'walk')) for (const b of w.parts ?? [w.box]) if (crosses({ min: { ...b.min, y: b.min.y + 0.2 }, max: b.max }, q.court)) out.push(`${nameOf(q.id)}: ${w.id} inside its court`);
    }
    expect(out).toEqual([]);
  });

  it("(4) no court or bar touches a boss's ground, but the one gate with a heal, on the Shogun's own doors", T, () => {
    const g8 = gate(FORECOURT.gate.id) as BarredGate & { heal?: Box3 };
    const h = FORECOURT.heal;
    g8.heal ??= box3(h.x0, h.y0, h.z0, h.x1, h.y1, h.z1); // (until `forecourt.ts` carries it)
    const healers = gates.filter((g) => (g as { heal?: Box3 }).heal);
    expect(healers.map((g) => g.id)).toEqual([8]);
    const out: string[] = [];
    for (const f of L.forts) {
      const w = (f as { wards?: Box3[] }).wards ?? [];
      const grown = f.gate && box3(f.gate.min.x - 10, f.gate.min.y - 10, f.gate.min.z - 10, f.gate.max.x + 10, f.gate.max.y + 10, f.gate.max.z + 10);
      const keep: [string, Box3][] = [['courtyard', f.courtyard], ...(f.sealInside ? [['sealInside', f.sealInside] as [string, Box3]] : []), ...(f.seal ?? []).map((b): [string, Box3] => ['a seal', b]), ...w.map((b): [string, Box3] => ['a ward', b]), ...(grown ? [['its gate box grown by 10 m', grown] as [string, Box3]] : [])];
      for (const g of gates) for (const [what, k] of keep) {
        if (g.id === 8 && what === 'its gate box grown by 10 m') continue;
        for (const [part, b] of [['court', g.court], ...g.bar.map((q) => ['bar', q])] as [string, Box3][]) if (touches(b, k)) out.push(`${nameOf(g.id)}'s ${part} touches fort ${f.id}'s ${what}`);
      }
    }
    expect(out).toEqual([]);
    // THE GATE WITH THE HEAL GUARDS THE SHOGUN's DOORS: its bar stands across his gate box, and that fort's boss is the shogun
    for (const g of healers) {
      const doors = L.forts.filter((f) => f.gate && g.bar.some((b) => Math.abs(b.max.z - f.gate!.min.z) < 0.01 && b.min.x <= f.gate!.min.x + E && b.max.x >= f.gate!.max.x - E && b.max.y >= f.gate!.max.y - E));
      expect(doors.length).toBe(1);
      const boss = L.spawns.enemies.find((s) => s.id === doors[0].bossSpawnId);
      expect(boss?.kind).toBe('shogun');
      expect(['shogun', undefined]).toContain(boss?.boss);
    }
  });

  it('(5) opened one at a time, the main way walks to each next gate', T, () => {
    const way = [[28, 789] as [number, number], ...MAIN_WAY, ...WEST_WAY];
    const out: string[] = [];
    const order = [...MAIN.map((g) => g.id), 8];
    order.forEach((id, k) => {
      const open = order.slice(0, k), b = bars(shut(open)), s = F.reach([F.start(28, 755)], b);
      const goal = beside(gate(id), -1);
      // the way's own points up to this gate, each a cell of the flood (or beside one)
      const cells = new Set([...s].map((n) => cell(F.at[n].x, F.at[n].z)));
      const pts: [number, number][] = [];
      let on = true;
      for (let i = 0; i < way.length && on; i++) {
        const [x, z] = way[i], [px, pz] = way[Math.max(0, i - 1)];
        const seg = box3(Math.min(x, px) - R, -100, Math.min(z, pz) - R, Math.max(x, px) + R, 200, Math.max(z, pz) + R);
        if (i > 0 && gate(id).bar.some((q) => crosses(q, seg))) { on = false; break; }
        if (id === 1) break;
        pts.push([x, z]);
      }
      const miss = pts.filter(([x, z]) => ![...near(x, z)].some((k) => cells.has(k)));
      console.log(`WAY to ${nameOf(id)} (gates ${open.join() || 'none'} open): its approach ${s.has(goal) ? 'reached' : 'NOT REACHED'}; ${pts.length - miss.length}/${pts.length} points of the way`);
      if (!s.has(goal)) out.push(`${nameOf(id)}: its approach ${show(F.at[goal])} is not reached`);
      for (const [x, z] of miss) out.push(`${nameOf(id)}: the way's point (${x}, ${z}) is not reached`);
    });
    expect(out).toEqual([]);
  });

  it('(6) no floor, deck or walk is level with a bar’s top beside it (a slide-off top at deck height pushes him back)', T, () => {
    const out: string[] = [];
    for (const g of gates) for (const b of g.bar) {
      const top = b.max.y, list: string[] = [];
      for (const s of L.solids) if (Math.abs(s.box.max.y - top) <= 0.05 && crosses(box3(b.min.x - 1, 0, b.min.z - 1, b.max.x + 1, 1, b.max.z + 1), { min: { ...s.box.min, y: 0 }, max: { ...s.box.max, y: 1 } })) list.push(`#${s.id} ${s.tag} ${s.box.max.y}`);
      for (let x = b.min.x - 1; x <= b.max.x + 1 + E; x += 0.25) for (let z = b.min.z - 1; z <= b.max.z + 1 + E; z += 0.25) if (Math.abs(F.ph.terrainHeight(x, z) - top) <= 0.05) list.push(`ground at (${x}, ${z})`);
      console.log(`TOP ${nameOf(g.id)} ${top.toFixed(2)}: ${list.length ? list.join('; ') : 'nothing level beside it'}`);
      out.push(...list.map((l) => `${nameOf(g.id)}: ${l}`));
    }
    expect(out).toEqual([]);
  });

  it('the groups are the pin’s', () => {
    expect(COURT_GROUPS).toEqual({ K0: [500], KD: [501, 502], K3: [503], K5: [506, 507], HALL: [508], K6: [510, 511] });
  });
});
