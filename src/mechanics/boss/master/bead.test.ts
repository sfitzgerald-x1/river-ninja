// THE BLEEDING SHOGUN — his ink beads as built for every boss (the user's "two ink beads per fight as built", the Bandit
// King's contract): MASTER_BEADS = { count: 2, thresholds: true, earned: false } — with THE TWO STAGES one bead per stage,
// at half of that stage's pool (stage 1's is held through the armour break), taken only in a BREAK THE PLAYER CAUSED (the
// armour break's kneel is one), one per opening, MASTER_BEADS.minGap s apart; a reset fight starts with none. (Never at
// full health is combat's side: it only asks while the player is hurt.)
import { describe, expect, it } from 'vitest';
import { MASTER_BEADS } from './master';
import { at, engage, masterSpawn, setupReal, templeHall } from './testkit';

type Priv = {
  setState(s: string): void;
  clock: number;
  lastBeadAt: number;
  health: { hp: number; max: number };
  disengage(ctx: unknown): void;
  debugSetPhase(ctx: unknown, p: number): void;
};

const rig = () => {
  const w = setupReal(at(0, 0, 6), masterSpawn(at(0, 0, 0), 0), templeHall());
  w.step();
  engage(w);
  const m = w.master;
  const b = m as unknown as Priv;
  const atFraction = (f: number) => (b.health.hp = b.health.max * f);
  const pastGap = () => (b.lastBeadAt = b.clock - MASTER_BEADS.minGap - 0.01);
  const crack = () => b.debugSetPhase(w.ctx(), 3); // (the armour break: stage 2's pool, the kneel)
  return { w, m, b, atFraction, pastGap, crack };
};

describe('the bleeding Shogun: two ink beads, as built for every boss', () => {
  it('the rule: two beads (one per stage, at half its pool), breaks only', () => {
    expect(MASTER_BEADS.count).toBe(2);
    expect(MASTER_BEADS.thresholds).toBe(true);
    expect(MASTER_BEADS.earned).toBe(false);
    expect(MASTER_BEADS.bank).toBe(0);
  });

  it('none at full health; one below half of stage 1\'s pool (held through the armour break); two below half of stage 2\'s — published on his view', () => {
    const { m, atFraction, crack } = rig();
    expect(m.inkBeads()).toBe(0);
    atFraction(0.6);
    expect(m.inkBeads()).toBe(0);
    atFraction(0.49);
    expect(m.inkBeads()).toBe(1);
    crack();
    expect(m.inkBeads()).toBe(1);
    atFraction(0.6);
    expect(m.inkBeads()).toBe(1);
    atFraction(0.49);
    expect(m.inkBeads()).toBe(2);
    expect((m.view() as { inkBeads?: number }).inkBeads).toBe(2);
  });

  it('taken only in a BREAK the player caused — never in a mere recovery, even after an attack that missed', () => {
    const { m, b, atFraction } = rig();
    atFraction(0.4);
    b.setState('chainWindup');
    b.setState('recover'); // his chain missed: under the four-bead rule this was earned; as built it is not
    expect(m.takeInkBead()).toBe(false);
    b.setState('stagger');
    expect(m.takeInkBead()).toBe(true);
    expect(m.inkBeads()).toBe(0);
  });

  it(`one per opening, at least ${MASTER_BEADS.minGap} s apart; none left after both`, () => {
    const { m, b, atFraction, pastGap, crack } = rig();
    crack();
    atFraction(0.2);
    b.setState('idle');
    b.setState('stun');
    expect(m.takeInkBead()).toBe(true);
    b.lastBeadAt = -Infinity;
    expect(m.takeInkBead()).toBe(false); // the same opening
    b.setState('idle');
    b.setState('stagger');
    pastGap();
    expect(m.takeInkBead()).toBe(true);
    b.setState('idle');
    b.setState('stun');
    pastGap();
    expect(m.takeInkBead()).toBe(false); // both bled
  });

  it('a reset fight starts with none', () => {
    const { w, m, b, atFraction } = rig();
    atFraction(0.4);
    b.setState('stagger');
    expect(m.takeInkBead()).toBe(true);
    b.disengage(w.ctx());
    expect(m.inkBeads()).toBe(0);
  });
});
