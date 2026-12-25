// GARDEN MOVE-ON RULE (Lead f3e91cdf):
// Post-cast >= 3.0 m relocation (with 2.5 s cap & warp fallback) applies to any sorcerer on a built floor (deckY !== null)
// OR in a battle with `acts` (garden battles, wherever he stands). Ground sorcerers outside the garden are untouched.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ, yawOf, type Vec3 } from '../../core/math';
import { SharedTurn } from '../shared/turn';
import { squadFor } from '../enemies';
import { arena, at, flat, solid, spawn } from './testkit';

const TOWER_Y = 10.5;
const gardenTowerLevel = (withActs: boolean) =>
  flat({
    solids: [solid(box3(-4, 0, -4, 4, TOWER_Y, 4), { tag: 'summer-tower' })],
    extra: {
      battles: [
        {
          groupId: 61,
          gap: 0.4,
          ...(withActs ? { acts: [{}] } : {}),
        },
      ],
    },
  });

describe('garden move-on rule (battle with acts on open ground, Lead f3e91cdf)', { timeout: 90_000 }, () => {
  it('1. garden battle with acts beside a 10.5 m tower (60 s): every cast pair differs by >= 3 m (or warp), <= 4.5 s within 0.25 m, >= 8 casts/min', () => {
    const w = arena([spawn(3105, at(14, 0, 0), -Math.PI / 2, { groupId: 61 })], at(0, TOWER_Y, 0), {
      level: gardenTowerLevel(true),
      maxHp: 5000,
    });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    let prevCastSpot: Vec3 | null = null;
    let prevWarps = 0;
    let wasCharging = false;
    let sameSpotCasts = 0;
    let minShift = Infinity;
    let tightAnchor = { ...s.pos };
    let tightRun = 0, maxTight = 0;
    let casts = 0;
    for (let k = 0; k < Math.round(60 / FIXED_DT); k++) {
      Object.assign(w.player.pos, { x: 0, y: TOWER_Y, z: 0 });
      const yaw = yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z });
      w.step(scriptedInput([], [], [], yaw));
      if (Math.hypot(s.pos.x - tightAnchor.x, s.pos.y - tightAnchor.y, s.pos.z - tightAnchor.z) <= 0.25) {
        tightRun += FIXED_DT;
        if (tightRun > maxTight) maxTight = tightRun;
      } else { tightAnchor = { ...s.pos }; tightRun = 0; }
      const ch = s.debug().act === 'charge';
      if (ch && !wasCharging) {
        casts++;
        const totW = s.stats.warps + (s.stats as unknown as { deckWarps: number }).deckWarps;
        if (prevCastSpot) {
          const shift = distXZ(s.pos, prevCastSpot);
          minShift = Math.min(minShift, shift);
          if (shift < 3.0 - 0.05 && totW === prevWarps) sameSpotCasts++;
        }
        prevCastSpot = { ...s.pos };
        prevWarps = totW;
      }
      wasCharging = ch;
    }
    console.log(`[gardenMoveOn] 1. garden w/ acts (60 s): casts=${casts}/min, minShift=${minShift.toFixed(2)} m, sameSpotCasts=${sameSpotCasts}, maxWithin025=${maxTight.toFixed(2)} s`);
    expect(sameSpotCasts, 'every cast pair differs by >= 3 m or a warp').toBe(0);
    expect(maxTight, 'longest time within 0.25 m <= 4.5 s').toBeLessThanOrEqual(4.5);
    expect(casts, 'at least 8 casts/min').toBeGreaterThanOrEqual(8);
  });

  it('2. ground battle WITHOUT acts (15 s): prints baseline digest (untouched by construction)', () => {
    const w = arena([spawn(3106, at(14, 0, 0), -Math.PI / 2, { groupId: 61 })], at(0, TOWER_Y, 0), {
      level: gardenTowerLevel(false),
      maxHp: 5000,
    });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    const trace: string[] = [];
    for (let k = 0; k < Math.round(15 / FIXED_DT); k++) {
      Object.assign(w.player.pos, { x: 0, y: TOWER_Y, z: 0 });
      w.step(scriptedInput([], [], [], yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z })));
      if (k % 30 === 0) trace.push(`${s.pos.x.toFixed(3)},${s.pos.y.toFixed(3)},${s.pos.z.toFixed(3)},${s.debug().act}`);
    }
    expect(trace.join('|'), 'non-acts ground battle is bit-for-bit identical to origin/main 8fda54aca').toBe('13.996,0.117,-0.002,none|12.277,3.617,-0.713,none|11.016,7.117,-1.236,none|11.016,10.617,-1.236,charge|11.016,13.496,-1.236,charge|11.016,13.496,-1.236,charge|11.016,13.500,-1.236,cast|11.016,13.501,-1.236,cast|11.016,13.501,-1.236,cast|11.016,13.501,-1.236,none|11.016,13.501,-1.236,none|11.016,13.501,-1.236,none|11.016,13.501,-1.236,none|11.016,13.501,-1.236,none|11.016,13.501,-1.236,charge|11.016,13.501,-1.236,charge|11.016,13.501,-1.236,charge|11.016,13.501,-1.236,charge|11.016,13.501,-1.236,cast|11.016,13.501,-1.236,cast|11.016,13.501,-1.236,cast|11.016,13.501,-1.236,none|11.016,13.501,-1.236,none|11.016,13.501,-1.236,none|11.016,13.501,-1.236,none|11.016,13.501,-1.236,none|11.016,13.501,-1.236,charge|11.016,13.501,-1.236,charge|11.016,13.501,-1.236,charge|11.016,13.501,-1.236,cast');
  });

  it('3. boxed garden pen with acts (30 s): 2.5 s end prevents stalling (casts >= 4 in 30 s)', () => {
    const level = flat({
      solids: [
        solid(box3(10.8, 0, -2.4, 11.2, 2.2, 2.4)),
        solid(box3(14.8, 0, -2.4, 15.2, 6, 2.4)),
        solid(box3(10.8, 0, -2.4, 15.2, 6, -2.0)),
        solid(box3(10.8, 0, 2.0, 15.2, 6, 2.4)),
      ],
      extra: { battles: [{ groupId: 62, gap: 0.4, acts: [{}] }] },
    });
    const w = arena([spawn(3107, at(13, 0, 0), -Math.PI / 2, { groupId: 62 })], at(0, 0, 0), { level, maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    for (let k = 0; k < Math.round(30 / FIXED_DT); k++) {
      w.step(scriptedInput([], [], [], yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z })));
    }
    const casts = s.stats.casts.fan + s.stats.casts.ring;
    console.log(`[gardenMoveOn] 3. boxed garden pen w/ acts (30 s): casts=${casts}`);
    expect(casts, '2.5 s cap keeps casting when boxed in').toBeGreaterThanOrEqual(4);
  });

  it('4. built-deck battle (Watch-style, 15 s): bit-for-bit identical to unmodified origin/main (8fda54aca)', () => {
    const G = 54, DECK_Y = 26.7;
    const level = flat({
      solids: [solid(box3(-12, DECK_Y - 1, -12, 12, DECK_Y, 12), { tag: 'deck' })],
      extra: { battles: [{ groupId: G, gap: 0.4 }] },
    });
    const w = arena([spawn(4104, at(10, DECK_Y, 0), -Math.PI / 2, { groupId: G })], at(-4, DECK_Y, 0), { level, maxHp: 5000 });
    squadFor(w.sim.physics, G).turn = new SharedTurn({ gap: 0.4 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    const trace: string[] = [];
    for (let k = 0; k < Math.round(15 / FIXED_DT); k++) {
      w.step(scriptedInput([], [], [], yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z })));
      if (k % 30 === 0) trace.push(`${s.pos.x.toFixed(3)},${s.pos.y.toFixed(3)},${s.pos.z.toFixed(3)},${s.debug().act},${s.stats.casts.fan},${s.stats.casts.ring}`);
    }
    expect(trace.join('|'), 'built-deck fight is bit-for-bit identical to origin/main').toBe('9.996,26.817,-0.002,none,0,0|8.257,29.700,-0.722,charge,0,0|5.712,29.700,-1.776,charge,0,0|5.597,29.700,-1.824,charge,0,0|5.597,29.700,-1.824,charge,0,0|5.597,29.700,-1.824,cast,1,0|5.597,29.700,-1.824,cast,1,0|5.597,29.700,-1.824,cast,1,0|5.169,29.700,-2.251,none,1,0|2.482,29.700,-4.938,none,1,0|1.294,29.700,-6.126,none,1,0|1.294,29.700,-6.126,none,1,0|2.961,29.700,-5.436,none,1,0|6.700,29.700,-3.887,charge,1,0|7.523,29.700,-3.249,charge,1,0|7.543,29.700,-2.764,charge,1,0|7.543,29.700,-2.764,cast,1,1|7.298,29.700,-3.009,none,1,1|4.800,29.700,-5.508,none,1,1|3.244,29.700,-7.063,none,1,1|3.241,29.700,-7.067,none,1,1|2.731,29.700,-8.298,none,1,1|1.203,29.700,-11.986,charge,1,1|1.203,29.700,-10.106,charge,1,1|1.203,29.700,-9.426,charge,1,1|1.203,29.700,-9.426,charge,1,1|1.203,29.700,-9.426,cast,2,1|1.203,29.700,-9.426,cast,2,1|1.203,29.700,-9.426,cast,2,1|0.958,29.700,-9.181,none,2,1');
  });
});
