// THE BERSERKER: what throws from beyond his alerted sight may take from him while he cannot see the player (UNSEEN_THROW).
import { describe, expect, it, vi } from 'vitest';
import type { Action, InputState, Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { angleDiff, dist3, distXZ, forwardFromYaw, norm3, sub3, yawOf, type Vec3 } from '../../core/math';
import { squadFor } from '../enemies';
import { deliverHit, isThrownHit, makeHit, type HitResultEx, type MechanicsHitInfo } from '../shared/damage';
import { chestOf, yawToward } from '../shared/targeting';
import { COMBAT, NINJA, UNSEEN_THROW } from '../shared/tuning';
import { BERSERKER as B, BERSERKER_AI as AI, type BerserkerActor } from './index';
import { alert, at, flat, setup, solid, spawn, type World } from './testkit';

const CAP = UNSEEN_THROW.cap;
const TURNED = { applied: false, damage: 0, killed: false, deflected: true };
/** His post in these tests: he faces -z, toward a player at 0, 0, who is far out of his sight. */
const FAR = 44;

interface Inner {
  seen: boolean;
  lastKnown: Vec3 | null;
  lastKnownTime: number;
  sinceSeen: number;
  wantYaw: number;
  target(ctx: ReturnType<World['ctx']>): Vec3 | null;
}
const inner = (b: BerserkerActor): Inner => b as unknown as Inner;

function world(z = FAR, level: Level = flat()) {
  const w = setup([spawn(701, at(0, 0, z))], at(0, 0, 0), level);
  const b = w.berserkers()[0];
  w.step();
  expect(b.awareness()).toBe('unaware');
  return { w, b };
}
/** The player's hit on him through deliverHit, struck on the side of him that faces the player. A thrown one is released at the
 *  player's chest, as the real shuriken and Fire bolt are, unless `extra` says otherwise (`thrownFrom: undefined`: it names none). */
function hit(w: World, b: BerserkerActor, damage: number, extra: Partial<MechanicsHitInfo> = {}): HitResultEx {
  const d = distXZ(w.player.pos, b.pos);
  const pos = at(b.pos.x + ((w.player.pos.x - b.pos.x) / d) * B.radius, b.pos.y + 1.2, b.pos.z + ((w.player.pos.z - b.pos.z) / d) * B.radius);
  const made: MechanicsHitInfo = { ...makeHit(w.player, b, { kind: 'shuriken', damage, knockback: 0, pos }), ...extra };
  if (isThrownHit(made) && !('thrownFrom' in extra)) made.thrownFrom = chestOf(w.player);
  return deliverHit(w.ctx(), b, made);
}
const fire: Partial<MechanicsHitInfo> = { kind: 'fire', thrown: true };
/** Released at `p`, wherever the player is as it lands. */
const from = (p: Vec3): Partial<MechanicsHitInfo> & { thrownFrom: Vec3 } => ({ thrownFrom: p });
const put = (w: World, p: Vec3): void => {
  Object.assign(w.player.pos, p);
  Object.assign(w.player.vel, at(0, 0, 0));
};
/** `d` m from him, straight ahead of him (or, d < 0, straight behind). */
const ahead = (b: BerserkerActor, d: number): Vec3 => {
  const f = forwardFromYaw(b.yaw);
  return at(b.pos.x + f.x * d, 0, b.pos.z + f.z * d);
};
/** The eye his alerted range is measured from: standing, even while he sits. */
const eye = (b: BerserkerActor): Vec3 => at(b.pos.x, b.pos.y + AI.eyeHeight, b.pos.z);
/** Released at that eye's height, `d` m from it toward -z. */
const fromLevel = (b: BerserkerActor, d: number) => from(at(b.pos.x, eye(b).y, b.pos.z - d));
function spend(w: World, b: BerserkerActor, extra: Partial<MechanicsHitInfo> = {}): void {
  expect(hit(w, b, CAP, extra)).toMatchObject({ applied: true, damage: CAP });
  expect(hit(w, b, 8, extra)).toEqual(TURNED);
}

describe('the budget', () => {
  it('hits of any size add up to it; the one that crosses it takes what is left; the next ricochets', () => {
    const { w, b } = world();
    expect(hit(w, b, 10)).toMatchObject({ applied: true, damage: 10 });
    expect(hit(w, b, 9, fire)).toMatchObject({ applied: true, damage: 9 });
    expect(hit(w, b, 8)).toMatchObject({ applied: true, damage: CAP - 19, killed: false });
    expect(w.events('deflect')).toEqual([]);
    expect(hit(w, b, 8)).toEqual(TURNED);
    expect(hit(w, b, 48, { ...fire, splash: true })).toEqual(TURNED);
    expect(b.hp()).toBe(B.hp - CAP);
    expect(w.events('hit', (p) => p.targetId === 701).map((e) => e.p.damage)).toEqual([10, 9, CAP - 19]);
    expect(w.events('deflect').map((e) => [e.p.targetId, e.p.kind, e.p.guard])).toEqual([[701, 'shuriken', true], [701, 'fire', true]]);
  });

  it('one hit larger than all of it takes just that much, and still staggers as a heavy hit does', () => {
    const { w, b } = world();
    expect(hit(w, b, 48, { ...fire, heavy: true })).toMatchObject({ applied: true, damage: CAP, staggered: true });
    expect(b.debug().action).toBe('stagger');
    expect(hit(w, b, 8)).toEqual(TURNED);
  });

  it('it counts health lost, after his stun multiplier', () => {
    const { w, b } = world(7, flat([solid(-3, 0, -3, 3, 5, -2)]));
    expect(b.debugStart(w.ctx(), 'rush')).toBe(true);
    for (let i = 0; i < 180 && b.debug().action !== 'stun'; i++) {
      if (b.debug().action === 'rush') put(w, at(-4, 0, 0));
      w.step();
    }
    expect(b.debug().action).toBe('stun');
    put(w, at(0, 0, 50)); // far behind him
    const first = 10 * B.stunDamageMul;
    expect(hit(w, b, 10)).toMatchObject({ applied: true, damage: first });
    expect(hit(w, b, 10)).toMatchObject({ applied: true, damage: CAP - first });
    expect(hit(w, b, 10)).toEqual(TURNED);
  });

  it('a hit that fits in it can kill him', () => {
    const { w, b } = world();
    b.health.hp = 6;
    expect(hit(w, b, 8)).toMatchObject({ applied: true, damage: 6, killed: true });
    expect(b.alive()).toBe(false);
  });

  it('each of them has his own, and one seeing the player gives the other nothing', () => {
    const w = setup([spawn(701, at(0, 0, FAR)), spawn(702, at(20, 0, FAR))], at(0, 0, 0));
    w.step();
    const [a, b] = w.berserkers();
    spend(w, a);
    spend(w, b);
    a.yaw = 0; // turned away
    put(w, ahead(b, 10));
    const far = from(at(0, 0, 0));
    expect(hit(w, b, 30, far)).toMatchObject({ applied: true, damage: 30 });
    expect(hit(w, a, 8, far)).toEqual(TURNED);
  });
});

describe('only throws from farther than his alerted sight range', () => {
  it('unseen from 12 m behind him: in full, spending nothing', () => {
    const { w, b } = world();
    put(w, ahead(b, -12));
    for (const extra of [{}, fire]) expect(hit(w, b, 40, extra)).toMatchObject({ applied: true, damage: 40 });
    expect(w.events('deflect')).toEqual([]);
    put(w, at(0, 0, 0));
    expect(hit(w, b, 30)).toMatchObject({ applied: true, damage: CAP });
    expect(b.hp()).toBe(B.hp - 80 - CAP);
  });

  it('unseen from 12 m behind him once it is spent: still in full, giving nothing back', () => {
    const { w, b } = world();
    spend(w, b);
    put(w, ahead(b, -12));
    for (let i = 0; i < 2; i++) expect(hit(w, b, 30)).toMatchObject({ applied: true, damage: 30 });
    put(w, at(0, 0, 0));
    expect(hit(w, b, 8)).toEqual(TURNED);
  });

  it('exactly at that range is inside it; just past it is not', () => {
    const { w, b } = world();
    Object.assign(b.pos, at(0, b.pos.y, FAR));
    const edge = fromLevel(b, AI.visionRangeAlert);
    const past = fromLevel(b, AI.visionRangeAlert + 0.01);
    expect(hit(w, b, 30, edge)).toMatchObject({ applied: true, damage: 30 });
    expect(hit(w, b, 30, past)).toMatchObject({ applied: true, damage: CAP });
    expect(hit(w, b, 30, edge)).toMatchObject({ applied: true, damage: 30 });
    expect(hit(w, b, 30, past)).toEqual(TURNED);
  });

  it('height counts, as it does for his sight: 24 m away in plan and 15 m up is beyond it', () => {
    const { w, b } = world();
    const ground = ahead(b, -24);
    const up = { ...ground, y: b.pos.y + 15 };
    expect(distXZ(up, b.pos)).toBeLessThan(AI.visionRangeAlert);
    expect(hit(w, b, 30, from(ground))).toMatchObject({ applied: true, damage: 30 });
    put(w, up);
    spend(w, b); // from where he is
    expect(hit(w, b, 8, from(up))).toEqual(TURNED);
  });

  it('to the release itself, not to the player as it lands', () => {
    const { w, b } = world();
    const up = { ...ahead(b, -22), y: b.pos.y + 15 }; // that point is inside the range, his chest there is past it
    put(w, up);
    expect(dist3(eye(b), up)).toBeLessThan(AI.visionRangeAlert);
    expect(dist3(eye(b), chestOf(w.player))).toBeGreaterThan(AI.visionRangeAlert);
    spend(w, b);
    expect(hit(w, b, 30, from(up))).toMatchObject({ applied: true, damage: 30 });
    expect(hit(w, b, 8)).toEqual(TURNED);
  });

  it('a hit that names no release is an ordinary one, wherever the player is: in full, spending nothing, before and after', () => {
    for (const d of [-12, FAR]) {
      const { w, b } = world();
      put(w, ahead(b, d));
      const none = { thrownFrom: undefined };
      for (const extra of [none, { ...fire, ...none }]) expect(hit(w, b, 30, extra)).toMatchObject({ applied: true, damage: 30 });
      expect(distXZ(inner(b).lastKnown!, b.pos)).toBeCloseTo(B.radius, 5); // and he learns the place it struck
      put(w, at(0, 0, 0));
      spend(w, b);
      put(w, ahead(b, d));
      for (const extra of [none, { ...fire, ...none }]) expect(hit(w, b, 30, extra)).toMatchObject({ applied: true, damage: 30 });
      expect(b.hp()).toBe(B.hp - 120 - CAP);
    }
  });

  it('it is his ALERTED range, from his standing eye, even while he is unaware, or sits', () => {
    for (const extra of [{}, { rest: 'sit' as const }]) {
      for (const edge of [false, true]) {
        const w = setup([spawn(701, at(0, 0, 22), Math.PI, extra)], at(0, 0, 0));
        const b = w.berserkers()[0];
        w.step();
        Object.assign(b.pos, at(0, b.pos.y, 22));
        expect(b.awareness()).toBe('unaware');
        expect(inner(b).seen).toBe(false);
        // from where the player is; or from exactly that range (past it for a seated eye)
        expect(hit(w, b, 30, edge ? fromLevel(b, AI.visionRangeAlert) : {})).toMatchObject({ applied: true, damage: 30 });
      }
    }
  });

  it('measured from the release: a thrower who has since closed in is capped, and is not given away', () => {
    const { w, b } = world();
    put(w, ahead(b, -12));
    spend(w, b, from(at(0, 0, 0)));
    expect(inner(b).lastKnown).toBeNull();
  });

  it('measured from the release: a thrower who has since run off is not capped', () => {
    const { w, b } = world();
    spend(w, b);
    expect(hit(w, b, 30, from(ahead(b, -12)))).toMatchObject({ applied: true, damage: 30 });
    expect(hit(w, b, 8)).toEqual(TURNED); // (released where he is now)
  });
});

describe('a throw turned aside', () => {
  it('rouses him and does nothing else to him; time and calming down give nothing back', () => {
    const { w, b } = world();
    spend(w, b);
    for (let i = 0; i < 60 * 40 && b.awareness() !== 'unaware'; i++) w.step();
    expect(b.awareness()).toBe('unaware');
    expect(distXZ(b.pos, w.player.pos)).toBeGreaterThan(AI.visionRangeAlert);
    const hurt = vi.spyOn(squadFor(w.sim.physics, 71), 'noteHurt');
    const before = w.events('awareness').length;
    const vel = { ...b.vel };
    const action = b.debug().action;
    expect(hit(w, b, 8, { heavy: true, knockback: at(0, 0, 20) })).toEqual(TURNED);
    expect(b.awareness()).toBe('alert');
    expect(w.events('awareness').slice(before).map((e) => [e.p.level, e.p.reason])).toEqual([['alert', 'hit']]);
    expect(inner(b).lastKnown).toBeNull(); // neither the place it struck nor the thrower's
    expect(b.debug().action).toBe(action);
    expect(b.vel).toEqual(vel);
    expect(b.health.flash01).toBe(0);
    expect(hurt).not.toHaveBeenCalled();
    expect(b.hp()).toBe(B.hp - CAP);
  });
});

describe('what is not sight gives nothing back', () => {
  it('throws that go on landing: he stands and starts no attack', () => {
    const { w, b } = world();
    const start = { ...b.pos };
    for (let i = 0; i < 60 * 8; i++) {
      if (i % 15 === 0) hit(w, b, 8);
      w.step();
      expect(distXZ(b.pos, start)).toBeLessThan(0.1);
    }
    expect(b.awareness()).toBe('alert');
    expect(w.events('enemyTelegraph')).toEqual([]);
    expect(b.hp()).toBe(B.hp - CAP);
  });

  it('hearing him', () => {
    const { w, b } = world();
    spend(w, b);
    w.player.stealth = () => ({ sneaking: false, hidden: false, noiseRadius: 100 });
    w.run(0.5);
    expect(distXZ(inner(b).lastKnown!, w.player.pos)).toBeLessThan(0.1); // he knows where the player is
    expect(distXZ(b.pos, w.player.pos)).toBeGreaterThan(AI.visionRangeAlert);
    expect(hit(w, b, 8)).toEqual(TURNED);
  });

  it('feeling him close behind, though his `seen` counts that', () => {
    const { w, b } = world();
    spend(w, b);
    put(w, ahead(b, -2));
    w.step(); // (a jump that far makes him search)
    const far = from(at(0, 0, 0)); // thrown before he closed in
    expect(hit(w, b, 8, far)).toEqual(TURNED);
    expect(b.awareness()).toBe('alert');
    w.step();
    expect(inner(b).seen).toBe(true);
    expect(hit(w, b, 8, far)).toEqual(TURNED);
  });

  it('being told of him', () => {
    const { w, b } = world();
    spend(w, b);
    alert(w, b);
    expect(hit(w, b, 8)).toEqual(TURNED);
  });
});

describe('sight gives it all back', () => {
  it('in his own update, though every throw lands unseen', () => {
    const { w, b } = world();
    spend(w, b);
    put(w, ahead(b, 10));
    w.step();
    put(w, at(0, 0, 0));
    expect(hit(w, b, 10)).toMatchObject({ applied: true, damage: 10 });
    expect(hit(w, b, 30)).toMatchObject({ applied: true, damage: CAP - 10 });
    expect(hit(w, b, 8)).toEqual(TURNED);
  });

  it('as a throw lands, though his last update did not see the player', () => {
    const { w, b } = world();
    spend(w, b);
    put(w, ahead(b, 10));
    expect(inner(b).seen).toBe(false);
    expect(hit(w, b, 8)).toMatchObject({ applied: true, damage: 8 });
    put(w, at(0, 0, 0));
    expect(hit(w, b, 48)).toMatchObject({ applied: true, damage: CAP });
    expect(hit(w, b, 8)).toEqual(TURNED);
  });

  it('but not a sighting he has since turned away from', () => {
    const { w, b } = world(10);
    expect(inner(b).seen).toBe(true);
    const yaw = b.yaw;
    const far = from(at(0, 0, -30));
    b.yaw = yaw + Math.PI;
    expect(hit(w, b, 30, far)).toMatchObject({ applied: true, damage: CAP });
    expect(hit(w, b, 8, far)).toEqual(TURNED);
    b.yaw = yaw;
    expect(hit(w, b, 30, far)).toMatchObject({ applied: true, damage: 30 }); // seen: in full from any distance
  });

  it('nor one through a wall, until the player steps out from behind it', () => {
    const { w, b } = world(10, flat([solid(-1, 0, 4, 1, 5, 5)]));
    const far = from(at(0, 0, -30));
    spend(w, b, far);
    put(w, at(6, 0, 0));
    expect(hit(w, b, 8, far)).toMatchObject({ applied: true, damage: 8 });
  });

  it('nor one of a phased player, in plain view of him', () => {
    const { w, b } = world();
    put(w, ahead(b, 10));
    w.player.stealth = () => ({ sneaking: false, hidden: true, noiseRadius: 0, phased: true, untargetable: true });
    spend(w, b, from(at(0, 0, 0)));
  });

  it('at the range he has as it lands: 22 m is out of an unaware one\'s sight and inside a roused one\'s', () => {
    const { w, b } = world(22);
    const far = from(at(0, 0, -30));
    expect(hit(w, b, 30, far)).toMatchObject({ applied: true, damage: CAP });
    expect(b.awareness()).toBe('alert');
    expect(hit(w, b, 30, far)).toMatchObject({ applied: true, damage: 30 });
  });
});

describe('everything else is as it was', () => {
  it('throws he sees coming are never capped', () => {
    const { w, b } = world(10);
    for (let i = 0; i < 6; i++) expect(hit(w, b, 8)).toMatchObject({ applied: true, damage: 8 });
    expect(hit(w, b, 48, fire)).toMatchObject({ applied: true, damage: 48 });
    expect(b.hp()).toBe(B.hp - 96);
    expect(w.events('deflect')).toEqual([]);
  });

  it('a sword he sees lands in full', () => {
    const { w, b } = world(10);
    put(w, ahead(b, 1.5));
    for (let i = 0; i < 4; i++) expect(hit(w, b, 12, { kind: 'swipe' })).toMatchObject({ applied: true, damage: 12 });
    expect(b.hp()).toBe(B.hp - 48);
  });

  it('unseen, a sword, a burn tick and another attacker\'s throw land in full, before and after it is spent, and spend none of it', () => {
    const { w, b } = world();
    alert(w, b); // (else the sword would be an ambush)
    const others = () => {
      expect(hit(w, b, 30, { kind: 'swipe' })).toMatchObject({ applied: true, damage: 30 });
      expect(hit(w, b, 3, { kind: 'fire', poiseDamage: 0 })).toMatchObject({ applied: true, damage: 3 });
      expect(hit(w, b, 30, { attackerId: 999 })).toMatchObject({ applied: true, damage: 30 });
    };
    others();
    spend(w, b);
    others();
    expect(hit(w, b, 8)).toEqual(TURNED);
    expect(b.hp()).toBe(B.hp - 2 * 63 - CAP);
  });
});

/** How far (radians) he is turned from `p`. */
const off = (b: BerserkerActor, p: Vec3): number => Math.abs(angleDiff(b.yaw, yawToward(b.pos, p)));
const begun = (b: BerserkerActor): number => b.stats.rush + b.stats.chop + b.stats.combo;

describe('he turns toward the release, and does no more', () => {
  it('from the first throw on, spent or not, whichever side the next one comes from; the place it struck counts for nothing', () => {
    const { w, b } = world();
    const start = { ...b.pos };
    for (let k = 0; k < 8; k++) {
      const side = k % 2 ? -1 : 1;
      const release = at(start.x + side * 30, 1, start.z);
      const pos = at(b.pos.x - side * B.radius, b.pos.y + 1.2, b.pos.z); // it strikes him on the other side
      const r = hit(w, b, 8, { ...from(release), pos });
      if (k < 3) expect(r).toMatchObject({ applied: true, damage: 8 });
      else expect(r).toEqual(TURNED);
      expect(off(b, release)).toBeGreaterThan(1);
      w.run(0.5);
      expect(off(b, release)).toBeLessThan(0.05);
      expect(inner(b).lastKnown).toBeNull();
    }
    w.run(12); // he looks round, calms down
    expect(b.awareness()).toBe('unaware');
    expect(distXZ(b.pos, start)).toBeLessThan(0.1);
    expect(off(b, at(0, 0, 0))).toBeLessThan(0.05); // as he stood at first
    expect(begun(b)).toBe(0);
  });

  it.each([
    ['stagger', { heavy: true }],
    ['hurt', { knockback: at(0, 0, 10) }],
  ] as const)('already in the flinch (%s)', (action, extra) => {
    const { w, b } = world();
    const release = at(30, 1, FAR);
    hit(w, b, 8, { ...from(release), ...extra });
    expect(b.debug().action).toBe(action);
    w.run(0.1);
    expect(b.debug().action).toBe(action);
    expect(off(b, release)).toBeLessThan(0.7);
    w.run(0.4);
    expect(off(b, release)).toBeLessThan(0.05);
  });

  it('what he knew of the player from before stays as old as it was, and takes him nowhere', () => {
    const { w, b } = world();
    const post = { ...b.pos };
    b.notice(w.ctx(), at(6, 0, FAR), 'boss');
    w.step();
    for (let i = 0; i < 60 * 60 && !(b.awareness() === 'unaware' && distXZ(b.pos, post) < 0.5); i++) w.step();
    expect(b.awareness()).toBe('unaware');
    w.run(1);
    const [known, time, attacks, start] = [{ ...inner(b).lastKnown! }, inner(b).lastKnownTime, begun(b), { ...b.pos }];
    expect(distXZ(known, start)).toBeGreaterThan(4);
    const release = at(-30, 1, FAR);
    hit(w, b, 8, from(release));
    for (let i = 0; i < 60 * 8; i++) {
      w.step();
      expect(distXZ(b.pos, start)).toBeLessThan(0.6); // (his own post is that near)
      if (i === 30) expect(off(b, release)).toBeLessThan(0.05);
    }
    expect(inner(b).lastKnown).toEqual(known);
    expect(inner(b).lastKnownTime).toBe(time);
    expect(begun(b)).toBe(attacks);
  });

  it('an attack under way at a player he had found for himself goes on', () => {
    const { w, b } = world(8);
    expect(b.debugStart(w.ctx(), 'rush')).toBe(true);
    w.player.stealth = () => ({ sneaking: false, hidden: true, noiseRadius: 0, phased: true, untargetable: true });
    expect(hit(w, b, 8, from(at(35, 1, 8)))).toMatchObject({ applied: true, damage: 8 });
    w.run(0.3);
    expect(b.debug()).toMatchObject({ action: 'tell', attack: 'rush' });
    expect(off(b, w.player.pos)).toBeLessThan(0.1);
  });

  it('turning so, he may really see the player: then he goes for him as ever', () => {
    const { w, b } = world();
    put(w, at(22, 0, FAR)); // (closed in since the throw; off to his side)
    w.step();
    expect(b.awareness()).toBe('unaware');
    spend(w, b, from(at(30, 1, FAR)));
    expect(inner(b).lastKnown).toBeNull();
    w.run(1);
    expect(distXZ(inner(b).lastKnown!, w.player.pos)).toBeLessThan(0.1);
    w.run(4);
    expect(distXZ(b.pos, w.player.pos)).toBeLessThan(15);
    expect(begun(b)).toBeGreaterThan(0);
  });
});

const vanish = (w: World): void => {
  w.player.stealth = () => ({ sneaking: false, hidden: true, noiseRadius: 0, phased: true, untargetable: true });
};
/** A shuriken of 8 released at `release`, struck at the middle of him. */
const farHit = (w: World, b: BerserkerActor, release: Vec3): HitResultEx =>
  deliverHit(w.ctx(), b, { ...makeHit(w.player, b, { kind: 'shuriken', damage: 8, knockback: 0 }), thrownFrom: release });

describe('a player he can still aim at comes before the release', () => {
  it.each([
    ['no throw', false],
    ['a far throw from well off to the side', true],
  ] as const)('one he saw a moment ago: %s', (_, thrown) => {
    const last = at(4, 0, 38);
    const release = at(-35, 1, 44);
    const w = setup([spawn(701, at(0, 0, 44))], last);
    const b = w.berserkers()[0];
    w.step();
    expect(inner(b).seen).toBe(true);
    b.notice(w.ctx(), last, 'boss');
    vanish(w);
    if (thrown) expect(farHit(w, b, release)).toMatchObject({ applied: true, damage: 8 });
    w.run(0.15);
    expect(inner(b).seen).toBe(false);
    expect(inner(b).sinceSeen).toBeLessThan(NINJA.trackGrace);
    expect(inner(b).target(w.ctx())).toEqual(last);
    expect(b.debug().action).toBe('none');
    expect(Math.abs(angleDiff(inner(b).wantYaw, yawToward(b.pos, last)))).toBeLessThan(0.05);
    expect(off(b, last)).toBeLessThan(0.05); // (he has turned there, too)
    expect(off(b, release)).toBeGreaterThan(2);
  });

  it('one in plain sight, walking, with the release behind him: 20 stands', () => {
    for (let k = 0; k < 20; k++) {
      const bearing = Math.PI + ((k % 7) - 3) * 0.12;
      const f = forwardFromYaw(bearing);
      const d = 7 + (k % 5);
      const w = setup([spawn(701, at(0, 0, 20))], at(f.x * d, 0, 20 + f.z * d));
      const b = w.berserkers()[0];
      w.step();
      expect(inner(b).seen).toBe(true);
      alert(w, b);
      w.run(0.1);
      expect(farHit(w, b, at(b.pos.x - f.x * 32, 1, b.pos.z - f.z * 32))).toMatchObject({ applied: true, damage: 8 });
      const side = k % 2 ? 0.02 : -0.02; // m a step, across his line
      for (let i = 0; i < 30; i++) {
        put(w, at(w.player.pos.x + f.z * side, w.player.pos.y, w.player.pos.z - f.x * side));
        w.step();
        expect(inner(b).seen, `stand ${k}, step ${i}`).toBe(true);
        expect(off(b, w.player.pos), `stand ${k}, step ${i}`).toBeLessThan(0.09); // 5 degrees
      }
    }
  });
});

describe('what his squad learns of it', () => {
  /** Two of one squad, and every place either of them or their squad is told of. */
  function pair(posts: Vec3[], playerAt = at(0, 0, 0)) {
    const w = setup(posts.map((p, k) => spawn(701 + k, p)), playerAt);
    w.step();
    const both = w.berserkers();
    const share = vi.spyOn(squadFor(w.sim.physics, 71), 'share');
    const told = both.map((b) => vi.spyOn(b, 'notice'));
    return { w, both, share, told };
  }
  const POSTS = [at(-3, 0, FAR), at(3, 0, FAR)];

  it('both struck from out of sight: each is roused and turns, neither names a place, attacks or leaves his post', () => {
    const { w, both, share, told } = pair(POSTS);
    const release = at(30, 1, FAR);
    for (const b of both) expect(farHit(w, b, release)).toMatchObject({ applied: true, damage: 8 });
    w.run(1.5);
    expect(share).not.toHaveBeenCalled();
    expect(w.events('enemyTelegraph')).toEqual([]);
    both.forEach((b, k) => {
      expect(told[k]).not.toHaveBeenCalled();
      expect(b.awareness()).toBe('alert');
      expect(off(b, release)).toBeLessThan(0.05);
      expect(inner(b).lastKnown).toBeNull();
      expect(begun(b)).toBe(0);
      expect(distXZ(b.pos, POSTS[k])).toBeLessThan(0.1);
    });
  });

  it('one struck: he alone is roused, and his partner does nothing: 20 stands', () => {
    for (let k = 0; k < 20; k++) {
      const x = ((k % 5) - 2) * 0.3;
      const posts = [at(x, 0, FAR), at(x + 3 + (k % 4) * 0.5, 0, FAR + ((k % 3) - 1) * 0.4)];
      const { w, both, share, told } = pair(posts);
      const [struck, other] = k % 2 ? [1, 0] : [0, 1];
      const angle = (k * 2 * Math.PI) / 20;
      const release = at(posts[struck].x + Math.sin(angle) * 32, 1, posts[struck].z + Math.cos(angle) * 32);
      expect(farHit(w, both[struck], release)).toMatchObject({ applied: true, damage: 8 });
      w.run(1.5);
      expect(both[struck].awareness(), `stand ${k}`).toBe('alert');
      expect(off(both[struck], release), `stand ${k}`).toBeLessThan(0.05);
      expect(share).not.toHaveBeenCalled();
      expect(told[other]).not.toHaveBeenCalled();
      expect(both[other].awareness(), `stand ${k}`).toBe('unaware');
      expect(begun(both[other])).toBe(0);
      expect(w.events('enemyTelegraph')).toEqual([]);
      expect(distXZ(both[other].pos, posts[other]), `stand ${k}`).toBeLessThan(0.5);
    }
  });

  it.each([
    ['a glimpse he could still aim at as he shouts is passed on', 0, true],
    ['an older one is not', 1, false],
  ] as const)('%s', (_, wait, passed) => {
    const { w, both, share, told } = pair(POSTS, at(0, 0, FAR - 10));
    expect(inner(both[0]).seen).toBe(true);
    const glimpsed = { ...inner(both[0]).lastKnown! };
    vanish(w);
    w.run(wait);
    expect(both.map((b) => b.awareness())).toEqual(['unaware', 'unaware']);
    farHit(w, both[0], at(-35, 1, FAR));
    w.run(NINJA.shoutDelay + 0.05);
    expect(both[0].awareness()).toBe('alert');
    expect(share.mock.calls.map((c) => c[0])).toEqual(passed ? [glimpsed] : []);
    expect(told[1].mock.calls.map((c) => [c[1], c[2]])).toEqual(passed ? [[glimpsed, 'group']] : []);
    expect(both[1].awareness()).toBe(passed ? 'alert' : 'unaware');
  });

  it('an ordinary hit is shouted as ever, with the place he learned from it', () => {
    const { w, both, share, told } = pair(POSTS);
    hit(w, both[0], 8, { thrownFrom: undefined });
    const learned = { ...inner(both[0]).lastKnown! };
    w.run(NINJA.shoutDelay + 0.05);
    expect(share.mock.calls.map((c) => c[0])).toEqual([learned]);
    expect(told[1].mock.calls.map((c) => [c[1], c[2]])).toEqual([[learned, 'group']]);
    expect(both[1].awareness()).toBe('alert');
    expect(inner(both[1]).lastKnown).toEqual(learned);
  });
});

/** The real player with a real kit, `z` m from him, at rest; every hit he is dealt and his answer. */
function realWorld(z: number) {
  const w = setup([spawn(701, at(0, 0, z))], at(0, 0, 0), flat(), { real: true, powers: ['berserk', 'fire'] });
  const b = w.berserkers()[0];
  w.run(0.5);
  expect(b.awareness()).toBe('unaware');
  const got: { hit: MechanicsHitInfo; res: HitResultEx }[] = [];
  const receive = b.receiveHit.bind(b);
  b.receiveHit = (h, ctx) => {
    const res = receive(h, ctx);
    got.push({ hit: h, res });
    return res;
  };
  return { w, b, got };
}
/** The camera just behind the player's chest, its middle on `q`. */
function aimAt(w: World, q: Vec3, pressed: Action[] = []): InputState {
  const c = chestOf(w.player);
  const u = norm3(sub3(q, c));
  const i = scriptedInput([], pressed, [], yawOf(u));
  i.cameraPos = { x: c.x - u.x * 0.5, y: c.y - u.y * 0.5, z: c.z - u.z * 0.5 };
  i.aimDir = u;
  i.cameraPitch = Math.asin(u.y);
  return i;
}
/** Press, and step until it leaves his hand: the point its `throw` event gives. */
function launch(w: World, q: Vec3, action: Action, kind: string): Vec3 {
  const mine = () => w.events('throw', (p) => p.ownerId === w.player.id && (p.kind ?? 'shuriken') === kind);
  const had = mine().length;
  w.step(aimAt(w, q, [action]));
  for (let i = 0; i < 60 && mine().length === had; i++) w.step(aimAt(w, q));
  expect(mine()).toHaveLength(had + 1);
  return { ...(mine()[had].p.pos as Vec3) };
}
const castFire = (w: World, b: BerserkerActor): Vec3 => launch(w, at(b.pos.x, chestOf(w.player).y, b.pos.z), 'ability2', 'fireBolt');
/** (aimed higher by its fall on the way) */
function throwOne(w: World, b: BerserkerActor): Vec3 {
  const c = chestOf(b);
  const t = Math.max(0, dist3(chestOf(w.player), c) / COMBAT.shurikenSpeed - COMBAT.shurikenFlatTime);
  return launch(w, { ...c, y: c.y + (COMBAT.shurikenGravity * t * t) / 2 }, 'throw', 'shuriken');
}

describe('the real things', () => {
  // the bolt flies 26 m from the chest: at 26.4 m it still meets his body; at 28 m it bursts in the air in front of him
  it.each([
    ['direct', 26.4],
    ['splash', 28],
  ] as const)("a level-one Fire bolt's %s hit from %s m names its release, and is turned aside once it is spent", (how, z) => {
    const { w, b, got } = realWorld(z);
    spend(w, b);
    got.length = 0;
    const hp = b.hp();
    const turned = w.events('deflect').length;
    const release = castFire(w, b);
    expect(dist3(eye(b), release)).toBeGreaterThan(AI.visionRangeAlert);
    expect(got).toHaveLength(0); // in flight
    w.player.pos.z -= 5;
    w.run(1.5);
    expect(distXZ(w.player.pos, release)).toBeGreaterThan(4);
    expect(got).toHaveLength(1);
    expect(got[0].hit).toMatchObject({ kind: 'fire', thrown: true, level: 1 });
    expect(got[0].hit.splash === true).toBe(how === 'splash');
    expect(got[0].hit.thrownFrom).toEqual(release);
    expect(got[0].res).toEqual(TURNED);
    expect(b.hp()).toBe(hp);
    expect(w.events('deflect').slice(turned).map((e) => [e.p.targetId, e.p.kind, e.p.guard])).toEqual([[701, 'fire', true]]);
  });

  it('a shuriken names its release too: it lands while there is budget, then is turned aside', () => {
    const { w, b, got } = realWorld(30);
    const first = throwOne(w, b);
    w.player.pos.x += 3;
    w.run(1.2);
    expect(got).toHaveLength(1);
    expect(got[0].hit.thrownFrom).toEqual(first);
    expect(got[0].res).toMatchObject({ applied: true, damage: COMBAT.shurikenDamage * COMBAT.shurikenSneakMul });
    hit(w, b, CAP);
    const hp = b.hp();
    got.length = 0;
    const second = throwOne(w, b);
    w.run(1.2);
    expect(got).toHaveLength(1);
    expect(got[0].hit.thrownFrom).toEqual(second);
    expect(got[0].res).toEqual(TURNED);
    expect(hp).toBe(B.hp - CAP);
    expect(b.hp()).toBe(hp);
  });

  it.each([
    ['all of it is spent', CAP, 0],
    ['4 of it are left', CAP - 4, 4],
  ] as const)('a shuriken still in the air as the player dies, when %s: capped as before, and it does not rouse him', (_, spent, left) => {
    const { w, b, got } = realWorld(30);
    hit(w, b, spent);
    got.length = 0;
    const release = throwOne(w, b);
    deliverHit(w.ctx(), w.player, makeHit({ id: 999, pos: at(0, 0, -1) }, w.player, { kind: 'enemySlash', damage: 99, knockback: 0 }));
    expect(w.player.alive()).toBe(false);
    expect(got).toHaveLength(0); // in flight
    w.step();
    expect(b.awareness()).toBe('unaware'); // the fight is over for him
    const changes = w.events('awareness').length;
    w.run(1.2);
    expect(got).toHaveLength(1);
    expect(got[0].hit.thrownFrom).toEqual(release);
    if (left === 0) expect(got[0].res).toEqual(TURNED);
    else expect(got[0].res).toMatchObject({ applied: true, damage: left });
    expect(hit(w, b, 8)).toEqual(TURNED); // his death gave nothing back
    w.run(2);
    expect(b.hp()).toBe(B.hp - CAP);
    expect(w.events('awareness')).toHaveLength(changes);
    expect(b.awareness()).toBe('unaware');
    expect(inner(b).lastKnown).toBeNull();
    expect(begun(b)).toBe(0);
  });
});
