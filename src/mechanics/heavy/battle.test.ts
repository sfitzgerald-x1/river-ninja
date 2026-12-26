// THE HEAVY SAMURAI IN A BATTLE (Level.battles): the edge of its ground, the shared turn, standing by, his leash. (The blue knight is the
// same class.) Real heavies and reds against the stub player, who is put on his spot before every step and stays whole. What anybody
// begins is read from the published telegraphs, where he stands from his position. The level check is not asked here (BATTLE_READY).
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Battle, type EnemySpawn, type InputState, type Level } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { angleDiff, box3, clamp, distXZ, type Vec3 } from '../../core/math';
import { NinjaActor, squadFor } from '../enemies';
import { Battles } from '../enemies/battle';
import { onGround, setActiveActGround, setArrivedInAct, setBattleAsleep, setBattleWon, standsBy } from '../shared/battle';
import { deliverHit, makeHit } from '../shared/damage';
import type { EnemyActor } from '../shared/enemy';
import { findAssassinationTarget, inPicture } from '../shared/perception';
import { yawToward } from '../shared/targeting';
import { HEAVY } from '../shared/tuning';
import { HeavyActor, KNIGHTS_HALL, type HeavyAttack } from './heavy';
import { at, flatLevel, setup, spawn } from './testkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const PI = Math.PI, G = 78;
/** The ground of most rows: he comes from z < 0. */
const GROUND = box3(-12, 0, 0, 12, 0, 24);
const heavy = (id: number, x: number, z: number, extra: Partial<EnemySpawn> = {}) => spawn(id, at(x, 0, z), PI, 'heavy', { groupId: G, ...extra });
const blade = (id: number, x: number, z: number, extra: Partial<EnemySpawn> = {}) => spawn(id, at(x, 0, z), PI, 'blade', { groupId: G, ...extra });
type Rules = Partial<Omit<Battle, 'groupId' | 'gap'>>;
const battle = (rules: Rules = { ground: [GROUND] }): Battle[] => [{ groupId: G, gap: 0.4, ...rules }];
const line = (row: string, text: string) => console.log(`[heavy battle] ${row}: ${text}`);

/** `runner`: the battle's own clock too (enemies/battle.ts). Rows about the edge alone do without: it would start over after 10 s outside. */
function build(enemies: EnemySpawn[], he: Vec3, battles?: Battle[], runner = false) {
  const level: Level = { ...flatLevel(), ...(battles ? { battles } : {}) };
  level.spawns = { ...level.spawns, enemies };
  const w = setup(enemies, he, level);
  const b = runner ? new Battles(level) : null;
  const f = {
    w, b, h: w.heavies, he: { ...he },
    step(input: InputState = emptyInput()): void {
      w.player.health.hp = w.player.health.max;
      Object.assign(w.player.pos, f.he);
      w.step(input);
      b?.step(w.ctx());
    },
    /** `each` may end it by returning true. */
    run(secs: number, each: () => boolean | void = () => {}): boolean {
      for (let i = 0; i < Math.round(secs * 60); i++) {
        f.step();
        if (each() === true) return true;
      }
      return false;
    },
    wake(): void {
      for (const e of w.enemies) e.notice(w.ctx(), { ...w.player.pos }, 'group');
      b?.step(w.ctx());
    },
    tells: (id?: number) => w.events('enemyTelegraph', (p) => id === undefined || p.enemyId === id),
    hits: (id: number) => w.events('hit', (p) => p.attackerId === id && p.targetId === w.player.id).length,
    swipe: (e: EnemyActor, damage = 10) => deliverHit(w.ctx(), e, makeHit(w.player, e, { kind: 'swipe', damage, knockback: 0 })),
  };
  f.step(); // (everybody is placed)
  return f;
}
type Fight = ReturnType<typeof build>;

it('knights’ hall: both on the alarm; optional second entry at 12 s or 90 HP lost, whichever is first', () => {
  const pair = (room = true) => {
    const f = build([heavy(3527, -3, 15, { groupId: 545 }), heavy(3528, 3, 15, { groupId: 545 })], at(0, 0, 3),
      [{ groupId: 545, room, ground: [box3(-8, 0, 0, 8, 0, 20)], gap: 0.4 }], true);
    f.wake();
    f.step();
    return f;
  };
  const initial = KNIGHTS_HALL.SECOND_ENTRY;
  try {
    KNIGHTS_HALL.SECOND_ENTRY = false;
    const both = pair();
    expect(both.h.map(h => h.awareness())).toEqual(['alert', 'alert']);
    expect(both.h.every(h => !h.holdsOff() && h.hp() === HEAVY.hp)).toBe(true);
    KNIGHTS_HALL.SECOND_ENTRY = true;
    expect(pair(false).h[1].holdsOff()).toBe(false);
    for (const damage of [false, true]) {
      const f = pair(), [first, second] = f.h;
      const start = { ...second.pos };
      first.health.hp -= 89;
      const ticks = damage ? 120 : 719;
      for (let i = 0; i < ticks; i++) {
        f.step();
        if (!second.holdsOff() || distXZ(second.pos, start) > 0.01) throw Error(`second left post at ${i + 1}`);
      }
      expect(f.tells(second.id)).toHaveLength(0);
      if (damage) first.health.hp--;
      f.step();
      expect(second.holdsOff()).toBe(false);
      expect(f.run(4, () => distXZ(second.pos, start) > 0.5)).toBe(true);
    }
    line('knights’ hall', `off: both alert at ${both.h.map(h => h.hp()).join('/')} HP; on: second held at 89 lost, released at 12.00s or 90 lost; 0 warnings while held`);
  } finally { KNIGHTS_HALL.SECOND_ENTRY = initial; }
});

describe('the open act, narrower than the battle', () => {
  function arena() {
    const ground = [box3(-4, 0, 0, 4, 0, 12)]; // the strip ends at x = 8; other acts extend farther
    const f = build([heavy(8001, 7, 6)], at(5, 0, 6), battle({ ground: [GROUND], strip: 4, acts: [{ keeper: 8001, ground }] }));
    setActiveActGround(f.w.sim.physics, G, ground);
    return { f, h: f.h[0], arrive: () => setArrivedInAct(f.w.sim.physics, G, new Set([8001])) };
  }

  it('a shove past the strip: no new warning, straight back to the strip first', () => {
    const { f, h, arrive } = arena();
    arrive();
    f.step();
    h.pos.x = 8.5;
    expect(h.debugStartAttack('thrust', f.w.ctx())).toBe(false);
    expect(f.run(1, () => h.pos.x <= 8)).toBe(true);
    expect(f.tells()).toHaveLength(0);
    expect(f.run(3, () => f.tells().length > 0)).toBe(true);
  });

  it('three metres beyond the strip without a legal post or remembered step: back within three seconds', () => {
    const { f, h, arrive } = arena();
    h.pos.x = 11;
    Object.assign(h, { arenaFoot: null, stand: null, post: { ...h.pos }, lastKnown: { ...h.pos } });
    arrive();
    const start = f.w.sim.time;
    expect(f.run(3, () => h.pos.x <= 8)).toBe(true);
    console.log('HEAVY return (s)', f.w.sim.time - start);
    expect(f.tells()).toHaveLength(0);
  });

  it('the player standing on the outer lip can still be hit as often as before arrival', () => {
    const fight = (arrived: boolean) => {
      const { f, h, arrive } = arena();
      f.he.x = 8;
      h.pos.x = 4;
      if (arrived) arrive();
      f.wake();
      let farthest = h.pos.x;
      f.run(30, () => { farthest = Math.max(farthest, h.pos.x); });
      return { warnings: f.tells(h.id).length, hits: f.hits(h.id), farthest };
    };
    const before = fight(false), after = fight(true);
    console.log('HEAVY strip', { before, after });
    expect(after.farthest).toBeLessThanOrEqual(8);
    expect(after.warnings).toBeGreaterThanOrEqual(Math.max(1, before.warnings));
    expect(after.hits).toBeGreaterThanOrEqual(Math.max(1, before.hits));
  });

  it('the same place is open on the way in; after arrival a retreat, thrust, leap and walking goal obey the strip', () => {
    const { f, h, arrive } = arena();
    const from = at(7.9, 0, 6), end = at(8.1, 0, 6);
    const allows = () => [
      (h as B).backOk(f.w.ctx(), { x: 1, z: 0 }, 0.2),
      (h as B).lungeOk(f.w.ctx(), from, end),
      !!(h as B).landOk(f.w.ctx(), end, 1, 0),
    ];
    Object.assign(h.pos, from);
    expect(allows()).toEqual([true, true, true]);
    arrive();
    expect(allows()).toEqual([false, false, false]);
    (h as B).moveTo(f.w.ctx(), at(10, 0, 6), 0.1);
    expect((h as B).moveGoal.x).toBeCloseTo(8, 2);
  });
});

// ------------------------------------------------------------------------------------------------------------------ a
describe('a. without a battle of his own', () => {
  /** 60 s of two heavies against a player who comes up, circles, rolls and strikes; every step and every event of it. */
  const hash = (battles?: Battle[]) => {
    const f = build([heavy(8001, -2, 8, { groupId: 1 }), heavy(8002, 2, 9, { groupId: 1 }), blade(7901, 50, 50, { groupId: 79, yaw: 0 })], at(0, 0, 0), battles);
    let h = 2166136261 >>> 0;
    const mix = (s: string) => {
      for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
    };
    for (const e of f.h) e.notice(f.w.ctx(), { ...f.w.player.pos }, 'group'); // (the red of the other group sleeps on)
    let read = 0;
    for (let k = 0; k < 3600; k++) {
      const p = f.w.player, t = k / 60, foe = f.h[Math.floor(t / 10) % 2], d = distXZ(p.pos, foe.pos), to = yawToward(p.pos, foe.pos);
      p.health.hp = p.health.max;
      // (up to him, then round him, in turns of 3 s; away again when he is too close)
      const yaw = d > 6 || (d > 2.4 && t % 6 < 3) ? to : d < 1.6 ? to + PI : to + PI / 2;
      f.w.step(scriptedInput(['forward'], k % 200 === 150 ? ['dodge'] : [], [], yaw));
      if (k % 23 === 0 && distXZ(p.pos, foe.pos) < 3) f.swipe(foe, 8);
      for (const e of f.h) {
        if (e.hp() < 60) e.health.hp = e.health.max;
        mix(`${e.pos.x},${e.pos.y},${e.pos.z},${e.yaw},${e.hp()},${e.awareness()};`);
      }
      for (; read < f.w.log.length; read++) mix(`${f.w.log[read].type}@${f.w.log[read].time}${JSON.stringify(f.w.log[read].p)}`);
    }
    return { hash: h.toString(16), tells: f.tells(8001).length + f.tells(8002).length, deflects: f.w.events('deflect').length };
  };
  it('he is the same step for step, with no battles in the level and with a battle of another group far away', () => {
    // (fails if anything new acts or draws a random number before it has looked whether the battle is his. The hash is for the owner: the
    // same row on the old heavy.ts must print the same one)
    const off = hash(), far = hash([{ groupId: 79, gap: 0.4, ground: [box3(42, 0, 42, 58, 0, 58)] }]);
    line('a', `no battle ${off.hash}, another's ${far.hash}; ${off.tells} attacks, ${off.deflects} deflects`);
    expect(off.tells, 'it was a fight').toBeGreaterThan(5);
    expect(off.deflects).toBeGreaterThan(0);
    expect(far).toEqual(off);
  }, 60_000);

  // (the reviewer) Close to that other battle, not far away. Its edge is between him and the player, and he is nobody's member: the player's hits reach
  // him over it, so nothing of this class's part may make him deaf there. The hash again is for the owner: the old heavy.ts must print it too.
  it("beside another group's battle of reds, the player just inside its edge: heavy is BATTLE_READY, so he keeps to the edge until the player steps out at 10 s", () => {
    const beside = (waits: boolean) => {
      const f = build([heavy(8001, 0, -2, { groupId: 1, yaw: 0, ...(waits ? { ambush: { at: at(0, 0, 1), radius: 1.5 } } : {}) }), blade(7901, 0, 23, { groupId: 79, yaw: 0 })], at(0, 0, 10), [{ groupId: 79, gap: 0.4, ground: [GROUND] }]), h = f.h[0];
      let v = 2166136261 >>> 0, read = 0, woke = NaN, warned = NaN;
      const mix = (s: string) => {
        for (let i = 0; i < s.length; i++) v = Math.imul(v ^ s.charCodeAt(i), 16777619) >>> 0;
      };
      f.he = at(0, 0, 1);
      for (let k = 0; k < 1200; k++) {
        const t = k / 60;
        // (he runs to and fro on the ground's first metres; now and then he throws, and once he steps out and in again)
        f.he.x = Math.sin(t * 2) * 1.2;
        f.he.z = t > 10 && t < 12 ? -0.6 : 1;
        f.step(scriptedInput(['forward'], [], [], Math.cos(t * 2) > 0 ? PI / 2 : -PI / 2));
        if (k === 300) deliverHit(f.w.ctx(), h, makeHit(f.w.player, h, { kind: 'shuriken', damage: 6, knockback: 0 }));
        if (Number.isNaN(woke) && h.awareness() === 'alert') woke = t;
        if (Number.isNaN(warned) && f.tells(8001).length) warned = t;
        mix(`${h.pos.x},${h.pos.y},${h.pos.z},${h.yaw},${h.hp()},${h.awareness()};`);
        for (; read < f.w.log.length; read++) if (![f.w.log[read].p?.enemyId, f.w.log[read].p?.actorId].includes(7901)) mix(`${f.w.log[read].type}@${f.w.log[read].time}${JSON.stringify(f.w.log[read].p)}`);
      }
      return { hash: v.toString(16), woke, warned, tells: f.tells(8001).length, hurt: h.hp() < h.health.max };
    };
    const waiting = beside(true), guard = beside(false);
    line('a2', `beside another's edge: lying in wait ${waiting.hash}, on guard ${guard.hash}; alert after ${waiting.woke.toFixed(2)} / ${guard.woke.toFixed(2)} s, first warning after ${waiting.warned.toFixed(2)} / ${guard.warned.toFixed(2)} s, ${waiting.tells} / ${guard.tells} attacks`);
    for (const r of [waiting, guard]) {
      expect(r.woke, 'stays unaware across the edge until the player steps out at 10 s').toBeGreaterThanOrEqual(10);
      expect(r.warned, 'warns once the player steps out').toBeGreaterThanOrEqual(10);
      expect(r.warned, 'warns promptly after step-out').toBeLessThan(12);
      expect(r.tells).toBeGreaterThanOrEqual(1);
      expect(r.hurt, '5 s shuriken across the edge is turned').toBe(false);
    }
  }, 60_000);
});

// ------------------------------------------------------------------------------------------------------------------ b
describe('b. the player outside the edge', () => {
  /** He runs to and fro along z = `z` for `secs`; when the heavy was first not unaware (s), NaN: never. */
  const pass = (f: Fight, z: number, secs: number) => {
    let when = NaN;
    f.he.z = z;
    for (let k = 0; k < secs * 60 && Number.isNaN(when); k++) {
      f.he.x = clamp(f.w.player.pos.x, -3, 3);
      f.step(scriptedInput(['forward'], [], [], Math.floor(k / 40) % 2 ? PI / 2 : -PI / 2));
      if (f.h[0].awareness() !== 'unaware') when = (k + 1) / 60;
    }
    return when;
  };
  it('running in full view, and running behind his back: never noticed in 10 s; one step inside: noticed as ever', () => {
    // (seen: fails without edgeBetween in canSee, which is shared; heard: fails without it at `heard`. The control is the same run without a battle)
    const out: string[] = [];
    for (const [name, z, yaw] of [['seen', 8, PI], ['heard', 4, 0]] as const) {
      const mk = (battles?: Battle[]) => build([heavy(8001, 0, z, { yaw })], at(0, 0, -1), battles);
      const control = pass(mk(), -1, 10), f = mk(battle());
      const never = pass(f, -1, 10);
      expect(control, `${name}: the control notices him`).toBeLessThan(4);
      expect(never, name).toBeNaN();
      expect((f.h[0] as B).meter, name).toBe(0);
      const inside = pass(f, 0.3, 4);
      expect(inside, `${name}: inside`).toBeLessThan(4);
      out.push(`${name}: outside never, inside after ${inside.toFixed(2)} s, without a battle ${control.toFixed(2)} s`);
    }
    line('b', out.join('; '));
  });
});

// ------------------------------------------------------------------------------------------------------------------ c
describe('c. he steps out as an attack would begin, or just after its warning', () => {
  const KIND: Record<HeavyAttack, string> = { cleave: 'slam', sweep: 'sweep', thrust: 'thrust', shove: 'slash' };
  /** The player 0.2 m inside the edge, the heavy before him. From step `out` on he is 0.2 m outside it; `won`: the battle is won in that step,
   *  so the same step out crosses no edge. `boxed`: a spawn with a guardBox keeps his own leash, so only startAttack's own question is left. */
  const duel = (id: number, a: HeavyAttack, boxed: boolean, steps: number, out = Infinity, won = false) => {
    const f = build([heavy(id, 0, a === 'thrust' ? 5.2 : 2.2, boxed ? { guardBox: GROUND } : {})], at(0, 0, 0.2), battle());
    f.wake();
    let first = -1;
    for (let k = 0; k < steps; k++) {
      if (k === out) {
        f.he = at(0, 0, -0.2);
        if (won) setBattleWon(f.w.sim.physics, G, true);
      }
      if (a === 'shove' && (k === 2 || k === 3)) f.swipe(f.h[0]); // (two on his closed front: he owes the pommel)
      f.step();
      if (first < 0 && f.tells(id).length) first = k;
    }
    return { first, kind: f.tells(id)[0]?.p.kind as string | undefined, tells: f.tells(id).length, hits: f.hits(id) };
  };
  it.each(['cleave', 'sweep', 'thrust', 'shove'] as const)('%s: it does not begin across the edge; once warned of it lands as it would', (a) => {
    // (fails without edgeBetween in startAttack: he goes on knowing where the player is for trackGrace. The first control shows that this
    // very step out would not have stopped it; the second is the blow without an edge)
    let runs = 0, landed = 0;
    for (const boxed of [false, true]) {
      let mine = 0;
      for (let id = 8001; id < 8041 && mine < 3; id++) {
        const plain = duel(id, a, boxed, 90);
        if (plain.first < 0 || plain.kind !== KIND[a]) continue; // (cleave or sweep is his own draw)
        mine++;
        const k = plain.first, why = `${id}, ${boxed ? 'with a guardBox' : 'plain'}`;
        expect(duel(id, a, boxed, k + 60, k).tells, `${why}: just before`).toBe(0);
        expect(duel(id, a, boxed, k + 1, k, true), `${why}: the control begins it`).toMatchObject({ first: k, kind: KIND[a] });
        const after = duel(id, a, boxed, k + 90, k + 1), free = duel(id, a, boxed, k + 90, k + 1, true);
        expect(after.hits, `${why}: just after`).toBe(free.hits);
        landed += after.hits;
      }
      expect(mine, `${a} came up`).toBeGreaterThan(0);
      runs += mine;
    }
    line('c', `${a}: ${runs} runs, none begun across the edge, ${landed} landed after the step out`);
    expect(landed, 'one warned of does land').toBeGreaterThan(0);
  }, 60_000);
});

// ------------------------------------------------------------------------------------------------------------------ d
describe('d. lured to the edge', () => {
  const SQUARE = box3(-8, 0, 0, 8, 0, 16);
  /** For 40 s the player runs past him to the edge and back, along one of 8 lines; at every thrust he goes on out over it, 3 m, for a second. */
  const lure = (k: number, won: boolean) => {
    const a = (k * PI) / 4, fx = Math.sin(a), fz = Math.cos(a), far = 8 / Math.max(Math.abs(fx), Math.abs(fz)) - 0.3;
    const spot = (r: number) => at(fx * r, 0, 8 + fz * r);
    const f = build([heavy(8001 + k, 0, 8)], spot(2.5), battle({ ground: [SQUARE] })), h = f.h[0];
    if (won) setBattleWon(f.w.sim.physics, G, true);
    f.wake();
    const thrusts = () => f.tells().filter((e) => e.p.kind === 'thrust').length;
    let r = 2.5, goal = far, wait = 0, out = 0, seen = 0, off = 0, near = Infinity;
    f.run(40, () => {
      if (!onGround([SQUARE], h.pos.x, h.pos.z)) off++;
      near = Math.min(near, 8 - Math.max(Math.abs(h.pos.x), Math.abs(h.pos.z - 8)));
      if (thrusts() > seen) {
        seen = thrusts();
        if (goal > 0) out = 60;
      }
      if (out > 0) {
        out--;
        r = Math.min(far + 3, r + 8 / 60);
      } else if (Math.abs(goal - r) > 0.11) r += Math.sign(goal - r) * 0.1;
      else if (++wait > 90) [goal, wait] = [goal > 0 ? -3 : far, 0];
      f.he = spot(r);
    });
    return { off, near, thrusts: seen };
  };
  it('8 angles, 40 s each: his feet never leave the ground, lunges included', () => {
    // (fails without the edge in `supported` and in the lunge: the control, the same with the battle won, leaves it)
    const on = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => lure(k, false)), free = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => lure(k, true));
    const sum = (q: typeof on, key: 'off' | 'thrusts') => q.reduce((s, v) => s + v[key], 0);
    line('d', `steps outside ${sum(on, 'off')} (won: ${sum(free, 'off')}); thrusts ${sum(on, 'thrusts')} (${sum(free, 'thrusts')}); nearest to the edge ${JSON.stringify(on.map((v) => +v.near.toFixed(2)))}`);
    expect(sum(on, 'thrusts'), 'he did lunge').toBeGreaterThan(0);
    expect(sum(free, 'off'), 'the control goes over it').toBeGreaterThan(0);
    on.forEach((v, k) => expect(v.off, `angle ${k * 45}`).toBe(0));
  }, 120_000);
});

// ------------------------------------------------------------------------------------------------------------------ e
describe('e. two heavies and a red in one battle', () => {
  it.each([['the turn alone', {}], ['two places within 6 m', { pressing: { max: 2, within: 6 } }], ['a battle without a ground', { ground: undefined }]] as [string, Rules][])('%s: one attack at a time, and each of the three begins at least one in 60 s', (name, more) => {
    // (fails without myTurn: two at once; without settleTurn: `overran`; if a refused ask cost him something: one of them never begins)
    const f = build([heavy(8001, -4, 11), heavy(8002, 4, 11), blade(7801, 0, 13)], at(0, 0, 5), battle({ ground: [GROUND], ...more }), true);
    const thrownBy = new Map<number, number>();
    f.w.sim.events.on('throw', (e) => void thrownBy.set(e.projectileId, e.ownerId));
    /** In a warning or a strike, or a shuriken of its own still on its way to him. */
    const live = (e: EnemyActor) => {
      const action: string = e instanceof HeavyActor || e instanceof NinjaActor ? e.debug().action : 'none';
      if (['windup', 'active', 'strike', 'throwWindup'].includes(action)) return true;
      return f.w.sim.projectiles.some((q) => {
        const v = q.view(), p = f.w.player.pos;
        return thrownBy.get(q.id) === e.id && q.alive() && !v.stuck && (p.x - v.pos.x) * v.vel.x + (p.z - v.pos.z) * v.vel.z > 0;
      });
    };
    f.wake();
    let most = 0;
    f.run(60, () => void (most = Math.max(most, f.w.enemies.filter(live).length)));
    const tells = f.w.enemies.map((e) => f.tells(e.id).length), stats = squadFor(f.w.sim.physics, G).turn!.stats;
    line('e', `${name}: at most ${most} at once, begun ${JSON.stringify(tells)}, ${JSON.stringify(stats)}`);
    expect(most).toBe(1);
    expect(stats).toMatchObject({ overran: 0, clashes: 0 });
    for (const [i, n] of tells.entries()) expect(n, `${f.w.enemies[i].id}`).toBeGreaterThan(0);
  }, 60_000);
});

// ------------------------------------------------------------------------------------------------------------------ f
describe('f. standing by', () => {
  const S = 8003, post = at(0, 0, 16);
  const den = (rules: Rules = { ground: [GROUND] }) => {
    const f = build([blade(7801, -2, 9), blade(7802, 3, 10), heavy(S, post.x, post.z)], at(0, 0, 4), battle({ ...rules, standBy: [{ id: S, fallen: 1 }] }), true);
    f.wake();
    f.run(0.5);
    expect(standsBy(f.w.sim.physics, f.h[0])).toBe(true);
    return f;
  };
  /** s until he has left his post for the fight or begins something. */
  const joins = (f: Fight) => {
    const t0 = f.w.sim.time;
    f.run(3, () => distXZ(f.h[0].pos, post) > 0.6 || f.tells(S).length > 0);
    return f.w.sim.time - t0;
  };
  it.each([['on its ground', { ground: [GROUND] }], ['in a battle without one', {}]] as [string, Rules][])('%s, 20 s: at his post, guard up, turned to the player, nothing begun, no assassination', (where, rules) => {
    // (fails without keepPost: he walks up and asks for turns. The last line of it cannot fail for him: a major is never assassinated)
    const f = den(rules), h = f.h[0], t0 = f.w.sim.time;
    let away = 0, turned = 0, target = 0;
    f.run(20, () => {
      f.he.x = Math.sin((f.w.sim.time - t0) * 0.4) * 7;
      away = Math.max(away, distXZ(h.pos, post));
      turned = Math.max(turned, Math.abs(angleDiff(h.yaw, yawToward(h.pos, f.w.player.pos))));
      expect(h.guardLevel()).toBe('deflect');
      expect(h.awareness()).toBe('alert');
      if (h.canBeAssassinatedBy(f.w.player) || findAssassinationTarget(f.w.ctx(), f.w.player)?.target === h) target++;
    });
    line('f', `${where}, 20 s: ${away.toFixed(2)} m from his post, at most ${((turned * 180) / PI).toFixed(1)}° off the player, ${f.tells(S).length} attacks (the others ${f.tells().length})`);
    expect(away).toBeLessThanOrEqual(0.4);
    expect(turned).toBeLessThan(0.2);
    expect(target).toBe(0);
    expect(f.tells(S)).toEqual([]);
    expect(f.tells().length, 'the others fight').toBeGreaterThan(0);
  });
  it('struck from behind it costs him nothing and he joins within 1 s; let in by the runner, too', () => {
    // (fails if he went on keeping his post by a flag of his own instead of asking standsBy each step)
    const a = den(), h = a.h[0], hp = h.hp();
    Object.assign(a.w.player.pos, at(0, 0, post.z + 1.4));
    expect(a.swipe(h)).toMatchObject({ applied: false, damage: 0, deflected: true });
    expect(standsBy(a.w.sim.physics, h)).toBe(false);
    const struck = joins(a);
    expect(h.hp()).toBe(hp);
    const b = den();
    expect(b.swipe(b.w.enemies[0], 999).killed).toBe(true);
    const letIn = joins(b);
    line('f', `struck he joins after ${struck.toFixed(2)} s, let in after ${letIn.toFixed(2)} s`);
    expect(struck).toBeLessThanOrEqual(1);
    expect(letIn).toBeLessThanOrEqual(1);
    for (const f of [a, b]) expect(f.run(25, () => f.tells(S).length > 0), 'then he fights').toBe(true);
  });
});

// ------------------------------------------------------------------------------------------------------------------ g
describe('g. over the edge', () => {
  it('put outside it he walks straight back, and begins nothing on the way, the player within his reach: 8 places', () => {
    // (fails without comeIn: he stays out there at the player and cuts. The same question in startAttack is a second lock: this row does not
    // show it by itself)
    let slowest = 0;
    for (let k = 0; k < 8; k++) {
      const side = k % 2 ? 1 : -1, f = build([heavy(8001 + k, 0, 7)], at(0, 0, 3), battle()), h = f.h[0];
      f.wake();
      expect(f.run(20, () => f.tells().length > 0 && h.debug().action === 'none'), `run ${k}: he fights`).toBe(true);
      f.he = at(0, 0, 0.5);
      Object.assign(h.pos, at(side * (1.5 + k * 0.1), 0, -1 - k * 0.25));
      (h as B).cooldown = 0; // (he could begin at once)
      const n = f.tells().length, t0 = f.w.sim.time;
      let begun = 0;
      expect(f.run(4, () => {
        if (h.pos.z >= 0) return true;
        begun = f.tells().length - n;
      }), `run ${k}: he is back`).toBe(true);
      slowest = Math.max(slowest, f.w.sim.time - t0);
      expect(begun, `run ${k}`).toBe(0);
      expect(f.run(15, () => f.tells().length > n), `run ${k}: and fights on`).toBe(true);
    }
    line('g', `back on his ground after ${slowest.toFixed(2)} s at the latest, nothing begun outside`);
  });
});

// ------------------------------------------------------------------------------------------------------------------ h
describe('h. his leash', () => {
  it('the ground takes its place while the battle is on; won, it is his ordinary leash again', () => {
    // (the first half fails without heldGround: he stops 14 m from his post; the second if it were read once and kept)
    const post = at(0, 0, 4), f = build([heavy(8001, 0, post.z)], at(0, 0, 9), battle({ ground: [box3(-12, 0, 0, 12, 0, 55)] })), h = f.h[0];
    f.wake();
    let far = 0;
    f.run(30, () => {
      f.he.z = Math.min(40, f.he.z + 2.5 / 60);
      far = Math.max(far, distXZ(h.pos, post));
    });
    setBattleWon(f.w.sim.physics, G, true);
    f.run(35);
    let after = 0;
    f.run(10, () => void (after = Math.max(after, distXZ(h.pos, post))));
    line('h', `${far.toFixed(1)} m from his post in the battle; won, ${after.toFixed(1)} m at most`);
    expect(far).toBeGreaterThan(HEAVY.guardLeash + HEAVY.thrust.lunge + 1);
    expect(after).toBeLessThanOrEqual(HEAVY.guardLeash + 0.5);
  }, 60_000);
});

// ------------------------------------------------------------------------------------------------------------------ i
describe('i. lying in wait', () => {
  it('a player who passes through his circle outside the edge does not wake him; inside it, he rises', () => {
    // (fails without edgeBetween in `rises`: the control, the same walk with the battle won, wakes him at once)
    const walk = (won: boolean) => {
      const f = build([heavy(8001, 0, 4.5, { ambush: { at: at(0, 0, 2), radius: 10 } })], at(-5, 0, -30), battle()), h = f.h[0];
      if (won) setBattleWon(f.w.sim.physics, G, true);
      f.he = at(-5, 0, -1);
      const woke = f.run(4, () => {
        f.he.x = Math.min(5, f.he.x + 2.5 / 60);
        return h.awareness() !== 'unaware';
      });
      return { f, h, woke };
    };
    const { f, h, woke } = walk(false), control = walk(true).woke;
    expect(control, 'the control').toBe(true);
    expect(woke).toBe(false);
    expect((h as B).waiting).toBe(true);
    f.he = at(0, 0, 0.3);
    const rose = f.run(5 * FIXED_DT, () => h.awareness() === 'alert');
    line('i', `outside the edge he lies still (won: ${control ? 'he wakes' : 'he does not'}); inside he ${rose ? 'rises' : 'does not rise'}`);
    expect(rose).toBe(true);
  });
  it('his battle has no ground and is asleep: he lies still with the player in his circle; awake again, he rises', () => {
    // (fails if only an edge binds him: a battle without a ground sleeps too)
    const f = build([heavy(8001, 0, 4.5, { ambush: { at: at(0, 0, 2), radius: 3 } })], at(0, 0, -30), battle({})), h = f.h[0];
    setBattleAsleep(f.w.sim.physics, G, true);
    f.he = at(0, 0, 1);
    const early = f.run(4, () => h.awareness() !== 'unaware');
    setBattleAsleep(f.w.sim.physics, G, false);
    const rose = f.run(5 * FIXED_DT, () => h.awareness() === 'alert');
    line('i', `no ground, asleep: he ${early ? 'rises' : 'lies still'}; awake: he ${rose ? 'rises' : 'does not rise'}`);
    expect(early).toBe(false);
    expect(rose).toBe(true);
  });
});

// ------------------------------------------------------------------------------------------------------------------ j
describe('j. woken from standing by', () => {
  const S = 8003, post = at(0, 0, 16);
  /** Let in as another falls, or struck: s from then to his first warning, was he wholly in the picture as it opened, and the longest he then
   *  stood idle in 20 s (nothing begun, not 5 cm walked, not 5 degrees turned) with the player standing still. */
  const wake = (k: number, struck: boolean) => {
    const x = ((k * 7) % 11) - 5, f = build([blade(7801, -4, 9), blade(7802, 5, 10), heavy(S, post.x, post.z)], at(x, 0, 5), battle({ ground: [GROUND], standBy: [{ id: S, fallen: 1 }] }), true), h = f.h[0];
    let shown: boolean | null = null, first = NaN;
    f.wake();
    f.run(0.5 + (k % 5) * 0.3);
    f.w.sim.events.on('enemyTelegraph', (e) => {
      if (e.enemyId !== S || !Number.isNaN(first)) return;
      first = f.w.sim.time;
      shown = [0.15, 1.9].every((y) => inPicture(f.w.ctx(), { ...h.pos, y: h.pos.y + y }));
    });
    const t0 = f.w.sim.time;
    if (struck) f.swipe(h);
    else expect(f.swipe(f.w.enemies[0], 999).killed).toBe(true);
    let idle = 0, longest = 0, was = { ...h.pos }, yaw = h.yaw;
    f.run(20, () => {
      if (h.debug().action !== 'none' || distXZ(h.pos, was) > 0.05 || Math.abs(angleDiff(h.yaw, yaw)) > (5 * PI) / 180) (idle = 0), (was = { ...h.pos }), (yaw = h.yaw);
      else longest = Math.max(longest, (idle += FIXED_DT));
    });
    return { after: first - t0, shown, longest };
  };
  it('let in or struck, 20 runs: his first warning 0.5 s later or more and his whole figure in the picture; then never idle for more than 3 s', () => {
    // (fails without `fresh` in myTurn: struck at arm's length he answers at once. In this harness the picture is a cone round the way the
    // player looks, +z)
    const all = Array.from({ length: 20 }, (_, k) => wake(k, k % 2 === 1));
    line('j', `first warning ${Math.min(...all.map((q) => q.after)).toFixed(2)} to ${Math.max(...all.map((q) => q.after)).toFixed(2)} s after, in the picture ${all.filter((q) => q.shown).length} of 20, longest idle ${Math.max(...all.map((q) => q.longest)).toFixed(2)} s`);
    for (const [k, q] of all.entries()) {
      expect(q.after, `run ${k}`).toBeGreaterThanOrEqual(0.5 - 1e-6);
      expect(q.shown, `run ${k}`).toBe(true);
      expect(q.longest, `run ${k}`).toBeLessThanOrEqual(3);
    }
  }, 60_000);
});
