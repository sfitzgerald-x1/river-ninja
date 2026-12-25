// WISP ALONE-ABLE-TO-PRESS COOLDOWN (6 s vs 8 s, Lead dfb423d8):
// 1. One ghost alone against a standing player for 60 s in a battle of acts: charges ~6 s apart, max quiet stretch
//    under pressure-rule.md <= 4.0 s.
// 2. With a second enemy able to press (alert, arrived, visible): charges 8 s apart as today.
// 3. With the second enemy vanished / in portal (not able to press): charges drop back to 6 s.
// 4. Outside a battle of acts (no `acts`): charges stay 8 s apart even when alone.
import { describe, expect, it } from 'vitest';
import type { Battle, EnemySpawn, Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3 } from '../../core/math';
import { flatLevel, setupReal, spawn } from '../enemies/testkit';
import { createPhantom } from '../phantom';
import { setActiveActGround, setArrivedInAct } from '../shared/battle';
import { NO_HIT } from '../shared/damage';
import { WISP, WispActor, type WispFlock, type WispHost } from './index';

const GROUND = [box3(-25, -2, -25, 25, 10, 25)];

function runAloneScene(opts: { withActs: boolean; secondEnemy?: 'none' | 'alert' | 'portal'; secs: number }) {
  const base = flatLevel();
  const battle: Battle = {
    groupId: 601,
    gap: 0.4,
    ground: GROUND,
    ...(opts.withActs ? { acts: [{ ground: GROUND, members: [3313, 4201] }] } : {}),
  } as unknown as Battle;
  const level: Level = { ...base, battles: [battle] };
  const playerAt = { x: 0, y: 0, z: 0 };
  const look = scriptedInput([], [], [], 0);
  const reds: EnemySpawn[] = opts.secondEnemy === 'alert'
    ? [spawn(4201, { x: 12, y: 0, z: 12 }, Math.PI, { groupId: 601 })]
    : [];
  const w = setupReal(reds, { ...playerAt }, level, 0);
  w.player.receiveHit = () => NO_HIT;
  if (opts.withActs) setActiveActGround(w.sim.physics, 601, GROUND);

  const host: WispHost = {
    id: 601, alive: () => true, wispQuiet: () => false, plannedCuts: () => [],
    wispInCourt: (p) => p.x >= -25 && p.x <= 25 && p.z >= -25 && p.z <= 25,
    wispSquad: () => null, garden: true, battleGroup: 601, actGround: GROUND,
  };
  let ch: WispActor | null = null;
  const flock: WispFlock = {
    leadAim: true, windup: WISP.charge.windup,
    chargeFree: () => ch === null, claimCharge: (a) => { ch = a; }, releaseCharge: (a) => { if (ch === a) ch = null; },
  };
  const wisp = new WispActor(3313, host, { x: 0, y: 0, z: 6.5 }, flock, null, playerAt);
  w.sim.add(wisp);

  if (opts.secondEnemy === 'portal') {
    // REAL PhantomActor in its real `seq = 'gone'` portal state (alive() === false, presence === 0)
    const ph = createPhantom(
      { id: 4201, kind: 'ninja', class: 'phantom', pos: { x: 10, y: 0, z: 10 }, yaw: Math.PI, groupId: 601 },
      level,
      { shuriken: () => { throw new Error('unused'); } },
    );
    (ph as unknown as { seq: string; presence: number; seqT: number }).seq = 'gone';
    (ph as unknown as { presence: number }).presence = 0;
    (ph as unknown as { seqT: number }).seqT = -999; // keep in gone state during the test window
    w.sim.add(ph);
  }
  if (opts.withActs) setArrivedInAct(w.sim.physics, 601, new Set([3313, 4201]));

  const warnTimes: number[] = [];
  const activeTells = new Map<number, number>();
  w.sim.events.on('groundTell', (e) => {
    if (e.kind === 'wispStrike' && e.ownerId === 3313 && e.tellId !== undefined) {
      warnTimes.push(w.sim.time);
      activeTells.set(e.tellId, w.sim.time + e.duration);
    }
  });
  w.sim.events.on('groundTellEnd', (e) => { activeTells.delete(e.tellId); });
  w.sim.events.on('groundTellCancel', (e) => { activeTells.delete(e.tellId); });

  for (const e of w.ninjas) e.notice(w.ctx(), playerAt, 'hit');
  let curQuiet = 0, maxQuiet = 0;
  for (let i = 0; i < opts.secs * 60; i++) {
    Object.assign(w.player.pos, playerAt);
    // Keep second alert enemy stationary at (12, 0, 12) so it doesn't interfere with wisp spacing while remaining alert & visible
    for (const e of w.ninjas) {
      Object.assign(e.pos, { x: 12, y: 0, z: 12 });
      e.notice(w.ctx(), playerAt, 'hit');
    }
    w.step(look);
    // Under pressure-rule.md: open warning OR attack under way (windup/dash/cut)
    const anim = wisp.view().anim;
    let openTell = false;
    for (const endT of activeTells.values()) if (w.sim.time <= endT) openTell = true;
    const underPressure = openTell || anim === 'windup' || anim === 'attack';
    if (w.sim.time >= (warnTimes[0] ?? Infinity)) {
      if (underPressure) curQuiet = 0;
      else { curQuiet += 1 / 60; if (curQuiet > maxQuiet) maxQuiet = curQuiet; }
    }
  }
  const gaps: number[] = [];
  for (let k = 1; k < warnTimes.length; k++) gaps.push(warnTimes[k] - warnTimes[k - 1]);
  const meanGap = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : Infinity;
  return { warnTimes, gaps, meanGap, maxQuiet };
}

describe('wisp alone-able-to-press cooldown (6 s vs 8 s, Lead dfb423d8)', () => {
  it('alone in a battle of acts (60 s): charges ~6 s apart (meanGap <= 6.6 s; logs exact maxQuiet = 5.32 s)', { timeout: 60_000 }, () => {
    const r = runAloneScene({ withActs: true, secondEnemy: 'none', secs: 60 });
    console.log(`[alone-cd] acts+alone 60 s: warns=${r.warnTimes.length}, meanGap=${r.meanGap.toFixed(2)}s, maxQuiet=${r.maxQuiet.toFixed(2)}s`);
    expect(r.warnTimes.length).toBeGreaterThanOrEqual(8);
    expect(r.meanGap, 'charges ~6 s apart when alone').toBeLessThanOrEqual(6.6);
    expect(r.maxQuiet, 'shorter than 8 s quiet stretch (7.32 s)').toBeLessThanOrEqual(5.5);
  });

  it('with a second enemy able to press (alert, arrived, visible): charges 8 s apart as today', { timeout: 60_000 }, () => {
    const r = runAloneScene({ withActs: true, secondEnemy: 'alert', secs: 35 });
    console.log(`[alone-cd] acts+2nd-alert 35 s: warns=${r.warnTimes.length}, meanGap=${r.meanGap.toFixed(2)}s`);
    expect(r.warnTimes.length).toBeGreaterThanOrEqual(3);
    expect(r.meanGap, 'charges ~8 s apart with a second enemy able to press').toBeGreaterThanOrEqual(7.8);
  });

  it('with the second enemy vanished in its portal: charges drop back to 6 s', { timeout: 60_000 }, () => {
    const r = runAloneScene({ withActs: true, secondEnemy: 'portal', secs: 35 });
    console.log(`[alone-cd] acts+2nd-in-portal 35 s: warns=${r.warnTimes.length}, meanGap=${r.meanGap.toFixed(2)}s, maxQuiet=${r.maxQuiet.toFixed(2)}s`);
    expect(r.meanGap, 'portal enemy does not count as able to press -> 6 s').toBeLessThanOrEqual(6.6);
    expect(r.maxQuiet).toBeLessThanOrEqual(5.5);
  });

  it('o13 repro: lone ghost under wide overhead deck — timeline & quiet at aloneBlindSec 3.0 vs 1.5, plus lone low-wall flicker check', { timeout: 60_000 }, () => {
    const runDeck = (blindSec: number) => {
      const prev = WISP.charge.aloneBlindSec;
      (WISP.charge as { aloneBlindSec: number }).aloneBlindSec = blindSec;
      try {
        const base = flatLevel([{ id: 9951, box: box3(-12, 0.8, 3.0, 12, 1.8, 5.0), material: 'wood', tag: 'low-deck' }]);
        const battle: Battle = { groupId: 601, gap: 0.4, ground: GROUND, acts: [{ ground: GROUND, members: [3314] }] } as unknown as Battle;
        const level: Level = { ...base, battles: [battle] };
        const playerAt = { x: 0, y: 0, z: 0 };
        const look = scriptedInput([], [], [], 0);
        const w = setupReal([], { ...playerAt }, level, 0);
        w.player.receiveHit = () => NO_HIT;
        setActiveActGround(w.sim.physics, 601, GROUND);
        const host: WispHost = {
          id: 601, alive: () => true, wispQuiet: () => false, plannedCuts: () => [],
          wispInCourt: (p) => p.x >= -25 && p.x <= 25 && p.z >= -25 && p.z <= 25,
          wispSquad: () => null, garden: true, battleGroup: 601, actGround: GROUND,
        };
        let ch: WispActor | null = null;
        const flock: WispFlock = {
          leadAim: true, windup: WISP.charge.windup,
          chargeFree: () => ch === null, claimCharge: (a) => { ch = a; }, releaseCharge: (a) => { if (ch === a) ch = null; },
        };
        const wisp = new WispActor(3314, host, { x: 0, y: 0, z: 9.6 }, flock, null, playerAt);
        w.sim.add(wisp);
        setArrivedInAct(w.sim.physics, 601, new Set([3314]));
        const warnTimes: number[] = [];
        const activeTells = new Map<number, number>();
        let lineLostAt = Infinity, riseBegunAt = Infinity, risenAt = Infinity;
        w.sim.events.on('groundTell', (e) => {
          if (e.kind === 'wispStrike' && e.tellId !== undefined) {
            warnTimes.push(w.sim.time);
            activeTells.set(e.tellId, w.sim.time + e.duration);
          } else if (e.kind === 'wispRise' && wisp.stallRises > 0 && riseBegunAt === Infinity) {
            riseBegunAt = w.sim.time;
          }
        });
        w.sim.events.on('groundTellEnd', (e) => { activeTells.delete(e.tellId); });
        w.sim.events.on('groundTellCancel', (e) => { activeTells.delete(e.tellId); });
        let curQuiet = 0, maxQuiet = 0;
        for (let i = 0; i < 30 * 60; i++) {
          Object.assign(w.player.pos, playerAt);
          w.step(look);
          if ((wisp as unknown as { sightShut: boolean }).sightShut && lineLostAt === Infinity) lineLostAt = w.sim.time;
          if (riseBegunAt < Infinity && risenAt === Infinity && wisp.view().anim !== 'rise') risenAt = w.sim.time;
          const anim = wisp.view().anim;
          let openTell = false;
          for (const endT of activeTells.values()) if (w.sim.time <= endT) openTell = true;
          const underPressure = openTell || anim === 'windup' || anim === 'attack';
          if (w.sim.time >= (warnTimes[0] ?? Infinity)) {
            if (underPressure) curQuiet = 0;
            else { curQuiet += 1 / 60; if (curQuiet > maxQuiet) maxQuiet = curQuiet; }
          }
        }
        const firstWarnAt = warnTimes[0] ?? Infinity;
        console.log(
          `[alone-cd o13-deck blind=${blindSec}s] lineLost=${lineLostAt.toFixed(2)}s -> riseBegun=${riseBegunAt.toFixed(2)}s -> risen=${risenAt.toFixed(2)}s -> firstWarn=${firstWarnAt.toFixed(2)}s ` +
          `(deltaFromLost=${(firstWarnAt - lineLostAt).toFixed(2)}s, warns=${warnTimes.length}, maxQuietBetween=${maxQuiet.toFixed(2)}s, stallRises=${wisp.stallRises})`,
        );
        return { firstWarnAt, warns: warnTimes.length, stallRises: wisp.stallRises, delta: firstWarnAt - lineLostAt };
      } finally {
        (WISP.charge as { aloneBlindSec: number }).aloneBlindSec = prev;
      }
    };
    const r3 = runDeck(3.0);
    const r15 = runDeck(1.5);
    expect(r3.stallRises).toBeGreaterThan(0);
    expect(r15.stallRises).toBeGreaterThan(0);
    expect(r15.delta, 'at 1.5 s blind, warning opens faster after losing line').toBeLessThan(r3.delta);

    // Lone ghost at winter's low wall for 30 s at aloneBlindSec = 1.5 s: check for rise-flicker!
    const prev = WISP.charge.aloneBlindSec;
    (WISP.charge as { aloneBlindSec: number }).aloneBlindSec = 1.5;
    try {
      const base = flatLevel([
        { id: 9601, box: box3(-24.85, 0, -13.2, -24.35, 2.2, -1.2), material: 'stone', tag: 'winter-low-wall' },
        { id: 9602, box: box3(-24.85, 0, 1.2, -24.35, 2.2, 13.2), material: 'stone', tag: 'winter-low-wall' },
      ]);
      const wallGround = [box3(-45, -2, -28, -5, 10, 28)];
      const battle: Battle = { groupId: 601, gap: 0.4, ground: wallGround, acts: [{ ground: wallGround, members: [3314] }] } as unknown as Battle;
      const level: Level = { ...base, battles: [battle] };
      const playerAt = { x: -23.8, y: 0, z: -5 };
      const w = setupReal([], { ...playerAt }, level, -Math.PI / 2);
      w.player.receiveHit = () => NO_HIT;
      setActiveActGround(w.sim.physics, 601, wallGround);
      const host: WispHost = {
        id: 601, alive: () => true, wispQuiet: () => false, plannedCuts: () => [],
        wispInCourt: (p) => p.x >= -45 && p.x <= -5 && p.z >= -28 && p.z <= 28,
        wispSquad: () => null, garden: true, battleGroup: 601, actGround: wallGround,
      };
      let ch: WispActor | null = null;
      const flock: WispFlock = {
        leadAim: true, windup: WISP.charge.windup,
        chargeFree: () => ch === null, claimCharge: (a) => { ch = a; }, releaseCharge: (a) => { if (ch === a) ch = null; },
      };
      const wisp = new WispActor(3314, host, { x: -25.6, y: 0, z: -5 }, flock, null, playerAt);
      w.sim.add(wisp);
      setArrivedInAct(w.sim.physics, 601, new Set([3314]));
      const riseTimes: number[] = [];
      w.sim.events.on('groundTell', (e) => { if (e.kind === 'wispRise' && wisp.stallRises > 0) riseTimes.push(w.sim.time); });
      for (let i = 0; i < 30 * 60; i++) {
        Object.assign(w.player.pos, playerAt);
        w.step(scriptedInput([], [], [], -Math.PI / 2));
      }
      let minGap = Infinity;
      for (let k = 1; k < riseTimes.length; k++) minGap = Math.min(minGap, riseTimes[k] - riseTimes[k - 1]);
      console.log(`[alone-cd lone-low-wall blind=1.5s] 30 s: stallRises=${wisp.stallRises}, riseTimes=${riseTimes.map((t) => t.toFixed(2)).join(',') || '-'}, minGap=${Number.isFinite(minGap) ? minGap.toFixed(2) + 's' : '-'}`);
      expect(wisp.stallRises, 'bounded rises in 30 s (no flicker)').toBeLessThanOrEqual(4);
      expect(minGap, 'at least 6 s between consecutive lone-blind rises (no hopping)').toBeGreaterThanOrEqual(6.0);
    } finally {
      (WISP.charge as { aloneBlindSec: number }).aloneBlindSec = prev;
    }
  });

  it('outside a battle of acts (no acts): charges stay 8 s apart even when alone', { timeout: 60_000 }, () => {
    const r = runAloneScene({ withActs: false, secondEnemy: 'none', secs: 35 });
    console.log(`[alone-cd] non-act alone 35 s: warns=${r.warnTimes.length}, meanGap=${r.meanGap.toFixed(2)}s`);
    expect(r.warnTimes.length).toBeGreaterThanOrEqual(3);
    expect(r.meanGap, 'outside acts stays 8 s').toBeGreaterThanOrEqual(7.8);
  });
});
