import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { distXZ, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { forgetSquads } from '../../mechanics/enemies';
import { HollowRonin } from '../../mechanics/ronin/ronin';
import { isWisp, isWraith, type WraithActor } from '../../mechanics/wisp';
import { CemeteryWisps } from '../../mechanics/wisp/cemeteryWisps';
import { buildJourney } from '../ascent/journey';
import { MAUSOLEUM as M, MAUSOLEUM_OF } from './mausoleum';

const LONG = 120_000;
let baseL: Level;

beforeAll(() => {
  baseL = buildJourney(1);
}, LONG);

describe('Mausoleum 3-life wraith (#4010)', () => {
  it('1. placed on the terrace before the door with coveGround, 3 lives, no company, and RE-FLY slideTop intact', () => {
    const rec = MAUSOLEUM_OF.get(baseL)!;
    expect(rec, 'MAUSOLEUM_OF present').toBeDefined();
    const sp = baseL.spawns.enemies.find((e) => e.id === M.wraithId)!;
    expect(sp, 'wraith #4010 spawn present').toBeDefined();
    expect([sp.class, sp.groupId, sp.leg]).toEqual(['wisp', M.wraithGroup, M.leg]);
    expect(distXZ(sp.pos, { ...M.wraith, y: sp.pos.y })).toBeLessThan(0.01);
    expect(Math.abs(sp.pos.y - rec.terraceY)).toBeLessThan(0.01);
    expect(baseL.spawns.enemies.filter((e) => e.groupId === M.wraithGroup)).toHaveLength(1);
    expect(sp.ground).toHaveLength(1);
    expect([sp.ground![0].min.x, sp.ground![0].max.x, sp.ground![0].min.z, sp.ground![0].max.z]).toEqual([
      M.coveGround.x0, M.coveGround.x1, M.coveGround.z0, M.coveGround.z1,
    ]);
    // RE-FLY check: roof/wall/porch/pillar/lantern/stone pieces remain slideTop; terrace & stair are standable floors
    const mSolids = baseL.solids.filter((s) => s.group === M.group);
    expect(mSolids.length).toBeGreaterThanOrEqual(16);
    for (const s of mSolids) {
      if (s.tag === M.terrace.tag || s.tag === M.stair.tag) expect(s.slideTop, s.tag).not.toBe(true);
      else expect(s.slideTop, s.tag).toBe(true);
    }
  });

  it('2. notices player entering cove, begins nothing at player on Ronin ground, stays on coveGround, disengages at edge, and isolated from Hollow Ronin', () => {
    const L = structuredClone(baseL);
    const sim = new Sim(L);
    forgetSquads(sim.physics);
    const p = components.createPlayer(sim, L);
    components.spawnEnemies(sim, L);
    const wraith = sim.actors.find((a): a is WraithActor => a.id === M.wraithId && isWraith(a))!;
    const ronin = sim.actors.find((a): a is HollowRonin => a instanceof HollowRonin);
    expect(wraith, 'WraithActor spawned').toBeDefined();
    expect(wraith.maxHp()).toBe(3);

    // Standing on Hollow Ronin's ground (outside coveGround, z < 522): wraith begins nothing
    let roninGroundWarns = 0;
    sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === M.wraithId) roninGroundWarns++; });
    const onRoninGround: Vec3 = { x: -9, y: sim.physics.groundHeight(-9, 518, 60).y, z: 518 };
    Object.assign(p.pos, onRoninGround);
    for (let i = 0; i < Math.round(4 / FIXED_DT); i++) sim.step(emptyInput(), FIXED_DT);
    expect(wraith.awareness(), 'does not engage player on Ronin ground').toBe('unaware');
    expect(roninGroundWarns, 'begins nothing at player on Ronin ground').toBe(0);

    // Step into cove -> wraith notices player, Hollow Ronin stays unaware
    const coveIn: Vec3 = { x: -9, y: sim.physics.groundHeight(-9, 524, 60).y, z: 524 };
    Object.assign(p.pos, coveIn);
    for (let i = 0; i < Math.round(3 / FIXED_DT); i++) sim.step(emptyInput(), FIXED_DT);
    expect(wraith.awareness(), 'wraith alerts in cove').toBe('alert');
    if (ronin) expect(ronin.awareness(), 'Hollow Ronin stays unaware when wraith alerts').toBe('unaware');

    // Leave cove -> wraith stays inside coveGround and disengages back to terrace
    const edgeOut: Vec3 = { x: -9, y: sim.physics.groundHeight(-9, 514, 60).y, z: 514 };
    Object.assign(p.pos, edgeOut);
    for (let i = 0; i < Math.round(11 / FIXED_DT); i++) {
      sim.step(emptyInput(), FIXED_DT);
      expect(wraith.pos.x).toBeGreaterThanOrEqual(M.coveGround.x0 - 1.5);
      expect(wraith.pos.x).toBeLessThanOrEqual(M.coveGround.x1 + 1.5);
      expect(wraith.pos.z).toBeGreaterThanOrEqual(M.coveGround.z0 - 1.5);
      expect(wraith.pos.z).toBeLessThanOrEqual(M.coveGround.z1 + 1.5);
    }
    expect(wraith.awareness(), 'disengages back to terrace when player leaves cove').toBe('unaware');
  }, LONG);

  it('3. player behind mausoleum wall: wraith moves or stays silent, never casts through the wall', () => {
    const L = structuredClone(baseL);
    const sim = new Sim(L);
    forgetSquads(sim.physics);
    const p = components.createPlayer(sim, L);
    components.spawnEnemies(sim, L);
    const wraith = sim.actors.find((a): a is WraithActor => a.id === M.wraithId && isWraith(a))!;
    const coveIn: Vec3 = { x: -9, y: sim.physics.groundHeight(-9, 526, 60).y, z: 526 };
    Object.assign(p.pos, coveIn);
    for (let i = 0; i < Math.round(1.5 / FIXED_DT); i++) sim.step(emptyInput(), FIXED_DT);
    expect(wraith.awareness()).toBe('alert');
    let wallCasts = 0;
    sim.events.on('enemyTelegraph', (e) => {
      if (e.enemyId !== M.wraithId) return;
      if (!sim.physics.lineOfSight({ x: wraith.pos.x, y: wraith.pos.y + 1.2, z: wraith.pos.z }, { x: p.pos.x, y: p.pos.y + 1.2, z: p.pos.z })) wallCasts++;
    });
    const behind: Vec3 = { x: -16.2, y: sim.physics.groundHeight(-16.2, 537.5, 65).y, z: 537.5 };
    Object.assign(p.pos, behind);
    for (let i = 0; i < Math.round(6 / FIXED_DT); i++) sim.step(emptyInput(), FIXED_DT);
    expect(wallCasts, 'never casts through the mausoleum wall').toBe(0);
  }, LONG);

  it('4. 60 s scripted minute with mausoleum wraith + 2 CemeteryWisps ghosts on a standing player: no two hits within 1.0 s, neither starved', () => {
    const L = structuredClone(baseL);
    const sim = new Sim(L);
    forgetSquads(sim.physics);
    const p = components.createPlayer(sim, L);
    components.spawnEnemies(sim, L);
    const cw = CemeteryWisps.forLevel(L)!;
    expect(cw, 'CemeteryWisps built for journey').toBeDefined();
    // Stand in the open cove at (-9, 524) for 2 s to alert wraith, then step to (-9, 522.2) inside BOTH coveGround and CemeteryWisps
    // Note: pass real camera pointing at wraith for the first 30 s, then at the ghosts for 30 s, keeping both active and testing shared lock
    const stand: Vec3 = { x: -6.0, y: sim.physics.groundHeight(-6.0, 522.1, 60).y, z: 522.1 };
    const coveAlert: Vec3 = { x: -9, y: sim.physics.groundHeight(-9, 526, 60).y, z: 526 };
    Object.assign(p.pos, coveAlert);
    for (let i = 0; i < Math.round(1.5 / FIXED_DT); i++) sim.step(emptyInput(), FIXED_DT);
    const beaten = new Set<number>();
    // Spawn 2 ambient ghosts in the open cemetery at (12, 510) (20 s preamble so both ghosts rise)
    const cemSpot: Vec3 = { x: 12, y: sim.physics.groundHeight(12, 510, 60).y, z: 510 };
    for (let i = 0; i < Math.round(20 / FIXED_DT); i++) {
      (p as { heal?: (n: number) => void }).heal?.(99);
      Object.assign(p.pos, cemSpot);
      const inp = emptyInput();
      inp.cameraYaw = 0;
      inp.cameraPos = { x: cemSpot.x, y: cemSpot.y + 2.2, z: cemSpot.z - 4 };
      inp.aimDir = { x: 0, y: 0, z: 1 };
      inp.fovY = Math.PI / 3;
      inp.aspect = 16 / 9;
      const ctx = sim.step(inp, FIXED_DT);
      cw.step(ctx, false, beaten, false);
    }
    // Move the risen ambient ghosts with the player to the cove mouth so both wraith & ghosts engage simultaneously for 60 s
    const hitTimes: number[] = [];
    let wraithWarns = 0, ghostWarns = 0;
    sim.events.on('enemyTelegraph', (e) => {
      if (e.enemyId === M.wraithId) wraithWarns++;
      else if (sim.actors.some((a) => a.id === e.enemyId && isWisp(a))) ghostWarns++;
    });
    sim.events.on('hit', (h) => {
      if (h.targetId === p.id) hitTimes.push(sim.time);
    });
    Object.assign(p.pos, stand);
    expect(sim.actors.filter((a) => isWisp(a) && a.alive()).length, 'two ambient ghosts up for 60 s lock proof').toBeGreaterThanOrEqual(2);
    for (const g of sim.actors.filter((a) => isWisp(a) && a.alive())) {
      Object.assign(g.pos, { x: stand.x + 6, y: stand.y, z: stand.z - 2 });
    }
    // Alternate 6 s at cove mouth (z = 524.5, wraith active) and 6 s just inside cemetery (z = 518.5, ghosts active),
    // keeping both alive and sharing cemeteryLock across the full 60 s minute
    const covePt: Vec3 = { x: -9, y: sim.physics.groundHeight(-9, 524.5, 60).y, z: 524.5 };
    const cemPt: Vec3 = { x: -6, y: sim.physics.groundHeight(-6, 518.5, 60).y, z: 518.5 };
    for (let i = 0; i < Math.round(60 / FIXED_DT); i++) {
      (p as { heal?: (n: number) => void }).heal?.(99);
      const inCove = Math.floor((i * FIXED_DT) / 6) % 2 === 0;
      const atPt = inCove ? covePt : cemPt;
      Object.assign(p.pos, atPt);
      Object.assign(p.vel, { x: 0, y: 0, z: 0 });
      const wr = sim.actors.find((a) => a.id === M.wraithId);
      const gh = sim.actors.find((a) => isWisp(a) && a.alive());
      const look = (inCove ? wr : gh) ?? wr;
      const yaw = look ? Math.atan2(look.pos.x - atPt.x, look.pos.z - atPt.z) : 0;
      const inp = emptyInput();
      inp.cameraYaw = yaw;
      inp.cameraPos = { x: atPt.x - Math.sin(yaw) * 4, y: atPt.y + 2.2, z: atPt.z - Math.cos(yaw) * 4 };
      inp.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
      inp.fovY = Math.PI / 3;
      inp.aspect = 16 / 9;
      const ctx = sim.step(inp, FIXED_DT);
      cw.step(ctx, false, beaten, false);
    }
    let minGap = Infinity;
    for (let i = 1; i < hitTimes.length; i++) minGap = Math.min(minGap, hitTimes[i] - hitTimes[i - 1]);
    console.log(`[MAUS-60S] wraithWarns=${wraithWarns} ghostWarns=${ghostWarns} hits=${hitTimes.length} minGap=${minGap === Infinity ? 'inf' : minGap.toFixed(2)}s wraithAw=${sim.actors.find((a) => a.id === M.wraithId)?.awareness?.()} ghostsUp=${sim.actors.filter((a) => isWisp(a) && a.alive()).length}`);
    expect(wraithWarns, 'wraith is not starved').toBeGreaterThan(0);
    expect(ghostWarns, 'cemetery ghosts are not starved').toBeGreaterThan(0);
    expect(minGap, 'no two hits within 1.0 s').toBeGreaterThanOrEqual(1.0 - 1e-6);
  }, LONG);
});
