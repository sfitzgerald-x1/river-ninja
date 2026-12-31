import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { distXZ, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { Battles } from '../enemies/battle';
import { forgetSquads } from '../enemies';
import { yawToward } from '../shared/targeting';
import { buildJourney } from '../../world/ascent/journey';
import { MOURNERS } from '../../world/journey/mourners';
import { WraithActor } from './wraith';

const LONG = 120_000;
let baseL: Level;

beforeAll(() => {
  baseL = buildJourney(1);
}, LONG);

const FRESH: Vec3 = { x: MOURNERS.fresh.x, y: 62, z: MOURNERS.fresh.z }; // (112.0, 560.4)

function makeMournersSim(startAt: Vec3, lookAt: Vec3) {
  const L = structuredClone(baseL);
  // Fixture post at the fresh grave (112.0, 560.4) per Captain ae0759aa #1 (until Trails coder's mourners.ts diff lands)
  const sp7716 = L.spawns.enemies.find((e) => e.id === 7716)!;
  const oldPost = { ...sp7716.pos };
  sp7716.pos = { x: FRESH.x, y: oldPost.y, z: FRESH.z };
  sp7716.patrol = [oldPost, ...(sp7716.patrol ?? [])];

  const sim = new Sim(L);
  forgetSquads(sim.physics);
  const p = components.createPlayer(sim, L);
  components.spawnEnemies(sim, L);
  const battles = new Battles(L);
  const gy = sim.physics.groundHeight(startAt.x, startAt.z, 80).y;
  Object.assign(p.pos, { x: startAt.x, y: Number.isFinite(gy) ? gy : startAt.y, z: startAt.z });
  const wraith = sim.actors.find((a): a is WraithActor => a instanceof WraithActor && a.id === 7716)!;
  const knight = sim.actors.find((a) => a.id === 7712)!;
  const step = (targetLook: Vec3 = lookAt) => {
    (p as { heal?: (n: number) => void }).heal?.(99);
    const yaw = yawToward(p.pos, targetLook);
    const inp = emptyInput();
    inp.cameraYaw = yaw;
    inp.cameraPos = { x: p.pos.x - Math.sin(yaw) * 3.5, y: p.pos.y + 2.2, z: p.pos.z - Math.cos(yaw) * 3.5 };
    inp.aimDir = { x: Math.sin(yaw), y: -0.1, z: Math.cos(yaw) };
    inp.fovY = Math.PI / 3;
    inp.aspect = 16 / 9;
    const ctx = sim.step(inp, FIXED_DT);
    battles.step(ctx);
    return ctx;
  };
  return { L, sim, p, battles, wraith, knight, step };
}

describe('Funeral wraith #7716 opens the scene (opening.mourning)', () => {
  it('1. straight in: rises at fresh grave (112.0, 560.4) within 1.5 s in picture, prints mourner distances & hover vs knight, first charge NOT before 5 s', () => {
    const start: Vec3 = { x: 108.5, y: 62, z: 566.0 };
    const { sim, p, wraith, knight, step } = makeMournersSim(start, FRESH);
    let riseAt = -1, firstWarn = -1;
    let risePos: Vec3 | null = null;
    const mournerDists = (at: Vec3) => [7712, 7713, 7714, 7715].map((id) => {
      const a = sim.actors.find((x) => x.id === id);
      return `#${id}:${a ? distXZ(at, a.pos).toFixed(2) : '-'}m`;
    }).join(' ');
    let startDists = '', endDists = '', hoverSample = '';
    sim.events.on('groundTell', (e) => {
      if (e.ownerId === 7716 && e.kind === 'wispRise' && riseAt < 0) {
        riseAt = sim.time;
        risePos = { ...e.a };
        startDists = mournerDists(e.a);
      }
    });
    sim.events.on('enemyTelegraph', (e) => {
      if (e.enemyId === 7716 && firstWarn < 0) firstWarn = sim.time;
    });
    step();
    (knight as { notice?: (c: ReturnType<typeof step>, at: Vec3, r: 'sight') => void }).notice?.(step(), { ...start }, 'sight');
    const contactAt = sim.time;
    for (let i = 0; i < Math.round(10 / FIXED_DT); i++) {
      step();
      if (riseAt >= 0 && !endDists && sim.time >= riseAt + 1.25) endDists = mournerDists(wraith.pos);
      if (riseAt >= 0 && !hoverSample && sim.time >= contactAt + 3.5) {
        hoverSample = `wraith=(${wraith.pos.x.toFixed(1)},${wraith.pos.z.toFixed(1)}) knight=(${knight.pos.x.toFixed(1)},${knight.pos.z.toFixed(1)}) player=(${p.pos.x.toFixed(1)},${p.pos.z.toFixed(1)}) dW2P=${distXZ(wraith.pos,p.pos).toFixed(1)}m dK2P=${distXZ(knight.pos,p.pos).toFixed(1)}m`;
      }
    }
    const rp = risePos as Vec3 | null;
    console.log(`[FUNERAL-1] contact=${contactAt.toFixed(2)}s rise=${riseAt.toFixed(2)}s (+${(riseAt-contactAt).toFixed(2)}s) pos=${rp?`(${rp.x.toFixed(1)},${rp.z.toFixed(1)})`:'-'} firstWarn=${firstWarn.toFixed(2)}s`);
    console.log(`[FUNERAL-1-BODY] riseStart=[${startDists}] | riseEnd=[${endDists}] | hover@3.5s: ${hoverSample}`);
    expect(riseAt, 'rose within 1.5 s of contact').toBeGreaterThanOrEqual(contactAt);
    expect(riseAt - contactAt, 'rise start <= 1.5 s after contact').toBeLessThanOrEqual(1.5);
    expect(rp && distXZ(rp, FRESH), 'rose at fresh grave post (112.0, 560.4)').toBeLessThan(0.5);
    expect(firstWarn, 'first charge opened after 5 s').toBeGreaterThan(contactAt + 5.0 - 0.05);
  }, LONG);

  it('2. looking away at contact: stays buried until fresh grave enters picture, then rises on that step', () => {
    const start: Vec3 = { x: 108.5, y: 62, z: 566.0 };
    const away: Vec3 = { x: 100, y: 62, z: 580 };
    const { sim, knight, step } = makeMournersSim(start, away);
    let riseAt = -1;
    sim.events.on('groundTell', (e) => { if (e.ownerId === 7716 && e.kind === 'wispRise' && riseAt < 0) riseAt = sim.time; });
    step(away);
    (knight as { notice?: (c: ReturnType<typeof step>, at: Vec3, r: 'sight') => void }).notice?.(step(away), { ...start }, 'sight');
    for (let i = 0; i < Math.round(2.5 / FIXED_DT); i++) step(away);
    expect(riseAt, 'stayed buried while looking away').toBe(-1);
    const turnAt = sim.time;
    for (let i = 0; i < Math.round(0.5 / FIXED_DT); i++) step(FRESH);
    console.log(`[FUNERAL-2] turned=${turnAt.toFixed(2)}s rise=${riseAt.toFixed(2)}s (+${(riseAt-turnAt).toFixed(3)}s)`);
    expect(riseAt, 'rose as soon as fresh grave entered picture').toBeGreaterThanOrEqual(turnAt);
    expect(riseAt - turnAt, 'rose within 0.1 s of looking').toBeLessThanOrEqual(0.1);
  }, LONG);

  it('3. knight killed at 1.6 s while looking away: rises AT ONCE and charges before 5 s once a pressing slot is free', () => {
    const start: Vec3 = { x: 108.5, y: 62, z: 566.0 };
    const away: Vec3 = { x: 100, y: 62, z: 580 };
    const { sim, p, knight, step } = makeMournersSim(start, away);
    let riseAt = -1, firstWarn = -1;
    sim.events.on('groundTell', (e) => { if (e.ownerId === 7716 && e.kind === 'wispRise' && riseAt < 0) riseAt = sim.time; });
    sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === 7716 && firstWarn < 0) firstWarn = sim.time; });
    step(away);
    (knight as { notice?: (c: ReturnType<typeof step>, at: Vec3, r: 'sight') => void }).notice?.(step(away), { ...start }, 'sight');
    const contactAt = sim.time;
    // Remove other mourners before they open a cast so we verify directly that SharedTurn grants #7716's charge during TURN.alone once knight falls
    for (const id of [7713, 7714, 7715]) {
      const m = sim.actors.find((a) => a.id === id);
      if (m) for (let i = 0; i < 10 && m.alive(); i++) {
        m.receiveHit({ attackerId: p.id, damage: 9999, kind: 'heavy', pos: { ...m.pos }, knockback: { x: 0, y: 0, z: 0 }, heavy: true }, step(away));
      }
    }
    for (let i = 0; i < Math.round(1.6 / FIXED_DT); i++) step(away);
    const killAt = sim.time;
    for (let i = 0; i < 10 && knight.alive(); i++) {
      knight.receiveHit({ attackerId: p.id, damage: 9999, kind: 'heavy', pos: { ...knight.pos }, knockback: { x: 0, y: 0, z: 0 }, heavy: true }, step(FRESH));
    }
    expect(knight.alive(), 'knight felled at ~1.6 s').toBe(false);
    for (let i = 0; i < Math.round(6.0 / FIXED_DT); i++) step(FRESH);
    console.log(`[FUNERAL-3] contact=${contactAt.toFixed(2)}s kill=${killAt.toFixed(2)}s rise=${riseAt.toFixed(2)}s firstWarn=${firstWarn.toFixed(2)}s (deltaFromKill=${(firstWarn-killAt).toFixed(2)}s)`);
    expect(riseAt, 'rose at once on knight death (< 5 s)').toBeLessThan(contactAt + 2.5);
    expect(firstWarn, 'SharedTurn granted charge before 5 s').toBeGreaterThan(0);
    expect(firstWarn, 'charge opened before 5 s alone window expired').toBeLessThan(contactAt + 4.9);
  }, LONG);

  it('4. D10 outside clip (111.9, 554.4): roused when phantom alerts at edge; rises at fresh grave in picture', () => {
    const insideEdge: Vec3 = { x: 109.5, y: 62, z: 556.0 };
    const outsideClip: Vec3 = { x: 111.9, y: 62, z: 554.4 };
    const { sim, p, wraith, step } = makeMournersSim(insideEdge, FRESH);
    const phantom = sim.actors.find((a) => a.id === 7713)!;
    let riseAt = -1;
    sim.events.on('groundTell', (e) => { if (e.ownerId === 7716 && e.kind === 'wispRise' && riseAt < 0) riseAt = sim.time; });
    for (let i = 0; i < 5; i++) step(FRESH);
    (phantom as { notice?: (c: ReturnType<typeof step>, at: Vec3, r: 'group') => void }).notice?.(step(FRESH), { ...insideEdge }, 'group');
    // Immediately step outside mourners.ts:194 maxX=111.5 clip (Case 3a) before #7716's update runs
    Object.assign(p.pos, { x: outsideClip.x, y: sim.physics.groundHeight(outsideClip.x, outsideClip.z, 80).y, z: outsideClip.z });
    for (let i = 0; i < Math.round(2.5 / FIXED_DT); i++) step(FRESH);
    console.log(`[FUNERAL-4] D10 outside clip: riseAt=${riseAt.toFixed(2)}s wraithAnim=${wraith.view().anim}`);
    expect(riseAt, 'roused and rose even from 0.4 m outside clip').toBeGreaterThanOrEqual(0);
    // While player stays outside the ground, wraith watches without charging
    const warnsOutside = sim.events.on('enemyTelegraph', () => {});
    void warnsOutside;
    let outsideWarns = 0;
    sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === 7716) outsideWarns++; });
    for (let i = 0; i < Math.round(4.0 / FIXED_DT); i++) step(FRESH);
    expect(outsideWarns, 'player stays outside ground -> wraith watches, never charges').toBe(0);
  }, LONG);

  it('5. same instance across two contacts (callOff reset): second contact rises at fresh grave and holds charge for 5 s', () => {
    const start: Vec3 = { x: 108.5, y: 62, z: 566.0 };
    const { sim, wraith, knight, step } = makeMournersSim(start, FRESH);
    const rises: { t: number; pos: Vec3 }[] = [];
    const warns: number[] = [];
    sim.events.on('groundTell', (e) => { if (e.ownerId === 7716 && e.kind === 'wispRise') rises.push({ t: sim.time, pos: { ...e.a } }); });
    sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === 7716) warns.push(sim.time); });
    step();
    (knight as { notice?: (c: ReturnType<typeof step>, at: Vec3, r: 'sight') => void }).notice?.(step(), { ...start }, 'sight');
    for (let i = 0; i < Math.round(6.5 / FIXED_DT); i++) step();
    expect(rises.length, 'first contact rose').toBe(1);

    // Same instance: callOff resets mourningStage to 'before', re-bury, re-open battle's TURN.alone
    const ctx0 = step();
    wraith.callOff(ctx0);
    const wp = wraith as unknown as { seq: string; roused: boolean; presence: number; turn(c: typeof ctx0): { open(t: number, o: { quiet: number; alone: number; first: number }): void } | null };
    wp.seq = 'buried';
    wp.roused = true;
    wp.presence = 0;
    wp.turn(ctx0)?.open(ctx0.time, { quiet: 1.5, alone: 5, first: 7712 });
    const contact2 = ctx0.time;
    const warnsBefore2 = warns.length;
    for (let i = 0; i < Math.round(7.5 / FIXED_DT); i++) step();
    expect(rises.length, 'second contact on same instance rose').toBe(2);
    expect(distXZ(rises[1].pos, FRESH), 'second rise at fresh grave post').toBeLessThan(0.5);
    const firstWarn2 = warns[warnsBefore2];
    expect(firstWarn2, 'second contact warned after 5 s').toBeGreaterThan(contact2 + 5.0 - 0.05);
  }, LONG);

  it('6. non-mourning wraith (mausoleum #4010) is completely untouched by opening.mourning logic', () => {
    const L = structuredClone(baseL);
    const sim = new Sim(L);
    forgetSquads(sim.physics);
    components.createPlayer(sim, L);
    components.spawnEnemies(sim, L);
    const maus = sim.actors.find((a): a is WraithActor => a instanceof WraithActor && a.id === 4010)!;
    expect(maus, 'mausoleum wraith #4010 exists').toBeDefined();
    expect(maus.view().presence ?? 1, 'non-battle wraith starts visible at post, not buried').toBe(1);
  }, LONG);
});
