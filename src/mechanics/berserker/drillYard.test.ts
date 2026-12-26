// THE DRILL YARD: a berserker who trains at his post (EnemySpawn.rest 'drill'), and what he does on the yard's order (enemies/drillYard.ts).
// The order is handed to him here directly: when it is given is the yard's business, tested there. What he makes of it is his.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FIXED_DT, type Actor, type Battle, type EnemySpawn, type InputState, type Level, type Zone } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { distXZ, type Vec3 } from '../../core/math';
import { squadFor } from '../enemies';
import type { DrillOrder } from '../enemies/drillYard';
import { BERSERKER as B, BERSERKER_AI as AI, type BerserkerActor } from './index';
import { at, flat, setup, spawn, zone, type World } from './testkit';

const yard = vi.hoisted(() => ({ orders: new Map<unknown, { last: boolean; close: boolean }>() }));
vi.mock('../enemies/drillYard', async (importOriginal) => {
  const real = await importOriginal<typeof import('../enemies/drillYard')>();
  return { ...real, drillOrder: (a: Actor): DrillOrder | undefined => yard.orders.get(a) ?? real.drillOrder(a) };
});
beforeEach(() => yard.orders.clear());

const G = 71;
const ID = 7101;
const STEPS = (s: number) => Math.round(s / FIXED_DT);
const PRESSED = 6;
/** Without a place near the player his ring ends here (offAt + 1.5), and `waitTurn` calls him in it from 0.15 m farther out. */
const BAND = PRESSED + 0.5 + 1.5 + 0.15;
/** Faster than any berserker (± 8 % of his kind's pace) walks at his ring pace. */
const FASTER_THAN_RING = B.ringSpeed * 1.09;
/** A level whose battle names his group: `max` places near the player (0: he never has one). */
const battle = (max: number, zones: Zone[] = []): Level => {
  const b: Battle = { groupId: G, gap: 0.4, pressing: { max, within: PRESSED } };
  return { ...flat([], zones), battles: [b] };
};
const gap = (w: World, b: BerserkerActor) => distXZ(b.pos, w.player.pos);
const speed = (b: BerserkerActor) => Math.hypot(b.vel.x, b.vel.z);
const warnings = (w: World) => [...w.events('enemyTelegraph'), ...w.events('groundTell'), ...w.events('swipe')];

describe('training at his post', () => {
  const drill: Partial<EnemySpawn> = { rest: 'drill' };
  const row = (extra: Partial<EnemySpawn>) => [-3, 0, 3].map((x, i) => spawn(ID + i, at(x, 0, 30), 0, extra));

  for (const activation of [false, true])
    it(`all in time on the sim's clock for 10 s, no blow and no warning (${activation ? 'asleep, as in the game' : 'awake'})`, () => {
      const w = setup(row(drill), at(0, 0, -50), flat(), { activation }), men = w.berserkers();
      w.step();
      for (let k = 0; k < STEPS(10); k++) {
        w.step();
        for (const b of men) {
          const v = b.view();
          expect(v.anim).toBe('drill');
          expect(v.animTime).toBeCloseTo(w.sim.time - FIXED_DT, 9);
          expect([v.telegraph, v.attackPhase, v.rushAim, b.awareness()]).toEqual([undefined, undefined, undefined, 'unaware']);
        }
      }
      men.forEach((b, i) => expect(distXZ(b.pos, at(-3 + 3 * i, 0, 30))).toBeLessThan(0.01));
      expect(warnings(w)).toHaveLength(0);
      if (activation) for (const b of men) expect(b.canSleep(w.ctx())).toBe(true);
    });

  it('without the word he stands (the control)', () => {
    const w = setup(row({}), at(0, 0, -50));
    w.run(1);
    expect(w.berserkers().map((b) => b.view().anim)).toEqual(['idle', 'idle', 'idle']);
  });

  it('a noise: he breaks off in that step, and once back at his post he falls in with the others', () => {
    const w = setup(row(drill), at(0, 0, -50)), [b, mate] = w.berserkers(), post = { ...b.pos };
    w.run(2.3);
    expect(b.view().anim).toBe('drill');
    b.notice(w.ctx(), at(-11, 0, 30), 'noise');
    w.step();
    expect(b.awareness()).toBe('suspicious');
    expect(b.view().anim).not.toBe('drill');
    let away = 0, back = false;
    for (let k = 0; k < STEPS(60) && !back; k++) {
      w.step();
      away = Math.max(away, distXZ(b.pos, post));
      back = b.view().anim === 'drill';
      if (b.awareness() !== 'unaware') expect(back).toBe(false);
    }
    expect(away).toBeGreaterThan(1); // (he had gone to look, or his coming back shows nothing)
    expect(back).toBe(true);
    for (let k = 0; k < 5; k++) {
      expect(distXZ(b.pos, post)).toBeLessThanOrEqual(0.4);
      expect(mate.view().anim).toBe('drill');
      expect(b.view().animTime).toBe(mate.view().animTime);
      w.step();
    }
  });
});

describe("the yard's order", () => {
  /** Two of them and the real player, who runs up and strikes; one place near him. Every step of everybody, but for the pose. */
  const course = (order?: DrillOrder, extra: Partial<EnemySpawn> = {}) => {
    yard.orders.clear();
    const w = setup([spawn(ID, at(-2, 0, 14), Math.PI, extra), spawn(ID + 1, at(2, 0, 14), Math.PI, extra)], at(0, 0, 0), battle(1), { real: true, hearts: 40 });
    if (order) for (const b of w.berserkers()) yard.orders.set(b, order);
    const steps: string[] = [];
    for (let k = 0; k < STEPS(14); k++) {
      const input: InputState = k < STEPS(0.8) ? scriptedInput(['forward']) : k % 20 === 0 ? scriptedInput([], ['attack']) : emptyInput();
      w.step(input);
      steps.push(JSON.stringify([w.player.pos, w.player.hp(), w.berserkers().map((b) => [b.pos, b.vel, b.yaw, b.hp(), b.awareness(), b.debug().action, b.view().telegraph ?? null])]));
    }
    return { steps, tells: w.events('enemyTelegraph').length };
  };
  it('none: step for step the control fight, whether he trained before it or not; an order that asks nothing changes nothing either', () => {
    const control = course({ last: false, close: false }), none = course(), trained = course(undefined, { rest: 'drill' }), last = course({ last: true, close: false });
    const parts = (o: { steps: string[] }) => o.steps.findIndex((s, i) => s !== control.steps[i]);
    expect(control.tells).toBeGreaterThan(1);
    expect(parts(none)).toBe(-1);
    expect(parts(trained)).toBe(-1);
    expect(parts(last)).toBeGreaterThan(-1); // (or the comparison sees nothing)
  });

  /** One without a place near a player who stands still, `z` m off. The yard calls him from beyond 12 m, as it does. */
  const called = (z: number, o: { zones?: Zone[]; yaw?: number; knows?: Vec3; order?: boolean } = {}) => {
    const w = setup([spawn(ID, at(0, 0, z), o.yaw ?? Math.PI)], at(0, 0, 0), battle(0, o.zones)), b = w.berserkers()[0];
    w.step();
    b.notice(w.ctx(), o.knows ?? { ...w.player.pos }, 'boss');
    return {
      w, b,
      step: () => {
        if (o.order !== false) yard.orders.set(b, { last: false, close: gap(w, b) > 12 });
        w.step();
      },
    };
  };
  // (deep water where his place on the ring would be: waitTurn goes by its other branch, straight for the player)
  for (const [name, zones] of [['open ground', []], ['his place in the ring barred', [zone('deepWater', -1.5, -2, 5, 1.5, 2, 7.7)]]] as [string, Zone[]][])
    it(`CLOSE from 20 m, ${name}: at full speed to his band, past the 12 m where the order itself ends`, () => {
      const { w, b, step } = called(20, { zones });
      let after4 = Infinity, watched = 0, beyondOrder = 0;
      // (nearer than this he brakes for his place, or turns off to go round the water)
      const until = zones.length ? 10 : 8.7;
      for (let k = 0; k < STEPS(4); k++) {
        step();
        const d = gap(w, b);
        after4 = d;
        if (d >= 18 || d <= until) continue;
        watched++;
        if (d < 12) beyondOrder++;
        expect(speed(b), `${d.toFixed(2)} m from him`).toBeGreaterThan(FASTER_THAN_RING);
      }
      expect(watched).toBeGreaterThan(30);
      expect(beyondOrder).toBeGreaterThan(5);
      expect(20 - after4).toBeGreaterThanOrEqual(8);
      expect(after4).toBeLessThanOrEqual(BAND);
      expect(after4).toBeGreaterThan(PRESSED); // (he has no place nearer)
      expect(warnings(w)).toHaveLength(0);
    });

  it('CLOSE without seeing the player: he comes to him, not to where he believed him; without the order he does not', () => {
    // (the player is behind him, and he was told of a place on the other side)
    const from = { yaw: 0, knows: at(0, 0, 21) };
    const he = called(20, from);
    for (let k = 0; k < STEPS(4); k++) he.step();
    expect(gap(he.w, he.b)).toBeLessThanOrEqual(BAND);
    const other = called(20, { ...from, order: false });
    for (let k = 0; k < STEPS(2); k++) other.step();
    expect(gap(other.w, other.b)).toBeGreaterThan(18);
  });

  /** 30 m off, his back to the player, told of a place beside him: he neither sees him nor knows where he is. No place near the player is his. */
  const far = () => {
    const w = setup([spawn(ID, at(0, 0, 30), 0)], at(0, 0, 0), battle(0)), b = w.berserkers()[0];
    w.step();
    b.notice(w.ctx(), at(0, 0, 31), 'boss');
    expect(gap(w, b)).toBeGreaterThan(AI.visionRangeAlert);
    return { w, b, turn: squadFor(w.sim.physics, G).turn! };
  };
  it('LAST from 30 m: he comes of his own accord, and warns only once the turn he asks for is his', () => {
    const { w, b, turn } = far(), OTHER = 9999;
    const asks: { time: number; yes: boolean }[] = [], ask = turn.ask.bind(turn);
    vi.spyOn(turn, 'ask').mockImplementation((...a) => {
      const yes = ask(...a);
      if (a[0] === ID) asks.push({ time: a[1], yes });
      return yes;
    });
    const holders: (number | null)[] = [];
    w.sim.events.on('enemyTelegraph', () => void holders.push(turn.current()));
    yard.orders.set(b, { last: true, close: true });
    // somebody else's attack runs all the while he comes
    turn.begin(OTHER, w.sim.time, w.sim.time + 20);
    w.run(7);
    expect(b.awareness()).toBe('alert');
    expect(gap(w, b)).toBeLessThanOrEqual(B.pair.ringMax + 0.15);
    expect(asks.length).toBeGreaterThan(0);
    expect(asks.some((a) => a.yes)).toBe(false);
    expect(warnings(w)).toHaveLength(0);
    // it is over: now he may, and he goes all the way to him
    turn.end(OTHER, w.sim.time);
    let nearest = Infinity;
    w.run(6, () => void (nearest = Math.min(nearest, gap(w, b))));
    const tells = w.events('enemyTelegraph');
    expect(tells.length).toBeGreaterThan(0);
    expect(asks.find((a) => a.yes)?.time).toBe(tells[0].time);
    expect(holders.every((h) => h === ID)).toBe(true);
    expect(nearest).toBeLessThan(B.combo.start);
    expect(turn.stats).toMatchObject({ clashes: 0, overran: 0 });
  });

  it('LAST finds him again who had begun to search; without the order he stays away (the control)', () => {
    const { w, b } = far();
    for (let k = 0; k < STEPS(6) && b.awareness() !== 'searching'; k++) w.step();
    expect(b.awareness()).toBe('searching');
    expect(gap(w, b)).toBeGreaterThan(AI.visionRangeAlert);
    yard.orders.set(b, { last: true, close: true });
    w.step();
    expect(b.awareness()).toBe('alert');
    let nearest = Infinity;
    w.run(5, () => void (nearest = Math.min(nearest, gap(w, b))));
    expect(nearest).toBeLessThan(B.pair.ringMax + 0.15);
  });
});
