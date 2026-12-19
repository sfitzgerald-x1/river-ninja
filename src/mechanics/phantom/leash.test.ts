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

// ---------------------------------------------------------------- ONE GROUP AWAKE (the boss reviewer's two findings)
describe('one ambush group awake at any tick', () => {
  const A = at(0, 0, 0), Bp = at(0, 0, -25); // 25 m apart, as the forest's F2 / F3 points
  const two = () => setup([...trio(5, A), ...trio(6, Bp)], at(0, 0, 16), flatLevel(), 0);
  const groupsAwake = (w: ReturnType<typeof setup>) => new Set(w.phantoms.filter((ph) => !(ph as B).dead && ph.awareness() !== 'unaware').map((ph) => (ph as B).groupId)).size;
  const shoot = (w: ReturnType<typeof setup>, ph: B, damage = 6) => ph.receiveHit(makeHit(w.player, ph, { kind: 'shuriken', damage, knockback: 0 }), w.ctx());
  const member = (w: ReturnType<typeof setup>, g: number) => (w.phantoms as B[]).find((ph) => ph.groupId === g && !ph.dead)!;

  it('(1) A sprung, he runs toward B and SHOOTS a hidden B member before its trigger: the hit lands, B\'s spring waits — never two groups awake, ≤ 3 awake every tick; B springs once when A lets go', () => {
    const w = two();
    w.run(0.3);
    put(w, 0, 2); // A's trigger
    w.run(1.5, undefined, () => ((w.player as B).health.hp = 5));
    expect(w.events('ambush').map((e) => e.p.groupId)).toEqual([5]);
    let most = 0, both = 0;
    put(w, 0, -19.5); // toward B: beyond A's 18 m leash, outside B's 5 m trigger (5.5 m from its point)
    const b = member(w, 6);
    const hp0 = b.hp();
    shoot(w, b);
    expect(b.hp()).toBeLessThan(hp0); // the hit landed
    for (let i = 0; i < 60 * 6; i++) {
      (w.player as B).health.hp = 5;
      w.step();
      most = Math.max(most, awake(w));
      if (groupsAwake(w) > 1) both++;
    }
    console.log('[leash] (1) cues', w.events('ambush').map((e) => `${e.p.groupId}@${e.time.toFixed(2)}`).join(' '), 'most awake', most, 'ticks with two groups', both);
    expect(both).toBe(0);
    expect(most).toBeLessThanOrEqual(3);
    expect(w.events('ambush').map((e) => e.p.groupId)).toEqual([5, 6]); // A let go (the leash: he is 17 m on) → B, once
  });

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

  it('(3) PING-PONG: between the groups, a shuriken at each in turn every 1.5 s for 30 s — the awake group reaches its strikes; ≤ 3 awake; never two openers within 0.25 s', () => {
    const w = two();
    w.run(0.3);
    put(w, 0, -12.5); // 12.5 m from both points: outside both triggers, inside both leashes
    let most = 0, both = 0, lost = 0;
    for (let k = 0; k < 20; k++) {
      const t = member(w, k % 2 === 0 ? 5 : 6);
      if (t) shoot(w, t, 1);
      w.run(1.5, undefined, () => {
        if ((w.player as B).hp() < 5) lost += 5 - (w.player as B).hp();
        (w.player as B).health.hp = 5;
        most = Math.max(most, awake(w));
        if (groupsAwake(w) > 1) both++;
      });
    }
    const hits = w.events('hit', (p) => w.phantoms.some((ph) => ph.id === p.attackerId) && (p.damage as number) > 0).map((e) => e.time);
    let close = 0;
    for (let i = 1; i < hits.length; i++) if (hits[i] - hits[i - 1] < 0.25) close++;
    console.log('[leash] (3) ping-pong: pips lost', lost, 'most awake', most, 'ticks with two groups', both, 'cues', w.events('ambush').length);
    expect(both).toBe(0);
    expect(most).toBeLessThanOrEqual(3);
    expect(lost).toBeGreaterThan(0); // the awake group fights him
    expect(close).toBe(0);
  });

  it('(4) a held spring is never lost and never doubles: B springs exactly once after A dies; a shrine resume clears a hold', () => {
    const w = two();
    w.run(0.3);
    put(w, 0, -12.5);
    shoot(w, member(w, 5)); // A by the hit
    w.run(0.5, undefined, () => ((w.player as B).health.hp = 5));
    shoot(w, member(w, 6)); // B held
    shoot(w, member(w, 6)); // a second hit while held: still one spring later
    w.run(0.5, undefined, () => ((w.player as B).health.hp = 5));
    expect(w.events('ambush').map((e) => e.p.groupId)).toEqual([5]);
    for (const ph of w.phantoms as B[]) if (ph.groupId === 5 && !ph.dead) shoot(w, ph, 999); // A dies (a hit lands even in its portal? — retried below)
    for (let i = 0; i < 600 && (w.phantoms as B[]).some((ph) => ph.groupId === 5 && !ph.dead); i++) {
      for (const ph of w.phantoms as B[]) if (ph.groupId === 5 && !ph.dead && ph.alive()) shoot(w, ph, 999);
      (w.player as B).health.hp = 5;
      w.step();
    }
    w.run(1.0, undefined, () => ((w.player as B).health.hp = 5));
    expect(w.events('ambush').map((e) => e.p.groupId)).toEqual([5, 6]); // B once
    // a resume clears a hold: a fresh world, B held, then a shrine resume, then A dies — B does not spring by itself
    const v = two();
    v.run(0.3);
    put(v, 0, -12.5);
    shoot(v, member(v, 5));
    v.run(0.5, undefined, () => ((v.player as B).health.hp = 5));
    shoot(v, member(v, 6));
    v.sim.events.emit('playerRespawn', { pos: { ...(v.player as B).pos } });
    v.run(1.0, undefined, () => ((v.player as B).health.hp = 5));
    const cues = v.events('ambush').length;
    v.run(3.0, undefined, () => ((v.player as B).health.hp = 5));
    expect(v.events('ambush').length).toBe(cues); // nothing sprang by itself after the resume
    expect(v.events('ambush').map((e) => e.p.groupId)).toEqual([5]);
  });
});

// ---------------------------------------------------------------- the hold is owed only to a group that can fight him
describe('a held spring waits only behind a group that can strike him', () => {
  const A = at(0, 0, 0), Bp = at(0, 0, -50);
  const two = () => setup([...trio(5, A), ...trio(6, Bp)], at(0, 0, -8), flatLevel(), 0);
  const shoot = (w: ReturnType<typeof setup>, ph: B, damage = 6) => ph.receiveHit(makeHit(w.player, ph, { kind: 'shuriken', damage, knockback: 0 }), w.ctx());
  const member = (w: ReturnType<typeof setup>, g: number) => (w.phantoms as B[]).find((ph) => ph.groupId === g && !ph.dead)!;

  it('the reviewer\'s case: A hit-sprung, he goes BEYOND ITS REACH (PHANTOM_AI.leash from every post) without crossing B, shoots B — A lets go after the hold and B springs at once with its cue and fights; B is not killed silently', () => {
    const w = two();
    w.run(0.3);
    shoot(w, member(w, 5)); // A by the hit (its trigger never crossed)
    w.run(0.5, undefined, () => ((w.player as B).health.hp = 5));
    expect(w.events('ambush').map((e) => e.p.groupId)).toEqual([5]);
    put(w, 0, -43); // 43+ m from A's posts (> PHANTOM_AI.leash), 7 m from B's point (outside its 5 m trigger)
    for (const ph of w.phantoms as B[]) if (ph.groupId === 5) expect(Math.hypot((w.player as B).pos.x - ph.post.x, (w.player as B).pos.z - ph.post.z)).toBeGreaterThan(PHANTOM_AI.leash);
    const tOut = w.sim.time;
    shoot(w, member(w, 6)); // B: held while A is awake
    let cueB = -1, struck = false;
    for (let i = 0; i < 60 * 8; i++) {
      w.step();
      if ((w.player as B).hp() < 5) struck = true;
      (w.player as B).health.hp = 5;
      const c = w.events('ambush').find((e) => e.p.groupId === 6);
      if (cueB < 0 && c) cueB = c.time - tOut;
    }
    console.log('[leash] out of reach: B cue', cueB.toFixed(3), 's after he left A\'s reach; struck', struck);
    expect(cueB).toBeGreaterThanOrEqual(PHANTOM_AI.ambushLetGo - 0.02);
    expect(cueB).toBeLessThanOrEqual(PHANTOM_AI.ambushLetGo + 1 / 60 + 1e-6); // the hold + 1 tick
    expect(struck).toBe(true); // B fights
  });

  it('A hit-sprung and he INSIDE its reach (beyond the 18 m leash): A strikes him while he shoots B — the hold stands, and it costs him', () => {
    const w = two();
    w.run(0.3);
    shoot(w, member(w, 5));
    w.run(0.5, undefined, () => ((w.player as B).health.hp = 5));
    put(w, 0, -22); // 22 m from A's point (beyond 18 m), within 30 m of its posts; 28 m from B's point
    let lost = 0;
    for (let k = 0; k < 8; k++) {
      const b = member(w, 6);
      if (b) shoot(w, b, 1);
      w.run(1.0, undefined, () => {
        if ((w.player as B).hp() < 5) lost += 5 - (w.player as B).hp();
        (w.player as B).health.hp = 5;
      });
    }
    console.log('[leash] inside reach: pips lost', lost, 'cues', w.events('ambush').map((e) => e.p.groupId).join(','));
    expect(w.events('ambush').map((e) => e.p.groupId)).toEqual([5]); // B held throughout
    expect(lost).toBeGreaterThan(0);
  });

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
});
