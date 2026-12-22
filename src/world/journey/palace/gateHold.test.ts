// A GATE NEVER OPENS WITH ITS ENEMY ALIVE, on the built palace (journey, seed 1) with the real enemies and the real player. The boss
// reviewer's case: he steps up onto W1, both whites follow him, and the drill yard's gate, which counted only its court's floor band, lifted
// after 6.35 s with both at full health. The garden's did the same with the whites down in the dry moat after him. A named member holds its
// gate wherever it is over the court's footprint (the mechanics lead's ruling and the captain's count, `src/core/barredGates.ts`).
// Here: for every gate that names whites, their reds dead, he stands 60 s on each kind of place they can follow him to — walk decks, stairs,
// ramps, the banks, the moat's floor — and it lifts 0 times while one of them lives. HOLD_LONG=1: every such place each 3 m, four facings.
import { describe, expect, it } from 'vitest';
import type { Actor, BarredGate, Level } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { BarredGates, memberIds } from '../../../core/barredGates';
import { emptyInput } from '../../../core/input';
import type { Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { components } from '../../../game/registry';
import { isUnstandableTop } from '../../../mechanics/shared/kinematics';
import { buildJourney } from '../../ascent/journey';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const LONG = env.HOLD_LONG === '1';
const T = { timeout: 3_600_000 };
const L: Level = buildJourney(1);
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
function stand(g: BarredGate, p: Vec3, yaw: number): Stand {
  const M = structuredClone(L);
  M.spawns.player = beside(g, p);
  M.spawns.playerYaw = yaw;
  const ids = memberIds(M, g), sim = new Sim(M, { activation: true }), player = components.createPlayer(sim, M);
  const gates = new BarredGates(sim, { warn: () => {}, error: () => {} });
  components.spawnSome(sim, M, M.spawns.enemies.filter((e) => ids.has(e.id) && white(e)));
  const mine = (): Actor[] => sim.actors.filter((a) => ids.has(a.id) && a.hp() > 0);
  const inBand = (q: Vec3) => q.x >= g.court.min.x && q.x <= g.court.max.x && q.y >= g.court.min.y && q.y <= g.court.max.y && q.z >= g.court.min.z && q.z <= g.court.max.z;
  let up = false, away = 0, off = 0, put = false;
  while (sim.time < 60) {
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

describe('no gate opens with its whites alive, wherever he stands and they follow', () => {
  it('the gates that name whites: the drill yard, the garden, his court', () => {
    console.log(`HOLD gates ${GATES.map((g) => `${g.id} (${g.groups.join()})`).join(', ')}`);
    expect(COURTS.map((g) => g.id).sort((a, b) => a - b)).toEqual([2, 4, 8]);
  });
  it("the reviewer's stand: on W1's top, both whites up there with him", T, () => {
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const r = stand(COURTS.find((g) => g.id === 2)!, { x: -32.75, y: 70.501, z: 789.25 }, yaw);
      expect(r.up, 'the whites rose').toBe(true);
      expect(r.lifted, `lifted after ${r.lifted?.toFixed(2)} s with ${r.alive.join('; ')}`).toBeNull();
    }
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
