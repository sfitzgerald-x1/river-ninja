// THE BERSERKER IN A BATTLE (Level.battles): the shared turn, his place near the player, the edge of the ground, deep water, and one who
// stands by. Real berserkers, reds and player, who is put back on his spot every step and stays whole. What anybody begins is read from the
// published events, where he stands from his position.
// NOT THE DEN: the one who stands by here is SYNTHETIC, a second berserker in the ronin's place (the ronin's own part is not on this base),
// and the water is a plain slope, not the den's river.
import { describe, expect, it, vi } from 'vitest';
import { FIXED_DT, type Battle, type EnemySpawn, type InputState, type Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { angleDiff, box3, distXZ, type Vec3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { arena, flatLevel, solid } from '../archer/testkit';
import { NinjaActor, squadFor } from '../enemies';
import { Battles } from '../enemies/battle';
import { battleProblems, onGround, setBattleWon, standsBy } from '../shared/battle';
import { deliverHit, makeHit, type MechanicsHitInfo } from '../shared/damage';
import type { EnemyActor } from '../shared/enemy';
import { findAssassinationTarget, inPlayerView, isMajorEnemy } from '../shared/perception';
import { yawToward } from '../shared/targeting';
import { AMBUSH, MOVE } from '../shared/tuning';
import { SharedTurn } from '../shared/turn';
import { BERSERKER as B, BERSERKER_AI as AI, BerserkerActor, type BerserkerAttack } from './index';

/** Every search for a dry place, counted: the real helper behind a wrapper (nothing in the game counts). */
const searches = vi.hoisted(() => ({ n: 0 }));
vi.mock('../shared/water', async (importOriginal) => {
  const real = await importOriginal<typeof import('../shared/water')>();
  return { ...real, nearestDry: (...a: Parameters<typeof real.nearestDry>) => (searches.n++, real.nearestDry(...a)) };
});

const PI = Math.PI;
const G = 78;
const GAP = 0.4;
const BID = 7801;
const RED = 7802;
type Rules = Partial<Omit<Battle, 'gap'>>;
const P = (x: number, z: number, y = 0): Vec3 => ({ x, y, z });
const sp = (id: number, x: number, z: number, cls: 'berserker' | 'blade', extra: Partial<EnemySpawn> = {}): EnemySpawn => ({ id, kind: 'ninja', class: cls, pos: P(x, z), yaw: PI, groupId: G, ...extra });

function build(enemies: EnemySpawn[], rules: Rules | null, he: Vec3 = P(0, 0), base: Level = flatLevel()) {
  const level: Level = { ...base, ...(rules ? { battles: [{ groupId: G, gap: GAP, ...rules }] } : {}) };
  level.spawns = { ...level.spawns, enemies };
  const w = arena(enemies, he, { level });
  const health = (w.player as unknown as { health: { hp: number; max: number } }).health;
  const thrownBy = new Map<number, number>();
  w.sim.events.on('throw', (e) => void thrownBy.set(e.projectileId, e.ownerId));
  const f = {
    w, level, health, b: new Battles(level), he: { ...he }, whole: true,
    /** His camera: `back` m behind him, looking along `yaw` (null: at the first enemy). */
    view: { yaw: null as number | null, back: 4 },
    ber: w.enemies.filter((e): e is BerserkerActor => e instanceof BerserkerActor),
    turn: () => squadFor(w.sim.physics, G).turn!,
    tells: (id?: number, kind?: string) => w.events('enemyTelegraph', (p) => (id === undefined || p.enemyId === id) && (kind === undefined || p.kind === kind)).map((e) => e.time),
    step(): void {
      if (f.whole) health.hp = health.max;
      for (const n of w.blades) if (n.alive()) n.health.hp = n.health.max;
      if (w.player.alive()) Object.assign(w.player.pos, f.he);
      const p = w.player.pos, yaw = f.view.yaw ?? yawToward(p, w.enemies[0].pos), i: InputState = scriptedInput([], [], [], yaw);
      i.cameraPos = P(p.x - Math.sin(yaw) * f.view.back, p.z - Math.cos(yaw) * f.view.back, p.y + 2.2);
      i.fovY = PI / 3;
      i.aspect = 16 / 9;
      w.sim.step(i, FIXED_DT);
      f.b.step(w.sim.context(i, FIXED_DT));
    },
    run(secs: number, each: () => boolean | void = () => {}): boolean {
      for (let k = 0; k < Math.round(secs * 60); k++) {
        f.step();
        if (each() === true) return true;
      }
      return false;
    },
    /** In a warning or a strike (as published in the berserker's view), or a shuriken still on its way to the player. */
    live: (e: EnemyActor): boolean =>
      (e.alive() && (e instanceof NinjaActor ? (['windup', 'strike', 'throwWindup'] as string[]).includes(e.debug().action) : (['startup', 'active'] as string[]).includes(e.view().attackPhase ?? ''))) ||
      w.sim.projectiles.some((q) => {
        const v = q.view();
        return thrownBy.get(q.id) === e.id && q.alive() && !v.stuck && (w.player.pos.x - v.pos.x) * v.vel.x + (w.player.pos.z - v.pos.z) * v.vel.z > 0;
      }),
    hit: (e: EnemyActor, extra: Partial<MechanicsHitInfo> = {}) => deliverHit(w.ctx(), e, { ...makeHit(w.player, e, { kind: 'heavy', damage: 10, knockback: 3, heavy: true }), ...extra }),
    /** Tries `a` on every step for `secs`: did it begin? */
    tries: (b: BerserkerActor, a: BerserkerAttack, secs = 1): boolean => f.run(secs, () => b.debugStart(w.ctx(), a)),
  };
  f.step(); // (everybody is placed)
  return f;
}
type Fight = ReturnType<typeof build>;
/** `secs` of fighting: steps with two attacks at once, warnings begun too soon after another's end, steps on which the turn's holder is not the
 *  berserker who attacks, the lowest z of a berserker, the longest quiet (after 3 s), the longest wait, the longest time with more than `max` within 6 m. */
const watch = (f: Fight, secs: number, max = 9) => {
  const out = { two: 0, soon: 0, wrongHolder: 0, quiet: 0, waited: 0, crowd: 0, low: Infinity };
  let quiet = 0, crowd = 0, k = 0, before: number[] = [], ended = -Infinity;
  f.run(secs, () => {
    const now = f.w.sim.time - FIXED_DT, live = f.w.enemies.filter(f.live).map((e) => e.id);
    if (live.length > 1) out.two++;
    if (before.length && !live.length) ended = now;
    if (before.length && live.length && live[0] !== before[0]) out.soon++;
    if (!before.length && live.length && now < ended + GAP - FIXED_DT - 1e-6) out.soon++;
    before = live;
    quiet = live.length ? 0 : quiet + FIXED_DT;
    if (++k > 180) out.quiet = Math.max(out.quiet, quiet);
    crowd = f.w.enemies.filter((e) => e.alive() && distXZ(e.pos, f.w.player.pos) < 6 - 1e-6).length > max ? crowd + FIXED_DT : 0;
    out.crowd = Math.max(out.crowd, crowd);
    for (const b of f.ber) out.low = Math.min(out.low, b.pos.z);
    for (const b of f.ber) if (f.live(b) !== (f.turn().current() === b.id)) out.wrongHolder++;
    for (const e of f.w.enemies) out.waited = Math.max(out.waited, f.turn().waited(e.id, now));
  });
  return out;
};
const clean = (f: Fight, why = '') => expect(f.turn().stats, why).toMatchObject({ overran: 0, clashes: 0 });

describe('the berserker and the shared turn', () => {
  it('without a battle, and beside one of another group, no function of the turn is called, and the two fights are the same', () => {
    // (fails if a new line asks before it has looked whether there is a turn, or changes anything for who is in no battle)
    const names = Object.getOwnPropertyNames(SharedTurn.prototype).filter((n) => n !== 'constructor' && typeof Object.getOwnPropertyDescriptor(SharedTurn.prototype, n)?.value === 'function');
    const proto = SharedTurn.prototype as unknown as Record<string, (...a: unknown[]) => unknown>, own = names.map((n) => proto[n]);
    let calls = 0;
    names.forEach((n, k) => {
      proto[n] = function (this: unknown, ...a: unknown[]) {
        calls++;
        return own[k].apply(this, a);
      };
    });
    const fight = (rules: Rules | null, secs: number) => {
      const f = build([sp(BID, 0, 8, 'berserker'), sp(RED, 4, 9, 'blade')], rules);
      f.w.alertAll();
      const path: number[] = [];
      f.run(secs, () => void path.push(f.ber[0].pos.x, f.ber[0].pos.z, f.ber[0].yaw));
      return { path, log: JSON.stringify(f.w.log), tells: f.tells(BID).length };
    };
    try {
      const none = fight(null, 20), other = fight({ groupId: 5, ground: [box3(50, 0, 50, 60, 0, 60)] }, 20);
      expect(calls).toBe(0);
      expect(none.tells).toBeGreaterThan(3);
      expect(other.path).toEqual(none.path);
      expect(other.log).toBe(none.log);
      fight({}, 1);
      expect(calls).toBeGreaterThan(0);
    } finally {
      names.forEach((n, k) => (proto[n] = own[k]));
    }
  });
  it('alone in a battle he attacks as often as outside one', () => {
    // (fails if a refused ask costs him the 0.1 s: he would never ask on two steps running, and never get a turn)
    const count = (rules: Rules | null) => {
      let n = 0;
      for (let s = 0; s < 5; s++) {
        const f = build([sp(BID + s * 10, s - 2, 8, 'berserker')], rules);
        f.w.alertAll();
        f.run(60);
        n += f.tells().length;
      }
      return n;
    };
    const on = count({}), off = count(null);
    console.log(`TURN berserker alone: ${on} warnings in a battle, ${off} outside, 5 x 60 s`);
    expect(off).toBeGreaterThan(20);
    expect(Math.abs(on - off)).toBeLessThanOrEqual(off * 0.1);
  });
  it('beside a red: one warning at a time, the gap kept, both attack, nobody waits long, 5 seeds', () => {
    // (fails without the ask: the two overlap; without settleTurn: `overran`)
    for (let s = 0; s < 5; s++) {
      const f = build([sp(BID + s * 10, -2, 8, 'berserker'), sp(RED + s * 10, 3, 9, 'blade')], {});
      f.w.alertAll();
      const o = watch(f, 40), per = f.w.enemies.map((e) => f.tells(e.id).length * 1.5);
      console.log(`TURN berserker seed ${s}: ${JSON.stringify({ ...o, ...f.turn().stats, perMinute: per })}`);
      expect(o, `seed ${s}`).toMatchObject({ two: 0, soon: 0, wrongHolder: 0 });
      clean(f, `seed ${s}`);
      expect(Math.min(...per), `seed ${s}: both attack`).toBeGreaterThan(0);
      expect(o.waited, `seed ${s}`).toBeLessThanOrEqual(12);
      expect(o.quiet, `seed ${s}`).toBeLessThanOrEqual(3);
    }
  });
  it('while the turn is refused he keeps the attack he chose and draws no dice', () => {
    // (fails if `choose` runs again on every step: its dice move on)
    const OTHER = 9999, f = build([sp(BID, 0, 6, 'berserker')], {}), b = f.ber[0];
    const dice = b as unknown as { rng: { next(): number }; wanted: BerserkerAttack | null };
    f.w.alertAll();
    f.turn().begin(OTHER, f.w.sim.time, f.w.sim.time + 6); // (as if somebody's attack lasted 6 s)
    f.run(1);
    const first = dice.wanted, next = dice.rng.next.bind(dice.rng);
    let drawn = 0;
    dice.rng.next = () => (drawn++, next());
    expect(first).not.toBeNull();
    f.run(4, () => expect(dice.wanted).toBe(first));
    expect(drawn).toBe(0);
    expect(f.tells(BID)).toEqual([]);
    expect(b.debug().waiting).toBe(first !== 'combo');
    f.turn().end(OTHER, f.w.sim.time);
    expect(f.run(3, () => f.tells(BID).length > 0), 'then it begins').toBe(true);
    clean(f);
  });
  const ways: [string, 'tell' | 'strike', (f: Fight) => void][] = [
    ['staggered in his warning', 'tell', (f) => void f.hit(f.ber[0])],
    ['knocked down in his warning', 'tell', (f) => void f.hit(f.ber[0], { kind: 'legSweep' })],
    ['killed in his warning', 'tell', (f) => void f.hit(f.ber[0], { damage: 999 })],
    ['killed in his strike', 'strike', (f) => void f.hit(f.ber[0], { damage: 999 })],
    ['taken out of the game', 'tell', (f) => f.ber[0].retire(f.w.ctx())],
  ];
  it.each(ways)("%s: his turn is over in that very step, and the red's warning begins after the gap", (_name, when, act) => {
    // (fails without settleTurn: the turn stands until `latest`, and `overran` counts it)
    const f = build([sp(BID, 0, 7, 'berserker'), sp(RED, 4, 12, 'blade')], {}), b = f.ber[0];
    f.w.alertAll();
    expect(f.run(25, () => (when === 'tell' ? ['tell'] : ['rush', 'leap', 'swing']).includes(b.debug().action)), 'he attacks').toBe(true);
    expect(f.turn().current()).toBe(b.id);
    act(f);
    expect(f.turn().current(), 'the turn is over').toBeNull();
    const ended = f.w.sim.time;
    expect(f.run(8, () => (f.tells(RED).at(-1) ?? -1) >= ended), 'the red goes on').toBe(true);
    expect(f.tells(RED).at(-1)!).toBeGreaterThanOrEqual(ended + GAP - 1e-6);
    clean(f);
  });
  it.each(['rush', 'chop', 'combo'] as const)('%s: he holds the turn from its warning to its last hit, and not in his opening', (a) => {
    // (a combo is one turn, its second warning included; the rush also with a wall behind the player: the stun ends it)
    for (const wall of a === 'rush' ? [false, true] : [false]) {
      const f = build([sp(BID, 0, a === 'combo' ? 2 : 7, 'berserker')], {}, P(0, 0), flatLevel(wall ? [solid(box3(-4, 0, -3, 4, 5, -2))] : [])), b = f.ber[0];
      if (wall) f.view.back = 1.5; // (the camera on his side of the wall, as the game's is: in a battle no rush begins unseen)
      expect(f.tries(b, a), 'it begins').toBe(true);
      expect(f.run(4, () => {
        expect(f.turn().current() === b.id).toBe(b.attacking());
        return b.isOpen();
      }), 'it ends').toBe(true);
      expect(b.debug().action).toBe(wall ? 'stun' : 'recover');
      expect(f.turn().stats).toEqual({ turns: 1, overran: 0, clashes: 0 });
    }
  });
  it('the player gone 9 m off in one step, or dead: the warning is called off and the turn is free', () => {
    for (const dies of [false, true]) {
      const f = build([sp(BID, 0, 7, 'berserker')], {}), b = f.ber[0];
      expect(f.tries(b, 'rush')).toBe(true);
      f.run(0.2);
      if (dies) {
        f.whole = false;
        f.health.hp = 0;
        expect(f.w.player.alive()).toBe(false);
      } else f.he = P(0, -9);
      f.run(3 * FIXED_DT);
      expect(b.debug().action).toBe('none');
      expect(f.turn().current()).toBeNull();
      clean(f);
    }
  });
  it('one place within 6 m: never two there for longer than one needs to walk out, and both still attack', () => {
    // (fails without mayPress: he stands in the player's face beside the red, as the control shows)
    let without = 0;
    for (let s = 0; s < 3; s++) {
      const mk = (rules: Rules) => {
        const f = build([sp(BID + s * 10, -3, 8, 'berserker'), sp(RED + s * 10, 3, 8, 'blade')], rules);
        f.w.alertAll();
        return { f, o: watch(f, 30, 1) };
      };
      const { f, o } = mk({ pressing: { max: 1, within: 6 } });
      without = Math.max(without, mk({}).o.crowd);
      console.log(`PRESS berserker seed ${s}: ${JSON.stringify({ ...o, tells: f.w.enemies.map((e) => f.tells(e.id).length) })}`);
      expect(o.crowd, `seed ${s}`).toBeLessThanOrEqual(4); // (told to go he may first have to end his opening)
      expect(o.two).toBe(0);
      clean(f, `seed ${s}`);
      for (const e of f.w.enemies) expect(f.tells(e.id).length, `seed ${s}: ${e.id}`).toBeGreaterThan(0);
    }
    expect(without, 'without the limit').toBeGreaterThan(4);
  });
  it('an opening: nothing in the quiet, forced or not, the first turn is his, and he does not go round behind the player', () => {
    const f = build([sp(BID, 0, 8, 'berserker'), sp(RED, 4, 9, 'blade')], { opening: { quiet: 1.5, first: BID, alone: 5 } }), b = f.ber[0];
    f.w.alertAll();
    f.b.step(f.w.ctx());
    const t0 = f.w.sim.time;
    f.run(1.4, () => {
      expect(b.debugStart(f.w.ctx(), 'rush'), 'forced').toBe(false);
      expect(b.pos.z, 'on his own side').toBeGreaterThan(0);
    });
    f.run(5);
    expect(f.tells()[0]).toBeGreaterThanOrEqual(t0 + 1.5 - 1e-6);
    expect(f.tells()[0]).toBe(f.tells(BID)[0]);
  });
  it('struck from hiding before it has begun: that blow counts double, he lives, and it wakes the red beside him and starts the fight', () => {
    // (the ambush row of berserker.test.ts, its damage and its places, in a battle. The controls: once alert the same blow is an ordinary one,
    //  and without a battle the first one counts double too)
    const blow = { kind: 'swipe', damage: 10, knockback: P(0, 0), heavy: false } as const;
    const hidden = (rules: Rules | null) => {
      const f = build([sp(BID, 0, 3, 'berserker', { yaw: 0 }), sp(RED, 4, 14, 'blade', { yaw: 0 })], rules, P(0, 1.6)), red = f.w.enemies[1];
      f.run(1);
      expect([f.ber[0].awareness(), red.awareness()], 'nobody has noticed him').toEqual(['unaware', 'unaware']);
      expect(f.tells()).toEqual([]);
      return { f, b: f.ber[0], red };
    };
    const { f, b, red } = hidden({});
    expect(f.b.reports()[0].state).toBe('waiting');
    expect(f.turn().stats.turns).toBe(0);
    // no assassination, not from Phase either
    expect(isMajorEnemy(b)).toBe(true);
    const player = f.w.player as { stealth(): object }, stealth = player.stealth.bind(player);
    for (const phased of [false, true]) {
      player.stealth = () => ({ ...stealth(), phased });
      expect(b.canBeAssassinatedBy(f.w.player), `phased ${phased}`).toBe(false);
      expect(findAssassinationTarget(f.w.ctx(), f.w.player), `phased ${phased}`).toBeNull();
    }
    player.stealth = stealth;

    const t0 = f.w.sim.time;
    expect(f.hit(b, blow)).toMatchObject({ applied: true, killed: false, damage: 10 * AMBUSH.damageMul });
    expect(b.hp()).toBe(200 - 10 * AMBUSH.damageMul);
    expect([b.alive(), b.awareness(), red.awareness()]).toEqual([true, 'alert', 'unaware']);
    f.step();
    expect(f.b.reports()[0].state).toBe('fighting');
    expect(f.run(1, () => red.awareness() === 'alert'), 'his shout wakes the red').toBe(true);
    expect(f.w.events('awareness', (p) => p.enemyId === RED && p.level === 'alert')[0].p.reason).toBe('group');
    expect(f.run(20, () => f.tells(BID).length > 0 && f.tells(RED).length > 0), 'both warn').toBe(true);
    expect(f.tells()[0]).toBeGreaterThanOrEqual(t0);
    clean(f);

    const known = hidden({});
    known.f.w.alertAll();
    expect(known.f.hit(known.b, blow).damage, 'alert: an ordinary blow').toBe(10);
    const free = hidden(null);
    expect(free.f.hit(free.b, blow).damage, 'without a battle').toBe(10 * AMBUSH.damageMul);
  });
  it('the level check lets him into a battle with a ground, without changing his 200 HP; not into one without', () => {
    // (fails without the rule: a battle without a ground takes his 30 m pairing away and puts nothing in its place)
    const ground = [box3(-20, 0, -20, 20, 0, 20)], he = sp(BID, 0, 8, 'berserker'), red = sp(RED, 3, 9, 'blade'), other = sp(BID + 2, -3, 9, 'berserker', { groupId: G + 1 });
    const problems = (who: EnemySpawn[], rules: Rules) => battleProblems(build(who, rules).level);
    expect(build([he], { ground }).ber[0].hp()).toBe(200);
    for (const who of [[he], [he, red]]) {
      expect(problems(who, { ground })).toEqual([]);
      expect(problems(who, {})).toEqual([expect.stringMatching(/berserker but no ground.*30 m.*restored/)]);
      expect(problems(who, { ground: [] })).toContainEqual(expect.stringMatching(/berserker but no ground/));
    }
    expect(problems([red], {}), 'a red alone').toEqual([]);
    expect(problems([red, other], {}), 'a berserker who is no member').toEqual([]);
  });
});

describe('the edge of the ground', () => {
  const ground = [box3(-14, 0, 0, 14, 0, 40)];
  it('a close, visible, noisy player is neither seen nor heard across the edge', () => {
    for (const rules of [null, { ground }]) {
      const f = build([sp(BID, 0, 3, 'berserker')], rules, P(0, -1));
      const b = f.ber[0], sensed = b as unknown as { seen: boolean; heard: boolean };
      const player = f.w.player as { stealth(): object };
      const stealth = player.stealth.bind(player);
      player.stealth = () => ({ ...stealth(), noiseRadius: 12 });
      f.step();
      expect({ seen: sensed.seen, heard: sensed.heard }).toEqual({ seen: !rules, heard: !rules });
      b.notice(f.w.ctx(), f.w.player.pos, 'group');
      expect(b.awareness() === 'alert').toBe(!rules);
    }
  });
  it('the rush, 20 tries each: begun along the ground; not begun when the edge would cut it short, nor across the edge from either side', () => {
    // (fails without rushBarred: he runs at the edge; without edgeBetween in `allowed`: he winds up at a player he may not reach.
    //  The controls, the same places with no battle, show that it is the edge and nothing else that keeps him)
    const begun = { along: 0, toward: 0, out: 0, into: 0, towardFree: 0, outFree: 0, intoFree: 0 };
    for (let k = 0; k < 20; k++) {
      const x = (k % 5) * 2 - 4, d = 5 + (k % 4);
      const one = (from: number, to: number, rules: Rules | null, groupId = G) => {
        const f = build([sp(BID, x, from, 'berserker', { yaw: from > to ? PI : 0, groupId })], rules, P(x, to)), b = f.ber[0], side = Math.sign(from);
        f.tries(b, 'rush');
        f.run(2, () => void (rules && expect(b.pos.z * side, `run ${k}: on his side`).toBeGreaterThanOrEqual(-1e-9)));
        return b.stats.rush > 0 ? 1 : 0; // (forced or by his own choice)
      };
      begun.along += one(5, 5 + d, { ground });
      begun.toward += one(1 + d, 1, { ground });
      begun.out += one(d - 2, -2, { ground });
      begun.into += one(-2, d - 2, { ground }, 9); // (one of another group, outside, at a player on the ground)
      begun.towardFree += one(1 + d, 1, null);
      begun.outFree += one(d - 2, -2, null);
      begun.intoFree += one(-2, d - 2, null);
    }
    console.log(`EDGE berserker, rushes begun of 20: ${JSON.stringify(begun)}`);
    expect(begun).toEqual({ along: 20, toward: 0, out: 0, into: 0, towardFree: 20, outFree: 20, intoFree: 20 });
  });
  it('near the edge, with no rush to make, he fights on with his other two, and never steps over it', () => {
    let tells = 0, quiet = 0;
    const rows: string[] = [];
    for (let k = 0; k < 5; k++) {
      const f = build([sp(BID + k * 10, k * 2 - 4, 6, 'berserker')], { ground }, P(0, 1));
      f.w.alertAll();
      const o = watch(f, 20);
      expect(o.low, `run ${k}: on it`).toBeGreaterThanOrEqual(-1e-9);
      quiet = Math.max(quiet, o.quiet);
      tells += f.tells().length;
      rows.push(`${k}: ${o.quiet.toFixed(2)} s (${f.ber[0].stats.springs} springs)`);
      clean(f, `run ${k}`);
    }
    console.log(`EDGE berserker, the player 1 m from it: ${tells} warnings in 5 x 20 s, longest quiet ${quiet.toFixed(2)} s; ${rows.join(', ')}`);
    expect(tells).toBeGreaterThan(20);
    expect(quiet).toBeLessThanOrEqual(3);
  });
  it('a ground that closes while he runs stops him at its edge, and his turn ends', () => {
    // (won it is ordinary ground: he may run off it; then it is taken back. Fails without `closed` in `supported`: he runs on, to z -3)
    for (const shut of [true, false]) {
      const f = build([sp(BID, 0, 7, 'berserker')], { ground }, P(0, 2)), b = f.ber[0];
      setBattleWon(f.w.sim.physics, G, true);
      expect(f.tries(b, 'rush')).toBe(true);
      expect(f.run(2, () => b.debug().action === 'rush')).toBe(true);
      if (shut) setBattleWon(f.w.sim.physics, G, false);
      expect(f.run(2, () => b.debug().action === 'recover')).toBe(true);
      if (shut) expect(b.pos.z).toBeGreaterThanOrEqual(0);
      else expect(b.pos.z, 'the control').toBeLessThan(-1);
      expect(f.turn().current()).toBeNull();
      clean(f);
    }
  });
  it.each(['chop', 'hop'] as const)('a ground that closes in flight stops the %s before landing across it', (move) => {
    const chopping = move === 'chop';
    const f = build([sp(BID, 0, chopping ? 4 : 1, 'berserker')], { ground }, P(0, chopping ? -0.2 : 3)), b = f.ber[0];
    setBattleWon(f.w.sim.physics, G, true);
    if (chopping) {
      expect(f.tries(b, 'chop')).toBe(true);
      expect(f.run(2, () => b.debug().action === 'leap')).toBe(true);
      expect(f.turn().current()).toBe(b.id);
    } else {
      const spring = b as unknown as { spring(ctx: ReturnType<typeof f.w.ctx>, at: Vec3): boolean };
      expect(spring.spring(f.w.ctx(), f.w.player.pos)).toBe(true);
    }
    const target = b as unknown as { leapTo: Vec3 };
    expect(target.leapTo.z, 'the open edge let him aim across it').toBeLessThan(0);
    setBattleWon(f.w.sim.physics, G, false);
    const landing = f.w.events('land', (p) => p.id === b.id).length, calledOff = f.w.events('groundTellCancel').length;
    expect(f.run(2, () => {
      expect(b.pos.z).toBeGreaterThanOrEqual(0);
      return b.debug().action !== (chopping ? 'leap' : 'hop');
    })).toBe(true);
    expect(b.isOpen(), 'called off: no opening for nothing').toBe(false);
    expect(f.w.events('groundTellCancel')).toHaveLength(calledOff + (chopping ? 1 : 0));
    expect(f.w.events('land', (p) => p.id === b.id)).toHaveLength(landing);
    expect(f.turn().current()).toBeNull();
    f.he.z = 3;
    f.w.alertAll();
    const warnings = f.tells().length;
    expect(f.run(5, () => f.tells().length > warnings), 'he comes down and fights again').toBe(true);
    clean(f);
  });
  it('no chop begins that would fly over a gap in the ground; over whole ground it does', () => {
    // (fails without the edge in arcClear: he would be stopped in the air)
    for (const gap of [true, false]) {
      const two = gap ? [box3(-14, 0, 0, 14, 0, 6), box3(-14, 0, 9, 14, 0, 20)] : [box3(-14, 0, 0, 14, 0, 20)];
      const f = build([sp(BID, 0, 10.5, 'berserker')], { ground: two }, P(0, 5));
      expect(f.tries(f.ber[0], 'chop')).toBe(!gap);
    }
  });
  it('struck toward it with a heavy blow again and again he stays on it and goes on fighting, 20 runs', () => {
    // (fails without the edge: the first blow from 0.5 m carries him over it)
    let slowest = 0;
    for (let k = 0; k < 20; k++) {
      const x = (k % 5) * 2 - 4, f = build([sp(BID + k, x, 0.5 + (k % 4) * 0.4, 'berserker', { yaw: 0 })], { ground }, P(x, 3)), b = f.ber[0];
      const beside = () => {
        b.health.hp = b.health.max;
        Object.assign(f.he, { x: b.pos.x, z: Math.max(1, b.pos.z + 2.2) });
        expect(b.pos.z, `run ${k}`).toBeGreaterThanOrEqual(-1e-9);
      };
      f.w.alertAll();
      f.run(0.5, beside);
      for (let q = 0; q < 3; q++) {
        f.hit(b, { knockback: P(0, -14) });
        f.run(0.7 + (k % 3) * 0.3, beside);
      }
      const n = f.tells().length, t0 = f.w.sim.time;
      expect(f.run(10, () => (beside(), f.tells().length > n)), `run ${k}: he attacks again`).toBe(true);
      slowest = Math.max(slowest, f.w.sim.time - t0);
    }
    console.log(`EDGE berserker, struck toward it: attacks again after ${slowest.toFixed(1)} s at the latest`);
  });
  it('the player steps out: he comes to the edge, begins nothing and no word reaches him; back on it, he fights again', () => {
    // (fails without edgeBetween in `notice`: a relayed place out there would rouse him)
    let slowest = 0;
    for (let k = 0; k < 10; k++) {
      const f = build([sp(BID + k, k - 5, 9, 'berserker')], { ground }, P(0, 4)), b = f.ber[0];
      let low = Infinity;
      f.w.alertAll();
      f.run(1 + k * 0.1);
      f.run(1.5, () => void (f.he.z = Math.max(-4, f.he.z - 8 / 60))); // (what was begun may still land)
      const n = f.tells().length;
      f.run(4, () => {
        b.notice(f.w.ctx(), { ...f.w.player.pos }, 'group');
        low = Math.min(low, b.pos.z);
      });
      expect(f.tells().length, `run ${k}`).toBe(n);
      expect(low, `run ${k}: on it`).toBeGreaterThanOrEqual(-1e-9);
      f.run(1, () => void (f.he.z = Math.min(4, f.he.z + 8 / 60)));
      const t0 = f.w.sim.time;
      b.notice(f.w.ctx(), { ...f.w.player.pos }, 'group');
      expect(f.run(8, () => f.tells().length > n), `run ${k}: he fights again`).toBe(true);
      slowest = Math.max(slowest, f.w.sim.time - t0);
    }
    console.log(`EDGE berserker, the player back on it: first warning after ${slowest.toFixed(1)} s at the latest`);
  });
  it('an outsider misplaced on the ground walks back to his own side before attacking', () => {
    const f = build([sp(BID, 0, -4, 'berserker', { groupId: G + 1 })], { ground }, P(0, 4)), b = f.ber[0];
    Object.assign(b.pos, P(0, 3));
    expect(f.run(3, () => b.pos.z < 0)).toBe(true);
    expect(f.tells()).toEqual([]);
  });
  it('put outside it he comes straight back in, within 3 s, and begins nothing out there', () => {
    // (fails without comeIn: his ring round the player may lie out there, and he attacks from it)
    for (let k = 0; k < 10; k++) {
      const f = build([sp(BID + k, k - 5, 9, 'berserker')], { ground }, P(0, 4)), b = f.ber[0];
      f.w.alertAll();
      f.run(0.6 + k * 0.2);
      expect(f.run(8, () => b.debug().action === 'none')).toBe(true);
      Object.assign(b.pos, P(k - 5, -3 - (k % 3)));
      const n = f.tells().length;
      expect(f.run(3, () => b.pos.z >= 0 || (expect(b.debugStart(f.w.ctx(), 'combo')).toBe(false), false)), `run ${k}`).toBe(true);
      expect(f.tells().length, `run ${k}`).toBe(n);
    }
  });
});

describe('the player crosses the edge 0.2 s into a warning', () => {
  const ground = [box3(-14, 0, 0, 14, 0, 40)];
  type Blow = 'slash' | 'second slash' | 'chop' | 'rush';
  const BLOWS: Blow[] = ['slash', 'second slash', 'chop', 'rush'];
  const attackOf = (w: Blow): BerserkerAttack => (w === 'chop' || w === 'rush' ? w : 'combo');
  /** m beyond the edge at which he stands then. `near`: within the blow's own reach from the berserker's side, `far`: out of it.
   *  Slash: he stands 1.35 to 1.6 m from the last place he saw, 0.25 m inside, and reaches 1.7 m to the body's near side (0.35 m before its middle).
   *  Chop: it lands 0.3 m inside and reaches 2.2 m. Rush: his line runs 0.2 to 0.35 m inside, along the edge, and hurts to 0.87 m beside it. */
  const DEPTH: Record<Blow, { near: number; far: number }> = { slash: { near: 0.2, far: 1.2 }, 'second slash': { near: 0.2, far: 1.2 }, chop: { near: 0.3, far: 3.2 }, rush: { near: 0.2, far: 1.6 } };
  const swipe = { kind: 'swipe', damage: 10, knockback: P(0, 0), heavy: false } as const;
  /** Start `a`, forced or by his own choice: a real start, its turn and all, until the step its warning is published. */
  const warns = (f: Fight, a: BerserkerAttack) => {
    const b = f.ber[0];
    expect(f.run(2, () => {
      if (b.debug().action === 'none') b.debugStart(f.w.ctx(), a);
      return b.debug().action === 'tell';
    }), 'he warns').toBe(true);
    expect(b.debug().attack).toBe(a);
    expect(f.tells(b.id)).toHaveLength(1);
  };
  const hits = (f: Fight) => f.w.events('hit', (p) => p.attackerId === f.ber[0].id && p.targetId === f.w.player.id);

  const rows = (['member', 'outsider'] as const).flatMap((who) => BLOWS.flatMap((blow) => (['near', 'far'] as const).map((where) => [who, blow, where] as const)));
  it.each(rows)('%s, %s, %s, 20 starts: the one strike goes on from his own side, and hurts only whom it reaches', (who, blow, where) => {
    // (fails if the crossing calls the warning off or the contact asks about the edge: near is not hurt; if he aims at the player beyond it: the
    //  chop has no landing, the rush turns out; without edgeBetween before the retell: a second warning from across)
    const s = who === 'member' ? 1 : -1; // (his side of the edge at z 0: a member on the ground, an outsider before it)
    for (let k = 0; k < 20; k++) {
      const why = `run ${k}`, v = Math.floor(k / 5) * 0.05, x = (k % 5) * 2 - 4;
      const he = blow === 'rush' ? P((k % 5) * 0.75 - 1, s * (0.2 + v)) : P(x, s * (blow === 'chop' ? 0.3 : 0.25));
      const from = blow === 'rush' ? P(-6, he.z) : P(x, s * ((blow === 'chop' ? 3.6 : 2) + v * 4));
      const f = build([sp(BID + k, from.x, from.z, 'berserker', { groupId: who === 'member' ? G : 9, yaw: yawToward(from, he) })], { ground }, he), b = f.ber[0];
      warns(f, attackOf(blow));
      if (blow === 'second slash') {
        // (4 m aside along the edge while the first swing passes: else its mercy time would hide the second)
        f.run(0.45);
        f.he = P(x + 4, he.z);
        expect(f.run(0.5, () => b.debug().action === 'retell'), `${why}: the second warning`).toBe(true);
        f.he = { ...he };
      }
      f.run(0.2);
      const tell = blow === 'second slash' ? 'retell' : 'tell', tells = f.tells(b.id).length;
      expect(b.debug().action, why).toBe(tell);
      expect(hits(f), why).toEqual([]);

      f.he = P(he.x, -s * DEPTH[blow][where]);
      let struck = false, hurt = 0, low = Infinity;
      f.run(2.5, () => {
        const { action } = b.debug();
        struck ||= action === 'swing' || action === 'leap' || action === 'rush';
        if (!struck) expect(action, `${why}: the warning runs on`).toBe(tell);
        if (f.health.hp < f.health.max) hurt++; // (made whole before every step)
        low = Math.min(low, b.pos.z * s);
      });
      expect(struck, `${why}: he strikes`).toBe(true);
      expect(low, `${why}: on his own side throughout`).toBeGreaterThanOrEqual(-1e-9);
      expect(hurt, `${why}: his health`).toBe(where === 'near' ? 1 : 0);
      expect(hits(f).map((e) => e.p.damage), why).toEqual(where === 'near' ? [1] : []);
      expect(f.tells(b.id), `${why}: no new warning across it`).toHaveLength(tells);
      if (attackOf(blow) !== 'combo') {
        const n = (type: 'groundTell' | 'groundTellLit' | 'groundTellEnd' | 'groundTellCancel') => f.w.events(type, (p) => p.ownerId === b.id).length;
        expect([n('groundTell'), n('groundTellLit'), n('groundTellEnd'), n('groundTellCancel')], `${why}: the ground's warning`).toEqual([1, 1, 1, 0]);
      }
      if (blow === 'chop') expect(distXZ(f.w.events('dropStart', (p) => p.ownerId === b.id)[0].p.to as Vec3, he), `${why}: at where he last saw him`).toBeLessThan(0.1);
      if (blow === 'rush') {
        const { a, b: end } = f.w.events('groundTell', (p) => p.ownerId === b.id)[0].p as { a: Vec3; b: Vec3 };
        expect(Math.abs(end.z - a.z), `${why}: his line does not turn after him`).toBeLessThan(0.05);
      }

      // THE PLAYER'S HIT: turned out there, and so is a throw let go out there although he has stepped back; back on that side his swipe lands
      const hp = b.hp(), out = { ...f.he }, thrown = { ...swipe, kind: 'shuriken', thrownFrom: out } as const;
      Object.assign(f.w.player.pos, out);
      expect(f.hit(b, swipe), why).toMatchObject({ applied: false, damage: 0 });
      expect(f.hit(b, thrown), why).toMatchObject({ applied: false, damage: 0 });
      f.he = { ...he };
      f.step();
      Object.assign(f.w.player.pos, he);
      expect(f.hit(b, thrown), why).toMatchObject({ applied: false, damage: 0 });
      expect(b.hp(), why).toBe(hp);
      expect(f.hit(b, swipe), why).toMatchObject({ applied: true, damage: 10 });
      expect(b.hp(), why).toBe(hp - 10);
      if (who === 'member') clean(f, why);
    }
  });
  it.each(['rush', 'chop'] as const)('a %s the edge leaves no room at all is called off: no strike, no landing, and no opening', (a) => {
    // (won, its ground is open and he may warn of a blow across it; 0.2 s later it is closed again. Fails if that ends as a strike does, in a recovery)
    const f = build([sp(BID, 0, a === 'rush' ? 0.05 : 0.8, 'berserker')], { ground }, P(0, a === 'rush' ? -6 : -3.2)), b = f.ber[0];
    setBattleWon(f.w.sim.physics, G, true);
    warns(f, a);
    f.run(0.2);
    setBattleWon(f.w.sim.physics, G, false);
    expect(b.debug().action).toBe('tell');
    f.run(1.5, () => {
      expect(b.isOpen()).toBe(false);
      expect(b.pos.z).toBeGreaterThanOrEqual(0);
    });
    expect(b.attacking()).toBe(false);
    expect(hits(f)).toEqual([]);
    expect(f.tells(b.id)).toHaveLength(1);
    const lane = a === 'rush' ? 1 : 0; // (a chop is warned of on the ground only as he leaps)
    expect(f.w.events('groundTell')).toHaveLength(lane);
    expect(f.w.events('groundTellCancel')).toHaveLength(lane);
    expect(f.w.events('groundTellLit')).toEqual([]);
    expect(f.w.events('dropStart')).toEqual([]);
    expect(f.turn().current()).toBeNull();
    clean(f);
  });
  it('across on the very first step of the second warning: the second slash goes to where he stood as it began', () => {
    // (he went 1.75 m aside during the first swing. Fails if the second warning keeps the first one's place: it cuts straight on, x 0)
    const f = build([sp(BID, 0, 2, 'berserker')], { ground }, P(0, 0.25)), b = f.ber[0];
    expect(f.tries(b, 'combo')).toBe(true);
    expect(f.run(1, () => b.debug().action === 'swing'), 'the first swing').toBe(true);
    f.he = P(1.75, 0.25);
    expect(f.run(0.5, () => b.debug().action === 'retell'), 'the second warning').toBe(true);
    expect(f.tells(b.id)).toHaveLength(2);
    const last = { ...f.w.player.pos }; // (as he saw him in that step: the first swing may have shoved him a little)
    expect(last.z, 'still on the ground').toBeGreaterThan(0);
    f.he = P(1.75, -0.2);
    const second = () => f.w.events('swipe', (p) => p.ownerId === b.id && p.comboIndex === 1);
    expect(f.run(1, () => second().length > 0), 'the second swing').toBe(true);
    expect(b.debug().action).toBe('swing');
    const { pos, dir } = second()[0].p as { pos: Vec3; dir: Vec3 };
    expect(dir.x).toBeGreaterThan(0.4);
    expect(Math.abs(angleDiff(Math.atan2(dir.x, dir.z), yawToward(pos, last))), 'not after him across it').toBeLessThan(0.1);
    f.run(1);
    expect(f.tells(b.id), 'and no third').toHaveLength(2);
    expect(second()).toHaveLength(1);
    expect(b.pos.z).toBeGreaterThanOrEqual(0);
    clean(f);
  });
  it.each([true, false])('his own ground closed behind him in his first swing (%s): then no second warning and no second swing', (shut) => {
    // (the player stands on it, he does not. Fails if only the player's side is asked: a second warning. Left open: the whole combo)
    const f = build([sp(BID, 0, 0.8, 'berserker')], { ground }, P(0, -0.2)), b = f.ber[0];
    setBattleWon(f.w.sim.physics, G, true);
    Object.assign(b.pos, P(0, -2));
    expect(f.tries(b, 'combo')).toBe(true);
    expect(f.run(1, () => b.debug().action === 'swing'), 'the first swing').toBe(true);
    f.he = P(0, 0.2);
    if (shut) setBattleWon(f.w.sim.physics, G, false);
    f.run(0.3);
    expect(b.pos.z, 'still off it').toBeLessThan(0);
    expect(f.tells(b.id)).toHaveLength(shut ? 1 : 2);
    expect(b.debug().action, 'the swing that ran has its opening').toBe(shut ? 'recover' : 'retell');
    expect(f.turn().current()).toBe(shut ? null : b.id);
    f.run(0.3);
    expect(f.w.events('swipe', (p) => p.ownerId === b.id).map((e) => e.p.comboIndex)).toEqual(shut ? [0] : [0, 1]);
    clean(f);
  });
  it.each([true, false])('the edge within the first step of a rush, but over 0.1 m off (closed: %s): called off, not an opening', (shut) => {
    // (0.15 m off, a step is 0.25 m. Fails if the edge is looked for 0.1 m on: a recovery, though he never ran. Left open: he runs)
    const f = build([sp(BID, 0, 0.15, 'berserker')], { ground }, P(0, -6)), b = f.ber[0];
    const n = () => (['groundTell', 'groundTellLit', 'groundTellEnd', 'groundTellCancel'] as const).map((type) => f.w.events(type, (p) => p.ownerId === b.id).length);
    setBattleWon(f.w.sim.physics, G, true);
    expect(f.tries(b, 'rush')).toBe(true);
    expect(f.run(1, () => b.debug().action === 'rush')).toBe(true);
    expect(n(), 'warned of, not yet lit').toEqual([1, 0, 0, 0]);
    expect(b.pos.z).toBeCloseTo(0.15, 6);
    if (shut) setBattleWon(f.w.sim.physics, G, false);
    f.step();
    expect(b.isOpen()).toBe(false);
    if (!shut) {
      expect(n()).toEqual([1, 1, 0, 0]);
      expect(b.pos.z).toBeLessThan(0);
      return;
    }
    expect(n()).toEqual([1, 0, 0, 1]);
    expect(b.pos.z).toBeCloseTo(0.15, 6);
    expect(b.attacking()).toBe(false);
    expect(f.turn().current()).toBeNull();
    f.run(1, () => expect(b.isOpen()).toBe(false));
    expect(n()).toEqual([1, 0, 0, 1]);
    expect(hits(f)).toEqual([]);
    expect(f.tells(b.id)).toHaveLength(1);
    clean(f);
  });
  it.each([1, 1.4])('a gate %s m high turns the first step of a diagonal rush aside and over the edge: called off, not an opening', (high) => {
    // (the ground goes on beyond z 0 only from x 0.1. His step ends on that strip; the gate stops it in x alone, so it ends beside the strip.
    //  Fails if the edge is asked about only of a step that was not turned aside: put back, never lit, and yet a recovery.
    //  The tall gate fails if the wall is asked about before the edge: stunned, though he never ran)
    const strip = [...ground, box3(0.1, 0, -1, 14, 0, 0)];
    const f = build([sp(BID, 0, 0.1, 'berserker')], { ground: strip }, P(6, -5.9)), b = f.ber[0], { physics } = f.w.sim;
    const n = () => (['groundTell', 'groundTellLit', 'groundTellEnd', 'groundTellCancel'] as const).map((type) => f.w.events(type, (p) => p.ownerId === b.id).length);
    setBattleWon(physics, G, true);
    expect(f.tries(b, 'rush')).toBe(true);
    expect(f.run(1, () => b.debug().action === 'rush')).toBe(true);
    expect(n(), 'warned of, not yet lit').toEqual([1, 0, 0, 0]);
    setBattleWon(physics, G, false);
    physics.setDynamicSolids([solid(box3(0.43, 0, -2, 0.7, high, 2))]); // (both too high to step onto; only the tall one could stun him)
    expect(high >= AI.rushWall).toBe(high === 1.4);

    // THE STEP ITSELF, made by a body like his: meant for the ground, turned aside, and off it
    const start = { ...b.pos }, lane = f.w.events('groundTell', (p) => p.ownerId === b.id)[0].p as { a: Vec3; b: Vec3 };
    const yaw = yawToward(lane.a, lane.b), dir = { x: Math.sin(yaw), z: Math.cos(yaw) }, step = B.rush.speed * FIXED_DT;
    expect(onGround(strip, start.x, start.z), 'he starts on it').toBe(true);
    expect(onGround(strip, start.x + dir.x * step, start.z + dir.z * step), 'the step is meant to end on it').toBe(true);
    const body = { pos: { ...start }, vel: { x: dir.x * B.rush.speed, y: -0.5, z: dir.z * B.rush.speed }, radius: B.radius, height: B.height };
    physics.moveAndCollide(body, FIXED_DT, { wasGrounded: true, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
    expect(Math.abs((body.pos.x - start.x) * dir.z - (body.pos.z - start.z) * dir.x), 'turned aside').toBeGreaterThan(0.02);
    expect(onGround(strip, body.pos.x, body.pos.z), 'and over the edge').toBe(false);

    f.step();
    expect(b.isOpen()).toBe(false);
    expect(n()).toEqual([1, 0, 0, 1]);
    expect(distXZ(b.pos, start), 'put back where he stood').toBeLessThan(1e-6);
    expect(b.attacking()).toBe(false);
    expect(f.turn().current()).toBeNull();
    f.run(1, () => {
      expect(b.isOpen()).toBe(false);
      expect(onGround(strip, b.pos.x, b.pos.z)).toBe(true);
    });
    expect(n()).toEqual([1, 0, 0, 1]);
    expect(b.attacking()).toBe(false);
    expect(f.turn().current()).toBeNull();
    expect(f.w.events('wallContact', (p) => p.id === b.id)).toEqual([]);
    expect(b.stats.wallStuns).toBe(0);
    expect(hits(f)).toEqual([]);
    expect(f.tells(b.id)).toHaveLength(1);
    clean(f);
  });
  it.each([true, false])('the control: the same tall gate on the same first step, but no edge crossed (battle won: %s): it stuns him', (won) => {
    // (won, the edge is open; not won, the ground lies on both sides of it. Fails if every stop before the lane lights is called off)
    const whole = [box3(-14, 0, -14, 14, 0, 40)];
    const f = build([sp(BID, 0, 0.1, 'berserker')], { ground: won ? [...ground, box3(0.1, 0, -1, 14, 0, 0)] : whole }, P(6, -5.9)), b = f.ber[0], { physics } = f.w.sim;
    setBattleWon(physics, G, true);
    expect(f.tries(b, 'rush')).toBe(true);
    expect(f.run(1, () => b.debug().action === 'rush')).toBe(true);
    if (!won) setBattleWon(physics, G, false);
    physics.setDynamicSolids([solid(box3(0.43, 0, -2, 0.7, 1.4, 2))]);
    f.step();
    expect(b.debug().action).toBe('stun');
    expect(b.isOpen()).toBe(true);
    expect(b.stats.wallStuns).toBe(1);
    expect(f.w.events('wallContact', (p) => p.id === b.id)).toHaveLength(1);
    expect(f.w.events('groundTellLit', (p) => p.ownerId === b.id), 'stopped before it lit, as at the edge').toEqual([]);
    expect(f.turn().current()).toBeNull();
    clean(f);
  });
});

describe('deep water (synthetic; not the den)', () => {
  /** A flat bed 1.2 m down, dry from z 40. */
  const bed = (): Level => ({ ...flatLevel(), terrain: terrainFromFn(-80, -80, 1, 161, 161, () => -1.2), rivers: [{ points: [{ x: -80, y: -20 }, { x: 80, y: -20 }], widths: [120, 120], surfaceY: [0, 0], flow: 0 }] });
  type Way = { goal: Vec3 | null };
  const wayOf = (b: BerserkerActor) => (b as unknown as { dry: Way | null }).dry;
  /** He stands in it at z 25, the bank 15 m off; the player on the dry side. */
  const inIt = (rules: Rules | null = { ground: [box3(-20, 0, -20, 20, 0, 60)] }) => {
    const f = build([sp(BID, 0, 25, 'berserker', { pos: P(0, 25, -1.2) })], rules, P(10, 50, -1.2), bed());
    return { f, b: f.ber[0] };
  };
  it('a way he makes headway on is searched for once, however long he walks it, and forgotten as he comes out', () => {
    // (fails if the 0.5 s look searches again although he has come nearer)
    searches.n = 0;
    const { f, b } = inIt();
    expect(f.run(0.2, () => wayOf(b) !== null), 'he looks').toBe(true);
    const goal = wayOf(b)!.goal, t0 = f.w.sim.time;
    expect(goal).not.toBeNull();
    expect(f.run(4, () => {
      const way = wayOf(b);
      if (way) expect(way.goal, 'the very same').toBe(goal);
      return way === null;
    }), 'he comes out').toBe(true);
    expect(f.w.sim.time - t0, 'several looks long').toBeGreaterThan(1.5);
    expect(b.pos.z).toBeGreaterThan(39.9);
    expect(searches.n).toBe(1);
  });
  it.each([['held where he is', 0], ['thrown off his line on every step', 1]] as const)('%s: he searches again, but every 0.5 s and not on every step', (_name, aside) => {
    // (fails if being off the line is reason enough to search at once: 180 searches)
    const { f, b } = inIt();
    expect(f.run(0.2, () => wayOf(b) !== null)).toBe(true);
    const n = searches.n;
    let k = 0;
    f.run(3, () => {
      expect(wayOf(b)).not.toBeNull();
      Object.assign(b.pos, { x: k++ % 2 ? aside : -aside, z: 25 });
    });
    expect(searches.n - n).toBeGreaterThanOrEqual(5);
    expect(searches.n - n).toBeLessThanOrEqual(7);
  });
  it('dead, taken out of the game or set on dry land he keeps no way, and searches no more', () => {
    const ends: [string, (f: Fight) => void][] = [
      ['dead', (f) => void f.hit(f.ber[0], { damage: 999 })],
      ['taken out', (f) => f.ber[0].retire(f.w.ctx())],
      ['on dry land', (f) => void (Object.assign(f.ber[0].pos, P(0, 45, -1.2)), f.step())],
    ];
    for (const [name, end] of ends) {
      const { f, b } = inIt();
      // (the player on his side of the ground: his blow counts)
      expect(f.run(0.2, () => wayOf(b) !== null), name).toBe(true);
      const n = searches.n;
      end(f);
      expect(wayOf(b), name).toBeNull();
      f.run(1);
      expect(searches.n, name).toBe(n);
    }
  });
  it('outside a battle nothing of it runs', () => {
    searches.n = 0;
    const { f, b } = inIt(null);
    f.w.alertAll();
    f.run(2);
    expect(wayOf(b)).toBeNull();
    expect(searches.n).toBe(0);
  });
  it('one leg of the way: what is only outside may be walked in from, a strip that is barred may not be crossed', () => {
    type Leg = (ctx: ReturnType<Fight['w']['ctx']>, x: number, z: number, fromX: number, fromZ: number) => string;
    const make = (groupId: number) => {
      const f = build([sp(BID, 0, groupId === G ? 6 : -6, 'berserker', { groupId })], { ground: [box3(-14, 0, 0, 14, 0, 40)] });
      f.level.battles!.push({ groupId: 5, gap: GAP, ground: [box3(-14, 0, -3, 14, 0, -2.9)] }); // (another battle's, 10 cm wide: less than a stride)
      const b = f.ber[0] as unknown as { dryLeg: Leg; court: ReturnType<typeof box3> | null };
      return { b, leg: (fromX: number, fromZ: number, x: number, z: number) => b.dryLeg(f.w.ctx(), x, z, fromX, fromZ) };
    };
    const { b, leg } = make(G);
    expect(leg(0, -1.5, 0, -1.25), 'plain outside').toBe('outside');
    expect(leg(0, -0.1, 0, 0.15), 'coming in').toBe('inside');
    expect(leg(0, 0.1, 0, -0.15), 'going out').toBe('blocked');
    expect(leg(13.9, -0.05, 14.15, 0.2), 'in and out again over a corner').toBe('blocked');
    expect(leg(0, -3.1, 0, -2.85), "over another battle's strip").toBe('blocked');
    expect(leg(0, -2.95, 0, -2.95), 'set down on it').toBe('outside');
    expect(leg(0, -2.95, 0, -2.7), 'and off it').toBe('outside');
    // (his court besides: his whole body in it, so from z -9.58 to 4.58 and x to 4.58)
    b.court = box3(-5, 0, -10, 5, 3, 5);
    expect(leg(0, -9.7, 0, -9.45), 'into the court, not yet on his ground').toBe('outside');
    expect(leg(4.48, -9.63, 4.73, -9.38), "over the court's corner").toBe('blocked');
    expect(leg(0, 4.7, 0, 4.45), 'into the court on his ground').toBe('inside');
    expect(leg(0, 4.45, 0, 4.7), 'out of the court on his ground').toBe('blocked');
    const outsider = make(9);
    expect(outsider.leg(0, -3.1, 0, -2.85), 'an outsider over that strip').toBe('blocked');
    expect(outsider.leg(0, -2.95, 0, -2.95), 'set down on it').toBe('outside');
    expect(outsider.leg(0, -2.95, 0, -2.7), 'and off it').toBe('inside');
  });
  it("in the water off his ground: he goes in to the bank on it; not where another battle's ground lies between", () => {
    for (const strip of [false, true]) {
      const f = build([sp(BID, 0, 45, 'berserker', { pos: P(0, 45, -1.2) })], { ground: [box3(-20, 0, 30, 20, 0, 60)] }, P(10, 50, -1.2), bed()), b = f.ber[0];
      if (strip) f.level.battles!.push({ groupId: 5, gap: GAP, ground: [box3(-80, 0, 28.9, 80, 0, 29)] });
      Object.assign(b.pos, P(0, 28, -1.2));
      expect(f.run(0.2, () => wayOf(b) !== null)).toBe(true);
      const goal = wayOf(b)!.goal;
      if (strip) expect(goal).toBeNull();
      else expect(goal!.z).toBeGreaterThan(40);
    }
  });
  // (dry for z > 0, then 1 m down in 4: over his 0.9 m from z -3.6)
  const wet: Level = { ...flatLevel(), terrain: terrainFromFn(-80, -80, 1, 161, 161, (_x, z) => (z < 0 ? Math.max(-3, z / 4) : 0)), rivers: [{ points: [{ x: -80, y: -20 }, { x: 80, y: -20 }], widths: [40, 40], surfaceY: [0, 0], flow: 0 }] };
  it('no rush begins in a battle if its flat lane ends in deep water, even when it reaches the player', () => {
    const flood = { ...wet, terrain: terrainFromFn(-80, -80, 1, 161, 161, () => -1.2) };
    for (const rules of [{}, null]) {
      const f = build([sp(BID, 0, 6, 'berserker', { pos: P(0, 6, -1.2) })], rules, P(0, 1, -1.2), flood), b = f.ber[0];
      expect(b.pos.y).toBeCloseTo(-1.2, 1);
      expect(f.w.sim.physics.waterAt(0, -4)?.depth).toBeGreaterThan(AI.wade);
      expect(f.tries(b, 'rush', 0.12)).toBe(rules === null);
      f.run(3, () => expect(b.pos.z, 'he never runs into the deep zone').toBeGreaterThanOrEqual(-1e-6));
    }
  });
  it('no dry place he may walk to: he stands, can be hit, has no turn, looks again every 0.5 s; with one, he walks out', () => {
    // (SYNTHETIC: a flat bed 1.2 m down, dry from z 40; his ground ends at z 38, so the bank 4 m off is not his. Won, the ground is ordinary
    //  ground, and the same bank will do. The player stands on a deck in the water: no step up to it, so it is no dry place of his either)
    const pool: Level = {
      ...flatLevel([solid(box3(-1.5, -1.3, 31, 1.5, 0.3, 33))]), terrain: terrainFromFn(-80, -80, 1, 161, 161, () => -1.2),
      rivers: [{ points: [{ x: -80, y: -20 }, { x: 80, y: -20 }], widths: [120, 120], surfaceY: [0, 0], flow: 0 }],
    };
    const f = build([sp(BID, 0, 36, 'berserker', { pos: P(0, 36, -1.2) })], { ground: [box3(-20, 0, -20, 20, 0, 38)] }, P(0, 32, 0.3), pool), b = f.ber[0];
    const inside = b as unknown as { dry: { goal: Vec3 | null; retry: number } | null };
    const wet = () => (f.w.sim.physics.waterAt(b.pos.x, b.pos.z)?.depth ?? 0) > AI.wade;
    f.w.alertAll();
    // Placement raises his feet 1 cm; give physics the first few ticks to settle before checking the dry-route state.
    expect(f.run(0.2, () => inside.dry !== null), 'looks for a route as soon as he settles').toBe(true);
    const looks = new Set<number>(), before = searches.n;
    f.run(3, () => {
      expect(wet()).toBe(true);
      expect(distXZ(b.pos, P(0, 36)), 'he stands').toBeLessThan(0.1);
      expect(inside.dry, 'he has looked').not.toBeNull();
      expect(inside.dry!.goal, 'and found none').toBeNull();
      looks.add(inside.dry!.retry);
      expect(b.debugStart(f.w.ctx(), 'combo'), 'not even forced').toBe(false);
      expect(f.turn().current()).toBeNull();
      expect(f.turn().waited(b.id, f.w.sim.time), 'in no queue').toBe(0);
    });
    expect(looks.size).toBeGreaterThanOrEqual(5);
    expect(looks.size).toBeLessThanOrEqual(7);
    expect(searches.n - before, 'searches').toBeGreaterThanOrEqual(5);
    expect(searches.n - before, 'searches').toBeLessThanOrEqual(7);
    expect(f.tells()).toEqual([]);
    const hp = b.hp();
    expect(f.hit(b, { kind: 'swipe', damage: 10, knockback: P(0, 0), heavy: false })).toMatchObject({ applied: true, damage: 10 });
    expect(b.hp()).toBe(hp - 10);
    setBattleWon(f.w.sim.physics, G, true);
    expect(f.run(3, () => !wet()), 'the bank will do now').toBe(true);
    expect(b.pos.z).toBeGreaterThan(38);
    f.step();
    expect(inside.dry).toBeNull();
    clean(f);
  });
  it('MEASURED, not judged: set down in it, how he gets out today', () => {
    const f = build([sp(BID, 0, 5, 'berserker')], {}, P(0, 2), wet), b = f.ber[0];
    f.w.alertAll();
    f.run(8, () => b.debug().action === 'none');
    Object.assign(b.pos, P(0, -7, -1.75));
    const t0 = f.w.sim.time, out = f.run(10, () => b.pos.y >= -AI.wade);
    console.log(`WATER berserker, set 1.75 m deep: ${out ? `out after ${(f.w.sim.time - t0).toFixed(1)} s` : 'still in it after 10 s'}, ${f.tells().filter((t) => t >= t0).length} warnings begun meanwhile`);
    expect(b.alive()).toBe(true);
  });
});

describe("a spring back that lands out of the player's view", () => {
  type Memory = { history: BerserkerAttack[]; wanted: BerserkerAttack | null };
  const memory = (b: BerserkerActor) => b as unknown as Memory;
  const CHEST = 1.25;
  const shown = (f: Fight, b: BerserkerActor) => inPlayerView(f.w.ctx(), f.w.player, P(b.pos.x, b.pos.z, b.pos.y + CHEST), 42);
  /** Rush warnings begun, by whether he was in view as each began. */
  const rushes = (f: Fight, b: BerserkerActor) => {
    const n = { seen: 0, unseen: 0 };
    f.w.sim.events.on('enemyTelegraph', (e) => void (e.enemyId === b.id && e.kind === 'rush' && n[shown(f, b) ? 'seen' : 'unseen']++));
    return n;
  };
  /** The camera looks the other way (drawn in close, so he is behind it all the way in). */
  const away = (f: Fight) => void Object.assign(f.view, { yaw: PI, back: 1 });
  // (behind the player, between him and his camera: nothing stands between the two fighters)
  const screen = () => flatLevel([solid(box3(-6, 0, -2.6, 6, 5, -2.3))]);
  type Sight = 'in view' | 'looked away' | 'occluded';
  /** He springs back by his own choice, two attacks (`last` the latest) behind him; returned as he lands, 6 m off. */
  const sprung = (rules: Rules | null, sight: Sight, last: 'chop' | 'combo') => {
    const f = build([sp(BID, 0, 2, 'berserker')], rules, P(0, 0), sight === 'occluded' ? screen() : flatLevel()), b = f.ber[0], n = rushes(f, b);
    memory(b).history = [last, last === 'chop' ? 'combo' : 'chop'];
    if (sight === 'looked away') away(f);
    f.w.alertAll();
    expect(f.run(2, () => b.debug().action === 'hop'), 'he springs').toBe(true);
    const sprang = f.w.sim.time - FIXED_DT; // (the time of the step in which he did)
    expect(f.run(1, () => b.debug().action !== 'hop'), 'he lands').toBe(true);
    expect(b.stats.springs).toBe(1);
    expect(distXZ(b.pos, f.w.player.pos)).toBeCloseTo(B.springBack, 1);
    expect(f.tells()).toEqual([]);
    expect(shown(f, b), sight).toBe(sight === 'in view');
    if (sight === 'occluded') {
      const c = f.w.player.camera!()!;
      expect(Math.abs(angleDiff(c.yaw, yawToward(c.pos, b.pos))), 'within the picture, but for what stands before it').toBeLessThan(0.1);
    }
    return { f, b, n, sprang, landed: { ...b.pos }, owed: sprang + AI.hopFlight + B.springWait };
  };

  it.each([['looked away', 'chop'], ['looked away', 'combo'], ['occluded', 'chop'], ['occluded', 'combo']] as const)('in a battle, %s, after a %s: he comes on with another attack at once, never a rush', (sight, last) => {
    // (fails if he stands out his 2 s; if a rush may begin unseen, that is what he begins)
    const { f, b, n, sprang, landed, owed } = sprung({}, sight, last);
    expect(f.run(3, () => f.tells(BID).length > 0), 'he attacks').toBe(true);
    const first = f.tells(BID)[0];
    expect(shown(f, b), 'still out of view').toBe(false);
    expect(first - sprang, 'no quiet over 3 s').toBeLessThanOrEqual(3);
    expect(first, 'before the wait would have ended').toBeLessThan(owed);
    expect(b.debug().attack).toBe(last === 'chop' ? 'combo' : 'chop'); // (never the same twice)
    if (last === 'chop') expect(distXZ(b.pos, f.w.player.pos), 'he walked in for it').toBeLessThan(distXZ(landed, f.w.player.pos) - 2);
    f.run(10);
    expect(n.unseen).toBe(0);
    clean(f);
  });
  it('in a battle, in view: the rush he sprang back for, as ever', () => {
    const { f, n, owed } = sprung({}, 'in view', 'chop');
    expect(f.run(2, () => f.tells(BID).length > 0)).toBe(true);
    expect(f.tells(BID)[0]).toBeLessThan(owed);
    expect(n).toEqual({ seen: 1, unseen: 0 });
    clean(f);
  });
  it.each(['looked away', 'occluded'] as const)('outside a battle, %s: he stands until the very step his 2 s end, then comes on', (sight) => {
    const { f, b, n, landed, owed } = sprung(null, sight, 'chop');
    let left = NaN;
    f.run(4, () => {
      if (distXZ(b.pos, landed) < 1e-6) return false;
      left = f.w.sim.time - FIXED_DT;
      return true;
    });
    expect(Math.abs(left - owed), 'the step he sets off').toBeLessThanOrEqual(FIXED_DT + 1e-6);
    expect(f.run(3, () => f.tells(BID).length > 0), 'and attacks').toBe(true);
    expect(n.unseen).toBe(0);
  });
  it('in a battle no rush begins out of view, forced or not; in view, or outside a battle, a forced one does', () => {
    for (const [rules, unseen, begins] of [[{}, true, false], [{}, false, true], [null, true, true]] as const) {
      const f = build([sp(BID, 0, 7, 'berserker')], rules), b = f.ber[0], n = rushes(f, b);
      if (unseen) away(f);
      f.step();
      expect(f.tries(b, 'rush'), JSON.stringify({ rules, unseen })).toBe(begins);
      expect(n.seen + n.unseen).toBe(begins ? 1 : 0);
    }
  });
  it('a rush chosen in view that waits for his turn is given up once he is out of it: he begins another attack', () => {
    const OTHER = 9999, f = build([sp(BID, 0, 7, 'berserker')], {}), b = f.ber[0], n = rushes(f, b);
    f.w.alertAll();
    f.turn().begin(OTHER, f.w.sim.time, f.w.sim.time + 6);
    expect(f.run(2, () => memory(b).wanted === 'rush'), 'he waits to rush').toBe(true);
    away(f);
    f.run(0.5);
    expect(shown(f, b)).toBe(false);
    expect(memory(b).wanted).not.toBe('rush');
    f.turn().end(OTHER, f.w.sim.time);
    expect(f.run(3, () => f.tells(BID).length > 0), 'he attacks all the same').toBe(true);
    expect(n).toEqual({ seen: 0, unseen: 0 });
    clean(f);
  });
});

describe('beside one who stands by (SYNTHETIC: a berserker in the ronin\'s place)', () => {
  const S = 7803;
  it('his blows at the player neither wake, move nor hurt that one, who faces the player and starts nothing; he fallen, it joins after 0.5 s', () => {
    for (let k = 0; k < 6; k++) {
      // (the player between the two, or beside the one who waits)
      const a = k * 1.05, post = P(0, 0), he = P(Math.sin(a) * 3.5, Math.cos(a) * 3.5);
      const f = build([sp(BID, Math.sin(a) * 10, Math.cos(a) * 10, 'berserker'), sp(S, post.x, post.z, 'berserker')], { standBy: [{ id: S, fallen: 1 }], ground: [box3(-20, 0, -20, 20, 0, 20)] }, he);
      const [b, s] = f.ber, hp = s.hp();
      f.w.alertAll();
      f.run(1);
      f.run(12, () => {
        expect(standsBy(f.w.sim.physics, s), `run ${k}`).toBe(true);
        expect(distXZ(s.pos, post), `run ${k}: at his post`).toBeLessThanOrEqual(0.3);
        expect(Math.abs(angleDiff(s.yaw, yawToward(s.pos, f.w.player.pos))), `run ${k}: facing him`).toBeLessThanOrEqual(0.2);
        expect(s.debugStart(f.w.ctx(), 'combo')).toBe(false);
      });
      expect(f.tells(S)).toEqual([]);
      expect(s.hp()).toBe(hp);
      expect(f.w.events('hit', (p) => p.targetId === S)).toEqual([]);
      expect(f.tells(BID).length, 'the other one did fight').toBeGreaterThan(2);
      const fell = f.w.sim.time;
      expect(f.hit(b, { damage: 999 }).killed).toBe(true);
      expect(f.run(15, () => f.tells(S).length > 0), 'then it fights').toBe(true);
      expect(f.tells(S)[0]).toBeGreaterThanOrEqual(fell + 0.5 - 1e-6);
      clean(f, `run ${k}`);
    }
  });
  it('a rush at the player, begun with that one behind him, ends short of it', () => {
    const f = build([sp(BID, 0, 9, 'berserker'), sp(S, 0, -2, 'berserker')], { standBy: [{ id: S, fallen: 1 }] }, P(0, 3)), [b, s] = f.ber;
    f.w.alertAll();
    f.run(0.5);
    // (forced past `laneClear`, his run still ends short of it)
    expect(f.tries(b, 'rush', 5)).toBe(true);
    f.run(2, () => expect(distXZ(b.pos, s.pos)).toBeGreaterThanOrEqual(0.84 - 1e-6));
    expect(distXZ(s.pos, P(0, -2))).toBeLessThanOrEqual(0.3);
  });
});
