// B-RESUME.2 (C, D) for the heavy samurai: `retire(ctx)` — the game calls it just before it REMOVES a living actor (an
// unbeaten boss's group re-spawned on a resume). After it nothing of the old instance acts: its wind-up / strike is
// aborted (no hit is delivered), its token / ring slot / slash reservation / intervals and squad membership released,
// every bus handler it registered removed, the hit filter a boss installed dropped. A dead heavy holds no handler either
// (its own death path), and `retire` on it is a no-op. Two LIVE heavies with one id are rejected at `join`.
import { describe, expect, it } from 'vitest';
import type { Actor } from '../../core/contract';
import { squadFor } from '../enemies';
import { deliverHit, makeHit } from '../shared/damage';
import type { HeavyActor } from './heavy';
import { createHeavy } from './index';
import { alertOn, at, flatLevel, setupReal, spawn } from './testkit';

/** Every handler on the sim's bus (typed and onAny). */
const handlers = (sim: { events: unknown }): number => {
  const b = sim.events as { handlers: Map<unknown, Set<unknown>>; anyHandlers: Set<unknown> };
  let n = b.anyHandlers.size;
  for (const s of b.handlers.values()) n += s.size;
  return n;
};
type SquadPeek = { melee: Set<number>; throwers: Set<number>; climbers: Set<number>; ringers: Set<number>; slashAt?: Map<number, number>; members: Map<number, unknown> };
const holds = (sq: SquadPeek, id: number) => sq.melee.has(id) || sq.throwers.has(id) || sq.climbers.has(id) || sq.ringers.has(id) || !!sq.slashAt?.has(id);

function rig() {
  const s = spawn(401, at(0, 0, 2.4), Math.PI);
  const w = setupReal([s], at(0, 0, 0), flatLevel());
  const h = w.heavies[0] as HeavyActor;
  // the handlers the heavy registers itself (its first update)
  const n0 = handlers(w.sim);
  h.update(w.ctx());
  const own = handlers(w.sim) - n0;
  return { w, h, s, own };
}

describe('B-RESUME.2: the heavy\u2019s retire', () => {
  it('mid-swing with the token: aborted (no hit in the next 10 s), every claim and handler released, its filter dropped', () => {
    const { w, h, s, own } = rig();
    expect(own).toBeGreaterThan(0);
    w.run(0.2);
    alertOn(w, h as never);
    h.setHitFilter(() => true); // a boss's latch filter, installed on the guard
    expect(h.debugStartAttack('cleave', w.ctx())).toBe(true);
    w.run(0.3); // inside the wind-up
    const sq = squadFor(w.sim.physics, s.groupId) as unknown as SquadPeek;
    expect(holds(sq, s.id)).toBe(true);
    const before = handlers(w.sim);
    h.retire(w.ctx());
    expect(before - handlers(w.sim)).toBe(own); // every handler it registered is gone
    expect(holds(sq, s.id)).toBe(false);
    expect(sq.members.has(s.id)).toBe(false);
    expect((h as unknown as { hitFilter: unknown }).hitFilter).toBeNull();
    // the game removes it; the player stands where the cleave would have landed
    const t0 = w.sim.time;
    w.sim.actors = w.sim.actors.filter((a) => a !== (h as unknown as Actor));
    w.run(10);
    expect(w.events('playerDamaged').filter((e) => e.time > t0).length).toBe(0);
    // retire twice: nothing more
    h.retire(w.ctx());
    expect(handlers(w.sim)).toBe(before - own);
  });

  it('a fresh heavy with the same id replaces it: its first clean hit lands (nothing of the old filter or claims)', () => {
    const { w, h, s } = rig();
    w.run(0.2);
    alertOn(w, h as never);
    h.setHitFilter(() => true);
    w.run(1);
    h.retire(w.ctx());
    const fresh = createHeavy(s, w.sim.level, { shuriken: () => null as never }) as unknown as HeavyActor;
    w.sim.actors = w.sim.actors.filter((a) => a !== (h as unknown as Actor));
    w.sim.actors.push(fresh as unknown as Actor);
    w.step();
    const hp0 = fresh.hp();
    // (HEAVY-GUARD: a heavy third hit — his closed front deflects only light hits)
    const r = deliverHit(w.ctx(), fresh as unknown as Actor, makeHit(w.player, fresh as unknown as Actor, { kind: 'swipe', damage: 12, poiseDamage: 0, heavy: true, knockback: 0 }));
    expect(r.applied).toBe(true);
    expect(fresh.hp()).toBeLessThan(hp0);
  });

  it('D: a second LIVE heavy with the same id is rejected at join (it never strips the original)', () => {
    const { w, h, s } = rig();
    w.run(0.2);
    alertOn(w, h as never);
    w.run(1);
    const dup = createHeavy(s, w.sim.level, { shuriken: () => null as never }) as unknown as HeavyActor;
    w.sim.actors.push(dup as unknown as Actor);
    expect(() => dup.update(w.ctx())).toThrow(/same-id live duplicate/);
    const sq = squadFor(w.sim.physics, s.groupId) as unknown as SquadPeek;
    expect(sq.members.get(s.id)).toBe(h); // the original keeps its membership
  });

  it('a DEAD heavy holds no bus handler (its death path), and retire on it is a no-op', () => {
    const { w, h, own } = rig();
    w.run(0.2);
    const before = handlers(w.sim);
    for (let k = 0; k < 40 && h.alive(); k++) deliverHit(w.ctx(), h as unknown as Actor, makeHit(w.player, h as unknown as Actor, { kind: 'drop', damage: 60, poiseDamage: 0, knockback: 0 }));
    expect(h.alive()).toBe(false);
    w.step();
    expect(before - handlers(w.sim)).toBe(own);
    const n = w.log.length;
    h.retire(w.ctx());
    expect(w.log.length).toBe(n); // no event
    expect(handlers(w.sim)).toBe(before - own);
  });

  it('retire on an IDLE heavy emits nothing and leaves nothing behind', () => {
    const { w, h, s, own } = rig();
    (w.player as unknown as { teleport(p: unknown, c: unknown): void }).teleport(at(0, 0, -150), w.ctx());
    w.run(0.5);
    const n = w.log.length;
    const before = handlers(w.sim);
    h.retire(w.ctx());
    expect(w.log.length).toBe(n);
    expect(before - handlers(w.sim)).toBe(own);
    const sq = squadFor(w.sim.physics, s.groupId) as unknown as SquadPeek;
    expect(holds(sq, s.id) || sq.members.has(s.id)).toBe(false);
  });
});
