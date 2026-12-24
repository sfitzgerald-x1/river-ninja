// STRUCK FROM BEYOND HIS LEASH, HE COMES (shared/leashStretch.ts), as the heavy and the blue knight have it: the three worst places the
// Arena Audit found round the summer heavy, a blow from too far off, the 6 s and the way home, and what holds him all the same (his guard
// box, another group's fight, his battle's ground). Real heavies against the stub player, who is put on his spot before every step.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Battle, EnemySpawn, Level } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { onGround } from '../shared/battle';
import { deliverHit, makeHit, type HitResultEx, type MechanicsHitInfo } from '../shared/damage';
import { LEASH_STRETCH } from '../shared/leashStretch';
import { HEAVY } from '../shared/tuning';
import { HEAVY_AI, HEAVY_V2, STRETCH_OTHER_POSTS, type HeavyActor } from './heavy';
import { alertOn, at, flatLevel, setup, spawn } from './testkit';

const LEASH = HEAVY.guardLeash, FAR = LEASH * LEASH_STRETCH.factor;
const POST = at(0, 0, 0);

/** The first of `spawns` is the heavy; the others stand still where they are posted. */
function fight(spawns: EnemySpawn[], he: Vec3, base: Level = flatLevel(), battles?: Battle[]) {
  const level: Level = { ...base, spawns: { ...base.spawns, enemies: spawns }, ...(battles ? { battles } : {}) };
  const w = setup(spawns, he, level);
  for (const e of w.enemies.slice(1)) Object.assign(e, { update: () => {} });
  const h: HeavyActor = w.heavies[0], post: Vec3 = { ...spawns[0].pos };
  const f = {
    w, h, post,
    pin(): void {
      Object.assign(w.player.pos, he);
      Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
      w.player.health.hp = w.player.health.max;
    },
    out: () => distXZ(h.pos, post),
    /** m from him to the player's spot. */
    off: () => distXZ(h.pos, he),
    hit: (): MechanicsHitInfo => ({ ...makeHit(w.player, h, { kind: 'shuriken', damage: 10, knockback: 0 }), thrownFrom: { ...he } }),
    strike(): HitResultEx {
      f.pin();
      return deliverHit(w.ctx(), h, f.hit());
    },
    /** `every`: s between the player's blows, the first at once (absent: none). `each` gets the s run so far, and may end it by returning true. */
    run(secs: number, every?: number, each: (t: number) => boolean | void = () => {}): void {
      const n = Math.round(secs * 60), k = every === undefined ? Infinity : Math.round(every * 60);
      for (let i = 0; i < n; i++) {
        if (i % k === 0 && every !== undefined) f.strike();
        f.pin();
        w.step();
        if (each((i + 1) / 60) === true) return;
      }
    },
  };
  f.run(0.1); // (everybody is placed)
  return f;
}
const heavy = (extra: Partial<EnemySpawn> = {}, yaw = 0) => spawn(301, { ...POST }, yaw, 'heavy', extra);

// ------------------------------------------------------------------------------------------------------------------ the audit's places
describe('the summer heavy #2009, from the three worst places of the audit', () => {
  let level: Level, own: EnemySpawn;
  beforeAll(() => {
    level = buildJourney(1);
    own = level.spawns.enemies.find((e) => e.id === 2009)!;
  }, 120_000);

  /** He stands at his leash's end toward the striker, where the audit wore him down: the outermost free, level spot there. */
  function atTheEnd(he: Vec3) {
    const f = fight([own], he, level);
    const phys = f.w.sim.physics, yaw = Math.atan2(he.x - f.post.x, he.z - f.post.z);
    for (let r = LEASH - 0.5; r >= LEASH - 4; r -= 0.5)
      for (const turn of [0, 10, -10, 20, -20]) {
        const a = yaw + (turn * Math.PI) / 180, x = f.post.x + Math.sin(a) * r, z = f.post.z + Math.cos(a) * r;
        const y = phys.groundHeight(x, z, f.post.y + 1.5).y;
        if (!Number.isFinite(y) || Math.abs(y - f.post.y) > 2.5) continue;
        if (!phys.isFree(bodyBox({ pos: { x, y: y + 0.4, z }, radius: HEAVY.radius, height: HEAVY.height }))) continue;
        Object.assign(f.h.pos, { x, y: y + 0.01, z });
        f.h.yaw = a;
        return f;
      }
    throw new Error(`no free spot at the leash's end toward (${he.x}, ${he.z})`);
  }

  for (const [name, he, wall] of [
    ['the floor east of him', at(15.5, 23.85, 137), false],
    ['the floor west of him', at(-31.5, 22.73, 137), false],
    ['the wall', at(5.5, 29.9, 130.5), true],
  ] as const) {
    it(`${name}: struck every 2 s he is past his leash within 4 s, and closes`, () => {
      expect(own, 'spawn 2009 is in the level').toBeTruthy();
      expect(distXZ(own.pos, he)).toBeGreaterThan(LEASH);
      expect(distXZ(own.pos, he)).toBeLessThanOrEqual(FAR);
      const f = atTheEnd(he), from = f.off();
      let crossed = Infinity, near = from, far = 0;
      f.run(12, 2, (t) => {
        if (f.out() > LEASH + 0.1) crossed = Math.min(crossed, t);
        near = Math.min(near, f.off());
        far = Math.max(far, f.out());
        return !wall && near <= HEAVY.thrust.maxRange && f.w.events('enemyTelegraph', (p) => p.enemyId === f.h.id).length > 0;
      });
      console.log(`[heavy leash] ${name}: past ${LEASH} m after ${crossed.toFixed(2)} s; ${from.toFixed(1)} m from the striker, then ${near.toFixed(1)}; ${far.toFixed(1)} m out`);
      expect(crossed).toBeLessThanOrEqual(4);
      expect(far).toBeLessThanOrEqual(FAR + HEAVY.thrust.lunge);
      if (wall) expect(near).toBeLessThan(from - 0.5); // (as near as his footing lets him)
      else {
        expect(near).toBeLessThanOrEqual(HEAVY.thrust.maxRange);
        expect(f.w.events('enemyTelegraph', (p) => p.enemyId === f.h.id).length, 'he warns of a blow of his own').toBeGreaterThan(0);
      }
    });

    it(`${name}, control: not struck, he keeps to his leash`, () => {
      const f = atTheEnd(he);
      let far = 0;
      alertOn(f.w, f.h as never);
      f.run(8, undefined, () => void (far = Math.max(far, f.out())));
      expect(far).toBeLessThanOrEqual(LEASH + 1e-6);
      expect(f.w.events('enemyTelegraph', (p) => p.enemyId === f.h.id)).toHaveLength(0);
    });
  }
});

// ------------------------------------------------------------------------------------------------------------------ the rule on open floor
describe('the stretched leash', () => {
  it('struck in the back at his post by one he does not see, he turns and comes', () => {
    const f = fight([heavy({}, Math.PI)], at(0, 0, HEAVY.visionRangeAlert + 3));
    expect(f.h.awareness()).toBe('unaware');
    let crossed = Infinity;
    f.run(8, 2, (t) => {
      if (f.out() > LEASH) crossed = Math.min(crossed, t);
      return crossed < Infinity;
    });
    expect(crossed).toBeLessThanOrEqual(8);
  });

  it(`a blow from beyond 2×leash + reach costs him nothing, wakes nobody and stretches nothing; control: at the doubled leash's end, a player 1.5 m in front (past 2×leash) hurts him with blade and star and he answers`, () => {
    const REACH = HEAVY_V2.thrust.lunge + HEAVY_V2.thrust.cut.reach;
    const BEYOND = Math.ceil(FAR + REACH + 2);
    const f = fight([heavy()], at(0, 0, -BEYOND)); // (behind him, where no guard turns it)
    const r = f.strike();
    expect([r.applied, r.damage]).toEqual([false, 0]);
    expect(f.h.hp()).toBe(HEAVY.hp);
    expect(f.h.awareness()).toBe('unaware');
    let far = 0;
    f.run(5, 1, () => void (far = Math.max(far, f.out())));
    expect(far).toBeLessThan(0.1);
    expect(f.h.hp()).toBe(HEAVY.hp);

    // Control: heavy at doubled leash (FAR = 28 m), player 1.5 m in front of him (29.5 m > 28 m from post, within 28 + reach):
    // both blade and star cost him health, and he opens a warning to answer.
    const c = fight([heavy()], at(0, 0, FAR + 1.5));
    Object.assign(c.h.pos, at(0, 0, FAR));
    c.h.yaw = Math.PI; // back turned so his front guard doesn't deflect the test blows
    const hp0 = c.h.hp();
    const star = c.strike(10);
    expect(star.applied, 'star lands at 29.5 m').toBe(true);
    expect(c.h.hp(), 'star costs health').toBeLessThan(hp0);
    const hp1 = c.h.hp();
    const blade = deliverHit(c.w.ctx(), c.h as never, makeHit(c.w.player as never, c.h as never, { kind: 'swipe', damage: 12, heavy: true, knockback: 0 }));
    expect(blade.applied, 'blade lands at 29.5 m').toBe(true);
    expect(c.h.hp(), 'blade costs health').toBeLessThan(hp1);
    let answered = false;
    c.run(4, undefined, () => {
      answered ||= !!c.h.view().telegraph;
      return answered;
    });
    expect(answered, 'he answers the player 1.5 m in front of him').toBe(true);
  });

  it(`${LEASH_STRETCH.after} s after the last blow his own leash holds again: he walks home, and heals nothing on the way`, () => {
    const f = fight([heavy()], at(0, 0, 20));
    f.h.health.hp = 100; // (wounded, so that any healing would show)
    let hp = 100, healed = false, far = 0;
    const watch = () => {
      healed ||= f.h.hp() > hp + 1e-9;
      hp = f.h.hp();
      far = Math.max(far, f.out());
    };
    f.run(6, 2, watch); // (blows at 0, 2 and 4 s)
    expect(far).toBeGreaterThan(LEASH + 1);
    f.run(28, undefined, watch);
    expect(f.out()).toBeLessThan(1);
    expect(healed).toBe(false);
    // and he stays there
    f.run(3, undefined, () => expect(f.out()).toBeLessThan(1));
  });

  it('put back to his post, he has his own leash again', () => {
    const f = fight([heavy()], at(0, 0, 20));
    f.run(1, 2);
    f.h.standDown(f.w.ctx(), { restore: true });
    alertOn(f.w, f.h as never);
    let far = 0;
    f.run(8, undefined, () => void (far = Math.max(far, f.out())));
    expect(far).toBeLessThanOrEqual(LEASH + 1e-6);
  });
});

// ------------------------------------------------------------------------------------------------------------------ what holds him all the same
describe("the captain's limits", () => {
  it('1. his guard box holds him; control: without it he is past his leash', () => {
    const box = box3(-8, -1, -8, 8, 5, 10), he = at(0, 0, 20);
    const f = fight([heavy({ guardBox: box })], he);
    let outside = 0, far = 0;
    f.run(10, 2, () => {
      if (!onGround([box], f.h.pos.x, f.h.pos.z)) outside++;
      far = Math.max(far, f.out());
    });
    expect(outside, 'steps outside his box').toBe(0);
    expect(far, 'he did come as far as it lets him').toBeGreaterThan(9);

    const c = fight([heavy()], he);
    let free = 0;
    c.run(10, 2, () => void (free = Math.max(free, c.out())));
    expect(free).toBeGreaterThan(LEASH + 1);
  });

  // `other`: where the other group is posted, 34 m off in the striker's line and 20 m off to the side
  for (const other of [at(0, 0, 34), at(12, 0, 16)]) {
    it(`2. another group posted ${Math.hypot(other.x, other.z).toFixed(0)} m off: beyond his own leash he takes no step nearer to it inside ${STRETCH_OTHER_POSTS} m`, () => {
      const he = at(0, 0, 22), stranger = spawn(302, other, 0, 'blade', { groupId: 2 });
      const f = fight([heavy(), stranger], he);
      let nearer = 0, far = 0, was = distXZ(f.h.pos, other);
      f.run(10, 2, () => {
        const d = distXZ(f.h.pos, other);
        if (f.out() > LEASH && d < STRETCH_OTHER_POSTS && d < was - 1e-6) nearer++;
        was = d;
        far = Math.max(far, f.out());
      });
      expect(nearer, 'steps nearer to their post').toBe(0);
      expect(far, 'he did come').toBeGreaterThan(LEASH - 1);
      expect(f.off(), 'he does not reach the striker').toBeGreaterThan(HEAVY_AI.engageDistance + 1);
    });
  }

  it('2, controls: with no other group, and with one that is dead, he reaches the striker 22 m from his post', () => {
    const he = at(0, 0, 22);
    for (const dead of [false, true]) {
      const f = fight([heavy(), ...(dead ? [spawn(302, at(0, 0, 34), 0, 'blade', { groupId: 2 })] : [])], he);
      for (const e of f.w.enemies.slice(1)) Object.assign(e, { alive: () => false });
      let near = Infinity;
      f.run(12, 2, () => void (near = Math.min(near, f.off())));
      expect(near, dead ? 'a dead group' : 'no group').toBeLessThanOrEqual(HEAVY_AI.closeRange + 0.4);
    }
  });

  it("a battle's member keeps to its ground, and his leash is not asked", () => {
    const G = 78, ground = box3(-10, 0, -10, 10, 0, 12);
    const f = fight([heavy({ groupId: G }, Math.PI)], at(0, 0, 20), flatLevel(), [{ groupId: G, gap: 0.4, ground: [ground] }]);
    let outside = 0;
    const watch = () => void (onGround([ground], f.h.pos.x, f.h.pos.z) || outside++);
    // the shared delivery turns a blow from outside the ground
    expect(f.strike().applied).toBe(false);
    f.run(4, 1, watch);
    // and one that reaches him all the same is taken by the battle's rule, from beyond any leash too: nothing is stretched by it
    const hp = f.h.hp();
    const hit = { ...f.hit(), thrownFrom: at(0, 0, 40) };
    Object.assign(f.w.player.pos, at(0, 0, 40));
    f.h.yaw = Math.PI; // (his back to it)
    expect(f.h.receiveHit(hit, f.w.ctx()).applied).toBe(true);
    expect(f.h.hp()).toBeLessThan(hp);
    for (let i = 0; i < 4; i++) {
      f.pin();
      f.h.receiveHit(f.hit(), f.w.ctx());
      f.run(2, undefined, watch);
    }
    expect(outside, 'steps off its ground').toBe(0);
  });
});
