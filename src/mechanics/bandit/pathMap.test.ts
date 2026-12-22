// THE KING's PATH MAP AT LOAD (contract `Actor.prepare`): the game builds both of his planner's grids before the first
// step instead of over his first seconds. Pinned here on his real fort: the map is cell for cell the one the step-by-step
// warm-up makes, his dormant steps then sample nothing, a King who joins the same sim later finds it built, and building
// it moves nobody and emits nothing. The player stands at the level's own spawn, far down the road: the King stays dormant.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn } from '../../core/contract';
import { stubShuriken } from '../shared/testing/stubs';
import { fortBenchLevel } from './fortBench';
import { makeBanditKing, type BanditKing } from './king';
import { setup, setupReal } from './kingkit';

type Store = { y: Float32Array; off: Uint8Array; state: Uint8Array; top: Uint8Array };
type Grid = { store: Store; stats(): { sampled: number } };
type Inside = { warmed: boolean; planner: Grid; henchPlanner: Grid };
const inside = (k: BanditKing) => k as unknown as Inside;
const grids = (k: BanditKing): Grid[] => [inside(k).planner, inside(k).henchPlanner];
const sampled = (k: BanditKing): number[] => grids(k).map((g) => g.stats().sampled);

/** His real fort on a fresh copy of the level, the player at its spawn. */
function fortWorld() {
  const lv = fortBenchLevel();
  return setup(lv.spawns.enemies, lv.spawns.player, lv);
}

describe("the King's path map, built while the game loads", () => {
  it('prepare() leaves both grids finished, every cell equal to the step-by-step warm-up of a second King', { timeout: 120_000 }, () => {
    const a = fortWorld();
    a.king().prepare(a.ctx());
    expect(inside(a.king()).warmed).toBe(true);

    const b = fortWorld();
    let steps = 0;
    while (!inside(b.king()).warmed && steps < 1200) {
      b.step();
      steps++;
    }
    expect(inside(b.king()).warmed).toBe(true);
    expect(b.king().currentState()).toBe('dormant');
    expect(steps).toBeGreaterThan(30); // he really warmed step by step

    const ga = grids(a.king());
    const gb = grids(b.king());
    for (let g = 0; g < 2; g++) {
      const p = ga[g].store;
      const q = gb[g].store;
      expect(ga[g].stats().sampled).toBeGreaterThan(1000);
      expect(ga[g].stats().sampled).toBe(gb[g].stats().sampled);
      expect(p.state.length).toBe(q.state.length);
      const differ: number[] = [];
      for (let n = 0; n < p.state.length; n++) if (p.state[n] !== q.state[n] || p.y[n] !== q.y[n] || p.off[n] !== q.off[n] || p.top[n] !== q.top[n]) differ.push(n);
      expect(differ, `grid ${g}: cells that differ`).toEqual([]);
    }
  });

  it('after prepare() his dormant steps sample nothing (2 s)', { timeout: 120_000 }, () => {
    const w = fortWorld();
    const k = w.king();
    k.prepare(w.ctx());
    const before = sampled(k);
    w.run(2, undefined, () => expect(sampled(k)).toEqual(before));
    expect(k.currentState()).toBe('dormant');
  });

  it('a King who joins the same sim later (same spawn, same id) finds the map built: warmed after one step, nothing sampled again', { timeout: 120_000 }, () => {
    const w = fortWorld();
    const old = w.king();
    const spawn: EnemySpawn = w.sim.level.spawns.enemies.find((e) => e.boss === 'banditKing')!;
    old.prepare(w.ctx());
    w.run(0.5);
    const before = sampled(old);
    // as after the player's death: the old one retires and leaves, a fresh one takes his place, and nobody prepares him
    old.retire(w.ctx());
    w.sim.actors.splice(w.sim.actors.indexOf(old), 1);
    const fresh = makeBanditKing({ ...spawn, pos: { ...spawn.pos } }, w.sim.level, { shuriken: stubShuriken });
    w.sim.add(fresh);
    expect(fresh.id).toBe(old.id);
    expect(inside(fresh).warmed).toBe(false);
    w.step();
    expect(w.king()).toBe(fresh);
    expect(fresh.currentState()).toBe('dormant');
    expect(inside(fresh).warmed).toBe(true);
    expect(sampled(fresh)).toEqual(before);
    // the same cells, not a second copy of them (planners of one body on one physics world share their store)
    grids(fresh).forEach((g, i) => expect(g.store === grids(old)[i].store).toBe(true));
  });

  it('prepare() moves nobody and emits nothing', { timeout: 120_000 }, () => {
    const w = fortWorld();
    const k = w.king();
    const now = () => ({
      state: k.currentState(),
      actors: w.sim.actors.map((a) => ({ id: a.id, pos: { ...a.pos }, vel: { ...a.vel }, yaw: a.yaw, hp: a.hp(), awareness: a.awareness() })),
      projectiles: w.sim.projectiles.length,
      events: w.log.length,
    });
    const before = now();
    k.prepare(w.ctx());
    expect(inside(k).warmed).toBe(true);
    expect(now()).toEqual(before);
  });

  it('only he has prepare(): in a level without him no actor does', { timeout: 120_000 }, () => {
    const preparers = (withKing: boolean) => {
      const lv = fortBenchLevel();
      const w = setupReal(lv.spawns.enemies.filter((e) => withKing || e.boss !== 'banditKing'), lv.spawns.player, lv);
      expect(w.sim.actors.length).toBeGreaterThan(1);
      return w.sim.actors.filter((a) => a.prepare !== undefined).map((a) => a.id);
    };
    expect(preparers(false)).toEqual([]);
    expect(preparers(true)).toHaveLength(1);
  });
});
