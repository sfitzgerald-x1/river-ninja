// CharacterView.exposedLeft (the captain's optional field): seconds LEFT in the current exposed window, recoveries
// included; absent when not exposed. On every exposed tick it is > 0; between ticks it drops by exactly the tick's dt
// (a scaled dt under hit-stop) unless a new window opens (a recovery starting, a new teleport); it reaches 0 on the
// tick `exposed` goes false.
import { describe, expect, it } from 'vitest';
import type { CharacterView } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { deliverHit, makeHit } from '../shared/damage';
import { RONIN } from '../shared/tuning';
import type { HollowRonin } from './ronin';
import { at, engage, graveyard, roninSpawns, setup, type World } from './testkit';
import { at as mAt, engage as mEngage, masterSpawn, setup as mSetup, templeHall } from '../boss/master/testkit';

type V = CharacterView & { exposedLeft?: number };
interface Trace {
  ticks: number;
  windows: number; // exposed windows seen (false → true)
  maxLeft: number;
}
/** Step `frames` ticks with `dt(i)`; check the exposedLeft rules on every tick. */
function check(step: (dt: number) => void, view: () => V, frames: number, dt: (i: number) => number): Trace {
  let prev: V | null = null;
  let windows = 0;
  let ticks = 0;
  let maxLeft = 0;
  for (let i = 0; i < frames; i++) {
    const d = dt(i);
    step(d);
    const v = view();
    if (v.exposed) {
      ticks++;
      expect(v.exposedLeft).toBeDefined();
      expect(v.exposedLeft!).toBeGreaterThan(0);
      maxLeft = Math.max(maxLeft, v.exposedLeft!);
      if (prev?.exposed) {
        // drops by exactly this tick's dt — or a new window opened (it only ever grows then)
        const drop = prev.exposedLeft! - v.exposedLeft!;
        if (drop >= 0) expect(drop).toBeCloseTo(d, 9);
      } else windows++;
    } else {
      expect(v.exposedLeft).toBeUndefined();
      // the window ran out on THIS tick: what was left on the last exposed tick was exactly this tick's dt
      if (prev?.exposed) expect(prev.exposedLeft!).toBeCloseTo(d, 9);
    }
    prev = v;
  }
  return { ticks, windows, maxLeft };
}
const ronin = () => {
  const w = setup(roninSpawns(0), at(0, 0, -2), graveyard(), 0);
  w.run(0.05);
  engage(w);
  return { w, r: w.ronin as HollowRonin };
};
const stepper = (w: World) => (dt: number) => w.step(emptyInput(), dt);

describe('the Hollow Ronin: exposedLeft', () => {
  it(`after an EVADE: the ${RONIN.exposed} s window, counted down to 0 on the tick it closes`, () => {
    const { w, r } = ronin();
    w.run(0.3);
    deliverHit(w.ctx(), r, makeHit(w.player, r, { kind: 'swipe', damage: 10, poiseDamage: 8, heavy: false, knockback: 3 }));
    const t = check(stepper(w), () => r.view() as V, 240, () => FIXED_DT);
    expect(t.windows).toBeGreaterThanOrEqual(1);
    expect(t.maxLeft).toBeGreaterThan(RONIN.exposed - 2 * FIXED_DT);
  });
  it(`the STEP-STRIKE: arrival window, then the ${RONIN.stepStrike.recover} s recovery (the longer one counts)`, () => {
    const { w, r } = ronin();
    expect(r.debugStartAttack('step', w.ctx())).toBe(true);
    const t = check(stepper(w), () => r.view() as V, 300, () => FIXED_DT);
    expect(t.windows).toBeGreaterThanOrEqual(1);
    expect(t.maxLeft).toBeGreaterThan(RONIN.stepStrike.recover - 2 * FIXED_DT);
  });
  it(`the IAI DASH: its ${RONIN.iaiDash.recover} s recovery`, () => {
    const w = setup(roninSpawns(0), at(0, 0, -6), graveyard(), 0);
    // (the rework: his iai deals 3 pips) a stub with room for the dash and what follows — a dead player ends the fight
    const ph = (w.player as unknown as { health: { hp: number; max: number } }).health;
    ph.max = ph.hp = 99;
    w.run(0.05);
    engage(w);
    const r = w.ronin as HollowRonin;
    expect(r.debugStartAttack('dash', w.ctx())).toBe(true);
    const t = check(stepper(w), () => r.view() as V, 240, () => FIXED_DT);
    expect(t.windows).toBeGreaterThanOrEqual(1);
    expect(t.maxLeft).toBeGreaterThan(RONIN.iaiDash.recover - 2 * FIXED_DT);
  });
  it('a FEINT: the real portal\'s fill and its cut\'s recovery', () => {
    const { w, r } = ronin();
    (r as unknown as { phase: number }).phase = 2;
    const ph = (w.player as unknown as { health: { hp: number; max: number } }).health;
    ph.max = ph.hp = 999; // (the marked string after the feint would otherwise kill the stub: his leash reset ends the window)
    expect(r.debugStartAttack('feint', w.ctx())).toBe(true);
    const t = check(stepper(w), () => r.view() as V, 300, () => FIXED_DT);
    expect(t.windows).toBeGreaterThanOrEqual(1);
  });
  it('under HIT-STOP (a scaled dt, 0.1× – 1× changing every tick): it drops by exactly the scaled dt', () => {
    const { w, r } = ronin();
    expect(r.debugStartAttack('step', w.ctx())).toBe(true);
    const scales = [1, 0.1, 0.1, 0.25, 1, 0.5, 0.1];
    const t = check(stepper(w), () => r.view() as V, 900, (i) => FIXED_DT * scales[i % scales.length]);
    expect(t.windows).toBeGreaterThanOrEqual(1);
  });
  it('absent while he is not exposed (idle, engaged)', () => {
    const { w, r } = ronin();
    w.run(0.1);
    const v = r.view() as V;
    expect(v.exposed).toBe(false);
    expect(v.exposedLeft).toBeUndefined();
  });
});

describe('the Shogun master: exposedLeft (the phase-3 shadow step\'s exposed window)', () => {
  it('counted down to 0 on the tick it closes', () => {
    const w = mSetup(mAt(0, 0, 2), masterSpawn(), templeHall());
    w.run(0.05);
    mEngage(w);
    const m = w.master as unknown as { view(): V; debugStartAttack(k: string, c: unknown): boolean; phase: number };
    m.phase = 3;
    expect(m.debugStartAttack('step', w.ctx())).toBe(true);
    // 150 ticks: the forced step's window (≈ ticks 44–86) and no later one — this fixture's player stands defenceless, and
    // with his footwork he kills it by ≈ 5 s; a death makes him stand down, which ends a window early by design (B-RESUME)
    const t = check((dt) => w.step(emptyInput(), dt), () => m.view(), 150, () => FIXED_DT);
    expect(t.windows).toBeGreaterThanOrEqual(1);
  });
});
