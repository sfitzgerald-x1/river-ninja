/**
 * Verified RED controls for Row 3 (Lead 3bdbd2d0 #3 & 3ff39bca):
 *  - Bare a0cca1d4 (whole cure off): warns=0, step2=0, step3=0 -> RED (fails step2>=1 & step3>=1).
 *  - Step 2 switched off (only Step 1 + Step 3): step2=0, step3=0, warns=0 -> RED (Step 1 returns null facing wall).
 *  - Step 3 switched off (only Step 1 + Step 2): step2>=3, step3=0, warns=0 -> RED (keeps repeating Step 2, never casts).
 *  - Row 5 pitched-up control (picture check removed): casts rain unseen while player looks at sky -> RED.
 */
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { yawOf } from '../../core/math';
import { wholeOnScreen } from './spells';
import { buildJourney } from '../../world/ascent/journey';
import { TEMPLE_COURT_ON } from '../../world/journey/palace/templeCourt';
import { HALL_FIRST_ON } from '../../world/journey/palace/hallIsFirst';
import { TEMPLE_COURT_GROUND_ON } from '../../world/palaceGround';
import { arena, at, spawn } from './testkit';

/** Built once for all six rows: each of them copies it before it changes anything, and building it takes most of their time. */
let built: ReturnType<typeof buildJourney> | undefined;
function summerJourney() {
  return (built ??= buildSummer());
}
function buildSummer() {
  const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
  [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = [true, true, true];
  try { return buildJourney(1); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = shipped; }
}

describe('summer stall clock Steps 1-3 with "line" & shared StallClock (Lead 831a196f + e4e2cff6 + 97ec39ac)', () => {
  it('1. Garrison bridge rail (80.8, 79.5, 862.3), camera west: no trap (passes on bare a0cca1d4 too), warning within 9.3 s', () => {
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
    let warns = 0, lastActiveT = 0, maxGap = 0, wasCharge = false;
    let step2T = -1, firstAfterStep2 = -1, step3Bolts = 0, sawWindow = false;
    for (let k = 0; k < Math.round(45 / FIXED_DT); k++) {
      const t = k * FIXED_DT;
      w.step(scriptedInput([], [], [], bridgeYaw));
      if (s.stats.step2Warps > 0 && step2T < 0) step2T = t;
      if (s.view().castPhase === 'land') sawWindow = true;
      const act = s.debug().act;
      const ch = act === 'charge';
      if (ch && !wasCharge) {
        warns++;
        if (step2T >= 0 && firstAfterStep2 < 0) firstAfterStep2 = t - step2T;
        if (s.stats.step3Casts > 0 && s.view().castPattern === 'bolts') step3Bolts++;
        const gap = t - lastActiveT;
        if (gap > maxGap) maxGap = gap;
      }
      if (act === 'charge' || act === 'cast') lastActiveT = t;
      wasCharge = ch;
    }
    const tailGap = 45 - lastActiveT;
    if (tailGap > maxGap) maxGap = tailGap;
    console.log(`[stallLine] 1. bridge camera held away (45s): warns=${warns}, maxGap=${maxGap.toFixed(2)}s (bar <=9.3s), step2=${s.stats.step2Warps}, waitAfterStep2=${firstAfterStep2.toFixed(2)}s (>=3s), step3=${s.stats.step3Casts}, step3Bolts=${step3Bolts}, step3Hearts=${s.stats.step3Hearts}, sawWindow=${sawWindow}, marksInPic=${s.stats.step3MarksInPic}/${s.stats.step3MarksTotal}, step2PhysQMax=${s.stats.step2PhysQMax}`);
    expect(warns).toBeGreaterThanOrEqual(3);
    expect(maxGap, 'never > 9.3 s between warnings').toBeLessThanOrEqual(9.3);
    expect(step3Bolts, 'never throws bolts from Step 3').toBe(0);
    expect(sawWindow, 'post-cast window brings him back into picture').toBe(true);
    if (s.stats.step3Casts > 0) {
      expect(s.stats.step3Hearts, 'at most 1 heart per Step-3 cast').toBeLessThanOrEqual(s.stats.step3Casts);
    }
  }, 120_000);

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
  }, 120_000);

  it('3. Step 2 -> 3 s wait -> Step 3 (player facing away into solid wall so Step 1 returns null): step2>=1, wait>=3s, step3>=1, step3Bolts=0, step3Hearts<=step3Casts, window lands', () => {
    const raw = summerJourney();
    // Place a tall wall right in front of the player at x=77 so looking west (-PI/2) has ZERO in-picture warp spots (Step 1 returns null -> Step 2 + Step 3!)
    const wall = {
      id: 9901,
      tag: 'test-wall',
      box: { min: { x: 78.0, y: 78.0, z: 850.0 }, max: { x: 79.0, y: 92.0, z: 876.0 } },
      climbable: false,
      blocksSight: true,
      material: 'stone' as const,
    };
    const lv = { ...raw, solids: [...raw.solids, wall], battles: [{ groupId: 3100, gap: 0.4, acts: [{}] }] };
    const w = arena([spawn(3105, at(86.8, 82.8, 864.5), 0, { groupId: 3100 })], at(80.8, 79.5, 862.3), {
      level: lv,
      maxHp: 5000,
    });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    // Put sorcerer at 50% HP so rain ('fan') IS legitimately in his own spell list (no spell outside his kit, Lead db335de8 #1)
    (s as unknown as { health: { hp: number; max: number } }).health.hp = (s as unknown as { health: { max: number } }).health.max * 0.5;
    const wallYaw = -Math.PI / 2; // staring straight into the solid wall at x=78..79
    let step2T = -1, firstAfterStep2 = -1, step3Bolts = 0, sawWindow = false, wasCharge = false, indepMarksOk = 0, indepMarksTot = 0;
    for (let k = 0; k < Math.round(30 / FIXED_DT); k++) {
      const t = k * FIXED_DT;
      w.step(scriptedInput([], [], [], wallYaw));
      if (s.stats.step2Warps > 0 && step2T < 0) step2T = t;
      if (s.view().castPhase === 'land') sawWindow = true;
      const ch = s.debug().act === 'charge';
      if (ch && !wasCharge) {
        if (step2T >= 0 && firstAfterStep2 < 0) firstAfterStep2 = t - step2T;
        if (s.stats.step3Casts > 0 && s.view().castPattern === 'bolts') step3Bolts++;
        if (s.stats.step3Casts > indepMarksTot) {
          indepMarksTot++;
          const ctxNow = (s as unknown as { lastCtx: Parameters<typeof wholeOnScreen>[0] }).lastCtx;
          const sr = (s as unknown as { step3Rain: { lights: Array<{ at: { x: number; y: number; z: number } }> } | null }).step3Rain;
          const fire = (s as unknown as { fire: { ring: { centre: { x: number; y: number; z: number } } | null } }).fire;
          const marks = sr
            ? sr.lights.filter((l) => Math.hypot(l.at.x - w.player.pos.x, l.at.z - w.player.pos.z) <= 2.0 + 1e-6).map((l) => l.at)
            : fire.ring?.centre ? [fire.ring.centre] : [];
          if (marks.length > 0 && marks.every((m) => wholeOnScreen(ctxNow, m))) indepMarksOk++;
        }
      }
      wasCharge = ch;
    }
    console.log(`[stallLine] 3. Step 2->3s->Step 3 (staring at wall): step2=${s.stats.step2Warps}, waitAfterStep2=${firstAfterStep2.toFixed(2)}s (>=3s), step3=${s.stats.step3Casts}, step3Bolts=${step3Bolts}, step3Hearts=${s.stats.step3Hearts}, sawWindow=${sawWindow}, indepMarksInPic=${indepMarksOk}/${indepMarksTot}, step2PhysQMax=${s.stats.step2PhysQMax}`);
    expect(indepMarksOk, 'independent camera check: every Step-3 ground mark is in the player picture when it opens').toBe(indepMarksTot);
    expect(s.stats.step2Warps, 'Step 2 warps when Step 1 has no in-picture spot').toBeGreaterThanOrEqual(1);
    expect(firstAfterStep2, 'waits >= 3.0 s after Step 2 before Step 3').toBeGreaterThanOrEqual(3.0 - 1e-2);
    expect(s.stats.step3Casts, 'opens a ground-painted Step 3 cast after 3 s').toBeGreaterThanOrEqual(1);
    expect(step3Bolts, 'never throws bolts from Step 3').toBe(0);
    expect(s.stats.step3Hearts, 'at most 1 heart per Step-3 cast').toBeLessThanOrEqual(s.stats.step3Casts);
    expect(sawWindow, 'post-cast window brings him back beside player').toBe(true);
  }, 120_000);

  it('4. full HP on bridge staring at wall (no ground-painted spell in his kit): NO Step 3 outside his list, repeats Step 2 with sound (Lead db335de8 #1)', () => {
    const raw = summerJourney();
    const wall = {
      id: 9902,
      tag: 'test-wall',
      box: { min: { x: 78.0, y: 78.0, z: 850.0 }, max: { x: 79.0, y: 92.0, z: 876.0 } },
      climbable: false,
      blocksSight: true,
      material: 'stone' as const,
    };
    const lv = { ...raw, solids: [...raw.solids, wall], battles: [{ groupId: 3100, gap: 0.4, acts: [{}] }] };
    const w = arena([spawn(3105, at(86.8, 82.8, 864.5), 0, { groupId: 3100 })], at(80.8, 79.5, 862.3), {
      level: lv,
      maxHp: 5000,
    });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    for (let k = 0; k < Math.round(15 / FIXED_DT); k++) {
      w.step(scriptedInput([], [], [], -Math.PI / 2));
    }
    console.log(`[stallLine] 4. full HP staring at wall (no ground spell in kit): step2=${s.stats.step2Warps}, step3=${s.stats.step3Casts}, step2PhysQMax=${s.stats.step2PhysQMax}`);
    expect(s.stats.step2Warps, 'keeps taking Step 2 to show himself').toBeGreaterThanOrEqual(2);
    expect(s.stats.step3Casts, 'never invents a spell outside his own list').toBe(0);
  }, 120_000);

  it('5. wall-staring scene with camera pitched UP so ground at feet is out of picture (Lead 134c1090 #3): NO Step 3, repeats Step 2, 0 casts, 0 HP lost', () => {
    const raw = summerJourney();
    const wall = {
      id: 9903,
      tag: 'test-wall',
      box: { min: { x: 78.0, y: 78.0, z: 850.0 }, max: { x: 79.0, y: 92.0, z: 876.0 } },
      climbable: false,
      blocksSight: true,
      material: 'stone' as const,
    };
    const lv = { ...raw, solids: [...raw.solids, wall], battles: [{ groupId: 3100, gap: 0.4, acts: [{}] }] };
    const w = arena([spawn(3105, at(86.8, 82.8, 864.5), 0, { groupId: 3100 })], at(80.8, 79.5, 862.3), {
      level: lv,
      maxHp: 5000,
    });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    (s as unknown as { health: { hp: number; max: number } }).health.hp = (s as unknown as { health: { max: number } }).health.max * 0.5;
    const hp0 = w.player.view().hp;
    let warns = 0;
    for (let k = 0; k < Math.round(20 / FIXED_DT); k++) {
      const inp = scriptedInput([], [], [], -Math.PI / 2);
      inp.cameraPos = { x: w.player.pos.x + 3.5, y: w.player.pos.y + 2.0, z: w.player.pos.z };
      inp.cameraPitch = 0.85;
      w.sim.step(inp, FIXED_DT);
      if (s.debug().act === 'charge') warns++;
    }
    const lostHp = hp0 - w.player.view().hp;
    console.log(`[stallLine] 5. wall-staring camera pitched UP (20s): step2=${s.stats.step2Warps}, step3=${s.stats.step3Casts}, warns=${warns}, lostHp=${lostHp}`);
    expect(s.stats.step2Warps, 'repeats Step 2 when ground marks are out of picture').toBeGreaterThanOrEqual(2);
    expect(s.stats.step3Casts, 'NO Step 3 when ground marks are out of picture').toBe(0);
    expect(warns, '0 casts while ground marks are out of picture').toBe(0);
    expect(lostHp, '0 HP lost').toBe(0);
  }, 120_000);

  it('6. Step-3 rain opened with ground in picture, then camera pitches UP mid-charge (Lead d86b58ee): cast is called off at release, 0 storms thrown, 0 HP lost', () => {
    const raw = summerJourney();
    const wall = {
      id: 9904,
      tag: 'test-wall',
      box: { min: { x: 78.0, y: 78.0, z: 850.0 }, max: { x: 79.0, y: 92.0, z: 876.0 } },
      climbable: false,
      blocksSight: true,
      material: 'stone' as const,
    };
    const lv = { ...raw, solids: [...raw.solids, wall], battles: [{ groupId: 3100, gap: 0.4, acts: [{}] }] };
    const w = arena([spawn(3105, at(86.8, 82.8, 864.5), 0, { groupId: 3100 })], at(80.8, 79.5, 862.3), {
      level: lv,
      maxHp: 5000,
    });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    (s as unknown as { health: { hp: number; max: number } }).health.hp = (s as unknown as { health: { max: number } }).health.max * 0.5;
    const hp0 = w.player.view().hp;
    let turnedUp = false;
    for (let k = 0; k < Math.round(16 / FIXED_DT); k++) {
      if (s.stats.step3Casts > 0) turnedUp = true;
      if (turnedUp) {
        const inp = scriptedInput([], [], [], -Math.PI / 2);
        inp.cameraPos = { x: w.player.pos.x + 3.5, y: w.player.pos.y + 2.0, z: w.player.pos.z };
        inp.cameraPitch = 0.85;
        w.sim.step(inp, FIXED_DT);
      } else {
        w.step(scriptedInput([], [], [], -Math.PI / 2));
      }
    }
    const lostHp = hp0 - w.player.view().hp;
    console.log(`[stallLine] 6. camera pitched UP mid-charge: step3Opened=${s.stats.step3Casts}, calledOff=${s.stats.calledOff}, stormsThrown=${s.stats.casts.fan}, lostHp=${lostHp}`);
    expect(s.stats.step3Casts, 'Step-3 rain charge opened while ground was in picture').toBeGreaterThanOrEqual(1);
    expect(s.stats.calledOff, 'called off at release when camera pitched up mid-charge').toBeGreaterThanOrEqual(1);
    expect(s.stats.casts.fan, '0 rain storms released when camera turned away mid-charge').toBe(0);
    expect(lostHp, '0 HP lost').toBe(0);
  }, 120_000);
});
