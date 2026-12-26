/**
 * Watch-foot Sorceress #2158 + 4 camp reds (battle 246, Step 1 without bar — Lead 0764800c / Captain b45522e2).
 * Verifies all Step 1 zeros on real buildJourney(1):
 *  1. #2157 removed, #2158 ordinary sorceress (no sorceressSeason) in battle 246 with 4 camp reds, disjoint grounds z 424..498 / 500..530, no bar yet.
 *  2. Real 20 s meadow fight: 0 stair arrows/blades enter meadow, 0 unwarned hits, 0 cross-enemy pairs < 1 s.
 *  3. Player runs past her onto the stair (z > 500): she follows to z <= 500 and no further, 0 hits of hers on stair, her battle resets after 10 s.
 */
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { yawOf } from '../../core/math';
import { Sim } from '../../core/sim';
import { buildJourney } from '../../world/ascent/journey';
import { WATCH_V2_FIGHT, watchV2Ground, watchV2MeadowGround } from '../../world/journey/watchV2Fight';
import { createArcher } from '../archer';
import { createCombatKit } from '../combat';
import { createNinja } from '../enemies';
import { Battles } from '../enemies/battle';
import { createPlayer } from '../player';
import { byClass, spawnEnemies } from '../shared/enemy';
import { createSorceress } from './index';

describe('Watch-foot Sorceress #2158 Step 1 (no bar, Lead 0764800c)', { timeout: 120_000 }, () => {
  it('1. level checks: #2157 removed, #2158 ordinary sorceress in battle 246 with 4 camp reds, disjoint grounds z 424..498 / 500..530', () => {
    const lv = buildJourney(1);
    expect(lv.spawns.enemies.find((e) => e.id === 2157), 'sorcerer #2157 removed').toBeUndefined();
    const s = lv.spawns.enemies.find((e) => e.id === 2158);
    expect(s, 'sorceress #2158 present').toBeDefined();
    expect(s!.class).toBe('sorceress');
    expect(s!.groupId).toBe(WATCH_V2_FIGHT.meadowGroup);
    expect(s!.sorceressSeason, 'ordinary sorceress (no sorceressSeason)').toBeUndefined();
    for (const id of [2140, 2141, 2142, 2143]) {
      expect(lv.spawns.enemies.find((e) => e.id === id)?.groupId).toBe(246);
    }
    const mg = watchV2MeadowGround(lv), tg = watchV2Ground(lv);
    expect(Math.max(...mg.map((b) => b.max.z))).toBeCloseTo(498, 3);
    expect(Math.min(...tg.map((b) => b.min.z))).toBeCloseTo(498, 3);
    console.log(`[watchMeadow] 1. validated: #2158 at (${s!.pos.x.toFixed(1)}, ${s!.pos.y.toFixed(1)}, ${s!.pos.z.toFixed(1)}), meadow z=424..498, tower z=498..530`);
  });

  it('2. 20 s real meadow fight: 0 stair arrows/blades enter meadow, 0 unwarned hits, 0 cross-enemy pairs < 1 s', () => {
    const lv = buildJourney(1);
    const keepIds = new Set([2158, 2140, 2141, 2142, 2143, 2144, 2150]);
    const sub = {
      ...lv,
      spawns: { ...lv.spawns, enemies: lv.spawns.enemies.filter((e) => keepIds.has(e.id)) },
      battles: lv.battles!.filter((b) => b.groupId === 245 || b.groupId === 246),
    };
    const sim = new Sim(sub);
    const kit = createCombatKit();
    const startP = { x: 105, y: sim.physics.terrainHeight(105, 456), z: 456 };
    const player = createPlayer({ spawn: startP, yaw: 0, combat: kit.combat, maxHp: 5000 });
    sim.add(player);
    const actors = spawnEnemies(
      sub,
      { ninja: byClass({ blade: createNinja, archer: createArcher, sorceress: createSorceress }) },
      { shuriken: kit.shuriken },
      (a) => sim.add(a),
    );
    const sorc = actors.find((a) => a.id === 2158)!;
    const bayArcher = actors.find((a) => a.id === 2144)!;
    const bayRed = actors.find((a) => a.id === 2150)!;
    const battles = new Battles(sub);

    const warned = new Set<number>();
    let unwarned = 0, pairsUnder1s = 0, stairShots = 0, sorcCasts = 0, maxSorcZ = -Infinity;
    const hits: { t: number; by: number }[] = [];
    sim.events.on('enemyTelegraph', (e) => {
      warned.add(e.enemyId);
      if (e.enemyId === 2158) sorcCasts++;
      if (e.enemyId === 2144 || e.enemyId === 2150) stairShots++;
    });
    sim.events.on('hit', (e) => {
      if (e.targetId !== player.id) return;
      if (!warned.has(e.attackerId)) unwarned++;
      for (const prev of hits) if (prev.by !== e.attackerId && sim.time - prev.t < 1.0 - 1e-6) pairsUnder1s++;
      hits.push({ t: sim.time, by: e.attackerId });
    });

    for (let k = 0; k < Math.round(20 / FIXED_DT); k++) {
      const yaw = yawOf({ x: sorc.pos.x - player.pos.x, y: 0, z: sorc.pos.z - player.pos.z });
      const inp = scriptedInput([], [], [], yaw);
      inp.cameraPos = { x: player.pos.x - Math.sin(yaw) * 5, y: player.pos.y + 2.5, z: player.pos.z - Math.cos(yaw) * 5 };
      inp.fovY = Math.PI / 3;
      inp.aspect = 16 / 9;
      sim.step(inp, FIXED_DT);
      battles.step(sim.context(inp, FIXED_DT));
      if (sorc.pos.z > maxSorcZ) maxSorcZ = sorc.pos.z;
    }

    console.log(`[watchMeadow] 2. 20s meadow fight: sorcCasts=${sorcCasts}, hits=${hits.length}, unwarned=${unwarned}, pairs<1s=${pairsUnder1s}, stairShots=${stairShots}, bay1Aware=${bayArcher.awareness()}/${bayRed.awareness()}, maxSorcZ=${maxSorcZ.toFixed(1)} (bar <=501)`);
    expect(sorcCasts).toBeGreaterThanOrEqual(2);
    expect(unwarned).toBe(0);
    expect(pairsUnder1s).toBe(0);
    expect(stairShots).toBe(0);
    expect(bayArcher.awareness()).toBe('unaware');
    expect(bayRed.awareness()).toBe('unaware');
    expect(maxSorcZ).toBeLessThanOrEqual(501);
  });

  it('3. player runs past her onto the stair: she stops at z <= 500, 0 hits of hers on the stair, her battle resets after 10 s', () => {
    const lv = buildJourney(1);
    const keepIds = new Set([2158, 2140, 2141, 2142, 2143]);
    const sub = {
      ...lv,
      spawns: { ...lv.spawns, enemies: lv.spawns.enemies.filter((e) => keepIds.has(e.id)) },
      battles: lv.battles!.filter((b) => b.groupId === 246),
    };
    const sim = new Sim(sub);
    const kit = createCombatKit();
    const startP = { x: 105, y: sim.physics.terrainHeight(105, 470), z: 470 };
    const player = createPlayer({ spawn: startP, yaw: 0, combat: kit.combat, maxHp: 5000 });
    sim.add(player);
    const actors = spawnEnemies(
      sub,
      { ninja: byClass({ blade: createNinja, sorceress: createSorceress }) },
      { shuriken: kit.shuriken },
      (a) => sim.add(a),
    );
    const sorc = actors.find((a) => a.id === 2158)!;
    const battles = new Battles(sub);

    // Wake her on the meadow and fight for 2 s
    sorc.notice(sim.context(scriptedInput(), FIXED_DT), player.pos, 'group');
    for (let k = 0; k < Math.round(2 / FIXED_DT); k++) {
      const inp = scriptedInput([], [], [], 0);
      inp.cameraPos = { x: player.pos.x, y: player.pos.y + 2.5, z: player.pos.z - 5 };
      inp.fovY = Math.PI / 3; inp.aspect = 16 / 9;
      sim.step(inp, FIXED_DT);
      battles.step(sim.context(inp, FIXED_DT));
    }
    expect(battles.reports()[0].state).toBe('fighting');

    // Player runs onto the stair (landing 1, (97.7, 55.0, 516.2)) and stays 12 s
    let hitsOnStair = 0, maxSorcZ = -Infinity, resets = 0;
    sim.events.on('hit', (e) => { if (e.targetId === player.id) hitsOnStair++; });
    Object.assign(player.pos, { x: 97.7, y: 55.0, z: 516.2 });
    for (let k = 0; k < Math.round(12 / FIXED_DT); k++) {
      Object.assign(player.pos, { x: 97.7, y: 55.0, z: 516.2 });
      const inp = scriptedInput([], [], [], 0);
      inp.cameraPos = { x: 97.7, y: 57.5, z: 511.2 };
      inp.fovY = Math.PI / 3; inp.aspect = 16 / 9;
      sim.step(inp, FIXED_DT);
      resets += battles.step(sim.context(inp, FIXED_DT)).reset.length;
      if (sorc.pos.z > maxSorcZ) maxSorcZ = sorc.pos.z;
    }
    console.log(`[watchMeadow] 3. run-past onto stair: maxSorcZ=${maxSorcZ.toFixed(1)} (bar <=501), hitsOnStair=${hitsOnStair} (bar ===0), resets=${resets} (bar >=1), state=${battles.reports()[0].state}`);
    expect(maxSorcZ, 'sorceress never crosses z=500 onto the stair').toBeLessThanOrEqual(501);
    expect(hitsOnStair, '0 hits of hers on the stair').toBe(0);
    expect(resets, 'her meadow battle resets after 10 s outside').toBeGreaterThanOrEqual(1);
    expect(battles.reports()[0].state).toBe('waiting');
  });

  it('4. north end of meadow ((100, 495) and (106, 495), 20 s each): 0 arrows from #2144 and 0 blades from #2150 reach him on her ground', () => {
    const lv = buildJourney(1);
    const keepIds = new Set([2158, 2140, 2141, 2142, 2143, 2144, 2150]);
    for (const [px, pz] of [[100, 495], [106, 495]] as const) {
      const sub = {
        ...lv,
        spawns: { ...lv.spawns, enemies: lv.spawns.enemies.filter((e) => keepIds.has(e.id)) },
        battles: lv.battles!.filter((b) => b.groupId === 245 || b.groupId === 246),
      };
      const sim = new Sim(sub);
      const kit = createCombatKit();
      const player = createPlayer({ spawn: { x: px, y: sim.physics.terrainHeight(px, pz), z: pz }, yaw: Math.PI, combat: kit.combat, maxHp: 5000 });
      sim.add(player);
      const actors = spawnEnemies(
        sub,
        { ninja: byClass({ blade: createNinja, archer: createArcher, sorceress: createSorceress }) },
        { shuriken: kit.shuriken },
        (a) => sim.add(a),
      );
      const sorc = actors.find((a) => a.id === 2158)!;
      const bayArcher = actors.find((a) => a.id === 2144)!;
      const bayRed = actors.find((a) => a.id === 2150)!;
      const battles = new Battles(sub);
      sorc.notice(sim.context(scriptedInput(), FIXED_DT), player.pos, 'group');

      let stairShots = 0, stairHits = 0, pairsUnder1s = 0;
      const hits: { t: number; by: number }[] = [];
      sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === 2144 || e.enemyId === 2150) stairShots++; });
      sim.events.on('hit', (e) => {
        if (e.targetId !== player.id) return;
        if (e.attackerId === 2144 || e.attackerId === 2150) stairHits++;
        for (const prev of hits) if (prev.by !== e.attackerId && sim.time - prev.t < 1.0 - 1e-6) pairsUnder1s++;
        hits.push({ t: sim.time, by: e.attackerId });
      });

      for (let k = 0; k < Math.round(20 / FIXED_DT); k++) {
        const yaw = yawOf({ x: sorc.pos.x - player.pos.x, y: 0, z: sorc.pos.z - player.pos.z });
        const inp = scriptedInput([], [], [], yaw);
        inp.cameraPos = { x: player.pos.x - Math.sin(yaw) * 5, y: player.pos.y + 2.5, z: player.pos.z - Math.cos(yaw) * 5 };
        inp.fovY = Math.PI / 3; inp.aspect = 16 / 9;
        sim.step(inp, FIXED_DT);
        battles.step(sim.context(inp, FIXED_DT));
      }
      const status2144 = stairShots > 0 ? 'shooting' : bayArcher.awareness() === 'unaware' ? 'unaware' : 'aware-holding';
      console.log(`[watchMeadow] 4. north edge (${px}, ${pz}) 20s: #2144=${status2144} (aware=${bayArcher.awareness()}), #2150=${bayRed.awareness()}, stairShots=${stairShots}, stairHits=${stairHits}, pairs<1s=${pairsUnder1s}`);
      expect(stairShots, `(${px}, ${pz}): 0 arrows/blades from #2144/#2150`).toBe(0);
      expect(stairHits, `(${px}, ${pz}): 0 hits from #2144/#2150`).toBe(0);
      expect(pairsUnder1s, `(${px}, ${pz}): 0 cross-enemy pairs < 1 s`).toBe(0);
    }
  });
});
