// THE SAKURA MAZE'S THREE KEEPERS and the game's own gate (core/barredGates.ts): a sound record; shut after one and two have fallen, open on
// the third, in any order; a loaded run with all three gone finds it open; and from everywhere on the trail near his post a keeper walks home.
import { describe, expect, it } from 'vitest';
import { BarredGates, barredGateProblems, canWalkToPost } from '../core/barredGates';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import { Sim } from '../core/sim';
import { createPlayer } from '../mechanics/player';
import { inp } from '../mechanics/player/testkit';
import { buildJourney } from '../world/ascent/journey';
import { SAKURA_MAZE, SAKURA_MAZE_ON, sakuraTrail } from '../world/journey/sakuraMaze';
import { SAKURA_GROUND_ON } from '../world/sakuraGround';
import { components } from './registry';

describe("the sakura maze's keepers and the game's own gate", () => {
  const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on];
  SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = true;
  const level = buildJourney(1);
  [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on] = was;
  const KEEPERS = [2500, 2506, 2507], gate = level.barredGates!.find((g) => g.groups.includes(342))!;
  const spawnOf = (id: number) => level.spawns.enemies.find((e) => e.id === id)!;

  it('is a sound record: three keepers, one group each, nobody else counted', () => {
    expect(barredGateProblems(level)).toEqual([]);
    expect(gate.keepers).toBe(true);
    expect(level.spawns.enemies.filter((e) => gate.groups.includes(e.groupId ?? -1)).map((e) => e.id).sort()).toEqual(KEEPERS);
    expect(new Set(KEEPERS.map((id) => spawnOf(id).groupId)).size).toBe(3);
  });

  it('stays shut after one and two, opens on the third, in any order', () => {
    for (const order of [[2500, 2507, 2506], [2506, 2500, 2507]]) {
      const sim = new Sim(level), lifts: number[] = [];
      const p = createPlayer({ spawn: { x: 62, y: sim.physics.groundHeight(62, -240).y, z: -240 }, yaw: 0 });
      sim.add(p);
      components.spawnSome(sim, level, level.spawns.enemies.filter((e) => KEEPERS.includes(e.id)));
      const faults: string[] = [], gates = new BarredGates(sim, { error: (m) => faults.push(m) });
      sim.events.on('barredGate', (e) => { if (e.gateId === gate.id) lifts.push(e.gateId); });
      const idle = (s: number) => { for (let i = 0; i < s * 60; i++) { sim.step(inp({ yaw: 0 }), FIXED_DT); gates.step(); } };
      idle(1);
      for (const [k, id] of order.entries()) {
        const man = sim.actors.find((a) => a.id === id)!;
        for (let n = 0; n < 12 && man.alive(); n++) { man.receiveHit({ attackerId: p.id, kind: 'heavy', damage: 999, knockback: { x: 0, y: 0, z: 0 }, pos: { ...man.pos }, heavy: true }, sim.context(emptyInput(), FIXED_DT)); idle(0.5); }
        idle(3);
        expect(man.alive(), `${id}`).toBe(false);
        expect(gates.isOpen(gate.id), `after ${k + 1} of 3, order ${order}`).toBe(k === 2);
        expect(lifts).toHaveLength(k === 2 ? 1 : 0);
      }
      expect(faults).toEqual([]);
    }
  }, 240_000);

  it('a loaded run with all three gone finds it open, with one left it is shut', () => {
    for (const left of [[], [2507]]) {
      const sim = new Sim(level);
      components.spawnSome(sim, level, level.spawns.enemies.filter((e) => left.includes(e.id)));
      const gates = new BarredGates(sim, { opened: [] });
      gates.restore();
      expect(gates.isOpen(gate.id), `${left}`).toBe(!left.length);
    }
  }, 120_000);

  it('every keeper can walk back to his post from the trail round it', () => {
    const { physics } = new Sim(level), stuck: string[] = [];
    let n = 0;
    for (const id of KEEPERS) {
      const post = spawnOf(id).pos;
      for (const [x, z] of sakuraTrail()) {
        if (Math.hypot(x - post.x, z - post.z) > 30 || x < SAKURA_MAZE.toll.x1 + 0.5) continue; // (nobody stands in the shut gate)
        n++;
        if (!canWalkToPost(physics, { x, y: physics.groundHeight(x, z).y, z }, post)) stuck.push(`${id} from (${x.toFixed(1)}, ${z.toFixed(1)})`);
      }
    }
    console.log(`KEEPERS walk home: ${n} places tried, stuck ${stuck.length}: ${stuck.slice(0, 8).join('; ')}`);
    expect(n).toBeGreaterThan(20);
    expect(stuck).toEqual([]);
  }, 240_000);
});
