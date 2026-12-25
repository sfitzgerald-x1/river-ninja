// THE SORCERER IN A HEART BATTLE (Level.battles): the shared turn, the edge of the ground, and one who stands by. Real sorcerers, reds and a ronin, and
// the real player, who is put back on his spot on every step, stays whole and looks at the nearest sorcerer through the game's camera. What anybody
// begins is read from the published events and from what is still on its way to him.
import { describe, expect, it, vi } from 'vitest';
import { FIXED_DT, type Action, type Battle, type EnemySpawn, type HitKind, type Level, type NinjaClass } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { createShogun } from '../boss';
import { NinjaActor, squadFor } from '../enemies';
import { Battles } from '../enemies/battle';
import { battleProblems, setBattleAsleep, standsBy, wrongSide } from '../shared/battle';
import { inBerserk } from '../shared/berserkRespect';
import { deliverHit, makeHit } from '../shared/damage';
import type { EnemyActor } from '../shared/enemy';
import { SharedTurn } from '../shared/turn';
import { SorcererActor } from './index';
import { SORCERER } from './spells';
import { arena, at, flat, solid, spawn } from './testkit';

const G = 78;
const GAP = 0.4;
const GROUND = [box3(-12, 0, -14, 12, 0, 14)];
type Rules = Partial<Omit<Battle, 'groupId' | 'gap'>>;
const one = (id: number, x: number, z: number, cls: NinjaClass = 'sorcerer', extra: Partial<EnemySpawn> = {}): EnemySpawn => spawn(id, at(x, extra.fightAt ? 4 : 0, z), 0, { groupId: G, ...extra }, cls);

function build(enemies: EnemySpawn[], rules: Rules | null, he: Vec3 = at(0, 0, 8), level: Partial<Level> = {}) {
  const l = flat({ extra: { ...level, ...(rules ? { battles: [{ groupId: G, gap: GAP, ...rules }] } : {}) } });
  l.spawns.enemies = enemies;
  const w = arena(enemies, he, { level: l, yaw: Math.PI, maxHp: 500 });
  const thrownBy = new Map<number, number>();
  w.sim.events.on('throw', (e) => void thrownBy.set(e.projectileId, e.ownerId));
  const f = {
    w,
    s: w.sorcerers,
    b: new Battles(l),
    he: { ...he },
    /** he turns away from them */
    away: false,
    /** what he presses in the next step */
    press: [] as Action[],
    turn: () => squadFor(w.sim.physics, G).turn!,
    casts: () => w.sorcerers.reduce((n, s) => n + s.stats.casts.fan + s.stats.casts.ring, 0),
    step(): void {
      const p = w.player.pos;
      Object.assign(p, f.he);
      const near = w.sorcerers.filter((s) => s.alive()).sort((a, b) => distXZ(a.pos, p) - distXZ(b.pos, p))[0] ?? w.enemies[0];
      w.step(scriptedInput([], f.press.splice(0), [], Math.atan2(near.pos.x - p.x, near.pos.z - p.z) + (f.away ? Math.PI : 0)));
      f.b.step(w.ctx());
    },
    run(secs: number, each: () => boolean | void = () => {}): boolean {
      for (let k = 0; k < Math.round(secs / FIXED_DT); k++) {
        f.step();
        if (each() === true) return true;
      }
      return false;
    },
    /** In a warning or a strike, or something thrown of his still on its way. */
    live: (e: EnemyActor): boolean => {
      if (e instanceof SorcererActor) return (e.alive() && e.debug().act === 'charge') || (e as unknown as { fire: { inAir(): boolean } }).fire.inAir();
      if (e.alive() && (e instanceof NinjaActor ? (['windup', 'strike', 'throwWindup'] as string[]).includes(e.debug().action) : (['startup', 'active'] as string[]).includes(e.view().attackPhase ?? ''))) return true;
      return w.sim.projectiles.some((q) => {
        const v = q.view();
        return thrownBy.get(q.id) === e.id && q.alive() && !v.stuck && (w.player.pos.x - v.pos.x) * v.vel.x + (w.player.pos.z - v.pos.z) * v.vel.z > 0;
      });
    },
    hit: (e: EnemyActor, kind: HitKind, damage = 1, extra: object = {}) => deliverHit(w.ctx(), e, { ...makeHit(w.player, e, { kind, damage, knockback: 3 }), ...extra }),
    whole: () => w.enemies.forEach((e) => {
      const h = (e as unknown as { health: { hp: number; max: number } }).health;
      if (e.alive()) h.hp = h.max;
    }),
  };
  f.step();
  w.alertAll();
  return f;
}
const say = (t: string) => console.log(`[battle] ${t}`);
type Fight = ReturnType<typeof build>;
/** `secs` of fighting: steps with two attacks at once, the longest quiet and the longest wait (after 4 s), and how often each has begun. */
function watch(f: Fight, secs: number) {
  const out = { two: 0, quiet: 0, waited: 0, begun: new Map<number, number>(), /** the longest wait: whose, until when, and who had the turn meanwhile */ wait: '' };
  const turns: { id: number; from: number; to: number }[] = [];
  let longest = { id: 0, to: 0, s: 0 };
  const was = new Map<number, boolean>();
  let quiet = 0;
  let k = 0;
  f.run(secs, () => {
    f.whole();
    const live = f.w.enemies.filter(f.live);
    if (live.length > 1) out.two++;
    for (const e of f.w.enemies) {
      const now = live.includes(e);
      if (now && !was.get(e.id)) out.begun.set(e.id, (out.begun.get(e.id) ?? 0) + 1);
      was.set(e.id, now);
      const s = k > 240 ? f.turn().waited(e.id, f.w.sim.time) : 0;
      if (s > longest.s) longest = { id: e.id, to: f.w.sim.time, s };
    }
    const id = f.turn().current();
    const last = turns[turns.length - 1];
    if (id !== null && last?.id === id && f.w.sim.time - last.to < 1.5 * FIXED_DT) last.to = f.w.sim.time;
    else if (id !== null) turns.push({ id, from: f.w.sim.time, to: f.w.sim.time });
    quiet = live.length ? 0 : quiet + FIXED_DT;
    if (k++ > 240) out.quiet = Math.max(out.quiet, quiet);
  });
  out.waited = longest.s;
  out.wait = `${longest.id} from ${(longest.to - longest.s).toFixed(1)} to ${longest.to.toFixed(1)} s, meanwhile `
    + turns.filter((t) => t.to > longest.to - longest.s && t.from < longest.to).map((t) => `${t.id} ${t.from.toFixed(1)}-${t.to.toFixed(1)}`).join(', ');
  return out;
}
const said = (name: string, f: Fight, o: ReturnType<typeof watch>, secs: number) =>
  console.log(`TURN ${name}: ${[...o.begun].map(([id, n]) => `${id} ${((n * 60) / secs).toFixed(1)}/min`).join(', ')}; two at once ${o.two} steps, longest quiet ${o.quiet.toFixed(1)} s, longest wait ${o.waited.toFixed(1)} s, overran ${f.turn().stats.overran}, clashes ${f.turn().stats.clashes}`);

/** THE LEAD'S BAR FOR A BATTLE (one attack at a time, a spell to its last bolt, is the user's own rule; so his mates begin fewer than beside a silent one,
 *  about half as many, and that is the turn at work): nobody begins more than his equal share of them all and ten points, nobody who is ready waits longer
 *  than 5.5 s, and never does nobody attack for more than 3 s. (It was 4 s while he threw one three. A turn of his is now 1.7 s of warning, 1.6 s in which
 *  the nine leave him and up to 1.8 s until the last is down: 4.0 to 5.1 s, and nobody else begins in it) */
function fair(o: ReturnType<typeof watch>, members: number): void {
  const all = [...o.begun.values()].reduce((a, b) => a + b, 0);
  expect(o.begun.size).toBe(members);
  expect(Math.max(...o.begun.values()) / all).toBeLessThanOrEqual(1 / members + 0.1);
  expect(o.waited).toBeLessThanOrEqual(5.5);
  expect(o.quiet).toBeLessThanOrEqual(3);
}

describe('the sorcerer and the shared turn', () => {
  it('without a battle no function of the turn is ever called; in one they are', () => {
    const proto = SharedTurn.prototype as unknown as Record<string, () => void>;
    const spies = Object.getOwnPropertyNames(proto).filter((n) => n !== 'constructor' && typeof Object.getOwnPropertyDescriptor(proto, n)?.value === 'function').map((n) => vi.spyOn(proto, n));
    const calls = () => spies.reduce((n, s) => n + s.mock.calls.length, 0);
    const plain = build([one(7801, 0, 0)], null);
    plain.run(20);
    expect(plain.casts()).toBeGreaterThan(2);
    expect(calls()).toBe(0);
    build([one(7801, 0, 0)], {}).run(10);
    expect(calls()).toBeGreaterThan(0);
    for (const s of spies) s.mockRestore();
  });
  it('alone in a battle he casts as often as outside one', () => {
    const n = [null, { ground: GROUND }].map((rules) => {
      const f = build([one(7801, 0, 0)], rules);
      f.run(60);
      return f.casts();
    });
    console.log(`TURN sorcerer alone, 60 s: ${n[0]} spells outside a battle, ${n[1]} in one`);
    expect(n[0]).toBeGreaterThan(8);
    expect(Math.abs(n[1] - n[0])).toBeLessThanOrEqual(0.1 * n[0]);
  });
  const parties: [string, () => EnemySpawn[]][] = [
    ['sorcerer and a red', () => [one(7801, 0, 0), one(7802, 4, 2, 'blade')]],
    ['two sorcerers and a red', () => [one(7801, -5, 0), one(7802, 5, 0), one(7803, 0, 2, 'blade')]],
    ['the den: a ronin, a red and a sorcerer', () => [one(7801, -5, 0), one(7802, 4, 2, 'wanderer'), one(7803, 0, 1, 'blade')]],
  ];
  for (const [name, who] of parties)
    it(`${name}: one attack at a time, a spell to its last bolt, and everybody gets his turn`, { timeout: 120_000 }, () => {
      for (let k = 0; k < 5; k++) {
        const f = build(who(), { ground: GROUND }, at(k - 2, 0, 7 + (k % 3)));
        const o = watch(f, 40);
        said(`${name}, ${k + 1}`, f, o, 40);
        console.log(`TURN   the longest wait: ${o.wait}`);
        expect(o.two).toBe(0);
        expect(f.turn().stats).toMatchObject({ overran: 0, clashes: 0 });
        fair(o, who().length);
      }
    });
  it('beside two reds nobody has more than his share of the turns, and nobody waits long for his', { timeout: 240_000 }, () => {
    for (let k = 0; k < 10; k++) {
      const f = build([one(7801, 0, 0), one(7802, 4, 2, 'blade'), one(7803, -4, 2, 'blade')], { ground: GROUND }, at((k % 5) - 2, 0, 6 + (k % 4)));
      const o = watch(f, 60);
      said(`two reds and a sorcerer, ${k + 1}`, f, o, 60);
      expect(o.two).toBe(0);
      fair(o, 3);
    }
  });
  it('killed while his bolts fly, his turn ends when the last of them is gone, not before', () => {
    const f = build([one(7801, 0, 0), one(7802, 4, 2, 'blade')], { ground: GROUND });
    const s = f.s[0];
    const thrown = () => f.w.events('throw', (e) => e.ownerId === 7801).length;
    expect(f.run(30, () => thrown() === 3)).toBe(true);
    // (a shuriken: he is still in his cast, and before the sword he would be gone)
    expect(f.hit(s, 'shuriken', 999)).toMatchObject({ applied: true, killed: true });
    expect(s.alive()).toBe(false);
    let flying = 0;
    let after = 0;
    f.run(3, () => {
      const air = (s as unknown as { fire: { inAir(): boolean } }).fire.inAir();
      if (air) {
        flying++;
        expect(f.turn().current()).toBe(7801);
      } else if (f.turn().current() === 7801) after++;
    });
    expect(thrown()).toBe(3); // (the six he had not thrown yet stay with him)
    expect(flying).toBeGreaterThan(30);
    expect(after).toBeLessThanOrEqual(1); // (what flies is moved after him: he sees it gone on his next step)
  });
  it('his warning struck at again and again, broken because the player\'s Berserk drives him off, or ended by his death: the turn is his to the end and nobody\'s after it', () => {
    const f = build([one(7801, 0, 0), one(7802, 4, 2, 'blade')], { ground: GROUND });
    const s = f.s[0];
    f.w.kit.combat.grantAbility?.('berserk');
    const charges = (t: number) => f.run(40, () => (f.whole(), s.debug().act === 'charge' && s.debug().actT > t && !s.debug().warping));
    // --- shurikens and the sword: neither ends his cast, and through it all the turn is his
    for (let k = 0; k < 4; k++) {
      expect(charges(0.7)).toBe(true);
      const casts = f.casts();
      for (let n = 0; n < 6 && f.casts() === casts; n++) {
        f.hit(s, n % 2 ? 'swipe' : 'shuriken');
        f.run(0.15, () => f.whole());
        expect(s.debug().act).not.toBe('none');
        expect(f.turn().current()).toBe(7801);
      }
      expect(f.run(5, () => (f.whole(), f.casts() > casts)), 'the spell still comes').toBe(true);
      f.run(5, () => f.whole());
    }
    expect(s.stats.broken).toBe(0);
    // --- BERSERK: more than half his health lost to it, and he breaks off
    expect(charges(0.2)).toBe(true);
    expect(f.run(0.5, () => {
      f.whole();
      if (inBerserk(f.w.player)) return true;
      f.press = ['ability1'];
    })).toBe(true);
    f.step(); // (he has seen it)
    expect(s.debug().act).toBe('charge');
    expect(f.turn().current()).toBe(7801);
    f.whole();
    expect(f.hit(s, 'shuriken', SORCERER.hp / 2 + 2)).toMatchObject({ applied: true, killed: false });
    expect(s.debug().act).toBe('none');
    expect(f.w.events('enemyTelegraph', (e) => e.enemyId === 7801).at(-1)!.p.duration).toBe(0);
    f.step();
    expect(f.turn().current()).not.toBe(7801);
    expect(f.run(15, () => {
      f.whole();
      if (!inBerserk(f.w.player)) return true;
      expect(f.turn().current()).not.toBe(7801); // (he begins nothing while it runs)
    })).toBe(true);
    // --- his death
    expect(charges(0.7)).toBe(true);
    expect(f.turn().current()).toBe(7801);
    expect(f.hit(s, 'shuriken', 999)).toMatchObject({ applied: true, killed: true });
    f.step();
    expect(f.turn().current()).not.toBe(7801);
    expect(f.turn().stats).toMatchObject({ overran: 0, clashes: 0 });
  });
  // (the review: his bolts were gone with him, and the turn stayed his for five seconds)
  it('taken out by the game in his warning or while his bolts fly, he leaves the turn free on that very step', () => {
    for (const flying of [false, true]) {
      const f = build([one(7801, 0, 0), one(7802, 11, -12, 'sorcerer')], { ground: GROUND });
      const s = f.s[0];
      const thrown = () => f.w.sim.projectiles.some((q) => q.alive() && !q.view().stuck);
      expect(f.run(60, () => (f.whole(), f.turn().current() === 7801 && (flying ? s.debug().act !== 'charge' && thrown() : s.debug().act === 'charge' && s.debug().actT > 0.3)))).toBe(true);
      s.retire(f.w.ctx());
      expect(f.turn().current()).toBeNull();
      const gone = f.w.sim.time;
      let next = Infinity;
      f.run(4, () => {
        if (f.turn().current() !== null || f.turn().ask(7803, f.w.sim.time)) next = f.w.sim.time; // (his mate, or anybody who asks)
        return next < Infinity;
      });
      expect(next - gone).toBeLessThan(GAP + 0.1);
      expect(f.turn().stats).toMatchObject({ overran: 0, clashes: 0 });
    }
  });
});

describe('his battle falls asleep in a boss\'s fight (callOff)', () => {
  it('a real Shogun: as he takes up his fight the battle sleeps, the bolts in the air come down and nothing follows; once he has fallen the sorcerer casts again', () => {
    const f = build([one(7801, 0, 0)], {}, at(0, 0, 10));
    const s = f.s[0];
    const king = createShogun({ ...spawn(60, at(0, 0, 18), Math.PI, { groupId: 9 }), kind: 'shogun', class: undefined }, f.w.sim.level, {} as never) as EnemyActor & { bossInfo(): { engaged: boolean }; hp(): number };
    const state = () => f.b.reports()[0].state;
    const flying = () => (s as unknown as { fire: { inAir(): boolean } }).fire.inAir();
    const thrown = () => f.w.events('throw', (e) => e.ownerId === 7801).length;
    // (the sorcerer fights; then the Shogun comes in, 8 m from the player, at his own post)
    expect(f.run(40, () => (f.whole(), thrown() > 0 && flying()))).toBe(true);
    expect(state()).not.toBe('asleep');
    const [casts, bolts] = [f.casts(), thrown()];
    f.w.sim.add(king);
    king.notice(f.w.ctx(), { ...f.w.player.pos }, 'group');
    expect(f.run(3, () => king.bossInfo().engaged), 'he takes up his fight').toBe(true);
    f.step();
    expect(state()).toBe('asleep');
    // --- 8 s of his fight: what was in the air has come down, the turn is free, and the sorcerer begins nothing
    f.run(8, () => f.whole());
    expect(king.bossInfo().engaged, 'he still fights').toBe(true);
    expect([state(), flying(), f.turn().current(), f.casts(), thrown()]).toEqual(['asleep', false, null, casts, bolts]);
    // --- the Shogun falls
    for (let k = 0; k < 200 && king.hp() > 0; k++) {
      f.hit(king, 'swipe', 400, { heavy: true });
      f.step();
    }
    expect(king.hp()).toBeLessThanOrEqual(0);
    const down = f.w.sim.time;
    expect(f.run(30, () => (f.whole(), f.casts() > casts)), 'he casts again').toBe(true);
    say(`a real Shogun: asleep in his fight, no spell in 8 s; ${(f.w.sim.time - down).toFixed(1)} s after his fall the sorcerer casts again`);
    expect(f.turn().stats).toMatchObject({ overran: 0, clashes: 0 });
  });
  const sleep = (f: Fight) => {
    setBattleAsleep(f.w.sim.physics, G, true);
    f.s[0].callOff(f.w.ctx());
  };
  const tells = (f: Fight, type: 'groundTell' | 'groundTellCancel') => f.w.events(type, (e) => e.ownerId === 7801).length;
  it.each([['a fan', at(0, 0, 9)], ['the ring', at(0, 0, 3)]] as const)('while he charges %s the warning is over and the turn free in that step, and nothing of it comes', (_, he) => {
    const f = build([one(7801, 0, 0)], {}, he);
    const s = f.s[0];
    expect(f.run(40, () => (f.whole(), s.debug().act === 'charge' && s.debug().actT > 0.5))).toBe(true);
    const open = tells(f, 'groundTell') - tells(f, 'groundTellCancel') - f.w.events('groundTellLit', (e) => e.ownerId === 7801).length;
    const [casts, hits] = [f.casts(), f.w.events('hit', (e) => e.targetId === f.w.player.id).length];
    sleep(f);
    expect(f.turn().current()).toBeNull();
    expect(!!s.view().telegraph).toBe(false);
    if (open > 0) expect(f.w.events('groundTellCancel', (e) => e.ownerId === 7801).length).toBeGreaterThan(0);
    f.run(6);
    expect(f.casts()).toBe(casts);
    expect(f.w.events('hit', (e) => e.targetId === f.w.player.id).length).toBe(hits);
    expect(f.turn().stats).toMatchObject({ overran: 0, clashes: 0 });
  });
  it('bolts in the air still land, with their marks, and the turn is his to the last of them; then he begins nothing more', () => {
    const f = build([one(7801, 0, 0)], {}, at(0, 0, 10));
    const s = f.s[0];
    const flying = () => f.w.sim.projectiles.filter((q) => q.alive() && !q.view().stuck).length;
    expect(f.run(40, () => (f.whole(), flying() === 3))).toBe(true);
    const [cancelled, hits, casts] = [tells(f, 'groundTellCancel'), f.w.events('hit', (e) => e.targetId === f.w.player.id).length, f.casts()];
    sleep(f);
    expect(flying()).toBe(3);
    expect(tells(f, 'groundTellCancel')).toBe(cancelled);
    f.run(4, () => {
      if ((s as unknown as { fire: { inAir(): boolean } }).fire.inAir()) expect(f.turn().current()).toBe(7801);
      return f.turn().current() === null;
    });
    expect(f.turn().current()).toBeNull();
    expect(f.w.events('hit', (e) => e.targetId === f.w.player.id).length).toBeGreaterThan(hits);
    f.run(8);
    expect(f.casts()).toBe(casts);
    expect(f.turn().stats).toMatchObject({ overran: 0, clashes: 0 });
  });
});

describe('the edge of the ground', () => {
  const inside = (p: Vec3) => p.x >= -12 && p.x <= 12 && p.z >= -14 && p.z <= 14;
  it('struck toward it with a heavy blow again and again he stays over it and goes on casting, 20 runs', { timeout: 120_000 }, () => {
    for (let k = 0; k < 20; k++) {
      const f = build([one(7801, 9, 0)], { ground: GROUND }, at(2, 0, (k % 5) - 2));
      const s = f.s[0];
      let n = 0;
      f.run(20, () => {
        f.whole();
        if (++n % 90 === 0) f.hit(s, 'swipe', 1, { heavy: true, knockback: { x: 9, y: 0, z: 0 } });
        expect(inside(s.pos), `run ${k}: ${s.pos.x.toFixed(2)}, ${s.pos.z.toFixed(2)}`).toBe(true);
      });
      f.run(12, () => f.whole());
      expect(f.casts(), `run ${k}`).toBeGreaterThan(0);
    }
  });
  it('the player outside it: he stays inside, begins nothing and hears nothing; back on it, he goes on', () => {
    const f = build([one(7801, 0, 0)], { ground: GROUND }, at(0, 0, 10));
    const s = f.s[0];
    f.run(8, () => f.whole());
    const n = f.casts();
    expect(n).toBeGreaterThan(0);
    f.he = at(0, 0, 17);
    let begun = 0;
    let was = s.debug().act === 'charge';
    f.run(6, () => {
      const now = s.debug().act === 'charge';
      if (now && !was) begun++;
      was = now;
      expect(inside(s.pos)).toBe(true);
    });
    expect(begun).toBe(0);
    f.he = at(0, 0, 10);
    expect(f.run(20, () => f.casts() > n + 1)).toBe(true);
  });
  it('one from outside the battle neither sees nor hears the player on its ground, casts nothing at him, and never flies in over it', () => {
    const f = build([one(7801, 0, 0), one(9001, 0, 24, 'sorcerer', { groupId: 90 })], { ground: GROUND }, at(0, 0, 10));
    const out = f.w.sorcerers.find((s) => s.id === 9001)!;
    f.run(25, () => {
      f.whole();
      expect(inside(out.pos)).toBe(false);
    });
    expect(out.stats.casts.fan + out.stats.casts.ring).toBe(0);
  });
  // (the review: he waits high up in one place and fights over another, both on the ground, but the straight way between them is not)
  it('on his way from a high post to where he fights he does not leave the ground either: he stops at its edge; where the way lies on it he goes over', () => {
    const post = { solids: [solid(box3(-1, 0, -1, 1, 4, 1), { tag: 'trunk' })] };
    for (const [ground, over] of [[[box3(-4, 0, -6, 0.55, 0, 6), box3(3, 0, -6, 14, 0, 6)], false], [[box3(-4, 0, -6, 14, 0, 6)], true]] as const) {
      const f = build([one(7801, 0, 0, 'sorcerer', { fightAt: at(8, 0, 0) })], { ground: [...ground] }, at(8, 0, 0), post);
      const s = f.s[0];
      let [away, far] = [0, 0];
      f.run(20, () => {
        f.whole();
        f.w.alertAll();
        if (wrongSide(f.w.sim.physics, s, s.pos.x, s.pos.z)) away++;
        far = Math.max(far, s.pos.x);
      });
      expect(away).toBe(0);
      if (over) expect(far).toBeGreaterThan(3);
      else expect(far).toBeLessThan(0.56);
    }
  });
  it('the ground takes the place of his leash; without a battle he does not cast at one that far from his post', () => {
    const far = [box3(-12, 0, -14, 12, 0, 60)];
    const n = [{ ground: far }, null].map((rules) => {
      const f = build([one(7801, 0, 0)], rules, at(0, 0, 10));
      f.run(6);
      const before = f.casts();
      for (let z = 10; z < 40; z += 0.09) {
        f.he = at(0, 0, z);
        f.step();
      }
      f.run(25, () => f.w.alertAll());
      return f.casts() - before;
    });
    expect(SORCERER.leash).toBeLessThan(40);
    expect(n[0]).toBeGreaterThan(1);
    expect(n[1]).toBeLessThan(n[0]);
  });
});

describe('one who stands by', () => {
  const rules: Rules = { ground: GROUND, standBy: [{ id: 7801, fallen: 1 }] };
  it('he keeps his post on his feet, looks at the player and starts nothing; a mate down, he rises and casts', () => {
    const f = build([one(7801, 0, 0), one(7802, 4, 2, 'blade')], rules);
    const s = f.s[0];
    f.run(15, () => {
      f.whole();
      expect(standsBy(f.w.sim.physics, s)).toBe(true);
      expect(distXZ(s.pos, at(0, 0, 0))).toBeLessThan(0.2);
      expect(s.debug().lift).toBeLessThan(0.3);
    });
    expect(f.casts()).toBe(0);
    f.hit(f.w.enemies.find((e) => e.id === 7802)!, 'swipe', 999);
    expect(f.run(20, () => f.casts() > 0)).toBe(true);
    expect(s.debug().lift).toBeGreaterThan(2);
  });
  it('a blow at him costs him nothing and wakes him: then he fights', () => {
    const f = build([one(7801, 0, 0), one(7802, 4, 2, 'blade')], rules);
    const s = f.s[0];
    f.run(3, () => f.whole());
    const hp = s.hp();
    f.hit(s, 'shuriken', 8);
    expect(s.hp()).toBe(hp);
    f.run(1);
    expect(standsBy(f.w.sim.physics, s)).toBe(false);
    expect(f.run(20, () => (f.whole(), f.casts() > 0))).toBe(true);
  });
  it('the level check lets him into a battle', () => {
    const l = flat({ extra: { battles: [{ groupId: G, gap: GAP, ground: GROUND }] } });
    l.spawns.enemies = [one(7801, 0, 0)];
    expect(battleProblems(l)).toEqual([]);
  });
});

it('a player who stands still: bolts alone while a mate of his is alive (a ring is over sooner, and his share of the turns would grow); the ring too once he is the last', () => {
  const f = build([one(7801, 0, 0), one(7802, 5, 2, 'blade')], { ground: GROUND }, at(0, 0, 9));
  f.run(30, () => f.whole());
  expect(f.s[0].stats.casts.fan).toBeGreaterThan(2);
  expect(f.s[0].stats.casts.ring).toBe(0);
  f.hit(f.w.enemies.find((e) => e.id === 7802)!, 'swipe', 999);
  f.run(30, () => f.whole());
  expect(f.s[0].stats.casts.ring).toBeGreaterThan(2);
});

it('put into deep water behind a steep bank outside his battle ground, he flies back onto dry ground inside within 3 s, 20 of 20, and casts again', () => {
  const river = { points: [{ x: -16, y: -30 }, { x: -16, y: 30 }], widths: [8, 8], surfaceY: [-0.2, -0.2], flow: 0 };
  const f = build([one(7801, 0, 0)], { ground: GROUND }, at(0, 0, 8), { rivers: [river] });
  // (steep bank at x = -12..-14: terrain drops from 0 to -2)
  const origH = f.w.sim.physics.terrainHeight.bind(f.w.sim.physics);
  (f.w.sim.physics as { terrainHeight: typeof origH }).terrainHeight = (x, z) => (x < -14 ? -2 : x < -12 ? -(x + 12) : origH(x, z));
  const s = f.s[0];
  let worst = 0;
  for (let k = 0; k < 20; k++) {
    Object.assign(s.pos, at(-16 + 0.25 * Math.sin(k * 2.4), 3, 2 * Math.cos(k * 2.4)));
    Object.assign(s.vel, { x: 0, y: 0, z: 0 });
    const t0 = f.w.sim.time;
    const back = f.run(4, () => {
      f.whole();
      return s.pos.x >= -12 && s.pos.x <= 12 && s.pos.z >= -14 && s.pos.z <= 14 && (f.w.sim.physics.waterAt(s.pos.x, s.pos.z)?.depth ?? 0) <= 0.05 && s.awareness() === 'alert';
    });
    expect(back, `run ${k}: back on dry ground inside`).toBe(true);
    worst = Math.max(worst, f.w.sim.time - t0);
  }
  const before = f.casts();
  expect(f.run(15, () => (f.whole(), f.casts() > before)), 'casts again').toBe(true);
  expect(worst).toBeLessThanOrEqual(3);
  console.log(`[battle] put into deep water outside his battle ground (20 tries): back on dry ground inside in ${worst.toFixed(2)} s at worst, and casts again`);
});
