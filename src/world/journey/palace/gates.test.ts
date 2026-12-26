// I-2, THE BARRED GATES: the proof that every bar shuts its opening and that no shut gate can trap the player, on the built journey
// level (seed 1). The flood moves a PLAYER BODY (0.35 × 1.7 m) through the real `moveAndCollide` from cell to cell (0.5 m), at the
// motor's step height, walking and dropping only: no jump, no climb, so a route found here is one anybody can walk. The links the
// palace makes by parkour (`climb` in the graph) are given to the flood as places the player may have come to, never as a way out.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type BarredGate, type Level, type Solid } from '../../../core/contract';
import { box3, type Box3, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { isUnstandableTop } from '../../../mechanics/shared/kinematics';
import { buildAscent } from '../../ascent/build';
import { buildJourney } from '../../ascent/journey';
import { BODY } from '../../metrics';
import { emptyInput } from '../../../core/input';
import { Sim } from '../../../core/sim';
import { createPlayer } from '../../../mechanics/player';
import { inp, jumpOnto } from '../../../mechanics/player/testkit';
import { HEAVY, MOVE } from '../../../mechanics/shared/tuning';
import { EDGE_M, memberIds } from '../../../core/barredGates';
import { buildForecourt, FORECOURT } from './forecourt';
import { LOW_WALL } from './copings';
import { COURT_GROUPS, PALACE_GATES, palaceGates, placeGates } from './gates';
import { GARDEN } from './garden';
import { bodyAt, C, cell, crosses, E, Flood, H, holds, near, R, show, STEP, Z0, ownGates } from './flood.testkit';
import { fortGraph, palaceLift } from './graph';
import { DRILL_YARD } from './drillYard';
import { COURT_WAY, mainWay, PALACE_STAGES } from './palace';
import { buriedUnder } from './stage.testkit';

const T = { timeout: 1_800_000 };
/** All active palace barred gates (gates 6 & 15 old alleys gone with the garden; gate 12, the brook door, is walled up). */
const GATE_IDS = [1, 2, 3, 4, 5, 8, 11, 13];
/** the main gates in the order he meets them: the hall's (5) before the lane's (3); his doors' (8) comes after them */
const ORDER = [1, 2, 5, 3, 4];
const nameOf = (id: number) => (id === 4 ? 'G-COURT' : PALACE_GATES.find((g) => g.id === id)?.gate ?? (id === 8 ? 'G8' : `#${id}`));
/** (of this level: with the hall before the lane gate 5 faces the other way) */
const specOf = (id: number) => palaceGates(L).find((g) => g.id === id);
/** a gate and what lifts with it */
const withSides = (ids: number[], gates: BarredGate[]) => gates.filter((g) => ids.some((i) => gates.find((m) => m.id === i)!.groups.join() === g.groups.join())).map((g) => g.id);

// THE POSTS: the garrison as placed in the level (groups 500 … 522; `garrison.ts`)
type Post = { id: number; group: number; kind: string; x: number; y: number; z: number };
const SIZE: Record<string, { radius: number; height: number }> = { blade: BODY.ninja, archer: BODY.ninja, phantom: BODY.ninja, heavy: { radius: HEAVY.radius, height: HEAVY.height }, bandit: BODY.ninja, lieutenant: BODY.ninja, wanderer: BODY.ninja, berserker: { radius: HEAVY.radius, height: HEAVY.height } };
let POSTS: Post[] = [];

/** m from `q` to `p`, or to the edge of the yard's dais when `p` stands on it */
const offDais = (q: { x: number; z: number }, p: Post): number => {
  const { x0, x1, z0, z1 } = DRILL_YARD.dais, on = p.x > x0 && p.x < x1 && p.z > z0 && p.z < z1;
  return on ? Math.hypot(Math.max(x0 - q.x, 0, q.x - x1), Math.max(z0 - q.z, 0, q.z - z1)) : Math.hypot(q.x - p.x, q.z - p.z);
};
const touches = (a: Box3, b: Box3) => a.min.x <= b.max.x && b.min.x <= a.max.x && a.min.y <= b.max.y && b.min.y <= a.max.y && a.min.z <= b.max.z && b.min.z <= a.max.z;
/** the real player at `a`, jumping and holding forward (a climb attaches from the air): does he come to stand on one of `ok`?
 *  One jump, or with `again` a second one that many steps after the first; `level`: another level than the built one, for a control. */
function getsOut(a: Vec3, ok: Set<number>, shutBars: Box3[], again?: number, level: Level = L): boolean {
  const tops = new Map<string, number[]>();
  for (const n of ok) { const q = F.at[n]; if (Math.hypot(q.x - a.x, q.z - a.z) > 30) continue; const k = cell(q.x, q.z), v = tops.get(k); if (v) v.push(q.y); else tops.set(k, [q.y]); }
  for (let d = 0; d < 16; d++) {
    const yaw = (d * Math.PI) / 8, sim = new Sim(level);
    sim.physics.setDynamicSolids(shutBars.map((box, i): Solid => ({ id: 910_000 + i, box, material: 'wood', tag: 'gate', slideTop: true })));
    const p = createPlayer({ spawn: { x: a.x, y: a.y + 0.01, z: a.z }, yaw });
    sim.add(p);
    for (let i = 0; i < 6; i++) sim.step(emptyInput(), FIXED_DT);
    for (let i = 0; i < 300; i++) {
      const k = i % 150, one = jumpOnto({ down: ['forward'], yaw })(k);
      // (the second press: he lets go for one step before it)
      sim.step(inp(k === again ? { down: ['forward', 'jump'], pressed: ['jump'], yaw } : again !== undefined && k === again - 1 ? { down: ['forward'], yaw } : one), FIXED_DT);
      if (p.motor.grounded && (tops.get(cell(p.pos.x, p.pos.z)) ?? []).some((y) => Math.abs(y - p.pos.y) < 0.3)) return true;
    }
  }
  return false;
}

let L: Level, gates: BarredGate[], F: Flood;
/** the valley's lift: the heights typed in this file, and the palace's constants, are the ones it is built at */
let UP = 0;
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
  'Garden gate shrine': [[1, 2, 5, 3]],
  'Forecourt shrine': [[1, 2, 5, 3, 4]],
};

beforeAll(() => {
  L = ownGates(buildJourney(1));
  placeGates(L);
  gates = L.barredGates!;
  UP = palaceLift(L);
  POSTS = L.spawns.enemies.filter((s) => s.groupId >= 500 && s.groupId <= 522).map((s) => ({ id: s.id, group: s.groupId, kind: s.class ?? 'blade', x: s.pos.x, y: s.pos.y, z: s.pos.z }));
  F = new Flood(L);
}, 600_000);

describe('the barred gates (I-2)', () => {
  it('the records: seven main gates and the four side doors, each fitted to its opening', T, () => {
    for (const g of gates) for (const b of g.bar) console.log(`GATE ${g.id} ${nameOf(g.id)} ${g.look}: x ${b.min.x.toFixed(2)} … ${b.max.x.toFixed(2)}, y ${b.min.y.toFixed(2)} … ${b.max.y.toFixed(2)}, z ${b.min.z.toFixed(2)} … ${b.max.z.toFixed(2)}; groups ${g.groups.join(', ')}; court x ${g.court.min.x} … ${g.court.max.x}, y ${g.court.min.y} … ${g.court.max.y.toFixed(2)}, z ${g.court.min.z} … ${g.court.max.z}`);
    expect(gates.map((g) => g.id).sort((a, b) => a - b)).toEqual(GATE_IDS); // (14 walled up; 6 & 15 old alleys gone with the garden)
    // every barred link of the graph has its record, and nothing is added twice
    expect(fortGraph(L).links.filter((l) => l.barred).map((l) => l.barred!.gate).sort()).toEqual(gates.map((g) => nameOf(g.id)).sort());
    placeGates(L);
    expect(L.barredGates!.length).toBe(GATE_IDS.length);
    // a side door has its main gate's court and groups
    for (const [side, main] of [[11, 1], [13, 2]]) expect([gate(side).court, gate(side).groups]).toEqual([gate(main).court, gate(main).groups]);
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

  it('(1d) no bar meets its frame at an edge only: each side and the head touch it over 0.25 m of depth, or the bar laps it by 5 cm', T, () => {
    // (the Mechanics Lead, 2026-12-22: two boxes that share an edge and no face are where a thin line, or a push out of a solid, may slip by)
    // (by its SHAPE, not its box: gate 1's side posts were round until 65a3d877, and their boxes hid it)
    const round = (s: Solid, p: Vec3) => { const r = Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z) / 2; return Math.hypot(p.x - (s.box.min.x + s.box.max.x) / 2, p.z - (s.box.min.z + s.box.max.z) / 2) < r; };
    const solid = (p: Vec3) => L.solids.some((s) => p.x > s.box.min.x && p.x < s.box.max.x && p.y > s.box.min.y && p.y < s.box.max.y && p.z > s.box.min.z && p.z < s.box.max.z && (s.shape !== 'cylinder' || round(s, p)));
    const loose = (b: Box3, n: 'x' | 'z'): string[] => {
      const w = n === 'x' ? 'z' : 'x', out: string[] = [], at = (a: number, y: number, d: number) => (n === 'x' ? { x: d, y, z: a } : { x: a, y, z: d });
      // (`out` and `in`: a point just outside the bar's edge, and one 5 cm inside it)
      const check = (what: string, outside: (d: number) => Vec3, inside: (d: number) => Vec3) => {
        let deep = 0;
        for (let d = b.min[n] + 0.005; d < b.max[n]; d += 0.01) if (solid(outside(d))) deep += 0.01;
        if (deep >= 0.25 - E) return;
        if (solid(inside(b.max[n] + 0.02)) || solid(inside(b.min[n] - 0.02))) return; // (it lies before the frame, 5 cm over its edge)
        out.push(`${what}: ${deep.toFixed(2)} m of depth against the frame, no lap`);
      };
      for (let y = b.min.y + 0.6; y < b.max.y; y += 0.25) {
        check(`its low side at y ${y.toFixed(2)}`, (d) => at(b.min[w] - 0.01, y, d), (d) => at(b.min[w] + 0.05, y, d));
        check(`its high side at y ${y.toFixed(2)}`, (d) => at(b.max[w] + 0.01, y, d), (d) => at(b.max[w] - 0.05, y, d));
      }
      for (let a = b.min[w] + 0.1; a < b.max[w]; a += 0.25) check(`its head at ${w} ${a.toFixed(2)}`, (d) => at(a, b.max.y + 0.01, d), (d) => at(a, b.max.y - 0.05, d));
      return out;
    };
    const found = gates.flatMap((g) => g.bar.flatMap((b) => loose(b, (specOf(g.id)?.way ?? '+z')[1] as 'x' | 'z').map((q) => `${nameOf(g.id)}: ${q}`)));
    expect(found.slice(0, 20)).toEqual([]);
    expect(gates.length).toBe(GATE_IDS.length);
    // THE CONTROL: gate 8's bar as it was until 65a3d877, exactly as large as the doorway behind it
    const was = loose(box3(-5, 78 + UP, 934, 5, 84 + UP, 935), 'z');
    expect([was.some((q) => q.startsWith('its low side')), was.some((q) => q.startsWith('its high side')), was.some((q) => q.startsWith('its head'))]).toEqual([true, true, true]);
    // ... and gate 1's between its ROUND posts (drawn round, so solid round), without the 0.15 m it runs into them
    const posts = L.solids.filter((s) => s.tag === 'temple-gate-post' && s.box.min.z > 787 && s.box.max.z < 791), g1 = gates.find((g) => g.id === 1)!.bar[0];
    expect(posts.map((s) => s.shape)).toEqual(['cylinder', 'cylinder', 'cylinder', 'cylinder']);
    const between = loose(box3(g1.min.x + 0.15, g1.min.y, g1.min.z, g1.max.x - 0.15, g1.max.y, g1.max.z), 'z');
    expect([between.some((q) => q.startsWith('its low side')), between.some((q) => q.startsWith('its high side'))]).toEqual([true, true]);
    // ... and the yard wall's two ends stand 0.1 m in the front pair
    const ends = L.solids.filter((s) => Math.abs(s.box.min.z - 787.8) < 0.05 && Math.abs(s.box.max.z - 788.6) < 0.05 && s.box.max.y > 79 + UP && s.box.max.y - s.box.min.y > 3);
    expect([ends.some((s) => Math.abs(s.box.max.x - 24.23) < 0.02), ends.some((s) => Math.abs(s.box.min.x - 31.78) < 0.02)]).toEqual([true, true]);
  });

  it('(1e) nothing before the first gate stands high enough to open it: no footing over 71.8 m within 40 m in front of it, none over 70.5 m within 8 m', T, () => {
    // (the Mechanics Lead, 2026-12-22: gate 1's tops at 80 stand 8.2 m over the highest place he has before it, the yard wall 30 m off; a roof, a
    // deck or a crate built there later must not quietly make that less. The tops of the walls themselves, 79.5 and over, are what it guards)
    const bar = gates.find((g) => g.id === 1)!.bar[0], ph = new PhysicsWorld(L);
    const high = (solids: readonly Solid[]): string[] => {
      const w = new PhysicsWorld({ ...L, solids: [...solids] }), out: string[] = [];
      const off = (x0: number, z0: number, x1: number, z1: number) => Math.hypot(Math.max(x0 - bar.max.x, bar.min.x - x1, 0), Math.max(bar.min.z - z1, 0));
      const over = (d: number) => (d <= 8 ? 70.5 + UP : d <= 40 ? 71.8 + UP : Infinity);
      for (const s of solids) {
        const B = s.box;
        if (B.max.y >= 79.5 + UP || B.min.z >= bar.min.z || isUnstandableTop(s) || B.max.y <= over(off(B.min.x, B.min.z, B.max.x, B.max.z)) + 1e-6) continue;
        // (a top with room for him somewhere on it, before the gate)
        let room = false;
        for (let x = B.min.x; x <= B.max.x && !room; x += Math.max(0.25, (B.max.x - B.min.x) / 40)) for (let z = B.min.z; z <= Math.min(B.max.z, bar.min.z) && !room; z += Math.max(0.25, (B.max.z - B.min.z) / 40)) room = B.max.y > over(off(x, z, x, z)) + 1e-6 && w.terrainHeight(x, z) < B.max.y + 0.05 && w.isFree(bodyAt({ x, y: B.max.y + 0.02, z }));
        if (room) out.push(`#${s.id} ${s.tag}, top ${B.max.y.toFixed(2)}, ${off(B.min.x, B.min.z, B.max.x, B.max.z).toFixed(1)} m off`);
      }
      return out;
    };
    expect(high(L.solids)).toEqual([]);
    const ground: string[] = [];
    for (let x = bar.min.x - 40; x <= bar.max.x + 40; x += 0.5) for (let z = bar.min.z - 40; z < bar.min.z; z += 0.5) {
      const d = Math.hypot(Math.max(x - bar.max.x, bar.min.x - x, 0), bar.min.z - z), y = ph.terrainHeight(x, z);
      if (d <= 40 && y < 79.5 + UP && y > (d <= 8 ? 70.5 : 71.8) + UP && ph.terrain.normal(x, z).y > 0.65 && ph.isFree(bodyAt({ x, y: y + 0.12, z }))) ground.push(show({ x, y, z }));
    }
    expect(ground.slice(0, 12)).toEqual([]);
    // THE CONTROL: a crate 3 m high on the gate's own steps, and a hut's roof 20 m off
    const crate = { id: 999_001, box: box3(27, 68 + UP, 784, 28.5, 71 + UP, 785.5), material: 'wood', tag: 'test' } as Solid, roof = { id: 999_002, box: box3(24, 65 + UP, 764, 28, 72.5 + UP, 768), material: 'wood', tag: 'test' } as Solid;
    expect(high([...L.solids, crate, roof]).length).toBe(2);
  });

  it('(1b) and round it: with a gate shut, walking and dropping never leads from its approach to its far side', T, () => {
    const out: string[] = [];
    for (const [k, id] of ORDER.entries()) {
      const before = ORDER.slice(0, k);
      const s = F.reach([beside(gate(id), -1)], bars(shut(before)));
      const far = beside(gate(id), 1);
      console.log(`SHUT ${nameOf(id)}: ${s.size} places reached from its approach with gates ${before.join() || 'none'} open`);
      if (s.has(far)) out.push(`${nameOf(id)}: ${show(F.at[far])} reached round it`);
    }
    expect(out).toEqual([]);
  });

  it('(1c) the east ward leads nowhere past G-D: with the sanmon lifted no walk leads into it, and from inside it none reaches a later court', T, () => {
    // (the brook door, gate 12, is walled up: he only gets in by a jump over the water yard's wall, and out again the same way: (11))
    const b = bars(shut([1])), yard = F.reach([F.start(28, 755)], b), s = F.reach([F.start(64, 782), F.start(80, 800)], b), out: string[] = [];
    const into = [...yard].filter((n) => F.at[n].x > 62.5), east = [...s].filter((n) => F.at[n].x > 62.5);
    if (into.length) out.push(`${into.length} places of the ward reached on foot, first ${show(F.at[into[0]])}`);
    expect(yard.size).toBeGreaterThan(1000); // (the sanmon is lifted: he does walk about in the drill yard)
    expect(east.length).toBeGreaterThan(1000);
    for (const q of fortGraph(L).spaces.filter((x) => !['K0', 'K1', 'K2', 'KD', 'W1', 'W2', 'EW'].includes(x.id))) {
      const got = [...s].filter((n) => (q.parts ?? [q.box]).some((p) => holds(p, F.at[n])));
      if (got.length) out.push(`${q.id}: ${got.length} places reached, first ${show(F.at[got[0]])}`);
    }
    // THE RIDGE between the ward and the gorge, north of the x 62 wall: how far its crest stands over the ward's ground beside it
    const ridge: string[] = [];
    for (let z = GARDEN.strip.z0; z <= 930; z += 2) {
      let crest = -Infinity;
      for (let x = 56; x <= 70; x += 0.25) crest = Math.max(crest, F.ph.groundHeight(x, z, 95 + UP).y);
      const here = east.filter((n) => Math.abs(F.at[n].z - z) < 1.5 && F.at[n].x < 76).map((n) => F.at[n].y);
      if (here.length) ridge.push(`${z}:${(crest - Math.max(...here)).toFixed(1)}`);
    }
    console.log(`EAST WARD: ${east.length} places; the crest over its highest ground, by z: ${ridge.join(' ')}`);
    expect(out).toEqual([]);
  });

  it('(2) no trap: every approach, every shrine and every place he can stand leads to a court still to clear, crossing no bar', T, () => {
    const out: string[] = [];
    const floorOf = (s: Set<number>, g: BarredGate) => new Set([...s].filter((n) => holds(g.court, F.at[n])));
    // ALL GATES SHUT: from each gate's approach to its court's floor and back
    const all = bars(gates);
    for (const g of gates) {
      const a = beside(g, -1), s = F.reach([a], all), floor = floorOf(s, g);
      const back = F.canReach(new Set([a]), s, all), walkless = [...floor].filter((n) => !back.has(n));
      // (a place with no WALK back: the real player must get out of it by one jump or climb, onto a place that has one)
      const stuck = walkless.filter((n) => !getsOut(F.at[n], back, all));
      console.log(`ALL SHUT ${nameOf(g.id)}: from ${show(F.at[a])} ${floor.size} places of its court's floor, ${walkless.length} of them without a walk back${walkless.length ? ` (${walkless.slice(0, 4).map((n) => show(F.at[n])).join(' ')}: a jump)` : ''}, ${stuck.length} without any way back`);
      // (each enemy it waits for stands on that floor, or up on a walk he gets to on foot from there: the drill yard's archers)
      // (or one hop, ≤ 1.2 m, up from it: nine drill on the yard's dais, 1 m high, 11 m by 6: from its edge on it is one floor)
      for (const p of POSTS.filter((q) => g.groups.includes(q.group))) if (![...floor].some((n) => offDais(F.at[n], p) < 2 && p.y - F.at[n].y < 1.2) && !(p.y > g.court.max.y && [...s].some((n) => Math.abs(F.at[n].y - p.y) < 0.5 && Math.hypot(F.at[n].x - p.x, F.at[n].z - p.z) < 2))) out.push(`${nameOf(g.id)}: post ${p.id} ${show(p)} is not on the floor reached from its approach`);
      if (floor.size < 100) out.push(`${nameOf(g.id)}: only ${floor.size} places of its court reached from ${show(F.at[a])}`);
      for (const n of stuck.slice(0, 6)) out.push(`${nameOf(g.id)}: no way back to it from ${show(F.at[n])} (${stuck.length} such)`);
    }
    // EVERY SHRINE: with the gates before it open and the rest shut, to the floor of a court still to clear, and back
    const shrines = L.checkpoints.filter((c) => c.shrine && c.pos.z > Z0);
    expect(shrines.map((c) => c.name).sort()).toEqual(Object.keys(BEFORE).sort());
    for (const h of shrines.flatMap((c) => BEFORE[c.name!].map((open) => ({ name: c.name!, x: c.pos.x, y: c.pos.y, z: c.pos.z, open })))) {
      const sh = shut(h.open), b = bars(sh), a = F.start(h.x, h.z, h.y), s = F.reach([a], b);
      const courts = sh.filter((g) => floorOf(s, g).size >= 100);
      console.log(`SHRINE ${h.name}: gates ${h.open.join()} open; reaches the floor of ${[...new Set(courts.map((g) => nameOf(g.id)))].join(', ') || 'NONE'}`);
      if (!courts.length) out.push(`${h.name}: no court still to clear is reached from ${show(F.at[a])}`);
      const back = F.canReach(new Set([a]), s, b);
      if (courts.length && !courts.some((g) => [...floorOf(s, g)].some((n) => back.has(n)))) out.push(`${h.name}: no way back to it from any court it reaches`);
    }
    // EVERY PLACE HE CAN STAND, in every state the gates can be in: he can always walk to the floor of a court still to clear
    const freed = new Map<number, boolean>();
    const states = [[], [1], [1, 2], [1, 2, 5], [1, 2, 5, 3], [1, 2, 5, 3, 4], [1, 2, 5, 3, 4, 8]];
    for (const open of states) {
      const sh = shut(open), b = bars(sh);
      const from = [F.start(28, 755)];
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
    expect(POSTS.length).toBe(54);
    for (const g of gates) {
      // Gate 4's garden keepers are wave-spawned by gardenGroups.ts (checked in gardenGroups.test.ts), not static posts
      if (g.id === 4) continue;
      // THE CONTROLLER's OWN COUNT: every post of the gate's groups (none lost as a boss's group or escort), each group with some
      const ids = memberIds(L, g), mine = POSTS.filter((p) => g.groups.includes(p.group));
      expect([...ids].sort((a, b) => a - b), nameOf(g.id)).toEqual(mine.map((p) => p.id).sort((a, b) => a - b));
      for (const q of g.groups) if (!mine.some((p) => p.group === q)) out.push(`${nameOf(g.id)}: group ${q} has no post: it would open by itself`);
      for (const p of mine) {
        // (up on a walk along its edge they count too, as far as EDGE_M from its floor plan: the drill yard's archers)
        const near = p.y > g.court.max.y && Math.max(g.court.min.x - p.x, p.x - g.court.max.x, g.court.min.z - p.z, p.z - g.court.max.z) < EDGE_M - 1;
        if (!holds(g.court, p) && !near) out.push(`${nameOf(g.id)}: post ${p.id} of group ${p.group} ${show(p)} is outside its court`);
        const y = F.ph.groundHeight(p.x, p.z, p.y + 0.3).y;
        if (Math.abs(y - p.y) > 0.15) out.push(`${nameOf(g.id)}: post ${p.id} ${show(p)} is ${(p.y - y).toFixed(2)} m off its ground`);
      }
      console.log(`COUNTED ${nameOf(g.id)}: ${mine.length} (${g.groups.join(', ')}), feet y ${Math.min(...mine.map((p) => p.y)).toFixed(2)} … ${Math.max(...mine.map((p) => p.y)).toFixed(2)}`);
    }
    expect(out).toEqual([]);
  });

  it('(3c) no two courts share ground, and each stops 0.1 m under the decks', T, () => {
    const out: string[] = [];
    for (const a of gates) for (const b of gates) if (a.id < b.id && a.groups.join() !== b.groups.join() && crosses(a.court, b.court)) out.push(`${nameOf(a.id)}'s court and ${nameOf(b.id)}'s overlap`);
    for (const g of gates) if (g.court.max.y < 72 + UP && Math.abs(g.court.max.y - 70.4 - UP) > E) out.push(`${nameOf(g.id)}'s court tops out at ${g.court.max.y}`);
    // (the hall's and his court's neighbours: no court but its own holds a space's floor posts)
    for (const g of gates) for (const p of POSTS) if (holds(g.court, p) && !g.groups.includes(p.group)) out.push(`post ${p.id} (group ${p.group}) ${show(p)} stands in ${nameOf(g.id)}'s court`);
    expect(out).toEqual([]);
  });

  it('(3b) no wall-walk, gallery or pagoda ring stands inside a court', T, () => {
    const out: string[] = [];
    const g = fortGraph(L);
    for (const q of gates) {
      for (const s of L.solids) {
        if (s.tag !== 'walk-deck' && !(s.tag === 'pagoda' && s.material === 'roof')) continue;
        // (the landing before W1's door, 1.6 m under the walks, is no walk: it belongs to the first court, `courtBox`. This one deck only)
        if (s.tag === 'walk-deck' && Math.abs(s.box.max.y - DRILL_YARD.w1Door.landing - UP) < E && s.box.max.x === DRILL_YARD.w1Door.x1) continue;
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
    g8.heal ??= box3(h.x0, h.y0 + UP, h.z0, h.x1, h.y1 + UP, h.z1); // (until `forecourt.ts` carries it)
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

  it("(6) another gate under a palace gate's number is an error that names both, never a gate left out; called twice, nothing more is placed", T, () => {
    const without = (stage: 'gates' | 'forecourt'): Level => {
      const was = PALACE_STAGES[stage];
      PALACE_STAGES[stage] = false;
      try { return ownGates(buildJourney(1)); } finally { PALACE_STAGES[stage] = was; }
    };
    const foreign = (id: number): BarredGate => ({ id, bar: [box3(10, 0, 20, 14, 4, 20.5)], court: box3(0, 0, 0, 30, 3, 20), groups: [77], look: 'doors' });
    const idsOf = (q: Level) => (q.barredGates ?? []).map((g) => g.id).sort((a, b) => a - b);
    const A = without('gates'), own = [...(A.barredGates ?? [])];
    expect(own.map((g) => g.id), 'only the forecourt\'s gate without the stage').toEqual([8]);
    A.barredGates = [...own, foreign(1)];
    expect(() => placeGates(A)).toThrow(/gate 1: the palace's G-SANMON .* doors gate of groups 77 at \(10\.0, 0\.0, 20\.0\)/);
    // (the palace's own number AND groups, at another opening: still not its gate)
    const roster = (id: number) => [...L.barredGates!.find((g) => g.id === id)!.groups];
    A.barredGates = [...own, { ...foreign(1), groups: roster(1) }];
    expect(() => placeGates(A)).toThrow(/gate 1: the palace's G-SANMON .* at \(10\.0, 0\.0, 20\.0\)/);
    A.barredGates = [...own];
    placeGates(A);
    expect(idsOf(A)).toEqual(idsOf(L));
    placeGates(A);
    expect(idsOf(A)).toEqual(idsOf(L));
    const B = without('forecourt');
    B.barredGates = [...(B.barredGates ?? []), foreign(8)];
    expect(() => buildForecourt(B)).toThrow(/gate 8: the palace's G8, .* doors gate of groups 77/);
    const C = without('forecourt');
    C.barredGates = [...(C.barredGates ?? []), { ...foreign(8), groups: roster(8) }];
    expect(() => buildForecourt(C)).toThrow(/gate 8: the palace's G8, .* at \(10\.0, 0\.0, 20\.0\)/);
  });

  it('(5) opened one at a time, the main way walks to each next gate', T, () => {
    const way = [[28, 789] as [number, number], ...mainWay(L).filter(([x, z]) => !(x === 32 && z === 839)), ...COURT_WAY];
    const out: string[] = [];
    const order = [...ORDER, 8];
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
      // (a top buried whole under another solid is no floor: the fill of gate 14's old door ends under its lintel)
      for (const s of L.solids) if (!buriedUnder(L, s) && Math.abs(s.box.max.y - top) <= 0.05 && crosses(box3(b.min.x - 1, 0, b.min.z - 1, b.max.x + 1, 1, b.max.z + 1), { min: { ...s.box.min, y: 0 }, max: { ...s.box.max, y: 1 } })) list.push(`#${s.id} ${s.tag} ${s.box.max.y}`);
      for (let x = b.min.x - 1; x <= b.max.x + 1 + E; x += 0.25) for (let z = b.min.z - 1; z <= b.max.z + 1 + E; z += 0.25) if (Math.abs(F.ph.terrainHeight(x, z) - top) <= 0.05) list.push(`ground at (${x}, ${z})`);
      console.log(`TOP ${nameOf(g.id)} ${top.toFixed(2)}: ${list.length ? list.join('; ') : 'nothing level beside it'}`);
      out.push(...list.map((l) => `${nameOf(g.id)}: ${l}`));
    }
    expect(out).toEqual([]);
  });

  it('(7) the hidden whites can always be made to rise after a respawn, every bar shut', T, () => {
    // Re-armed: 4 m from where he resumed, or outside the group's leash. Sprung: inside the leash, within `radius` of `at` (flat) and
    // within 3 m of its height. The shortest walk (cells of 0.5 m) that does the one and then the other, from every shrine and way in
    const all = bars(gates), out: string[] = [];
    const shrine = (name: string) => { const c = L.checkpoints.find((q) => q.shrine && q.name === name)!; return F.start(c.pos.x, c.pos.z, c.pos.y); };
    const inside = (id: number) => beside(gate(id), 1);
    // Active static ambush white groups: 502 (drill yard) and 514 (forecourt). Old garden/upper-ward 507 & 517 were replaced by gardenGroups.ts.
    const upper: [string, number][] = [['the Forecourt shrine', shrine('Forecourt shrine')], ['gate 4', inside(4)]];
    const starts: Record<number, [string, number][]> = {
      514: upper,
    };
    const groups = [...new Set(L.spawns.enemies.filter((e) => e.groupId >= 500 && e.groupId <= 522 && e.class === 'phantom' && e.ambush).map((e) => e.groupId))].sort();
    expect(groups).toEqual([514]);
    for (const q of groups) {
      const a = L.spawns.enemies.find((e) => e.groupId === q)!.ambush!, leash = a.leash!;
      const flat = (p: Vec3) => p.x >= leash.min.x && p.x <= leash.max.x && p.z >= leash.min.z && p.z <= leash.max.z;
      const line: string[] = [];
      for (const [name, st] of starts[q]) {
        const from = F.at[st];
        const arms = (n: number) => { const p = F.at[n]; return !flat(p) || Math.hypot(p.x - from.x, p.z - from.z) >= 4; };
        const springs = (n: number) => { const p = F.at[n]; return flat(p) && Math.hypot(p.x - a.at.x, p.z - a.at.z) <= a.radius && Math.abs(p.y - a.at.y) <= 3; };
        const walk = F.walk(st, arms, springs, all);
        if (!walk) out.push(`group ${q} from ${name} ${show(from)}: no walk re-arms and springs them`);
        else line.push(`${name} ${(walk.cells * C).toFixed(1)} m (springs at ${show(F.at[walk.end])})`);
      }
      console.log(`RISE ${q}: ${line.join('; ')}`);
      // THE LEASH LIES IN ITS GATE's COURT (else the reds are counted by the flat rectangle, at any height, and one up on a roof
      // keeps the whites hidden and the gate shut)
      for (const g of gates.filter((x) => x.groups.includes(q))) if (leash.min.x < g.court.min.x - E || leash.max.x > g.court.max.x + E || leash.min.z < g.court.min.z - E || leash.max.z > g.court.max.z + E) out.push(`group ${q}'s leash x ${leash.min.x} … ${leash.max.x}, z ${leash.min.z} … ${leash.max.z} runs past ${nameOf(g.id)}'s court`);
    }
    expect(out).toEqual([]);
  });

  it("(10) he stands inside a gate's court when he stands at its shut bar", T, () => {
    const out: string[] = [];
    for (const g of gates) for (const b of g.bar) {
      const way = specOf(g.id)?.way ?? '+z', n = way[1] as 'x' | 'z', w = n === 'x' ? 'z' : 'x', c = g.court;
      let far = 0;
      for (let a = b.min[w] + R; a <= b.max[w] - R + E; a += 0.25) {
        const at = way[0] === '+' ? b.min[n] - R - 0.01 : b.max[n] + R + 0.01, p = n === 'x' ? { x: at, z: a } : { x: a, z: at };
        far = Math.max(far, Math.hypot(Math.max(c.min.x - p.x, p.x - c.max.x, 0), Math.max(c.min.z - p.z, p.z - c.max.z, 0)));
      }
      // (W2's door stands past G-D's bar in the next court: outside)
      console.log(`AT THE BAR ${nameOf(g.id)}: ${far ? `${far.toFixed(2)} m outside its court` : 'inside its court'}`);
      if (g.id < 10 && far > 0) out.push(`${nameOf(g.id)}: ${far.toFixed(2)} m outside`);
    }
    expect(out).toEqual([]);
  });

  it("(11) over the water yard's wall into the east ward (a jump he can make): with every gate shut it leads no further, and he gets back", T, () => {
    // (the wall stands at 71.5, 2.6 m over the bank outside and 3.5 m over the water yard; there is no other way on: the brook door is walled up)
    const all = bars(gates), out: string[] = [];
    const ward = F.reach([F.start(64, 782), F.start(80, 800)], all), box = F.reach([F.start(28, 755)], all);
    for (const q of fortGraph(L).spaces.filter((x) => !['K0', 'K1', 'K2', 'EW'].includes(x.id))) {
      const got = [...ward].filter((n) => (q.parts ?? [q.box]).some((p) => holds(p, F.at[n])));
      if (got.length) out.push(`from the ward ${q.id}: ${got.length} places, first ${show(F.at[got[0]])}`);
    }
    // back: every place of the ward walks to the wall's foot, and from there the real player goes over it into the water yard, with a jump and a
    // second one (the Mechanics Lead, 2026-12-23, when the bank went down to 68.9: the wall stays; `lowWall.test.ts` has every timing)
    const foot = new Set([...ward].filter((n) => F.at[n].x > 62.8 && F.at[n].x < 64 && F.at[n].z > 776 && F.at[n].z < 786));
    const ok = F.canReach(foot, ward, all), lost = [...ward].filter((n) => !ok.has(n) && !box.has(n));
    const over = [...foot].filter((_, i) => i % 5 === 0), held = over.filter((n) => ![20, 14, 26].some((again) => getsOut(F.at[n], box, all, again)));
    console.log(`WARD, every gate shut: ${ward.size} places, ${lost.length} without a walk to the water yard's wall${lost.length ? ' (' + lost.slice(0, 5).map((n) => show(F.at[n])).join(' ') + ')' : ''}; ${over.length - held.length}/${over.length} tries over it from its foot`);
    if (!over.length || held.length) out.push(`no way back over the wall from ${held.length} of ${over.length} places at its foot${held.length ? ': ' + held.slice(0, 5).map((n) => show(F.at[n])).join(' ') : ''}`);
    // THE CONTROL: the same wall as high as the yard's (80): from nowhere at its foot does he come over it
    const high: Solid = { id: 999_003, box: box3(LOW_WALL.x0, LOW_WALL.top + UP, LOW_WALL.z0, LOW_WALL.x1, 80 + UP, LOW_WALL.z1), material: 'stone', tag: 'test' };
    const tall: Level = { ...L, solids: [...L.solids, high] };
    expect(over.slice(0, 3).filter((n) => [20, 14, 26].some((again) => getsOut(F.at[n], box, all, again, tall))).map((n) => show(F.at[n])), 'over a wall 80 high').toEqual([]);
    for (const n of lost.slice(0, 10)) if (!getsOut(F.at[n], new Set([...ok, ...box]), all)) out.push(`held in the ward at ${show(F.at[n])}`);
    expect(out).toEqual([]);
  });

  // (8) the gorge way: retired (old gorge-far path & slot gorge replaced by the four-seasons garden, templeCourt.ts:530)

  it('(9) nobody is held between the x 62 wall and the rising rock beside it', T, () => {
    const b = bars(shut([1, 2, 5, 3])), out: string[] = [], x1 = GARDEN.east.x0, z1 = GARDEN.east.z1;
    const s = F.reach([F.start(28, 755), F.start(50, 842)], b), ok = F.canReach(new Set([...s].filter((n) => holds(gate(4).court, F.at[n]))), s, b);
    const tops = new Map<string, number[]>();
    for (const n of ok) { const k = cell(F.at[n].x, F.at[n].z); tops.set(k, [...(tops.get(k) ?? []), F.at[n].y]); }
    let tried = 0;
    for (let x = x1 - 2; x <= GARDEN.east.x1 + 3; x += 0.25) for (let z = 838; z <= z1 + 7; z += 0.5) {
      // dropped in from over the rock (79): the real player, hands off, until he comes to rest
      if (!F.ph.isFree(bodyAt({ x, y: 79 + UP, z }))) continue;
      const sim = new Sim(L);
      sim.physics.setDynamicSolids(b.map((box, i): Solid => ({ id: 910_000 + i, box, material: 'wood', tag: 'gate', slideTop: true })));
      const p = createPlayer({ spawn: { x, y: 79 + UP, z }, yaw: 0 });
      sim.add(p);
      for (let i = 0; i < 150; i++) sim.step(emptyInput(), FIXED_DT);
      tried++;
      if (p.motor.grounded && near(p.pos.x, p.pos.z).some((k) => (tops.get(k) ?? []).some((y) => Math.abs(y - p.pos.y) < 0.6))) continue;
      if (!getsOut(p.pos, ok, b)) out.push(`dropped at (${x}, ${z}) he is held at ${show(p.pos)} (${p.motor.mode})`);
    }
    console.log(`BESIDE THE WALL: ${tried} drops, ${out.length} held`);
    expect(tried).toBeGreaterThan(100);
    expect(out.slice(0, 12)).toEqual([]);
  });

  it('the groups are the pin’s', () => {
    expect(COURT_GROUPS).toEqual({ K0: [500], KD: [501], K3: [503], K5: [506, 507], HALL: [508, 521], K6: [510, 511] });
  });

  it('every gate names its court, and the gates of one court the same one', () => {
    const names = gates.map((g) => [g.id, g.courtName] as const).sort((a, b) => a[0] - b[0]);
    expect(names).toEqual([
      [1, 'the outer court'], [2, 'the drill yard'], [3, 'the lane'], [4, undefined], [5, 'the audience hall'], [8, 'the forecourt'],
      [11, 'the outer court'], [13, 'the drill yard'],
    ]);
    for (const a of gates) for (const b of gates) if (a.groups.join() === b.groups.join()) expect(a.courtName, `gates ${a.id} and ${b.id}`).toBe(b.courtName);
  });
});
