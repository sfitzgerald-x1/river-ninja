// THE RONIN IN A BATTLE (Level.battles): the shared turn, his place near the player, the ground in place of his leash, and the ronin who stands
// by. Real ronin, reds and player, who is put back on his spot every step, stays whole, and looks at the ronin through the game's kind of
// camera. What anybody begins is read from the published events, where he stands from his position.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Battle, type EnemySpawn, type HitKind, type InputState, type Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { angleDiff, box3, distXZ, type Vec3 } from '../../core/math';
import { arena, flatLevel } from '../archer/testkit';
import { NinjaActor, squadFor } from '../enemies';
import { Battles } from '../enemies/battle';
import { battleProblems, standsBy } from '../shared/battle';
import { deliverHit, makeHit, type MechanicsHitInfo } from '../shared/damage';
import type { EnemyActor } from '../shared/enemy';
import { fireField } from '../shared/fire';
import { inPicture } from '../shared/perception';
import { yawToward } from '../shared/targeting';
import { SharedTurn } from '../shared/turn';
import { WANDERER as W, WandererActor } from './index';

const PI = Math.PI;
const G = 78;
const GAP = 0.4;
type Rules = Partial<Omit<Battle, 'groupId' | 'gap'>>;
const P = (x: number, z: number, y = 0): Vec3 => ({ x, y, z });
const sp = (id: number, x: number, z: number, cls: 'wanderer' | 'blade', extra: Partial<EnemySpawn> = {}): EnemySpawn => ({ id, kind: 'ninja', class: cls, pos: P(x, z), yaw: PI, groupId: G, ...extra });

function build(enemies: EnemySpawn[], rules: Rules | null, he: Vec3 = P(0, 0)) {
  const level: Level = { ...flatLevel(), ...(rules ? { battles: [{ groupId: G, gap: GAP, ...rules }] } : {}) };
  level.spawns = { ...level.spawns, enemies };
  const w = arena(enemies, he, { level });
  const r = w.enemies.filter((e): e is WandererActor => e instanceof WandererActor);
  const health = (w.player as unknown as { health: { hp: number; max: number } }).health;
  const thrownBy = new Map<number, number>();
  w.sim.events.on('throw', (e) => void thrownBy.set(e.projectileId, e.ownerId));
  const f = {
    w, r, reds: w.blades, b: new Battles(level),
    he: { ...he }, swing: false, look: (): Vec3 => r[0].pos, seen: scriptedInput(),
    /** Every warning: whose, when, and whether his whole figure was in the player's picture. */
    begun: [] as { id: number; t: number; shown: boolean }[],
    turn: () => squadFor(w.sim.physics, G).turn!,
    tells: (id?: number) => w.events('enemyTelegraph', (p) => id === undefined || p.enemyId === id).map((e) => e.time),
    step(): void {
      health.hp = health.max;
      for (const n of w.blades) if (n.alive()) n.health.hp = n.health.max; // (his swings kill none of them: the row says who falls)
      Object.assign(w.player.pos, f.he);
      const p = w.player.pos, yaw = yawToward(p, f.look()), i: InputState = scriptedInput([], f.swing ? ['attack'] : [], [], yaw);
      i.cameraPos = P(p.x - Math.sin(yaw) * 4, p.z - Math.cos(yaw) * 4, p.y + 2.2);
      i.fovY = PI / 3;
      i.aspect = 16 / 9;
      f.seen = i;
      w.sim.step(i, FIXED_DT);
      f.b.step(w.ctx());
    },
    run(secs: number, each: () => boolean | void = () => {}): boolean {
      for (let k = 0; k < Math.round(secs * 60); k++) {
        f.step();
        if (each() === true) return true;
      }
      return false;
    },
    /** In a warning or a strike, or a shuriken of his still on its way to the player. */
    live: (e: EnemyActor): boolean =>
      (e.alive() && (e instanceof NinjaActor ? (['windup', 'strike', 'throwWindup'] as string[]).includes(e.debug().action) : (['startup', 'active'] as string[]).includes(e.view().attackPhase ?? ''))) ||
      w.sim.projectiles.some((q) => {
        const v = q.view();
        return thrownBy.get(q.id) === e.id && q.alive() && !v.stuck && (w.player.pos.x - v.pos.x) * v.vel.x + (w.player.pos.z - v.pos.z) * v.vel.z > 0;
      }),
    hit: (e: EnemyActor, kind: HitKind, extra: Partial<MechanicsHitInfo> = {}) => deliverHit(w.ctx(), e, { ...makeHit(w.player, e, { kind, damage: 10, knockback: 3 }), ...extra }),
  };
  w.sim.events.on('enemyTelegraph', (e) => void f.begun.push({ id: e.enemyId, t: w.sim.time, shown: [0.15, 1.8].every((y) => inPicture(w.sim.context(f.seen, FIXED_DT), { ...e.pos, y: e.pos.y + y })) }));
  f.step(); // (everybody is placed)
  return f;
}
type Fight = ReturnType<typeof build>;
/** `secs` of fighting: steps with two attacks at once, the longest quiet (after 3 s), the longest wait, the longest time with more than `max` within 6 m. */
const watch = (f: Fight, secs: number, max = 9) => {
  const out = { two: 0, quiet: 0, waited: 0, crowd: 0 };
  let quiet = 0, crowd = 0, k = 0;
  f.run(secs, () => {
    const n = f.w.enemies.filter(f.live).length;
    if (n > 1) out.two++;
    quiet = n ? 0 : quiet + 1 / 60;
    if (++k > 180) out.quiet = Math.max(out.quiet, quiet);
    crowd = f.w.enemies.filter((e) => e.alive() && distXZ(e.pos, f.w.player.pos) < 6 - 1e-6).length > max ? crowd + 1 / 60 : 0;
    out.crowd = Math.max(out.crowd, crowd);
    if (f.w.sim.level.battles) for (const e of f.w.enemies) out.waited = Math.max(out.waited, f.turn().waited(e.id, f.w.sim.time));
  });
  return out;
};

describe('the ronin and the shared turn', () => {
  it('without a battle no function of the turn is ever called; in one they are', () => {
    // (fails if any new line asks before it has looked whether there is a turn at all)
    const names = Object.getOwnPropertyNames(SharedTurn.prototype).filter((n) => n !== 'constructor');
    const proto = SharedTurn.prototype as unknown as Record<string, (...a: unknown[]) => unknown>, own = names.map((n) => proto[n]);
    let calls = 0;
    names.forEach((n, k) => {
      proto[n] = function (this: unknown, ...a: unknown[]) {
        calls++;
        return own[k].apply(this, a);
      };
    });
    const fight = (rules: Rules | null, secs: number) => {
      const f = build([sp(7801, 0, 7, 'wanderer'), sp(7802, 4, 9, 'blade')], rules);
      f.w.alertAll();
      f.run(secs);
    };
    try {
      fight(null, 20);
      expect(calls).toBe(0);
      fight({}, 1);
      expect(calls).toBeGreaterThan(0);
    } finally {
      names.forEach((n, k) => (proto[n] = own[k]));
    }
  });
  it('alone in a battle he attacks as often as outside one', () => {
    // (fails if a refused ask costs him a pause, or a turn that nobody ended stands in his way)
    const count = (rules: Rules | null) => {
      let n = 0;
      for (let s = 0; s < 6; s++) {
        const f = build([sp(7801 + s * 10, (s % 3) - 1, 7, 'wanderer')], rules);
        f.w.alertAll();
        f.run(60);
        n += f.tells().length;
      }
      return n;
    };
    const on = count({}), off = count(null);
    console.log(`TURN wanderer alone: ${on} attacks in a battle, ${off} outside, 6 x 60 s`);
    expect(off).toBeGreaterThan(20);
    expect(Math.abs(on - off)).toBeLessThanOrEqual(off * 0.1);
  });
  it('beside a red: one warning at a time, both attack, nobody waits long', () => {
    // (fails without the ask: the two overlap; without the end: `overran`; with his manners left in: he only stands by)
    for (let s = 0; s < 5; s++) {
      const f = build([sp(7801 + s * 10, -2, 8, 'wanderer'), sp(7802 + s * 10, 3, 9, 'blade')], {});
      f.w.alertAll();
      const o = watch(f, 40), per = f.w.enemies.map((e) => f.tells(e.id).length * 1.5);
      console.log(`TURN wanderer seed ${s}: ${JSON.stringify({ ...o, ...f.turn().stats, perMinute: per })}`);
      expect(o.two, `seed ${s}`).toBe(0);
      expect(f.turn().stats, `seed ${s}`).toMatchObject({ overran: 0, clashes: 0 });
      expect(Math.min(...per), `seed ${s}: both attack`).toBeGreaterThan(0);
      expect(o.waited, `seed ${s}`).toBeLessThanOrEqual(12);
      expect(o.quiet, `seed ${s}`).toBeLessThanOrEqual(3);
    }
  });
  it('two ronin in one battle: one warning at a time, and both attack', () => {
    // (the player looks from one to the other: neither begins unseen)
    for (let s = 0; s < 3; s++) {
      const f = build([sp(7801 + s * 10, -3, 7, 'wanderer'), sp(7802 + s * 10, 3, 7, 'wanderer')], {});
      f.look = () => f.r[Math.floor(f.w.sim.time / 3) % 2].pos;
      f.w.alertAll();
      expect(watch(f, 40).two, `seed ${s}`).toBe(0);
      expect(f.turn().stats).toMatchObject({ overran: 0, clashes: 0 });
      for (const e of f.r) expect(f.tells(e.id).length, `seed ${s}: ${e.id}`).toBeGreaterThan(0);
    }
  });
  const berserk = (f: Fight) => {
    const v = f.w.player.view.bind(f.w.player);
    f.w.player.view = () => ({ ...v(), berserk: true });
  };
  const ways: [string, 'tell' | 'strike', (f: Fight) => void][] = [
    ['staggered in his warning', 'tell', (f) => void f.hit(f.r[0], 'heavy', { heavy: true, pierce: true })],
    ['knocked down in his warning', 'tell', (f) => void f.hit(f.r[0], 'legSweep')],
    ['killed in his warning', 'tell', (f) => void f.hit(f.r[0], 'heavy', { damage: 999, heavy: true })],
    ['killed in his strike', 'strike', (f) => void f.hit(f.r[0], 'heavy', { damage: 999, heavy: true })],
    ['the player turns berserk', 'tell', berserk],
    ['taken out of the game', 'tell', (f) => f.r[0].retire(f.w.ctx())],
    ['taken back, because the player looked away as it began', 'tell', (f) => void (f.look = () => P(f.r[0].pos.x * -9, f.r[0].pos.z * -9))],
  ];
  it.each(ways)("%s: his turn is over, and the red's warning begins after the gap", (name, when, act) => {
    // (fails without settleTurn: the turn stands until `latest`, and `overran` counts it)
    const f = build([sp(7801, 0, 6, 'wanderer'), sp(7802, 4, 9, 'blade')], {}), r = f.r[0], red = 7802;
    f.w.alertAll();
    const there = () => (when === 'tell' ? ['drawTell', 'cutTell'] : ['lunge', 'cut']).includes(r.debug().action);
    expect(f.run(25, there), 'he attacks').toBe(true);
    expect(f.turn().current()).toBe(r.id);
    act(f);
    const back = name.startsWith('taken back');
    // (a warning taken back: at once in the cut, else after the longest hold; everything else within his next step)
    expect(f.run(back ? W.draw.tell + W.view.hold + 0.1 : 1 / 60, () => f.turn().current() !== r.id), 'the turn is over').toBe(true);
    if (back) expect(f.w.events('swipe', (p) => p.ownerId === r.id).length, 'he never struck').toBe(0);
    const ended = f.w.sim.time - FIXED_DT;
    expect(f.run(8, () => (f.tells(red).at(-1) ?? -1) > ended), 'the red goes on').toBe(true);
    expect(f.tells(red).at(-1)!).toBeGreaterThanOrEqual(ended + GAP - FIXED_DT - 1e-6); // (one who is taken out has left it a step earlier)
    expect(f.turn().stats).toMatchObject({ overran: 0, clashes: 0 });
  });
  it('one place within 6 m: never two there for longer than one needs to walk out, and both still attack', () => {
    // (fails without mayPress: he keeps his 4 to 6 m beside the red all the time, as the control shows)
    let without = 0;
    for (let s = 0; s < 3; s++) {
      const mk = (rules: Rules) => {
        const f = build([sp(7801 + s * 10, -3, 8, 'wanderer'), sp(7802 + s * 10, 3, 8, 'blade')], rules);
        f.w.alertAll();
        return { f, o: watch(f, 30, 1) };
      };
      const { f, o } = mk({ pressing: { max: 1, within: 6 } });
      without = Math.max(without, mk({}).o.crowd);
      console.log(`PRESS wanderer seed ${s}: ${JSON.stringify({ ...o, tells: f.w.enemies.map((e) => f.tells(e.id).length) })}`);
      expect(o.crowd, `seed ${s}`).toBeLessThanOrEqual(4); // (told to go he may first have to get up from his draw: TURN.backAway and a step)
      expect(o.two).toBe(0);
      for (const e of f.w.enemies) expect(f.tells(e.id).length, `seed ${s}: ${e.id}`).toBeGreaterThan(0);
    }
    expect(without, 'without the limit').toBeGreaterThan(4);
  });
  it('an opening: nothing of his in the quiet, and the first turn is his if the level says so', () => {
    // (fails if he begins without asking: his first draw would come within half a second)
    const f = build([sp(7801, 0, 8, 'wanderer'), sp(7802, 4, 9, 'blade')], { opening: { quiet: 1.5, first: 7801, alone: 5 } });
    f.w.alertAll();
    f.b.step(f.w.ctx());
    const t0 = f.w.sim.time;
    f.run(6);
    expect(f.tells()[0]).toBeGreaterThanOrEqual(t0 + 1.5 - 1e-6);
    expect(f.tells()[0]).toBe(f.tells(7801)[0]);
  });
});

describe('the edge of the ground', () => {
  const ground = [box3(-14, 0, 0, 14, 0, 40)];
  it('struck toward it with a heavy blow again and again he stays on it and goes on fighting, 20 runs', () => {
    // (fails without the edge: the first blow from 0.5 m carries him over it)
    for (let k = 0; k < 20; k++) {
      const x = (k % 5) * 2 - 4, f = build([sp(7801 + k, x, 0.5 + (k % 4) * 0.4, 'wanderer', { yaw: 0 })], { ground }, P(x, 3)), r = f.r[0];
      const beside = () => {
        r.health.hp = r.health.max;
        Object.assign(f.he, { x: r.pos.x, z: Math.max(1, r.pos.z + 2.2) });
        expect(r.pos.z, `run ${k}`).toBeGreaterThanOrEqual(-1e-9);
      };
      f.w.alertAll();
      f.run(0.5, beside);
      for (let b = 0; b < 3; b++) {
        f.hit(r, 'heavy', { heavy: true, pierce: true, knockback: { x: 0, y: 0, z: -14 } });
        f.run(0.7 + (k % 3) * 0.3, beside);
      }
      const n = f.tells().length;
      expect(f.run(10, () => (beside(), f.tells().length > n)), `run ${k}: he attacks again`).toBe(true);
    }
  });
  it('the player steps out: he follows to the edge, not over it, and begins nothing across it', () => {
    // (fails without the ground in offGround: he runs on after him, 3 m beyond it)
    for (let k = 0; k < 10; k++) {
      const f = build([sp(7801 + k, k - 5, 9, 'wanderer')], { ground }, P(0, 4)), r = f.r[0];
      f.w.alertAll();
      f.run(1 + k * 0.1);
      let low = Infinity;
      f.run(1.5, () => void (f.he.z = Math.max(-4, f.he.z - 8 / 60))); // (what was begun may still land)
      const n = f.tells().length;
      f.run(5, () => void (low = Math.min(low, r.pos.z)));
      expect(f.tells().length, `run ${k}`).toBe(n);
      expect(low, `run ${k}: on it`).toBeGreaterThanOrEqual(-1e-9);
      expect(low, `run ${k}: he came to the edge`).toBeLessThan(4);
    }
  });
  it('put outside it he comes straight back in, and begins nothing out there', () => {
    // (fails without comeIn: his ring round the player may lie out there, and he stays)
    for (let k = 0; k < 10; k++) {
      const f = build([sp(7801 + k, k - 5, 9, 'wanderer')], { ground }, P(0, 4)), r = f.r[0];
      f.w.alertAll();
      f.run(0.6 + k * 0.2);
      f.run(6, () => r.debug().action === 'none');
      Object.assign(r.pos, { x: k - 5, y: 0, z: -3 });
      const n = f.tells().length;
      expect(f.run(1.5, () => r.pos.z >= 0), `run ${k}`).toBe(true);
      expect(f.tells().length, `run ${k}`).toBe(n);
    }
  });
  it('it takes the place of his 30 m; without a battle he turns back there; a box of his own wins', () => {
    // (fails if offGround still reads the limit, or if the ground replaced his own box too)
    const long = [box3(-14, 0, -5, 14, 0, 70)];
    const chase = (rules: Rules | null, extra: Partial<EnemySpawn> = {}) => {
      const f = build([sp(7801, 0, 0, 'wanderer', { yaw: 0, ...extra })], rules, P(0, 8)), r = f.r[0];
      let far = 0;
      const mark = () => void (far = Math.max(far, r.pos.z));
      f.w.alertAll();
      f.run(10, () => (mark(), void (f.he.z = Math.min(55, f.he.z + 5 / 60))));
      const n = f.tells().length;
      f.run(12, mark);
      return { far, late: f.tells().length - n };
    };
    const on = chase({ ground: long }), off = chase(null), box = chase({ ground: long }, { ground: [box3(-8, 0, -5, 8, 0, 14)] });
    expect(on.far).toBeGreaterThan(45);
    expect(on.late, 'and he fights there').toBeGreaterThan(0);
    expect(off.far).toBeLessThanOrEqual(W.chase.limit + 0.1);
    expect(box.far).toBeLessThanOrEqual(14 + 1e-6);
  });
});

describe('THE WAITING RONIN', () => {
  const S = 7801, post = P(0, 8);
  /** Two reds at the player, the ronin at his post; the battle has begun. `he`: where the player is. */
  const den = (k: number, he: Vec3, rules: Rules = {}) => {
    const f = build([sp(S, post.x, post.z, 'wanderer'), sp(7810 + k * 2, he.x - 3, he.z - 3, 'blade'), sp(7811 + k * 2, he.x + 3, he.z - 3, 'blade')], { standBy: [{ id: S, fallen: 1 }], ...rules }, he);
    f.w.alertAll();
    f.run(0.5);
    expect(standsBy(f.w.sim.physics, f.r[0])).toBe(true);
    return f;
  };
  /** Until his first warning: when it came. It is in the player's view, his whole figure. */
  const first = (f: Fight, max: number) => {
    const his = () => f.begun.find((q) => q.id === S);
    if (!his()) f.run(max, () => !!his());
    expect(his(), 'he warns, and in view').toMatchObject({ shown: true });
    return his()!.t;
  };
  it('never attacked he keeps his post, guard up, his eyes on the player, and starts nothing; one of the others down, he joins after 0.5 s, 20 of 20', () => {
    // (fails without keepPost: light feet take him off the well at once, and he draws within a second; the player's swings at the air beside
    // the fight are near misses, and leave him waiting)
    for (let k = 0; k < 20; k++) {
      const a0 = PI + k * 0.7, place = (t: number) => P(post.x + Math.sin(a0 + t * 0.3) * 9, post.z + Math.cos(a0 + t * 0.3) * 9);
      const f = den(k, place(0)), r = f.r[0], t0 = f.w.sim.time;
      let step = 0;
      f.run(k ? 3 : 10, () => {
        Object.assign(f.he, place(f.w.sim.time - t0));
        f.swing = ++step % 40 === 0;
        expect(distXZ(r.pos, post), `run ${k}: at his post`).toBeLessThanOrEqual(0.3);
        expect(Math.abs(angleDiff(r.yaw, yawToward(r.pos, f.w.player.pos))), `run ${k}: facing him`).toBeLessThanOrEqual((10 * PI) / 180);
        expect(r.view(), `run ${k}`).toMatchObject({ guard: 'deflect', stance: 'guard', awareness: 'alert' });
      });
      f.swing = false;
      expect(f.w.events('swipe', (p) => p.ownerId === f.w.player.id).length, 'he did swing').toBeGreaterThan(0);
      expect(standsBy(f.w.sim.physics, r), 'near misses').toBe(true);
      expect(f.w.log.filter((e) => ['enemyTelegraph', 'throw', 'jump', 'swipe'].includes(e.type) && [e.p.enemyId, e.p.ownerId, e.p.id].includes(S))).toEqual([]);
      const fell = f.w.sim.time;
      expect(f.hit(f.reds[0], 'heavy', { damage: 999, heavy: true }).killed).toBe(true);
      expect(first(f, 20), `run ${k}`).toBeGreaterThanOrEqual(fell + 0.5 - 1e-6);
    }
  });
  const blows: [string, HitKind, Partial<MechanicsHitInfo>][] = [
    ['a sword blow', 'swipe', {}],
    ['a shuriken', 'shuriken', {}],
    ['a Fire bolt', 'fire', { thrown: true }],
    ['its splash', 'fire', { thrown: true, splash: true }],
    ['a circle that also hits another', 'spin', { heavy: true }],
    ['a shockwave', 'drop', { heavy: true }],
    ['burning ground', 'fire', {}],
  ];
  it.each(blows)('%s wakes him, 20 runs, five from each of four sides: turned once, nothing lost, the parry shown; then three fight, one at a time, two near', (name, kind, extra) => {
    // (fails if his own receiveHit turned it again: a second `deflect`, a block counted; without standWatch: no parry; if he began at once: under 0.5 s)
    for (let k = 0; k < 20; k++) {
      const side = k % 4, off = (k >> 2) - 2; // (the player in five places, 5.7 to 8.9 m from the well)
      const f = den(k, P(off * 2, 0.6 * (k >> 2)), { pressing: { max: 2, within: 6 } }), r = f.r[0], hp = r.hp(), why = `run ${k}, side ${side}`;
      const turned = () => f.w.events('deflect', (p) => p.targetId === S);
      r.yaw += (side * PI) / 2;
      if (name === 'burning ground') {
        const fire = fireField(f.w.sim.physics);
        fire.ignite(f.w.ctx(), { ownerId: f.w.player.id, faction: 'player', pos: { ...r.pos }, radius: 2, duration: 3, hitKind: 'fire' });
        expect(f.run(3, () => (fire.update(f.w.ctx()), !standsBy(f.w.sim.physics, r))), why).toBe(true);
      } else {
        if (kind === 'spin') expect(f.hit(f.reds[0], kind, extra).applied).toBe(true);
        expect(f.hit(r, kind, extra), why).toMatchObject({ applied: false, damage: 0, deflected: true });
      }
      const struck = f.w.sim.time;
      expect(standsBy(f.w.sim.physics, r), why).toBe(false);
      f.step();
      expect(r.hp(), why).toBe(hp);
      expect(turned().length, why).toBe(1);
      expect(turned()[0].p).toMatchObject({ guard: true, kind });
      expect(r.stats.blocks, 'not counted as a block of his own').toBe(0);
      expect(r.view().parry, why).toBeDefined();
      expect(r.view().anim, why).toBe('recoil');
      const o = watch(f, 5, 2);
      expect(o.two, why).toBe(0);
      expect(o.crowd, why).toBeLessThanOrEqual(4);
      expect(first(f, 15), why).toBeGreaterThanOrEqual(struck + 0.5 - 1e-6);
      expect(f.hit(r, 'heavy', { heavy: true, pierce: true }).applied, 'the next blow hurts him').toBe(true);
    }
  });
  it('the player is berserk: at the well it moves him not at all; once woken he gives ground and starts nothing', () => {
    // (fails if watchFury ran while he waits: he would back away from his post)
    const f = den(0, P(0, 2)), r = f.r[0], v = f.w.player.view.bind(f.w.player);
    f.w.player.view = () => ({ ...v(), berserk: true });
    f.run(3, () => expect(distXZ(r.pos, post)).toBeLessThanOrEqual(0.3));
    expect(standsBy(f.w.sim.physics, r)).toBe(true);
    f.hit(r, 'swipe');
    let moved = 0;
    f.run(4, () => void (moved = Math.max(moved, distXZ(r.pos, post))));
    expect(moved).toBeGreaterThan(0.3);
    expect(f.tells(S)).toEqual([]);
  });
  it('before the battle has begun a blow hurts him as ever, and he does not stand by in it', () => {
    // (fails if anything here read Battle.standBy itself instead of asking standsBy)
    const f = build([sp(S, 0, 8, 'wanderer', { yaw: 0 }), sp(7802, -4, 14, 'blade', { yaw: 0 }), sp(7803, 4, 14, 'blade', { yaw: 0 })], { standBy: [{ id: S, fallen: 1 }] }, P(0, -10)), r = f.r[0], hp = r.hp();
    expect(f.b.reports()[0].state).toBe('waiting');
    expect(f.hit(r, 'swipe').applied).toBe(true);
    expect(r.hp()).toBeLessThan(hp);
    f.step();
    expect(f.b.reports()[0].state).toBe('fighting');
    expect(standsBy(f.w.sim.physics, r)).toBe(false);
  });
  it('THE STEP ASIDE as an opening wakes him, on the Mourners\' measures: to his floor, clear of the player, not round behind him in 3 s, nothing begun on the way: 24 openings', () => {
    // (why: a stealth strike must not open the fight with five enemies inside the sword's reach. Fails without goAside: he stays by the
    // grave; going straight he passes a player at (-2.3, 7.5) at 4.7 m.) All from his post, x and z as in the level (109.3, 562.5):
    const floor = P(-12.3, 9), own = [box3(-4.8, 0, -1.5, 1.2, 0, 4.5), box3(-21.3, 0, 3, -3.3, 0, 15)];
    const comes = [P(-3.8, 15.5), P(-3.1, 11.5), P(-2.3, 7.5), P(-1.5, 5)]; // his way in, from the north
    let there = 0, slowest = 0, backs = 0;
    const why: string[] = [];
    for (let k = 0; k < 24; k++) {
      // every other one opens with a stealth strike: the player right behind one of them, 1.3 to 3.5 m from the ronin
      const a = k * 1.9, he = k % 2 ? P(Math.sin(a) * (1.3 + (k % 5) * 0.55), Math.cos(a) * (1.3 + (k % 5) * 0.55)) : comes[(k / 2) % 4];
      const f = build([sp(S, 0, 0, 'wanderer', { ground: own, yaw: 2.2 }), sp(7802, he.x + 2.5, he.z - 2, 'blade')],
        { ground: [box3(-40, 0, -40, 40, 0, 40)], opening: { quiet: 1.5, first: 7802, alone: 5 } }, he), r = f.r[0];
      const start = distXZ(r.pos, he), n = P((r.pos.x - he.x) / start, (r.pos.z - he.z) / start);
      f.w.alertAll();
      const t0 = f.w.sim.time, busy = () => (r as unknown as { aside: unknown }).aside !== null;
      let near = Infinity, behind = Infinity, blind = 0;
      f.step();
      f.run(6, () => {
        const t = f.w.sim.time - t0;
        near = Math.min(near, distXZ(r.pos, he));
        if (t < 3) behind = Math.min(behind, n.x * (r.pos.x - he.x) + n.z * (r.pos.z - he.z));
        if (t > 0.6 && Math.abs(angleDiff(r.yaw, yawToward(r.pos, he))) > 0.6) blind++;
        return !busy();
      });
      const t = f.w.sim.time - t0, end = distXZ(r.pos, he);
      backs += r.stats.startBacks;
      if (distXZ(r.pos, floor) <= 0.7) {
        there++;
        slowest = Math.max(slowest, t);
      }
      const bad = [near < Math.min(6, start) - 0.15 && `passed him at ${near.toFixed(1)} m`, behind <= 0 && 'round behind him', blind > 6 && `${blind} steps without his eyes on him`, !(end > 6 || end >= start + 3) && `ended ${end.toFixed(1)} m from him`, f.tells(S).length > 0 && 'began something', t > 5.1 && 'never ended'].filter(Boolean);
      if (bad.length) why.push(`run ${k}, from ${start.toFixed(1)} m: ${bad.join(', ')}`);
      expect(f.run(20, () => f.tells(S).length > 0), `run ${k}: then he fights`).toBe(true);
    }
    console.log(`STEP ASIDE: on his floor in ${there} of 24, the slowest after ${slowest.toFixed(1)} s; the 3 m start back needed as well in ${backs} of 24`);
    expect(why).toEqual([]);
    expect(there).toBeGreaterThanOrEqual(12);
  });
  it('the level check lets him into a battle', () => {
    // (fails without his entry in BATTLE_READY)
    const f = build([sp(S, 0, 8, 'wanderer'), sp(7802, 4, 9, 'blade')], { standBy: [{ id: S, fallen: 1 }] });
    expect(battleProblems(f.w.sim.level)).toEqual([]);
  });
});
