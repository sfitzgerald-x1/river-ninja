// STRUCK BY A STAR, HE MOVES (shared/starGuard.ts): the ordinary bandit under the rule. The player is held by hand (alive, invulnerable), his
// stars are delivered by deliverHit between two steps; row b throws the real one.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InputState, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { scriptedInput } from '../../core/input';
import { createShuriken } from '../combat';
import { deliverHit, makeHit, type HitResultEx, type MechanicsHitInfo } from '../shared/damage';
import { throwShuriken } from '../shared/enemy';
import { onStarGuard, STAR_RULE_OFF, underStarRule } from '../shared/starGuard';
import { yawToward } from '../shared/targeting';
import { BANDIT, COMBAT, STAR } from '../shared/tuning';
import { BANDIT_AI, BanditActor } from './bandit';
import { BanditKing, isKing } from './king';
import { setup as kingWorld } from './kingkit';
import { LieutenantActor } from './lieutenant';
import { alertOn, at, flatLevel, setup, setupReal, solid, spawn, zone } from './testkit';

vi.setConfig({ testTimeout: 120_000 });
afterEach(() => void STAR_RULE_OFF.delete('bandit'));

const DT = FIXED_DT;
const DAMAGE = 8;
const IDS = Array.from({ length: 20 }, (_, i) => 301 + i);
type W = ReturnType<typeof setup>;
const steps = (s: number) => Math.round(s / DT);

/** One step with the player held at `p`. */
function step(w: W, p: Vec3): void {
  Object.assign(w.player.pos, p);
  Object.assign(w.player.vel, at(0, 0, 0));
  w.player.health.hp = w.player.health.max;
  w.player.health.invuln = 5;
  w.step();
}
const hold = (w: W, p: Vec3, n: number, each?: () => void): void => {
  for (let i = 0; i < n; i++) {
    step(w, p);
    each?.();
  }
};
/** A star of the player's, thrown from his chest or from `from`. The bandit is whole again before it: these rows count stars, not deaths. */
function star(w: W, b: BanditActor, from: Vec3 = { x: w.player.pos.x, y: w.player.pos.y + 1.1, z: w.player.pos.z }): HitResultEx {
  b.health.hp = b.health.max;
  const hit: MechanicsHitInfo = makeHit(w.player, b, { kind: 'shuriken', damage: DAMAGE, knockback: 2.5 });
  hit.thrownFrom = from;
  return deliverHit(w.ctx(), b, hit);
}
/** An alert bandit at `pos` on his feet, facing the player held at `p`. */
function foe(id: number, p: Vec3, level: Level = flatLevel(), pos: Vec3 = at(0, 0, 0)) {
  const w = setup([spawn(id, pos, 0)], p, level);
  hold(w, p, 3);
  const b = w.bandits()[0];
  alertOn(w, b);
  return { w, b };
}
const tells = (w: W, b: BanditActor) => w.events('enemyTelegraph', (e) => e.enemyId === b.id);
const blows = (w: W, b: BanditActor) => w.events('swipe', (e) => e.ownerId === b.id);

describe('the shared rule\'s optional questions', () => {
  // (`turnsStar`, shared/enemy.ts, asked before anything else: a yes means that no star ever lands. The lieutenant once had a method of his own by that name. The types refuse a
  //  private one; this row is for a public one that happens to fit)
  it('no class of the bandits\' answers `turnsStar`', () => {
    for (const c of [BanditActor, LieutenantActor, BanditKing]) expect('turnsStar' in c.prototype, c.name).toBe(false);
  });
  // (`starWasted`, told of each star that did nothing: the lieutenant's hint, and nobody else's)
  it('only the lieutenant has a `starWasted`', () => {
    expect([BanditActor, LieutenantActor, BanditKing].filter((c) => 'starWasted' in c.prototype)).toEqual([LieutenantActor]);
  });
  it('one who says that it is time to tell the player still dodges as he did: the event keeps its `by`, `swordOnly` is only added', () => {
    const event = (tells: boolean, z: number) => {
      const { w, b } = foe(301, at(0, 0, z));
      if (tells) (b as unknown as { starWasted(): boolean }).starWasted = () => true;
      expect(star(w, b).applied, 'the first lands').toBe(true);
      hold(w, at(0, 0, z), steps(0.1)); // (before he begins a blow of his own: into that one it would land)
      expect(star(w, b).deflected, 'the second does not').toBe(true);
      const { pos: _, dir: __, ...e } = w.events('deflect', (q) => q.targetId === b.id).at(-1)!.p as Record<string, unknown>;
      return e;
    };
    for (const z of [2, 20]) {
      const plain = event(false, z);
      expect(plain.by, `${z} m`).toBe(z === 2 ? 'step' : 'duck');
      expect(plain.swordOnly).toBeUndefined();
      expect(event(true, z)).toEqual({ ...plain, swordOnly: true });
    }
  });
});

describe('a Bandit King\'s men', () => {
  it('have not taken the rule, so that his fight stays as it was approved; a bandit of no King has', () => {
    const w = kingWorld([{ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, 0, 0), yaw: 0, groupId: 9 }, spawn(301, at(30, 0, 0), 0)], at(0, 0, 12));
    for (let i = 0; i < 120; i++) w.step(scriptedInput([], [], [], 0));
    const men = w.sim.actors.find(isKing)!.henchmenList();
    expect(men.length, 'his men are there').toBeGreaterThan(0);
    expect(men.map((m) => underStarRule(m) !== null)).toEqual(men.map(() => false));
    const other = w.sim.actors.find((a) => a.id === 301 && a instanceof BanditActor)!;
    expect(underStarRule(other)).not.toBeNull();
    (BANDIT_AI as { starRuleKingsMen: boolean }).starRuleKingsMen = true;
    try {
      expect(men.map((m) => underStarRule(m) !== null), 'the switch is what keeps them out').toEqual(men.map(() => true));
    } finally {
      (BANDIT_AI as { starRuleKingsMen: boolean }).starRuleKingsMen = false;
    }
  });
});

describe('the bandit and the stars of the player', () => {
  for (const d of [10, 20, 30])
    it(`a. one star every 0.3 s for 6 s from ${d} m: he takes one, and comes on`, () => {
      const p = at(0, 0, d);
      let free = 0, busy = 0, evaded = 0, farthest = 0;
      for (const id of IDS) {
        const { w, b } = foe(id, p);
        let damage = 0;
        for (let i = 0; i < 20; i++) {
          const wasBusy = b.starBusy(w.ctx());
          const r = star(w, b);
          if (!r.applied) evaded++;
          else if (wasBusy) busy++;
          else {
            free++;
            damage += r.damage;
          }
          hold(w, p, steps(0.3));
        }
        expect(damage, `bandit ${id}: damage while he was free`).toBe(DAMAGE);
        farthest = Math.max(farthest, distXZ(b.pos, p));
      }
      console.log(`[bstar] a. ${d} m, ${IDS.length} bandits x 20 stars: ${free} landed on a free one, ${busy} on a busy one, ${evaded} evaded; after 6 s the farthest is ${farthest.toFixed(1)} m off`);
      // (beyond his sight, 24 m, the first star tells him only that he was hit: he swings where he stands, as ever, and sets out later)
      expect(farthest).toBeLessThan(d > BANDIT_AI.visionRangeAlert ? 10 : 5);
    });

  it('b. unaware and seated: the first star does its double, the next ones are evaded', () => {
    let evaded = 0;
    const costs = new Set<number>();
    for (const id of IDS.slice(0, 5)) {
      const p = at(0, 0, 18);
      const w = setup([spawn(id, at(0, 0, 0), Math.PI, { rest: 'sit' })], p);
      hold(w, p, 3);
      const b = w.bandits()[0];
      expect([b.isSeated(), b.awareness()]).toEqual([true, 'unaware']);
      const hits = () => w.events('hit', (e) => e.targetId === id);
      const parried = () => w.events('deflect', (e) => e.targetId === id);
      const thrown = () => {
        const n = hits().length + parried().length;
        throwShuriken(w.ctx(), createShuriken, { ownerId: w.player.id, faction: 'player', pos: at(0, 0.8, p.z), vel: at(0, 0, -COMBAT.shurikenSpeed), damage: COMBAT.shurikenDamage, hitKind: 'shuriken', gravity: 0 });
        for (let i = 0; i < 60 && hits().length + parried().length === n; i++) step(w, p);
        expect(hits().length + parried().length).toBe(n + 1);
      };
      thrown();
      expect(hits()).toHaveLength(1);
      costs.add(hits()[0].p.damage as number);
      for (let k = 1; k <= 3; k++) {
        hold(w, p, steps(0.1));
        thrown();
        expect(hits(), `bandit ${id}, star ${k + 1}`).toHaveLength(1);
        evaded++;
      }
    }
    console.log(`[bstar] b. seated and unaware: the first star cost ${[...costs].join(' / ')} (${COMBAT.shurikenDamage} x ${COMBAT.shurikenSneakMul}); of the next 15 he evaded ${evaded}`);
    expect([...costs]).toEqual([COMBAT.shurikenDamage * COMBAT.shurikenSneakMul]);
  });

  it('c. busy, he is hit; and a star evaded just before it changes nothing in his warning', () => {
    const p = at(0, 0, 1.8);
    const landed: Record<string, number> = {};
    for (const phase of ['windup', 'recover', 'stagger'] as const) {
      landed[phase] = 0;
      for (const id of IDS) {
        const { w, b } = foe(id, p);
        expect(star(w, b).applied).toBe(true);
        hold(w, p, 6);
        if (phase === 'stagger') {
          // (of Ink Fire, not of the sword: for 0.5 s after that a star lands anyway)
          deliverHit(w.ctx(), b, makeHit(w.player, b, { kind: 'fire', damage: 1, knockback: 2, heavy: true }));
        }
        for (let i = 0; i < steps(2.5) && !(b.debug().action === phase && b.debug().actionT > 0.05); i++) step(w, p);
        expect(b.debug().action, `bandit ${id}`).toBe(phase);
        expect(onStarGuard(b.starGuard!, w.sim.time), 'on guard, so only being busy lets it through').toBe(true);
        if (star(w, b).applied) landed[phase]++;
      }
    }
    // his first warning, from its beginning to the blow
    const warning = (id: number, evade: boolean) => {
      const { w, b } = foe(id, p);
      star(w, b);
      hold(w, p, 6);
      const t0 = w.sim.time;
      if (evade) expect(star(w, b).applied).toBe(false);
      for (let i = 0; i < steps(3) && !blows(w, b).length; i++) step(w, p);
      expect(blows(w, b)).toHaveLength(1);
      return { wait: tells(w, b)[0].time - t0, length: blows(w, b)[0].time - tells(w, b)[0].time };
    };
    let least = Infinity;
    const lengths: number[] = [];
    for (const id of IDS) {
      const on = warning(id, true);
      STAR_RULE_OFF.add('bandit');
      const off = warning(id, false);
      STAR_RULE_OFF.delete('bandit');
      expect(on.length).toBeCloseTo(off.length, 6);
      lengths.push(on.length);
      least = Math.min(least, on.wait);
    }
    console.log(`[bstar] c. landed in his wind-up ${landed.windup}, recovery ${landed.recover}, stagger ${landed.stagger} of ${IDS.length} each; warning ${Math.min(...lengths).toFixed(3)} to ${Math.max(...lengths).toFixed(3)} s (table ${BANDIT.swing.telegraph}), begun ${least.toFixed(2)} s after the evaded star at the earliest`);
    expect(landed).toEqual({ windup: IDS.length, recover: IDS.length, stagger: IDS.length });
    expect(least).toBeGreaterThan(BANDIT_AI.slipTime - 1e-6);
  });

  it('d. up to 0.5 s after a hit of the sword a star lands, 0.7 s after it is evaded', () => {
    const p = at(0, 0, 14);
    const row: string[] = [];
    for (const after of [0.1, 0.2, 0.3, 0.4, 0.5, 0.7]) {
      let landed = 0;
      for (const id of IDS) {
        const { w, b } = foe(id, p);
        star(w, b);
        hold(w, p, steps(0.6));
        expect(deliverHit(w.ctx(), b, makeHit(w.player, b, { kind: 'swipe', damage: 10, knockback: 2 })).applied).toBe(true);
        hold(w, p, steps(after));
        if (star(w, b).applied) landed++;
      }
      row.push(`${after} s: ${landed}`);
      expect(landed, `${after} s after the sword`).toBe(after <= STAR.afterSword ? IDS.length : 0);
    }
    console.log(`[bstar] d. landed of ${IDS.length}, after a hit of the sword: ${row.join(', ')}`);
  });

  it('e. one star every 3.2 s: each lands, and he attacks as often as without the rule', () => {
    const p = at(0, 0, 1.8);
    const minute = (id: number) => {
      const { w, b } = foe(id, p);
      let thrown = 0, landed = 0;
      for (let i = 0; i < steps(60); i++) {
        if (i % steps(3.2) === 0) {
          thrown++;
          if (star(w, b).applied) landed++;
        }
        step(w, p);
      }
      return { thrown, landed, attacks: tells(w, b).length };
    };
    let on = 0, off = 0, thrown = 0, landed = 0;
    for (const id of IDS.slice(0, 5)) {
      const a = minute(id);
      STAR_RULE_OFF.add('bandit');
      const o = minute(id);
      STAR_RULE_OFF.delete('bandit');
      expect(a.landed, `bandit ${id}`).toBe(a.thrown);
      expect(a.attacks, `bandit ${id}`).toBeGreaterThanOrEqual(0.8 * o.attacks);
      thrown += a.thrown;
      landed += a.landed;
      on += a.attacks;
      off += o.attacks;
    }
    console.log(`[bstar] e. every 3.2 s for a minute, 5 bandits: ${landed} of ${thrown} landed; attacks begun ${on}, with the rule off ${off}`);
    expect(off).toBeGreaterThan(0);
  });

  it('f. from 3 m he slips it where he stands; from 10 m he keeps coming', () => {
    let one = 0, pouch = 0, least = Infinity;
    for (const id of IDS) {
      const p = at(0, 0, 3);
      const { w, b } = foe(id, p);
      star(w, b);
      hold(w, p, steps(0.25)); // (his flinch is over, he walks)
      const stood = { ...b.pos };
      for (let k = 0; k < 4; k++) {
        expect(star(w, b).applied).toBe(false);
        expect(b.view().starEvade?.kind).toBe('step');
        hold(w, p, steps(BANDIT_AI.slipTime), () => {
          pouch = Math.max(pouch, distXZ(b.pos, stood));
          if (k === 0) one = Math.max(one, distXZ(b.pos, stood));
        });
        if (k === 0) least = Math.min(least, Math.abs(b.pos.x - stood.x));
      }
    }
    /** The way he has made in 1.2 s, a star at him every 0.3 s. */
    const way = (id: number) => {
      const p = at(0, 0, 10);
      const { w, b } = foe(id, p);
      for (let k = 0; k < 4; k++) {
        star(w, b);
        hold(w, p, steps(0.3));
      }
      return 10 - distXZ(b.pos, p);
    };
    let on = Infinity, off = Infinity;
    for (const id of IDS) {
      const a = way(id);
      STAR_RULE_OFF.add('bandit');
      const o = way(id);
      STAR_RULE_OFF.delete('bandit');
      expect(a, `bandit ${id}`).toBeGreaterThan(o - 0.05);
      on = Math.min(on, a);
      off = Math.min(off, o);
    }
    console.log(`[bstar] f. from 3 m: at most ${one.toFixed(2)} m from where he stood after one star, ${pouch.toFixed(2)} m over four in a row, at least ${least.toFixed(2)} m across its line; from 10 m the slowest makes ${on.toFixed(2)} m in 1.2 s, with the rule off ${off.toFixed(2)} m`);
    expect(one).toBeLessThan(0.6);
    expect(pouch).toBeLessThan(0.6);
    expect(least).toBeGreaterThan(0.15);
  });

  const lake = (): Level => ({
    ...flatLevel([], [], (x) => (x > 1 ? -1.2 : 0)),
    rivers: [{ points: [{ x: 6, y: -60 }, { x: 6, y: 60 }], widths: [10, 10], surfaceY: [0, 0], flow: 0 }],
  });
  const PLACES: [string, () => Level, number, (w: W, b: BanditActor) => boolean][] = [
    ['a deck 1.6 m wide, 3 m up', () => flatLevel([solid(box3(-0.8, 0, -20, 0.8, 3, 20))]), 3.01, (_w, b) => b.pos.y > 2.9],
    ['the bank of a deep-water zone', () => flatLevel([], [zone('deepWater', box3(1.2, -3, -20, 8, 0.3, 20))]), 0, (w, b) => !w.sim.physics.inZone(b.bounds(), 'deepWater')],
    ['the bank of a river 1.2 m deep, without a zone', lake, 0, (w, b) => (w.sim.physics.waterAt(b.pos.x, b.pos.z)?.surfaceY ?? -Infinity) - b.pos.y <= 0.9],
  ];
  it.each(PLACES)('g. 200 near stars on %s: he is never off it', (name, level, y, safe) => {
    const { w, b } = foe(301, at(0.3, y, 2.8), level(), at(0.5, y, 0));
    const from = { min: Infinity, max: -Infinity };
    let i = 0, next = 0, thrown = 0, slips = 0, across = 0, x0 = 0;
    const hit: Record<string, number> = {};
    // (the player sways, so that he walks up to the edge too. He is kept from striking: in reach he would strike without a pause, and a star
    // into a blow of his lands, so that hardly one would make him slip)
    for (; b.starGuard!.n < 200 && i < steps(600); i++) {
      (b as unknown as { cooldown: number }).cooldown = 1;
      if (i === next) {
        x0 = b.pos.x;
        const doing = b.debug().action;
        if (star(w, b).applied) hit[doing] = (hit[doing] ?? 0) + 1;
        else if (b.view().starEvade?.kind === 'step') slips++;
        next += [18, 24, 48, 30][thrown++ % 4];
      }
      step(w, at(0.3 + 0.3 * Math.sin(i / 70), y, 2.8));
      if (b.view().starEvade?.kind === 'step') across = Math.max(across, Math.abs(b.pos.x - x0));
      from.min = Math.min(from.min, b.pos.x);
      from.max = Math.max(from.max, b.pos.x);
      expect(safe(w, b), `step ${i}: ${b.pos.x.toFixed(2)}, ${b.pos.y.toFixed(2)}, ${b.pos.z.toFixed(2)}`).toBe(true);
    }
    console.log(`[bstar] g. ${name}: ${b.starGuard!.n} evaded of ${thrown}, ${slips} by a slip, at most ${across.toFixed(2)} m across, in ${(i * DT).toFixed(0)} s, x from ${from.min.toFixed(2)} to ${from.max.toFixed(2)}; landed while ${JSON.stringify(hit)}, attacks begun ${tells(w, b).length}`);
    expect(b.starGuard!.n).toBeGreaterThanOrEqual(200);
    expect(slips).toBeGreaterThan(150);
    expect(across).toBeGreaterThan(0.15);
  });

  it('h. nobody throws: a minute of a real fight, every step the same with the rule on and off', () => {
    const fight = () => {
      const w = setupReal([spawn(301, at(0, 0, 6), Math.PI), spawn(302, at(-3, 0, 6), Math.PI), spawn(303, at(3, 0, 6), Math.PI)], at(0, 0, 0));
      const hashes: number[] = [];
      let seen = 0;
      for (let i = 0; i < steps(60); i++) {
        const men = w.bandits().filter((b) => b.alive());
        for (const b of men) b.health.hp = b.health.max; // (else it is over in a few seconds)
        const near = men.sort((a, b) => distXZ(a.pos, w.player.pos) - distXZ(b.pos, w.player.pos))[0];
        const input: InputState = scriptedInput([], i % 90 === 0 ? ['attack'] : [], [], near ? yawToward(w.player.pos, near.pos) : 0);
        w.step(input);
        let h = 2166136261;
        const s = JSON.stringify([w.sim.actors.map((a) => a.view()), w.log.slice(seen)]);
        for (let k = 0; k < s.length; k++) h = Math.imul(h ^ s.charCodeAt(k), 16777619);
        hashes.push(h);
        seen = w.log.length;
      }
      return { hashes, thrown: w.events('throw').length, attacks: w.events('enemyTelegraph').length, hits: w.events('hit').length };
    };
    const on = fight();
    STAR_RULE_OFF.add('bandit');
    const off = fight();
    const first = on.hashes.findIndex((h, i) => h !== off.hashes[i]);
    console.log(`[bstar] h. ${on.hashes.length} steps, ${on.attacks} attacks, ${on.hits} hits, ${on.thrown} thrown: first step that differs ${first}`);
    expect(on.thrown).toBe(0);
    expect(on.attacks).toBeGreaterThan(5);
    expect(on.hits).toBeGreaterThan(5);
    expect(first).toBe(-1);
  });

  it('l. throw, close, cut: the first cut of the real sword lands as often as without the rule', () => {
    const cuts = (stars: number) => {
      let landed = 0;
      for (const id of IDS) {
        const w = setupReal([spawn(id, at(0, 0, 0), 0)], at(0, 0, 8));
        const b = w.bandits()[0];
        const stand = (p: Vec3, input?: InputState) => {
          Object.assign(w.player.pos, p);
          Object.assign(w.player.vel, at(0, 0, 0));
          w.player.health.hp = w.player.health.max;
          w.player.health.invuln = 5;
          w.step(input);
        };
        const face = () => yawToward(w.player.pos, b.pos);
        for (let i = 0; i < 3; i++) stand(at(0, 0, 8));
        alertOn(w, b);
        for (let k = 0; k < stars; k++) {
          const hit: MechanicsHitInfo = makeHit(w.player, b, { kind: 'shuriken', damage: 1, knockback: 2.5 });
          hit.thrownFrom = { x: 0, y: 1.1, z: 8 };
          deliverHit(w.ctx(), b, hit);
          for (let i = 0; i < steps(0.3); i++) stand(at(0, 0, 8), scriptedInput([], [], [], face()));
        }
        // (he is there: 1.6 m before the bandit, and cuts at once, while the last evasion may still run)
        const n = w.events('hit', (e) => e.targetId === id && e.kind === 'swipe').length;
        for (let i = 0; i < steps(0.5); i++) stand(at(b.pos.x, 0, b.pos.z + 1.6), scriptedInput([], i === 0 ? ['attack'] : [], [], Math.PI));
        if (w.events('hit', (e) => e.targetId === id && e.kind === 'swipe').length > n) landed++;
      }
      return landed;
    };
    const row: string[] = [];
    for (const stars of [1, 2, 3]) {
      const on = cuts(stars);
      STAR_RULE_OFF.add('bandit');
      const off = cuts(stars);
      STAR_RULE_OFF.delete('bandit');
      row.push(`after ${stars}: ${on}, with the rule off ${off}`);
      expect(on, `after ${stars} stars`).toBeGreaterThanOrEqual(Math.min(18, off));
    }
    console.log(`[bstar] l. first cut landed of ${IDS.length}, ${row.join('; ')}`);
  });

  it('m. a whole pouch, then every star as it comes back: he attacks at least 80 % as often as without the rule', () => {
    const minute = (id: number, pouch: number, p: Vec3) => {
      const { w, b } = foe(id, p);
      let thrown = 0, landed = 0;
      for (let i = 0; i < steps(60); i++) {
        if (i < pouch * 18 ? i % 18 === 0 : (i - pouch * 18) % 150 === 0) {
          thrown++;
          if (star(w, b).applied) landed++;
        }
        step(w, p);
      }
      return { thrown, landed, attacks: tells(w, b).length };
    };
    for (const pouch of [3, 7]) for (const d of [1.8, 12]) {
      let on = 0, off = 0, thrown = 0, landed = 0, all = 0;
      for (const id of IDS.slice(0, 8)) {
        const a = minute(id, pouch, at(0, 0, d));
        STAR_RULE_OFF.add('bandit');
        const o = minute(id, pouch, at(0, 0, d));
        STAR_RULE_OFF.delete('bandit');
        on += a.attacks;
        off += o.attacks;
        thrown += a.thrown;
        landed += a.landed;
        all += o.landed;
      }
      console.log(`[bstar] m. ${pouch} at once, then one every 2.5 s, from ${d} m: attacks a minute ${(on / 8).toFixed(1)}, with the rule off ${(off / 8).toFixed(1)}; landed ${landed} of ${thrown}, with it off ${all}`);
      expect(off).toBeGreaterThan(0);
      expect(on).toBeGreaterThanOrEqual(0.8 * off);
    }
  });

  it.each([12, 3])('i. the lieutenant from %s m: the second star glances off his guard, and he begins no blow meanwhile', (d) => {
    const p = at(0, 0, d);
    let turned = 0, own = 0;
    for (const id of IDS) {
      const w = setup([spawn(id, at(0, 0, 0), 0, {}, 'lieutenant')], p);
      hold(w, p, 3);
      const he = w.bandits()[0];
      alertOn(w, he);
      expect(underStarRule(he)).toBe(he);
      expect(star(w, he).applied).toBe(true);
      hold(w, p, steps(0.25));
      const r = star(w, he);
      expect(r).toMatchObject({ applied: false, deflected: true });
      const e = he.view().starEvade;
      if (!e) { own++; continue; } // (his guard against the sword was up already: it has answered)
      turned++;
      expect(e.kind).toBe('guard');
      const before = tells(w, he).length;
      hold(w, p, steps(STAR.evade) - 1);
      expect(tells(w, he).length).toBe(before);
    }
    console.log(`[bstar] i. the lieutenant from ${d} m: ${turned} of ${IDS.length} second stars turned by the rule, ${own} by the guard he had up`);
    expect(turned + own).toBe(IDS.length);
  });

  // THE LEAD's RULING (bfa3ad3d): in a stagger or a fall a star caused no further star lands, in the rise a star woke him into one more does
  const every = (w: W, b: BanditActor, p: Vec3, n: number, s: number) =>
    Array.from({ length: n }, () => {
      hold(w, p, steps(s));
      return star(w, b).applied;
    });
  const cut = (w: W, b: BanditActor) => deliverHit(w.ctx(), b, makeHit(w.player, b, { kind: 'swipe', damage: 1, knockback: 0 }));

  it('n. lying in wait: the star that wakes him and one more land, no third while he rises; woken by something else he is open to all', () => {
    const p = at(0, 0, 10);
    const lurker = (id: number) => {
      const w = setup([spawn(id, at(0, 0, 0), 0, { ambush: { at: at(0, 0, -40), radius: 3 } })], p);
      hold(w, p, 3);
      const b = w.bandits()[0];
      expect((b as unknown as { lurking: boolean }).lurking).toBe(true);
      return { w, b };
    };
    for (const id of IDS) {
      const { w, b } = lurker(id);
      expect(star(w, b).applied).toBe(true);
      expect(every(w, b, p, 3, 0.15), 'at 0.15, 0.30 and 0.45 s, still rising').toEqual([true, false, false]);
      expect(b.starGuard!.n, 'sparks, no evasions').toBe(0);
      hold(w, p, steps(BANDIT_AI.ambushRise));
      expect(star(w, b).applied, 'on his feet he evades').toBe(false);
      expect(b.starGuard!.n).toBe(1);
      // (cut in the rise: open again)
      const c = lurker(id);
      star(c.w, c.b);
      expect(every(c.w, c.b, p, 2, 0.1)).toEqual([true, false]);
      cut(c.w, c.b);
      expect(every(c.w, c.b, p, 2, 0.1)).toEqual([true, true]);
      // (woken by the circle: his warning)
      const o = lurker(id);
      o.b.springGroup(o.w.ctx());
      expect(every(o.w, o.b, p, 3, 0.15)).toEqual([true, true, true]);
    }
  });

  it('o. staggered or in the air by a star: no further one lands; by the sword: every one', () => {
    const p = at(0, 0, 10);
    const heavy = (w: W, b: BanditActor) => {
      b.health.hp = b.health.max;
      const hit: MechanicsHitInfo = makeHit(w.player, b, { kind: 'shuriken', damage: 12, knockback: 2.5, heavy: true });
      hit.thrownFrom = { x: p.x, y: p.y + 1.1, z: p.z };
      return deliverHit(w.ctx(), b, hit);
    };
    for (const id of IDS) {
      const { w, b } = foe(id, p);
      expect(heavy(w, b).applied).toBe(true);
      expect(b.debug().action).toBe('stagger');
      expect(every(w, b, p, 3, 0.15)).toEqual([false, false, false]);
      expect(b.starGuard!.n).toBe(0);
      cut(w, b);
      expect(every(w, b, p, 1, 0.05)).toEqual([true]);
      // (knocked off something high: put into the air in his flinch)
      for (const by of ['star', 'sword'] as const) {
        const f = foe(id, p);
        star(f.w, f.b);
        f.b.pos.y += 14;
        hold(f.w, p, steps(0.3));
        if (by === 'sword') {
          cut(f.w, f.b);
          hold(f.w, p, steps(0.3));
        }
        expect(f.b.debug().action, by).toBe('none');
        expect(f.b.pos.y, by).toBeGreaterThan(2);
        const n = f.b.starGuard!.n;
        expect(star(f.w, f.b).applied, by).toBe(by === 'sword');
        expect(f.b.starGuard!.n).toBe(n);
      }
    }
  });

  it('j. the view: `n` rises with every star, duck from afar, step from near by, and nothing 0.6 s later', () => {
    const p = at(0, 0, 14);
    const { w, b } = foe(301, p);
    const row: string[] = [];
    const see = () => {
      const e = b.view().starEvade;
      row.push(e ? `${e.n} ${e.kind} ${e.t.toFixed(2)}` : 'none');
      return e;
    };
    star(w, b);
    expect(see(), 'the star that lands is no evasion').toBeUndefined();
    hold(w, p, steps(0.3));
    star(w, b);
    expect(see()).toMatchObject({ n: 1, kind: 'duck', t: 0 });
    hold(w, p, 6);
    expect(see()!.t).toBeGreaterThan(0);
    star(w, b);
    expect(see()).toMatchObject({ n: 2, kind: 'duck', t: 0 });
    hold(w, p, 6);
    star(w, b, at(b.pos.x, 1.1, b.pos.z + 2));
    expect(see()).toMatchObject({ n: 3, kind: 'step', t: 0 });
    hold(w, p, steps(0.6));
    expect(see()).toBeUndefined();
    console.log(`[bstar] j. ${row.join(' | ')}`);
  });

  it('k. his guard is gone after a stand-down, his death, his retirement, and the death and return of the player', () => {
    const p = at(0, 0, 12);
    const guarded = () => {
      const f = foe(301, p);
      star(f.w, f.b);
      hold(f.w, p, steps(0.3));
      expect(star(f.w, f.b).applied).toBe(false);
      return { ...f, on: () => onStarGuard(f.b.starGuard!, f.w.sim.time) || f.b.view().starEvade !== undefined };
    };
    const down = guarded();
    down.b.standDown(down.w.ctx());
    const dead = guarded();
    deliverHit(dead.w.ctx(), dead.b, makeHit(dead.w.player, dead.b, { kind: 'swipe', damage: 999, knockback: 1 }));
    const sent = guarded();
    sent.b.retire(sent.w.ctx());
    const again = guarded();
    again.w.player.health.hp = 0;
    again.w.step();
    const atDeath = again.on();
    star(again.w, again.b); // (still in the air when he fell)
    step(again.w, p);
    const row = { standDown: down.on(), death: dead.on(), retire: sent.on(), playerDead: atDeath, playerBack: again.on() };
    console.log(`[bstar] k. still on guard: ${JSON.stringify(row)}`);
    expect(row).toEqual({ standDown: false, death: false, retire: false, playerDead: false, playerBack: false });
  });
});
