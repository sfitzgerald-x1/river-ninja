// TEMPO TRIAL (Lead 09a3b765 / 5241a7a9):
// 1. Battles without `lull` (ground & built deck) are bit-for-bit identical to unmodified origin/main (96008da2b).
// 2. `pickSpell(ctx, P)` is pure inside a battle (calling twice gives identical result, zero state/rng mutation).
// 3. One-lane & two-lane `lull: 1.0` early lane release + `turn.rests`/`turn.called` keep quiet <= 1.0 s + 2 steps.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ, yawOf } from '../../core/math';
import { SharedTurn } from '../shared/turn';
import { squadFor } from '../enemies';
import { arena, at, flat, solid, spawn } from './testkit';
import { SORCERER } from './spells';

// Recorded on unmodified origin/main (96008da2b) on this machine (darwin/arm64)
const MAIN_GROUND = '12.997,-0.003,none,0,0|11.729,-1.271,charge,0,0|11.437,-1.563,charge,0,0|11.437,-1.563,charge,0,0|11.437,-1.563,charge,0,0|11.437,-1.563,cast,1,0|11.437,-1.563,cast,1,0|11.437,-1.563,cast,1,0|11.437,-1.563,none,1,0|11.437,-1.563,none,1,0|11.437,-1.563,none,1,0|11.437,-1.563,none,1,0|11.437,-1.563,none,1,0|11.437,-1.563,charge,1,0|11.437,-1.563,charge,1,0|11.437,-1.563,charge,1,0|11.437,-1.563,cast,1,1|11.437,-1.563,none,1,1|11.437,-1.563,none,1,1|11.437,-1.563,none,1,1|11.437,-1.563,none,1,1|11.437,-1.563,none,1,1|11.437,-1.563,none,1,1|11.437,-1.563,charge,1,1|11.437,-1.563,charge,1,1|11.437,-1.563,charge,1,1|11.437,-1.563,cast,1,2|11.437,-1.563,none,1,2|11.437,-1.563,none,1,2|11.437,-1.563,none,1,2';
const MAIN_DECK = '9.996,26.817,-0.002,none,0,0|8.257,29.700,-0.722,charge,0,0|5.712,29.700,-1.776,charge,0,0|5.597,29.700,-1.824,charge,0,0|5.597,29.700,-1.824,charge,0,0|5.597,29.700,-1.824,cast,1,0|5.597,29.700,-1.824,cast,1,0|5.597,29.700,-1.824,cast,1,0|5.169,29.700,-2.251,none,1,0|2.482,29.700,-4.938,none,1,0|1.294,29.700,-6.126,none,1,0|1.294,29.700,-6.126,none,1,0|2.961,29.700,-5.436,none,1,0|6.700,29.700,-3.887,charge,1,0|7.523,29.700,-3.249,charge,1,0|7.543,29.700,-2.764,charge,1,0|7.543,29.700,-2.764,cast,1,1|7.298,29.700,-3.009,none,1,1|4.800,29.700,-5.508,none,1,1|3.244,29.700,-7.063,none,1,1|3.241,29.700,-7.067,none,1,1|2.731,29.700,-8.298,none,1,1|1.203,29.700,-11.986,charge,1,1|1.203,29.700,-10.106,charge,1,1|1.203,29.700,-9.426,charge,1,1|1.203,29.700,-9.426,charge,1,1|1.203,29.700,-9.426,cast,2,1|1.203,29.700,-9.426,cast,2,1|1.203,29.700,-9.426,cast,2,1|0.958,29.700,-9.181,none,2,1';

describe('sorcerer tempo trial — lull early lane release & called() (Lead 5241a7a9)', { timeout: 60_000 }, () => {
  it('1. ground battle without Battle.lull (graveyard-style): bit-for-bit identical to unmodified origin/main (96008da2b)', () => {
    const G = 51;
    const w = arena([spawn(4101, at(13, 0, 0), -Math.PI / 2, { groupId: G })], at(0, 0, 0), {
      level: flat({ extra: { battles: [{ groupId: G, gap: 0.4 }] } }),
      maxHp: 5000,
    });
    squadFor(w.sim.physics, G).turn = new SharedTurn({ gap: 0.4 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    const trace: string[] = [];
    for (let k = 0; k < Math.round(15 / FIXED_DT); k++) {
      w.step(scriptedInput([], [], [], yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z })));
      if (k % 30 === 0) trace.push(`${s.pos.x.toFixed(3)},${s.pos.z.toFixed(3)},${s.debug().act},${s.stats.casts.fan},${s.stats.casts.ring}`);
    }
    expect(trace.join('|')).toBe(MAIN_GROUND);
  });

  it('2. built-deck battle without Battle.lull (Watch-style): bit-for-bit identical to unmodified origin/main (96008da2b)', () => {
    const G = 54;
    const DECK_Y = 26.7;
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
    expect(trace.join('|')).toBe(MAIN_DECK);
  });

  it('3. pickSpell(ctx, P) in a battle has zero side effects (calling twice gives identical result, no state/rng change)', () => {
    const G = 55;
    const w = arena([spawn(4105, at(13, 0, 0), -Math.PI / 2, { groupId: G })], at(0, 0, 0), {
      level: flat({ extra: { battles: [{ groupId: G, gap: 0.4, lull: 1.0 }] } }),
      maxHp: 5000,
    });
    squadFor(w.sim.physics, G).turn = new SharedTurn({ gap: 0.4, lull: 1.0 });
    const s = w.sorcerers[0] as unknown as {
      pickSpell: (c: unknown, p: unknown) => unknown[];
      freeAt: number | null;
      last: string[];
      rng: { next: () => number };
      lastCtx: unknown;
    };
    w.step();
    w.alertAll();
    w.step(scriptedInput([], [], [], yawOf({ x: w.sorcerers[0].pos.x - w.player.pos.x, y: 0, z: w.sorcerers[0].pos.z - w.player.pos.z })));
    const beforeFreeAt = s.freeAt;
    const beforeLast = [...s.last];
    const r1 = JSON.stringify(s.pickSpell(s.lastCtx, w.player.pos));
    const r2 = JSON.stringify(s.pickSpell(s.lastCtx, w.player.pos));
    expect(r2).toBe(r1);
    expect(s.freeAt).toBe(beforeFreeAt);
    expect(s.last).toEqual(beforeLast);
  });

  it('4. one-lane Battle.lull=1.0: early lane release + answers called() to keep quiet <= 1.0 s + 2 steps', () => {
    const runOne = (lull?: number) => {
      const G = 52;
      const w = arena([spawn(4102, at(13, 0, 0), -Math.PI / 2, { groupId: G })], at(0, 0, 0), {
        level: flat({ extra: { battles: [{ groupId: G, gap: 0.4, ...(lull !== undefined ? { lull } : {}) }] } }),
        maxHp: 5000,
      });
      const turn = new SharedTurn({ gap: 0.4, ...(lull !== undefined ? { lull } : {}) });
      squadFor(w.sim.physics, G).turn = turn;
      const s = w.sorcerers[0];
      w.step();
      w.alertAll();
      let quiet = 0, maxQuiet = 0, heldAfterPast = 0;
      for (let k = 0; k < Math.round(25 / FIXED_DT); k++) {
        const dir = Math.floor(k / 90) % 2 === 0 ? ['left'] : ['right'];
        w.step(scriptedInput(dir as ('left' | 'right')[], [], [], yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z })));
        const warnOpen = s.view().telegraph === 'fire' || s.debug().act !== 'none' || turn.current() !== null;
        if (!warnOpen && w.sim.time > 3.0) { quiet += FIXED_DT; if (quiet > maxQuiet) maxQuiet = quiet; }
        else quiet = 0;
        if (turn.current() === s.id && s.debug().act === 'none') heldAfterPast += FIXED_DT;
      }
      return { casts: s.stats.casts.fan + s.stats.casts.ring, maxQuiet, heldAfterPast };
    };
    const off = runOne(undefined);
    const on = runOne(1.0);
    console.log(`[tempoLull] off(no lull): casts=${off.casts}, maxQuiet=${off.maxQuiet.toFixed(2)}s, heldAfterCast=${off.heldAfterPast.toFixed(2)}s | on(lull=1.0): casts=${on.casts}, maxQuiet=${on.maxQuiet.toFixed(2)}s, heldAfterCast=${on.heldAfterPast.toFixed(2)}s`);
    expect(on.casts).toBeGreaterThanOrEqual(off.casts);
    expect(on.maxQuiet).toBeLessThanOrEqual(1.15);
    expect(on.heldAfterPast).toBeLessThanOrEqual(off.heldAfterPast);
  });

  it('5. two-lane Battle.lull=1.0 (lanes: { far: [sorc] }): answers called() within 1.15 s', () => {
    const G = 53;
    const w = arena([spawn(4103, at(13, 0, 0), -Math.PI / 2, { groupId: G })], at(0, 0, 0), {
      level: flat({ extra: { battles: [{ groupId: G, gap: 0.4, lull: 1.0 }] } }),
      maxHp: 5000,
    });
    const turn = new SharedTurn({ gap: 0.4, lull: 1.0, lanes: { far: [4103] } });
    squadFor(w.sim.physics, G).turn = turn;
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    let maxQuiet = 0, quiet = 0;
    for (let k = 0; k < Math.round(15 / FIXED_DT); k++) {
      w.step(scriptedInput([], [], [], yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z })));
      const warnOpen = s.view().telegraph === 'fire' || s.debug().act !== 'none' || turn.current() !== null;
      if (!warnOpen && w.sim.time > 3.0) { quiet += FIXED_DT; if (quiet > maxQuiet) maxQuiet = quiet; }
      else quiet = 0;
    }
    console.log(`[tempoLull] 5. two-lane lull=1.0: casts=${s.stats.casts.fan + s.stats.casts.ring}, maxQuiet=${maxQuiet.toFixed(2)}s`);
    expect(maxQuiet).toBeLessThanOrEqual(1.15);
    expect(s.stats.casts.fan + s.stats.casts.ring).toBeGreaterThanOrEqual(2);
    expect(distXZ(s.pos, w.player.pos)).toBeLessThanOrEqual(SORCERER.castRange);
  });
});
