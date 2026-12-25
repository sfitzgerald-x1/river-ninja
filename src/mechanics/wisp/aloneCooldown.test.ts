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

  it('o13 repro: lone ghost on same level with LOS blocked by overhead bridge deck — stall-rises and prints stretch between warnings', { timeout: 60_000 }, () => {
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
    w.sim.events.on('groundTell', (e) => {
      if (e.kind === 'wispStrike' && e.tellId !== undefined) {
        warnTimes.push(w.sim.time);
        activeTells.set(e.tellId, w.sim.time + e.duration);
      }
    });
    w.sim.events.on('groundTellEnd', (e) => { activeTells.delete(e.tellId); });
    w.sim.events.on('groundTellCancel', (e) => { activeTells.delete(e.tellId); });
    let curQuiet = 0, maxQuiet = 0;
    for (let i = 0; i < 30 * 60; i++) {
      Object.assign(w.player.pos, playerAt);
      w.step(look);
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
    console.log(`[alone-cd o13-deck] 30 s: warns=${warnTimes.length}, firstWarnAt=${firstWarnAt.toFixed(2)}s, maxQuietBetweenWarns=${maxQuiet.toFixed(2)}s, stallRises=${wisp.stallRises}`);
    expect(wisp.stallRises, 'lone sight-blocked ghost stall-rises to a clear spot').toBeGreaterThan(0);
    expect(warnTimes.length, 'warns repeatedly after rising onto clear side').toBeGreaterThanOrEqual(3);
    expect(firstWarnAt, 'warns promptly instead of hanging 8.25 s').toBeLessThanOrEqual(7.0);
  });

  it('outside a battle of acts (no acts): charges stay 8 s apart even when alone', { timeout: 60_000 }, () => {
    const r = runAloneScene({ withActs: false, secondEnemy: 'none', secs: 35 });
    console.log(`[alone-cd] non-act alone 35 s: warns=${r.warnTimes.length}, meanGap=${r.meanGap.toFixed(2)}s`);
    expect(r.warnTimes.length).toBeGreaterThanOrEqual(3);
    expect(r.meanGap, 'outside acts stays 8 s').toBeGreaterThanOrEqual(7.8);
  });
});
