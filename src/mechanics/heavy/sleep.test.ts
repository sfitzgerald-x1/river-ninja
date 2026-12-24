// H-SLEEP (the rule proven on the blade, the archer and the bandit):
//  - canSleep(ctx): only at rest at its post (atRest, published for squad-mates), no other living body that is not at
//    rest within SLEEP_BODY_CLEARANCE, its group wholly at rest (memberAtRest, no boss, no token on the roster); a
//    corpse ticks until it expires; inert / retired true. Through the real Sim with activation: a player who waits out
//    of range and then walks in meets exactly the heavy the full-rate run has.
//  - a guard of a LIVING BOSS is never at rest (atRest false) and never sleeps; the heavy discovers no bodies, so it
//    has no "unseen body" rule.
import { describe, expect, it } from 'vitest';
import { FIXED_DT as dt, type Action, type EnemySpawn, type InputState, type Level } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { terrainFromFn } from '../../core/terrain';
import { createCombatKit } from '../combat';
import { createNinja } from '../enemies';
import { createPlayer } from '../player';
import { deliverHit, makeHit } from '../shared/damage';
import { byClass } from '../shared/enemy';
import { NINJA } from '../shared/tuning';
import { empressCourt } from '../empress/court';
import { court } from '../empress/testkit';
import { createHeavy, type HeavyActor } from './heavy';
import { at, spawn } from './testkit';

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const e = (x: unknown) => x as Any;
const factory = byClass({ blade: createNinja, heavy: createHeavy });

function bigLevel(): Level {
  return {
    name: 'heavy sleep level',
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
function world(spawns: EnemySpawn[], playerAt: Vec3, activation: boolean) {
  const level = bigLevel();
  const sim = new Sim(level, { activation });
  const kit = createCombatKit();
  const player = createPlayer({ spawn: playerAt, yaw: 0, combat: kit.combat });
  sim.add(player);
  const enemies = spawns.map((s) => factory(s, level, { shuriken: kit.shuriken }));
  for (const x of enemies) sim.add(x);
  const heavies = enemies.filter((x) => x.view().ninjaClass === 'heavy') as unknown as HeavyActor[];
  const ctx = () => sim.context(emptyInput(), dt);
  return { sim, player, enemies, heavies, ctx, step: (i: InputState = emptyInput()) => sim.step(i, dt) };
}

type Setup = 'heavy' | 'heavy + blade' | 'two heavies';
const SETUPS: Record<Setup, () => EnemySpawn[]> = {
  heavy: () => [spawn(1401, at(0, 0, 0), 0)],
  'heavy + blade': () => [spawn(1401, at(0, 0, 0), 0), spawn(1402, at(4, 0, 0), 0, 'blade')],
  'two heavies': () => [spawn(1401, at(0, 0, 0), 0), spawn(1402, at(4, 0, 0), 0)],
};

function run(setup: Setup, from: Vec3, gait: 'walk' | 'sprint', activation: boolean, wait = 30, walk = 30) {
  const w = world(SETUPS[setup](), from, activation);
  const h = w.heavies[0];
  const trace: string[] = [];
  let alertTick = -1;
  let slept = 0;
  const total = Math.round((wait + walk) / dt);
  for (let i = 0; i < total; i++) {
    const p = w.player.pos;
    const yaw = Math.atan2(h.pos.x - p.x, h.pos.z - p.z);
    const down: Action[] = i >= Math.round(wait / dt) ? (gait === 'sprint' ? ['forward', 'sprint'] : ['forward']) : [];
    if (activation && h.canSleep(w.ctx())) slept++;
    w.step(scriptedInput(down, [], [], yaw));
    e(w.player).health.heal(5);
    trace.push(`${h.pos.x.toFixed(6)},${h.pos.y.toFixed(6)},${h.pos.z.toFixed(6)},${h.yaw.toFixed(6)},${h.awareness()},${(e(h).meter as number).toFixed(6)}`);
    if (alertTick < 0 && h.awareness() === 'alert') alertTick = i;
    if (alertTick >= 0 && i > alertTick + 30) break;
  }
  return { trace, alertTick, slept };
}

describe('H-SLEEP: a heavy at rest sleeps, and nothing about it can be noticed', () => {
  for (const setup of Object.keys(SETUPS) as Setup[])
    for (const [dir, from, gait] of [
      ['in front', at(0, 0, 130), 'walk'],
      ['behind', at(0, 0, -130), 'sprint'],
    ] as const)
      it(`${setup}, the player waits 30 s ${dir} at 130 m, then ${gait}s in: the same trace and detection tick as the full-rate run`, () => {
        const full = run(setup, from, gait, false);
        const act = run(setup, from, gait, true);
        const firstDiff = act.trace.findIndex((s, k) => s !== full.trace[k]);
        console.log(`H-SLEEP ${setup} / ${dir} / ${gait}: slept ${act.slept} of ${act.trace.length} steps, alert at tick ${act.alertTick} (full rate ${full.alertTick}), first differing step ${firstDiff}`);
        expect(act.slept).toBeGreaterThan(0);
        expect(act.alertTick).toBe(full.alertTick);
        expect(act.trace.length).toBe(full.trace.length);
        expect(firstDiff).toBe(-1);
      });
});

describe('H-SLEEP: never while skipping could be noticed', () => {
  it('a stirred squad-mate 100 m away keeps it awake the very next evaluation; atRest() is what mates read', () => {
    const w = world([spawn(1401, at(0, 0, 0), 0), spawn(1402, at(100, 0, 0), 0, 'blade')], at(0, 0, 150), true);
    for (let i = 0; i < 120; i++) w.step();
    const h = w.heavies[0];
    expect(h.atRest()).toBe(true);
    expect(h.canSleep(w.ctx())).toBe(true);
    w.enemies[1].notice(w.ctx(), { ...w.player.pos }, 'hit');
    expect(h.canSleep(w.ctx())).toBe(false);
  });
  it('a hit flips it at once; a body of another group walking within 2 m keeps it awake; a resting one 1.5 m away does not', () => {
    const w = world([spawn(1401, at(0, 0, 0), 0), spawn(1403, at(1.5, 0, 0), 0, 'blade', { groupId: 9 })], at(0, 0, 150), true);
    for (let i = 0; i < 120; i++) w.step();
    const h = w.heavies[0];
    expect(h.canSleep(w.ctx())).toBe(true); // the resting neighbour (shared bodyNearby @ 3204041)
    e(w.enemies[1]).vel = { x: 1, y: 0, z: 0 };
    expect(h.canSleep(w.ctx())).toBe(false);
    e(w.enemies[1]).vel = { x: 0, y: 0, z: 0 };
    Object.assign(w.player.pos, at(0, 0, 20)); // within stretched leash (<= 28 m) so LeashStretch admits the hit
    deliverHit(w.ctx(), h, makeHit(w.player, h, { kind: 'shuriken', damage: 1, knockback: 0 }));
    Object.assign(w.player.pos, at(0, 0, 150));
    expect(h.canSleep(w.ctx())).toBe(false);
  });
  it('a corpse ticks until it has expired (NINJA.corpseTime); an inert duplicate or a retired heavy never acts (true)', () => {
    const w = world([spawn(1401, at(0, 0, 0), 0)], at(0, 0, 150), true);
    w.step();
    const h = w.heavies[0];
    Object.assign(w.player.pos, at(0, 0, 2)); // within melee reach so LeashStretch admits the killing swipe
    deliverHit(w.ctx(), h, makeHit(w.player, h, { kind: 'swipe', damage: 9999, heavy: true, knockback: 0 }));
    Object.assign(w.player.pos, at(0, 0, 150));
    expect(h.alive()).toBe(false);
    let first = -1;
    for (let i = 0; i < Math.round((NINJA.corpseTime + 1) / dt); i++) {
      if (first < 0 && h.canSleep(w.ctx())) first = i * dt;
      w.step();
    }
    expect(first).toBeGreaterThanOrEqual(NINJA.corpseTime - dt);
    const r = world([spawn(1401, at(0, 0, 0), 0)], at(0, 0, 150), true);
    r.step();
    r.heavies[0].retire(r.ctx());
    expect(r.heavies[0].canSleep(r.ctx())).toBe(true);
  });
});

describe('H-SLEEP: a boss\'s guard never rests', () => {
  it("the Dragon Empress's two guards: atRest() and canSleep() false for 10 s while she lives (unengaged, nobody near)", () => {
    const w = court({ level: empressCourt({ heavies: true }), playerAt: { x: 0, y: 0, z: -1 } });
    expect(w.heavies.length).toBe(2);
    let any = 0;
    for (let i = 0; i < 600; i++) {
      w.step();
      for (const h of w.heavies as unknown as HeavyActor[]) if (h.atRest() || h.canSleep(w.ctx())) any++;
    }
    expect(w.empress.alive()).toBe(true);
    expect(any).toBe(0);
  });
});
