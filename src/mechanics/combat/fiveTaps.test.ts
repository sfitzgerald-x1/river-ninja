// FIVE QUICK TAPS — OPTION B (Mechanics Lead 73a6bcf7 / Captain 2a294baf #2):
// At most one extra queued light tap across the third blow (swipe[2]), TTL <= 0.50 s (the third blow's own length),
// zero change to frame data or DPS, and emptied immediately on dodge, jump, heavy, or throw without costing a step.
import { describe, expect, it } from 'vitest';
import type { Action } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { flatLevel } from '../archer/testkit';
import { createPlayer } from '../player';
import { deliverHit, makeHit } from '../shared/damage';
import { stubShuriken, TrainingDummy } from '../shared/testing/stubs';
import { FIVE_TAPS_ON, PlayerCombat } from './playerCombat';

function makeRig(withEnemy: boolean) {
  const level = flatLevel();
  const sim = new Sim(level);
  const combat = new PlayerCombat({ shuriken: stubShuriken });
  const player = createPlayer({ spawn: { x: 0, y: 0, z: 0 }, combat });
  sim.add(player);
  let foe: TrainingDummy | null = null;
  if (withEnemy) {
    foe = new TrainingDummy({ id: 50, pos: { x: 0, y: 0, z: 1.8 }, yaw: Math.PI, hp: 999, awareness: 'alert' });
    sim.add(foe);
  }
  const swipes: { t: number; idx: number }[] = [];
  const dodges: number[] = [];
  const jumps: number[] = [];
  const throws: number[] = [];
  sim.events.on('swipe', (e) => swipes.push({ t: sim.time, idx: e.comboIndex }));
  sim.events.on('dodge', () => dodges.push(sim.time));
  sim.events.on('jump', () => jumps.push(sim.time));
  sim.events.on('throw', () => throws.push(sim.time));
  const step = (down: Action[] = [], pressed: Action[] = []) => {
    sim.step(scriptedInput(down, pressed, [], 0), FIXED_DT);
    return player.view();
  };
  for (let i = 0; i < 15; i++) step();
  swipes.length = dodges.length = jumps.length = throws.length = 0;
  return { sim, combat, player, foe, swipes, dodges, jumps, throws, step };
}

describe('Five quick taps — Option B (1 extra queued tap across swipe[2], Lead 73a6bcf7)', () => {
  for (const [label, withEnemy, tapsMs] of [
    ['hitting foe, 185 ms cadence', true, [0, 185, 370, 555, 740]],
    ['open air, 185 ms cadence (within 0.50 s whiff cap)', false, [0, 185, 370, 660, 845]],
    ['hitting foe, irregular fast taps', true, [0, 170, 310, 490, 690]],
  ] as const) {
    it(`1. 5 rapid taps (${label}) produce 5 blows and every tap fires within <= 0.50 s`, () => {
      const w = makeRig(withEnemy);
      const t0 = w.sim.time;
      const tapTicks = new Set(tapsMs.map((ms) => Math.round(ms / 1000 / FIXED_DT)));
      const tapTimes: number[] = [];
      for (let k = 0; k < Math.round(1.6 / FIXED_DT); k++) {
        if (tapTicks.has(k)) {
          tapTimes.push(w.sim.time - t0);
          w.step(['attack'], ['attack']);
        } else {
          w.step();
        }
      }
      expect(w.swipes.length, `${label}: 5 taps -> 5 blows`).toBe(5);
      expect(w.combat.finQueueUses, 'used the 2nd queued tap across swipe[2]').toBe(1);
      let maxLag = 0;
      for (let i = 0; i < 5; i++) {
        const lag = (w.swipes[i].t - t0) - tapTimes[i];
        if (lag > maxLag) maxLag = lag;
      }
      console.log(`[five-taps] ${label}: blows=${w.swipes.length} maxLag=${maxLag.toFixed(3)}s (<= 0.500s)`);
      expect(maxLag, 'longest time between tap and blow <= 0.50 s').toBeLessThanOrEqual(0.50 + 1e-6);
    });
  }

  it('2. at most one extra tap across swipe[2]: 6 rapid taps cap at 5 blows, and a tap waiting > 0.50 s (whiffed finisher) drops while a fresh 5th tap still fires', () => {
    const w = makeRig(true);
    const tapTicks = new Set([0, 185, 370, 500, 620, 740].map((ms) => Math.round(ms / 1000 / FIXED_DT)));
    for (let k = 0; k < Math.round(1.8 / FIXED_DT); k++) {
      if (tapTicks.has(k)) w.step(['attack'], ['attack']);
      else w.step();
    }
    expect(w.swipes.length, 'capped at 1 extra tap (5 blows, never 6)').toBe(5);

    // Open-air whiffed finisher lasts 0.65 s: tap 4 at 550 ms (> 0.50 s before end at 1067 ms) drops; tap 5 at 733 ms (0.334 s old) still fires -> 4 blows
    const air = makeRig(false);
    const airTaps = new Set([0, 185, 370, 550, 733].map((ms) => Math.round(ms / 1000 / FIXED_DT)));
    for (let k = 0; k < Math.round(1.8 / FIXED_DT); k++) {
      if (airTaps.has(k)) air.step(['attack'], ['attack']);
      else air.step();
    }
    expect(air.swipes.length, 'stale >0.50 s tap 4 drops; fresh tap 5 promotes and fires (4 blows)').toBe(4);
  });

  it('3. Lead Condition #1: with 2 taps queued across swipe[2], dodge/jump/heavy/throw on ANY step come out on the exact same step and empty the queue', () => {
    for (const action of ['dodge', 'jump', 'heavy', 'throw'] as const) {
      for (const offsetTicks of [12, 16, 20, 24]) {
        const run = (queueTwo: boolean) => {
          const w = makeRig(true);
          const t0 = w.sim.time;
          // Reach swipe[2] via 3 taps at ticks 0, 11, 22 (starts swipe[2] around tick 25)
          const baseTaps = new Set([0, 11, 22]);
          // Queue 2 taps inside swipe[2] at ticks 30 and 35
          const extraTaps = queueTwo ? new Set([30, 35]) : new Set<number>();
          const pressAt = 25 + offsetTicks; // during swipe[2] after both taps queued
          let actionFiredAt = -1;
          for (let k = 0; k < 110; k++) {
            const pressed: Action[] = [];
            const down: Action[] = [];
            if (baseTaps.has(k) || (k < pressAt && extraTaps.has(k))) { pressed.push('attack'); down.push('attack'); }
            if (k === pressAt) { pressed.push(action); down.push(action); }
            const v = w.step(down, pressed);
            if (actionFiredAt < 0 && k >= pressAt) {
              if (action === 'dodge' && w.dodges.length > 0) actionFiredAt = k;
              if (action === 'jump' && w.jumps.length > 0) actionFiredAt = k;
              if (action === 'heavy' && v.anim === 'heavyAttack') actionFiredAt = k;
              if (action === 'throw' && w.throws.length > 0) actionFiredAt = k;
            }
          }
          const blowsAfter = w.swipes.filter((s) => s.t - t0 > pressAt * FIXED_DT + 1e-6).length;
          return { actionFiredAt, blowsAfter, totalSwipes: w.swipes.length };
        };
        const base = run(false);
        const queued = run(true);
        expect(queued.actionFiredAt, `${action}@+${offsetTicks}: same step as without queue`).toBe(base.actionFiredAt);
        expect(queued.totalSwipes, `${action}@+${offsetTicks}: queue emptied (exact same swipe count as without queue)`).toBe(base.totalSwipes);
      }
    }
  });

  it('4. Lead 711314f5 #3a: one tap early in the finisher and then nothing -> exactly 1 more blow (4 total), not 2', () => {
    const w = makeRig(true);
    // 3 taps reach swipe[2] (starts ~417 ms), then 1 early tap at 520 ms (~103 ms into swipe[2]) and silence
    const taps = new Set([0, 185, 370, 520].map((ms) => Math.round(ms / 1000 / FIXED_DT)));
    for (let k = 0; k < Math.round(1.6 / FIXED_DT); k++) {
      if (taps.has(k)) w.step(['attack'], ['attack']);
      else w.step();
    }
    expect(w.swipes.length, 'exactly 4 blows total (1 more after finisher, never 2)').toBe(4);
    expect(w.combat.finExtendedUses, 'counted as extended (>0.15 s) finisher tap').toBe(1);
    expect(w.combat.finQueueUses, 'second queue slot never used').toBe(0);
  });

  it('5. Lead 711314f5 #3b: hurt/staggered during finisher with 2 taps queued -> both taps gone, 0 blows after recovery', () => {
    const w = makeRig(true);
    const taps = new Set([0, 11, 22, 30, 35]); // reaches swipe[2] at tick 25, queues 2 taps at ticks 30 and 35
    for (let k = 0; k < 120; k++) {
      if (k === 38) {
        deliverHit(w.sim.context(scriptedInput([], [], [], 0), FIXED_DT), w.player, makeHit(w.foe!, w.player, { kind: 'enemySlash', damage: 10, knockback: 2 }));
      }
      if (taps.has(k)) w.step(['attack'], ['attack']);
      else w.step();
    }
    expect(w.swipes.length, 'only the 3 blows before hurt; both queued taps cleared on hurt').toBe(3);
    expect(w.combat.finQueueUses).toBe(0);
    expect(w.combat.finExtendedUses).toBe(0);
  });

  it('6. Lead 711314f5 #3c: a single tap 0.40 s old in the finisher followed by jump -> no air swipe (same as today)', () => {
    const w = makeRig(false); // open-air whiffed finisher lasts 0.65 s so 0.40 s after an early tap is still inside swipe[2]
    const t0 = w.sim.time;
    const taps = new Set([0, 11, 22, 28]); // swipe[2] starts at tick 25; single tap at tick 28
    const jumpTick = 28 + Math.round(0.40 / FIXED_DT); // 0.40 s later (24 ticks -> tick 52, still inside whiffed swipe[2])
    for (let k = 0; k < 100; k++) {
      if (taps.has(k)) w.step(['attack'], ['attack']);
      else if (k === jumpTick) w.step(['jump'], ['jump']);
      else w.step();
    }
    expect(w.jumps.length, 'jump fired').toBe(1);
    const blowsAfterJump = w.swipes.filter((s) => s.t - t0 >= jumpTick * FIXED_DT - 1e-6).length;
    expect(blowsAfterJump, 'aged 0.40 s tap produces no air swipe on jump (matches today)').toBe(0);
  });

  it('7. FIVE_TAPS_ON address switch: off reverts to main behavior (0 extended/queued uses), on restores 5 blows (Captain 99dcc0d9)', () => {
    const prev = FIVE_TAPS_ON.on;
    try {
      FIVE_TAPS_ON.on = false;
      const off = makeRig(true);
      const taps = new Set([0, 185, 370, 555, 740].map((ms) => Math.round(ms / 1000 / FIXED_DT)));
      for (let k = 0; k < Math.round(1.6 / FIXED_DT); k++) {
        if (taps.has(k)) off.step(['attack'], ['attack']);
        else off.step();
      }
      expect(off.swipes.length, 'switch off: drops taps inside finisher just like main (3 blows)').toBe(3);
      expect(off.combat.finExtendedUses).toBe(0);
      expect(off.combat.finQueueUses).toBe(0);

      FIVE_TAPS_ON.on = true;
      const on = makeRig(true);
      for (let k = 0; k < Math.round(1.6 / FIXED_DT); k++) {
        if (taps.has(k)) on.step(['attack'], ['attack']);
        else on.step();
      }
      expect(on.swipes.length, 'switch on: 5 blows').toBe(5);
      expect(on.combat.finQueueUses).toBe(1);
    } finally {
      FIVE_TAPS_ON.on = prev;
    }
  });
});
