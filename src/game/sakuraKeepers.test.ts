// THE SAKURA MAZE'S THREE KEEPERS and the game's own gate (core/barredGates.ts): a sound record; shut after one and two have fallen, open on
// the third, in any order; a loaded run with all three gone finds it open; and from everywhere on the trail near his post a keeper walks home.
import { describe, expect, it } from 'vitest';
import { BarredGates, barredGateProblems, canWalkToPost, memberIds } from '../core/barredGates';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import { Sim } from '../core/sim';
import { createPlayer } from '../mechanics/player';
import { inp } from '../mechanics/player/testkit';
import { buildJourney } from '../world/ascent/journey';
import { SAKURA_MAZE, SAKURA_MAZE_ON, sakuraTrail } from '../world/journey/sakuraMaze';
import { SAKURA_GROUND_ON } from '../world/sakuraGround';
import { forgetSquads } from '../mechanics/enemies';
import { forgetWhites } from '../mechanics/phantom';
import { components } from './registry';
import { fortGroups } from './runSave';
import { pointOf, resetWorld } from './worldReset';

describe("the sakura maze's keepers and the game's own gate", () => {
  const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on];
  SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = true;
  const level = buildJourney(1);
  [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on] = was;
  const KEEPERS = [112, 2500, 2506], HIS_MEN = [2501, 2502], gate = level.barredGates!.find((g) => g.groups.includes(342))!;
  const spawnOf = (id: number) => level.spawns.enemies.find((e) => e.id === id)!;

  it('is a sound record: three keepers, one group each; the lieutenant’s two men are in his group and do not count', () => {
    expect(barredGateProblems(level)).toEqual([]);
    expect(gate.keepers).toBe(true);
    for (const id of gate.only!) expect(spawnOf(id), `${id}`).toBeDefined();
    expect([...memberIds(level, gate)].sort((a, b) => a - b)).toEqual(KEEPERS);
    expect(level.spawns.enemies.filter((e) => e.groupId === spawnOf(2500).groupId).map((e) => e.id).sort()).toEqual([2500, ...HIS_MEN]);
    expect(new Set(KEEPERS.map((id) => spawnOf(id).groupId)).size).toBe(3);
  });

  it('stays shut after one and two, opens on the third, in any order', () => {
    for (const order of [[112, 2500, 2506], [2506, 112, 2500], [2500, 2506, 112]]) {
      const sim = new Sim(level), lifts: number[] = [];
      const p = createPlayer({ spawn: { x: 62, y: sim.physics.groundHeight(62, -240).y, z: -240 }, yaw: 0 });
      sim.add(p);
      components.spawnSome(sim, level, level.spawns.enemies.filter((e) => [...KEEPERS, ...HIS_MEN].includes(e.id)));
      const faults: string[] = [], gates = new BarredGates(sim, { error: (m) => faults.push(m) });
      sim.events.on('barredGate', (e) => { if (e.gateId === gate.id) lifts.push(e.gateId); });
      const idle = (s: number) => { for (let i = 0; i < s * 60; i++) { sim.step(inp({ yaw: 0 }), FIXED_DT); gates.step(); } };
      idle(1);
      for (const [k, id] of order.entries()) {
        const man = sim.actors.find((a) => a.id === id)!;
        const was = { ...p.pos }; Object.assign(p.pos, { x: man.pos.x, y: man.pos.y, z: man.pos.z - 2 });
        try { for (let n = 0; n < 12 && man.alive(); n++) { man.receiveHit({ attackerId: p.id, kind: 'heavy', damage: 999, knockback: { x: 0, y: 0, z: 0 }, pos: { ...man.pos }, heavy: true }, sim.context(emptyInput(), FIXED_DT)); idle(0.5); } } finally { Object.assign(p.pos, was); }
        idle(3);
        expect(man.alive(), `${id}`).toBe(false);
        expect(gates.isOpen(gate.id), `after ${k + 1} of 3, order ${order}`).toBe(k === 2);
        expect(lifts).toHaveLength(k === 2 ? 1 : 0);
      }
      expect(faults).toEqual([]);
      for (const id of HIS_MEN) expect(sim.actors.find((a) => a.id === id)!.alive(), `${id} lives on`).toBe(true);
    }
  }, 240_000);

  it('the lieutenant leads his men in his own camp: none of them starts a swing while he guards or winds up, no two warnings at once, and each gets his turn', () => {
    for (const side of [0, 2.1, 4.2]) {
      const sim = new Sim(level), post = spawnOf(2500).pos, x = post.x + Math.sin(side) * 1.6, z = post.z + Math.cos(side) * 1.6, at = { x, y: sim.physics.groundHeight(x, z).y, z };
      const p = createPlayer({ spawn: at, yaw: 0 });
      sim.add(p);
      components.spawnSome(sim, level, level.spawns.enemies.filter((e) => e.id === 2500 || HIS_MEN.includes(e.id)));
      const him = sim.actors.find((a) => a.id === 2500) as unknown as { holds(): boolean; notice(c: unknown, at: object, why: string): void }, hearts = (p as unknown as { health: { hp: number; max: number } }).health;
      const warned = new Map<number, number>();
      let [held, broke, two] = [false, 0, 0];
      sim.events.on('enemyTelegraph', (e) => { warned.set(e.enemyId, (warned.get(e.enemyId) ?? 0) + 1); if (e.enemyId !== 2500 && held && him.holds()) broke++; });
      sim.step(inp({ yaw: 0 }), FIXED_DT);
      him.notice(sim.context(emptyInput(), FIXED_DT), { ...p.pos }, 'group');
      for (let i = 0; i < 40 * 60; i++) {
        held = him.holds();
        Object.assign(p.pos, at); Object.assign(p.vel, { x: 0, y: 0, z: 0 }); hearts.hp = hearts.max; // (he stands there and takes it)
        sim.step(inp({ yaw: 0 }), FIXED_DT);
        if (sim.actors.filter((a) => a.faction === 'enemy' && a.view().anim === 'windup').length > 1) two++;
      }
      console.log(`KEEPERS the lieutenant's camp, from ${side}: warnings ${[...warned].map(([id, n]) => `${id} ${n}`).join(', ')}; his men against his guard ${broke}; two at once ${two} steps`);
      expect([broke, two]).toEqual([0, 0]);
      for (const id of [2500, ...HIS_MEN]) expect(warned.get(id) ?? 0, `${id} gets his turn`).toBeGreaterThan(1);
    }
  }, 240_000);

  it('a loaded run with all three gone finds it open, with one left it is shut', () => {
    for (const left of [[], [112], [2500], [2506]]) {
      const sim = new Sim(level);
      components.spawnSome(sim, level, level.spawns.enemies.filter((e) => left.includes(e.id)));
      const gates = new BarredGates(sim, { opened: [] });
      gates.restore();
      expect(gates.isOpen(gate.id), `${left}`).toBe(!left.length);
    }
  }, 120_000);

  it('two have fallen and he dies: all three stand again, the gate is shut and counts from the start (the game’s own `resetWorld`)', () => {
    const sim = new Sim(level), mine = level.spawns.enemies.filter((e) => [...KEEPERS, ...HIS_MEN].includes(e.id));
    const p = createPlayer({ spawn: { x: 62, y: sim.physics.groundHeight(62, -240).y, z: -240 }, yaw: 0 });
    sim.add(p);
    components.spawnSome(sim, level, mine);
    const gates = new BarredGates(sim, { error: () => undefined }), standing = () => KEEPERS.filter((id) => sim.actors.find((a) => a.id === id)?.alive());
    const idle = (secs: number) => { for (let i = 0; i < secs * 60; i++) { sim.step(inp({ yaw: 0 }), FIXED_DT); gates.step(); } };
    const fell = (id: number) => {
      const man = sim.actors.find((a) => a.id === id)!;
      const was = { ...p.pos }; Object.assign(p.pos, { x: man.pos.x, y: man.pos.y, z: man.pos.z - 2 });
      try { for (let n = 0; n < 12 && man.alive(); n++) { man.receiveHit({ attackerId: p.id, kind: 'heavy', damage: 999, knockback: { x: 0, y: 0, z: 0 }, pos: { ...man.pos }, heavy: true }, sim.context(emptyInput(), FIXED_DT)); idle(1); } } finally { Object.assign(p.pos, was); }
      idle(3);
    };
    idle(1);
    fell(112);
    fell(2500);
    expect(standing()).toEqual([2506]);
    const back = resetWorld(sim, pointOf(null), mine, fortGroups(level), new Set(), [], sim.context(emptyInput(), FIXED_DT), {
      forget: () => { forgetSquads(sim.physics); forgetWhites(sim.physics); }, shut: (o) => gates.reset(o), refill: () => [],
      spawn: (l) => { components.spawnSome(sim, level, l); }, settle: () => gates.restore(),
    });
    expect(back.sort((a, b) => a - b)).toEqual([...KEEPERS, ...HIS_MEN].sort((a, b) => a - b));
    idle(3);
    expect(standing()).toEqual(KEEPERS);
    expect(gates.isOpen(gate.id), 'after the death').toBe(false);
    // (the one who was left before does not make three now)
    fell(2506);
    expect(gates.isOpen(gate.id), 'one of three').toBe(false);
    fell(112);
    fell(2500);
    expect(gates.isOpen(gate.id), 'all three of this life').toBe(true);
  }, 240_000);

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

  it('the heavy cannot be lost: wherever he can be lured or knocked on his 14 m leash, he can walk home, and the player can walk to him from the trail', () => {
    const { physics } = new Sim(level), post = spawnOf(112).pos, home = new Set<string>(), all: [number, number][] = [], trail = sakuraTrail();
    const near = trail.reduce((a, b) => (Math.hypot(b[0] - post.x, b[1] - post.z) < Math.hypot(a[0] - post.x, a[1] - post.z) ? b : a));
    const on = (x: number, z: number) => ({ x, y: physics.groundHeight(x, z).y, z }), key = (x: number, z: number) => `${x},${z}`;
    for (let i = -11; i <= 11; i++) for (let j = -11; j <= 11; j++) if (Math.hypot(i, j) * 1.5 <= 16.5) all.push([i, j]);
    const at = (i: number, j: number) => on(post.x + i * 1.5, post.z + j * 1.5);
    for (const [i, j] of all) if (canWalkToPost(physics, at(i, j), post)) home.add(key(i, j));
    // (a knock carries him 3 m at most: from a place on his ground, with nothing solid between)
    // (nor onto a trunk's or a gate's top: only the ground itself counts)
    const ground = (i: number, j: number) => at(i, j).y - physics.terrainHeight(at(i, j).x, at(i, j).z) < 0.6;
    const lost = all.filter(([i, j]) => !home.has(key(i, j)) && ground(i, j) && all.some(([a, b]) => home.has(key(a, b)) && Math.hypot(a - i, b - j) <= 2 && physics.lineOfSight({ ...at(a, b), y: at(a, b).y + 1 }, { ...at(i, j), y: Math.max(at(a, b).y, at(i, j).y) + 1 })));
    console.log(`KEEPERS the heavy's ground: ${all.length} places, he walks home from ${home.size}; within a knock and no way home ${lost.length}: ${lost.slice(0, 10).map(([i, j]) => { const p = at(i, j); return `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`; }).join(' ')}`);
    expect(home.size).toBeGreaterThan(80);
    expect(canWalkToPost(physics, on(...(near as [number, number])), post), 'the player, from the trail').toBe(true);
    expect(lost).toEqual([]);
  }, 240_000);
});
