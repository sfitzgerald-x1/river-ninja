// EMP-RETIRE for the archer: the run resumes after a death (village shrines; a reload resumes too). An archer the game
// removes (a fort's group re-spawned) is retired — nothing of it outlives retire(); an archer that stays stands down on
// playerDied / playerRespawn — aggro dropped, its arrow harmless, back to its post, the detection meter from zero, its own
// damage kept.
import { describe, expect, it } from 'vitest';
import { FIXED_DT as dt, type SimContext } from '../../core/contract';
import { distXZ } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { ArcherActor } from './archer';
import { arena, archerSpawn, at, factory } from './testkit';

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const e = (x: unknown) => x as Any;
const handlerCount = (sim: unknown) => [...(e(e(sim).events).handlers as Map<unknown, Set<unknown>>).values()].reduce((n, s) => n + s.size, 0);
const POST = at(0, 0, 0);

function engaged() {
  const w = arena([archerSpawn(1101, POST, 0)], at(0, 0, 20));
  const a = w.archers[0];
  w.run(0.1);
  w.alertAll();
  // wait for an arrow in the air
  let arrow: Any | null = null;
  for (let i = 0; i < 600 && !arrow; i++) {
    w.step();
    e(w.player).health.heal(5);
    const id = e(a).arrowId as number | null;
    const pr = id !== null ? w.sim.projectiles.find((p) => p.id === id) : undefined;
    if (pr && pr.alive()) arrow = pr as unknown as Any;
  }
  expect(arrow).not.toBeNull();
  return { w, a, arrow: arrow! };
}

describe('archer: retire() and the stand-down on his death / the resume', () => {
  it('retire with an arrow in the air: the arrow is cut, every subscription and claim is gone; twice is harmless; a fresh archer with the same spawn id is a level-load archer', () => {
    const { w, a, arrow } = engaged();
    const before = handlerCount(w.sim);
    const own = (e(a).unlisten as unknown[]).length;
    const sq = e(a).squad;
    const ctx: SimContext = w.ctx();
    a.retire(ctx);
    a.retire(ctx);
    w.sim.actors.splice(w.sim.actors.indexOf(a), 1);
    expect(a.alive()).toBe(false);
    expect(arrow.alive()).toBe(false);
    expect(handlerCount(w.sim)).toBe(before - own);
    expect(sq.melee.has(a.id)).toBe(false);
    expect(sq.canSlash(-1, w.sim.time + 0.5, w.sim.time)).toBe(true); // no landing reservation of its own is left
    const hits0 = w.arrowHits().length;
    w.run(3, undefined, () => void e(w.player).health.heal(5));
    expect(w.arrowHits().length).toBe(hits0);
    // the fresh archer, same spawn id, the player far away: unaware at its post, its first hit taken lands
    e(w.player).teleport(at(200, 0, 0), w.ctx(), 0);
    const fresh = factory(archerSpawn(1101, POST, 0), e(w.sim).level, { shuriken: w.kit.shuriken }) as ArcherActor;
    w.sim.add(fresh);
    w.run(1);
    expect(fresh.view().awareness ?? e(fresh).aware).toBe('unaware');
    expect(distXZ(fresh.pos, POST)).toBeLessThan(0.3);
    const r = deliverHit(w.ctx(), fresh, makeHit(w.player, fresh, { kind: 'swipe', damage: 5, knockback: 0 }));
    expect(r.applied).toBe(true);
    console.log(`archer retire: handlers ${before} → ${before - own} (its ${own}); the arrow cut; the fresh archer took ${r.damage}`);
  });

  it('retire on a dead archer is a no-op', () => {
    const w = arena([archerSpawn(1102, POST, 0)], at(0, 0, 200));
    const a = w.archers[0];
    w.run(0.1);
    deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'swipe', damage: 9999, knockback: 0 }));
    expect(a.alive()).toBe(false);
    const n = w.log.length;
    expect(() => {
      a.retire(w.ctx());
      a.retire(w.ctx());
    }).not.toThrow();
    expect(w.log.length).toBe(n);
  });

  for (const away of [150, 25])
    it(`his death mid-shot, then the resume ${away} m away: the arrow is harmless, aggro dropped, home to its post, the meter from zero, its damage kept`, () => {
      const { w, a, arrow } = engaged();
      deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'shuriken', damage: 6, knockback: 0 }));
      const hpAfter = a.hp();
      expect(hpAfter).toBeLessThan(e(a).health.max);
      const hits0 = w.arrowHits().length;
      w.sim.events.emit('playerDied', { pos: { ...w.player.pos } });
      expect(arrow.alive()).toBe(false);
      expect(e(a).aware).toBe('unaware');
      expect(e(a).meter).toBe(0);
      expect(e(a).squad.melee.has(a.id)).toBe(false);
      // the resume: he comes back at a shrine `away` m from the archer's post
      const shrine = at(0, 0, away);
      e(w.player).respawn(shrine, w.ctx());
      w.sim.events.emit('playerRespawn', { pos: shrine });
      w.step();
      const firstAware = e(a).aware;
      let alertAt = -1;
      let home = -1;
      const t0 = w.sim.time;
      for (let i = 0; i < Math.round(10 / dt); i++) {
        w.step();
        e(w.player).health.heal(5);
        if (alertAt < 0 && e(a).aware === 'alert') alertAt = w.sim.time - t0;
        if (home < 0 && distXZ(a.pos, POST) < 0.6) home = w.sim.time - t0;
      }
      console.log(`archer stand-down, resume ${away} m: first step '${firstAware}', home after ${home.toFixed(2)} s, re-alerted after ${alertAt < 0 ? 'never' : `${alertAt.toFixed(2)} s`}, hp ${a.hp()} (kept ${hpAfter}), arrow hits after his death ${w.arrowHits().length - hits0}`);
      expect(firstAware).toBe('unaware');
      expect(a.hp()).toBe(hpAfter);
      if (away === 150) {
        expect(alertAt).toBe(-1);
        expect(home).toBeGreaterThanOrEqual(0);
        expect(w.arrowHits().length).toBe(hits0);
      } else {
        // in plain sight 25 m off: a fresh detection — the meter fills from zero (never alert on the first frames)
        expect(alertAt === -1 || alertAt > 0.25).toBe(true);
      }
    });
});
