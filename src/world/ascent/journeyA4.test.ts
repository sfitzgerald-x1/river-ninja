// HEAD 3 — THE SHOGUN's HALL LIVE ON THE JOURNEY (the lead): his hall as on main (four braziers, the beams set into the
// ceiling), his doors shut on engagement by the game's controller, no seal — he is the last boss: his defeat is victory
// (the captain's run code reads BOSS_ORDER; `chapterEnd` is null once every fort has its boss). With the game's debug
// start and the real GateController.
import { BOSS_ORDER } from '../../core/contract';
import { chapterEnd } from '../../game/chapter';
import { shrineResumeProblems } from './validate';
import { describe, expect, it } from 'vitest';
import type { BossId, HitResult, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GateController } from '../../core/gates';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { applyDebugStart, resolveDebugStart } from '../../game/debugStart';
import { createArcher } from '../../mechanics/archer';
import { createBandit, createBanditKing } from '../../mechanics/bandit';
import { createShogun, createShogunMaster } from '../../mechanics/boss';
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
import { buildJourney } from './journey';
import type { Box3 } from '../../core/math';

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
  const shogun = byBoss({ hollowRonin: createHollowRonin, banditKing: createBanditKing, dragonEmpress: createDragonEmpress, shogun: createShogunMaster }, createShogun) /* (the game's registry: the two-stage Shogun that ships — the boss coder) */;
  spawnEnemies(level, { ninja, shogun }, { shuriken: kit.shuriken }, (a) => sim.add(a));
  const gates = new GateController(sim);
  const engaged: number[] = [];
  sim.events.on('bossEngaged', (e) => engaged.push(e.fortId));
  return { sim, player, gates, engaged };
}



const inBox = (n: { x: number; z: number }, B: Box3, m = 0) => n.x >= B.min.x - m && n.x <= B.max.x + m && n.z >= B.min.z - m && n.z <= B.max.z + m;

describe("the journey, HEAD 3: the Shogun's hall live — the run's end", () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: four live forts, their bosses in BOSS_ORDER, no chapter end; his hall as on main (four braziers, the beams in the ceiling, no seal)`, T, () => {
      const l = buildJourney(seed);
      expect(chapterEnd(l)).toBeNull();
      const bosses = l.forts.map((f) => l.spawns.enemies.find((e) => e.id === f.bossSpawnId)?.boss);
      expect(bosses).toEqual([...BOSS_ORDER]);
      const f4 = l.forts.find((f) => f.id === 4)!;
      expect(f4.gate).toBeTruthy();
      expect(f4.seal ?? []).toEqual([]);
      expect(l.solids.filter((s) => s.tag === 'brazier').length).toBe(4);
      const C = f4.courtyard;
      for (const b of l.solids.filter((s) => s.tag === 'temple-beam')) expect(b.box.max.y).toBeGreaterThan(C.min.y + 8);
      // the highest standing place on his floor (below his ceiling) is a brazier top
      const onFloor = l.solids.filter((s) => s.box.min.x < C.max.x && s.box.max.x > C.min.x && s.box.min.z < C.max.z && s.box.max.z > C.min.z && s.box.max.y > C.min.y + 0.3 && s.box.max.y < C.min.y + 8);
      expect(onFloor.map((s) => s.tag)).toEqual(['brazier', 'brazier', 'brazier', 'brazier']);
    });

  for (const seed of [1, 2, 3])
    it(`seed ${seed}: the Temple walk shrine (the restart before his hall) passes the resume rule — open ground, outside his fort, walkable from its zone`, T, () => {
      const l = buildJourney(seed);
      expect(shrineResumeProblems(l)).toEqual([]);
      expect(l.checkpoints.some((c) => c.name === 'Waystation shrine'), 'the Waystation shrine is gone').toBe(false);
      const f4 = l.forts.find((f) => f.id === 4)!;
      // With the four-seasons garden on, Forecourt shrine (25) is the last shrine before the Shogun's hall (Temple walk 21 retired -> 25).
      const tw = l.checkpoints.find((c) => c.shrine && c.id === 25)!;
      expect(tw).toBeTruthy();
      expect(inBox(tw.pos, f4.bounds)).toBe(false);
      let clear = Infinity;
      for (const s of l.solids) { if (s.box.max.y <= tw.pos.y + 0.3 || s.box.min.y > tw.pos.y + 2.5) continue; clear = Math.min(clear, Math.hypot(Math.max(s.box.min.x - tw.pos.x, 0, tw.pos.x - s.box.max.x), Math.max(s.box.min.z - tw.pos.z, 0, tw.pos.z - s.box.max.z))); }
      const off = Math.hypot(Math.max(f4.bounds.min.x - tw.pos.x, 0, tw.pos.x - f4.bounds.max.x), Math.max(f4.bounds.min.z - tw.pos.z, 0, tw.pos.z - f4.bounds.max.z));
      console.log(`journey A4 Forecourt shrine (25), seed ${seed}: (${tw.pos.x}, ${tw.pos.y}, ${tw.pos.z}), clear ${clear.toFixed(2)} m, ${off.toFixed(1)} m from his fort's box`);
      expect(clear).toBeGreaterThanOrEqual(3);
    });

  it('seed 1: the debug starts — boss4 and arena4 at his live hall; skip=4 leaves it walkable (doors open, nobody in it); not skipped, stepping in engages him and his doors shut', T, () => {
    const level = buildJourney(1);
    const f4 = level.forts.find((q) => q.id === 4)!;
    const probe = new Sim(level).physics;
    for (const at of ['boss4', 'arena4']) {
      const sec = resolveDebugStart(new URLSearchParams(`at=${at}`), level, probe as never) as unknown as { pos: { x: number; z: number } } | null;
      expect(sec, at).toBeTruthy();
      expect(Math.hypot(sec!.pos.x - (f4.gate!.min.x + f4.gate!.max.x) / 2, sec!.pos.z - f4.gate!.min.z), `${at} by his hall`).toBeLessThan(40);
    }
    // skip=4: his hall walkable, nobody in it, the doors never shut
    {
      const lv = buildJourney(1);
      const f = lv.forts.find((q) => q.id === 4)!;
      applyDebugStart(lv, resolveDebugStart(new URLSearchParams('at=arena4&skip=4'), lv, new Sim(lv).physics as never)!);
      expect(lv.spawns.enemies.filter((e) => e.boss === 'shogun' || e.fortId === 4)).toEqual([]);
      const { sim, player, gates, engaged } = live(lv);
      const g = f.gate!;
      const gx = (g.min.x + g.max.x) / 2;
      let shut = false;
      const orig = sim.step.bind(sim);
      (sim as unknown as { step: (i: unknown, d: number) => unknown }).step = (i, d) => { const r = orig(i as never, d); gates.step(); shut ||= gates.isClosed(4) || gates.isClosing(4); return r; };
      const c = f.courtyard;
      const r = driveRoute(sim, player, [{ x: player.pos.x, z: player.pos.z }, { x: gx, z: g.min.z - 2 }, { x: gx, z: g.max.z + 3 }, { x: (c.min.x + c.max.x) / 2, z: (c.min.z + c.max.z) / 2 }], { legTimeout: 40 });
      console.log(`journey A4 skip=4: ${r.legs} legs, failure ${r.failure}; at (${player.pos.x.toFixed(1)}, ${player.pos.z.toFixed(1)}); engaged ${engaged.join(',') || 'none'}; shut ${shut}`);
      expect(r.failure).toBeNull();
      expect(inBox(player.pos, c)).toBe(true);
      expect(engaged.includes(4)).toBe(false);
      expect(shut).toBe(false);
    }
    // not skipped: stepping in engages him; his doors shut
    {
      const lv = buildJourney(1);
      const f = lv.forts.find((q) => q.id === 4)!;
      applyDebugStart(lv, resolveDebugStart(new URLSearchParams('at=arena4'), lv, new Sim(lv).physics as never)!);
      const { sim, player, gates, engaged } = live(lv);
      const g = f.gate!;
      const gx = (g.min.x + g.max.x) / 2;
      const orig = sim.step.bind(sim);
      (sim as unknown as { step: (i: unknown, d: number) => unknown }).step = (i, d) => { const r = orig(i as never, d); gates.step(); return r; };
      driveRoute(sim, player, [{ x: player.pos.x, z: player.pos.z }, { x: gx, z: g.min.z - 2 }, { x: gx, z: g.max.z + 4 }], { legTimeout: 40 });
      const inp = emptyInput();
      for (let t = 0; t < 10 / FIXED_DT && !gates.isClosed(4); t++) sim.step(inp, FIXED_DT);
      console.log(`journey A4 not skipped: engaged ${engaged.join(',') || 'none'}; doors closed ${gates.isClosed(4)}`);
      expect(engaged.includes(4)).toBe(true);
      expect(gates.isClosed(4)).toBe(true);
    }
  });

  for (const seed of [1, 2])
    it(`seed ${seed}: SEALED — doors shut: from his floor the closure reaches nothing outside his hall, from his forecourt nothing inside; the rule bites with the doors open`, T, () => {
      const l = buildJourney(seed);
      const f = l.forts.find((q) => q.id === 4)!;
      const c = f.courtyard, bd = f.bounds, g = f.gate!;
      const dom = { x0: bd.min.x - 60, z0: bd.min.z - 60, x1: bd.max.x + 60, z1: bd.max.z + 40 };
      const starts: { x: number; z: number; y: number }[] = [];
      for (let x = c.min.x + 1; x < c.max.x; x += 3) for (let z = c.min.z + 1; z < c.max.z; z += 3)
        if (!l.solids.some((q) => x > q.box.min.x - 0.5 && x < q.box.max.x + 0.5 && z > q.box.min.z - 0.5 && z < q.box.max.z + 0.5 && q.box.min.y < c.min.y + 2)) starts.push({ x, z, y: c.min.y + 0.5 });
      const outside = (cl: ReturnType<typeof reachClosure>) => cl.nodes.filter((n, i) => cl.reached[i] && !inBox(n, bd, 0.5)).length;
      const shut = outside(reachClosure(l, dom, starts, [g]));
      const open = outside(reachClosure(l, dom, starts, []));
      // from his forecourt (the road within 40 m before his doors), doors shut: nothing inside his hall
      const gc = { x: (g.min.x + g.max.x) / 2, z: g.min.z };
      const road = (l.paths ?? []).flatMap((p) => p.points).filter((q) => q.z < gc.z - 3 && Math.hypot(q.x - gc.x, q.z - gc.z) < 40);
      expect(road.length).toBeGreaterThan(0);
      const fc = reachClosure(l, dom, road.map((q) => ({ x: q.x, z: q.z, y: q.y })), [g]);
      const roofY = Math.min(...l.solids.filter((q) => q.tag === 'temple-hall' && q.box.min.y > c.min.y + 5 && q.box.min.x <= c.min.x && q.box.max.x >= c.max.x).map((q) => q.box.min.y));
      const inHall = fc.nodes.filter((n, i) => fc.reached[i] && inBox(n, bd, -0.5) && n.y < roofY);
      const onRoof = fc.nodes.filter((n, i) => fc.reached[i] && inBox(n, bd, -0.5) && n.y >= roofY).length; // (the model's: the real motor holds the roof, 0 / 60 — the lead's stated margin)
      console.log(`journey A4 sealed, seed ${seed}: from his floor, doors shut → outside ${shut}; doors open → ${open}; from his forecourt, doors shut → in his hall ${inHall.length} (on its roof, the model's: ${onRoof})`);
      expect(shut).toBe(0);
      expect(open).toBeGreaterThan(100);
      expect(inHall).toEqual([]);
    });
});
