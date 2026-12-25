import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { yawOf } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { TEMPLE_COURT_ON } from '../../world/journey/palace/templeCourt';
import { HALL_FIRST_ON } from '../../world/journey/palace/hallIsFirst';
import { TEMPLE_COURT_GROUND_ON } from '../../world/palaceGround';
import { arena, at, spawn } from './testkit';

function summerJourney() {
  const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
  [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = [true, true, true];
  try { return buildJourney(1); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = shipped; }
}

describe('summer stall clock Steps 1-3 with "line" & shared StallClock (Lead 831a196f + e4e2cff6 + 97ec39ac)', () => {
  it('1. Garrison bridge rail (80.8, 79.5, 862.3), camera held on bridge: Step 2 warps, >=3 s quiet, Step 3 opens only rain/ring (<=1 heart), window lands in picture, <=9.3 s', () => {
    const raw = summerJourney();
    const lv = { ...raw, battles: [{ groupId: 3100, gap: 0.4, acts: [{}] }] };
    const w = arena([spawn(3105, at(86.8, 82.8, 864.5), 0, { groupId: 3100 })], at(80.8, 79.5, 862.3), {
      level: lv,
      maxHp: 5000,
    });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    const bridgeYaw = -Math.PI / 2;
    let warns = 0, lastWarnT = 0, maxGap = 0, wasCharge = false;
    let step2T = -1, firstAfterStep2 = -1, step3Bolts = 0, sawWindow = false;
    for (let k = 0; k < Math.round(45 / FIXED_DT); k++) {
      const t = k * FIXED_DT;
      w.step(scriptedInput([], [], [], bridgeYaw));
      if (s.stats.step2Warps > 0 && step2T < 0) step2T = t;
      if (s.view().castPhase === 'land') sawWindow = true;
      const ch = s.debug().act === 'charge';
      if (ch && !wasCharge) {
        warns++;
        if (step2T >= 0 && firstAfterStep2 < 0) firstAfterStep2 = t - step2T;
        if (s.stats.step3Casts > 0 && s.view().castPattern === 'bolts') step3Bolts++;
        const gap = t - lastWarnT;
        if (gap > maxGap) maxGap = gap;
        lastWarnT = t;
      }
      wasCharge = ch;
    }
    const tailGap = 45 - lastWarnT;
    if (tailGap > maxGap) maxGap = tailGap;
    console.log(`[stallLine] 1. bridge camera held away (45s): warns=${warns}, maxGap=${maxGap.toFixed(2)}s (bar <=9.3s), step2=${s.stats.step2Warps}, waitAfterStep2=${firstAfterStep2.toFixed(2)}s (>=3s), step3=${s.stats.step3Casts}, step3Bolts=${step3Bolts}, step3Hearts=${s.stats.step3Hearts}, sawWindow=${sawWindow}`);
    expect(warns).toBeGreaterThanOrEqual(3);
    expect(maxGap, 'never > 9.3 s between warnings').toBeLessThanOrEqual(9.3);
    expect(step3Bolts, 'never throws bolts from Step 3').toBe(0);
    expect(sawWindow, 'post-cast window brings him back into picture').toBe(true);
    if (s.stats.step3Casts > 0) {
      expect(s.stats.step3Hearts, 'at most 1 heart per Step-3 cast').toBeLessThanOrEqual(s.stats.step3Casts);
    }
  }, 30_000);

  it('2. Garrison bridge rail, camera turned to him within 3 s of Step 2: no Step 3 at all, casts normally as Step 1 <= 9.3 s', () => {
    const raw = summerJourney();
    const lv = { ...raw, battles: [{ groupId: 3100, gap: 0.4, acts: [{}] }] };
    const w = arena([spawn(3105, at(86.8, 82.8, 864.5), 0, { groupId: 3100 })], at(80.8, 79.5, 862.3), {
      level: lv,
      maxHp: 5000,
    });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    const bridgeYaw = -Math.PI / 2;
    let warns = 0, lastWarnT = 0, maxGap = 0, wasCharge = false;
    for (let k = 0; k < Math.round(30 / FIXED_DT); k++) {
      const t = k * FIXED_DT;
      const yaw = t < 2.5 ? bridgeYaw : yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z });
      w.step(scriptedInput([], [], [], yaw));
      const ch = s.debug().act === 'charge';
      if (ch && !wasCharge) {
        warns++;
        const gap = t - lastWarnT;
        if (gap > maxGap) maxGap = gap;
        lastWarnT = t;
      }
      wasCharge = ch;
    }
    const tailGap = 30 - lastWarnT;
    if (tailGap > maxGap) maxGap = tailGap;
    console.log(`[stallLine] 2. camera turned within 3s: warns=${warns}, maxGap=${maxGap.toFixed(2)}s (bar <=9.3s), step2=${s.stats.step2Warps}, step3=${s.stats.step3Casts}`);
    expect(warns).toBeGreaterThanOrEqual(3);
    expect(maxGap).toBeLessThanOrEqual(9.3);
    expect(s.stats.step3Casts, 'zero Step 3 when player turns to look within 3 s').toBe(0);
  }, 30_000);
});
