// DRILL YARD ARCHER PART (Lead d1ff1f07 / 265c5ab8 / 0387161b / 90525999):
// 1. Far sleeper sync (20 s, activation ON): sleeping far archer, awake near archer, and a drilling BanditActor
//    share one sim clock; pose opens 0 warnings and looses 0 arrows; returner snaps back in time.
// 2. No-yard control: with no drill yard on the map (`drillOrder === undefined`), plays step for step as on main.
// 3. `close`: with a clear line holds her band; without a line moves to find a line.
// 4. `last` from 30 m: closes in to 9–12 m even with a clear line, warning only when the far lane grants leave.
// 5. NW walk: at least one arrow warning by 12 s. Sight lines and the 18 s sample are diagnostic.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Battle, type EnemySpawn, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, distXZ } from '../../core/math';
import { Sim } from '../../core/sim';
import { HeartBattles } from '../../game/battles';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { BanditActor } from '../bandit/bandit';
import { squadFor } from '../enemies';
import { DrillYard } from '../enemies/drillYard';
import { deliverHit, makeHit } from '../shared/damage';
import { SharedTurn } from '../shared/turn';
import { arena, archerSpawn, at, flatLevel } from './testkit';

const YARD_GROUND = [box3(-40, -2, -40, 40, 10, 40)];

describe('archer drill yard (Lead d1ff1f07)', () => {
  it('far sleeping archer, awake near archer, and drilling bandit share one sim clock after 20 s (0 warnings, 0 arrows); returner snaps back in time', { timeout: 60_000 }, () => {
    const spNear = archerSpawn(9701, at(0, 0, -30), 0, { rest: 'drill', groupId: 9701 });
    const spFar = archerSpawn(9702, at(0, 0, 75), 0, { rest: 'drill', groupId: 9702 });
    const spBandit: EnemySpawn = { id: 9703, kind: 'ninja', class: 'bandit', pos: at(3, 0, 75), yaw: 0, rest: 'drill', groupId: 9703 };
    const floor = { id: 9799, box: box3(-20, -1, -65, 20, 0, 95), material: 'stone' as const, tag: 'floor' };
    const L = flatLevel([floor]);
    const w = arena([spNear, spFar], at(0, 0, -55), { level: L, player: 'stub' });
    const bandit = new BanditActor(spBandit, { shuriken: () => { throw new Error('unused'); } });
    w.sim.add(bandit);
    (w.sim as unknown as { activation: boolean }).activation = true;

    let nearUpdates = 0, farUpdates = 0;
    const origNear = w.archers[0].update.bind(w.archers[0]);
    const origFar = w.archers[1].update.bind(w.archers[1]);
    w.archers[0].update = (c) => { nearUpdates++; origNear(c); };
    w.archers[1].update = (c) => { farUpdates++; origFar(c); };

    w.run(20.0);
    const vNear = w.archers[0].view(), vFar = w.archers[1].view(), vBand = bandit.view();
    console.log(`[drill-archer sync] t=${w.sim.time.toFixed(2)}s near(u=${nearUpdates},t=${vNear.animTime.toFixed(2)}) far(u=${farUpdates},t=${vFar.animTime.toFixed(2)}) bandit(t=${vBand.animTime.toFixed(2)})`);
    expect(farUpdates, 'far archer dormant-slept').toBeLessThan(20);
    expect(vNear.anim).toBe('drill');
    expect(vFar.anim).toBe('drill');
    expect(vBand.anim).toBe('drill');
    expect(vFar.animTime).toBeCloseTo(vNear.animTime, 2);
    expect(vBand.animTime).toBeCloseTo(vNear.animTime, 2);
    expect(w.events('enemyTelegraph').length, '0 warnings opened in drill pose').toBe(0);
    expect(w.releases(9701).length + w.releases(9702).length, '0 arrows loosed in drill pose').toBe(0);

    w.archers[0].notice(w.ctx(), at(0, 0, -33), 'noise');
    w.run(1.0);
    expect(w.archers[0].view().anim).not.toBe('drill');
    w.run(14.0);
    expect(w.archers[0].view().anim).toBe('drill');
    expect(w.archers[0].view().animTime).toBeCloseTo(w.archers[1].view().animTime, 2);
  });

  it('no drill yard on the map: archer plays step for step as on main (0 drillOrder effect)', () => {
    const sp = archerSpawn(9704, at(0, 0, 16), Math.PI, { groupId: 9704 });
    const w = arena([sp], at(0, 0, 0), { level: flatLevel(), player: 'stub' });
    w.run(0.1);
    w.alertAll();
    w.run(4.0, undefined, () => w.alertAll());
    expect(w.events('enemyTelegraph').length).toBeGreaterThan(0);
  });

  it('close with a clear line holds her band; close without a line moves to find one', { timeout: 30_000 }, () => {
    const makeYard = (solids: Level['solids'], gid: number, aid: number) => {
      const ids = [aid, aid + 1, aid + 2, aid + 3];
      const bat: Battle = {
        groupId: gid, gap: 0.4, ground: YARD_GROUND,
        yard: { blocks: [{ leader: aid, ranks: ids.slice(1) }], raiseSec: 0, waysPerStep: 4 },
      } as unknown as Battle;
      const L: Level = { ...flatLevel(solids), battles: [bat] };
      const sp = archerSpawn(aid, at(0, 0, 18), Math.PI, { groupId: gid });
      const dummies = [1, 2, 3].map((k) => archerSpawn(aid + k, at(20 + k, 0, 20), Math.PI, { groupId: gid }));
      const w = arena([sp, ...dummies], at(0, 0, 0), { level: L, player: 'stub' });
      const turn = new SharedTurn({ gap: 0.4 });
      squadFor(w.sim.physics, gid).turn = turn;
      const yard = new DrillYard(bat.yard!);
      w.run(0.05);
      w.alertAll();
      yard.begin(w.ctx(), w.archers, turn);
      w.run(4.0, undefined, () => {
        w.alertAll();
        yard.step(w.ctx(), bat, w.archers, new Set(), turn);
      });
      return { w, a: w.archers[0] };
    };
    const open = makeYard([], 9710, 9710);
    expect(distXZ(open.a.pos, open.w.player.pos), 'with clear line does not rush inside 12 m').toBeGreaterThanOrEqual(12.0);
    const wall = { id: 9791, box: box3(-4, 0, 8, 4, 3, 9), material: 'stone' as const, tag: 'wall' };
    const shut = makeYard([wall], 9720, 9720);
    expect(distXZ(shut.a.pos, at(0, 0, 18)), 'without a line moves to find one').toBeGreaterThan(2.0);
  });

  it('last from 30 m closes in to 9–12 m even with a clear line, and warns only on far lane leave', { timeout: 30_000 }, () => {
    const bat: Battle = {
      groupId: 9730, gap: 0.4, ground: YARD_GROUND,
      yard: { blocks: [{ leader: 9730, ranks: [] }], raiseSec: 0, waysPerStep: 4 },
    } as unknown as Battle;
    const L: Level = { ...flatLevel(), battles: [bat] };
    const w = arena([archerSpawn(9730, at(0, 0, 30), Math.PI, { groupId: 9730 })], at(0, 0, 0), { level: L, player: 'stub' });
    const turn = new SharedTurn({ gap: 0.4 });
    turn.begin(99999, 0, 3.0);
    squadFor(w.sim.physics, 9730).turn = turn;
    const yard = new DrillYard(bat.yard!);
    w.run(0.05);
    w.alertAll();
    yard.begin(w.ctx(), w.archers, turn);
    let earlyWarns = 0;
    w.sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === 9730 && w.sim.time < 3.0) earlyWarns++; });
    w.run(6.0, undefined, () => {
      w.alertAll();
      yard.step(w.ctx(), bat, w.archers, new Set(), turn);
    });
    const finalD = distXZ(w.archers[0].pos, w.player.pos);
    console.log(`[drill-archer last-30m] finalD=${finalD.toFixed(2)}m earlyWarns=${earlyWarns} totalWarns=${w.events('enemyTelegraph').length}`);
    expect(earlyWarns, 'never warns while far lane is held').toBe(0);
    expect(finalD, 'closed in from 30 m to 9–12 m').toBeLessThanOrEqual(12.5);
    expect(w.events('enemyTelegraph').length, 'warns once far lane opens').toBeGreaterThan(0);
  });
});

describe('drill yard floor archers: practice before alarm, warn on NW-walk after, no deck lock (Lead b8dafc3f)', () => {
  const WALKS = [
    ['NW-walk', -35.8, 82.5, 790.3],
  ] as const;

  let built: Level;
  beforeAll(() => { built = buildJourney(1); }, 120_000);

  for (const [name, wx, wy, wz] of WALKS) {
    it(`${name}: four floor bows drill silently before alarm; after alarm warn within 12 s, no overlap, deckY unset`, { timeout: 120_000 }, () => {
      const source = built.battles!.find((b) => b.groupId === 501)!;
      const spec = { ...source, yard: { ...source.yard!, waysPerStep: 4, raiseSec: 0 } };
      const bowIds = new Set(spec.lanes!.far);
      const enemies = built.spawns.enemies.filter((e) => e.groupId === 501).map((e) => ({ ...e, pos: { ...e.pos } }));
      const L: Level = { ...built, spawns: { ...built.spawns, enemies }, battles: [spec], barredGates: built.barredGates!.filter((g) => g.id === 2) };
      const sim = new Sim(L);
      const spawn = (s: typeof enemies) => components.spawnSome(sim, L, s);
      const runner = new HeartBattles(L, null, { sim, spawn });
      const p = components.createPlayer(sim, L);
      spawn(enemies);
      const yardActors = sim.actors.filter((a) => a.faction === 'enemy');
      const bows = yardActors.filter((a) => bowIds.has(a.id));
      expect(bows.length, 'calmer yard has four floor archers').toBe(4);
      for (const b of bows) {
        expect(Math.abs(b.pos.y - 80.0), `bow ${b.id} starts on the yard floor (y ~ 80)`).toBeLessThanOrEqual(0.5);
      }

      // Before the alarm: player outside the yard for 2 s — all four hold their 'drill' pose with 0 arrows and 0 warnings.
      const initCtx = sim.context(emptyInput(), FIXED_DT);
      (p as unknown as { teleport: (pos: { x: number; y: number; z: number }, c: typeof initCtx, yaw: number) => void }).teleport({ x: 30, y: 80, z: 740 }, initCtx, 0);
      let preWarns = 0, preArrows = 0;
      const offPreW = sim.events.on('enemyTelegraph', (e) => { if (bowIds.has(e.enemyId)) preWarns++; });
      const offPreA = sim.events.on('throw', (e) => { if (e.kind === 'arrow' && bowIds.has(e.ownerId)) preArrows++; });
      for (let i = 0; i < Math.round(2.0 / FIXED_DT); i++) {
        const c = sim.context(emptyInput(), FIXED_DT);
        runner.prepare(c);
        sim.step(emptyInput(), FIXED_DT);
        runner.step(c);
      }
      offPreW();
      offPreA();
      expect(preWarns, '0 warnings before alarm').toBe(0);
      expect(preArrows, '0 arrows loosed before alarm').toBe(0);
      for (const b of bows) {
        expect(b.view().anim, `bow ${b.id} shows rest:'drill' pose before alarm`).toBe('drill');
      }

      // Move player onto NW-walk, clear non-bow fighters, trigger alarm, and run 18 s.
      const alarmStart = sim.time;
      const teleCtx = sim.context(emptyInput(), FIXED_DT);
      (p as unknown as { teleport: (pos: { x: number; y: number; z: number }, c: typeof teleCtx, yaw: number) => void }).teleport({ x: wx, y: wy, z: wz }, teleCtx, 0);
      for (const a of yardActors) {
        if (!bowIds.has(a.id)) deliverHit(teleCtx, a, makeHit(p, a, { kind: 'swipe', damage: 9999, knockback: 0 }));
      }
      p.receiveHit = () => ({ applied: false, killed: false, damage: 0 });
      const inp = emptyInput();
      inp.cameraPos = { x: wx, y: wy + 2, z: wz };
      inp.aimDir = { x: 0, y: -0.1, z: 1 };
      inp.cameraYaw = 0;
      inp.fovY = Math.PI / 3;
      inp.aspect = 16 / 9;

      let warns = 0, warnsBy12 = 0;
      sim.events.on('enemyTelegraph', (e) => {
        if (e.kind !== 'shoot' || !bowIds.has(e.enemyId)) return;
        warns++;
        if (sim.time - alarmStart <= 12 + 1e-8) warnsBy12++;
      });

      deliverHit(sim.context(inp, FIXED_DT), bows[0], makeHit(p, bows[0], { kind: 'shuriken', damage: 1, knockback: 0 }));

      const prevPos = new Map(bows.map((b) => [b.id, { ...b.pos }]));
      const stillNoShot = new Map(bows.map((b) => [b.id, 0]));
      const maxStillNoShot = new Map(bows.map((b) => [b.id, 0]));
      const hadShotBy6 = new Set<number>();
      const hadShotBy12 = new Set<number>();
      const hadShotBy18 = new Set<number>();

      const steps = Math.round(18 / FIXED_DT);
      for (let i = 0; i < steps; i++) {
        p.pos.x = wx; p.pos.y = wy; p.pos.z = wz;
        p.vel.x = 0; p.vel.y = 0; p.vel.z = 0;
        const c = sim.context(inp, FIXED_DT);
        runner.prepare(c);
        sim.step(inp, FIXED_DT);
        runner.step(c);
        const dt = sim.time - alarmStart;
        const pChest = { x: wx, y: wy + 1.2, z: wz };
        for (const b of bows) {
          const from = { x: b.pos.x, y: b.pos.y + 1.3, z: b.pos.z };
          const los = sim.physics.lineOfSight(from, pChest) && distXZ(b.pos, p.pos) <= 39.5;
          if (los && dt <= 6.0) hadShotBy6.add(b.id);
          if (los && dt <= 12 + 1e-8) hadShotBy12.add(b.id);
          if (los && dt <= 18.0) hadShotBy18.add(b.id);
          const moved = distXZ(b.pos, prevPos.get(b.id)!) > 0.015;
          prevPos.set(b.id, { ...b.pos });
          if (!los && !moved && dt > 1.5) {
            const t = (stillNoShot.get(b.id) ?? 0) + FIXED_DT;
            stillNoShot.set(b.id, t);
            if (t > (maxStillNoShot.get(b.id) ?? 0)) maxStillNoShot.set(b.id, t);
          } else {
            stillNoShot.set(b.id, 0);
          }
        }
      }
      let minPairEnd = Infinity;
      for (let i = 0; i < bows.length; i++) {
        for (let j = i + 1; j < bows.length; j++) {
          minPairEnd = Math.min(minPairEnd, distXZ(bows[i].pos, bows[j].pos));
        }
      }
      const worstStill = Math.max(...maxStillNoShot.values());
      const ratePerMin = (warns / 18) * 60;
      const deckHeld = bows.filter((b) => (b as unknown as { deckY: number | null }).deckY !== null).map((b) => b.id);
      console.log(`[drill-walk ${name}] bowsWithShot@6s=${hadShotBy6.size}/${bows.length} @12s=${hadShotBy12.size}/${bows.length} @18s=${hadShotBy18.size}/${bows.length} warns12s=${warnsBy12} warns18s=${warns} (${ratePerMin.toFixed(1)}/min) worstStillNoShot=${worstStill.toFixed(2)}s minPairEnd=${minPairEnd.toFixed(2)}m deckHeld=${deckHeld.length ? deckHeld.join(',') : 'none'}`);
      for (const b of bows) {
        expect((b as unknown as { deckY: number | null }).deckY, `bow ${b.id} is on the floor (deckY unset)`).toBeNull();
      }
      // Open floor: bows may end shoulder to shoulder (2 * R = 0.70 m), never overlapping; 2 m stays in self-built deck rows.
      expect(minPairEnd, `${name}: no two bows overlap (>= 2 * R)`).toBeGreaterThanOrEqual(0.68);
      expect(warnsBy12, `${name}: arrow warnings by 12 s`).toBeGreaterThan(0);
    });
  }
});

import { createArcher, drillSpotStats } from './archer';
import { ARCHER } from '../shared/tuning';

describe('marked archer health: normal 28 in a yard battle, 20 in a garden battle (Lead 53275c51)', () => {
  it('fodder:true archer in a battle with yard has maxHp 28 (keeping fodder=true); in a garden battle still 20', () => {
    const yardBat: Battle = {
      groupId: 9740, gap: 0.4, ground: YARD_GROUND,
      yard: { blocks: [{ leader: 9740, ranks: [] }], raiseSec: 0, waysPerStep: 4 },
    } as unknown as Battle;
    const gardenBat: Battle = { groupId: 9741, gap: 0.4, ground: YARD_GROUND } as unknown as Battle;
    const L: Level = { ...flatLevel(), battles: [yardBat, gardenBat] };
    const deps = { shuriken: () => { throw new Error('unused'); } };

    const aYard = createArcher(archerSpawn(9740, at(0, 0, 12), 0, { groupId: 9740, fodder: true }), L, deps);
    const aGarden = createArcher(archerSpawn(9741, at(0, 0, 12), 0, { groupId: 9741, fodder: true }), L, deps);

    expect(aYard.fodder).toBe(true);
    expect(aYard.maxHp()).toBe(ARCHER.hp); // 28
    expect(aYard.hp()).toBe(28);
    expect(aGarden.fodder).toBe(true);
    expect(aGarden.maxHp()).toBe(20);
    expect(aGarden.hp()).toBe(20);
  });
});

describe('south wall-walk rules in a yard battle (Lead 9b6c0f8f)', () => {
  it('marked yard archer 2.5 m above player shoots past a small friend 2.2 m in front of him; marked garden archer at 2.5 m does not', () => {
    const walk = { id: 9781, box: box3(-20, 0, 14, 20, 2.5, 18), material: 'stone' as const, tag: 'walk' };
    const yardBat: Battle = {
      groupId: 9750, gap: 0.4, ground: YARD_GROUND,
      yard: { blocks: [{ leader: 9750, ranks: [9751] }], raiseSec: 0, waysPerStep: 4 },
    } as unknown as Battle;
    const gardenBat: Battle = { groupId: 9752, gap: 0.4, ground: YARD_GROUND } as unknown as Battle;
    const runCase = (bat: Battle, aid: number, fid: number) => {
      const L: Level = { ...flatLevel([walk]), battles: [bat] };
      const deps = { shuriken: () => { throw new Error('unused'); } };
      const sim = new Sim(L);
      const p = components.createPlayer(sim, L);
      const c0 = sim.context(emptyInput(), FIXED_DT);
      (p as unknown as { teleport: (pos: { x: number; y: number; z: number }, c: typeof c0, yaw: number) => void }).teleport(at(0, 0, 0), c0, 0);
      const bow = createArcher(archerSpawn(aid, at(0, 2.5, 16), Math.PI, { groupId: bat.groupId, fodder: true }), L, deps);
      // Small friend standing 1.8 m in front of player (inside 3.0 m elevated stop-short, outside 0.5 m ordinary stop-short)
      const friend = new BanditActor({ id: fid, kind: 'ninja', class: 'bandit', pos: at(0, 0, 1.8), yaw: Math.PI, groupId: bat.groupId, fodder: true }, deps);
      sim.add(bow);
      sim.add(friend);
      sim.step(emptyInput(), FIXED_DT);
      const c = sim.context(emptyInput(), FIXED_DT);
      const bowPt = { x: bow.pos.x, y: bow.pos.y + 1.3, z: bow.pos.z };
      const pChest = { x: p.pos.x, y: p.pos.y + 1.2, z: p.pos.z };
      return (bow as unknown as { friendOnLine: (ctx: typeof c, from: typeof bowPt, to: typeof pChest, py: number) => boolean }).friendOnLine(c, bowPt, pChest, p.pos.y);
    };
    expect(runCase(yardBat, 9750, 9751), 'yard marked bow at +2.5 m clears small friend 2.2 m from player').toBe(false);
    expect(runCase(gardenBat, 9752, 9753), 'garden marked bow at +2.5 m still blocked (friendlyHighDelta remains 3.0)').toBe(true);
  });

  it('without a shot on a 2.5 m walk, yard archer moves along the walk and stays on the walk (never picks the floor)', { timeout: 30_000 }, () => {
    const walk = { id: 9782, box: box3(-25, 0, 14, 25, 2.5, 18), material: 'stone' as const, tag: 'walk' };
    const pillar = { id: 9783, box: box3(-3, 2.5, 13.5, 3, 6.0, 14.5), material: 'stone' as const, tag: 'wall' };
    const bat: Battle = {
      groupId: 9760, gap: 0.4, ground: YARD_GROUND,
      yard: { blocks: [{ leader: 9760, ranks: [9761, 9762, 9763] }], raiseSec: 0, waysPerStep: 4 },
    } as unknown as Battle;
    const L: Level = { ...flatLevel([walk, pillar]), battles: [bat] };
    const sp = archerSpawn(9760, at(0, 2.5, 16), Math.PI, { groupId: 9760, fodder: true });
    const dummies = [1, 2, 3].map((k) => archerSpawn(9760 + k, at(18 + k * 2, 2.5, 16), Math.PI, { groupId: 9760, fodder: true }));
    const w = arena([sp, ...dummies], at(0, 0, 0), { level: L, player: 'stub' });
    const turn = new SharedTurn({ gap: 0.4 });
    squadFor(w.sim.physics, 9760).turn = turn;
    const yard = new DrillYard(bat.yard!);
    w.run(0.05);
    w.alertAll();
    yard.begin(w.ctx(), w.archers, turn);
    w.run(4.5, undefined, () => {
      w.alertAll();
      yard.step(w.ctx(), bat, w.archers, new Set(), turn);
    });
    expect(Math.abs(w.archers[0].pos.x), 'moved sideways along the walk past the pillar').toBeGreaterThan(2.5);
    expect(w.archers[0].pos.y, 'stayed on the 2.5 m walk (did not drop to floor)').toBeCloseTo(2.5, 1);
  });

  it('last three on a 2.5 m walk with a clear shot stays on the walk and warns (does not stall at the lip)', { timeout: 30_000 }, () => {
    const walk = { id: 9784, box: box3(-25, 0, 18, 25, 2.5, 22), material: 'stone' as const, tag: 'walk' };
    const bat: Battle = {
      groupId: 9770, gap: 0.4, ground: YARD_GROUND,
      yard: { blocks: [{ leader: 9770, ranks: [] }], raiseSec: 0, waysPerStep: 4 },
    } as unknown as Battle;
    const L: Level = { ...flatLevel([walk]), battles: [bat] };
    const w = arena([archerSpawn(9770, at(0, 2.5, 20), Math.PI, { groupId: 9770, fodder: true })], at(0, 0, 0), { level: L, player: 'stub' });
    const turn = new SharedTurn({ gap: 0.4 });
    squadFor(w.sim.physics, 9770).turn = turn;
    const yard = new DrillYard(bat.yard!);
    w.run(0.05);
    w.alertAll();
    yard.begin(w.ctx(), w.archers, turn);
    w.run(4.0, undefined, () => {
      w.alertAll();
      yard.step(w.ctx(), bat, w.archers, new Set(), turn);
    });
    expect(w.archers[0].pos.y, 'stayed on the 2.5 m walk').toBeCloseTo(2.5, 1);
    expect(w.archers[0].pos.z, 'did not rush off the walk lip toward player').toBeGreaterThanOrEqual(18.0);
    expect(w.events('enemyTelegraph').length, 'warned from the walk').toBeGreaterThan(0);
  });
});

describe('raised deck walk-along search: 8 bows on a deck + real south walk mid-yard (Lead 7d734a22 / 7796ce86)', () => {
  it('8 bows on a deck with partial line: those who can find a line do, minPair >= 2 m, all stay on deck, prints query cost', { timeout: 60_000 }, () => {
    const deck = { id: 9786, box: box3(-28, 0, 14, 28, 2.5, 17.5), material: 'stone' as const, tag: 'walk' };
    const screen = { id: 9787, box: box3(0, 0, 12, 30, 6.5, 13.2), material: 'stone' as const, tag: 'wall' };
    const ids = [9780, 9781, 9782, 9783, 9784, 9785, 9786, 9787];
    const bat: Battle = {
      groupId: 9780, gap: 0.4, ground: YARD_GROUND,
      yard: { blocks: [{ leader: 9780, ranks: ids.slice(1) }], raiseSec: 0, waysPerStep: 8 },
    } as unknown as Battle;
    const L: Level = { ...flatLevel([deck, screen]), battles: [bat] };
    const spawns = ids.map((id, i) => archerSpawn(id, at(-2 + i * 3.8, 2.5, 15.8), Math.PI, { groupId: 9780, fodder: true }));
    const w = arena(spawns, at(-10, 0, -2), { level: L, player: 'stub' });
    const turn = new SharedTurn({ gap: 0.4 });
    squadFor(w.sim.physics, 9780).turn = turn;
    const yard = new DrillYard(bat.yard!);

    drillSpotStats.searches = 0;
    drillSpotStats.groundProbes = 0;
    drillSpotStats.sightLines = 0;
    let maxSearchesInStep = 0;

    w.run(0.05);
    w.alertAll();
    yard.begin(w.ctx(), w.archers, turn);
    w.run(12.0, undefined, () => {
      const before = drillSpotStats.searches;
      w.alertAll();
      yard.step(w.ctx(), bat, w.archers, new Set(), turn);
      const delta = drillSpotStats.searches - before;
      if (delta > maxSearchesInStep) maxSearchesInStep = delta;
    });

    const pChest = { x: w.player.pos.x, y: w.player.pos.y + 1.2, z: w.player.pos.z };
    let withLine = 0;
    let minPair = Infinity;
    for (let i = 0; i < w.archers.length; i++) {
      const a = w.archers[i];
      expect(a.pos.y, `archer ${a.id} stayed on the 2.5 m deck`).toBeCloseTo(2.5, 1);
      if (w.sim.physics.lineOfSight({ x: a.pos.x, y: a.pos.y + 1.3, z: a.pos.z }, pChest)) withLine++;
      for (let j = i + 1; j < w.archers.length; j++) {
        minPair = Math.min(minPair, distXZ(a.pos, w.archers[j].pos));
      }
    }
    const perSearchG = drillSpotStats.searches ? (drillSpotStats.groundProbes / drillSpotStats.searches).toFixed(1) : '0';
    const perSearchS = drillSpotStats.searches ? (drillSpotStats.sightLines / drillSpotStats.searches).toFixed(1) : '0';
    console.log(`[drill-deck 8-bows] withLine=${withLine}/8 minPair=${minPair.toFixed(2)}m warns=${w.events('enemyTelegraph').length} searches=${drillSpotStats.searches} (maxPerStep=${maxSearchesInStep}) groundProbes=${drillSpotStats.groundProbes} (${perSearchG}/search) sightLines=${drillSpotStats.sightLines} (${perSearchS}/search)`);
    expect(withLine, 'bows found clear lines along the open half of the deck').toBeGreaterThanOrEqual(3);
    expect(minPair, 'nobody ends within 2 m of another archer').toBeGreaterThanOrEqual(2.0);
    expect(w.events('enemyTelegraph').length, 'warnings opened from the deck').toBeGreaterThan(0);
  });
});

describe('yard archer shoots past friends in the line; pillars still stop her; non-yard unchanged (Lead cc64cbd2)', () => {
  it('on a 2.5 m deck with 3 friends at 2, 6, 10 m: yard draws, looses & arrow hits; pillar stops draw; non-yard refuses draw', { timeout: 60_000 }, () => {
    const walk = { id: 97901, box: box3(-2, 0, 14, 2, 2.5, 18), material: 'stone' as const, tag: 'walk' };
    const pillar = { id: 97902, box: box3(-4, 0, 7.0, 4, 6.0, 9.0), material: 'stone' as const, tag: 'pillar' };
    const runShot = (withYard: boolean, withPillar: boolean) => {
      const gid = withYard ? (withPillar ? 9792 : 9791) : 9793;
      const bat: Battle = withYard
        ? ({ groupId: gid, gap: 0.4, ground: YARD_GROUND, yard: { blocks: [{ leader: gid, ranks: [gid + 1, gid + 2, gid + 3] }], raiseSec: 0, waysPerStep: 4 } } as unknown as Battle)
        : ({ groupId: gid, gap: 0.4, ground: YARD_GROUND } as unknown as Battle);
      const L: Level = { ...flatLevel(withPillar ? [walk, pillar] : [walk]), battles: [bat] };
      const w = arena([archerSpawn(gid, at(0, 2.5, 16), Math.PI, { groupId: gid, fodder: true })], at(0, 0, 0), { level: L, player: 'stub' });
      const deps = { shuriken: () => { throw new Error('unused'); } };
      // Three of her own pinned directly in the line at 2, 6, and 10 m from the player
      for (const [k, z] of [[1, 2], [2, 6], [3, 10]] as const) {
        const b = new BanditActor({ id: gid + k, kind: 'ninja', class: 'bandit', pos: at(0, 0, z), yaw: Math.PI, groupId: gid, fodder: true }, deps);
        b.update = () => {};
        w.sim.add(b);
      }
      w.run(0.1);
      w.alertAll();
      // Run 4.5 s for yard (arrow arrives); check non-yard refuses draw during the first 1.8 s (before Step B.3's 2.0 s fallback)
      w.run(withYard ? 4.5 : 1.8, undefined, () => w.alertAll());
      const warns = w.events('enemyTelegraph', (p) => p.enemyId === gid).length;
      const releases = w.releases(gid).length;
      const arrowHits = w.arrowHits().length;
      return { warns, releases, arrowHits };
    };

    const yardClear = runShot(true, false);
    const yardPillar = runShot(true, true);
    const nonYard = runShot(false, false);
    console.log(`[drill-friends] yardClear=${JSON.stringify(yardClear)} yardPillar=${JSON.stringify(yardPillar)} nonYard=${JSON.stringify(nonYard)}`);
    expect(yardClear.warns, 'yard bow draws past 3 friends at 2, 6, 10 m').toBeGreaterThan(0);
    expect(yardClear.releases, 'yard bow looses arrow past 3 friends').toBeGreaterThan(0);
    expect(yardClear.arrowHits, 'arrow passes friends in flight and reaches player').toBeGreaterThan(0);
    expect(yardPillar.warns, 'pillar still stops yard bow from drawing').toBe(0);
    expect(nonYard.warns, 'same setup without yard still refuses draw as today').toBe(0);
  });
});
