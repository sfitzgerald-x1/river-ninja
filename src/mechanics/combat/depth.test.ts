// COMBAT DEPTH (plan §10.3, player side): whiffs cost, rhythm (timed / mash / late), the perfect-dodge riposte — each
// pinned with its switch on, plus the feel numbers the design promised (printed and asserted).
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { createPlayer } from '../player';
import { deliverHit, makeHit } from '../shared/damage';
import { throwShuriken } from '../shared/enemy';
import type { PlayerOptions } from '../shared/player';
import { StubPlayer } from '../shared/testing/stubs';
import { COMBAT, MOVE } from '../shared/tuning';
import { DEPTH, swipeTiming, type SwipeRhythm } from './depth';
import { AT, dummy, makeArena, stepAt, useDepth } from './testing';

const stub = (o: PlayerOptions) => new StubPlayer(o);
const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const s0 = COMBAT.swipes[0];
const rhythmOf = (w: Arena) => w.events('swipe').map((e) => (e as { rhythm?: SwipeRhythm }).rhythm);
/** Ticks from a swipe's press to the middle of its timed window. */
const midWindow = (base: { startup: number; active: number }, r: SwipeRhythm) => {
  const t = swipeTiming(base, r);
  return Math.round((t.startup + t.active + (DEPTH.timedWindowStart + DEPTH.timedWindowEnd) / 2) / FIXED_DT);
};

describe('A. whiffs cost', () => {
  useDepth({ whiffCost: true, rhythm: false, riposte: false });

  it('a swipe at air: + whiffRecoverExtra recovery; a dodge pressed in the lock does nothing, one after it rolls', () => {
    const w = makeArena(stub, AT(-20, 0), 0);
    w.settle();
    w.tap('attack');
    const rec = stepAt(s0.startup + s0.active);
    w.step(emptyInput(), rec - 1); // first recovery step
    w.step(w.input([], ['dodge']));
    expect(w.p.mode).not.toBe('dodge');
    expect(w.kit.combat.phase()).toBe('swipe');
    w.step(emptyInput(), stepAt(DEPTH.whiffDodgeLock));
    w.step(w.input([], ['dodge']));
    expect(w.p.mode).toBe('dodge');
    // the whiff's total length
    const v = makeArena(stub, AT(-20, 0), 0);
    v.settle();
    v.clear();
    v.tap('attack');
    let n = 1;
    while (v.kit.combat.phase() === 'swipe' && n++ < 90) v.step();
    expect(n).toBe(stepAt(s0.startup + s0.active + s0.recovery + DEPTH.whiffRecoverExtra));
  });

  it("a swipe that CONNECTS keeps today's cancels: a dodge on its first recovery step rolls, its length is unchanged", () => {
    const w = makeArena(stub, AT(-20, 0), 0, [dummy(50, AT(-20, 1.8))]);
    w.settle();
    w.tap('attack');
    w.step(emptyInput(), stepAt(s0.startup + s0.active) - 1);
    w.step(w.input([], ['dodge']));
    expect(w.events('hit')).toHaveLength(1);
    expect(w.p.mode).toBe('dodge');
    const v = makeArena(stub, AT(-20, 0), 0, [dummy(50, AT(-20, 1.8))]);
    v.settle();
    v.tap('attack');
    let n = 1;
    while (v.kit.combat.phase() === 'swipe' && n++ < 90) v.step();
    expect(n).toBe(stepAt(s0.startup + s0.active + s0.recovery));
  });

  it('cutting a projectile counts as connecting (no whiff)', () => {
    const w = makeArena(stub, AT(-20, 0), 0);
    w.settle();
    w.step(w.input([], ['attack']));
    throwShuriken(w.sim.context(emptyInput(), FIXED_DT), w.kit.shuriken, { ownerId: 900, faction: 'enemy', pos: { x: -20, y: 1.1, z: 3 }, vel: { x: 0, y: 0, z: -22 }, damage: 1, hitKind: 'enemyShuriken', gravity: 0 });
    w.step(w.input([], [], ['attack']));
    w.step(emptyInput(), stepAt(s0.startup + s0.active) - 1);
    expect(w.events('deflect')).toHaveLength(1);
    w.step(w.input([], ['dodge']));
    expect(w.p.mode).toBe('dodge');
  });

  it('real player: a jump pressed during the whiff lock (and still buffered) fires when the lock ends, not before', () => {
    const w = makeArena(real, AT(-20, 0), 0);
    w.settle();
    w.clear();
    w.tap('attack');
    const lockEnd = stepAt(s0.startup + s0.active + DEPTH.whiffDodgeLock);
    w.step(emptyInput(), lockEnd - 6); // tick lockEnd − 4
    w.step(w.input(['jump'], ['jump']));
    let jumpedAt = -1;
    for (let t = lockEnd - 3; t <= lockEnd + 4 && jumpedAt < 0; t++) {
      w.step(w.input(['jump']));
      if (w.events('jump').length) jumpedAt = t;
    }
    expect(jumpedAt).toBe(lockEnd);
  });

  it('an air swipe that whiffs: no pogo, the longer recovery', () => {
    // launched up at 12 m/s (apex ≈ 2.2 m, below the drop attack's height): the press is an air swipe
    const w = makeArena(stub, AT(-20, 0), 0);
    w.settle();
    w.p.vel.y = 12;
    w.step();
    w.clear();
    w.tap('attack');
    let n = 1;
    while (w.kit.combat.phase() === 'swipe' && n++ < 90) w.step();
    const a = COMBAT.airSwipe;
    expect(n).toBe(stepAt(a.startup + a.active + a.recovery + DEPTH.whiffRecoverExtra));
    expect(w.directives.some((d) => d.setVelY !== undefined)).toBe(false);
  });
});

describe('B. rhythm: timed / mash / late', () => {
  useDepth({ whiffCost: false, rhythm: true, riposte: false });
  /** Swipe 0 now, the next press `after` ticks later; returns the arena and the second swipe's hit tick (from its press). */
  const pair = (after: number, index = 0) => {
    const w = makeArena(stub, AT(-20, 0), 0, [dummy(50, AT(-20, 1.8))]);
    w.settle();
    for (let i = 0; i < index; i++) {
      w.tap('attack');
      w.step(emptyInput(), midWindow(COMBAT.swipes[i], i === 0 ? 'normal' : 'timed') - 2);
    }
    w.clear();
    w.tap('attack');
    w.step(emptyInput(), after - 2);
    const hp = w.ds[0].hp();
    w.tap('attack');
    let hitAt = 2;
    while (w.ds[0].hp() === hp && hitAt < 40) {
      w.step();
      hitAt++;
    }
    return { w, hitAt };
  };

  it(`the window spans ${Math.round((DEPTH.timedWindowEnd - DEPTH.timedWindowStart) / FIXED_DT)} frames (≥ 6) and classifies presses: before = mash, inside = timed, after = late`, () => {
    expect((DEPTH.timedWindowEnd - DEPTH.timedWindowStart) / FIXED_DT).toBeGreaterThanOrEqual(6);
    const activeEnd = s0.startup + s0.active;
    const first = Math.ceil((activeEnd + DEPTH.timedWindowStart) / FIXED_DT - 1e-6);
    const last = Math.floor((activeEnd + DEPTH.timedWindowEnd) / FIXED_DT + 1e-6);
    expect(last - first + 1).toBeGreaterThanOrEqual(6);
    for (let after = stepAt(activeEnd) - 2; after <= last + 3; after++) {
      const { w } = pair(after);
      const r = rhythmOf(w)[1];
      expect(r, `press ${after} ticks after swipe 0`).toBe(after < first ? 'mash' : after > last ? 'late' : 'timed');
    }
  });

  it('a timed swipe 2 hits sooner (start-up × 0.6) for × 1.25 damage; a mashed one hits later (+ 0.05 s) for normal damage', () => {
    const timed = pair(midWindow(s0, 'normal'));
    const mash = pair(stepAt(COMBAT.comboChainFrom));
    const s1 = COMBAT.swipes[1];
    // hitAt counts steps from the press step (1) to the hit step: the first active frame is tick stepAt(startup)
    expect(timed.hitAt).toBe(stepAt(s1.startup * DEPTH.timedStartupMul) + 1);
    expect(timed.w.events('hit').at(-1)!.damage).toBeCloseTo(s1.damage * DEPTH.timedDamageMul, 9);
    expect(mash.hitAt).toBe(stepAt(s1.startup + DEPTH.mashStartupExtra) + 1);
    expect(mash.w.events('hit').at(-1)!.damage).toBe(s1.damage);
  });

  it('only a TIMED third swipe is the heavy finisher; a mashed or late third is a light hit (same damage, no heavy)', () => {
    const s2 = COMBAT.swipes[2];
    const timed = pair(midWindow(COMBAT.swipes[1], 'timed'), 1);
    expect(rhythmOf(timed.w)).toEqual(['timed', 'timed']);
    expect(timed.w.events('hit').at(-1)).toMatchObject({ heavy: true });
    expect(timed.w.events('hit').at(-1)!.damage).toBeCloseTo(s2.damage * DEPTH.timedDamageMul, 9);
    const mash = pair(stepAt(COMBAT.comboChainFrom), 1);
    expect(rhythmOf(mash.w)[1]).toBe('mash');
    expect(mash.w.events('hit').at(-1)).toMatchObject({ heavy: false, damage: s2.damage });
    const lateAfter = stepAt(swipeTiming(COMBAT.swipes[1], 'timed').startup + COMBAT.swipes[1].active + DEPTH.timedWindowEnd) + 3;
    const late = pair(lateAfter, 1);
    expect(rhythmOf(late.w)[1]).toBe('late');
    expect(late.w.events('hit').at(-1)).toMatchObject({ heavy: false, damage: s2.damage });
  });

  it('the first swipe of a combo is always normal (start-up unchanged) and emits a swipeWindow when its window opens', () => {
    const w = makeArena(stub, AT(-20, 0), 0);
    w.settle();
    w.clear();
    w.tap('attack');
    w.step(emptyInput(), 30);
    expect(rhythmOf(w)).toEqual(['normal']);
    const win = w.log.filter((e) => (e[0] as string) === 'swipeWindow');
    expect(win).toHaveLength(1);
    // the TRUE remaining duration when it is announced (the window opened at most one step earlier)
    expect(win[0][1].duration).toBeLessThanOrEqual(DEPTH.timedWindowEnd - DEPTH.timedWindowStart + 1e-9);
    expect(win[0][1].duration).toBeGreaterThan(DEPTH.timedWindowEnd - DEPTH.timedWindowStart - FIXED_DT);
  });
});

describe('C. perfect-dodge riposte', () => {
  useDepth({ whiffCost: false, rhythm: true, riposte: true });
  /**
   * The real player rolls toward the attacker; a hit lands in its i-frames (a perfect dodge); attack is pressed `after`
   * ticks later (the real motor ends the roll's tail when the action starts — the stub would keep rolling).
   */
  const riposte = (after: number) => {
    const w = makeArena(real, AT(-20, 0), 0, [dummy(50, AT(-20, 7.2))]);
    w.settle();
    w.step(w.input(['forward'], ['dodge'])); // roll toward the attacker
    w.step(emptyInput(), 3);
    deliverHit(w.sim.context(emptyInput(), FIXED_DT), w.p, makeHit(w.ds[0], w.p, { kind: 'enemySlash', damage: 1, knockback: 1 }));
    expect(w.events('perfectDodge')).toHaveLength(1);
    w.clear();
    w.step(emptyInput(), after);
    w.tap('attack');
    w.step(emptyInput(), 40);
    return w;
  };

  it('a press during the roll is honoured when the roll allows it: a riposte (heavy, × 2 damage, near-instant), the combo continues at step 2', () => {
    const w = riposte(2);
    expect(rhythmOf(w)[0]).toBe('riposte');
    const hit = w.events('hit')[0];
    expect(hit).toMatchObject({ heavy: true, targetId: 50 });
    expect(hit.damage).toBe(s0.damage * DEPTH.riposteDamageMul);
    expect(w.ds[0].hp()).toBeLessThan(100);
    w.tap('attack');
    w.step(emptyInput(), 10);
    expect(w.events('swipe').at(-1)!.comboIndex).toBe(1);
  });

  it('one riposte per perfect dodge; a press after the window is a normal swipe', () => {
    const late = riposte(stepAt(DEPTH.riposteWindow) + 2);
    expect(rhythmOf(late)[0]).toBe('normal');
    const w = riposte(2);
    w.step(emptyInput(), 30);
    w.tap('attack');
    w.step(emptyInput(), 10);
    expect(rhythmOf(w).filter((r) => r === 'riposte')).toHaveLength(1);
  });
});

describe('feel checks (real player)', () => {
  useDepth({ whiffCost: true, rhythm: true, riposte: true });

  it('swipe 1: press to hit unchanged (start-up frames); the metronome: 3.5 and 4 presses/s land timed, 5 presses/s mash', () => {
    const w = makeArena(real, AT(-20, 0), 0, [dummy(50, AT(-20, 1.8), { hp: 500 })]);
    w.settle();
    w.clear();
    w.step(w.input([], ['attack']));
    let n = 0;
    while (!w.events('hit').length && n++ < 20) w.step(w.input([], [], ['attack']));
    expect(n).toBe(stepAt(s0.startup)); // the hit on the first active frame (tick stepAt(startup) after the press), as before
    const cadence = (perSecond: number) => {
      const v = makeArena(real, AT(-20, 0), 0, [dummy(50, AT(-20, 1.8), { hp: 500 })]);
      v.settle();
      v.clear();
      const every = 60 / perSecond;
      for (let t = 0, k = 0; k < 3; t++) {
        const press = t >= Math.round(k * every);
        v.step(v.input([], press ? ['attack'] : []));
        if (press) k++;
      }
      v.step(emptyInput(), 40);
      return rhythmOf(v).join(' ');
    };
    const table = [3.5, 4, 4.5, 5].map((r) => `${r}/s: ${cadence(r)}`);
    console.log('[feel] metronome (swipe 1 · 2 · 3) →', table.join(' | '));
    expect(cadence(3.5)).toBe('normal timed timed');
    expect(cadence(4)).toBe('normal timed timed');
    expect(cadence(5)).toBe('normal mash mash');
  });

  it("a whiff next to a blade whose wind-up starts on the whiff (end of the active frames): the slash is still dodgeable with ≥ 8 frames to press", () => {
    // the slash lands NINJA telegraph (0.42 s) after the whiff shows; a dodge must start by then − dodgeIFrameStart
    const telegraph = 0.42;
    const whiffShows = s0.startup + s0.active;
    const dodgeFrom = whiffShows + DEPTH.whiffDodgeLock;
    const lastPress = whiffShows + telegraph - MOVE.dodgeIFrameStart;
    const frames = Math.floor((lastPress - dodgeFrom) / FIXED_DT + 1e-6) + 1;
    console.log(`[feel] whiff → dodge: allowed from ${dodgeFrom.toFixed(3)} s, slash lands ${(whiffShows + telegraph).toFixed(3)} s → ${frames} frames to press`);
    expect(frames).toBeGreaterThanOrEqual(8);
  });

  it('timed 3-hit combo vs today: total time printed (press 1 → end of the finisher), the finisher hits harder', () => {
    const run = (timed: boolean) => {
      const w = makeArena(real, AT(-20, 0), 0, [dummy(50, AT(-20, 1.8), { hp: 500 })]);
      w.settle();
      w.clear();
      let t = 0;
      const press = () => {
        w.step(w.input([], ['attack']));
        t++;
      };
      const wait = (n: number) => {
        for (let k = 0; k < n; k++) {
          w.step();
          t++;
        }
      };
      press();
      wait((timed ? midWindow(s0, 'normal') : stepAt(COMBAT.comboChainFrom)) - 1);
      press();
      wait((timed ? midWindow(COMBAT.swipes[1], 'timed') : stepAt(COMBAT.comboChainFrom)) - 1);
      press();
      let n = 0;
      while (w.kit.combat.phase() === 'swipe' && n++ < 90) wait(1);
      return { s: t * FIXED_DT, dmg: w.events('hit').reduce((a, h) => a + h.damage, 0), heavy: w.events('hit').at(-1)!.heavy };
    };
    const timed = run(true);
    const saved = { ...DEPTH };
    Object.assign(DEPTH, { whiffCost: false, rhythm: false, riposte: false });
    const today = run(false);
    Object.assign(DEPTH, saved);
    console.log(`[feel] 3-hit combo: today (chained at the chain points) ${today.s.toFixed(3)} s for ${today.dmg} · timed (mid-window presses) ${timed.s.toFixed(3)} s for ${timed.dmg}`);
    expect(timed.heavy).toBe(true);
    expect(timed.dmg).toBeGreaterThan(today.dmg);
  });
});
