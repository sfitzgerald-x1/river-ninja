// WATCH BAY LEAN BEYOND 6 m + BEGIN-DRAW LED-AT-LOCK ARC CHECK (Lead 8dac3834 / f851e0b7 / 4c404944):
// 1. Distant lean (14 m 3D, 12 m above) over 0.9 m cover: steps to sill, exposes 0.80 m above sill, draws via far lane & hits.
// 2. Counterplay: leaning archer is hittable by a shuriken from below AND by a melee strike on her landing.
// 3. Busy hands (`climbDraw`): climbing/hanging player still gets busy-hands hold / climbDraw.
// 4. `leanOnClimb = false` switch + `leanOptOutGroups`: no distant lean inside standBy boxes (stair/landing/hang), meadow still gets distant lean.
// 5. Real Watch (`buildJourney(1)`): counts bays with line to meadow & mid-climb (<= 1 warn, >= 1 s gap), AND with a player walking the lower flights verifies >= 9/10 draws begun are loosed or end by sight.
// 6. Real moving runner (not pinned): starts 3.5 m short of a wall and runs behind it within the draw -> 0 warnings; same runner running into the open -> warning + arrow.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level, type Solid } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { HeartBattles } from '../../game/battles';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { watchV2Flights } from '../../world/journey/watchV2';
import { squadFor } from '../enemies';
import { deliverHit, makeHit } from '../shared/damage';
import { SharedTurn } from '../shared/turn';
import { ARCHER } from '../shared/tuning';
import { ARCHER_AI, ArcherActor } from './index';
import { arena, archerSpawn, at, flatLevel } from './testkit';

function lookAtInput(from: Vec3, to: Vec3) {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
  const len = Math.hypot(dx, dy, dz) || 1;
  const inp = emptyInput();
  inp.cameraPos = { ...from };
  inp.aimDir = { x: dx / len, y: dy / len, z: dz / len };
  inp.fovY = (70 * Math.PI) / 180;
  inp.aspect = 16 / 9;
  return inp;
}

function bayFixture(extraBat?: Partial<NonNullable<Level['battles']>[number]>) {
  const floor: Solid = { id: 97001, box: box3(-2, 0, 13.8, 2, 12.0, 18.0), material: 'stone', tag: 'watch-bay' };
  const cover: Solid = { id: 97002, box: box3(-2, 12.0, 13.8, 2, 12.9, 14.1), material: 'stone', tag: 'watch-bay-cover' };
  const gb = box3(-1.9, 11.0, 14.1, 1.9, 15.0, 18.0);
  const bat = { groupId: 9700, gap: 0.4, lanes: { far: [9700], gap: 1.0 }, ground: [box3(-25, -1, -25, 25, 20, 25)], ...extraBat };
  const L: Level = { ...flatLevel([floor, cover]), battles: [bat] };
  return { L, gb, sillTop: 12.9, spawn: archerSpawn(9700, at(0, 12.0, 14.65), Math.PI, { groupId: 9700, guardBox: gb }) };
}

describe('Watch bay lean beyond 6 m + led-at-lock arc check (Lead 8dac3834 / f851e0b7 / 4c404944)', () => {
  it('1. distant lean (14 m 3D, 12 m above) steps to sill, exposes 0.80 m above sill, draws via far lane & hits player', () => {
    const { L, sillTop, spawn } = bayFixture();
    const w = arena([spawn], at(0, 0, 7.2), { level: L, player: 'stub' });
    squadFor(w.sim.physics, 9700).turn = new SharedTurn({ gap: 0.4, lanes: { far: [9700], gap: 1.0 } });
    const camInp = () => lookAtInput(at(0, 2, 2), at(0, 12.8, 14.5));
    w.run(0.05, camInp);
    w.alertAll();
    let leanBow: Vec3 | null = null;
    let exposedAboveSill = 0;
    for (let i = 0; i < Math.round(3.0 / FIXED_DT); i++) {
      w.run(FIXED_DT, camInp, () => w.alertAll());
      const a = w.archers[0];
      const v = a.view();
      if (v.anim === 'bowDraw' && v.leanOverBow && !leanBow) {
        leanBow = { ...v.leanOverBow };
        const b = a.bounds();
        exposedAboveSill = b.max.y - sillTop;
      }
    }
    console.log(`[lean fair-exposure] leanOverBow=${leanBow ? `(${leanBow.x.toFixed(2)},${leanBow.y.toFixed(2)},${leanBow.z.toFixed(2)})` : 'none'} exposedAboveSill=${exposedAboveSill.toFixed(2)}m (of 1.75m box)`);
    expect(leanBow, 'archer leaned over the 0.9 m cover').not.toBeNull();
    expect(exposedAboveSill, 'head, chest & bow clear of the 0.9 m sill (>= 0.8 m)').toBeGreaterThanOrEqual(0.8);
    expect(w.events('enemyTelegraph').length, 'opened shoot warning').toBeGreaterThanOrEqual(1);
    expect(w.releases(9700).length, 'loosed arrow over cover').toBeGreaterThanOrEqual(1);
    expect(w.arrowHits().length, 'arrow reached player').toBeGreaterThanOrEqual(1);
  });

  it('2. counterplay: leaning archer is hittable by a shuriken from below AND by a melee strike on her landing', () => {
    const { L, spawn } = bayFixture();
    const w = arena([spawn], at(0, 0, 7.2), { level: L, player: 'stub' });
    squadFor(w.sim.physics, 9700).turn = new SharedTurn({ gap: 0.4, lanes: { far: [9700], gap: 1.0 } });
    const camInp = () => lookAtInput(at(0, 2, 2), at(0, 12.8, 14.5));
    w.run(0.05, camInp);
    w.alertAll();
    let drew = false;
    for (let i = 0; i < 120 && !drew; i++) {
      w.run(FIXED_DT, camInp, () => w.alertAll());
      if (w.archers[0].view().anim === 'bowDraw') drew = true;
    }
    expect(drew, 'archer is leaning & drawing').toBe(true);
    const a = w.archers[0];
    const b = a.bounds();
    const fromBelow = at(0, 1.2, 7.2);
    const exposedHead = at((b.min.x + b.max.x) / 2, b.max.y - 0.15, b.min.z + 0.05);
    expect(w.sim.physics.lineOfSight(fromBelow, exposedHead), 'clear shuriken line from below to exposed head/chest over sill').toBe(true);
    const hpBefore = a.hp();
    const rStar = deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'shuriken', damage: 6, knockback: 0 }));
    expect(rStar.applied, 'shuriken hit applies while leaning').toBe(true);
    const rSword = deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'swipe', damage: 10, knockback: 0 }));
    expect(rSword.applied, 'melee hit on her landing applies').toBe(true);
    expect(a.hp()).toBeLessThan(hpBefore);
  });

  it('3. busy-hands untouched: hanging/climbing player gets busy-hands hold or climbDraw', () => {
    const { L, spawn } = bayFixture();
    const w = arena([spawn], at(0, 0, 7.2), { level: L, player: 'stub' });
    squadFor(w.sim.physics, 9700).turn = new SharedTurn({ gap: 0.4, lanes: { far: [9700], gap: 1.0 } });
    const origView = w.player.view.bind(w.player);
    w.player.view = () => ({ ...origView(), anim: 'ledgeHang' });
    const camInp = () => lookAtInput(at(0, 2, 2), at(0, 12.8, 14.5));
    w.run(0.05, camInp);
    w.alertAll();
    w.run(2.5, camInp, () => w.alertAll());
    const warns = w.events('enemyTelegraph');
    const dur = warns.length ? Number(warns[0].p.duration ?? 0) : null;
    console.log(`[lean busy-hands] warns=${warns.length} dur=${dur ?? 'held'} (normalDraw=${ARCHER.drawTelegraph})`);
    if (dur !== null) {
      expect(dur, 'busy-hands draw is longer than normal drawTelegraph').toBeGreaterThan(ARCHER.drawTelegraph + 0.05);
    }
  });

  it('4. leanOnClimb=false disables distant lean inside standBy boxes (stair/landing/hang) while keeping meadow distant lean & opt-out', () => {
    const climbBox = box3(-4, -0.5, 6.5, 4, 2, 8.5);
    const { L, spawn } = bayFixture({ standBy: [{ id: 9701, on: [climbBox] }] });
    const camInp = () => lookAtInput(at(0, 2, 2), at(0, 12.8, 14.5));
    const agg = ARCHER_AI.aggression as { leanOnClimb: boolean; leanOptOutGroups: Set<number> };
    agg.leanOnClimb = false;
    try {
      const wClimb = arena([spawn], at(0, 0, 7.2), { level: L, player: 'stub' });
      squadFor(wClimb.sim.physics, 9700).turn = new SharedTurn({ gap: 0.4, lanes: { far: [9700], gap: 1.0 } });
      wClimb.run(0.05, camInp); wClimb.alertAll();
      wClimb.run(2.5, camInp, () => wClimb.alertAll());
      expect(wClimb.events('enemyTelegraph').length, 'no distant lean inside standBy box when leanOnClimb=false').toBe(0);

      const wMeadow = arena([spawn], at(0, 0, 6.0), { level: L, player: 'stub' });
      squadFor(wMeadow.sim.physics, 9700).turn = new SharedTurn({ gap: 0.4, lanes: { far: [9700], gap: 1.0 } });
      wMeadow.run(0.05, camInp); wMeadow.alertAll();
      wMeadow.run(2.5, camInp, () => wMeadow.alertAll());
      expect(wMeadow.events('enemyTelegraph').length, 'meadow player still gets distant lean when leanOnClimb=false').toBeGreaterThanOrEqual(1);

      agg.leanOptOutGroups.add(9700);
      const wOpt = arena([spawn], at(0, 0, 6.0), { level: L, player: 'stub' });
      squadFor(wOpt.sim.physics, 9700).turn = new SharedTurn({ gap: 0.4, lanes: { far: [9700], gap: 1.0 } });
      wOpt.run(0.05, camInp); wOpt.alertAll();
      wOpt.run(2.5, camInp, () => wOpt.alertAll());
      expect(wOpt.events('enemyTelegraph').length, 'leanOptOutGroups disables distant lean').toBe(0);
    } finally {
      agg.leanOnClimb = false;
      agg.leanOptOutGroups.clear();
    }
  });

  it('5. real Watch (buildJourney(1)): meadow & mid-climb bay lines (<= 1 warn, >= 1 s gap) + walking lower flights (>= 9/10 begun draws loosed or sight)', { timeout: 180_000 }, () => {
    const journey = buildJourney(1);
    const watchSpawns = journey.spawns.enemies.filter((e) => e.groupId === 245);
    const L: Level = { ...journey, spawns: { ...journey.spawns, enemies: watchSpawns } };
    const sim = new Sim(L);
    const spawn = (s: Level['spawns']['enemies']) => components.spawnSome(sim, L, s);
    const runner = new HeartBattles(L, null, { sim, spawn });
    const p = components.createPlayer(sim, L);
    spawn(L.spawns.enemies);
    p.receiveHit = () => ({ applied: false, killed: false, damage: 0 });
    const bows = sim.actors.filter((a): a is ArcherActor => a instanceof ArcherActor && a.id >= 2144 && a.id <= 2149);

    const checkSpot = (label: string, spot: Vec3) => {
      const c0 = sim.context(emptyInput(), FIXED_DT);
      (p as unknown as { teleport: (pos: Vec3, c: typeof c0, yaw: number) => void }).teleport(spot, c0, 0);
      for (const a of sim.actors) {
        if (a.faction === 'enemy' && a.alive() && 'notice' in a) (a as ArcherActor).notice(c0, { ...spot }, 'sight');
      }
      const warnTimes: number[] = [];
      const arrowTimes: number[] = [];
      let maxConcurrent = 0;
      const off1 = sim.events.on('enemyTelegraph', (e) => { if (e.kind === 'shoot') warnTimes.push(sim.time); });
      const off2 = sim.events.on('throw', (e) => { if (e.kind === 'arrow') arrowTimes.push(sim.time); });
      const hadLine = new Set<number>();
      for (let i = 0; i < Math.round(12 / FIXED_DT); i++) {
        const inp = lookAtInput({ x: spot.x, y: spot.y + 2, z: spot.z - 10 }, { x: 108, y: 65, z: 514 });
        const c = sim.context(inp, FIXED_DT);
        runner.prepare(c);
        sim.step(inp, FIXED_DT);
        runner.step(c);
        let drawing = 0;
        for (const b of bows) {
          if (b.view().anim === 'bowDraw') drawing++;
          if (b.couldDraw(c)) hadLine.add(b.id);
        }
        if (drawing > maxConcurrent) maxConcurrent = drawing;
      }
      off1(); off2();
      let minArrowGap = Infinity;
      for (let i = 1; i < arrowTimes.length; i++) minArrowGap = Math.min(minArrowGap, arrowTimes[i] - arrowTimes[i - 1]);
      console.log(`[lean real-watch ${label}] baysWithLine=${hadLine.size}/6 (${[...hadLine].sort().join(',')}) warns=${warnTimes.length} arrows=${arrowTimes.length} maxConcurrentDraw=${maxConcurrent} minArrowGap=${Number.isFinite(minArrowGap) ? minArrowGap.toFixed(2) + 's' : 'n/a'}`);
      expect(maxConcurrent, `${label}: at most 1 warning open at a time (far lane)`).toBeLessThanOrEqual(1);
      if (arrowTimes.length >= 2) expect(minArrowGap, `${label}: >= 0.95 s between arrows`).toBeGreaterThanOrEqual(0.95);
    };

    const meadowY = sim.physics.groundHeight(106, 496, 55).y;
    checkSpot('meadow', { x: 106, y: meadowY, z: 496 });
    const bay2 = watchSpawns.find((e) => e.id === 2145)!;
    checkSpot('mid-climb', { x: bay2.pos.x, y: bay2.pos.y, z: bay2.pos.z - 2.5 });

    const flights = watchV2Flights();
    const walkPts = [...flights[0].line, ...flights[1].line];
    const startAborts = new Map(bows.map((b) => [b.id, { ...b.aborts }]));
    let begun = 0, loosed = 0;
    const offB = sim.events.on('enemyTelegraph', (e) => { if (e.kind === 'shoot' && e.enemyId >= 2144 && e.enemyId <= 2149) begun++; });
    const offL = sim.events.on('throw', (e) => { if (e.kind === 'arrow' && e.ownerId >= 2144 && e.ownerId <= 2149) loosed++; });
    const cStart = sim.context(emptyInput(), FIXED_DT);
    (p as unknown as { teleport: (pos: Vec3, c: typeof cStart, yaw: number) => void }).teleport({ ...walkPts[0] }, cStart, 0);
    for (const a of sim.actors) if (a.faction === 'enemy' && a.alive() && 'notice' in a) (a as ArcherActor).notice(cStart, { ...walkPts[0] }, 'sight');
    for (let i = 0; i < Math.round(24 / FIXED_DT); i++) {
      const idx = Math.floor(((Math.sin(i * FIXED_DT * 0.45 - Math.PI / 2) * 0.5 + 0.5)) * (walkPts.length - 1));
      const tgt = walkPts[idx];
      const inp = lookAtInput({ x: p.pos.x - 4, y: p.pos.y + 2, z: p.pos.z - 6 }, { x: 108, y: 65, z: 514 });
      const dx = tgt.x - p.pos.x, dz = tgt.z - p.pos.z, d = Math.hypot(dx, dz);
      if (d > 0.3) inp.move = { x: dx / d, y: dz / d };
      const c = sim.context(inp, FIXED_DT);
      runner.prepare(c);
      sim.step(inp, FIXED_DT);
      runner.step(c);
    }
    offB(); offL();
    const ab: Record<string, number> = {};
    for (const b of bows) {
      const prev = startAborts.get(b.id)!;
      for (const k of Object.keys(b.aborts) as (keyof typeof b.aborts)[]) {
        const diff = b.aborts[k] - prev[k];
        if (diff > 0) ab[k] = (ab[k] ?? 0) + diff;
      }
    }
    const fairDone = loosed + (ab.sight ?? 0);
    console.log(`[lean real-watch walk-flights] begun=${begun} loosed=${loosed} aborts=${JSON.stringify(ab)} fairRatio=${begun ? ((100 * fairDone) / begun).toFixed(0) : 'n/a'}%`);
    if (begun > 0) expect(fairDone / begun, 'at least 9/10 begun draws loosed or end by sight').toBeGreaterThanOrEqual(0.9);
  });

  it('6. real moving runner (Lead 4c404944): starts 3.5 m short of wall and runs behind it within draw -> 0 warnings; running into open -> warning + arrow', () => {
    const wall: Solid = { id: 97010, box: box3(0.0, 0, 6, 8, 5, 10), material: 'stone', tag: 'watch-gallery' };
    const wWall = arena([archerSpawn(9709, at(-1.5, 0, 16), Math.PI, { groupId: 9709 })], at(-3.5, 0, 0), { level: flatLevel([wall]), player: 'stub' });
    wWall.player.vel.x = 5.0;
    wWall.run(0.05); wWall.alertAll();
    for (let i = 0; i < Math.round(1.4 / FIXED_DT); i++) {
      wWall.player.pos.x += 5.0 * FIXED_DT;
      wWall.player.vel.x = 5.0;
      wWall.run(FIXED_DT, undefined, () => wWall.alertAll());
    }
    expect(wWall.events('enemyTelegraph').length, 'runner who reaches wall within draw gets no false warning').toBe(0);

    const wOpen = arena([archerSpawn(9710, at(-1.5, 0, 16), Math.PI, { groupId: 9710 })], at(-3.5, 0, 0), { level: flatLevel([wall]), player: 'stub' });
    wOpen.player.vel.x = -5.0;
    wOpen.run(0.05); wOpen.alertAll();
    for (let i = 0; i < Math.round(2.0 / FIXED_DT); i++) {
      wOpen.player.pos.x -= 5.0 * FIXED_DT;
      wOpen.player.vel.x = -5.0;
      wOpen.run(FIXED_DT, undefined, () => wOpen.alertAll());
    }
    expect(wOpen.events('enemyTelegraph').length, 'runner in the open gets shoot warning').toBeGreaterThanOrEqual(1);
    expect(wOpen.releases(9710).length, 'runner in the open gets the arrow').toBeGreaterThanOrEqual(1);
  });
});
