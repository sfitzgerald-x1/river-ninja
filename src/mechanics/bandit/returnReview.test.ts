/**
 * RETURN — the bandit reviewer's five blockers on ed19a8ac (the lead c4315523), as regression tests:
 *  1. an ambush never re-arms in front of him (he inside its trigger, or in sight of a member);
 *  2. the home route never reaches a chase: dropped the step it becomes aware; a home search spends its own budget;
 *  3. the unstuck step ends on a hit or awareness, never steps into a sealed moat, never lands by him;
 *  4. one home planner (one store) per world, the reference dropped on alert and death.
 * Each case was a probe of the reviewer's that showed the fault on ed19a8ac (probes/README.md).
 */
import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../core/math';
import { box3, distXZ } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { scriptedInput } from '../../core/input';
import { BANDIT_AI } from './bandit';
import { GroundPlanner, homePlannerFor } from './groundPath';
import { at, flatLevel, setup, setupReal, solid, spawn } from './testkit';

const priv = (x: unknown) => x as any; // eslint-disable-line @typescript-eslint/no-explicit-any
const put = (p: { pos: Vec3 }, q: Vec3) => Object.assign(p.pos, q);

describe('RETURN review: the ambush never re-arms in front of him', () => {
  it("the reviewer's repro: he walks back into the trigger while one member is still on its way — nobody hides while he stands there", () => {
    const trigger = { at: at(0, 0, 25), radius: 4.5 };
    const p = at(0, 0, 25);
    const w = setupReal([spawn(950, at(-2, 0, 0), 0, { ambush: trigger }), spawn(951, at(2, 0, 0), 0, { ambush: trigger })], p, flatLevel(), 0, { activation: true, check: false });
    let entered = -1;
    let hidInside = -1;
    for (let i = 0; i < 1800; i++) {
      if (i === 1) put(w.player, at(52, 0, 52));
      const b = w.bandits();
      if (i > 1 && entered < 0 && b.every((x) => priv(x).aware === 'unaware' && distXZ(x.pos, priv(x).post) < 2.0) && b.some((x) => distXZ(x.pos, priv(x).post) > 0.45)) {
        entered = i;
        put(w.player, p);
      }
      w.step();
      if (entered >= 0 && hidInside < 0 && b.some((x) => x.isLurking())) hidInside = i;
    }
    expect(entered, 'he walked back in').toBeGreaterThan(0);
    expect(w.events('ambush')).toHaveLength(1);
    expect(hidInside, 'a member hid while he stood in the trigger').toBe(-1);
  });

  it('he steps into the trigger as soon as they have lost him and stands there 60 s while they walk home: nobody hides (they are ordinary bandits at their posts, who may notice him)', () => {
    const trigger = { at: at(0, 0, 25), radius: 4.5 };
    const w = setupReal([spawn(952, at(-2, 0, 0), 0, { ambush: trigger }), spawn(953, at(2, 0, 0), 0, { ambush: trigger })], at(0, 0, 25), flatLevel(), 0, { activation: true, check: false });
    // sprung, then he leaves out of sight until both have lost him…
    w.step();
    expect(w.events('ambush')).toHaveLength(1);
    put(w.player, at(52, 0, 52));
    for (let i = 0; i < 60; i++) w.step();
    for (let i = 0; i < 3600 && !w.bandits().every((b) => priv(b).aware === 'unaware'); i++) w.step();
    // …and steps into the trigger while they walk home
    put(w.player, at(0, 0, 25));
    expect(w.bandits().some((b) => b.isLurking())).toBe(false);
    let hid = false;
    for (let i = 0; i < 3600; i++) {
      w.step();
      if (w.bandits().some((b) => b.isLurking())) hid = true;
    }
    expect(hid).toBe(false);
  });
});

describe('RETURN review: the home route never reaches a chase', () => {
  it('the step it becomes aware, its home route, state and planner reference are gone; the chase searches its own planner', () => {
    const w = setup([spawn(310, at(0, 0, 0), 0), spawn(311, at(1.5, 0, 0), 0)], at(45, 0, 45), flatLevel(), 0, { check: false });
    const [b, c] = w.bandits().map(priv);
    w.step();
    put(b, at(0, 0, -9));
    put(c, at(1.5, 0, -9));
    b.walkHome(w.ctx());
    c.walkHome(w.ctx());
    b.home.pauseUntil = Infinity;
    let wp: Vec3 | null = null;
    for (let j = 0; j < 30 && !wp; j++) {
      w.step();
      wp = b.routeWaypoint(w.ctx(), b.post, Infinity, true, true);
    }
    expect(wp).not.toBeNull();
    expect(b.homePlan?.path?.length).toBeGreaterThan(1);
    const target = at(0, 0, 1);
    put(w.player, target);
    b.notice(w.ctx(), target, 'hit');
    expect(b.home).toBeNull();
    expect(b.homePlan).toBeNull();
    expect(b.homePlanner).toBeNull();
    b.pursuingKing = () => ({ campWaypoint: () => target });
    b.planUntil = Infinity;
    let chaseSearches = 0;
    const orig = GroundPlanner.prototype.path;
    GroundPlanner.prototype.path = function (...a: Parameters<typeof orig>) {
      if (!priv(this).motorDescent) chaseSearches++;
      return orig.apply(this, a);
    };
    try {
      b.chaseGoal(w.ctx(), target);
    } finally {
      GroundPlanner.prototype.path = orig;
    }
    expect(chaseSearches).toBeGreaterThan(0);
  });

  it('a real King-owned henchman: the King re-engages, the henchman is ordered on — its home route is gone before it moves', async () => {
    const { setupReal: setupKing } = await import('./kingkit');
    const { kingSpawn } = await import('./arena');
    const ks = { ...kingSpawn(), pos: at(14, 0, 14) };
    const w = setupKing([ks, spawn(681, at(0, 0, 0), 0, { groupId: ks.groupId })], at(45, 0, 45), flatLevel(), 0, { henchmen: false, check: false });
    w.step();
    const king = priv(w.king());
    const b = priv(w.bandits()[0]);
    put(b, at(0, 0, -9));
    b.walkHome(w.ctx());
    b.home.planUntil = w.sim.time + 20;
    for (let t = 0; t < 30 && !b.homePlan?.path?.length; t++) w.step();
    expect(b.homePlan?.path?.length).toBeGreaterThan(2);
    const target = at(0, 0, 1);
    put(w.player, target);
    king.receiveHit({ attackerId: w.player.id, damage: 1, kind: 'swipe', pos: { ...king.pos }, knockback: at(0, 0, 0), heavy: false }, w.ctx());
    b.notice(w.ctx(), target, 'hit');
    expect(b.homePlan).toBeNull();
    expect(b.home).toBeNull();
  });

  it('a chase query answers the same with 0 and with 6 home searches under way in the same step (its own budget)', () => {
    const rows: unknown[] = [];
    for (const homes of [0, 6]) {
      const l = flatLevel([solid(box3(-47, -1, -0.4, 47, 3, 0.4))]);
      const w = setupReal([], at(50, 0, 50), l, 0, { check: false });
      w.step();
      const home = homePlannerFor(w.sim.physics, 0.35, 1.8, 1.6);
      const chase = new GroundPlanner(w.sim.physics, 0.8, 2.15, 1.6);
      const t = w.sim.time;
      for (let k = 0; k < homes; k++) home.path(at(-30 + k * 10, 0, -45), at(-30 + k * 10, 0, 45), Infinity, t, true);
      rows.push(chase.path(at(-25, 0, -25), at(-25, 0, -19), Infinity, t));
    }
    expect(Array.isArray(rows[0])).toBe(true);
    expect(rows[1]).toEqual(rows[0]);
  });
});

describe('RETURN review: the unstuck step', () => {
  const pillar = () => solid(box3(-0.65, -1, -6.65, 0.65, 2.6, -5.35));
  const onPillar = (extra: ReturnType<typeof solid>[] = []) => {
    const w = setupReal([spawn(660, at(0, 0, 2.5), 0)], at(45, 0, 45), flatLevel([pillar(), ...extra]), 0, { check: false, autoRespawn: false });
    const b = priv(w.bandits()[0]);
    w.step();
    put(b, at(0, 2.601, -6));
    b.grounded = true;
    b.walkHome(w.ctx());
    b.home.planUntil = w.sim.time + 20;
    return { w, b };
  };

  it('a hit ends the unstuck step and its drop allowance at once: knocked about on the perch exactly as without it', () => {
    const falls: number[] = [];
    for (const marker of [true, false]) {
      const { w, b } = onPillar();
      for (let i = 0; i < 280 && !b.home?.unstuck; i++) w.step();
      expect(b.home?.unstuck).toBeTruthy();
      if (!marker) b.home.unstuck = null;
      put(w.player, at(0.4, 2.601, -6));
      b.receiveHit({ attackerId: w.player.id, damage: 6, kind: 'spin', pos: { ...b.pos }, knockback: at(-10, 0, 0), heavy: true }, w.ctx());
      expect(b.home?.unstuck ?? null).toBeNull();
      expect(b.dropNow()).toBe(BANDIT_AI.maxDrop);
      let first = -1;
      for (let i = 0; i < 39; i++) {
        w.step();
        if (b.pos.y < 0.9 && first < 0) first = i;
      }
      falls.push(first);
    }
    expect(falls[0]).toBe(falls[1]);
  });

  it('never into a sealed moat: a destination it cannot walk home from is not taken (it backs off where it is)', () => {
    const moat = [solid(box3(-3.6, -1, -9, 3.6, 5, -8.6)), solid(box3(-3.6, -1, -3.4, 3.6, 5, -3)), solid(box3(-3.6, -1, -8.6, -3.2, 5, -3.4)), solid(box3(3.2, -1, -8.6, 3.6, 5, -3.4))];
    const { w, b } = onPillar(moat);
    let stepped = false;
    for (let i = 0; i < 720; i++) {
      w.step();
      if (b.home?.unstuck) stepped = true;
    }
    expect(stepped).toBe(false);
    expect(b.pos.y).toBeGreaterThan(2.5);
  });

  it('never by him: with the player within 6 m (or in its sight) no unstuck step is taken', () => {
    const { w, b } = onPillar();
    put(w.player, at(0, 0, -3));
    let stepped = false;
    for (let i = 0; i < 280; i++) {
      w.step();
      if (b.home?.unstuck) stepped = true;
    }
    expect(stepped).toBe(false);
  });
});

describe('RETURN review: one home planner per world', () => {
  it('six bandits walking home share the world’s one home planner, never make a chase planner, and drop the reference on alert and on death', () => {
    const l = flatLevel([solid(box3(-10, -1, -2, 10, 3, 2))]);
    const w = setupReal(Array.from({ length: 6 }, (_, i) => spawn(600 + i, at((i - 2.5) * 2, 0, 7), Math.PI, { groupId: 600 + i })), at(50, 0, 50), l, 0, { activation: true, check: false });
    const bs = w.bandits().map(priv);
    w.step();
    for (let i = 0; i < bs.length; i++) put(bs[i], at((i - 2.5) * 2, 0, -7));
    const planners = new Set<unknown>();
    for (let i = 0; i < 600; i++) {
      w.step();
      for (const b of bs) {
        if (b.homePlanner) planners.add(b.homePlanner);
        expect(b.planner).toBeNull();
      }
    }
    expect(planners.size).toBe(1);
    // alert and death drop it
    const a = bs[0];
    put(a, at(-5, 0, -7));
    a.walkHome(w.ctx());
    for (let i = 0; i < 10 && !a.homePlanner; i++) w.step();
    a.notice(w.ctx(), w.player.pos, 'hit');
    expect(a.homePlanner).toBeNull();
    const d = bs[1];
    put(d, at(-3, 0, -7));
    d.walkHome(w.ctx());
    d.health.hp = 1;
    d.receiveHit({ attackerId: w.player.id, damage: 99, kind: 'swipe', pos: { ...d.pos }, knockback: at(0, 0, 0), heavy: false }, w.ctx());
    expect(d.alive()).toBe(false);
    expect(d.homePlanner).toBeNull();
    void terrainFromFn;
    void scriptedInput;
  });
});
