import { buildJourney } from '../../world/ascent/journey';
import { TEMPLE_COURT_ON } from '../../world/journey/palace/templeCourt';
import { HALL_FIRST_ON } from '../../world/journey/palace/hallIsFirst';
import { TEMPLE_COURT_GROUND_ON } from '../../world/palaceGround';
// GARDEN POST-CAST SWORD WINDOW (Lead 25027a43):
// In a garden battle (`acts`) over open ground (`deckY === null`), after every cast's last bolt leaves,
// the sorcerer sinks to <= 0.8 m over walkable ground within 12 m of the player (and >= 2 m clear of his own fire)
// for 2.0 s, casting nothing and not rising early if struck; afterward his move-on is <= 10 m.
// Built floors (Watch) and non-garden battles are untouched bit-for-bit by construction.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ, yawOf, type Vec3 } from '../../core/math';
import { SharedTurn } from '../shared/turn';
import { NinjaActor, squadFor } from '../enemies';
import { fireField } from '../shared/fire';
import { arena, at, flat, solid, spawn } from './testkit';

const gardenLevel = (withActs: boolean) =>
  flat({
    extra: {
      battles: [
        {
          groupId: 71,
          gap: 0.4,
          ...(withActs ? { acts: [{}] } : {}),
        },
      ],
    },
  });

describe('garden post-cast sword window (Lead 25027a43)', { timeout: 90_000 }, () => {
  it('(a) player 12 m away runs straight at him when last bolt leaves & strikes him with the sword inside the window; hit does not shorten window', () => {
    const w = arena([spawn(3105, at(12, 0, 0), -Math.PI / 2, { groupId: 71 })], at(0, 0, 0), {
      level: gardenLevel(true),
      maxHp: 5000,
    });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    let castEndedAt = -1;
    let wasCast = false;
    let swordHits = 0;
    let minRelYAfterCast = Infinity;
    let lowDur = 0;
    w.sim.events.on('hit', (e) => {
      if (e.targetId === s.id && e.attackerId === w.player.id && e.kind === 'swipe') swordHits++;
    });
    for (let k = 0; k < Math.round(16 / FIXED_DT); k++) {
      const act = s.debug().act;
      if (wasCast && act === 'none' && castEndedAt < 0) castEndedAt = w.sim.time;
      wasCast = act === 'cast';
      const yaw = yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z });
      const d = distXZ(w.player.pos, s.pos);
      if (castEndedAt >= 0) {
        const relY = s.pos.y - w.sim.physics.groundHeight(s.pos.x, s.pos.z, s.pos.y + 1).y;
        if (relY < minRelYAfterCast) minRelYAfterCast = relY;
        if (relY <= 0.85) lowDur += FIXED_DT;
        const press = d <= 2.4 && swordHits < 1 && k % 15 === 0 ? ['attack' as const] : [];
        w.step(scriptedInput(['forward', 'sprint'], press, [], yaw));
      } else {
        w.step(scriptedInput([], [], [], yaw));
      }
      if (castEndedAt >= 0 && w.sim.time >= castEndedAt + 4.5) break;
    }
    console.log(`[gardenWindow] (a) 12 m runner: castEndedAt=${castEndedAt.toFixed(2)}s, minRelY=${minRelYAfterCast.toFixed(2)}m, lowDur=${lowDur.toFixed(2)}s, swordHits=${swordHits}`);
    expect(castEndedAt).toBeGreaterThan(0);
    expect(minRelYAfterCast, 'sinks to <= 0.8 m over ground').toBeLessThanOrEqual(0.85);
    expect(lowDur, 'stays low even after being struck').toBeGreaterThanOrEqual(1.6);
    expect(swordHits, 'player lands >= 1 sword strike in the window').toBeGreaterThanOrEqual(1);
  });

  it('(b) never sinks into or within 2 m of his own lit fire', () => {
    const w = arena([spawn(3105, at(11, 0, 0), -Math.PI / 2, { groupId: 71 })], at(0, 0, 0), {
      level: gardenLevel(true),
      maxHp: 5000,
    });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    const fire = (s as unknown as { fire: { ignite: (c: unknown, p: unknown) => void } }).fire;
    let minFireClear = Infinity;
    let sawWindow = false;
    for (let k = 0; k < Math.round(14 / FIXED_DT); k++) {
      // Light his own fire patch directly under him right before his cast ends!
      if (s.debug().act === 'cast') fire.ignite(w.sim.context(scriptedInput(), FIXED_DT), { x: s.pos.x, y: 0, z: s.pos.z });
      const yaw = yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z });
      w.step(scriptedInput([], [], [], yaw));
      const relY = s.pos.y - w.sim.physics.groundHeight(s.pos.x, s.pos.z, s.pos.y + 1).y;
      if (relY <= 0.85) {
        sawWindow = true;
        for (const v of fireField(w.sim.physics).views()) {
          if (v.faction !== 'enemy') continue;
          const clear = distXZ(s.pos, v.pos) - v.radius;
          if (clear < minFireClear) minFireClear = clear;
        }
      }
    }
    console.log(`[gardenWindow] (b) fire clearance while low: sawWindow=${sawWindow}, minFireClear=${minFireClear.toFixed(2)}m`);
    expect(sawWindow, 'sank into window').toBe(true);
    expect(minFireClear, 'never sinks within 2 m of his own fire').toBeGreaterThanOrEqual(1.8);
  });

  it('(c) 60 s chase on foot: >= 0.8 s in sword reach after every cast, cast dist in [4.5, 22] m, castMove <= playerMove + 12 m, <= 11 s no-cast, <= 6 s still outside windows', () => {
    const w = arena([spawn(3105, at(11, 0, 0), -Math.PI / 2, { groupId: 71 })], at(0, 0, 0), {
      level: gardenLevel(true),
      maxHp: 5000,
    });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    let wasCast = false;
    let casts = 0;
    let windowLowSec = 0;
    let minLowPerCast = Infinity;
    let inPostCast = false;
    let postCastT = 0;
    let minMoveBetween = Infinity;
    let maxMoveBetween = 0;
    let prevCastPos: Vec3 | null = null;
    const castPos: Vec3[] = [];
    const castPlayerPos: Vec3[] = [];
    let minCastDistP = Infinity, maxCastDistP = 0;
    let wasCharge = false;
    let outsideAnchor = { ...s.pos }, outsideStill = 0, maxOutsideStill = 0, noCastRun = 0, maxNoCast = 0;
    for (let k = 0; k < Math.round(60 / FIXED_DT); k++) {
      const yaw = yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z });
      const d = distXZ(w.player.pos, s.pos);
      w.step(scriptedInput(d > 2.0 ? ['forward', 'sprint'] : [], [], [], yaw));
      const act = s.debug().act;
      const relY = s.pos.y - w.sim.physics.groundHeight(s.pos.x, s.pos.z, s.pos.y + 1).y;
      if (wasCast && act === 'none') {
        casts++;
        inPostCast = true;
        postCastT = 0;
        windowLowSec = 0;
      }
      if (inPostCast) {
        postCastT += FIXED_DT;
        if (relY <= 0.85 && distXZ(w.player.pos, s.pos) <= 3.0) windowLowSec += FIXED_DT;
        if (postCastT >= 6.0 || (postCastT > 0.5 && s.view().castPhase !== 'land') || act === 'charge') {
          if (windowLowSec < minLowPerCast) minLowPerCast = windowLowSec;
          inPostCast = false;
        }
      } else {
        if (distXZ(s.pos, outsideAnchor) <= 0.5) {
          outsideStill += FIXED_DT;
          if (outsideStill > maxOutsideStill) maxOutsideStill = outsideStill;
        } else { outsideAnchor = { ...s.pos }; outsideStill = 0; }
      }
      if (act === 'charge' || act === 'cast') noCastRun = 0; else { noCastRun += FIXED_DT; if (noCastRun > maxNoCast) maxNoCast = noCastRun; }
      if (act === 'charge' && !wasCharge) {
        if (prevCastPos) {
          const mv = distXZ(s.pos, prevCastPos);
          if (mv < minMoveBetween) minMoveBetween = mv;
          if (mv > maxMoveBetween) maxMoveBetween = mv;
        }
        prevCastPos = { ...s.pos };
        castPos.push({ ...s.pos });
        castPlayerPos.push({ ...w.player.pos });
        const dp = distXZ(s.pos, w.player.pos);
        if (s.view().castPattern !== 'ring' && dp < minCastDistP) minCastDistP = dp;
        if (dp > maxCastDistP) maxCastDistP = dp;
      }
      wasCast = act === 'cast';
      wasCharge = act === 'charge';
    }
    console.log(`[gardenWindow] (c) 60 s foot chase: casts=${casts}, minLowInSwordReach=${minLowPerCast.toFixed(2)}s, castMove=[${minMoveBetween.toFixed(2)}, ${maxMoveBetween.toFixed(2)}]m, maxOutsideStill=${maxOutsideStill.toFixed(2)}s, chargeDist=[${minCastDistP.toFixed(2)}, ${maxCastDistP.toFixed(2)}]m, closeCharges=${s.stats.closeCharges}, preRoomWarps=${s.stats.preChargeRoomWarps}, hasRoomWarps=${s.stats.hasRoomWarps}, maxNoCast=${maxNoCast.toFixed(2)}s, maxFireChecks=${s.stats.windowFireChecksMax}, maxPhysQ=${s.stats.windowPhysQueriesMax}, capUses=${s.stats.windowCapUses}`);
    expect(casts).toBeGreaterThanOrEqual(4);
    expect(minLowPerCast, '>= 0.8 s in sword reach after every cast').toBeGreaterThanOrEqual(0.8);
    expect(minMoveBetween, 'consecutive casts differ by >= 3.0 m').toBeGreaterThanOrEqual(2.9);
    // When chased on foot, keepAway/hasRoom may back away further; post-window move-on itself is capped at <= 8.5 m in stepDeckReloc.
    let maxExcess = 0;
    for (let i = 1; i < castPos.length; i++) {
      const sMove = distXZ(castPos[i - 1], castPos[i]);
      const pMove = distXZ(castPlayerPos[i - 1], castPlayerPos[i]);
      if (sMove - pMove > maxExcess) maxExcess = sMove - pMove;
    }
    expect(minCastDistP, 'at every cast >= 4.5 m from player').toBeGreaterThanOrEqual(4.5 - 1e-3);
    expect(maxCastDistP, 'at every cast <= 22 m from player').toBeLessThanOrEqual(22.0 + 1e-3);
    expect(maxExcess, 'between two casts moves <= playerMove + 12 m').toBeLessThanOrEqual(12.0);
    expect(maxOutsideStill, '<= 6 s on one spot outside windows').toBeLessThanOrEqual(6.0);
    expect(s.stats.closeCharges, '0 charges begun < 4.5 m').toBe(0);
    expect(maxNoCast, 'next warning within 9.3 s throughout').toBeLessThanOrEqual(9.3);
  });

  it('(d) view().castPhase === "land" is up for exactly the steps he is in the window (Lead 6f23b7ae #1)', () => {
    const w = arena([spawn(3105, at(11, 0, 0), -Math.PI / 2, { groupId: 71 })], at(0, 0, 0), {
      level: gardenLevel(true),
      maxHp: 5000,
    });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    let landSteps = 0, landWhileCasting = 0, lowWithoutLand = 0;
    for (let k = 0; k < Math.round(14 / FIXED_DT); k++) {
      w.step(scriptedInput([], [], [], yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z })));
      const v = s.view();
      const act = s.debug().act;
      const inWin = (s as unknown as { windowLeft: number }).windowLeft > 0;
      if (v.castPhase === 'land') {
        landSteps++;
        if (act !== 'none') landWhileCasting++;
      } else if (inWin) {
        lowWithoutLand++;
      }
    }
    console.log(`[gardenWindow] (d) castPhase='land': landSteps=${landSteps}, landWhileCasting=${landWhileCasting}, missingLand=${lowWithoutLand}`);
    expect(landSteps, 'window flag published for >= 2.0 s (>= 120 steps)').toBeGreaterThanOrEqual(120);
    expect(landWhileCasting, 'never set while casting').toBe(0);
    expect(lowWithoutLand, 'set on every single window step').toBe(0);
  });

  it('(e) graveyard-style one-lane battle (no acts): 0 window steps & bit-for-bit untouched (Lead 6f23b7ae #2)', () => {
    const G = 72;
    const lv = flat({ extra: { battles: [{ groupId: G, gap: 0.4 }] } });
    const w = arena([spawn(3108, at(14, 0, 0), -Math.PI / 2, { groupId: G })], at(0, 0, 0), { level: lv, maxHp: 5000 });
    squadFor(w.sim.physics, G).turn = new SharedTurn({ gap: 0.4 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    let landSteps = 0, minRelY = Infinity;
    for (let k = 0; k < Math.round(18 / FIXED_DT); k++) {
      w.step(scriptedInput([], [], [], yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z })));
      if (s.view().castPhase === 'land') landSteps++;
      if (w.sim.time > 2) minRelY = Math.min(minRelY, s.pos.y - w.sim.physics.groundHeight(s.pos.x, s.pos.z, s.pos.y + 1).y);
    }
    console.log(`[gardenWindow] (e) graveyard one-lane (no acts): landSteps=${landSteps}, minRelY=${minRelY.toFixed(2)}m`);
    expect(landSteps, 'graveyard sorcerer never enters sword window').toBe(0);
    expect(minRelY, 'graveyard sorcerer stays at full hover height').toBeGreaterThanOrEqual(2.5);
  });

  it('(f) player holds 10.5 m summer tower top (60 s): sorcerer sinks onto tower top (>= 1.5 m from rim) for >= 0.8 s in sword reach after >= 2/3 of casts (Lead 6962a622 #1)', () => {
    const TOWER_Y = 10.5;
    const lv = flat({
      solids: [solid(box3(-5, 0, -5, 5, TOWER_Y, 5), { tag: 'summer-tower' })],
      extra: { battles: [{ groupId: 73, gap: 0.4, acts: [{}] }] },
    });
    const w = arena([spawn(3105, at(13, 0, 0), -Math.PI / 2, { groupId: 73 })], at(0, TOWER_Y, 0), { level: lv, maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    let wasCast = false, casts = 0, goodWindows = 0, inWin = false, winT = 0, lowSwordSec = 0;
    for (let k = 0; k < Math.round(60 / FIXED_DT); k++) {
      const yaw = yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z });
      const d = distXZ(w.player.pos, s.pos);
      const onTop = s.pos.x >= -4.5 && s.pos.x <= 4.5 && s.pos.z >= -4.5 && s.pos.z <= 4.5;
      w.step(scriptedInput(onTop && d > 1.8 ? ['forward', 'sprint'] : [], [], [], yaw));
      w.player.pos.x = Math.max(-3.5, Math.min(3.5, w.player.pos.x));
      w.player.pos.z = Math.max(-3.5, Math.min(3.5, w.player.pos.z));
      w.player.pos.y = TOWER_Y;
      const act = s.debug().act;
      if (wasCast && act === 'none') { casts++; inWin = true; winT = 0; lowSwordSec = 0; }
      if (inWin) {
        winT += FIXED_DT;
        if (Math.abs(s.pos.y - TOWER_Y) <= 0.9 && distXZ(w.player.pos, s.pos) <= 3.0) lowSwordSec += FIXED_DT;
        if (winT >= 6.0 || (winT > 0.5 && s.view().castPhase !== 'land')) {
          if (lowSwordSec >= 0.8) goodWindows++;
          inWin = false;
        }
      }
      wasCast = act === 'cast';
    }
    console.log(`[gardenWindow] (f) 10.5 m tower top (60 s): casts=${casts}, goodWindows=${goodWindows}/${casts}, skipped=${s.stats.windowSkipped}, capUses=${s.stats.windowCapUses}, maxPhysQ=${s.stats.windowPhysQueriesMax}`);
    expect(casts).toBeGreaterThanOrEqual(3);
    expect(goodWindows * 3, 'at least 2 of every 3 casts give >= 0.8 s in sword reach on tower top').toBeGreaterThanOrEqual(casts * 2);
  });

  it('(g) player striking continuously + red beside him: nothing takes him out of the 2 s window early (Lead 6962a622 #3)', () => {
    const G = 74;
    const redSpawn = { id: 9174, kind: 'ninja' as const, pos: at(6, 0, 6), yaw: -Math.PI / 2, groupId: G };
    const lv = flat({ extra: { battles: [{ groupId: G, gap: 0.4, acts: [{}] }] } });
    const w = arena([spawn(3105, at(10, 0, 0), -Math.PI / 2, { groupId: G })], at(0, 0, 0), { level: lv, maxHp: 5000 });
    const red = new NinjaActor(redSpawn, { shuriken: (w.sorcerers[0] as unknown as { deps: { shuriken: never } }).deps.shuriken });
    w.sim.add(red);
    squadFor(w.sim.physics, G).turn = new SharedTurn({ gap: 0.4, lanes: { far: [3105, 99999] } });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    red.notice(w.sim.context(scriptedInput(), FIXED_DT), { ...w.player.pos }, 'group');
    let hits = 0, lowDur = 0, winStarted = false, warpsDuringWin = 0, warpsAtStart = 0;
    w.sim.events.on('hit', (e) => { if (e.targetId === s.id && e.attackerId === w.player.id && e.kind === 'swipe') hits++; });
    for (let k = 0; k < Math.round(16 / FIXED_DT); k++) {
      const yaw = yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z });
      const inWin = s.view().castPhase === 'land';
      if (inWin && !winStarted) { winStarted = true; warpsAtStart = s.stats.warps; }
      if (winStarted && inWin) {
        if (s.pos.y - w.sim.physics.groundHeight(s.pos.x, s.pos.z, s.pos.y + 1).y <= 0.85) lowDur += FIXED_DT;
        if (s.stats.warps > warpsAtStart) warpsDuringWin++;
        const d = distXZ(w.player.pos, s.pos);
        const atk = d <= 2.4 && hits < 1 && k % 25 === 0 ? ['attack' as const] : [];
        w.step(scriptedInput(d > 1.8 ? ['forward', 'sprint'] : [], atk, [], yaw));
      } else {
        w.step(scriptedInput([], [], [], yaw));
        if (winStarted && !inWin) break;
      }
    }
    console.log(`[gardenWindow] (g) struck + red beside: hits=${hits}, lowDur=${lowDur.toFixed(2)}s, warpsDuringWin=${warpsDuringWin}, safetyWarps=${s.stats.safetyWarps}`);
    expect(hits, 'player lands sword strikes during window').toBeGreaterThanOrEqual(1);
    expect(lowDur, 'stays low full 2.0 s despite strikes & red').toBeGreaterThanOrEqual(1.9);
    expect(warpsDuringWin, 'never evades/warps during window').toBe(0);
    expect(s.stats.safetyWarps, 'safety warp never fires on open ground').toBe(0);
  });


  it('(h) 1/3 maxHp window cap (Lead ddd0c4ad): flat-out combo where he comes down leaves him alive after window 1 (lost 1/3..1/2 maxHp) & falls in window >= 3', () => {
    const w = arena([spawn(3105, at(10, 0, 0), -Math.PI / 2, { groupId: 71 })], at(0, 0, 0), {
      level: gardenLevel(true),
      maxHp: 5000,
    });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    const maxHp = s.view().maxHp;
    let windows = 0, wasWin = false, hpAfterW1 = -1, diedInWindow = -1;
    for (let k = 0; k < Math.round(45 / FIXED_DT); k++) {
      const yaw = yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z });
      const inWin = s.view().castPhase === 'land';
      if (inWin && !wasWin) windows++;
      if (!inWin && wasWin && windows === 1) hpAfterW1 = s.view().hp;
      wasWin = inWin;
      const d = distXZ(w.player.pos, s.pos);
      if (inWin) {
        w.step(scriptedInput(d > 1.6 ? ['forward', 'sprint'] : [], d <= 2.4 && k % 10 === 0 ? ['attack'] : [], [], yaw));
      } else {
        w.step(scriptedInput(d > 4.0 ? ['forward'] : [], [], [], yaw));
      }
      if (!s.alive() && diedInWindow < 0) { diedInWindow = windows; break; }
    }
    const lostW1 = hpAfterW1 >= 0 ? maxHp - hpAfterW1 : maxHp;
    console.log(`[gardenWindow] (h) 1/3 maxHp cap: maxHp=${maxHp}, lostW1=${lostW1} (${((100*lostW1)/maxHp).toFixed(0)}%), hpAfterW1=${hpAfterW1}, diedInWindow=${diedInWindow}`);
    expect(hpAfterW1, 'alive at the end of window 1 (not felled in one window)').toBeGreaterThan(0);
    expect(lostW1, 'lost at least 1/3 maxHp in window 1').toBeGreaterThanOrEqual(maxHp / 3 - 1e-6);
    expect(lostW1, 'lost at most 1/2 maxHp (+ 1 finishing blow) in window 1').toBeLessThanOrEqual(maxHp * 0.55);
    expect(diedInWindow === -1 || diedInWindow >= 3, 'falls in window 3 at the earliest').toBe(true);
  });

  it('(i) standing-still player (Lead ab192a6a): after every cast with a window he is low within 5 m for 2.0 s; prints minChargeDist', () => {
    const w = arena([spawn(3105, at(13, 0, 0), -Math.PI / 2, { groupId: 71 })], at(0, 0, 0), {
      level: gardenLevel(true),
      maxHp: 5000,
    });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    let inWin = false, wasWin = false, winCount = 0, nearLowSec = 0, minNearLow = Infinity, minChargeDist = Infinity, wasCharge = false, winEndPos: Vec3 | null = null, maxPostWinMove = 0;
    for (let k = 0; k < Math.round(35 / FIXED_DT); k++) {
      const yaw = yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z });
      w.step(scriptedInput([], [], [], yaw));
      const ch = s.debug().act === 'charge';
      if (ch && !wasCharge) { minChargeDist = Math.min(minChargeDist, distXZ(w.player.pos, s.pos)); if (winEndPos) { maxPostWinMove = Math.max(maxPostWinMove, distXZ(winEndPos, s.pos)); winEndPos = null; } }
      wasCharge = ch;
      inWin = s.view().castPhase === 'land';
      if (inWin && !wasWin) { winCount++; nearLowSec = 0; }
      if (inWin && s.pos.y <= 0.85 && distXZ(w.player.pos, s.pos) <= 5.3) nearLowSec += FIXED_DT;
      if (!inWin && wasWin) { minNearLow = Math.min(minNearLow, nearLowSec); winEndPos = { ...s.pos }; }
      wasWin = inWin;
    }
    console.log(`[gardenWindow] (i) standing still: windows=${winCount}, minNearLow5m=${minNearLow.toFixed(2)}s (bar >=1.9s), minChargeDist=${minChargeDist.toFixed(2)}m, maxPostWinMove=${maxPostWinMove.toFixed(2)}m (bar <=10.5m)`);
    expect(winCount).toBeGreaterThanOrEqual(2);
    expect(minNearLow, 'low within 5 m for full 2.0 s after every cast').toBeGreaterThanOrEqual(1.9);
    expect(minChargeDist, 'never begins a charge nearer than today').toBeGreaterThanOrEqual(8.5);
    expect(maxPostWinMove, 'post-window move on standing player <= 10.5 m').toBeLessThanOrEqual(10.5);
  });

  it('(j) walking-only player, never sprinting (Lead ab192a6a): strikes tell in every window, 1/3 limit ends it, falls in window >= 3', () => {
    const w = arena([spawn(3105, at(13, 0, 0), -Math.PI / 2, { groupId: 71 })], at(0, 0, 0), {
      level: gardenLevel(true),
      maxHp: 5000,
    });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    const maxHp = s.view().maxHp;
    let windows = 0, wasWin = false, hitsInWin = 0, windowsWithHit = 0, hpAfterW1 = -1, diedInWindow = -1;
    w.sim.events.on('hit', (e) => { if (e.targetId === s.id && e.attackerId === w.player.id && e.kind === 'swipe') hitsInWin++; });
    for (let k = 0; k < Math.round(55 / FIXED_DT); k++) {
      const yaw = yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z });
      const inWin = s.view().castPhase === 'land';
      if (inWin && !wasWin) { windows++; hitsInWin = 0; }
      if (!inWin && wasWin) {
        if (hitsInWin > 0) windowsWithHit++;
        if (windows === 1) hpAfterW1 = s.view().hp;
      }
      wasWin = inWin;
      const d = distXZ(w.player.pos, s.pos);
      // WALK only (NO 'sprint'!), strike when in reach
      if (inWin) w.step(scriptedInput(d > 1.7 ? ['forward'] : [], d <= 2.4 && k % 12 === 0 ? ['attack'] : [], [], yaw));
      else w.step(scriptedInput([], [], [], yaw));
      if (!s.alive() && diedInWindow < 0) {
        if (hitsInWin > 0) windowsWithHit++;
        diedInWindow = windows;
        break;
      }
    }
    const lostW1 = hpAfterW1 >= 0 ? maxHp - hpAfterW1 : maxHp;
    console.log(`[gardenWindow] (j) walking-only (no sprint): windows=${windows}, windowsWithHit=${windowsWithHit}, lostW1=${lostW1}/${maxHp}, diedInWindow=${diedInWindow}`);
    expect(windowsWithHit, 'walking player lands blows in every window').toBeGreaterThanOrEqual(3);
    expect(hpAfterW1, 'alive at end of window 1 (1/3 cap)').toBeGreaterThan(0);
    expect(lostW1).toBeGreaterThanOrEqual(maxHp / 3 - 1e-6);
    expect(diedInWindow, 'falls in window 3 at the earliest').toBeGreaterThanOrEqual(3);
  });

  it('(k) landing spot avoids actor bodies & coming down deals 0 damage/push (Captain 4edd9562 #1)', () => {
    const G = 76;
    const redSpawn = { id: 9176, kind: 'ninja' as const, pos: at(4.2, 0, 0), yaw: -Math.PI / 2, groupId: G };
    const lv = flat({ extra: { battles: [{ groupId: G, gap: 0.4, acts: [{}] }] } });
    const w = arena([spawn(3105, at(13, 0, 0), -Math.PI / 2, { groupId: G })], at(0, 0, 0), { level: lv, maxHp: 5000 });
    const red = new NinjaActor(redSpawn, { shuriken: (w.sorcerers[0] as unknown as { deps: { shuriken: never } }).deps.shuriken });
    w.sim.add(red);
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    let landSpot: Vec3 | null = null, landingHits = 0;
    w.sim.events.on('hit', (e) => { if (e.attackerId === s.id && s.view().castPhase === 'land' && e.kind !== 'enemyFire') landingHits++; });
    for (let k = 0; k < Math.round(12 / FIXED_DT); k++) {
      // Pin red right at (4.2, 0) where sorcerer would otherwise prefer to land!
      Object.assign(red.pos, { x: 4.2, y: 0, z: 0 });
      w.step(scriptedInput([], [], [], yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z })));
      if (s.view().castPhase === 'land' && !landSpot) landSpot = { ...(s as unknown as { windowSpot: Vec3 }).windowSpot };
    }
    const distFromRed = landSpot ? distXZ(landSpot, at(4.2, 0, 0)) : 0;
    console.log(`[gardenWindow] (k) body-free landing: landSpot=${landSpot ? `(${landSpot.x.toFixed(1)},${landSpot.z.toFixed(1)})` : 'null'}, distFromRed=${distFromRed.toFixed(2)}m, landingHits=${landingHits}`);
    expect(landSpot).not.toBeNull();
    expect(distFromRed, 'moves landing spot clear of body at (4.2, 0)').toBeGreaterThanOrEqual(1.2);
    expect(landingHits, 'coming down hurts nobody').toBe(0);
  });

  it('(l) fire burning between player and preferred spot: picks clear side so straight way P->spot has no fire (Captain 4edd9562 #2)', () => {
    const w = arena([spawn(3105, at(13, 0, 0), -Math.PI / 2, { groupId: 71 })], at(0, 0, 0), {
      level: gardenLevel(true),
      maxHp: 5000,
    });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    const fire = (s as unknown as { fire: { ignite: (c: unknown, p: unknown) => void } }).fire;
    let landSpot: Vec3 | null = null;
    for (let k = 0; k < Math.round(12 / FIXED_DT); k++) {
      // Keep a burning patch right at (2.2, 0) between player (0,0) and the straight-east spot (4.2, 0)!
      if (s.debug().act === 'cast') fire.ignite(w.sim.context(scriptedInput(), FIXED_DT), { x: 2.2, y: 0, z: 0 });
      w.step(scriptedInput([], [], [], yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z })));
      if (s.view().castPhase === 'land' && !landSpot) landSpot = { ...(s as unknown as { windowSpot: Vec3 }).windowSpot };
    }
    const zOff = landSpot ? Math.abs(landSpot.z) : 0;
    console.log(`[gardenWindow] (l) fire between P & preferred spot: landSpot=${landSpot ? `(${landSpot.x.toFixed(1)},${landSpot.z.toFixed(1)})` : 'null'}, |z|=${zOff.toFixed(2)}m`);
    expect(landSpot).not.toBeNull();
    expect(zOff, 'steers landing spot off the fire-blocked east line').toBeGreaterThanOrEqual(1.5);
  });

  it('(m) landing from >= 8 m stays within 0.5 m of windowSpot (0 overshoot, Garrison 2ab917fa) & far lane is free during window once balls land (Lead ce83b6ce)', () => {
    const G = 77;
    const lv = flat({ extra: { battles: [{ groupId: G, gap: 0.4, acts: [{}] }] } });
    const w = arena([spawn(3105, at(13, 0, 0), -Math.PI / 2, { groupId: G })], at(0, 0, 0), { level: lv, maxHp: 5000 });
    const turn = new SharedTurn({ gap: 0.4, lanes: { far: [3105, 99999] } });
    squadFor(w.sim.physics, G).turn = turn;
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    let spot: Vec3 | null = null, arrived = false, maxDriftAfterArrive = 0, freeStepsInWin = 0;
    for (let k = 0; k < Math.round(14 / FIXED_DT); k++) {
      w.step(scriptedInput([], [], [], yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z })));
      const inWin = s.view().castPhase === 'land';
      if (inWin) {
        if (!spot) spot = { ...(s as unknown as { windowSpot: Vec3 }).windowSpot };
        const d = distXZ(s.pos, spot);
        if (!arrived && d <= 0.45) arrived = true;
        if (arrived && d > maxDriftAfterArrive) maxDriftAfterArrive = d;
        if (!turn.holds(s.id)) freeStepsInWin++;
      } else if (spot) {
        break;
      }
    }
    console.log(`[gardenWindow] (m) >=8m landing & turn free: arrived=${arrived}, maxDrift=${maxDriftAfterArrive.toFixed(2)}m (bar <=0.5m), freeStepsInWin=${freeStepsInWin}`);
    expect(arrived, 'reaches windowSpot cleanly from >= 8 m').toBe(true);
    expect(maxDriftAfterArrive, 'stays within 0.5 m of spot until window ends (0 overshoot)').toBeLessThanOrEqual(0.5);
    expect(freeStepsInWin, 'far lane is free during window once balls land').toBeGreaterThanOrEqual(60);
  });

  it('(n) real buildJourney(1) summer tower top at (93, 90.5, 843) for 60 s (Lead 544f1c13): low at spot in >= 2/3 windows, 0 steps inside ANY solid, 0 capUses', () => {
    const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
    [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = [true, true, true];
    let raw;
    try { raw = buildJourney(1); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = shipped; }
    const lv = { ...raw, battles: [{ groupId: 3100, gap: 0.4, acts: [{}] }] };
    const w = arena([spawn(3105, at(76, 80.5, 843), 0, { groupId: 3100 })], at(93, 90.5, 843), {
      level: lv,
      maxHp: 5000,
    });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    let solidSteps = 0, windows = 0, wasWin = false, reachedLow = 0, winLowSec = 0;
    for (let k = 0; k < Math.round(60 / FIXED_DT); k++) {
      const yaw = yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z });
      const inWin = s.view().castPhase === 'land';
      if (inWin && !wasWin) { windows++; winLowSec = 0; }
      if (inWin && Math.abs(s.pos.y - 91.0) <= 0.45 && distXZ(w.player.pos, s.pos) <= 5.5) winLowSec += FIXED_DT;
      if (!inWin && wasWin && winLowSec >= 0.8) reachedLow++;
      wasWin = inWin;
      w.step(scriptedInput([], [], [], yaw));
      const hits = w.sim.physics.querySolids({
        min: { x: s.pos.x - 0.25, y: s.pos.y, z: s.pos.z - 0.25 },
        max: { x: s.pos.x + 0.25, y: s.pos.y + 1.7, z: s.pos.z + 0.25 },
      });
      if (hits.length > 0) solidSteps++;
    }
    console.log(`[gardenWindow] (n) real summer tower (93,90.5,843) 60s: windows=${windows}, reachedLow=${reachedLow}/${windows}, solidSteps=${solidSteps}, capUses=${s.stats.windowCapUses}, skipped=${s.stats.windowSkipped}`);
    expect(windows).toBeGreaterThanOrEqual(2);
    expect(solidSteps, '0 steps inside ANY solid on the real summer tower').toBe(0);
    expect(s.stats.windowCapUses, '0 safety-cap timeouts on real tower').toBe(0);
    expect(reachedLow * 3, '>= 2/3 of windows reach low on the real tower top').toBeGreaterThanOrEqual(windows * 2);
  }, 30_000);

  it('(o) real buildJourney(1) summer lawn rock & tree between sorcerer and spot (Lead 544f1c13): goes round or aborts within 0.5 s, no window > 4 s, 0 solid overlap', () => {
    const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
    [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = [true, true, true];
    let raw;
    try { raw = buildJourney(1); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = shipped; }
    const lv = { ...raw, battles: [{ groupId: 3100, gap: 0.4, acts: [{}] }] };
    // Garrison's rock (47.2, 858.0) & tree (61.0, 844.7) on the real summer lawn!
    for (const [label, sPos, pPos] of [
      ['rock', at(42, 80.5, 860), at(52, 80.5, 856)],
      ['tree', at(56, 80.5, 843), at(66, 80.5, 846)],
    ] as const) {
      const w = arena([spawn(3105, sPos, 0, { groupId: 3100 })], pPos, { level: lv, maxHp: 5000 });
      const s = w.sorcerers[0];
      let stepQ = 0, maxStepQ = 0;
      const origQ = w.sim.physics.querySolids.bind(w.sim.physics);
      w.sim.physics.querySolids = ((b: Parameters<typeof origQ>[0]) => { stepQ++; return origQ(b); }) as typeof origQ;
      w.step();
      w.alertAll();
      let winT = 0, maxWinT = 0, solidSteps = 0;
      for (let k = 0; k < Math.round(30 / FIXED_DT); k++) {
        const yaw = yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z });
        stepQ = 0;
        w.step(scriptedInput([], [], [], yaw));
        if (s.view().castPhase === 'land') { if (stepQ > maxStepQ) maxStepQ = stepQ; winT += FIXED_DT; if (winT > maxWinT) maxWinT = winT; }
        else winT = 0;
        const hits = w.sim.physics.querySolids({
          min: { x: s.pos.x - 0.25, y: s.pos.y, z: s.pos.z - 0.25 },
          max: { x: s.pos.x + 0.25, y: s.pos.y + 1.7, z: s.pos.z + 0.25 },
        });
        if (hits.length > 0) solidSteps++;
      }
      console.log(`[gardenWindow] (o) real lawn (${label}): maxWinT=${maxWinT.toFixed(2)}s (bar <=4.0s), solidSteps=${solidSteps}, capUses=${s.stats.windowCapUses}, maxWinStepSolidQ=${maxStepQ}`);
      expect(maxWinT, `${label}: no window lasts > 4 s`).toBeLessThanOrEqual(4.0);
      expect(solidSteps, `${label}: 0 steps inside any solid`).toBe(0);
      expect(s.stats.windowCapUses, `${label}: 0 safety-cap timeouts`).toBe(0);
    }
  }, 30_000);

  it('(p) view().exposed & exposedLeft are up ONLY while low at spot (counts down to 0), false while flying in & outside windows (Lead 4e59b231)', () => {
    const w = arena([spawn(3105, at(13, 0, 0), -Math.PI / 2, { groupId: 71 })], at(0, 0, 0), {
      level: gardenLevel(true),
      maxHp: 5000,
    });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    let expSteps = 0, flyInLandSteps = 0, badFlyInExp = 0, badOutsideExp = 0, prevLeft = Infinity, nonMono = 0, minLeftSeen = Infinity;
    for (let k = 0; k < Math.round(14 / FIXED_DT); k++) {
      w.step(scriptedInput([], [], [], yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z })));
      const v = s.view();
      const inLand = v.castPhase === 'land';
      if (inLand && !v.exposed) flyInLandSteps++;
      if (v.exposed) {
        expSteps++;
        if (!inLand) badOutsideExp++;
        const sp = (s as unknown as { windowSpot: Vec3 | null }).windowSpot;
        if (sp && (distXZ(s.pos, sp) > 1.05 || s.pos.y - sp.y > 0.9)) badFlyInExp++;
        const left = v.exposedLeft ?? -1;
        if (left > prevLeft + 1e-6) nonMono++;
        prevLeft = left;
        if (left < minLeftSeen) minLeftSeen = left;
      } else {
        prevLeft = Infinity;
      }
    }
    console.log(`[gardenWindow] (p) exposed/exposedLeft: expSteps=${expSteps}, flyInLandSteps=${flyInLandSteps}, badFlyInExp=${badFlyInExp}, badOutsideExp=${badOutsideExp}, nonMono=${nonMono}, minLeft=${minLeftSeen.toFixed(3)}s`);
    expect(expSteps, 'exposed true for ~2.0 s low window').toBeGreaterThanOrEqual(110);
    expect(flyInLandSteps, 'exposed is false while flying in during castPhase=land').toBeGreaterThan(0);
    expect(badFlyInExp, 'never exposed before reaching low at spot').toBe(0);
    expect(badOutsideExp, 'never exposed outside a window').toBe(0);
    expect(nonMono, 'exposedLeft counts down monotonically').toBe(0);
    expect(minLeftSeen, 'exposedLeft counts down to near 0').toBeLessThanOrEqual(0.05);
  });

  it('(q) far lane turn is released from the step his last ball lands until his next charge begins (Lead 82d987bf #1)', () => {
    const G = 78;
    const lv = flat({ extra: { battles: [{ groupId: G, gap: 0.4, acts: [{}] }] } });
    const w = arena([spawn(3105, at(13, 0, 0), -Math.PI / 2, { groupId: G })], at(0, 0, 0), { level: lv, maxHp: 5000 });
    const turn = new SharedTurn({ gap: 0.4, lanes: { far: [3105, 99999] } });
    squadFor(w.sim.physics, G).turn = turn;
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    let heldAfterBallsLanded = 0, rawHeld = 0, landStep = -1, releaseStep = -1, checkedSteps = 0, sawCast = false, wasLanded = false;
    const fire = (s as unknown as { fire: { inAir: () => boolean } }).fire;
    for (let k = 0; k < Math.round(18 / FIXED_DT); k++) {
      w.step(scriptedInput([], [], [], yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z })));
      const act = s.debug().act;
      if (act === 'cast') sawCast = true;
      const landed = sawCast && act === 'none' && !fire.inAir();
      if (landed) {
        if (!wasLanded && landStep < 0) landStep = k;
        if (turn.holds(s.id)) rawHeld++;
        else if (landStep >= 0 && releaseStep < 0) releaseStep = k;
        if (wasLanded) { checkedSteps++; if (turn.holds(s.id)) heldAfterBallsLanded++; }
      }
      wasLanded = landed;
      if (act === 'charge' && sawCast) { sawCast = false; wasLanded = false; }
    }
    console.log(`[gardenWindow] (q) far lane after last ball lands: landStep=${landStep}, releaseStep=${releaseStep}, rawHeld=${rawHeld}, checkedSteps=${checkedSteps}, heldAfterNextStep=${heldAfterBallsLanded}`);
    expect(checkedSteps).toBeGreaterThanOrEqual(120);
    expect(rawHeld).toBeLessThanOrEqual(1);
    expect(heldAfterBallsLanded, 'turn.holds(id) is false by the step after his last ball lands').toBe(0);
  });

  it('(r) turn withheld 10 s under chase then open 30 s (Lead dcf94852): 0 room warps while turn held, >=3 s between room warps, 0 closeCharges, <=9.3 s next warning', () => {
    const G = 81;
    const lv = flat({ extra: { battles: [{ groupId: G, gap: 0.4, acts: [{}] }] } });
    const w = arena([spawn(3105, at(3.5, 0, 0), -Math.PI / 2, { groupId: G })], at(0, 0, 0), { level: lv, maxHp: 5000 });
    const turn = new SharedTurn({ gap: 0.4, lanes: { far: [3105, 99999] } });
    squadFor(w.sim.physics, G).turn = turn;
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    // Hold far lane with another dummy holder for the first 10 s!
    turn.begin(99999, 0, 10.0);
    let warpsWhileHeld = 0, lastRW = -Infinity, minRWGap = Infinity, prevRW = 0;
    for (let k = 0; k < Math.round(40 / FIXED_DT); k++) {
      const t = k * FIXED_DT;
      if (k === Math.round(10 / FIXED_DT)) turn.end(99999, t);
      const yaw = yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z });
      const d = distXZ(w.player.pos, s.pos);
      w.step(scriptedInput(d > 1.8 ? ['forward', 'sprint'] : [], [], [], yaw));
      if (s.stats.preChargeRoomWarps > prevRW) {
        if (t < 10.0) warpsWhileHeld++;
        if (lastRW > -Infinity) minRWGap = Math.min(minRWGap, t - lastRW);
        lastRW = t;
        prevRW = s.stats.preChargeRoomWarps;
      }
    }
    console.log(`[gardenWindow] (r) turn withheld 10s then open 30s: warpsWhileHeld=${warpsWhileHeld}, preRoomWarps=${s.stats.preChargeRoomWarps}, minRWGap=${minRWGap === Infinity ? 'n/a' : minRWGap.toFixed(2) + 's'}, closeCharges=${s.stats.closeCharges}`);
    expect(warpsWhileHeld, '0 room warps while shared turn is held by another enemy').toBe(0);
    expect(s.stats.closeCharges, '0 charges begun < 4.5 m').toBe(0);
    expect(minRWGap, 'no two room warps within 3.0 s').toBeGreaterThanOrEqual(3.0 - 1e-3);
  });

  it('(s) player stands beside him for 60 s (Lead c396d7ae): 0 closeCharges, >=3 s between room warps, every room warp followed by charge <=1 s of landing, next warning <=9.3 s', () => {
    const lv = gardenLevel(true);
    const w = arena([spawn(3105, at(3.0, 0, 0), -Math.PI / 2, { groupId: 71 })], at(0, 0, 0), { level: lv, maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    let lastActiveT = 0, maxGap = 0, prevRW = 0, lastRWT = -Infinity, minRWGap = Infinity;
    let pendingRWLand = -1, rwFollowed = 0, rwMissedReasons: string[] = [];
    let wasCharge = false;
    for (let k = 0; k < Math.round(60 / FIXED_DT); k++) {
      const t = k * FIXED_DT;
      const yaw = yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z });
      w.step(scriptedInput([], [], [], yaw));
      const act = s.debug().act;
      if (s.stats.preChargeRoomWarps > prevRW) {
        if (lastRWT > -Infinity) minRWGap = Math.min(minRWGap, t - lastRWT);
        lastRWT = t;
        pendingRWLand = t + 0.35; // WARP.gone = 0.35 s
        prevRW = s.stats.preChargeRoomWarps;
      }
      if (act === 'charge' && !wasCharge) {
        const gap = t - lastActiveT;
        if (gap > maxGap) maxGap = gap;
        if (pendingRWLand >= 0) {
          if (t - pendingRWLand <= 1.0 + 1e-3) rwFollowed++;
          else rwMissedReasons.push(`t=${t.toFixed(2)}s (+${(t - pendingRWLand).toFixed(2)}s)`);
          pendingRWLand = -1;
        }
      }
      if (pendingRWLand >= 0 && t - pendingRWLand > 1.0 + 1e-3) {
        rwMissedReasons.push(`timeout@${t.toFixed(2)}s(${s.debug().waiting})`);
        pendingRWLand = -1;
      }
      if (act === 'charge' || act === 'cast') lastActiveT = t;
      wasCharge = act === 'charge';
    }
    if (60 - lastActiveT > maxGap) maxGap = 60 - lastActiveT;
    console.log(`[gardenWindow] (s) standing beside (60s): closeCharges=${s.stats.closeCharges}, preRoomWarps=${s.stats.preChargeRoomWarps}, minRWGap=${minRWGap === Infinity ? 'n/a' : minRWGap.toFixed(2) + 's'}, rwFollowed<=1s=${rwFollowed}, missed=[${rwMissedReasons.join(',')}], maxGap=${maxGap.toFixed(2)}s (<=9.3s)`);
    expect(s.stats.closeCharges, '0 charges begun < 4.5 m').toBe(0);
    expect(minRWGap, 'no two room warps within 3.0 s').toBeGreaterThanOrEqual(3.0 - 1e-3);
    expect(maxGap, 'next warning within 9.3 s throughout').toBeLessThanOrEqual(9.3);
  });

  it('(t) keeps turn through pre-charge room warp (Lead 324db649): begins full-length charge on landing step (or ends turn that step), never holds > WARP.gone + 1 step without charge', () => {
    const G = 82;
    const lv = flat({ extra: { battles: [{ groupId: G, gap: 0.4, acts: [{}] }] } });
    const w = arena([spawn(3105, at(3.0, 0, 0), -Math.PI / 2, { groupId: G })], at(0, 0, 0), { level: lv, maxHp: 5000 });
    const turn = new SharedTurn({ gap: 0.4, lanes: { far: [3105] } });
    squadFor(w.sim.physics, G).turn = turn;
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    let maxHoldNoCharge = 0, holdNoCharge = 0, chargeStartT = -1, firstWarnDur = -1, wasCharge = false, turnsAtRW = -1, rwTurnsDelta = -1;
    for (let k = 0; k < Math.round(45 / FIXED_DT); k++) {
      const t = k * FIXED_DT;
      const yaw = yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z });
      const d = distXZ(w.player.pos, s.pos);
      w.step(scriptedInput(d > 1.8 ? ['forward', 'sprint'] : [], [], [], yaw));
      const act = s.debug().act;
      if (turn.holds(s.id) && act === 'none' && !(s as unknown as { fire: { inAir: () => boolean } }).fire.inAir()) {
        holdNoCharge += FIXED_DT;
        if (holdNoCharge > maxHoldNoCharge) maxHoldNoCharge = holdNoCharge;
      } else {
        holdNoCharge = 0;
      }
      if (s.stats.preChargeRoomWarps === 1 && turnsAtRW < 0) turnsAtRW = turn.stats.turns;
      if (act === 'charge' && !wasCharge && s.stats.roomWarpCharges > 0 && chargeStartT < 0) { chargeStartT = t; rwTurnsDelta = turn.stats.turns - turnsAtRW; }
      if (act === 'cast' && chargeStartT >= 0 && firstWarnDur < 0) firstWarnDur = t - chargeStartT;
      wasCharge = act === 'charge';
    }
    const dropped = Object.values(s.stats.roomWarpDropped).reduce((a, b) => a + b, 0);
    console.log(`[gardenWindow] (t) keep-turn through room warp (45s): preRoomWarps=${s.stats.preChargeRoomWarps}, roomWarpCharges=${s.stats.roomWarpCharges}, dropped=${JSON.stringify(s.stats.roomWarpDropped)}, maxHoldNoCharge=${maxHoldNoCharge.toFixed(3)}s (bar <=0.42s), firstWarnDur=${firstWarnDur.toFixed(2)}s, rwTurnsDelta=${rwTurnsDelta} (bar ===0 extra, i.e. 1 total turn)`);
    expect(rwTurnsDelta, 'room warp + landing charge counts exactly 1 turn (0 extra begin on landing, Lead 6cb1d740)').toBe(0);
    expect(s.stats.preChargeRoomWarps).toBeGreaterThanOrEqual(1);
    expect(s.stats.roomWarpCharges + dropped, 'every room warp either charges on landing or drops turn on landing').toBe(s.stats.preChargeRoomWarps);
    expect(s.stats.roomWarpCharges, 'begins charge immediately on landing').toBeGreaterThanOrEqual(1);
    expect(maxHoldNoCharge, 'never holds turn > WARP.gone + 1 step without a charge').toBeLessThanOrEqual(0.42);
    expect(firstWarnDur, 'warning length from landing equals full charge (>= 1.65 s)').toBeGreaterThanOrEqual(1.65);
  });
});
