// A RED ANSWERS A PLAYER HE CANNOT REACH (EnemySpawn.answersUnreachable, answer.ts): he throws back, or he hides, and what he
// can neither answer nor escape stops hurting him. The ledge is steep TERRAIN, 4.5 m over the floor (no solid: no climb link).
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Action, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, dist3, distXZ, norm3, sub3, type Vec3 } from '../../core/math';
import { createShuriken } from '../combat';
import { deliverHit, makeHit } from '../shared/damage';
import { throwShuriken } from '../shared/enemy';
import { chestOf, yawToward } from '../shared/targeting';
import { stubShuriken } from '../shared/testing/stubs';
import { NINJA } from '../shared/tuning';
import { Answer, ANSWER } from './answer';
import type { NinjaActor } from './index';
import { PURSUIT } from './nav';
import { at, flatLevel, setup, solid, spawn, zone, type World } from './testkit';

const PI = Math.PI;
const mesa = (x: number, z: number) => (Math.abs(x) <= 12 && z >= 8 && z <= 22 ? 4.5 : 0);
/** At its rim, 0.6 m back: he sees the floor from about 2 m before the face. */
const RIM = at(0, 4.52, 8.6);
const FIELD = { answersUnreachable: true } as const;
const inner = (n: NinjaActor) => n as unknown as { answer: Answer | null; role: string; throwCooldown: number; unreachable: boolean; unreachableT: number; ambushStrikeAt: number; action: string };
/** What the answer keeps to itself. */
interface Mind {
  him: { pos: Vec3; time: number; grounded: boolean; stand: Vec3 | null } | null;
  verdict: { at: Vec3; me: Vec3 } | null;
  ask: object | null;
  fresh: boolean;
  forced: boolean;
  lost: number;
  none: object | null;
  search: { k: number; from: Vec3; spare: Vec3 | null; since: number } | null;
}
const mind = (n: NinjaActor) => inner(n).answer as unknown as Mind;
const answerOf = (n: NinjaActor): Answer => inner(n).answer!;
const shoot = (w: World, n: NinjaActor) => deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'shuriken', damage: 8, knockback: 0 }));
/** A real flight from his chest: it may miss, and what it hits is heard. */
function toss(w: World, n: NinjaActor): void {
  const pos = w.player.center(), d = norm3(sub3(chestOf(n), pos));
  throwShuriken(w.ctx(), stubShuriken, { ownerId: w.player.id, faction: 'player', hitKind: 'shuriken', damage: 8, pos, vel: { x: d.x * 38, y: d.y * 38, z: d.z * 38 } });
}
const wake = (w: World) => w.ninjas.forEach((n) => n.notice(w.ctx(), { ...w.player.pos }, 'sight'));
/** … alert at once, as by a mate's shout (`wake` only makes them suspicious: beyond 16 m they must first come nearer to see him). */
const rouse = (w: World) => w.ninjas.forEach((n) => n.notice(w.ctx(), { ...w.player.pos }, 'group'));
/** One step; the player never dies of it. */
function step(w: World, input = scriptedInput()): void {
  w.player.health.hp = w.player.health.max;
  w.step(input);
}
const steps = (w: World, n: number) => {
  for (let i = 0; i < n; i++) step(w);
};
/** … and none of them throws meanwhile (an answer would clear what they have lost). */
const quiet = (w: World, n: number) => {
  for (let i = 0; i < n; i++) {
    for (const m of w.ninjas) inner(m).throwCooldown = 99;
    step(w);
  }
};
/** Steps until he has a verdict, or this one; what it is. */
function verdict(w: World, n: NinjaActor, want: string | null = null, max = 400): string | null {
  const way = () => answerOf(n).state().way;
  for (let i = 0; i < max && (want ? way() !== want : way() === null); i++) quiet(w, 1);
  return way();
}
const bolt = (w: World, n: NinjaActor, damage: number, knockback: number) => deliverHit(w.ctx(), n, { ...makeHit(w.player, n, { kind: 'fire', damage, knockback, heavy: true }), thrown: true });
const TURNED = { applied: false, damage: 0, deflected: true };
/** The two events of a throw of his from `from` that strikes a solid at `at` (none: it has not struck yet). */
function flight(w: World, id: number, from: Vec3, to: Vec3, struck: boolean): void {
  const d = norm3(sub3(to, from));
  w.sim.events.emit('throw', { ownerId: w.player.id, projectileId: id, pos: { ...from }, vel: { x: d.x * 38, y: d.y * 38, z: d.z * 38 } });
  if (struck) w.sim.events.emit('projectileImpact', { projectileId: id, pos: { ...to }, normal: at(0, 1, 0), onEntity: false });
}
const line = (w: World, n: NinjaActor) => w.sim.physics.lineOfSight(w.player.center(), chestOf(n));
const answersBy = (w: World, id: number) => w.events('throw', (p) => p.ownerId === id).length + w.events('enemyTelegraph', (p) => p.enemyId === id && p.kind === 'slash').length;
/** Neither his chest nor his head in the line of the player's hand or eye. */
function hid(w: World, n: NinjaActor): boolean {
  const b = w.player.bounds(), eye = { x: w.player.pos.x, y: b.max.y - 0.1, z: w.player.pos.z }, head = { x: n.pos.x, y: n.bounds().max.y - 0.1, z: n.pos.z };
  return [w.player.center(), eye].every((e) => [chestOf(n), head].every((t) => !w.sim.physics.lineOfSight(e, t)));
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a red answers a player he cannot reach', () => {
  it('without the field nothing of it runs', () => {
    const spies = (Object.getOwnPropertyNames(Answer.prototype) as (keyof Answer)[]).filter((k) => (k as string) !== 'constructor').map((k) => vi.spyOn(Answer.prototype, k as 'answered'));
    expect(spies.length).toBeGreaterThan(8);
    const w = setup([spawn(1, at(-2, 0, -6), 0), spawn(2, at(2, 0, -7), 0)], RIM, flatLevel([], [], mesa), PI);
    step(w);
    wake(w);
    for (let i = 0; i < 600; i++) {
      step(w);
      if (i % 50 === 0) for (const n of w.ninjas) if (n.alive()) toss(w, n);
    }
    expect(w.ninjas.every((n) => inner(n).answer === null)).toBe(true);
    for (const s of spies) expect(s).not.toHaveBeenCalled();
  });

  /** He has stood on the rim in view for 1 s; then one hit. */
  const oneHit = (field: boolean) => {
    const w = setup([spawn(1, at(0, 0, -6), 0, field ? FIELD : {})], RIM, flatLevel([], [], mesa), PI), n = w.ninjas[0];
    step(w);
    wake(w);
    steps(w, 60);
    expect(inner(n).role, 'he holds the sword role').toBe('melee');
    expect(line(w, n)).toBe(true);
    expect(distXZ(n.pos, w.player.pos)).toBeLessThan(NINJA.throwRangeMax);
    if (field) {
      console.log(`ANSWER steps ${answerOf(n).steps}: the ledge, seen for 1 s before the hit`);
      expect(answerOf(n).state().way, 'he knows it at the hit').toBe('no');
    }
    inner(n).throwCooldown = 0;
    expect(shoot(w, n).applied).toBe(true);
    steps(w, 60);
    return w.events('throw', (p) => p.ownerId === 1).length;
  };
  it('hit once within range and line, he throws within 1 s although he held the sword role; without the field he does not', () => {
    expect(oneHit(true)).toBe(1);
    expect(oneHit(false)).toBe(0);
  });

  it('beyond his range two reds are out of the line within 1.5 s, each in his own place, and stay; when he jumps down they fight', () => {
    const w = setup([spawn(1, at(1, 0, -12.5), 0, FIELD), spawn(2, at(-1, 0, -12.5), 0, FIELD)], RIM, flatLevel([solid(box3(3, 0, -12, 6, 2.4, -11)), solid(box3(-6, 0, -12, -3, 2.4, -11))], [], mesa), PI);
    step(w);
    wake(w);
    for (let i = 0; i < 40 && w.ninjas.some((n) => answerOf(n).state().way === null); i++) step(w);
    for (const n of w.ninjas) {
      expect(answerOf(n).state().way).toBe('no');
      expect(distXZ(n.pos, w.player.pos)).toBeGreaterThan(NINJA.throwRangeMax);
      shoot(w, n);
    }
    steps(w, 90);
    for (let i = 0; i < 240; i++) {
      step(w);
      for (const n of w.ninjas) expect(hid(w, n), `${n.id} at ${JSON.stringify(n.pos)}, step ${i}`).toBe(true);
    }
    expect(distXZ(w.ninjas[0].pos, w.ninjas[1].pos)).toBeGreaterThan(1);
    // down over the rim and up to the first of them
    const n = w.ninjas[0];
    for (let i = 0; i < 600 && !w.events('enemyTelegraph', (p) => p.kind === 'slash').length; i++) {
      const go = distXZ(n.pos, w.player.pos) > 1.8;
      step(w, scriptedInput(go ? ['forward'] : [], [], [], yawToward(w.player.pos, n.pos)));
    }
    expect(w.player.pos.y).toBeLessThan(1);
    expect(w.events('enemyTelegraph', (p) => p.kind === 'slash').length, 'they fight him').toBeGreaterThan(0);
    expect(w.ninjas.some((m) => !answerOf(m).state().active)).toBe(true);
  });

  it('a box he can climb: he climbs as without the field, step for step', () => {
    const level = flatLevel([{ ...solid(box3(-3, 0, 4, 3, 3.5, 10)), climbable: true }]);
    const a = setup([spawn(1, at(0, 0, -6), 0, FIELD)], at(0, 3.52, 7), level, PI), b = setup([spawn(1, at(0, 0, -6), 0)], at(0, 3.52, 7), level, PI);
    let up = -1;
    for (let i = 0; i < 900 && up < 0; i++) {
      for (const w of [a, b]) {
        step(w);
        if (i === 0) wake(w);
        if (i === 50) shoot(w, w.ninjas[0]);
      }
      expect(a.ninjas[0].pos, `step ${i}`).toEqual(b.ninjas[0].pos);
      expect(a.ninjas[0].hp()).toBe(b.ninjas[0].hp());
      if (a.ninjas[0].pos.y > 3.45 && a.ninjas[0].view().grounded) up = i;
    }
    expect(up, 'he is up').toBeGreaterThan(0);
    expect(answerOf(a.ninjas[0]).state()).toMatchObject({ active: false, way: 'yes' });
  });

  /** 15 steps of 0.38 m on 0.52 m (36 degrees) up to a deck at 5.7 m: too high to grab from the floor. */
  const stair = (): Level => {
    const s: Solid[] = [];
    for (let i = 0; i < 15; i++) s.push(solid(box3(-2, 0, 4 + i * 0.52, 2, 0.38 * (i + 1), 16)));
    return flatLevel(s);
  };
  it('a stair steeper than 31 degrees, before him: he goes up it and fights', () => {
    const w = setup([spawn(1, at(0, 0, -4), 0, FIELD)], at(0, 5.72, 13.5), stair(), PI), n = w.ninjas[0];
    step(w);
    wake(w);
    steps(w, 60);
    console.log(`ANSWER steep stair, straight before him: ${answerOf(n).state().way} after ${answerOf(n).steps} steps`);
    shoot(w, n);
    for (let i = 0; i < 900 && !w.events('enemyTelegraph', (p) => p.kind === 'slash').length; i++) step(w);
    expect(n.pos.y).toBeGreaterThan(5);
    expect(w.events('enemyTelegraph', (p) => p.kind === 'slash').length).toBeGreaterThan(0);
  });
  // A KNOWN GAP: beside the deck, the stair round the corner. The foot planner takes no stair over 31 degrees (0.9 m between
  // cells 1.5 m apart), nav has no link from the terrain to a first step of 0.4 m or less, and the look along the straight line
  // meets the deck's wall. He takes the player for out of reach, though there is a way.
  it.fails('the same stair round the corner from him: a way is found', () => {
    const w = setup([spawn(1, at(9, 0, 13.5), -PI / 2, FIELD)], at(1, 5.72, 13.5), stair(), PI / 2), n = w.ninjas[0];
    step(w);
    wake(w);
    steps(w, 180);
    expect(answerOf(n).state().way).toBe('yes');
  });

  it('no cover anywhere: over a minute of throwing he loses at most 24 since his last answer', () => {
    // a floor 20 m wide with a deadly edge all round; the strip at the foot of the face, the only cover, is part of it
    const deadly = [box3(-60, -1, 3.5, 60, 1, 7.9), box3(-60, -1, -60, -10, 1, 3.5), box3(10, -1, -60, 60, 1, 3.5), box3(-10, -1, -60, 10, 1, -16)].map((b) => zone('killVolume', b));
    const w = setup([spawn(1, at(0, 0, -6), 0, FIELD)], RIM, flatLevel([], deadly, mesa), PI), n = w.ninjas[0];
    step(w);
    wake(w);
    steps(w, 60);
    let lost = 0, most = 0, seen = 0, hits = 0;
    for (let i = 0; i < 3600; i++) {
      n.health.hp = n.health.max - 1; // (what counts is the loss between two answers, not whether he lives; whole again, the count would be gone)
      step(w);
      const a = answersBy(w, 1);
      if (a > seen) lost = 0;
      seen = a;
      if (i % 30 === 0 && line(w, n)) {
        const r = shoot(w, n);
        hits++;
        lost += r.damage;
        most = Math.max(most, lost);
        if (!r.applied) expect(r).toMatchObject({ deflected: true, damage: 0 });
      }
    }
    console.log(`ANSWER no cover: ${hits} hits in a minute, ${answerOf(n).turned} turned, ${seen} answers, at most ${most} lost between two`);
    expect(n.alive()).toBe(true);
    expect(answerOf(n).state().spot).toBeNull();
    expect(seen).toBeGreaterThan(3);
    expect(answerOf(n).turned).toBeGreaterThan(0);
    expect(most).toBeLessThanOrEqual(ANSWER.health);
  });

  it('the player dies: nothing of it is left but the count, which goes with his wounds', () => {
    const w = setup([spawn(1, at(0, 0, -6), 0, FIELD)], RIM, flatLevel([], [], mesa), PI), n = w.ninjas[0];
    step(w);
    wake(w);
    steps(w, 60);
    shoot(w, n);
    steps(w, 20); // (past the flinch, before a throw could leave his hand)
    expect(answerOf(n).state()).toMatchObject({ active: true, lost: 8 });
    deliverHit(w.ctx(), w.player, makeHit(n, w.player, { kind: 'enemySlash', damage: 99, knockback: 0 }));
    expect(w.player.alive()).toBe(false);
    w.step();
    w.step();
    expect(answerOf(n).state()).toEqual({ active: false, way: null, asking: false, lost: 8, spot: null });
    expect(n.hp()).toBe(32);
  });

  // ---------------------------------------------------------------- the second reading's findings, by number
  /** A ledge with a crate on it, which only the ledge leads to. */
  const crate = () => flatLevel([solid(box3(-1, 4.5, 9.5, 1, 5.7, 11.5))], [], mesa);
  it('1: a crate on the ledge does not make him reachable, nor a platform the red stands on; he answers', () => {
    // (guards plan: the stretches of nav's route on the ground)
    const w = setup([spawn(1, at(0, 0, -6), 0, FIELD)], at(0, 5.72, 10.5), crate(), PI), n = w.ninjas[0];
    step(w);
    wake(w);
    expect(verdict(w, n)).toBe('no');
    inner(n).throwCooldown = 0;
    shoot(w, n);
    steps(w, 40);
    expect(answerOf(n).state().active || answersBy(w, 1) > 0, 'he answers').toBe(true);
    const v = setup([spawn(1, at(0, 2.52, -6), 0, FIELD)], RIM, flatLevel([solid(box3(-2, 0, -8, 2, 2.5, -4))], [], mesa), PI);
    step(v);
    wake(v);
    expect(verdict(v, v.ninjas[0]), 'from a platform he can drop from').toBe('no');
  });

  it('2: the limit holds while the player runs and hops along the rim; without any verdict for 3 s it lapses', () => {
    // (guards limited: the old 'no' and openMax)
    const start = () => {
      const w = setup([spawn(1, at(-8, 0, -6), 0, FIELD)], at(-10, 4.52, 8.6), flatLevel([], [], mesa), PI), n = w.ninjas[0];
      step(w);
      wake(w);
      expect(verdict(w, n)).toBe('no');
      for (let i = 0; i < 3; i++) expect(shoot(w, n).damage).toBe(8);
      return { w, n };
    };
    const { w, n } = start();
    let far = 0;
    for (let i = 0; i < 300 && w.player.pos.x < 10; i++) {
      inner(n).throwCooldown = 99;
      step(w, scriptedInput(w.player.grounded ? ['forward'] : ['forward', 'jump'], w.player.grounded ? ['jump'] : [], [], PI / 2));
      if (w.player.grounded || distXZ(w.player.pos, mind(n).verdict!.at) <= ANSWER.sameSpot) continue;
      far++;
      expect(shoot(w, n), `x ${w.player.pos.x}`).toMatchObject(TURNED);
    }
    expect(far, 'steps in the air, far from the spot asked about').toBeGreaterThan(10);
    expect(n.hp()).toBe(16);
    // no verdict can be had at all
    const b = start();
    vi.spyOn(Answer.prototype, 'inquire' as string as 'answered').mockImplementation(() => {});
    for (let i = 0; i < 200 && b.w.player.pos.x < -4; i++) step(b.w, scriptedInput(['forward'], [], [], PI / 2));
    expect(shoot(b.w, b.n)).toMatchObject(TURNED);
    quiet(b.w, 60);
    expect(shoot(b.w, b.n), 'after a second').toMatchObject(TURNED);
    quiet(b.w, 130); // (and not much longer: 2 s of running at the wall would protect him again)
    expect(shoot(b.w, b.n).applied, 'after three and a half').toBe(true);
  });

  it('3: 10 s without knowing of the player he comes out; unaware again, he has not forgotten what he lost', () => {
    // (guards pause in becomeUnaware, and ANSWER.forget)
    const w = setup([spawn(1, at(0, 0, -6), 0, FIELD)], RIM, flatLevel([], [], mesa), PI), n = w.ninjas[0];
    step(w);
    wake(w);
    quiet(w, 60);
    expect(answerOf(n).state().way).toBe('no');
    for (let i = 0; i < 3; i++) shoot(w, n);
    let out = NaN, was = false;
    for (let i = 0; i < 2400 && n.awareness() !== 'unaware'; i++) {
      inner(n).throwCooldown = 99;
      step(w, scriptedInput(w.player.pos.z < 18 ? ['forward'] : [], [], [], 0));
      const active = answerOf(n).state().active;
      if (was && !active) out = w.sim.time - mind(n).him!.time;
      was = active;
    }
    expect(n.awareness()).toBe('unaware');
    expect(out).toBeGreaterThan(ANSWER.forget - 0.1);
    expect(out).toBeLessThan(ANSWER.forget + 0.3);
    expect(answerOf(n).state()).toMatchObject({ active: false, way: 'no', lost: 24 });
    expect(shoot(w, n)).toMatchObject(TURNED);
    expect(n.hp()).toBe(16);
  });

  it('4: the blow that crosses 24 is cut to what is left, its other effects stay; an assassination is never cut', () => {
    // (guards the cut in receiveHit)
    const w = setup([spawn(1, at(0, 0, -6), 0, FIELD)], RIM, flatLevel([], [], mesa), PI), n = w.ninjas[0];
    step(w);
    wake(w);
    quiet(w, 60);
    expect(shoot(w, n).damage).toBe(8);
    expect(bolt(w, n, 48, 10)).toMatchObject({ applied: true, damage: 16, killed: false, staggered: true });
    expect(n.hp()).toBe(16);
    expect(bolt(w, n, 48, 10)).toMatchObject(TURNED);
    expect(deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'assassination', damage: 1, knockback: 0 }))).toMatchObject({ applied: true, damage: 16, killed: true });
  });

  const YARD = box3(-3, 0, -9, 3, 0, -3);
  const inYard = (p: Vec3) => p.x >= YARD.min.x && p.x <= YARD.max.x && p.z >= YARD.min.z && p.z <= YARD.max.z;
  it('5: a guard with a box, the player on open ground outside it: he hides inside his box and the limit holds; a turned hit lets him throw back', () => {
    // (guards beyond, the box in place, and the guard's lines in turnHit)
    const w = setup([spawn(1, at(2, 0, -6), 0, { ...FIELD, guardBox: YARD })], at(0, 0, 16), flatLevel([solid(box3(-2.5, 0, -5, -1, 2.4, -4.4)), solid(box3(3.2, 0, -5.5, 5.2, 2.4, -4.9))]), PI), n = w.ninjas[0];
    step(w);
    wake(w);
    quiet(w, 30);
    for (let i = 0; i < 3; i++) expect(shoot(w, n).damage).toBe(8);
    expect(shoot(w, n)).toMatchObject(TURNED);
    quiet(w, 120);
    expect(inYard(answerOf(n).state().spot!), 'a place in his box').toBe(true);
    expect(inYard(n.pos)).toBe(true);
    expect(hid(w, n)).toBe(true);
    // no cover, and within his range; hurt more than 3 s ago he may not throw out of his box
    const v = setup([spawn(1, at(0, 0, -6), 0, { ...FIELD, guardBox: YARD })], at(0, 0, 8), flatLevel(), PI), g = v.ninjas[0];
    step(v);
    wake(v);
    quiet(v, 30);
    for (let i = 0; i < 3; i++) shoot(v, g);
    quiet(v, 240);
    inner(g).throwCooldown = 0;
    expect(shoot(v, g)).toMatchObject(TURNED);
    steps(v, 120);
    expect(v.events('throw', (p) => p.ownerId === 1).length).toBeGreaterThan(0);
  });

  /** A yard x ±6, z −12…0, closed all round by a wall. */
  const yard = (h: number) => flatLevel([solid(box3(-6.4, 0, 0, 6.4, h, 0.4)), solid(box3(-6.4, 0, -12.4, 6.4, h, -12)), solid(box3(-6.4, 0, -12, -6, h, 0)), solid(box3(6, 0, -12, 6.4, h, 0))]);
  it('6: a wall he can jump and a drop he takes are not "no way"; a higher wall is', () => {
    // (guards jumpsOver in onFoot)
    for (const [h, want] of [[1.2, 'unsure'], [2.6, 'no']] as const) {
      const w = setup([spawn(1, at(0, 0, -6), 0, FIELD)], at(0, 0, 10), yard(h), PI), n = w.ninjas[0];
      step(w);
      wake(w);
      shoot(w, n); // (over the high wall he sees nobody: the blow tells him)
      expect(verdict(w, n), `a wall of ${h} m`).toBe(want);
    }
    // (a bare drop on the line canWalk knows already; behind a low wall it does not)
    const w = setup([spawn(1, at(0, 4.52, 12), PI, FIELD)], at(0, 0, -2), flatLevel([solid(box3(-14, 0, 10, 14, 5.7, 10.4))], [], mesa), 0);
    step(w);
    wake(w);
    shoot(w, w.ninjas[0]);
    expect(verdict(w, w.ninjas[0]), 'over a wall and down from the ledge').toBe('unsure');
  });

  it('7: knocked down from the ledge he asks again; on a stair not at every step', () => {
    // (guards the red's own height in holds)
    const w = setup([spawn(1, at(0, 4.52, 9), 0, FIELD)], at(0, 4.52, 13), flatLevel([], [], mesa), PI), n = w.ninjas[0];
    step(w);
    wake(w);
    expect(verdict(w, n, null, 60)).toBe('yes');
    bolt(w, n, 1, 10);
    for (let i = 0; i < 180 && !(n.pos.y < 1 && n.view().grounded); i++) quiet(w, 1);
    expect(n.pos.y, 'he is down').toBeLessThan(1);
    shoot(w, n);
    expect(verdict(w, n, 'no', 120)).toBe('no');
    const v = setup([spawn(1, at(0, 0, -4), 0, FIELD)], at(0, 5.72, 13.5), stair(), PI), m = v.ninjas[0], asked = new Set<object>();
    step(v);
    wake(v);
    for (let i = 0; i < 900 && m.pos.y < 4.5; i++) {
      quiet(v, 1);
      if (mind(m).verdict) asked.add(mind(m).verdict!);
    }
    expect(m.pos.y, 'he goes up it').toBeGreaterThanOrEqual(4.5);
    console.log(`ANSWER stair of 15 steps: ${asked.size} questions`);
    expect(asked.size).toBeGreaterThan(1);
    expect(asked.size).toBeLessThan(10);
  });

  it('8: no headway on open ground turns no hit; against a way on paper it does, but never a blow of the sword', () => {
    // (guards open in limited, and `far` in allows)
    const w = setup([spawn(1, at(0, 0, -6), 0, FIELD)], at(0, 0, 8), flatLevel(), PI), n = w.ninjas[0];
    step(w);
    wake(w);
    expect(verdict(w, n)).toBe('yes');
    inner(n).unreachable = true;
    for (let i = 0; i < 4; i++) expect(shoot(w, n), `hit ${i}`).toMatchObject({ applied: true, damage: 8 });
    const v = setup([spawn(1, at(0, 0, -6), 0, FIELD)], at(0, 3.52, 7), flatLevel([{ ...solid(box3(-3, 0, 4, 3, 3.5, 10)), climbable: true }]), PI), m = v.ninjas[0];
    step(v);
    wake(v);
    expect(verdict(v, m)).toBe('yes');
    inner(m).unreachable = true;
    for (let i = 0; i < 3; i++) expect(shoot(v, m).damage).toBe(8);
    expect(shoot(v, m)).toMatchObject(TURNED);
    expect(deliverHit(v.ctx(), m, makeHit(v.player, m, { kind: 'swipe', damage: 5, knockback: 0 }))).toMatchObject({ applied: true, damage: 5 });
  });

  it('9: of a player in Phase he learns where the throw set out, not where he is', () => {
    // (guards isPhased in mark, and setOut)
    const w = setup([spawn(1, at(0, 0, -6), 0, FIELD)], at(-4, 4.52, 8.6), flatLevel([], [], mesa), PI), n = w.ninjas[0];
    step(w);
    wake(w);
    expect(verdict(w, n)).toBe('no');
    expect(mind(n).him!.pos.x).toBeCloseTo(-4, 1);
    Object.assign(w.player, { stealth: () => ({ sneaking: false, hidden: true, noiseRadius: 0, untargetable: true, phased: true }) });
    w.player.pos.x = 6;
    flight(w, 9001, at(0, 5.52, 8.6), at(n.pos.x + 1, 0.5, n.pos.z), true);
    quiet(w, 2);
    expect(mind(n).him!.pos.x, 'a near miss').toBeCloseTo(0, 1);
    expect(mind(n).him!.pos.y, 'on the ground there').toBeCloseTo(4.5, 1);
    flight(w, 9002, at(2, 5.52, 8.6), chestOf(n), false);
    shoot(w, n);
    expect(mind(n).him!.pos.x, 'a hit').toBeCloseTo(2, 1);
  });

  it('10: five reds hit on one step share one search budget, and each has his turn', () => {
    // (guards shareOf and turn)
    const w = setup([-4, -2, 0, 2, 4].map((x, i) => spawn(i + 1, at(x, 0, -12.5), 0, FIELD)), RIM, flatLevel([], [], mesa), PI);
    step(w);
    wake(w);
    for (const n of w.ninjas) expect(verdict(w, n, 'no', 60)).toBe('no');
    const looked = vi.spyOn(Answer.prototype, 'hidden' as string as 'answered'), done = new Set<number>();
    for (const n of w.ninjas) shoot(w, n);
    let most = 0;
    for (let i = 0; i < 240; i++) {
      const before = looked.mock.calls.length;
      quiet(w, 1);
      most = Math.max(most, looked.mock.calls.length - before);
      for (const n of w.ninjas) if (mind(n).none || answerOf(n).state().spot) done.add(n.id);
    }
    console.log(`ANSWER five reds: at most ${most} places looked at in a step`);
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThanOrEqual(ANSWER.lines + w.ninjas.length); // (each place looked at costs one line at least)
    expect(done.size, 'every search came to its end').toBe(5);
  });

  // ---------------------------------------------------------------- code no row guarded
  it('a gate that opens voids the verdict', () => {
    // (guards `dyn` in holds) a pen round the player, 3 m high, its gate a moving solid
    const pen = [box3(-3.5, 0, 3.5, -1, 3, 4), box3(1, 0, 3.5, 3.5, 3, 4), box3(-3.5, 0, 10, 3.5, 3, 10.5), box3(-3.5, 0, 4, -3, 3, 10), box3(3, 0, 4, 3.5, 3, 10)].map((b) => solid(b));
    const w = setup([spawn(1, at(0, 0, -6), 0, FIELD)], at(0, 0, 7), flatLevel(pen), PI), n = w.ninjas[0];
    w.sim.physics.setDynamicSolids([solid(box3(-1, 0, 3.5, 1, 3, 4), 'wood')]);
    step(w);
    shoot(w, n);
    expect(verdict(w, n)).toBe('no');
    w.sim.physics.setDynamicSolids([]);
    shoot(w, n);
    expect(verdict(w, n, 'yes', 200)).toBe('yes');
  });

  it('one climb token for two: the one who waits his turn is not one who has no way', () => {
    // (guards waits)
    const tokens = PURSUIT.maxInTransit;
    PURSUIT.maxInTransit = 1;
    try {
      const w = setup([spawn(1, at(-1.5, 0, -6), 0, FIELD), spawn(2, at(1.5, 0, -6), 0, FIELD)], at(0, 3.52, 7), flatLevel([{ ...solid(box3(-3, 0, 4, 3, 3.5, 10)), climbable: true }]), PI);
      step(w);
      wake(w);
      let n: NinjaActor | undefined;
      for (let i = 0; i < 300 && !n; i++) {
        quiet(w, 1);
        n = w.ninjas.find((m) => inner(m).unreachable);
      }
      expect(n, 'one covers from below').toBeDefined();
      shoot(w, n!);
      for (let i = 0; i < 20; i++) {
        quiet(w, 1);
        expect(answerOf(n!).state().active, `step ${i}`).toBe(false);
      }
    } finally {
      PURSUIT.maxInTransit = tokens;
    }
  });

  it('a turned hit on one of the reserve makes them join', () => {
    // (guards struckInReserve in turnHit)
    const w = setup(([[1, -2, -4], [2, 2, -4], [3, -5, -12], [4, 5, -12]] as const).map(([id, x, z]) => spawn(id, at(x, 0, z), 0, { ...FIELD, reserve: { hold: 2, joinAfter: 25 } })), RIM, flatLevel([], [], mesa), PI);
    step(w);
    wake(w);
    const n = w.ninjas[2];
    for (let i = 0; i < 300 && n.reserveState() !== 'holding'; i++) quiet(w, 1);
    expect(verdict(w, n, 'no', 120)).toBe('no');
    expect(n.reserveState()).toBe('holding');
    n.health.hp = 16;
    mind(n).lost = ANSWER.health;
    expect(shoot(w, n)).toMatchObject(TURNED);
    expect(n.reserveState()).toBe('joined');
  });

  it('an ambusher just risen throws nothing back before he may strike', () => {
    // (guards ambushStrikeAt in mayThrow: without it he throws within 1 s, as the first row shows)
    const w = setup([spawn(1, at(0, 0, -6), 0, FIELD)], RIM, flatLevel([], [], mesa), PI), n = w.ninjas[0];
    step(w);
    wake(w);
    steps(w, 60);
    inner(n).throwCooldown = 0;
    inner(n).ambushStrikeAt = w.sim.time + 1.1;
    shoot(w, n);
    steps(w, 60);
    expect(answerOf(n).state().active).toBe(true);
    expect(w.events('enemyTelegraph', (p) => p.enemyId === 1).length).toBe(0);
  });

  it('two reds beside ONE cover never take the same place', () => {
    // (guards claims)
    const w = setup([spawn(1, at(3, 0, -12.5), 0, FIELD), spawn(2, at(3, 0, -13.3), 0, FIELD)], RIM, flatLevel([solid(box3(-2, 0, -12, 2, 2.4, -11))], [], mesa), PI);
    step(w);
    wake(w);
    for (const n of w.ninjas) expect(verdict(w, n, 'no', 60)).toBe('no');
    for (const n of w.ninjas) shoot(w, n);
    let both = 0;
    for (let i = 0; i < 180; i++) {
      quiet(w, 1);
      const [a, b] = w.ninjas.map((n) => answerOf(n).state().spot);
      if (!a || !b) continue;
      both++;
      expect(dist3(a, b), `step ${i}`).toBeGreaterThanOrEqual(ANSWER.apart);
    }
    expect(both).toBeGreaterThan(0);
    for (const n of w.ninjas) expect(hid(w, n), `${n.id}`).toBe(true);
  });

  it('a near miss alone makes him answer', () => {
    // (guards heard)
    const w = setup([spawn(1, at(0, 0, -6), 0, FIELD)], RIM, flatLevel([], [], mesa), PI), n = w.ninjas[0];
    step(w);
    wake(w);
    steps(w, 60);
    inner(n).throwCooldown = 0;
    flight(w, 9001, w.player.center(), at(n.pos.x + 1, 0.02, n.pos.z), true);
    steps(w, 60);
    expect(n.hp()).toBe(n.maxHp());
    expect(w.events('throw', (p) => p.ownerId === 1).length).toBe(1);
  });

  // ---------------------------------------------------------------- the third reading's findings, by number
  /** Somewhere else at once, standing still. */
  const put = (w: World, p: Vec3, grounded = true) => {
    Object.assign(w.player.pos, p);
    Object.assign(w.player.vel, at(0, 0, 0));
    w.player.grounded = grounded;
  };
  /** Up from where he stands: after 12 steps he is in the air, well over a metre up. */
  const hop = (w: World) => {
    for (let i = 0; i < 12; i++) {
      for (const m of w.ninjas) inner(m).throwCooldown = 99;
      step(w, scriptedInput(['jump'], i ? [] : ['jump']));
    }
    expect(w.player.grounded).toBe(false);
  };
  /** One red before the ledge who knows that there is no way, and three hits: 24 lost, 16 left. */
  const spent = (level = flatLevel([], [], mesa)) => {
    const w = setup([spawn(1, at(0, 0, -6), 0, FIELD)], RIM, level, PI), n = w.ninjas[0];
    step(w);
    rouse(w);
    expect(verdict(w, n)).toBe('no');
    for (let i = 0; i < 3; i++) expect(shoot(w, n).damage).toBe(8);
    expect(answerOf(n).state().lost).toBe(24);
    return { w, n };
  };
  /** On the ledge a wall 3 m high: behind it he is never seen, not even at the top of his jump. */
  const screened = () => flatLevel([solid(box3(-12, 4.5, 10, 12, 7.5, 10.4))], [], mesa);
  const BEHIND = at(8, 4.52, 14);

  it('third reading 1: known only in the air, he is asked about by the floor under him; the limit does not run out', () => {
    // (guards `stand` in mark, asked about in think: without it no question is made, and after 3 s the 'no' protects no longer)
    const { w, n } = spent(screened());
    put(w, BEHIND);
    quiet(w, 3);
    hop(w);
    expect(shoot(w, n)).toMatchObject(TURNED);
    quiet(w, 300);
    expect(mind(n).him!.grounded, 'he was never seen on his feet there').toBe(false);
    expect(distXZ(mind(n).verdict!.at, BEHIND)).toBeLessThan(1);
    expect(mind(n).verdict!.at.y).toBeCloseTo(4.5, 1);
    hop(w);
    expect(shoot(w, n), 'five seconds later').toMatchObject(TURNED);
    // nobody has ever seen him on his feet
    const v = setup([spawn(1, at(0, 0, -6), 0, FIELD)], BEHIND, screened(), PI), m = v.ninjas[0];
    step(v);
    quiet(v, 3);
    hop(v);
    shoot(v, m);
    expect(verdict(v, m, null, 200)).toBe('no');
    expect(mind(m).him!.grounded).toBe(false);
  });
  it('third reading 1: what could not be asked at once stays to be asked', () => {
    // (guards where `fresh` is cleared in think: only when a question is made or the verdict is held)
    const { w, n } = spent();
    const may = vi.spyOn(Answer.prototype, 'mayAsk' as string as 'answered').mockImplementation((() => false) as never);
    mind(n).verdict = null;
    mind(n).fresh = true;
    quiet(w, 5);
    expect(may).toHaveBeenCalled();
    expect(mind(n).fresh).toBe(true);
    expect(answerOf(n).state().asking).toBe(false);
  });
  it('third reading 1: a jump out over lower ground is not that ground', () => {
    // (guards ANSWER.aloft in under) a bank of 2 m, less than his jump
    const w = setup([spawn(1, at(0, 0, -6), 0, FIELD)], at(0, 2.02, 8.6), flatLevel([], [], (_, z) => (z >= 8 ? 2 : 0)), PI), n = w.ninjas[0];
    step(w);
    rouse(w);
    expect(verdict(w, n)).toBe('no');
    put(w, at(0, 2.1, 4), false);
    shoot(w, n);
    expect(mind(n).him).toMatchObject({ grounded: false, stand: null });
  });

  it('third reading 2: at the empty place where the player was, nothing is cleared; with the player within his reach it is', () => {
    // (guards the clearing in think, and in it `h.time === ctx.time`)
    const P = at(0, 0.02, 6);
    const w = setup([spawn(1, at(0, 0, -6), 0, FIELD)], P, flatLevel([solid(box3(-30, 0, 12, 30, 8, 12.5))]), PI), n = w.ninjas[0];
    step(w);
    rouse(w);
    expect(verdict(w, n)).toBe('yes');
    expect(distXZ(n.pos, P)).toBeGreaterThan(5);
    for (let i = 0; i < 3; i++) expect(shoot(w, n).damage).toBe(8);
    put(w, at(0, 0.02, 20)); // (behind the wall, unseen)
    for (let i = 0; i < 300 && distXZ(n.pos, P) > 1.5; i++) quiet(w, 1);
    quiet(w, 5);
    expect(distXZ(n.pos, mind(n).him!.pos), 'he stands where the player was').toBeLessThan(2);
    expect(w.sim.time - mind(n).him!.time, 'and that was a while ago').toBeGreaterThan(0.3);
    expect(answerOf(n).state().lost).toBe(24);
    // (and it guards the age of `near` in limited: burning ground there, if the way were none, is turned)
    Object.assign(mind(n).verdict!, { way: 'no' });
    expect(deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'fire', damage: 1, knockback: 0 }))).toMatchObject(TURNED);
    Object.assign(mind(n).verdict!, { way: 'yes' });
    // the player really before him (he keeps off, so no cut of his clears it)
    inner(n).unreachable = true;
    inner(n).unreachableT = 0;
    put(w, at(n.pos.x + Math.sin(n.yaw) * 2, 0.02, n.pos.z + Math.cos(n.yaw) * 2));
    quiet(w, 2);
    expect(answersBy(w, 1), 'he has not answered').toBe(0);
    expect(answerOf(n).state().lost).toBe(0);
  });

  /** One cover, 4 m wide, beyond his range; the red is behind it. */
  const covered = () => {
    const w = setup([spawn(1, at(3, 0, -12.5), 0, FIELD)], RIM, flatLevel([solid(box3(-2, 0, -12, 2, 2.4, -11))], [], mesa), PI), n = w.ninjas[0];
    step(w);
    rouse(w);
    expect(verdict(w, n)).toBe('no');
    shoot(w, n);
    quiet(w, 90);
    expect(answerOf(n).state()).toMatchObject({ active: true, way: 'no' });
    expect(hid(w, n)).toBe(true);
    // "no headway", his own: he had run at the wall before
    inner(n).unreachable = true;
    inner(n).unreachableT = 0;
    mind(n).forced = false;
    return { w, n };
  };
  it('third reading 3: the player has come down: he comes out, whoever set "no headway"', () => {
    // (guards the host.unstick in inquire)
    const { w, n } = covered();
    put(w, at(0, 0.02, 0));
    flight(w, 9001, w.player.center(), at(n.pos.x + 1, 0.02, n.pos.z), true);
    expect(verdict(w, n, 'yes', 120)).toBe('yes');
    quiet(w, 2);
    expect(inner(n).unreachable).toBe(false);
    expect(answerOf(n).state()).toMatchObject({ active: false, spot: null });
  });
  it('in cover his own "no headway" lapses after 3 s without a shot and 3 s more', () => {
    // (guards ANSWER.calm and host.retry in act) 1.5 s have gone since the hit
    const { w, n } = covered();
    quiet(w, 210);
    expect(inner(n).unreachable, 'after 5 s').toBe(true);
    quiet(w, 90);
    expect(inner(n).unreachable, 'after 6.5 s').toBe(false);
  });

  it('third reading 4: no headway on an even hillside turns no hit; before a cliff it does', () => {
    // (guards the place of the height test in open: not where canWalk judges the whole line)
    const w = setup([spawn(1, at(0, -0.58, -6), 0, FIELD)], at(0, 1.42, 14), flatLevel([], [], (_, z) => z * 0.1), PI), n = w.ninjas[0];
    step(w);
    rouse(w);
    expect(verdict(w, n)).toBe('yes');
    expect(w.player.pos.y - n.pos.y).toBeGreaterThan(ANSWER.fallen);
    inner(n).unreachable = true;
    for (let i = 0; i < 4; i++) expect(shoot(w, n), `hit ${i}`).toMatchObject({ applied: true, damage: 8 });
    // no verdict yet, only "no headway": the end of the line is up a cliff
    const v = setup([spawn(1, at(0, 0, -6), 0, FIELD)], RIM, flatLevel([], [], mesa), PI), m = v.ninjas[0];
    step(v);
    m.health.hp = 16;
    mind(m).lost = 24;
    inner(m).unreachable = true;
    expect(answerOf(m).state().way).toBeNull();
    expect(shoot(v, m)).toMatchObject(TURNED);
  });

  it('third reading 5: up a bank beside the spot the "yes" is over; a hop on the spot does not end it', () => {
    // (guards the player's rise in holds, on his feet and in the air)
    const w = setup([spawn(1, at(0, 0, -8), 0, FIELD)], at(0, 0.02, 6.6), flatLevel([], [], (_, z) => (z >= 8 ? 2.5 : 0)), PI), n = w.ninjas[0];
    step(w);
    rouse(w);
    expect(verdict(w, n)).toBe('yes');
    const before = mind(n).verdict!;
    hop(w);
    expect(mind(n).verdict, 'in the air over it').toBe(before);
    expect(answerOf(n).state().asking).toBe(false);
    const up = at(0, 2.52, 8.05);
    expect(dist3(up, before.at), 'within the 3 m').toBeLessThan(ANSWER.sameSpot);
    put(w, up);
    expect(verdict(w, n, 'no', 200)).toBe('no');
  });

  it('third reading 6: a guard and a player on a rise beside his box: he may not go there, so he hides and the limit holds', () => {
    // (guards host.reaches in beyond) 2 m from the edge; the ramp up to it, x > 5, lies outside the box
    const rise = (x: number, z: number) => (z >= -1 ? 1.5 : x >= 5 ? 1.5 * Math.min(1, Math.max(0, (z + 11) / 10)) : 0);
    const w = setup([spawn(1, at(0, 0, -6), 0, { ...FIELD, guardBox: YARD })], at(0, 1.52, -0.9), flatLevel([], [], rise), PI), n = w.ninjas[0];
    step(w);
    rouse(w);
    quiet(w, 60);
    for (let i = 0; i < 3; i++) expect(shoot(w, n).damage).toBe(8);
    expect(shoot(w, n)).toMatchObject(TURNED);
    quiet(w, 30);
    expect(answerOf(n).state().active).toBe(true);
  });

  it('third reading 7: from beyond 30 m a wall he can jump is not "no way" either; a higher one is', () => {
    // (guards `far` in jumpsOver)
    for (const [h, want] of [[1.2, 'unsure'], [2.6, 'no']] as const) {
      const w = setup([spawn(1, at(0, 0, -6), 0, FIELD)], at(0, 0, 26), yard(h), PI), n = w.ninjas[0];
      step(w);
      shoot(w, n);
      expect(verdict(w, n), `a wall of ${h} m`).toBe(want);
      expect(distXZ(mind(n).verdict!.at, mind(n).verdict!.me)).toBeGreaterThan(30);
    }
  });

  it('third reading 9: the second-best place is looked at again before he takes it', () => {
    // (guards the check of `spare` in look: another red has taken it, or it no longer hides him)
    const w = setup([spawn(1, at(3, 0, -12.5), 0, FIELD), spawn(2, at(3, 0, -13.3), 0, FIELD)], RIM, flatLevel([solid(box3(-2, 0, -12, 2, 2.4, -11))], [], mesa), PI), [a, b] = w.ninjas;
    step(w);
    rouse(w);
    for (const n of w.ninjas) expect(verdict(w, n, 'no', 60)).toBe('no');
    shoot(w, a);
    for (let i = 0; i < 180 && !answerOf(a).state().spot; i++) quiet(w, 1);
    const theirs = { ...answerOf(a).state().spot! };
    /** His search has come to its end, and this is what he noted on the way. */
    const noted = (spare: Vec3): Vec3 => {
      shoot(w, b);
      mind(b).search = { k: 1e6, from: { ...b.pos }, spare, since: w.sim.time };
      for (let i = 0; i < 240 && !answerOf(b).state().spot; i++) quiet(w, 1);
      return answerOf(b).state().spot!;
    };
    const other = noted(theirs);
    expect(distXZ(other, answerOf(a).state().spot ?? theirs), 'taken by the other').toBeGreaterThanOrEqual(ANSWER.apart);
    (answerOf(b) as unknown as { leave(): void }).leave();
    const open = at(6, 0, -8);
    expect(w.sim.physics.lineOfSight(w.player.center(), at(6, 1, -8))).toBe(true);
    expect(distXZ(noted(open), open), 'in the player\'s sight').toBeGreaterThan(1);
  });

  it('third reading 10: a place he would have to drop to costs no walk', () => {
    // (guards the floor test in place) a platform 3.5 m high; behind it the ground is out of the player's sight
    const w = setup([spawn(1, at(0, 3.52, -14), 0, FIELD)], RIM, flatLevel([solid(box3(-7, 0, -16, 7, 3.5, -6))], [], mesa), PI), n = w.ninjas[0];
    step(w);
    rouse(w);
    expect(verdict(w, n)).toBe('no');
    expect(n.pos.y, 'he is still up there').toBeGreaterThan(3);
    const walks = vi.spyOn(Answer.prototype, 'walks' as string as 'answered');
    shoot(w, n);
    for (let i = 0; i < 90 && !mind(n).none; i++) quiet(w, 1);
    expect(mind(n).none, 'the search has ended').not.toBeNull();
    for (const [, g] of walks.mock.calls as unknown as [unknown, Vec3][]) expect(g.y).toBeGreaterThan(2.9);
  });
  it('third reading 10: for a search longer than half a second he does not stand still', () => {
    // (guards ANSWER.stand in hide)
    const w = setup([spawn(1, at(0, 0, -12.5), 0, FIELD)], RIM, flatLevel([], [], mesa), PI), n = w.ninjas[0];
    step(w);
    rouse(w);
    expect(verdict(w, n)).toBe('no');
    vi.spyOn(Answer.prototype, 'turn' as string as 'answered').mockImplementation((() => false) as never); // (it never ends)
    shoot(w, n);
    for (let i = 0; i < 60 && !answerOf(n).state().active; i++) quiet(w, 1);
    expect(answerOf(n).state().active).toBe(true);
    quiet(w, 20);
    expect(inner(n).unreachable, 'he stands').toBe(false);
    quiet(w, 20);
    expect(inner(n).unreachable, 'he keeps his distance and throws').toBe(true);
    expect(mind(n).search, 'and still searches').not.toBeNull();
  });

  it('third reading 11: the player dies and comes back: 16 health, and the 24 are still spent', () => {
    // (guards that forget leaves `lost` alone)
    const { w, n } = spent();
    deliverHit(w.ctx(), w.player, makeHit(n, w.player, { kind: 'enemySlash', damage: 99, knockback: 0 }));
    expect(w.player.alive()).toBe(false);
    for (let i = 0; i < 300 && !w.player.alive(); i++) {
      inner(n).throwCooldown = 99;
      w.step();
    }
    expect(w.player.alive()).toBe(true);
    quiet(w, 2);
    expect(n.hp()).toBe(16);
    expect(answerOf(n).state().lost).toBe(24);
    rouse(w);
    expect(verdict(w, n, 'no')).toBe('no');
    expect(shoot(w, n)).toMatchObject(TURNED);
    expect(n.hp()).toBe(16);
  });
  it('third reading 11: made whole again he has lost nothing', () => {
    // (guards the test of his health in count)
    const { w, n } = spent();
    n.health.heal(8);
    expect(answerOf(n).state().lost, 'not by a part of it').toBe(24);
    expect(shoot(w, n)).toMatchObject(TURNED);
    n.health.heal(99);
    expect(n.hp()).toBe(n.maxHp());
    expect(answerOf(n).state().lost).toBe(0);
    for (let i = 0; i < 3; i++) expect(shoot(w, n), `hit ${i}`).toMatchObject({ applied: true, damage: 8 });
    expect(shoot(w, n)).toMatchObject(TURNED);
    // whole, and the next to strike him is somebody else: the count is gone before that blow
    n.health.reset();
    deliverHit(w.ctx(), n, { ...makeHit(w.player, n, { kind: 'swipe', damage: 1, knockback: 0 }), attackerId: 999 });
    expect(n.hp()).toBe(n.maxHp() - 1);
    expect(answerOf(n).state().lost).toBe(0);
  });

  it('a hit from Phase says itself where it was thrown, whatever was thrown after it', () => {
    // (guards thrownFrom in allows) the real shuriken
    const w = setup([spawn(1, at(0, 0, -6), 0, FIELD)], RIM, flatLevel([], [], mesa), PI), n = w.ninjas[0];
    step(w);
    rouse(w);
    expect(verdict(w, n)).toBe('no');
    Object.assign(w.player, { stealth: () => ({ sneaking: false, hidden: true, noiseRadius: 0, untargetable: true, phased: true }) });
    put(w, at(9, 4.52, 12));
    const from = at(n.pos.x, chestOf(n).y, n.pos.z + 5);
    throwShuriken(w.ctx(), createShuriken, { ownerId: w.player.id, faction: 'player', hitKind: 'shuriken', damage: 8, pos: from, vel: at(0, 0, -38), gravity: 0 });
    flight(w, 9100, at(n.pos.x + 6, from.y, n.pos.z + 5), at(n.pos.x, from.y, n.pos.z + 0.5), false);
    for (let i = 0; i < 30 && n.hp() === n.maxHp(); i++) quiet(w, 1);
    expect(n.hp()).toBe(n.maxHp() - 8);
    expect(mind(n).him!.pos.x).toBeCloseTo(from.x, 3);
    expect(mind(n).him!.pos.z).toBeCloseTo(from.z, 3);
  });

  it('one new question a step for all reds; who has waited longest asks first', () => {
    // (guards `asked` in mayAsk, then the order in it)
    const w = setup([-5, -3, -1, 1, 3, 5].map((x, i) => spawn(i + 1, at(x, 0, -12.5), 0, FIELD)), RIM, flatLevel([], [], mesa), PI);
    step(w);
    rouse(w);
    for (const n of w.ninjas) expect(verdict(w, n, 'no', 60)).toBe('no');
    const may = vi.spyOn(Answer.prototype, 'mayAsk' as string as 'answered');
    vi.spyOn(Answer.prototype, 'inquire' as string as 'answered').mockImplementation(() => {}); // (every question stays open)
    const again = (n: NinjaActor) => Object.assign(mind(n), { verdict: null, ask: null, fresh: true });
    w.ninjas.forEach(again);
    const [a, b] = w.ninjas;
    for (let i = 1; i <= 6; i++) {
      const before = may.mock.results.length;
      quiet(w, 1);
      expect(may.mock.results.slice(before).filter((r) => (r.value as unknown) === true).length, `step ${i}`).toBe(1);
      expect(w.ninjas.filter((n) => mind(n).ask).length).toBe(i);
    }
    // both want to again; the first in the order of the step has just asked, the second is still waiting
    again(a);
    again(b);
    quiet(w, 1);
    expect([mind(a).ask !== null, mind(b).ask !== null]).toEqual([true, false]);
    again(a);
    quiet(w, 1);
    expect([mind(a).ask !== null, mind(b).ask !== null]).toEqual([false, true]);
  });

  // ---------------------------------------------------------------- what could be removed without a row turning red
  it('a stretch of the route over a wall he can jump: "unsure", also when the whole way on foot is none', () => {
    // (guards q.unsure in inquire) the closed yard, and outside it a box he can climb: nav's way up starts beyond the wall
    const level = yard(1.2);
    level.solids.push({ ...solid(box3(-3, 0, 5, 3, 3.5, 11)), climbable: true });
    const w = setup([spawn(1, at(0, 0, -6), 0, FIELD)], at(0, 3.52, 8), level, PI), n = w.ninjas[0];
    step(w);
    rouse(w);
    expect(verdict(w, n)).toBe('unsure');
  });
  it('a walk to a place counts in the search budget', () => {
    // (guards the cost in walks) before a long wall: much is hidden behind it, and he cannot walk to any of it
    const w = setup([spawn(1, at(0, 0, -13.5), 0, FIELD)], RIM, flatLevel([solid(box3(-20, 0, -15, 20, 2.4, -14.6))], [], mesa), PI), n = w.ninjas[0];
    step(w);
    rouse(w);
    expect(verdict(w, n)).toBe('no');
    const walks = vi.spyOn(Answer.prototype, 'walks' as string as 'answered');
    shoot(w, n);
    let most = 0;
    for (let i = 0; i < 240 && !mind(n).none && !answerOf(n).state().spot; i++) {
      const before = walks.mock.calls.length, me = { ...n.pos };
      quiet(w, 1);
      const calls = walks.mock.calls.slice(before) as unknown as [unknown, Vec3][];
      most = Math.max(most, calls.reduce((sum, [, g]) => sum + ANSWER.walk * distXZ(me, g), 0));
    }
    console.log(`ANSWER behind a long wall: walks worth ${most.toFixed(1)} lines in a step at most`);
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThanOrEqual(ANSWER.lines + ANSWER.walk * 20); // (the last one booked may go over it)
  });
  it('a launching blow that is cut still launches him', () => {
    // (guards that only the damage of a cut hit is changed in receiveHit)
    const w = setup([spawn(1, at(0, 0, -6), 0, FIELD)], RIM, flatLevel([], [], mesa), PI), n = w.ninjas[0];
    step(w);
    rouse(w);
    quiet(w, 60);
    expect(shoot(w, n).damage).toBe(8);
    for (let i = 0; i < 60 && !n.launchable(); i++) quiet(w, 1);
    expect(deliverHit(w.ctx(), n, { ...makeHit(w.player, n, { kind: 'fire', damage: 48, knockback: 2, heavy: true }), thrown: true, launch: 9 })).toMatchObject({ applied: true, damage: 16, killed: false });
    expect(inner(n).action).toBe('launched');
  });
  it('five reds who search take turns: none ends his search before the others have begun theirs', () => {
    // (guards the order in turn)
    const w = setup([-4, -2, 0, 2, 4].map((x, i) => spawn(i + 1, at(x, 0, -12.5), 0, FIELD)), RIM, flatLevel([], [], mesa), PI);
    step(w);
    rouse(w);
    for (const n of w.ninjas) expect(verdict(w, n, 'no', 60)).toBe('no');
    for (const n of w.ninjas) shoot(w, n);
    const ended = (n: NinjaActor) => mind(n).none !== null || answerOf(n).state().spot !== null;
    for (let i = 0; i < 240 && !w.ninjas.some(ended); i++) quiet(w, 1);
    expect(w.ninjas.some(ended)).toBe(true);
    for (const n of w.ninjas) expect(ended(n) || (mind(n).search?.k ?? 0) > 0, `red ${n.id}`).toBe(true);
  });

  /** 30 s against two reds; `play` moves him and says when he may throw (at most once a second). */
  function twenty(name: string, play: (w: World, t: number) => { input: ReturnType<typeof scriptedInput>; may: boolean }): void {
    const north = -PI;
    let dead = 0, silent = 0, threw = 0, turned = 0, thrown = 0;
    for (let k = 0; k < 20; k++) {
      const spots: Vec3[] = [at(-4 + (k % 5) * 2, 0, -2 - (k % 7)), at(5 - (k % 4) * 3, 0, -9 - (k % 3))];
      const rocks = [solid(box3(5, 0, -8, 7, 2, -6.5)), solid(box3(-8, 0, -5, -6, 2, -3.5))];
      const w = setup(spots.map((p, i) => spawn(100 + k * 2 + i, p, 0, FIELD)), RIM, flatLevel(rocks, [], mesa), north);
      step(w);
      wake(w);
      let last = -1;
      for (let i = 0; i < 30 / FIXED_DT; i++) {
        const { input, may } = play(w, i * FIXED_DT);
        step(w, input);
        const t = i * FIXED_DT;
        if (!may || t - last < 1) continue;
        const n = w.ninjas.filter((m) => m.alive() && line(w, m)).sort((a, b) => distXZ(a.pos, w.player.pos) - distXZ(b.pos, w.player.pos))[0];
        if (!n) continue;
        toss(w, n);
        thrown++;
        last = t;
      }
      for (const n of w.ninjas) {
        const a = answersBy(w, n.id);
        threw += a;
        turned += answerOf(n).turned;
        if (!n.alive()) {
          dead++;
          if (!a) silent++;
        }
      }
    }
    console.log(`ANSWER ${name}: 20 runs of 30 s, ${thrown} thrown at them; reds dead ${dead} of 40, without an answer ${silent}; ${threw} answers, ${turned} hits turned`);
    expect(silent, 'dead without an answer').toBe(0);
    // (so that the row cannot pass empty: two throws and one answer a run)
    expect(thrown, 'throws made').toBeGreaterThanOrEqual(40);
    expect(threw, 'answers given').toBeGreaterThanOrEqual(20);
  }
  it('the hopper, up and down over the rim every second: no red dead without an answer', { timeout: 60_000 }, () => {
    // (two metres back he sees little of the floor; from the top of his jump much of it)
    twenty('hopper', (w, t) => {
      const down: Action[] = w.player.pos.z < 9.9 ? ['forward'] : [];
      if (!w.player.grounded) down.push('jump'); // (held: his full height)
      const i = scriptedInput(down, Math.floor(t) !== Math.floor(t - FIXED_DT) ? ['jump'] : [], [], 0);
      return { input: i, may: !w.player.grounded };
    });
  });
  it('the one who steps out, throws and steps back: no red dead without an answer', { timeout: 60_000 }, () => {
    twenty('stepper', (w, t) => {
      const out = t % 1.6 < 0.8, z = w.player.pos.z, go = out ? z > 8.9 : z < 12.5;
      return { input: scriptedInput(go ? ['forward'] : [], [], [], out ? PI : 0), may: out && z < 9.6 };
    });
  });
});
