// HEAD 1 — THE EMPRESS's COURT LIVE ON THE JOURNEY (the lead, for the user's launch): her arena built in its journey frame,
// her front gate opening, seal 2 her back gate onto leg 3. With the game's own debug start (`?at=A2-entry&skip=2`,
// `applyDebugStart`) and the real `GateController`, a skipped Empress leaves her court FULLY WALKABLE — the front gate never
// shuts, no ward rises, seal 2 is open — and the real player walks in through her front gate and out through seal 2 onto
// leg 3's road. Not skipped, she still seals her court: a player who steps in engages her and her front gate goes solid.
import { describe, expect, it } from 'vitest';
import type { BossId, HitResult, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GateController } from '../../core/gates';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { applyDebugStart, resolveDebugStart } from '../../game/debugStart';
import { createArcher } from '../../mechanics/archer';
import { createBandit, createBanditKing } from '../../mechanics/bandit';
import { createShogun } from '../../mechanics/boss';
import { createCombatKit } from '../../mechanics/combat';
import { createDragonEmpress } from '../../mechanics/empress';
import { createNinja } from '../../mechanics/enemies';
import { createHeavy } from '../../mechanics/heavy';
import { createPhantom } from '../../mechanics/phantom';
import { createPlayer } from '../../mechanics/player';
import { createHollowRonin } from '../../mechanics/ronin';
import { byClass, spawnEnemies, type EnemyFactory } from '../../mechanics/shared/enemy';
import { driveRoute } from '../../poc/world/routeDriver';
import { reachClosure } from './closure';
import { buildJourney, JOURNEY_PARTS } from './journey';

const T = { timeout: 1_200_000 };
const byBoss = (bosses: Partial<Record<BossId, EnemyFactory>>, fallback: EnemyFactory): EnemyFactory => (spawn, level, deps) => (spawn.boss ? (bosses[spawn.boss] ?? fallback) : fallback)(spawn, level, deps);

/** A live world on `level`: the real player (unhittable: he walks on through anything), every enemy, the GateController. */
function live(level: Level) {
  const sim = new Sim(level);
  const kit = createCombatKit();
  const player = createPlayer({ spawn: level.spawns.player, yaw: level.spawns.playerYaw, combat: kit.combat, autoRespawn: false });
  sim.add(player);
  (player as { bindEvents?: (e: Sim['events']) => void }).bindEvents?.(sim.events);
  player.receiveHit = (): HitResult => ({ applied: false, damage: 0, killed: false });
  const ninja = byClass({ blade: createNinja, archer: createArcher, heavy: createHeavy, phantom: createPhantom, bandit: createBandit });
  const shogun = byBoss({ hollowRonin: createHollowRonin, banditKing: createBanditKing, dragonEmpress: createDragonEmpress }, createShogun);
  spawnEnemies(level, { ninja, shogun }, { shuriken: kit.shuriken }, (a) => sim.add(a));
  const gates = new GateController(sim);
  const engaged: number[] = [];
  sim.events.on('bossEngaged', (e) => engaged.push(e.fortId));
  return { sim, player, gates, engaged };
}

describe("the journey, HEAD 1: the Empress's court live", () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: skip=2 — her court fully walkable, in by the front gate and out by seal 2 onto leg 3`, T, () => {
      const level = buildJourney(seed);
      const P = JOURNEY_PARTS.get(level)!;
      const f = level.forts.find((q) => q.id === 2)!;
      expect(f.gate && f.seal?.length && (f as { wards?: unknown[] }).wards?.length).toBeTruthy();
      const seal = f.seal![f.seal!.length - 1];
      const probe = new Sim(level).physics;
      const sec = resolveDebugStart(new URLSearchParams('at=A2-entry&skip=2'), level, probe as never)!;
      expect(sec).toBeTruthy();
      applyDebugStart(level, sec);
      expect(level.spawns.enemies.filter((e) => e.boss)).toEqual([]);
      expect(f.seal).toBeUndefined();
      const { sim, player, gates, engaged } = live(level);
      const g = f.gate!;
      const gx = (g.min.x + g.max.x) / 2;
      const sx = (seal.min.x + seal.max.x) / 2;
      const road3 = P.legs[1].checks.road.filter((q) => q.z > seal.max.z + 3).slice(0, 3).map((q) => ({ x: q.x, z: q.z }));
      // out by her north opening, on the thousand-gates road (it leaves her court at its north wall and runs through seal 2)
      const tg = (level.paths ?? []).find((p) => p.id === 'thousand-gates')!.points.filter((q) => q.z < seal.max.z + 10).map((q) => ({ x: q.x, z: q.z }));
      const route = [{ x: player.pos.x, z: player.pos.z }, { x: gx, z: g.min.z - 2 }, { x: gx, z: g.max.z + 3 }, { x: tg[0].x, z: tg[0].z - 4 }, ...tg, { x: sx, z: seal.max.z + 2 }, ...road3];
      let shut = false, warded = false;
      const orig = sim.step.bind(sim);
      (sim as unknown as { step: (i: unknown, d: number) => unknown }).step = (i, d) => { const r = orig(i as never, d); gates.step(); shut ||= gates.isClosed(2) || gates.isClosing(2); warded ||= gates.isWarded(2); return r; };
      const r = driveRoute(sim, player, route, { legTimeout: 40 });
      console.log(`journey A2 skip=2, seed ${seed}: ${r.legs}/${route.length - 1} legs, failure ${r.failure}; at (${player.pos.x.toFixed(1)}, ${player.pos.y.toFixed(2)}, ${player.pos.z.toFixed(1)}); engaged ${engaged.join(',') || 'none'}; gate shut ${shut}, warded ${warded}`);
      expect(r.failure).toBeNull();
      expect(player.pos.z).toBeGreaterThan(seal.max.z + 2);
      expect(engaged.includes(2)).toBe(false);
      expect(shut).toBe(false);
      expect(warded).toBe(false);
    });

  for (const seed of [1, 2, 3])
    it(`seed ${seed}: NO WAY ROUND HER COURT — from her approach, her gate and seals shut, the closure reaches nothing north of her court's line`, T, () => {
      const level = buildJourney(seed);
      const f = level.forts.find((q) => q.id === 2)!;
      const g = f.gate!;
      const gc = { x: (g.min.x + g.max.x) / 2, z: (g.min.z + g.max.z) / 2 };
      // the road before her gate, 10–40 m out
      const road = (level.paths ?? []).flatMap((p) => p.points).filter((q) => q.z < g.min.z - 1 && Math.hypot(q.x - gc.x, q.z - gc.z) > 10 && Math.hypot(q.x - gc.x, q.z - gc.z) < 40);
      expect(road.length).toBeGreaterThan(0);
      const cl = reachClosure(level, { x0: gc.x - 70, z0: g.min.z - 60, x1: gc.x + 70, z1: g.min.z + 90 }, road.map((q) => ({ x: q.x, z: q.z, y: q.y })), [g, ...(f.seal ?? [])]);
      const north = f.bounds.max.z + 0.5;
      const out = cl.nodes.filter((n, i) => cl.reached[i] && n.z > north && n.x > -45 && n.x < 5);
      console.log(`journey A2 way round, seed ${seed}: ${out.length} reached nodes north of z ${north}${out.length ? ' e.g. ' + out.slice(0, 4).map((n) => `(${n.x.toFixed(1)}, ${n.y.toFixed(1)}, ${n.z.toFixed(1)})`).join(' ') + ' via ' + cl.chain(cl.nodes.indexOf(out[0])).slice(0, 400) : ''}`);
      expect(out.length).toBe(0);
    });

  it('seed 1: NOT skipped, she still seals her court — a player who steps in engages her and her front gate goes solid', T, () => {
    const level = buildJourney(1);
    const f = level.forts.find((q) => q.id === 2)!;
    const probe = new Sim(level).physics;
    applyDebugStart(level, resolveDebugStart(new URLSearchParams('at=A2-entry'), level, probe as never)!);
    const { sim, player, gates, engaged } = live(level);
    const g = f.gate!;
    const gx = (g.min.x + g.max.x) / 2;
    const c = f.courtyard;
    const route = [{ x: player.pos.x, z: player.pos.z }, { x: gx, z: g.min.z - 2 }, { x: gx, z: g.max.z + 3 }, { x: (c.min.x + c.max.x) / 2, z: c.min.z + 6 }];
    const orig = sim.step.bind(sim);
    (sim as unknown as { step: (i: unknown, d: number) => unknown }).step = (i, d) => { const r = orig(i as never, d); gates.step(); return r; };
    driveRoute(sim, player, route, { legTimeout: 40 });
    const inp = emptyInput();
    for (let t = 0; t < 8 / FIXED_DT && !gates.isClosed(2); t++) sim.step(inp, FIXED_DT);
    console.log(`journey A2 not skipped: engaged ${engaged.join(',') || 'none'}; gate closed ${gates.isClosed(2)}, warded ${gates.isWarded(2)}; player at (${player.pos.x.toFixed(1)}, ${player.pos.z.toFixed(1)})`);
    expect(engaged.includes(2)).toBe(true);
    expect(gates.isClosed(2)).toBe(true);
  });
});
