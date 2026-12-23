// THE SHOGUN IS HURT ONLY IN HIS HALL (the Lead's rule, MASTER_AI.hallOnly): while his fort's gate is not yet solid,
// nothing the player does from OUTSIDE the door line takes health or poise from him; the hit is turned and still engages
// him. "Inside" is the gate's own test (GateController.playerInside): a player the doors would shut in is never denied. A
// blow is judged where he stands as it lands, a throw where he let go. (The test hall's door line is z −12; the kit's
// world has no gate controller, so its doors stay open unless a row adds one.)
import { afterEach, describe, expect, it } from 'vitest';
import type { Action, HitKind, InputState, Level } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { GateController } from '../../../core/gates';
import { box3, distXZ, Rng } from '../../../core/math';
import { Sim } from '../../../core/sim';
import { createShuriken } from '../../combat';
import { aimedAt } from '../../ronin/bots';
import { deliverHit, makeHit, type HitResultEx, type MechanicsHitInfo } from '../../shared/damage';
import { throwShuriken } from '../../shared/enemy';
import { ABILITY, COMBAT, DROP } from '../../shared/tuning';
import { masterFight } from './bots';
import { MASTER_AI } from './master';
import { at, engage, HALL, MASTER_ID, masterSpawn, setup, setupReal, templeHall } from './testkit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
type W = ReturnType<typeof setup>;

const RULE = MASTER_AI.hallOnly as { on: boolean; cue: 'sparks' | 'guard' };
const SHIPPED = { ...RULE };
afterEach(() => {
  Object.assign(RULE, SHIPPED);
});

const LINE = HALL.z0;
const OUTSIDE = at(0, 0, LINE - 0.5);
const FIRE1 = ABILITY.fire.levels[0];

interface Blow {
  kind: HitKind;
  damage: number;
  poise: number;
  heavy?: boolean;
  /** what the player throws for it (absent: a blow of his own body) */
  throws?: 'shuriken' | 'fireBolt';
  splash?: boolean;
}
const BLOWS: Record<string, Blow> = {
  swipe: { kind: 'swipe', damage: COMBAT.swipes[0].damage, poise: COMBAT.swipes[0].poise },
  'full spin': { kind: 'spin', damage: COMBAT.spin.damageMax, poise: COMBAT.spin.poiseMax, heavy: true },
  drop: { kind: 'drop', damage: DROP.directDamageMax, poise: DROP.directPoiseMax, heavy: true },
  shuriken: { kind: 'shuriken', damage: COMBAT.shurikenDamage, poise: COMBAT.shurikenPoise, throws: 'shuriken' },
  'direct Fire': { kind: 'fire', damage: FIRE1.damage, poise: FIRE1.poise, throws: 'fireBolt' },
  "Fire's burst": { kind: 'fire', damage: FIRE1.splashDamage, poise: FIRE1.splashPoise, throws: 'fireBolt', splash: true },
};
const NAMES = Object.keys(BLOWS);

/** The player lets go now: the `throw` event as combat emits it. Returns the projectile's id. */
function letGo(w: W, kind: 'shuriken' | 'fireBolt'): number {
  const projectileId = w.sim.nextId();
  w.sim.events.emit('throw', { ownerId: w.player.id, projectileId, pos: w.player.center(), vel: { x: 0, y: 0, z: 24 }, kind });
  return projectileId;
}
/** The blow lands now, through the shared delivery (a thrown one carries its throw's id, as combat's hits do). */
function land(w: W, b: Blow, sourceId?: number): HitResultEx {
  const hit: MechanicsHitInfo = makeHit(w.player, w.master, { kind: b.kind, damage: b.damage, poiseDamage: b.poise, heavy: b.heavy ?? false, knockback: 3 });
  if (sourceId !== undefined) hit.sourceId = sourceId;
  if (b.throws === 'fireBolt') hit.thrown = true;
  if (b.splash) hit.splash = true;
  return deliverHit(w.ctx(), w.master, hit);
}
const strike = (w: W, b: Blow): HitResultEx => land(w, b, b.throws ? letGo(w, b.throws) : undefined);
const moveTo = (w: W, z: number): void => {
  Object.assign(w.player.pos, { x: 0, y: 0, z });
};
/** A world one step old: he listens, the player stands at `p`. */
function fresh(p = OUTSIDE, level: Level = templeHall()): W {
  const w = setup(p, masterSpawn(), level);
  w.step();
  return w;
}
/** Everything a hit may change on him. */
function books(w: W) {
  const m = w.master as B;
  return {
    hp: w.master.hp() as number,
    poise: w.master.poise,
    ambushUsed: m.ambushUsed as boolean,
    breakShurikens: m.breakShurikens as number,
    counterHits: m.counterHits.length as number,
    hitByPlayerAt: m.hitByPlayerAt as number,
  };
}
const deflects = (w: W) => w.events('deflect', (p) => p.targetId === MASTER_ID);
/** One blow and the second after it, as text: two arms are the same fight when these are equal. */
function story(w: W, b: Blow): { r: HitResultEx; text: string } {
  const n0 = w.log.length;
  const r = strike(w, b);
  const after = books(w);
  const rows: string[] = [];
  for (let i = 0; i < 60; i++) {
    w.step();
    rows.push(JSON.stringify([w.master.currentState(), w.master.pos, w.master.hp(), w.player.pos, w.player.hp()]));
  }
  return { r, text: JSON.stringify([r, after, w.log.slice(n0).map((e) => e.type), rows]) };
}
/** The same world and blow with the rule on and off. */
function both(make: () => W, b: Blow) {
  RULE.on = true;
  const on = story(make(), b);
  RULE.on = false;
  const off = story(make(), b);
  RULE.on = true;
  return { on, off };
}
const noGate = (): Level => {
  const level = templeHall();
  delete level.forts[0].gate;
  return level;
};

describe('the Shogun is hurt only in his hall', () => {
  it('ships on, with the sparks', () => {
    expect(SHIPPED).toEqual({ on: true, cue: 'sparks' });
  });

  it('1. doors open, the player outside: every blow is turned, costs him nothing, and engages him', () => {
    for (const name of NAMES) {
      const w = fresh();
      expect(w.master.bossInfo().engaged, name).toBe(false); // (seen through the door, but not in his hall)
      const before = books(w);
      const r = strike(w, BLOWS[name]);
      expect(r, name).toEqual({ applied: false, damage: 0, killed: false });
      expect(books(w), name).toEqual(before);
      expect(before.ambushUsed, name).toBe(false);
      expect(w.master.bossInfo().engaged, name).toBe(true);
      expect((w.master as B).lastKnown, name).toEqual(w.player.pos);
      expect(w.events('bossEngaged').length, name).toBe(1);
      expect(deflects(w).length, name).toBe(1);
      expect(deflects(w)[0].p.guard, name).toBeUndefined();
      expect(w.events('hit', (p) => p.targetId === MASTER_ID).length, name).toBe(0);
    }
    // (the control: without the rule each of them lands, and the drop spends the ambush)
    RULE.on = false;
    for (const name of NAMES) {
      const w = fresh();
      expect(strike(w, BLOWS[name]).damage, name).toBeGreaterThan(0);
      if (name === 'drop') expect(books(w).ambushUsed).toBe(true);
    }
    console.log(`[hall] 1 outside, doors open: ${NAMES.join(', ')} → 0 damage, poise and ambush kept, engaged, deflect`);
  });

  it('1b. nor does it build his counter or break his cast', () => {
    const w = fresh();
    engage(w);
    for (let i = 0; i < 3; i++) strike(w, BLOWS.swipe);
    expect(books(w).counterHits).toBe(0);
    (w.master as B).state = 'levitate';
    for (let i = 0; i < 5; i++) strike(w, BLOWS.shuriken);
    strike(w, BLOWS.drop);
    expect(books(w).breakShurikens).toBe(0);
    expect(w.master.currentState()).toBe('levitate');
    console.log('[hall] 1b outside: 3 swipes build no counter; 5 shurikens and a drop do not break his cast');
  });

  it('1c. the real Fire of the real player, from outside: turned (and it lands without the rule)', () => {
    const lost = (on: boolean) => {
      RULE.on = on;
      const w = setupReal(at(0, 0, LINE - 2));
      (w.player as B).combat.grantAbility('fire');
      w.run(0.1);
      w.step(aimedAt(w.player, w.master, [], ['ability2']));
      for (let i = 0; i < 90; i++) w.step(aimedAt(w.player, w.master));
      expect(w.events('throw', (p) => p.kind === 'fireBolt' && p.ownerId === w.player.id).length).toBe(1);
      return { hp: w.master.maxHp() - w.master.hp(), turned: w.events('deflect', (p) => p.targetId === MASTER_ID && p.kind === 'fire').length };
    };
    const on = lost(true);
    const off = lost(false);
    expect(on).toEqual({ hp: 0, turned: 1 });
    expect(off.hp).toBeGreaterThan(0);
    console.log(`[hall] 1c the real Fire from outside: ${on.hp} damage with the rule, ${off.hp} without`);
  });

  it('2. doors open, the player INSIDE at 0.05, 0.5 and 3 m from the line: exactly the fight without the rule', () => {
    for (const d of [0.05, 0.5, 3])
      for (const name of NAMES) {
        const { on, off } = both(() => fresh(at(0, 0, LINE + d)), BLOWS[name]);
        expect(on.r.applied, `${name} at ${d} m`).toBe(true);
        expect(on.r.damage, `${name} at ${d} m`).toBeGreaterThan(0);
        expect(on.text, `${name} at ${d} m`).toBe(off.text);
      }
    console.log(`[hall] 2 inside at 0.05 / 0.5 / 3 m: ${NAMES.length * 3} blows identical with the rule on and off`);
  });

  it('2b. the line is `sealInside` where the fort has one, as for the gate', () => {
    const sealed = (): Level => {
      const level = templeHall();
      level.forts[0].sealInside = box3(HALL.x0, 0, LINE + 1, HALL.x1, HALL.ceiling, HALL.z1);
      return level;
    };
    expect(strike(fresh(at(0, 0, LINE + 0.95), sealed()), BLOWS.swipe).applied).toBe(false);
    expect(strike(fresh(at(0, 0, LINE + 1.05), sealed()), BLOWS.swipe).applied).toBe(true);
    console.log('[hall] 2b a seal box 1 m inside the courtyard: turned at 0.95 m, lands at 1.05 m');
  });

  it('3. a throw is judged where he let go: outside then in is turned, inside then out counts', () => {
    // a real shuriken in flight (he stands through his engage beat, longer than the flight)
    const flight = (from: number, to: number) => {
      const w = fresh(at(0, 0, from));
      throwShuriken(w.ctx(), createShuriken, {
        ownerId: w.player.id,
        faction: 'player',
        pos: w.player.center(),
        vel: { x: 0, y: 0, z: COMBAT.shurikenSpeed },
        damage: COMBAT.shurikenDamage,
        hitKind: 'shuriken',
        poiseDamage: COMBAT.shurikenPoise,
      });
      moveTo(w, to);
      const landed = () => w.events('hit', (p) => p.targetId === MASTER_ID).length + deflects(w).length;
      for (let i = 0; i < 60 && !landed(); i++) w.step();
      expect(landed()).toBe(1);
      expect((w.master as B).throwsFrom.size).toBe(0); // (forgotten once it has hit)
      return w.master.maxHp() - w.master.hp();
    };
    const cameIn = flight(LINE - 1, LINE + 4);
    const wentOut = flight(LINE + 1, LINE - 1.5);
    expect(cameIn).toBe(0);
    expect(wentOut).toBeGreaterThan(0);
    // Fire, its direct hit and its burst
    for (const name of ['direct Fire', "Fire's burst"]) {
      for (const [from, to, counts] of [[LINE - 1, LINE + 4, false], [LINE + 1, LINE - 1.5, true]] as const) {
        const w = fresh(at(0, 0, from));
        const id = letGo(w, 'fireBolt');
        moveTo(w, to);
        expect(land(w, BLOWS[name], id).applied, `${name} from ${from} to ${to}`).toBe(counts);
      }
    }
    console.log(`[hall] 3 a shuriken let go outside, landing with him inside: ${cameIn}; let go inside, landing with him outside: ${wentOut} (Fire and its burst alike)`);
  });

  it('3b. the record of throws stays small (5 s), and is kept through a living disengage: his throws fly on', () => {
    const w = fresh();
    const size = () => (w.master as B).throwsFrom.size as number;
    for (let i = 0; i < 3; i++) letGo(w, 'shuriken');
    expect(size()).toBe(3);
    w.run(4.5);
    expect(size()).toBe(3);
    w.run(0.7);
    expect(size()).toBe(0);
    engage(w);
    letGo(w, 'shuriken');
    (w.master as B).disengage(w.ctx());
    expect(size()).toBe(1);
    console.log('[hall] 3b throws remembered at 4.5 s, forgotten by 5.2 s; kept through a reset');
  });

  it('3b2. a real shuriken in flight while he lets go of the fight: still judged where it was let go', () => {
    // `forget`: the record wiped at the reset, as before the boss review (the control)
    const across = (from: number, to: number, forget = false) => {
      const w = fresh(at(0, 0, from));
      engage(w);
      throwShuriken(w.ctx(), createShuriken, { ownerId: w.player.id, faction: 'player', pos: w.player.center(), vel: { x: 0, y: 0, z: COMBAT.shurikenSpeed }, damage: COMBAT.shurikenDamage, hitKind: 'shuriken', poiseDamage: COMBAT.shurikenPoise });
      w.step();
      const landed = () => w.events('hit', (p) => p.targetId === MASTER_ID).length + deflects(w).length;
      expect(landed()).toBe(0); // (in the air)
      (w.master as B).disengage(w.ctx());
      if (forget) (w.master as B).throwsFrom.clear();
      moveTo(w, to);
      // (let go of the fight, he wakes to a player inside at once and steps out of the shuriken's line: he is held in it)
      const stand = { ...w.master.pos };
      for (let i = 0; i < 60 && !landed(); i++) {
        Object.assign(w.master.pos, stand);
        w.step();
      }
      expect(landed()).toBe(1);
      return w.events('hit', (p) => p.targetId === MASTER_ID).length;
    };
    const cameIn = across(LINE - 1, LINE + 4), wentOut = across(LINE + 1, LINE - 1.5);
    console.log(`[hall] 3b2 across his reset: let go outside, landing with him inside: ${cameIn} hits; let go inside, landing with him outside: ${wentOut}`);
    expect([cameIn, wentOut]).toEqual([0, 1]);
    expect([across(LINE - 1, LINE + 4, true), across(LINE + 1, LINE - 1.5, true)], 'without the record: judged where he stands').toEqual([1, 0]);
  });

  it('3c. a burn tick is judged where he stands at the tick (nothing links it to its throw)', () => {
    const tick: Blow = { kind: 'fire', damage: 1, poise: 0 };
    expect(land(fresh(), tick).applied).toBe(false);
    expect(land(fresh(at(0, 0, LINE + 0.5)), tick).applied).toBe(true);
    console.log('[hall] 3c a burn tick: turned with him outside, lands with him inside');
  });

  it('3d. what the latch refuses stays refused; a melee hit from outside ends the latch, engages him and is turned', () => {
    const w = fresh();
    const m = w.master as B;
    m.latched = true;
    expect(strike(w, BLOWS.shuriken).applied).toBe(false);
    expect(m.latched).toBe(true);
    expect(w.master.bossInfo().engaged).toBe(false);
    expect(strike(w, BLOWS.swipe).applied).toBe(false);
    expect(m.latched).toBe(false);
    expect(w.master.bossInfo().engaged).toBe(true);
    expect(w.master.hp()).toBe(w.master.maxHp());
    console.log('[hall] 3d latched: the shuriken refused as before; the swipe ends the latch, turned');
  });

  it('4. doors shut: nothing is turned; while they still swing the rule holds', () => {
    const shut = (): W => {
      const w = setup(at(0, 0, 2));
      const gates = new GateController(w.sim);
      for (let i = 0; i < 30 && !gates.isClosed(7); i++) {
        w.step();
        gates.step();
      }
      expect(gates.isClosed(7)).toBe(true);
      moveTo(w, LINE - 1.5);
      return w;
    };
    for (const name of NAMES) {
      const { on, off } = both(shut, BLOWS[name]);
      expect(on.r.applied, name).toBe(true);
      expect(on.text, name).toBe(off.text);
    }
    const w = setup(at(0, 0, 2));
    const gates = new GateController(w.sim, { swing: true });
    const swinging = () => w.events('gate', (p) => p.closeIn !== undefined).length > 0;
    for (let i = 0; i < 30 && !swinging(); i++) {
      w.step();
      gates.step();
    }
    expect(swinging()).toBe(true);
    expect(gates.isClosed(7)).toBe(false);
    moveTo(w, LINE - 1.5);
    expect(strike(w, BLOWS.swipe).applied).toBe(false);
    console.log(`[hall] 4 doors shut: ${NAMES.length} blows identical with the rule on and off; leaves still swinging: turned`);
  });

  it('5. a fort without a gate: nothing is turned', () => {
    for (const name of NAMES) {
      const { on, off } = both(() => fresh(OUTSIDE, noGate()), BLOWS[name]);
      expect(on.r.applied, name).toBe(true);
      expect(on.text, name).toBe(off.text);
    }
    console.log(`[hall] 5 no gate: ${NAMES.length} blows from outside identical with the rule on and off`);
  });

  it("6. cue 'guard': the same numbers, and the result carries `deflected`", () => {
    for (const name of NAMES) {
      RULE.cue = 'sparks';
      const a = fresh();
      strike(a, BLOWS[name]);
      RULE.cue = 'guard';
      const b = fresh();
      expect(strike(b, BLOWS[name]), name).toEqual({ applied: false, damage: 0, killed: false, deflected: true });
      expect(books(b), name).toEqual(books(a));
      expect(b.master.currentState(), name).toBe(a.master.currentState());
      expect(b.master.bossInfo().engaged, name).toBe(true);
      expect(deflects(b).length, name).toBe(1);
      expect(deflects(b)[0].p.guard, name).toBe(true);
    }
    console.log("[hall] 6 cue 'guard': same numbers, `deflected` on the result and `guard` on the event");
  });
});

describe('a player who fights inside sees no difference: 20 s, step for step, 5 seeds', () => {
  const SEEDS = [1, 2, 3, 4, 5];
  const STEPS = Math.round(20 / FIXED_DT);
  const firstDiff = (a: string[], b: string[]): number => {
    const n = Math.max(a.length, b.length);
    for (let i = 0; i < n; i++) if (a[i] !== b[i]) return i;
    return -1;
  };

  /** The real player walks in from outside, closes and fights (kept at full health: 20 s of fight whatever lands). */
  const walkIn = (seed: number, on: boolean, doors: boolean) => {
    RULE.on = on;
    const rng = new Rng(0x4a11 + seed * 7919);
    const w = setupReal(at(rng.range(-3, 3), 0, LINE - 3));
    const gates = doors ? new GateController(w.sim, { swing: true }) : null;
    const p = w.player;
    const health = (p as B).health as { hp: number; max: number };
    let blows = 0;
    let fromOutside = 0;
    const count = (e: { attackerId: number; targetId: number }) => {
      if (e.attackerId !== p.id || e.targetId !== MASTER_ID) return;
      blows++;
      if (p.pos.z < LINE) fromOutside++;
    };
    w.sim.events.on('hit', count);
    w.sim.events.on('deflect', count);
    let last = -100;
    const policy = (k: number): InputState => {
      const d = distXZ(p.pos, w.master.pos);
      const roll = rng.next();
      const deep = p.pos.z - LINE;
      if (deep > 3 && d > 5 && roll < 0.03) return aimedAt(p, w.master, ['forward'], ['throw']);
      if (deep > 3 && d < 3 && roll > 0.985) return aimedAt(p, w.master, [(k & 1 ? 'left' : 'right') as Action], ['dodge']);
      if (d > 1.9) return aimedAt(p, w.master, ['forward']);
      if (deep > 1 && k - last >= 9) {
        last = k;
        return aimedAt(p, w.master, [], ['attack']);
      }
      return aimedAt(p, w.master);
    };
    const rows: string[] = [];
    for (let k = 0; k < STEPS; k++) {
      health.hp = health.max;
      w.step(policy(k));
      gates?.step();
      rows.push(JSON.stringify([w.master.pos, w.master.hp(), w.master.poise, w.master.currentState(), p.pos, p.hp()]));
    }
    return { rows, blows, fromOutside };
  };

  for (const doors of [true, false])
    it(`7. he walks in and fights, ${doors ? 'the doors shutting behind him' : 'the doors open throughout (the rule on for all 20 s)'}`, () => {
      const out: string[] = [];
      for (const seed of SEEDS) {
        const on = walkIn(seed, true, doors);
        const off = walkIn(seed, false, doors);
        expect(on.rows.length).toBe(STEPS);
        expect(on.blows, `seed ${seed}`).toBeGreaterThan(0);
        expect(on.fromOutside, `seed ${seed}`).toBe(0);
        expect(firstDiff(on.rows, off.rows), `seed ${seed}`).toBe(-1);
        out.push(`${seed}: ${on.blows} blows`);
      }
      console.log(`[hall] 7 walk-in, doors ${doors ? 'live' : 'open'}: identical for ${STEPS} steps (${out.join(', ')})`);
    }, 240_000);

  it('7b. the bench’s decent bot with all three abilities, gates live', () => {
    const fight = (seed: number, on: boolean) => {
      RULE.on = on;
      const rows: string[] = [];
      const gcs = new WeakMap<object, GateController>();
      const orig = Sim.prototype.step;
      // (the real gate controller on the Sim the bench builds, as stretchIdentity.test does)
      (Sim.prototype as B).step = function (this: Sim, i: InputState, dt: number) {
        let g = gcs.get(this);
        if (!g) gcs.set(this, (g = new GateController(this, { swing: true })));
        const r = orig.call(this, i, dt);
        g.step();
        return r;
      };
      try {
        masterFight('decent', seed, { maxTime: 20, onStep: (m, p) => rows.push(JSON.stringify([m.pos, m.hp(), m.poise, m.currentState(), p.pos, p.hp()])) });
      } finally {
        Sim.prototype.step = orig;
      }
      return rows;
    };
    const out: string[] = [];
    for (const seed of SEEDS) {
      const on = fight(seed, true);
      const off = fight(seed, false);
      expect(on.length).toBeGreaterThan(0);
      expect(firstDiff(on, off), `seed ${seed}`).toBe(-1);
      out.push(`${seed}: ${on.length}`);
    }
    console.log(`[hall] 7b bench bot, gates live: identical (steps per seed ${out.join(', ')})`);
  }, 240_000);
});
