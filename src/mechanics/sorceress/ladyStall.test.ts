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
import { buildJourney } from '../../world/ascent/journey';
import { TEMPLE_COURT_ON } from '../../world/journey/palace/templeCourt';
import { HALL_FIRST_ON } from '../../world/journey/palace/hallIsFirst';
import { TEMPLE_COURT_GROUND_ON } from '../../world/palaceGround';
import { placeGardenGroups } from '../../world/journey/palace/gardenGroups';
import { palaceLift } from '../../world/journey/palace/graph';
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
    const lv = autumnGround([
      box3(-1.8, 0, -18, -0.8, 14, 18),
      box3(-1.8, 0, 1.6, 3.0, 14, 2.2),
      box3(-1.8, 0, -2.2, 3.0, 14, -1.6),
      box3(2.4, 0, -0.35, 3.1, 14, 0.35),
    ]);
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
    console.log(`[ladyStall] 2. Step 2->3s->Step 3 (staring at wall): step2=${s.stats.step2Warps}, waitAfterStep2=${firstAfterStep2.toFixed(2)}s (>=3s), step3=${s.stats.step3Casts}, bursts=${step3Bursts}, waves=${step3Waves}, step3Hearts=${s.stats.step3Hearts}, indepMarksInPic=${indepMarksOk}/${indepMarksTot}, step2PhysQMax=${s.stats.step2PhysQMax}`);
    expect(s.stats.step3Hearts, 'at most 1 heart per Step-3 burst').toBeLessThanOrEqual(s.stats.step3Casts);
    expect(s.stats.step2Warps, 'Step 2 warps when Step 1 has no in-picture spot').toBeGreaterThanOrEqual(1);
    expect(firstAfterStep2, 'waits >= 3.0 s after Step 2 before Step 3').toBeGreaterThanOrEqual(3.0 - 1e-2);
    expect(s.stats.step3Casts, 'opens ground-floor burst Step 3 after 3 s').toBeGreaterThanOrEqual(1);
    expect(step3Bursts, 'Step 3 casts ONLY burst').toBe(s.stats.step3Casts);
    expect(step3Waves, 'Step 3 NEVER casts wave').toBe(0);
    expect(indepMarksOk, 'independent camera check: burst mark at P is in picture').toBe(indepMarksTot);
  });

  it('3. camera turned to Lady within 3 s of Step 2: zero Step 3, casts normally as Step 1', () => {
    const wall = box3(-1.8, 0, -18, -0.8, 14, 18);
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

  it('4-6. Sakura real-level pagoda places for 60 s each: (1.9, 844.8) & (-1.8, 843.5) under balcony, and (4.7, 853.6) inside lower room (no Step 3 in room): first warning & every gap <= 9.3 s', () => {
    const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
    [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = [true, true, true];
    let raw;
    try { raw = buildJourney(1); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = shipped; }
    const B = placeGardenGroups(raw);
    const lift = palaceLift(raw);
    const autumnAct = B.acts![2]; // autumn act (0-based: 0=spring, 1=summer, 2=autumn)
    const lv = {
      ...raw,
      solids: raw.solids.filter((sol) => !sol.tag?.includes('pagoda-door') && !sol.tag?.includes('pagoda-shutter')),
      battles: [
        {
          groupId: 88,
          gap: 0.4,
          sorceressCastsUp: true,
          indoorRooms: B.indoorRooms,
          ground: autumnAct.ground,
          acts: [{ ground: autumnAct.ground }],
        },
      ],
    };
    const cases: Array<[string, number, number, number, boolean]> = [
      ['4. under balcony (1.9, 844.8)', 1.9, 844.8, 853.9, false],
      ['5. under balcony (-1.8, 843.5)', -1.8, 843.5, 847.9, false],
      ['6. lower room (4.7, 853.6)', 4.7, 853.6, 856.0, true],
    ];
    for (const [label, px, pz, sz, isRoom] of cases) {
      const py = 68.0 + lift;
      const d = duel(at(px, py, pz), at(15.5, py, sz), {
        level: lv,
        id: 3084,
        hearts: 5000,
        extra: { groupId: 88, sorceressSeason: 'autumn' },
      });
      const s = d.she;
      d.step();
      s.notice(d.w.sim.context(scriptedInput(), FIXED_DT), at(px, py, pz), 'group');
      (s as unknown as { stillLeft: number; quietUntil: number }).stillLeft = 0;
      (s as unknown as { stillLeft: number; quietUntil: number }).quietUntil = -Infinity;
      let warns = 0, firstWarn = -1, lastActiveT = 0, maxGap = 0, wasAct = false;
      // Look north/up toward balcony/archer (away from Lady east at x=15.5)
      const awayYaw = isRoom ? Math.PI / 2 : -Math.PI / 2;
      for (let k = 0; k < Math.round(60 / FIXED_DT); k++) {
        const t = k * FIXED_DT;
        d.w.step(scriptedInput([], [], [], awayYaw));
        const act = s.debug().act;
        const busy = act === 'charge' || act === 'draw' || act === 'wave';
        if (busy && !wasAct) {
          warns++;
          if (firstWarn < 0) firstWarn = t;
          const gap = t - lastActiveT;
          if (gap > maxGap) maxGap = gap;
        }
        if (busy) lastActiveT = t;
        wasAct = busy;
      }
      const tail = 60 - lastActiveT;
      if (tail > maxGap) maxGap = tail;
      console.log(`[ladyStall] ${label} (60s): warns=${warns}, firstWarn=${firstWarn.toFixed(2)}s, maxGap=${maxGap.toFixed(2)}s (bar <=9.3s), step2=${s.stats.step2Warps}, step3=${s.stats.step3Casts}`);
      expect(firstWarn, `${label}: first warning <= 9.3 s`).toBeGreaterThanOrEqual(0);
      expect(firstWarn, `${label}: first warning <= 9.3 s`).toBeLessThanOrEqual(9.3);
      expect(maxGap, `${label}: every gap <= 9.3 s`).toBeLessThanOrEqual(9.3);
      if (isRoom) expect(s.stats.step3Casts, `${label}: NO Step 3 inside lower room`).toBe(0);
    }
  }, 60_000);
});
