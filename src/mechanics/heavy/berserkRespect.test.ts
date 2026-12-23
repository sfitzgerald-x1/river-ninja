// THE HEAVY SAMURAI (the blue knight is the same class) AND THE PLAYER'S BERSERK (shared/berserkRespect.ts): wary he walks backward with his
// guard to the player and begins nothing; once it has cost him more than half he plants himself and his front turns everything; his back stays
// open. Real heavies against the stub player, who is put on his spot before every step and stays whole. His class joins the list only after
// the count, so these rows put it there themselves, and take it off again.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FIXED_DT, type EnemySpawn, type HitKind, type Level } from '../../core/contract';
import { angleDiff, box3, distXZ, type Vec3 } from '../../core/math';
import { squadFor } from '../enemies';
import { BERSERK_RESPECT } from '../shared/berserkRespect';
import { deliverHit, makeHit } from '../shared/damage';
import { yawToward } from '../shared/targeting';
import { HEAVY } from '../shared/tuning';
import { SharedTurn } from '../shared/turn';
import { HEAVY_ATTACKS, HEAVY_BERSERK, HEAVY_GUARD, type HeavyActor } from './heavy';
import { at, flatLevel, setup, solid, spawn } from './testkit';

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const DT = FIXED_DT, PI = Math.PI, ID = 301, G = 78;
const LIST = BERSERK_RESPECT.classes as Set<string>;
let listed = false;
/** Put his class on the list, or take it off, for the rows of a describe; afterwards it is as it was. */
const onList = (on: boolean) => {
  beforeEach(() => {
    listed = LIST.has('heavy');
    if (on) LIST.add('heavy');
    else LIST.delete('heavy');
  });
  afterEach(() => {
    if (listed) LIST.add('heavy');
    else LIST.delete('heavy');
  });
};

interface Opts { post?: Vec3; yaw?: number; level?: Level; extra?: Partial<EnemySpawn>; others?: EnemySpawn[]; asleep?: boolean }
/** He at his post (the origin, facing +z), alert and free to strike at once; the player at `he`. `others`: posts in the level, nobody there. */
function rig(he: Vec3, o: Opts = {}) {
  const me = spawn(ID, o.post ?? at(0, 0, 0), o.yaw ?? 0, 'heavy', o.extra);
  const level = o.level ?? flatLevel();
  level.spawns = { ...level.spawns, enemies: [me, ...(o.others ?? [])] };
  const w = setup([me], he, level), h = w.heavies[0] as HeavyActor;
  let berserk = false;
  const view = w.player.view.bind(w.player);
  (w.player as Any).view = () => ({ ...view(), berserk });
  const f = {
    w, h, he: { ...he },
    rage: (on: boolean) => void (berserk = on),
    step() {
      w.player.health.hp = w.player.health.max;
      Object.assign(w.player.pos, f.he);
      w.step();
    },
    /** `each` may end it by returning true. */
    run(secs: number, each: () => boolean | void = () => {}): boolean {
      for (let i = 0; i < Math.round(secs / DT); i++) {
        f.step();
        if (each() === true) return true;
      }
      return false;
    },
    /** A blow of the player's from where he is put now. */
    hit(damage: number, x: { kind?: HitKind; heavy?: boolean; poise?: number } = {}) {
      Object.assign(w.player.pos, f.he);
      return deliverHit(w.ctx(), h, makeHit(w.player, h, { kind: x.kind ?? 'swipe', damage, knockback: 0, heavy: x.heavy, poiseDamage: x.poise ?? 0 }));
    },
    /** `r` m from him, `b` degrees off his facing. */
    round: (b: number, r: number): Vec3 => at(h.pos.x + Math.sin(h.yaw + (b * PI) / 180) * r, h.pos.y, h.pos.z + Math.cos(h.yaw + (b * PI) / 180) * r),
    tells: () => w.events('enemyTelegraph', (p) => p.enemyId === ID),
    state: (): string => (h as Any).respect.state(),
    cost: (): number => (h as Any).respect.cost(),
    /** Degrees between his facing and the player. */
    off: () => (Math.abs(angleDiff(h.yaw, yawToward(h.pos, f.he))) * 180) / PI,
    ready: () => void ((h as Any).cooldown = 0),
  };
  f.step(); // (he is placed)
  if (!o.asleep) {
    h.notice(w.ctx(), { ...f.he }, 'group');
    (h as Any).flourish = 0;
  }
  return f;
}
/** In Berserk, wary, and then struck from behind for more than half: away, the player 2 m in front of him again. */
function away() {
  const f = rig(at(0, 0, 2));
  f.rage(true);
  f.step();
  f.he = f.round(180, 1.6);
  f.hit(160); // (× 0.6: 96 of 180)
  f.he = f.round(0, 2);
  f.step();
  expect(f.state()).toBe('away');
  return f;
}

// ------------------------------------------------------------------------------------------------------------------ 1
describe('his class not on the list', () => {
  onList(false);
  /** 20 s in Berserk against a player who circles him and strikes. `cut`: with the rule cut out of him. */
  const fight = (cut: boolean) => {
    const f = rig(at(0, 0, 3));
    if (cut) (f.h as Any).respect = { step: () => 'none', state: () => 'none', took: () => {}, cost: () => 0 };
    f.rage(true);
    let v = 2166136261 >>> 0, k = 0, read = 0;
    const states = new Set<string>();
    const mix = (s: string) => {
      for (let i = 0; i < s.length; i++) v = Math.imul(v ^ s.charCodeAt(i), 16777619) >>> 0;
    };
    f.run(20, () => {
      k++;
      if (k % 23 === 0 && distXZ(f.h.pos, f.he) < 3) f.hit(8, { poise: 8, heavy: k % 3 === 0 });
      if (f.h.hp() < 60) f.h.health.hp = f.h.health.max;
      f.he = at(Math.sin(k * 0.012) * 2.4, 0, Math.cos(k * 0.012) * 2.4);
      states.add(f.state());
      mix(`${f.h.pos.x},${f.h.pos.y},${f.h.pos.z},${f.h.yaw},${f.h.hp()},${f.h.poise};`);
      for (; read < f.w.log.length; read++) mix(`${f.w.log[read].type}@${f.w.log[read].time}${JSON.stringify(f.w.log[read].p)}`);
    });
    return { hash: v.toString(16), tells: f.tells().length, states: [...states] };
  };
  it('20 s in Berserk are step for step those of a heavy without the rule, and he is none throughout', () => {
    const his = fight(false), without = fight(true);
    expect(his.tells, 'it was a fight').toBeGreaterThan(3);
    expect(his).toEqual(without);
    expect(his.states).toEqual(['none']);
  });
  it('the control: on the list the same 20 s are another fight', () => {
    const off = fight(false);
    LIST.add('heavy');
    const on = fight(false);
    expect(on.states).not.toContain('none');
    expect(on.hash).not.toBe(off.hash);
  });
});

// ------------------------------------------------------------------------------------------------------------------ 2
describe('wary: Berserk runs', () => {
  onList(true);
  it('he backs away with his face to the player, at a walk, begins nothing in 5 s, and stops at his leash', () => {
    const f = rig(at(0, 0, 4)), d0 = distXZ(f.h.pos, f.he);
    f.rage(true);
    let fast = 0, off = 0, walked = 0, far = 0, was = { ...f.h.pos };
    f.run(5, () => {
      expect(f.state()).toBe('wary');
      fast = Math.max(fast, distXZ(f.h.pos, was) / DT);
      off = Math.max(off, f.off());
      far = Math.max(far, distXZ(f.h.pos, at(0, 0, 0)));
      if (f.h.view().anim === 'walk') walked++;
      was = { ...f.h.pos };
    });
    expect(distXZ(f.h.pos, f.he)).toBeGreaterThan(d0 + 5);
    expect(fast).toBeLessThanOrEqual(HEAVY_BERSERK.speed + 1e-3);
    expect(fast).toBeLessThanOrEqual(BERSERK_RESPECT.giveGround);
    expect(walked * DT, 'a walk, not a slide').toBeGreaterThan(2);
    expect(off).toBeLessThan(5);
    expect(far).toBeLessThanOrEqual(HEAVY.guardLeash + 1e-3);
    expect(f.tells()).toHaveLength(0);
  });
  it('the control: without Berserk the same heavy attacks within 3 s', () => {
    const f = rig(at(0, 0, 4));
    expect(f.run(3, () => f.tells().length > 0)).toBe(true);
  });
  it('the player behind him as it begins: he turns first, and never walks with his back to him', () => {
    const f = rig(at(0, 0, 4), { yaw: PI });
    f.rage(true);
    f.run(3, () => {
      if (Math.hypot(f.h.vel.x, f.h.vel.z) > 0.3) expect(f.off()).toBeLessThanOrEqual(HEAVY_BERSERK.faceDeg + 1);
    });
    expect(f.off()).toBeLessThan(5);
    expect(f.h.pos.z).toBeLessThan(-2);
  });
  it("chased, the player's light cuts land on his front, armoured and without poise; without Berserk they are turned", () => {
    const f = rig(at(0, 0, 1.7));
    f.rage(true);
    f.step();
    const hp = f.h.hp(), poise = f.h.poise;
    const r = f.hit(10, { poise: 8 });
    expect(r.applied).toBe(true);
    expect(hp - f.h.hp()).toBeCloseTo(10 * HEAVY.damageTaken, 9);
    expect(f.h.poise).toBe(poise);
    expect(f.cost()).toBeCloseTo(6, 9);
    const q = rig(at(0, 0, 1.7));
    expect(q.hit(10, { poise: 8 })).toMatchObject({ applied: false, deflected: true });
  });
  it('one who does not know of him is none: the blow from hiding lands in full, and only then is he wary', () => {
    const blow = (berserk: boolean) => {
      const f = rig(at(0, 0, 1.6), { yaw: PI, asleep: true });
      f.rage(berserk);
      f.step();
      expect(f.h.awareness()).toBe('unaware');
      expect(f.state()).toBe('none');
      return { f, damage: f.hit(10).damage };
    };
    const rage = blow(true), plain = blow(false);
    expect(rage.damage).toBeGreaterThan(0);
    expect(rage.damage).toBe(plain.damage);
    rage.f.step();
    expect(rage.f.state()).toBe('wary');
    expect(rage.f.cost()).toBe(rage.damage);
  });
  it('an attack whose warning was open runs out, and nothing new opens', () => {
    const f = rig(at(0, 0, 2));
    expect(f.h.debugStartAttack('sweep', f.w.ctx())).toBe(true);
    f.run(0.1);
    f.rage(true);
    const did = new Set<string>();
    f.run(4, () => void did.add(f.h.debug().action));
    expect([...did]).toEqual(['windup', 'active', 'recover', 'none']);
    expect(f.tells()).toHaveLength(1);
    expect(distXZ(f.h.pos, f.he), 'then he backs away').toBeGreaterThan(3);
  });
  it('in a battle he asks for no turn while it runs, and the one he had is free once his strike is over', () => {
    const level: Level = { ...flatLevel(), battles: [{ groupId: G, gap: 0.4, ground: [box3(-12, 0, 0, 12, 0, 24)] }] };
    const f = rig(at(0, 0, 9), { level, post: at(0, 0, 12), yaw: PI, extra: { groupId: G } });
    const turn = new SharedTurn({ gap: 0.4 });
    squadFor(f.w.sim.physics, G).turn = turn;
    expect(f.run(10, () => turn.current() === ID), 'he fights').toBe(true);
    f.rage(true);
    const ask = vi.spyOn(turn, 'ask');
    f.run(5);
    expect(f.state()).toBe('wary');
    expect(ask).not.toHaveBeenCalled();
    expect(turn.current()).toBeNull();
    expect(f.tells()).toHaveLength(1);
    f.rage(false);
    f.he = at(0, 0, f.h.pos.z - 3);
    expect(f.run(5, () => f.tells().length > 1), 'afterwards he fights on').toBe(true);
  });
});

describe('wary: only on his own ground', () => {
  onList(true);
  /** 4 s of it, the player on the +z side of him: the farthest he came toward −z; then he stands and faces him. */
  const back = (o: Opts = {}, he = at(0, 0, 5)) => {
    const f = rig(he, o);
    f.rage(true);
    let z = Infinity;
    f.run(4, () => void (z = Math.min(z, f.h.pos.z)));
    expect(f.state()).toBe('wary');
    expect(f.off()).toBeLessThan(5);
    expect(f.tells()).toHaveLength(0);
    return { f, z };
  };
  const stands = (f: ReturnType<typeof rig>) => expect(Math.hypot(f.h.vel.x, f.h.vel.z)).toBeLessThan(0.05);
  it('the control: with nothing in his way he goes more than 10 m', () => {
    expect(back().z).toBeLessThan(-10);
  });
  it("not over the edge of his battle's ground", () => {
    const level: Level = { ...flatLevel(), battles: [{ groupId: G, gap: 0.4, ground: [box3(-12, 0, -3, 12, 0, 20)] }] };
    const { f, z } = back({ level, extra: { groupId: G } });
    expect(z).toBeGreaterThanOrEqual(-3);
    expect(z).toBeLessThan(-2.7);
    stands(f);
  });
  it('not out of his guard box', () => {
    const { f, z } = back({ extra: { guardBox: box3(-4, 0, -2, 4, 4, 8) } });
    expect(z).toBeGreaterThanOrEqual(-2);
    expect(z).toBeLessThan(-1.7);
    stands(f);
  });
  it('not over a drop', () => {
    const level = flatLevel([solid(box3(-6, 0, -4, 6, 3, 10))]);
    const { f, z } = back({ level, post: at(0, 3, 0) }, at(0, 3, 5));
    expect(f.h.pos.y).toBeGreaterThan(2.9);
    expect(z).toBeGreaterThanOrEqual(-4.01);
    expect(z).toBeLessThan(-3);
    stands(f);
  });
  it("not within 24 m of another group's post, and no nearer to one he is within 24 m of already", () => {
    const other = (z: number) => [spawn(401, at(0, 0, z), 0, 'blade', { groupId: 2 })];
    const far = back({ others: other(-30) });
    expect(far.z).toBeGreaterThanOrEqual(-6);
    expect(far.z).toBeLessThan(-5.7);
    stands(far.f);
    const near = back({ others: other(-20) });
    expect(near.z).toBeGreaterThan(-0.1);
    stands(near.f);
  });
  it('cornered against a wall he stands and faces him', () => {
    const { f, z } = back({ level: flatLevel([solid(box3(-12, 0, -4, 12, 6, -3))]) });
    expect(z).toBeGreaterThanOrEqual(-2.51);
    expect(z).toBeLessThan(-2);
    stands(f);
    expect(f.h.guardLevel()).toBe('deflect');
  });
});

// ------------------------------------------------------------------------------------------------------------------ 3
describe('away: it has cost him more than half', () => {
  onList(true);
  it('exactly half is not more than half; past it he is away until it ends, and stands where he is', () => {
    const f = rig(at(0, 0, 2));
    f.rage(true);
    f.step();
    f.he = f.round(180, 1.6);
    f.hit(150); // (× 0.6: 90 of 180)
    f.step();
    expect(f.state()).toBe('wary');
    f.hit(5);
    f.he = f.round(0, 2);
    f.step();
    expect(f.state()).toBe('away');
    const stood = { ...f.h.pos };
    f.run(3, () => expect(f.state()).toBe('away'));
    expect(distXZ(f.h.pos, stood)).toBeLessThan(0.1);
  });
  it('from the front everything is turned: no damage, no stagger, no riposte', () => {
    const f = away(), hp = f.h.hp();
    expect(f.h.guardLevel()).toBe('deflect');
    const blows: Parameters<typeof f.hit>[] = [
      [10, { poise: 8 }],
      [10, { poise: 8 }],
      [14, { heavy: true, poise: 16 }],
      [30, { kind: 'spin', heavy: true, poise: 55 }],
      [30, { kind: 'drop', heavy: true, poise: 30 }],
      [10, { kind: 'legSweep' }],
    ];
    for (const [damage, x] of blows) {
      f.he = f.round(0, 1.7);
      expect(f.hit(damage, x), x?.kind ?? 'swipe').toMatchObject({ applied: false, damage: 0, deflected: true });
      f.step();
      expect(f.h.debug().action).toBe('none');
    }
    f.run(2);
    expect(f.h.hp()).toBe(hp);
    expect(f.tells()).toHaveLength(0);
  });
  it('from behind and from the flank a blow lands, armoured as ever', () => {
    for (const b of [180, 90, -90]) {
      const f = away(), hp = f.h.hp();
      f.he = f.round(b, 1.6);
      expect(f.hit(10).applied, `${b} degrees`).toBe(true);
      expect(hp - f.h.hp(), `${b} degrees`).toBeCloseTo(10 * HEAVY.damageTaken, 9);
    }
  });
  it('he turns with him no faster than his own slow rate, and one who runs round him gets behind him', () => {
    const f = away(), c = { ...f.h.pos };
    let yaw = f.h.yaw, fast = 0, off = 0, a = yaw;
    f.run(2.2, () => {
      fast = Math.max(fast, Math.abs(angleDiff(yaw, f.h.yaw)) / DT);
      off = Math.max(off, f.off());
      yaw = f.h.yaw;
      a += (8.5 / 2) * DT; // (a run, 2 m from him)
      f.he = at(c.x + Math.sin(a) * 2, 0, c.z + Math.cos(a) * 2);
    });
    expect(fast).toBeLessThanOrEqual(HEAVY_GUARD.turnRate + 1e-6);
    expect(fast).toBeGreaterThan(HEAVY_GUARD.turnRate - 0.1);
    expect(off).toBeGreaterThan(HEAVY_GUARD.arcDeg + 45);
    expect(f.tells()).toHaveLength(0);
  });
});

// ------------------------------------------------------------------------------------------------------------------ 4
describe('it ends', () => {
  onList(true);
  it('he is none again, not healed; his next attack opens 0.5 s later or more, with its full warning', () => {
    const f = away(), hp = f.h.hp();
    f.run(1);
    f.he = f.round(0, 2);
    f.ready();
    f.rage(false);
    const end = f.w.sim.time;
    f.step();
    expect(f.state()).toBe('none');
    expect(f.run(4, () => f.tells().length > 0), 'he fights on').toBe(true);
    const tell = f.tells()[0], def = HEAVY_ATTACKS[f.h.debug().attack!];
    expect(tell.time - end).toBeGreaterThanOrEqual(HEAVY_BERSERK.after - 1e-6);
    expect(tell.p.duration).toBe(def.telegraph);
    let warned = 0;
    expect(f.run(2, () => {
      if (f.h.debug().action === 'active') return true;
      warned += DT;
    })).toBe(true);
    expect(warned).toBeGreaterThanOrEqual(def.telegraph - 2 * DT);
    expect(f.h.hp()).toBe(hp);
  });
  it('a second Berserk begins its count at nothing', () => {
    const f = away();
    f.rage(false);
    f.run(0.2);
    f.rage(true);
    f.step();
    expect(f.state()).toBe('wary');
    expect(f.cost()).toBe(0);
    f.he = f.round(180, 1.6);
    f.hit(20);
    f.step();
    expect(f.state()).toBe('wary');
    expect(f.cost()).toBeCloseTo(12, 9);
  });
});
