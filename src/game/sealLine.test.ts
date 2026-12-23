// The line at the three real seals ("Defeat the Bandit King to open the gate"), on the journey: wherever he can stand before a
// shut seal he reads it, and with everybody there it goes only while a boss is in his fight.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../core/contract';
import { GateController } from '../core/gates';
import { emptyInput } from '../core/input';
import type { Vec3 } from '../core/math';
import type { PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { prepareNav } from '../mechanics/enemies';
import { buildJourney } from '../world';
import { GateKeepers, SEAL_M, sealSpeaks, sealsOf, type Seal } from './gateKeepers';
import { components } from './registry';
import { BossFights, searchReturnPose } from './resume';

interface Spot {
  p: Vec3;
  /** m from his feet to the seal's nearest point, on the level. */
  off: number;
  /** m of his feet over the seal's foot. */
  up: number;
  line: boolean;
}
/** Every place within SEAL_M of the seal where he can stand, 1 m apart: before it, on the stairs, and on the cliffs beside it. */
function ground(ph: PhysicsWorld, seal: Seal): Spot[] {
  const keepers = new GateKeepers([], () => [], ph, [], [seal]);
  const foot = Math.min(...seal.boxes.map((b) => b.min.y));
  const span = (k: 'x' | 'z') => [Math.min(...seal.boxes.map((b) => b.min[k])) - SEAL_M, Math.max(...seal.boxes.map((b) => b.max[k])) + SEAL_M];
  const [x0, x1] = span('x'), [z0, z1] = span('z');
  const out: Spot[] = [];
  for (let x = x0; x <= x1; x++)
    for (let z = z0; z <= z1; z++)
      for (const y of new Set([foot + 6, foot + 2.5, foot - 1, foot - 5].map((h) => Math.round(ph.groundHeight(x, z, h).y * 100) / 100))) {
        const p = searchReturnPose(ph, { x, y, z }, 0.3);
        if (!p || Math.hypot(p.x - x, p.z - z) > 0.3 || Math.abs(p.y - y) > 0.3) continue;
        const off = Math.min(...seal.boxes.map((b) => Math.hypot(Math.max(b.min.x - p.x, 0, p.x - b.max.x), Math.max(b.min.z - p.z, 0, p.z - b.max.z))));
        keepers.step({ pos: p, alive: true }, FIXED_DT);
        if (off <= SEAL_M) out.push({ p, off, up: p.y - foot, line: keepers.view([]) !== null });
      }
  return out;
}
/** Straight before the seal on the boss's side, about 6 m off. */
function before(level: Level, seal: Seal, spots: readonly Spot[]): Vec3 {
  const boss = level.spawns.enemies.find((e) => e.id === level.forts.find((f) => f.id === seal.fortId)!.bossSpawnId)!.pos;
  const mid = (k: 'x' | 'z') => seal.boxes.reduce((s, b) => s + (b.min[k] + b.max[k]) / 2 / seal.boxes.length, 0);
  // (the way leads through it across its long side; where it is about square, from the boss)
  const wide = (k: 'x' | 'z') => Math.max(...seal.boxes.map((b) => b.max[k])) - Math.min(...seal.boxes.map((b) => b.min[k]));
  const square = Math.max(wide('x'), wide('z')) < 1.3 * Math.min(wide('x'), wide('z'));
  const across = (square ? Math.abs(boss.z - mid('z')) > Math.abs(boss.x - mid('x')) : wide('x') > wide('z')) ? 'x' : 'z', along = across === 'x' ? 'z' : 'x';
  const side = spots.filter((s) => s.line && Math.abs(s.up) < 4 && Math.sign(s.p[along] - mid(along)) === Math.sign(boss[along] - mid(along)));
  const miss = (s: Spot) => Math.abs(s.off - 6) + Math.abs(s.p[across] - mid(across));
  return side.sort((a, b) => miss(a) - miss(b))[0].p;
}

describe('the line at a mini-boss’s seal, on the journey', () => {
  it('wherever he can stand within 4.5 m of it, on its level or on the way up to it', { timeout: 240_000 }, () => {
    const level = buildJourney(1), ph = new Sim(level).physics;
    for (const seal of sealsOf(level)) {
      const spots = ground(ph, seal).filter((s) => Math.abs(s.up) < 4); // (higher up are the cliffs over it)
      const at = before(level, seal, spots);
      console.log(`SEAL ${seal.name}: ${spots.filter((s) => s.line).length} of ${spots.length} spots; straight before it (${at.x.toFixed(1)}, ${at.y.toFixed(1)}, ${at.z.toFixed(1)}); without: ${spots.filter((s) => !s.line).map((s) => `(${s.p.x.toFixed(1)}, ${s.p.z.toFixed(1)}) ${s.off.toFixed(1)} m`).join(', ')}`);
      expect(spots.filter((s) => s.off <= 4.5).length).toBeGreaterThan(20);
      expect(spots.find((s) => s.p === at)!.off, 'about 6 m before it').toBeGreaterThan(4);
      expect(spots.filter((s) => s.off <= 4.5 && !s.line), seal.name).toEqual([]);
    }
  });

  it('with everybody there: 4 s before it, the line is gone exactly while a boss is in his fight', { timeout: 240_000 }, () => {
    for (const i of [0, 1, 2]) {
      const level = buildJourney(1), seal = sealsOf(level)[i], sim = new Sim(level);
      level.spawns.player = { ...before(level, seal, ground(sim.physics, seal)) };
      const gates = new GateController(sim, { swing: true });
      const player = components.createPlayer(sim, level);
      components.spawnEnemies(sim, level);
      prepareNav(sim.physics);
      const fights = new BossFights();
      sim.events.on('bossEngaged', (e) => fights.engage(e.fortId, e.enemyId));
      sim.events.on('bossDisengaged', (e) => fights.disengage(e.fortId));
      const keepers = new GateKeepers([], () => sim.actors, sim.physics, [], sealsOf(level), sealSpeaks((id) => gates.isSealed(id), fights));
      let read = 0;
      for (let k = 0; k < 4 / FIXED_DT; k++) {
        const ctx = sim.step(emptyInput(), FIXED_DT);
        gates.step();
        player.restore?.(ctx);
        keepers.step({ pos: player.pos, alive: player.alive() }, FIXED_DT);
        const line = keepers.view([]) !== null;
        if (line) read++;
        expect(line, `${seal.name}, ${sim.time.toFixed(2)} s`).toBe(!fights.engaged.size);
      }
      console.log(`READ ${seal.name}: ${(read * FIXED_DT).toFixed(1)} of 4 s`);
      expect(read).toBeGreaterThan(0);
    }
  });
});
