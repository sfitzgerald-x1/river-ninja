// WINTER RED BRIDGE STALL-RISE TESTS (Lead cf183eb2 / 13a17510 / dbaac0c2):
// 1. Real level (seed 1): player on winter's red bridge crown (4.5, 81.3, 879) for 60 s with wraith #3118 and three
//    wisps #3313-#3315 starting underneath on the frozen lake (y ~ 79): wraith warns within 9.3 s throughout with
//    WRAITH.inPictureBeforeWarn still in force (`inPictureT` starts at 0 on rise), and rise-search probes stay <= 400.
// 2. Unstandable 6 m spire (off-level, no valid rise spot at his level): 0 wayOnFoot asks, 0 false rises, bounded probes.
import { describe, expect, it } from 'vitest';
import type { Battle, EnemySpawn, Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { TEMPLE_COURT_GROUND_ON } from '../../world/palaceGround';
import { placeGardenGroups } from '../../world/journey/palace/gardenGroups';
import { HALL_FIRST_ON } from '../../world/journey/palace/hallIsFirst';
import { TEMPLE_COURT_ON } from '../../world/journey/palace/templeCourt';
import { flatLevel, setupReal } from '../enemies/testkit';
import { NO_HIT } from '../shared/damage';
import { setActiveActGround, setArrivedInAct } from '../shared/battle';
import { createWraith, WISP, WispActor, type WispFlock, type WispHost, type WraithActor } from './index';

describe('winter red bridge: stall-rise onto player level (Lead dbaac0c2)', () => {
  it('real level (seed 1): player on winter red bridge crown (4.5, 81.3, 879) for 60 s — wraith warns within 9.3 s throughout', { timeout: 120_000 }, () => {
    const was = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
    [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = [true, true, true];
    let level: Level;
    try { level = buildJourney(1); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = was; }
    const bat = placeGardenGroups(level);
    const bridgePos = { x: 4.5, y: 81.3, z: 879 };
    const look = scriptedInput([], [], [], Math.PI);
    const w = setupReal([], { ...bridgePos }, level, Math.PI);
    w.player.receiveHit = () => NO_HIT;

    const winterAct = (bat as unknown as { acts?: { ground?: readonly import('../../core/math').Box3[] }[] })?.acts?.[3];
    const actGround = winterAct?.ground ?? bat.ground!;
    const gid = bat.groupId;
    setActiveActGround(w.sim.physics, gid, actGround);

    const iceY = w.sim.physics.groundHeight(5.8, 870.6, 80).y;
    const wrSpawn: EnemySpawn = {
      id: 3118, kind: 'ninja', class: 'wisp', pos: { x: 5.8, y: iceY, z: 870.6 }, yaw: 0,
      groupId: gid, ground: [...actGround], patrol: [{ x: 5.8, y: iceY, z: 870.6 }],
    };
    const wraith = createWraith(wrSpawn, level) as WraithActor;
    w.sim.add(wraith);

    const host: WispHost = {
      id: gid, alive: () => true, wispQuiet: () => false, plannedCuts: () => [],
      wispInCourt: (p) => actGround.some((b) => p.x >= b.min.x && p.x <= b.max.x && p.z >= b.min.z && p.z <= b.max.z),
      wispSquad: () => null, garden: true, battleGroup: gid, actGround,
    };
    let charger: WispActor | null = null;
    const flock: WispFlock = {
      leadAim: true, windup: WISP.charge.windup,
      chargeFree: () => charger === null, claimCharge: (a) => { charger = a; }, releaseCharge: (a) => { if (charger === a) charger = null; },
    };
    const w1 = new WispActor(3313, host, { x: 4.9, y: iceY, z: 879.1 }, flock, null, bridgePos);
    const w2 = new WispActor(3314, host, { x: 5.1, y: iceY, z: 869.1 }, flock, null, bridgePos);
    const w3 = new WispActor(3315, host, { x: 4.2, y: iceY, z: 871.0 }, flock, null, bridgePos);
    w.sim.add(w1); w.sim.add(w2); w.sim.add(w3);
    setArrivedInAct(w.sim.physics, gid, new Set([3118, 3313, 3314, 3315]));

    const wraithWarnTimes: number[] = [];
    const anyWarnTimes: number[] = [];
    w.sim.events.on('groundTell', (e) => {
      if (e.kind !== 'wispStrike') return;
      anyWarnTimes.push(w.sim.time);
      if (e.ownerId === 3118) wraithWarnTimes.push(w.sim.time);
    });

    w.step(look);
    wraith.notice(w.ctx(), bridgePos, 'hit');
    (wraith as unknown as { seq: string; presence: number; inPictureT: number }).seq = 'hover';
    (wraith as unknown as { presence: number }).presence = 1;
    (wraith as unknown as { inPictureT: number }).inPictureT = 0.5;

    let maxAsksInStep = 0;
    const prevAsks = () =>
      (wraith as unknown as { wallRouter: { asks: number } }).wallRouter.asks +
      [w1, w2, w3].reduce((s, a) => s + (a as unknown as { wallRouter: { asks: number } }).wallRouter.asks, 0);

    for (let i = 0; i < 60 * 60; i++) {
      Object.assign(w.player.pos, bridgePos);
      const camYaw = Math.abs(wraith.pos.y - bridgePos.y) <= 1.5
        ? Math.atan2(wraith.pos.x - bridgePos.x, wraith.pos.z - bridgePos.z)
        : Math.PI;
      const stepIn = {
        ...scriptedInput([], [], [], camYaw),
        aspect: 16 / 9,
        fovDeg: 60,
        cameraPos: { x: bridgePos.x - Math.sin(camYaw) * 3.5, y: bridgePos.y + 2.2, z: bridgePos.z - Math.cos(camYaw) * 3.5 },
      };
      const a0 = prevAsks();
      w.step(stepIn);
      const da = prevAsks() - a0;
      if (da > maxAsksInStep) maxAsksInStep = da;
    }

    let maxWraithGap = 0;
    let prev = 0;
    for (const t of wraithWarnTimes) { if (t - prev > maxWraithGap) maxWraithGap = t - prev; prev = t; }
    if (60 - prev > maxWraithGap) maxWraithGap = 60 - prev;

    const totalAsks = prevAsks();
    const maxRiseProbes = Math.max(wraith.lastRiseProbes, w1.lastRiseProbes, w2.lastRiseProbes, w3.lastRiseProbes);
    console.log(
      `[bridge-rise] 60 s on red bridge crown: wraithWarns=${wraithWarnTimes.length} (first=${wraithWarnTimes[0]?.toFixed(2) ?? '-'}s, maxGap=${maxWraithGap.toFixed(2)}s), ` +
      `totalWarns=${anyWarnTimes.length}, stallRises=${wraith.stallRises}/${w1.stallRises}/${w2.stallRises}/${w3.stallRises}, ` +
      `routeAsks=${totalAsks} (maxStep=${maxAsksInStep}), maxRiseProbes=${maxRiseProbes}`,
    );
    expect(wraithWarnTimes.length, 'wraith warns on the bridge').toBeGreaterThan(0);
    expect(maxWraithGap, 'wraith max gap between warnings <= 9.3 s throughout 60 s').toBeLessThanOrEqual(9.3);
    expect(maxRiseProbes, 'rise-spot search probes <= 400 per step').toBeLessThanOrEqual(400);
  });

  it('rounds the red bridge outcrop on the ice without a stall-rise', { timeout: 120_000 }, () => {
    const level = buildJourney(1), battle = placeGardenGroups(level), groupId = battle.groupId;
    const ground = battle.acts![3].ground!;
    for (const [x, z] of [[12, 878], [11, 877.5], [13, 879], [12, 871]]) {
      const open = z === 871, player = { x, y: 78.9, z };
      const w = setupReal([], { ...player }, level);
      player.y = w.sim.physics.groundHeight(x, z, 82).y;
      w.player.receiveHit = () => NO_HIT;
      setActiveActGround(w.sim.physics, groupId, ground);
      setArrivedInAct(w.sim.physics, groupId, new Set([3118]));
      const pos = { x: 2.64, y: 78.9, z: open ? z : 877.49 };
      const wr = createWraith({ id: 3118, groupId, ground: [...ground], kind: 'ninja', class: 'wisp', pos, yaw: 0 }, level) as WraithActor;
      w.sim.add(wr);
      Object.assign(wr, { seq: 'hover', presence: 1, cooldown: 0 });
      let line = Infinity, south = false, last = 0, gap = 0;
      w.sim.events.on('enemyTelegraph', e => {
        if (e.enemyId === wr.id) { gap = Math.max(gap, w.sim.time - last); last = w.sim.time; }
      });
      for (let i = 0; i < 35 * 60; i++) {
        Object.assign(w.player.pos, player);
        const a = wr.pos, yaw = Math.atan2(a.x - x, a.z - z);
        if (a.x > 3 && a.x < 7 && a.z < 877 - WISP.radius) south = true;
        if (!Number.isFinite(line) && w.sim.physics.lineOfSight({ ...a, y: a.y + WISP.chest }, { x, y: player.y + 1, z })) line = w.sim.time;
        w.step({ ...scriptedInput([], [], [], yaw), aspect: 16 / 9, fovY: Math.PI / 3,
          cameraPos: { x: x - Math.sin(yaw) * 3.5, y: player.y + 2.2, z: z - Math.cos(yaw) * 3.5 } });
      }
      gap = Math.max(gap, w.sim.time - last);
      console.log(`[rock] (${x},${z}) line=${line.toFixed(3)} gap=${gap.toFixed(3)} routes=${wr.wallRouteUses} rises=${wr.stallRises}`);
      expect.soft(line).toBeLessThanOrEqual(5);
      expect.soft(south).toBe(true);
      // A second orbit behind the stone can add another passage to the open-ice cycle.
      expect.soft(gap).toBeLessThanOrEqual(open ? 6.1 : 9.5);
      expect.soft(wr.stallRises).toBe(0);
      expect.soft(wr.wallRouteUses > 0).toBe(!open);
    }
  });

  it('abandons a blind route with the first point sealed between two walls and rises again', () => {
    const ground = [box3(-25, -2, -25, 25, 10, 25)], groupId = 601;
    const level = flatLevel([-1, 1].map((z, i) => ({ id: 900 + i, box: box3(-4, 0, z - 0.4, 4, 4, z + 0.4), material: 'stone' as const })));
    level.battles = [{ groupId, ground, gap: 0.4, acts: [{ ground, company: [3118], mains: [3118] }] }];
    const w = setupReal([], { x: 0, y: 0, z: -6 }, level);
    setActiveActGround(w.sim.physics, groupId, ground);
    setArrivedInAct(w.sim.physics, groupId, new Set([3118]));
    const wr = createWraith({ id: 3118, groupId, ground, kind: 'ninja', class: 'wisp', pos: { x: 0, y: 0, z: 2 }, yaw: 0 }, level) as WraithActor;
    w.sim.add(wr);
    Object.assign(wr, { seq: 'hover', presence: 1, cooldown: 0 });
    Object.assign((wr as unknown as { wallRouter: object }).wallRouter, { route: [{ x: 0, y: 0, z: 0 }], goal: { ...w.player.pos } });
    w.run(3, scriptedInput([], [], [], 0));
    expect(wr.stallRises).toBe(0);
    w.run(1, scriptedInput([], [], [], 0));
    expect(wr.stallRises).toBe(1);
  });

  it('unstandable spire 6 m above terrain: 0 wayOnFoot asks, 0 false rises, bounded probes <= 400', { timeout: 60_000 }, () => {
    const GROUND = [box3(-25, -2, -25, 25, 10, 25)];
    const base = flatLevel([{ id: 9901, box: box3(-0.4, 0, -0.4, 0.4, 6.0, 0.4), material: 'stone', tag: 'spire' }]);
    const battle: Battle = { groupId: 601, gap: 0.4, ground: GROUND, acts: [{ ground: GROUND, members: [3118] }] } as unknown as Battle;
    const level: Level = { ...base, battles: [battle] };
    const spireTop = { x: 0, y: 6.0, z: 0 };
    const look = scriptedInput([], [], [], 0);
    const w = setupReal([], { ...spireTop }, level, 0);
    setActiveActGround(w.sim.physics, 601, GROUND);
    const sp: EnemySpawn = {
      id: 3118, kind: 'ninja', class: 'wisp', pos: { x: 0, y: 0, z: 5 }, yaw: Math.PI,
      groupId: 601, ground: GROUND, patrol: [{ x: 0, y: 0, z: 5 }],
    };
    const wraith = createWraith(sp, level) as WraithActor;
    w.sim.add(wraith);
    setArrivedInAct(w.sim.physics, 601, new Set([3118]));
    w.step(look);
    wraith.notice(w.ctx(), spireTop, 'hit');
    (wraith as unknown as { seq: string; presence: number; inPictureT: number }).seq = 'hover';
    (wraith as unknown as { presence: number }).presence = 1;
    (wraith as unknown as { inPictureT: number }).inPictureT = 0.5;
    for (let i = 0; i < 15 * 60; i++) {
      Object.assign(w.player.pos, spireTop);
      w.step(look);
    }
    const asks = (wraith as unknown as { wallRouter: { asks: number } }).wallRouter.asks;
    console.log(`[bridge-rise spire-6m] 15 s: wayOnFootAsks=${asks}, stallRises=${wraith.stallRises}, lastRiseProbes=${wraith.lastRiseProbes}`);
    expect(asks, '0 wayOnFoot asks when off-floor').toBe(0);
    expect(wraith.stallRises, '0 false rises when no valid spot exists at his level').toBe(0);
    expect(wraith.lastRiseProbes, 'rise-spot search probes <= 400').toBeLessThanOrEqual(400);
  });
});
