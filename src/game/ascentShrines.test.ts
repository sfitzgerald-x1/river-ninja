// The run-resume walk-through on the REAL ascent (seed 1) and its four resume shrines (#221):
// Sakura → Fort → Pond → Temple. The A3 approach has no shrine, so a death there resumes at Pond; a reload resumes there
// too, with the clock carried on. Uses the same pieces main.ts wires (ShrineTracker, BossFights, RunTracker, RunStore,
// resumePoint / resolveResumePose / resumePlayer).
import { beforeAll, describe, expect, it } from 'vitest';
import type { Level, SimContext } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { scriptedInput } from '../core/input';
import { Sim } from '../core/sim';
import { createCombatKit } from '../mechanics/combat';
import { createPlayer } from '../mechanics/player';
import { buildAscent } from '../world';
import { debugSections } from './debugStart';
import { BossFights, ShrineTracker, resolveResumePose, resumePlayer, resumePoint, shrinesOf, validReturnPose } from './resume';
import { RunTracker } from './run';
import { RunStore, applySaveToLevel, type LockManagerLike, type RunSave, type SaveStorage } from './runSave';

const ORDER = ['Sakura shrine', 'Fort shrine', 'Pond shrine', 'Temple shrine'];
const grantAll: LockManagerLike = { request: (_n, _o, cb) => Promise.resolve(cb({})) };
class Mem implements SaveStorage {
  readonly map = new Map<string, string>();
  getItem = (k: string) => this.map.get(k) ?? null;
  setItem = (k: string, v: string) => void this.map.set(k, v);
  removeItem = (k: string) => void this.map.delete(k);
}
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

function boot(level: Level) {
  const sim = new Sim(level);
  const player = createPlayer({ spawn: level.spawns.player, yaw: level.spawns.playerYaw, combat: createCombatKit().combat, autoRespawn: false });
  sim.add(player);
  player.bindEvents(sim.events);
  const run = new RunTracker(sim.events, () => player.id, () => '', () => 0, 2.2, { resumeOnDeath: true });
  run.start();
  const shrines = new ShrineTracker(shrinesOf(level));
  const fights = new BossFights();
  const step = (): SimContext => {
    const ctx = sim.step(scriptedInput([]), FIXED_DT);
    run.step(FIXED_DT);
    shrines.step({ pos: player.pos, alive: player.alive(), grounded: player.view().grounded }, fights.inFight(player.pos, level.forts, () => true));
    return ctx;
  };
  return { sim, player, run, shrines, fights, step };
}

describe('resume shrines on the real ascent (seed 1)', () => {
  let level: Level;
  // Building the whole ascent takes several seconds and far longer on a loaded CI runner (it timed out at the 10 s
  // default hook limit on PR #271's run); give the build its own generous limit.
  beforeAll(() => {
    level = buildAscent(1);
  }, 120_000);

  it('has the four shrines in route order, each a valid resume pose outside every arena', () => {
    const s = shrinesOf(level);
    expect(s.map((c) => c.name)).toEqual(ORDER);
    const ph = new Sim(level).physics;
    for (const c of s) {
      const pt = resumePoint(level, c.id, { pos: level.spawns.player, yaw: level.spawns.playerYaw });
      const pose = resolveResumePose(ph, pt, null, level.spawns.player);
      expect(pose.source, c.name).toBe('point'); // validates at (or right around) the shrine
      expect(validReturnPose(ph, pose.pos), c.name).not.toBeNull();
      expect(dist(pose.pos, c.pos), c.name).toBeLessThan(3);
      expect(new BossFights().inFight(c.pos, level.forts, () => true), c.name).toBe(false);
    }
  });

  it('reach Sakura → Fort → Pond; die on the A3 approach (no shrine there) → resume at Pond; reload → Pond again; then Temple', { timeout: 60_000 }, async () => {
    const g = boot(level);
    for (let i = 0; i < 70; i++) g.step();
    const reached: string[] = [];
    const visit = (name: string) => {
      const c = shrinesOf(level).find((s) => s.name === name)!;
      g.player.teleport({ ...c.pos, x: c.pos.x + 1.5 }, g.sim.context(scriptedInput([]), FIXED_DT));
      for (let i = 0; i < 30; i++) {
        g.step();
        if (g.shrines.last === c.id && !reached.includes(name)) reached.push(name);
      }
      expect(g.shrines.last, name).toBe(c.id);
    };
    visit('Sakura shrine');
    visit('Fort shrine');
    visit('Pond shrine');
    expect(reached).toEqual(['Sakura shrine', 'Fort shrine', 'Pond shrine']);
    const pond = shrinesOf(level).find((s) => s.name === 'Pond shrine')!;

    // the A3 approach (outside the Hollow Ronin's gate): no shrine near it
    const a3 = debugSections(level, g.sim.physics).find((s) => s.id === 'A3-entry')!;
    expect(shrinesOf(level).every((c) => dist(c.pos, a3.pos) > 40)).toBe(true);
    g.player.teleport(a3.pos, g.sim.context(scriptedInput([]), FIXED_DT));
    for (let i = 0; i < 30; i++) g.step();
    expect(g.shrines.last).toBe(pond.id); // nothing new reached on the approach
    const t0 = g.run.view().time;
    g.player.receiveHit({ attackerId: 0, kind: 'hazard', damage: 999, knockback: { x: 0, y: 1, z: 0 }, pos: { ...g.player.pos }, heavy: true }, g.sim.context(scriptedInput([]), FIXED_DT));
    expect(g.player.alive()).toBe(false);
    let resumed = false;
    for (let i = 0; i < 400 && !resumed; i++) {
      const ctx = g.step();
      if (!g.run.takeResume()) continue;
      const pt = resumePoint(level, g.shrines.last, { pos: level.spawns.player, yaw: level.spawns.playerYaw });
      expect(pt).toMatchObject({ shrineId: pond.id, name: 'Pond shrine' });
      resumePlayer(g.player, resolveResumePose(g.sim.physics, pt, null, level.spawns.player).pos, ctx);
      resumed = true;
    }
    expect(resumed).toBe(true);
    expect(g.player.alive()).toBe(true);
    expect(dist(g.player.pos, pond.pos)).toBeLessThan(3); // back at Pond, not at A3 nor the run's start
    expect(g.run.view()).toMatchObject({ deaths: 1, state: 'running' });
    expect(g.run.view().time).toBeGreaterThan(t0 + 2.2 - 1e-6); // the clock ran through the death beat

    // save (the writer) → reload: a fresh level resumes at Pond with the clock carried on
    const mem = new Mem();
    const store = new RunStore(mem, { level: 'ascent', seed: 1 }, false, grantAll);
    store.load();
    expect(await store.acquire()).toBe('writer');
    const r = g.run.snapshot();
    const save: RunSave = {
      v: 1, level: 'ascent', seed: 1, shrine: g.shrines.last, shrines: g.shrines.reached(), pose: null,
      time: r.time, kills: r.kills, deaths: r.deaths, bosses: r.bosses, beaten: [], rung: [], abilities: [], killed: [], counted: r.counted, spent: [], savedAt: 0,
    };
    expect(store.write(save)).toBe(true);
    const level2 = buildAscent(1);
    const saved = new RunStore(mem, { level: 'ascent', seed: 1 }, false, grantAll).load()!;
    expect(saved).toMatchObject({ shrine: pond.id, deaths: 1 });
    applySaveToLevel(level2, saved);
    const tracker = new ShrineTracker(shrinesOf(level2));
    tracker.restore(saved.shrine, saved.shrines);
    const pt2 = resumePoint(level2, tracker.last, { pos: level2.spawns.player, yaw: level2.spawns.playerYaw });
    const pose2 = resolveResumePose(new Sim(level2).physics, pt2, saved.pose, level2.spawns.player);
    level2.spawns.player = pose2.pos;
    level2.spawns.playerYaw = pt2.yaw;
    const g2 = boot(level2);
    g2.run.restore(saved);
    g2.shrines.restore(saved.shrine, saved.shrines);
    expect(dist(g2.player.pos, pond.pos)).toBeLessThan(3);
    for (let i = 0; i < 60; i++) g2.step();
    expect(g2.run.view().time).toBeCloseTo(r.time + 1, 5);
    expect(g2.run.view().deaths).toBe(1); // a reload is not a death
    expect(g2.shrines.last).toBe(pond.id); // the earlier shrines are not re-announced

    // on to the Temple: it becomes the resume point
    const temple = shrinesOf(level2).find((s) => s.name === 'Temple shrine')!;
    g2.player.teleport({ ...temple.pos, x: temple.pos.x + 1.5 }, g2.sim.context(scriptedInput([]), FIXED_DT));
    for (let i = 0; i < 30; i++) g2.step();
    expect(g2.shrines.last).toBe(temple.id);
  });
});
