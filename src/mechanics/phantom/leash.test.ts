// THE AMBUSH LEASH (the Mechanics Lead's ruling: an ambush group is tied to its thicket). A sprung group lets go when the
// player has been beyond PHANTOM_AI.ambushLeash of its ambush point for ambushLetGo — or at once when he nears ANOTHER
// hidden group's trigger: its living members vanish home and hide; the group re-arms with a fresh cue. A strike under
// way is cancelled with its tell; a hit springs it again at once (and a group his hit sprang has no distance leash:
// nothing to farm); dead members stay dead; inside the leash nothing changes.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn } from '../../core/contract';
import { makeHit } from '../shared/damage';
import { PHANTOM_AI } from './phantom';
import { at, flatLevel, setup, spawn } from './testkit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const ambusher = (id: number, x: number, z: number, g: number, road = at(0, 0, 0), extra: Partial<EnemySpawn> = {}) =>
  spawn(id, at(x, 0, z), Math.PI, 'phantom', { groupId: g, ambush: { at: road, radius: 5 }, ...extra });
const trio = (g = 5, road = at(0, 0, 0)) => [ambusher(g * 100 + 1, road.x - 6, road.z + 4, g, road), ambusher(g * 100 + 2, road.x + 6, road.z + 4, g, road), ambusher(g * 100 + 3, road.x, road.z + 9, g, road)];
// (not alive(): a phantom in its portal has no body yet, and alive() is false there)
const awake = (w: ReturnType<typeof setup>) => w.phantoms.filter((ph) => !(ph as B).dead && ph.awareness() !== 'unaware').length;
const put = (w: ReturnType<typeof setup>, x: number, z: number) => Object.assign((w.player as B).pos, { x, y: 0, z });

describe('the ambush leash', () => {
  it('beyond the leash for ambushLetGo: the group vanishes home (hidden AT its posts from that tick), no strike after; re-entry gives ONE fresh cue', () => {
    const w = setup(trio(), at(0, 0, -16), flatLevel(), 0);
    w.run(0.3);
    put(w, 0, -2); // into the trigger
    w.run(1.5);
    expect(w.events('ambush')).toHaveLength(1);
    expect(awake(w)).toBe(3);
    put(w, 0, -(PHANTOM_AI.ambushLeash + 6)); // he runs on, beyond the leash
    let letGo = -1;
    const t0 = w.sim.time;
    for (let i = 0; i < 60 * 3 && letGo < 0; i++) {
      (w.player as B).health.hp = 5;
      w.step();
      if (awake(w) === 0) letGo = w.sim.time - t0;
    }
    console.log('[leash] let go', letGo.toFixed(2), 's after he crossed the leash');
    expect(letGo).toBeGreaterThanOrEqual(PHANTOM_AI.ambushLetGo - 0.02);
    expect(letGo).toBeLessThanOrEqual(PHANTOM_AI.ambushLetGo + 0.1);
    for (const ph of w.phantoms as B[]) expect(Math.hypot(ph.pos.x - ph.post.x, ph.pos.z - ph.post.z)).toBeLessThan(0.05); // vanished home, not walking
    expect(w.events('teleport', (p) => p.phase === 'vanish').length).toBeGreaterThanOrEqual(3);
    const swipes = w.events('swipe').length;
    w.run(3);
    expect(w.events('swipe').length).toBe(swipes);
    expect(awake(w)).toBe(0);
    // he comes back in: ONE fresh cue, all three rise
    put(w, 0, -2);
    w.run(1.0);
    expect(w.events('ambush')).toHaveLength(2);
    expect(awake(w)).toBe(3);
  });

  it('a phantom MID-TELL when the group lets go: its strike is cancelled WITH its tell (teleportCancelled); no orphaned portal, no strike', () => {
    const w = setup(trio(), at(0, 0, -16), flatLevel(), 0);
    w.run(0.3);
    put(w, 0, -2);
    let telling: B = null;
    for (let i = 0; i < 60 * 10 && !telling; i++) {
      (w.player as B).health.hp = 5;
      w.step();
      telling = (w.phantoms as B[]).find((ph) => ph.seq === 'tell') ?? null;
    }
    expect(telling).not.toBeNull();
    const cancels = w.events('teleportCancelled', (p) => p.actorId === telling.id).length;
    const swipes = w.events('swipe', (p) => p.ownerId === telling.id).length;
    put(w, 0, -(PHANTOM_AI.ambushLeash + 6));
    w.run(PHANTOM_AI.ambushLetGo + 0.2);
    expect(telling.seq).toBe('none');
    expect(telling.awareness()).toBe('unaware');
    expect(w.events('teleportCancelled', (p) => p.actorId === telling.id).length).toBe(cancels + 1);
    w.run(2);
    expect(w.events('swipe', (p) => p.ownerId === telling.id).length).toBe(swipes);
  });

  it('nothing to farm at the edge: a hit from 19 m springs it again AT ONCE with its cue — and it then fights (no distance leash for a group his hit sprang)', () => {
    const w = setup(trio(), at(0, 0, -16), flatLevel(), 0);
    w.run(0.3);
    put(w, 0, -2);
    w.run(1.5);
    put(w, 0, -(PHANTOM_AI.ambushLeash + 1));
    w.run(PHANTOM_AI.ambushLetGo + 0.3);
    expect(awake(w)).toBe(0);
    expect(w.events('ambush')).toHaveLength(1);
    const a = w.phantoms[0];
    a.receiveHit(makeHit(w.player, a, { kind: 'shuriken', damage: 0, knockback: 0 }), w.ctx());
    w.step();
    expect(w.events('ambush')).toHaveLength(2); // at once, with its cue
    let lostAwake = false;
    w.run(6, undefined, () => {
      (w.player as B).health.hp = 5;
      if (awake(w) < 3) lostAwake = true;
    });
    expect(lostAwake).toBe(false); // it fights him where he stands
  });

  it('stepping in and out across the leash: one cue per entry into the trigger, never two openers within 0.25 s', () => {
    const w = setup(trio(), at(0, 0, -16), flatLevel(), 0);
    w.run(0.3);
    for (let k = 0; k < 3; k++) {
      put(w, 0, -2);
      w.run(2.0, undefined, () => ((w.player as B).health.hp = 5));
      put(w, 0, -(PHANTOM_AI.ambushLeash + 2));
      w.run(PHANTOM_AI.ambushLetGo + 0.5, undefined, () => ((w.player as B).health.hp = 5));
    }
    expect(w.events('ambush')).toHaveLength(3);
    const hits = w.events('hit', (p) => w.phantoms.some((ph) => ph.id === p.attackerId) && (p.damage as number) > 0).map((e) => e.time);
    for (let i = 1; i < hits.length; i++) expect(hits[i] - hits[i - 1]).toBeGreaterThanOrEqual(0.25);
  });

  it('the next thicket: running from group A into group B\'s trigger 25 m on — A lets go BEFORE B springs; never more than 3 awake', () => {
    const B2 = at(0, 0, -25);
    const w = setup([...trio(5), ...trio(6, B2)], at(0, 0, 16), flatLevel(), 0);
    w.run(0.3);
    put(w, 0, 2); // into A's trigger
    w.run(1.5);
    expect(w.events('ambush')).toHaveLength(1);
    let most = 0;
    for (let z = 2; z >= -26; z -= 12.5 / 60) { // a sprinter, 12.5 m/s, straight at B
      put(w, 0, z);
      (w.player as B).health.hp = 5;
      w.step();
      most = Math.max(most, awake(w));
    }
    w.run(1);
    most = Math.max(most, awake(w));
    console.log('[leash] next thicket: cues', w.events('ambush').map((e) => e.p.groupId).join(','), 'most awake', most);
    expect(w.events('ambush').map((e) => e.p.groupId)).toEqual([5, 6]);
    expect(most).toBeLessThanOrEqual(3);
  });

  it('dead stay dead across a let-go and a re-arm: two rise of three', () => {
    const w = setup(trio(), at(0, 0, -16), flatLevel(), 0);
    w.run(0.3);
    put(w, 0, -2);
    w.run(1.5);
    let dead: B = null;
    for (let i = 0; i < 600 && !dead; i++) { w.step(); dead = (w.phantoms as B[]).find((ph) => ph.alive() && ph.seq === 'none') ?? null; } // bodily present
    dead.receiveHit(makeHit(w.player, dead, { kind: 'shuriken', damage: 999, knockback: 0 }), w.ctx());
    w.step();
    expect(dead.dead).toBe(true);
    put(w, 0, -(PHANTOM_AI.ambushLeash + 6));
    w.run(PHANTOM_AI.ambushLetGo + 0.5, undefined, () => ((w.player as B).health.hp = 5));
    expect(awake(w)).toBe(0);
    put(w, 0, -2);
    w.run(1.0, undefined, () => ((w.player as B).health.hp = 5));
    expect(w.events('ambush')).toHaveLength(2);
    expect(awake(w)).toBe(2);
    expect(dead.dead).toBe(true);
  });
});

// ---------------------------------------------------------------- the reviewer's handoff pad case (no pad exists)
describe('the handoff pad is gone', () => {
  const A = at(0, 0, 0), Bp = at(0, 0, -25); // 25 m apart, as the forest's F2 / F3 points
  const two = () => setup([...trio(5, A), ...trio(6, Bp)], at(0, 0, 16), flatLevel(), 0);
  const shoot = (w: ReturnType<typeof setup>, ph: B, damage = 6) => ph.receiveHit(makeHit(w.player, ph, { kind: 'shuriken', damage, knockback: 0 }), w.ctx());
  const member = (w: ReturnType<typeof setup>, g: number) => (w.phantoms as B[]).find((ph) => ph.groupId === g && !ph.dead)!;

  it('(2) no free kill at the handoff: 5.8 m from B\'s point, two shots at A — A springs by the hit and COMES FOR HIM; the standing player is struck', () => {
    const w = two();
    w.run(0.3);
    put(w, 0, -19.2); // 5.8 m from B's point (outside its 5 m trigger), 19.2 m from A's
    const a = member(w, 5);
    shoot(w, a);
    w.run(2.0);
    expect(w.events('ambush').map((e) => e.p.groupId)).toEqual([5]);
    shoot(w, a);
    expect(a.dead).toBe(false); // two shuriken do not kill it — and nothing sent it home to be shot at
    let struck = false;
    w.run(8, undefined, () => {
      if ((w.player as B).hp() < 5) struck = true;
      (w.player as B).health.hp = 5;
    });
    expect(awake(w)).toBeGreaterThan(0);
    expect(struck).toBe(true);
    expect(w.events('ambush').map((e) => e.p.groupId)).toEqual([5]); // B never sprang: he never entered its trigger
  });

});

// ---------------------------------------------------------------- the hold is owed only to a group that can fight him
describe('the handoff tick, and two groups his own hit woke', () => {
  const A = at(0, 0, 0);

  it('the handoff tick (pinned, the Lead\'s ruling): a released group\'s cut lands then only if its full tell had elapsed; nothing of it on any later tick; never two openers within 0.25 s', () => {
    const near = at(0, 0, -25);
    let landedOnHandoff = 0;
    for (let off = 0; off < 90; off += 3) {
      const w = setup([...trio(5, A), ...trio(6, near)], at(0, 0, 16), flatLevel(), 0);
      w.run(0.3);
      put(w, 0, 2); // A's trigger
      w.run(1.2 + off / 60, undefined, () => ((w.player as B).health.hp = 5));
      put(w, 0, -21); // into B's trigger: B springs, A is released (same tick or next, by update order)
      const tc = w.sim.time;
      w.run(3, undefined, () => ((w.player as B).health.hp = 5));
      const aIds = new Set(w.phantoms.filter((ph) => (ph as B).groupId === 5).map((ph) => ph.id));
      const aHits = w.events('hit', (p) => aIds.has(p.attackerId as number) && (p.damage as number) > 0).filter((e) => e.time >= tc - 1e-9);
      for (const h of aHits) {
        expect(h.time).toBeLessThanOrEqual(tc + 1 / 60 + 1e-9); // only on the handoff tick(s)
        const told = w.events('teleport', (p) => p.actorId === h.p.attackerId && p.phase === 'appear').filter((e) => e.time + (e.p.duration as number) <= h.time + 1e-9);
        expect(told.length).toBeGreaterThan(0); // its full tell had elapsed
        landedOnHandoff++;
      }
      const all = w.events('hit', (p) => w.phantoms.some((ph) => ph.id === p.attackerId) && (p.damage as number) > 0).map((e) => e.time);
      for (let i = 1; i < all.length; i++) expect(all[i] - all[i - 1]).toBeGreaterThanOrEqual(0.25);
    }
    console.log('[leash] handoff sweep: A cuts landing on the handoff tick', landedOnHandoff);
  });
  it('the reviewer\'s 26 m case NOW WAKES B: A hit-sprung from 26 m, he shoots a hidden B member — B springs AT ONCE with its cue and fights; no hidden member ever takes damage without its group springing', () => {
    const w = setup([...trio(5, A), ...trio(6, at(0, 0, -40))], at(0, 0, -26), flatLevel(), 0); // 26 m from A's point, 14 m from B's (outside its trigger)
    w.run(0.3);
    const shootG = (g: number) => { const ph = (w.phantoms as B[]).find((q) => q.groupId === g && !q.dead && q.alive())!; ph.receiveHit(makeHit(w.player, ph, { kind: 'shuriken', damage: 6, knockback: 0 }), w.ctx()); return ph; };
    shootG(5); // A by his hit, from 26 m
    w.run(0.3, undefined, () => ((w.player as B).health.hp = 5));
    expect(w.events('ambush').map((e) => e.p.groupId)).toEqual([5]);
    shootG(6); // a hidden B member
    expect(w.events('ambush').map((e) => e.p.groupId)).toEqual([5, 6]); // at once, with its cue — his doing
    // every hit of his on a B member came at or after B's cue
    const cueB = w.events('ambush').find((e) => e.p.groupId === 6)!.time;
    for (const h of w.events('hit', (p) => w.phantoms.some((ph) => (ph as B).groupId === 6 && ph.id === p.targetId))) expect(h.time).toBeGreaterThanOrEqual(cueB - 1e-9);
    let struck = false;
    w.run(8, undefined, () => {
      if ((w.player as B).hp() < 5) struck = true;
      (w.player as B).health.hp = 5;
    });
    expect(struck).toBe(true);
  });

  it('two groups awake by his hit: their openers NEVER land within 0.25 s of each other (the spacing is shared across ambush groups)', () => {
    const w = setup([...trio(5, A), ...trio(6, at(0, 0, -25))], at(0, 0, -12.5), flatLevel(), 0);
    w.run(0.3);
    for (const g of [5, 6]) { const ph = (w.phantoms as B[]).find((q) => q.groupId === g)!; ph.receiveHit(makeHit(w.player, ph, { kind: 'shuriken', damage: 1, knockback: 0 }), w.ctx()); }
    let both = 0;
    w.run(20, undefined, () => {
      (w.player as B).health.hp = 5;
      if (new Set(w.phantoms.filter((ph) => !(ph as B).dead && ph.awareness() !== 'unaware').map((ph) => (ph as B).groupId)).size > 1) both++;
    });
    // every strike landing (a swipe — damaging or refused by his hurt-mercy), of both groups
    const swipes = w.events('swipe', (p) => w.phantoms.some((ph) => ph.id === p.ownerId));
    const times = swipes.map((e) => e.time);
    const groupsStruck = new Set(swipes.map((e) => (w.phantoms.find((ph) => ph.id === e.p.ownerId) as B).groupId));
    console.log('[leash] two groups by his hit: ticks both awake', both, 'strikes', times.length, 'from groups', [...groupsStruck].join(','), 'closest gap', Math.min(...times.slice(1).map((t, i) => t - times[i])).toFixed(3));
    expect(both).toBeGreaterThan(0); // (both really were awake)
    expect(groupsStruck.size).toBe(2);
    for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(0.25 - 1e-9);
  });
});
