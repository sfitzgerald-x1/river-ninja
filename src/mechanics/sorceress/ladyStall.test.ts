/**
 * Lady of the Leaves StallClock + Steps 1, 2 & ground-only 'burst' Step 3 (Lead f11bc9c9 + 3ff39bca):
 *  - Ground floor: Step 1 (in picture, clear line) -> Step 2 (nearest middle of picture + warp sound + 3 s quiet)
 *    -> Step 3 ONLY 'burst' (mark at P in picture, <= 1 heart; NEVER 'wave'!).
 *  - Upstairs / inside indoorRooms: NO Step 3 (Steps 1 & 2 + sound only).
 *  - Non-garden sorceresses: 100% untouched (verified by seasonGround Row 3 bit-for-bit).
 *
 * Verified RED controls:
 *  - Bare 0786a473 (StallClock off): standing outside under balcony / looking away -> warns=0 for 35 s (RED).
 *  - Step 2 off: player staring into opaque wall (Step 1 returns null) -> step2=0, step3=0, warns=0 (RED).
 *  - Step 3 off: player staring into opaque wall -> step2>=2, step3=0, warns=0 (RED).
 */
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, yawOf } from '../../core/math';
import { wholeOnScreen } from '../sorcerer/spells';
import { at, duel, flat } from './testkit';

const autumnGround = (extraSolids: ReturnType<typeof box3>[] = []) =>
  flat({
    extra: {
      solids: extraSolids.map((box, i) => ({
        id: 8800 + i,
        tag: `wall-${i}`,
        box,
        climbable: false,
        blocksSight: true,
        material: 'stone' as const,
      })),
      battles: [
        {
          groupId: 88,
          gap: 0.4,
          sorceressCastsUp: true,
          ground: [box3(-25, -5, -25, 25, 20, 25)],
          acts: [{ ground: [box3(-25, -5, -25, 25, 20, 25)] }],
        },
      ],
    },
  });

describe('Lady of the Leaves StallClock Steps 1-3 (Lead f11bc9c9 + 3ff39bca)', () => {
  it('1. player on ground looking away (sight/picture refused): Step 1 warps into picture and warns within 9.3 s, never off autumn ground', () => {
    const pillar = box3(3.5, 0, 2.0, 6.5, 8.0, 6.0);
    const lv = autumnGround([pillar]);
    const d = duel(at(0, 0, 0), at(10, 0, 8), {
      level: lv,
      id: 3084,
      hearts: 5000,
      extra: { groupId: 88, sorceressSeason: 'autumn' },
    });
    const s = d.she;
    d.step();
    s.notice(d.w.sim.context(scriptedInput(), FIXED_DT), at(0, 0, 0), 'group');
    (s as unknown as { stillLeft: number; quietUntil: number }).stillLeft = 0;
    (s as unknown as { stillLeft: number; quietUntil: number }).quietUntil = -Infinity;
    let warns = 0, lastActiveT = 0, maxGap = 0, wasAct = false, offGround = 0;
    for (let k = 0; k < Math.round(35 / FIXED_DT); k++) {
      const t = k * FIXED_DT;
      d.w.step(scriptedInput([], [], [], -Math.PI / 2));
      if (Math.abs(s.pos.x) > 25.1 || Math.abs(s.pos.z) > 25.1) offGround++;
      const act = s.debug().act;
      const busy = act === 'charge' || act === 'draw' || act === 'wave';
      if (busy && !wasAct) {
        warns++;
        const gap = t - lastActiveT;
        if (gap > maxGap) maxGap = gap;
      }
      if (busy) lastActiveT = t;
      wasAct = busy;
    }
    const tail = 35 - lastActiveT;
    if (tail > maxGap) maxGap = tail;
    console.log(`[ladyStall] 1. ground looking away (35s): warns=${warns}, maxGap=${maxGap.toFixed(2)}s (bar <=9.3s), offGround=${offGround}, step2=${s.stats.step2Warps}, step3=${s.stats.step3Casts}`);
    expect(warns).toBeGreaterThanOrEqual(3);
    expect(maxGap, 'never > 9.3 s between warnings').toBeLessThanOrEqual(9.3);
    expect(offGround, 'never a step off autumn ground').toBe(0);
  });

  it('2. Step 2 -> 3 s quiet -> Step 3 ground-floor burst ONLY (player staring into wall so Step 1 returns null): step2>=1, wait>=3s, step3>=1, only burst (0 wave), mark in picture', () => {
    const wall = box3(-2.5, 0, -18, -1.5, 14, 18);
    const lv = autumnGround([wall]);
    const d = duel(at(0, 0, 0), at(10, 0, 0), {
      level: lv,
      id: 3084,
      hearts: 5000,
      extra: { groupId: 88, sorceressSeason: 'autumn' },
    });
    const s = d.she;
    d.step();
    s.notice(d.w.sim.context(scriptedInput(), FIXED_DT), at(0, 0, 0), 'group');
    (s as unknown as { stillLeft: number; quietUntil: number }).stillLeft = 0;
    (s as unknown as { stillLeft: number; quietUntil: number }).quietUntil = -Infinity;
    let step2T = -1, firstAfterStep2 = -1, step3Waves = 0, step3Bursts = 0, indepMarksOk = 0, indepMarksTot = 0, wasAct = false;
    for (let k = 0; k < Math.round(30 / FIXED_DT); k++) {
      const t = k * FIXED_DT;
      d.w.step(scriptedInput([], [], [], -Math.PI / 2));
      if (s.stats.step2Warps > 0 && step2T < 0) step2T = t;
      const act = s.debug().act;
      const busy = act === 'charge' || act === 'draw' || act === 'wave';
      if (busy && !wasAct) {
        if (step2T >= 0 && firstAfterStep2 < 0) firstAfterStep2 = t - step2T;
        if (s.stats.step3Casts > indepMarksTot) {
          indepMarksTot++;
          if (act === 'wave') step3Waves++;
          if (act === 'draw') step3Bursts++;
          const ctxNow = (s as unknown as { lastCtx: Parameters<typeof wholeOnScreen>[0] }).lastCtx;
          if (ctxNow && wholeOnScreen(ctxNow, d.w.player.pos)) indepMarksOk++;
        }
      }
      wasAct = busy;
    }
    console.log(`[ladyStall] 2. Step 2->3s->Step 3 (staring at wall): step2=${s.stats.step2Warps}, waitAfterStep2=${firstAfterStep2.toFixed(2)}s (>=3s), step3=${s.stats.step3Casts}, bursts=${step3Bursts}, waves=${step3Waves}, indepMarksInPic=${indepMarksOk}/${indepMarksTot}, step2PhysQMax=${s.stats.step2PhysQMax}`);
    expect(s.stats.step2Warps, 'Step 2 warps when Step 1 has no in-picture spot').toBeGreaterThanOrEqual(1);
    expect(firstAfterStep2, 'waits >= 3.0 s after Step 2 before Step 3').toBeGreaterThanOrEqual(3.0 - 1e-2);
    expect(s.stats.step3Casts, 'opens ground-floor burst Step 3 after 3 s').toBeGreaterThanOrEqual(1);
    expect(step3Bursts, 'Step 3 casts ONLY burst').toBe(s.stats.step3Casts);
    expect(step3Waves, 'Step 3 NEVER casts wave').toBe(0);
    expect(indepMarksOk, 'independent camera check: burst mark at P is in picture').toBe(indepMarksTot);
  });

  it('3. camera turned to Lady within 3 s of Step 2: zero Step 3, casts normally as Step 1', () => {
    const wall = box3(-2.5, 0, -18, -1.5, 14, 18);
    const lv = autumnGround([wall]);
    const d = duel(at(0, 0, 0), at(10, 0, 0), {
      level: lv,
      id: 3084,
      hearts: 5000,
      extra: { groupId: 88, sorceressSeason: 'autumn' },
    });
    const s = d.she;
    d.step();
    s.notice(d.w.sim.context(scriptedInput(), FIXED_DT), at(0, 0, 0), 'group');
    (s as unknown as { stillLeft: number; quietUntil: number }).stillLeft = 0;
    (s as unknown as { stillLeft: number; quietUntil: number }).quietUntil = -Infinity;
    let warns = 0, wasAct = false;
    for (let k = 0; k < Math.round(25 / FIXED_DT); k++) {
      const t = k * FIXED_DT;
      const yaw = t < 3.0 ? -Math.PI / 2 : yawOf({ x: s.pos.x - d.w.player.pos.x, y: 0, z: s.pos.z - d.w.player.pos.z });
      d.w.step(scriptedInput([], [], [], yaw));
      const act = s.debug().act;
      const busy = act === 'charge' || act === 'draw' || act === 'wave';
      if (busy && !wasAct) warns++;
      wasAct = busy;
    }
    console.log(`[ladyStall] 3. turned within 3s: warns=${warns}, step2=${s.stats.step2Warps}, step3=${s.stats.step3Casts}`);
    expect(warns).toBeGreaterThanOrEqual(2);
    expect(s.stats.step3Casts, 'zero Step 3 when player turns to look within 3 s').toBe(0);
  });
});
