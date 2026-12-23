// A RED ANSWERS A PLAYER HE CANNOT REACH (EnemySpawn.answersUnreachable, answer.ts): he throws back, or he hides, and what he
// can neither answer nor escape stops hurting him. The ledge is steep TERRAIN, 4.5 m over the floor (no solid: no climb link).
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Action, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ, norm3, sub3, type Vec3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { throwShuriken } from '../shared/enemy';
import { chestOf, yawToward } from '../shared/targeting';
import { stubShuriken } from '../shared/testing/stubs';
import { NINJA } from '../shared/tuning';
import { Answer, ANSWER } from './answer';
import type { NinjaActor } from './index';
import { at, flatLevel, setup, solid, spawn, zone, type World } from './testkit';

const PI = Math.PI;
const mesa = (x: number, z: number) => (Math.abs(x) <= 12 && z >= 8 && z <= 22 ? 4.5 : 0);
/** At its rim, 0.6 m back: he sees the floor from about 2 m before the face. */
const RIM = at(0, 4.52, 8.6);
const FIELD = { answersUnreachable: true } as const;
const inner = (n: NinjaActor) => n as unknown as { answer: Answer | null; role: string; throwCooldown: number };
const answerOf = (n: NinjaActor): Answer => inner(n).answer!;
const shoot = (w: World, n: NinjaActor) => deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'shuriken', damage: 8, knockback: 0 }));
/** A real flight from his chest: it may miss, and what it hits is heard. */
function toss(w: World, n: NinjaActor): void {
  const pos = w.player.center(), d = norm3(sub3(chestOf(n), pos));
  throwShuriken(w.ctx(), stubShuriken, { ownerId: w.player.id, faction: 'player', hitKind: 'shuriken', damage: 8, pos, vel: { x: d.x * 38, y: d.y * 38, z: d.z * 38 } });
}
const wake = (w: World) => w.ninjas.forEach((n) => n.notice(w.ctx(), { ...w.player.pos }, 'sight'));
/** One step; the player never dies of it. */
function step(w: World, input = scriptedInput()): void {
  w.player.health.hp = w.player.health.max;
  w.step(input);
}
const steps = (w: World, n: number) => {
  for (let i = 0; i < n; i++) step(w);
};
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

  it('no cover anywhere: over a minute of throwing he loses at most 24 and the last blow since his last answer', () => {
    // a floor 20 m wide with a deadly edge all round; the strip at the foot of the face, the only cover, is part of it
    const deadly = [box3(-60, -1, 3.5, 60, 1, 7.9), box3(-60, -1, -60, -10, 1, 3.5), box3(10, -1, -60, 60, 1, 3.5), box3(-10, -1, -60, 10, 1, -16)].map((b) => zone('killVolume', b));
    const w = setup([spawn(1, at(0, 0, -6), 0, FIELD)], RIM, flatLevel([], deadly, mesa), PI), n = w.ninjas[0];
    step(w);
    wake(w);
    steps(w, 60);
    let lost = 0, most = 0, seen = 0, hits = 0;
    for (let i = 0; i < 3600; i++) {
      n.health.hp = n.health.max; // (what counts is the loss between two answers, not whether he lives)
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
    expect(most).toBeLessThanOrEqual(ANSWER.health + 8);
  });

  it('the player dies: nothing of it is left', () => {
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
    expect(answerOf(n).state()).toEqual({ active: false, way: null, asking: false, lost: 0, spot: null });
  });

  /** 30 s against two reds; `play` moves him and says when he may throw (at most once a second). */
  function twenty(name: string, play: (w: World, t: number) => { input: ReturnType<typeof scriptedInput>; may: boolean }): number {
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
    return silent;
  }
  it('the hopper, up and down over the rim every second: no red dead without an answer', { timeout: 60_000 }, () => {
    // (two metres back he sees little of the floor; from the top of his jump much of it)
    expect(twenty('hopper', (w, t) => {
      const down: Action[] = w.player.pos.z < 9.9 ? ['forward'] : [];
      if (!w.player.grounded) down.push('jump'); // (held: his full height)
      const i = scriptedInput(down, Math.floor(t) !== Math.floor(t - FIXED_DT) ? ['jump'] : [], [], 0);
      return { input: i, may: !w.player.grounded };
    })).toBe(0);
  });
  it('the one who steps out, throws and steps back: no red dead without an answer', { timeout: 60_000 }, () => {
    expect(twenty('stepper', (w, t) => {
      const out = t % 1.6 < 0.8, z = w.player.pos.z, go = out ? z > 8.9 : z < 12.5;
      return { input: scriptedInput(go ? ['forward'] : [], [], [], out ? PI : 0), may: out && z < 9.6 };
    })).toBe(0);
  });
});
