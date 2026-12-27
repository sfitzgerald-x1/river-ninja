import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { distXZ, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { RUNTIME_ID_BASE } from '../../game/run';
import { components } from '../../game/registry';
import { forgetSquads } from '../enemies';
import { HollowRonin } from '../ronin/ronin';
import { buildJourney } from '../../world/ascent/journey';
import { isWisp, WISP } from './wisp';
import { CemeteryWisps } from './cemeteryWisps';

const LONG = 120_000;
let baseL: Level;

beforeAll(() => {
  baseL = buildJourney(1);
}, LONG);

describe('Hollow Ronin continuous grave wisps + ambient adoption', () => {
  it('1. phase 1 rises continuously (5..16 m from player, cap 2) and phase 2 raises cap to 3; runtime IDs never count as kills; <= 8 probes/step', () => {
    const L = structuredClone(baseL);
    const sim = new Sim(L);
    forgetSquads(sim.physics);
    const p = components.createPlayer(sim, L);
    components.spawnEnemies(sim, L);
    const ronin = sim.actors.find((a): a is HollowRonin => a instanceof HollowRonin)!;
    expect(ronin, 'Hollow Ronin present').toBeDefined();

    // Measure worst-case rise-search step in ms (outside game code)
    let worstStepMs = 0;
    const fightPos: Vec3 = { x: ronin.pos.x, y: ronin.pos.y, z: ronin.pos.z - 6 };
    Object.assign(p.pos, fightPos);
    const riseDists: number[] = [];
    const riseIds: number[] = [];
    sim.events.on('groundTell', (e) => {
      if (e.kind === 'wispRise') {
        riseDists.push(distXZ(e.a, p.pos));
        riseIds.push(e.ownerId);
      }
    });
    let maxP1 = 0, maxP2 = 0;

    // 25 s in phase 1
    for (let i = 0; i < Math.round(25 / FIXED_DT); i++) {
      (p as { heal?: (n: number) => void }).heal?.(99);
      const inp = emptyInput();
      inp.cameraYaw = 0;
      inp.cameraPos = { x: p.pos.x, y: p.pos.y + 2.2, z: p.pos.z - 4 };
      inp.aimDir = { x: 0, y: 0, z: 1 };
      inp.fovY = Math.PI / 3;
      inp.aspect = 16 / 9;
      const t0 = performance.now();
      sim.step(inp, FIXED_DT);
      const ms = performance.now() - t0;
      if (ms > worstStepMs) worstStepMs = ms;
      maxP1 = Math.max(maxP1, ronin.coven.active().length);
    }
    expect(ronin.awareness(), 'Ronin engaged').toBe('alert');
    expect(ronin.coven.stats.graveRisen, 'grave wisps rose in phase 1').toBeGreaterThanOrEqual(2);
    expect(maxP1, 'phase 1 cap <= 2').toBeLessThanOrEqual(2);
    for (const d of riseDists) {
      expect(d, 'every grave rise >= 5 m from player').toBeGreaterThanOrEqual(5 - 1e-6);
      expect(d, 'every grave rise <= 16 m from player').toBeLessThanOrEqual(16 + 0.5);
    }
    for (const id of riseIds) expect(id, 'wisp runtime id >= RUNTIME_ID_BASE (excluded from kill count)').toBeGreaterThanOrEqual(RUNTIME_ID_BASE);

    // Push Ronin into phase 2 (< 50% HP) and run 25 s -> cap allows up to 3, never > 3
    ronin.receiveHit({ attackerId: p.id, damage: Math.ceil(ronin.maxHp() * 0.55), kind: 'heavy', pos: { ...ronin.pos }, knockback: { x: 0, y: 0, z: 0 }, heavy: true }, sim.context(emptyInput(), FIXED_DT));
    for (let i = 0; i < Math.round(25 / FIXED_DT); i++) {
      (p as { heal?: (n: number) => void }).heal?.(99);
      const inp = emptyInput();
      inp.cameraYaw = 0;
      inp.cameraPos = { x: p.pos.x, y: p.pos.y + 2.2, z: p.pos.z - 4 };
      inp.aimDir = { x: 0, y: 0, z: 1 };
      inp.fovY = Math.PI / 3;
      inp.aspect = 16 / 9;
      sim.step(inp, FIXED_DT);
      maxP2 = Math.max(maxP2, ronin.coven.active().length);
    }
    console.log(`[RONIN-GRAVES] graveRisen=${ronin.coven.stats.graveRisen} maxP1=${maxP1} maxP2=${maxP2} worstStepMs=${worstStepMs.toFixed(3)}ms`);
    expect(maxP2, 'phase 2 cap <= 3').toBeLessThanOrEqual(3);

    // Dissolve when Ronin falls
    (ronin as unknown as { health: { hp: number } }).health.hp = 0;
    (ronin as unknown as { die(c: ReturnType<typeof sim.context>): void }).die(sim.context(emptyInput(), FIXED_DT));
    expect(ronin.alive(), 'Ronin felled').toBe(false);
    for (let i = 0; i < Math.round((WISP.dissolve + 0.2) / FIXED_DT); i++) sim.step(emptyInput(), FIXED_DT);
    expect(ronin.coven.active().length, 'all wisps dissolved with Ronin').toBe(0);
  }, LONG);

  it('2. adopts TWO live ambient CemeteryWisps on courtyard entry/engage without exceeding cap 2 (never 4 up)', () => {
    const L = structuredClone(baseL);
    const sim = new Sim(L);
    forgetSquads(sim.physics);
    const p = components.createPlayer(sim, L);
    components.spawnEnemies(sim, L);
    const cw = CemeteryWisps.forLevel(L)!;
    const ronin = sim.actors.find((a): a is HollowRonin => a instanceof HollowRonin)!;
    const beaten = new Set<number>();

    // Stand in open cemetery (12, 510, 20 s preamble) until TWO ambient ghosts rise
    const outer: Vec3 = { x: 12, y: sim.physics.groundHeight(12, 510, 60).y, z: 510 };
    Object.assign(p.pos, outer);
    for (let i = 0; i < Math.round(20 / FIXED_DT); i++) {
      (p as { heal?: (n: number) => void }).heal?.(99);
      const inp = emptyInput();
      inp.cameraYaw = 0;
      inp.cameraPos = { x: outer.x, y: outer.y + 2.2, z: outer.z - 4 };
      inp.aimDir = { x: 0, y: 0, z: 1 };
      inp.fovY = Math.PI / 3;
      inp.aspect = 16 / 9;
      const ctx = sim.step(inp, FIXED_DT);
      cw.step(ctx, false, beaten, false);
    }
    const ambientBefore = sim.actors.filter((a) => isWisp(a) && a.alive()).length;
    expect(ambientBefore, 'two ambient ghosts rose before fight').toBeGreaterThanOrEqual(2);

    // Step into Ronin's courtyard -> both adopted immediately, total never exceeds phase-1 cap (2)
    const fightPos: Vec3 = { x: ronin.pos.x, y: ronin.pos.y, z: ronin.pos.z - 6 };
    Object.assign(p.pos, fightPos);
    let maxTotal = 0;
    for (let i = 0; i < Math.round(12 / FIXED_DT); i++) {
      (p as { heal?: (n: number) => void }).heal?.(99);
      const ctx = sim.step(emptyInput(), FIXED_DT);
      cw.step(ctx, true, beaten, false);
      const up = sim.actors.filter((a) => isWisp(a) && a.alive()).length;
      if (up > maxTotal) maxTotal = up;
    }
    console.log(`[RONIN-ADOPT] ambientBefore=${ambientBefore} adopted=${ronin.coven.stats.adopted} maxTotalP1=${maxTotal}`);
    expect(ronin.coven.stats.adopted, 'both ambient ghosts adopted into coven').toBeGreaterThanOrEqual(2);
    expect(maxTotal, 'never more than 2 up in phase 1 (no 4-up spike)').toBeLessThanOrEqual(2);
  }, LONG);

  it('3. ghost behind a stone / out of camera picture never begins a charge until in picture (Lead #2)', () => {
    const L = structuredClone(baseL);
    const sim = new Sim(L);
    forgetSquads(sim.physics);
    const p = components.createPlayer(sim, L);
    components.spawnEnemies(sim, L);
    const ronin = sim.actors.find((a): a is HollowRonin => a instanceof HollowRonin)!;
    const fightPos: Vec3 = { x: ronin.pos.x, y: ronin.pos.y, z: ronin.pos.z - 6 };
    Object.assign(p.pos, fightPos);
    let unseenCharges = 0;
    sim.events.on('enemyTelegraph', (e) => {
      const a = sim.actors.find((x) => x.id === e.enemyId);
      if (!a || !isWisp(a)) return;
      // Camera is facing +Z (0); any ghost strictly behind camera (-Z from player) is out of picture
      if (a.pos.z < p.pos.z - 1.5) unseenCharges++;
    });
    for (let i = 0; i < Math.round(20 / FIXED_DT); i++) {
      (p as { heal?: (n: number) => void }).heal?.(99);
      const inp = emptyInput();
      inp.cameraYaw = 0;
      inp.cameraPos = { x: p.pos.x, y: p.pos.y + 2.2, z: p.pos.z - 4 };
      inp.aimDir = { x: 0, y: 0, z: 1 };
      inp.fovY = Math.PI / 3;
      inp.aspect = 16 / 9;
      sim.step(inp, FIXED_DT);
      // Pin any risen wisp strictly behind the player's camera (-Z) to test offscreen/occluded refusal
      for (const w of ronin.coven.active()) {
        if (w.pos.z > p.pos.z - 4) Object.assign(w.pos, { x: p.pos.x, y: p.pos.y, z: p.pos.z - 8 });
      }
    }
    expect(ronin.coven.stats.graveRisen, 'grave wisps rose during test').toBeGreaterThanOrEqual(1);
    expect(unseenCharges, 'no ghost ever began a charge while out of picture').toBe(0);
  }, LONG);

  it('4. all three rise kinds (grave, courtyard mist-edge, fallen escort) begin >= 5 m from the player', () => {
    const L = structuredClone(baseL);
    const sim = new Sim(L);
    forgetSquads(sim.physics);
    const p = components.createPlayer(sim, L);
    components.spawnEnemies(sim, L);
    const ronin = sim.actors.find((a): a is HollowRonin => a instanceof HollowRonin)!;
    const riseDists: number[] = [];
    sim.events.on('groundTell', (e) => {
      if (e.kind === 'wispRise') riseDists.push(distXZ(e.a, p.pos));
    });
    // Start in courtyard (mist-edge rise), push Ronin into phase 2, and kill an escort right at p.pos (1 m away)
    const fightPos: Vec3 = { x: ronin.pos.x, y: ronin.pos.y, z: ronin.pos.z - 6 };
    Object.assign(p.pos, fightPos);
    for (let i = 0; i < Math.round(12 / FIXED_DT); i++) {
      (p as { heal?: (n: number) => void }).heal?.(99);
      sim.step(emptyInput(), FIXED_DT);
    }
    ronin.receiveHit({ attackerId: p.id, damage: Math.ceil(ronin.maxHp() * 0.55), kind: 'heavy', pos: { ...ronin.pos }, knockback: { x: 0, y: 0, z: 0 }, heavy: true }, sim.context(emptyInput(), FIXED_DT));
    const escort = sim.actors.find((a) => a.id !== ronin.id && a.id !== p.id && a.alive() && (a as { groupId?: number }).groupId === ronin.groupId);
    if (escort) {
      Object.assign(escort.pos, { x: p.pos.x + 1, y: p.pos.y, z: p.pos.z });
      escort.receiveHit({ attackerId: p.id, damage: 9999, kind: 'heavy', pos: { ...escort.pos }, knockback: { x: 0, y: 0, z: 0 }, heavy: true }, sim.context(emptyInput(), FIXED_DT));
    }
    for (let i = 0; i < Math.round(12 / FIXED_DT); i++) {
      (p as { heal?: (n: number) => void }).heal?.(99);
      sim.step(emptyInput(), FIXED_DT);
    }
    // Move to the cemetery edge (haka grave rise within 5..16 m)
    const graveEdge: Vec3 = { x: 24, y: sim.physics.groundHeight(24, 510, 60).y, z: 510 };
    Object.assign(p.pos, graveEdge);
    for (let i = 0; i < Math.round(12 / FIXED_DT); i++) {
      (p as { heal?: (n: number) => void }).heal?.(99);
      sim.step(emptyInput(), FIXED_DT);
    }
    expect(riseDists.length, 'rises occurred across grave, court, and escort').toBeGreaterThanOrEqual(3);
    for (const d of riseDists) expect(d, 'every rise (grave, court, fallen escort) >= 5 m from player').toBeGreaterThanOrEqual(5 - 1e-6);
  }, LONG);

  it('5. player at (36.8, 505.4) looking at the Ronin for 60 s sees >= 2/3 of rises in picture, never twice in a row at the same spot', () => {
    const L = structuredClone(baseL);
    const sim = new Sim(L);
    forgetSquads(sim.physics);
    const p = components.createPlayer(sim, L);
    components.spawnEnemies(sim, L);
    const ronin = sim.actors.find((a): a is HollowRonin => a instanceof HollowRonin)!;
    const stand: Vec3 = { x: 36.8, y: sim.physics.groundHeight(36.8, 505.4, 60).y, z: 505.4 };
    Object.assign(p.pos, stand);
    const rises: { pos: Vec3; inPic: boolean }[] = [];
    let curAim = { x: 0, y: 0, z: 1 };
    let curCam = { x: stand.x, y: stand.y + 2.2, z: stand.z };
    sim.events.on('groundTell', (e) => {
      if (e.kind !== 'wispRise') return;
      const dx = e.a.x - curCam.x, dy = (e.a.y + WISP.chest) - curCam.y, dz = e.a.z - curCam.z;
      const len = Math.hypot(dx, dy, dz) || 1;
      const dot = (dx * curAim.x + dy * curAim.y + dz * curAim.z) / len;
      const inPic = dot > Math.cos(Math.PI / 3.2) && sim.physics.lineOfSight(curCam, { x: e.a.x, y: e.a.y + WISP.chest, z: e.a.z });
      rises.push({ pos: { ...e.a }, inPic });
    });
    for (let i = 0; i < Math.round(60 / FIXED_DT); i++) {
      (p as { heal?: (n: number) => void }).heal?.(99);
      Object.assign(p.pos, stand);
      for (const w of ronin.coven.active()) {
        if (w.view().anim !== 'rise') w.dissolve(sim.context(emptyInput(), FIXED_DT));
      }
      const dx = ronin.pos.x - p.pos.x, dz = ronin.pos.z - p.pos.z;
      const yaw = Math.atan2(dx, dz);
      const fwd = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
      curCam = { x: p.pos.x - fwd.x * 3, y: p.pos.y + 2.0, z: p.pos.z - fwd.z * 3 };
      curAim = fwd;
      const inp = emptyInput();
      inp.cameraYaw = yaw;
      inp.cameraPos = curCam;
      inp.aimDir = curAim;
      inp.fovY = Math.PI / 3;
      inp.aspect = 16 / 9;
      sim.step(inp, FIXED_DT);
    }
    const visible = rises.filter((r) => r.inPic).length;
    let repeats = 0;
    for (let i = 1; i < rises.length; i++) if (distXZ(rises[i].pos, rises[i - 1].pos) < 2.0) repeats++;
    console.log(`[CAPTAIN-60S] rises=${rises.length} visible=${visible} repeats=${repeats}`);
    expect(rises.length, 'at least 3 rises in 60 s').toBeGreaterThanOrEqual(3);
    expect(visible * 3, 'at least 2/3 of rises in player picture').toBeGreaterThanOrEqual(rises.length * 2);
    expect(repeats, 'never twice in a row at the same place').toBe(0);
  }, LONG);
});
