// STRUCK BY A STAR, HE MOVES (docs/mechanics/star-guard.md): the shared rule alone, on a dummy that takes it and on one that does not.
import { afterEach, describe, expect, it } from 'vitest';
import type { GameEvents, HitKind, SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { yawOf, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { makeTestLevel } from '../../core/testLevel';
import { deliverHit, makeHit, type HitResultEx, type MechanicsHitInfo } from './damage';
import { makeStarGuard, STAR_RULE_OFF, starEvadeView, underStarRule, type StarEvasion, type StarThrow } from './starGuard';
import { StubPlayer, TrainingDummy } from './testing/stubs';
import { STAR } from './tuning';

/** An enemy that has taken the rule: it writes down what it is asked and told. */
class Ruled extends TrainingDummy {
  readonly starGuard = makeStarGuard('dummy');
  busy: boolean | 'star' | 'rise' = false;
  time = 0.35;
  readonly evaded: StarThrow[] = [];
  readonly struck: StarThrow[] = [];
  starBusy(): boolean | 'star' | 'rise' {
    return this.busy;
  }
  evadeStar(_ctx: SimContext, star: StarThrow): StarEvasion | null {
    if (star.landed) {
      this.struck.push(star);
      return null;
    }
    this.evaded.push(star);
    return { kind: 'duck', time: this.time };
  }
}

const HIM = { x: -15, y: 0, z: 5 };
const HERE = { x: -15, y: 0, z: 15 };
function setup<D extends TrainingDummy>(make: (o: ConstructorParameters<typeof TrainingDummy>[0]) => D) {
  const sim = new Sim(makeTestLevel());
  const player = new StubPlayer({ spawn: { ...HIM } });
  const foe = make({ id: 70, pos: { ...HERE }, hp: 1000 });
  sim.add(player);
  sim.add(foe);
  for (let i = 0; i < 6; i++) sim.step(emptyInput(), FIXED_DT);
  const log: { type: keyof GameEvents; p: Record<string, unknown> }[] = [];
  sim.events.onAny((type, p) => log.push({ type, p: p as Record<string, unknown> }));
  const ctx = () => sim.context(emptyInput(), FIXED_DT);
  const give = (kind: HitKind, o: Partial<MechanicsHitInfo> = {}): HitResultEx => deliverHit(ctx(), foe, { ...makeHit(player, foe, { kind, damage: 8, knockback: 2 }), ...o });
  /** (only the clock moves: nothing here depends on the bodies) */
  const wait = (s: number) => void (sim.time += s);
  const count = (type: keyof GameEvents) => log.filter((e) => e.type === type).length;
  return { sim, player, foe, log, give, wait, count };
}
const ruled = () => setup((o) => new Ruled(o));

afterEach(() => STAR_RULE_OFF.clear());

describe('a class that has taken the rule', () => {
  it('the first star lands, and he is told to move; the second is evaded: no damage, no knockback, the event of a guard', () => {
    const s = ruled();
    expect(s.give('shuriken')).toMatchObject({ applied: true, damage: 8 });
    expect(s.foe.struck).toHaveLength(1);
    expect(s.foe.struck[0].landed).toBe(true);
    expect(s.foe.evaded).toHaveLength(0);
    const hp = s.foe.hp(), vel = { ...s.foe.vel }, taken = s.foe.log.length;
    s.wait(0.3);
    expect(s.give('shuriken')).toMatchObject({ applied: false, damage: 0, killed: false, deflected: true });
    expect(s.foe.hp()).toBe(hp);
    expect(s.foe.vel).toEqual(vel);
    expect(s.foe.log.length, 'the hit never reached him').toBe(taken);
    expect(s.foe.evaded).toHaveLength(1);
    expect(s.count('hit')).toBe(1);
    const d = s.log.filter((e) => e.type === 'deflect');
    expect(d).toHaveLength(1);
    expect(d[0].p).toMatchObject({ attackerId: s.player.id, targetId: 70, guard: true, kind: 'shuriken' });
  });

  it('the guard runs 3 s from the last star, landed or evaded: a steady rhythm never lands a second one, a pause does', () => {
    const s = ruled();
    s.give('shuriken');
    for (let i = 0; i < 6; i++) {
      s.wait(STAR.guard - 0.1);
      expect(s.give('shuriken').applied, `star ${i + 2}, ${STAR.guard - 0.1} s after the last`).toBe(false);
    }
    s.wait(STAR.guard);
    expect(s.give('shuriken').applied, 'the 3 s are over').toBe(true);
    expect(s.foe.struck).toHaveLength(2);
    s.wait(STAR.guard + 0.2);
    expect(s.give('shuriken').applied).toBe(true);
  });

  it('busy, he is hit; and the guard runs on from that star', () => {
    const s = ruled();
    s.give('shuriken');
    s.wait(1);
    s.foe.busy = true;
    expect(s.give('shuriken').applied).toBe(true);
    s.foe.busy = false;
    s.wait(STAR.guard - 0.1); // (3.9 s after the first, 2.9 s after the second)
    expect(s.give('shuriken').applied).toBe(false);
  });

  it("in a stagger or a fall a star caused no further star lands, in the rise a star woke him into one more does; the rest only spark, until he is free and evades (the lead, bfa3ad3d)", () => {
    for (const [state, more] of [['star', 0], ['rise', 1]] as const) {
      const s = ruled();
      for (let round = 0; round < 2; round++) {
        // (the first star knocks him off his feet, or wakes him; twice over: the count begins anew with each such state)
        expect(s.give('shuriken').applied, `${state}: the first`).toBe(true);
        s.foe.busy = state;
        for (let i = 0; i < more; i++) {
          s.wait(0.1);
          expect(s.give('shuriken').applied, `${state}: one more`).toBe(true);
        }
        const hp = s.foe.hp(), n = s.foe.starGuard.n, asked = s.foe.evaded.length, sparks = s.count('deflect');
        for (let i = 0; i < 5; i++) {
          s.wait(0.3);
          expect(s.give('shuriken').applied, `${state}: no further`).toBe(false);
        }
        expect([s.foe.hp(), s.foe.starGuard.n, s.foe.evaded.length, s.count('deflect')], 'unhurt, not moved, not counted, a spark each').toEqual([hp, n, asked, sparks + 5]);
        expect(starEvadeView(s.foe.starGuard, s.sim.time)).toBeUndefined();
        s.foe.busy = false;
        s.wait(0.2);
        expect(s.give('shuriken').applied, 'free: he evades').toBe(false);
        expect(s.foe.starGuard.n).toBe(n + 1);
        s.wait(STAR.guard + 0.1);
      }
    }
  });

  it('his own attack stays open to every star; a star that staggers him out of it is the last; a cut opens him again', () => {
    const s = ruled();
    s.give('shuriken');
    s.foe.busy = true;
    for (let i = 0; i < 4; i++) {
      s.wait(0.3);
      expect(s.give('shuriken').applied).toBe(true);
    }
    s.foe.busy = 'star'; // (the fourth was a heavy one, from Phase)
    for (let i = 0; i < 3; i++) expect(s.give('shuriken').applied, 'three plain ones at once').toBe(false);
    expect(s.give('swipe').applied, 'the next cut lands').toBe(true);
    s.wait(0.2);
    expect(s.give('shuriken').applied, 'and opens him').toBe(true);
  });

  it('for 0.5 s after a hit of the sword a star lands; after that it is evaded. A bolt of Ink Fire is no cut', () => {
    for (const kind of ['swipe', 'spin', 'heavy', 'sprintSlash', 'drop'] as const) {
      for (const [after, lands] of [[0.1, true], [0.5, true], [0.55, false], [0.7, false]] as const) {
        const s = ruled();
        s.give('shuriken');
        s.wait(0.6);
        expect(s.give(kind).applied, `${kind}: the sword is untouched by the rule`).toBe(true);
        s.wait(after);
        expect(s.give('shuriken').applied, `a star ${after} s after a ${kind}`).toBe(lands);
      }
    }
    const f = ruled();
    f.give('shuriken');
    f.wait(0.6);
    f.give('fire');
    f.wait(0.1);
    expect(f.give('shuriken').applied).toBe(false);
  });

  it('`starEvade`: absent until a star is evaded; `n` counts, `t` runs from 0 to 1, then it is absent; a hit ends it', () => {
    const s = ruled();
    const g = s.foe.starGuard;
    expect(starEvadeView(g, s.sim.time)).toBeUndefined();
    s.give('shuriken');
    expect(starEvadeView(g, s.sim.time), 'a star that landed is no evasion').toBeUndefined();
    for (const n of [1, 2, 3]) {
      s.wait(0.2); // (before the last one is over: set anew all the same)
      const t0 = s.sim.time;
      s.give('shuriken');
      expect(starEvadeView(g, t0)).toEqual({ n, kind: 'duck', fromYaw: s.foe.evaded[n - 1].fromYaw, t: 0 });
      expect(starEvadeView(g, t0 + s.foe.time / 2)!.t).toBeCloseTo(0.5, 6);
      expect(starEvadeView(g, t0 + s.foe.time)!.t).toBeCloseTo(1, 6);
      expect(starEvadeView(g, t0 + s.foe.time + FIXED_DT)).toBeUndefined();
    }
    s.give('swipe');
    expect(starEvadeView(g, s.sim.time)).toBeUndefined();
    s.wait(1);
    s.give('shuriken');
    expect(starEvadeView(g, s.sim.time)!.n, 'never counted from the beginning again').toBe(4);
  });

  it('an evasion lasts 0.5 s at most, whatever the class answers', () => {
    const s = ruled();
    s.foe.time = 9;
    s.give('shuriken');
    s.give('shuriken');
    expect(starEvadeView(s.foe.starGuard, s.sim.time + STAR.evade)!.t).toBeCloseTo(1, 6);
    expect(starEvadeView(s.foe.starGuard, s.sim.time + STAR.evade + FIXED_DT)).toBeUndefined();
  });

  it('where it came from: the place it was thrown from; without one, where the player stands; `near` within 4 m', () => {
    const s = ruled();
    s.give('shuriken');
    const c = s.foe.bounds();
    const chest = { x: s.foe.pos.x, y: (c.min.y + c.max.y) / 2, z: s.foe.pos.z };
    const from = (d: Vec3): StarThrow => {
      s.give('shuriken', { thrownFrom: { x: chest.x + d.x, y: chest.y + d.y, z: chest.z + d.z } });
      return s.foe.evaded.at(-1)!;
    };
    expect(from({ x: 9, y: 0, z: 0 }).fromYaw).toBeCloseTo(yawOf({ x: 1, y: 0, z: 0 }), 6);
    expect(from({ x: 0, y: 0, z: -9 }).fromYaw).toBeCloseTo(yawOf({ x: 0, y: 0, z: -1 }), 6);
    expect(from({ x: 3.9, y: 0, z: 0 }).near).toBe(true);
    expect(from({ x: 4.1, y: 0, z: 0 }).near).toBe(false);
    expect(from({ x: 1, y: -8, z: 0 }).near, 'eight metres below him is not near').toBe(false);
    s.give('shuriken');
    const bare = s.foe.evaded.at(-1)!;
    expect(bare.fromYaw).toBeCloseTo(yawOf({ x: s.player.pos.x - s.foe.pos.x, y: 0, z: s.player.pos.z - s.foe.pos.z }), 6);
    expect(bare.near).toBe(false);
  });

  it("an enemy's star and Ink Fire are not the rule's: each lands on guard, and neither begins one", () => {
    const s = ruled();
    for (const [name, o] of [['enemyShuriken', { attackerId: 900 }], ['shuriken', { attackerId: 900 }], ['fire', { thrown: true }], ['fire', { thrown: true, splash: true }]] as [HitKind, Partial<MechanicsHitInfo>][]) {
      expect(s.give(name, o).applied, name).toBe(true);
      expect(s.foe.struck.length, `${name} begins no guard`).toBe(0);
    }
    expect(s.give('shuriken').applied, 'his first star lands all the same').toBe(true);
    for (const [name, o] of [['enemyShuriken', { attackerId: 900 }], ['shuriken', { attackerId: 900 }], ['fire', { thrown: true }]] as [HitKind, Partial<MechanicsHitInfo>][]) expect(s.give(name, o).applied, `${name} on guard`).toBe(true);
    expect(s.foe.evaded).toHaveLength(0);
  });

  it('dead, he evades nothing', () => {
    const s = ruled();
    s.give('shuriken');
    s.give('swipe', { damage: 99999 });
    expect(s.foe.alive()).toBe(false);
    s.wait(1);
    expect(s.give('shuriken').applied).toBe(false);
    expect(s.foe.evaded).toHaveLength(0);
  });
});

describe('a class that has not taken it', () => {
  it('every star lands, as it always did; the same for one whose class is switched off', () => {
    const play = (s: ReturnType<typeof ruled> | ReturnType<typeof plain>) => {
      const hits = [0.3, 0.3, 1, 0.1].map((w) => {
        const r = s.give('shuriken');
        s.wait(w);
        return r;
      });
      s.give('swipe');
      hits.push(s.give('shuriken'));
      return JSON.stringify({ hits, log: s.log, hp: s.foe.hp(), vel: s.foe.vel });
    };
    const plain = () => setup((o) => new TrainingDummy(o));
    const p = plain();
    expect(underStarRule(p.foe)).toBeNull();
    const was = play(p);
    expect(p.foe.hp()).toBe(1000 - 6 * 8);
    expect(p.count('deflect')).toBe(0);
    STAR_RULE_OFF.add('dummy');
    const off = ruled();
    expect(underStarRule(off.foe)).toBeNull();
    expect(play(off)).toBe(was);
    expect(off.foe.struck.length + off.foe.evaded.length).toBe(0);
    STAR_RULE_OFF.clear();
    expect(play(ruled()), '(the comparison can tell the two apart)').not.toBe(was);
  });
});
