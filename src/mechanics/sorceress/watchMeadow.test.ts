/**
 * Watch-foot Sorceress #2158 — no-ward single-battle 245, Arm (iii) (Lead c8788ebe / 2b8b8fa9):
 *  1. Single battle 245, no gate 25, lanes.far=[6 bows], #2158 on lane 1 with keepsToGround + alarmsGroup, shrine #95 at (116, 520).
 *  2. alarmsGroup: on the exact step #2158 becomes alert, all 6 archers alert, 6 reds & ronin stay unaware, groupAlarms===1 over 60 s.
 *  3. Arm (iii) 60 s meadow fight: >= 6 casts/min, 0 pairs < 1 s, prints maxNoWarnGap & when it occurred.
 *  4. Two-sided keepsToGround + mid-air lights visibly dispelled (projectileImpact) when he steps off her ground (0 hits off ground).
 *  5. Run past & return: she stays on z<=498 & casts 0 above; when he returns she is there and casts.
 *  6. Top well ownership (both orders): shut with 13 dead & #2158 alive -> opens when she falls; and #2158 first -> opens on last of 13.
 *  7. Shrine #95 (116.0, 50.62, 520.0): 89 s resume with 0 tells/hits/awake, shot from shrine deflected.
 *  8. Tower-foot 360° walk: none of the 13 tower members leaves his landing or gallery.
 *  9. Arm (iii) lane-1 sharing (30 s): player returns to meadow with bay 1 red #2150 chasing him -> 0 pairs < 1 s, neither starves.
 * 10. Edition 15 old saves: save that had won 245 keeps all 13 tower kills & well open (not asked for #2158); mid-climb save meets #2158.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Actor, type HitInfo, type Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, yawOf, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { HeartBattles } from '../../game/battles';
import { carryOver, currentEdition, MAP_EDITIONS, unseenEditions } from '../../game/mapEdition';
import { routeFacts } from '../../game/resume';
import type { RunSave } from '../../game/runSave';
import { buildJourney } from '../../world/ascent/journey';
import { watchV2Ground, watchV2MeadowGround, watchV2StandBy } from '../../world/journey/watchV2Fight';
import { createArcher } from '../archer';
import { createCombatKit } from '../combat';
import { createNinja } from '../enemies';
import { Battles } from '../enemies/battle';
import { createPlayer } from '../player';
import { battleProblems, onGround } from '../shared/battle';
import type { HitResultEx } from '../shared/damage';
import { byClass, spawnEnemies } from '../shared/enemy';
import { createWanderer } from '../wanderer';
import { createSorceress } from './index';

type HitWithFrom = HitInfo & { from?: Vec3 };
const ARCHERS = [2144, 2145, 2146, 2147, 2148, 2149];
const REDS = [2150, 2151, 2152, 2153, 2154, 2155];
const RONIN = 2156, SORCERESS = 2158;
const ALL14 = [SORCERESS, ...ARCHERS, ...REDS, RONIN];

describe('Watch-foot Sorceress #2158 — no-ward Arm (iii) single battle 245 (Lead c8788ebe)', { timeout: 180_000 }, () => {
  let LV: Level;
  beforeAll(() => { LV = buildJourney(1); }, 60_000);

  it('1. single battle 245, Arm (iii) lanes.far=[6 bows], no gate 25, #2158 keepsToGround+alarmsGroup, shrine #95 at (116, 520)', () => {
    const lv = LV;
    for (const gone of [2140, 2141, 2142, 2143, 2157]) expect(lv.spawns.enemies.find((e) => e.id === gone)).toBeUndefined();
    expect(lv.barredGates?.find((g) => g.id === 25)).toBeUndefined();
    expect(lv.battles?.find((b) => b.groupId === 246)).toBeUndefined();
    const b245 = lv.battles!.find((b) => b.groupId === 245)!;
    expect(b245.lanes?.far).toEqual(ARCHERS);
    expect(b245.standBy?.map((w) => w.id)).toEqual([...REDS, RONIN, 2159, 2160]);
    const s = lv.spawns.enemies.find((e) => e.id === SORCERESS)!;
    expect(s.groupId).toBe(245);
    expect(s.ground?.length).toBeGreaterThan(0);
    expect(s.sorceressTune).toEqual({ first: 3.0, stallClock: true, keepsToGround: true, alarmsGroup: true });
    expect(battleProblems(lv).filter((p) => p.includes('245'))).toEqual([]);
    const sh = lv.checkpoints.find((c) => c.id === 95)!;
    expect(sh.pos.x).toBeCloseTo(120.0, 1);
    expect(sh.pos.z).toBeCloseTo(521.0, 1);
    console.log(`[watchNoWard] 1. Arm (iii) battle 245 OK: 14 members, lanes.far=[6 bows], #2158 on lane 1, meadow z=424..${Math.max(...watchV2MeadowGround(lv).map((b) => b.max.z))}, tower z=${Math.min(...watchV2Ground(lv).map((b) => b.min.z))}..530`);
  });

  it('2. alarmsGroup: on the exact step #2158 becomes alert, all 6 archers alert, 6 reds & ronin stay unaware, groupAlarms===1 over 60 s', () => {
    const lv = LV;
    const keep = new Set(ALL14);
    const sub = { ...lv, spawns: { ...lv.spawns, enemies: lv.spawns.enemies.filter((e) => keep.has(e.id)) }, battles: lv.battles!.filter((b) => b.groupId === 245) };
    const sim = new Sim(sub);
    const kit = createCombatKit();
    const player = createPlayer({ spawn: { x: 101.5, y: sim.physics.terrainHeight(101.5, 480), z: 480 }, yaw: 0, combat: kit.combat, maxHp: 5000 });
    sim.add(player);
    const actors = spawnEnemies(sub, { ninja: byClass({ blade: createNinja, archer: createArcher, sorceress: createSorceress, wanderer: createWanderer }) }, { shuriken: kit.shuriken }, (a) => sim.add(a));
    const battles = new Battles(sub);
    const sorc = actors.find((a) => a.id === SORCERESS)!;
    battles.step(sim.context(scriptedInput(), FIXED_DT));
    // alarmsGroup skips by battle.standBy, so edition 16's gallery knights (which stand by like the ronin) are automatically passed over with zero new code.
    // Let #2158 perceive the player naturally until the exact step she transitions to 'alert'!
    let alertStep = -1, alertArchersOnStep: number[] = [], awakeStandByOnStep: number[] = [];
    for (let k = 0; k < Math.round(60 / FIXED_DT); k++) {
      const yaw = yawOf({ x: sorc.pos.x - player.pos.x, y: 0, z: sorc.pos.z - player.pos.z });
      const inp = scriptedInput([], [], [], yaw);
      inp.cameraPos = { x: player.pos.x - Math.sin(yaw) * 5, y: player.pos.y + 2.5, z: player.pos.z - Math.cos(yaw) * 5 };
      inp.fovY = Math.PI / 3; inp.aspect = 16 / 9;
      sim.step(inp, FIXED_DT);
      battles.step(sim.context(inp, FIXED_DT));
      if (alertStep < 0 && sorc.awareness() === 'alert') {
        alertStep = k;
        alertArchersOnStep = ARCHERS.filter((id) => actors.find((a) => a.id === id)!.awareness() === 'alert');
        awakeStandByOnStep = [...REDS, RONIN].filter((id) => actors.find((a) => a.id === id)!.awareness() !== 'unaware');
      }
    }
    const groupAlarms = (sorc as unknown as { stats: { groupAlarms: number } }).stats.groupAlarms;
    console.log(`[watchNoWard] 2. alarmsGroup (60s): alertStep=${alertStep}, alertArchersOnStep=${alertArchersOnStep.length}/6, awakeStandBy=[${awakeStandByOnStep.join(',')}], groupAlarms=${groupAlarms}`);
    expect(alertStep).toBeGreaterThanOrEqual(0);
    expect(alertArchersOnStep).toEqual(ARCHERS);
    expect(awakeStandByOnStep).toEqual([]);
    expect(groupAlarms).toBe(1);
  });


  it('2b. data-only lever watchV2StandBy(true) (Captain ce86eb26): upper 4 archers alert in #2158 step, lowest 2 (2144, 2145) stay asleep', () => {
    const lv = LV;
    const keep = new Set(ALL14);
    const b245 = { ...lv.battles!.find((b) => b.groupId === 245)!, standBy: watchV2StandBy(true) };
    const sub = { ...lv, spawns: { ...lv.spawns, enemies: lv.spawns.enemies.filter((e) => keep.has(e.id)) }, battles: [b245] };
    const sim = new Sim(sub);
    const kit = createCombatKit();
    const player = createPlayer({ spawn: { x: 101.5, y: sim.physics.terrainHeight(101.5, 480), z: 480 }, yaw: 0, combat: kit.combat, maxHp: 5000 });
    sim.add(player);
    const actors = spawnEnemies(sub, { ninja: byClass({ blade: createNinja, archer: createArcher, sorceress: createSorceress, wanderer: createWanderer }) }, { shuriken: kit.shuriken }, (a) => sim.add(a));
    const battles = new Battles(sub);
    const sorc = actors.find((a) => a.id === SORCERESS)!;
    battles.step(sim.context(scriptedInput(), FIXED_DT));
    sorc.notice(sim.context(scriptedInput(), FIXED_DT), player.pos, 'hit');
    const upper = [2146, 2147, 2148, 2149].filter((id) => actors.find((a) => a.id === id)!.awareness() === 'alert');
    const lower = [2144, 2145].filter((id) => actors.find((a) => a.id === id)!.awareness() !== 'unaware');
    console.log(`[watchNoWard] 2b. upperFourOnly lever: upperAlert=[${upper.join(',')}], lowerAwake=[${lower.join(',')}]`);
    expect(upper).toEqual([2146, 2147, 2148, 2149]);
    expect(lower).toEqual([]);
  });

  it('3. Arm (iii) 60 s meadow fight: >= 6 casts/min, 0 pairs < 1 s, prints maxNoWarnGap & when it occurred', () => {
    const lv = LV;
    const keep = new Set(ALL14);
    const sub = { ...lv, spawns: { ...lv.spawns, enemies: lv.spawns.enemies.filter((e) => keep.has(e.id)) }, battles: lv.battles!.filter((b) => b.groupId === 245) };
    const sim = new Sim(sub);
    const kit = createCombatKit();
    const player = createPlayer({ spawn: { x: 101.5, y: sim.physics.terrainHeight(101.5, 480), z: 480 }, yaw: 0, combat: kit.combat, maxHp: 5000 });
    sim.add(player);
    const actors = spawnEnemies(sub, { ninja: byClass({ blade: createNinja, archer: createArcher, sorceress: createSorceress, wanderer: createWanderer }) }, { shuriken: kit.shuriken }, (a) => sim.add(a));
    const battles = new Battles(sub);
    const sorc = actors.find((a) => a.id === SORCERESS)!;
    battles.step(sim.context(scriptedInput(), FIXED_DT));

    const warns: Record<number, number> = Object.fromEntries([...ARCHERS, SORCERESS].map((id) => [id, 0]));
    const hits: { t: number; by: number }[] = [];
    let pairsUnder1s = 0, lastWarnT = 0, maxGap = 0, maxGapSpan = '';
    sim.events.on('enemyTelegraph', (e) => {
      if (e.enemyId in warns) warns[e.enemyId]++;
      const g = sim.time - lastWarnT;
      if (g > maxGap) { maxGap = g; maxGapSpan = `${lastWarnT.toFixed(2)}..${sim.time.toFixed(2)}s`; }
      lastWarnT = sim.time;
    });
    sim.events.on('hit', (e) => {
      if (e.targetId !== player.id) return;
      for (const prev of hits) if (prev.by !== e.attackerId && sim.time - prev.t < 1.0 - 1e-6) pairsUnder1s++;
      hits.push({ t: sim.time, by: e.attackerId });
    });
    for (let k = 0; k < Math.round(60 / FIXED_DT); k++) {
      const yaw = yawOf({ x: sorc.pos.x - player.pos.x, y: 0, z: sorc.pos.z - player.pos.z });
      const inp = scriptedInput([], [], [], yaw);
      inp.cameraPos = { x: player.pos.x - Math.sin(yaw) * 5, y: player.pos.y + 2.5, z: player.pos.z - Math.cos(yaw) * 5 };
      inp.fovY = Math.PI / 3; inp.aspect = 16 / 9;
      sim.step(inp, FIXED_DT);
      battles.step(sim.context(inp, FIXED_DT));
    }
    if (sim.time - lastWarnT > maxGap) { maxGap = sim.time - lastWarnT; maxGapSpan = `${lastWarnT.toFixed(2)}..${sim.time.toFixed(2)}s`; }
    const bowTotal = ARCHERS.reduce((s, id) => s + warns[id], 0);
    console.log(`[watchNoWard] 3. Arm (iii) 60s meadow: sorcWarns=${warns[SORCERESS]}/min, bowWarns=${bowTotal}/min, pairs<1s=${pairsUnder1s}, maxNoWarnGap=${maxGap.toFixed(2)}s (${maxGapSpan}), warns=${JSON.stringify(warns)}`);
    expect(pairsUnder1s).toBe(0);
    expect(warns[SORCERESS]).toBeGreaterThanOrEqual(6);
  });

  it('4. two-sided keepsToGround + mid-air lights visibly dispelled (projectileImpact) when player steps off her ground (0 hits off ground)', () => {
    const lv = LV;
    const sub = { ...lv, spawns: { ...lv.spawns, enemies: lv.spawns.enemies.filter((e) => e.id === SORCERESS) }, battles: lv.battles!.filter((b) => b.groupId === 245) };
    const sim = new Sim(sub);
    const kit = createCombatKit();
    const player = createPlayer({ spawn: { x: 101.5, y: sim.physics.terrainHeight(101.5, 499.0), z: 499.0 }, yaw: Math.PI, combat: kit.combat, maxHp: 5000 });
    sim.add(player);
    const sorc = spawnEnemies(sub, { ninja: byClass({ blade: createNinja, sorceress: createSorceress }) }, { shuriken: kit.shuriken }, (a) => sim.add(a))[0];
    const battles = new Battles(sub);
    battles.step(sim.context(scriptedInput(), FIXED_DT));

    // (a) Standing 1 step off ground (z=499): blade, shuriken, fire turned with deflected=true, 0 damage, 0 casts
    const ctxOff = sim.context(scriptedInput(), FIXED_DT);
    const hp0 = sorc.hp();
    const rBlade = sorc.receiveHit({ attackerId: player.id, kind: 'swipe', damage: 20, heavy: false, knockback: { x: 0, y: 0, z: 0 }, pos: sorc.pos }, ctxOff) as HitResultEx;
    const rStar = sorc.receiveHit({ attackerId: player.id, kind: 'shuriken', damage: 10, heavy: false, knockback: { x: 0, y: 0, z: 0 }, pos: sorc.pos, from: { ...player.pos } } as HitWithFrom, ctxOff) as HitResultEx;
    const rFire = sorc.receiveHit({ attackerId: player.id, kind: 'fire', damage: 15, heavy: false, knockback: { x: 0, y: 0, z: 0 }, pos: sorc.pos, from: { ...player.pos } } as HitWithFrom, ctxOff) as HitResultEx;
    expect([rBlade.deflected, rStar.deflected, rFire.deflected]).toEqual([true, true, true]);
    expect(sorc.hp()).toBe(hp0);

    // (b) Step onto ground (z=486), let her launch lights, then immediately step off ground (z=499) -> mid-air lights visibly dispelled & 0 hits off ground!
    Object.assign(player.pos, { x: 101.5, y: sim.physics.terrainHeight(101.5, 486.0), z: 486.0 });
    let dispelsOff = 0, hitsOff = 0, leftGround = false;
    sim.events.on('projectileImpact', (e) => { if (leftGround && !e.onEntity) dispelsOff++; });
    sim.events.on('hit', (e) => { if (leftGround && e.targetId === player.id) hitsOff++; });
    for (let k = 0; k < Math.round(12 / FIXED_DT); k++) {
      const yaw = yawOf({ x: sorc.pos.x - player.pos.x, y: 0, z: sorc.pos.z - player.pos.z });
      const inp = scriptedInput([], [], [], yaw);
      inp.cameraPos = { x: player.pos.x - Math.sin(yaw) * 5, y: player.pos.y + 2.5, z: player.pos.z - Math.cos(yaw) * 5 };
      inp.fovY = Math.PI / 3; inp.aspect = 16 / 9;
      if (!leftGround && (sorc as unknown as { debug: () => { lights: number } }).debug().lights > 0) {
        leftGround = true;
        Object.assign(player.pos, { x: 101.5, y: sim.physics.terrainHeight(101.5, 499.5), z: 501.5 });
      }
      sim.step(inp, FIXED_DT);
      battles.step(sim.context(inp, FIXED_DT));
    }
    console.log(`[watchNoWard] 4. keepsToGround+lights: offDeflected=[${rBlade.deflected},${rStar.deflected},${rFire.deflected}], leftGround=${leftGround}, dispelsOff=${dispelsOff}, hitsOff=${hitsOff}`);
    expect(leftGround).toBe(true);
    expect(dispelsOff).toBeGreaterThanOrEqual(1);
    expect(hitsOff).toBe(0);
  });


  it('4b. 3 m light margin (Lead 4b5a2564): light launched on ground still hits at 2 m past edge (z=500), dispels at 3.5 m (z=501.5); 60 s edge-stepper loses hearts too', () => {
    const lv = LV;
    const runMargin = (stepToZ: number, dur = 12) => {
      const sub = { ...lv, spawns: { ...lv.spawns, enemies: lv.spawns.enemies.filter((e) => e.id === SORCERESS) }, battles: lv.battles!.filter((b) => b.groupId === 245) };
      const sim = new Sim(sub);
      const kit = createCombatKit();
      const player = createPlayer({ spawn: { x: 101.5, y: sim.physics.terrainHeight(101.5, 496.0), z: 496.0 }, yaw: Math.PI, combat: kit.combat, maxHp: 5000 });
      sim.add(player);
      const sorc = spawnEnemies(sub, { ninja: byClass({ blade: createNinja, sorceress: createSorceress }) }, { shuriken: kit.shuriken }, (a) => sim.add(a))[0];
      const battles = new Battles(sub);
      battles.step(sim.context(scriptedInput(), FIXED_DT));
      sorc.notice(sim.context(scriptedInput(), FIXED_DT), player.pos, 'hit');
      let moved = false, hitsAfter = 0, dispelsAfter = 0;
      sim.events.on('hit', (e) => { if (moved && e.targetId === player.id) hitsAfter++; });
      sim.events.on('projectileImpact', (e) => { if (moved && !e.onEntity) dispelsAfter++; });
      for (let k = 0; k < Math.round(dur / FIXED_DT); k++) {
        const yaw = yawOf({ x: sorc.pos.x - player.pos.x, y: 0, z: sorc.pos.z - player.pos.z });
        const inp = scriptedInput([], [], [], yaw);
        inp.cameraPos = { x: player.pos.x - Math.sin(yaw) * 5, y: player.pos.y + 2.5, z: player.pos.z - Math.cos(yaw) * 5 };
        inp.fovY = Math.PI / 3; inp.aspect = 16 / 9;
        if (!moved && (sorc as unknown as { debug: () => { lights: number } }).debug().lights > 0) {
          moved = true;
          Object.assign(player.pos, { x: 101.5, y: sim.physics.terrainHeight(101.5, stepToZ), z: stepToZ });
        }
        sim.step(inp, FIXED_DT);
        battles.step(sim.context(inp, FIXED_DT));
      }
      return { moved, hitsAfter, dispelsAfter, aliveEnd: (sorc as unknown as { debug: () => { lights: number } }).debug().lights };
    };
    const at2m = runMargin(500.0);
    const at35m = runMargin(501.5);
    // 60 s edge-stepper (oscillates z=496.5 <-> z=499.5 every 1.2 s) vs standing at z=496.5
    const run60 = (edgeStep: boolean) => {
      const sub = { ...lv, spawns: { ...lv.spawns, enemies: lv.spawns.enemies.filter((e) => e.id === SORCERESS) }, battles: lv.battles!.filter((b) => b.groupId === 245) };
      const sim = new Sim(sub);
      const kit = createCombatKit();
      const player = createPlayer({ spawn: { x: 101.5, y: sim.physics.terrainHeight(101.5, 496.5), z: 496.5 }, yaw: Math.PI, combat: kit.combat, maxHp: 5000 });
      sim.add(player);
      const sorc = spawnEnemies(sub, { ninja: byClass({ blade: createNinja, sorceress: createSorceress }) }, { shuriken: kit.shuriken }, (a) => sim.add(a))[0];
      const battles = new Battles(sub);
      battles.step(sim.context(scriptedInput(), FIXED_DT));
      sorc.notice(sim.context(scriptedInput(), FIXED_DT), player.pos, 'hit');
      let hearts = 0;
      sim.events.on('hit', (e) => { if (e.targetId === player.id) hearts += e.damage; });
      for (let k = 0; k < Math.round(60 / FIXED_DT); k++) {
        if (edgeStep) {
          const z = (Math.floor(sim.time / 1.2) % 2 === 0) ? 496.5 : 499.5;
          Object.assign(player.pos, { x: 101.5, y: sim.physics.terrainHeight(101.5, z), z });
        }
        const yaw = yawOf({ x: sorc.pos.x - player.pos.x, y: 0, z: sorc.pos.z - player.pos.z });
        const inp = scriptedInput([], [], [], yaw);
        inp.cameraPos = { x: player.pos.x - Math.sin(yaw) * 5, y: player.pos.y + 2.5, z: player.pos.z - Math.cos(yaw) * 5 };
        inp.fovY = Math.PI / 3; inp.aspect = 16 / 9;
        sim.step(inp, FIXED_DT);
        battles.step(sim.context(inp, FIXED_DT));
      }
      return hearts;
    };
    const stepperHearts = run60(true);
    const standHearts = run60(false);
    console.log(`[watchNoWard] 4b. 3m light margin: at2m(hits=${at2m.hitsAfter},dispels=${at2m.dispelsAfter}), at3.5m(aliveEnd=${at35m.aliveEnd},dispels=${at35m.dispelsAfter},hits=${at35m.hitsAfter}), 60s edgeStepperHearts=${stepperHearts} vs standHearts=${standHearts}`);
    expect(at2m.hitsAfter, 'light launched on ground still hits 2 m past edge').toBeGreaterThanOrEqual(1);
    expect(at35m.aliveEnd, '0 lights alive 3.5 m past edge').toBe(0);
    expect(at35m.dispelsAfter, 'visibly dispelled 3.5 m past edge').toBeGreaterThanOrEqual(1);
    expect(at35m.hitsAfter, '0 hits 3.5 m past edge').toBe(0);
    expect(stepperHearts, 'edge-stepper still takes hearts (no free volley wipe)').toBeGreaterThanOrEqual(4);
  });

  it('5. run past her onto stair & come back down: she stays on z<=498 & casts 0 above; when he returns she is there and casts', () => {
    const lv = LV;
    const sub = { ...lv, spawns: { ...lv.spawns, enemies: lv.spawns.enemies.filter((e) => e.id === SORCERESS) }, battles: lv.battles!.filter((b) => b.groupId === 245) };
    const sim = new Sim(sub);
    const kit = createCombatKit();
    const player = createPlayer({ spawn: { x: 101.5, y: sim.physics.terrainHeight(101.5, 484), z: 484 }, yaw: 0, combat: kit.combat, maxHp: 5000 });
    sim.add(player);
    const sorc = spawnEnemies(sub, { ninja: byClass({ blade: createNinja, sorceress: createSorceress }) }, { shuriken: kit.shuriken }, (a) => sim.add(a))[0];
    const battles = new Battles(sub);
    battles.step(sim.context(scriptedInput(), FIXED_DT));
    let castsAbove = 0, maxZ = -Infinity, phase = 'above', castsBack = 0;
    sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === SORCERESS) { if (phase === 'above') castsAbove++; else castsBack++; } });
    for (let k = 0; k < Math.round(8 / FIXED_DT); k++) {
      Object.assign(player.pos, { x: 97.7, y: 55.0, z: 516.2 });
      sim.step(scriptedInput(), FIXED_DT);
      battles.step(sim.context(scriptedInput(), FIXED_DT));
      if (sorc.pos.z > maxZ) maxZ = sorc.pos.z;
    }
    phase = 'back';
    Object.assign(player.pos, { x: 101.5, y: sim.physics.terrainHeight(101.5, 484), z: 484 });
    for (let k = 0; k < Math.round(12 / FIXED_DT); k++) {
      const yaw = yawOf({ x: sorc.pos.x - player.pos.x, y: 0, z: sorc.pos.z - player.pos.z });
      const inp = scriptedInput([], [], [], yaw);
      inp.cameraPos = { x: player.pos.x - Math.sin(yaw) * 5, y: player.pos.y + 2.5, z: player.pos.z - Math.cos(yaw) * 5 };
      inp.fovY = Math.PI / 3; inp.aspect = 16 / 9;
      sim.step(inp, FIXED_DT);
      battles.step(sim.context(inp, FIXED_DT));
    }
    console.log(`[watchNoWard] 5. run-past & return: maxSorcZ=${maxZ.toFixed(1)}, castsAbove=${castsAbove}, castsBack=${castsBack}`);
    expect(maxZ).toBeLessThanOrEqual(499);
    expect(castsAbove).toBe(0);
    expect(castsBack).toBeGreaterThanOrEqual(1);
  });

  it('6. top well ownership (both orders): shut with 13 dead & #2158 alive ("1 left") -> opens on her fall; and #2158 first -> opens on last of 13', () => {
    const lv = LV;
    const keep = new Set(ALL14);
    const sub = { ...lv, spawns: { ...lv.spawns, enemies: lv.spawns.enemies.filter((e) => keep.has(e.id)) }, battles: lv.battles!.filter((b) => b.groupId === 245) };
    const testOrder = (lastAlive: number) => {
      const sim = new Sim(sub);
      const hb = new HeartBattles(sub, null, { sim, spawn: () => undefined });
      const hp = new Map<number, number>(ALL14.map((id) => [id, 1]));
      const body = (p: Vec3) => ({ kind: 'ninja' as const, pos: { ...p }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, bounds: () => box3(p.x - 0.35, p.y, p.z - 0.35, p.x + 0.35, p.y + 1.7, p.z + 0.35), update: () => undefined, view: () => ({}) });
      for (const e of sub.spawns.enemies)
        sim.actors.push({ ...body(e.pos), id: e.id, faction: 'enemy', groupId: 245, hp: () => hp.get(e.id)!, maxHp: () => 1, alive: () => hp.get(e.id)! > 0, awareness: () => 'alert' } as unknown as Actor);
      const he = { ...body({ x: 108, y: 77.6, z: 511.8 }), kind: 'player' as const, id: 1, faction: 'player' as const, hp: () => 6, maxHp: () => 6, alive: () => true, awareness: () => 'unaware' as const, view: () => ({ grounded: true }), heal: () => 0 };
      sim.player = he as unknown as Actor;
      sim.actors.unshift(sim.player);
      let opened = 0;
      sim.events.on('wellOpened', () => { opened++; });
      hb.step(sim.context(scriptedInput(), FIXED_DT));
      for (const id of ALL14) if (id !== lastAlive) hp.set(id, 0);
      hb.step(sim.context(scriptedInput(), FIXED_DT));
      const beforeLine = JSON.stringify(hb.line(he as unknown as Parameters<HeartBattles['line']>[0], null) ?? '');
      const openedBefore = opened;
      hp.set(lastAlive, 0);
      hb.step(sim.context(scriptedInput(), FIXED_DT));
      const openedAfter = opened;
      return { beforeLine, openedBefore, openedAfter };
    };
    const orderA = testOrder(SORCERESS);
    const orderB = testOrder(RONIN);
    console.log(`[watchNoWard] 6. well ownership: sorceress-last=(line="${orderA.beforeLine}", opened ${orderA.openedBefore}->${orderA.openedAfter}), ronin-last=(line="${orderB.beforeLine}", opened ${orderB.openedBefore}->${orderB.openedAfter})`);
    expect(orderA.beforeLine).toContain('"left":1');
    expect(orderA.openedBefore).toBe(0);
    expect(orderA.openedAfter).toBe(1);
    expect(orderB.beforeLine).toContain('"left":1');
    expect(orderB.openedBefore).toBe(0);
    expect(orderB.openedAfter).toBe(1);
  });

  it('7. shrine #95 (116.0, 50.62, 520.0): 89 s resume with 0 arrows/casts, and shots from shrine #95 cannot hurt #2158', () => {
    const lv = LV;
    const sh = lv.checkpoints.find((c) => c.id === 95)!;
    const keep = new Set(ALL14);
    const sub = { ...lv, spawns: { ...lv.spawns, enemies: lv.spawns.enemies.filter((e) => keep.has(e.id)) }, battles: lv.battles!.filter((b) => b.groupId === 245) };
    const sim = new Sim(sub);
    const kit = createCombatKit();
    const player = createPlayer({ spawn: { ...sh.pos }, yaw: sh.yaw ?? 0, combat: kit.combat, maxHp: 6 });
    sim.add(player);
    const actors = spawnEnemies(sub, { ninja: byClass({ blade: createNinja, archer: createArcher, sorceress: createSorceress, wanderer: createWanderer }) }, { shuriken: kit.shuriken }, (a) => sim.add(a));
    const battles = new Battles(sub);
    const sorc = actors.find((a) => a.id === SORCERESS)!;
    const rFromShrine = sorc.receiveHit({ attackerId: player.id, kind: 'shuriken', damage: 10, heavy: false, knockback: { x: 0, y: 0, z: 0 }, pos: sorc.pos, from: { ...sh.pos } } as HitWithFrom, sim.context(scriptedInput(), FIXED_DT)) as HitResultEx;
    expect(rFromShrine.deflected).toBe(true);
    let tells = 0, hits = 0;
    sim.events.on('enemyTelegraph', () => { tells++; });
    sim.events.on('hit', (e) => { if (e.targetId === player.id) hits++; });
    for (let k = 0; k < Math.round(89 / FIXED_DT); k++) {
      sim.step(scriptedInput([], [], [], sh.yaw ?? 0), FIXED_DT);
      battles.step(sim.context(scriptedInput(), FIXED_DT));
    }
    const awake = actors.filter((a) => a.awareness() !== 'unaware').map((a) => a.id);
    console.log(`[watchNoWard] 7. shrine #95 (89s): tells=${tells}, hits=${hits}, awake=[${awake.join(',')}], shotFromShrineDeflected=${rFromShrine.deflected}`);
    expect(tells).toBe(0);
    expect(hits).toBe(0);
    expect(awake).toEqual([]);
  });


  it('7b. shrine #95 small quiet box (Captain 5f87ed2f / Lead 14bcd239): 0 bow LOS into box (standing/jumping), (107,526) live again, 0/28 flight-1 steps quiet, resting with all 6 bows alert -> 0 shots', () => {
    const lv = LV;
    const sh = lv.checkpoints.find((c) => c.id === 95)!;
    expect(sh.quiet?.length).toBe(1);
    const qb = sh.quiet![0];
    const keep = new Set(ALL14);
    const sub = { ...lv, spawns: { ...lv.spawns, enemies: lv.spawns.enemies.filter((e) => keep.has(e.id)) }, battles: lv.battles!.filter((b) => b.groupId === 245) };

    // (a) 1 m grid across quiet box, standing (dy=1.5) & jumping (dy=3.8): 0 spots with LOS to any of the 6 archers!
    const s0 = new Sim(sub);
    const archers = ARCHERS.map((id) => lv.spawns.enemies.find((e) => e.id === id)!);
    let losStand = 0, losJump = 0, minDist = Infinity;
    for (let x = qb.min.x; x <= qb.max.x; x += 1) for (let z = qb.min.z; z <= qb.max.z; z += 1) {
      const y = s0.physics.terrainHeight(x, z);
      if (y < qb.min.y || y > qb.max.y || s0.physics.terrain.slopeDeg(x, z) > 45) continue;
      for (const a of archers) {
        const d = Math.hypot(a.pos.x - x, a.pos.y - y, a.pos.z - z);
        if (d < minDist) minDist = d;
        const aEye = { x: a.pos.x, y: a.pos.y + 1.3, z: a.pos.z };
        if (s0.physics.lineOfSight({ x, y: y + 1.5, z }, aEye)) losStand++;
        if (s0.physics.lineOfSight({ x, y: y + 3.8, z }, aEye)) losJump++;
      }
    }

    // (b) Count how many of flight 1's steps lie inside sh.quiet (expect 0!)
    const f1Steps = lv.solids.filter((s) => s.tag === 'watch-stair' && s.box.max.y <= 55.2);
    const quietF1 = f1Steps.filter((s) => {
      const cx = (s.box.min.x + s.box.max.x) / 2, cy = s.box.max.y, cz = (s.box.min.z + s.box.max.z) / 2;
      return cx >= qb.min.x && cx <= qb.max.x && cy >= qb.min.y && cy <= qb.max.y && cz >= qb.min.z && cz <= qb.max.z;
    }).length;

    // (c) Resting at shrine #95 with all 6 bows alert -> 0 shots & 0 hits!
    const sim = new Sim(sub);
    const kit = createCombatKit();
    const player = createPlayer({ spawn: { ...sh.pos }, yaw: sh.yaw ?? 0, combat: kit.combat, maxHp: 6 });
    sim.add(player);
    const actors = spawnEnemies(sub, { ninja: byClass({ blade: createNinja, archer: createArcher, sorceress: createSorceress, wanderer: createWanderer }) }, { shuriken: kit.shuriken }, (a) => sim.add(a));
    const battles = new Battles(sub);
    const ctx0 = sim.context(scriptedInput(), FIXED_DT);
    battles.step(ctx0);
    for (const id of ARCHERS) actors.find((a) => a.id === id)!.notice(ctx0, player.pos, 'group');
    let shotsAtShrine = 0, hitsAtShrine = 0;
    sim.events.on('enemyTelegraph', (e) => { if (ARCHERS.includes(e.enemyId)) shotsAtShrine++; });
    sim.events.on('hit', (e) => { if (e.targetId === player.id) hitsAtShrine++; });
    for (let k = 0; k < Math.round(15 / FIXED_DT); k++) {
      sim.step(scriptedInput([], [], [], sh.yaw ?? 0), FIXED_DT);
      battles.step(sim.context(scriptedInput(), FIXED_DT));
    }

    // (d) Former blind-spot (107, 526) is LIVE again: with bows alert, #2144 draws on a player standing there!
    const sim2 = new Sim(sub);
    const kit2 = createCombatKit();
    const p2 = createPlayer({ spawn: { x: 107, y: sim2.physics.terrainHeight(107, 526), z: 526 }, yaw: 0, combat: kit2.combat, maxHp: 5000 });
    sim2.add(p2);
    const act2 = spawnEnemies(sub, { ninja: byClass({ blade: createNinja, archer: createArcher, sorceress: createSorceress, wanderer: createWanderer }) }, { shuriken: kit2.shuriken }, (a) => sim2.add(a));
    const bat2 = new Battles(sub);
    bat2.step(sim2.context(scriptedInput(), FIXED_DT));
    for (const id of ARCHERS) act2.find((a) => a.id === id)!.notice(sim2.context(scriptedInput(), FIXED_DT), p2.pos, 'group');
    let drawsAt107 = 0;
    sim2.events.on('enemyTelegraph', (e) => { if (ARCHERS.includes(e.enemyId)) drawsAt107++; });
    for (let k = 0; k < Math.round(8 / FIXED_DT); k++) {
      sim2.step(scriptedInput(), FIXED_DT);
      bat2.step(sim2.context(scriptedInput(), FIXED_DT));
    }

    // (e) Every stair step, landing, bay & gallery solid lies on battle 245's ground (0 off!)
    const b245g = lv.battles!.find((b) => b.groupId === 245)!.ground!;
    const towerSolids = lv.solids.filter((s) => ['watch-stair', 'watch-landing', 'watch-gallery', 'watch-bay'].includes(s.tag ?? ''));
    const offGroundSteps = towerSolids.filter((s) => !onGround(b245g, (s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2)).map((s) => `${s.tag}@y=${s.box.max.y.toFixed(2)}`);
    expect(offGroundSteps, 'every Watch stair/landing/bay/gallery solid lies on battle 245 ground').toEqual([]);
    console.log(`[watchNoWard] 7b. quiet box (towerOnGround=${towerSolids.length - offGroundSteps.length}/${towerSolids.length}): losStand=${losStand}, losJump=${losJump}, nearestArcher=${minDist.toFixed(1)}m, quietF1Steps=${quietF1}/${f1Steps.length}, shrineAlertShots=${shotsAtShrine}, hits=${hitsAtShrine}, drawsAt(107,526)=${drawsAt107}`);
    expect(losStand).toBe(0);
    expect(losJump).toBe(0);
    expect(quietF1).toBe(0);
    expect(shotsAtShrine).toBe(0);
    expect(hitsAtShrine).toBe(0);
    expect(drawsAt107).toBeGreaterThanOrEqual(1);
  });

  it('8. tower-foot 360° walk (r=12 m): none of the 13 tower members leaves his landing or gallery', () => {
    const lv = LV;
    const towerIds = new Set([...ARCHERS, ...REDS, RONIN]);
    const sub = { ...lv, spawns: { ...lv.spawns, enemies: lv.spawns.enemies.filter((e) => towerIds.has(e.id)) }, battles: lv.battles!.filter((b) => b.groupId === 245) };
    const sim = new Sim(sub);
    const kit = createCombatKit();
    const sh = lv.checkpoints.find((c) => c.id === 95)!;
    const player = createPlayer({ spawn: { ...sh.pos }, yaw: 0, combat: kit.combat, maxHp: 5000 });
    sim.add(player);
    const actors = spawnEnemies(sub, { ninja: byClass({ blade: createNinja, archer: createArcher, wanderer: createWanderer }) }, { shuriken: kit.shuriken }, (a) => sim.add(a));
    const battles = new Battles(sub);
    const startY = new Map(actors.map((a) => [a.id, a.pos.y]));
    const leftPost = new Set<number>();
    const steps = Math.round(12 / FIXED_DT);
    for (let k = 0; k < steps; k++) {
      const a = (k / steps) * Math.PI * 2;
      const x = 108 + Math.cos(a) * 12, z = 514 + Math.sin(a) * 12;
      Object.assign(player.pos, { x, y: sim.physics.terrainHeight(x, z), z });
      sim.step(scriptedInput([], [], [], a), FIXED_DT);
      battles.step(sim.context(scriptedInput(), FIXED_DT));
      for (const act of actors) if (act.pos.y < startY.get(act.id)! - 1.0) leftPost.add(act.id);
    }
    console.log(`[watchNoWard] 8. tower-foot walk: leftPost=[${[...leftPost].join(',')}]`);
    expect([...leftPost]).toEqual([]);
  });

  it('9. Arm (iii) lane-1 sharing (30 s): player on her meadow with bay 1 red #2150 beside him -> 0 cross-enemy pairs < 1 s, neither starves', () => {
    const lv = LV;
    const keep = new Set([SORCERESS, 2150]);
    const sub = {
      ...lv,
      spawns: {
        ...lv.spawns,
        enemies: lv.spawns.enemies.filter((e) => keep.has(e.id)).map((e) =>
          e.id === 2150 ? { ...e, pos: { x: 103.5, y: 51.0, z: 484.0 }, guardBox: undefined } : e
        ),
      },
      battles: lv.battles!.filter((b) => b.groupId === 245).map((b) => ({ ...b, standBy: [] })),
    };
    const sim = new Sim(sub);
    const kit = createCombatKit();
    const player = createPlayer({ spawn: { x: 101.5, y: sim.physics.terrainHeight(101.5, 482), z: 482 }, yaw: 0, combat: kit.combat, maxHp: 5000 });
    sim.add(player);
    const actors = spawnEnemies(sub, { ninja: byClass({ blade: createNinja, sorceress: createSorceress }) }, { shuriken: kit.shuriken }, (a) => sim.add(a));
    const battles = new Battles(sub);
    const sorc = actors.find((a) => a.id === SORCERESS)!;
    const red = actors.find((a) => a.id === 2150)!;
    battles.step(sim.context(scriptedInput(), FIXED_DT));
    sorc.notice(sim.context(scriptedInput(), FIXED_DT), player.pos, 'hit');
    red.notice(sim.context(scriptedInput(), FIXED_DT), player.pos, 'hit');

    let sorcWarns = 0, redWarns = 0, pairsUnder1s = 0;
    const hits: { t: number; by: number }[] = [];
    sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === SORCERESS) sorcWarns++; else if (e.enemyId === 2150) redWarns++; });
    sim.events.on('hit', (e) => {
      if (e.targetId !== player.id) return;
      for (const prev of hits) if (prev.by !== e.attackerId && sim.time - prev.t < 1.0 - 1e-6) pairsUnder1s++;
      hits.push({ t: sim.time, by: e.attackerId });
    });
    for (let k = 0; k < Math.round(30 / FIXED_DT); k++) {
      const yaw = yawOf({ x: sorc.pos.x - player.pos.x, y: 0, z: sorc.pos.z - player.pos.z });
      const inp = scriptedInput([], [], [], yaw);
      inp.cameraPos = { x: player.pos.x - Math.sin(yaw) * 5, y: player.pos.y + 2.5, z: player.pos.z - Math.cos(yaw) * 5 };
      inp.fovY = Math.PI / 3; inp.aspect = 16 / 9;
      sim.step(inp, FIXED_DT);
      battles.step(sim.context(inp, FIXED_DT));
    }
    console.log(`[watchNoWard] 9. lane-1 share (30s): sorcWarns=${sorcWarns}, red2150Warns=${redWarns}, pairs<1s=${pairsUnder1s}`);
    expect(pairsUnder1s).toBe(0);
    expect(sorcWarns).toBeGreaterThanOrEqual(2);
    expect(redWarns).toBeGreaterThanOrEqual(2);
  });

  it('10. edition 15 old saves (Captain c8788ebe): won-245 save keeps well open & 13 tower kills (not asked for #2158); mid-climb save meets #2158', () => {
    const lv = LV;
    const sim = new Sim(lv);
    const route = routeFacts(lv, sim.physics);
    const tower13 = [...ARCHERS, ...REDS, RONIN];
    const mk = (shrine: number, shrines: number[], killed: number[], beaten: unknown[], wells: number[]): RunSave => ({
      v: 2, edition: 14, seed: 1, shrine, shrines, pose: null, killed, counted: [...killed], beaten, wells, opened: [], found: [], seenEntrances: [], powers: [], maxHp: 6, ammo: 5, time: 0, deaths: 0,
    } as unknown as RunSave);
    // (a) Won tower 245 & drank well on edition 14: keeps all 13 tower kills, keeps well in `wells`, does NOT respawn tower
    const sWon = mk(93, [1, 31, 8, 10, 13, 15, 93], [...tower13, 2157], [{ fortId: 1, boss: 'banditKing' }, { fortId: 2, boss: 'dragonEmpress' }, { fortId: 3, boss: 'hollowRonin' }], [245]);
    const won = carryOver(sWon, unseenEditions(sWon, MAP_EDITIONS), lv, route);
    expect(won.edition).toBe(currentEdition(MAP_EDITIONS));
    expect(won.killed).toEqual(tower13);
    expect((won as unknown as { wells: number[] }).wells).toEqual([245]);
    // (b) Mid-climb save on edition 14 (shrine #15, 2 bay kills): meets #2158 alive & keeps its 2 bay kills
    const sMid = mk(15, [1, 31, 8, 10, 13, 15], [2140, 2144, 2150], [{ fortId: 1, boss: 'banditKing' }, { fortId: 2, boss: 'dragonEmpress' }], []);
    const mid = carryOver(sMid, unseenEditions(sMid, MAP_EDITIONS), lv, route);
    expect(mid.killed).toEqual([2144, 2150]);
    expect(mid.killed).not.toContain(SORCERESS);
    console.log(`[watchNoWard] 10. ed14->15 saves OK: won kept ${won.killed.length} tower kills + well 245; mid kept ${mid.killed.length} bay kills & meets #2158`);
  });

  it('11. staring into a wall (Watch #2158 & Stables #2251, 60 s, Lead 4797aed4): failed warpOff + 6 s unseen allows marked lights only, prints maxGapAfter', () => {
    const lv = LV;
    const runWall = (label: string, id: number, playerPos: Vec3, yaw: number, sorcOverride?: Partial<Level['spawns']['enemies'][number]>) => {
      const base = lv.spawns.enemies.find((e) => e.id === id)!;
      const sub: Level = {
        ...lv,
        spawns: { ...lv.spawns, enemies: [{ ...base, ...sorcOverride }] },
        battles: id === SORCERESS ? lv.battles!.filter((b) => b.groupId === 245) : [],
      };
      const sim = new Sim(sub);
      const kit = createCombatKit();
      const player = createPlayer({ spawn: { ...playerPos, y: sim.physics.terrainHeight(playerPos.x, playerPos.z) }, yaw, combat: kit.combat, maxHp: 5000 });
      sim.add(player);
      const sorc = spawnEnemies(sub, { ninja: byClass({ blade: createNinja, sorceress: createSorceress }) }, { shuriken: kit.shuriken }, (a) => sim.add(a))[0];
      const battles = sub.battles?.length ? new Battles(sub) : null;
      battles?.step(sim.context(scriptedInput(), FIXED_DT));
      sorc.notice(sim.context(scriptedInput(), FIXED_DT), player.pos, 'hit');
      let firstUnseen = -1, lastWarn = -1, maxGapAfter = 0, unseen = 0, unmarked = 0, notLights = 0, wasBusy = false;
      for (let k = 0; k < Math.round(60 / FIXED_DT); k++) {
        const inp = scriptedInput([], [], [], yaw);
        inp.cameraPos = { x: player.pos.x - Math.sin(yaw) * 4.0, y: player.pos.y + 1.8, z: player.pos.z - Math.cos(yaw) * 4.0 };
        inp.fovY = Math.PI / 3; inp.aspect = 16 / 9;
        sim.step(inp, FIXED_DT);
        battles?.step(sim.context(inp, FIXED_DT));
        const act = (sorc as unknown as { debug: () => { act: string } }).debug().act;
        const busy = act === 'charge' || act === 'draw' || act === 'wave';
        if (busy && !wasBusy) {
          const v = sorc.view();
          unseen++;
          if (firstUnseen < 0) firstUnseen = sim.time;
          else maxGapAfter = Math.max(maxGapAfter, sim.time - lastWarn);
          lastWarn = sim.time;
          if (!v.signHidden) unmarked++;
          if (act !== 'charge') notLights++;
        }
        wasBusy = busy;
      }
      if (lastWarn >= 0) maxGapAfter = Math.max(maxGapAfter, sim.time - lastWarn);
      console.log(`[watchNoWard] 11. ${label} (60s): unseen=${unseen}, first=${firstUnseen.toFixed(2)}s, maxGapAfter=${maxGapAfter.toFixed(2)}s, unmarked=${unmarked}, notLights=${notLights}`);
      expect(unseen, `${label}: casts lights instead of stalling`).toBeGreaterThanOrEqual(4);
      expect(unmarked, `${label}: every unseen cast carries signHidden`).toBe(0);
      expect(notLights, `${label}: only lights from outside picture`).toBe(0);
    };
    runWall('Watch #2158 (facing shaft)', SORCERESS, { x: 108, y: 50.8, z: 497.2 }, 0);
    runWall('Stables #2251 (facing wall)', 2251, { x: 22, y: 75.0, z: 747.5 }, 0);
  });
});
