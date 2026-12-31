// WINTER LOW WALL CURE TESTS (Lead 742441a1 / e4be6b09):
// 1. Control (no wall): warns in ~1.15 s, wallRouteUses === 0.
// 2. East face (player at x = -23.8, z = -5; wraith + 2 wisps at x = -25.6): wraith and wisps route via wayOnFoot
//    through the z = 0 gate and warn promptly.
// 3. West face (reversed) & at the gate (z = 0): warns promptly from both faces and at the gate.
// 4. Non-act battle (no `acts`): wallRouteUses === 0.
// 5. Cost (7 blocked ghosts): counts physics calls (groundHeight + isFree) and worst step ms.
import { describe, expect, it } from 'vitest';
import type { Battle, EnemySpawn, Level, Solid } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, type Vec3 } from '../../core/math';
import { GRID } from '../bandit/groundPath';
import { flatLevel, setupReal } from '../enemies/testkit';
import { footPlanner } from '../enemies/wayHome';
import { NO_HIT } from '../shared/damage';
import { newWayAsker, wayOnFoot } from '../shared/wayOnFoot';
import { createWraith, WISP, WispActor, type WispFlock, type WispHost, type WraithActor } from './index';

const GROUND = [box3(-45, -2, -28, -5, 10, 28)];

function lowWallLevel(withWall: boolean, withActs = true): Level {
  const solids: Solid[] = withWall
    ? [
        { id: 9601, box: box3(-24.85, 0, -13.2, -24.35, 2.2, -1.2), material: 'stone', tag: 'winter-low-wall' },
        { id: 9602, box: box3(-24.85, 0, 1.2, -24.35, 2.2, 13.2), material: 'stone', tag: 'winter-low-wall' },
      ]
    : [];
  const base = flatLevel(solids);
  const battle: Battle = {
    groupId: 601,
    gap: 0.4,
    ground: GROUND,
    ...(withActs ? { acts: [{ ground: GROUND, members: [3118, 3313, 3314] }] } : {}),
  } as unknown as Battle;
  return { ...base, battles: [battle] };
}

function runScene(opts: {
  withWall: boolean;
  withActs?: boolean;
  playerAt: Vec3;
  playerYaw: number;
  ghostX: number;
  secs: number;
  extraWisps?: number;
}) {
  const withActs = opts.withActs ?? true;
  const level = lowWallLevel(opts.withWall, withActs);
  const look = scriptedInput([], [], [], opts.playerYaw);
  const w = setupReal([], { ...opts.playerAt }, level, opts.playerYaw);

  const wraithSpawn: EnemySpawn = {
    id: 3118, kind: 'ninja', class: 'wisp', pos: { x: opts.ghostX, y: 0, z: opts.playerAt.z }, yaw: -opts.playerYaw,
    groupId: 601, ground: GROUND, patrol: [{ x: opts.ghostX, y: 0, z: opts.playerAt.z }, { x: -20.0, y: 0, z: 0 }],
  };
  const wraith = createWraith(wraithSpawn, level) as WraithActor;
  w.sim.add(wraith);

  const host: WispHost = {
    id: 601, alive: () => true, wispQuiet: () => false, plannedCuts: () => [],
    wispInCourt: (p) => p.x >= -45 && p.x <= -5 && p.z >= -28 && p.z <= 28,
    wispSquad: () => null, garden: true, battleGroup: withActs ? 601 : undefined, actGround: GROUND,
  };
  let charger: WispActor | null = null;
  const flock: WispFlock = {
    leadAim: true,
    windup: WISP.charge.windup,
    chargeFree: () => charger === null,
    claimCharge: (a) => { charger = a; },
    releaseCharge: (a) => { if (charger === a) charger = null; },
  };
  const wisps: WispActor[] = [
    new WispActor(3313, host, { x: opts.ghostX, y: 0, z: opts.playerAt.z - 1 }, flock, null, opts.playerAt),
    new WispActor(3314, host, { x: opts.ghostX, y: 0, z: opts.playerAt.z + 1 }, flock, null, opts.playerAt),
  ];
  for (let k = 0; k < (opts.extraWisps ?? 0); k++) {
    wisps.push(new WispActor(3315 + k, host, { x: opts.ghostX, y: 0, z: opts.playerAt.z - 2 - k * 0.8 }, flock, null, opts.playerAt));
  }
  for (const a of wisps) w.sim.add(a);

  let warnings = 0, firstWarnAt = Infinity;
  const byOwner: Record<number, number> = { 3118: 0, 3313: 0, 3314: 0 };
  const firstWarnByOwner: Record<number, number> = {};
  const firstRouteByOwner: Record<number, number> = {};
  w.sim.events.on('groundTell', (e) => {
    if (e.kind === 'wispStrike') {
      warnings++;
      byOwner[e.ownerId] = (byOwner[e.ownerId] ?? 0) + 1;
      if (firstWarnByOwner[e.ownerId] === undefined) firstWarnByOwner[e.ownerId] = w.sim.time;
      if (firstWarnAt === Infinity) firstWarnAt = w.sim.time;
    }
  });

  // Instrument physics queries: track peak (one-time GroundPlanner build) and p99 per-step calls
  let physCalls = 0, totalPhys = 0, maxPhysCalls = 0, maxMs = 0;
  const perStepPhys: number[] = [];
  const origG = w.sim.physics.groundHeight.bind(w.sim.physics);
  const origF = w.sim.physics.isFree.bind(w.sim.physics);
  const origL = w.sim.physics.lineOfSight.bind(w.sim.physics);
  w.sim.physics.groundHeight = (...a: Parameters<typeof origG>) => { physCalls++; return origG(...a); };
  w.sim.physics.isFree = (...a: Parameters<typeof origF>) => { physCalls++; return origF(...a); };
  w.sim.physics.lineOfSight = (...a: Parameters<typeof origL>) => { physCalls++; return origL(...a); };

  w.step(look);
  wraith.notice(w.ctx(), { ...opts.playerAt }, 'sight');
  // Match a risen battle wraith (wraith.ts:566 sets inPictureT = WRAITH.inPictureBeforeWarn on rise)
  (wraith as unknown as { seq: string; presence: number; inPictureT: number }).seq = 'hover';
  (wraith as unknown as { presence: number }).presence = 1;
  (wraith as unknown as { inPictureT: number }).inPictureT = 0.5;

  // Keep fixture player alive so multiple ghosts & reds can complete their routes
  w.player.receiveHit = () => NO_HIT;
  for (let i = 0; i < opts.secs * 60; i++) {
    // Turn camera toward the wraith once she clears the wall onto the player's side
    const sameSide = (wraith.pos.x > -24.6) === (w.player.pos.x > -24.6);
    const camYaw = sameSide ? Math.atan2(wraith.pos.x - w.player.pos.x, wraith.pos.z - w.player.pos.z) : opts.playerYaw;
    const stepIn = scriptedInput([], [], [], camYaw);
    // The yaw above tracks from the player, not scriptedInput's default world origin.
    stepIn.cameraPos = { ...w.player.pos, y: w.player.pos.y + 1.5 };
    physCalls = 0;
    const t0 = performance.now();
    w.step(stepIn);
    const dt = performance.now() - t0;
    if (i >= 5 && dt > maxMs) maxMs = dt;
    if (physCalls > maxPhysCalls) maxPhysCalls = physCalls;
    totalPhys += physCalls;
    perStepPhys.push(physCalls);
    if (wraith.wallRouteUses > 0 && firstRouteByOwner[wraith.id] === undefined) firstRouteByOwner[wraith.id] = w.sim.time;
    for (const a of wisps) if (a.wallRouteUses > 0 && firstRouteByOwner[a.id] === undefined) firstRouteByOwner[a.id] = w.sim.time;
  }
  perStepPhys.sort((a, b) => a - b);
  const p99Phys = perStepPhys[Math.floor(perStepPhys.length * 0.99)] ?? 0;
  const routeUses = wraith.wallRouteUses + wisps.reduce((s, a) => s + a.wallRouteUses, 0);
  return { warnings, firstWarnAt, byOwner, firstWarnByOwner, firstRouteByOwner, routeUses, totalPhys, maxPhysCalls, p99Phys, maxMs, wraith, wisps };
}

describe('winter low wall cure via shared ground planner (Lead e4be6b09)', () => {
  it('control (no wall): warns in ~1.15 s and wallRouteUses stays 0', { timeout: 30_000 }, () => {
    const r = runScene({ withWall: false, playerAt: { x: -23.8, y: 0, z: -5 }, playerYaw: -Math.PI / 2, ghostX: -25.6, secs: 8 });
    console.log(`[low-wall control] warnings=${r.warnings} firstWarnAt=${r.firstWarnAt.toFixed(2)}s routeUses=${r.routeUses}`);
    expect(r.warnings).toBeGreaterThan(0);
    expect(r.firstWarnAt).toBeLessThanOrEqual(3.0);
    expect(r.routeUses, 'never asks ground planner on open ground').toBe(0);
  });

  it('east face (with 2.2 m wall + gate at z = 0): wraith and wisps route through gate and warn promptly', { timeout: 60_000 }, () => {
    const r = runScene({ withWall: true, playerAt: { x: -23.8, y: 0, z: -5 }, playerYaw: -Math.PI / 2, ghostX: -25.6, secs: 15 });
    console.log(`[low-wall east] warnings=${r.warnings} byOwner=${JSON.stringify(r.byOwner)} firstWarnAt=${r.firstWarnAt.toFixed(2)}s routeUses=${r.routeUses} maxPhys=${r.maxPhysCalls} maxMs=${r.maxMs.toFixed(2)}`);
    expect(r.byOwner[3118], 'wraith warns after routing through gate').toBeGreaterThan(0);
    expect(r.byOwner[3313] + r.byOwner[3314], 'wisps warn after routing through gate').toBeGreaterThan(0);
    expect(r.firstWarnAt, 'first warning arrives promptly').toBeLessThanOrEqual(6.0);
    expect(r.wraith.stallRises + r.wisps.reduce((s, a) => s + a.stallRises, 0), 'low wall uses route, 0 stall rises').toBe(0);
  });

  it('west face (reversed) & at the gate (z = 0): warns promptly from both', { timeout: 60_000 }, () => {
    const west = runScene({ withWall: true, playerAt: { x: -25.6, y: 0, z: -5 }, playerYaw: Math.PI / 2, ghostX: -23.8, secs: 15 });
    const gate = runScene({ withWall: true, playerAt: { x: -23.8, y: 0, z: 0 }, playerYaw: -Math.PI / 2, ghostX: -25.6, secs: 8 });
    console.log(`[low-wall west] warnings=${west.warnings} firstWarnAt=${west.firstWarnAt.toFixed(2)}s routeUses=${west.routeUses}`);
    console.log(`[low-wall gate] warnings=${gate.warnings} firstWarnAt=${gate.firstWarnAt.toFixed(2)}s routeUses=${gate.routeUses}`);
    expect(west.warnings).toBeGreaterThan(0);
    expect(west.firstWarnAt).toBeLessThanOrEqual(6.0);
    expect(gate.warnings).toBeGreaterThan(0);
    expect(gate.firstWarnAt).toBeLessThanOrEqual(3.0);
  });

  it('non-act battle (Hollow Ronin / open court): wallRouteUses stays 0', { timeout: 30_000 }, () => {
    const r = runScene({ withWall: true, withActs: false, playerAt: { x: -23.8, y: 0, z: -5 }, playerYaw: -Math.PI / 2, ghostX: -25.6, secs: 6 });
    console.log(`[low-wall non-act] routeUses=${r.routeUses}`);
    expect(r.routeUses, 'non-act fights never invoke wallRouter').toBe(0);
  });

  it('open ground (clear sight): zero extra physics calls (acts vs no-acts exact equal)', { timeout: 30_000 }, () => {
    const noActs = runScene({ withWall: false, withActs: false, playerAt: { x: -23.8, y: 0, z: -5 }, playerYaw: -Math.PI / 2, ghostX: -25.6, secs: 5 });
    const withActs = runScene({ withWall: false, withActs: true, playerAt: { x: -23.8, y: 0, z: -5 }, playerYaw: -Math.PI / 2, ghostX: -25.6, secs: 5 });
    console.log(`[low-wall open-ground] noActs totalPhys=${noActs.totalPhys} | withActs totalPhys=${withActs.totalPhys} (routeUses=${withActs.routeUses})`);
    expect(withActs.routeUses).toBe(0);
    expect(withActs.totalPhys, 'exact equal physics calls on open ground with clear sight').toBe(noActs.totalPhys);
  });

  it('cost & per-ghost timing: 7 ghosts blocked simultaneously — route/warning times for each and bounded physics delta', { timeout: 60_000 }, () => {
    const before = runScene({ withWall: true, withActs: false, playerAt: { x: -23.8, y: 0, z: -5 }, playerYaw: -Math.PI / 2, ghostX: -25.6, secs: 12, extraWisps: 4 });
    const after = runScene({ withWall: true, withActs: true, playerAt: { x: -23.8, y: 0, z: -5 }, playerYaw: -Math.PI / 2, ghostX: -25.6, secs: 12, extraWisps: 4 });
    const ids = [3118, 3313, 3314, 3315, 3316, 3317, 3318];
    const perGhost = ids.map((id) => `#${id}(route=${after.firstRouteByOwner[id]?.toFixed(2) ?? '-'}s,warn=${after.firstWarnByOwner[id]?.toFixed(2) ?? '-'}s)`).join(' ');
    const routed = ids.filter((id) => after.firstRouteByOwner[id] !== undefined);
    const maxRouteAt = routed.length ? Math.max(...routed.map((id) => after.firstRouteByOwner[id]!)) : Infinity;
    console.log(
      `[low-wall 7-ghosts] BEFORE: peakPhys=${before.maxPhysCalls} p99Phys=${before.p99Phys} maxMs=${before.maxMs.toFixed(2)} | ` +
      `AFTER: warnings=${after.warnings} firstWarnAt=${after.firstWarnAt.toFixed(2)}s routed=${routed.length}/7 maxRouteAt=${maxRouteAt.toFixed(2)}s peakPhys=${after.maxPhysCalls} p99Phys=${after.p99Phys} maxMs=${after.maxMs.toFixed(2)}`,
    );
    console.log(`[low-wall 7-ghosts-each] ${perGhost}`);
    expect(after.warnings).toBeGreaterThan(0);
    expect(routed.length, 'at least 6 of 7 blocked ghosts obtain a route without starving').toBeGreaterThanOrEqual(6);
    expect(after.maxPhysCalls - before.maxPhysCalls, 'worst-step physics delta vs today stays bounded').toBeLessThanOrEqual(1500);
  });

  it('contention: 12 reds + 7 ghosts asking footPlanner at once — no red route arrives > 0.25 s later than without ghosts', { timeout: 90_000 }, () => {
    const runPlanners = (withGhosts: boolean) => {
      const level = lowWallLevel(true, true);
      const look = scriptedInput([], [], [], -Math.PI / 2);
      const playerAt = { x: -23.8, y: 0, z: -5 };
      const w = setupReal([], { ...playerAt }, level, -Math.PI / 2);
      w.player.receiveHit = () => NO_HIT;
      if (withGhosts) {
        const wraith = createWraith({
          id: 3118, kind: 'ninja', class: 'wisp', pos: { x: -25.6, y: 0, z: -5 }, yaw: Math.PI / 2,
          groupId: 601, ground: GROUND, patrol: [{ x: -25.6, y: 0, z: -5 }],
        }, level) as WraithActor;
        w.sim.add(wraith);
        const host: WispHost = {
          id: 601, alive: () => true, wispQuiet: () => false, plannedCuts: () => [],
          wispInCourt: (p) => p.x >= -45 && p.x <= -5 && p.z >= -28 && p.z <= 28,
          wispSquad: () => null, garden: true, battleGroup: 601, actGround: GROUND,
        };
        let charger: WispActor | null = null;
        const flock: WispFlock = {
          leadAim: true, windup: WISP.charge.windup,
          chargeFree: () => charger === null, claimCharge: (a) => { charger = a; }, releaseCharge: (a) => { if (charger === a) charger = null; },
        };
        for (let k = 0; k < 6; k++) w.sim.add(new WispActor(3313 + k, host, { x: -25.6, y: 0, z: -7 + k * 0.8 }, flock, null, playerAt));
        wraith.notice(w.ctx(), playerAt, 'hit');
        (wraith as unknown as { seq: string; presence: number; inPictureT: number }).seq = 'hover';
        (wraith as unknown as { presence: number }).presence = 1;
        (wraith as unknown as { inPictureT: number }).inPictureT = 0.5;
      }
      // 12 independent red footPlanner askers starting behind the wall at the exact same moment the 7 ghosts become blocked
      const reds = Array.from({ length: 12 }, (_, k) => ({
        pos: { x: -27.5 - (k % 3) * 1.2, y: 0, z: -8 + Math.floor(k / 3) * 1.8 },
        planner: footPlanner(w.sim.physics),
        asker: newWayAsker(),
        gotAt: -1,
      }));
      for (let i = 0; i < 6 * 60; i++) {
        w.step(look);
        if (w.sim.time >= 0.5) {
          for (const r of reds) {
            if (r.gotAt >= 0) continue;
            const res = wayOnFoot(r.asker, r.planner, r.pos, playerAt, w.sim.time, GRID.stairRise + 0.1);
            if (typeof res !== 'string' && res.length > 0) r.gotAt = w.sim.time;
          }
        }
      }
      return reds.map((r) => r.gotAt);
    };
    const base = runPlanners(false);
    const withG = runPlanners(true);
    let maxLate = 0, solved = 0;
    for (let k = 0; k < 12; k++) {
      if (base[k] >= 0 && withG[k] >= 0) {
        solved++;
        if (withG[k] - base[k] > maxLate) maxLate = withG[k] - base[k];
      }
    }
    console.log(`[low-wall contention] 12 red planners + 7 ghosts: solved=${solved}/12, maxRedLate=${maxLate.toFixed(3)}s`);
    expect(solved, 'all 12 reds get routes both with and without 7 ghosts').toBe(12);
    expect(maxLate, 'no red route arrives > 0.25 s later with 7 ghosts asking alongside').toBeLessThanOrEqual(0.25);
  });

  it('player 4.8 m up on a balcony with ghosts below: 0 wayOnFoot asks in 30 s (Lead 4fbc192c)', { timeout: 60_000 }, () => {
    const base = flatLevel([
      { id: 9701, box: box3(-26, 0, -8, -22, 4.8, -2), material: 'wood', tag: 'pagoda-balcony' },
    ]);
    const battle: Battle = { groupId: 601, gap: 0.4, ground: GROUND, acts: [{ ground: GROUND, members: [3118, 3313] }] } as unknown as Battle;
    const level: Level = { ...base, battles: [battle] };
    const look = scriptedInput([], [], [], -Math.PI / 2);
    const playerAt = { x: -23.8, y: 4.8, z: -5 };
    const w = setupReal([], { ...playerAt }, level, -Math.PI / 2);
    const wraith = createWraith({
      id: 3118, kind: 'ninja', class: 'wisp', pos: { x: -27.5, y: 0, z: -5 }, yaw: Math.PI / 2,
      groupId: 601, ground: GROUND, patrol: [{ x: -27.5, y: 0, z: -5 }],
    }, level) as WraithActor;
    w.sim.add(wraith);
    const host: WispHost = {
      id: 601, alive: () => true, wispQuiet: () => false, plannedCuts: () => [],
      wispInCourt: (p) => p.x >= -45 && p.x <= -5 && p.z >= -28 && p.z <= 28,
      wispSquad: () => null, garden: true, battleGroup: 601, actGround: GROUND,
    };
    let charger: WispActor | null = null;
    const flock: WispFlock = {
      leadAim: true, windup: WISP.charge.windup,
      chargeFree: () => charger === null, claimCharge: (a) => { charger = a; }, releaseCharge: (a) => { if (charger === a) charger = null; },
    };
    const wisp = new WispActor(3313, host, { x: -27.5, y: 0, z: -6 }, flock, null, playerAt);
    w.sim.add(wisp);
    w.step(look);
    wraith.notice(w.ctx(), playerAt, 'hit');
    (wraith as unknown as { seq: string; presence: number; inPictureT: number }).seq = 'hover';
    (wraith as unknown as { presence: number }).presence = 1;
    (wraith as unknown as { inPictureT: number }).inPictureT = 0.5;
    for (let i = 0; i < 30 * 60; i++) {
      Object.assign(w.player.pos, playerAt);
      w.step(look);
    }
    const wrAsks = (wraith as unknown as { wallRouter: { asks: number } }).wallRouter.asks;
    const wiAsks = (wisp as unknown as { wallRouter: { asks: number } }).wallRouter.asks;
    console.log(`[low-wall balcony-4.8m] 30 s: wraithAsks=${wrAsks}, wispAsks=${wiAsks}`);
    expect(wrAsks + wiAsks, '0 wayOnFoot asks when player is 4.8 m above ghost floor').toBe(0);
  });

  it('sealed wall with no way round at all: exponential backoff (2->4->8->16 s) caps attempts at <= 6 in 30 s', { timeout: 60_000 }, () => {
    // Fully enclosed room around the player at (-22, 0, -5): no gate, no open end
    const base = flatLevel([
      { id: 9801, box: box3(-24.85, 0, -10, -24.35, 3.0, 0), material: 'stone', tag: 'sealed' },
      { id: 9802, box: box3(-19.65, 0, -10, -19.15, 3.0, 0), material: 'stone', tag: 'sealed' },
      { id: 9803, box: box3(-24.85, 0, -10.5, -19.15, 3.0, -10), material: 'stone', tag: 'sealed' },
      { id: 9804, box: box3(-24.85, 0, 0, -19.15, 3.0, 0.5), material: 'stone', tag: 'sealed' },
    ]);
    const battle: Battle = { groupId: 601, gap: 0.4, ground: GROUND, acts: [{ ground: GROUND, members: [3118] }] } as unknown as Battle;
    const level: Level = { ...base, battles: [battle] };
    const look = scriptedInput([], [], [], -Math.PI / 2);
    const playerAt = { x: -22.0, y: 0, z: -5 };
    const w = setupReal([], { ...playerAt }, level, -Math.PI / 2);
    const wraith = createWraith({
      id: 3118, kind: 'ninja', class: 'wisp', pos: { x: -25.8, y: 0, z: -5 }, yaw: Math.PI / 2,
      groupId: 601, ground: GROUND, patrol: [{ x: -25.8, y: 0, z: -5 }],
    }, level) as WraithActor;
    w.sim.add(wraith);
    w.step(look);
    wraith.notice(w.ctx(), playerAt, 'hit');
    (wraith as unknown as { seq: string; presence: number; inPictureT: number }).seq = 'hover';
    (wraith as unknown as { presence: number }).presence = 1;
    (wraith as unknown as { inPictureT: number }).inPictureT = 0.5;
    for (let i = 0; i < 30 * 60; i++) {
      Object.assign(w.player.pos, playerAt);
      w.step(look);
    }
    const attempts = (wraith as unknown as { wallRouter: { attempts: number } }).wallRouter.attempts;
    const asks = (wraith as unknown as { wallRouter: { asks: number } }).wallRouter.asks;
    console.log(`[low-wall sealed-30s] attempts=${attempts}, totalAsks=${asks}`);
    expect(attempts, 'exponential backoff keeps search attempts <= 6 in 30 s').toBeLessThanOrEqual(6);
    expect(attempts, 'at least 1 search attempted before backing off').toBeGreaterThanOrEqual(1);
  });
});
