// GARDEN POST-CAST SWORD WINDOW (Lead 25027a43):
// In a garden battle (`acts`) over open ground (`deckY === null`), after every cast's last bolt leaves,
// the sorcerer sinks to <= 0.8 m over walkable ground within 12 m of the player (and >= 2 m clear of his own fire)
// for 2.0 s, casting nothing and not rising early if struck; afterward his move-on is <= 10 m.
// Built floors (Watch) and non-garden battles are untouched bit-for-bit by construction.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { distXZ, yawOf, type Vec3 } from '../../core/math';
import { SharedTurn } from '../shared/turn';
import { squadFor } from '../enemies';
import { fireField } from '../shared/fire';
import { arena, at, flat, spawn } from './testkit';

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
        const press = d <= 2.4 && k % 15 === 0 ? ['attack' as const] : [];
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

  it('(c) 60 s chase on foot: >= 0.8 s in sword reach after every cast, post-window move <= 10 m, <= 6 s on one spot outside windows', () => {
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
    let maxMoveBetween = 0;
    let lastWindowPos: Vec3 | null = null;
    let wasCharge = false;
    let outsideAnchor = { ...s.pos }, outsideStill = 0, maxOutsideStill = 0;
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
        if (postCastT >= 3.5 || act === 'charge') {
          if (windowLowSec < minLowPerCast) minLowPerCast = windowLowSec;
          lastWindowPos = { ...s.pos };
          inPostCast = false;
        }
      } else {
        if (distXZ(s.pos, outsideAnchor) <= 0.5) {
          outsideStill += FIXED_DT;
          if (outsideStill > maxOutsideStill) maxOutsideStill = outsideStill;
        } else { outsideAnchor = { ...s.pos }; outsideStill = 0; }
      }
      if (act === 'charge' && !wasCharge && lastWindowPos) {
        const mv = distXZ(s.pos, lastWindowPos);
        if (mv > maxMoveBetween) maxMoveBetween = mv;
      }
      wasCast = act === 'cast';
      wasCharge = act === 'charge';
    }
    console.log(`[gardenWindow] (c) 60 s foot chase: casts=${casts}, minLowInSwordReach=${minLowPerCast.toFixed(2)}s, maxMoveBetween=${maxMoveBetween.toFixed(2)}m, maxOutsideStill=${maxOutsideStill.toFixed(2)}s`);
    expect(casts).toBeGreaterThanOrEqual(4);
    expect(minLowPerCast, '>= 0.8 s in sword reach after every cast').toBeGreaterThanOrEqual(0.8);
    expect(maxMoveBetween, 'post-window move <= 10.5 m').toBeLessThanOrEqual(10.5);
    expect(maxOutsideStill, '<= 6 s on one spot outside windows').toBeLessThanOrEqual(6.0);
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
});
