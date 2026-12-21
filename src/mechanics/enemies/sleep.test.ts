// E-SLEEP: Actor.canSleep() and the dt-correctness of a blade's unaware paths under the Sim's activation schedule
// (full rate ≤ 60 m, every 4th step 60–120 m with ctx.dt = the time since the last update, dormant beyond 120 m).
// Runs on core's real option (`new Sim(level, { activation: true })`, ACTIVATION); trackUpdates() records what the Sim
// did with each blade every step.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, Level } from '../../core/contract';
import { ACTIVATION, FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { angleDiff, box3, Rng } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { fireField } from '../shared/fire';
import { NinjaActor } from './index';
import { SLEEP } from './ninja';
import type { World } from './testkit';
import type { UpdateTrack } from './testkit';
import { at, setup, setupActivated, setupReal, spawn, trackUpdates, wideFlat } from './testkit';
import { scriptedInput } from '../../core/input';
import { earsFor } from './ears';
import { HOLD_SWITCH } from './squad';
import { createArcher } from '../archer';
import { createHeavy } from '../heavy';
import { createShogun } from '../boss';
import { stubShuriken } from '../shared/testing/stubs';
import { createNinja } from './index';
import { squadFor } from './squad';
import type { Actor } from '../../core/contract';

const LOG = !!(globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.SLEEP_LOG;
const PI = Math.PI;


const steps = (s: number) => Math.round(s / FIXED_DT);
/** How many steps in a row before step k the Sim skipped this actor. */
const skippedRun = (t: UpdateTrack, k: number) => {
  let n = 0;
  for (let i = k - 1; i >= 0 && !t.updated[i]; i--) n++;
  return n;
};
const yawErrDeg = (a: number, b: number) => Math.abs(angleDiff(a, b)) * (180 / PI);
// --------------------------------------------------------------------------------------------- (a) equivalence
describe('E-SLEEP (a): unaware paths at the thin rate match the full-rate run', () => {
  const cases: [string, EnemySpawn][] = [
    ['patrol (4 points, 10 m square)', spawn(901, at(0, 0, 0), 0, { patrol: [at(0, 0, 0), at(10, 0, 0), at(10, 0, 10), at(0, 0, 10)] })],
    ['patrol (3 points, long legs)', spawn(902, at(-20, 0, -5), 0, { patrol: [at(-20, 0, -5), at(15, 0, -5), at(0, 0, 25)] })],
    ['idle guard (facing its post yaw)', spawn(903, at(3, 0, 4), 1.1)],
    ['seated rester', spawn(904, at(-4, 0, 2), -2.2, { rest: 'sit' })],
    ['guard walking to a single-point post, then holding it', spawn(905, at(0, 0, 0), 0.4, { patrol: [at(12, 0, 6)] })],
  ];
  for (const [name, sp0] of cases)
    for (let phase = 0; phase < 4; phase++)
    it(`${name}, thin phase ${phase}: 60 s with the player 90 m away (thin) ends within 0.5 m and 5° of the full-rate run, same waypoint sequence`, () => {
      const sp = { ...sp0, id: sp0.id + phase * 10 };
      const player = at(90, 0, 0);
      const full = setup([sp], player, wideFlat());
      const thin = setupActivated([sp], player, wideFlat());
      const act = trackUpdates(thin);
      const seqOf = (w: World) => {
        const seq: number[] = [];
        return {
          seq,
          each: () => {
            const r = w.ninjas[0].debug().routeIdx;
            if (seq[seq.length - 1] !== r) seq.push(r);
          },
        };
      };
      const fs = seqOf(full);
      const ts = seqOf(thin);
      full.run(60, emptyInput(), fs.each);
      thin.run(60, emptyInput(), ts.each);
      const a = full.ninjas[0];
      const b = thin.ninjas[0];
      const st = act.get(b.id)!;
      const ups = st.updated.filter(Boolean).length;
      const thinShare = st.dts.filter((d, i) => !st.updated[i] || d > FIXED_DT * 1.5).length / st.updated.length; // steps skipped or covered by a coarse update
      const dp = Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
      const dy = yawErrDeg(a.debug().yaw, b.debug().yaw);
      if (LOG) console.log(`[sleep a] ${name} (phase ${phase}): Δpos ${dp.toFixed(3)} m, Δyaw ${dy.toFixed(2)}°, thin steps ${(thinShare * 100).toFixed(1)} %, updates ${ups} / ${st.updated.length}, waypoints ${fs.seq.length} / ${ts.seq.length}`);
      expect(a.debug().awareness).toBe('unaware');
      expect(b.debug().awareness).toBe('unaware');
      expect(dp).toBeLessThanOrEqual(0.5);
      expect(dy).toBeLessThanOrEqual(5);
      expect(ts.seq).toEqual(fs.seq);
      if (sp.patrol && sp.patrol.length > 1) {
        // PATROLS NEVER SLEEP (E-SLEEP.1): every step at full rate — the very same walk
        expect(thinShare).toBe(0);
        expect(dp).toBe(0);
      } else if (sp.patrol) expect(thinShare).toBeGreaterThan(0.6); // (full rate while walking to the post)
      else expect(thinShare).toBeGreaterThan(0.99);
    });
});

// ------------------------------------------------------------------------------------------------- (b) wake
describe('E-SLEEP (b): an approaching player — full rate before 60 m, detection within one thin interval of the full-rate run', () => {
  type Mode = 'walk' | 'sprint' | 'phase';
  const speeds: Record<Mode, number> = { walk: 3, sprint: 12.5, phase: 5 };
  const noise: Record<Mode, number> = { walk: 3, sprint: 10, phase: 0 };
  /** One approach: the player moves in a straight line from 130 m to `stopAt` and stays there. */
  const approach = (seed: number, mode: Mode, activation: boolean, hold = false) => {
    // the DISTANCE TIERS are what (b) proves: squad holding (Squad.holdNow) off unless asked for
    HOLD_SWITCH.on = hold;
    try {
      return approach0(seed, mode, activation);
    } finally {
      HOLD_SWITCH.on = true;
    }
  };
  const approach0 = (seed: number, mode: Mode, activation: boolean) => {
    const rng = new Rng(seed * 7919 + 13);
    const behind = mode === 'sprint' && rng.next() < 0.5; // a sprint from behind is detected by NOISE only
    const guardYaw = rng.range(-PI, PI);
    const fwd = { x: Math.sin(guardYaw), z: Math.cos(guardYaw) };
    const off = rng.range(-0.35, 0.35) + (behind ? PI : 0);
    const dir = { x: fwd.x * Math.cos(off) - fwd.z * Math.sin(off), z: fwd.x * Math.sin(off) + fwd.z * Math.cos(off) }; // guard → player
    const startD = 130;
    const stopAt = behind ? 4 : mode === 'phase' ? 7 : 6;
    const w = (activation ? setupActivated : setup)([spawn(910 + (seed % 7), at(0, 0, 0), guardYaw)], at(dir.x * startD, 0, dir.z * startD), wideFlat());
    const act = activation ? trackUpdates(w) : null;
    const n = w.ninjas[0];
    const st0 = w.player.stealth.bind(w.player);
    let phased = mode === 'phase';
    w.player.stealth = () => (phased ? { ...st0(), hidden: true, untargetable: true, phased: true, noiseRadius: 0 } : { ...st0(), noiseRadius: noise[mode] });
    let d = startD;
    const v = speeds[mode];
    let detected = Infinity;
    let fullBefore60 = true;
    let wokeAt = NaN;
    let wakeDt = NaN;
    const total = steps(Math.ceil((startD - stopAt) / v) + 4);
    for (let i = 0; i < total; i++) {
      d = Math.max(stopAt, startD - v * FIXED_DT * i);
      w.player.pos = at(dir.x * d, 0, dir.z * d);
      w.player.vel = d > stopAt ? { x: -dir.x * v, y: 0, z: -dir.z * v } : { x: 0, y: 0, z: 0 };
      if (mode === 'phase' && d <= stopAt) phased = false; // the Phase ends where he stops
      w.player.health.invuln = 5;
      w.step(emptyInput());
      if (act) {
        const st = act.get(n.id)!;
        const k = st.updated.length - 1;
        const dd = st.dists[k];
        if (dd <= ACTIVATION.full && !(st.updated[k] && st.dts[k] <= FIXED_DT * 1.5)) fullBefore60 = false;
        // waking: the first update after a run of more than thinEvery skipped steps (dormant)
        if (Number.isNaN(wokeAt) && st.updated[k] && skippedRun(st, k) > ACTIVATION.thinEvery) {
          wokeAt = dd;
          wakeDt = st.dts[k];
        }
      }
      if (n.debug().awareness !== 'unaware' && detected === Infinity) detected = i;
    }
    const st = act?.get(n.id);
    const dormantSteps = st ? st.updated.filter((u, i) => !u && st.dists[i] > ACTIVATION.dormant).length : 0;
    return { detected, fullBefore60, wokeAt, wakeDt, behind, dormantSteps };
  };
  for (const mode of ['walk', 'sprint', 'phase'] as Mode[])
    it(`${mode}: 20 seeded approaches from 130 m — dormant first, awake (full rate) before 60 m, detected within 4 ticks of the full-rate run`, () => {
      let worst = 0;
      let noiseOnly = 0;
      for (let seed = 1; seed <= 20; seed++) {
        const a = approach(seed, mode, false);
        const b = approach(seed, mode, true);
        expect(a.detected, `seed ${seed}: the full-rate guard detects him`).toBeLessThan(Infinity);
        expect(b.fullBefore60, `seed ${seed}`).toBe(true);
        expect(b.dormantSteps, `seed ${seed}: dormant beyond 120 m`).toBeGreaterThan(0);
        expect(b.wokeAt, `seed ${seed}: woke within the wake distance`).toBeLessThanOrEqual(ACTIVATION.dormant - ACTIVATION.hysteresis + 0.5);
        expect(b.wakeDt, `seed ${seed}: woke with one step's dt (no catch-up)`).toBeCloseTo(FIXED_DT, 9);
        const lag = b.detected - a.detected;
        worst = Math.max(worst, Math.abs(lag));
        if (a.behind) noiseOnly++;
        expect(Math.abs(lag), `seed ${seed}: detection tick ${b.detected} vs ${a.detected}`).toBeLessThanOrEqual(4);
      }
      if (LOG) console.log(`[sleep b] ${mode}: worst detection lag ${worst} ticks over 20 approaches (${noiseOnly} by noise only, from behind)`);
    });
  for (const mode of ['walk', 'sprint', 'phase'] as Mode[])
    it(`SQUAD HOLD — ${mode}: 20 seeded approaches from 130 m with the cell HELD: detected on the SAME tick as the full-rate run`, () => {
      for (let seed = 1; seed <= 20; seed++) {
        const a = approach(seed, mode, false);
        const b = approach(seed, mode, true, true);
        expect(b.detected, `seed ${seed}: detection tick ${b.detected} vs ${a.detected}`).toBe(a.detected);
      }
    });
});

// --------------------------------------------------------------------------------------------- (c) never asleep
describe('E-SLEEP (c): canSleep() is false whenever skipping could be noticed', () => {
  it('in a squad fight from alert to search to rest: canSleep() only while unaware, idle, at rest (squad-wide), never holding a token', () => {
    const sp = [spawn(920, at(0, 0, 6), PI), spawn(921, at(3, 0, 6), PI), spawn(922, at(-3, 0, 8), PI), spawn(923, at(30, 0, 30), PI)];
    const w = setup(sp, at(0, 0, 0), wideFlat());
    w.run(0.05);
    w.ninjas[0].notice(w.ctx(), w.player.pos, 'group');
    let sleptWhileStirred = 0;
    let sleptWithToken = 0;
    let sleptMidAction = 0;
    let awakeSteps = 0;
    const seen = new Set<string>();
    w.run(40, emptyInput(), () => {
      w.player.health.invuln = 5;
      if (w.sim.time > 4 && w.sim.time < 4.05) w.player.pos = at(150, 0, 150); // he leaves: they search, then rest
      for (const n of w.ninjas) {
        const d = n.debug();
        seen.add(`${d.awareness}/${d.action}`);
        if (!n.canSleep()) {
          awakeSteps++;
          continue;
        }
        const sq = n['squad']!;
        if (d.awareness !== 'unaware' || w.ninjas.some((m) => m.debug().awareness !== 'unaware')) sleptWhileStirred++;
        if (sq.melee.size || sq.throwers.size || sq.climbers.size) sleptWithToken++;
        if (d.action !== 'none') sleptMidAction++;
      }
    });
    if (LOG) console.log(`[sleep c] states seen: ${[...seen].join(', ')}; awake steps ${awakeSteps}`);
    expect(seen.has('alert/windup') || seen.has('alert/strike') || seen.has('alert/throwWindup')).toBe(true);
    expect([...seen].some((s) => s.startsWith('searching'))).toBe(true);
    expect(sleptWhileStirred).toBe(0);
    expect(sleptWithToken).toBe(0);
    expect(sleptMidAction).toBe(0);
    // and at the end, all back at rest, they may sleep again
    expect(w.ninjas.every((n) => n.debug().awareness === 'unaware')).toBe(true);
    expect(w.ninjas.filter((n) => n.alive()).every((n) => n.canSleep() || n.debug().role === 'return')).toBe(true);
  });
  it('a squad engaged ELSEWHERE: a member 80 m from the fight never sleeps while a mate is stirred', () => {
    const w = setup([spawn(930, at(0, 0, 6), PI), spawn(931, at(80, 0, 0), 0)], at(0, 0, 0), wideFlat());
    w.run(0.05);
    const far = w.ninjas[1];
    expect(far.canSleep()).toBe(true);
    w.ninjas[0].notice(w.ctx(), w.player.pos, 'noise'); // suspicious: the squad is stirred
    expect(far.debug().awareness).toBe('unaware');
    expect(far.canSleep()).toBe(false);
  });
  it('a boss escort or an arena post never sleeps; nor does an ambusher whose trigger reaches beyond SLEEP.ambushReach', () => {
    const lvl = wideFlat();
    lvl.spawns.enemies.push({ id: 990, kind: 'shogun', boss: 'shogun' as EnemySpawn['boss'], pos: at(50, 0, 50), yaw: 0, groupId: 7 });
    lvl.forts.push({ id: 1, name: 'arena', bounds: box3(-60, 0, 40, -40, 10, 60), courtyard: box3(-58, 0, 42, -42, 8, 58), entrances: [], bossSpawnId: 990 } as Level['forts'][number]);
    const w = setup(
      [
        spawn(940, at(52, 0, 50), 0, { groupId: 7 }), // the boss's group (escort)
        spawn(941, at(-50, 0, 50), 0, { groupId: 8 }), // posted in the arena's courtyard
        spawn(942, at(0, 0, 0), 0, { groupId: 9, ambush: { at: at(40, 0, 0), radius: 20 } }), // trigger 60 m out
        spawn(943, at(0, 0, 10), 0, { groupId: 10, ambush: { at: at(10, 0, 10), radius: 6 } }), // trigger within 16 m
        spawn(944, at(0, 0, -10), 0, { groupId: 11 }), // an ordinary guard
      ],
      at(150, 0, -150),
      lvl,
    );
    w.run(0.1);
    const [esc, arena, longAmb, shortAmb, guard] = w.ninjas;
    expect(esc.canSleep()).toBe(false);
    expect(arena.canSleep()).toBe(false);
    expect(longAmb.canSleep()).toBe(false);
    expect(shortAmb.canSleep()).toBe(true);
    expect(guard.canSleep()).toBe(true);
  });
  it('an ambusher being approached: its trigger is only ever evaluated at the full rate; it springs on the same tick as the full-rate run', () => {
    const run = (activation: boolean) => {
      const w = (activation ? setupActivated : setup)([spawn(950, at(0, 0, 0), 0, { groupId: 12, ambush: { at: at(0, 0, 12), radius: 6 } })], at(0, 0, 140), wideFlat());
      const act = activation ? trackUpdates(w) : null;
      const n = w.ninjas[0];
      let sprung = Infinity;
      let thinInTrigger = 0;
      for (let i = 0; i < steps(14); i++) {
        const z = Math.max(10, 140 - 12.5 * FIXED_DT * i);
        w.player.pos = at(0, 0, z);
        w.step(emptyInput());
        if (act) {
          const st = act.get(n.id)!;
          const k = st.updated.length - 1;
          if (Math.abs(z - 12) <= 6 && !(st.updated[k] && st.dts[k] <= FIXED_DT * 1.5)) thinInTrigger++;
        }
        if (sprung === Infinity && w.events('ambush').length) sprung = i;
      }
      return { sprung, thinInTrigger };
    };
    const a = run(false);
    const b = run(true);
    if (LOG) console.log(`[sleep c] ambush: sprung at tick ${a.sprung} (full) / ${b.sprung} (activation)`);
    expect(a.sprung).toBeLessThan(Infinity);
    expect(b.sprung).toBe(a.sprung);
    expect(b.thinInTrigger).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------- (d) events wake it
describe('E-SLEEP (d): an event flips canSleep() false on the very next evaluation (no update needed)', () => {
  const rest = () => {
    const w = setup([spawn(960, at(0, 0, 0), 0), spawn(961, at(70, 0, 0), 0)], at(100, 0, 100), wideFlat());
    w.run(0.1);
    expect(w.ninjas.every((n) => n.canSleep())).toBe(true);
    return w;
  };
  it('a hit', () => {
    const w = rest();
    deliverHit(w.ctx(), w.ninjas[0], makeHit(w.player, w.ninjas[0], { kind: 'shuriken', damage: 1, knockback: 0 }));
    expect(w.ninjas[0].canSleep()).toBe(false);
    expect(w.ninjas[1].canSleep()).toBe(false); // its squad is stirred
  });
  it("a player's shuriken stuck in a solid nearby (a distraction heard)", () => {
    const w = rest();
    const ctx = w.ctx();
    ctx.events.emit('throw', { projectileId: 77001, ownerId: w.player.id, pos: at(5, 1, 5), kind: 'shuriken' } as never);
    ctx.events.emit('projectileImpact', { projectileId: 77001, pos: at(2, 1, 2), onEntity: false } as never);
    expect(w.ninjas[0].canSleep()).toBe(false);
    w.step(emptyInput()); // its update hears it: suspicious, it investigates
    expect(w.ninjas[0].debug().awareness).toBe('suspicious');
    expect(w.ninjas[0].canSleep()).toBe(false);
  });
  it("a squad-mate's alert", () => {
    const w = rest();
    w.ninjas[1].notice(w.ctx(), w.player.pos, 'group');
    expect(w.ninjas[0].debug().awareness).toBe('unaware'); // 70 m away: the relay does not reach it
    expect(w.ninjas[0].canSleep()).toBe(false);
  });
  it('a fire lit under it', () => {
    const w = rest();
    const id = fireField(w.sim.physics).ignite(w.ctx(), { ownerId: w.player.id, faction: 'player', pos: at(0.5, 0, 0), radius: 1.5, duration: 3, hitKind: 'fire' });
    expect(id).not.toBeNull();
    expect(w.ninjas[0].canSleep()).toBe(false);
    expect(w.ninjas[1].canSleep()).toBe(true); // 70 m away: not near it
    fireField(w.sim.physics).quench(w.ctx(), id!);
    expect(w.ninjas[0].canSleep()).toBe(true);
  });
});

// --------------------------------------------------------------------------------------------- (f) cost
describe('E-SLEEP (f): canSleep() cost — no squad-membership walk; the per-step group read is the only O(actors) part', () => {
  it('never writes the squad membership map and walks it at most once per call (O(squad): E-SLEEP.5d body rule); never the Sim\'s live actor list; with the step\'s time, ONE group read per step', () => {
    const w = setup([spawn(970, at(0, 0, 0), 0), spawn(971, at(5, 0, 0), 0)], at(100, 0, 100), wideFlat());
    w.run(0.1);
    const n = w.ninjas[0];
    const sq = n['squad']!;
    // E-SLEEP.5d: the unseen-body check walks discovery's own candidate list (the squad's members) — read-only, once
    let walked = 0;
    const real = sq.members;
    const trap = new Proxy(real, {
      get(target, p) {
        if (p === 'set' || p === 'delete' || p === 'clear') throw new Error('canSleep() wrote the squad members');
        if (p === 'values') return () => { const it = target.values(); return { [Symbol.iterator]() { return this; }, next() { const r = it.next(); if (!r.done) walked++; return r; } }; };
        const v = Reflect.get(target, p, target);
        return typeof v === 'function' ? v.bind(target) : v;
      },
    });
    const saved = sq.members;
    const stepCtx = w.sim.context(emptyInput(), FIXED_DT); // (taken before the trap)
    Object.defineProperty(sq, 'members', { value: trap, configurable: true });
    const actors = w.sim.actors;
    Object.defineProperty(w.sim, 'actors', {
      get() {
        throw new Error('canSleep() touched the actor list');
      },
      configurable: true,
    });
    try {
      let t = 0;
      for (let i = 0; i < 10000; i++) if (n.canSleep()) t++;
      expect(t).toBe(10000);
      expect(walked / 10000).toBeLessThanOrEqual(real.size);
      // (E-SLEEP.3: the group read — non-blade members, a living boss of the group in the sim — is cached per step when
      // the step's context is passed; core's contract call has none, so it then reads once per call)
      const r0 = sq.othersReads;
      for (let i = 0; i < 1000; i++) n.canSleep(stepCtx);
      expect(sq.othersReads - r0).toBe(1);
    } finally {
      Object.defineProperty(sq, 'members', { value: saved, configurable: true });
      Object.defineProperty(w.sim, 'actors', { value: actors, configurable: true, writable: true });
    }
    expect(SLEEP.ambushReach).toBeLessThan(ACTIVATION.full);
  });
  void ({} as Vec3);
});

// ------------------------------------------------------------------------------------------- E-SLEEP.1 review

/** Handlers registered on a Sim's bus (every type, plus onAny). */
const handlerCount = (w: World) => {
  const bus = w.sim.events as unknown as { handlers: Map<string, Set<unknown>>; anyHandlers: Set<unknown> };
  let n = bus.anyHandlers.size;
  for (const set of bus.handlers.values()) n += set.size;
  return n;
};

describe('E-SLEEP.1 (review): the reviewer\'s probes', () => {
  it('a 10 m square patrol, the player 30 s at 125 m, then walking straight in (centre and 8 m aside): the same alert tick as full rate', () => {
    for (const aside of [0, 8]) {
      const trace = (activation: boolean) => {
        const sp = spawn(1501, at(0, 0, 0), 0, { patrol: [at(0, 0, 0), at(10, 0, 0), at(10, 0, 10), at(0, 0, 10)] });
        const w = (activation ? setupActivated : setup)([sp], at(5 + aside, 0, 125), wideFlat());
        w.run(30);
        let alertTick = Infinity;
        // he walks straight in (2.5 m/s) and stops in the patrol square's middle row (z 5)
        for (let i = 0; i < steps(60); i++) {
          const z = Math.max(5, 125 - 2.5 * FIXED_DT * i);
          w.player.pos = at(5 + aside, 0, z);
          w.player.vel = { x: 0, y: 0, z: z > 5 ? -2.5 : 0 };
          w.player.health.invuln = 5;
          w.step(emptyInput());
          if (alertTick === Infinity && w.ninjas[0].debug().awareness !== 'unaware') alertTick = i;
        }
        return { alertTick, pos: { ...w.ninjas[0].pos } };
      };
      const a = trace(false);
      const b = trace(true);
      if (LOG) console.log(`[sleep 1] walk-in ${aside} m aside: alert tick ${a.alertTick} (full) / ${b.alertTick} (activation)`);
      expect(a.alertTick).toBeLessThan(Infinity);
      expect(b.alertTick).toBe(a.alertTick);
      expect(b.pos).toEqual(a.pos);
    }
  });
  it('a corpse near a guard, the player 30 s at 150 m: the corpse has expired on his return (no false body discovery)', () => {
    const run = (activation: boolean) => {
      const w = (activation ? setupActivated : setup)([spawn(1511, at(0, 0, 4), 0), spawn(1512, at(0, 0, 0), 0)], at(0, 0, 3.4), wideFlat());
      w.run(0.1);
      deliverHit(w.ctx(), w.ninjas[0], makeHit(w.player, w.ninjas[0], { kind: 'assassination', damage: 999, knockback: 0 }));
      w.player.pos = at(0, 0, -150);
      w.run(30, emptyInput(), () => (w.player.pos = at(0, 0, -150)));
      // he returns behind the guard, which faces the corpse 4 m ahead
      w.player.pos = at(0, 0, -5);
      w.run(3, emptyInput(), () => (w.player.health.invuln = 5));
      return { body: w.events('awareness', (p) => p.reason === 'body').length, expired: w.ninjas[0].corpseExpired() };
    };
    const a = run(false);
    const b = run(true);
    if (LOG) console.log(`[sleep 2] corpse: body alarms ${a.body} (full) / ${b.body} (activation); expired ${a.expired} / ${b.expired}`);
    expect(b.expired).toBe(a.expired);
    expect(b.body).toBe(a.body);
  });
});

describe('E-SLEEP.1 (review): mixed squads and runtime bosses', () => {
  for (const cls of ['archer', 'heavy'] as const)
    it(`blade + ${cls}: the ${cls} alerted 100 m from the player keeps its sleeping blade squad-mate awake the very next step`, () => {
      const w = setupActivated([spawn(1521, at(0, 0, 0), 0, { groupId: 52 })], at(0, 0, 100), wideFlat());
      const make = cls === 'archer' ? createArcher : createHeavy;
      const other = make({ id: 1522, kind: 'ninja', class: cls, pos: at(4, 0, 0), yaw: 0, groupId: 52 } as EnemySpawn, w.sim.level, { shuriken: stubShuriken }) as unknown as Actor & { notice: (c: unknown, p: Vec3, r: string) => void; awareness(): string };
      w.sim.add(other);
      w.run(0.2);
      const blade = w.ninjas[0];
      expect(blade.canSleep()).toBe(true);
      other.notice(w.ctx(), w.player.pos, 'group');
      expect(other.awareness()).not.toBe('unaware');
      expect(blade.debug().awareness).toBe('unaware');
      expect(blade.canSleep()).toBe(false);
    });
  it('a boss added to a squad at runtime keeps its members awake; removed (leave / retire), they may sleep again — legacy shogun and a bossInfo boss', () => {
    const w = setup([spawn(1531, at(0, 0, 0), 0, { groupId: 53 })], at(0, 0, 100), wideFlat());
    w.run(0.2);
    const blade = w.ninjas[0];
    const sq = squadFor(w.sim.physics, 53);
    expect(blade.canSleep()).toBe(true);
    const shogun = createShogun({ id: 1532, kind: 'shogun', pos: at(10, 0, 0), yaw: 0, groupId: 53 } as EnemySpawn, w.sim.level, { shuriken: stubShuriken });
    sq.join(shogun as unknown as Parameters<typeof sq.join>[0]);
    expect(sq.hasBoss()).toBe(true);
    expect(blade.canSleep()).toBe(false);
    sq.leave(1532);
    expect(blade.canSleep()).toBe(true);
    const ronin = { id: 1533, pos: at(5, 0, 0), alive: () => true, faction: 'enemy', notice: () => undefined, bossInfo: () => ({}), awareness: () => 'unaware' };
    sq.join(ronin as unknown as Parameters<typeof sq.join>[0]);
    expect(blade.canSleep()).toBe(false);
    sq.leave(1533);
    expect(blade.canSleep()).toBe(true);
  });
});

describe('E-SLEEP.1 (review): retire — nothing of the instance runs afterwards; fresh blades with the same ids', () => {
  const group = (extra: Partial<EnemySpawn> = {}) => [spawn(1601, at(0, 0, 6), PI, { groupId: 60, ...extra }), spawn(1602, at(2.5, 0, 7), PI, { groupId: 60, ...extra }), spawn(1603, at(-2.5, 0, 7.5), PI, { groupId: 60, ...extra })];
  const retireAll = (w: World) => {
    const ctx = w.ctx();
    for (const n of w.ninjas) n.retire(ctx);
    w.sim.actors.splice(0, w.sim.actors.length, ...w.sim.actors.filter((a) => !w.ninjas.includes(a as NinjaActor)));
  };
  const freshTrace = (w: World, spawns: EnemySpawn[], ticks: number) => {
    const deps = (w.ninjas[0] as unknown as { deps: { shuriken: typeof stubShuriken } }).deps; // (the same shuriken factory)
    const fresh = spawns.map((s) => createNinja(s, w.sim.level, deps) as NinjaActor);
    for (const n of fresh) w.sim.add(n);
    const out: string[] = [];
    for (let i = 0; i < ticks; i++) {
      w.player.health.invuln = 5;
      w.step(emptyInput());
      out.push(fresh.map((n) => `${n.pos.x.toFixed(6)},${n.pos.z.toFixed(6)},${n.debug().awareness},${n.debug().action}`).join('|'));
    }
    return out;
  };
  for (const when of ['mid-swing with a melee token', 'mid-throw with a shuriken in the air', 'an ambusher half risen'] as const)
    it(`${when}: retire releases every claim, cuts its shurikens, removes every handler; fresh blades with the same ids behave like level load for 600 ticks`, () => {
      const amb = when === 'an ambusher half risen';
      const spawns = group(amb ? { ambush: { at: at(0, 0, 3), radius: 5 } } : {});
      const level = wideFlat();
      // (the combat kit's shuriken — the game's — can be cut; the test stub's cannot)
      const real = when === 'mid-throw with a shuriken in the air';
      const mk = (sp: EnemySpawn[]) => (real ? setupReal(sp, at(0, 0, 0), level) : setup(sp, at(0, 0, 0), level)) as unknown as World;
      const w = mk(spawns);
      earsFor(w.ctx()); // (the Sim's ears subscribe once; they are not the blade's)
      (w.player as unknown as { bindEvents?: (bus: unknown) => void }).bindEvents?.(w.sim.events); // (nor the player's)
      const before = handlerCount(w);
      // every handler registered DURING a blade's own update is that blade's
      const bus = w.sim.events as unknown as { handlers: Map<string, Set<unknown>> };
      const all = () => new Set([...bus.handlers.values()].flatMap((v) => [...v]));
      const bladeHandlers = new Set<unknown>();
      for (const n of w.ninjas) {
        const u = n.update.bind(n);
        n.update = (c) => {
          const pre = all();
          u(c);
          for (const f of all()) if (!pre.has(f)) bladeHandlers.add(f);
        };
      }
      w.run(0.05);
      if (!amb) for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
      const sq = squadFor(w.sim.physics, 60);
      const ok = (() => {
        for (let i = 0; i < steps(12); i++) {
          w.player.health.invuln = 5;
          if (amb && i === 2) w.player.pos = at(0, 0, 3.5);
          w.step(emptyInput());
          if (when === 'mid-swing with a melee token' && w.ninjas.some((n) => n.debug().action === 'windup' && sq.melee.has(n.id))) return true;
          if (when === 'mid-throw with a shuriken in the air' && w.events('throw', (p) => p.ownerId !== w.player.id).length) return true;
          if (amb && w.ninjas.some((n) => n.ambushPhase() === 'rise')) return true;
        }
        return false;
      })();
      expect(ok, `reached: ${when}`).toBe(true);
      const own = w.sim.projectiles.filter((p) => p.alive());
      retireAll(w);
      expect(sq.melee.size + sq.throwers.size + sq.climbers.size + sq.ringers.size, 'claims').toBe(0);
      expect(sq.members.size, 'squad membership').toBe(0);
      expect(sq.anyStirred()).toBe(false);
      if (when === 'mid-throw with a shuriken in the air') expect(own.filter((p) => p.alive()).length, 'shurikens in flight').toBe(0);
      expect(bladeHandlers.size, 'the blades registered handlers').toBeGreaterThan(0);
      expect([...all()].filter((f) => bladeHandlers.has(f)).length, 'blade event handlers left after retire').toBe(0);
      if (!real) expect(handlerCount(w), 'event handlers (stub world: nothing else registers)').toBe(before);
      // nothing of the retired instances runs: their state is frozen
      const frozen = w.ninjas.map((n) => JSON.stringify([n.pos, n.debug().action]));
      for (const n of w.ninjas) n.update(w.ctx());
      expect(w.ninjas.map((n) => JSON.stringify([n.pos, n.debug().action]))).toEqual(frozen);
      // fresh blades with the same ids (the player back at the same spot) vs. a world at level load
      if (!real) {
        w.player.pos = at(0, 0, 0);
        w.player.vel = { x: 0, y: 0, z: 0 };
      } else (w.player as unknown as { teleport: (p: Vec3, c: unknown) => void }).teleport(at(0, 0, 0), w.ctx());
      const replaced = freshTrace(w, spawns, 600);
      const load = mk(spawns);
      const ref: string[] = [];
      for (let i = 0; i < 600; i++) {
        load.player.health.invuln = 5;
        load.step(emptyInput());
        ref.push(load.ninjas.map((n) => `${n.pos.x.toFixed(6)},${n.pos.z.toFixed(6)},${n.debug().awareness},${n.debug().action}`).join('|'));
      }
      const firstDiff = replaced.findIndex((r, i) => r !== ref[i]);
      if (LOG) console.log(`[sleep retire] ${when}: first differing tick ${firstDiff}`);
      expect(firstDiff).toBe(-1);
    });
  it('the PREDECESSOR: a blade removed WITHOUT retire leaves stale claims — a fresh one with its id drops them (and the old one\'s listeners)', () => {
    const w = setup(group(), at(0, 0, 0), wideFlat());
    w.run(0.05);
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    const sq = squadFor(w.sim.physics, 60);
    for (let i = 0; i < steps(8) && sq.melee.size === 0; i++) w.step(emptyInput());
    const holder = w.ninjas.find((n) => sq.melee.has(n.id))!;
    expect(holder).toBeDefined();
    w.sim.actors.splice(w.sim.actors.indexOf(holder), 1); // removed without retire
    const fresh = createNinja(spawn(holder.id, at(20, 0, 20), 0, { groupId: 60 }), w.sim.level, { shuriken: stubShuriken }) as NinjaActor;
    w.sim.add(fresh);
    w.step(emptyInput());
    expect(sq.members.get(holder.id)).toBe(fresh);
    expect(fresh.debug().awareness).toBe('unaware');
    expect(sq.melee.has(holder.id)).toBe(false);
    expect(holder.alive()).toBe(false); // (torn down: retired)
    expect(holder['unlisten']).toBeNull();
  });
});

describe('E-SLEEP.2 (review): live duplicates, same-step replacement, retired instances, the wake-step kill', () => {
  const PROD = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
  const asProduction = <T>(fn: () => T): T => {
    const prev = PROD.NODE_ENV;
    PROD.NODE_ENV = 'production';
    const err = console.error;
    let logged = 0;
    console.error = () => logged++;
    try {
      const r = fn();
      expect(logged, 'production logs the rejection once').toBe(1);
      return r;
    } finally {
      PROD.NODE_ENV = prev;
      console.error = err;
    }
  };
  for (const where of ['near (2 m in front of the player)', 'far (60 m away)'] as const)
    it(`a LIVE same-id duplicate ${where}, production build: inert — no crash over 600 ticks, nothing registered, the original's view unchanged on every tick`, () => {
      const near = where.startsWith('near');
      const run = (withDup: boolean) => {
        const w = setup([spawn(1801, at(0, 0, 3), PI, { groupId: 80 })], at(0, 0, 0), wideFlat());
        const bus = w.sim.events as unknown as { handlers: Map<string, Set<unknown>> };
        const count = () => [...bus.handlers.values()].reduce((a, v) => a + v.size, 0);
        w.run(0.05);
        const before = count();
        let dup: NinjaActor | null = null;
        if (withDup) {
          dup = createNinja(spawn(1801, near ? at(0, 0, 2) : at(60, 0, 0), PI, { groupId: 80 }), w.sim.level, { shuriken: stubShuriken }) as NinjaActor;
          w.sim.add(dup);
        }
        const views: string[] = [];
        const go = () => {
          for (let i = 0; i < 600; i++) {
            w.player.health.invuln = 5;
            w.step(emptyInput());
            const v = w.ninjas[0].view();
            views.push(JSON.stringify([v.pos, v.yaw, v.anim, v.awareness, v.telegraph ?? null]));
          }
        };
        if (withDup) asProduction(go);
        else go();
        if (dup) {
          expect(dup.alive()).toBe(false);
          expect(dup.canSleep()).toBe(true);
          expect(dup.view().telegraph).toBeUndefined();
          expect(squadFor(w.sim.physics, 80).members.get(1801)).toBe(w.ninjas[0]);
          expect(count(), 'the duplicate registered no handler').toBe(before);
          expect(deliverHit(w.ctx(), dup, makeHit(w.player, dup, { kind: 'swipe', damage: 10, knockback: 0 })).applied).toBe(false);
        }
        return views;
      };
      const a = run(false);
      const b = run(true);
      expect(b.findIndex((v, i) => v !== a[i]), 'first tick the original differs').toBe(-1);
    });
  it('dev / tests: the live duplicate THROWS on its first path and stays inert', () => {
    const w = setup([spawn(1811, at(0, 0, 3), PI, { groupId: 81 })], at(0, 0, 0), wideFlat());
    w.run(0.05);
    const dup = createNinja(spawn(1811, at(0, 0, 2), PI, { groupId: 81 }), w.sim.level, { shuriken: stubShuriken }) as NinjaActor;
    w.sim.add(dup);
    expect(() => w.step(emptyInput())).toThrow(/same-id live duplicate/);
    expect(dup.alive()).toBe(false);
    expect(() => dup.update(w.ctx())).not.toThrow();
  });
  it('a SAME-STEP swap during a real swipe: the fresh blade is admitted by the hit (stirred published), the old listeners are gone, a late old retire() strips nothing', () => {
    const w = setupReal([spawn(1821, at(0, 0, 1.5), PI, { groupId: 82 }), spawn(1822, at(3, 0, 6), PI, { groupId: 82 })], at(0, 0, 0), wideFlat());
    w.run(0.2);
    const old = w.ninjas[0];
    const sq = squadFor(w.sim.physics, 82);
    // the game swaps the blade in this step, without retire, just before the player's swipe lands
    const fresh = createNinja(spawn(1821, at(0, 0, 1.5), PI, { groupId: 82 }), w.sim.level, { shuriken: (old as unknown as { deps: { shuriken: typeof stubShuriken } }).deps.shuriken }) as NinjaActor;
    w.sim.actors.splice(w.sim.actors.indexOf(old), 1, fresh);
    w.step(scriptedInput([], ['attack']));
    for (let i = 0; i < 20 && !w.events('hit', (p) => p.targetId === 1821).length; i++) w.step(emptyInput());
    const hit = w.events('hit', (p) => p.targetId === 1821)[0];
    expect(hit, 'the swipe landed on the fresh blade').toBeDefined();
    expect(sq.members.get(1821)).toBe(fresh);
    expect(fresh.debug().awareness).not.toBe('unaware');
    expect(sq.anyStirred(), 'its alert published to the squad').toBe(true);
    expect(old['unlisten'], 'the old blade\'s listeners are gone').toBeNull();
    const firesBefore = (old as unknown as { firesNear: Set<number> }).firesNear.size;
    fireField(w.sim.physics).ignite(w.ctx(), { ownerId: w.player.id, faction: 'player', pos: at(0, 0, 1.5), radius: 1.5, duration: 1, hitKind: 'fire' });
    expect((old as unknown as { firesNear: Set<number> }).firesNear.size, 'no old listener fires').toBe(firesBefore);
    // the fresh blade takes a melee token; a LATE retire() of the old blade must not strip it
    for (let i = 0; i < steps(6) && !sq.melee.has(1821); i++) {
      w.player.health.invuln = 5;
      w.step(emptyInput());
    }
    expect(sq.melee.has(1821)).toBe(true);
    old.retire(w.ctx());
    expect(sq.melee.has(1821)).toBe(true);
    expect(sq.members.get(1821)).toBe(fresh);
    expect(sq.anyStirred()).toBe(true);
  });
  it('a hit on a RETIRED living blade: nothing — no damage, no hit, no awareness event', () => {
    const w = setup([spawn(1831, at(0, 0, 3), PI, { groupId: 83 })], at(0, 0, 0), wideFlat());
    w.run(0.1);
    const n = w.ninjas[0];
    const hp = n['health'].hp;
    n.retire(w.ctx());
    const ev = w.log.length;
    const r = deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 10, knockback: 0 }));
    n.notice(w.ctx(), w.player.pos, 'group');
    expect(r.applied).toBe(false);
    expect(n['health'].hp).toBe(hp);
    expect(w.log.slice(ev).map((e) => e.type)).toEqual([]);
    expect(n.alive()).toBe(false);
  });
  it('a KILL ON THE WAKE STEP (after 30 s dormant, before its first update): the corpse is fresh (≈ one step old) and discoverable', () => {
    const run = (activation: boolean) => {
      const w = (activation ? setupActivated : setup)([spawn(1841, at(0, 0, 0), 0, { groupId: 84 }), spawn(1842, at(0, 0, -4), 0, { groupId: 84 })], at(0, 0, 150), wideFlat());
      w.run(30);
      // he appears right behind the first blade and kills it before its first update this step
      w.player.pos = at(0, 0, -0.6);
      deliverHit(w.ctx(), w.ninjas[0], makeHit(w.player, w.ninjas[0], { kind: 'assassination', damage: 999, knockback: 0 }));
      w.player.pos = at(0, 0, 60);
      w.step(emptyInput());
      const age = (w.ninjas[0] as unknown as { deadTime: number }).deadTime;
      const expired = w.ninjas[0].corpseExpired();
      w.run(3, emptyInput(), () => (w.player.health.invuln = 5));
      return { age, expired, body: w.events('awareness', (p) => p.reason === 'body').length };
    };
    const a = run(false);
    const b = run(true);
    if (LOG) console.log(`[sleep 2] wake-step kill: corpse age ${a.age.toFixed(3)} / ${b.age.toFixed(3)} s; body alarms ${a.body} / ${b.body}`);
    expect(b.age).toBeCloseTo(a.age, 6);
    expect(b.age).toBeLessThan(0.05);
    expect(b.expired).toBe(false);
    expect(b.body).toBe(a.body);
    expect(b.body).toBeGreaterThan(0);
  });
  it('mixed squads: the non-blade read runs once per step (4 blades + 4 archers); a non-blade removed RAW while alert no longer keeps it awake; a runtime legacy shogun in the group does, without any join', () => {
    const blades = [0, 1, 2, 3].map((k) => spawn(1851 + k, at(k * 3, 0, 0), 0, { groupId: 85 }));
    const w = setup(blades, at(0, 0, 100), wideFlat());
    const archers = [0, 1, 2, 3].map(
      (k) => createArcher({ id: 1861 + k, kind: 'ninja', class: 'archer', pos: at(k * 3, 0, 6), yaw: 0, groupId: 85 } as EnemySpawn, w.sim.level, { shuriken: stubShuriken }) as unknown as Actor & { notice: (c: unknown, p: Vec3, r: string) => void },
    );
    for (const a of archers) w.sim.add(a);
    w.run(0.3);
    const sq = squadFor(w.sim.physics, 85);
    const r0 = sq.othersReads;
    for (let i = 0; i < 60; i++) {
      w.step(emptyInput());
      const ctx = w.ctx();
      for (const n of w.ninjas) n.canSleep(ctx); // (with the step's time: once per step)
    }
    const perStep = (sq.othersReads - r0) / 60;
    if (LOG) console.log(`[sleep 2] mixed-squad reads per step: ${perStep.toFixed(2)}`);
    expect(perStep).toBeLessThanOrEqual(1);
    // an archer alerted, then removed raw (no retire, no leave)
    archers[0].notice(w.ctx(), w.player.pos, 'group');
    expect(w.ninjas[0].canSleep()).toBe(false);
    w.sim.actors.splice(w.sim.actors.indexOf(archers[0]), 1);
    w.step(emptyInput());
    w.ninjas[0].canSleep(); // (the lazy read runs when the Sim asks)
    expect(sq.members.has(1861)).toBe(false);
    // (the other archers may have heard it: only check the squad dropped the removed one and reads the rest)
    // a runtime legacy shogun of this group, never joined
    const w2 = setup([spawn(1871, at(0, 0, 0), 0, { groupId: 86 })], at(0, 0, 100), wideFlat());
    w2.run(0.2);
    expect(w2.ninjas[0].canSleep()).toBe(true);
    const shogun = createShogun({ id: 1872, kind: 'shogun', pos: at(10, 0, 0), yaw: 0, groupId: 86 } as EnemySpawn, w2.sim.level, { shuriken: stubShuriken });
    w2.sim.actors.push(shogun as unknown as Actor);
    expect(w2.ninjas[0].canSleep()).toBe(false);
    w2.sim.actors.pop();
    expect(w2.ninjas[0].canSleep()).toBe(true);
  });
});

describe('E-SLEEP.1 (review): cooldowns run out while it sleeps', () => {
  it('a throw cooldown set before a 30 s dormancy has run out when it wakes (as in the full-rate run)', () => {
    const run = (activation: boolean) => {
      const w = (activation ? setupActivated : setup)([spawn(1701, at(0, 0, 0), 0)], at(0, 0, 150), wideFlat());
      w.run(0.2);
      const n = w.ninjas[0];
      n['throwCooldown'] = 5;
      n['meleeRearm'] = 3;
      w.run(30);
      w.player.pos = at(0, 0, 100); // within the wake distance
      w.step(emptyInput());
      return { throwCd: n['throwCooldown'] as number, rearm: n['meleeRearm'] as number };
    };
    const a = run(false);
    const b = run(true);
    if (LOG) console.log(`[sleep cd] throw cooldown after 30 s: ${a.throwCd} (full) / ${b.throwCd} (activation)`);
    expect(b).toEqual(a);
  });
});

describe('E-SLEEP.3 (review): stateless id ownership, rejected actors in no roster, the per-step mixed read, no coasting', () => {
  const PRODENV = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
  const quietProduction = <T>(fn: () => T): T => {
    const prev = PRODENV.NODE_ENV;
    PRODENV.NODE_ENV = 'production';
    const err = console.error;
    console.error = () => undefined;
    try {
      return fn();
    } finally {
      PRODENV.NODE_ENV = prev;
      console.error = err;
    }
  };
  const sp3 = (x: number, z: number, id = 1901, extra: Partial<EnemySpawn> = {}) => spawn(id, at(x, 0, z), 0, { groupId: 90, ...extra });
  it('1: the EARLIER actor in sim order owns the id even when the later one is touched first; a death frees it for a replacement (the corpse stays discoverable); a rejected one never takes over', () => {
    quietProduction(() => {
      const w = setup([sp3(0, 4), sp3(1, 4)], at(0, 0, 50), wideFlat());
      const [a, b] = w.ninjas;
      // the SECOND is hit before either has updated: it is rejected, the first owns the id
      const pre = deliverHit(w.ctx(), b, makeHit(w.player, b, { kind: 'swipe', damage: 10, knockback: 0 }));
      w.step(emptyInput());
      const sq = squadFor(w.sim.physics, 90);
      expect(pre.applied).toBe(false);
      expect(b.alive()).toBe(false);
      expect(a.alive()).toBe(true);
      expect(sq.members.get(1901)).toBe(a);
      // the owner dies; a replacement added while its corpse remains takes the id
      expect(deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'assassination', damage: 999, knockback: 0 })).killed).toBe(true);
      const c = createNinja(sp3(0, 6), w.sim.level, { shuriken: stubShuriken }) as NinjaActor;
      w.sim.add(c);
      w.step(emptyInput());
      w.run(0.2);
      expect(c.alive()).toBe(true);
      expect(sq.members.get(1901)).toBe(c);
      expect(sq.corpses).toContain(a); // still a body to discover
      expect(a.corpseExpired()).toBe(false);
      // the rejected one stays rejected
      expect(b.alive()).toBe(false);
      expect(deliverHit(w.ctx(), b, makeHit(w.player, b, { kind: 'swipe', damage: 10, knockback: 0 })).applied).toBe(false);
      // and the corpse is discovered by a squad-mate that looks at it
      const mate = createNinja(sp3(0, 12, 1902), w.sim.level, { shuriken: stubShuriken }) as NinjaActor;
      w.sim.add(mate);
      (mate as unknown as { yaw: number }).yaw = Math.PI;
      w.run(3, emptyInput(), () => (w.player.health.invuln = 5));
      expect(w.events('awareness', (p) => p.reason === 'body').length).toBeGreaterThan(0);
    });
  });
  it('2b: a REJECTED ambusher is in no roster — it never rises nor emits anything when its squad springs', () => {
    quietProduction(() => {
      const ambush = { at: at(0, 0, 0), radius: 6 };
      const w = setup([sp3(0, 45, 1911), sp3(3, 4, 1912, { ambush })], at(0, 0, -40), wideFlat());
      w.run(0.1);
      const d = createNinja(sp3(-3, 4, 1911, { ambush }), w.sim.level, { shuriken: stubShuriken }) as NinjaActor;
      w.sim.add(d);
      w.step(emptyInput());
      expect(d.alive()).toBe(false);
      const before = w.log.length;
      w.player.pos = at(0, 0, 0);
      w.run(0.5);
      expect(w.events('ambush').length).toBe(1); // the real ambusher sprang
      expect(d.ambushPhase()).toBe('hidden');
      expect(d.debug().awareness).toBe('unaware');
      // (any event under id 1911 since is the far ORIGINAL's, at its own position — none comes from the duplicate's spot)
      expect(w.log.slice(before).filter((e) => e.p.enemyId === 1911 && Math.abs((e.p as { pos: Vec3 }).pos.z - d.pos.z) < 1)).toEqual([]);
    });
  });
  it('3: the mixed read is per STEP (no actor-count or blade-update invalidation): a same-count swap — a raw-removed alert heavy, a placeholder replaced by a living shogun at 150 m — is seen on the very next evaluation', () => {
    const w = setupActivated([sp3(0, 0, 1921)], at(0, 0, 100), wideFlat());
    const heavy = createHeavy({ id: 1922, kind: 'ninja', class: 'heavy', pos: at(3, 0, 0), yaw: 0, groupId: 90 } as EnemySpawn, w.sim.level, { shuriken: stubShuriken });
    w.sim.add(heavy);
    w.run(0.25);
    heavy.notice(w.ctx(), w.player.pos, 'group');
    expect(w.ninjas[0].canSleep()).toBe(false);
    const placeholder = { id: 1923, alive: () => false, update: () => undefined, faction: 'enemy', pos: at(0, 0, 0) } as unknown as Actor;
    w.sim.actors.splice(w.sim.actors.indexOf(heavy as unknown as Actor), 1, placeholder);
    expect(w.ninjas[0].canSleep(), 'the raw-removed heavy no longer keeps it awake').toBe(true);
    const w3 = setupActivated([sp3(0, 0, 1931, { groupId: 93 })], at(0, 0, 150), wideFlat());
    w3.sim.add(placeholder);
    w3.run(1);
    expect(w3.ninjas[0].canSleep()).toBe(true);
    const boss = createShogun({ id: 1932, kind: 'shogun', pos: at(5, 0, 0), yaw: 0, groupId: 93 } as EnemySpawn, w3.sim.level, { shuriken: stubShuriken });
    w3.sim.actors.splice(w3.sim.actors.indexOf(placeholder), 1, boss as unknown as Actor);
    let eligible = 0;
    for (let i = 0; i < 60; i++) {
      if (w3.ninjas[0].canSleep()) eligible++;
      w3.step(emptyInput());
    }
    expect(eligible, 'a living shogun of the group keeps it awake on every step').toBe(0);
    // with the step's time the read is cached for that step only
    const sq = squadFor(w.sim.physics, 90);
    const r0 = sq.othersReads;
    const ctx = w.ctx();
    for (let k = 0; k < 5; k++) w.ninjas[0].canSleep(ctx);
    expect(sq.othersReads - r0).toBe(1);
    const next = { ...ctx, time: ctx.time + FIXED_DT };
    for (let k = 0; k < 5; k++) w.ninjas[0].canSleep(next);
    expect(sq.othersReads - r0).toBe(2);
  });
  it('4: no coasting — canSleep() only once the blade has stopped; a single-post guard asleep at 90 m is position-identical to full rate', () => {
    for (const wait of [5, 30]) {
      const run = (activation: boolean) => {
        const w = (activation ? setupActivated : setup)([sp3(0, 0, 1941, { patrol: [at(1.2, 0, 0.8)] })], at(0, 0, 90), wideFlat());
        let sleptMoving = 0;
        for (let i = 0; i < wait * 60; i++) {
          const n = w.ninjas[0];
          if (n.canSleep() && (n.view().vel.x !== 0 || n.view().vel.z !== 0)) sleptMoving++;
          w.step(emptyInput());
        }
        return { pos: { ...w.ninjas[0].pos }, sleptMoving };
      };
      const a = run(false);
      const b = run(true);
      expect(b.sleptMoving).toBe(0);
      expect(b.pos).toEqual(a.pos);
    }
  });
});

describe('E-SLEEP.3 (review) 2a: with activation ON, a distant rejected duplicate does not change the original (core #206: bookkeeping by actor)', () => {
  it('600 ticks: the original\'s update count and every view frame are the same with and without the duplicate 65 m away', () => {
    const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
    const prev = env.NODE_ENV;
    env.NODE_ENV = 'production';
    const err = console.error;
    console.error = () => undefined;
    try {
      const run = (dup: boolean) => {
        const x = setupActivated([spawn(1951, at(0, 0, 0), 0, { groupId: 95 })], at(0, 0, 92), wideFlat());
        const n = x.ninjas[0];
        x.run(0.05);
        if (dup) x.sim.add(createNinja(spawn(1951, at(0, 0, -65), 0, { groupId: 95 }), x.sim.level, { shuriken: stubShuriken }) as NinjaActor);
        const u = n.update.bind(n);
        let ticks = 0;
        n.update = (c) => {
          ticks++;
          u(c);
        };
        const frames: string[] = [];
        for (let i = 0; i < 600; i++) {
          x.step(emptyInput());
          const v = n.view();
          frames.push(JSON.stringify([v.pos, v.yaw, v.anim, v.animTime]));
        }
        return { ticks, frames };
      };
      const a = run(false);
      const b = run(true);
      if (LOG) console.log(`[sleep 3] activation on, duplicate 65 m away: original updates ${a.ticks} / ${b.ticks}; differing frames ${a.frames.filter((f, i) => b.frames[i] !== f).length}`);
      expect(b.ticks).toBe(a.ticks);
      expect(b.frames).toEqual(a.frames);
    } finally {
      env.NODE_ENV = prev;
      console.error = err;
    }
  });
});

describe('E-SLEEP.4 (review): the last member replaced, a pending duplicate and the ambush, the group read from the CURRENT actor list', () => {
  const quiet = <T>(fn: () => T): T => {
    const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
    const prev = env.NODE_ENV;
    env.NODE_ENV = 'production';
    const err = console.error;
    console.error = () => undefined;
    try {
      return fn();
    } finally {
      env.NODE_ENV = prev;
      console.error = err;
    }
  };
  const sp4 = (x: number, z: number, id = 1961, extra: Partial<EnemySpawn> = {}) => spawn(id, at(x, 0, z), 0, { groupId: 96, ...extra });
  it('1: a SOLO blade raw-replaced by a same-id blade hit before its first update: the replacement and a later reinforcement share the REGISTERED squad', () => {
    const w = setup([sp4(0, 4)], at(0, 0, -70), wideFlat());
    w.run(0.1);
    const old = w.ninjas[0];
    const n = createNinja(sp4(0, 4), w.sim.level, { shuriken: stubShuriken }) as NinjaActor;
    w.sim.actors.splice(w.sim.actors.indexOf(old), 1, n);
    expect(deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 10, knockback: 0 })).applied).toBe(true);
    w.step(emptyInput());
    const m = createNinja(sp4(4, 6, 1962), w.sim.level, { shuriken: stubShuriken }) as NinjaActor;
    w.sim.add(m);
    w.step(emptyInput());
    const registered = squadFor(w.sim.physics, 96);
    expect(n['squad']).toBe(registered);
    expect(m['squad']).toBe(registered);
    expect(n.awareness()).toBe('alert');
    expect(m.canSleep()).toBe(false); // (it shares its alerted mate's squad)
  });
  it('2: a PENDING same-id lurker crossing the trigger before its first update is in no ambush roster: no rise, no event of its own, the cue where the real lurkers are', () => {
    quiet(() => {
      const ambush = { at: at(0, 0, 0), radius: 6 };
      const w = setup([sp4(0, 45, 1971), sp4(3, 4, 1972, { ambush })], at(0, 0, -40), wideFlat());
      w.run(0.1);
      const d = createNinja(sp4(-30, 4, 1971, { ambush }), w.sim.level, { shuriken: stubShuriken }) as NinjaActor;
      w.sim.add(d);
      const before = w.log.length;
      w.player.pos = at(0, 0, 0);
      w.step(emptyInput());
      const after = w.log.slice(before);
      expect(d.alive()).toBe(false);
      expect(d.ambushPhase()).toBe('hidden');
      const cue = after.filter((e) => e.type === 'ambush');
      expect(cue.length).toBe(1);
      expect((cue[0].p as { pos: Vec3 }).pos).toEqual(at(3, 0, 4)); // the centroid of the REAL lurker only
      expect(after.filter((e) => e.type === 'awareness' && (e.p as { enemyId: number }).enemyId === 1971).length).toBe(0);
    });
  });
  it('3: a runtime boss swapped in by REPLACING THE ACTOR ARRAY keeps a dormant blade awake (the step\'s context read afresh); in-place too', () => {
    for (const style of ['new array', 'in place'] as const) {
      const w = setupActivated([sp4(0, 0, 1981, { groupId: 98 })], at(0, 0, 150), wideFlat());
      const placeholder = { id: 1982, alive: () => false, update: () => undefined, faction: 'enemy', pos: at(0, 0, 0) } as unknown as Actor;
      w.sim.add(placeholder);
      w.run(1);
      const n = w.ninjas[0];
      expect(n.canSleep()).toBe(true);
      const boss = createShogun({ id: 1983, kind: 'shogun', pos: at(5, 0, 0), yaw: 0, groupId: 98 } as EnemySpawn, w.sim.level, { shuriken: stubShuriken }) as unknown as Actor;
      if (style === 'new array') w.sim.actors = w.sim.actors.map((a) => (a === placeholder ? boss : a));
      else w.sim.actors.splice(w.sim.actors.indexOf(placeholder), 1, boss);
      // (core's activation loop as it will call it: with the step's context)
      const ctx = w.sim.context(emptyInput(), FIXED_DT);
      expect(n.canSleep(ctx), style).toBe(false);
    }
  });
  it('3: with the step\'s context passed, ONE group scan per step for a squad of 4 blades + 4 archers in 60 actors (4 without it)', () => {
    const w = setupActivated(Array.from({ length: 4 }, (_, i) => sp4(i * 3, 0, 1990 + i, { groupId: 99 })), at(0, 0, 100), wideFlat());
    for (let i = 0; i < 4; i++) w.sim.add(createArcher({ id: 1995 + i, kind: 'ninja', class: 'archer', pos: at(i * 3, 0, 6), yaw: 0, groupId: 99 } as EnemySpawn, w.sim.level, { shuriken: stubShuriken }));
    for (let i = 0; i < 51; i++) w.sim.add({ id: 2100 + i, alive: () => false, update: () => undefined, faction: 'enemy', groupId: 99, pos: at(0, 0, 0) } as unknown as Actor);
    w.run(0.25);
    expect(w.sim.actors.length).toBe(60);
    const sq = squadFor(w.sim.physics, 99);
    // (counted over the evaluations of each step as core makes them — every blade asked once — not the Sim's own
    // calls, which do not pass a context on this tree yet)
    const scans = (withCtx: boolean) => {
      let reads = 0;
      for (let i = 0; i < 60; i++) {
        w.step(emptyInput());
        const ctx = w.sim.context(emptyInput(), FIXED_DT);
        const r0 = sq.othersReads;
        for (const n of w.ninjas) n.canSleep(withCtx ? ctx : undefined);
        reads += sq.othersReads - r0;
      }
      return reads / 60;
    };
    const without = scans(false);
    const withCtx = scans(true);
    if (LOG) console.log(`[sleep 4] group scans per step: ${without} without the context, ${withCtx} with it`);
    expect(withCtx).toBeLessThanOrEqual(1);
    expect(without).toBeGreaterThanOrEqual(4);
  });
  it('orphaned shuriken: one thrown by a blade that DIED before the player is cut at the squad\'s stand-down', () => {
    const w = setup([sp4(0, 10, 2001, { groupId: 97 }), sp4(4, 10, 2002, { groupId: 97 })], at(0, 0, -20), wideFlat());
    w.run(0.1);
    const [thrower] = w.ninjas;
    let cut = 0;
    const fake = { alive: () => cut === 0, cut: () => cut++, isStuck: () => false };
    (thrower['thrown'] as unknown[]).push(fake);
    deliverHit(w.ctx(), thrower, makeHit(w.player, thrower, { kind: 'assassination', damage: 999, knockback: 0 }));
    expect(thrower.alive()).toBe(false);
    w.step(emptyInput());
    expect(cut).toBe(0);
    w.sim.events.emit('playerDied', { pos: { ...w.player.pos } });
    w.step(emptyInput());
    expect(cut).toBe(1);
  });
});

describe('E-SLEEP.4 (review) 3, through the REAL Sim (core #220 passes the step\'s context): no test-side canSleep calls', () => {
  for (const style of ['new array', 'in place'] as const) {
    it(`a DORMANT squad wakes for a shogun added at runtime by replacing the actor array (${style}), no member updating first`, () => {
      const w = setupActivated([spawn(2201, at(0, 0, 0), 0, { groupId: 220 }), spawn(2202, at(4, 0, 0), 0, { groupId: 220 })], at(0, 0, 150), wideFlat());
      const placeholder = { id: 2203, alive: () => false, update: () => undefined, faction: 'enemy', pos: at(0, 0, 0) } as unknown as Actor;
      w.sim.add(placeholder);
      w.run(1);
      let updates = 0;
      for (const n of w.ninjas) {
        const u = n.update.bind(n);
        n.update = (c) => {
          updates++;
          u(c);
        };
      }
      w.run(1);
      expect(updates, 'dormant before the swap').toBe(0);
      const boss = createShogun({ id: 2204, kind: 'shogun', pos: at(8, 0, 0), yaw: 0, groupId: 220 } as EnemySpawn, w.sim.level, { shuriken: stubShuriken }) as unknown as Actor;
      if (style === 'new array') w.sim.actors = w.sim.actors.map((a) => (a === placeholder ? boss : a));
      else w.sim.actors.splice(w.sim.actors.indexOf(placeholder), 1, boss);
      w.step(emptyInput());
      expect(updates, 'both blades updated on the very next step').toBe(2);
      w.run(1);
      expect(updates).toBe(2 * (1 + 60));
    });
  }
  it('one group scan per step through the real Sim: 4 blades + 4 archers of one squad in 60 actors', () => {
    const w = setupActivated(Array.from({ length: 4 }, (_, i) => spawn(2210 + i, at(i * 3, 0, 0), 0, { groupId: 221 })), at(0, 0, 100), wideFlat());
    for (let i = 0; i < 4; i++) w.sim.add(createArcher({ id: 2220 + i, kind: 'ninja', class: 'archer', pos: at(i * 3, 0, 6), yaw: 0, groupId: 221 } as EnemySpawn, w.sim.level, { shuriken: stubShuriken }));
    for (let i = 0; i < 51; i++) w.sim.add({ id: 2300 + i, alive: () => false, update: () => undefined, faction: 'enemy', groupId: 221, pos: at(0, 0, 0) } as unknown as Actor);
    w.run(0.25);
    expect(w.sim.actors.length).toBe(60);
    const sq = squadFor(w.sim.physics, 221);
    const r0 = sq.othersReads;
    w.run(1);
    const perStep = (sq.othersReads - r0) / 60;
    if (LOG) console.log(`[sleep 4] real Sim, 60 actors: ${perStep} group scans per step`);
    expect(perStep).toBe(1);
  });
});

describe('E-SLEEP.5: shared rest rule — a mate walking UNAWARE and another group\'s body passing by keep a sleeper awake; the blade publishes atRest()', () => {
  const near = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);
  it('a same-group HEAVY displaced and walking home unaware past a sleeping post blade: the blade is where its full-rate twin is (600 ticks)', () => {
    const run = (active: boolean) => {
      const w = (active ? setupActivated : setup)([spawn(4001, at(0, 0, 0), 0, { groupId: 41 })], at(0, 0, 140), wideFlat());
      const h = createHeavy({ id: 4002, kind: 'ninja', class: 'heavy', pos: at(0, 0, -6), yaw: 0, groupId: 41 } as EnemySpawn, w.sim.level, { shuriken: stubShuriken });
      w.sim.add(h);
      w.run(0.5);
      (h as unknown as { pos: Vec3 }).pos = at(0.3, 0, 7);
      let moved = 0;
      const p0 = { ...w.ninjas[0].pos };
      for (let i = 0; i < 600; i++) {
        w.step(emptyInput());
        moved = Math.max(moved, near(w.ninjas[0].pos, p0));
      }
      return { pos: { ...w.ninjas[0].pos }, moved };
    };
    const off = run(false);
    const on = run(true);
    if (LOG) console.log(`[sleep 5] heavy walking home: pushed up to ${off.moved.toFixed(3)} m at full rate, ${on.moved.toFixed(3)} m with activation`);
    expect(off.moved).toBeGreaterThan(0.05); // (the probe does touch it)
    expect(on.pos).toEqual(off.pos);
  });
  it('ANOTHER GROUP\'s patrol routed through a sleeping blade\'s post: the blade is where its full-rate twin is (600 ticks)', () => {
    const run = (active: boolean) => {
      const w = (active ? setupActivated : setup)([spawn(4011, at(0, 0, 0), 0, { groupId: 42 }), spawn(4012, at(0.3, 0, -8), 0, { groupId: 43, patrol: [at(0.3, 0, -8), at(0.3, 0, 8)] })], at(0, 0, 140), wideFlat());
      let moved = 0;
      const p0 = { ...w.ninjas[0].pos };
      for (let i = 0; i < 600; i++) {
        w.step(emptyInput());
        moved = Math.max(moved, near(w.ninjas[0].pos, p0));
      }
      return { pos: { ...w.ninjas[0].pos }, patrol: { ...w.ninjas[1].pos }, moved };
    };
    const off = run(false);
    const on = run(true);
    if (LOG) console.log(`[sleep 5] other group's patrol: pushed up to ${off.moved.toFixed(3)} m at full rate, ${on.moved.toFixed(3)} m with activation`);
    expect(off.moved).toBeGreaterThan(0.02);
    expect(on.pos).toEqual(off.pos);
    expect(on.patrol).toEqual(off.patrol);
  });
  it('atRest(): true for an idle post blade, false while it walks home / patrols / is aware; never asks the group', () => {
    const w = setup([spawn(4021, at(0, 0, 0), 0, { groupId: 44 }), spawn(4022, at(5, 0, 0), 0, { groupId: 44, patrol: [at(5, 0, 0), at(5, 0, 10)] })], at(0, 0, 140), wideFlat());
    w.run(0.5);
    const [post, pat] = w.ninjas;
    expect(post.atRest()).toBe(true);
    expect(pat.atRest()).toBe(false);
    // its group stirred: atRest is about the blade itself (canSleep is false through the group check)
    const sq = squadFor(w.sim.physics, 44);
    sq.setStirred(4099, true);
    expect(post.atRest()).toBe(true);
    expect(post.canSleep(w.ctx())).toBe(false);
    sq.setStirred(4099, false);
    // a guard walking to its single-point post: not at rest until it stands there
    const g = setup([spawn(4031, at(0, 0, -5), 0, { groupId: 45, patrol: [at(0, 0, 0)] })], at(0, 0, 140), wideFlat());
    g.run(0.3);
    expect(g.ninjas[0].atRest()).toBe(false);
    g.run(8);
    expect(g.ninjas[0].atRest()).toBe(true);
    // aware: never
    post.notice(w.ctx(), w.player.pos, 'noise');
    expect(post.atRest()).toBe(false);
  });
});

describe('E-SLEEP.5: an UNSEEN fresh body of its group within discovery range keeps the blade awake (the archer reviewer\'s probe)', () => {
  const g = 1450;
  const build = (active: boolean, bodyAt: Vec3 = at(3, 0, 2)) => {
    const w = (active ? setupActivated : setup)([spawn(1400, at(3, 0, 0), 0, { groupId: g }), spawn(1401, bodyAt, 0, { groupId: g })], at(0, 0, 130), wideFlat());
    const archer = createArcher({ id: 1301, kind: 'ninja', class: 'archer', pos: at(0, 0, 0), yaw: 0, groupId: g } as EnemySpawn, w.sim.level, { shuriken: stubShuriken });
    w.sim.add(archer);
    w.run(2); // (120 steps' settle)
    return { w, archer, blade: w.ninjas[0], mate: w.ninjas[1] };
  };
  it('a squad-mate killed beside a dormant blade: its body events and the archer\'s alert land on the same ticks as at full rate', () => {
    const trace = (active: boolean) => {
      const { w, archer, blade, mate } = build(active);
      expect(deliverHit(w.ctx(), mate, makeHit(w.player, mate, { kind: 'assassination', damage: 999, knockback: 0 })).killed).toBe(true);
      const t0 = w.sim.time;
      const frames: string[] = [];
      for (let i = 0; i < 600; i++) {
        w.step(emptyInput());
        frames.push(JSON.stringify([blade.pos, blade.yaw, blade.awareness(), archer.pos, archer.awareness()]));
      }
      const ev = w.log.filter((e) => e.type === 'awareness' && e.time >= t0).map((e) => [+(e.time - t0).toFixed(4), (e.p as { enemyId: number }).enemyId, (e.p as { level: string }).level, (e.p as { reason: string }).reason]);
      return { frames, ev };
    };
    const full = trace(false);
    const act = trace(true);
    if (LOG) console.log(`[sleep 5] body beside a sleeper: ${JSON.stringify(act.ev.slice(0, 4))}`);
    expect(full.ev.some((e) => e[3] === 'body')).toBe(true);
    expect(act.ev).toEqual(full.ev);
    expect(act.frames).toEqual(full.frames);
  });
  it('a body it has ALREADY seen, one beyond its discovery range, or an expired one does not keep it awake', () => {
    // seen
    const a = build(true);
    deliverHit(a.w.ctx(), a.mate, makeHit(a.w.player, a.mate, { kind: 'assassination', damage: 999, knockback: 0 }));
    const ctxA = a.w.sim.context(emptyInput(), FIXED_DT);
    expect(a.blade.canSleep(ctxA)).toBe(false);
    (a.blade['bodiesSeen'] as Set<object>).add(a.mate);
    expect(a.blade.canSleep(ctxA)).toBe(true);
    // beyond range (14 m away)
    const b = build(true, at(3, 0, 14));
    deliverHit(b.w.ctx(), b.mate, makeHit(b.w.player, b.mate, { kind: 'assassination', damage: 999, knockback: 0 }));
    expect(b.blade.canSleep(b.w.sim.context(emptyInput(), FIXED_DT))).toBe(true);
    // expired
    const c = build(true);
    deliverHit(c.w.ctx(), c.mate, makeHit(c.w.player, c.mate, { kind: 'assassination', damage: 999, knockback: 0 }));
    (c.mate as unknown as { deadTime: number }).deadTime = 1e6;
    expect(c.mate.corpseExpired()).toBe(true);
    expect(c.blade.canSleep(c.w.sim.context(emptyInput(), FIXED_DT))).toBe(true);
    // atRest() reads the same rule
    const d = build(true);
    deliverHit(d.w.ctx(), d.mate, makeHit(d.w.player, d.mate, { kind: 'assassination', damage: 999, knockback: 0 }));
    d.blade.canSleep(d.w.sim.context(emptyInput(), FIXED_DT));
    expect(d.blade.atRest()).toBe(false);
  });
});
