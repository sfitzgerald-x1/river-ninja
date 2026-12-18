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
import { terrainFromFn } from '../../core/terrain';
import { deliverHit, makeHit } from '../shared/damage';
import { fireField } from '../shared/fire';
import { NinjaActor } from './index';
import { SLEEP } from './ninja';
import type { World } from './testkit';
import type { UpdateTrack } from './testkit';
import { at, setup, setupActivated, spawn, trackUpdates } from './testkit';

const LOG = !!(globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.SLEEP_LOG;
const PI = Math.PI;

/** Flat ground ±200 m (the approaches start 130 m out). */
function wideFlat(): Level {
  return {
    name: 'sleep spec level',
    bounds: box3(-200, -30, -200, 200, 60, 200),
    terrain: terrainFromFn(-200, -200, 2, 201, 201, () => 0),
    solids: [],
    zones: [],
    rivers: [],
    decor: [],
    spawns: { player: { x: 0, y: 0, z: 0 }, playerYaw: 0, enemies: [] },
    forts: [],
    checkpoints: [],
    backdrop: { paper: '#f2eee4', ink: '#151515', wash: '#5d7b9b', accent: '#f08a4b', sunDir: { x: 0, y: 1, z: 0 }, fog: 0, seed: 1 },
  };
}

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
      if (sp.patrol && sp.patrol.length === 1) expect(thinShare).toBeGreaterThan(0.6); // (full rate while walking to the post)
      else expect(thinShare).toBeGreaterThan(0.99);
    });
});

// ------------------------------------------------------------------------------------------------- (b) wake
describe('E-SLEEP (b): an approaching player — full rate before 60 m, detection within one thin interval of the full-rate run', () => {
  type Mode = 'walk' | 'sprint' | 'phase';
  const speeds: Record<Mode, number> = { walk: 3, sprint: 12.5, phase: 5 };
  const noise: Record<Mode, number> = { walk: 3, sprint: 10, phase: 0 };
  /** One approach: the player moves in a straight line from 130 m to `stopAt` and stays there. */
  const approach = (seed: number, mode: Mode, activation: boolean) => {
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
describe('E-SLEEP (f): canSleep() is O(1) — no scan of the actors or of the squad', () => {
  it('reads no actor list and no squad membership (a trapped squad map and actor list throw)', () => {
    const w = setup([spawn(970, at(0, 0, 0), 0), spawn(971, at(5, 0, 0), 0)], at(100, 0, 100), wideFlat());
    w.run(0.1);
    const n = w.ninjas[0];
    const sq = n['squad']!;
    const trap = new Proxy(sq.members, {
      get() {
        throw new Error('canSleep() touched the squad members');
      },
    });
    const saved = sq.members;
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
      expect(NinjaActor.prototype.canSleep.length).toBe(0); // (no context argument: it cannot reach the world)
    } finally {
      Object.defineProperty(sq, 'members', { value: saved, configurable: true });
      Object.defineProperty(w.sim, 'actors', { value: actors, configurable: true, writable: true });
    }
    expect(SLEEP.ambushReach).toBeLessThan(ACTIVATION.full);
  });
  void ({} as Vec3);
});
