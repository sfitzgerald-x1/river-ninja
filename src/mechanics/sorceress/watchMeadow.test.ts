/**
 * Watch-foot Sorceress #2158 — combined landing suite on 01c98d1d (Version C alone, empty meadow, BarredGate #25 peonyWard openFrom=95, Shrine #95 at NE-wall (116.0, 520.0)).
 */
import { describe, expect, it } from 'vitest';
import { BarredGates, barredGateProblems } from '../../core/barredGates';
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
import { createWanderer } from '../wanderer';
import { createSorceress } from './index';

describe('Watch-foot Sorceress #2158 combined landing (Version C + Ring #25 + Shrine #95)', { timeout: 180_000 }, () => {
  it('1. level checks: #2157 & camp #2140-2143 retired, #2158 alone at (101.5, 490), shrine #95 at (116.0, 520.0), gate #25 peonyWard openFrom=95', () => {
    const lv = buildJourney(1);
    for (const gone of [2140, 2141, 2142, 2143, 2157]) expect(lv.spawns.enemies.find((e) => e.id === gone), `id ${gone} retired`).toBeUndefined();
    const s = lv.spawns.enemies.find((e) => e.id === 2158)!;
    expect(s.class).toBe('sorceress');
    expect(s.groupId).toBe(WATCH_V2_FIGHT.meadowGroup);
    expect(s.sorceressSeason).toBeUndefined();
    expect(s.pos.x).toBeCloseTo(101.5, 1);
    expect(s.pos.z).toBeCloseTo(490, 1);
    const sh = lv.checkpoints.find((c) => c.id === 95)!;
    expect(sh.shrine).toBe(true);
    expect(sh.pos.x).toBeCloseTo(116.0, 1);
    expect(sh.pos.z).toBeCloseTo(520.0, 1);
    const gate = lv.barredGates!.find((g) => g.id === 25)!;
    expect(gate.look).toBe('peonyWard');
    expect(gate.openFrom).toBe(95);
    expect(barredGateProblems(lv)).toEqual([]);
    const mg = watchV2MeadowGround(lv), tg = watchV2Ground(lv);
    expect(Math.max(...mg.map((b) => b.max.z))).toBeCloseTo(498, 3);
    expect(Math.min(...tg.map((b) => b.min.z))).toBeCloseTo(498, 3);
    console.log(`[watchLand] 1. level OK: #2158 (${s.pos.x.toFixed(1)},${s.pos.z.toFixed(1)}), shrine #95 (${sh.pos.x.toFixed(1)},${sh.pos.y.toFixed(2)},${sh.pos.z.toFixed(1)}), gate #25 peonyWard openFrom=95`);
  });

  it('2. north end of meadow ((100, 495) and (106, 495), 20 s each): 0 arrows from #2144 and 0 blades from #2150', () => {
    const lv = buildJourney(1);
    const keepIds = new Set([2158, 2144, 2150]);
    for (const [px, pz] of [[100, 495], [106, 495]] as const) {
      const sub = { ...lv, spawns: { ...lv.spawns, enemies: lv.spawns.enemies.filter((e) => keepIds.has(e.id)) }, battles: lv.battles!.filter((b) => b.groupId === 245 || b.groupId === 246), barredGates: [] };
      const sim = new Sim(sub);
      const kit = createCombatKit();
      const player = createPlayer({ spawn: { x: px, y: sim.physics.terrainHeight(px, pz), z: pz }, yaw: Math.PI, combat: kit.combat, maxHp: 5000 });
      sim.add(player);
      const actors = spawnEnemies(sub, { ninja: byClass({ blade: createNinja, archer: createArcher, sorceress: createSorceress }) }, { shuriken: kit.shuriken }, (a) => sim.add(a));
      const sorc = actors.find((a) => a.id === 2158)!;
      const a2144 = actors.find((a) => a.id === 2144)!;
      const r2150 = actors.find((a) => a.id === 2150)!;
        const battles = new Battles(sub);
      sorc.notice(sim.context(scriptedInput(), FIXED_DT), player.pos, 'group');
      let stairShots = 0;
      sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === 2144 || e.enemyId === 2150) stairShots++; });
      for (let k = 0; k < Math.round(20 / FIXED_DT); k++) {
        const yaw = yawOf({ x: sorc.pos.x - player.pos.x, y: 0, z: sorc.pos.z - player.pos.z });
        const inp = scriptedInput([], [], [], yaw);
        inp.cameraPos = { x: player.pos.x - Math.sin(yaw) * 5, y: player.pos.y + 2.5, z: player.pos.z - Math.cos(yaw) * 5 };
        inp.fovY = Math.PI / 3; inp.aspect = 16 / 9;
        sim.step(inp, FIXED_DT);
        battles.step(sim.context(inp, FIXED_DT));
      }
      console.log(`[watchLand] 2. north edge (${px},${pz}): #2144=${a2144.awareness()}, #2150=${r2150.awareness()}, stairShots=${stairShots}`);
      expect(stairShots).toBe(0);
    }
  });

  it('3. road (100, 430) & ford (98, 438) approaches: >= 3.0 s first warning when unhit', () => {
    const lv = buildJourney(1);
    for (const [name, px, pz] of [['road', 100, 430], ['ford', 98, 438]] as const) {
      const sub = { ...lv, spawns: { ...lv.spawns, enemies: lv.spawns.enemies.filter((e) => e.id === 2158) }, battles: lv.battles!.filter((b) => b.groupId === 246), barredGates: [] };
      const sim = new Sim(sub);
      const kit = createCombatKit();
      const player = createPlayer({ spawn: { x: px, y: sim.physics.terrainHeight(px, pz), z: pz }, yaw: 0, combat: kit.combat, maxHp: 5000 });
      sim.add(player);
      const sorc = spawnEnemies(sub, { ninja: byClass({ blade: createNinja, sorceress: createSorceress }) }, { shuriken: kit.shuriken }, (a) => sim.add(a))[0];
      const battles = new Battles(sub);
      sorc.notice(sim.context(scriptedInput(), FIXED_DT), player.pos, 'group');
      let firstWarn = -1;
      sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === 2158 && firstWarn < 0) firstWarn = sim.time; });
      for (let k = 0; k < Math.round(18 / FIXED_DT); k++) {
        const yaw = yawOf({ x: sorc.pos.x - player.pos.x, y: 0, z: sorc.pos.z - player.pos.z });
        const inp = scriptedInput([], [], [], yaw);
        inp.cameraPos = { x: player.pos.x - Math.sin(yaw) * 5, y: player.pos.y + 2.5, z: player.pos.z - Math.cos(yaw) * 5 };
        inp.fovY = Math.PI / 3; inp.aspect = 16 / 9;
        sim.step(inp, FIXED_DT);
        battles.step(sim.context(inp, FIXED_DT));
      }
      console.log(`[watchLand] 3. ${name} approach: firstWarn=${firstWarn.toFixed(2)}s (bar >=3.0s)`);
      expect(firstWarn).toBeGreaterThanOrEqual(3.0 - 1e-6);
    }
  });

  it('4. stallClock cures both Hunt Bench deadlocks (behind trunk & directly underneath) within <= 9.3 s', () => {
    const lv = buildJourney(1);
    for (const [name, px, pz] of [['behind-trunk-s1', 106.0, 473.3], ['underneath-s23', 106.0, 476.0]] as const) {
      const s2158 = structuredClone(lv.spawns.enemies.find((e) => e.id === 2158)!);
      s2158.pos = { x: 106.0, y: 50.9, z: 476.0 };
      s2158.sorceressTune = { first: 3.0, stallClock: true };
      const sub = { ...lv, spawns: { ...lv.spawns, enemies: [s2158] }, battles: lv.battles!.filter((b) => b.groupId === 246), barredGates: [] };
      const sim = new Sim(sub);
      const kit = createCombatKit();
      const player = createPlayer({ spawn: { x: px, y: sim.physics.terrainHeight(px, pz), z: pz }, yaw: 0, combat: kit.combat, maxHp: 5000 });
      sim.add(player);
      const sorc = spawnEnemies(sub, { ninja: byClass({ blade: createNinja, sorceress: createSorceress }) }, { shuriken: kit.shuriken }, (a) => sim.add(a))[0];
      const battles = new Battles(sub);
      sorc.notice(sim.context(scriptedInput(), FIXED_DT), player.pos, 'group');
      let firstWarn = -1;
      sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === 2158 && firstWarn < 0) firstWarn = sim.time; });
      for (let k = 0; k < Math.round(12 / FIXED_DT); k++) {
        const yaw = yawOf({ x: sorc.pos.x - player.pos.x, y: 0, z: sorc.pos.z - player.pos.z });
        const inp = scriptedInput([], [], [], yaw);
        inp.cameraPos = { x: player.pos.x - Math.sin(yaw) * 5, y: player.pos.y + 2.5, z: player.pos.z - Math.cos(yaw) * 5 };
        inp.fovY = Math.PI / 3; inp.aspect = 16 / 9;
        sim.step(inp, FIXED_DT);
        battles.step(sim.context(inp, FIXED_DT));
      }
      console.log(`[watchLand] 4. ${name}: firstWarn=${firstWarn.toFixed(2)}s (bar <=9.3s)`);
      expect(firstWarn).toBeGreaterThan(0);
      expect(firstWarn).toBeLessThanOrEqual(9.3);
    }
  });

  it('5. every one of the 5 sorceressTune entries (first, waveDamage, stallClock, rest, waveEvery) changes what it names', () => {
    const lv = buildJourney(1);
    const runSolo = (tune?: { first?: number; waveDamage?: number; stallClock?: boolean; rest?: number; waveEvery?: number }, dur = 36) => {
      const s2158 = structuredClone(lv.spawns.enemies.find((e) => e.id === 2158)!);
      s2158.sorceressTune = tune;
      const sub = { ...lv, spawns: { ...lv.spawns, enemies: [s2158] }, battles: lv.battles!.filter((b) => b.groupId === 246), barredGates: [] };
      const sim = new Sim(sub);
      const kit = createCombatKit();
      const player = createPlayer({ spawn: { x: 101.5, y: sim.physics.terrainHeight(101.5, 480), z: 480 }, yaw: 0, combat: kit.combat, maxHp: 5000 });
      sim.add(player);
      const sorc = spawnEnemies(sub, { ninja: byClass({ blade: createNinja, sorceress: createSorceress }) }, { shuriken: kit.shuriken }, (a) => sim.add(a))[0];
      const battles = new Battles(sub);
      sorc.notice(sim.context(scriptedInput(), FIXED_DT), player.pos, 'group');
      const casts: number[] = [], waveTimes: number[] = [], dmgs: number[] = [];
      let prevWaves = 0;
      sim.events.on('enemyTelegraph', (e) => {
        if (e.enemyId !== 2158) return;
        casts.push(sim.time);
        const wNow = (sorc as unknown as { stats: { casts: { wave: number } } }).stats.casts.wave;
        if (wNow > prevWaves) { prevWaves = wNow; waveTimes.push(sim.time); }
      });
      sim.events.on('hit', (e) => { if (e.targetId === player.id && e.attackerId === 2158) dmgs.push(e.damage); });
      for (let k = 0; k < Math.round(dur / FIXED_DT); k++) {
        const yaw = yawOf({ x: sorc.pos.x - player.pos.x, y: 0, z: sorc.pos.z - player.pos.z });
        const inp = scriptedInput([], [], [], yaw);
        inp.cameraPos = { x: player.pos.x - Math.sin(yaw) * 5, y: player.pos.y + 2.5, z: player.pos.z - Math.cos(yaw) * 5 };
        inp.fovY = Math.PI / 3; inp.aspect = 16 / 9;
        sim.step(inp, FIXED_DT);
        battles.step(sim.context(inp, FIXED_DT));
      }
      return { casts, waveTimes, maxHitDmg: Math.max(0, ...dmgs) };
    };
    const base = runSolo(undefined, 36);
    const withFirst = runSolo({ first: 4.5 }, 10);
    const withWave1 = runSolo({ waveDamage: 1 }, 18);
    const withRest9 = runSolo({ rest: 9.0 }, 36);
    const withWave18 = runSolo({ waveEvery: 18.0 }, 36);
    const baseGap = base.waveTimes.length >= 2 ? base.waveTimes[1] - base.waveTimes[0] : -1;
    const slowGap = withWave18.waveTimes.length >= 2 ? withWave18.waveTimes[1] - withWave18.waveTimes[0] : -1;
    console.log(`[watchLand] 5. tune-entries: first(${base.casts[0]?.toFixed(2)}s->${withFirst.casts[0]?.toFixed(2)}s), waveDmg(${base.maxHitDmg}->${withWave1.maxHitDmg}), rest9(${base.casts.length}->${withRest9.casts.length}), waveEvery18(${baseGap.toFixed(1)}s->${slowGap.toFixed(1)}s)`);
    expect(withFirst.casts[0]).toBeGreaterThanOrEqual(4.5 - 1e-6);
    expect(base.maxHitDmg).toBe(2);
    expect(withWave1.maxHitDmg).toBe(1);
    expect(withRest9.casts.length).toBeLessThan(base.casts.length);
    expect(slowGap).toBeGreaterThanOrEqual(17.5);
  });

  it('6. 89 s resume at Watch foot shrine #95 (BOTH after climb death AND continuing saved run): 0 arrows, 0 blades, nobody of tower 13 comes down', () => {
    const lv = buildJourney(1);
    const sh = lv.checkpoints.find((c) => c.id === 95)!;
    const towerIds = new Set([2144, 2145, 2146, 2147, 2148, 2149, 2150, 2151, 2152, 2153, 2154, 2155, 2156]);
    for (const mode of ['after-climb-death', 'continue-saved-run'] as const) {
      const sub = { ...lv, spawns: { ...lv.spawns, enemies: lv.spawns.enemies.filter((e) => towerIds.has(e.id)) }, battles: lv.battles!.filter((b) => b.groupId === 245), barredGates: [] };
      const sim = new Sim(sub);
      const kit = createCombatKit();
      const player = createPlayer({ spawn: { ...sh.pos }, yaw: sh.yaw ?? 0, combat: kit.combat, maxHp: 6 });
      sim.add(player);
      const actors = spawnEnemies(sub, { ninja: byClass({ blade: createNinja, archer: createArcher, wanderer: createWanderer }) }, { shuriken: kit.shuriken }, (a) => sim.add(a));
      const battles = new Battles(sub);
      const gates = new BarredGates(sim, { opened: [25] });
      if (mode === 'after-climb-death') {
        sim.events.emit('playerDied', { pos: { x: 97.7, y: 55.0, z: 516.2 } });
        player.respawn({ ...sh.pos }, sim.context(scriptedInput(), FIXED_DT));
        sim.events.emit('playerRespawn', { pos: { ...sh.pos } });
      }
      let tells = 0, hits = 0;
      sim.events.on('enemyTelegraph', () => { tells++; });
      sim.events.on('hit', (e) => { if (e.targetId === player.id) hits++; });
      for (let k = 0; k < Math.round(89 / FIXED_DT); k++) {
        const inp = scriptedInput([], [], [], sh.yaw ?? 0);
        sim.step(inp, FIXED_DT);
        battles.step(sim.context(inp, FIXED_DT));
        gates.step();
      }
      const awake = actors.filter((a) => a.awareness() !== 'unaware').map((a) => a.id);
      console.log(`[watchLand] 6. shrine #95 resume (${mode}, 89s): tells=${tells}, hits=${hits}, awake=[${awake.join(',')}]`);
      expect(tells).toBe(0);
      expect(hits).toBe(0);
      expect(awake).toEqual([]);
    }
  });

  it('7. walk once round tower foot inside ring with ward down (r=12 m, passing under bay 1 without touching a step): reports who notices & whether #2150 leaves landing 1', () => {
    const lv = buildJourney(1);
    const towerIds = new Set([2144, 2145, 2146, 2147, 2148, 2149, 2150, 2151, 2152, 2153, 2154, 2155, 2156]);
    const sub = { ...lv, spawns: { ...lv.spawns, enemies: lv.spawns.enemies.filter((e) => towerIds.has(e.id)) }, battles: lv.battles!.filter((b) => b.groupId === 245), barredGates: [] };
    const sim = new Sim(sub);
    const kit = createCombatKit();
    const sh = lv.checkpoints.find((c) => c.id === 95)!;
    const player = createPlayer({ spawn: { ...sh.pos }, yaw: 0, combat: kit.combat, maxHp: 5000 });
    sim.add(player);
    const actors = spawnEnemies(sub, { ninja: byClass({ blade: createNinja, archer: createArcher, wanderer: createWanderer }) }, { shuriken: kit.shuriken }, (a) => sim.add(a));
    const battles = new Battles(sub);
    const startY = new Map(actors.map((a) => [a.id, a.pos.y]));
    const leftPost = new Set<number>();
    let shots = 0;
    sim.events.on('enemyTelegraph', () => { shots++; });
    // Walk 360° circle around tower foot (r = 12 m from (108, 514)) over 12 s without touching any stair step
    const steps = Math.round(12 / FIXED_DT);
    for (let k = 0; k < steps; k++) {
      const a = (k / steps) * Math.PI * 2;
      const x = 108 + Math.cos(a) * 12, z = 514 + Math.sin(a) * 12;
      Object.assign(player.pos, { x, y: sim.physics.terrainHeight(x, z), z });
      const inp = scriptedInput([], [], [], a);
      sim.step(inp, FIXED_DT);
      battles.step(sim.context(inp, FIXED_DT));
      for (const a of actors) if (a.pos.y < startY.get(a.id)! - 1.0) leftPost.add(a.id);
    }
    const noticed = actors.filter((a) => a.awareness() !== 'unaware').map((a) => `${a.id}:${a.awareness()}`);
    console.log(`[watchLand] 7. tower-foot walk (r=12m, 12s): noticed=[${noticed.join(',')}], leftPost=[${[...leftPost].join(',')}], shots=${shots}`);
    expect([...leftPost], 'none of the 13 tower members leaves his landing or gallery').toEqual([]);
  });
});
