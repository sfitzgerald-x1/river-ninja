// CharacterView.motorAnim / motorAnimTime / motorAnimProgress: under an UPPER-BODY override (Fire's cast, the
// shuriken throw, the charge wind-up) the view also publishes the motor's own animation, so the legs keep the motor's
// pose (contract PR #179); absent otherwise.
import { describe, expect, it } from 'vitest';
import { createCombatKit } from '../combat/kit';
import { flatLevel } from './kickkit';
import { rig, type Rig } from './testkit';

describe('CharacterView.motorAnim under an upper-body override', () => {
  type V = { anim: string; grounded: boolean; motorAnim?: string; motorAnimTime?: number; motorAnimProgress?: number };
  const sample = (r: Rig) => r.p.view() as unknown as V;
  const motorOf = (r: Rig) => r.p.body as unknown as { anim: string; animTime: number; animProgress(): number };
  it("a Fire cast spanning a double jump, another spanning a touchdown: anim stays 'cast', motorAnim is the motor's own", () => {
    const go = (castAt: number[], jumps: number[], ticks: number) => {
      const kit = createCombatKit();
      const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, combat: kit.combat, level: flatLevel([]) });
      r.p.grantAbility('fire');
      const out: { v: V; m: { anim: string; animTime: number; prog: number } }[] = [];
      for (let t = 0; t < ticks; t++) {
        const pressed = [...(castAt.includes(t) ? (['ability2'] as const) : []), ...(jumps.includes(t) ? (['jump'] as const) : [])];
        r.step({ yaw: 0, down: [...pressed], pressed: [...pressed] });
        const m = motorOf(r);
        out.push({ v: sample(r), m: { anim: m.anim, animTime: m.animTime, prog: m.animProgress() } });
      }
      return out;
    };
    // a jump at 2 + double jump at 22 (the first cast at 20 spans it); a second jump at 60 — its landing tick from a
    // dry run without casts — with the second cast 4 ticks before it (casts ≥ 0.5 s apart)
    const dry = go([], [2, 22, 60], 140);
    const landT = dry.findIndex((s, i) => i > 61 && s.v.grounded);
    expect(landT).toBeGreaterThan(61);
    const run = go([20, landT - 4], [2, 22, 60], 140);
    const casting = run.filter((s) => s.v.anim === 'cast');
    expect(casting.length).toBeGreaterThan(8);
    for (const s of casting) {
      expect(s.v.motorAnim).toBe(s.m.anim);
      expect(s.v.motorAnimTime).toBe(s.m.animTime);
      expect(s.v.motorAnimProgress).toBe(s.m.prog);
    }
    expect(casting.some((s) => s.v.motorAnim === 'doubleJump')).toBe(true); // the double jump under the first cast
    expect(casting.some((s) => !s.v.grounded) && casting.some((s) => s.v.grounded)).toBe(true); // the touchdown under the second
    const landed = casting.filter((s) => s.v.grounded).map((s) => s.v.motorAnim);
    expect(landed.some((a) => a !== 'fall' && a !== 'jump' && a !== 'doubleJump')).toBe(true); // the landing state
    // absent with no override
    for (const s of run.filter((s) => s.v.anim !== 'cast')) expect(s.v.motorAnim).toBeUndefined();
  });
  it('absent during a full-body override (a sword swipe) and when idle', () => {
    const kit = createCombatKit();
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, combat: kit.combat, level: flatLevel([]) });
    expect(sample(r).motorAnim).toBeUndefined();
    r.step({ yaw: 0, down: ['attack'], pressed: ['attack'] });
    r.run(6, { yaw: 0 });
    const v = sample(r);
    expect(v.anim).not.toBe(motorOf(r).anim);
    expect(v.motorAnim).toBeUndefined();
  });
});
