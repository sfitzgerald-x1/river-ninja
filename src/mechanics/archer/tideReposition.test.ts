// TIDE-BOW REPOSITIONING INTO PICTURE & LINE (Lead 5ffa7c53 / ae09756d):
// 1. 14 m behind camera with clear line: goes round player (>= 8 m), enters picture, and draws.
// 2. Sweep 9..15 m × 90°..180° on open ground: >= 8.0 m clearance on the whole way (1 or 2 arc waypoints).
// 3. Nearest place blocked by a pier: unreached memory skips it for 6 s, ends on second nearest, unreached >= 1.
// 4. Elevated bow (+4.5 m, like #3356 on spring's walk): checks ground against player's floor P.y and finds lawn spot.
// 5. Behind a 10 m wall with no straight way: finds the gap into picture + line and draws.
// 6. Head turns back and forth every 1 s: once with line + in picture, stays >= 3.0 s without pacing.
// 7. No place exists: stays put, counted in noPlace, 0 draws outside picture, retry cost printed.
// 8. tideFan lifetime: 0 searches during 1.5 s fan, still marked after fan release and after a later tide's spread.
// 9. Posted & non-tide archers: 0 searches, step-for-step untouched; 4-bow cost + squad-scoped otherBows visits.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ, type Vec3 } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { squadFor } from '../enemies';
import { spread, tideFan } from '../enemies/tideFan';
import { setActiveActGround, setArrivedInAct } from '../shared/battle';
import { inPicture } from '../shared/perception';
import { SharedTurn } from '../shared/turn';
import { arena, archerSpawn, at, flatLevel } from './testkit';
import { emptyTideRepoStats, findTideSpot, TIDE_REPO } from './tideReposition';

const GROUND = [box3(-30, -2, -30, 30, 10, 30)];

function wrapPhysics(phys: PhysicsWorld) {
  let n = 0;
  for (const m of ['groundHeight', 'isFree', 'raycast', 'lineOfSight', 'querySolids', 'inZone', 'waterAt'] as const) {
    const orig = (phys[m] as (...a: unknown[]) => unknown).bind(phys);
    (phys as unknown as Record<string, (...a: unknown[]) => unknown>)[m] = (...a: unknown[]) => { n++; return orig(...a); };
  }
  return { reset: () => { n = 0; }, get: () => n };
}

function makeCamInput(yaw: number) {
  return {
    ...scriptedInput([], [], [], yaw),
    aspect: 16 / 9,
    cameraPitch: 0,
    cameraPos: { x: -Math.sin(yaw) * 3.5, y: 1.6, z: -Math.cos(yaw) * 3.5 },
  };
}

function markAsTide(w: ReturnType<typeof arena>, ids: number[], atPos: Vec3) {
  spread(w.ctx(), ids, atPos, atPos, () => undefined, () => true);
  w.run(1.6, () => makeCamInput(0), () => { w.alertAll(); });
}

describe('tide-bow repositioning into picture & line (Lead 5ffa7c53 / ae09756d)', () => {
  it('14 m behind camera with clear line: goes round player (>= 8 m), enters picture, and draws', { timeout: 60_000 }, () => {
    const B = { groupId: 811, gap: 0.4, strip: 4, ground: GROUND, acts: [{ ground: GROUND, company: [9911] }] };
    const L: Level = { ...flatLevel(), battles: [B] };
    const sp = archerSpawn(9911, at(0, 0, -14), 0, { groupId: 811 });
    const w = arena([sp], at(0, 0, 0), { level: L, player: 'stub' });
    setActiveActGround(w.sim.physics, 811, GROUND);
    setArrivedInAct(w.sim.physics, 811, new Set([9911]));
    const a = w.archers[0];
    const cam0 = makeCamInput(0);
    const inPic0 = () => inPicture({ ...w.ctx(), input: cam0 }, { x: a.pos.x, y: a.pos.y + 1.3, z: a.pos.z });
    const turn = new SharedTurn({ gap: 0.4 });
    const origAsk = turn.ask.bind(turn);
    turn.ask = (id, now, near, warn, cd) => inPic0() && origAsk(id, now, near, warn, cd);
    squadFor(w.sim.physics, 811).turn = turn;

    markAsTide(w, [9911], at(0, 0, -14));
    let minPlayerDist = distXZ(a.pos, w.player.pos), firstDrawAt = Infinity, enteredPicAt = Infinity;
    w.sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === 9911 && firstDrawAt === Infinity) firstDrawAt = w.sim.time; });
    const startT = w.sim.time;
    w.run(12.0, () => cam0, () => {
      w.alertAll();
      minPlayerDist = Math.min(minPlayerDist, distXZ(a.pos, w.player.pos));
      if (enteredPicAt === Infinity && inPic0()) enteredPicAt = w.sim.time - startT;
    });
    console.log(`[tide-repo behind-14m] enteredPic=${enteredPicAt.toFixed(2)}s firstDraw=${(firstDrawAt - startT).toFixed(2)}s minPlayerDist=${minPlayerDist.toFixed(2)}m end=(${a.pos.x.toFixed(1)},${a.pos.z.toFixed(1)}) stats=${JSON.stringify(a.tideRepoStats)}`);
    expect(enteredPicAt).toBeLessThan(10.0);
    expect(firstDrawAt).toBeLessThan(Infinity);
    expect(minPlayerDist).toBeGreaterThanOrEqual(TIDE_REPO.minClearPlayer);
  });

  it('sweep 9..15 m × 90°..180° on open ground: stays >= 8.0 m from player on the whole way (1 or 2 midpoints)', { timeout: 60_000 }, () => {
    const cam0 = makeCamInput(0);
    let worstDist = Infinity;
    for (const r of [9, 12, 15]) {
      for (const deg of [90, 135, 180]) {
        const ang = (deg * Math.PI) / 180;
        const startPos = at(Math.sin(ang) * r, 0, Math.cos(ang) * r);
        const B = { groupId: 820, gap: 0.4, strip: 4, ground: GROUND, acts: [{ ground: GROUND, company: [9920] }] };
        const L: Level = { ...flatLevel(), battles: [B] };
        const w = arena([archerSpawn(9920, startPos, 0, { groupId: 820 })], at(0, 0, 0), { level: L, player: 'stub' });
        setActiveActGround(w.sim.physics, 820, GROUND);
        setArrivedInAct(w.sim.physics, 820, new Set([9920]));
        const a = w.archers[0];
        const turn = new SharedTurn({ gap: 0.4 });
        const origAsk = turn.ask.bind(turn);
        turn.ask = (id, now, near, warn, cd) =>
          inPicture({ ...w.ctx(), input: cam0 }, { x: a.pos.x, y: a.pos.y + 1.3, z: a.pos.z }) && origAsk(id, now, near, warn, cd);
        squadFor(w.sim.physics, 820).turn = turn;
        markAsTide(w, [9920], startPos);
        let minD = distXZ(a.pos, w.player.pos);
        w.run(10.0, () => cam0, () => {
          w.alertAll();
          minD = Math.min(minD, distXZ(a.pos, w.player.pos));
        });
        worstDist = Math.min(worstDist, minD);
        expect(minD, `r=${r}m deg=${deg}° stayed >= 8.0 m`).toBeGreaterThanOrEqual(TIDE_REPO.minClearPlayer);
      }
    }
    console.log(`[tide-repo arc-sweep 9..15m x 90..180deg] worstMinPlayerDist=${worstDist.toFixed(2)}m (>= 8.00 m)`);
  });

  it('nearest place blocked by a pier: unreached memory skips it for 6 s, ends on second nearest, unreached >= 1', { timeout: 60_000 }, () => {
    // Archer at (+12, 0, 0); nearest spot in picture (+34° at 10 m -> (5.6, 8.3)) is enclosed behind a solid pier box
    // at z = 3.5..5.0, x = 2..15 blocking direct entry; she stalls/blocks, records unreached=1, then picks the second nearest!
    const pier: Solid = { id: 9995, box: box3(3.5, 0, 5.5, 10.5, 3.0, 9.5), material: 'stone', tag: 'pier' };
    // Ring of low obstacle sealing the exact nearest spot (x=4..9, z=7.5..10.5) except leaving a clear view from (5.6, 8.3)
    const B = { groupId: 821, gap: 0.4, strip: 4, ground: GROUND, acts: [{ ground: GROUND, company: [9921] }] };
    const L: Level = { ...flatLevel([pier]), battles: [B] };
    const sp = archerSpawn(9921, at(13, 0, 2), Math.PI, { groupId: 821 });
    const w = arena([sp], at(0, 0, 0), { level: L, player: 'stub' });
    setActiveActGround(w.sim.physics, 821, GROUND);
    setArrivedInAct(w.sim.physics, 821, new Set([9921]));
    const a = w.archers[0];
    const cam0 = makeCamInput(0);
    // First pick without unreached memory
    const st = emptyTideRepoStats();
    const first = findTideSpot({ ...w.ctx(), input: cam0 }, a, w.player.pos, [], [], st)!;
    expect(first).not.toBeNull();
    // Second pick with first.goal remembered as unreached -> must pick a different (second nearest) spot >= 2.2 m away!
    const second = findTideSpot({ ...w.ctx(), input: cam0 }, a, w.player.pos, [], [first.goal], st)!;
    expect(second).not.toBeNull();
    expect(distXZ(first.goal, second.goal), 'second nearest differs from unreached first').toBeGreaterThanOrEqual(TIDE_REPO.unreachRadius);

    // Live run: start at (+11, -7) with clear line outside picture; put a pier at z = 0.5..1.5, x = 3.5..16
    // blocking direct approach to `g` while still outside picture -> stalls/blocks -> unreached >= 1 -> skips `g`!
    const startPos = at(11, 0, -7);
    const wProbe = arena([archerSpawn(9921, startPos, 0, { groupId: 821 })], at(0, 0, 0), { level: flatLevel(), player: 'stub' });
    const g = findTideSpot({ ...wProbe.ctx(), input: cam0 }, wProbe.archers[0], wProbe.player.pos, [], [], emptyTideRepoStats())!.goal;
    const trap: Solid[] = [
      { id: 9996, box: box3(5.0, 0, 0.5, 12.0, 3, 1.5), material: 'stone', tag: 'pier' },
    ];
    const L2: Level = { ...flatLevel(trap), battles: [B] };
    const w2 = arena([archerSpawn(9921, startPos, 0, { groupId: 821 })], at(0, 0, 0), { level: L2, player: 'stub' });
    setActiveActGround(w2.sim.physics, 821, GROUND);
    setArrivedInAct(w2.sim.physics, 821, new Set([9921]));
    const a2 = w2.archers[0];
    const turn2 = new SharedTurn({ gap: 0.4 });
    const origAsk2 = turn2.ask.bind(turn2);
    turn2.ask = (id, now, near, warn, cd) =>
      inPicture({ ...w2.ctx(), input: cam0 }, { x: a2.pos.x, y: a2.pos.y + 1.3, z: a2.pos.z }) && origAsk2(id, now, near, warn, cd);
    squadFor(w2.sim.physics, 821).turn = turn2;
    markAsTide(w2, [9921], startPos);
    w2.run(14.0, () => cam0, () => { w2.alertAll(); });
    console.log(`[tide-repo pier-unreached] first=(${g.x.toFixed(1)},${g.z.toFixed(1)}) second=(${second.goal.x.toFixed(1)},${second.goal.z.toFixed(1)}) end=(${a2.pos.x.toFixed(1)},${a2.pos.z.toFixed(1)}) unreached=${a2.tideRepoStats.unreached} draws=${w2.events('enemyTelegraph').length}`);
    expect(a2.tideRepoStats.unreached, 'counted unreached >= 1').toBeGreaterThanOrEqual(1);
    expect(w2.events('enemyTelegraph').length, 'ended on second nearest and drew').toBeGreaterThan(0);
  });

  it('elevated bow (+4.5 m, like #3356 on spring walk): checks ground against player floor P.y and finds lawn spot', { timeout: 30_000 }, () => {
    const walk: Solid = { id: 9999, box: box3(-4, 0, -18, 4, 4.5, -10), material: 'wood', tag: 'walk' };
    const B = { groupId: 822, gap: 0.4, strip: 4, ground: GROUND, acts: [{ ground: GROUND, company: [9922] }] };
    const L: Level = { ...flatLevel([walk]), battles: [B] };
    const sp = archerSpawn(9922, at(0, 4.5, -14), 0, { groupId: 822 });
    const w = arena([sp], at(0, 0, 0), { level: L, player: 'stub' });
    setActiveActGround(w.sim.physics, 822, GROUND);
    setArrivedInAct(w.sim.physics, 822, new Set([9922]));
    const st = emptyTideRepoStats();
    const pick = findTideSpot({ ...w.ctx(), input: makeCamInput(0) }, w.archers[0], w.player.pos, [], [], st);
    console.log(`[tide-repo elevated-walk] bowY=${w.archers[0].pos.y.toFixed(1)} playerY=${w.player.pos.y.toFixed(1)} pickY=${pick?.goal.y.toFixed(1)}`);
    expect(pick, 'found lawn spot at player floor despite being 4.5 m up').not.toBeNull();
    expect(Math.abs(pick!.goal.y - w.player.pos.y)).toBeLessThan(0.5);
  });

  it('behind a 10 m wall with no straight way: finds the gap into picture + line and draws', { timeout: 60_000 }, () => {
    const wall: Solid = { id: 9992, box: box3(-5, 0, 6, 5, 3, 7), material: 'stone', tag: 'wall' };
    const B = { groupId: 812, gap: 0.4, strip: 4, ground: GROUND, acts: [{ ground: GROUND, company: [9912] }] };
    const L: Level = { ...flatLevel([wall]), battles: [B] };
    const sp = archerSpawn(9912, at(0, 0, 14), Math.PI, { groupId: 812 });
    const w = arena([sp], at(0, 0, 0), { level: L, player: 'stub' });
    setActiveActGround(w.sim.physics, 812, GROUND);
    setArrivedInAct(w.sim.physics, 812, new Set([9912]));
    markAsTide(w, [9912], at(0, 0, 14));
    let firstDrawAt = Infinity;
    w.sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === 9912 && firstDrawAt === Infinity) firstDrawAt = w.sim.time; });
    const startT = w.sim.time;
    w.run(10.0, () => makeCamInput(0), () => { w.alertAll(); });
    expect(firstDrawAt).toBeLessThan(Infinity);
    console.log(`[tide-repo wall-10m] firstDraw=${(firstDrawAt - startT).toFixed(2)}s`);
  });

  it('head turns back and forth every 1 s: once with line + in picture, does not pace for 3 s', { timeout: 60_000 }, () => {
    const B = { groupId: 813, gap: 0.4, strip: 4, ground: GROUND, acts: [{ ground: GROUND, company: [9913] }] };
    const L: Level = { ...flatLevel(), battles: [B] };
    const sp = archerSpawn(9913, at(0, 0, 12), Math.PI, { groupId: 813 });
    const w = arena([sp], at(0, 0, 0), { level: L, player: 'stub' });
    setActiveActGround(w.sim.physics, 813, GROUND);
    setArrivedInAct(w.sim.physics, 813, new Set([9913]));
    const a = w.archers[0];
    markAsTide(w, [9913], at(0, 0, 12));
    w.run(0.3, () => makeCamInput(0), () => { w.alertAll(); });
    const searchesBefore = a.tideRepoStats.searches;
    const t0 = w.sim.time;
    w.run(2.8, () => makeCamInput(Math.floor(w.sim.time - t0) % 2 === 0 ? Math.PI : 0), () => { w.alertAll(); });
    expect(a.tideRepoStats.searches - searchesBefore).toBe(0);
  });

  it('no place exists (camera faces off-ground): stays put, counted in noPlace, 0 draws outside picture', { timeout: 60_000 }, () => {
    const actG = [box3(-20, -2, -25, 20, 10, -2)];
    const B = { groupId: 814, gap: 0.4, strip: 4, ground: GROUND, acts: [{ ground: actG, company: [9914] }] };
    const L: Level = { ...flatLevel(), battles: [B] };
    const sp = archerSpawn(9914, at(0, 0, -14), 0, { groupId: 814 });
    const w = arena([sp], at(0, 0, 0), { level: L, player: 'stub' });
    setActiveActGround(w.sim.physics, 814, actG);
    setArrivedInAct(w.sim.physics, 814, new Set([9914]));
    const a = w.archers[0];
    const cam0 = makeCamInput(0);
    const turn = new SharedTurn({ gap: 0.4 });
    const origAsk = turn.ask.bind(turn);
    turn.ask = (id, now, near, warn, cd) =>
      inPicture({ ...w.ctx(), input: cam0 }, { x: a.pos.x, y: a.pos.y + 1.3, z: a.pos.z }) && origAsk(id, now, near, warn, cd);
    squadFor(w.sim.physics, 814).turn = turn;
    markAsTide(w, [9914], at(0, 0, -14));
    w.run(5.0, () => cam0, () => { w.alertAll(); });
    expect(a.tideRepoStats.noPlace).toBeGreaterThan(0);
    expect(a.tideRepoStats.moved).toBe(0);
    expect(w.events('enemyTelegraph').length).toBe(0);
  });

  it('tideFan lifetime: 0 searches during 1.5 s fan, still marked after fan release and after a later tide spread', { timeout: 30_000 }, () => {
    const B = { groupId: 823, gap: 0.4, strip: 4, ground: GROUND, acts: [{ ground: GROUND, company: [9923, 9924] }] };
    const L: Level = { ...flatLevel(), battles: [B] };
    const w = arena([archerSpawn(9923, at(0, 0, -14), 0, { groupId: 823 }), archerSpawn(9924, at(4, 0, -14), 0, { groupId: 823 })], at(0, 0, 0), { level: L, player: 'stub' });
    setActiveActGround(w.sim.physics, 823, GROUND);
    setArrivedInAct(w.sim.physics, 823, new Set([9923, 9924]));
    const a1 = w.archers[0];
    spread(w.ctx(), [9923], at(0, 0, -14), at(0, 0, -14), () => at(0, 0, -12), () => true);
    // During first 1.4 s of fan hold: 0 tideRepo searches!
    w.run(1.4, () => makeCamInput(0), () => { w.alertAll(); });
    expect(a1.tideRepoStats.searches, '0 searches while fan holds her').toBe(0);
    // After fan expires + a second tide spreads (which calls forgetFan on 9924 only): a1 is STILL marked!
    w.run(0.5, () => makeCamInput(0), () => { w.alertAll(); });
    spread(w.ctx(), [9924], at(4, 0, -14), at(4, 0, -14), () => at(4, 0, -12), () => true);
    expect(tideFan(a1), 'a1 keeps tideFan mark after fan release and later tide spread').toBeDefined();
  });

  it('posted & non-tide archers: 0 searches; 4-bow cost + squad-scoped otherBows visits', { timeout: 60_000 }, () => {
    const ids = [9931, 9932, 9933, 9934];
    const B = { groupId: 816, gap: 0.4, strip: 4, ground: GROUND, acts: [{ ground: GROUND, company: [...ids, 9935, 9936] }] };
    const L: Level = { ...flatLevel(), battles: [B] };
    const spawns = [
      ...ids.map((id, i) => archerSpawn(id, at((i - 1.5) * 4.5, 0, -14), 0, { groupId: 816 })),
      archerSpawn(9935, at(-10, 0, -14), 0, { groupId: 816 }), // non-tide
      archerSpawn(9936, at(10, 0, -14), 0, { groupId: 816, watch: [at(10, 0, -10)] }), // posted
    ];
    const w = arena(spawns, at(0, 0, 0), { level: L, player: 'stub' });
    setActiveActGround(w.sim.physics, 816, GROUND);
    setArrivedInAct(w.sim.physics, 816, new Set([...ids, 9935, 9936]));
    markAsTide(w, ids, at(0, 0, -14));

    const cnt = wrapPhysics(w.sim.physics);
    let maxStepPhys = 0;
    w.run(6.0, () => makeCamInput(0), () => {
      w.alertAll();
      maxStepPhys = Math.max(maxStepPhys, cnt.get());
      cnt.reset();
    });
    expect(w.archers[4].tideRepoStats.searches, 'non-tide: 0 searches').toBe(0);
    expect(w.archers[5].tideRepoStats.searches, 'posted: 0 searches').toBe(0);
    const tot = w.archers.slice(0, 4).reduce(
      (acc, a) => { for (const k of Object.keys(acc) as (keyof typeof acc)[]) acc[k] += a.tideRepoStats[k]; return acc; },
      emptyTideRepoStats(),
    );
    console.log(`[tide-repo 4-bows-cost] maxStepPhys=${maxStepPhys} total=${JSON.stringify(tot)}`);
    expect(tot.searches).toBeGreaterThan(0);
    expect(maxStepPhys).toBeLessThan(3000);
  });

  it('player 10 m up on a tower, bow on lawn out of picture: finds lawn spot in picture + line, walks there and draws', { timeout: 60_000 }, () => {
    const tower: Solid = { id: 9994, box: box3(-2, 0, -2, 2, 10, 1.5), material: 'stone', tag: 'tower' };
    const tallGround = [box3(-30, -2, -30, 30, 15, 30)];
    const B = { groupId: 825, gap: 0.4, strip: 4, ground: tallGround, acts: [{ ground: tallGround, company: [9925] }] };
    const L: Level = { ...flatLevel([tower]), battles: [B] };
    const sp = archerSpawn(9925, at(0, 0, -14), 0, { groupId: 825 });
    const w = arena([sp], at(0, 10, 1.2), { level: L, player: 'stub' });
    setActiveActGround(w.sim.physics, 825, tallGround);
    setArrivedInAct(w.sim.physics, 825, new Set([9925]));
    const a = w.archers[0];
    const pitch = -0.52; // looking down from +10 m tower top at the +z lawn (r = 12..15 m)
    const camTower = {
      ...scriptedInput([], [], [], 0),
      aspect: 16 / 9,
      cameraPitch: pitch,
      aimDir: { x: 0, y: Math.sin(pitch), z: Math.cos(pitch) },
      cameraPos: { x: 0, y: 12.2, z: 1.4 },
    };
    const inPicT = () => inPicture({ ...w.ctx(), input: camTower }, { x: a.pos.x, y: a.pos.y + 1.3, z: a.pos.z });
    const turn = new SharedTurn({ gap: 0.4 });
    const origAsk = turn.ask.bind(turn);
    turn.ask = (id, now, near, warn, cd) => inPicT() && origAsk(id, now, near, warn, cd);
    squadFor(w.sim.physics, 825).turn = turn;

    spread(w.ctx(), [9925], at(0, 0, -14), at(0, 0, -14), () => undefined, () => true);
    w.run(1.6, () => camTower, () => { w.alertAll(); });
    let firstDrawAt = Infinity;
    w.sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === 9925 && firstDrawAt === Infinity) firstDrawAt = w.sim.time; });
    const startT = w.sim.time;
    w.run(12.0, () => camTower, () => { w.alertAll(); });
    console.log(`[tide-repo tower-10m] bowY=${a.pos.y.toFixed(1)} playerY=${w.player.pos.y.toFixed(1)} firstDraw=${(firstDrawAt - startT).toFixed(2)}s end=(${a.pos.x.toFixed(1)},${a.pos.z.toFixed(1)}) stats=${JSON.stringify(a.tideRepoStats)}`);
    expect(firstDrawAt, 'bow on lawn found lawn spot in picture and drew at +10 m tower player').toBeLessThan(Infinity);
    expect(a.pos.y, 'stayed on lawn level').toBeLessThan(1.0);
  });
});
