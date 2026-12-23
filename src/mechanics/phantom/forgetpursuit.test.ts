// THE WORLD GOES BACK (game: worldReset.ts), for the white assassins of the roads: every enemy leaves, `forgetSquads`, `forgetWhites`, fresh
// ones come in under their old ids and groups. The one pursuit must be free again: its record names the OLD squad, but holds by group id.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn } from '../../core/contract';
import { forgetSquads } from '../enemies';
import { stubShuriken } from '../shared/testing/stubs';
import { createPhantom, forgetWhites } from './index';
import { at, flatLevel, setup, spawn } from './testkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const ROAD = { id: 'road', points: [at(0, 0, -58), at(0, 0, 58)], width: 4, surface: 'earth' as const, main: true };
const pair = (g: number, z: number): EnemySpawn[] => [-6, 6].map((x, i) => spawn(g * 100 + i, at(x, 0, z + 4), Math.PI, 'phantom', { groupId: g, ambush: { at: at(0, 0, z), radius: 5, pursue: true, pursuePath: 'road' } } as B));

/** Group 1 is pursuing him as the world goes back; then he passes both groups' triggers again. Which groups spring? */
function passes(forget: boolean): number[] {
  const spawns = [...pair(1, -20), ...pair(2, 25)], flat = flatLevel();
  // (a pursuit is judged from the level's authored spawns)
  const level = { ...flat, paths: [ROAD], spawns: { ...flat.spawns, enemies: spawns } } as B;
  const w = setup(spawns, at(0, 0, -45), level) as B, sprung: number[] = [];
  w.sim.events.on('ambush', (e: B) => void sprung.push(e.groupId));
  /** he runs to z (a jump of more than 6 m would count as a respawn), then stays for s seconds */
  const go = (s: number, z: number) => {
    for (let k = s * 60; k > 0; w.step()) {
      const d = z - w.player.pos.z;
      Object.assign(w.player.pos, at(0, 0, w.player.pos.z + Math.sign(d) * Math.min(Math.abs(d), 0.25)));
      w.player.health.hp = w.player.health.max;
      if (d === 0) k--;
    }
  };
  go(0.5, -45);
  go(1, -20);
  expect(sprung).toEqual([1]);
  expect(w.phantoms.some((h: B) => h.groupId === 1 && h.pursuingNow)).toBe(true);
  const ctx = w.ctx();
  for (const h of w.phantoms) h.retire(ctx);
  for (const h of w.phantoms) w.sim.actors.splice(w.sim.actors.indexOf(h), 1);
  forgetSquads(w.sim.physics);
  if (forget) forgetWhites(w.sim.physics);
  Object.assign(w.player.pos, at(0, 0, -45));
  for (const q of spawns) w.sim.add(createPhantom(q, level, { shuriken: stubShuriken } as B));
  sprung.length = 0;
  go(0.5, -45);
  go(1, -20);
  return sprung;
}

/** Group 1 is pursuing him as ITS BATTLE starts over (its members leave, its squad is forgotten, fresh ones come in; group 2 lies in wait
 *  all the while); then he runs on into group 2's trigger. `forget`: the group forgetWhites is called for. Who pursues before and after? */
function startsOver(forget: number | null): { before: number[]; kept: number[]; after: number[] } {
  const spawns = [...pair(1, -20), ...pair(2, 25)], flat = flatLevel();
  const level = { ...flat, paths: [ROAD], spawns: { ...flat.spawns, enemies: spawns } } as B;
  const w = setup(spawns, at(0, 0, -45), level) as B;
  const actors = () => w.sim.actors.filter((a: B) => 'pursuingNow' in a && !a.dead), pursue = (): number[] => [...new Set<number>(actors().filter((h: B) => h.pursuingNow).map((h: B) => h.groupId))];
  const go = (s: number, z: number) => {
    for (let k = s * 60; k > 0; w.step()) {
      const d = z - w.player.pos.z;
      Object.assign(w.player.pos, at(0, 0, w.player.pos.z + Math.sign(d) * Math.min(Math.abs(d), 0.25)));
      w.player.health.hp = w.player.health.max;
      if (d === 0) k--;
    }
  };
  go(0.5, -45);
  go(1, -20);
  go(0.5, -5); // (out of group 1's trigger: its fresh members must not spring at once)
  const before = pursue(), ctx = w.ctx(), old = w.phantoms.filter((h: B) => h.groupId === 1), squad = old[0].squad;
  if (forget === 2) forgetWhites(w.sim.physics, 2); // (another group's battle: not this pursuit's)
  go(0.5, -5);
  const kept = pursue();
  for (const h of old) h.retire(ctx);
  for (const h of old) w.sim.actors.splice(w.sim.actors.indexOf(h), 1);
  forgetSquads(w.sim.physics);
  if (forget !== null) forgetWhites(w.sim.physics, forget);
  for (const q of spawns.filter((e) => e.groupId === 1)) w.sim.add(createPhantom(q, level, { shuriken: stubShuriken } as B));
  go(0.5, -5);
  expect(actors().filter((h: B) => h.groupId === 1).length, 'the fresh ones are there').toBe(2);
  expect(actors().some((h: B) => h.squad === squad), 'under a new squad').toBe(false);
  go(1.5, 25);
  return { before, kept, after: pursue() };
}

describe('a battle starts over while its group is pursuing him', () => {
  it('another group can pursue him afterwards; without forgetWhites(world, its group), or with another group\u2019s id, nobody ever does', () => {
    expect(startsOver(1)).toEqual({ before: [1], kept: [1], after: [2] });
    expect(startsOver(null).after).toEqual([]);
    expect(startsOver(2)).toEqual({ before: [1], kept: [1], after: [] });
  }, 120_000);
});

describe('the world goes back while a group is pursuing him', () => {
  it('the same group springs and pursues again, as at a load; without forgetWhites its old pursuit is held for good and it never does', () => {
    expect(passes(true)).toEqual([1]);
    expect(passes(false)).toEqual([]);
  }, 120_000);
});
