// THE CAPTAIN's FULL-KILL RUN (HEAD 3: the Shogun live on the journey). From the game's debug start
// `?at=arena4&level=journey` (the three bosses before his hall skipped, as the game counts them), through the game's own
// RunTracker: the real player walks into his hall, he engages, his doors shut; the player's blows (delivered on the
// player's behalf, at the start of each game step) take him through stage 1, the armour break and stage 2; in the step
// he falls the run ends COMPLETED with all four bosses, and `bossDefeated` names the Shogun of fort 4. The game's step
// order: sim.step → run.step → gates.step.
import { describe, expect, it } from 'vitest';
import type { BossId, GameEvents, HitResult, Level } from '../../../core/contract';
import { BOSS_ORDER, FIXED_DT } from '../../../core/contract';
import { GateController } from '../../../core/gates';
import { emptyInput } from '../../../core/input';
import { Sim } from '../../../core/sim';
import { applyDebugStart, resolveDebugStart } from '../../../game/debugStart';
import { RunTracker } from '../../../game/run';
import { createArcher } from '../../archer';
import { createBandit, createBanditKing } from '../../bandit';
import { createShogun, createShogunMaster } from '..';
import { createCombatKit } from '../../combat';
import { createDragonEmpress } from '../../empress';
import { createNinja } from '../../enemies';
import { createHeavy } from '../../heavy';
import { createPhantom } from '../../phantom';
import { createPlayer } from '../../player';
import { createHollowRonin } from '../../ronin';
import { byClass, spawnEnemies, type EnemyFactory } from '../../shared/enemy';
import { deliverHit, makeHit } from '../../shared/damage';
import { driveRoute } from '../../../poc/world/routeDriver';
import { buildJourney } from '../../../world/ascent/journey';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const byBoss = (bosses: Partial<Record<BossId, EnemyFactory>>, fallback: EnemyFactory): EnemyFactory => (spawn, level, deps) => (spawn.boss ? (bosses[spawn.boss] ?? fallback) : fallback)(spawn, level, deps);

describe("the Shogun on the journey: the captain's full-kill run", () => {
  it('from ?at=arena4&level=journey, through the RunTracker: completed with 4 bosses at the end of the step he falls; bossDefeated is the Shogun of fort 4', { timeout: 600_000 }, () => {
    const level: Level = buildJourney(1);
    const sec = resolveDebugStart(new URLSearchParams('at=arena4&level=journey'), level, new Sim(level).physics as never)!;
    expect(sec).toBeTruthy();
    applyDebugStart(level, sec);
    const f4 = level.forts.find((q) => q.id === 4)!;
    const sim = new Sim(level);
    const kit = createCombatKit();
    const player = createPlayer({ spawn: level.spawns.player, yaw: level.spawns.playerYaw, combat: kit.combat, autoRespawn: false });
    sim.add(player);
    (player as { bindEvents?: (e: Sim['events']) => void }).bindEvents?.(sim.events);
    player.receiveHit = (): HitResult => ({ applied: false, damage: 0, killed: false }); // (a scripted run: he walks on through anything)
    const ninja = byClass({ blade: createNinja, archer: createArcher, heavy: createHeavy, phantom: createPhantom, bandit: createBandit });
    // as the game's registry wires them (src/game/registry.ts): `boss: 'shogun'` is the two-stage master
    const shogun = byBoss({ shogun: createShogunMaster, hollowRonin: createHollowRonin, banditKing: createBanditKing, dragonEmpress: createDragonEmpress }, createShogun);
    spawnEnemies(level, { ninja, shogun }, { shuriken: kit.shuriken }, (a) => sim.add(a));
    const gates = new GateController(sim, { swing: true }); // (as the game constructs it: shuts behind the player)
    const run = new RunTracker(sim.events, () => player.id, () => '', () => 0);
    run.start(sec.fortsBefore);
    expect(run.view().bosses).toBe(BOSS_ORDER.length - 1); // the debug start counts the three skipped bosses

    const him = (sim.actors as B[]).find((a) => a.id === f4.bossSpawnId);
    expect(him, 'the Shogun is his hall’s boss').toBeTruthy();
    const defeated: GameEvents['bossDefeated'][] = [];
    sim.events.on('bossDefeated', (e) => defeated.push(e));
    let striking = false;
    const orig = sim.step.bind(sim);
    (sim as unknown as { step: (i: unknown, d: number) => unknown }).step = (i, d) => {
      // the player's blow at the start of the step (a light swipe's worth when he can be hit at all)
      if (striking && him.alive() && !him.bodyless()) deliverHit(sim.context(emptyInput(), FIXED_DT), him, makeHit(player, him, { kind: 'swipe', damage: 30, knockback: 0 }));
      const r = orig(i as never, d);
      run.step(d);
      gates.step();
      return r;
    };
    // walk in: through his doorway into his hall
    const g = f4.gate!;
    const gx = (g.min.x + g.max.x) / 2;
    driveRoute(sim, player, [{ x: player.pos.x, z: player.pos.z }, { x: gx, z: g.min.z - 2 }, { x: gx, z: g.max.z + 4 }], { legTimeout: 40 });
    const inp = emptyInput();
    for (let t = 0; t < 10 / FIXED_DT && !gates.isClosed(4); t++) sim.step(inp, FIXED_DT);
    expect(gates.isClosed(4), 'his doors shut on engagement').toBe(true);
    // the kill: stage 1, the break, stage 2
    striking = true;
    let stage2 = false;
    let fellAt = -1;
    let viewAtFall: ReturnType<RunTracker['view']> | null = null;
    for (let t = 0; t < 300 / FIXED_DT && fellAt < 0; t++) {
      sim.step(inp, FIXED_DT);
      if (him.stage === 2) stage2 = true;
      if (defeated.length) {
        fellAt = sim.time;
        viewAtFall = run.view(); // at the end of the step in which he fell
      }
    }
    console.log(`[fullkill] stage 2 reached ${stage2} · fell at ${fellAt.toFixed(2)} s · run ${JSON.stringify({ state: viewAtFall?.state, bosses: viewAtFall?.bosses, completed: viewAtFall?.result?.completed })} · bossDefeated ${JSON.stringify(defeated)}`);
    expect(stage2).toBe(true);
    expect(defeated).toHaveLength(1);
    expect(defeated[0].boss).toBe('shogun');
    expect(defeated[0].fortId).toBe(4);
    expect(viewAtFall!.result?.completed).toBe(true);
    expect(viewAtFall!.bosses).toBe(4);
    expect(viewAtFall!.state).toBe('won');
  });
});
