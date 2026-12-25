// WISP & WRAITH `inArena` / `nearestInArena` EDGE GUARD TESTS (Lead f6976100):
// Multi-season battle where `battle.ground` spans z = -30..+30 while the active act's ground ends at z = +4.
// Once the runner marks the ghost arrived (`setArrivedInAct`), neither wraith nor wisp may step or charge off
// `inArena`, and if carried/placed outside `inArena` it flies straight back via `nearestInArena` with 0 warnings out there.
import { describe, expect, it } from 'vitest';
import type { Battle, EnemySpawn, Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3 } from '../../core/math';
import { flatLevel, setupReal } from '../enemies/testkit';
import { setActiveActGround, setArrivedInAct } from '../shared/battle';
import { createWraith, WISP, WispActor, type WispFlock, type WispHost, type WraithActor } from './index';

const FULL_GROUND = [box3(-25, -2, -30, 25, 10, 30)];
const ACT_GROUND = [box3(-25, -2, -30, 25, 10, 4.0)];

function seasonLevel(): Level {
  const base = flatLevel();
  const battle: Battle = {
    groupId: 601,
    gap: 0.4,
    ground: FULL_GROUND,
    acts: [{ ground: ACT_GROUND, members: [3118, 3313] }],
  } as unknown as Battle;
  return { ...base, battles: [battle] };
}

describe('wraith and wisp inArena / nearestInArena edge guard', () => {
  it('wraith chased to active act edge (z = 4) inside 4-season ground: never crosses z = 4', { timeout: 30_000 }, () => {
    const level = seasonLevel();
    const look = scriptedInput([], [], [], 0);
    const w = setupReal([], { x: 0, y: 0, z: 1.0 }, level, 0);
    setActiveActGround(w.sim.physics, 601, ACT_GROUND);
    const sp: EnemySpawn = {
      id: 3118, kind: 'ninja', class: 'wisp', pos: { x: 0, y: 0, z: 2.5 }, yaw: Math.PI,
      groupId: 601, ground: FULL_GROUND, patrol: [{ x: 0, y: 0, z: 2.5 }, { x: 0, y: 0, z: 12 }],
    };
    const wraith = createWraith(sp, level) as WraithActor;
    w.sim.add(wraith);
    setArrivedInAct(w.sim.physics, 601, new Set([3118, 3313]));
    w.step(look);
    wraith.notice(w.ctx(), { x: 0, y: 0, z: 1.0 }, 'hit');
    (wraith as unknown as { seq: string; presence: number; inPictureT: number }).seq = 'hover';
    (wraith as unknown as { presence: number }).presence = 1;
    (wraith as unknown as { inPictureT: number }).inPictureT = 0.5;

    let maxZ = -Infinity;
    for (let i = 0; i < 4 * 60; i++) {
      // Player presses 1.5 m south of wraith, pushing her north toward z = 4 edge
      Object.assign(w.player.pos, { x: wraith.pos.x, y: 0, z: Math.min(3.0, wraith.pos.z - 1.5) });
      w.step(look);
      if (wraith.pos.z > maxZ) maxZ = wraith.pos.z;
    }
    const refused = (wraith as unknown as { arenaRefused?: number }).arenaRefused ?? 0;
    console.log(`[arena-guard] wraith chased at act edge (z<=4): maxZ=${maxZ.toFixed(2)}, refused=${refused}`);
    expect(maxZ, 'wraith never leaves active act ground z<=4').toBeLessThanOrEqual(4.05);
    expect(refused, 'wraith arenaRefused counter fired').toBeGreaterThan(0);
  });

  it('wisp chased to active act edge (z = 4) inside 4-season ground: never crosses z = 4', { timeout: 30_000 }, () => {
    const level = seasonLevel();
    const look = scriptedInput([], [], [], 0);
    const w = setupReal([], { x: 0, y: 0, z: 1.0 }, level, 0);
    setActiveActGround(w.sim.physics, 601, ACT_GROUND);
    const host: WispHost = {
      id: 601, alive: () => true, wispQuiet: () => false, plannedCuts: () => [],
      wispInCourt: (p) => p.x >= -25 && p.x <= 25 && p.z >= -30 && p.z <= 30,
      wispSquad: () => null, garden: true, battleGroup: 601,
    };
    let charger: WispActor | null = null;
    const flock: WispFlock = {
      leadAim: true, windup: WISP.charge.windup,
      chargeFree: () => charger === null, claimCharge: (a) => { charger = a; }, releaseCharge: (a) => { if (charger === a) charger = null; },
    };
    const wisp = new WispActor(3313, host, { x: 0, y: 0, z: 2.5 }, flock, null, { x: 0, y: 0, z: 1.0 });
    w.sim.add(wisp);
    setArrivedInAct(w.sim.physics, 601, new Set([3118, 3313]));

    let maxZ = -Infinity;
    for (let i = 0; i < 4 * 60; i++) {
      Object.assign(w.player.pos, { x: wisp.pos.x, y: 0, z: Math.min(3.0, wisp.pos.z - 1.5) });
      w.step(look);
      if (wisp.pos.z > maxZ) maxZ = wisp.pos.z;
    }
    const refused = (wisp as unknown as { arenaRefused?: number }).arenaRefused ?? 0;
    console.log(`[arena-guard] wisp chased at act edge (z<=4): maxZ=${maxZ.toFixed(2)}, refused=${refused}`);
    expect(maxZ, 'wisp never leaves active act ground z<=4').toBeLessThanOrEqual(4.05);
    expect(refused, 'wisp arenaRefused counter fired').toBeGreaterThan(0);
  });

  it('placed outside inArena (z = 12): both wraith and wisp return straight to nearestInArena with 0 warnings while outside', { timeout: 30_000 }, () => {
    const level = seasonLevel();
    const look = scriptedInput([], [], [], 0);
    const w = setupReal([], { x: 0, y: 0, z: 2.0 }, level, 0);
    setActiveActGround(w.sim.physics, 601, ACT_GROUND);
    const sp: EnemySpawn = {
      id: 3118, kind: 'ninja', class: 'wisp', pos: { x: 0, y: 0, z: 12 }, yaw: Math.PI,
      groupId: 601, ground: FULL_GROUND, patrol: [{ x: 0, y: 0, z: 2.5 }],
    };
    const wraith = createWraith(sp, level) as WraithActor;
    w.sim.add(wraith);
    setArrivedInAct(w.sim.physics, 601, new Set([3118, 3313]));
    const host: WispHost = {
      id: 601, alive: () => true, wispQuiet: () => false, plannedCuts: () => [],
      wispInCourt: (p) => p.x >= -25 && p.x <= 25 && p.z >= -30 && p.z <= 30,
      wispSquad: () => null, garden: true, battleGroup: 601,
    };
    let charger: WispActor | null = null;
    const flock: WispFlock = {
      leadAim: true, windup: WISP.charge.windup,
      chargeFree: () => charger === null, claimCharge: (a) => { charger = a; }, releaseCharge: (a) => { if (charger === a) charger = null; },
    };
    const wisp = new WispActor(3313, host, { x: 2, y: 0, z: 12 }, flock, null, { x: 0, y: 0, z: 2.0 });
    w.sim.add(wisp);
    setArrivedInAct(w.sim.physics, 601, new Set([3118, 3313]));

    let warnsWhileOutside = 0;
    w.sim.events.on('groundTell', (e) => {
      if (e.kind !== 'wispStrike') return;
      const a = e.ownerId === 3118 ? wraith : wisp;
      if (a.pos.z > 4.05) warnsWhileOutside++;
    });

    w.step(look);
    wraith.notice(w.ctx(), { x: 0, y: 0, z: 2.0 }, 'hit');
    (wraith as unknown as { seq: string; presence: number; inPictureT: number }).seq = 'hover';
    (wraith as unknown as { presence: number }).presence = 1;
    (wraith as unknown as { inPictureT: number }).inPictureT = 0.5;

    for (let i = 0; i < 6 * 60; i++) w.step(look);
    console.log(`[arena-guard] return from z=12: wraith.z=${wraith.pos.z.toFixed(2)}, wisp.z=${wisp.pos.z.toFixed(2)}, warnsWhileOutside=${warnsWhileOutside}`);
    expect(warnsWhileOutside, 'no warning opened while outside inArena').toBe(0);
    expect(wraith.pos.z, 'wraith returned inside act ground').toBeLessThanOrEqual(4.05);
    expect(wisp.pos.z, 'wisp returned inside act ground').toBeLessThanOrEqual(4.05);
  });
});
