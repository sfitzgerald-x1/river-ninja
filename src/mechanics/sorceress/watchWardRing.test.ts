/**
 * Watch Step 2 — Stepped-octagon ward ring BarredGate #25 (peonyWard, openFrom=95) on 01c98d1d.
 */
import { describe, expect, it } from 'vitest';
import { BarredGates, barredGateProblems, LIFT_CLEAR_S } from '../../core/barredGates';
import { FIXED_DT, MAX_WALK_SLOPE_DEG } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { carryOver, currentEdition, MAP_EDITIONS, unseenEditions } from '../../game/mapEdition';
import { routeFacts } from '../../game/resume';
import { gatesPassed } from '../../game/resume';
import type { RunSave } from '../../game/runSave';
import { buildJourney } from '../../world/ascent/journey';
import { WATCH_V2_WARD, watchV2StairGate } from '../../world/journey/watchV2Fight';
import { LEG_BUDGET } from '../../world/relief';
import { createCombatKit } from '../combat';
import { createNinja } from '../enemies';
import { createPlayer } from '../player';
import { byClass, spawnEnemies } from '../shared/enemy';
import { createSorceress } from './index';

function octagonSignedDist(x: number, z: number): number {
  const dx = Math.abs(x - WATCH_V2_WARD.x), dz = Math.abs(z - WATCH_V2_WARD.z);
  return Math.max(Math.max(dx, dz), (dx + dz) * Math.SQRT1_2) - WATCH_V2_WARD.apothem;
}

describe('Watch ward ring BarredGate #25 (peonyWard, openFrom=95) on 01c98d1d', { timeout: 120_000 }, () => {
  it('1. geometry: 28 boxes, look=peonyWard, openFrom=95, 0 barredGateProblems, < LEG_BUDGET.map.solids, outer face <= 0.50 m, 0 gaps', () => {
    const lv = buildJourney(1);
    expect(barredGateProblems(lv)).toEqual([]);
    const gate = watchV2StairGate();
    expect(gate.look).toBe('peonyWard');
    expect(gate.openFrom).toBe(95);
    expect(gate.bar.length).toBe(28);

    let maxOutErr = 0, maxInErr = 0, gaps = 0;
    const { x: cx, z: cz, apothem: R } = WATCH_V2_WARD;
    for (const b of gate.bar) for (const x of [b.min.x, b.max.x]) for (const z of [b.min.z, b.max.z]) {
      const sd = octagonSignedDist(x, z);
      if (sd > maxOutErr) maxOutErr = sd;
    }
    for (let k = 0; k < 720; k++) {
      const a = (k / 720) * Math.PI * 2;
      const ux = Math.cos(a), uz = Math.sin(a);
      let hitR = -1;
      for (let r = 18; r >= 12; r -= 0.02) {
        const x = cx + ux * r, z = cz + uz * r;
        if (gate.bar.some((b) => x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z)) { hitR = r; break; }
      }
      if (hitR < 0) { gaps++; continue; }
      const sd = octagonSignedDist(cx + ux * hitR, cz + uz * hitR);
      if (sd > maxOutErr) maxOutErr = sd;
      if (-sd > maxInErr) maxInErr = -sd;
    }
    console.log(`[watchRing] 1. octagon r=${R}m: boxes=${gate.bar.length}, totalSolids=${lv.solids.length + gate.bar.length} (<${LEG_BUDGET.map.solids}), maxOutErr=${maxOutErr.toFixed(3)}m, maxInErr=${maxInErr.toFixed(3)}m, gaps=${gaps}`);
    expect(gaps).toBe(0);
    expect(maxOutErr).toBeLessThanOrEqual(0.50);
    expect(maxInErr).toBeLessThanOrEqual(0.50);
    expect(lv.solids.length + gate.bar.length).toBeLessThan(LEG_BUDGET.map.solids);
  });

  it('2. real player running & sliding along south/SE/east panels: never stands on top, never wedged, never enters inside', () => {
    const lv = buildJourney(1);
    const gate = watchV2StairGate();
    const onlyWatch = { ...lv, spawns: { ...lv.spawns, enemies: lv.spawns.enemies.filter((e) => e.id === 2158) }, barredGates: [gate] };
    const sim = new Sim(onlyWatch);
    const kit = createCombatKit();
    const player = createPlayer({ spawn: { x: 108, y: sim.physics.terrainHeight(108, 497.5), z: 497.5 }, yaw: Math.PI / 2, combat: kit.combat, maxHp: 6 });
    sim.add(player);
    spawnEnemies(onlyWatch, { ninja: byClass({ blade: createNinja, sorceress: createSorceress }) }, { shuriken: kit.shuriken }, (a) => sim.add(a));
    const gates = new BarredGates(sim);
    gates.step();

    let enteredInside = 0, maxY = -Infinity, travel = 0;
    let lastPos = { ...player.pos };
    for (let k = 0; k < Math.round(8 / FIXED_DT); k++) {
      const dx = WATCH_V2_WARD.x - player.pos.x, dz = WATCH_V2_WARD.z - player.pos.z;
      const len = Math.hypot(dx, dz) || 1;
      const inp = scriptedInput(['forward'], [], [], Math.atan2(-dz / len, dx / len));
      inp.move = { x: 0, y: 1 };
      sim.step(inp, FIXED_DT);
      gates.step();
      if (player.pos.y > maxY) maxY = player.pos.y;
      if (octagonSignedDist(player.pos.x, player.pos.z) < -1.0) enteredInside++;
      travel += Math.hypot(player.pos.x - lastPos.x, player.pos.z - lastPos.z);
      lastPos = { ...player.pos };
    }
    console.log(`[watchRing] 2. slide (8s): enteredInside=${enteredInside}, maxY=${maxY.toFixed(2)}m, travel=${travel.toFixed(1)}m`);
    expect(enteredInside).toBe(0);
    expect(maxY).toBeLessThan(WATCH_V2_WARD.y1 - 1.0);
    expect(travel).toBeGreaterThan(20);
  });

  it('3. 1.5 m wide-box flood-fill reachability proof (7.2 m & 10.7 m, South/West valley edge-seeded) + lifecycle', () => {
    const lv = buildJourney(1);
    const gate = watchV2StairGate();
    const onlyWatch = { ...lv, spawns: { ...lv.spawns, enemies: lv.spawns.enemies.filter((e) => e.id === 2158) }, barredGates: [gate] };
    const sim = new Sim(onlyWatch);
    const kit = createCombatKit();
    const player = createPlayer({ spawn: { x: 105, y: sim.physics.terrainHeight(105, 470), z: 470 }, yaw: 0, combat: kit.combat, maxHp: 6 });
    sim.add(player);
    const sorc = spawnEnemies(onlyWatch, { ninja: byClass({ blade: createNinja, sorceress: createSorceress }) }, { shuriken: kit.shuriken }, (a) => sim.add(a))[0];
    const gates = new BarredGates(sim);
    gates.step();
    const ph = sim.physics;

    const STEP = 1.5, X0 = 50, X1 = 182, Z0 = 400, Z1 = 592;
    const NX = Math.floor((X1 - X0) / STEP) + 1, NZ = Math.floor((Z1 - Z0) / STEP) + 1;
    const Y = new Float32Array(NX * NZ).fill(NaN);
    for (let iz = 0; iz < NZ; iz++) for (let ix = 0; ix < NX; ix++) {
      const x = X0 + ix * STEP, z = Z0 + iz * STEP;
      if (octagonSignedDist(x, z) <= 0.3) continue;
      const w = ph.waterAt(x, z);
      if (w && w.depth > 0.9) continue;
      const g = ph.groundHeight(x, z, 140);
      if (g.solid?.slideTop) continue;
      if (!g.solid && ph.terrain.slopeDeg(x, z) > MAX_WALK_SLOPE_DEG) continue;
      Y[iz * NX + ix] = g.y;
    }
    for (const [label, maxDy, maxHoriz] of [['7.2m', 7.2, 10.0], ['10.7m', 10.7, 10.0]] as const) {
      const vis = new Uint8Array(NX * NZ);
      const q: number[] = [];
      const seed = (ix: number, iz: number) => {
        const idx = iz * NX + ix;
        if (!vis[idx] && !Number.isNaN(Y[idx])) { vis[idx] = 1; q.push(idx); }
      };
      seed(Math.round((105 - X0) / STEP), Math.round((470 - Z0) / STEP));
      for (let ix = 0; ix < NX; ix++) if (Y[ix] <= 56) seed(ix, 0);
      for (let iz = 0; iz < NZ; iz++) if (Y[iz * NX] <= 56) seed(0, iz);
      const R_CELLS = Math.ceil(maxHoriz / STEP);
      let head = 0, maxAllY = -Infinity, maxNearY = -Infinity, bestGlideMargin = -Infinity;
      let tN = false, tE = false, tS = false, tW = false;
      while (head < q.length) {
        const u = q[head++], ix = u % NX, iz = (u / NX) | 0;
        const x = X0 + ix * STEP, z = Z0 + iz * STEP, y = Y[u];
        if (ix === 0) tW = true; if (ix === NX - 1) tE = true;
        if (iz === 0) tS = true; if (iz === NZ - 1) tN = true;
        const dRing = Math.max(0, octagonSignedDist(x, z));
        if (y > maxAllY) maxAllY = y;
        if (dRing <= 15 && y > maxNearY) maxNearY = y;
        if (y + 7.2 > WATCH_V2_WARD.y1) {
          const drop = y + 7.2 - WATCH_V2_WARD.y1;
          const margin = 9.0 * (0.8 + Math.sqrt((2 * drop) / 20)) - dRing;
          if (margin > bestGlideMargin) bestGlideMargin = margin;
        }
        for (let dz = -R_CELLS; dz <= R_CELLS; dz++) for (let dx = -R_CELLS; dx <= R_CELLS; dx++) {
          if (!dx && !dz) continue;
          if (Math.hypot(dx * STEP, dz * STEP) > maxHoriz + 1e-6) continue;
          const nx = ix + dx, nz = iz + dz;
          if (nx < 0 || nx >= NX || nz < 0 || nz >= NZ) continue;
          const v = nz * NX + nx;
          if (!vis[v] && !Number.isNaN(Y[v]) && Y[v] - y <= maxDy) { vis[v] = 1; q.push(v); }
        }
      }
      console.log(`[watchRing] 3. flood-fill (${label}): cells=${q.length}, touched=[N:${tN},E:${tE},S:${tS},W:${tW}], maxNear=${maxNearY.toFixed(2)}m (clear ${(WATCH_V2_WARD.y1 - maxNearY).toFixed(2)}m), maxAll=${maxAllY.toFixed(2)}m, glidable=${bestGlideMargin > 0}`);
      expect(tN).toBe(false);
      expect(tE).toBe(false);
      expect(WATCH_V2_WARD.y1 - maxNearY).toBeGreaterThanOrEqual(10.7);
      expect(bestGlideMargin).toBeLessThan(0);
    }
    expect(!ph.lineOfSight({ x: 108, y: 52, z: 495 }, { x: 108, y: 52, z: 503.5 })).toBe(true);
    (sorc as unknown as { health: { hp: number } }).health.hp = 1;
    const kc = sim.context(scriptedInput(), FIXED_DT);
    sorc.receiveHit({ attackerId: player.id, kind: 'swipe', damage: 50, heavy: true, knockback: { x: 0, y: 0, z: 0 }, pos: sorc.pos }, kc);
    sorc.receiveHit({ attackerId: player.id, kind: 'swipe', damage: 50, heavy: true, knockback: { x: 0, y: 0, z: 0 }, pos: sorc.pos }, kc);
    for (let k = 0; k < Math.round((LIFT_CLEAR_S + 0.25) / FIXED_DT); k++) { sim.step(scriptedInput(), FIXED_DT); gates.step(); }
    expect(ph.lineOfSight({ x: 108, y: 52, z: 495 }, { x: 108, y: 52, z: 503.5 })).toBe(true);
  });

  it('4. 3-notch chimney wall-jump proof (SE, SW, NE notches): no chimney climb possible', () => {
    const lv = buildJourney(1);
    const gate = watchV2StairGate();
    const onlyWatch = { ...lv, spawns: { ...lv.spawns, enemies: lv.spawns.enemies.filter((e) => e.id === 2158) }, barredGates: [gate] };
    const sim = new Sim(onlyWatch);
    const kit = createCombatKit();
    const player = createPlayer({ spawn: { x: 105, y: sim.physics.terrainHeight(105, 470), z: 470 }, yaw: 0, combat: kit.combat, maxHp: 6 });
    sim.add(player);
    spawnEnemies(onlyWatch, { ninja: byClass({ blade: createNinja, sorceress: createSorceress }) }, { shuriken: kit.shuriken }, (a) => sim.add(a));
    new BarredGates(sim).step();

    for (const [name, x, z] of [['SE', 118.8, 503.2], ['SW', 97.2, 503.2], ['NE', 118.8, 524.8]] as const) {
      const fy = sim.physics.terrainHeight(x, z);
      const yaw = Math.atan2(WATCH_V2_WARD.x - x, WATCH_V2_WARD.z - z);
      player.respawn({ x, y: fy, z }, sim.context(scriptedInput(), FIXED_DT));
      let bestY = fy;
      for (let k = 0; k < Math.round(6 / FIXED_DT); k++) {
        const jump: ('jump')[] = k % 14 === 0 ? ['jump'] : [];
        const sway = k % 28 < 14 ? 0.35 : -0.35;
        const inp = scriptedInput(['forward', 'sprint'], jump, [], yaw + sway);
        inp.move = { x: sway > 0 ? 0.3 : -0.3, y: 1 };
        sim.step(inp, FIXED_DT);
        if (player.pos.y > bestY) bestY = player.pos.y;
      }
      console.log(`[watchRing] 4. ${name} notch: startY=${fy.toFixed(2)}m -> maxY=${bestY.toFixed(2)}m (gain +${(bestY - fy).toFixed(2)}m)`);
      expect(bestY).toBeLessThan(WATCH_V2_WARD.y1 - 8.0);
    }
  });

  it('5. edition 13 -> 14 old saves (Captain b2bfd8a1): before Watch = ward shut; at #93 / tower won = ward open & tower kills kept; mid-climb = shrine #95 with stair open', () => {
    const lv = buildJourney(1);
    const sim = new Sim(lv);
    const route = routeFacts(lv, sim.physics);
    const mk = (shrine: number, shrines: number[], killed: number[]): RunSave => ({
      v: 2, edition: 13, seed: 1, shrine, shrines, pose: null, killed, counted: [...killed], beaten: [{ fortId: 1, boss: 'banditKing' }, { fortId: 2, boss: 'dragonEmpress' }], opened: [], found: [], seenEntrances: [], powers: [], maxHp: 6, ammo: 5, time: 0, deaths: 0,
    } as unknown as RunSave);
    // (a) Saved before the tower on edition 13 (shrine #15): finds #2158 & ward #25 shut, resumes at #15
    const sBefore = mk(15, [1, 31, 8, 10, 13, 15], [2140, 2141]);
    const before = carryOver(sBefore, unseenEditions(sBefore, MAP_EDITIONS), lv, route);
    expect(before.edition).toBe(currentEdition(MAP_EDITIONS));
    expect(before.shrine).toBe(15);
    expect(before.killed).not.toContain(2158);
    expect(gatesPassed(lv, before)).not.toContain(25);
    // (b) Saved with tower already won / at shrine #93: ward #25 open, tower kills preserved, nothing redone
    const towerKills = [2144, 2145, 2146, 2147, 2148, 2149, 2150, 2151, 2152, 2153, 2154, 2155, 2156];
    const sWon = { ...mk(93, [1, 31, 8, 10, 13, 15, 93], [...towerKills, 2157]), beaten: [{ fortId: 1, boss: 'banditKing' }, { fortId: 2, boss: 'dragonEmpress' }, { fortId: 3, boss: 'hollowRonin' }] } as RunSave;
    const won = carryOver(sWon, unseenEditions(sWon, MAP_EDITIONS), lv, route);
    expect(won.shrine).toBe(93);
    expect(won.killed).toEqual(towerKills);
    expect(gatesPassed(lv, won)).toContain(25);
    // (c) Saved in the middle of the climb (at shrine #95): wakes at #95 with gate #25 open before him
    const sMid = mk(95, [1, 31, 8, 10, 13, 15, 95], [2144, 2150]);
    const mid = carryOver(sMid, unseenEditions(sMid, MAP_EDITIONS), lv, route);
    expect(mid.shrine).toBe(95);
    expect(mid.killed).toEqual([2144, 2150]);
    expect(gatesPassed(lv, mid)).toContain(25);
    console.log(`[watchRing] 5. ed13->14 saves OK: before(#15) open=${gatesPassed(lv, before).includes(25)}, won(#93) open=${gatesPassed(lv, won).includes(25)} (kept ${won.killed.length} tower kills), mid(#95) open=${gatesPassed(lv, mid).includes(25)}`);
  });
});
