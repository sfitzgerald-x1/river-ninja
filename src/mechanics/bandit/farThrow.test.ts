// UNSEEN THROW: a bandit hit by a player he does not see learns where the throw came from; thrown from farther off than he can see
// even when alerted (24 m), such hits cost him at most 24 until he has seen the player.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type EnemySpawn, type InputState } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { dist3, distXZ, forwardFromYaw, norm3, sub3, yawOf, type Vec3 } from '../../core/math';
import { createShuriken } from '../combat';
import { squadFor } from '../enemies';
import { deliverHit, makeHit } from '../shared/damage';
import { throwShuriken } from '../shared/enemy';
import { STAR_RULE_OFF } from '../shared/starGuard';
import { chestOf } from '../shared/targeting';
import { BANDIT, COMBAT } from '../shared/tuning';
import { BANDIT_AI, type BanditActor } from './bandit';
import { KING_OF_SQUAD, type SquadKing } from './common';
import { at, setup, setupReal, spawn as plainSpawn, type World } from './testkit';

/** Everybody here has a border, one that is never passed: only then are these rules for him (bandit.ts `bordered`). */
const spawn: typeof plainSpawn = (id, pos, yaw, extra, kind) => plainSpawn(id, pos, yaw, { letGo: { post: 1000, gap: 1000 }, ...extra }, kind);

// (these rows count what throws from beyond his sight may take, star upon star: measured without the star rule, which has him evade all but the
// first. The two together: the bandit lieutenant against one who throws and backs away, printed by the bench of the paces)
beforeAll(() => void STAR_RULE_OFF.add('bandit').add('lieutenant'));
afterAll(() => STAR_RULE_OFF.clear());

const CAP = 24;
const THROW = COMBAT.shurikenDamage;
const FAR = at(55, 0, 55); // nobody in these tests ever comes within sight of a player here
const seen = (b: BanditActor): boolean => (b as unknown as { seen: boolean }).seen;
const by = (w: World, id: number): BanditActor => w.bandits().find((b) => b.id === id)!;
const put = (w: World, p: Vec3): void => {
  Object.assign(w.player.pos, p);
  Object.assign(w.player.vel, at(0, 0, 0));
};
/** A thrown hit delivered now, as the shuriken delivers it (`from` null: a hit that does not say where it was thrown). */
const struck = (w: World, b: BanditActor, from: Vec3 | null, damage: number = THROW, knockback = 0) =>
  deliverHit(w.ctx(), b, { ...makeHit(w.player, b, { kind: 'shuriken', damage, knockback }), ...(from ? { thrownFrom: from } : {}) });
const turned = (w: World, b: BanditActor) => w.events('deflect', (p) => p.targetId === b.id && p.guard === true).length;

/** Aimed by hand from his own chest: at where `foe` will be, as much above it as the shuriken falls on the way. (GameEye's camera
 *  rests tilted down and looks past an unaware one 12 m off; and past 24 m nothing aims for him.) */
function handAim(w: World, foe: BanditActor, go: boolean): InputState {
  const c = chestOf(w.player);
  const t = chestOf(foe);
  let p = t;
  for (let k = 0; k < 5; k++) {
    const s = dist3(c, p) / COMBAT.shurikenSpeed;
    const fall = Math.max(0, s - COMBAT.shurikenFlatTime);
    p = { x: t.x + foe.vel.x * (s + COMBAT.throwStartup), y: t.y + 0.5 * COMBAT.shurikenGravity * fall * fall, z: t.z + foe.vel.z * (s + COMBAT.throwStartup) };
  }
  const d = norm3(sub3(p, c));
  const i = scriptedInput([], go ? ['throw'] : [], [], yawOf(d));
  i.cameraPos = c;
  i.aimDir = d;
  i.cameraPitch = Math.asin(d.y);
  return i;
}

/** Real throws as fast as they refill, at `mark()`, for `seconds`. What each has lost since he last saw the player, the most of it,
 *  who died without having seen him, and how far off the player was at every swing begun. */
function barrage(w: World, seconds: number, mark: () => BanditActor | undefined, before: () => void = () => {}) {
  const all = w.bandits();
  const lost = new Map(all.map((b) => [b.id, 0]));
  const everSeen = new Set<number>();
  const out = { most: 0, diedUnseen: 0, swingsFar: 0, swings: 0, everSeen };
  let next = w.sim.time;
  let tells = w.events('enemyTelegraph').length;
  for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) {
    before();
    const health = (w.player as unknown as { health: { hp: number; max: number } }).health;
    health.hp = health.max;
    const foe = mark();
    const ammo = (w.player as unknown as { hud(): { shuriken: number } }).hud().shuriken;
    const go = !!foe && ammo > 0 && w.sim.time >= next;
    if (go) next = w.sim.time + COMBAT.throwCooldown + 0.02;
    const hp = all.map((b) => b.hp());
    w.step(foe ? handAim(w, foe, go) : undefined);
    all.forEach((b, k) => {
      if (seen(b)) {
        everSeen.add(b.id);
        lost.set(b.id, 0);
        return;
      }
      const l = lost.get(b.id)! + hp[k] - b.hp();
      lost.set(b.id, l);
      out.most = Math.max(out.most, l);
      if (hp[k] > 0 && b.hp() <= 0 && !everSeen.has(b.id)) out.diedUnseen++;
    });
    const e = w.events('enemyTelegraph');
    for (; tells < e.length; tells++) {
      out.swings++;
      if (distXZ(by(w, e[tells].p.enemyId as number).pos, w.player.pos) > 5) out.swingsFar++;
    }
  }
  return out;
}
/** Three of a camp with their backs to the player, 40 m off. */
const camp = () => [spawn(901, at(0, 0, 20), 0), spawn(902, at(4, 0, 20), 0), spawn(903, at(-4, 0, 21), 0)];

describe('a thrown hit tells him where it came from', () => {
  it.each<[string, Partial<EnemySpawn>, number]>([
    ['standing', {}, 10],
    ['seated', { rest: 'sit' as const }, 10],
    ['lying in wait', { ambush: { at: at(0, 0, 45), radius: 2.5 } }, 8],
  ])('from 40 m, %s: the thrower\'s place, on the ground, and he goes for it', (_name, extra, nearer) => {
    const w = setup([spawn(901, at(0, 0, 20), 0, extra)], at(0, 0, -20));
    w.run(0.2);
    const b = by(w, 901);
    const d0 = distXZ(b.pos, w.player.pos);
    expect(struck(w, b, chestOf(w.player)).applied).toBe(true);
    expect(b.awareness()).toBe('alert');
    expect(dist3(b.debug().lastKnown!, at(0, 0, -20))).toBeLessThan(0.05);
    w.run(3);
    expect(d0 - distXZ(b.pos, w.player.pos)).toBeGreaterThanOrEqual(nearer);
  });
  it('his mate, not hit, comes toward it too', () => {
    const w = setup([spawn(901, at(0, 0, 20), 0), spawn(902, at(4, 0, 20), 0)], at(0, 0, -20));
    w.run(0.2);
    const mate = by(w, 902);
    const d0 = distXZ(mate.pos, w.player.pos);
    struck(w, by(w, 901), chestOf(w.player));
    w.run(3);
    expect(mate.hp()).toBe(BANDIT.hp);
    expect(distXZ(mate.debug().lastKnown!, at(0, 0, -20))).toBeLessThan(0.05);
    expect(d0 - distXZ(mate.pos, w.player.pos)).toBeGreaterThanOrEqual(5);
  });
  it('where it was thrown, not where the player has gone since', () => {
    const w = setup([spawn(901, at(0, 0, 20), 0)], at(15, 0, -20));
    w.run(0.2);
    struck(w, by(w, 901), at(-15, 1, -15));
    expect(distXZ(by(w, 901).debug().lastKnown!, at(-15, 0, -15))).toBeLessThan(0.05);
  });
  it.each(['shuriken', 'fire'] as const)('a hit of his that does not say where it came from (%s) gives nothing away: as before, only the place it struck', (kind) => {
    const w = setup([spawn(901, at(0, 0, 20), 0)], at(15, 0, -20));
    w.run(0.2);
    const b = by(w, 901);
    deliverHit(w.ctx(), b, makeHit(w.player, b, { kind, damage: 5, knockback: 0 }));
    expect(b.awareness()).toBe('alert');
    expect(distXZ(b.debug().lastKnown!, b.pos)).toBeLessThan(0.6);
  });
  it('a blow that is not thrown is as before: from afar he only knows the place it struck', () => {
    const w = setup([spawn(901, at(0, 0, 20), 0)], at(0, 0, -20));
    w.run(0.2);
    const b = by(w, 901);
    deliverHit(w.ctx(), b, makeHit(w.player, b, { kind: 'swipe', damage: 5, knockback: 0 }));
    expect(distXZ(b.debug().lastKnown!, b.pos)).toBeLessThan(0.6);
  });
  it('a mate who stands at that place already does not swing at the empty air', () => {
    const w = setup([spawn(901, at(0, 0, 0), 0), spawn(902, at(0, 0, -18.5), Math.PI)], at(30, 0, -45));
    w.run(0.2);
    struck(w, by(w, 901), at(0, 1, -20));
    w.run(3);
    expect(distXZ(by(w, 902).debug().lastKnown!, at(0, 0, -20))).toBeLessThan(0.05);
    expect(w.events('enemyTelegraph')).toHaveLength(0);
  });
});

describe('throws from beyond his sight cost him at most 24', () => {
  it('real throws for a minute from 40 m: nobody dies before he has seen the player, nobody loses more than 24 before that', () => {
    const w = setupReal(camp(), at(0, 0, -20), undefined, 0, { autoRespawn: false });
    w.run(0.2);
    const r = barrage(w, 60, () => w.bandits().find((b) => b.alive()));
    expect(r.most).toBeGreaterThanOrEqual(2 * THROW); // (the first throw at an unaware one landed)
    expect(r.most).toBeLessThanOrEqual(CAP);
    expect(r.diedUnseen).toBe(0);
    expect(r.everSeen.size, 'they came and saw him').toBeGreaterThan(0);
    expect(r.swingsFar).toBe(0);
  });
  it('…and from a player who is somewhere else, some 40 m off, whenever they come near: the camp lives', () => {
    const w = setupReal(camp(), at(0, 0, -20), undefined, 0, { autoRespawn: false });
    w.run(0.2);
    const nearest = (p: Vec3) => Math.min(...w.bandits().map((b) => distXZ(b.pos, p)));
    const spots: Vec3[] = [];
    for (let x = -48; x <= 48; x += 12) for (let z = -48; z <= 48; z += 12) spots.push(at(x, 0, z));
    const off = (p: Vec3) => Math.abs(nearest(p) - 38);
    const t0 = w.sim.time;
    const r = barrage(w, 60, () => w.bandits()[Math.min(2, Math.floor((w.sim.time - t0) / 20))], () => {
      if (nearest(w.player.pos) < 28) put(w, spots.reduce((a, b) => (off(b) < off(a) ? b : a)));
    });
    expect(r.everSeen.size, 'nobody ever saw him').toBe(0);
    expect(r.most).toBe(CAP);
    expect(w.bandits().every((b) => b.alive())).toBe(true);
    expect(w.bandits().reduce((n, b) => n + turned(w, b), 0), 'throws turned').toBeGreaterThan(0);
    expect(r.swingsFar).toBe(0);
  });
  it('real throws from 12 m behind him: the volley counts in full, he turns, sees him and fights', () => {
    const w = setupReal([spawn(901, at(0, 0, 0), 0)], at(0, 0, -12), undefined, 0, { autoRespawn: false });
    w.run(0.2);
    const b = by(w, 901);
    let stop = false;
    const r = barrage(w, 8, () => (stop ? undefined : b), () => {
      if (seen(b)) stop = true;
    });
    expect(r.most).toBeGreaterThanOrEqual(2 * THROW);
    expect(b.alive()).toBe(true);
    expect(r.everSeen.has(901), 'he turned and saw him').toBe(true);
    expect(r.swings, 'he fights').toBeGreaterThan(0);
    expect(r.swingsFar).toBe(0);
  });
  it.each([[22, 40], [27, CAP]])('five hits in a back before he can turn, thrown from %d m: %d health', (d, cost) => {
    const w = setup([spawn(901, at(0, 0, 0), 0)], at(0, 0, -d));
    w.run(0.2);
    const b = by(w, 901);
    expect(seen(b)).toBe(false);
    for (let k = 0; k < 5; k++) struck(w, b, chestOf(w.player));
    expect(BANDIT.hp - b.hp()).toBe(cost);
  });
  it('the lieutenant, unaware, under throws from 27 m: they cost him 24 and no more until he sees the player', () => {
    const w = setup([spawn(900, at(0, 0, 0), 0, {}, 'lieutenant')], at(0, 0, -27));
    w.run(0.2);
    const l = by(w, 900);
    expect([l.awareness(), seen(l)]).toEqual(['unaware', false]);
    for (let k = 0; k < 5; k++) struck(w, l, chestOf(w.player));
    let thrown = 5;
    let i = 0;
    for (; i < 5 * 60 && !seen(l); i++) {
      if (i % 15 === 0) {
        struck(w, l, chestOf(w.player));
        thrown++;
      }
      w.step();
    }
    console.log(`[far] the lieutenant: ${thrown} throws from 27 m cost him ${l.maxHp() - l.hp()} before he sees the player, after ${(i * FIXED_DT).toFixed(1)} s`);
    expect(seen(l), 'he comes and sees him').toBe(true);
    expect(l.maxHp() - l.hp()).toBe(CAP);
  });
  it('past 24 a throw that would push him at 9 m/s is turned: no damage, no flinch, no push, the spark of a guard; and it still tells him the place', () => {
    const w = setup([spawn(901, at(0, 0, 20), 0)], FAR);
    w.run(0.2);
    const b = by(w, 901);
    expect(struck(w, b, at(0, 1, -20), 2 * THROW)).toMatchObject({ applied: true, damage: 16 });
    expect(struck(w, b, at(0, 1, -20), 2 * THROW), 'what is left of the 24').toMatchObject({ applied: true, damage: 8 });
    w.run(1);
    const vel = { ...b.vel };
    expect(struck(w, b, at(-20, 1, -10), THROW, 9)).toMatchObject({ applied: false, damage: 0, killed: false, deflected: true });
    expect(b.hp()).toBe(BANDIT.hp - CAP);
    expect(b.debug().action).toBe('none');
    expect(b.vel).toEqual(vel);
    expect(turned(w, b)).toBe(1);
    expect(distXZ(b.debug().lastKnown!, at(-20, 0, -10))).toBeLessThan(0.05);
    const d0 = distXZ(b.pos, at(-20, 0, -10));
    w.run(2);
    expect(d0 - distXZ(b.pos, at(-20, 0, -10))).toBeGreaterThan(5);
  });
  it('the count survives his going home unaware (and a turned throw wakes him again); seeing the player clears it', () => {
    const w = setup([spawn(901, at(0, 0, 20), 0)], FAR);
    w.run(0.2);
    const b = by(w, 901);
    for (let k = 0; k < 3; k++) expect(struck(w, b, at(0, 1, -20)).applied).toBe(true);
    w.run(14);
    // (he has gone toward the place meanwhile: from here on 30 m off HIM, or it is no far throw)
    const far = (x: number): Vec3 => at(b.pos.x + x, 1, b.pos.z - 30);
    console.log(`[far] after 14 s he is at z ${b.pos.z.toFixed(1)}: ${distXZ(b.pos, at(10, 0, -20)).toFixed(1)} m from (10, -20)`);
    expect(b.awareness()).toBe('unaware');
    const from = far(10);
    expect(struck(w, b, from, 2 * THROW).applied).toBe(false);
    expect(b.hp()).toBe(BANDIT.hp - CAP);
    expect(b.awareness()).toBe('alert');
    expect(distXZ(b.debug().lastKnown!, { ...from, y: 0 })).toBeLessThan(0.05);
    const f = forwardFromYaw(b.yaw);
    put(w, at(b.pos.x + f.x * 6, 0, b.pos.z + f.z * 6));
    w.step();
    expect(seen(b)).toBe(true);
    put(w, FAR);
    w.step();
    expect(seen(b)).toBe(false);
    for (let k = 0; k < 3; k++) expect(struck(w, b, far(0)).applied).toBe(true);
    expect(struck(w, b, far(0)).applied).toBe(false);
    expect(b.hp()).toBe(BANDIT.hp - 2 * CAP);
  });
  it('the player\'s death clears it', () => {
    const w = setup([spawn(901, at(0, 0, 20), 0)], FAR);
    w.run(0.2);
    const b = by(w, 901);
    for (let k = 0; k < 4; k++) struck(w, b, at(0, 1, -20));
    expect(b.hp()).toBe(BANDIT.hp - CAP);
    deliverHit(w.ctx(), w.player, makeHit({ id: 999, pos: at(50, 0, 55) }, w.player, { kind: 'enemySlash', damage: 99, knockback: 0 }));
    expect(w.player.alive()).toBe(false);
    w.run(3); // (he respawns where he began)
    expect(w.player.alive()).toBe(true);
    expect(struck(w, b, at(0, 1, -20)).applied).toBe(true);
  });
});

describe('unchanged while he sees the player', () => {
  it('throws count in full, however many', () => {
    const w = setup([spawn(901, at(0, 0, 0), 0)], at(0, 0, 10));
    w.run(1.2);
    const b = by(w, 901);
    expect(b.awareness()).toBe('alert');
    expect(seen(b)).toBe(true);
    for (let k = 0; k < 6; k++) expect(struck(w, b, chestOf(w.player))).toMatchObject({ applied: true, damage: THROW });
    expect(b.hp()).toBe(BANDIT.hp - 6 * THROW);
  });
  it('the first throw at an unaware one who has the player in his sight: 16, and nothing is capped after it', () => {
    const w = setup([spawn(901, at(0, 0, 0), 0)], at(0, 0, 16));
    w.run(0.1);
    const b = by(w, 901);
    expect(b.awareness()).toBe('unaware');
    expect(seen(b)).toBe(true);
    // (a real shuriken on the last 2 m of its way: over the whole 16 m he would have grown suspicious)
    throwShuriken(w.ctx(), createShuriken, { ownerId: w.player.id, faction: 'player', pos: at(0, 1, 2), vel: at(0, 0, -COMBAT.shurikenSpeed), damage: THROW, hitKind: 'shuriken' });
    w.run(0.1);
    expect(b.hp()).toBe(BANDIT.hp - 2 * THROW);
    expect(b.awareness()).toBe('alert');
    expect(seen(b)).toBe(true);
    for (let k = 0; k < 3; k++) expect(struck(w, b, chestOf(w.player))).toMatchObject({ applied: true, damage: THROW });
    expect(b.hp()).toBe(BANDIT.hp - 5 * THROW);
  });
});

describe('a Bandit King\'s man: neither half is for him', () => {
  const ai = BANDIT_AI as { throwTellsWhere: boolean; unseenCap: boolean };
  /** Runs `scene` with both halves on or off. */
  const having = <T,>(on: boolean, scene: () => T): T => {
    try {
      ai.throwTellsWhere = ai.unseenCap = on;
      return scene();
    } finally {
      ai.throwTellsWhere = ai.unseenCap = true;
    }
  };
  const crown = (w: World, pursuing: boolean): void => {
    const king: SquadKing = { id: 1, alive: () => true, inOpening: () => false, pursuing: () => pursuing, cannotReach: () => false, campWaypoint: (_c, _from, to) => to };
    KING_OF_SQUAD.set(squadFor(w.sim.physics, 1), king);
  };
  it.each([false, true])('five throws from 27 m cost him what they cost with the cap off, and tell him only the place they struck (the King pursues: %s)', (pursuing) => {
    const hits = (king: boolean) => () => {
      const w = setup([spawn(901, at(0, 0, 0), 0)], at(0, 0, -27));
      w.run(0.2);
      if (king) crown(w, pursuing);
      const b = by(w, 901);
      for (let k = 0; k < 5; k++) struck(w, b, chestOf(w.player));
      return { cost: BANDIT.hp - b.hp(), off: distXZ(b.debug().lastKnown!, b.pos) };
    };
    const on = having(true, hits(true)), off = having(false, hits(true)), other = having(true, hits(false));
    console.log(`[king] five throws from 27 m: his man loses ${on.cost}, with both halves off ${off.cost}; a man of no King ${other.cost}`);
    expect(on).toEqual(off);
    expect(on.cost).toBe(5 * THROW);
    expect(on.off).toBeLessThan(0.6);
    expect(other.cost).toBe(CAP);
  });
  it('told by a mate of a place 1.5 m before him, nobody there: he swings at it when he would with the switch off; a man of no King does not', () => {
    const swings = (king: boolean) => () => {
      const w = setup([spawn(902, at(0, 0, -18.5), Math.PI)], at(30, 0, -45));
      w.run(0.2);
      if (king) crown(w, false);
      const b = by(w, 902);
      for (let i = 0; i < 3 * 60; i++) {
        if (i % 15 === 0) b.relay(w.ctx(), at(0, 0, -20), w.sim.time);
        w.step();
      }
      return w.events('enemyTelegraph').map((e) => +e.time.toFixed(3));
    };
    const on = having(true, swings(true)), off = having(false, swings(true)), other = having(true, swings(false));
    console.log(`[king] swings at the empty place at ${on.join(', ')} s; with the switch off ${off.join(', ')} s; a man of no King: ${other.length}`);
    expect(on.length).toBeGreaterThan(0);
    expect(on).toEqual(off);
    expect(other).toEqual([]);
  });
});

describe('the two switches', () => {
  const ai = BANDIT_AI as { throwTellsWhere: boolean; unseenCap: boolean };
  it('each half alone', () => {
    try {
      ai.throwTellsWhere = false;
      const w = setup([spawn(901, at(0, 0, 20), 0)], FAR);
      w.run(0.2);
      for (let k = 0; k < 5; k++) struck(w, by(w, 901), at(0, 1, -20));
      expect(by(w, 901).hp()).toBe(BANDIT.hp - CAP);
      expect(distXZ(by(w, 901).debug().lastKnown!, by(w, 901).pos)).toBeLessThan(0.6);
      ai.throwTellsWhere = true;
      ai.unseenCap = false;
      const v = setup([spawn(901, at(0, 0, 20), 0)], FAR);
      v.run(0.2);
      for (let k = 0; k < 5; k++) struck(v, by(v, 901), at(0, 1, -20));
      expect(by(v, 901).hp()).toBe(BANDIT.hp - 5 * THROW);
      expect(distXZ(by(v, 901).debug().lastKnown!, at(0, 0, -20))).toBeLessThan(0.05);
    } finally {
      ai.throwTellsWhere = ai.unseenCap = true;
    }
  });
});
