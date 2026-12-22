// The three mini-bosses' own arenas on the real journey: he falls, the player dies in the next stretch and comes back INSIDE
// the arena (Checkpoint.bossExit may lie there). Nothing of the fight may start again, and nobody of the boss's group is left:
// a death and a reload lead to the same world. (The Ronin's white ninjas outlive him: "his phantoms are not touched".)
import { describe, expect, it } from 'vitest';
import type { Actor, GameEvents, SimContext } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { GateController } from '../core/gates';
import { emptyInput } from '../core/input';
import { Sim } from '../core/sim';
import { forgetSquads, prepareNav } from '../mechanics/enemies';
import { forgetWhites } from '../mechanics/phantom';
import { buildJourney } from '../world';
import { components } from './registry';
import { BossFights, dropInFlightProjectiles, resumePlayer, searchReturnPose } from './resume';
import { applySaveToLevel, fortGroups } from './runSave';
import { resetWorld, takeWorldPoint } from './worldReset';

describe('back in a beaten boss’s arena', () => {
  for (const [i, name] of [[0, 'the Bandit King'], [1, 'the Dragon Empress'], [2, 'the Hollow Ronin']] as const)
    it(`${name}: no fight, no shut door, no health bar, and nobody of the boss’s men`, { timeout: 240_000 }, () => {
      const level = buildJourney(1);
      const fort = level.forts[i], c = fort.courtyard;
      const boss = level.spawns.enemies.find((e) => e.id === fort.bossSpawnId)!;
      boss.debugHp = 1;
      const group = fortGroups(level).find((g) => g.fortId === fort.id)!;
      const sim = new Sim(level);
      const middle = { x: (c.min.x + c.max.x) / 2, y: boss.pos.y, z: (c.min.z + c.max.z) / 2 };
      const inCourt = searchReturnPose(sim.physics, middle, 6)!;
      expect(inCourt).not.toBeNull();
      level.spawns.player = { ...inCourt };
      const gates = new GateController(sim, { swing: true });
      const player = components.createPlayer(sim, level);
      components.spawnEnemies(sim, level);
      prepareNav(sim.physics);
      const fights = new BossFights();
      const log: string[] = [];
      sim.events.on('bossEngaged', (e) => { fights.engage(e.fortId, e.enemyId); log.push(`engaged ${e.fortId}`); });
      sim.events.on('bossDisengaged', (e) => { fights.disengage(e.fortId); log.push(`disengaged ${e.fortId}`); });
      sim.events.on('bossDefeated', (e) => { fights.defeat(e.fortId); log.push(`defeated ${e.fortId}`); });
      const killed: number[] = [];
      sim.events.on('hit', (e) => { if (e.killed && e.targetId !== player.id && e.targetId < 10_000) killed.push(e.targetId); });
      sim.events.on('gate', (e: GameEvents['gate']) => { if (e.closed) log.push(`shut ${e.fortId}`); });
      let ctx!: SimContext;
      const run = (seconds: number, until: () => boolean = () => false, whole = true) => {
        for (let k = 0; k < seconds / FIXED_DT && !until(); k++) {
          ctx = sim.step(emptyInput(), FIXED_DT);
          gates.step();
          if (whole) player.restore?.(ctx);
        }
      };
      const him = () => sim.actors.find((a) => a.id === boss.id) as Actor;
      const strike = (a: Actor, damage: number) => a.receiveHit({ attackerId: a === (player as Actor) ? boss.id : player.id, kind: 'heavy', damage, knockback: { x: 0, y: 0, z: 0 }, pos: { ...a.pos }, heavy: true }, sim.context(emptyInput(), FIXED_DT));
      run(12, () => fights.engaged.has(fort.id));
      expect(log).toContain(`engaged ${fort.id}`);
      run(6); // the doors shut behind him
      // (the Ronin sidesteps every blow outside his openings, and the first one that lands stops at half his health)
      const seen: Record<string, number> = {};
      for (let k = 0; k < 90 / FIXED_DT && !fights.beaten.has(fort.id); k++) {
        const b = him() as Actor & { exposed?(): boolean; debug?(): { state?: string } };
        const doing = `${b.debug?.().state ?? '?'} hp ${b.hp()}`;
        seen[doing] = (seen[doing] ?? 0) + 1;
        if (i !== 2 || b.exposed?.()) strike(b, 99);
        run(FIXED_DT);
      }
      expect(fights.beaten.has(fort.id), `he never fell: ${JSON.stringify(seen)} ${log.join(', ')}`).toBe(true);
      expect(gates.isSealed(fort.id)).toBe(false);
      // his fall is the save point (Checkpoint.bossExit)
      const point = takeWorldPoint(sim.actors, killed, fortGroups(level), fights.beaten, [], []);
      run(1);
      // he dies, and comes back in the arena (main.ts's order)
      for (let k = 0; k < 600 && player.alive(); k++) { strike(player, 99); run(FIXED_DT, undefined, false); }
      expect(player.alive()).toBe(false);
      run(2.2, undefined, false);
      const left = sim.actors.filter((a) => group.ids.has(a.id) && a.hp() > 0).map((a) => a.id);
      resetWorld<SimContext, Actor>(sim, point, level.spawns.enemies, fortGroups(level), fights.beaten, [], ctx, {
        forget: () => { forgetSquads(sim.physics); forgetWhites(sim.physics); dropInFlightProjectiles(sim); },
        shut: () => [], refill: () => [], settle: () => undefined,
        spawn: (s) => components.spawnSome(sim, level, s),
      });
      resumePlayer(player, inCourt, ctx);
      // a reload in this moment gives the same enemies
      const living = () => sim.actors.filter((a) => a.faction === 'enemy' && a.hp() > 0).map((a) => a.id).sort((a, b) => a - b);
      const reload = { ...level, forts: level.forts.map((f) => ({ ...f })), spawns: { ...level.spawns } };
      applySaveToLevel(reload, { beaten: [{ fortId: fort.id }], killed: [...point.killed], spent: [] });
      expect(living()).toEqual(reload.spawns.enemies.map((e) => e.id).sort((a, b) => a - b));
      expect(left.length, 'some of his men outlived him').toBeGreaterThan(0);
      log.length = 0;
      run(15, undefined, false);
      expect(log).toEqual([]);
      expect(components.hudView(sim, false).boss).toBeNull();
      expect([gates.isClosed(fort.id), gates.isSealed(fort.id), gates.isWarded(fort.id)]).toEqual([false, false, false]);
      expect(fights.inFight(player.pos, level.forts, () => true)).toBe(false);
      expect(sim.actors.filter((a) => a.faction === 'enemy' && (group.ids.has(a.id) || (a as { groupId?: number }).groupId === boss.groupId)).map((a) => a.id)).toEqual([]);
      expect([player.alive(), player.hp()]).toEqual([true, player.maxHp()]); // nobody touches him for 15 s
      console.log(`COURT ${name}: survivors removed ${JSON.stringify(left)}, came back at (${inCourt.x.toFixed(1)}, ${inCourt.y.toFixed(1)}, ${inCourt.z.toFixed(1)})`);
    });
});
