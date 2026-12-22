// THE GATES, PROVEN ON THE BUILT PALACE (journey, seed 1) with the real enemies: no gate can stay shut on the player, and none is
// given away. The layout half (every court can be reached and left with every bar shut) is `gates.test.ts`; this is the running game.
import { describe, expect, it } from 'vitest';
import type { Actor, BarredGate, EnemySpawn, Level } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { BarredGates, LIFT_CLEAR_S, OUT_S, barredGateProblems, courtFloorOf, holdsCourt, memberIds } from '../../../core/barredGates';
import { emptyInput } from '../../../core/input';
import type { Vec3 } from '../../../core/math';
import { Sim } from '../../../core/sim';
import { components } from '../../../game/registry';
import { buildJourney } from '../../ascent/journey';

const T = { timeout: 1_800_000 };
const BUILT = buildJourney(1);
const MAIN = [1, 2, 3, 4, 5, 6, 8];
const GATES = (BUILT.barredGates ?? []).filter((g) => MAIN.includes(g.id));
const garrison = (L: Level) => L.spawns.enemies.filter((e) => e.groupId >= 500 && e.groupId <= 520);
const show = (p: Vec3) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;

function start(at: Vec3, spawns: (L: Level) => EnemySpawn[]) {
  const L = structuredClone(BUILT);
  L.spawns.player = { ...at };
  const sim = new Sim(L, { activation: true });
  const warnings: string[] = [];
  const player = components.createPlayer(sim, L);
  const gates = new BarredGates(sim, { warn: (m) => warnings.push(m), error: (m) => warnings.push(m) });
  components.spawnSome(sim, L, spawns(L));
  const run = (seconds: number, pin?: () => void, until?: () => boolean) => {
    const t0 = sim.time;
    while (sim.time - t0 < seconds - 1e-9 && !until?.()) {
      const ctx = sim.step(emptyInput(), FIXED_DT);
      player.restore?.(ctx); // he survives: this is about the gate
      pin?.();
      gates.step();
    }
    return sim.time - t0;
  };
  return { L, sim, player, gates, warnings, run };
}
const by = (sim: Sim, id: number): Actor => sim.actors.find((a) => a.id === id)!;

describe('the palace gates and their garrison', () => {
  it('seven main gates; no level fault', () => {
    expect(GATES.map((g) => g.id).sort((a, b) => a - b)).toEqual(MAIN);
    const problems = barredGateProblems(BUILT);
    console.log('[proof] barredGateProblems:', JSON.stringify(problems));
    expect(problems).toEqual([]);
  });

  it('none of the garrison is dropped at its own post in the first 35 s, and every gate is still shut', T, () => {
    const r = start(BUILT.spawns.player, garrison);
    const n = garrison(r.L).length;
    r.run(35);
    console.log(`[proof] ${n} posted; warnings after 35 s: ${JSON.stringify(r.warnings)}`);
    expect(n).toBe(50);
    expect(r.warnings).toEqual([]);
    expect(r.gates.openedIds()).toEqual([]);
    for (const g of r.L.barredGates!) for (const id of memberIds(r.L, g)) expect(holdsCourt(r.sim, g.court, by(r.sim, id)), `gate ${g.id}, enemy ${id} at ${show(by(r.sim, id).pos)}`).toBe(true);
  });
});

describe.each(GATES.map((g) => ({ id: g.id, g })))('gate $id', ({ id, g }: { id: number; g: BarredGate }) => {
  const members = [...memberIds(BUILT, g)];
  const mid = { x: (g.court.min.x + g.court.max.x) / 2, z: (g.court.min.z + g.court.max.z) / 2 };
  const far = BUILT.spawns.player;
  const only = (m: number) => (L: Level) => garrison(L).filter((e) => e.id === m);

  it('every member in turn, last one left and knocked out of the court alive: the gate lifts, or he is back on floor the player can walk to', T, () => {
    const out: string[] = [];
    for (const m of members) {
      const r = start(far, only(m));
      r.run(0.5);
      const a = by(r.sim, m);
      expect(r.gates.isOpen(id)).toBe(false);
      // over the nearest side of the court, 3 m past it, from 4 m up
      const p = a.pos, c = g.court;
      const side = [[c.min.x - 3, p.z, p.x - c.min.x], [c.max.x + 3, p.z, c.max.x - p.x], [p.x, c.min.z - 3, p.z - c.min.z], [p.x, c.max.z + 3, c.max.z - p.z]].sort((u, v) => u[2] - v[2])[0];
      Object.assign(a.pos, { x: side[0], y: c.max.y + 2, z: side[1] });
      const t = r.run(20, undefined, () => r.gates.isOpen(id));
      const open = r.gates.isOpen(id);
      const back = holdsCourt(r.sim, c, a);
      out.push(`${m}: ${open ? `open after ${t.toFixed(1)} s` : back ? `back in the court at ${show(a.pos)}` : `SHUT, at ${show(a.pos)}`}`);
      expect(open || back, out[out.length - 1]).toBe(true);
    }
    console.log(`[proof] gate ${id}, knocked out: ${out.join('; ')}`);
  });

  it('a member stranded on a ledge in the court (pinned there): the gate lifts within the times', T, () => {
    const probe = start(far, () => []);
    const floor = courtFloorOf(probe.sim.physics, g.court);
    let band: Vec3 | null = null;
    let over: Vec3 | null = null;
    for (const s of probe.L.solids) {
      const x = (s.box.min.x + s.box.max.x) / 2, z = (s.box.min.z + s.box.max.z) / 2, y = s.box.max.y;
      if (s.slideTop || x < g.court.min.x + 0.5 || x > g.court.max.x - 0.5 || z < g.court.min.z + 0.5 || z > g.court.max.z - 0.5 || y < g.court.min.y + 1.5 || y > g.court.max.y + 8) continue;
      if (!probe.sim.physics.isFree({ min: { x: x - 0.3, y: y + 0.05, z: z - 0.3 }, max: { x: x + 0.3, y: y + 1.7, z: z + 0.3 } })) continue;
      const p = { x, y: y + 0.01, z };
      if (y <= g.court.max.y - 0.02 && !floor(p).size) band ??= p;
      if (y > g.court.max.y) over ??= p;
    }
    const m = members[0];
    const res: string[] = [];
    for (const [what, at, limit] of [['in the floor band', band, OUT_S + LIFT_CLEAR_S], ['above it', over, LIFT_CLEAR_S]] as const) {
      if (!at) { res.push(`${what}: no such top in this court`); continue; }
      const r = start(far, only(m));
      r.run(0.5);
      const a = by(r.sim, m);
      const t = r.run(limit + 0.5, () => { Object.assign(a.pos, at); Object.assign(a.vel, { x: 0, y: 0, z: 0 }); }, () => r.gates.isOpen(id));
      res.push(`${what} at ${show(at)}: ${r.gates.isOpen(id) ? `open after ${t.toFixed(1)} s` : 'SHUT'}`);
      expect(r.gates.isOpen(id), res[res.length - 1]).toBe(true);
      expect(t).toBeLessThanOrEqual(limit + 0.1);
    }
    console.log(`[proof] gate ${id}, stranded (court middle ${mid.x.toFixed(0)}, ${mid.z.toFixed(0)}): ${res.join('; ')}`);
  });
});
