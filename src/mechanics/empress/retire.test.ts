// EMP-RETIRE: the game removes an unbeaten boss's whole group on a resume (calling retire(ctx) on each living member)
// and spawns fresh ones with the SAME spawn ids. Nothing of the old Empress may outlive retire(): no handler, no gate on
// the player, no guard filter, no claim, no bolt, no patch — and the fresh group behaves as at level load.
import { describe, expect, it } from 'vitest';
import { FIXED_DT as dt, type Actor, type EnemySpawn, type HitInfo, type SimContext } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { distXZ, type Vec3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { fireField } from '../shared/fire';
import { createDragonEmpress, type EmpressActor } from './empress';
import { court, ninjaFactory, type Court } from './testkit';

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const e = (x: unknown) => x as Any;
const act = (x: EmpressActor) => x.debug().act as string;
const heal = (w: Court) => e(w.player).health.heal(5);
const handlerCount = (w: Court) => [...(e(w.sim.events).handlers as Map<unknown, Set<unknown>>).values()].reduce((n, s) => n + s.size, 0);
const P0 = { x: 0, y: 0, z: -1 };

/** Remove the whole group the way the game does: retire each living member, then take it out of the sim (in place). */
function retireGroup(w: Court, members: Actor[]) {
  const ctx = w.ctx();
  for (const m of members) if (m.alive()) (m as { retire?: (c: SimContext) => void }).retire?.(ctx);
  for (const m of members) {
    const i = w.sim.actors.indexOf(m);
    if (i >= 0) w.sim.actors.splice(i, 1);
  }
}
/** Fresh members from the level's spawns, SAME spawn ids. */
function spawnGroup(w: Court): { empress: EmpressActor; guards: Actor[] } {
  const spawns: EnemySpawn[] = w.level.spawns.enemies;
  const fresh = spawns.map((s) => (s.kind === 'shogun' ? createDragonEmpress(s, w.level, { shuriken: w.kit.shuriken }) : ninjaFactory(s, w.level, { shuriken: w.kit.shuriken })));
  for (const f of fresh) w.sim.add(f);
  return { empress: fresh.find((f) => f.id === w.empress.id) as EmpressActor, guards: fresh.filter((f) => f.id !== w.empress.id) };
}
function until(w: Court, fn: () => boolean, n = 900, each?: () => void) {
  for (let i = 0; i < n && !fn(); i++) {
    each?.();
    w.step();
    heal(w);
  }
  return fn();
}

type Moment = { name: string; force?: 'fan' | 'line' | 'ring'; reach: (w: Court) => boolean; each?: (w: Court) => void };
const MOMENTS: Moment[] = [
  { name: 'mid-levitation (charging)', force: 'fan', reach: (w) => act(w.empress) === 'charge' },
  { name: 'a staged release (decided, not yet committed)', force: 'fan', reach: (w) => !!e(w.empress).pendingRelease },
  { name: 'fan bolts in the air and patches burning', force: 'fan', reach: (w) => e(w.empress).bolts.size > 0 && e(w.empress).myPatches.size > 0 },
  { name: 'a line lit and burning', force: 'line', reach: (w) => e(w.empress).myPatches.size > 0 },
  { name: 'a ring closing', force: 'ring', reach: (w) => e(w.empress).effects.some((x: Any) => x.kind === 'ring') },
  { name: 'her descent to a landing', force: 'fan', reach: (w) => act(w.empress) === 'descend' && w.empress.pos.y > e(w.empress).baseY + 0.3 },
  {
    name: 'her air glide (the 4 s fallback: her own fire on every column near her)',
    force: 'fan',
    reach: (w) => act(w.empress) === 'descend' && !!e(w.empress).glideTo,
    each: (w) => {
      const g = e(w.empress);
      if (act(w.empress) === 'descend' && !g.__lit) {
        g.__lit = true;
        g.ignite(w.ctx(), { ...w.empress.pos, y: 0 }, 6); // a patch of hers under every nearby column: no safe touchdown
      }
    },
  },
  {
    name: 'stunned by a broken cast',
    force: 'fan',
    reach: (w) => act(w.empress) === 'drop' || act(w.empress) === 'stagger',
    each: (w) => {
      if (act(w.empress) === 'charge') deliverHit(w.ctx(), w.empress, makeHit(w.player, w.empress, { kind: 'drop', heavy: true, damage: 5, poiseDamage: 0, knockback: 0 }));
    },
  },
  { name: 'a guard mid-swing holding the token', reach: (w) => w.heavies.some((h) => !!h.view().telegraph && !!e(w.empress).squad?.melee?.has(h.id)) },
  {
    name: 'her reset latch set (guards filtering)',
    reach: (w) => e(w.empress).filtersOn === true,
    each: (w) => {
      e(w.empress).latched = w.player.id;
      e(w.empress).syncGuardFilters(w.ctx());
    },
  },
];

describe('EMP-RETIRE: retire() leaves nothing behind; the fresh group is a level-load group', () => {
  for (const m of MOMENTS)
    it(`retire ${m.name}`, () => {
      const w = court({ heavies: true, playerAt: P0 });
      const original = w.player.receiveHit; // before her first update: the player's own method
      if (m.force) w.empress.force = m.force;
      w.step();
      w.engage();
      const reached = until(w, () => m.reach(w), 900, () => m.each?.(w));
      expect(reached).toBe(true);
      const old = w.empress;
      const oldId = old.id;
      const before = handlerCount(w);
      const own = e(old).unlisten.length as number;
      const disengaged0 = w.events('bossDisengaged').length;
      retireGroup(w, [old, ...w.heavies]);
      // nothing of hers is attached
      expect(w.player.receiveHit).toBe(original);
      expect(handlerCount(w)).toBeLessThanOrEqual(before - own);
      expect(w.events('bossDisengaged').length).toBe(disengaged0 + 1);
      for (const h of w.heavies) expect(e(h).hitFilter ?? null).toBeNull();
      expect(e(old).squad?.melee?.has(oldId) ?? false).toBe(false);
      expect(e(old).myPatches.size).toBe(0);
      expect(e(old).effects.length).toBe(0);
      expect(fireField(w.sim.physics).coverage({ x0: -40, z0: -40, x1: 40, z1: 40 }, 'enemy')).toBe(0);
      // twice is harmless
      old.retire(w.ctx());
      expect(w.events('bossDisengaged').length).toBe(disengaged0 + 1);
      // 10 s where her fire was: nothing of the old instance hurts him
      const hp0 = e(w.player).health.hp as number;
      let hits = 0;
      const off = w.sim.events.on('hit', (x) => {
        if (x.targetId === w.player.id) hits++;
      });
      for (let i = 0; i < Math.round(10 / dt); i++) w.step();
      off();
      expect(hits).toBe(0);
      expect(e(w.player).health.hp).toBe(hp0);

      // the fresh group, same spawn ids: the first clean hits land both ways
      // no claim of the old instance is left in the squad the fresh group will join
      const sq = e(old).squad;
      expect(sq.melee.has(oldId)).toBe(false);
      expect(sq.melee.has(3_000_000 + oldId)).toBe(false);
      const fresh = spawnGroup(w);
      w.step();
      expect(fresh.empress.id).toBe(oldId);
      const onHer = deliverHit(w.ctx(), fresh.empress, makeHit(w.player, fresh.empress, { kind: 'swipe', damage: 10, knockback: 0 }));
      expect(onHer.applied).toBe(true);
      const onHim = deliverHit(w.ctx(), w.player, makeHit(fresh.empress, w.player, { kind: 'enemySlash', damage: 1, knockback: 0 }) as HitInfo);
      expect(onHim.applied).toBe(true);
      console.log(`EMP-RETIRE ${m.name}: handlers ${before} → ${handlerCount(w)} (hers ${own}); the fresh Empress took ${onHer.damage}, gave ${onHim.damage}`);
    });

  it('the real player\'s first clean swipe on the fresh Empress lands (the reviewer\'s repro), and her first cut on him lands', () => {
    const w = court({ heavies: true, playerAt: P0 });
    w.empress.force = 'fan';
    w.step();
    w.engage();
    until(w, () => e(w.empress).bolts.size > 0);
    retireGroup(w, [w.empress, ...w.heavies]);
    const fresh = spawnGroup(w);
    w.run(0.2);
    // stand him 1.3 m in front of her, facing her, and swing
    const q = fresh.empress.pos;
    const at: Vec3 = { x: q.x, y: 0, z: q.z - 1.3 };
    w.real.teleport(at, w.ctx(), 0);
    let landed: { damage: number } | null = null;
    const off = w.sim.events.on('hit', (x) => {
      if (x.attackerId === w.player.id && x.targetId === fresh.empress.id && !landed) landed = { damage: x.damage };
    });
    for (let i = 0; i < 20 && !landed; i++) w.step(scriptedInput([], i === 0 ? ['attack'] : [], [], 0));
    off();
    expect(landed).not.toBeNull();
    console.log(`EMP-RETIRE real swipe on the fresh Empress: ${JSON.stringify(landed)} (distance ${distXZ(w.player.pos, fresh.empress.pos).toFixed(2)} m)`);
  });

  it('the fresh group\'s view and debug state equal a level-load group\'s for 600 ticks (the player out of her court)', () => {
    const away = { x: 0, y: 0, z: -40 };
    const w = court({ heavies: true, playerAt: P0 });
    w.empress.force = 'ring';
    w.step();
    w.engage();
    until(w, () => e(w.empress).effects.length > 0);
    retireGroup(w, [w.empress, ...w.heavies]);
    w.real.teleport(away, w.ctx(), 0);
    w.run(1);
    const fresh = spawnGroup(w);
    const ref = court({ heavies: true, playerAt: away });
    const refGroup: Actor[] = [ref.empress, ...ref.heavies];
    const freshGroup: Actor[] = [fresh.empress, ...fresh.guards];
    const sig = (a: Actor) => {
      const v = a.view();
      const d = e(a).debug?.() ?? {};
      return JSON.stringify({ id: a.id, pos: [v.pos.x, v.pos.y, v.pos.z].map((n) => n.toFixed(4)), yaw: v.yaw.toFixed(4), anim: v.anim, aw: (v as Any).awareness, hp: (a as Any).hp?.(), act: d.act ?? d.action });
    };
    let diffs = 0;
    let first = '';
    for (let i = 0; i < 600; i++) {
      w.step();
      ref.step();
      for (let k = 0; k < refGroup.length; k++) {
        const a = sig(freshGroup[k]);
        const b = sig(refGroup[k]);
        if (a !== b) {
          diffs++;
          if (!first) first = `tick ${i}: ${a} vs ${b}`;
        }
      }
    }
    console.log(`EMP-RETIRE fresh vs level-load: ${diffs} differing samples of ${600 * refGroup.length}${first ? ` (first ${first})` : ''}`);
    expect(diffs).toBe(0);
  });

  it('retire on a defeated Empress is a no-op; her defeat already removed her gate from the player', () => {
    const w = court({ heavies: true, playerAt: P0 });
    const original = w.player.receiveHit;
    w.step();
    w.engage();
    w.run(0.2);
    expect(w.player.receiveHit).not.toBe(original); // her gate is on while she lives
    deliverHit(w.ctx(), w.empress, makeHit(w.player, w.empress, { kind: 'swipe', damage: 9999, knockback: 0 }));
    expect(w.empress.alive()).toBe(false);
    expect(w.player.receiveHit).toBe(original);
    const n = w.log.length;
    w.empress.retire(w.ctx());
    w.empress.retire(w.ctx());
    expect(w.log.slice(n).filter((x) => x.type === 'bossDisengaged').length).toBe(0);
  });

  it('a fresh Empress whose predecessor was removed WITHOUT retire purges it at its first update; a live same-id duplicate is rejected', () => {
    const w = court({ heavies: true, playerAt: P0 });
    const original = w.player.receiveHit;
    w.empress.force = 'fan';
    w.step();
    w.engage();
    until(w, () => e(w.empress).myPatches.size > 0);
    const old = w.empress;
    // removed without retire()
    w.sim.actors.splice(w.sim.actors.indexOf(old), 1);
    const fresh = spawnGroup(w);
    // the guards of the fresh group are duplicates of the old guards' ids only in this fixture: take the old ones out
    for (const h of w.heavies) w.sim.actors.splice(w.sim.actors.indexOf(h), 1);
    w.step();
    expect(old.isRetired()).toBe(true);
    w.run(1.2, undefined, () => void heal(w)); // past his mercy frames from her fan
    expect(e(old).myPatches.size).toBe(0);
    const onHim = deliverHit(w.ctx(), w.player, makeHit(fresh.empress, w.player, { kind: 'enemySlash', damage: 1, knockback: 0 }) as HitInfo);
    expect(onHim.applied).toBe(true);
    fresh.empress.retire(w.ctx());
    expect(w.player.receiveHit).toBe(original);
    // a LIVE duplicate (both in the sim) is rejected at its first update
    const v = court({ heavies: false, playerAt: P0 });
    v.step();
    const dup = createDragonEmpress(v.level.spawns.enemies.find((s) => s.kind === 'shogun')!, v.level, { shuriken: v.kit.shuriken });
    v.sim.add(dup);
    expect(() => v.step()).toThrow(/same id/);
  });

  it('stand-down on his death (no replacement): full reset — healed, guards home with filters cleared, gate open, fire gone; the next approach is a normal fight', () => {
    const w = court({ heavies: true, playerAt: P0 });
    w.empress.force = 'fan';
    w.step();
    w.engage();
    until(w, () => e(w.empress).myPatches.size > 0);
    deliverHit(w.ctx(), w.empress, makeHit(w.player, w.empress, { kind: 'swipe', damage: 40, knockback: 0 }));
    e(w.empress).latched = w.player.id;
    e(w.empress).syncGuardFilters(w.ctx());
    // he dies
    e(w.player).health.damage(99);
    e(w.player).die(w.ctx());
    for (let i = 0; i < 10 && w.player.alive(); i++) w.step();
    w.run(0.5);
    const disengaged = w.events('bossDisengaged').length;
    console.log(`EMP-RETIRE his death: alive ${w.player.alive()}, her hp ${w.empress.hp()} / ${e(w.empress).health.max ?? ''}, engaged ${e(w.empress).engaged}, patches ${e(w.empress).myPatches.size}, filters ${w.heavies.map((h) => e(h).hitFilter ? 'set' : 'none').join(' ')}, bossDisengaged ${disengaged}, latched ${e(w.empress).latched}`);
    expect(e(w.empress).engaged).toBe(false);
    expect(w.empress.hp()).toBe(e(w.empress).health.max ?? w.empress.hp());
    expect(e(w.empress).myPatches.size).toBe(0);
    expect(e(w.empress).latched).toBeNull();
    for (const h of w.heavies) expect(e(h).hitFilter ?? null).toBeNull();
    expect(disengaged).toBeGreaterThanOrEqual(1);
  });
});

describe('owner-aware contact stamps (bandit/common K-RESUME): a replaced group inherits no spacing', () => {
  it("the bandit reviewer's court case: guard 701 slashes, the whole group is replaced on the next tick, the fresh 702's slash lands", () => {
    const w = court({ heavies: true, playerAt: P0 });
    w.step();
    w.engage();
    // a guard's REAL slash lands (the first admitted guard delivery)
    let landed: Any | null = null;
    for (let i = 0; i < 900 && !landed; i++) {
      w.step();
      heal(w);
      landed = (w.empress.deliveries as Any[]).find((d) => d.attackerId !== w.empress.id && d.applied) ?? null;
    }
    expect(landed).not.toBeNull();
    // the next tick: the group is replaced (retired, removed; fresh same-id members)
    retireGroup(w, [w.empress, ...w.heavies]);
    const fresh = spawnGroup(w);
    fresh.empress.update(w.ctx());
    e(w.player).health.invuln = 0;
    const g702 = fresh.guards.find((g) => g.id !== landed!.attackerId) ?? fresh.guards[0];
    const r = deliverHit(w.ctx(), w.player, makeHit(g702, w.player, { kind: 'enemySlash', damage: 1, knockback: 0 }) as HitInfo);
    console.log(`owner-aware contact: guard ${landed!.attackerId} slashed at ${(landed!.t as number).toFixed(3)} s, replaced; fresh ${g702.id} at ${w.sim.time.toFixed(3)} s → ${JSON.stringify(r)}`);
    expect(r.applied).toBe(true);
  });

  it('a LIVING guard keeps its spacing through her full reset (his death): another member inside the window is withheld', () => {
    const w = court({ heavies: true, playerAt: P0 });
    w.step();
    w.engage();
    e(w.player).health.invuln = 0;
    expect(deliverHit(w.ctx(), w.player, makeHit(w.heavies[0], w.player, { kind: 'enemySlash', damage: 1, knockback: 0 }) as HitInfo).applied).toBe(true);
    w.sim.events.emit('playerDied', { pos: { ...w.player.pos } });
    e(w.player).health.invuln = 0;
    expect(deliverHit(w.ctx(), w.player, makeHit(w.heavies[1], w.player, { kind: 'enemySlash', damage: 1, knockback: 0 }) as HitInfo).applied).toBe(false);
  });
});
