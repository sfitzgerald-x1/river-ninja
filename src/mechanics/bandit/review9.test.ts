// K8 — THE ROAD AMBUSH (the user: "You can get ambushed on the road from enemies hiding in the bamboo."), to the contract
// (`EnemySpawn.ambush`, `GameEvents.ambush`, PR #81): a bandit lies in wait, passive, until its GROUP springs — the
// player's feet within `radius` (XZ, ± 3 m vertically) of the road point `at`, or any ambusher hit — once, with ONE
// event at the cover anchor (the centroid of the ambushers' spawns); a 0.6 s rise before any move; no strike starts
// within 0.8 s of the event. Found within 2 m it stays passive (and assassinable) while the player stays within 3 m.
import { describe, expect, it, vi } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { distXZ } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { findAssassinationTarget, type StealthProfile } from '../shared/perception';
import { StubPlayer } from '../shared/testing/stubs';
import { BANDIT_AI } from './bandit';
import { at, setup, type World } from './kingkit';
import { ROAD, roadAmbushers, roadLevel } from './road';

// CI timing (shared, loaded runners): every test in this file gets an explicit 30 s budget — ≥ 6 × the slowest local wall
// time in the bandit suite (2.6 s) — instead of vitest's 5 s default; tests that set their own budget keep it
vi.setConfig({ testTimeout: 30_000 });

const DT = FIXED_DT;
const godMode = (w: World) => ((w.player as unknown as { health: { invuln: number } }).health.invuln = 1);
const ambushEvents = (w: World) => w.events('ambush' as never);

describe('K8: the road ambush', () => {
  it('PASSIVE: in plain view 6 m from the player, it stays crouched, unaware and still until the trigger', () => {
    const w = setup(roadAmbushers(1), at(-4.5, 0, 13), roadLevel(), Math.PI); // facing it, 6 m away, outside the radius
    const b = w.bandits()[0];
    const p0 = { ...b.pos };
    w.run(3, undefined, () => godMode(w));
    expect(b.isLurking()).toBe(true);
    expect(b.awareness()).toBe('unaware');
    expect(b.view().anim).toBe('crouch');
    expect(distXZ(b.pos, p0)).toBeLessThan(0.01);
    expect(ambushEvents(w)).toHaveLength(0);
  });

  it('it springs within 1 s of the trigger — the whole group, one ambush tell — and the tell precedes any move toward the player by ≥ 0.6 s; its first strike lands ≥ 0.8 s after the spring', () => {
    const w = setup(roadAmbushers(3), at(0, 0, -6), roadLevel(), 0);
    w.run(0.5);
    const bs = w.bandits();
    const p0 = bs.map((b) => ({ ...b.pos }));
    Object.assign(w.player.pos, at(-1.8, 0, 6.5)); // on the road, inside the radius, 2.7 m from the nearest ambusher
    const t0 = w.sim.time;
    const firstMove = new Map<number, number>();
    w.run(3, undefined, () => {
      godMode(w);
      bs.forEach((b, i) => {
        if (!firstMove.has(b.id) && distXZ(b.pos, p0[i]) > 0.05) firstMove.set(b.id, w.sim.time);
      });
    });
    const ev = ambushEvents(w);
    expect(ev).toHaveLength(1);
    expect(ev[0].p).toMatchObject({ groupId: ROAD.groupId, duration: BANDIT_AI.ambushRise });
    // the cover anchor: the centroid of the ambushers' spawns (not the road point)
    const sp = roadAmbushers(3).map((x) => x.pos);
    const anchor = ev[0].p.pos as { x: number; z: number };
    expect(anchor.x).toBeCloseTo(sp.reduce((a, q) => a + q.x, 0) / 3, 6);
    expect(anchor.z).toBeCloseTo(sp.reduce((a, q) => a + q.z, 0) / 3, 6);
    expect(ev[0].time - t0).toBeLessThanOrEqual(1);
    for (const b of bs) {
      expect(b.isLurking()).toBe(false);
      expect(firstMove.get(b.id)! - ev[0].time).toBeGreaterThanOrEqual(BANDIT_AI.ambushRise - DT - 1e-9);
    }
    // no strike STARTS (its tell) before ambushNoStrike after the event
    const tells = w.events('enemyTelegraph', (e) => bs.some((b) => b.id === e.enemyId));
    expect(tells.length).toBeGreaterThan(0);
    expect(tells[0].time - ev[0].time).toBeGreaterThanOrEqual(BANDIT_AI.ambushNoStrike - 1e-9);
  });

  it('deaf while lying in wait: a squad-mate\'s shout does not wake it (only the trigger, a find or a hit)', () => {
    const w = setup(roadAmbushers(1), at(0, 0, -20), roadLevel(), 0);
    w.run(0.2);
    const b = w.bandits()[0];
    b.notice(w.ctx(), at(0, 0, 0), 'group');
    b.relay(w.ctx(), at(0, 0, 0), w.sim.time);
    w.run(1);
    expect(b.isLurking()).toBe(true);
    expect(b.awareness()).toBe('unaware');
  });

  it('the trigger is horizontal within a ± 3 m band: a player 4 m above the road point springs nothing', () => {
    const w = setup(roadAmbushers(2), at(0, 4, 6), roadLevel(), 0);
    const p = w.player as unknown as { pos: { y: number }; vel: { y: number } };
    w.run(1, undefined, () => {
      p.pos.y = 4; // held above (a bridge / a branch)
      p.vel.y = 0;
    });
    expect(w.bandits().every((b) => b.isLurking())).toBe(true);
    expect(ambushEvents(w)).toHaveLength(0);
  });

  it('a HIT on any ambusher springs the whole group — once, one event', () => {
    const w = setup(roadAmbushers(3), at(0, 0, -20), roadLevel(), 0);
    w.run(0.2);
    const bs = w.bandits();
    deliverHit(w.ctx(), bs[1], makeHit(w.player, bs[1], { kind: 'shuriken', damage: 1, knockback: 0 }));
    w.run(1);
    expect(bs.every((b) => !b.isLurking())).toBe(true);
    expect(ambushEvents(w)).toHaveLength(1);
  });

  it('FOUND FIRST: within 2 m of a hidden ambusher (sneaking up behind it in the bamboo) it stays passive and assassinable while he stays within 3 m — the road trigger springs the others, not it; it joins when he moves away', () => {
    class Sneaky extends StubPlayer {
      stealth(): StealthProfile {
        return { sneaking: true, hidden: true, noiseRadius: 0 };
      }
    }
    // the first ambusher (−4.5, 0, 7) faces the road (+x): behind it is −x
    const w = setup(roadAmbushers(2), at(-6.2, 0, 7), roadLevel(), Math.PI / 2);
    w.run(0.3);
    const [b, other] = w.bandits();
    expect(b.isLurking()).toBe(true);
    expect(b.awareness()).toBe('unaware');
    const sneak = new Sneaky({ spawn: at(-6.0, 0, 7), yaw: Math.PI / 2 });
    expect(b.canBeAssassinatedBy(sneak)).toBe(true);
    expect(findAssassinationTarget(w.ctx(), sneak)?.target.id).toBe(b.id);
    // the road trigger fires (another trigger point: the same group's road point, here forced by a hit on the other)
    deliverHit(w.ctx(), other, makeHit(w.player, other, { kind: 'shuriken', damage: 1, knockback: 0 }));
    w.run(0.5);
    expect(other.isLurking()).toBe(false);
    expect(b.isLurking()).toBe(true); // found: still passive while he stays close
    Object.assign(w.player.pos, at(-12, 0, 7)); // he moves away
    w.run(0.2);
    expect(b.isLurking()).toBe(false); // it joins the ambush
  });
});
