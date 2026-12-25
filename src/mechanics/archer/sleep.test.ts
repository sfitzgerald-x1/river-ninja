// A-SLEEP: the archer's canSleep(ctx) through the REAL Sim with activation on (Actor.canSleep, core ACTIVATION). An
// archer sleeps only at rest at its post; skipping or thinning its updates must never be noticeable — a player who waits
// out of range and then walks in meets exactly the archer the full-rate run has (position, heading, awareness, the
// detection tick). Patrols and lookouts never sleep; a corpse ticks until it expires; events flip it at once.
import { describe, expect, it } from 'vitest';
import { FIXED_DT as dt, type Action, type EnemySpawn, type InputState, type Level } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { terrainFromFn } from '../../core/terrain';
import { createCombatKit } from '../combat';
import { createPlayer } from '../player';
import { deliverHit, makeHit } from '../shared/damage';
import { NINJA } from '../shared/tuning';
import { ArcherActor } from './archer';
import { archerSpawn, at, bladeSpawn, factory } from './testkit';

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const e = (x: unknown) => x as Any;

function bigLevel(): Level {
  return {
    name: 'archer sleep level',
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
  const archers = enemies.filter((x): x is ArcherActor => x instanceof ArcherActor);
  const ctx = () => sim.context(emptyInput(), dt);
  return { sim, kit, player, enemies, archers, ctx, step: (i: InputState = emptyInput()) => sim.step(i, dt) };
}

type Setup = 'guard' | 'sitter' | 'guard + blade';
const SETUPS: Record<Setup, () => EnemySpawn[]> = {
  guard: () => [archerSpawn(1301, at(0, 0, 0), 0)],
  sitter: () => [archerSpawn(1301, at(0, 0, 0), 0, { rest: 'sit' } as Partial<EnemySpawn>)],
  'guard + blade': () => [archerSpawn(1301, at(0, 0, 0), 0), bladeSpawn(1302, at(3, 0, 0), 0)],
};
const DIRS: Record<string, Vec3> = { 'in front': at(0, 0, 130), behind: at(0, 0, -130), 'from the side': at(130, 0, 0) };

/** The player waits `wait` s at `from`, then walks (or sprints) straight at the archer for up to `walk` s. */
function run(setup: Setup, from: Vec3, gait: 'walk' | 'sprint', activation: boolean, wait = 30, walk = 30) {
  const w = world(SETUPS[setup](), from, activation);
  const a = w.archers[0];
  const trace: string[] = [];
  let alertTick = -1;
  let slept = 0;
  const total = Math.round((wait + walk) / dt);
  for (let i = 0; i < total; i++) {
    const p = w.player.pos;
    const yaw = Math.atan2(a.pos.x - p.x, a.pos.z - p.z);
    const going = i >= Math.round(wait / dt);
    const down: Action[] = going ? (gait === 'sprint' ? ['forward', 'sprint'] : ['forward']) : [];
    if (activation && a.canSleep(w.ctx())) slept++;
    w.step(scriptedInput(down, [], [], yaw));
    e(w.player).health.heal(5);
    trace.push(`${a.pos.x.toFixed(6)},${a.pos.y.toFixed(6)},${a.pos.z.toFixed(6)},${a.yaw.toFixed(6)},${a.awareness()},${e(a).meter.toFixed(6)}`);
    if (alertTick < 0 && a.awareness() === 'alert') alertTick = i;
    if (alertTick >= 0 && i > alertTick + 30) break;
  }
  return { trace, alertTick, slept };
}

describe('A-SLEEP: an archer at rest sleeps, and nothing about it can be noticed', () => {
  const rows: string[] = [];
  for (const setup of Object.keys(SETUPS) as Setup[])
    for (const [dir, from] of Object.entries(DIRS))
      for (const gait of ['walk', 'sprint'] as const)
        it(`${setup}, the player waits 30 s ${dir} at 130 m, then ${gait}s in: the same trace (position, heading, awareness, meter) and detection tick as the full-rate run`, () => {
          const full = run(setup, from, gait, false);
          const act = run(setup, from, gait, true);
          const firstDiff = act.trace.findIndex((s, k) => s !== full.trace[k]);
          rows.push(`${setup} / ${dir} / ${gait}: slept ${act.slept} of ${act.trace.length} steps, alert at tick ${act.alertTick} (full rate ${full.alertTick}), first differing step ${firstDiff}`);
          console.log(`A-SLEEP ${rows[rows.length - 1]}`);
          expect(act.slept).toBeGreaterThan(0);
          expect(act.alertTick).toBe(full.alertTick);
          expect(act.trace.length).toBe(full.trace.length);
          expect(firstDiff).toBe(-1);
        });
});

describe('A-SLEEP: never while skipping could be noticed', () => {
  it('a PATROL never sleeps, and a LOOKOUT (watch points) is only ever held, for her watch goes on: the player 130 m away for 30 s', () => {
    const w = world(
      [
        archerSpawn(1311, at(0, 0, 0), 0, { watch: [at(0, 0, 20), at(15, 0, 10)] } as Partial<EnemySpawn>),
        archerSpawn(1312, at(10, 0, 0), 0, { patrol: [at(10, 0, 0), at(10, 0, 10)], groupId: 2 } as Partial<EnemySpawn>),
      ],
      at(0, 0, 130),
      true,
    );
    let any = 0, slept = 0;
    const [lookout, patrol] = w.archers;
    for (let i = 0; i < Math.round(30 / dt); i++) {
      if (patrol.canSleep(w.ctx())) any++;
      if (lookout.canSleep(w.ctx()) === true) slept++;
      w.step();
    }
    expect(e(patrol).route).not.toBeNull();
    expect(any).toBe(0);
    expect(slept).toBe(0);
  });

  it('an event flips it on the very next evaluation: a hit; a squad-mate stirred; a shuriken stuck in a wall beside it', () => {
    // a hit
    const a1 = world(SETUPS.guard(), at(0, 0, 130), true);
    for (let i = 0; i < 120; i++) a1.step();
    expect(a1.archers[0].canSleep(a1.ctx())).toBe(true);
    deliverHit(a1.ctx(), a1.archers[0], makeHit(a1.player, a1.archers[0], { kind: 'shuriken', damage: 1, knockback: 0 }));
    expect(a1.archers[0].canSleep(a1.ctx())).toBe(false);
    // a squad-mate stirred (the blade alerted far away)
    const a2 = world(SETUPS['guard + blade'](), at(0, 0, 130), true);
    for (let i = 0; i < 120; i++) a2.step();
    expect(a2.archers[0].canSleep(a2.ctx())).toBe(true);
    a2.enemies[1].notice(a2.ctx(), { ...a2.player.pos }, 'hit');
    a2.step();
    expect(a2.archers[0].canSleep(a2.ctx())).toBe(false);
    // a distraction: a shuriken of his lands on geometry beside it
    const a3 = world(SETUPS.guard(), at(0, 0, 130), true);
    for (let i = 0; i < 120; i++) a3.step();
    expect(a3.archers[0].canSleep(a3.ctx())).toBe(true);
    const c = a3.ctx();
    c.events.emit('throw', { projectileId: 88001, ownerId: a3.player.id, pos: at(0, 1, 120), vel: at(0, 0, -20), kind: 'shuriken' } as never);
    c.events.emit('projectileImpact', { projectileId: 88001, pos: at(2, 0.5, 2), onEntity: false } as never);
    expect(a3.archers[0].canSleep(a3.ctx())).toBe(false);
  });

  it('a corpse ticks until it has expired (NINJA.corpseTime), then may sleep', () => {
    const w = world(SETUPS.guard(), at(0, 0, 130), true);
    w.step();
    const a = w.archers[0];
    deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'assassination', damage: 999, knockback: 0 }));
    expect(a.alive()).toBe(false);
    let firstSleep = -1;
    for (let i = 0; i < Math.round((NINJA.corpseTime + 2) / dt); i++) {
      if (firstSleep < 0 && a.canSleep(w.ctx())) firstSleep = i * dt;
      w.step();
    }
    console.log(`A-SLEEP corpse: first sleepable ${firstSleep.toFixed(2)} s after death (corpseTime ${NINJA.corpseTime} s)`);
    expect(firstSleep).toBeGreaterThanOrEqual(NINJA.corpseTime - dt);
    expect(a.corpseExpired()).toBe(true);
  });

  it('a rejected duplicate never acts (canSleep true: never ticked at full rate) and never wakes anything', () => {
    const w = world([archerSpawn(1301, at(0, 0, 0), 0), archerSpawn(1301, at(2, 0, 0), 0)], at(0, 0, 130), true);
    expect(() => w.step()).toThrow(/duplicate/);
    const dup = w.archers[1];
    expect(dup.alive()).toBe(false);
    expect(dup.canSleep(w.ctx())).toBe(true);
    expect(w.archers[0].canSleep(w.ctx())).toBe(false); // not yet placed / admitted on the aborted step
  });
});

describe('A-SLEEP.1: a body of ANOTHER group walking past (shared/rest bodyNearby)', () => {
  for (const [label, z, near] of [['within 2 m', 1.6, true], ['beyond 3 m', 3.5, false]] as const)
    it(`a patrol of another group passing ${label}: ${near ? 'keeps it awake while near; ' : 'lets it sleep; '}its trace identical to the full-rate run for 600 ticks`, () => {
      const specs = (): EnemySpawn[] => [archerSpawn(1301, at(0, 0, 0), 0), bladeSpawn(1501, at(-10, 0, z), Math.PI / 2, { groupId: 9, patrol: [at(-10, 0, z), at(10, 0, z)] } as Partial<EnemySpawn>)];
      const full = world(specs(), at(0, 0, 130), false);
      const act = world(specs(), at(0, 0, 130), true);
      let awakeNear = 0;
      let slept = 0;
      let firstDiff = -1;
      for (let i = 0; i < 600; i++) {
        const a = act.archers[0];
        const s = a.canSleep(act.ctx());
        if (s) slept++;
        const b = act.enemies[1];
        if (!s && Math.hypot(b.pos.x - a.pos.x, b.pos.z - a.pos.z) < 2.5) awakeNear++;
        full.step();
        act.step();
        const f = full.archers[0];
        if (firstDiff < 0 && (f.pos.x !== a.pos.x || f.pos.z !== a.pos.z || f.yaw !== a.yaw)) firstDiff = i;
      }
      console.log(`A-SLEEP.1 another group's patrol ${label}: slept ${slept}/600, awake while it was near ${awakeNear}, first differing tick ${firstDiff}`);
      expect(firstDiff).toBe(-1);
      if (near) expect(awakeNear).toBeGreaterThan(0);
      else expect(slept).toBeGreaterThan(0);
    });
});
