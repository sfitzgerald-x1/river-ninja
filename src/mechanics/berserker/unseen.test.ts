// THE BERSERKER: what throws from beyond his alerted sight may take from him while he cannot see the player (UNSEEN_THROW).
import { describe, expect, it, vi } from 'vitest';
import type { Level } from '../../core/contract';
import { boxCenter, dist3, distXZ, forwardFromYaw, type Vec3 } from '../../core/math';
import { squadFor } from '../enemies';
import { deliverHit, makeHit, type HitResultEx, type MechanicsHitInfo } from '../shared/damage';
import { UNSEEN_THROW } from '../shared/tuning';
import { BERSERKER as B, BERSERKER_AI as AI, type BerserkerActor } from './index';
import { alert, at, flat, setup, solid, spawn, type World } from './testkit';

const CAP = UNSEEN_THROW.cap;
const TURNED = { applied: false, damage: 0, killed: false, deflected: true };
/** His post in these tests: he faces -z, toward a player at 0, 0, who is far out of his sight. */
const FAR = 44;

interface Inner {
  seen: boolean;
  lastKnown: Vec3 | null;
}
const inner = (b: BerserkerActor): Inner => b as unknown as Inner;

function world(z = FAR, level: Level = flat()) {
  const w = setup([spawn(701, at(0, 0, z))], at(0, 0, 0), level);
  const b = w.berserkers()[0];
  w.step();
  expect(b.awareness()).toBe('unaware');
  return { w, b };
}
/** The player's hit on him through deliverHit, struck on the side of him that faces the player. */
function hit(w: World, b: BerserkerActor, damage: number, extra: Partial<MechanicsHitInfo> = {}): HitResultEx {
  const d = distXZ(w.player.pos, b.pos);
  const pos = at(b.pos.x + ((w.player.pos.x - b.pos.x) / d) * B.radius, b.pos.y + 1.2, b.pos.z + ((w.player.pos.z - b.pos.z) / d) * B.radius);
  return deliverHit(w.ctx(), b, { ...makeHit(w.player, b, { kind: 'shuriken', damage, knockback: 0, pos }), ...extra });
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

  it('to the release itself when the hit carries it, else to the middle of the player\'s body', () => {
    const { w, b } = world();
    const up = { ...ahead(b, -22), y: b.pos.y + 15 }; // his feet are inside the range there, his middle is past it
    put(w, up);
    expect(dist3(eye(b), up)).toBeLessThan(AI.visionRangeAlert);
    expect(dist3(eye(b), boxCenter(w.player.bounds()))).toBeGreaterThan(AI.visionRangeAlert);
    spend(w, b);
    expect(hit(w, b, 30, from(up))).toMatchObject({ applied: true, damage: 30 });
    expect(hit(w, b, 8)).toEqual(TURNED);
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
    expect(distXZ(inner(b).lastKnown!, b.pos)).toBeCloseTo(B.radius, 5); // where it struck
  });

  it('measured from the release: a thrower who has since run off is not capped', () => {
    const { w, b } = world();
    spend(w, b);
    expect(hit(w, b, 30, from(ahead(b, -12)))).toMatchObject({ applied: true, damage: 30 });
    expect(hit(w, b, 8)).toEqual(TURNED); // no release on the hit: from where he is
  });
});

describe('a throw turned aside', () => {
  it('rouses him toward where it struck and does nothing else to him; time and calming down give nothing back', () => {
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
    expect(distXZ(inner(b).lastKnown!, b.pos)).toBeCloseTo(B.radius, 5); // the place it struck, not the thrower's
    expect(b.debug().action).toBe(action);
    expect(b.vel).toEqual(vel);
    expect(b.health.flash01).toBe(0);
    expect(hurt).not.toHaveBeenCalled();
    expect(b.hp()).toBe(B.hp - CAP);
  });
});

describe('what is not sight gives nothing back', () => {
  it('a fight against the empty place where the throws land', () => {
    const { w, b } = world();
    for (let i = 0; i < 60 * 8; i++) {
      if (i % 15 === 0) hit(w, b, 8);
      w.step();
      expect(distXZ(b.pos, w.player.pos)).toBeGreaterThan(AI.visionRangeAlert);
    }
    expect(b.awareness()).toBe('alert');
    expect(w.events('enemyTelegraph').length).toBeGreaterThan(0);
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
