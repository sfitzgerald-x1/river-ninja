// K-SLEEP — Actor.canSleep for bandits OUTSIDE forts under the Sim's `activation` option (off by default): only the
// motionless and unaware sleep (seated resters, guards at their post, road ambushers lying in wait); never a patrol,
// never in a fight, never a King's henchman or a post inside a fort, never an ambusher whose trigger reaches beyond
// sleepTriggerReach. Real player + real kit; the same seeded scenes run with the option off and on.
import { describe, expect, it, vi } from 'vitest';
import type { EnemySpawn } from '../../core/contract';
import { ACTIVATION } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ, Rng, type Vec3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { CAMP, campfireBandits, campLevel, kingSpawn } from './arena';
import { BANDIT_AI, createBanditActor, type BanditActor } from './bandit';
import { deliverHit, makeHit } from '../shared/damage';
import { SLEEP_BODY_CLEARANCE } from '../shared/rest';
/** K-SLEEP: asleep this step — thinned / dormant (true) or held with its cell (SQUAD HOLD: 'hold'). */
const asleep = (v: boolean | 'hold' | undefined): boolean => v === true || v === 'hold';
import { at, flatLevel, setupReal, spawn } from './kingkit';

// CI timing (shared, loaded runners): every test in this file gets an explicit 30 s budget — ≥ 6 × the slowest local wall
// time in the bandit suite (2.6 s) — instead of vitest's 5 s default; tests that set their own budget keep it
vi.setConfig({ testTimeout: 30_000 });

/** A 400 m plain with the toll camp at its centre (the camp's own bandits are inside a fort: they never sleep). */
const plain = () => ({ ...campLevel(), bounds: box3(-200, -30, -200, 200, 60, 200), terrain: terrainFromFn(-200, -200, 1, 401, 401, () => 0) });
/** Road groups north of the camp (clear of its palisade), 70–140 m from a player standing at (0, 0, −60): a seated rest group, a standing
 *  guard pair, a near-trigger ambush pair, a patrol and a far-trigger ambusher. */
function roadSpawns(): EnemySpawn[] {
  return [
    spawn(801, at(-40, 0, 40), Math.PI, { groupId: 81, rest: 'sit' }),
    spawn(802, at(-38.5, 0, 40), Math.PI, { groupId: 81, rest: 'sit' }),
    spawn(811, at(45, 0, 50), Math.PI, { groupId: 82 }),
    spawn(812, at(47, 0, 50), Math.PI, { groupId: 82 }),
    spawn(821, at(-45, 0, 25), 0, { groupId: 83, ambush: { at: at(-40, 0, 20), radius: 2.5 } }),
    spawn(822, at(-35, 0, 25), 0, { groupId: 83, ambush: { at: at(-40, 0, 20), radius: 2.5 } }),
    spawn(831, at(40, 0, 70), 0, { groupId: 84, patrol: [at(40, 0, 70), at(40, 0, 80)] }),
    spawn(841, at(60, 0, 100), 0, { groupId: 85, ambush: { at: at(60, 0, 30), radius: 3 } }),
  ];
}
type W = ReturnType<typeof setupReal>;
const scene = (activation: boolean, player = at(0, 0, -60)) => setupReal([kingSpawn(), ...roadSpawns()], player, plain(), 0, { activation, autoRespawn: false });
const road = (w: W) => w.bandits().filter((b) => b.groupId >= 81) as BanditActor[];
const state = (b: BanditActor) => `${b.id} ${b.pos.x.toFixed(9)},${b.pos.y.toFixed(9)},${b.pos.z.toFixed(9)} y${b.view().yaw.toFixed(9)} ${b.awareness()} ${b.isSeated() ? 'sit' : ''}${b.isLurking() ? 'lurk' : ''} ${b.debug().action} hp${b.hp()}`;

describe('K-SLEEP: who sleeps', () => {
  it('the motionless and unaware sleep (seated, guards at their post, a near-trigger ambush); a patrol, a far-trigger ambusher and the camp (a fort, the King\'s henchmen) never do', () => {
    const w = scene(true);
    w.run(2);
    const sleeps = new Map(road(w).map((b) => [b.id, asleep(b.canSleep(w.ctx()))]));
    expect([801, 802, 811, 812, 821, 822].map((id) => sleeps.get(id))).toEqual([true, true, true, true, true, true]);
    expect(sleeps.get(831)).toBe(false); // patrol
    expect(sleeps.get(841)).toBe(false); // its trigger is 70 m from its hide
    expect(distXZ(at(60, 0, 100), at(60, 0, 30)) + 3).toBeGreaterThan(BANDIT_AI.sleepTriggerReach);
    const camp = w.bandits().filter((b) => b.groupId === CAMP.groupId);
    for (const b of camp) expect(b.canSleep(w.ctx())).toBe(false);
  });
});

describe('K-SLEEP: equivalence — the option changes nothing a player can notice', () => {
  for (const [label, z] of [['70–140 m (the thin tier)', -60], ['beyond 120 m (dormant), then walked back into the thin tier', -150]] as const)
    it(`20 s with the player standing ${label}: every road bandit ends in the same state (positions to 1e-9) with the option off and on — and the sleepers really slept`, () => {
      const a = scene(false, at(0, 0, z));
      const b = scene(true, at(0, 0, z));
      a.run(2);
      b.run(2);
      const count = () => new Map(road(b).map((x) => [x.id, (x as unknown as { updateCount: number }).updateCount]));
      const c0 = count();
      a.run(8);
      b.run(8);
      const c1 = count();
      const sleepers = road(b).filter((x) => [801, 802, 811, 812, 821, 822].includes(x.id));
      // they REALLY slept: in the thin tier at most one update in ACTIVATION.thinEvery steps, in the dormant tier none
      for (const x of sleepers) expect(c1.get(x.id)! - c0.get(x.id)!, `${x.id} updates in 8 s`).toBeLessThanOrEqual(Math.ceil((8 * 60) / ACTIVATION.thinEvery) + 1);
      for (const x of sleepers) {
        expect(asleep(x.canSleep(b.ctx()))).toBe(true);
        expect(distXZ(x.pos, b.player.pos)).toBeGreaterThan(ACTIVATION.full);
      }
      const walk = (t: number) => (t < 25 && z < -100 ? scriptedInput(['forward'], [], [], 0) : scriptedInput([], [], [], 0));
      a.run(10, walk);
      b.run(10, walk);
      expect(road(b).map(state)).toEqual(road(a).map(state));
    });

  for (const seed of [1, 2, 3, 4, 5, 6])
    it(`seeded approach ${seed}: the player sprints in from 150 m — every awareness change and ambush happens on the SAME tick with the option off and on`, () => {
      const rng = new Rng(seed);
      const targets = [at(-39, 0, 40), at(46, 0, 50), at(-40, 0, 20)]; // clear of the camp's palisade
      const goal = targets[seed % targets.length];
      const start = at(goal.x + rng.range(-30, 30), 0, goal.z - 150);
      const yaw = Math.atan2(goal.x - start.x, goal.z - start.z);
      const run = (activation: boolean) => {
        const w = setupReal([kingSpawn(), ...roadSpawns()], start, plain(), 0, { activation, autoRespawn: false });
        w.run(20, () => scriptedInput(['forward', 'sprint'], [], [], yaw));
        return w.log.filter((e) => (e.type === 'awareness' || e.type === 'ambush') && ((e.p.enemyId as number) >= 800 || e.type === 'ambush')).map((e) => `${Math.round(e.time * 60)} ${e.type} ${e.p.enemyId ?? e.p.groupId} ${e.p.level ?? ''}`);
      };
      const off = run(false);
      const on = run(true);
      expect(off.length).toBeGreaterThan(0);
      expect(on).toEqual(off);
    });
});

describe('K-SLEEP: never asleep in a fight', () => {
  it('on every tick of a road fight and of the King\'s camp fight, no bandit that is not unaware and still — and no henchman — can sleep', () => {
    const w = setupReal([kingSpawn(), ...roadSpawns()], at(-39, 0, 30), plain(), 0, { activation: true, autoRespawn: false });
    let checked = 0;
    for (let n = 0; n < 900; n++) {
      w.step(n % 20 === 0 ? scriptedInput([], ['attack'], [], 0) : n % 47 === 0 ? scriptedInput([], ['dodge'], [], 0) : undefined);
      for (const b of w.bandits()) {
        if (!b.alive()) continue;
        const busy = b.awareness() !== 'unaware' || b.debug().action !== 'none' || b.groupId === CAMP.groupId;
        if (busy) {
          checked++;
          expect(b.canSleep(w.ctx()), `${b.id} ${b.awareness()} ${b.debug().action}`).toBe(false);
        }
      }
    }
    expect(checked).toBeGreaterThan(300);
  });

  it('the camp at the King\'s fire (inside his fort): none of his henchmen ever sleeps, even 100 m from the player', () => {
    const sitters = [0, 1, 2].map((i) => spawn(650 + i, at(CAMP.fire.x - 1.5 + i * 1.5, 0, CAMP.fire.z + 1.6), Math.PI, { groupId: CAMP.groupId, rest: 'sit' }));
    const w = setupReal([kingSpawn(), ...sitters], at(0, 0, -110), plain(), 0, { activation: true, autoRespawn: false });
    for (let n = 0; n < 120; n++) {
      w.step();
      for (const b of w.bandits()) expect(b.canSleep(w.ctx())).toBe(false);
    }
    expect(ACTIVATION.full).toBeLessThan(110);
  });
});

// K-SLEEP.1 — the world around a sleeper (the shared rest.ts rule): another body within SLEEP_BODY_CLEARANCE keeps it
// awake; its group is read class-agnostically from the current sim; it sleeps only on STATIC support; a hit flash keeps
// it awake. The reviewer's repros (f15993bd, rn-ksleep-tkQShH) now match full rate.
describe('K-SLEEP.1: a sleeper\'s world', () => {
  const field = () => ({ ...flatLevel([]), bounds: box3(-250, -30, -250, 250, 60, 250), terrain: terrainFromFn(-250, -250, 1, 501, 501, () => 0) });
  const opts = (activation: boolean) => ({ activation, autoRespawn: false, check: false });
  const far = at(0, 0, -200);

  it(`a patrol of another group walking past a seated guard (within ${SLEEP_BODY_CLEARANCE} m) — 600 ticks 200 m from the player: both bodies take the same path with the option off and on`, () => {
    const rows = [false, true].map((activation) => {
      const w = setupReal([spawn(810, at(0.25, 0, 0), 0, { groupId: 91, rest: 'sit' }), spawn(811, at(0, 0, -3), 0, { groupId: 92, patrol: [at(0, 0, -3), at(0, 0, 4)] })], far, field(), 0, opts(activation));
      const out: string[] = [];
      for (let k = 0; k < 600; k++) {
        w.step();
        out.push(w.bandits().map((b) => `${b.pos.x.toFixed(9)},${b.pos.z.toFixed(9)}`).join(' '));
      }
      return out;
    });
    expect(rows[1]).toEqual(rows[0]);
  });

  it('a same-group BLADE killed 3 m in front of a guard: the guard finds the body on the same tick with the option off and on (its group is read class-agnostically)', () => {
    const rows = [false, true].map((activation) => {
      const w = setupReal([spawn(810, at(0, 0, 0), 0, { groupId: 91 }), { ...spawn(812, at(0, 0, 3), 0, { groupId: 91 }), class: 'blade' as const }], far, field(), 0, opts(activation));
      w.run(0.2);
      const blade = w.enemies.find((x) => x.id === 812)!;
      // Isolate sight of the corpse from the separate 5 m sound emitted by deliverHit.
      expect(blade.receiveHit(makeHit(w.player, blade, { kind: 'assassination', damage: 1000, knockback: 0 }), w.ctx()).killed).toBe(true);
      w.run(0.5);
      return w.events('awareness', (p) => p.enemyId === 810).map((e) => `${Math.round(e.time * 60)} ${e.p.level} ${e.p.reason}`);
    });
    expect(rows[0].length).toBeGreaterThan(0);
    expect(rows[0][0]).toMatch(/body/);
    expect(rows[1]).toEqual(rows[0]);
  });

  it('a guard standing on a DYNAMIC solid (a gate seal) never sleeps: it falls on the same ticks when the seal opens, option off and on', () => {
    const rows = [false, true].map((activation) => {
      const level = field();
      level.forts = [{ id: 31, name: 'test passage', bounds: box3(-5, -1, -5, 6, 8, 15), courtyard: box3(-4, -1, 3, 4, 8, 15), entrances: [], bossSpawnId: 999, seal: [box3(-2, 0, -2, 2, 5, 2)] }] as typeof level.forts;
      const w = setupReal([spawn(810, at(0, 5, 0), 0, { groupId: 91 })], far, level, 0, opts(activation));
      w.run(0.4);
      const a = w.bandits()[0];
      if (activation) expect(a.canSleep(w.ctx())).toBe(false);
      w.sim.events.emit('bossDefeated', { enemyId: 999, fortId: 31 } as never);
      const ys: string[] = [];
      for (let k = 0; k < 60; k++) {
        w.step();
        ys.push(a.pos.y.toFixed(9));
      }
      return ys;
    });
    expect(Number(rows[0].at(-1))).toBeLessThan(0.02);
    expect(rows[1]).toEqual(rows[0]);
  });

  it('a mate REMOVED from the sim (raw, alerted) does not keep an idle guard awake; a fresh same-id replacement does until it is admitted and at rest', () => {
    const w = setupReal([spawn(810, at(0, 0, 0), 0, { groupId: 91 }), spawn(811, at(12, 0, 0), 0, { groupId: 91 })], far, field(), 0, opts(true));
    w.run(0.2);
    const [a, b] = w.bandits();
    expect(asleep(a.canSleep(w.ctx()))).toBe(true);
    b.notice(w.ctx(), at(12, 0, 0), 'hit');
    expect(a.canSleep(w.ctx())).toBe(false);
    w.sim.actors.splice(w.sim.actors.indexOf(b), 1);
    expect(asleep(a.canSleep(w.ctx()))).toBe(true);
    w.step();
    expect(asleep(a.canSleep(w.ctx()))).toBe(true);
    const fresh = createBanditActor(spawn(811, at(12, 0, 0), 0, { groupId: 91 }), w.sim.level, { shuriken: () => { throw new Error('bandits do not throw'); } });
    w.sim.add(fresh);
    expect(a.canSleep(w.ctx())).toBe(false); // not admitted yet: not at rest
    let n = 0;
    for (; n < 60 && !a.canSleep(w.ctx()); n++) w.step();
    expect(fresh.atRest()).toBe(true);
    expect(asleep(a.canSleep(w.ctx()))).toBe(true);
    expect(n).toBeLessThan(60);
  });

  it('a late hit on a seated guard: it stays awake while its hit flash runs — after 60 s 200 m away it wakes with the same health and flash as at full rate', () => {
    const rows = [false, true].map((activation) => {
      const w = setupReal([spawn(810, at(0, 0, 0), 0, { groupId: 91, rest: 'sit' })], far, field(), 0, opts(activation));
      w.run(0.2);
      const a = w.bandits()[0];
      deliverHit(w.ctx(), w.player, makeHit({ id: 999, pos: w.player.pos }, w.player, { kind: 'enemySlash', damage: 99, knockback: 0 }));
      w.step();
      deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'shuriken', damage: 10, knockback: 0 }));
      w.run(60);
      w.player.respawn(at(0, 0, -35) as Vec3, w.ctx());
      w.step();
      return [a.hp(), a.view().hitFlash.toFixed(6)];
    });
    expect(rows[1]).toEqual(rows[0]);
  });
});

// K-SLEEP.2 — two bodies at rest do not move each other (shared rest.ts @ 3204041: bodyNearby ignores a neighbour that is
// itself at rest): camps sleep; whatever stirs wakes exactly what it can touch.
describe('K-SLEEP.2: a camp at rest sleeps; what stirs wakes what it can touch', () => {
  const field = () => ({ ...flatLevel([]), bounds: box3(-250, -30, -250, 250, 60, 250), terrain: terrainFromFn(-250, -250, 1, 501, 501, () => 0) });
  const opts = (activation: boolean) => ({ activation, autoRespawn: false, check: false });
  /** The real camp ring (campfireBandits: four sitters round the fire) moved onto open ground, outside any fort. */
  const ring = () => campfireBandits(91, 600).map((s) => ({ ...s, pos: { x: s.pos.x - CAMP.fire.x + 60, y: 0, z: s.pos.z - CAMP.fire.z } }));
  const patrol = spawn(611, at(54, 0, -3.2), 0, { groupId: 92, patrol: [at(54, 0, -3.2), at(66, 0, -3.2)] }); // past the ring's south side
  const ringOf = (w: W) => w.bandits().filter((b) => b.groupId === 91);

  it('sitters 1.5 m apart (the King-camp spacing, here outside a fort) and two lurkers 2 m apart all sleep with the player 150 m away', () => {
    const pair = [spawn(701, at(60, 0, 0), 0, { groupId: 93, rest: 'sit' }), spawn(702, at(61.5, 0, 0), 0, { groupId: 93, rest: 'sit' })];
    const lurkers = [spawn(711, at(-60, 0, 10), 0, { groupId: 94, ambush: { at: at(-60, 0, 0), radius: 2.5 } }), spawn(712, at(-60, 0, 12), 0, { groupId: 94, ambush: { at: at(-60, 0, 0), radius: 2.5 } })];
    const w = setupReal([...pair, ...lurkers, ...ring().map((s) => ({ ...s, pos: { ...s.pos, z: s.pos.z + 40 } }))], at(0, 0, -150), field(), 0, opts(true));
    w.run(1);
    for (const b of w.bandits()) expect(asleep(b.canSleep(w.ctx())), `${b.id}`).toBe(true);
  });

  it('the real camp ring asleep 150 m from the player; a patrol of another group walks past it: exactly the sitters it comes within the clearance of wake, and every position matches full rate for 600 ticks', () => {
    const run = (activation: boolean) => {
      const w = setupReal([...ring(), patrol], at(60, 0, -150), field(), 0, opts(activation));
      const trace: string[] = [];
      const woke = new Set<number>();
      const touched = new Set<number>();
      let asleep0 = 0;
      for (let k = 0; k < 600; k++) {
        w.step();
        if (k === 30) asleep0 = ringOf(w).filter((b) => b.canSleep(w.ctx())).length;
        const p = w.bandits().find((b) => b.id === 611)!;
        for (const b of ringOf(w)) {
          const near = distXZ(b.pos, p.pos) <= SLEEP_BODY_CLEARANCE;
          if (k > 30 && !b.canSleep(w.ctx())) woke.add(b.id);
          if (near) {
            touched.add(b.id);
            expect(b.canSleep(w.ctx())).toBe(false);
          }
        }
        trace.push(w.bandits().map((b) => `${b.id} ${b.pos.x.toFixed(9)},${b.pos.z.toFixed(9)}`).join(' '));
      }
      return { trace, woke: [...woke].sort(), touched: [...touched].sort(), asleep0 };
    };
    const off = run(false);
    const on = run(true);
    expect(on.asleep0).toBe(4);
    expect(on.trace).toEqual(off.trace);
    console.log(`[k-sleep.2] patrol past the ring: woke ${on.woke.join(', ')}; came within ${SLEEP_BODY_CLEARANCE} m of ${on.touched.join(', ')} (of 600–603)`);
    expect(on.woke).toEqual(on.touched);
    expect(on.woke.length).toBeGreaterThan(0);
    expect(on.woke.length).toBeLessThan(4);
  });

  it('one sitter struck by a late shuriken: its neighbours stop sleeping on the next step', () => {
    const w = setupReal(ring(), at(60, 0, -150), field(), 0, opts(true));
    w.run(1);
    const [hit, ...rest] = ringOf(w);
    for (const b of ringOf(w)) expect(asleep(b.canSleep(w.ctx()))).toBe(true);
    deliverHit(w.ctx(), hit, makeHit(w.player, hit, { kind: 'shuriken', damage: 5, knockback: 0 }));
    w.step();
    for (const b of rest) expect(b.canSleep(w.ctx()), `${b.id}`).toBe(false);
  });
});
