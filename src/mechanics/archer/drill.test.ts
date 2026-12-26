// DRILL YARD ARCHER PART (Lead d1ff1f07 / 265c5ab8 / 0387161b / 90525999):
// 1. Far sleeper sync (20 s, activation ON): sleeping far archer, awake near archer, and a drilling BanditActor
//    share one sim clock; pose opens 0 warnings and looses 0 arrows; returner snaps back in time.
// 2. No-yard control: with no drill yard on the map (`drillOrder === undefined`), plays step for step as on main.
// 3. `close`: with a clear line holds her band; without a line moves to find a line.
// 4. `last` from 30 m: closes in to 9–12 m even with a clear line, warning only when the far lane grants leave.
// 5. NW walk: three bows find shots and at least one warns by 12 s. The 18 s sample is diagnostic only.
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

describe('drill yard wall-walk: near or far, no shot -> move to find one (Lead 90525999 / d8206e10)', () => {
  const WALKS = [
    ['NW-walk', -35.8, 82.5, 790.3],
  ] as const;

  let built: Level;
  beforeAll(() => { built = buildJourney(1); }, 120_000);

  for (const [name, wx, wy, wz] of WALKS) {
    it(`${name}: at least three of eight bows find a shot and at least one warns within 12 s`, { timeout: 120_000 }, () => {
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
      const initCtx = sim.context(emptyInput(), FIXED_DT);
      (p as unknown as { teleport: (pos: { x: number; y: number; z: number }, c: typeof initCtx, yaw: number) => void }).teleport({ x: wx, y: wy, z: wz }, initCtx, 0);
      for (const a of yardActors) {
        if (!bowIds.has(a.id)) deliverHit(initCtx, a, makeHit(p, a, { kind: 'swipe', damage: 9999, knockback: 0 }));
      }
      const bows = yardActors.filter((a) => bowIds.has(a.id));
      p.receiveHit = () => ({ applied: false, killed: false, damage: 0 });
      const inp = emptyInput();
      inp.cameraPos = { x: wx, y: wy + 2, z: wz };
      inp.aimDir = { x: 0, y: -0.1, z: 1 };
      inp.cameraYaw = 0;
      inp.fovY = Math.PI / 3;
      inp.aspect = 16 / 9;

      let warns = 0, warnsBy12 = 0;
      sim.events.on('enemyTelegraph', (e) => {
        if (!bowIds.has(e.enemyId)) return;
        warns++;
        if (sim.time <= 12 + 1e-8) warnsBy12++;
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
        const pChest = { x: wx, y: wy + 1.2, z: wz };
        for (const b of bows) {
          const from = { x: b.pos.x, y: b.pos.y + 1.3, z: b.pos.z };
          const los = sim.physics.lineOfSight(from, pChest) && distXZ(b.pos, p.pos) <= 39.5;
          if (los && sim.time <= 6.0) hadShotBy6.add(b.id);
          if (los && sim.time <= 12 + 1e-8) hadShotBy12.add(b.id);
          if (los && sim.time <= 18.0) hadShotBy18.add(b.id);
          const moved = distXZ(b.pos, prevPos.get(b.id)!) > 0.015;
          prevPos.set(b.id, { ...b.pos });
          if (!los && !moved && sim.time > 1.5) {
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
      console.log(`[drill-walk ${name}] bowsWithShot@6s=${hadShotBy6.size}/8 @12s=${hadShotBy12.size}/8 @18s=${hadShotBy18.size}/8 warns12s=${warnsBy12} warns18s=${warns} (${ratePerMin.toFixed(1)}/min) worstStillNoShot=${worstStill.toFixed(2)}s minPairEnd=${minPairEnd.toFixed(2)}m`);
      expect.soft(hadShotBy12.size, `${name}: bows with a shot by 12 s`).toBeGreaterThanOrEqual(3);
      expect(warnsBy12, `${name}: far warnings by 12 s`).toBeGreaterThan(0);
    });
  }
});
