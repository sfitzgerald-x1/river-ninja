// Game-shell walk-through with a real player on a level that HAS a resume shrine (no shipped level has one yet):
//   reach → death → resume at the shrine, and reach → save → reload → resume at the shrine with the timer continuing.
// Uses the same pure pieces main.ts wires (ShrineTracker, RunTracker, RunStore, resumePoint / resolveResumePose).
import { describe, expect, it } from 'vitest';
import type { Checkpoint, GameEvents, Level, SimContext } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { scriptedInput } from '../core/input';
import { box3 } from '../core/math';
import { Sim } from '../core/sim';
import { terrainFromFn } from '../core/terrain';
import { createCombatKit } from '../mechanics/combat';
import { createPlayer } from '../mechanics/player';
import { BossFights, ShrineTracker, healAtShrine, resolveResumePose, resumePlayer, resumePoint, shrinesOf } from './resume';
import { RunTracker } from './run';
import { RunStore, applySaveToLevel, type LockManagerLike, type RunSave, type SaveStorage } from './runSave';

/** A lock manager that always grants (and holds until the test ends). */
const grantAll: LockManagerLike = { request: (_n, _o, cb) => Promise.resolve(cb({})) };

const SHRINE: Checkpoint = { id: 7, pos: { x: 0, y: 0, z: 0 }, shrine: true, name: 'Sakura clearing shrine', yaw: Math.PI / 2 };

function shrineLevel(): Level {
  return {
    terrain: terrainFromFn(-60, -60, 1, 121, 121, () => 0),
    solids: [],
    zones: [],
    rivers: [],
    bounds: box3(-60, -10, -60, 60, 60, 60),
    spawns: { player: { x: 0, y: 0, z: -20 }, playerYaw: 0, enemies: [] },
    checkpoints: [{ id: 1, pos: { x: 0, y: 0, z: -10 } }, { ...SHRINE }],
    forts: [],
    decor: [],
    pickups: [],
  } as unknown as Level;
}

class Mem implements SaveStorage {
  readonly map = new Map<string, string>();
  getItem = (k: string) => this.map.get(k) ?? null;
  setItem = (k: string, v: string) => void this.map.set(k, v);
  removeItem = (k: string) => void this.map.delete(k);
}

type P = ReturnType<typeof createPlayer>;

function boot(level: Level) {
  const sim = new Sim(level);
  const kit = createCombatKit();
  const player = createPlayer({ spawn: level.spawns.player, yaw: level.spawns.playerYaw, combat: kit.combat, autoRespawn: false }) as P;
  sim.add(player);
  player.bindEvents(sim.events);
  const respawns: GameEvents['playerRespawn'][] = [];
  sim.events.on('playerRespawn', (e) => respawns.push(e));
  const run = new RunTracker(sim.events, () => player.id, () => '', () => 0, 2.2, { resumeOnDeath: true });
  const shrines = new ShrineTracker(shrinesOf(level));
  const fights = new BossFights();
  const heals: GameEvents['heal'][] = [];
  sim.events.on('heal', (e) => heals.push(e));
  /** Something that happens to him in the next step, before the shrines are looked at. */
  const next: { hit: (() => void) | null } = { hit: null };
  return { sim, player, run, shrines, fights, respawns, heals, next };
}

function step(g: ReturnType<typeof boot>, down: string[] = []): SimContext {
  const input = scriptedInput(down as never[]);
  const ctx = g.sim.step(input, FIXED_DT);
  g.run.step(FIXED_DT);
  g.next.hit?.();
  g.next.hit = null;
  if (g.shrines.step({ pos: g.player.pos, alive: g.player.alive(), grounded: g.player.view().grounded }, g.fights.inFight(g.player.pos, [], () => false))) healAtShrine(g.player, g.sim.events);
  return ctx;
}

const runSpawn = (level: Level) => ({ pos: { ...level.spawns.player }, yaw: level.spawns.playerYaw });
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

function walkToShrine(g: ReturnType<typeof boot>): void {
  for (let i = 0; i < 600 && g.shrines.last === null; i++) step(g, ['forward']);
  expect(g.shrines.last).toBe(SHRINE.id);
  for (let i = 0; i < 30; i++) step(g); // stop
}

function die(g: ReturnType<typeof boot>): void {
  g.player.receiveHit({ attackerId: 0, kind: 'hazard', damage: 999, knockback: { x: 0, y: 1, z: 2 }, pos: { ...g.player.pos }, heavy: true }, g.sim.context(scriptedInput([]), FIXED_DT));
  expect(g.player.alive()).toBe(false);
}

describe('resume shrines, end to end (a level with a shrine: true checkpoint)', () => {
  it('reach → death → resume at the shrine, facing its yaw; the clock never stops; one playerRespawn', { timeout: 30_000 }, () => {
    const level = shrineLevel();
    const g = boot(level);
    walkToShrine(g);
    // walk on past it, then die far from it
    for (let i = 0; i < 120; i++) step(g, ['forward']);
    expect(dist(g.player.pos, SHRINE.pos)).toBeGreaterThan(8);
    const before = g.run.view().time;
    die(g);
    let resumed = false;
    for (let i = 0; i < 400 && !resumed; i++) {
      const ctx = step(g);
      if (!g.run.takeResume()) continue;
      const pt = resumePoint(level, g.shrines.last, runSpawn(level));
      const pose = resolveResumePose(g.sim.physics, pt, null, level.spawns.player);
      resumePlayer(g.player, pose.pos, ctx);
      resumed = true;
      expect(pt).toMatchObject({ shrineId: SHRINE.id, yaw: SHRINE.yaw, name: SHRINE.name });
    }
    expect(resumed).toBe(true);
    expect(g.player.alive()).toBe(true);
    expect(g.player.hp()).toBe(g.player.maxHp());
    expect(dist(g.player.pos, SHRINE.pos)).toBeLessThan(0.5);
    expect(g.respawns).toHaveLength(1);
    expect(dist(g.respawns[0].pos, SHRINE.pos)).toBeLessThan(0.5);
    const v = g.run.view();
    expect(v).toMatchObject({ state: 'running', deaths: 1 });
    expect(v.time).toBeGreaterThan(before + 2.2 - 1e-6); // the clock ran through the death beat
  });

  it('reach → save → reload → resume at the shrine with the timer continuing from the saved time', { timeout: 30_000 }, async () => {
    const mem = new Mem();
    const key = { level: 'test', seed: 0 };
    const level = shrineLevel();
    const g = boot(level);
    const store = new RunStore(mem, key, false, grantAll); // this tab holds the writer lock
    store.load();
    expect(await store.acquire()).toBe('writer');
    walkToShrine(g);
    for (let i = 0; i < 60; i++) step(g, ['forward']);
    const r = g.run.snapshot();
    const save: RunSave = {
      v: 1, level: 'test', seed: 0, shrine: g.shrines.last, shrines: g.shrines.reached(), pose: null,
      time: r.time, kills: r.kills, deaths: r.deaths, bosses: r.bosses, beaten: [], rung: [], abilities: [], killed: [], counted: r.counted, spent: [], savedAt: 0,
    };
    expect(store.write(save)).toBe(true); // the pagehide flush

    // reload: a new page, a fresh level and sim
    const level2 = shrineLevel();
    const store2 = new RunStore(mem, key, false, grantAll);
    const saved = store2.load()!;
    expect(saved).toMatchObject({ shrine: SHRINE.id, time: r.time });
    applySaveToLevel(level2, saved);
    const spawn = runSpawn(level2);
    const tracker = new ShrineTracker(shrinesOf(level2));
    tracker.restore(saved.shrine, saved.shrines);
    const pt = resumePoint(level2, tracker.last, spawn);
    const pose = resolveResumePose(new Sim(level2).physics, pt, saved.pose, spawn.pos);
    level2.spawns.player = pose.pos;
    level2.spawns.playerYaw = pt.yaw;
    const g2 = boot(level2);
    g2.run.start();
    g2.run.restore(saved);
    expect(dist(g2.player.pos, SHRINE.pos)).toBeLessThan(0.5);
    expect(g2.player.yaw).toBeCloseTo(SHRINE.yaw!, 5);
    for (let i = 0; i < 60; i++) step(g2);
    expect(g2.run.view().time).toBeCloseTo(r.time + 1, 5); // continues from the saved time
    expect(g2.run.view().deaths).toBe(0); // a reload is not a death
  });

  it('after a resume at the shrine, a hazard return lands near the shrine, not back at the last plain checkpoint', { timeout: 30_000 }, () => {
    // a plain checkpoint far back down the road (the player's anchor before the death), and a pit beside the shrine
    const level = shrineLevel();
    level.spawns.player = { x: 0, y: 0, z: -40 };
    level.checkpoints = [{ id: 1, pos: { x: 0, y: 0, z: -40 } }, { ...SHRINE }];
    level.zones = [{ id: 9, kind: 'killVolume', box: box3(-12, -5, -3, -4, 0.5, 3) }] as Level['zones'];
    const g = boot(level);
    for (let i = 0; i < 20; i++) step(g); // touches the plain checkpoint: respawnPoint far back
    expect(dist(g.player.respawnPoint, { x: 0, z: -40 })).toBeLessThan(1);
    g.shrines.restore(SHRINE.id, [SHRINE.id]); // the shrine was reached earlier (as after a reload)
    die(g);
    let ctx: SimContext | null = null;
    for (let i = 0; i < 400 && !ctx; i++) {
      const c = step(g);
      if (g.run.takeResume()) ctx = c;
    }
    const pt = resumePoint(level, g.shrines.last, runSpawn(level));
    resumePlayer(g.player, resolveResumePose(g.sim.physics, pt, null, level.spawns.player).pos, ctx!);
    expect(dist(g.player.respawnPoint, SHRINE.pos)).toBeLessThan(0.5); // (the respawn point follows the resume)
    for (let i = 0; i < 70; i++) step(g); // the spawn-in
    // walk sideways (camera-relative right = −X at yaw 0) into the pit
    const before = g.player.hazardReturns;
    for (let i = 0; i < 300 && g.player.hazardReturns === before; i++) step(g, ['right']);
    expect(g.player.hazardReturns).toBe(before + 1);
    expect(g.player.alive()).toBe(true);
    expect(dist(g.player.pos, SHRINE.pos)).toBeLessThan(5); // back beside the shrine …
    expect(dist(g.player.pos, { x: 0, z: -40 })).toBeGreaterThan(30); // … not down the road
  });
});

describe('a shrine heals him to full, once in a run', () => {
  const hurt = (g: ReturnType<typeof boot>, damage = 2) => {
    const before = g.player.hp();
    g.player.receiveHit({ attackerId: 0, kind: 'hazard', damage, knockback: { x: 0, y: 0, z: 0 }, pos: { ...g.player.pos }, heavy: false }, g.sim.context(scriptedInput([]), FIXED_DT));
    expect(g.player.hp()).toBe(Math.max(0, before - damage));
  };
  const full = (g: ReturnType<typeof boot>) => g.player.hp() === g.player.maxHp();
  const leaveAndReturn = (g: ReturnType<typeof boot>) => {
    for (let i = 0; i < 120; i++) step(g, ['forward']);
    expect(dist(g.player.pos, SHRINE.pos)).toBeGreaterThan(8);
    for (let i = 0; i < 300 && dist(g.player.pos, SHRINE.pos) > 2; i++) step(g, ['back']);
    expect(dist(g.player.pos, SHRINE.pos)).toBeLessThan(2.5);
    for (let i = 0; i < 30; i++) step(g);
  };
  const dieAndResume = (g: ReturnType<typeof boot>, level: Level) => {
    die(g);
    for (let i = 0; i < 400; i++) {
      const ctx = step(g);
      if (!g.run.takeResume()) continue;
      resumePlayer(g.player, resolveResumePose(g.sim.physics, resumePoint(level, g.shrines.last, runSpawn(level)), null, level.spawns.player).pos, ctx);
      break;
    }
    expect(g.player.alive()).toBe(true);
    for (let i = 0; i < 90; i++) step(g);
  };

  it('first visit: full, told once with what it gave; second visit: nothing', { timeout: 30_000 }, () => {
    const g = boot(shrineLevel());
    hurt(g);
    walkToShrine(g);
    expect([full(g), g.heals]).toEqual([true, [{ amount: 2, source: 'shrine' }]]);
    for (let i = 0; i < 120; i++) step(g);
    hurt(g, 1);
    leaveAndReturn(g);
    expect([full(g), g.heals.length]).toEqual([false, 1]);
  });

  it('after a death he is back at the shrine with full hearts, as ever, and it does not heal again', { timeout: 30_000 }, () => {
    const level = shrineLevel();
    const g = boot(level);
    hurt(g);
    walkToShrine(g);
    for (let i = 0; i < 120; i++) step(g);
    dieAndResume(g, level);
    expect([full(g), g.heals.length]).toEqual([true, 1]);
    hurt(g, 1);
    leaveAndReturn(g);
    expect([full(g), g.heals.length]).toEqual([false, 1]);
  });

  it('after a reload, and with an older save that lists the shrine, it is used; another shrine still heals', { timeout: 30_000 }, () => {
    const level = shrineLevel();
    level.checkpoints.push({ id: 8, pos: { x: 0, y: 0, z: 25 }, shrine: true, name: 'The next one' });
    const g = boot(level);
    g.shrines.restore(SHRINE.id, [SHRINE.id]); // (the list every save has had since shrines exist: no new field)
    hurt(g);
    for (let i = 0; i < 160; i++) step(g, ['forward']); // through the used one
    expect([full(g), g.heals]).toEqual([false, []]);
    for (let i = 0; i < 400 && g.shrines.last !== 8; i++) step(g, ['forward']);
    expect([full(g), g.heals]).toEqual([true, [{ amount: 2, source: 'shrine' }]]);
  });

  it('reached at full health: nothing to tell, and it is used', { timeout: 30_000 }, () => {
    const g = boot(shrineLevel());
    walkToShrine(g);
    expect(g.heals).toEqual([]);
    hurt(g, 1);
    leaveAndReturn(g);
    expect([full(g), g.heals]).toEqual([false, []]);
  });

  it('reached in the step of a hit: he lives and is whole; or it kills him, and the shrine is not reached', { timeout: 30_000 }, () => {
    /** Walk until the next step reaches the shrine, and have the hit land in that very step. */
    const hitOnReach = (damage: number) => {
      const probe = boot(shrineLevel());
      let n = 0;
      while (probe.shrines.last === null && n < 600) { step(probe, ['forward']); n++; }
      const g = boot(shrineLevel());
      for (let i = 0; i < n - 1; i++) step(g, ['forward']);
      expect(g.shrines.last).toBeNull();
      g.next.hit = () => hurt(g, damage);
      step(g, ['forward']);
      return g;
    };
    const lives = hitOnReach(2);
    expect([lives.shrines.last, full(lives), lives.heals]).toEqual([SHRINE.id, true, [{ amount: 2, source: 'shrine' }]]);
    const dies = hitOnReach(99);
    expect([dies.shrines.last, dies.player.alive(), dies.heals]).toEqual([null, false, []]);
  });
});
