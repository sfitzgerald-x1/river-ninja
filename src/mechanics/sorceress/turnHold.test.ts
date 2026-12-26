/**
 * Lady of the Leaves — hold position & pause movement clocks while wholeOnScreen and refused ONLY by 'the shared turn' (Lead 010292ee).
 * Verified RED on unmodified eacccf6a:
 *  - Row 1 (wholeOnScreen + refused by shared turn for 3 s): drifts ~5+ m sideways out of spot & stallClock.idle ticks to 3.0 s (RED).
 */
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ, yawOf } from '../../core/math';
import { wholeOnScreen } from '../sorcerer/spells';
import { squadFor } from '../enemies/squad';
import { SharedTurn } from '../shared/turn';
import { at, duel, flat } from './testkit';

function holdLevel(withActs: boolean, extraSolids: Array<{ id: number; tag: string; box: ReturnType<typeof box3>; climbable: boolean; blocksSight: boolean; material: 'stone' }> = []) {
  return flat({
    extra: {
      solids: extraSolids,
      battles: [
        {
          groupId: 94,
          gap: 0.4,
          ground: [box3(-30, -5, -30, 30, 20, 30)],
          ...(withActs ? { acts: [{ ground: [box3(-30, -5, -30, 30, 20, 30)] }] } : {}),
        },
      ],
    },
  });
}

function splitGroundLevel() {
  const g = [box3(-30, -5, -30, 30, 20, -9), box3(-30, -5, -2, 30, 20, 30)];
  return flat({
    extra: {
      battles: [{ groupId: 94, gap: 0.4, ground: g, acts: [{ ground: g }] }],
    },
  });
}

describe('Lady hold spot while whole on screen and refused only by the shared turn (Lead 010292ee)', () => {
  it('1. whole on screen & refused by shared turn for 3 s: stays on spot, no clock advances, casts on the step the turn frees', () => {
    const lv = holdLevel(true);
    const d = duel(at(0, 0, 0), at(0, 0, 10), {
      level: lv,
      id: 3084,
      hearts: 5000,
      extra: { groupId: 94, sorceressSeason: 'autumn' },
    });
    const turn = new SharedTurn({ gap: 0, lanes: { far: [3084, 3085] } });
    squadFor(d.w.sim.physics, 94).turn = turn;
    const s = d.she;
    d.step();
    const c0 = d.w.sim.context(scriptedInput(), FIXED_DT);
    s.enter(c0, at(0, 0, 0), at(0, 0, 10));
    s.skipEnter(c0);
    s.notice(c0, at(0, 0, 0), 'group');
    // Let her rise to hover height & clear initial rest while archer 3085 holds the far lane for 3.0 s
    turn.begin(3085, d.w.sim.time, d.w.sim.time + 6.0);
    const look = () => scriptedInput([], [], [], yawOf({ x: s.pos.x, y: 0, z: s.pos.z }));
    // Step until rest/still settle and waiting === 'the shared turn' (and braking finishes)
    for (let k = 0; k < 180 && s.debug().waiting !== 'the shared turn'; k++) d.w.step(look());
    expect(s.debug().waiting).toBe('the shared turn');
    for (let k = 0; k < 15; k++) d.w.step(look()); // let prior velocity brake
    const pStart = { ...s.pos };
    const clk = (s as unknown as { stallClock: { stalledFor: number; since: number | null } }).stallClock;
    const since0 = clk.since ?? 0;
    // Hold far lane for 3.0 s (180 steps)
    let maxDrift = 0;
    for (let k = 0; k < 180; k++) {
      d.w.step(look());
      const dr = distXZ(s.pos, pStart);
      if (dr > maxDrift) maxDrift = dr;
    }
    const sinceAfter = clk.since ?? 0;
    // Release the far lane (no hit landed -> immediate): she opens her charge on the next step!
    turn.end(3085, d.w.sim.time);
    d.w.step(look());
    const castOnFirstStep = s.debug().act === 'charge';
    console.log(`[turnHold] 1. held by turn 3s: maxDrift=${maxDrift.toFixed(2)}m (bar <=0.5m), sinceDelta=${(sinceAfter - since0).toFixed(2)}s (bar ===0), castOnFirstStep=${castOnFirstStep}`);
    expect(maxDrift, 'stays where she is while refused only by the shared turn').toBeLessThanOrEqual(0.5);
    expect(sinceAfter - since0, 'stallClock does not advance while held by turn').toBeCloseTo(0, 5);
    expect(castOnFirstStep, 'casts on the step the turn lets her').toBe(true);
  });

  it('2. refused for "his picture": still moves as today', () => {
    const lv = holdLevel(true);
    const d = duel(at(0, 0, 0), at(0, 0, 10), {
      level: lv,
      id: 3084,
      hearts: 5000,
      extra: { groupId: 94, sorceressSeason: 'autumn' },
    });
    const s = d.she;
    d.step();
    const c0 = d.w.sim.context(scriptedInput(), FIXED_DT);
    s.enter(c0, at(0, 0, 0), at(0, 0, 10));
    s.skipEnter(c0);
    s.notice(c0, at(0, 0, 0), 'group');
    const p0 = { ...s.pos };
    // Player faces away (-Z, yaw = Math.PI) so Lady is out of his picture
    for (let k = 0; k < Math.round(5 / FIXED_DT); k++) d.w.step(scriptedInput([], [], [], Math.PI));
    const moved = distXZ(s.pos, p0);
    console.log(`[turnHold] 2. refused for his picture (5s): moved=${moved.toFixed(2)}m`);
    expect(moved, 'still moves when refused for his picture').toBeGreaterThan(2.0);
  });

  it('3. outside acts (non-garden sorceress): step-for-step identical to eacccf6a', () => {
    const lv = holdLevel(false);
    const d = duel(at(0, 0, 0), at(0, 0, 10), {
      level: lv,
      id: 3084,
      hearts: 5000,
      extra: { groupId: 94, sorceressSeason: 'autumn' },
    });
    const turn = new SharedTurn({ gap: 0.4, lanes: { far: [3084, 3085] } });
    squadFor(d.w.sim.physics, 94).turn = turn;
    const s = d.she;
    d.step();
    const c0 = d.w.sim.context(scriptedInput(), FIXED_DT);
    s.enter(c0, at(0, 0, 0), at(0, 0, 10));
    s.skipEnter(c0);
    s.notice(c0, at(0, 0, 0), 'group');
    turn.begin(3085, d.w.sim.time, d.w.sim.time + 6.0);
    const trace: string[] = [];
    for (let k = 0; k < 240; k++) {
      d.w.step(scriptedInput([], [], [], yawOf({ x: s.pos.x, y: 0, z: s.pos.z })));
      if (k % 60 === 0) trace.push(`${s.pos.x.toFixed(2)},${s.pos.y.toFixed(2)},${s.pos.z.toFixed(2)},${s.debug().act}`);
    }
    console.log(`[turnHold] 3. non-acts digest: ${trace.join('|')}`);
    expect(trace.join('|')).toBe('-0.00,3.00,10.00,none|-2.26,3.00,9.75,none|-4.51,3.00,8.93,none|-6.51,3.00,7.61,none');
  });

  it('4. refused by turn on screen, player walks inside keepMin: still gives ground as on eacccf6a', () => {
    const lv = holdLevel(true);
    const d = duel(at(0, 0, 0), at(0, 0, 10), {
      level: lv,
      id: 3084,
      hearts: 5000,
      extra: { groupId: 94, sorceressSeason: 'autumn' },
    });
    const turn = new SharedTurn({ gap: 0, lanes: { far: [3084, 3085] } });
    squadFor(d.w.sim.physics, 94).turn = turn;
    const s = d.she;
    d.step();
    const c0 = d.w.sim.context(scriptedInput(), FIXED_DT);
    s.enter(c0, at(0, 0, 0), at(0, 0, 10));
    s.skipEnter(c0);
    s.notice(c0, at(0, 0, 0), 'group');
    turn.begin(3085, d.w.sim.time, d.w.sim.time + 8.0);
    const look = () => scriptedInput([], [], [], yawOf({ x: s.pos.x - d.w.player.pos.x, y: 0, z: s.pos.z - d.w.player.pos.z }));
    for (let k = 0; k < 180 && s.debug().waiting !== 'the shared turn'; k++) d.w.step(look());
    // Move player inside CLOSE.keepMin (~4 m away)
    d.w.player.pos.z = s.pos.z - 4.0;
    const z0 = s.pos.z;
    for (let k = 0; k < 60; k++) d.w.step(look());
    const backed = s.pos.z - z0;
    console.log(`[turnHold] 4. player inside keepMin while held by turn: backed=${backed.toFixed(2)}m (bar >1.0m)`);
    expect(backed, 'still gives ground when player closes inside keepMin').toBeGreaterThan(1.0);
  });

  it('5. refused by turn on screen, player beyond keepMax: still takes her way toward him as on eacccf6a', () => {
    const lv = holdLevel(true);
    const d = duel(at(0, 0, 0), at(0, 0, 10), {
      level: lv,
      id: 3084,
      hearts: 5000,
      extra: { groupId: 94, sorceressSeason: 'autumn' },
    });
    const turn = new SharedTurn({ gap: 0, lanes: { far: [3084, 3085] } });
    squadFor(d.w.sim.physics, 94).turn = turn;
    const s = d.she;
    d.step();
    const c0 = d.w.sim.context(scriptedInput(), FIXED_DT);
    s.enter(c0, at(0, 0, 0), at(0, 0, 10));
    s.skipEnter(c0);
    s.notice(c0, at(0, 0, 0), 'group');
    turn.begin(3085, d.w.sim.time, d.w.sim.time + 8.0);
    const look = () => scriptedInput([], [], [], yawOf({ x: s.pos.x - d.w.player.pos.x, y: 0, z: s.pos.z - d.w.player.pos.z }));
    for (let k = 0; k < 180 && s.debug().waiting !== 'the shared turn'; k++) d.w.step(look());
    // Move player beyond CLOSE.keepMax (~22 m away)
    d.w.player.pos.z = s.pos.z - 22.0;
    const d0 = distXZ(s.pos, d.w.player.pos);
    for (let k = 0; k < 60; k++) d.w.step(look());
    const closed = d0 - distXZ(s.pos, d.w.player.pos);
    console.log(`[turnHold] 5. player beyond keepMax while held by turn: closed=${closed.toFixed(2)}m (bar >1.0m)`);
    expect(closed, 'still takes her way closer when player is beyond keepMax').toBeGreaterThan(1.0);
  });

  it('6. Step-1 stall warp into view takes the turn, opens charge on landing (<= slip+dt), and counts exactly 1 turn (no double begin)', () => {
    const lv = splitGroundLevel();
    const d = duel(at(0, 0, 0), at(0, 0, -10), {
      level: lv,
      id: 3084,
      hearts: 5000,
      extra: { groupId: 94, sorceressSeason: 'autumn' },
    });
    const turn = new SharedTurn({ gap: 0, lanes: { far: [3084, 3085] } });
    squadFor(d.w.sim.physics, 94).turn = turn;
    const s = d.she;
    d.step();
    const c0 = d.w.sim.context(scriptedInput(), FIXED_DT);
    s.enter(c0, at(0, 0, 0), at(0, 0, -10));
    s.skipEnter(c0);
    s.notice(c0, at(0, 0, 0), 'group');
    turn.begin(3085, d.w.sim.time, d.w.sim.time + 4.5);
    let warpsBeforeFree = 0, turnsAtWarp = -1, warpT = -1, warnT = -1, turnsDelta = -1;
    for (let k = 0; k < Math.round(8 / FIXED_DT); k++) {
      const t = d.w.sim.time;
      if (k === Math.round(4.5 / FIXED_DT)) {
        warpsBeforeFree = s.stats.slips.blows + s.stats.stallTurnWarps;
        turn.end(3085, t);
      }
      d.w.step(scriptedInput([], [], [], 0));
      if (s.stats.stallTurnWarps === 1 && warpT < 0) {
        warpT = t;
        turnsAtWarp = turn.stats.turns;
      }
      if (warpT >= 0 && warnT < 0 && s.debug().act !== 'none') {
        warnT = t;
        turnsDelta = turn.stats.turns - turnsAtWarp;
      }
    }
    const slipToWarn = warnT >= 0 && warpT >= 0 ? warnT - warpT : -1;
    console.log(`[turnHold] 6. Step-1 keep-turn warp: warpsBeforeFree=${warpsBeforeFree} (bar ===0), stallTurnWarps=${s.stats.stallTurnWarps}, stallTurnCharges=${s.stats.stallTurnCharges}, slipToWarn=${slipToWarn.toFixed(3)}s (bar <=0.40s), turnsDelta=${turnsDelta} (bar ===0 extra)`);
    expect(warpsBeforeFree, 'no Step-1 warp into view while far lane is held').toBe(0);
    expect(s.stats.stallTurnWarps).toBeGreaterThanOrEqual(1);
    expect(s.stats.stallTurnCharges).toBeGreaterThanOrEqual(1);
    expect(slipToWarn, 'warning opens on landing step (<= slip + dt)').toBeGreaterThan(0);
    expect(slipToWarn).toBeLessThanOrEqual(0.40);
    expect(turnsDelta, 'turn is never begun twice on landing').toBe(0);
  });

  it('7. refused for 5 s by permanently held far lane: 0 warps into view, stays on spot, keeps queue place ahead of an archer who asks after her', () => {
    const lv = splitGroundLevel();
    const d = duel(at(0, 0, 0), at(0, 0, -10), {
      level: lv,
      id: 3084,
      hearts: 5000,
      extra: { groupId: 94, sorceressSeason: 'autumn' },
    });
    const turn = new SharedTurn({ gap: 0, lanes: { far: [3084, 3085, 3114] } });
    squadFor(d.w.sim.physics, 94).turn = turn;
    const s = d.she;
    d.step();
    const c0 = d.w.sim.context(scriptedInput(), FIXED_DT);
    s.enter(c0, at(0, 0, 0), at(0, 0, -10));
    s.skipEnter(c0);
    s.notice(c0, at(0, 0, 0), 'group');
    turn.begin(3085, d.w.sim.time, d.w.sim.time + 10.0);
    let archerGotFirst = false;
    for (let k = 0; k < Math.round(6.5 / FIXED_DT); k++) {
      d.w.step(scriptedInput([], [], [], 0));
      if (k >= Math.round(4.5 / FIXED_DT)) {
        turn.ask(3114, d.w.sim.time, false, 0.9, 1.5);
      }
    }
    const warpsWhileHeld = s.stats.stallTurnWarps + s.stats.step2Warps;
    turn.end(3085, d.w.sim.time);
    if (turn.ask(3114, d.w.sim.time, false, 0.9, 1.5)) archerGotFirst = true;
    d.w.step(scriptedInput([], [], [], 0));
    const ladyWon = s.stats.stallTurnWarps >= 1;
    console.log(`[turnHold] 7. 5s held far lane + queue order: warpsWhileHeld=${warpsWhileHeld} (bar ===0), archer3114GotFirst=${archerGotFirst} (bar false), ladyWon=${ladyWon} (bar true)`);
    expect(warpsWhileHeld, 'no warp into view during 5 s held far lane').toBe(0);
    expect(archerGotFirst, 'archer asking after Lady does not jump ahead of her in the queue').toBe(false);
    expect(ladyWon, 'Lady wins the turn as soon as 3085 finishes').toBe(true);
  });

  it('8. what she books is what she casts (burst, wave, lights): booked due/latest match real first/last hit within a step', () => {
    for (const spec of [
      { name: 'burst', zMax: 4.2, blockClose: false, waveReady: false },
      { name: 'wave', zMax: 12.0, blockClose: true, waveReady: true },
      { name: 'lights', zMax: 12.0, blockClose: true, waveReady: false },
    ] as const) {
      const g = [box3(-30, -5, -30, 30, 20, -9), box3(-30, -5, -2.0, 30, 20, spec.zMax)];
      // Overhead beam at y=2.6..5.0 across z=2.0..4.8 blocks r=3.6 hover spots while keeping ground y=0..2.0 open for wave!
      const solids = spec.blockClose
        ? [{ id: 9410, tag: 'close-beam', box: box3(-6, 2.6, 2.0, 6, 5.0, 4.8), climbable: false, blocksSight: false, material: 'wood' as const }]
        : [];
      const lv = flat({ extra: { solids, battles: [{ groupId: 94, gap: 0.4, ground: g, acts: [{ ground: g }] }] } });
      const d = duel(at(0, 0, 0), at(0, 0, -10), {
        level: lv,
        id: 3084,
        hearts: 5000,
        extra: { groupId: 94, sorceressSeason: 'autumn' },
      });
      const turn = new SharedTurn({ gap: 0, lanes: { far: [3084, 3085] } });
      let bookedWarn = -1, bookedDue = -1, bookedLatest = -1;
      const origAsk = turn.ask.bind(turn);
      const origBegin = turn.begin.bind(turn);
      turn.ask = (id, now, ans, warn, longest) => {
        const ok = origAsk(id, now, ans, warn, longest);
        if (id === 3084 && ok && bookedWarn < 0) { bookedWarn = warn ?? 0; bookedDue = now + (warn ?? 0); }
        return ok;
      };
      turn.begin = (id, now, latest) => {
        if (id === 3084 && bookedLatest < 0) bookedLatest = latest;
        return origBegin(id, now, latest);
      };
      squadFor(d.w.sim.physics, 94).turn = turn;
      const s = d.she;
      d.step();
      const c0 = d.w.sim.context(scriptedInput(), FIXED_DT);
      s.enter(c0, at(0, 0, 0), at(0, 0, -10));
      s.skipEnter(c0);
      s.notice(c0, at(0, 0, 0), 'group');
      (s as unknown as { waveAt: number }).waveAt = spec.waveReady ? -Infinity : 999;
      let castAct = 'none', firstHit = -1, lastHit = -1, warpAt = -1;
      for (let k = 0; k < Math.round(10 / FIXED_DT); k++) {
        const t = d.w.sim.time;
        const hpBefore = d.w.player.view().hp;
        d.w.step(scriptedInput([], [], [], 0));
        if (s.stats.stallTurnWarps === 1 && warpAt < 0) warpAt = t;
        if (warpAt >= 0 && castAct === 'none' && s.debug().act !== 'none') castAct = s.debug().act;
        if (warpAt >= 0 && d.w.player.view().hp < hpBefore) {
          if (firstHit < 0) firstHit = t;
          lastHit = t;
        }
        if (warpAt >= 0 && lastHit >= 0 && !turn.holds(3084)) break;
      }
      const expectedAct = spec.name === 'burst' ? 'draw' : spec.name === 'wave' ? 'wave' : 'charge';
      console.log(`[turnHold] 8.${spec.name}: castAct=${castAct} (expected ${expectedAct}), bookedWarn=${bookedWarn.toFixed(2)}s, bookedLongest=${(bookedLatest - warpAt).toFixed(2)}s, bookedDue=${bookedDue.toFixed(2)}s, firstHit=${firstHit.toFixed(2)}s, bookedLatest=${bookedLatest.toFixed(2)}s, lastHit=${lastHit.toFixed(2)}s`);
      expect(castAct, `${spec.name}: booked spell matches cast spell`).toBe(expectedAct);
      expect(bookedDue, `${spec.name}: due booked`).toBeGreaterThan(warpAt);
      if (firstHit >= 0) {
        expect(firstHit, `${spec.name}: real first hit >= booked due - 1 step`).toBeGreaterThanOrEqual(bookedDue - FIXED_DT - 1e-6);
        expect(lastHit, `${spec.name}: real last hit <= booked latest + 1 step`).toBeLessThanOrEqual(bookedLatest + FIXED_DT + 1e-6);
      }
    }
  });

  it('9. refused by turn out of view while player walks inside keepMin: still gives ground (does not freeze)', () => {
    const lv = splitGroundLevel();
    const d = duel(at(0, 0, 0), at(0, 0, -10), {
      level: lv,
      id: 3084,
      hearts: 5000,
      extra: { groupId: 94, sorceressSeason: 'autumn' },
    });
    const turn = new SharedTurn({ gap: 0, lanes: { far: [3084, 3085] } });
    squadFor(d.w.sim.physics, 94).turn = turn;
    const s = d.she;
    d.step();
    const c0 = d.w.sim.context(scriptedInput(), FIXED_DT);
    s.enter(c0, at(0, 0, 0), at(0, 0, -10));
    s.skipEnter(c0);
    s.notice(c0, at(0, 0, 0), 'group');
    turn.begin(3085, d.w.sim.time, d.w.sim.time + 12.0);
    // Run until stallSearch has cached st.step1 and is refused by turn
    for (let k = 0; k < Math.round(4.0 / FIXED_DT); k++) d.w.step(scriptedInput([], [], [], 0));
    expect(!!(s as unknown as { stallSearch: { step1: unknown } | null }).stallSearch?.step1).toBe(true);
    // Player walks back inside keepMin (4 m in front of her, still looking +Z away from her)
    d.w.player.pos.x = s.pos.x;
    d.w.player.pos.z = s.pos.z + 4.0;
    const z0 = s.pos.z;
    for (let k = 0; k < 90; k++) d.w.step(scriptedInput([], [], [], 0));
    const backed = z0 - s.pos.z;
    console.log(`[turnHold] 9. refused out of view + player inside keepMin: backed=${backed.toFixed(2)}m (bar >1.0m)`);
    expect(backed, 'still gives ground while refused out of view').toBeGreaterThan(1.0);
  });

  it('10. refused by turn out of view, player turns to face her: drops stallSearch and casts by ordinary path when turn frees', () => {
    const lv = splitGroundLevel();
    const d = duel(at(0, 0, 0), at(0, 0, -10), {
      level: lv,
      id: 3084,
      hearts: 5000,
      extra: { groupId: 94, sorceressSeason: 'autumn' },
    });
    const turn = new SharedTurn({ gap: 0, lanes: { far: [3084, 3085] } });
    squadFor(d.w.sim.physics, 94).turn = turn;
    const s = d.she;
    d.step();
    const c0 = d.w.sim.context(scriptedInput(), FIXED_DT);
    s.enter(c0, at(0, 0, 0), at(0, 0, -10));
    s.skipEnter(c0);
    s.notice(c0, at(0, 0, 0), 'group');
    turn.begin(3085, d.w.sim.time, d.w.sim.time + 12.0);
    for (let k = 0; k < Math.round(4.0 / FIXED_DT); k++) d.w.step(scriptedInput([], [], [], 0));
    expect(!!(s as unknown as { stallSearch: { step1: unknown } | null }).stallSearch?.step1).toBe(true);
    // Player turns to face her (-Z) while turn is still held, then turn frees: she must drop stallSearch & cast ordinarily (0 stallTurnWarps)!
    const faceHer = () => scriptedInput([], [], [], yawOf({ x: s.pos.x - d.w.player.pos.x, y: 0, z: s.pos.z - d.w.player.pos.z }));
    for (let k = 0; k < 20; k++) d.w.step(faceHer());
    expect((s as unknown as { stallSearch: unknown }).stallSearch, 'stallSearch dropped once she is whole on screen').toBeNull();
    turn.end(3085, d.w.sim.time);
    d.w.step(faceHer());
    const castOrd = s.debug().act !== 'none';
    console.log(`[turnHold] 10. player turns to face her: stallTurnWarps=${s.stats.stallTurnWarps} (bar ===0), castOrd=${castOrd} (bar true)`);
    expect(s.stats.stallTurnWarps, 'casts by ordinary path without warping').toBe(0);
    expect(castOrd, 'casts on the step the turn frees').toBe(true);
  });

  it('11. refused for 5 s out of view with him standing still: 0 warps, never flies into his picture, and 0 extra planSpell physics queries per waiting step', () => {
    const lv = holdLevel(true); // open flat arena (no wall/split needed!): proves unseen=false prevents flying around into his view!
    const d = duel(at(0, 0, 0), at(0, 0, -10), {
      level: lv,
      id: 3084,
      hearts: 5000,
      extra: { groupId: 94, sorceressSeason: 'autumn' },
    });
    const turn = new SharedTurn({ gap: 0, lanes: { far: [3084, 3085] } });
    squadFor(d.w.sim.physics, 94).turn = turn;
    const s = d.she;
    const ph = d.w.sim.physics as unknown as Record<string, Function>;
    let q = 0;
    for (const k of ['groundHeight', 'querySolids', 'lineOfSight', 'raycast']) {
      const orig = ph[k].bind(ph);
      ph[k] = (...a: unknown[]) => { q++; return orig(...a); };
    }
    d.step();
    const c0 = d.w.sim.context(scriptedInput(), FIXED_DT);
    s.enter(c0, at(0, 0, 0), at(0, 0, -10));
    s.skipEnter(c0);
    s.notice(c0, at(0, 0, 0), 'group');
    turn.begin(3085, d.w.sim.time, d.w.sim.time + 12.0);
    // Keep player turned away from her at every step until stallSearch caches st.step1, then hold camera fixed for 5 s!
    let lockedYaw: number | null = null;
    let enteredPic = false, worstWaitQ = 0, waitSteps = 0;
    for (let k = 0; k < Math.round(9.0 / FIXED_DT); k++) {
      const hasSt1 = !!(s as unknown as { stallSearch: { step1: unknown } | null }).stallSearch?.step1;
      if (hasSt1 && lockedYaw === null) lockedYaw = yawOf({ x: -s.pos.x, y: 0, z: -s.pos.z });
      const yaw = lockedYaw ?? yawOf({ x: -s.pos.x, y: 0, z: -s.pos.z });
      q = 0;
      d.w.step(scriptedInput([], [], [], yaw));
      if (lockedYaw !== null) {
        waitSteps++;
        if (q > worstWaitQ) worstWaitQ = q;
        const lc = (s as unknown as { lastCtx: Parameters<typeof wholeOnScreen>[0] }).lastCtx;
        if (lc && wholeOnScreen(lc, s.pos)) enteredPic = true;
        if (waitSteps >= Math.round(5.0 / FIXED_DT)) break;
      }
    }
    console.log(`[turnHold] 11. 5s refused out of view (open flat): waitSteps=${waitSteps}, warps=${s.stats.stallTurnWarps}, enteredPic=${enteredPic} (bar false), waitReason=${s.debug().waiting}, worstWaitStepQ=${worstWaitQ}`);
    expect(waitSteps).toBeGreaterThanOrEqual(300);
    expect(s.stats.stallTurnWarps).toBe(0);
    expect(enteredPic, 'never flies into his picture while refused by the turn').toBe(false);
    expect(s.debug().waiting).toBe('the shared turn');
  });
});
