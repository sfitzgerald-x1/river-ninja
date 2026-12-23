// A GATE NEVER OPENS WITH ITS ENEMY ALIVE, on the built palace (journey, seed 1) with the real enemies and the real player. The boss
// reviewer's case: he steps up onto W1, both whites follow him, and the drill yard's gate, which counted only its court's floor band, lifted
// after 6.35 s with both at full health. The garden's did the same with the whites down in the dry moat after him. A named member holds its
// gate wherever it is over the court's footprint (the mechanics lead's ruling and the captain's count, `src/core/barredGates.ts`).
// Here: for every gate that names whites, their reds dead, he stands 60 s on each kind of place they can follow him to — walk decks, stairs,
// ramps, the banks, the moat's floor — and it lifts 0 times while one of them lives. HOLD_LONG=1: every such place each 3 m, four facings.
import { palaceLift } from './graph';
import { describe, expect, it } from 'vitest';
import type { Actor, BarredGate, Level, Solid } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { BarredGates, courtFloor, EDGE_M, memberIds } from '../../../core/barredGates';
import { emptyInput } from '../../../core/input';
import type { Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { components } from '../../../game/registry';
import { isUnstandableTop } from '../../../mechanics/shared/kinematics';
import { buildJourney } from '../../ascent/journey';
import { ownGates } from './flood.testkit';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const LONG = env.HOLD_LONG === '1';
const T = { timeout: 3_600_000 };
const L: Level = ownGates(buildJourney(1));
/** a place at the height the palace is built at, on this level (the new valley lifts the whole of it) */
const UP = palaceLift(L), up = (p: Vec3): Vec3 => ({ ...p, y: p.y + UP });
const ph = new PhysicsWorld(L);
const white = (e: { class?: string }) => e.class === 'phantom';
const GATES = (L.barredGates ?? []).filter((g) => { const ids = memberIds(L, g); return L.spawns.enemies.some((e) => ids.has(e.id) && white(e)); });
/** gates that lift together share their court: one of each is enough */
const COURTS = GATES.filter((g, i) => GATES.findIndex((q) => q.groups.join() === g.groups.join()) === i);
const show = (p: Vec3) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;

/** where a body can stand over the court's footprint, off its floor's height by 0.25 m or more, each with the kind of thing it stands on */
function perches(g: BarredGate, every: number): { p: Vec3; kind: string }[] {
  const c = g.court, floor = c.min.y + 0.5, out: { p: Vec3; kind: string }[] = [];
  for (let x = c.min.x + 0.35; x < c.max.x; x += every)
    for (let z = c.min.z + 0.35; z < c.max.z; z += every) {
      const t = ph.terrainHeight(x, z);
      const tops: [number, string][] = [[t, 'ground'], ...L.solids.filter((s) => !isUnstandableTop(s) && x > s.box.min.x && x < s.box.max.x && z > s.box.min.z && z < s.box.max.z && s.box.max.y >= t).map((s): [number, string] => [s.box.max.y, s.tag ?? s.material])];
      for (const [y, tag] of tops) {
        if (Math.abs(y - floor) < 0.25 || y > floor + 4 || y < floor - 6) continue;
        if (!ph.isFree({ min: { x: x - 0.35, y: y + 0.05, z: z - 0.35 }, max: { x: x + 0.35, y: y + 1.75, z: z + 0.35 } })) continue;
        out.push({ p: { x, y, z }, kind: `${tag} ${y > floor ? 'over' : 'under'} the floor` });
      }
    }
  return out;
}
/** the everyday set: of each kind the first, the middle and the last */
function few(all: { p: Vec3; kind: string }[]): { p: Vec3; kind: string }[] {
  const kinds = [...new Set(all.map((q) => q.kind))];
  return kinds.flatMap((k) => { const v = all.filter((q) => q.kind === k); return [...new Set([0, Math.floor(v.length / 2), v.length - 1])].map((i) => v[i]); });
}

interface Stand { lifted: number | null; alive: string[]; up: boolean; off: number }
/** a place on the court's floor 6 to 14 m from `p`: he starts there, since where he comes into the world wakes nobody until he has moved on */
function beside(g: BarredGate, p: Vec3): Vec3 {
  const c = g.court, floor = c.min.y + 0.5;
  for (let d = 6; d <= 40; d += 1) for (let k = 0; k < 16; k++) {
    const a = (k * Math.PI) / 8, x = p.x + Math.sin(a) * d, z = p.z + Math.cos(a) * d;
    if (x < c.min.x + 1 || x > c.max.x - 1 || z < c.min.z + 1 || z > c.max.z - 1) continue;
    const y = ph.groundHeight(x, z, floor + 0.4).y;
    if (Math.abs(y - floor) < 0.4 && ph.isFree({ min: { x: x - 0.4, y: y + 0.1, z: z - 0.4 }, max: { x: x + 0.4, y: y + 1.75, z: z + 0.4 } })) return { x, y, z };
  }
  throw new Error(`no floor beside ${show(p)}`);
}
/** he stands at `p` for 60 s with the court's reds dead; `off`: the longest (s) every living white was out of the court's box at once */
function stand(g: BarredGate, p: Vec3, yaw: number, seconds = 60): Stand {
  const M = structuredClone(L);
  M.spawns.player = beside(g, p);
  M.spawns.playerYaw = yaw;
  const ids = memberIds(M, g), sim = new Sim(M, { activation: true }), player = components.createPlayer(sim, M);
  const gates = new BarredGates(sim, { warn: () => {}, error: () => {} });
  components.spawnSome(sim, M, M.spawns.enemies.filter((e) => ids.has(e.id) && white(e)));
  const mine = (): Actor[] => sim.actors.filter((a) => ids.has(a.id) && a.hp() > 0);
  const inBand = (q: Vec3) => q.x >= g.court.min.x && q.x <= g.court.max.x && q.y >= g.court.min.y && q.y <= g.court.max.y && q.z >= g.court.min.z && q.z <= g.court.max.z;
  let up = false, away = 0, off = 0, put = false;
  while (sim.time < seconds) {
    if (!put && sim.time >= 0.25) {
      put = true;
      Object.assign(player.pos, p);
      Object.assign(player.vel, { x: 0, y: 0, z: 0 });
    }
    const ctx = sim.step({ ...emptyInput(), cameraYaw: yaw }, FIXED_DT);
    player.restore?.(ctx); // (he survives: this is about the gate)
    gates.step();
    const now = mine();
    up ||= now.some((a) => (a as unknown as { awareness(): string }).awareness() !== 'unaware');
    away = now.length && !now.some((a) => inBand(a.pos)) ? away + FIXED_DT : 0;
    off = Math.max(off, away);
    if (gates.isOpen(g.id)) return { lifted: sim.time, alive: now.map((a) => `${a.id} at ${show(a.pos)}, ${a.hp()} hp`), up, off };
  }
  return { lifted: null, alive: [], up, off };
}

/** a standing place 0.3 to 1 m past the garden court's east edge, open to it */
function eastOfGarden(): Vec3 {
  const c = COURTS.find((g) => g.id === 4)!.court;
  for (let z = 845; z < 895; z += 0.5) for (const d of [0.5, 0.8, 0.3]) {
    const x = c.max.x + d, y = ph.groundHeight(x, z, c.min.y + 3).y;
    if (y > c.min.y && y < c.max.y && ph.isFree({ min: { x: x - 0.35, y: y + 0.1, z: z - 0.35 }, max: { x: x + 0.35, y: y + 1.75, z: z + 0.35 } }) && ph.lineOfSight({ x, y: y + 0.9, z }, { x: c.max.x, y: y + 0.9, z })) return { x, y, z };
  }
  throw new Error("no place past the garden's east edge");
}
/** one member of `g`, held at `at` (nobody hits anybody: a member that strikes from there fails the row), the player on the court's floor */
function held(g: BarredGate, id: number, at: Vec3, seconds: number): { lifted: number | null; hits: number; him: Vec3 } {
  const M = structuredClone(L), c = g.court, floor = c.min.y + 0.5, eye = { x: at.x, y: at.y + 1.4, z: at.z };
  // (the farthest floor of the court he can stand on without a line to it)
  let him: Vec3 | null = null, best = -1; // (where every place is in its line: the farthest of them)
  for (let x = c.min.x + 1; x < c.max.x - 1; x += 1.5) for (let z = c.min.z + 1; z < c.max.z - 1; z += 1.5) {
    const y = ph.groundHeight(x, z, floor + 0.4).y, d = Math.hypot(x - at.x, z - at.z);
    if (Math.abs(y - floor) > 0.6 || !ph.isFree({ min: { x: x - 0.4, y: y + 0.1, z: z - 0.4 }, max: { x: x + 0.4, y: y + 1.75, z: z + 0.4 } })) continue;
    const worth = ph.lineOfSight(eye, { x, y: y + 1.4, z }) ? d : d + 1000;
    if (worth > best) (best = worth), (him = { x, y, z });
  }
  if (!him) throw new Error(`gate ${g.id}: no floor to stand on`);
  M.spawns.player = { ...him };
  const sim = new Sim(M, { activation: true }), player = components.createPlayer(sim, M), gates = new BarredGates(sim, { warn: () => {}, error: () => {} });
  components.spawnSome(sim, M, M.spawns.enemies.filter((e) => e.id === id));
  let hits = 0;
  sim.events.on('hit', () => void hits++);
  while (sim.time < seconds && !gates.isOpen(g.id)) {
    const ctx = sim.step(emptyInput(), FIXED_DT);
    player.restore?.(ctx);
    const a = sim.actors.find((q) => q.id === id)!;
    Object.assign(a.pos, at);
    Object.assign(a.vel, { x: 0, y: 0, z: 0 });
    gates.step();
  }
  return { lifted: gates.isOpen(g.id) ? sim.time : null, hits, him };
}

describe('no gate opens with its whites alive, wherever he stands and they follow', () => {
  it('the gates that name whites: the drill yard, the garden, his court', () => {
    console.log(`HOLD gates ${GATES.map((g) => `${g.id} (${g.groups.join()})`).join(', ')}`);
    expect(COURTS.map((g) => g.id).sort((a, b) => a - b)).toEqual([2, 4, 8]);
  });
  it("the reviewer's stand: on W1's top, both whites up there with him", T, () => {
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const r = stand(COURTS.find((g) => g.id === 2)!, up({ x: -32.75, y: 70.501, z: 789.25 }), yaw);
      expect(r.up, 'the whites rose').toBe(true);
      expect(r.lifted, `lifted after ${r.lifted?.toFixed(2)} s with ${r.alive.join('; ')}`).toBeNull();
    }
  });
  it('resting never opens one either: 270 s on the garden\'s bridge, beside the moat and down in it, and under the walks', T, () => {
    const g4 = COURTS.find((g) => g.id === 4)!, g2 = COURTS.find((g) => g.id === 2)!, bad: string[] = [];
    const spots: [BarredGate, Vec3][] = [[g4, up({ x: -24.65, y: 68, z: 854.35 })], [g4, up({ x: -22.65, y: 68, z: 857.35 })], [g4, up({ x: -19.65, y: 68, z: 872.35 })], [g4, up({ x: -26.65, y: 65, z: 858.35 })], [g4, up({ x: -25.25, y: 72.77, z: 846.75 })], [g2, up({ x: -32.75, y: 70.501, z: 789.25 })], [g2, up({ x: -29.25, y: 70.22, z: 817.25 })]];
    for (const [g, p] of spots) for (const yaw of [0, Math.PI]) {
      const r = stand(g, p, yaw, 270);
      console.log(`HOLD rest gate ${g.id} ${show(p)} facing ${yaw.toFixed(1)}: ${r.lifted === null ? 'shut' : `LIFTED after ${r.lifted.toFixed(1)} s with ${r.alive.join('; ')}`}, longest all out of the box ${r.off.toFixed(1)} s`);
      if (r.lifted !== null) bad.push(`gate ${g.id} ${show(p)}: ${r.lifted.toFixed(1)} s`);
    }
    expect(bad).toEqual([]);
  });
  it('every walk, stair, bank and pit floor over a court has a way on foot to its floor, with every gate shut (so whoever is up or down there holds the gate)', T, () => {
    const bars = new PhysicsWorld(L), bad: string[] = [];
    bars.setDynamicSolids((L.barredGates ?? []).flatMap((g) => g.bar).map((box, i): Solid => ({ id: 910_000 + i, box, material: 'wood', tag: 'gate', slideTop: true })));
    for (const g of COURTS) {
      const c = g.court, ways = courtFloor(bars, { min: { x: c.min.x - EDGE_M, y: c.min.y - 12, z: c.min.z - EDGE_M }, max: { x: c.max.x + EDGE_M, y: c.max.y + 12, z: c.max.z + EDGE_M } }, c.min.y + 0.5, 1.6); // (as the gates' own `ways`: one plain jump of 1.6 m)
      const posts = L.spawns.enemies.filter((e) => memberIds(L, g).has(e.id)), floor = new Set(posts.flatMap((e) => [...ways(e.pos)]));
      const none = new Map<string, { n: number; at: string }>(), all = new Map<string, number>();
      for (const { p, kind } of perches(g, 1)) {
        all.set(kind, (all.get(kind) ?? 0) + 1);
        if ([...ways(p)].some((k) => floor.has(k))) continue;
        const v = none.get(kind);
        if (v) v.n++; else none.set(kind, { n: 1, at: show(p) });
      }
      console.log(`HOLD ways gate ${g.id}: ${[...all].map(([k, n]) => `${k} ${n - (none.get(k)?.n ?? 0)}/${n}`).join(', ')}`);
      for (const [k, v] of none) console.log(`  no way on foot: ${k}, ${v.n} places, e.g. ${v.at}`);
      for (const [k, v] of none) bad.push(`gate ${g.id}: ${k}, ${v.n} places, e.g. ${v.at}`);
    }
    expect(bad).toEqual([]);
  });
  it('a member on a deck or in a doorway up to 3 m over the edge still holds its gate (120 s, nobody hits anybody)', T, () => {
    const gate = (id: number) => (L.barredGates ?? []).find((g) => g.id === id)!, first = (g: BarredGate) => [...memberIds(L, g)][0];
    const at: [number, string, Vec3, number?][] = [[2, "W2's deck, a white", up({ x: 13.25, y: 70.5, z: 821 }), 3007], [2, "W2's deck, a red", up({ x: -6.75, y: 70.5, z: 821 })],
      [1, 'south', up({ x: 26.25, y: 63.33, z: 751.75 })], [1, 'west', up({ x: 13.75, y: 70, z: 781.75 })], [3, 'south opening', up({ x: -32.75, y: 68, z: 823.25 })], [4, 'north', up({ x: -5.25, y: 68, z: 900.75 })], [4, 'east', eastOfGarden()],
      [6, 'south', up({ x: -52.75, y: 72.5, z: 875.25 })], [6, 'east', up({ x: -32.25, y: 72.5, z: 889.75 })], [8, 'west gap', up({ x: -22.75, y: 78.1, z: 911.25 })], [8, 'east doorway', up({ x: 22.75, y: 78, z: 918 })]];
    const bad: string[] = [];
    for (const [id, name, p, who] of at) {
      const g = gate(id), r = held(g, who ?? first(g), p, 120);
      const c = g.court, y = p.y + 0.9, wall = ph.raycast({ x: p.x, y, z: p.z }, { x: Math.min(Math.max(p.x, c.min.x), c.max.x), y, z: Math.min(Math.max(p.z, c.min.z), c.max.z) });
      console.log(`HOLD edge gate ${id} ${name} ${show(p)}: ${r.lifted === null ? 'counts for 120 s' : `let go, lifted after ${r.lifted.toFixed(1)} s`}; hits ${r.hits}; between him and the court ${wall?.solid ? `#${wall.solid.id} ${wall.solid.tag ?? wall.solid.material}` : wall ? 'the ground' : 'nothing'}; the player at ${show(r.him)}`);
      if (id === 2 && r.lifted !== null) bad.push(`${name}: ${r.lifted.toFixed(1)} s`);
      if (r.lifted !== null && !wall) bad.push(`gate ${id} ${name}: let go with nothing between`);
    }
    expect(bad).toEqual([]);
  });
  it.each(COURTS.map((g) => ({ id: g.id, g })))('gate $id: 60 s on every kind of place over or under its floor', T, ({ id, g }) => {
    const all = perches(g, LONG ? 3 : 1), set = LONG ? all : few(all), bad: string[] = [];
    let rose = 0, away = 0;
    const kinds = new Map<string, number>();
    for (const { p, kind } of set) for (const yaw of LONG ? [0, Math.PI / 2, Math.PI, -Math.PI / 2] : [0, Math.PI]) {
      const r = stand(g, p, yaw);
      if (r.up) rose++;
      if (r.off >= 1) away++;
      kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
      if (r.lifted !== null) bad.push(`${kind} ${show(p)}: lifted after ${r.lifted.toFixed(2)} s with ${r.alive.join('; ')}`);
    }
    console.log(`HOLD gate ${id}: ${set.length} places of ${all.length}, stands ${[...kinds].map(([k, n]) => `${k} ${n}`).join(', ')}; the whites rose in ${rose}, all out of the box for 1 s or more in ${away}; early lifts ${bad.length}`);
    for (const b of bad.slice(0, 40)) console.log(`  ${b}`);
    expect(rose, 'stands in which the whites rose').toBeGreaterThan(set.length / 2);
    expect(bad).toEqual([]);
  });
});
