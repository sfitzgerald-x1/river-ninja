// The REACTIVE STEP never evades a hit that would have landed (the Mechanics Lead's ruling on the review of 7bee75e): he
// answers only a light swing that, by a conservative reading of the real hit test, could NOT hit him where he stands.
import { describe, expect, it } from 'vitest';
import type { InputState } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { yawToward } from '../../shared/targeting';
import { ShogunMaster } from './master';
import { at, engage, masterSpawn, pastEngageBeat, setupReal, templeHall } from './testkit';

type Hold = { cooldown: number; dashCd: number; reactCd: number; swingsSinceStep: number; health: { hp: number }; debug(): { state: string } };
const D2R = Math.PI / 180;

/** One light swing from `d` m in front of him with the camera `offDeg` off his centre, in his idle or stalk state; the
 *  damage he takes in the next second and whether he stepped. */
function cell(d: number, offDeg: number, mode: 'idle' | 'stalk', on: boolean): { dmg: number; stepped: boolean } {
  ShogunMaster.reactOff = !on;
  try {
    const w = setupReal(at(0, 0, 6 - d), masterSpawn(at(0, 0, 6), Math.PI), templeHall(), 0);
    w.run(0.05);
    engage(w);
    pastEngageBeat(w);
    const m = w.master as unknown as Hold;
    const hold = () => {
      m.cooldown = 99; // (no attack of his own in the window: this measures the step alone)
      m.dashCd = 99;
    };
    hold();
    m.reactCd = 0;
    m.swingsSinceStep = 99;
    if (mode === 'stalk') for (let i = 0; i < 18; i++) (hold(), w.step(emptyInput()));
    const p = w.player;
    const aim = yawToward(p.pos, w.master.pos) + offDeg * D2R;
    const input = (press: boolean): InputState => {
      const i = emptyInput();
      i.cameraYaw = aim;
      if (press) (i.pressed as Record<string, boolean>).attack = (i.down as Record<string, boolean>).attack = true;
      return i;
    };
    const hp0 = m.health.hp;
    let stepped = false;
    for (let k = 0; k < 60; k++) {
      hold();
      w.step(input(k === 0));
      if (m.debug().state === 'foot' || m.debug().state === 'footRecover') stepped = true;
    }
    return { dmg: hp0 - m.health.hp, stepped };
  } finally {
    ShogunMaster.reactOff = false;
  }
}

describe('the reactive step never steals a hit', () => {
  it('the reviewer\'s repro: 2.50 m, 55° off, an idle Shogun — the light swing lands as it does with the step off', () => {
    const off = cell(2.5, 55, 'idle', false);
    const on = cell(2.5, 55, 'idle', true);
    console.log(`[react] repro: off ${off.dmg} HP, on ${on.dmg} HP (stepped ${on.stepped})`);
    expect(off.dmg).toBeGreaterThan(0);
    expect(on.dmg).toBeGreaterThanOrEqual(off.dmg);
  });

  it('GRID: 1.5–3.5 m (0.1 m) × 0–80° off (5°) × idle / stalk — damage with the step ON ≥ with it OFF in every cell', () => {
    const bad: string[] = [];
    let cells = 0;
    let steps = 0;
    let hitsOff = 0;
    for (const mode of ['idle', 'stalk'] as const)
      for (let di = 0; di <= 20; di++)
        for (let a = 0; a <= 80; a += 5) {
          const d = 1.5 + di * 0.1;
          const off = cell(d, a, mode, false);
          const on = cell(d, a, mode, true);
          cells++;
          if (on.stepped) steps++;
          if (off.dmg > 0) hitsOff++;
          if (on.dmg < off.dmg) bad.push(`${mode} ${d.toFixed(1)} m ${a}°: on ${on.dmg} < off ${off.dmg}`);
        }
    console.log(`[react] grid: ${cells} cells, the swing lands (step off) in ${hitsOff}, he steps in ${steps}, stolen hits ${bad.length}`);
    expect(bad).toEqual([]);
  }, 600_000);

  it('he still answers a swing thrown OUT of reach: from 5.0 m it cannot land; he steps and recovers', () => {
    const off = cell(5.0, 0, 'idle', false);
    const on = cell(5.0, 0, 'idle', true);
    console.log(`[react] out of reach: off ${off.dmg} HP, on ${on.dmg} HP, stepped ${on.stepped}`);
    expect(off.dmg).toBe(0);
    expect(on.stepped).toBe(true);
  });
});
