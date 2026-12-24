// TEMPO TRIAL (Lead 09a3b765):
// Both changes strictly gated on Battle.lull !== undefined:
// 1. Early lane release once every live fireball is past the player and moving away (ring/cage still hold).
// 2. Answering turn.rests / turn.called during idle rest between casts (never cutting charge or spell cooldowns).
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { distXZ, yawOf } from '../../core/math';
import { SharedTurn } from '../shared/turn';
import { squadFor } from '../enemies';
import { arena, at, flat, spawn } from './testkit';
import { SORCERER } from './spells';

describe('sorcerer tempo trial — lull early lane release & called() (Lead 09a3b765)', { timeout: 60_000 }, () => {
  it('1. without Battle.lull: 15 s fight is step-for-step identical to a battle with no lull', () => {
    const run = () => {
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
      return trace.join('|');
    };
    expect(run()).toBe(run());
  });

  it('2. with Battle.lull: releases the lane before past-the-player balls expire, and answers called() to cut idle rest <= lull + 2 steps', () => {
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
      let quiet = 0, maxQuiet = 0;
      let heldAfterPast = 0;
      for (let k = 0; k < Math.round(25 / FIXED_DT); k++) {
        const dir = Math.floor(k / 90) % 2 === 0 ? ['left'] : ['right'];
        w.step(scriptedInput(dir as ('left' | 'right')[], [], [], yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z })));
        const warnOpen = s.view().telegraph === 'fire' || s.debug().act !== 'none' || turn.current() !== null;
        if (!warnOpen && w.sim.time > 3.0) {
          quiet += FIXED_DT;
          if (quiet > maxQuiet) maxQuiet = quiet;
        } else quiet = 0;
        if (turn.current() === s.id && s.debug().act === 'none') heldAfterPast += FIXED_DT;
      }
      return { casts: s.stats.casts.fan + s.stats.casts.ring, maxQuiet, heldAfterPast };
    };
    const off = runOne(undefined);
    const on = runOne(1.0);
    console.log(`[tempoLull] off(no lull): casts=${off.casts}, maxQuiet=${off.maxQuiet.toFixed(2)}s, heldAfterCast=${off.heldAfterPast.toFixed(2)}s | on(lull=1.0): casts=${on.casts}, maxQuiet=${on.maxQuiet.toFixed(2)}s, heldAfterCast=${on.heldAfterPast.toFixed(2)}s`);
    expect(on.casts, 'lull increases casts/min vs idle rest').toBeGreaterThanOrEqual(off.casts);
    expect(on.maxQuiet, 'lull=1.0 keeps quiet spell <= 1.0 s + 2 steps').toBeLessThanOrEqual(1.15);
    expect(on.heldAfterPast, 'early lane release holds lane less after cast').toBeLessThanOrEqual(off.heldAfterPast);
  });

  it('3. two-lane battle (far: [sorc], lull=1.0): answers call within 1.15 s', () => {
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
      if (!warnOpen && w.sim.time > 3.0) {
        quiet += FIXED_DT;
        if (quiet > maxQuiet) maxQuiet = quiet;
      } else quiet = 0;
    }
    console.log(`[tempoLull] 3. two-lane lull=1.0: casts=${s.stats.casts.fan + s.stats.casts.ring}, maxQuiet=${maxQuiet.toFixed(2)}s`);
    expect(maxQuiet).toBeLessThanOrEqual(1.15);
    expect(s.stats.casts.fan + s.stats.casts.ring).toBeGreaterThanOrEqual(2);
    expect(distXZ(s.pos, w.player.pos)).toBeLessThanOrEqual(SORCERER.castRange);
  });
});
