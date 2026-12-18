// K8 — THE ROAD AMBUSH (the user: "You can get ambushed on the road from enemies hiding in the bamboo."): a bandit with
// `EnemySpawn.ambush` lies in wait, passive, until the player comes within `radius` of the road point `at` (its group
// springs together), walks within 2 m of it (he found it: the opening), or hits it. The spring is a tell (`ambush`
// event, a 0.6 s rise) before any move; no strike lands within 0.8 s of it.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { distXZ } from '../../core/math';
import { findAssassinationTarget, type StealthProfile } from '../shared/perception';
import { StubPlayer } from '../shared/testing/stubs';
import { BANDIT_AI } from './bandit';
import { at, setup, type World } from './kingkit';
import { ROAD, roadAmbushers, roadLevel } from './road';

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
    expect(ev[0].time - t0).toBeLessThanOrEqual(1);
    for (const b of bs) {
      expect(b.isLurking()).toBe(false);
      expect(firstMove.get(b.id)! - ev[0].time).toBeGreaterThanOrEqual(BANDIT_AI.ambushRise - DT - 1e-9);
    }
    const strikes = w.events('swipe', (e) => bs.some((b) => b.id === e.ownerId));
    expect(strikes.length).toBeGreaterThan(0);
    expect(strikes[0].time - ev[0].time).toBeGreaterThanOrEqual(BANDIT_AI.ambushNoStrike - 1e-9);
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

  it('FOUND FIRST: a player who sneaks up behind it in the bamboo (within 2 m) gets the opening — it rises still unaware, and can be assassinated', () => {
    class Sneaky extends StubPlayer {
      stealth(): StealthProfile {
        return { sneaking: true, hidden: true, noiseRadius: 0 };
      }
    }
    const w = setup(roadAmbushers(1), at(-6.2, 0, 7), roadLevel(), Math.PI / 2); // behind it (it faces the road, +x)
    const b = w.bandits()[0];
    w.run(0.1);
    expect(b.isLurking()).toBe(false); // found: rising
    expect(b.awareness()).toBe('unaware');
    const sneak = new Sneaky({ spawn: at(-6.0, 0, 7), yaw: Math.PI / 2 });
    expect(b.canBeAssassinatedBy(sneak)).toBe(true);
    expect(findAssassinationTarget(w.ctx(), sneak)?.target.id).toBe(b.id);
  });
});
