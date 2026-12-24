// THE BERSERKER's ENTRANCE (`enter` / `skipEnter`): from a gate's top onto the floor of a battle's ground, harmless and unharmed, beside
// whoever stands where he comes down; and nothing of it in a fight that never calls it. The step's own checks (testkit) hold throughout:
// he is never inside a solid.
import { describe, expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT, type Level } from '../../core/contract';
import { angleDiff, box3, distXZ, type Vec3 } from '../../core/math';
import { squadFor } from '../enemies';
import { makeHit, NO_HIT } from '../shared/damage';
import { yawToward } from '../shared/targeting';
import { BERSERKER as B, BerserkerActor } from './index';
import { alert, at, flat, setup, solid, spawn, type World } from './testkit';

const APART = B.radius + BODY_SIZE.player.radius;
const G = 71; // (testkit's group)
const E = B.entrance;
const TOP = at(0, 4, 8.5); // on the gate: outside the battle's ground
const FLOOR = at(0, 0, 3);
const POISE = Math.round(E.poise / FIXED_DT);
const LANDS = Math.round((E.poise + E.flight) / FIXED_DT);

type Priv = { entrance: object | null; rng: unknown };
const priv = (b: BerserkerActor) => b as unknown as Priv;

function garden(playerAt: Vec3, battle = true) {
  const base = flat([solid(-3, 0, 7.5, 3, 4, 9.5)]);
  const level: Level = battle ? { ...base, battles: [{ groupId: G, gap: 0.4, ground: [box3(-20, 0, -20, 20, 0, 7)] }] } : base;
  const w = setup([spawn(701, at(5, 0, 5))], playerAt, level);
  w.step(); // (everybody is placed)
  return { w, b: w.berserkers()[0] };
}
const put = (w: World, x: number, z: number) => {
  Object.assign(w.player.pos, { x, z });
  Object.assign(w.player.vel, at(0, 0, 0));
};
const whole = (w: World) => void (w.player.health.hp = w.player.health.max);

/** Nothing of an attack is about him, and he has no turn. */
function harmless(w: World, b: BerserkerActor, why: string): void {
  const v = b.view(), d = b.debug();
  expect([v.telegraph, v.attackPhase, v.rushAim], why).toEqual([undefined, undefined, undefined]);
  expect([d.attack, d.ring, d.lane, d.wedge, d.striking], why).toEqual([null, null, null, null, false]);
  expect(b.attacking(), why).toBe(false);
  expect(squadFor(w.sim.physics, G).turn?.current() ?? null, why).not.toBe(b.id);
}
const BLOWS = ['enemyTelegraph', 'groundTell', 'dropStart', 'swipe', 'hit', 'playerDamaged'];
const blows = (w: World, from: number) => w.log.slice(from).filter((e) => BLOWS.includes(e.type)).map((e) => e.type);
const landings = (w: World, b: BerserkerActor, from: number) => w.log.slice(from).filter((e) => e.type === 'land' && e.p.id === b.id);

/** He stands ready to fight. */
function ready(w: World, b: BerserkerActor, why = ''): void {
  expect(priv(b).entrance, why).toBeNull();
  expect(b.view().grounded, why).toBe(true);
  expect(b.vel, why).toEqual(at(0, 0, 0));
  expect(Math.abs(angleDiff(b.yaw, yawToward(b.pos, w.player.pos))), why).toBeLessThan(1e-6);
  expect(b.awareness(), why).toBe('alert');
  expect([b.debug().action, b.debug().attack], why).toEqual(['none', null]);
  harmless(w, b, why);
}

describe('his entrance', () => {
  it('a poise, the slam without its blow, a landing: harmless and unharmed to the end, then alert on the floor', () => {
    const { w, b } = garden(at(2, 0, -3));
    const n0 = w.log.length;
    const secs = b.enter(w.ctx(), TOP, FLOOR);
    expect(secs).toBeCloseTo(2.4, 9);
    expect(secs).toBeGreaterThanOrEqual(2);
    expect(secs).toBeLessThanOrEqual(3);
    expect(b.pos).toEqual(TOP);
    expect(b.view().anim).toBe('alerted');
    const steps = Math.round(secs / FIXED_DT);
    let high = 0;
    for (let i = 1; i <= steps; i++) {
      const why = `step ${i}`;
      expect(priv(b).entrance, why).not.toBeNull();
      expect(b.receiveHit(makeHit(w.player, b, { kind: 'heavy', damage: 60, heavy: true, knockback: 12 }), w.ctx()), why).toBe(NO_HIT);
      harmless(w, b, why);
      w.step();
      high = Math.max(high, b.pos.y);
      if (i < POISE) expect([b.view().anim, distXZ(b.pos, TOP), b.pos.y], why).toEqual(['alerted', 0, TOP.y]);
      else if (i < LANDS) expect(b.view().anim, why).toBe('slam');
      else expect(distXZ(b.pos, FLOOR), why).toBeLessThan(1e-9);
    }
    expect(high).toBeGreaterThan(TOP.y + 0.3);
    expect(b.pos.y).toBeCloseTo(FLOOR.y, 6);
    ready(w, b);
    expect(b.hp()).toBe(B.hp);
    expect(blows(w, n0)).toEqual([]);
    expect(landings(w, b, n0).length).toBe(1);
    expect(w.log.slice(n0).filter((e) => e.type === 'shake').length).toBe(1);
    expect(w.player.health.hp).toBe(w.player.health.max);
    // and he can be hurt again
    expect(b.receiveHit(makeHit(w.player, b, { kind: 'swipe', damage: 10, knockback: 0 }), w.ctx()).applied).toBe(true);
  });

  it('whatever he was at is over: a warning is called off, his turn is free, and he takes nobody else\'s', () => {
    const { w, b } = garden(at(0, 0, 0));
    alert(w, b);
    let began = false;
    for (let i = 0; i < 120 && !began; i++) {
      whole(w);
      w.step();
      began = b.attacking() || b.debugStart(w.ctx(), 'chop');
    }
    expect(began).toBe(true);
    expect(squadFor(w.sim.physics, G).turn!.current()).toBe(b.id);
    b.enter(w.ctx(), TOP, FLOOR);
    harmless(w, b, 'entered');
    expect(squadFor(w.sim.physics, G).turn!.current()).toBeNull();
    expect(b.debugStart(w.ctx(), 'combo')).toBe(false);
  });

  it('20 plays with the player where he comes down (there from the start, or walking onto it in his flight): no harm, and beside him', () => {
    for (let k = 0; k < 20; k++) {
      const why = `play ${k}`;
      const angle = (k / 20) * Math.PI * 2, walks = k % 2 === 1;
      const from = walks ? 2.5 : (k % 5) * 0.15; // m off the landing at the start
      const there = E.poise + 0.1 + (k / 19) * (E.flight - 0.1); // (a walker's arrival; the last one comes in the very step he lands)
      const { w, b } = garden(at(FLOOR.x + Math.sin(angle) * from, 0, FLOOR.z + Math.cos(angle) * from));
      const n0 = w.log.length, steps = Math.round(b.enter(w.ctx(), TOP, FLOOR) / FIXED_DT);
      for (let i = 1; i <= steps; i++) {
        if (i <= LANDS) {
          const left = walks ? from * Math.max(0, 1 - Math.max(0, i * FIXED_DT - E.poise) / (there - E.poise)) : from;
          put(w, FLOOR.x + Math.sin(angle) * left, FLOOR.z + Math.cos(angle) * left);
        }
        w.step();
        harmless(w, b, `${why} step ${i}`);
        if (i === LANDS) {
          expect(landings(w, b, n0).length, why).toBe(1);
          expect(distXZ(w.player.pos, FLOOR), why).toBeLessThan(APART); // (he is in the way: the play tests something)
        }
        if (i >= LANDS) expect(distXZ(b.pos, w.player.pos), why).toBeGreaterThanOrEqual(APART - 1e-3);
      }
      expect(distXZ(b.pos, FLOOR), why).toBeLessThan(2.5);
      ready(w, b, why);
      expect(blows(w, n0), why).toEqual([]);
      expect(w.player.health.hp, why).toBe(w.player.health.max);
    }
  });
});

describe('skipEnter', () => {
  const PHASES: [string, number][] = [['at once', 0], ['the poise', 10], ['the leap', POISE + 25], ['the settle', LANDS + 20]];
  for (const [phase, after] of PHASES)
    for (const occupied of [false, true])
      it(`in ${phase}, the landing ${occupied ? 'occupied' : 'free'}: he stands there in that step, and then fights`, () => {
        const { w, b } = garden(at(0, 0, -2), false);
        const n0 = w.log.length;
        b.enter(w.ctx(), TOP, FLOOR);
        for (let i = 0; i < after; i++) w.step();
        if (occupied) put(w, FLOOR.x + 0.1, FLOOR.z);
        b.skipEnter(w.ctx());
        if (occupied) {
          expect(distXZ(b.pos, w.player.pos)).toBeGreaterThanOrEqual(APART - 1e-3);
          expect(distXZ(b.pos, FLOOR)).toBeLessThan(2.5);
        } else expect(distXZ(b.pos, FLOOR)).toBeLessThan(1e-9);
        expect(b.pos.y).toBeCloseTo(0, 6);
        ready(w, b);
        expect(blows(w, n0)).toEqual([]);
        // a second one does nothing
        const n1 = w.log.length, was = JSON.stringify(b.view());
        b.skipEnter(w.ctx());
        expect([w.log.length, JSON.stringify(b.view())]).toEqual([n1, was]);
        // nothing of it lingers: he can be hurt, and he attacks
        const p = { ...w.player.pos };
        w.run(6, () => {
          whole(w);
          put(w, p.x, p.z);
        });
        expect(w.events('enemyTelegraph').length).toBeGreaterThan(0);
        expect(b.receiveHit(makeHit(w.player, b, { kind: 'swipe', damage: 10, knockback: 0 }), w.ctx()).applied).toBe(true);
      });
});

it('a fight that never calls `enter`: no line of the entrance runs, and `skipEnter` on every step changes nothing in it, his dice included', () => {
  // (against the code before the entrance: berserker.test.ts, battle.test.ts and measure.test.ts, unchanged)
  const proto = BerserkerActor.prototype as unknown as Record<string, unknown>;
  const names = ['runEntrance', 'flyIn', 'endEntrance', 'entrySpot', 'entryFooting', 'entryYaw', 'bodyOn'];
  const own = names.map((n) => proto[n]);
  const fight = (battle: boolean, skips: boolean): string[] => {
    const { w, b } = garden(at(0, 0, -4), battle);
    alert(w, b);
    const path: string[] = [];
    w.run(15, () => {
      if (skips) b.skipEnter(w.ctx());
      whole(w);
      put(w, 0, -4);
      path.push(JSON.stringify([b.view(), b.debug(), priv(b).rng]));
    });
    expect(w.events('enemyTelegraph').length).toBeGreaterThan(0);
    return [...path, JSON.stringify(w.log)];
  };
  try {
    for (const n of names) {
      expect(typeof proto[n], n).toBe('function');
      proto[n] = () => {
        throw new Error(`${n} ran outside an entrance`);
      };
    }
    for (const battle of [false, true]) expect(fight(battle, true)).toEqual(fight(battle, false));
  } finally {
    names.forEach((n, k) => (proto[n] = own[k]));
  }
});
